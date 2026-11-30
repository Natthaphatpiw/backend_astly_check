package expo.modules.astlydiagnostics.probes

import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.os.SystemClock
import androidx.core.content.ContextCompat
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.concurrent.TimeUnit

internal fun Context.hasPermission(permission: String): Boolean =
  ContextCompat.checkSelfPermission(this, permission) == PackageManager.PERMISSION_GRANTED

internal fun Context.hasFeature(feature: String): Boolean = packageManager.hasSystemFeature(feature)

internal fun elapsedMs(startNs: Long): Double = (SystemClock.elapsedRealtimeNanos() - startNs) / 1_000_000.0

/** Packs floats as little-endian float32, the format the TypeScript side reads with Float32Array. */
internal fun floatsToBytes(values: FloatArray, count: Int = values.size): ByteArray {
  val buffer = ByteBuffer.allocate(count * 4).order(ByteOrder.LITTLE_ENDIAN)
  buffer.asFloatBuffer().put(values, 0, count)
  return buffer.array()
}

internal fun bytesToFloats(bytes: ByteArray): FloatArray {
  val floats = FloatArray(bytes.size / 4)
  ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN).asFloatBuffer().get(floats)
  return floats
}

/** Growable float buffer for fixed-stride records such as [tMs, x, y, z]. */
internal class FloatRecords(private val stride: Int, initialRecords: Int = 1024) {
  private var data = FloatArray(stride * initialRecords)
  var count = 0
    private set

  @Synchronized
  fun add(vararg values: Float) {
    if ((count + 1) * stride > data.size) {
      data = data.copyOf(data.size * 2)
    }
    val base = count * stride
    for (i in 0 until stride) {
      data[base + i] = if (i < values.size) values[i] else 0f
    }
    count++
  }

  /** The records as float32 bytes; `shiftFirst` is added to the first value of each record (its time). */
  @Synchronized
  fun toBytes(shiftFirst: Float = 0f): ByteArray {
    if (shiftFirst == 0f) return floatsToBytes(data, count * stride)
    val copy = data.copyOf(count * stride)
    for (i in 0 until count) copy[i * stride] += shiftFirst
    return floatsToBytes(copy)
  }
}

/**
 * Android system properties. Reflection on android.os.SystemProperties is restricted for apps,
 * so this reads the output of `getprop` once; SELinux decides which properties appear.
 */
internal object SystemProps {
  @Volatile private var cache: Map<String, String>? = null

  fun all(): Map<String, String> {
    cache?.let { return it }
    val parsed = HashMap<String, String>()
    try {
      val process = ProcessBuilder("/system/bin/getprop").redirectErrorStream(true).start()
      val pattern = Regex("""^\[(.+?)]: \[(.*)]$""")
      process.inputStream.bufferedReader().useLines { lines ->
        lines.forEach { line -> pattern.find(line)?.let { parsed[it.groupValues[1]] = it.groupValues[2] } }
      }
      process.waitFor(2, TimeUnit.SECONDS)
      process.destroy()
    } catch (_: Exception) {
      // No getprop: every property reads as missing.
    }
    cache = parsed
    return parsed
  }

  fun get(key: String): String? = all()[key]?.takeIf { it.isNotEmpty() }
}

internal object Emulator {
  /** Each check that matched, so the report can say why a device was treated as an emulator. */
  fun signals(): List<String> {
    val found = ArrayList<String>()
    if (Build.FINGERPRINT.startsWith("generic") || Build.FINGERPRINT.contains("emulator")) found += "fingerprint"
    if (Build.HARDWARE.contains("goldfish") || Build.HARDWARE.contains("ranchu")) found += "hardware"
    if (Build.MODEL.contains("Emulator") || Build.MODEL.contains("Android SDK built for")) found += "model"
    if (Build.PRODUCT.contains("sdk_gphone") || Build.PRODUCT.startsWith("sdk_")) found += "product"
    if (SystemProps.get("ro.kernel.qemu") == "1" || SystemProps.get("ro.boot.qemu") == "1") found += "qemu"
    return found
  }

  fun isEmulator(): Boolean = signals().isNotEmpty()
}
