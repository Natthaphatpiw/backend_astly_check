import Foundation

/// Writes pseudo-random data to a file in Caches, syncs it to flash, reads it back and compares
/// every byte with the regenerated data, then deletes the file.
enum StorageTestProbe {
  private static let chunkSize = 1 << 20
  /// The test refuses to run when it would leave less than this much free space.
  private static let headroomBytes = 200.0 * 1024 * 1024

  static func run(bytes: Int, completion: @escaping (ProbeResult) -> Void) {
    ProbeQueues.compute.async {
      completion(measure(bytes: bytes))
    }
  }

  private static func measure(bytes requested: Int) -> ProbeResult {
    let total = max(0, requested)
    // Required-reason API (disk space, E174.1): checks there is room before writing.
    let freeBefore = StorageSpace.read().free

    func result(writeMs: Double, readMs: Double, match: Bool, error: String?) -> ProbeResult {
      return [
        "bytes": total,
        "writeMs": writeMs,
        "readMs": readMs,
        "match": match,
        "freeBytesBefore": nullable(freeBefore),
        "error": nullable(error),
      ]
    }

    guard total > 0 else {
      return result(writeMs: 0, readMs: 0, match: true, error: nil)
    }
    if let free = freeBefore, Double(total) + headroomBytes > free {
      return result(writeMs: 0, readMs: 0, match: false, error: "insufficient_space")
    }

    let fileManager = FileManager.default
    let directory = fileManager.urls(for: .cachesDirectory, in: .userDomainMask).first ?? fileManager.temporaryDirectory
    let url = directory.appendingPathComponent("astly-storage-test-\(UUID().uuidString).bin")
    defer { try? fileManager.removeItem(at: url) }

    var words = [UInt32](repeating: 0, count: chunkSize / MemoryLayout<UInt32>.size)

    // Write. Only the write calls and the final sync are timed, not the data generation.
    var writeSeconds = 0.0
    do {
      guard fileManager.createFile(atPath: url.path, contents: nil) else {
        return result(writeMs: 0, readMs: 0, match: false, error: "io_error")
      }
      let handle = try FileHandle(forWritingTo: url)
      // F_NOCACHE keeps the data out of the page cache, so the read below comes from flash.
      _ = fcntl(handle.fileDescriptor, F_NOCACHE, 1)
      var offset = 0
      var index = 0
      while offset < total {
        let length = min(chunkSize, total - offset)
        let piece = chunk(&words, index: index, length: length)
        let start = ProbeClock.now()
        try handle.write(contentsOf: piece)
        writeSeconds += ProbeClock.now() - start
        offset += length
        index += 1
      }
      let syncStart = ProbeClock.now()
      try handle.synchronize()
      try handle.close()
      writeSeconds += ProbeClock.now() - syncStart
    } catch {
      return result(writeMs: writeSeconds * 1000, readMs: 0, match: false, error: "io_error")
    }

    // Read back and compare.
    var readSeconds = 0.0
    var match = true
    do {
      let handle = try FileHandle(forReadingFrom: url)
      defer { try? handle.close() }
      _ = fcntl(handle.fileDescriptor, F_NOCACHE, 1)
      var offset = 0
      var index = 0
      while offset < total {
        let length = min(chunkSize, total - offset)
        let start = ProbeClock.now()
        var data = Data()
        while data.count < length {
          guard let part = try handle.read(upToCount: length - data.count), !part.isEmpty else {
            break
          }
          data.append(part)
        }
        readSeconds += ProbeClock.now() - start
        if data != chunk(&words, index: index, length: length) {
          match = false
        }
        offset += length
        index += 1
      }
    } catch {
      return result(writeMs: writeSeconds * 1000, readMs: readSeconds * 1000, match: false, error: "io_error")
    }

    return result(writeMs: writeSeconds * 1000, readMs: readSeconds * 1000, match: match, error: nil)
  }

  /// The bytes of chunk `index`: an xorshift32 stream seeded from the index, so it can be
  /// regenerated for the comparison without keeping the written data in memory.
  private static func chunk(_ words: inout [UInt32], index: Int, length: Int) -> Data {
    var x = (UInt32(truncatingIfNeeded: index) &+ 1) &* 0x9E37_79B9
    if x == 0 {
      x = 0x2545_F491
    }
    for i in 0..<words.count {
      x ^= x << 13
      x ^= x >> 17
      x ^= x << 5
      words[i] = x
    }
    return words.withUnsafeBytes { Data(bytes: $0.baseAddress!, count: length) }
  }
}
