package expo.modules.astlydiagnostics.probes

import android.app.ActivityManager
import android.content.Context
import android.os.Build
import android.os.Environment
import android.os.StatFs

/**
 * Reads facts the OS reports about the hardware. Raw values only: whether they match the
 * specification expected for the model is decided in TypeScript.
 */
object HardwareFactsProbe {
  /** Keys match `NativeHardwareFacts` in src/AstlyDiagnosticsModule.ts. */
  fun read(context: Context): Map<String, Any?> {
    val activityManager = context.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
    val memoryInfo = ActivityManager.MemoryInfo()
    activityManager.getMemoryInfo(memoryInfo)

    // The /data partition: what the user can fill, smaller than the advertised capacity.
    val dataPartition = StatFs(Environment.getDataDirectory().path)

    // SoC names were added in Android 12 (API 31).
    val hasSocInfo = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
    val socManufacturer: String? = if (hasSocInfo) Build.SOC_MANUFACTURER else null
    val socModel: String? = if (hasSocInfo) Build.SOC_MODEL else null

    return mapOf(
      "modelIdentifier" to Build.MODEL,
      "processorCount" to Runtime.getRuntime().availableProcessors(),
      "totalMemoryBytes" to memoryInfo.totalMem.toDouble(),
      "totalStorageBytes" to dataPartition.totalBytes.toDouble(),
      "socManufacturer" to socManufacturer,
      "socModel" to socModel,
      "securityPatch" to Build.VERSION.SECURITY_PATCH,
      "isEmulator" to isEmulator()
    )
  }

  private fun isEmulator(): Boolean {
    return Build.FINGERPRINT.startsWith("generic") ||
      Build.FINGERPRINT.contains("emulator") ||
      Build.HARDWARE.contains("goldfish") ||
      Build.HARDWARE.contains("ranchu") ||
      Build.MODEL.contains("Emulator") ||
      Build.MODEL.contains("Android SDK built for") ||
      Build.PRODUCT.contains("sdk_gphone")
  }
}
