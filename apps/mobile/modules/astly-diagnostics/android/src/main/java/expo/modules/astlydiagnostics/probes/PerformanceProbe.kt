package expo.modules.astlydiagnostics.probes

import android.content.Context
import android.os.StatFs
import android.os.SystemClock
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.Random
import java.util.concurrent.CountDownLatch

/** CPU, memory and storage workloads. Each returns timings and whether the data came back intact. */
object PerformanceProbe {
  /**
   * The fixed integer workload. TypeScript holds the expected checksum for the default options,
   * and the iOS implementation must produce the same bits: xorshift32, then an FNV-style mix.
   */
  fun workload(rounds: Int, seed: Int): Int {
    var x = if (seed == 0) 0x9E3779B9.toInt() else seed
    var acc = 0
    for (i in 0 until rounds) {
      x = x xor (x shl 13)
      x = x xor (x ushr 17)
      x = x xor (x shl 5)
      acc = (acc xor x) * 16777619
      acc += i
    }
    return acc
  }

  private fun unsigned(value: Int): String = (value.toLong() and 0xFFFF_FFFFL).toString()

  fun cpuBenchmark(rounds: Int, seedValue: Double, threadCount: Int): Map<String, Any?> {
    val seed = seedValue.toLong().toInt()
    val threads = threadCount.coerceIn(1, 64)

    val singleStart = SystemClock.elapsedRealtimeNanos()
    val single = workload(rounds, seed)
    val singleMs = elapsedMs(singleStart)

    val results = IntArray(threads)
    val ready = CountDownLatch(threads)
    val go = CountDownLatch(1)
    val done = CountDownLatch(threads)
    val workers = (0 until threads).map { index ->
      Thread {
        ready.countDown()
        go.await()
        results[index] = workload(rounds, seed)
        done.countDown()
      }.apply { start() }
    }
    ready.await()
    val multiStart = SystemClock.elapsedRealtimeNanos()
    go.countDown()
    done.await()
    val multiMs = elapsedMs(multiStart)
    workers.forEach { it.join() }

    return mapOf(
      "rounds" to rounds,
      "threads" to threads,
      "singleThreadMs" to singleMs,
      "multiThreadMs" to multiMs,
      "checksums" to listOf(unsigned(single)) + results.map { unsigned(it) },
      "error" to null
    )
  }

  /** Writes a word pattern into native memory and reads it back. */
  fun memoryTest(bytesValue: Double): Map<String, Any?> {
    val words = (bytesValue / 4).toLong().coerceIn(1, Int.MAX_VALUE / 4L).toInt()
    val buffer = try {
      ByteBuffer.allocateDirect(words * 4).order(ByteOrder.nativeOrder())
    } catch (_: OutOfMemoryError) {
      return mapOf("bytes" to bytesValue, "writeMs" to 0.0, "readMs" to 0.0, "mismatches" to 0, "error" to "failed")
    }
    val ints = buffer.asIntBuffer()
    val writeStart = SystemClock.elapsedRealtimeNanos()
    for (i in 0 until words) {
      ints.put(i, i * -1640531535 + -1515870811) // i * 2654435761 + 0xA5A5A5A5 as 32-bit
    }
    val writeMs = elapsedMs(writeStart)
    var mismatches = 0
    val readStart = SystemClock.elapsedRealtimeNanos()
    for (i in 0 until words) {
      if (ints.get(i) != i * -1640531535 + -1515870811) mismatches++
    }
    val readMs = elapsedMs(readStart)
    return mapOf(
      "bytes" to words * 4.0,
      "writeMs" to writeMs,
      "readMs" to readMs,
      "mismatches" to mismatches,
      "error" to null
    )
  }

  /** Writes pseudo-random data to the cache directory, syncs it to flash, reads it back and compares. */
  fun storageTest(context: Context, bytesValue: Double): Map<String, Any?> {
    val chunkSize = 1 shl 20
    val chunks = (bytesValue / chunkSize).toInt().coerceAtLeast(1)
    val total = chunks.toDouble() * chunkSize
    val directory = context.cacheDir
    val free = try {
      StatFs(directory.path).availableBytes.toDouble()
    } catch (_: Exception) {
      null
    }
    fun result(writeMs: Double, readMs: Double, match: Boolean, error: String?) = mapOf(
      "bytes" to total,
      "writeMs" to writeMs,
      "readMs" to readMs,
      "match" to match,
      "freeBytesBefore" to free,
      "error" to error
    )
    if (free != null && free < total * 2) {
      return result(0.0, 0.0, false, "insufficient_space")
    }

    val file = File(directory, "astly-storage-test.bin")
    val expected = ByteArray(chunkSize)
    val actual = ByteArray(chunkSize)
    return try {
      val writeStart = SystemClock.elapsedRealtimeNanos()
      FileOutputStream(file).use { out ->
        for (chunk in 0 until chunks) {
          Random(0x5EED0000L + chunk).nextBytes(expected)
          out.write(expected)
        }
        out.flush()
        out.fd.sync()
      }
      val writeMs = elapsedMs(writeStart)

      var match = true
      val readStart = SystemClock.elapsedRealtimeNanos()
      FileInputStream(file).use { input ->
        for (chunk in 0 until chunks) {
          var offset = 0
          while (offset < chunkSize) {
            val read = input.read(actual, offset, chunkSize - offset)
            if (read < 0) break
            offset += read
          }
          Random(0x5EED0000L + chunk).nextBytes(expected)
          if (offset != chunkSize || !expected.contentEquals(actual)) match = false
        }
      }
      result(writeMs, elapsedMs(readStart), match, null)
    } catch (_: Exception) {
      result(0.0, 0.0, false, "io_error")
    } finally {
      file.delete()
    }
  }
}
