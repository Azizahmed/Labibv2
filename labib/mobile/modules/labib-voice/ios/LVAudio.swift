import AVFoundation
import Foundation

final class LVClip {
  let samples: [Float]
  let sampleRate: Int
  var durationMs: Int { sampleRate > 0 ? (samples.count * 1000) / sampleRate : 0 }

  init(samples: [Float], sampleRate: Int) {
    self.samples = samples
    self.sampleRate = sampleRate
  }
}

enum LVAudioCodec {
  static func base64ToFloat(_ b64: String) -> [Float] {
    guard let raw = Data(base64Encoded: b64) else { return [] }
    let count = raw.count / 2
    var out = [Float](repeating: 0, count: count)
    raw.withUnsafeBytes { buf in
      let ptr = buf.bindMemory(to: Int16.self)
      for i in 0..<count {
        out[i] = Float(Int16(littleEndian: ptr[i])) / 32768.0
      }
    }
    return out
  }

  static func shortsToBase64(_ samples: [Int16]) -> String {
    var le = samples.map { $0.littleEndian }
    return le.withUnsafeMutableBytes { Data($0).base64EncodedString() }
  }

  static func encodeWav(samples: [Float], sampleRate: Int) -> Data {
    let clamped = samples.map { s -> Int16 in
      let v = max(-1.0, min(1.0, s))
      return Int16((v * 32767.0).rounded())
    }
    let dataSize = UInt32(clamped.count * 2)
    var data = Data(capacity: 44 + Int(dataSize))
    func appendU32(_ v: UInt32) {
      var x = v.littleEndian
      data.append(Data(bytes: &x, count: 4))
    }
    func appendU16(_ v: UInt16) {
      var x = v.littleEndian
      data.append(Data(bytes: &x, count: 2))
    }
    data.append(contentsOf: "RIFF".utf8)
    appendU32(36 + dataSize)
    data.append(contentsOf: "WAVEfmt ".utf8)
    appendU32(16)
    appendU16(1)
    appendU16(1)
    appendU32(UInt32(sampleRate))
    appendU32(UInt32(sampleRate * 2))
    appendU16(2)
    appendU16(16)
    data.append(contentsOf: "data".utf8)
    appendU32(dataSize)
    var le = clamped.map { $0.littleEndian }
    le.withUnsafeMutableBytes { data.append(contentsOf: $0) }
    return data
  }

  static func decodeWav(_ data: Data) throws -> LVClip {
    guard data.count >= 44 else { throw NSError(domain: "LVAudio", code: 1, userInfo: [NSLocalizedDescriptionKey: "invalid wav"]) }
    var channels: UInt16 = 1
    var sampleRate: UInt32 = 16000
    var bits: UInt16 = 16
    var offset = 12
    var pcmData = Data()
    while offset + 8 <= data.count {
      let id = String(data: data[offset..<(offset + 4)], encoding: .ascii) ?? ""
      let sz = Int(
        UInt32(data[offset + 4]) | (UInt32(data[offset + 5]) << 8)
          | (UInt32(data[offset + 6]) << 16) | (UInt32(data[offset + 7]) << 24)
      )
      let payloadStart = offset + 8
      let payloadEnd = min(data.count, payloadStart + sz)
      if id == "fmt ", payloadEnd >= payloadStart + 16 {
        channels = UInt16(data[payloadStart + 2]) | (UInt16(data[payloadStart + 3]) << 8)
        sampleRate = UInt32(data[payloadStart + 4]) | (UInt32(data[payloadStart + 5]) << 8)
          | (UInt32(data[payloadStart + 6]) << 16) | (UInt32(data[payloadStart + 7]) << 24)
        bits = UInt16(data[payloadStart + 14]) | (UInt16(data[payloadStart + 15]) << 8)
      } else if id == "data" {
        pcmData = Data(data[payloadStart..<payloadEnd])
        break
      }
      offset = payloadStart + sz + (sz & 1)
    }
    guard bits == 16, channels >= 1, !pcmData.isEmpty else {
      throw NSError(domain: "LVAudio", code: 2, userInfo: [NSLocalizedDescriptionKey: "unsupported wav format"])
    }
    let ch = Int(channels)
    let frames = pcmData.count / (2 * ch)
    var out = [Float](repeating: 0, count: frames)
    pcmData.withUnsafeBytes { buf in
      let ptr = buf.bindMemory(to: Int16.self)
      for i in 0..<frames {
        var acc: Float = 0
        for c in 0..<ch { acc += Float(Int16(littleEndian: ptr[i * ch + c])) / 32768.0 }
        out[i] = acc / Float(ch)
      }
    }
    return LVClip(samples: out, sampleRate: Int(sampleRate))
  }
}

/// Real-time 16 kHz mono microphone capture with hardware AEC in `.call` mode and adaptive 512-sample VAD probabilities.
final class LVCapture {
  private var engine: AVAudioEngine?
  private var timer: DispatchSourceTimer?
  private var wavQueue: [Int16] = []
  private var wavIndex = 0
  private var pending = [Int16]()
  private var noiseFloor = -55.0
  private let lock = NSLock()
  private let onChunk: ([Int16], [Double]?, Double) -> Void
  private let onError: (String) -> Void

  init(onChunk: @escaping ([Int16], [Double]?, Double) -> Void, onError: @escaping (String) -> Void) {
    self.onChunk = onChunk
    self.onError = onError
  }

  func start(mode: String, wavPath: String?) throws {
    stop()
    if let wavPath {
      let data = try Data(contentsOf: URL(fileURLWithPath: wavPath))
      let clip = try LVAudioCodec.decodeWav(data)
      let resampled = Self.resample(clip.samples, from: clip.sampleRate, to: 16000)
      let int16 = resampled.map { Int16(max(-1.0, min(1.0, $0)) * 32767.0) }
      lock.lock()
      wavQueue = int16
      wavIndex = 0
      lock.unlock()
      let t = DispatchSource.makeTimerSource(queue: DispatchQueue.global(qos: .userInitiated))
      t.schedule(deadline: .now(), repeating: .milliseconds(32))
      t.setEventHandler { [weak self] in self?.emitFakeChunk() }
      timer = t
      t.resume()
      return
    }

    let eng = AVAudioEngine()
    let input = eng.inputNode
    let hwFormat = input.outputFormat(forBus: 0)
    guard let dstFormat = AVAudioFormat(commonFormat: .pcmFormatInt16, sampleRate: 16000, channels: 1, interleaved: true),
          let converter = AVAudioConverter(from: hwFormat, to: dstFormat) else {
      throw NSError(domain: "LVAudio", code: 3, userInfo: [NSLocalizedDescriptionKey: "audio converter init failed"])
    }

    input.installTap(onBus: 0, bufferSize: 2048, format: hwFormat) { [weak self] buffer, _ in
      guard let self else { return }
      let ratio = 16000.0 / hwFormat.sampleRate
      let capacity = AVAudioFrameCount(Double(buffer.frameLength) * ratio) + 64
      guard let outBuf = AVAudioPCMBuffer(pcmFormat: dstFormat, frameCapacity: capacity) else { return }
      var fed = false
      var convErr: NSError?
      converter.convert(to: outBuf, error: &convErr) { _, status in
        if fed { status.pointee = .noDataNow; return nil }
        fed = true
        status.pointee = .haveData
        return buffer
      }
      guard convErr == nil, outBuf.frameLength > 0, let ch = outBuf.int16ChannelData else { return }
      let count = Int(outBuf.frameLength)
      let arr = Array(UnsafeBufferPointer(start: ch[0], count: count))
      self.consume(arr)
    }

    eng.prepare()
    try eng.start()
    engine = eng
  }

  func stop() {
    timer?.cancel()
    timer = nil
    if let eng = engine {
      eng.inputNode.removeTap(onBus: 0)
      eng.stop()
      engine = nil
    }
    lock.lock()
    pending.removeAll()
    wavQueue.removeAll()
    wavIndex = 0
    lock.unlock()
  }

  private func emitFakeChunk() {
    lock.lock()
    guard wavIndex < wavQueue.count else {
      lock.unlock()
      stop()
      return
    }
    let end = min(wavQueue.count, wavIndex + 512)
    let slice = Array(wavQueue[wavIndex..<end])
    wavIndex = end
    lock.unlock()
    emitFrames(slice)
  }

  private func consume(_ samples: [Int16]) {
    lock.lock()
    pending.append(contentsOf: samples)
    var batch = [Int16]()
    let readyCount = (pending.count / 512) * 512
    if readyCount > 0 {
      batch = Array(pending.prefix(readyCount))
      pending.removeFirst(readyCount)
    }
    lock.unlock()
    if !batch.isEmpty { emitFrames(batch) }
  }

  private func emitFrames(_ samples: [Int16]) {
    var probs = [Double]()
    var lastDb = -60.0
    var i = 0
    while i + 512 <= samples.count {
      var sumSq = 0.0
      for j in i..<(i + 512) {
        let s = Double(samples[j]) / 32768.0
        sumSq += s * s
      }
      let rms = sqrt(sumSq / 512.0)
      let db = 20.0 * log10(max(rms, 1e-6))
      lastDb = db
      if db < noiseFloor {
        noiseFloor = noiseFloor * 0.9 + db * 0.1
      } else {
        noiseFloor = min(-30.0, noiseFloor + 0.03)
      }
      let snr = db - noiseFloor
      let prob = max(0.0, min(1.0, (snr - 4.0) / 14.0))
      probs.append(prob)
      i += 512
    }
    onChunk(samples, probs.isEmpty ? nil : probs, lastDb)
  }

  static func resample(_ samples: [Float], from srcRate: Int, to dstRate: Int) -> [Float] {
    if srcRate == dstRate || samples.isEmpty { return samples }
    let ratio = Double(srcRate) / Double(dstRate)
    let outLen = max(1, Int(Double(samples.count) / ratio))
    var out = [Float](repeating: 0, count: outLen)
    for i in 0..<outLen {
      let pos = Double(i) * ratio
      let idx = Int(pos)
      let frac = Float(pos - Double(idx))
      let a = samples[min(idx, samples.count - 1)]
      let b = samples[min(idx + 1, samples.count - 1)]
      out[i] = a + (b - a) * frac
    }
    return out
  }
}

/// Queued clip player with ducking and level callbacks.
final class LVPlayer: NSObject, AVAudioPlayerDelegate {
  private let queue = DispatchQueue(label: "sa.labib.voice.player")
  private var items = [(Int, LVClip)]()
  private var activeId: Int?
  private var activePlayer: AVAudioPlayer?
  private var ducked = false
  private var levelTimer: DispatchSourceTimer?
  private let onPlayback: (Int, String, Double) -> Void

  init(onPlayback: @escaping (Int, String, Double) -> Void) {
    self.onPlayback = onPlayback
  }

  func play(clipId: Int, clip: LVClip) {
    queue.async { [weak self] in
      guard let self else { return }
      self.items.append((clipId, clip))
      if self.activeId == nil { self.nextLocked() }
    }
  }

  func duck(_ on: Bool) {
    queue.async { [weak self] in
      guard let self else { return }
      self.ducked = on
      self.activePlayer?.volume = on ? 0.25 : 1.0
    }
  }

  func stop() {
    queue.async { [weak self] in
      guard let self else { return }
      self.items.removeAll()
      self.levelTimer?.cancel()
      self.levelTimer = nil
      if let prev = self.activeId {
        self.activePlayer?.stop()
        self.activePlayer = nil
        self.activeId = nil
        self.onPlayback(prev, "end", -60.0)
      }
    }
  }

  private func nextLocked() {
    levelTimer?.cancel()
    levelTimer = nil
    guard !items.isEmpty else {
      activeId = nil
      activePlayer = nil
      return
    }
    let (id, clip) = items.removeFirst()
    do {
      let wav = LVAudioCodec.encodeWav(samples: clip.samples, sampleRate: clip.sampleRate)
      let p = try AVAudioPlayer(data: wav)
      p.isMeteringEnabled = true
      p.volume = ducked ? 0.25 : 1.0
      p.delegate = self
      p.prepareToPlay()
      p.play()
      activeId = id
      activePlayer = p
      onPlayback(id, "start", -60.0)
      let t = DispatchSource.makeTimerSource(queue: queue)
      t.schedule(deadline: .now() + .milliseconds(40), repeating: .milliseconds(40))
      t.setEventHandler { [weak self] in
        guard let self, let pl = self.activePlayer, let aid = self.activeId, pl.isPlaying else { return }
        pl.updateMeters()
        self.onPlayback(aid, "level", Double(pl.averagePower(forChannel: 0)))
      }
      levelTimer = t
      t.resume()
    } catch {
      onPlayback(id, "error", -60.0)
      nextLocked()
    }
  }

  func audioPlayerDidFinishPlaying(_ player: AVAudioPlayer, successfully flag: Bool) {
    queue.async { [weak self] in
      guard let self, let aid = self.activeId else { return }
      self.activeId = nil
      self.activePlayer = nil
      self.onPlayback(aid, flag ? "end" : "error", -60.0)
      self.nextLocked()
    }
  }
}

/// Gapless streaming PCM16 player for live calls (`voice.live.event` audio chunks) using AVAudioEngine + AVAudioPlayerNode.
final class LVLivePlayer: @unchecked Sendable {
  private let queue = DispatchQueue(label: "sa.labib.voice.liveplayer", qos: .userInitiated)
  private let onPlayback: @Sendable (String, Double) -> Void
  private var engine: AVAudioEngine?
  private var playerNode: AVAudioPlayerNode?
  private var connectedRate: Double = 0
  private var generation: UInt64 = 0
  private var pendingCount = 0
  private var latestDb: Double = -60.0
  private var levelTimer: DispatchSourceTimer?

  init(onPlayback: @escaping @Sendable (String, Double) -> Void) {
    self.onPlayback = onPlayback
  }

  func enqueue(base64Pcm: String, sampleRate: Int) {
    guard !base64Pcm.isEmpty, sampleRate > 0 else { return }
    let samples = LVAudioCodec.base64ToFloat(base64Pcm)
    guard !samples.isEmpty else { return }

    var sumSq = 0.0
    for s in samples {
      let v = Double(s)
      sumSq += v * v
    }
    let db = 20.0 * log10(max(sqrt(sumSq / Double(samples.count)), 1e-6))
    let rate = Double(sampleRate)

    queue.async { [weak self] in
      guard let self else { return }
      self.latestDb = db
      guard let (node, buf) = self.prepareBuffer(samples: samples, sampleRate: rate) else { return }

      let myGen = self.generation
      let wasIdle = self.pendingCount == 0
      self.pendingCount += 1

      if wasIdle {
        if !node.isPlaying { node.play() }
        self.onPlayback("start", db)
        self.startLevelTimerLocked()
      }

      node.scheduleBuffer(buf, completionCallbackType: .dataPlayedBack) { [weak self] _ in
        guard let self else { return }
        self.queue.async {
          guard self.generation == myGen else { return }
          if self.pendingCount > 0 { self.pendingCount -= 1 }
          if self.pendingCount == 0 {
            self.stopLevelTimerLocked()
            self.onPlayback("idle", -100.0)
          }
        }
      }
    }
  }

  func flush() {
    queue.async { [weak self] in
      guard let self else { return }
      self.generation &+= 1
      self.pendingCount = 0
      self.stopLevelTimerLocked()
      self.playerNode?.stop()
      self.playerNode?.reset()
    }
  }

  func stop() {
    queue.async { [weak self] in
      guard let self else { return }
      self.generation &+= 1
      self.pendingCount = 0
      self.stopLevelTimerLocked()
      self.playerNode?.stop()
      self.playerNode?.reset()
      self.engine?.stop()
      self.engine = nil
      self.playerNode = nil
      self.connectedRate = 0
    }
  }

  private func prepareBuffer(samples: [Float], sampleRate: Double) -> (AVAudioPlayerNode, AVAudioPCMBuffer)? {
    guard let fmt = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: sampleRate, channels: 1, interleaved: false) else {
      return nil
    }
    let eng: AVAudioEngine
    let node: AVAudioPlayerNode
    if let existingEng = engine, let existingNode = playerNode {
      eng = existingEng
      node = existingNode
    } else {
      eng = AVAudioEngine()
      node = AVAudioPlayerNode()
      eng.attach(node)
      engine = eng
      playerNode = node
      connectedRate = 0
    }

    if connectedRate != sampleRate {
      if connectedRate > 0 {
        eng.stop()
        eng.disconnectNodeOutput(node)
      }
      eng.connect(node, to: eng.mainMixerNode, format: fmt)
      eng.prepare()
      connectedRate = sampleRate
    }

    if !eng.isRunning {
      do {
        try eng.start()
      } catch {
        return nil
      }
    }

    let count = AVAudioFrameCount(samples.count)
    guard count > 0, let buf = AVAudioPCMBuffer(pcmFormat: fmt, frameCapacity: count), let ch = buf.floatChannelData else {
      return nil
    }
    buf.frameLength = count
    samples.withUnsafeBufferPointer { src in
      guard let base = src.baseAddress else { return }
      ch[0].update(from: base, count: samples.count)
    }
    return (node, buf)
  }

  private func startLevelTimerLocked() {
    stopLevelTimerLocked()
    let t = DispatchSource.makeTimerSource(queue: queue)
    t.schedule(deadline: .now() + .milliseconds(60), repeating: .milliseconds(60))
    t.setEventHandler { [weak self] in
      guard let self, self.pendingCount > 0 else { return }
      self.onPlayback("level", self.latestDb)
    }
    levelTimer = t
    t.resume()
  }

  private func stopLevelTimerLocked() {
    levelTimer?.cancel()
    levelTimer = nil
  }
}
