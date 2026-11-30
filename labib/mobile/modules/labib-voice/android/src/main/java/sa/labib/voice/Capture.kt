package sa.labib.voice

import android.annotation.SuppressLint
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import android.os.Process
import com.k2fsa.sherpa.onnx.SileroVadModelConfig
import com.k2fsa.sherpa.onnx.Vad
import com.k2fsa.sherpa.onnx.VadModelConfig
import java.io.File
import kotlin.math.max

/**
 * The microphone at 16 kHz mono, in 64 ms chunks (two of Silero's 512-sample frames), each with Silero VAD v5's
 * speech probability per frame (the desktop's `silero_vad_v5.onnx`, run by sherpa-onnx instead of onnxruntime-web;
 * not in the APK: JS downloads it to `vadPath` before the microphone opens) and its loudness. A call records with the phone's own echo cancelling (VOICE_COMMUNICATION), dictation as plain
 * speech (VOICE_RECOGNITION). For the emulator, which has no voice to hear, a WAV file can stand in for the microphone
 * (debug builds only): it plays in real time, then silence.
 */
class Capture(
  private val onChunk: (pcm: ShortArray, probs: FloatArray?, db: Double) -> Unit,
  private val onError: (String) -> Unit,
) {
  @Volatile private var running = false
  private var thread: Thread? = null
  private var vad: Vad? = null
  private var vadFile: String? = null

  val active: Boolean get() = running

  /** Silero from its downloaded file (kept loaded for the next start) */
  private fun vadModel(path: String?): Vad? {
    if (path == null || !File(path).isFile) { onError("vad: no model file"); return null }
    vad?.takeIf { vadFile == path }?.let { it.reset(); return it }
    vad?.release()
    vad = null
    return try {
      Vad(null, VadModelConfig(
        sileroVadModelConfig = SileroVadModelConfig(model = path, threshold = 0.5f, minSilenceDuration = 0.1f, minSpeechDuration = 0.1f, windowSize = FRAME),
        sampleRate = STT_RATE, numThreads = 1, provider = "cpu",
      )).also { vad = it; vadFile = path }
    } catch (t: Throwable) {
      onError("vad: ${t.message}")
      null
    }
  }

  @SuppressLint("MissingPermission")
  fun start(mode: String, wavPath: String?, withVad: Boolean, vadPath: String?) {
    stop()
    val model = if (withVad) vadModel(vadPath) else null
    val read: (ShortArray) -> Int
    var record: AudioRecord? = null
    if (wavPath != null) {
      val audio = Pcm.resample(Pcm.readWav(File(wavPath)), STT_RATE)
      var at = 0
      var next = System.nanoTime()
      read = { buf ->
        // in real time, like a microphone
        next += CHUNK * 1_000_000_000L / STT_RATE
        val wait = (next - System.nanoTime()) / 1_000_000
        if (wait > 0) Thread.sleep(wait)
        for (i in buf.indices) {
          val s = if (at < audio.samples.size) audio.samples[at] else 0f
          at++
          buf[i] = (s * 32767f).toInt().coerceIn(-32768, 32767).toShort()
        }
        buf.size
      }
    } else {
      val min = AudioRecord.getMinBufferSize(STT_RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
      val src = if (mode == "call") MediaRecorder.AudioSource.VOICE_COMMUNICATION else MediaRecorder.AudioSource.VOICE_RECOGNITION
      val r = AudioRecord(src, STT_RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, max(min, CHUNK * 8))
      if (r.state != AudioRecord.STATE_INITIALIZED) { r.release(); throw IllegalStateException("the microphone couldn't open") }
      r.startRecording()
      record = r
      read = read@{ buf ->
        var got = 0
        while (got < buf.size && running) {
          val n = r.read(buf, got, buf.size - got)
          if (n < 0) return@read -1
          got += n
        }
        got
      }
    }
    running = true
    thread = Thread({
      Process.setThreadPriority(Process.THREAD_PRIORITY_URGENT_AUDIO)
      val buf = ShortArray(CHUNK)
      val frame = FloatArray(FRAME)
      try {
        while (running) {
          val n = read(buf)
          if (n < 0) { onError("the microphone stopped"); break }
          if (n < CHUNK || !running) continue
          val f = Pcm.int16ToFloat(buf)
          var probs: FloatArray? = null
          if (model != null) {
            probs = FloatArray(CHUNK / FRAME)
            for (k in probs.indices) {
              System.arraycopy(f, k * FRAME, frame, 0, FRAME)
              probs[k] = try { model.compute(frame) } catch (t: Throwable) { -1f }
            }
          }
          onChunk(buf.copyOf(), probs, Pcm.rmsDb(f))
        }
      } catch (t: Throwable) {
        if (running) onError(t.message ?: t.toString())
      } finally {
        try { record?.stop() } catch (_: Throwable) {}
        record?.release()
      }
    }, "labib-voice-capture")
    thread!!.start()
  }

  fun stop() {
    running = false
    thread?.join(500)
    thread = null
  }

  fun release() {
    stop()
    vad?.release()
    vad = null
  }

  companion object {
    const val FRAME = 512
    const val CHUNK = FRAME * 2
  }
}
