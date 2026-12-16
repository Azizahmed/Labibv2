import CryptoKit
import Foundation

final class LVDownloadError: Error {
  let code: String
  let message: String
  init(_ code: String, _ message: String) {
    self.code = code
    self.message = message
  }
}

/// Resumable HTTPS file downloader with Range support and SHA-256 verification matching Android `Downloads.kt`.
final class LVDownloads: NSObject, URLSessionDataDelegate {
  private struct Active {
    let dest: URL
    let part: URL
    let expectedBytes: Int64
    let expectedSha: String
    let handle: FileHandle
    var received: Int64
    let onProgress: (Int64) -> Void
    let cont: CheckedContinuation<Void, Error>
    var finished = false
    var statusCode = 0
  }

  private let lock = NSLock()
  private var jobs = [String: Active]()
  private var taskToId = [Int: String]()
  private lazy var session: URLSession = {
    let cfg = URLSessionConfiguration.default
    cfg.timeoutIntervalForRequest = 30
    cfg.timeoutIntervalForResource = 60 * 60
    return URLSession(configuration: cfg, delegate: self, delegateQueue: nil)
  }()

  static func sha256(url: URL) throws -> String {
    let handle = try FileHandle(forReadingFrom: url)
    defer { try? handle.close() }
    var hasher = SHA256()
    while true {
      let chunk = try handle.read(upToCount: 1 << 16) ?? Data()
      if chunk.isEmpty { break }
      hasher.update(data: chunk)
    }
    return hasher.finalize().map { String(format: "%02x", $0) }.joined()
  }

  func cancel(id: String) {
    lock.lock()
    let active = jobs[id]
    let tid = taskToId.first(where: { $0.value == id })?.key
    lock.unlock()
    if let tid {
      session.getTasksWithCompletionHandler { dataTasks, _, _ in
        dataTasks.first(where: { $0.taskIdentifier == tid })?.cancel()
      }
    }
    if active != nil {
      complete(id: id, error: LVDownloadError("cancelled", "cancelled"))
    }
  }

  func fetch(id: String, url: URL, dest: URL, bytes: Int64, sha256: String, onProgress: @escaping (Int64) -> Void) async throws {
    let fm = FileManager.default
    try fm.createDirectory(at: dest.deletingLastPathComponent(), withIntermediateDirectories: true)

    if let attrs = try? fm.attributesOfItem(atPath: dest.path),
       let existing = attrs[.size] as? Int64,
       existing == bytes,
       (try? Self.sha256(url: dest)) == sha256 {
      onProgress(bytes)
      return
    }
    try? fm.removeItem(at: dest)

    // Check available disk space before starting
    if let space = try? dest.deletingLastPathComponent().resourceValues(forKeys: [.volumeAvailableCapacityForImportantUsageKey]).volumeAvailableCapacityForImportantUsage,
       bytes > 0 && space < bytes + 32_000_000 {
      throw LVDownloadError("nospace", "not enough free space")
    }

    let part = URL(fileURLWithPath: dest.path + ".part")
    var have: Int64 = 0
    if let attrs = try? fm.attributesOfItem(atPath: part.path), let sz = attrs[.size] as? Int64 {
      if sz > bytes && bytes > 0 {
        try? fm.removeItem(at: part)
      } else {
        have = sz
      }
    }
    if !fm.fileExists(atPath: part.path) {
      fm.createFile(atPath: part.path, contents: nil)
    }
    let handle = try FileHandle(forUpdating: part)
    try handle.seekToEnd()

    try await withCheckedThrowingContinuation { (cont: CheckedContinuation<Void, Error>) in
      var req = URLRequest(url: url)
      if have > 0 { req.setValue("bytes=\(have)-", forHTTPHeaderField: "Range") }
      let task = session.dataTask(with: req)
      lock.lock()
      jobs[id] = Active(dest: dest, part: part, expectedBytes: bytes, expectedSha: sha256, handle: handle, received: have, onProgress: onProgress, cont: cont)
      taskToId[task.taskIdentifier] = id
      lock.unlock()
      onProgress(have)
      task.resume()
    }
  }

  private func complete(id: String, error: Error?) {
    lock.lock()
    guard var job = jobs.removeValue(forKey: id), !job.finished else {
      lock.unlock()
      return
    }
    job.finished = true
    let tids = taskToId.filter { $0.value == id }.map { $0.key }
    for tid in tids { taskToId.removeValue(forKey: tid) }
    lock.unlock()

    try? job.handle.synchronize()
    try? job.handle.close()
    if let error {
      job.cont.resume(throwing: error)
    } else {
      job.cont.resume()
    }
  }

  func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive response: URLResponse, completionHandler: @escaping (URLSession.ResponseDisposition) -> Void) {
    lock.lock()
    guard let id = taskToId[dataTask.taskIdentifier], var job = jobs[id] else {
      lock.unlock()
      completionHandler(.cancel)
      return
    }
    let http = (response as? HTTPURLResponse)?.statusCode ?? 0
    job.statusCode = http
    if http == 200 && job.received > 0 {
      // Server ignored Range and sent from byte 0; truncate and rewrite from 0
      try? job.handle.truncate(atOffset: 0)
      try? job.handle.seek(toOffset: 0)
      job.received = 0
    }
    jobs[id] = job
    lock.unlock()

    if http >= 400 {
      completionHandler(.cancel)
      complete(id: id, error: LVDownloadError("http", "HTTP \(http)"))
    } else {
      completionHandler(.allow)
    }
  }

  func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
    lock.lock()
    guard let id = taskToId[dataTask.taskIdentifier], var job = jobs[id], !job.finished else {
      lock.unlock()
      return
    }
    do {
      try job.handle.write(contentsOf: data)
      job.received += Int64(data.count)
      jobs[id] = job
      let cb = job.onProgress
      let rec = job.received
      lock.unlock()
      cb(rec)
    } catch {
      lock.unlock()
      dataTask.cancel()
      complete(id: id, error: LVDownloadError("io", error.localizedDescription))
    }
  }

  func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
    lock.lock()
    guard let id = taskToId[task.taskIdentifier], let job = jobs[id] else {
      lock.unlock()
      return
    }
    lock.unlock()

    if let err = error as NSError? {
      if err.domain == NSURLErrorDomain && err.code == NSURLErrorCancelled {
        complete(id: id, error: LVDownloadError("cancelled", "cancelled"))
      } else {
        complete(id: id, error: LVDownloadError("network", err.localizedDescription))
      }
      return
    }

    do {
      try? job.handle.synchronize()
      try? job.handle.close()
      let actual = (try? FileManager.default.attributesOfItem(atPath: job.part.path)[.size] as? Int64) ?? 0
      if job.expectedBytes > 0 && actual != job.expectedBytes {
        complete(id: id, error: LVDownloadError("incomplete", "expected \(job.expectedBytes) bytes, got \(actual)"))
        return
      }
      let gotSha = try Self.sha256(url: job.part)
      if gotSha.lowercased() != job.expectedSha.lowercased() {
        try? FileManager.default.removeItem(at: job.part)
        complete(id: id, error: LVDownloadError("checksum", "checksum mismatch"))
        return
      }
      if FileManager.default.fileExists(atPath: job.dest.path) {
        try? FileManager.default.removeItem(at: job.dest)
      }
      try FileManager.default.moveItem(at: job.part, to: job.dest)
      complete(id: id, error: nil)
    } catch {
      complete(id: id, error: LVDownloadError("io", error.localizedDescription))
    }
  }
}
