package sa.labib.voice

import com.k2fsa.sherpa.onnx.FeatureConfig
import com.k2fsa.sherpa.onnx.OfflineCohereTranscribeModelConfig
import com.k2fsa.sherpa.onnx.OfflineModelConfig
import com.k2fsa.sherpa.onnx.OfflineNemoEncDecCtcModelConfig
import com.k2fsa.sherpa.onnx.OfflineQwen3AsrModelConfig
import com.k2fsa.sherpa.onnx.OfflineRecognizer
import com.k2fsa.sherpa.onnx.OfflineRecognizerConfig
import com.k2fsa.sherpa.onnx.OfflineSenseVoiceModelConfig
import com.k2fsa.sherpa.onnx.OfflineTransducerModelConfig
import com.k2fsa.sherpa.onnx.OfflineWhisperModelConfig
import com.k2fsa.sherpa.onnx.OnlineModelConfig
import com.k2fsa.sherpa.onnx.OnlineRecognizer
import com.k2fsa.sherpa.onnx.OnlineRecognizerConfig
import com.k2fsa.sherpa.onnx.OnlineTransducerModelConfig
import java.io.File
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/**
 * Speech to text on the phone: the desktop's voice host (apps/desktop/.../voiceHostCore.ts `transcribe`) in Kotlin,
 * with the same engine configs, the same cutting of long recordings at their quietest moments and the same silence
 * after Whisper's and Cohere's parts (so their last words aren't dropped), and the same clean-up of what comes back.
 * One recognizer is kept loaded; asking for another drops it first (two speech models at once take too much memory).
 * Not thread-safe: the module runs it on one thread of its own.
 */
class Stt(private val threads: Int) {
  private var key: String? = null
  private var offline: OfflineRecognizer? = null
  private var online: OnlineRecognizer? = null
  private var language: String = ""

  val loaded: String? get() = key

  fun release() {
    offline?.release(); offline = null
    online?.release(); online = null
    key = null
  }

  private fun config(engine: String, dir: String, language: String): OfflineRecognizerConfig {
    val feat = FeatureConfig(sampleRate = STT_RATE, featureDim = 80)
    val tokens = File(dir, "tokens.txt").path
    val p = { name: String -> File(dir, name).path }
    val model = when (engine) {
      "nemo-ctc" -> OfflineModelConfig(nemo = OfflineNemoEncDecCtcModelConfig(model = p("model.int8.onnx")), tokens = tokens)
      "whisper" -> OfflineModelConfig(
        whisper = OfflineWhisperModelConfig(encoder = p("turbo-encoder.int8.onnx"), decoder = p("turbo-decoder.int8.onnx"), language = language, task = "transcribe", tailPaddings = -1),
        tokens = p("turbo-tokens.txt"),
      )
      // its weights are in encoder.int8.onnx.data beside it, found by onnxruntime. Cohere Transcribe 2 Nano (the hearing
      // people get, items 76 and 77) names its files encoder.onnx and decoder.onnx (int4, weights in .onnx.data): those
      // when they are there, as the desktop does (voiceHostCore.ts). NOT TRIED ON A REAL PHONE YET.
      "cohere" -> {
        val nano = File(dir, "encoder.onnx").exists()
        OfflineModelConfig(cohereTranscribe = OfflineCohereTranscribeModelConfig(encoder = p(if (nano) "encoder.onnx" else "encoder.int8.onnx"), decoder = p(if (nano) "decoder.onnx" else "decoder.int8.onnx"), language = language.ifEmpty { "en" }, usePunct = true, useItn = true), tokens = tokens)
      }
      "qwen3" -> OfflineModelConfig(qwen3Asr = OfflineQwen3AsrModelConfig(convFrontend = p("conv_frontend.onnx"), encoder = p("encoder.int8.onnx"), decoder = p("decoder.int8.onnx"), tokenizer = p("tokenizer")))
      "sense-voice" -> OfflineModelConfig(senseVoice = OfflineSenseVoiceModelConfig(model = p("model.int8.onnx"), language = language.ifEmpty { "auto" }, useInverseTextNormalization = true), tokens = tokens)
      else -> OfflineModelConfig(
        transducer = OfflineTransducerModelConfig(encoder = p("encoder.int8.onnx"), decoder = p("decoder.int8.onnx"), joiner = p("joiner.int8.onnx")),
        tokens = tokens,
        modelType = "nemo_transducer",
      )
    }
    model.numThreads = threads
    model.provider = "cpu"
    model.debug = false
    return OfflineRecognizerConfig(featConfig = feat, modelConfig = model)
  }

  /** the recognizer for this model, loading it (dropping what was loaded) when it isn't the current one */
  fun load(engine: String, dir: String, language: String) {
    val k = "stt:$engine:$dir"
    // a streaming model takes its language per stream; the others in their config
    val lang = if (takesLanguage(engine) && engine != "nemo-streaming") language else ""
    if (key == k) {
      if (lang != this.language && offline != null) {
        offline!!.setConfig(config(engine, dir, lang))
        this.language = lang
      }
      return
    }
    release()
    if (engine == "nemo-streaming") {
      val cfg = OnlineRecognizerConfig(
        featConfig = FeatureConfig(sampleRate = STT_RATE, featureDim = 80),
        modelConfig = OnlineModelConfig(
          transducer = OnlineTransducerModelConfig(encoder = File(dir, "encoder.int8.onnx").path, decoder = File(dir, "decoder.int8.onnx").path, joiner = File(dir, "joiner.int8.onnx").path),
          tokens = File(dir, "tokens.txt").path, numThreads = threads, provider = "cpu",
        ),
        decodingMethod = "greedy_search",
        enableEndpoint = false,
      )
      online = OnlineRecognizer(null, cfg)
    } else {
      offline = OfflineRecognizer(null, config(engine, dir, lang))
    }
    key = k
    this.language = lang
  }

  fun transcribe(engine: String, dir: String, language: String, input: FloatArray, leadMs: Int): String {
    load(engine, dir, language)
    var samples = input
    if (samples.isEmpty()) return ""
    // some models were trained (and scored) with a little silence before the words (Underdog Bark: 0.25 s)
    if (leadMs > 0) {
      val lead = FloatArray((leadMs / 1000.0 * STT_RATE).roundToInt() + samples.size)
      System.arraycopy(samples, 0, lead, lead.size - samples.size, samples.size)
      samples = lead
    }
    if (engine == "nemo-streaming") return streamed(samples, language)
    val parts = ArrayList<FloatArray>()
    when (engine) {
      "whisper" -> {
        var start = 0
        for (cut in quietCuts(samples, STT_RATE, WHISPER_PART_SEC, WHISPER_LOOK_SEC) + samples.size) {
          val n = cut - start
          val part = FloatArray(n + whisperPad(n))
          System.arraycopy(samples, start, part, 0, n)
          parts.add(part)
          start = cut
        }
      }
      "cohere", "qwen3", "sense-voice" -> {
        var start = 0
        for (cut in quietCuts(samples, STT_RATE, LONG_PART_SEC, WHISPER_LOOK_SEC) + samples.size) {
          val n = cut - start
          val part = FloatArray(n + if (engine == "cohere") coherePad(n) else 0)
          System.arraycopy(samples, start, part, 0, n)
          parts.add(part)
          start = cut
        }
      }
      else -> parts.add(samples)
    }
    val rec = offline ?: throw IllegalStateException("no recognizer")
    val texts = ArrayList<String>()
    for (part in parts) {
      val stream = rec.createStream()
      try {
        stream.acceptWaveform(part, STT_RATE)
        rec.decode(stream)
        var t = cleanText(rec.getResult(stream).text)
        // SenseVoice writes English in capitals
        if (engine == "sense-voice") t = unshout(t)
        if (t.isNotEmpty()) texts.add(t)
      } finally {
        stream.release()
      }
    }
    return texts.joinToString(" ")
  }

  /** a whole recording through a streaming model: fed at once, then quiet so its last chunk comes out */
  private fun streamed(samples: FloatArray, language: String): String {
    val rec = online ?: throw IllegalStateException("no recognizer")
    val stream = rec.createStream()
    try {
      stream.setOption("language", language.ifEmpty { "auto" })
      stream.acceptWaveform(samples, STT_RATE)
      stream.acceptWaveform(FloatArray((STREAMING_TAIL_SEC * STT_RATE).roundToInt()), STT_RATE)
      stream.inputFinished()
      while (rec.isReady(stream)) rec.decode(stream)
      return cleanText(rec.getResult(stream).text)
    } finally {
      stream.release()
    }
  }

  companion object {
    const val WHISPER_PART_SEC = 9.0
    const val WHISPER_LOOK_SEC = 3.0
    const val WHISPER_PAD_RATIO = 2.0
    const val WHISPER_PAD_SEC = 0.5
    const val WHISPER_MAX_SEC = 29.5
    const val LONG_PART_SEC = 25.0
    const val COHERE_PAD_RATIO = 0.5
    const val COHERE_MAX_SEC = 35.0
    const val STREAMING_TAIL_SEC = 1.5

    fun takesLanguage(engine: String) = engine == "whisper" || engine == "cohere" || engine == "sense-voice" || engine == "nemo-streaming"

    fun whisperPad(n: Int, rate: Int = STT_RATE): Int {
      val mx = max(0, (WHISPER_MAX_SEC * rate).toInt() - n)
      return min(mx, max((WHISPER_PAD_SEC * rate).roundToInt(), (n * WHISPER_PAD_RATIO).roundToInt()))
    }

    fun coherePad(n: Int, rate: Int = STT_RATE): Int {
      val mx = max(0, (COHERE_MAX_SEC * rate).toInt() - n)
      return min(mx, max((WHISPER_PAD_SEC * rate).roundToInt(), (n * COHERE_PAD_RATIO).roundToInt()))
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

    /** a model's text as words: SenseVoice's and Qwen3-ASR's tags, Nemotron's language tag, `<unk>` */
    fun cleanText(text: String): String = text
      .replace(Regex("<\\|[^|>]*\\|>"), " ")
      .replace(Regex("^\\s*language\\s+[A-Za-z]+\\s*<asr_text>", RegexOption.IGNORE_CASE), " ")
      .replace(Regex("</?asr_text>", RegexOption.IGNORE_CASE), " ")
      .replace(Regex("<unk>", RegexOption.IGNORE_CASE), " ")
      .replace(Regex("<[a-z]{2,3}(?:-[A-Za-z]{2,4})?>"), " ")
      .replace(Regex("\\s+"), " ")
      .trim()

    /** Latin text all in capitals written as a sentence is ("HELLO THERE. I AM" -> "Hello there. I am") */
    fun unshout(text: String): String {
      if (!Regex("[A-Z].*[A-Z].*[A-Z]").containsMatchIn(text) || Regex("[a-z]").containsMatchIn(text)) return text
      return text.lowercase()
        .replace(Regex("(^|[.?!]\\s+)([a-z])")) { it.groupValues[1] + it.groupValues[2].uppercase() }
        .replace(Regex("\\bi\\b(?!['’][a-z]{3})"), "I")
    }
  }
}
