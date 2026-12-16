package sa.labib.voice

import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import android.os.Build
import android.os.Process
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import kotlin.math.log10
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sqrt

/**
 * Gapless streaming PCM16 player for live calls (`voice.live.event` audio chunks): keeps one low-latency
 * `AudioTrack` in `MODE_STREAM` and plays incoming base64-encoded 16-bit LE mono chunks back to back without gaps.
 */
class LiveStreamPlayer(private val onEvent: (state: String, db: Double) -> Unit) {
  private class Chunk(val b64: String, val sampleRate: Int, val gen: Int)

  private val queue = LinkedBlockingQueue<Chunk>()
  @Volatile private var gen = 0
  @Volatile private var released = false
  @Volatile var communication = false

  private var track: AudioTrack? = null
  private var trackRate = 0
  private var trackComm = false
  private val thread = Thread({ loop() }, "labib-voice-live-player").apply { isDaemon = true; start() }

  fun enqueue(b64: String, sampleRate: Int) {
    if (released || b64.isEmpty() || sampleRate <= 0) return
    queue.put(Chunk(b64, sampleRate, gen))
  }

  fun flush() {
    gen++
    queue.clear()
    track?.let { t ->
      try {
        t.pause()
        t.flush()
      } catch (_: Throwable) {}
    }
  }

  fun release() {
    released = true
    flush()
    thread.interrupt()
    try {
      thread.join(300)
    } catch (_: InterruptedException) {}
    track?.let { t ->
      try {
        t.stop()
      } catch (_: Throwable) {}
      t.release()
    }
    track = null
  }

  private fun trackFor(rate: Int): AudioTrack {
    val cur = track
    if (cur != null && trackRate == rate && trackComm == communication) return cur
    cur?.let {
      try {
        it.pause()
        it.flush()
        it.stop()
      } catch (_: Throwable) {}
      it.release()
    }
    val attrs = AudioAttributes.Builder()
      .setUsage(if (communication) AudioAttributes.USAGE_VOICE_COMMUNICATION else AudioAttributes.USAGE_ASSISTANT)
      .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
      .build()
    val fmt = AudioFormat.Builder()
      .setSampleRate(rate)
      .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
      .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
      .build()
    val minBuf = AudioTrack.getMinBufferSize(rate, AudioFormat.CHANNEL_OUT_MONO, AudioFormat.ENCODING_PCM_16BIT)
    val bufBytes = max(minBuf, rate / 5 * 2)
    val built = buildTrack(attrs, fmt, bufBytes)
    track = built
    trackRate = rate
    trackComm = communication
    return built
  }

  private fun buildTrack(attrs: AudioAttributes, fmt: AudioFormat, bufBytes: Int): AudioTrack {
    val builder = AudioTrack.Builder()
      .setAudioAttributes(attrs)
      .setAudioFormat(fmt)
      .setBufferSizeInBytes(bufBytes)
      .setTransferMode(AudioTrack.MODE_STREAM)
    if (Build.VERSION.SDK_INT >= 26) {
      try {
        builder.setPerformanceMode(AudioTrack.PERFORMANCE_MODE_LOW_LATENCY)
        return builder.build()
      } catch (_: Throwable) {
        // fallback when low-latency mixer is rejected for voice communication
      }
    }
    return AudioTrack.Builder()
      .setAudioAttributes(attrs)
      .setAudioFormat(fmt)
      .setBufferSizeInBytes(bufBytes)
      .setTransferMode(AudioTrack.MODE_STREAM)
      .build()
  }

  private fun decodeShorts(b64: String): ShortArray {
    val raw = Pcm.unb64(b64)
    val count = raw.size / 2
    if (count <= 0) return ShortArray(0)
    val sb = ByteBuffer.wrap(raw, 0, count * 2).order(ByteOrder.LITTLE_ENDIAN).asShortBuffer()
    return ShortArray(count) { sb.get(it) }
  }

  private fun shortRmsDb(samples: ShortArray, from: Int, to: Int): Double {
    var sum = 0.0
    for (i in from until to) {
      val v = samples[i] / 32768.0
      sum += v * v
    }
    val rms = sqrt(sum / max(1, to - from))
    return 20.0 * log10(rms + 1e-10)
  }

  private fun writeChunk(t: AudioTrack, samples: ShortArray, rate: Int, burstGen: Int): Int {
    val block = max(1, rate * LEVEL_MS / 1000)
    var at = 0
    var totalWritten = 0
    while (at < samples.size) {
      if (burstGen != gen || released) return totalWritten
      val n = min(block, samples.size - at)
      onEvent("level", shortRmsDb(samples, at, at + n))
      var done = 0
      while (done < n) {
        if (burstGen != gen || released) return totalWritten + done
        val w = t.write(samples, at + done, n - done, AudioTrack.WRITE_BLOCKING)
        if (w < 0) throw IllegalStateException("AudioTrack.write $w")
        done += w
      }
      totalWritten += done
      at += n
    }
    return totalWritten
  }

  private fun loop() {
    Process.setThreadPriority(Process.THREAD_PRIORITY_URGENT_AUDIO)
    while (!released) {
      val first = try { queue.take() } catch (_: InterruptedException) { return }
      if (released) return
      if (first.gen != gen) continue
      val firstSamples = try { decodeShorts(first.b64) } catch (_: Throwable) { continue }
      if (firstSamples.isEmpty()) continue

      val burstGen = first.gen
      var currentRate = first.sampleRate
      try {
        var t = trackFor(currentRate)
        var baseHead = t.playbackHeadPosition.toLong() and 0xffffffffL
        var written = 0L
        if (t.playState != AudioTrack.PLAYSTATE_PLAYING) t.play()
        onEvent("start", shortRmsDb(firstSamples, 0, min(firstSamples.size, max(1, currentRate * LEVEL_MS / 1000))))

        written += writeChunk(t, firstSamples, currentRate, burstGen)
        var played = (t.playbackHeadPosition.toLong() and 0xffffffffL) - baseHead
        var remainingFrames = max(0L, written - played)
        var drainDeadline = System.currentTimeMillis() + max(300L, remainingFrames * 1000L / currentRate + 250L)

        while (burstGen == gen && !released) {
          val next = try { queue.poll(20, TimeUnit.MILLISECONDS) } catch (_: InterruptedException) { return }
          if (burstGen != gen || released) break
          if (next != null) {
            if (next.gen != gen) continue
            val samples = try { decodeShorts(next.b64) } catch (_: Throwable) { continue }
            if (samples.isEmpty()) continue
            if (next.sampleRate != currentRate) {
              currentRate = next.sampleRate
              t = trackFor(currentRate)
              baseHead = t.playbackHeadPosition.toLong() and 0xffffffffL
              written = 0L
              if (t.playState != AudioTrack.PLAYSTATE_PLAYING) t.play()
            }
            written += writeChunk(t, samples, currentRate, burstGen)
            played = (t.playbackHeadPosition.toLong() and 0xffffffffL) - baseHead
            remainingFrames = max(0L, written - played)
            drainDeadline = System.currentTimeMillis() + max(300L, remainingFrames * 1000L / currentRate + 250L)
            continue
          }

          played = (t.playbackHeadPosition.toLong() and 0xffffffffL) - baseHead
          if (queue.isEmpty() && (played >= written || System.currentTimeMillis() >= drainDeadline)) {
            onEvent("idle", -100.0)
            break
          }
        }
      } catch (_: Throwable) {
        if (burstGen == gen && !released) onEvent("idle", -100.0)
      }
    }
  }

  companion object {
    const val LEVEL_MS = 64
  }
}
