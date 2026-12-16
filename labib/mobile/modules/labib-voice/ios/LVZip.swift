import Foundation
import zlib

enum LVZipError: Error {
  case badArchive(String)
  case inflateFailed
}

/// Minimal safe ZIP extractor using Central Directory records + system libz (no external pods).
enum LVZip {
  private static func u16(_ data: Data, _ offset: Int) -> UInt16 {
    UInt16(data[offset]) | (UInt16(data[offset + 1]) << 8)
  }

  private static func u32(_ data: Data, _ offset: Int) -> UInt32 {
    UInt32(data[offset])
      | (UInt32(data[offset + 1]) << 8)
      | (UInt32(data[offset + 2]) << 16)
      | (UInt32(data[offset + 3]) << 24)
  }

  /// Extracts every entry whose path starts with `stripPrefix` into `destDir`.
  static func extract(zipURL: URL, destDir: URL, stripPrefix: String) throws {
    let data = try Data(contentsOf: zipURL, options: .mappedIfSafe)
    let count = data.count
    guard count >= 22 else { throw LVZipError.badArchive("truncated zip") }

    // Search backwards for End of Central Directory signature 0x06054b50.
    let minSearch = max(0, count - 65557)
    var eocd = -1
    var i = count - 22
    while i >= minSearch {
      if u32(data, i) == 0x06054b50 { eocd = i; break }
      i -= 1
    }
    guard eocd >= 0 else { throw LVZipError.badArchive("EOCD not found") }

    let totalEntries = Int(u16(data, eocd + 10))
    let cdOffset = Int(u32(data, eocd + 16))
    guard cdOffset >= 0, cdOffset < eocd else { throw LVZipError.badArchive("bad CD offset") }

    let fm = FileManager.default
    try fm.createDirectory(at: destDir, withIntermediateDirectories: true)
    let rootStd = destDir.standardizedFileURL.path

    var cursor = cdOffset
    for _ in 0..<totalEntries {
      guard cursor + 46 <= count, u32(data, cursor) == 0x02014b50 else {
        throw LVZipError.badArchive("bad central file header")
      }
      let method = u16(data, cursor + 10)
      let compSize = Int(u32(data, cursor + 20))
      let uncompSize = Int(u32(data, cursor + 24))
      let nameLen = Int(u16(data, cursor + 28))
      let extraLen = Int(u16(data, cursor + 30))
      let commentLen = Int(u16(data, cursor + 32))
      let extAttrs = u32(data, cursor + 38)
      let lfhOffset = Int(u32(data, cursor + 42))
      let nameStart = cursor + 46
      cursor = nameStart + nameLen + extraLen + commentLen
      guard nameStart + nameLen <= count else { throw LVZipError.badArchive("truncated name") }

      let rawName = String(data: data[nameStart..<(nameStart + nameLen)], encoding: .utf8) ?? ""
      // Reject symlinks (mode S_IFLNK = 0120000 in upper 16 bits).
      if ((extAttrs >> 16) & 0o170000) == 0o120000 { continue }
      guard rawName.hasPrefix(stripPrefix) else { continue }
      let rel = String(rawName.dropFirst(stripPrefix.count))
      if rel.isEmpty || rel.hasSuffix("/") { continue }
      if rel.contains("..") || rel.hasPrefix("/") { throw LVZipError.badArchive("unsafe path") }

      let targetURL = destDir.appendingPathComponent(rel).standardizedFileURL
      guard targetURL.path.hasPrefix(rootStd + "/") else { throw LVZipError.badArchive("path escape") }

      guard lfhOffset + 30 <= count, u32(data, lfhOffset) == 0x04034b50 else {
        throw LVZipError.badArchive("bad local header")
      }
      let lfhNameLen = Int(u16(data, lfhOffset + 26))
      let lfhExtraLen = Int(u16(data, lfhOffset + 28))
      let payloadStart = lfhOffset + 30 + lfhNameLen + lfhExtraLen
      let payloadEnd = payloadStart + compSize
      guard payloadEnd <= count else { throw LVZipError.badArchive("truncated entry payload") }

      let parent = targetURL.deletingLastPathComponent()
      try fm.createDirectory(at: parent, withIntermediateDirectories: true)

      let compressed = data[payloadStart..<payloadEnd]
      let output: Data
      if method == 0 {
        output = Data(compressed)
      } else if method == 8 {
        output = try inflateRaw(Data(compressed), expectedSize: uncompSize)
      } else {
        throw LVZipError.badArchive("unsupported compression \(method)")
      }
      try output.write(to: targetURL, options: .atomic)
    }
  }

  private static func inflateRaw(_ src: Data, expectedSize: Int) throws -> Data {
    if expectedSize == 0 { return Data() }
    var out = Data(count: max(expectedSize, 1024))
    var stream = z_stream()
    let initRc = inflateInit2_(&stream, -MAX_WBITS, ZLIB_VERSION, Int32(MemoryLayout<z_stream>.size))
    guard initRc == Z_OK else { throw LVZipError.inflateFailed }
    defer { inflateEnd(&stream) }

    var written = 0
    try src.withUnsafeBytes { srcBuf in
      guard let base = srcBuf.bindMemory(to: Bytef.self).baseAddress else { return }
      stream.next_in = UnsafeMutablePointer(mutating: base)
      stream.avail_in = uInt(src.count)

      while true {
        if written >= out.count {
          out.count += max(65536, out.count / 2)
        }
        let avail = out.count - written
        let rc: Int32 = out.withUnsafeMutableBytes { dstBuf in
          let ptr = dstBuf.bindMemory(to: Bytef.self).baseAddress!.advanced(by: written)
          stream.next_out = ptr
          stream.avail_out = uInt(avail)
          return zlib.inflate(&stream, Z_NO_FLUSH)
        }
        written = Int(stream.total_out)
        if rc == Z_STREAM_END { break }
        if rc != Z_OK { throw LVZipError.inflateFailed }
      }
    }
    out.count = written
    return out
  }
}
