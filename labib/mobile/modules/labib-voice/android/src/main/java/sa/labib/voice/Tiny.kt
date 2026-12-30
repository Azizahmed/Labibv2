package sa.labib.voice

import java.io.File
import java.io.FileNotFoundException
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executor
import java.util.zip.GZIPInputStream

/**
 * Hearing with TinyASR, as the window's live dictation and the computer's voice host do it (labib/packages/dictation):
 * Arabic and English, each with its own model, from the folder of `VOICE_MODEL_SPECS.tinyasr` (gzip files, unpacked as
 * they are loaded). A dictation is read twice at once: live, on `live`'s thread, for the words while they are said, and
 * again with a wider search on `second`'s, for the text that is kept. One model is loaded at a time and shared by both.
 * What the engine says goes to JS as it is (src/core/voice/liveDictation.ts makes the text of it).
 */
class Tiny {
  /** a loaded model, freed when another is wanted and nobody uses it any more */
  private class Held(val key: String, val ptr: Long) { var users = 0; var old = false }

  /** one dictation; `session` belongs to the live thread, `file` and `words` to the second */
  private class Reading(val held: Held, val language: String, val session: Long) {
    var file = 0L
    val words = ArrayList<String>()
    @Volatile var closed = false
  }

  private val lock = Any()
  private var held: Held? = null
  private var teller = 0L
  private var tellerDir: String? = null
  private val readings = ConcurrentHashMap<Int, Reading>()

  private fun unpack(dir: String, name: String): ByteArray {
    val f = File(dir, "$name.gz")
    if (!f.isFile) throw FileNotFoundException("$name is missing")
    return GZIPInputStream(f.inputStream().buffered(1 shl 16)).use { it.readBytes() }
  }

  private fun take(dir: String, language: String): Held = synchronized(lock) {
    val file = FILES[language] ?: throw IllegalArgumentException("no model for $language")
    val key = "$dir/$file"
    held?.takeIf { it.key == key }?.let { it.users++; return it }
    held?.let { it.old = true; if (it.users == 0) TinyNative.free(it.ptr) }
    held = null
    val threads = pinned.get()!!
    Held(key, TinyNative.load(unpack(dir, file), unpack(dir, VAD), threads)).also { it.users = 1; held = it }
  }

  private fun give(h: Held) = synchronized(lock) {
    h.users--
    if (h.old && h.users == 0) TinyNative.free(h.ptr)
  }

  /** the thread it runs on, held to the big cores once; how many of them the model may use */
  private val pinned = object : ThreadLocal<Int>() { override fun initialValue(): Int = TinyNative.bigCores().coerceIn(1, 4) }

  fun warm(dir: String, language: String) { give(take(dir, language)) }

  /* ---------- a whole recording ---------- */

  class Heard(val language: String, val words: List<String>)

  /** what is said, in the likeliest of `languages` (the first when that can't be told): the engine's words, piece by piece */
  fun hear(dir: String, languages: List<String>, pcm: FloatArray): Heard {
    val language = (if (languages.size > 1) tell(dir, languages, pcm) else null) ?: languages.first()
    val h = take(dir, language)
    try {
      val f = TinyNative.fileNew(h.ptr, language)
      try {
        val words = ArrayList<String>()
        TinyNative.filePush(f, FloatArray(QUIET))
        var at = 0
        while (at < pcm.size) {
          val to = minOf(pcm.size, at + PIECE)
          TinyNative.filePush(f, pcm.copyOfRange(at, to))
          drain(f, words)
          at = to
        }
        end(f, words)
        return Heard(language, words)
      } finally { TinyNative.fileFree(f) }
    } finally { give(h) }
  }

  /** which of `languages` is spoken; null when nobody speaks */
  @Synchronized fun tell(dir: String, languages: List<String>, pcm: FloatArray): String? {
    if (tellerDir != dir) {
      if (teller != 0L) TinyNative.tellerFree(teller)
      teller = 0L; tellerDir = null
      teller = TinyNative.tellerLoad(unpack(dir, LID), unpack(dir, VAD))
      tellerDir = dir
    }
    return TinyNative.tell(teller, if (pcm.size > TELL) pcm.copyOf(TELL) else pcm, languages.joinToString(","))?.toString(Charsets.UTF_8)
  }

  /* ---------- a dictation ---------- */

  /** on the live thread */
  fun open(id: Int, dir: String, language: String) {
    val h = take(dir, language)
    try { readings[id] = Reading(h, language, TinyNative.sessionNew(h.ptr, language)) } catch (t: Throwable) { give(h); throw t }
    // the second reading holds the model too, until its own close
    synchronized(lock) { h.users++ }
  }

  /** on the live thread: the engine's events (JSON), null when nothing changed */
  fun push(id: Int, pcm: FloatArray): String? = readings[id]?.takeIf { !it.closed }?.let { TinyNative.sessionPush(it.session, pcm)?.toString(Charsets.UTF_8) }
  fun finish(id: Int): String? = readings[id]?.takeIf { !it.closed }?.let { TinyNative.sessionFinish(it.session)?.toString(Charsets.UTF_8) }

  /** on the second thread */
  fun pushSecond(id: Int, pcm: FloatArray) {
    val r = readings[id]?.takeIf { !it.closed } ?: return
    if (r.file == 0L) { r.file = TinyNative.fileNew(r.held.ptr, r.language); TinyNative.filePush(r.file, FloatArray(QUIET)) }
    TinyNative.filePush(r.file, pcm)
    drain(r.file, r.words)
  }
  fun reread(id: Int): List<String> {
    val r = readings[id]?.takeIf { !it.closed && it.file != 0L } ?: return emptyList()
    end(r.file, r.words)
    return r.words
  }

  /** On the live thread: it is over, whatever still waits its turn. The second thread frees its own half. */
  fun close(id: Int, second: Executor) {
    val r = readings.remove(id) ?: return
    r.closed = true
    TinyNative.sessionFree(r.session)
    give(r.held)
    second.execute { if (r.file != 0L) TinyNative.fileFree(r.file); give(r.held) }
  }

  /** the memory back; a dictation going on keeps its model until it ends */
  fun release() {
    synchronized(lock) { held?.let { it.old = true; if (it.users == 0) TinyNative.free(it.ptr) }; held = null }
    synchronized(this) { if (teller != 0L) TinyNative.tellerFree(teller); teller = 0L; tellerDir = null }
  }

  private fun drain(f: Long, into: MutableList<String>) {
    while (true) into.add((TinyNative.fileNext(f) ?: return).toString(Charsets.UTF_8))
  }
  private fun end(f: Long, into: MutableList<String>) {
    TinyNative.filePush(f, FloatArray(QUIET))
    TinyNative.fileFinish(f)
    drain(f, into)
  }

  companion object {
    /** the model of each language, as labib/packages/dictation/src/packs.ts */
    private val FILES = mapOf("ar" to "ar.tzf", "en" to "en-ru-uk.tzf")
    private const val VAD = "silero_vad.onnx"
    private const val LID = "tinylid.bin"
    /** half a second of quiet around a recording: the engine drops a word that starts or stops with it */
    private const val QUIET = STT_RATE / 2
    private const val PIECE = STT_RATE * 10
    /** the start is enough to tell the language */
    private const val TELL = STT_RATE * 30
  }
}
