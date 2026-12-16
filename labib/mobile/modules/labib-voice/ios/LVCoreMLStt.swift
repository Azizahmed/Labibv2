import CoreML
import Foundation

/// Serialized Core ML Cohere Transcribe 2 Nano recognizer for iOS 18+ using vendored WhisperNotes NanoRuntime.
final class LVCoreMLStt {
  private let queue = DispatchQueue(label: "sa.labib.voice.coreml-stt", qos: .userInitiated)
  private var loadedDir: String?
  private var vocab: Vocabulary?
  private var frontend: Frontend?
  private var recognizer: Recognizer?

  private static let modelNames = ["CohereEncoder", "NanoCrossKV", "NanoDecoderStep", "NanoBoundary"]
  private static let maxChunkSamples = 480_000 // 30 s @ 16 kHz (well under Window's 35s max)
  private static let lookSamples = 64_000     // search quietest cut between 26s and 30s

  func release() {
    queue.sync {
      recognizer = nil
      frontend = nil
      vocab = nil
      loadedDir = nil
    }
  }

  func load(dir: String) throws {
    try queue.sync {
      try ensureLoadedLocked(dir: dir)
    }
  }

  func transcribe(dir: String, language: String, samples: [Float], leadMs: Int) throws -> String {
    try queue.sync {
      try ensureLoadedLocked(dir: dir)
      guard let vocab, let frontend, let recognizer else {
        throw LVException("ERR_MODEL_LOAD", "Core ML recognizer not loaded")
      }
      if samples.isEmpty { return "" }

      var padded = samples
      if leadMs > 0 {
        let leadCount = Int((Double(leadMs) / 1000.0 * 16000.0).rounded())
        if leadCount > 0 {
          padded = [Float](repeating: 0, count: leadCount) + padded
        }
      }

      let lang = normalizedLanguage(language)
      let prompt = try vocab.prompt(lang)
      let chunks = splitQuiet(padded)
      var parts = [String]()
      parts.reserveCapacity(chunks.count)

      for chunk in chunks {
        // Add 150 ms trailing silence so final syllables aren't truncated, and ensure >= 320 samples
        var windowAudio = chunk + [Float](repeating: 0, count: 2400)
        if windowAudio.count < 320 {
          windowAudio += [Float](repeating: 0, count: 320 - windowAudio.count)
        }
        if isDigitalSilence(windowAudio) { continue }
        let text = try autoreleasepool { () -> String in
          let window = try Window(samples: windowAudio.count)
          let mel = try frontend.features(windowAudio, window: window)
          let (answer, _) = try recognizer.decode(mel, window: window, prompt: prompt)
          return try vocab.transcript(answer.ids).text.trimmingCharacters(in: .whitespacesAndNewlines)
        }
        if !text.isEmpty { parts.append(text) }
      }
      return parts.joined(separator: " ").trimmingCharacters(in: .whitespacesAndNewlines)
    }
  }

  private func ensureLoadedLocked(dir: String) throws {
    if loadedDir == dir, recognizer != nil { return }
    recognizer = nil
    frontend = nil
    vocab = nil
    loadedDir = nil

    let root = URL(fileURLWithPath: dir, isDirectory: true)
    let modelDir = root.appendingPathComponent("data/model", isDirectory: true)
    let fm = FileManager.default

    let allCompiled = Self.modelNames.allSatisfy {
      fm.fileExists(atPath: modelDir.appendingPathComponent("\($0).mlmodelc", isDirectory: true).path)
    }

    if !allCompiled {
      let zipURL = root.appendingPathComponent("cohere-transcribe-2-nano-coreml.zip")
      guard fm.fileExists(atPath: zipURL.path) else {
        throw LVException("ERR_MODEL_LOAD", "Missing cohere-transcribe-2-nano-coreml.zip in \(dir)")
      }
      try LVZip.extract(zipURL: zipURL, destDir: modelDir, stripPrefix: "cohere-transcribe-2-nano-coreml/model/")
      for name in Self.modelNames {
        let compiled = modelDir.appendingPathComponent("\(name).mlmodelc", isDirectory: true)
        if fm.fileExists(atPath: compiled.path) { continue }
        let mlpkg = modelDir.appendingPathComponent("\(name).mlpackage", isDirectory: true)
        guard fm.fileExists(atPath: mlpkg.path) else {
          throw LVException("ERR_MODEL_LOAD", "Missing \(name).mlpackage after unzip")
        }
        let tempCompiled = try MLModel.compileModel(at: mlpkg)
        try? fm.removeItem(at: compiled)
        try fm.moveItem(at: tempCompiled, to: compiled)
        try? fm.removeItem(at: mlpkg)
      }
    }

    func compiledURL(_ name: String) -> URL {
      modelDir.appendingPathComponent("\(name).mlmodelc", isDirectory: true)
    }

    let v = try Vocabulary(directory: modelDir)
    let f = try Frontend(directory: modelDir)
    let r = try Recognizer(
      directory: modelDir,
      encoderURL: compiledURL("CohereEncoder"),
      projectionURL: compiledURL("NanoCrossKV"),
      decoderURL: compiledURL("NanoDecoderStep"),
      boundaryURL: compiledURL("NanoBoundary")
    )

    vocab = v
    frontend = f
    recognizer = r
    loadedDir = dir
  }

  private func normalizedLanguage(_ raw: String) -> String {
    let clean = raw.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
    if clean.hasPrefix("ar") { return "ar" }
    if clean.hasPrefix("en") { return "en" }
    return clean.isEmpty || clean == "auto" ? "en" : clean
  }

  private func splitQuiet(_ samples: [Float]) -> [[Float]] {
    if samples.count <= Self.maxChunkSamples { return [samples] }
    var out = [[Float]]()
    var start = 0
    let win = 320 // 20 ms
    while start < samples.count {
      let remaining = samples.count - start
      if remaining <= Self.maxChunkSamples {
        out.append(Array(samples[start..<samples.count]))
        break
      }
      let hi = start + Self.maxChunkSamples
      let lo = max(start + Self.maxChunkSamples - Self.lookSamples, start + 16_000)
      var bestPos = hi
      var bestEnergy = Double.greatestFiniteMagnitude
      var p = lo
      while p + win <= hi {
        var e = 0.0
        for k in p..<(p + win) {
          let v = Double(samples[k])
          e += v * v
        }
        if e < bestEnergy {
          bestEnergy = e
          bestPos = p
        }
        p += win
      }
      out.append(Array(samples[start..<bestPos]))
      start = bestPos
    }
    return out
  }
}
