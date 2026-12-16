package sa.labib.voice

import android.Manifest
import android.app.ActivityManager
import android.content.Context
import android.content.pm.ApplicationInfo
import android.media.AudioAttributes
import android.media.AudioDeviceInfo
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.os.Build
import android.os.StatFs
import android.os.SystemClock
import com.k2fsa.sherpa.onnx.VersionInfo
import expo.modules.interfaces.permissions.Permissions
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicInteger

private class VoiceException(code: String, message: String) : CodedException(code, message, null)

/**
 * `LabibVoice`: the phone's own speech, as the desktop's voice host and voice mode do it (apps/desktop/.../voiceHostCore.ts,
 * features/voice): sherpa-onnx 2.0.0 hears (each engine of the catalogue) and reads (Supertonic, Kokoro; Nabra only from
 * phonemes it is given), Silero VAD v5 says what is speech, and the model files download here with resume and sha256.
 * The app carries no espeak-ng (GPL-3.0) and no piper-phonemize, so Nabra Saudi reads on the computer (the owner's
 * decision, 2026-12-01). Hearing and reading each run on a thread of their own (so dictation never waits behind a
 * reading), one model loaded on each. JS (src/platform/voice.ts) drives it; the logic that can be pure is there.
 */
class LabibVoiceModule : Module() {
  private val context: Context get() = appContext.reactContext ?: throw VoiceException("ERR_NO_CONTEXT", "no context")
  private val threads by lazy { Runtime.getRuntime().availableProcessors().coerceIn(1, 4) }
  private val sttExec = Executors.newSingleThreadExecutor { Thread(it, "labib-voice-stt") }
  private val lidExec = Executors.newSingleThreadExecutor { Thread(it, "labib-voice-lid") }
  private val ttsExec = Executors.newSingleThreadExecutor { Thread(it, "labib-voice-tts") }
  private val ioExec = Executors.newCachedThreadPool { Thread(it, "labib-voice-io") }
  private val stt by lazy { Stt(threads) }
  private val lid by lazy { Lid(threads) }
  private val tts by lazy { Tts(threads) }
  private val downloads = Downloads()
  private val clips = ConcurrentHashMap<Int, Audio>()
  private val nextClip = AtomicInteger(1)
  private var capture: Capture? = null
  private var player: Player? = null
  private var livePlayer: LiveStreamPlayer? = null
  private var focus: AudioFocusRequest? = null
  private var savedMode: Int? = null

  private fun runOn(exec: java.util.concurrent.Executor, promise: Promise, code: String, block: () -> Any?) {
    exec.execute {
      try {
        promise.resolve(block())
      } catch (e: DownloadError) {
        promise.reject(VoiceException("ERR_DOWNLOAD_${e.code.uppercase()}", e.message ?: e.code))
      } catch (e: CodedException) {
        promise.reject(e)
      } catch (t: Throwable) {
        promise.reject(VoiceException(code, t.message ?: t.toString()))
      }
    }
  }

  private val debuggable: Boolean get() = (context.applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE) != 0

  private fun playerOf(): Player = player ?: Player { clip, state, db ->
    if (state == "end" || state == "error") clips.remove(clip)
    sendEvent("onPlayback", mapOf("clip" to clip, "state" to state, "db" to db))
  }.also { player = it }

  private fun livePlayerOf(): LiveStreamPlayer = livePlayer ?: LiveStreamPlayer { state, db ->
    sendEvent("onLivePlayback", mapOf("state" to state, "db" to db))
  }.also { livePlayer = it }

  private fun keepClip(a: Audio): Map<String, Any> {
    val id = nextClip.getAndIncrement()
    clips[id] = a
    return mapOf("clip" to id, "sampleRate" to a.sampleRate, "durationMs" to a.durationMs)
  }

  /** a call: the loudspeaker, voice communication (echo cancelling) and audio focus; dictation and samples: focus only */
  private fun audioSession(mode: String?) {
    val am = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
    focus?.let { am.abandonAudioFocusRequest(it) }
    focus = null
    if (mode == null) {
      savedMode?.let { m -> try { am.mode = m } catch (_: Throwable) {} }
      savedMode = null
      if (Build.VERSION.SDK_INT >= 31) try { am.clearCommunicationDevice() } catch (_: Throwable) {}
      player?.communication = false
      livePlayer?.communication = false
      return
    }
    val call = mode == "call"
    val attrs = AudioAttributes.Builder()
      .setUsage(if (call) AudioAttributes.USAGE_VOICE_COMMUNICATION else AudioAttributes.USAGE_ASSISTANT)
      .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build()
    val req = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT).setAudioAttributes(attrs).build()
    am.requestAudioFocus(req)
    focus = req
    if (call) {
      if (savedMode == null) savedMode = am.mode
      try { am.mode = AudioManager.MODE_IN_COMMUNICATION } catch (_: Throwable) {}
      // in communication mode the voice goes to the earpiece unless the loudspeaker is picked
      if (Build.VERSION.SDK_INT >= 31) {
        am.availableCommunicationDevices.firstOrNull { it.type == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER }?.let { try { am.setCommunicationDevice(it) } catch (_: Throwable) {} }
      } else {
        @Suppress("DEPRECATION")
        am.isSpeakerphoneOn = true
      }
      playerOf().communication = true
      livePlayerOf().communication = true
    }
  }

  override fun definition() = ModuleDefinition {
    Name("LabibVoice")
    Events("onCapture", "onPlayback", "onLivePlayback", "onDownload", "onCaptureError")

    Function("info") {
      val am = context.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
      val mem = ActivityManager.MemoryInfo().also { am.getMemoryInfo(it) }
      val sherpa = try { VersionInfo.version } catch (t: Throwable) { null }
      mapOf(
        "available" to (sherpa != null),
        "backend" to "sherpa-onnx",
        "sherpaOnnx" to sherpa,
        "onnxruntime" to (try { VersionInfo.onnxruntimeVersion } catch (t: Throwable) { null }),
        "abi" to Build.SUPPORTED_ABIS.firstOrNull(),
        "cores" to Runtime.getRuntime().availableProcessors(),
        "threads" to threads,
        "memoryBytes" to mem.totalMem.toDouble(),
        "model" to "${Build.MANUFACTURER} ${Build.MODEL}",
        "emulator" to (Build.FINGERPRINT.contains("generic") || Build.HARDWARE.contains("ranchu") || Build.PRODUCT.contains("sdk")),
        "debug" to debuggable,
        "modelsRoot" to File(context.filesDir, "voice-models").path,
      )
    }

    /* ---------- files and downloads ---------- */

    AsyncFunction("space") { promise: Promise ->
      runOn(ioExec, promise, "ERR_FILES") {
        val st = StatFs(context.filesDir.path)
        mapOf("free" to st.availableBytes.toDouble(), "total" to st.totalBytes.toDouble())
      }
    }

    AsyncFunction("network") { promise: Promise ->
      runOn(ioExec, promise, "ERR_NETWORK") {
        val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
        val caps = cm.activeNetwork?.let { cm.getNetworkCapabilities(it) }
        mapOf(
          "connected" to (caps?.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) == true),
          "metered" to cm.isActiveNetworkMetered,
          "cellular" to (caps?.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) == true),
          "wifi" to (caps?.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) == true || caps?.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET) == true),
        )
      }
    }

    /** each path's size (-1: missing) and whether a `.part` of it is there (its size) */
    AsyncFunction("stat") { paths: List<String>, promise: Promise ->
      runOn(ioExec, promise, "ERR_FILES") {
        paths.map { p ->
          val f = File(p)
          val part = File("$p.part")
          mapOf("size" to (if (f.isFile) f.length().toDouble() else -1.0), "part" to (if (part.isFile) part.length().toDouble() else -1.0))
        }
      }
    }

    AsyncFunction("readText") { path: String, promise: Promise ->
      runOn(ioExec, promise, "ERR_FILES") { File(path).takeIf { it.isFile }?.readText() }
    }

    AsyncFunction("writeText") { path: String, text: String, promise: Promise ->
      runOn(ioExec, promise, "ERR_FILES") { File(path).also { it.parentFile?.mkdirs() }.writeText(text); null }
    }

    AsyncFunction("remove") { path: String, promise: Promise ->
      runOn(ioExec, promise, "ERR_FILES") { File(path).deleteRecursively() }
    }

    /** bytes under a folder (its .part files too) */
    AsyncFunction("usage") { path: String, promise: Promise ->
      runOn(ioExec, promise, "ERR_FILES") { File(path).walkTopDown().filter { it.isFile }.sumOf { it.length() }.toDouble() }
    }

    AsyncFunction("sha256") { path: String, promise: Promise ->
      runOn(ioExec, promise, "ERR_FILES") { Downloads.sha256(File(path)) }
    }

    /** one file to `dest`, resumed from its `.part`, checked by sha256; progress as `onDownload` {id, have} */
    AsyncFunction("download") { o: Map<String, Any?>, promise: Promise ->
      val id = o["id"] as String
      runOn(ioExec, promise, "ERR_DOWNLOAD") {
        var last = 0L
        downloads.fetch(id, o["url"] as String, File(o["dest"] as String), (o["bytes"] as Number).toLong(), o["sha256"] as String) { have ->
          val now = SystemClock.elapsedRealtime()
          if (now - last >= 250) { last = now; sendEvent("onDownload", mapOf("id" to id, "have" to have.toDouble())) }
        }
        true
      }
    }

    Function("cancelDownload") { id: String -> downloads.cancel(id) }

    /* ---------- hearing ---------- */

    AsyncFunction("warmStt") { o: Map<String, Any?>, promise: Promise ->
      runOn(sttExec, promise, "ERR_MODEL_LOAD") {
        val t0 = SystemClock.elapsedRealtime()
        stt.load(o["engine"] as String, o["dir"] as String, (o["language"] as String?) ?: "")
        mapOf("ms" to (SystemClock.elapsedRealtime() - t0).toDouble())
      }
    }

    /** 16 kHz mono 16-bit PCM (base64) as words */
    AsyncFunction("transcribe") { o: Map<String, Any?>, promise: Promise ->
      runOn(sttExec, promise, "ERR_INFERENCE") {
        val pcm = Pcm.bytesToFloat(Pcm.unb64(o["pcm"] as String))
        val t0 = SystemClock.elapsedRealtime()
        val text = stt.transcribe(o["engine"] as String, o["dir"] as String, (o["language"] as String?) ?: "", pcm, ((o["leadMs"] as Number?) ?: 0).toInt())
        mapOf("text" to text, "ms" to (SystemClock.elapsedRealtime() - t0).toDouble(), "audioMs" to (pcm.size / 16.0))
      }
    }

    /** a WAV file on the phone (debug builds: the emulator has no voice to hear) as words */
    AsyncFunction("transcribeWav") { o: Map<String, Any?>, promise: Promise ->
      runOn(sttExec, promise, "ERR_INFERENCE") {
        if (!debuggable) throw VoiceException("ERR_DEBUG_ONLY", "debug builds only")
        val a = Pcm.resample(Pcm.readWav(File(o["path"] as String)), STT_RATE)
        val t0 = SystemClock.elapsedRealtime()
        val text = stt.transcribe(o["engine"] as String, o["dir"] as String, (o["language"] as String?) ?: "", a.samples, ((o["leadMs"] as Number?) ?: 0).toInt())
        mapOf("text" to text, "ms" to (SystemClock.elapsedRealtime() - t0).toDouble(), "audioMs" to a.durationMs.toDouble())
      }
    }

    AsyncFunction("releaseStt") { promise: Promise -> runOn(sttExec, promise, "ERR_MODEL_LOAD") { stt.release(); null } }

    AsyncFunction("detectLanguage") { o: Map<String, Any?>, promise: Promise ->
      runOn(lidExec, promise, "ERR_INFERENCE") {
        val dir = (o["dir"] as String?) ?: throw VoiceException("ERR_INFERENCE", "missing LID dir")
        val pcm = Pcm.bytesToFloat(Pcm.unb64(o["pcm"] as String))
        val t0 = SystemClock.elapsedRealtime()
        val lang = lid.detect(dir, pcm)
        mapOf("language" to lang, "ms" to (SystemClock.elapsedRealtime() - t0).toDouble())
      }
    }

    AsyncFunction("releaseLid") { promise: Promise -> runOn(lidExec, promise, "ERR_MODEL_LOAD") { lid.release(); null } }

    /* ---------- reading ---------- */

    AsyncFunction("warmTts") { o: Map<String, Any?>, promise: Promise ->
      runOn(ttsExec, promise, "ERR_MODEL_LOAD") {
        val t0 = SystemClock.elapsedRealtime()
        tts.load(o["engine"] as String, o["dir"] as String, (o["variant"] as String?) ?: "")
        mapOf("ms" to (SystemClock.elapsedRealtime() - t0).toDouble(), "sampleRate" to tts.sampleRate)
      }
    }

    /** a reading made and kept (a clip id) until it is played or dropped */
    AsyncFunction("synthesize") { o: Map<String, Any?>, promise: Promise ->
      runOn(ttsExec, promise, "ERR_INFERENCE") {
        val engine = o["engine"] as String
        val dir = o["dir"] as String
        val variant = (o["variant"] as String?) ?: ""
        val speakerId = ((o["speakerId"] as Number?) ?: 0).toInt()
        val t0 = SystemClock.elapsedRealtime()
        @Suppress("UNCHECKED_CAST")
        val pieces = o["phonemes"] as List<String>?
        val audio = if (pieces != null) tts.speakPhonemes(dir, variant, pieces, speakerId)
          else tts.speak(engine, dir, variant, o["text"] as String, (o["language"] as String?) ?: "en", speakerId, ((o["numSteps"] as Number?) ?: 8).toInt())
        keepClip(audio) + mapOf("ms" to (SystemClock.elapsedRealtime() - t0).toDouble())
      }
    }

    /** which of these lowercased words Kokoro's lexicon has (kokoroText.ts asks before a reading) */
    AsyncFunction("knownWords") { o: Map<String, Any?>, promise: Promise ->
      runOn(ttsExec, promise, "ERR_FILES") {
        @Suppress("UNCHECKED_CAST")
        tts.knownWords(o["dir"] as String, (o["variant"] as String?) ?: "us", o["words"] as List<String>)
      }
    }

    /** a WAV (base64: the computer's own reading, `voice.speak` as WAV) kept as a clip */
    AsyncFunction("clipFromWav") { b64: String, promise: Promise ->
      runOn(ioExec, promise, "ERR_AUDIO") { keepClip(Pcm.readWav(Pcm.unb64(b64))) }
    }

    /** a clip as 16-bit PCM WAV at its rate (debug: a reading saved for a check off the phone) */
    AsyncFunction("saveClip") { clip: Int, path: String, promise: Promise ->
      runOn(ioExec, promise, "ERR_AUDIO") {
        val a = clips[clip] ?: throw VoiceException("ERR_NO_CLIP", "no such clip")
        File(path).writeBytes(Wav.encode(a))
        path
      }
    }

    AsyncFunction("releaseTts") { promise: Promise -> runOn(ttsExec, promise, "ERR_MODEL_LOAD") { tts.release(); null } }

    /* ---------- playback ---------- */

    /** play a clip after those queued (`onPlayback` start / level / end) */
    Function("play") { clip: Int ->
      val a = clips[clip] ?: throw VoiceException("ERR_NO_CLIP", "no such clip")
      playerOf().play(clip, a)
    }
    Function("dropClip") { clip: Int -> clips.remove(clip); Unit }
    Function("stopPlayback") { player?.stop(); Unit }
    Function("duck") { on: Boolean -> player?.duck(on); Unit }
    Function("enqueueLivePcm") { pcm: String, sampleRate: Int -> livePlayerOf().enqueue(pcm, sampleRate); Unit }
    Function("flushLivePlayback") { livePlayer?.flush(); Unit }

    /* ---------- the microphone ---------- */

    AsyncFunction("micPermission") { ask: Boolean, promise: Promise ->
      val perms = appContext.permissions
      if (perms == null) { promise.reject(VoiceException("ERR_PERMISSIONS", "no permissions manager")); return@AsyncFunction }
      if (ask) Permissions.askForPermissionsWithPermissionsManager(perms, promise, Manifest.permission.RECORD_AUDIO)
      else Permissions.getPermissionsWithPermissionsManager(perms, promise, Manifest.permission.RECORD_AUDIO)
    }

    /** mode: 'call' | 'dictation'; `wav`: a WAV file instead of the microphone (debug builds) */
    AsyncFunction("startCapture") { o: Map<String, Any?>, promise: Promise ->
      try {
        val mode = (o["mode"] as String?) ?: "dictation"
        val wav = o["wav"] as String?
        if (wav != null && !debuggable) throw VoiceException("ERR_DEBUG_ONLY", "debug builds only")
        audioSession(mode)
        val c = capture ?: Capture({ pcm, probs, db ->
          sendEvent("onCapture", mapOf("pcm" to Pcm.b64(Pcm.shortsToBytes(pcm)), "probs" to probs?.map { it.toDouble() }, "db" to db))
        }, { msg -> sendEvent("onCaptureError", mapOf("message" to msg)) }).also { capture = it }
        c.start(mode, wav, (o["vad"] as Boolean?) ?: true, o["vadPath"] as String?)
        promise.resolve(true)
      } catch (e: CodedException) {
        promise.reject(e)
      } catch (t: Throwable) {
        promise.reject(VoiceException("ERR_MIC", t.message ?: t.toString()))
      }
    }

    Function("stopCapture") {
      capture?.stop()
      Unit
    }

    /** the call or dictation is over: the audio mode and focus go back */
    Function("endSession") {
      capture?.stop()
      livePlayer?.flush()
      audioSession(null)
      Unit
    }

    OnDestroy {
      capture?.release()
      player?.stop()
      livePlayer?.release()
      sttExec.execute { stt.release() }
      lidExec.execute { lid.release() }
      ttsExec.execute { tts.release() }
    }
  }
}
