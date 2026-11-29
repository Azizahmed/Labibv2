package sa.labib.voice

import com.k2fsa.sherpa.onnx.GenerationConfig
import com.k2fsa.sherpa.onnx.OfflineTts
import com.k2fsa.sherpa.onnx.OfflineTtsConfig
import com.k2fsa.sherpa.onnx.OfflineTtsKokoroModelConfig
import com.k2fsa.sherpa.onnx.OfflineTtsModelConfig
import com.k2fsa.sherpa.onnx.OfflineTtsSupertonicModelConfig
import java.io.File

/**
 * Text to speech on the phone: the desktop's voice host (`voiceHostCore.ts` `speak`) in Kotlin. Supertonic reads text
 * with a language and its denoising passes; Kokoro reads through its lexicon (the text was rewritten in JS with the
 * words it has: kokoroText.ts); Nabra reads espeak-ng's phonemes, given as pieces (nabraText.ts made them in JS).
 * One voice model is kept loaded. Not thread-safe: the module runs it on one thread of its own.
 */
class Tts(private val threads: Int) {
  private var key: String? = null
  private var tts: OfflineTts? = null
  private var lexicon: Pair<String, Set<String>>? = null

  val sampleRate: Int get() = tts?.sampleRate() ?: 0
  val loaded: String? get() = key

  fun release() {
    tts?.release()
    tts = null
    key = null
  }

  private fun model(engine: String, dir: String, variant: String): OfflineTtsModelConfig {
    val p = { name: String -> File(dir, name).path }
    val m = when (engine) {
      // its lexicon only (sherpa-onnx 2 has no espeak-ng): American or British pronunciations
      "kokoro" -> OfflineTtsModelConfig(kokoro = OfflineTtsKokoroModelConfig(model = p("model.onnx"), voices = p("voices.bin"), tokens = p("tokens.txt"), lexicon = p(lexiconName(variant))))
      // no lexicon: every reading comes as phonemes; a voice other than its own has its style pack apart
      "nabra" -> OfflineTtsModelConfig(kokoro = OfflineTtsKokoroModelConfig(model = p("model.onnx"), voices = p(if (variant.isNotEmpty()) "voices-$variant.bin" else "voices.bin"), tokens = p("tokens.txt")))
      else -> OfflineTtsModelConfig(
        supertonic = OfflineTtsSupertonicModelConfig(
          durationPredictor = p("duration_predictor.onnx"),
          textEncoder = p("text_encoder.onnx"),
          vectorEstimator = p("vector_estimator.onnx"),
          vocoder = p("vocoder.onnx"),
          ttsJson = p("tts.json"),
          unicodeIndexer = p("unicode_indexer.bin"),
          voiceStyle = p("voice.bin"),
        ),
      )
    }
    m.numThreads = threads
    m.provider = "cpu"
    m.debug = false
    return m
  }

  fun load(engine: String, dir: String, variant: String) {
    val k = "tts:$engine:$dir:$variant"
    if (key == k) return
    release()
    tts = OfflineTts(null, OfflineTtsConfig(model = model(engine, dir, variant), maxNumSentences = 1))
    key = k
  }

  /** Supertonic and Kokoro: the text (Kokoro's already rewritten with the words its lexicon has) */
  fun speak(engine: String, dir: String, variant: String, text: String, language: String, speakerId: Int, numSteps: Int): Audio {
    load(engine, dir, variant)
    val t = tts ?: throw IllegalStateException("no voice")
    val config = if (engine == "supertonic") GenerationConfig(sid = speakerId, speed = 1f, numSteps = numSteps, extra = mapOf("lang" to language))
      else GenerationConfig(sid = speakerId, speed = 1f)
    val out = t.generateWithConfig(text, config)
    return Audio(out.samples, if (out.sampleRate > 0) out.sampleRate else t.sampleRate())
  }

  /** Nabra: phoneme pieces read one after another into one reading */
  fun speakPhonemes(dir: String, variant: String, pieces: List<String>, speakerId: Int): Audio {
    load("nabra", dir, variant)
    val t = tts ?: throw IllegalStateException("no voice")
    val parts = ArrayList<FloatArray>()
    var rate = t.sampleRate().takeIf { it > 0 } ?: 24_000
    for (piece in pieces) {
      if (piece.isBlank()) continue
      val cps = piece.codePoints().toArray()
      val out = t.generateWithConfig("", GenerationConfig(sid = speakerId, speed = 1f, phonemeCodepoints = arrayOf(cps)))
      if (out.sampleRate > 0) rate = out.sampleRate
      parts.add(out.samples)
    }
    val all = FloatArray(parts.sumOf { it.size })
    var at = 0
    for (p in parts) { System.arraycopy(p, 0, all, at, p.size); at += p.size }
    return Audio(all, rate)
  }

  /** which of these (lowercased) words Kokoro's lexicon has: its lines' first field, as it looks them up */
  fun knownWords(dir: String, variant: String, words: List<String>): List<Boolean> {
    val path = File(dir, lexiconName(variant)).path
    val have = lexicon?.takeIf { it.first == path }?.second ?: run {
      val set = HashSet<String>(300_000)
      File(path).forEachLine { line ->
        val end = line.indexOf(' ')
        if (end > 0) set.add(line.substring(0, end).lowercase())
      }
      lexicon = path to set
      set
    }
    return words.map { have.contains(it) }
  }

  private fun lexiconName(variant: String) = if (variant == "gb") "lexicon-gb-en.txt" else "lexicon-us-en.txt"
}
