package sa.labib.voice

import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import android.os.Process
import java.util.concurrent.LinkedBlockingQueue
import kotlin.math.max
import kotlin.math.min

/**
 * Plays the readings, one clip after another without a gap (the desktop plays its parts through Web Audio the same
 * way): a clip queued while one plays starts the moment that one ends. Says when each clip starts and ends, and how
 * loud it is every 80 ms (the call's orb, and the echo a cut-in has to be louder than). `duck` lowers the voice while
 * a cut-in's words are checked; `stop` drops what plays and what waits. In a call it plays as voice communication,
 * so the phone's echo canceller knows what to take out of the microphone.
 */
class Player(private val onEvent: (clip: Int, state: String, db: Double) -> Unit) {
  private class Item(val clip: Int, val audio: Audio, val gen: Int)

  private val queue = LinkedBlockingQueue<Item>()
  @Volatile private var gen = 0
  @Volatile private var volume = 1f
  @Volatile var communication = false
  private var track: AudioTrack? = null
  private var trackRate = 0
  private var trackComm = false
  private val thread = Thread({ loop() }, "labib-voice-player").apply { isDaemon = true; start() }

  fun play(clip: Int, audio: Audio) { queue.put(Item(clip, audio, gen)) }

  fun stop() {
    gen++
    val dropped = ArrayList<Item>()
    queue.drainTo(dropped)
    for (d in dropped) onEvent(d.clip, "end", -100.0)
    track?.let { t -> try { t.pause(); t.flush() } catch (_: Throwable) {} }
  }

  fun duck(on: Boolean) {
    volume = if (on) DUCK_GAIN else 1f
    try { track?.setVolume(volume) } catch (_: Throwable) {}
  }

  private fun trackFor(rate: Int): AudioTrack {
    val t = track
    if (t != null && trackRate == rate && trackComm == communication) return t
    t?.release()
    val attrs = AudioAttributes.Builder()
      .setUsage(if (communication) AudioAttributes.USAGE_VOICE_COMMUNICATION else AudioAttributes.USAGE_ASSISTANT)
      .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
      .build()
    val fmt = AudioFormat.Builder().setSampleRate(rate).setChannelMask(AudioFormat.CHANNEL_OUT_MONO).setEncoding(AudioFormat.ENCODING_PCM_FLOAT).build()
    val min = AudioTrack.getMinBufferSize(rate, AudioFormat.CHANNEL_OUT_MONO, AudioFormat.ENCODING_PCM_FLOAT)
    val n = AudioTrack.Builder().setAudioAttributes(attrs).setAudioFormat(fmt)
      .setBufferSizeInBytes(max(min, rate / 5 * 4)).setTransferMode(AudioTrack.MODE_STREAM).build()
    n.setVolume(volume)
    track = n
    trackRate = rate
    trackComm = communication
    return n
  }

  private fun loop() {
    Process.setThreadPriority(Process.THREAD_PRIORITY_URGENT_AUDIO)
    while (true) {
      val item = try { queue.take() } catch (_: InterruptedException) { return }
      if (item.gen != gen) { onEvent(item.clip, "end", -100.0); continue }
      try {
        playOne(item)
      } catch (t: Throwable) {
        onEvent(item.clip, "error", -100.0)
      }
    }
  }

  private fun playOne(item: Item) {
    val a = item.audio
    val t = trackFor(a.sampleRate)
    // a clip begins where the track's head is now: its end is that many frames later
    val startHead = t.playbackHeadPosition.toLong() and 0xffffffffL
    if (t.playState != AudioTrack.PLAYSTATE_PLAYING) t.play()
    onEvent(item.clip, "start", -100.0)
    val block = max(1, a.sampleRate * LEVEL_MS / 1000)
    var at = 0
    while (at < a.samples.size) {
      if (item.gen != gen) { onEvent(item.clip, "end", -100.0); return }
      val n = min(block, a.samples.size - at)
      onEvent(item.clip, "level", Pcm.rmsDb(a.samples, at, at + n))
      var done = 0
      while (done < n) {
        val w = t.write(a.samples, at + done, n - done, AudioTrack.WRITE_BLOCKING)
        if (w < 0) throw IllegalStateException("AudioTrack.write $w")
        done += w
        if (item.gen != gen) break
      }
      at += n
    }
    // wait until what was written has been heard (more clips queued meanwhile follow at once)
    val end = startHead + a.samples.size
    val deadline = System.currentTimeMillis() + a.durationMs + 2000
    while (item.gen == gen && queue.isEmpty() && (t.playbackHeadPosition.toLong() and 0xffffffffL) < end && System.currentTimeMillis() < deadline) {
      Thread.sleep(10)
    }
    onEvent(item.clip, "end", -100.0)
  }

  companion object {
    const val DUCK_GAIN = 0.2f
    const val LEVEL_MS = 80
  }
}
