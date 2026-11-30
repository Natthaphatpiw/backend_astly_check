import Foundation
import os

/// Writes a known pattern into a fresh allocation, reads it back and counts words that differ.
enum MemoryTestProbe {
  private static let headroomBytes = 64 * 1024 * 1024

  static func run(bytes: Int, completion: @escaping (ProbeResult) -> Void) {
    ProbeQueues.compute.async {
      completion(measure(bytes: bytes))
    }
  }

  private static func measure(bytes requested: Int) -> ProbeResult {
    let wordCount = max(0, requested) / MemoryLayout<UInt32>.size
    let bytes = wordCount * MemoryLayout<UInt32>.size

    func result(writeMs: Double, readMs: Double, mismatches: Int, error: String?) -> ProbeResult {
      return [
        "bytes": bytes,
        "writeMs": writeMs,
        "readMs": readMs,
        "mismatches": mismatches,
        "error": nullable(error),
      ]
    }

    guard wordCount > 0 else {
      return result(writeMs: 0, readMs: 0, mismatches: 0, error: nil)
    }
    // Touching more memory than iOS allows this app gets the app killed mid-inspection, so a
    // request that does not fit (with headroom for the app itself) is refused. 0 means the OS
    // reports no limit, as on the Simulator.
    let available = Int(os_proc_available_memory())
    if available > 0 && bytes + headroomBytes > available {
      return result(writeMs: 0, readMs: 0, mismatches: 0, error: "insufficient_memory")
    }
    // malloc returns nil instead of trapping when the allocation cannot be made.
    guard let raw = malloc(bytes) else {
      return result(writeMs: 0, readMs: 0, mismatches: 0, error: "failed")
    }
    defer { free(raw) }
    let words = raw.bindMemory(to: UInt32.self, capacity: wordCount)

    let writeStart = ProbeClock.now()
    writePattern(words, count: wordCount)
    let writeMs = ProbeClock.ms(since: writeStart)

    let readStart = ProbeClock.now()
    let mismatches = countMismatches(words, count: wordCount)
    let readMs = ProbeClock.ms(since: readStart)

    return result(writeMs: writeMs, readMs: readMs, mismatches: mismatches, error: nil)
  }

  // The write and the read live in separate functions that are never inlined, so the optimizer
  // cannot prove the read-back equal to what was written and skip the memory accesses.
  @inline(never)
  private static func writePattern(_ words: UnsafeMutablePointer<UInt32>, count: Int) {
    var i = 0
    while i < count {
      words[i] = expected(i)
      i += 1
    }
  }

  @inline(never)
  private static func countMismatches(_ words: UnsafeMutablePointer<UInt32>, count: Int) -> Int {
    var mismatches = 0
    var i = 0
    while i < count {
      if words[i] != expected(i) {
        mismatches += 1
      }
      i += 1
    }
    return mismatches
  }

  @inline(__always)
  private static func expected(_ index: Int) -> UInt32 {
    return UInt32(truncatingIfNeeded: index) &* 2_654_435_761 &+ 0xA5A5_A5A5
  }
}
