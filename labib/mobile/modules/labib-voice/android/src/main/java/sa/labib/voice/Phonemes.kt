package sa.labib.voice

/**
 * espeak-ng's phonemes, one string per sentence (the desktop's piper-phonemize `phonemizeToString`). The implementation
 * is piper-phonemize 1.6.1's Android library, in its own source set (src/phonemizer), left out of a build made with
 * `-PlabibVoicePhonemizer=false`; then `Phonemes.get()` is null and Nabra Saudi is not available on the phone.
 */
interface Phonemes {
  /** `dataDir`: the folder that holds `espeak-ng-data` (the Nabra model's `piper-phonemize`) */
  fun phonemize(dataDir: String, text: String, voice: String): List<String>?
  val version: String

  companion object {
    @Volatile private var instance: Phonemes? = null
    @Volatile private var tried = false
    var error: String? = null
      private set

    fun get(): Phonemes? {
      if (tried) return instance
      synchronized(this) {
        if (!tried) {
          tried = true
          if (!BuildConfig.PHONEMIZER) { error = "this build leaves espeak-ng out"; return null }
          try {
            instance = Class.forName("sa.labib.voice.PiperPhonemes").getDeclaredConstructor().newInstance() as Phonemes
          } catch (t: Throwable) {
            error = t.message ?: t.toString()
          }
        }
      }
      return instance
    }
  }
}
