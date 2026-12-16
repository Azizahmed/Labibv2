import Foundation
import Speech

/// On-device Arabic vs English spoken language detector for iOS using Apple Speech framework (no extra download).
/// Falls back immediately to `fallback` when offline without local Speech assets, unauthorized, or on Simulator.
final class LVLangDetect {
  private let queue = DispatchQueue(label: "sa.labib.voice.ios-lid", qos: .userInitiated)
  private lazy var arRecognizer = SFSpeechRecognizer(locale: Locale(identifier: "ar-SA"))
  private lazy var enRecognizer = SFSpeechRecognizer(locale: Locale(identifier: "en-US"))

  func release() {
    // Recognizers hold minimal lazy state; nothing heavy to release manually.
  }

  func detect(samples: [Float], fallback: String) -> String {
    guard !samples.isEmpty else { return fallback }
    guard SFSpeechRecognizer.authorizationStatus() == .authorized else { return fallback }

    let arOk = (arRecognizer?.isAvailable == true) && (arRecognizer?.supportsOnDeviceRecognition == true)
    let enOk = (enRecognizer?.isAvailable == true) && (enRecognizer?.supportsOnDeviceRecognition == true)
    guard arOk || enOk else { return fallback }

    return queue.sync {
      let tmp = FileManager.default.temporaryDirectory.appendingPathComponent("lid-\(UUID().uuidString).wav")
      defer { try? FileManager.default.removeItem(at: tmp) }
      do {
        try LVAudioCodec.encodeWav(samples: samples, sampleRate: 16000).write(to: tmp, options: .atomic)
      } catch {
        return fallback
      }

      let group = DispatchGroup()
      let lock = NSLock()
      var scores: [String: Double] = [:]

      func run(_ code: String, _ recognizer: SFSpeechRecognizer?) {
        guard let recognizer, recognizer.isAvailable, recognizer.supportsOnDeviceRecognition else { return }
        group.enter()
        let req = SFSpeechURLRecognitionRequest(url: tmp)
        req.requiresOnDeviceRecognition = true
        req.shouldReportPartialResults = false
        var finished = false
        let task = recognizer.recognitionTask(with: req) { result, error in
          if finished { return }
          if let result, result.isFinal {
            finished = true
            let text = result.bestTranscription.formattedString.trimmingCharacters(in: .whitespacesAndNewlines)
            let confs = result.bestTranscription.segments.map { Double($0.confidence) }
            let avgConf = confs.isEmpty ? 0.5 : confs.reduce(0, +) / Double(confs.count)
            let hasArabic = text.unicodeScalars.contains { (0x0600...0x06FF).contains($0.value) || (0x0750...0x077F).contains($0.value) }
            var score = avgConf * Double(max(1, text.count))
            if code == "ar" && hasArabic { score *= 1.5 }
            if code == "en" && !hasArabic && !text.isEmpty { score *= 1.1 }
            lock.lock()
            scores[code] = text.isEmpty ? 0 : score
            lock.unlock()
            group.leave()
          } else if error != nil {
            finished = true
            group.leave()
          }
        }
        DispatchQueue.global().asyncAfter(deadline: .now() + 1.4) {
          if !finished {
            finished = true
            task.cancel()
            group.leave()
          }
        }
      }

      if arOk { run("ar", arRecognizer) }
      if enOk { run("en", enRecognizer) }
      _ = group.wait(timeout: .now() + 1.6)

      let arScore = scores["ar"] ?? 0
      let enScore = scores["en"] ?? 0
      if arScore == 0 && enScore == 0 { return fallback }
      if abs(arScore - enScore) < 0.25 { return fallback }
      return arScore >= enScore ? "ar" : "en"
    }
  }
}
