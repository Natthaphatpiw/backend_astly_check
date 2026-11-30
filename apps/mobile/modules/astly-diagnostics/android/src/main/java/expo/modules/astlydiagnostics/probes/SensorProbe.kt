package expo.modules.astlydiagnostics.probes

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.media.AudioManager
import android.os.Handler
import android.os.HandlerThread
import android.os.SystemClock
import android.view.KeyEvent
import androidx.core.content.ContextCompat
import kotlinx.coroutines.delay
import java.util.concurrent.CopyOnWriteArrayList

/** Motion and environment sensors: their list, timed recordings and a live stream. */
object SensorProbe {
  private val kinds = linkedMapOf(
    "accelerometer" to Sensor.TYPE_ACCELEROMETER,
    "gyroscope" to Sensor.TYPE_GYROSCOPE,
    "magnetometer" to Sensor.TYPE_MAGNETIC_FIELD,
    "barometer" to Sensor.TYPE_PRESSURE,
    "light" to Sensor.TYPE_LIGHT,
    "proximity" to Sensor.TYPE_PROXIMITY,
    "gravity" to Sensor.TYPE_GRAVITY,
    "rotation_vector" to Sensor.TYPE_ROTATION_VECTOR
  )

  private fun valuesPerSample(type: Int): Int = when (type) {
    Sensor.TYPE_PRESSURE, Sensor.TYPE_LIGHT, Sensor.TYPE_PROXIMITY -> 1
    else -> 3
  }

  private fun manager(context: Context) = context.getSystemService(Context.SENSOR_SERVICE) as SensorManager

  fun list(context: Context): List<Map<String, Any?>> {
    val manager = manager(context)
    return kinds.mapNotNull { (kind, type) ->
      manager.getDefaultSensor(type)?.let { sensor ->
        mapOf(
          "kind" to kind,
          "name" to sensor.name,
          "vendor" to sensor.vendor,
          "maxRange" to sensor.maximumRange.toDouble(),
          "resolution" to sensor.resolution.toDouble(),
          "minDelayUs" to sensor.minDelay,
          "isWakeUp" to sensor.isWakeUpSensor
        )
      }
    }
  }

  /**
   * Hinge of a foldable: the angle between its two halves, 0 when shut. Only the angle is read;
   * which screen that means is decided in TypeScript.
   */
  suspend fun foldState(context: Context): Map<String, Any?> {
    val manager = manager(context)
    val sensor = manager.getDefaultSensor(36) // Sensor.TYPE_HINGE_ANGLE, API 30
    if (sensor == null) return mapOf("foldable" to false, "hingeAngleDeg" to null)
    val thread = HandlerThread("AstlyHinge").apply { start() }
    // Written on the sensor thread, read here.
    val angle = java.util.concurrent.atomic.AtomicReference<Float?>(null)
    val listener = object : SensorEventListener {
      override fun onSensorChanged(event: SensorEvent) {
        angle.set(event.values.firstOrNull())
      }

      override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) {}
    }
    return try {
      manager.registerListener(listener, sensor, SensorManager.SENSOR_DELAY_FASTEST, Handler(thread.looper))
      // The sensor reports on change only on some devices, but always sends its current value first.
      var waited = 0
      while (angle.get() == null && waited < 600) {
        delay(40)
        waited += 40
      }
      mapOf("foldable" to true, "hingeAngleDeg" to angle.get()?.toDouble())
    } finally {
      manager.unregisterListener(listener)
      thread.quitSafely()
    }
  }

  /** Records every requested sensor that exists for durationMs. Missing sensors are left out. */
  suspend fun record(context: Context, requested: List<String>, durationMs: Int, rateHz: Int): List<Map<String, Any?>> {
    val manager = manager(context)
    val thread = HandlerThread("AstlySensorRecord").apply { start() }
    val handler = Handler(thread.looper)
    val startNs = SystemClock.elapsedRealtimeNanos()
    val periodUs = (1_000_000 / rateHz.coerceIn(1, 1000))

    class Recording(val kind: String, val sensor: Sensor) : SensorEventListener {
      val records = FloatRecords(4, 1024)
      val stride = valuesPerSample(sensor.type)

      override fun onSensorChanged(event: SensorEvent) {
        val t = (event.timestamp - startNs) / 1_000_000.0
        val tMs = if (t in -5000.0..600_000.0) t else elapsedMs(startNs)
        val v = event.values
        records.add(tMs.toFloat(), v[0], if (stride > 1 && v.size > 1) v[1] else 0f, if (stride > 2 && v.size > 2) v[2] else 0f)
      }

      override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) {}
    }

    val recordings = requested.distinct().mapNotNull { kind ->
      val type = kinds[kind] ?: return@mapNotNull null
      manager.getDefaultSensor(type)?.let { Recording(kind, it) }
    }
    try {
      recordings.forEach { manager.registerListener(it, it.sensor, periodUs, handler) }
      delay(durationMs.toLong())
    } finally {
      recordings.forEach { manager.unregisterListener(it) }
      thread.quitSafely()
    }
    return recordings.map {
      mapOf(
        "kind" to it.kind,
        "name" to it.sensor.name,
        "samples" to it.records.toBytes(),
        "count" to it.records.count,
        "valuesPerSample" to it.stride,
        "maxRange" to it.sensor.maximumRange.toDouble()
      )
    }
  }

  // -------------------------------------------------------------------------------------------
  // Live stream for the interactive steps (cover the sensor, rotate the phone)
  // -------------------------------------------------------------------------------------------

  private var streamThread: HandlerThread? = null
  private val streamListeners = ArrayList<SensorEventListener>()

  fun startStream(context: Context, requested: List<String>, rateHz: Int, emit: (Map<String, Any?>) -> Unit) {
    stopStream(context)
    val manager = manager(context)
    val thread = HandlerThread("AstlySensorStream").apply { start() }
    streamThread = thread
    val handler = Handler(thread.looper)
    val startNs = SystemClock.elapsedRealtimeNanos()
    val periodUs = (1_000_000 / rateHz.coerceIn(1, 200))
    requested.distinct().forEach { kind ->
      val type = kinds[kind] ?: return@forEach
      val sensor = manager.getDefaultSensor(type) ?: return@forEach
      val listener = object : SensorEventListener {
        private var lastEmitNs = 0L

        override fun onSensorChanged(event: SensorEvent) {
          val now = SystemClock.elapsedRealtimeNanos()
          // On-change sensors (proximity, light) always pass; continuous ones are limited to 20 Hz.
          val onChange = type == Sensor.TYPE_PROXIMITY || type == Sensor.TYPE_LIGHT
          if (!onChange && now - lastEmitNs < 50_000_000L) return
          lastEmitNs = now
          emit(
            mapOf(
              "kind" to kind,
              "tMs" to elapsedMs(startNs),
              "values" to event.values.take(valuesPerSample(type)).map { it.toDouble() }
            )
          )
        }

        override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) {}
      }
      manager.registerListener(listener, sensor, periodUs, handler)
      streamListeners += listener
    }
  }

  fun stopStream(context: Context) {
    val manager = manager(context)
    streamListeners.forEach { manager.unregisterListener(it) }
    streamListeners.clear()
    streamThread?.quitSafely()
    streamThread = null
  }
}

/**
 * Volume keys (through the activity handler in AstlyDiagnosticsPackage), screen on/off and media
 * volume changes, recorded while a button step is open. The power key never reaches apps, so it
 * is observed through the screen turning off and on.
 */
object ButtonMonitor {
  @Volatile private var active = false
  private var startNs = 0L
  private val events = CopyOnWriteArrayList<Map<String, Any?>>()
  private var receiver: BroadcastReceiver? = null
  @Volatile var emitter: ((Map<String, Any?>) -> Unit)? = null

  private fun record(type: String, keyCode: Int?, volume: Int?) {
    if (!active) return
    val event = mapOf(
      "type" to type,
      "tMs" to elapsedMs(startNs),
      "keyCode" to keyCode,
      "volume" to volume
    )
    events += event
    emitter?.invoke(event)
  }

  /** Called for every key the activity receives. Never consumes the key. */
  fun onKeyDown(keyCode: Int, event: KeyEvent?) {
    if (event != null && event.repeatCount > 0) return
    when (keyCode) {
      KeyEvent.KEYCODE_VOLUME_UP -> record("volume_up", keyCode, null)
      KeyEvent.KEYCODE_VOLUME_DOWN -> record("volume_down", keyCode, null)
      else -> record("other_key", keyCode, null)
    }
  }

  fun start(context: Context) {
    stop(context)
    events.clear()
    startNs = SystemClock.elapsedRealtimeNanos()
    active = true
    val appContext = context.applicationContext
    val r = object : BroadcastReceiver() {
      override fun onReceive(context: Context, intent: Intent) {
        when (intent.action) {
          Intent.ACTION_SCREEN_OFF -> record("screen_off", null, null)
          Intent.ACTION_SCREEN_ON -> record("screen_on", null, null)
          "android.media.VOLUME_CHANGED_ACTION" -> {
            val stream = intent.getIntExtra("android.media.EXTRA_VOLUME_STREAM_TYPE", -1)
            if (stream == AudioManager.STREAM_MUSIC) {
              record("volume_changed", null, intent.getIntExtra("android.media.EXTRA_VOLUME_STREAM_VALUE", -1))
            }
          }
        }
      }
    }
    val filter = IntentFilter().apply {
      addAction(Intent.ACTION_SCREEN_OFF)
      addAction(Intent.ACTION_SCREEN_ON)
      addAction("android.media.VOLUME_CHANGED_ACTION")
    }
    // System broadcasts still arrive with RECEIVER_NOT_EXPORTED; other apps' broadcasts do not.
    ContextCompat.registerReceiver(appContext, r, filter, ContextCompat.RECEIVER_NOT_EXPORTED)
    receiver = r
  }

  fun stop(context: Context) {
    active = false
    receiver?.let { runCatching { context.applicationContext.unregisterReceiver(it) } }
    receiver = null
  }

  fun events(): List<Map<String, Any?>> = events.toList()
}
