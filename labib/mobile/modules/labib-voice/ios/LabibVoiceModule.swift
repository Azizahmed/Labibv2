import AVFoundation
import ExpoModulesCore
import Foundation
import Network
import Speech
import UIKit

internal final class LVException: Exception, @unchecked Sendable {
  private let errCode: String
  private let errReason: String

  init(_ code: String, _ reason: String) {
    self.errCode = code
    self.errReason = reason
    super.init()
  }

  override var code: String { errCode }
  override var reason: String { errReason }
}

struct LVDownloadReq: Record {
  @Field var id: String = ""
  @Field var url: String = ""
  @Field var dest: String = ""
  @Field var bytes: Double = 0
  @Field var sha256: String = ""
}

struct LVSttWarmReq: Record {
  @Field var engine: String = ""
  @Field var dir: String = ""
  @Field var language: String?
}

struct LVTranscribeReq: Record {
  @Field var engine: String = ""
  @Field var dir: String = ""
  @Field var language: String?
  @Field var pcm: String = ""
  @Field var leadMs: Int?
}

struct LVTranscribeWavReq: Record {
  @Field var engine: String = ""
  @Field var dir: String = ""
  @Field var language: String?
  @Field var path: String = ""
  @Field var leadMs: Int?
}

struct LVLidReq: Record {
  @Field var dir: String?
  @Field var pcm: String = ""
  @Field var fallback: String?
}

struct LVTtsWarmReq: Record {
  @Field var engine: String = ""
  @Field var dir: String = ""
  @Field var variant: String?
}

struct LVSynthesizeReq: Record {
  @Field var engine: String = ""
  @Field var dir: String = ""
  @Field var variant: String?
  @Field var speakerId: Int = 0
  @Field var text: String?
  @Field var language: String?
  @Field var numSteps: Int?
  @Field var phonemes: [String]?
}

struct LVKnownWordsReq: Record {
  @Field var dir: String = ""
  @Field var variant: String?
  @Field var words: [String] = []
}

struct LVCaptureReq: Record {
  @Field var mode: String = "dictation"
  @Field var wav: String?
  @Field var vad: Bool?
  @Field var vadPath: String?
}

public final class LabibVoiceModule: Module {
  private let sttQueue = DispatchQueue(label: "sa.labib.voice.stt", qos: .userInitiated)
  private let lidQueue = DispatchQueue(label: "sa.labib.voice.lid", qos: .userInitiated)
  private let ioQueue = DispatchQueue(label: "sa.labib.voice.io", qos: .utility, attributes: .concurrent)

  private lazy var stt = LVCoreMLStt()
  private lazy var lid = LVLangDetect()
  private lazy var downloads = LVDownloads()
  private var capture: LVCapture?
  private var player: LVPlayer?
  private var livePlayer: LVLivePlayer?
  private var clips = [Int: LVClip]()
  private var nextClip = 1
  private let clipLock = NSLock()

  private var isDebugBuild: Bool {
    #if DEBUG
    return true
    #else
    return false
    #endif
  }

  private var isSimulator: Bool {
    #if targetEnvironment(simulator)
    return true
    #else
    return false
    #endif
  }

  private var modelsRootURL: URL {
    let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first
      ?? FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first!
    let dir = base.appendingPathComponent("voice-models", isDirectory: true)
    try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    return dir
  }

  private func keepClip(_ clip: LVClip) -> [String: Any] {
    clipLock.lock()
    let id = nextClip
    nextClip += 1
    clips[id] = clip
    clipLock.unlock()
    return ["clip": id, "sampleRate": clip.sampleRate, "durationMs": clip.durationMs]
  }

  private func playerOf() -> LVPlayer {
    if let p = player { return p }
    let p = LVPlayer { [weak self] clipId, state, db in
      guard let self else { return }
      if state == "end" || state == "error" {
        self.clipLock.lock()
        self.clips.removeValue(forKey: clipId)
        self.clipLock.unlock()
      }
      self.sendEvent("onPlayback", ["clip": clipId, "state": state, "db": db])
    }
    player = p
    return p
  }

  private func livePlayerOf() -> LVLivePlayer {
    if let p = livePlayer { return p }
    let p = LVLivePlayer { [weak self] state, db in
      self?.sendEvent("onLivePlayback", ["state": state, "db": db])
    }
    livePlayer = p
    return p
  }

  private func configureAudioSession(mode: String?) throws {
    let session = AVAudioSession.sharedInstance()
    guard let mode else {
      try? session.setActive(false, options: .notifyOthersOnDeactivation)
      return
    }
    let isCall = mode == "call"
    var opts: AVAudioSession.CategoryOptions = [.allowBluetooth]
    if isCall { opts.insert(.defaultToSpeaker) }
    try session.setCategory(.playAndRecord, mode: isCall ? .voiceChat : .measurement, options: opts)
    try? session.setPreferredSampleRate(16000)
    try session.setActive(true)
  }

  public func definition() -> ModuleDefinition {
    Name("LabibVoice")
    Events("onCapture", "onPlayback", "onLivePlayback", "onDownload", "onCaptureError")

    Function("info") {
      [
        "available": true,
        "backend": "coreml",
        "sherpaOnnx": NSNull(),
        "onnxruntime": NSNull(),
        "abi": "arm64",
        "cores": ProcessInfo.processInfo.activeProcessorCount,
        "threads": min(4, max(1, ProcessInfo.processInfo.activeProcessorCount)),
        "memoryBytes": Double(ProcessInfo.processInfo.physicalMemory),
        "model": UIDevice.current.model,
        "emulator": self.isSimulator,
        "debug": self.isDebugBuild,
        "modelsRoot": self.modelsRootURL.path,
      ] as [String: Any]
    }

    AsyncFunction("space") { () -> [String: Double] in
      let url = self.modelsRootURL
      let vals = try url.resourceValues(forKeys: [.volumeAvailableCapacityForImportantUsageKey, .volumeTotalCapacityKey])
      return [
        "free": Double(vals.volumeAvailableCapacityForImportantUsage ?? 0),
        "total": Double(vals.volumeTotalCapacity ?? 0),
      ]
    }.runOnQueue(ioQueue)

    AsyncFunction("network") { (promise: Promise) in
      let monitor = NWPathMonitor()
      let q = DispatchQueue(label: "sa.labib.voice.net")
      let lock = NSLock()
      var settled = false
      monitor.pathUpdateHandler = { path in
        lock.lock()
        guard !settled else { lock.unlock(); return }
        settled = true
        lock.unlock()
        monitor.cancel()
        promise.resolve([
          "connected": path.status == .satisfied,
          "metered": path.isExpensive,
          "cellular": path.usesInterfaceType(.cellular),
          "wifi": path.usesInterfaceType(.wifi) || path.usesInterfaceType(.wiredEthernet),
        ])
      }
      monitor.start(queue: q)
      q.asyncAfter(deadline: .now() + 2.0) {
        lock.lock()
        guard !settled else { lock.unlock(); return }
        settled = true
        lock.unlock()
        monitor.cancel()
        promise.resolve(["connected": true, "metered": false, "cellular": false, "wifi": true])
      }
    }

    AsyncFunction("stat") { (paths: [String]) -> [[String: Double]] in
      let fm = FileManager.default
      return paths.map { p in
        let sz = (try? fm.attributesOfItem(atPath: p)[.size] as? Int64).map(Double.init) ?? -1.0
        let part = (try? fm.attributesOfItem(atPath: p + ".part")[.size] as? Int64).map(Double.init) ?? -1.0
        return ["size": sz, "part": part]
      }
    }.runOnQueue(ioQueue)

    AsyncFunction("readText") { (path: String) -> String? in
      guard FileManager.default.fileExists(atPath: path) else { return nil }
      return try String(contentsOfFile: path, encoding: .utf8)
    }.runOnQueue(ioQueue)

    AsyncFunction("writeText") { (path: String, text: String) -> NSNull in
      let url = URL(fileURLWithPath: path)
      try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
      try text.write(to: url, atomically: true, encoding: .utf8)
      return NSNull()
    }.runOnQueue(ioQueue)

    AsyncFunction("remove") { (path: String) -> Bool in
      let fm = FileManager.default
      if !fm.fileExists(atPath: path) { return true }
      try fm.removeItem(atPath: path)
      return true
    }.runOnQueue(ioQueue)

    AsyncFunction("usage") { (path: String) -> Double in
      let fm = FileManager.default
      let root = URL(fileURLWithPath: path)
      guard let enumr = fm.enumerator(at: root, includingPropertiesForKeys: [.isRegularFileKey, .fileSizeKey]) else { return 0.0 }
      var total: Int64 = 0
      for case let url as URL in enumr {
        let vals = try? url.resourceValues(forKeys: [.isRegularFileKey, .fileSizeKey])
        if vals?.isRegularFile == true { total += Int64(vals?.fileSize ?? 0) }
      }
      return Double(total)
    }.runOnQueue(ioQueue)

    AsyncFunction("sha256") { (path: String) -> String in
      try LVDownloads.sha256(url: URL(fileURLWithPath: path))
    }.runOnQueue(ioQueue)

    AsyncFunction("download") { (req: LVDownloadReq, promise: Promise) in
      guard let url = URL(string: req.url) else {
        promise.reject(LVException("ERR_DOWNLOAD_HTTP", "invalid URL"))
        return
      }
      Task {
        var lastEmit: TimeInterval = 0
        do {
          try await self.downloads.fetch(
            id: req.id,
            url: url,
            dest: URL(fileURLWithPath: req.dest),
            bytes: Int64(req.bytes),
            sha256: req.sha256
          ) { have in
            let now = CFAbsoluteTimeGetCurrent()
            if now - lastEmit >= 0.25 {
              lastEmit = now
              self.sendEvent("onDownload", ["id": req.id, "have": Double(have)])
            }
          }
          promise.resolve(true)
        } catch let e as LVDownloadError {
          promise.reject(LVException("ERR_DOWNLOAD_\(e.code.uppercased())", e.message))
        } catch {
          promise.reject(LVException("ERR_DOWNLOAD_UNKNOWN", error.localizedDescription))
        }
      }
    }

    Function("cancelDownload") { (id: String) in
      self.downloads.cancel(id: id)
    }

    AsyncFunction("warmStt") { (req: LVSttWarmReq) -> [String: Double] in
      let t0 = CFAbsoluteTimeGetCurrent()
      try self.stt.load(dir: req.dir)
      return ["ms": (CFAbsoluteTimeGetCurrent() - t0) * 1000.0]
    }.runOnQueue(sttQueue)

    AsyncFunction("transcribe") { (req: LVTranscribeReq) -> [String: Any] in
      let samples = LVAudioCodec.base64ToFloat(req.pcm)
      let t0 = CFAbsoluteTimeGetCurrent()
      let text = try self.stt.transcribe(
        dir: req.dir,
        language: req.language ?? "en",
        samples: samples,
        leadMs: req.leadMs ?? 0
      )
      return [
        "text": text,
        "ms": (CFAbsoluteTimeGetCurrent() - t0) * 1000.0,
        "audioMs": Double(samples.count) / 16.0,
      ]
    }.runOnQueue(sttQueue)

    AsyncFunction("transcribeWav") { (req: LVTranscribeWavReq) -> [String: Any] in
      guard self.isDebugBuild else { throw LVException("ERR_DEBUG_ONLY", "debug builds only") }
      let data = try Data(contentsOf: URL(fileURLWithPath: req.path))
      let clip = try LVAudioCodec.decodeWav(data)
      let resampled = LVCapture.resample(clip.samples, from: clip.sampleRate, to: 16000)
      let t0 = CFAbsoluteTimeGetCurrent()
      let text = try self.stt.transcribe(
        dir: req.dir,
        language: req.language ?? "en",
        samples: resampled,
        leadMs: req.leadMs ?? 0
      )
      return [
        "text": text,
        "ms": (CFAbsoluteTimeGetCurrent() - t0) * 1000.0,
        "audioMs": Double(clip.durationMs),
      ]
    }.runOnQueue(sttQueue)

    AsyncFunction("releaseStt") { () -> NSNull in
      self.stt.release()
      return NSNull()
    }.runOnQueue(sttQueue)

    AsyncFunction("detectLanguage") { (req: LVLidReq) -> [String: Any] in
      let samples = LVAudioCodec.base64ToFloat(req.pcm)
      let t0 = CFAbsoluteTimeGetCurrent()
      let detected = self.lid.detect(samples: samples, fallback: req.fallback ?? "en")
      return [
        "language": detected,
        "ms": (CFAbsoluteTimeGetCurrent() - t0) * 1000.0,
      ]
    }.runOnQueue(lidQueue)

    AsyncFunction("releaseLid") { () -> NSNull in
      self.lid.release()
      return NSNull()
    }.runOnQueue(lidQueue)

    // TTS runs through Labib's paired computer on iOS (same contract as Android).
    AsyncFunction("warmTts") { (_: LVTtsWarmReq) -> [String: Any] in
      throw LVException("ERR_TTS_UNAVAILABLE", "on-device TTS uses paired computer")
    }

    AsyncFunction("synthesize") { (_: LVSynthesizeReq) -> [String: Any] in
      throw LVException("ERR_TTS_UNAVAILABLE", "on-device TTS uses paired computer")
    }

    AsyncFunction("knownWords") { (req: LVKnownWordsReq) -> [Bool] in
      Array(repeating: false, count: req.words.count)
    }

    AsyncFunction("clipFromWav") { (b64: String) -> [String: Any] in
      guard let data = Data(base64Encoded: b64) else {
        throw LVException("ERR_AUDIO", "invalid base64 wav")
      }
      let clip = try LVAudioCodec.decodeWav(data)
      return self.keepClip(clip)
    }.runOnQueue(ioQueue)

    AsyncFunction("saveClip") { (clipId: Int, path: String) -> String in
      self.clipLock.lock()
      let clip = self.clips[clipId]
      self.clipLock.unlock()
      guard let clip else { throw LVException("ERR_NO_CLIP", "no such clip") }
      let data = LVAudioCodec.encodeWav(samples: clip.samples, sampleRate: clip.sampleRate)
      try data.write(to: URL(fileURLWithPath: path), options: .atomic)
      return path
    }.runOnQueue(ioQueue)

    AsyncFunction("releaseTts") { () -> NSNull in
      NSNull()
    }

    Function("play") { (clipId: Int) in
      self.clipLock.lock()
      let clip = self.clips[clipId]
      self.clipLock.unlock()
      guard let clip else { throw LVException("ERR_NO_CLIP", "no such clip") }
      self.playerOf().play(clipId: clipId, clip: clip)
    }

    Function("dropClip") { (clipId: Int) in
      self.clipLock.lock()
      self.clips.removeValue(forKey: clipId)
      self.clipLock.unlock()
    }

    Function("stopPlayback") {
      self.player?.stop()
    }

    Function("duck") { (on: Bool) in
      self.player?.duck(on)
    }

    Function("enqueueLivePcm") { (pcm: String, sampleRate: Int) in
      self.livePlayerOf().enqueue(base64Pcm: pcm, sampleRate: sampleRate)
    }

    Function("flushLivePlayback") {
      self.livePlayer?.flush()
    }

    AsyncFunction("micPermission") { (ask: Bool, promise: Promise) in
      let status = AVAudioApplication.shared.recordPermission
      if !ask {
        let granted = status == .granted
        let canAsk = status == .undetermined
        promise.resolve(["granted": granted, "canAskAgain": canAsk, "status": granted ? "granted" : "denied"])
        return
      }
      AVAudioApplication.requestRecordPermission { granted in
        if granted && SFSpeechRecognizer.authorizationStatus() == .notDetermined {
          SFSpeechRecognizer.requestAuthorization { _ in
            promise.resolve(["granted": true, "canAskAgain": true, "status": "granted"])
          }
        } else {
          promise.resolve(["granted": granted, "canAskAgain": !granted && status == .undetermined, "status": granted ? "granted" : "denied"])
        }
      }
    }

    AsyncFunction("startCapture") { (req: LVCaptureReq) -> Bool in
      if req.wav != nil && !self.isDebugBuild {
        throw LVException("ERR_DEBUG_ONLY", "debug builds only")
      }
      try self.configureAudioSession(mode: req.mode)
      let cap = self.capture ?? LVCapture(
        onChunk: { [weak self] pcm, probs, db in
          self?.sendEvent("onCapture", [
            "pcm": LVAudioCodec.shortsToBase64(pcm),
            "probs": probs ?? [],
            "db": db,
          ])
        },
        onError: { [weak self] msg in
          self?.sendEvent("onCaptureError", ["message": msg])
        }
      )
      self.capture = cap
      try cap.start(mode: req.mode, wavPath: req.wav)
      return true
    }

    Function("stopCapture") {
      self.capture?.stop()
    }

    Function("endSession") {
      self.capture?.stop()
      self.livePlayer?.stop()
      try? self.configureAudioSession(mode: nil)
    }

    OnDestroy {
      self.capture?.stop()
      self.player?.stop()
      self.livePlayer?.stop()
      self.stt.release()
      self.lid.release()
    }
  }
}
