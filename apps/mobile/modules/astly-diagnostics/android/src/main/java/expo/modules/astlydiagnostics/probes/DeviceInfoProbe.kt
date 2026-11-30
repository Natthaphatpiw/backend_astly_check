package expo.modules.astlydiagnostics.probes

import android.app.ActivityManager
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.hardware.display.DisplayManager
import android.os.BatteryManager
import android.os.Build
import android.os.Environment
import android.os.PowerManager
import android.os.StatFs
import android.provider.Settings
import android.view.Display
import java.io.File

/**
 * Static facts the OS reports: identity, CPU, memory, storage, display and battery.
 * Raw values only: whether they match the model's specification is decided in TypeScript.
 */
object DeviceInfoProbe {
  /** Vendor properties that hold the commercial model name, in the order they are tried. */
  private val marketNameProperties = listOf(
    "ro.vivo.market.name",
    "ro.product.marketname",
    "ro.product.vendor.marketname",
    "ro.product.odm.marketname",
    "ro.vendor.oplus.market.name",
    "ro.oppo.market.name",
    "ro.config.marketing_name",
    "ro.product.model.display"
  )

  fun deviceInfo(context: Context): Map<String, Any?> {
    val activityManager = context.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
    val memory = ActivityManager.MemoryInfo()
    activityManager.getMemoryInfo(memory)
    val data = StatFs(Environment.getDataDirectory().path)
    val cores = Runtime.getRuntime().availableProcessors()
    val hasSocInfo = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
    val smallestWidthDp = context.resources.configuration.smallestScreenWidthDp

    return mapOf(
      "platform" to "android",
      "manufacturer" to Build.MANUFACTURER,
      "brand" to Build.BRAND,
      "model" to Build.MODEL,
      "marketName" to marketNameProperties.firstNotNullOfOrNull { SystemProps.get(it) },
      "device" to Build.DEVICE,
      "product" to Build.PRODUCT,
      "hardware" to Build.HARDWARE,
      "board" to Build.BOARD,
      "osName" to "Android",
      "osVersion" to Build.VERSION.RELEASE,
      "sdkInt" to Build.VERSION.SDK_INT,
      "securityPatch" to Build.VERSION.SECURITY_PATCH,
      "buildId" to Build.DISPLAY,
      "buildType" to Build.TYPE,
      "buildTags" to Build.TAGS,
      "cpuAbis" to Build.SUPPORTED_ABIS.toList(),
      "processorCount" to cores,
      "cpuMaxFreqKHz" to (0 until cores).map { readCpuMaxFreq(it) },
      "socManufacturer" to if (hasSocInfo) Build.SOC_MANUFACTURER else null,
      "socModel" to if (hasSocInfo) Build.SOC_MODEL else null,
      "totalMemoryBytes" to memory.totalMem.toDouble(),
      "availableMemoryBytes" to memory.availMem.toDouble(),
      "totalStorageBytes" to data.totalBytes.toDouble(),
      "freeStorageBytes" to data.availableBytes.toDouble(),
      "isEmulator" to Emulator.isEmulator(),
      "deviceType" to if (smallestWidthDp >= 600) "tablet" else "phone",
      "features" to features(context)
    )
  }

  private fun readCpuMaxFreq(core: Int): Int? = try {
    File("/sys/devices/system/cpu/cpu$core/cpufreq/cpuinfo_max_freq").readText().trim().toIntOrNull()
  } catch (_: Exception) {
    null
  }

  private fun features(context: Context): Map<String, Boolean> {
    val face = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && context.hasFeature(PackageManager.FEATURE_FACE)
    val iris = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && context.hasFeature(PackageManager.FEATURE_IRIS)
    return mapOf(
      "telephony" to context.hasFeature(PackageManager.FEATURE_TELEPHONY),
      "wifi" to context.hasFeature(PackageManager.FEATURE_WIFI),
      "bluetooth" to context.hasFeature(PackageManager.FEATURE_BLUETOOTH),
      "bluetoothLe" to context.hasFeature(PackageManager.FEATURE_BLUETOOTH_LE),
      "nfc" to context.hasFeature(PackageManager.FEATURE_NFC),
      "gps" to context.hasFeature(PackageManager.FEATURE_LOCATION_GPS),
      "camera" to context.hasFeature(PackageManager.FEATURE_CAMERA_ANY),
      "cameraFront" to context.hasFeature(PackageManager.FEATURE_CAMERA_FRONT),
      "cameraFlash" to context.hasFeature(PackageManager.FEATURE_CAMERA_FLASH),
      "microphone" to context.hasFeature(PackageManager.FEATURE_MICROPHONE),
      "fingerprint" to context.hasFeature(PackageManager.FEATURE_FINGERPRINT),
      "face" to face,
      "iris" to iris,
      "barometer" to context.hasFeature(PackageManager.FEATURE_SENSOR_BAROMETER),
      "compass" to context.hasFeature(PackageManager.FEATURE_SENSOR_COMPASS),
      "gyroscope" to context.hasFeature(PackageManager.FEATURE_SENSOR_GYROSCOPE),
      "proximity" to context.hasFeature(PackageManager.FEATURE_SENSOR_PROXIMITY),
      "lightSensor" to context.hasFeature(PackageManager.FEATURE_SENSOR_LIGHT)
    )
  }

  fun displayInfo(context: Context): Map<String, Any?> {
    val displayManager = context.getSystemService(Context.DISPLAY_SERVICE) as DisplayManager
    val display = displayManager.getDisplay(Display.DEFAULT_DISPLAY)
    val metrics = context.resources.displayMetrics
    val mode = display.mode
    // Physical size of the current mode, in the panel's natural orientation; report portrait.
    val width = minOf(mode.physicalWidth, mode.physicalHeight)
    val height = maxOf(mode.physicalWidth, mode.physicalHeight)

    @Suppress("DEPRECATION")
    val hdrTypes = try {
      display.hdrCapabilities?.supportedHdrTypes?.map {
        when (it) {
          Display.HdrCapabilities.HDR_TYPE_DOLBY_VISION -> "dolby_vision"
          Display.HdrCapabilities.HDR_TYPE_HDR10 -> "hdr10"
          Display.HdrCapabilities.HDR_TYPE_HLG -> "hlg"
          Display.HdrCapabilities.HDR_TYPE_HDR10_PLUS -> "hdr10_plus"
          else -> "type_$it"
        }
      } ?: emptyList()
    } catch (_: Exception) {
      emptyList()
    }

    val brightnessRaw = try {
      Settings.System.getInt(context.contentResolver, Settings.System.SCREEN_BRIGHTNESS)
    } catch (_: Exception) {
      -1
    }

    return mapOf(
      "widthPx" to width,
      "heightPx" to height,
      "densityDpi" to metrics.densityDpi,
      "xdpi" to metrics.xdpi.toDouble(),
      "ydpi" to metrics.ydpi.toDouble(),
      "refreshRateHz" to display.refreshRate.toDouble(),
      "supportedRefreshRatesHz" to display.supportedModes.map { it.refreshRate.toDouble() }.distinct().sorted(),
      "hdrTypes" to hdrTypes.distinct(),
      "isWideColorGamut" to if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) display.isWideColorGamut else null,
      // The setting is 0-255 on most devices; other scales are reported as unknown.
      "brightness" to if (brightnessRaw in 0..255) brightnessRaw / 255.0 else null
    )
  }

  fun batteryInfo(context: Context): Map<String, Any?> {
    // Sticky broadcast: registering with a null receiver returns the last value without listening.
    val intent: Intent? = context.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
    val manager = context.getSystemService(Context.BATTERY_SERVICE) as BatteryManager
    val powerManager = context.getSystemService(Context.POWER_SERVICE) as PowerManager

    val level = intent?.getIntExtra(BatteryManager.EXTRA_LEVEL, -1) ?: -1
    val scale = intent?.getIntExtra(BatteryManager.EXTRA_SCALE, -1) ?: -1
    val status = when (intent?.getIntExtra(BatteryManager.EXTRA_STATUS, -1)) {
      BatteryManager.BATTERY_STATUS_CHARGING -> "charging"
      BatteryManager.BATTERY_STATUS_DISCHARGING -> "discharging"
      BatteryManager.BATTERY_STATUS_FULL -> "full"
      BatteryManager.BATTERY_STATUS_NOT_CHARGING -> "not_charging"
      else -> "unknown"
    }
    val plugged = when (intent?.getIntExtra(BatteryManager.EXTRA_PLUGGED, -1)) {
      0 -> "none"
      BatteryManager.BATTERY_PLUGGED_AC -> "ac"
      BatteryManager.BATTERY_PLUGGED_USB -> "usb"
      BatteryManager.BATTERY_PLUGGED_WIRELESS -> "wireless"
      8 -> "dock" // BATTERY_PLUGGED_DOCK, API 33
      else -> "unknown"
    }
    val health = when (intent?.getIntExtra(BatteryManager.EXTRA_HEALTH, -1)) {
      BatteryManager.BATTERY_HEALTH_GOOD -> "good"
      BatteryManager.BATTERY_HEALTH_OVERHEAT -> "overheat"
      BatteryManager.BATTERY_HEALTH_DEAD -> "dead"
      BatteryManager.BATTERY_HEALTH_OVER_VOLTAGE -> "over_voltage"
      BatteryManager.BATTERY_HEALTH_COLD -> "cold"
      BatteryManager.BATTERY_HEALTH_UNSPECIFIED_FAILURE -> "failure"
      BatteryManager.BATTERY_HEALTH_UNKNOWN -> "unknown"
      else -> null
    }
    val voltage = intent?.getIntExtra(BatteryManager.EXTRA_VOLTAGE, -1) ?: -1
    val temperature = intent?.getIntExtra(BatteryManager.EXTRA_TEMPERATURE, Int.MIN_VALUE) ?: Int.MIN_VALUE
    // EXTRA_CYCLE_COUNT, Android 14.
    val cycles = if (Build.VERSION.SDK_INT >= 34) intent?.getIntExtra("android.os.extra.CYCLE_COUNT", -1) ?: -1 else -1

    return mapOf(
      "levelPercent" to if (level >= 0 && scale > 0) level * 100.0 / scale else null,
      "status" to status,
      "plugged" to plugged,
      "health" to health,
      "voltageMv" to voltage.takeIf { it > 0 },
      "temperatureC" to if (temperature != Int.MIN_VALUE) temperature / 10.0 else null,
      "technology" to intent?.getStringExtra(BatteryManager.EXTRA_TECHNOLOGY),
      "cycleCount" to cycles.takeIf { it >= 0 },
      "chargeCounterUah" to manager.property(BatteryManager.BATTERY_PROPERTY_CHARGE_COUNTER),
      "currentNowUa" to manager.property(BatteryManager.BATTERY_PROPERTY_CURRENT_NOW),
      "currentAverageUa" to manager.property(BatteryManager.BATTERY_PROPERTY_CURRENT_AVERAGE),
      "designCapacityMah" to designCapacityMah(context),
      "lowPowerMode" to powerManager.isPowerSaveMode
    )
  }

  /** Integer property, or null where the fuel gauge does not report it. */
  private fun BatteryManager.property(id: Int): Int? = try {
    getIntProperty(id).takeIf { it != Int.MIN_VALUE && it != 0 }
  } catch (_: Exception) {
    null
  }

  /**
   * The capacity declared in the vendor power profile (`com.android.internal.os.PowerProfile`).
   * It is a hidden class, so this may stop working on a future Android; it then reports null.
   */
  private fun designCapacityMah(context: Context): Double? = try {
    val profileClass = Class.forName("com.android.internal.os.PowerProfile")
    val profile = profileClass.getConstructor(Context::class.java).newInstance(context)
    val capacity = profileClass.getMethod("getBatteryCapacity").invoke(profile) as Double
    capacity.takeIf { it > 0 }
  } catch (_: Throwable) {
    null
  }
}
