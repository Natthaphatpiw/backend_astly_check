import Foundation

/// A fixed UInt32 workload. It must produce the same checksums as the Kotlin version and as the
/// TypeScript reference, so every operation wraps exactly like 32-bit unsigned arithmetic.
/// Known answers: rounds 10, seed 1 -> 721415899; rounds 1000, seed 0x2545F491 -> 3395614968;
/// rounds 40_000_000, seed 0x2545F491 -> 996829437.
enum CpuBenchmarkProbe {
  static func run(rounds: Int, seed: Int, threads: Int, completion: @escaping (ProbeResult) -> Void) {
    ProbeQueues.compute.async {
      completion(measure(rounds: rounds, seed: seed, threads: threads))
    }
  }

  private static func measure(rounds requestedRounds: Int, seed requestedSeed: Int, threads requestedThreads: Int) -> ProbeResult {
    let rounds = max(0, requestedRounds)
    let threads = min(max(1, requestedThreads), 64)
    // JavaScript may pass the seed as a signed 32-bit number; keep its bit pattern.
    let seed = UInt32(truncatingIfNeeded: requestedSeed)

    let singleStart = ProbeClock.now()
    let single = workload(rounds: rounds, seed: seed)
    let singleMs = ProbeClock.ms(since: singleStart)

    // Each thread writes only its own slot, so no lock is needed.
    let results = UnsafeMutableBufferPointer<UInt32>.allocate(capacity: threads)
    results.initialize(repeating: 0)
    defer { results.deallocate() }

    let multiStart = ProbeClock.now()
    DispatchQueue.concurrentPerform(iterations: threads) { index in
      results[index] = workload(rounds: rounds, seed: seed)
    }
    let multiMs = ProbeClock.ms(since: multiStart)

    var checksums = [String(single)]
    for index in 0..<threads {
      checksums.append(String(results[index]))
    }

    return [
      "rounds": rounds,
      "threads": threads,
      "singleThreadMs": singleMs,
      "multiThreadMs": multiMs,
      "checksums": checksums,
      "error": NSNull(),
    ]
  }

  @inline(never)
  static func workload(rounds: Int, seed: UInt32) -> UInt32 {
    var x: UInt32 = seed == 0 ? 0x9E37_79B9 : seed
    var acc: UInt32 = 0
    var i = 0
    while i < rounds {
      x ^= x << 13
      x ^= x >> 17
      x ^= x << 5
      acc = (acc ^ x) &* 16_777_619
      acc = acc &+ UInt32(truncatingIfNeeded: i)
      i += 1
    }
    return acc
  }
}
