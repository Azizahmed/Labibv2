package sa.labib.voice

/** TinyASR's functions (../../../../../../tinyasr/jni.c); what the engine says is UTF-8 JSON. `Tiny` is what uses them. */
internal object TinyNative {
  /** this phone's processor has a build of it (arm64-v8a, x86_64), of the version its model files are for */
  val here: Boolean by lazy { try { System.loadLibrary("labib-tinyasr"); version() == 10 } catch (_: Throwable) { false } }

  @JvmStatic external fun version(): Int
  /** the calling thread to the big cores; how many there are (0: can't be told) */
  @JvmStatic external fun bigCores(): Int
  @JvmStatic external fun load(model: ByteArray, vad: ByteArray, threads: Int): Long
  @JvmStatic external fun free(model: Long)
  @JvmStatic external fun sessionNew(model: Long, language: String): Long
  @JvmStatic external fun sessionPush(session: Long, pcm: FloatArray): ByteArray?
  @JvmStatic external fun sessionFinish(session: Long): ByteArray?
  @JvmStatic external fun sessionFree(session: Long)
  @JvmStatic external fun fileNew(model: Long, language: String): Long
  @JvmStatic external fun filePush(file: Long, pcm: FloatArray)
  @JvmStatic external fun fileFinish(file: Long)
  @JvmStatic external fun fileNext(file: Long): ByteArray?
  @JvmStatic external fun fileFree(file: Long)
  @JvmStatic external fun tellerLoad(model: ByteArray, vad: ByteArray): Long
  @JvmStatic external fun tellerFree(teller: Long)
  @JvmStatic external fun tell(teller: Long, pcm: FloatArray, languages: String): ByteArray?
}
