package sa.labib.voice

import android.util.Base64
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.log10
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sqrt

/** What the recognizers hear at (the desktop's `STT_RATE`, protocol's `VOICE_PCM_RATE`). */
const val STT_RATE = 16_000

/** Audio as the voice code passes it around: mono samples in -1..1 at a rate. */
class Audio(val samples: FloatArray, val sampleRate: Int) {
  val durationMs: Long get() = if (sampleRate > 0) samples.size * 1000L / sampleRate else 0
}

object Pcm {
  fun int16ToFloat(pcm: ShortArray, n: Int = pcm.size): FloatArray = FloatArray(n) { pcm[it] / 32768f }

  /** 16-bit little-endian bytes (what JS sends as base64) as samples */
  fun bytesToFloat(bytes: ByteArray): FloatArray {
    val buf = ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN).asShortBuffer()
    return FloatArray(buf.remaining()) { buf.get(it) / 32768f }
  }

  fun floatToInt16Bytes(f: FloatArray): ByteArray {
    val out = ByteBuffer.allocate(f.size * 2).order(ByteOrder.LITTLE_ENDIAN)
    for (x in f) {
      val v = if (x >= 1f) 32767 else if (x <= -1f) -32768 else (if (x < 0) x * 32768f else x * 32767f).roundToInt()
      out.putShort(v.toShort())
    }
    return out.array()
  }

  fun shortsToBytes(s: ShortArray, n: Int = s.size): ByteArray {
    val out = ByteBuffer.allocate(n * 2).order(ByteOrder.LITTLE_ENDIAN)
    for (i in 0 until n) out.putShort(s[i])
    return out.array()
  }

  fun b64(bytes: ByteArray): String = Base64.encodeToString(bytes, Base64.NO_WRAP)
  fun unb64(s: String): ByteArray = Base64.decode(s, Base64.DEFAULT)

  /** RMS in dBFS */
  fun rmsDb(s: FloatArray, from: Int = 0, to: Int = s.size): Double {
    var sum = 0.0
    for (i in from until to) sum += (s[i] * s[i]).toDouble()
    val rms = sqrt(sum / max(1, to - from))
    return 20 * log10(rms + 1e-10)
  }

  /** linear resampling to `rate` (a WAV from elsewhere; the microphone already records at 16 kHz) */
  fun resample(a: Audio, rate: Int): Audio {
    if (a.sampleRate == rate || a.samples.isEmpty()) return a
    val n = (a.samples.size.toLong() * rate / a.sampleRate).toInt()
    val out = FloatArray(n)
    val step = a.sampleRate.toDouble() / rate
    for (i in 0 until n) {
      val x = i * step
      val k = x.toInt()
      val f = (x - k).toFloat()
      val s0 = a.samples[min(k, a.samples.size - 1)]
      val s1 = a.samples[min(k + 1, a.samples.size - 1)]
      out[i] = s0 + (s1 - s0) * f
    }
    return Audio(out, rate)
  }

  /** A PCM WAV file (8/16/24/32-bit integer or 32-bit float, any channels): mono, at its own rate. */
  fun readWav(bytes: ByteArray): Audio {
    val b = ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN)
    require(bytes.size >= 12 && String(bytes, 0, 4) == "RIFF" && String(bytes, 8, 4) == "WAVE") { "not a WAV file" }
    var pos = 12
    var fmt = 1; var channels = 1; var rate = 16000; var bits = 16
    var data: Pair<Int, Int>? = null
    while (pos + 8 <= bytes.size) {
      val id = String(bytes, pos, 4)
      val size = b.getInt(pos + 4)
      val body = pos + 8
      if (id == "fmt ") {
        fmt = b.getShort(body).toInt() and 0xffff
        channels = b.getShort(body + 2).toInt()
        rate = b.getInt(body + 4)
        bits = b.getShort(body + 14).toInt()
        // WAVE_FORMAT_EXTENSIBLE: the real format is in the sub-format GUID's first two bytes
        if (fmt == 0xfffe && size >= 26) fmt = b.getShort(body + 24).toInt() and 0xffff
      } else if (id == "data") {
        data = body to min(size.toLong().let { if (it < 0) Long.MAX_VALUE else it }, (bytes.size - body).toLong()).toInt()
        break
      }
      pos = body + size + (size and 1)
    }
    val (start, len) = data ?: throw IllegalArgumentException("WAV file without data")
    val bytesPer = bits / 8
    val frames = len / (bytesPer * channels)
    val out = FloatArray(frames)
    for (i in 0 until frames) {
      var acc = 0f
      for (c in 0 until channels) {
        val at = start + (i * channels + c) * bytesPer
        acc += when {
          fmt == 3 && bits == 32 -> b.getFloat(at)
          bits == 16 -> b.getShort(at) / 32768f
          bits == 8 -> ((bytes[at].toInt() and 0xff) - 128) / 128f
          bits == 24 -> ((bytes[at].toInt() and 0xff) or ((bytes[at + 1].toInt() and 0xff) shl 8) or (bytes[at + 2].toInt() shl 16)) / 8388608f
          bits == 32 -> b.getInt(at) / 2147483648f
          else -> 0f
        }
      }
      out[i] = acc / channels
    }
    return Audio(out, rate)
  }

  fun readWav(file: File): Audio = readWav(file.readBytes())
}

object Wav {
  /** 16-bit PCM mono WAV */
  fun encode(a: Audio): ByteArray {
    val pcm = Pcm.floatToInt16Bytes(a.samples)
    val b = ByteBuffer.allocate(44 + pcm.size).order(ByteOrder.LITTLE_ENDIAN)
    b.put("RIFF".toByteArray()); b.putInt(36 + pcm.size); b.put("WAVE".toByteArray())
    b.put("fmt ".toByteArray()); b.putInt(16); b.putShort(1); b.putShort(1); b.putInt(a.sampleRate); b.putInt(a.sampleRate * 2); b.putShort(2); b.putShort(16)
    b.put("data".toByteArray()); b.putInt(pcm.size); b.put(pcm)
    return b.array()
  }
}
