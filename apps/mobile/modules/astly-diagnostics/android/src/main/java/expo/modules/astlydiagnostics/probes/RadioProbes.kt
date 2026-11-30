package expo.modules.astlydiagnostics.probes

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.bluetooth.BluetoothManager
import android.bluetooth.le.ScanCallback
import android.bluetooth.le.ScanResult
import android.bluetooth.le.ScanSettings
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.location.GnssStatus
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.net.wifi.WifiInfo
import android.net.wifi.WifiManager
import android.nfc.NfcAdapter
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.telephony.TelephonyManager
import androidx.core.content.ContextCompat
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.ConcurrentHashMap
import kotlin.coroutines.resume

/** Wi-Fi, cellular, Bluetooth, GNSS and NFC. These report what the radio did, not a verdict. */
object RadioProbes {
  // -------------------------------------------------------------------------------------------
  // Network state and pings
  // -------------------------------------------------------------------------------------------

  @SuppressLint("MissingPermission")
  fun networkState(context: Context): Map<String, Any?> {
    val connectivity = context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
    val activeCaps = connectivity.getNetworkCapabilities(connectivity.activeNetwork)
    val activeTransport = when {
      activeCaps == null -> "none"
      activeCaps.hasTransport(NetworkCapabilities.TRANSPORT_VPN) -> "vpn"
      activeCaps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) -> "wifi"
      activeCaps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) -> "cellular"
      activeCaps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET) -> "ethernet"
      else -> "other"
    }

    @Suppress("DEPRECATION")
    val allCaps = connectivity.allNetworks.mapNotNull { connectivity.getNetworkCapabilities(it) }
    val wifiCaps = allCaps.firstOrNull { it.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) }
    val wifiManager = context.applicationContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager
    val wifiInfo: WifiInfo? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      wifiCaps?.transportInfo as? WifiInfo
    } else {
      @Suppress("DEPRECATION")
      if (wifiCaps != null) wifiManager?.connectionInfo else null
    }

    val telephony = context.getSystemService(Context.TELEPHONY_SERVICE) as? TelephonyManager
    val hasTelephony = context.hasFeature(PackageManager.FEATURE_TELEPHONY) && telephony != null
    val simState = if (hasTelephony) simStateName(telephony!!.simState) else "absent"
    val slots = if (!hasTelephony) 0 else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      telephony!!.activeModemCount
    } else {
      @Suppress("DEPRECATION")
      telephony!!.phoneCount
    }
    val readySims = if (hasTelephony) {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        (0 until slots).count { slot -> runCatching { telephony!!.getSimState(slot) }.getOrNull() == TelephonyManager.SIM_STATE_READY }
      } else {
        if (telephony!!.simState == TelephonyManager.SIM_STATE_READY) 1 else 0
      }
    } else {
      0
    }
    val signal = if (hasTelephony && Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      runCatching { telephony!!.signalStrength }.getOrNull()
    } else {
      null
    }
    val signalDbm = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      signal?.cellSignalStrengths?.map { it.dbm }?.firstOrNull { it != Int.MAX_VALUE && it < 0 }
    } else {
      null
    }

    return mapOf(
      "activeTransport" to activeTransport,
      "wifi" to mapOf(
        "feature" to context.hasFeature(PackageManager.FEATURE_WIFI),
        "enabled" to wifiManager?.isWifiEnabled,
        "connected" to (wifiCaps != null),
        "validated" to (wifiCaps?.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED) == true),
        "rssiDbm" to wifiInfo?.rssi?.takeIf { it in -127..0 && it != WifiInfo_INVALID_RSSI },
        "linkSpeedMbps" to wifiInfo?.linkSpeed?.takeIf { it > 0 },
        "frequencyMhz" to wifiInfo?.frequency?.takeIf { it > 0 }
      ),
      "cellular" to mapOf(
        "feature" to hasTelephony,
        "simState" to simState,
        "activeSimCount" to if (hasTelephony) readySims else null,
        "signalLevel" to signal?.level,
        "signalDbm" to signalDbm,
        "dataNetworkAvailable" to allCaps.any {
          it.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) && it.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
        },
        "operatorPresent" to (hasTelephony && !telephony?.networkOperator.isNullOrEmpty())
      )
    )
  }

  private const val WifiInfo_INVALID_RSSI = -127

  private fun simStateName(state: Int): String = when (state) {
    TelephonyManager.SIM_STATE_ABSENT -> "absent"
    TelephonyManager.SIM_STATE_READY -> "ready"
    TelephonyManager.SIM_STATE_PIN_REQUIRED,
    TelephonyManager.SIM_STATE_PUK_REQUIRED,
    TelephonyManager.SIM_STATE_NETWORK_LOCKED -> "locked"
    TelephonyManager.SIM_STATE_NOT_READY -> "not_ready"
    TelephonyManager.SIM_STATE_PERM_DISABLED,
    TelephonyManager.SIM_STATE_CARD_IO_ERROR,
    TelephonyManager.SIM_STATE_CARD_RESTRICTED -> "error"
    else -> "unknown"
  }

  /**
   * Asks the OS for a network of one transport (even when another one is active), binds an
   * HTTPS request to it and times the response. Two requests; the faster one is the latency.
   */
  suspend fun ping(context: Context, transport: String, url: String, timeoutMs: Int): Map<String, Any?> {
    fun result(available: Boolean, ok: Boolean, status: Int?, latency: Double?, error: String?) = mapOf(
      "transport" to transport,
      "networkAvailable" to available,
      "ok" to ok,
      "httpStatus" to status,
      "latencyMs" to latency,
      "error" to error
    )
    val connectivity = context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
    val transportType = if (transport == "cellular") NetworkCapabilities.TRANSPORT_CELLULAR else NetworkCapabilities.TRANSPORT_WIFI
    val request = NetworkRequest.Builder()
      .addTransportType(transportType)
      .addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
      .build()

    var callback: ConnectivityManager.NetworkCallback? = null
    val network: Network? = try {
      withTimeoutOrNull(timeoutMs.toLong()) {
        suspendCancellableCoroutine { continuation ->
          val cb = object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(network: Network) {
              if (continuation.isActive) continuation.resume(network)
            }

            override fun onUnavailable() {
              if (continuation.isActive) continuation.resume(null)
            }
          }
          callback = cb
          if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            connectivity.requestNetwork(request, cb, timeoutMs.coerceAtLeast(1))
          } else {
            connectivity.requestNetwork(request, cb)
          }
        }
      }
    } catch (_: SecurityException) {
      return result(false, false, null, null, "permission_denied")
    }

    try {
      if (network == null) {
        return result(false, false, null, null, "no_network")
      }
      var best: Double? = null
      var status: Int? = null
      var error: String? = null
      repeat(2) {
        withContext(Dispatchers.IO) {
          try {
            val start = SystemClock.elapsedRealtimeNanos()
            val connection = network.openConnection(URL(url)) as HttpURLConnection
            connection.connectTimeout = timeoutMs
            connection.readTimeout = timeoutMs
            connection.useCaches = false
            connection.setRequestProperty("Cache-Control", "no-store")
            val code = connection.responseCode
            connection.inputStream.use { it.readBytes() }
            val latency = elapsedMs(start)
            connection.disconnect()
            status = code
            if (code in 200..299) best = minOf(best ?: latency, latency)
          } catch (_: java.net.SocketTimeoutException) {
            error = "timeout"
          } catch (_: Exception) {
            error = "failed"
          }
        }
      }
      return result(true, best != null, status, best, if (best != null) null else error ?: "failed")
    } finally {
      callback?.let { runCatching { connectivity.unregisterNetworkCallback(it) } }
    }
  }

  /** Counts access points the radio can hear. Needs location permission and location turned on. */
  @SuppressLint("MissingPermission")
  suspend fun wifiScan(context: Context, timeoutMs: Int): Map<String, Any?> {
    fun result(count: Int?, strongest: Int?, error: String?) =
      mapOf("accessPointCount" to count, "strongestRssiDbm" to strongest, "error" to error)
    val wifi = context.applicationContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager
      ?: return result(null, null, "unsupported")
    if (!context.hasPermission(Manifest.permission.ACCESS_FINE_LOCATION)) return result(null, null, "permission_denied")
    if (!wifi.isWifiEnabled) return result(null, null, "disabled")

    fun read(): Pair<Int, Int?> {
      val results = try {
        wifi.scanResults ?: emptyList()
      } catch (_: SecurityException) {
        emptyList()
      }
      return results.size to results.maxOfOrNull { it.level }
    }

    var (count, strongest) = read()
    if (count == 0) {
      // No cached results: ask for a scan and wait for it. Scans are throttled by the OS.
      val received = withTimeoutOrNull(timeoutMs.toLong()) {
        suspendCancellableCoroutine { continuation ->
          val receiver = object : BroadcastReceiver() {
            override fun onReceive(context: Context, intent: Intent) {
              runCatching { context.unregisterReceiver(this) }
              if (continuation.isActive) continuation.resume(true)
            }
          }
          ContextCompat.registerReceiver(
            context,
            receiver,
            IntentFilter(WifiManager.SCAN_RESULTS_AVAILABLE_ACTION),
            ContextCompat.RECEIVER_NOT_EXPORTED
          )
          continuation.invokeOnCancellation { runCatching { context.unregisterReceiver(receiver) } }
          @Suppress("DEPRECATION")
          val started = runCatching { wifi.startScan() }.getOrDefault(false)
          if (!started && continuation.isActive) {
            runCatching { context.unregisterReceiver(receiver) }
            continuation.resume(false)
          }
        }
      }
      if (received == true) {
        val again = read()
        count = again.first
        strongest = again.second
      }
    }
    return result(count, strongest, null)
  }

  // -------------------------------------------------------------------------------------------
  // Bluetooth
  // -------------------------------------------------------------------------------------------

  @SuppressLint("MissingPermission")
  suspend fun bluetoothScan(context: Context, durationMs: Int): Map<String, Any?> {
    val feature = context.hasFeature(PackageManager.FEATURE_BLUETOOTH)
    val leFeature = context.hasFeature(PackageManager.FEATURE_BLUETOOTH_LE)
    fun result(enabled: Boolean?, scanned: Boolean, count: Int, strongest: Int?, error: String?) = mapOf(
      "feature" to feature,
      "leFeature" to leFeature,
      "enabled" to enabled,
      "scanned" to scanned,
      "deviceCount" to count,
      "strongestRssiDbm" to strongest,
      "error" to error
    )
    val adapter = (context.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager)?.adapter
      ?: return result(null, false, 0, null, "unsupported")
    val enabled = try {
      adapter.isEnabled
    } catch (_: SecurityException) {
      null
    }
    if (enabled == false) return result(false, false, 0, null, "disabled")

    val scanPermission = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      Manifest.permission.BLUETOOTH_SCAN
    } else {
      Manifest.permission.ACCESS_FINE_LOCATION
    }
    if (!context.hasPermission(scanPermission)) return result(enabled, false, 0, null, "permission_denied")
    if (!leFeature) return result(enabled, false, 0, null, "unsupported")
    val scanner = adapter.bluetoothLeScanner ?: return result(enabled, false, 0, null, "disabled")

    val devices = ConcurrentHashMap<String, Int>()
    var failure: Int? = null
    val callback = object : ScanCallback() {
      override fun onScanResult(callbackType: Int, result: ScanResult) {
        val key = runCatching { result.device.address }.getOrNull() ?: result.hashCode().toString()
        devices.merge(key, result.rssi) { a, b -> maxOf(a, b) }
      }

      override fun onBatchScanResults(results: MutableList<ScanResult>) {
        results.forEach { onScanResult(0, it) }
      }

      override fun onScanFailed(errorCode: Int) {
        failure = errorCode
      }
    }
    val settings = ScanSettings.Builder().setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY).build()
    return try {
      scanner.startScan(null, settings, callback)
      delay(durationMs.toLong())
      runCatching { scanner.stopScan(callback) }
      if (failure != null && devices.isEmpty()) {
        result(enabled, false, 0, null, "failed")
      } else {
        result(enabled, true, devices.size, devices.values.maxOrNull(), null)
      }
    } catch (_: SecurityException) {
      result(enabled, false, 0, null, "permission_denied")
    }
  }

  // -------------------------------------------------------------------------------------------
  // GNSS
  // -------------------------------------------------------------------------------------------

  /** Satellite status over a period. Location coordinates are never read into the result. */
  @SuppressLint("MissingPermission")
  suspend fun gnss(context: Context, durationMs: Int): Map<String, Any?> {
    val feature = context.hasFeature(PackageManager.FEATURE_LOCATION_GPS)
    val manager = context.getSystemService(Context.LOCATION_SERVICE) as LocationManager
    val providerEnabled = runCatching { manager.isProviderEnabled(LocationManager.GPS_PROVIDER) }.getOrDefault(false)
    fun result(
      firstFix: Double?,
      accuracy: Double?,
      samples: List<Map<String, Any?>>,
      constellations: Collection<String>,
      error: String?
    ) = mapOf(
      "feature" to feature,
      "providerEnabled" to providerEnabled,
      "satelliteDataAvailable" to true,
      "firstFixMs" to firstFix,
      "bestAccuracyM" to accuracy,
      "samples" to samples,
      "constellations" to constellations.toList(),
      "error" to error
    )
    if (!feature) return result(null, null, emptyList(), emptyList(), "unsupported")
    if (!context.hasPermission(Manifest.permission.ACCESS_FINE_LOCATION)) {
      return result(null, null, emptyList(), emptyList(), "permission_denied")
    }
    if (!providerEnabled) return result(null, null, emptyList(), emptyList(), "disabled")

    val start = SystemClock.elapsedRealtimeNanos()
    val samples = java.util.Collections.synchronizedList(ArrayList<Map<String, Any?>>())
    val constellations = java.util.Collections.synchronizedSet(LinkedHashSet<String>())
    var firstFixMs: Double? = null
    var bestAccuracy: Double? = null
    var lastSampleMs = -1000.0

    val statusCallback = object : GnssStatus.Callback() {
      override fun onSatelliteStatusChanged(status: GnssStatus) {
        val now = elapsedMs(start)
        if (now - lastSampleMs < 900) return
        lastSampleMs = now
        val cn0 = ArrayList<Double>()
        var used = 0
        for (i in 0 until status.satelliteCount) {
          if (status.usedInFix(i)) used++
          val value = status.getCn0DbHz(i)
          if (value > 0) cn0 += value.toDouble()
          constellations += constellationName(status.getConstellationType(i))
        }
        samples += mapOf(
          "tMs" to now,
          "visible" to status.satelliteCount,
          "usedInFix" to used,
          "cn0" to cn0.sortedDescending().take(8)
        )
      }

      override fun onFirstFix(ttffMillis: Int) {
        if (firstFixMs == null) firstFixMs = elapsedMs(start)
      }
    }
    val locationListener = object : LocationListener {
      override fun onLocationChanged(location: Location) {
        if (location.hasAccuracy()) {
          val accuracy = location.accuracy.toDouble()
          bestAccuracy = minOf(bestAccuracy ?: accuracy, accuracy)
        }
        if (firstFixMs == null) firstFixMs = elapsedMs(start)
      }

      @Deprecated("Required on API < 29")
      override fun onStatusChanged(provider: String?, status: Int, extras: Bundle?) {}

      override fun onProviderEnabled(provider: String) {}

      override fun onProviderDisabled(provider: String) {}
    }

    val mainHandler = Handler(Looper.getMainLooper())
    return try {
      withContext(Dispatchers.Main) {
        manager.registerGnssStatusCallback(statusCallback, mainHandler)
        manager.requestLocationUpdates(LocationManager.GPS_PROVIDER, 1000L, 0f, locationListener, Looper.getMainLooper())
      }
      delay(durationMs.toLong())
      result(firstFixMs, bestAccuracy, samples.toList(), constellations.toList(), null)
    } catch (_: SecurityException) {
      result(null, null, emptyList(), emptyList(), "permission_denied")
    } finally {
      withContext(Dispatchers.Main) {
        runCatching { manager.unregisterGnssStatusCallback(statusCallback) }
        runCatching { manager.removeUpdates(locationListener) }
      }
    }
  }

  private fun constellationName(type: Int): String = when (type) {
    GnssStatus.CONSTELLATION_GPS -> "gps"
    GnssStatus.CONSTELLATION_SBAS -> "sbas"
    GnssStatus.CONSTELLATION_GLONASS -> "glonass"
    GnssStatus.CONSTELLATION_QZSS -> "qzss"
    GnssStatus.CONSTELLATION_BEIDOU -> "beidou"
    GnssStatus.CONSTELLATION_GALILEO -> "galileo"
    7 -> "irnss"
    else -> "unknown"
  }

  // -------------------------------------------------------------------------------------------
  // NFC
  // -------------------------------------------------------------------------------------------

  fun nfcState(context: Context): Map<String, Any?> {
    val adapter = NfcAdapter.getDefaultAdapter(context)
    return mapOf(
      "feature" to context.hasFeature(PackageManager.FEATURE_NFC),
      "enabled" to adapter?.isEnabled,
      "readerModeSupported" to (adapter != null)
    )
  }

  /** Reader mode on the current activity; every tag is passed to onTag. Call on the main thread. */
  fun startNfcReader(activity: Activity?, onTag: (Map<String, Any?>) -> Unit): Map<String, Any?> {
    if (activity == null) return mapOf("started" to false, "error" to "no_activity")
    val adapter = NfcAdapter.getDefaultAdapter(activity) ?: return mapOf("started" to false, "error" to "unsupported")
    if (!adapter.isEnabled) return mapOf("started" to false, "error" to "disabled")
    val start = SystemClock.elapsedRealtimeNanos()
    val flags = NfcAdapter.FLAG_READER_NFC_A or NfcAdapter.FLAG_READER_NFC_B or
      NfcAdapter.FLAG_READER_NFC_F or NfcAdapter.FLAG_READER_NFC_V
    adapter.enableReaderMode(
      activity,
      { tag ->
        onTag(
          mapOf(
            "techList" to tag.techList.map { it.substringAfterLast('.') },
            "idLength" to (tag.id?.size ?: 0),
            "tMs" to elapsedMs(start)
          )
        )
      },
      flags,
      null
    )
    return mapOf("started" to true, "error" to null)
  }

  fun stopNfcReader(activity: Activity?) {
    if (activity == null) return
    runCatching { NfcAdapter.getDefaultAdapter(activity)?.disableReaderMode(activity) }
  }
}
