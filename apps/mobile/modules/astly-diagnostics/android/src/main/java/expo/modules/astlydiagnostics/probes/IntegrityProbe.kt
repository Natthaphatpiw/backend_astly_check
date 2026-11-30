package expo.modules.astlydiagnostics.probes

import android.app.KeyguardManager
import android.app.admin.DevicePolicyManager
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.os.OutcomeReceiver
import android.os.UserManager
import android.provider.Settings
import android.telephony.TelephonyManager
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withTimeoutOrNull
import java.io.File
import kotlin.coroutines.resume

/**
 * Signals that the software was modified (root, unlocked bootloader, hooks) and signals that
 * a lender or organisation controls the device. Finding none is not proof of a clean device:
 * the TypeScript rules never turn an empty result into a PASS.
 */
object IntegrityProbe {
  private val rootPaths = listOf(
    "/system/bin/su",
    "/system/xbin/su",
    "/sbin/su",
    "/su/bin/su",
    "/system/sbin/su",
    "/vendor/bin/su",
    "/data/local/su",
    "/data/local/bin/su",
    "/data/local/xbin/su",
    "/system/bin/.ext/su",
    "/cache/su",
    "/data/adb/magisk",
    "/system/app/Superuser.apk"
  )

  fun integrity(context: Context): Map<String, Any?> {
    val resolver = context.contentResolver
    val flashLocked = SystemProps.get("ro.boot.flash.locked")
    val vbmetaState = SystemProps.get("ro.boot.vbmeta.device_state")
    val bootloaderLocked = when {
      flashLocked == "1" -> true
      flashLocked == "0" -> false
      vbmetaState == "locked" -> true
      vbmetaState == "unlocked" -> false
      else -> null
    }
    val debuggable = SystemProps.get("ro.debuggable")
    val emulatorSignals = Emulator.signals()

    return mapOf(
      "emulator" to emulatorSignals.isNotEmpty(),
      "emulatorSignals" to emulatorSignals,
      "rootPaths" to rootPaths.filter { runCatching { File(it).exists() }.getOrDefault(false) },
      "testKeys" to (Build.TAGS?.contains("test-keys") == true),
      "verifiedBootState" to SystemProps.get("ro.boot.verifiedbootstate"),
      "bootloaderLocked" to bootloaderLocked,
      "debuggableBuild" to debuggable?.let { it == "1" },
      "adbEnabled" to runCatching { Settings.Global.getInt(resolver, Settings.Global.ADB_ENABLED) == 1 }.getOrNull(),
      "developerOptionsEnabled" to runCatching {
        Settings.Global.getInt(resolver, Settings.Global.DEVELOPMENT_SETTINGS_ENABLED) == 1
      }.getOrNull(),
      "hookSignals" to hookSignals()
    )
  }

  private fun hookSignals(): List<String> {
    val found = LinkedHashSet<String>()
    if (runCatching { Class.forName("de.robv.android.xposed.XposedBridge") }.isSuccess) found += "xposed"
    // Libraries mapped into this process. Reading our own maps needs no permission.
    runCatching {
      File("/proc/self/maps").useLines { lines ->
        lines.forEach { line ->
          val lower = line.lowercase()
          when {
            "frida" in lower -> found += "frida"
            "lsposed" in lower || "edxposed" in lower || "xposed" in lower -> found += "xposed"
            "substrate" in lower -> found += "substrate"
          }
        }
      }
    }
    return found.toList()
  }

  /** User restrictions an MDM or a lender's locking app typically sets. */
  private val restrictionNames = listOf(
    "no_factory_reset",
    "no_safe_boot",
    "no_debugging_features",
    "no_modify_accounts",
    "no_add_user",
    "no_install_unknown_sources",
    "no_uninstall_apps",
    "no_config_date_time",
    "no_usb_file_transfer"
  )

  /**
   * System properties in which a vendor publishes its financing-lock state. Samsung Knox Guard
   * is the known one; whether an app may read it is up to the device's SELinux policy, so a
   * missing key means "not readable", not "no lock".
   */
  private val vendorLockProperties = listOf(
    "knox.kg.state",
    "ro.boot.kg.state",
    "ro.boot.kg",
    "vendor.knox.kg.state"
  )

  private fun simStateName(state: Int): String = when (state) {
    TelephonyManager.SIM_STATE_ABSENT -> "absent"
    TelephonyManager.SIM_STATE_READY -> "ready"
    TelephonyManager.SIM_STATE_PIN_REQUIRED -> "pin_required"
    TelephonyManager.SIM_STATE_PUK_REQUIRED -> "puk_required"
    TelephonyManager.SIM_STATE_NETWORK_LOCKED -> "network_locked"
    TelephonyManager.SIM_STATE_NOT_READY -> "not_ready"
    TelephonyManager.SIM_STATE_PERM_DISABLED -> "perm_disabled"
    TelephonyManager.SIM_STATE_CARD_IO_ERROR -> "card_io_error"
    TelephonyManager.SIM_STATE_CARD_RESTRICTED -> "card_restricted"
    else -> "unknown"
  }

  /** State of every SIM slot. A carrier lock only shows once a SIM of another carrier is refused. */
  private fun simStates(context: Context): List<String> {
    val telephony = context.getSystemService(Context.TELEPHONY_SERVICE) as? TelephonyManager ?: return emptyList()
    if (!context.hasFeature(PackageManager.FEATURE_TELEPHONY)) return emptyList()
    val slots = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      telephony.activeModemCount
    } else {
      @Suppress("DEPRECATION")
      telephony.phoneCount
    }
    return (0 until maxOf(1, slots)).map { slot ->
      simStateName(runCatching { telephony.getSimState(slot) }.getOrDefault(TelephonyManager.SIM_STATE_UNKNOWN))
    }
  }

  /**
   * `packages`: the catalogue of lock and management apps from TypeScript. Each one is also
   * declared in the manifest `<queries>` (app.config.ts); without that Android 11+ answers
   * "not installed" for every package.
   */
  suspend fun locks(context: Context, packages: List<String>): Map<String, Any?> {
    val policy = context.getSystemService(Context.DEVICE_POLICY_SERVICE) as DevicePolicyManager
    val packageManager = context.packageManager
    val admins = (policy.activeAdmins ?: emptyList()).map { component ->
      val pkg = component.packageName
      val label = runCatching {
        packageManager.getApplicationLabel(packageManager.getApplicationInfo(pkg, 0)).toString()
      }.getOrNull()
      mapOf(
        "packageName" to pkg,
        "label" to label,
        "isDeviceOwner" to runCatching { policy.isDeviceOwnerApp(pkg) }.getOrDefault(false),
        "isProfileOwner" to runCatching { policy.isProfileOwnerApp(pkg) }.getOrDefault(false)
      )
    }.distinctBy { it["packageName"] }

    val installed = packages.distinct().mapNotNull { pkg ->
      runCatching { packageManager.getApplicationInfo(pkg, 0) }.getOrNull()?.let { info ->
        mapOf(
          "packageName" to pkg,
          "label" to runCatching { packageManager.getApplicationLabel(info).toString() }.getOrNull(),
          "enabled" to info.enabled
        )
      }
    }

    val userManager = context.getSystemService(Context.USER_SERVICE) as UserManager
    val restrictions = restrictionNames.associateWith { name ->
      runCatching { userManager.hasUserRestriction(name) }.getOrDefault(false)
    }
    val keyguard = context.getSystemService(Context.KEYGUARD_SERVICE) as KeyguardManager
    val organizationOwned = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      runCatching { policy.isOrganizationOwnedDeviceWithManagedProfile }.getOrNull()
    } else {
      null
    }

    return mapOf(
      "supported" to true,
      "activeAdmins" to admins,
      "kioskApps" to kioskApps(context),
      "userRestrictions" to restrictions,
      "deviceSecure" to keyguard.isDeviceSecure,
      "installedLockApps" to installed,
      "vendorProps" to vendorLockProperties.mapNotNull { key -> SystemProps.get(key)?.let { key to it } }.toMap(),
      "organizationOwned" to organizationOwned,
      "telephony" to context.hasFeature(PackageManager.FEATURE_TELEPHONY),
      "simStates" to simStates(context)
    )
  }

  /**
   * Android 14 Device Lock: the financing kiosk app a lender registered. The call is refused on
   * most devices without the privileged permission; that reads as null, not as "none".
   */
  private suspend fun kioskApps(context: Context): List<String>? {
    if (Build.VERSION.SDK_INT < 34) return null
    return try {
      val manager = context.getSystemService(android.devicelock.DeviceLockManager::class.java) ?: return null
      withTimeoutOrNull(2000) {
        suspendCancellableCoroutine { continuation ->
          manager.getKioskApps(
            context.mainExecutor,
            object : OutcomeReceiver<Map<Int, String>, Exception> {
              override fun onResult(result: Map<Int, String>) {
                if (continuation.isActive) continuation.resume(result.values.toList())
              }

              override fun onError(error: Exception) {
                if (continuation.isActive) continuation.resume(null)
              }
            }
          )
        }
      }
    } catch (_: Throwable) {
      null
    }
  }
}
