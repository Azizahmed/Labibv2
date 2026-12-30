package sa.labib.voice

import com.k2fsa.sherpa.onnx.FeatureConfig
import com.k2fsa.sherpa.onnx.OfflineCohereTranscribeModelConfig
import com.k2fsa.sherpa.onnx.OfflineModelConfig
import com.k2fsa.sherpa.onnx.OfflineRecognizer
import com.k2fsa.sherpa.onnx.OfflineRecognizerConfig
import java.io.File
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/**
 * Speech to text on the phone in the languages TinyASR (`Tiny`) doesn't take: the desktop's voice host (apps/desktop/.../voiceHostCore.ts `transcribe`) in Kotlin, with
 * Cohere Transcribe 2 Nano: the same config, the same cutting of long recordings at
 * their quietest moments and the same silence after each part (so its last words aren't dropped), and the same clean-up
 * of what comes back. One recognizer is kept loaded. Not thread-safe: the module runs it on one thread of its own.
 */
class Stt(private val threads: Int) {
  private var dir: String? = null
  private var recognizer: OfflineRecognizer? = null
  private var language: String = ""

  fun release() {
    recognizer?.release(); recognizer = null
    dir = null
  }

  /** its weights are in the .onnx.data files beside these, found by onnxruntime */
  private fun config(dir: String, language: String): OfflineRecognizerConfig {
    val p = { name: String -> File(dir, name).path }
    val model = OfflineModelConfig(
      cohereTranscribe = OfflineCohereTranscribeModelConfig(encoder = p("encoder.onnx"), decoder = p("decoder.onnx"), language = language.ifEmpty { "en" }, usePunct = true, useItn = true),
      tokens = p("tokens.txt"),
    )
    model.numThreads = threads
    model.provider = "cpu"
    model.debug = false
    return OfflineRecognizerConfig(featConfig = FeatureConfig(sampleRate = STT_RATE, featureDim = 80), modelConfig = model)
  }

  /** the recognizer for the model in `dir`, told the language, loading it when it isn't there yet */
  fun load(dir: String, language: String): OfflineRecognizer {
    val now = recognizer
    if (now != null && this.dir == dir) {
      if (language != this.language) {
        now.setConfig(config(dir, language))
        this.language = language
      }
      return now
    }
    release()
    return OfflineRecognizer(null, config(dir, language)).also {
      recognizer = it
      this.dir = dir
      this.language = language
    }
  }

  fun transcribe(dir: String, language: String, samples: FloatArray): String {
    val rec = load(dir, language)
    if (samples.isEmpty()) return ""
    val texts = ArrayList<String>()
    var start = 0
    for (cut in quietCuts(samples, STT_RATE, PART_SEC, LOOK_SEC) + samples.size) {
      val n = cut - start
      val part = FloatArray(n + pad(n))
      System.arraycopy(samples, start, part, 0, n)
      start = cut
      val stream = rec.createStream()
      try {
        stream.acceptWaveform(part, STT_RATE)
        rec.decode(stream)
        val t = cleanText(rec.getResult(stream).text)
        if (t.isNotEmpty()) texts.add(t)
      } finally {
        stream.release()
      }
    }
    return texts.joinToString(" ")
  }

  companion object {
    const val PART_SEC = 25.0
    const val LOOK_SEC = 3.0
    const val PAD_RATIO = 0.5
    const val PAD_SEC = 0.5
    const val MAX_SEC = 35.0

    fun pad(n: Int, rate: Int = STT_RATE): Int {
      val mx = max(0, (MAX_SEC * rate).toInt() - n)
      return min(mx, max((PAD_SEC * rate).roundToInt(), (n * PAD_RATIO).roundToInt()))
    }

    /** where to cut into parts of at most `maxSec`: the middle of the quietest 20 ms in each part's last `lookSec` */
    fun quietCuts(samples: FloatArray, rate: Int, maxSec: Double, lookSec: Double): List<Int> {
      val mx = (maxSec * rate).toInt()
      val look = (lookSec * rate).toInt()
      val win = max(1, rate / 50)
      val cuts = ArrayList<Int>()
      var start = 0
      while (samples.size - start > mx) {
        val end = start + mx
        var best = end
        var bestEnergy = Double.MAX_VALUE
        var w = end - look
        while (w + win <= end) {
          var e = 0.0
          for (i in w until w + win) e += (samples[i] * samples[i]).toDouble()
          if (e < bestEnergy) { bestEnergy = e; best = w + (win shr 1) }
          w += win
        }
        cuts.add(best)
        start = best
      }
      return cuts
    }

    /** a model's text as words: its `<|…|>` tags and `<unk>` left out */
    fun cleanText(text: String): String = text
      .replace(Regex("<\\|[^|>]*\\|>"), " ")
      .replace(Regex("<unk>", RegexOption.IGNORE_CASE), " ")
      .replace(Regex("\\s+"), " ")
      .trim()
  }
}
