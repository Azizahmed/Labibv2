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
import android.os.Process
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
 * features/voice): TinyASR hears Arabic and English and tells them apart (`Tiny`), sherpa-onnx 2.0.0 the other languages
 * (Cohere Transcribe 2 Nano, `Stt`), Silero VAD v5 says what is speech, and the model files download here with resume and sha256. It reads nothing itself: replies come through the paired computer as WAV
 * or as live PCM and play here. The app carries no espeak-ng (GPL-3.0) and no piper-phonemize (the owner's decision,
 * 2026-12-01). Each kind of hearing runs on a thread of its own. JS (src/platform/voice.ts) drives it; the logic that can be pure is there.
 */
class LabibVoiceModule : Module() {
  private val context: Context get() = appContext.reactContext ?: throw VoiceException("ERR_NO_CONTEXT", "no context")
  private val threads by lazy { Runtime.getRuntime().availableProcessors().coerceIn(1, 4) }
  private val sttExec = Executors.newSingleThreadExecutor { Thread(it, "labib-voice-stt") }
  private val liveExec = Executors.newSingleThreadExecutor { Thread({ Process.setThreadPriority(Process.THREAD_PRIORITY_FOREGROUND); it.run() }, "labib-voice-live") }
  /** recordings and a dictation's second reading: behind the live one, which someone is watching */
  private val secondExec = Executors.newSingleThreadExecutor { Thread({ Process.setThreadPriority(4); it.run() }, "labib-voice-second") }
  private val tellExec = Executors.newSingleThreadExecutor { Thread(it, "labib-voice-tell") }
  private val ioExec = Executors.newCachedThreadPool { Thread(it, "labib-voice-io") }
  private val stt by lazy { Stt(threads) }
  private val tiny = Tiny()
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

  private fun names(x: Any?): List<String> = (x as List<*>).map { it as String }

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
        "tinyasr" to TinyNative.here,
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
        stt.load(o["dir"] as String, (o["language"] as String?) ?: "")
        mapOf("ms" to (SystemClock.elapsedRealtime() - t0).toDouble())
      }
    }

    /** 16 kHz mono 16-bit PCM (base64) as words */
    AsyncFunction("transcribe") { o: Map<String, Any?>, promise: Promise ->
      runOn(sttExec, promise, "ERR_INFERENCE") {
        val pcm = Pcm.bytesToFloat(Pcm.unb64(o["pcm"] as String))
        val t0 = SystemClock.elapsedRealtime()
        val text = stt.transcribe(o["dir"] as String, (o["language"] as String?) ?: "", pcm)
        mapOf("text" to text, "ms" to (SystemClock.elapsedRealtime() - t0).toDouble(), "audioMs" to (pcm.size / 16.0))
      }
    }

    /** a WAV file on the phone (debug builds: the emulator has no voice to hear) as words */
    AsyncFunction("transcribeWav") { o: Map<String, Any?>, promise: Promise ->
      runOn(sttExec, promise, "ERR_INFERENCE") {
        if (!debuggable) throw VoiceException("ERR_DEBUG_ONLY", "debug builds only")
        val a = Pcm.resample(Pcm.readWav(File(o["path"] as String)), STT_RATE)
        val t0 = SystemClock.elapsedRealtime()
        val text = stt.transcribe(o["dir"] as String, (o["language"] as String?) ?: "", a.samples)
        mapOf("text" to text, "ms" to (SystemClock.elapsedRealtime() - t0).toDouble(), "audioMs" to a.durationMs.toDouble())
      }
    }

    AsyncFunction("releaseStt") { promise: Promise -> runOn(sttExec, promise, "ERR_MODEL_LOAD") { stt.release(); null } }

    /* ---------- hearing with TinyASR: `dir`, its folder; `languages`, the likeliest first ---------- */

    AsyncFunction("tinyWarm") { o: Map<String, Any?>, promise: Promise ->
      runOn(liveExec, promise, "ERR_MODEL_LOAD") {
        val t0 = SystemClock.elapsedRealtime()
        tiny.warm(o["dir"] as String, o["language"] as String)
        mapOf("ms" to (SystemClock.elapsedRealtime() - t0).toDouble())
      }
    }

    /** 16 kHz mono 16-bit PCM (base64), or in debug builds a WAV file on the phone (`path`), as the engine's words */
    AsyncFunction("tinyHear") { o: Map<String, Any?>, promise: Promise ->
      runOn(secondExec, promise, "ERR_INFERENCE") {
        val path = o["path"] as String?
        if (path != null && !debuggable) throw VoiceException("ERR_DEBUG_ONLY", "debug builds only")
        val pcm = if (path != null) Pcm.resample(Pcm.readWav(File(path)), STT_RATE).samples else Pcm.bytesToFloat(Pcm.unb64(o["pcm"] as String))
        val t0 = SystemClock.elapsedRealtime()
        val heard = tiny.hear(o["dir"] as String, names(o["languages"]), pcm)
        mapOf("language" to heard.language, "words" to heard.words, "ms" to (SystemClock.elapsedRealtime() - t0).toDouble(), "audioMs" to (pcm.size / 16.0))
      }
    }

    AsyncFunction("tinyTell") { o: Map<String, Any?>, promise: Promise ->
      runOn(tellExec, promise, "ERR_INFERENCE") { tiny.tell(o["dir"] as String, names(o["languages"]), Pcm.bytesToFloat(Pcm.unb64(o["pcm"] as String))) }
    }

    /** a live dictation, by a number of JS's own: open, push what the microphone gives, finish and reread, close */
    AsyncFunction("tinyOpen") { o: Map<String, Any?>, promise: Promise ->
      runOn(liveExec, promise, "ERR_MODEL_LOAD") { tiny.open((o["id"] as Number).toInt(), o["dir"] as String, o["language"] as String); null }
    }
    /** the engine's events (JSON), or null */
    AsyncFunction("tinyPush") { id: Int, b64: String, promise: Promise ->
      val pcm = Pcm.bytesToFloat(Pcm.unb64(b64))
      runOn(liveExec, promise, "ERR_INFERENCE") {
        // after the live reading has it, so the second one never starts before the dictation is open
        val said = tiny.push(id, pcm)
        secondExec.execute { try { tiny.pushSecond(id, pcm) } catch (_: Throwable) { /* the live words are kept then */ } }
        said
      }
    }
    AsyncFunction("tinyFinish") { id: Int, promise: Promise -> runOn(liveExec, promise, "ERR_INFERENCE") { tiny.finish(id) } }
    /** the second reading's words, once it has read everything pushed: ask after `tinyFinish` has answered */
    AsyncFunction("tinyReread") { id: Int, promise: Promise -> runOn(secondExec, promise, "ERR_INFERENCE") { tiny.reread(id) } }
    Function("tinyClose") { id: Int -> liveExec.execute { tiny.close(id, secondExec) } }

    AsyncFunction("tinyRelease") { promise: Promise -> runOn(liveExec, promise, "ERR_MODEL_LOAD") { tiny.release(); null } }

    /* ---------- the computer's readings ---------- */

    /** a WAV (base64: the computer's own reading, `voice.speak` as WAV) kept as a clip */
    AsyncFunction("clipFromWav") { b64: String, promise: Promise ->
      runOn(ioExec, promise, "ERR_AUDIO") { keepClip(Pcm.readWav(Pcm.unb64(b64))) }
    }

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
      liveExec.execute { tiny.release() }
    }
  }
}
