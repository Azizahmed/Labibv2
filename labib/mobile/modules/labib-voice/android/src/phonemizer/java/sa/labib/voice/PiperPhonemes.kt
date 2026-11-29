package sa.labib.voice

import com.github.csukuangfj.piper.phonemize.PiperPhonemize
import com.github.csukuangfj.piper.phonemize.piperPhonemizeInitialize
import com.github.csukuangfj.piper.phonemize.piperPhonemizeText
import java.io.File

/**
 * piper-phonemize 1.6.1 (espeak-ng 1.52, GPL-3.0-or-later): the same library, version and espeak-ng-data the desktop
 * runs in WebAssembly, so Nabra reads the same phonemes on both. Its data is the Nabra model's own download.
 */
class PiperPhonemes : Phonemes {
  private var initialized: String? = null

  override val version: String get() = PiperPhonemize.version

  @Synchronized
  override fun phonemize(dataDir: String, text: String, voice: String): List<String>? {
    if (initialized != dataDir) {
      // espeak-ng takes the folder that holds espeak-ng-data (the WebAssembly build's index.js passes that too)
      var ok = piperPhonemizeInitialize(dataDir) > 0
      if (!ok) ok = piperPhonemizeInitialize(File(dataDir, "espeak-ng-data").path) > 0
      if (!ok) throw IllegalStateException("espeak-ng could not read its data in $dataDir")
      initialized = dataDir
    }
    val r = piperPhonemizeText(text, voice) ?: return null
    try {
      return (0 until r.numSentences).map { i ->
        val cps = r.getPhonemes(i)
        String(cps, 0, cps.size)
      }
    } finally {
      r.close()
    }
  }
}
