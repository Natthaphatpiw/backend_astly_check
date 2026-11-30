package expo.modules.astlydiagnostics.probes

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.graphics.ImageFormat
import android.hardware.camera2.CameraCaptureSession
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraDevice
import android.hardware.camera2.CameraManager
import android.hardware.camera2.CameraMetadata
import android.hardware.camera2.CaptureRequest
import android.hardware.camera2.CaptureResult
import android.hardware.camera2.TotalCaptureResult
import android.hardware.camera2.params.OutputConfiguration
import android.hardware.camera2.params.SessionConfiguration
import android.media.Image
import android.media.ImageReader
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.os.SystemClock
import android.util.Size
import android.view.Surface
import kotlinx.coroutines.delay
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withTimeoutOrNull
import java.lang.ref.WeakReference
import java.util.concurrent.Executor
import java.util.concurrent.atomic.AtomicReference
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

/** Supplies the surface of the on-screen preview. Implemented by AstlyCameraPreviewView. */
interface CameraPreviewTarget {
  /** Null until the view's SurfaceTexture exists. */
  fun previewSurface(bufferSize: Size): Surface?
}

/**
 * Camera2 access for the lens test and the flashlight test. Frames come back as downscaled
 * luma bytes; sharpness, autofocus response and dark spots are computed in TypeScript.
 */
object CameraProbe {
  private val capabilityNames = mapOf(
    0 to "backward_compatible", 1 to "manual_sensor", 2 to "manual_post_processing", 3 to "raw",
    4 to "private_reprocessing", 5 to "read_sensor_settings", 6 to "burst_capture",
    7 to "yuv_reprocessing", 8 to "depth_output", 9 to "constrained_high_speed_video",
    10 to "motion_tracking", 11 to "logical_multi_camera", 12 to "monochrome",
    13 to "secure_image_data", 14 to "system_camera", 15 to "offline_processing",
    16 to "ultra_high_resolution_sensor", 17 to "remosaic_reprocessing",
    18 to "dynamic_range_ten_bit", 19 to "stream_use_case", 20 to "color_space_profiles"
  )

  private val afStateNames = mapOf(
    CaptureResult.CONTROL_AF_STATE_INACTIVE to "inactive",
    CaptureResult.CONTROL_AF_STATE_PASSIVE_SCAN to "passive_scan",
    CaptureResult.CONTROL_AF_STATE_PASSIVE_FOCUSED to "passive_focused",
    CaptureResult.CONTROL_AF_STATE_ACTIVE_SCAN to "active_scan",
    CaptureResult.CONTROL_AF_STATE_FOCUSED_LOCKED to "focused_locked",
    CaptureResult.CONTROL_AF_STATE_NOT_FOCUSED_LOCKED to "not_focused_locked",
    CaptureResult.CONTROL_AF_STATE_PASSIVE_UNFOCUSED to "passive_unfocused"
  )

  @Volatile var previewTarget: WeakReference<CameraPreviewTarget>? = null

  private var thread: HandlerThread? = null
  private var handler: Handler? = null

  private fun cameraHandler(): Handler {
    handler?.let { return it }
    val t = HandlerThread("AstlyCamera").apply { start() }
    thread = t
    return Handler(t.looper).also { handler = it }
  }

  private fun manager(context: Context) = context.getSystemService(Context.CAMERA_SERVICE) as CameraManager

  // -------------------------------------------------------------------------------------------
  // Lens list
  // -------------------------------------------------------------------------------------------

  fun list(context: Context): List<Map<String, Any?>> {
    val manager = manager(context)
    val ids = runCatching { manager.cameraIdList.toList() }.getOrDefault(emptyList())
    val entries = ArrayList<Map<String, Any?>>()
    for (id in ids) {
      val chars = runCatching { manager.getCameraCharacteristics(id) }.getOrNull() ?: continue
      entries += describe(id, null, chars)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P && isLogical(chars)) {
        // Lenses that are only reachable through the logical camera.
        for (physicalId in chars.physicalCameraIds) {
          if (physicalId in ids) continue
          val physical = runCatching { manager.getCameraCharacteristics(physicalId) }.getOrNull() ?: continue
          entries += describe(id, physicalId, physical)
        }
      }
    }
    return entries
  }

  private fun capabilities(chars: CameraCharacteristics): List<Int> =
    chars.get(CameraCharacteristics.REQUEST_AVAILABLE_CAPABILITIES)?.toList() ?: emptyList()

  private fun isLogical(chars: CameraCharacteristics) =
    CameraMetadata.REQUEST_AVAILABLE_CAPABILITIES_LOGICAL_MULTI_CAMERA in capabilities(chars)

  private fun describe(id: String, physicalId: String?, chars: CameraCharacteristics): Map<String, Any?> {
    val facing = when (chars.get(CameraCharacteristics.LENS_FACING)) {
      CameraMetadata.LENS_FACING_FRONT -> "front"
      CameraMetadata.LENS_FACING_BACK -> "back"
      else -> "external"
    }
    val physicalSize = chars.get(CameraCharacteristics.SENSOR_INFO_PHYSICAL_SIZE)
    val pixels = chars.get(CameraCharacteristics.SENSOR_INFO_PIXEL_ARRAY_SIZE)
    val level = when (chars.get(CameraCharacteristics.INFO_SUPPORTED_HARDWARE_LEVEL)) {
      CameraMetadata.INFO_SUPPORTED_HARDWARE_LEVEL_LIMITED -> "limited"
      CameraMetadata.INFO_SUPPORTED_HARDWARE_LEVEL_FULL -> "full"
      CameraMetadata.INFO_SUPPORTED_HARDWARE_LEVEL_LEGACY -> "legacy"
      CameraMetadata.INFO_SUPPORTED_HARDWARE_LEVEL_3 -> "level_3"
      4 -> "external"
      else -> null
    }
    val stabilization = chars.get(CameraCharacteristics.LENS_INFO_AVAILABLE_OPTICAL_STABILIZATION)?.toList() ?: emptyList()
    return mapOf(
      "id" to id,
      "physicalId" to physicalId,
      "facing" to facing,
      "focalLengthsMm" to (chars.get(CameraCharacteristics.LENS_INFO_AVAILABLE_FOCAL_LENGTHS)?.map { it.toDouble() } ?: emptyList()),
      "apertures" to (chars.get(CameraCharacteristics.LENS_INFO_AVAILABLE_APERTURES)?.map { it.toDouble() } ?: emptyList()),
      "sensorWidthMm" to physicalSize?.width?.toDouble(),
      "sensorHeightMm" to physicalSize?.height?.toDouble(),
      "pixelWidth" to pixels?.width,
      "pixelHeight" to pixels?.height,
      "minFocusDistanceDiopters" to chars.get(CameraCharacteristics.LENS_INFO_MINIMUM_FOCUS_DISTANCE)?.toDouble(),
      "hasFlash" to (chars.get(CameraCharacteristics.FLASH_INFO_AVAILABLE) == true),
      "hasOis" to (CameraMetadata.LENS_OPTICAL_STABILIZATION_MODE_ON in stabilization),
      "hardwareLevel" to level,
      "isLogicalMultiCamera" to isLogical(chars),
      "capabilities" to capabilities(chars).map { capabilityNames[it] ?: "capability_$it" }
    )
  }

  // -------------------------------------------------------------------------------------------
  // Shared Camera2 helpers
  // -------------------------------------------------------------------------------------------

  private class Session(
    val device: CameraDevice,
    val session: CameraCaptureSession,
    val reader: ImageReader,
    val builder: CaptureRequest.Builder,
    val targets: List<Surface>,
    val physicalId: String?,
    val chars: CameraCharacteristics
  ) {
    val results = object : LinkedHashMap<Long, TotalCaptureResult>(16, 0.75f, false) {
      override fun removeEldestEntry(eldest: MutableMap.MutableEntry<Long, TotalCaptureResult>?) = size > 12
    }
    val frameWaiter = AtomicReference<((Image) -> Unit)?>(null)
    @Volatile var latest: TotalCaptureResult? = null

    fun close() {
      runCatching { session.stopRepeating() }
      runCatching { session.close() }
      runCatching { device.close() }
      runCatching { reader.close() }
    }
  }

  private var current: Session? = null

  private fun executor(handler: Handler) = Executor { handler.post(it) }

  @SuppressLint("MissingPermission")
  private suspend fun openDevice(manager: CameraManager, id: String, handler: Handler): CameraDevice =
    suspendCancellableCoroutine { continuation ->
      manager.openCamera(
        id,
        object : CameraDevice.StateCallback() {
          override fun onOpened(camera: CameraDevice) {
            if (continuation.isActive) continuation.resume(camera) else camera.close()
          }

          override fun onDisconnected(camera: CameraDevice) {
            camera.close()
            if (continuation.isActive) continuation.resumeWithException(IllegalStateException("busy"))
          }

          override fun onError(camera: CameraDevice, error: Int) {
            camera.close()
            if (continuation.isActive) continuation.resumeWithException(IllegalStateException("busy"))
          }
        },
        handler
      )
    }

  private suspend fun createSession(
    device: CameraDevice,
    outputs: List<Surface>,
    physicalId: String?,
    handler: Handler
  ): CameraCaptureSession = suspendCancellableCoroutine { continuation ->
    val callback = object : CameraCaptureSession.StateCallback() {
      override fun onConfigured(session: CameraCaptureSession) {
        if (continuation.isActive) continuation.resume(session) else session.close()
      }

      override fun onConfigureFailed(session: CameraCaptureSession) {
        if (continuation.isActive) continuation.resumeWithException(IllegalStateException("failed"))
      }
    }
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      val configs = outputs.map { surface ->
        OutputConfiguration(surface).apply { if (physicalId != null) setPhysicalCameraId(physicalId) }
      }
      device.createCaptureSession(
        SessionConfiguration(SessionConfiguration.SESSION_REGULAR, configs, executor(handler), callback)
      )
    } else {
      @Suppress("DEPRECATION")
      device.createCaptureSession(outputs, callback, handler)
    }
  }

  private fun yuvSize(chars: CameraCharacteristics, width: Int, height: Int): Size {
    val sizes = chars.get(CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP)
      ?.getOutputSizes(ImageFormat.YUV_420_888)?.toList() ?: emptyList()
    if (sizes.isEmpty()) return Size(width, height)
    val target = width.toDouble() / height
    // Prefer the requested aspect ratio, then the size closest in area.
    return sizes.minByOrNull { size ->
      val aspectPenalty = kotlin.math.abs(size.width.toDouble() / size.height - target) * 4
      val areaPenalty = kotlin.math.abs(kotlin.math.ln((size.width * size.height).toDouble() / (width * height)))
      aspectPenalty + areaPenalty
    } ?: Size(width, height)
  }

  private fun <T> CaptureRequest.Builder.setBoth(key: CaptureRequest.Key<T>, value: T, physicalId: String?) {
    set(key, value)
    if (physicalId != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      runCatching { setPhysicalCameraKey(key, value, physicalId) }
    }
  }

  private fun setRepeating(session: Session) {
    session.session.setRepeatingRequest(
      session.builder.build(),
      object : CameraCaptureSession.CaptureCallback() {
        override fun onCaptureCompleted(s: CameraCaptureSession, request: CaptureRequest, result: TotalCaptureResult) {
          session.latest = result
          val timestamp = result.get(CaptureResult.SENSOR_TIMESTAMP)
          if (timestamp != null) synchronized(session.results) { session.results[timestamp] = result }
        }
      },
      cameraHandler()
    )
  }

  @SuppressLint("MissingPermission")
  private suspend fun start(
    context: Context,
    id: String,
    physicalId: String?,
    width: Int,
    height: Int,
    withPreview: Boolean
  ): Pair<Session?, String?> {
    if (!context.hasPermission(Manifest.permission.CAMERA)) return null to "permission_denied"
    val manager = manager(context)
    val handler = cameraHandler()
    val chars = try {
      manager.getCameraCharacteristics(physicalId ?: id)
    } catch (_: Exception) {
      return null to "unsupported"
    }
    val size = yuvSize(chars, width, height)
    val reader = ImageReader.newInstance(size.width, size.height, ImageFormat.YUV_420_888, 3)

    var preview: Surface? = null
    if (withPreview) {
      val target = previewTarget?.get()
      if (target != null) {
        // The view may still be creating its SurfaceTexture.
        val deadline = SystemClock.elapsedRealtime() + 1000
        while (preview == null && SystemClock.elapsedRealtime() < deadline) {
          preview = target.previewSurface(size)
          if (preview == null) delay(50)
        }
      }
    }
    val targets = listOfNotNull(reader.surface, preview)
    val device = try {
      openDevice(manager, id, handler)
    } catch (_: SecurityException) {
      reader.close()
      return null to "permission_denied"
    } catch (_: Exception) {
      reader.close()
      return null to "busy"
    }
    val captureSession = try {
      createSession(device, targets, physicalId, handler)
    } catch (_: Exception) {
      device.close()
      reader.close()
      return null to "failed"
    }
    val builder = if (physicalId != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      device.createCaptureRequest(CameraDevice.TEMPLATE_PREVIEW, setOf(physicalId))
    } else {
      device.createCaptureRequest(CameraDevice.TEMPLATE_PREVIEW)
    }
    targets.forEach { builder.addTarget(it) }
    val session = Session(device, captureSession, reader, builder, targets, physicalId, chars)
    reader.setOnImageAvailableListener({ r ->
      val image = runCatching { r.acquireLatestImage() }.getOrNull() ?: return@setOnImageAvailableListener
      try {
        session.frameWaiter.getAndSet(null)?.invoke(image)
      } finally {
        image.close()
      }
    }, handler)
    return session to null
  }

  /** Waits for the next frame and lets `read` copy what it needs before the image is released. */
  private suspend fun <T> nextFrame(session: Session, timeoutMs: Long, read: (Image) -> T): T? =
    withTimeoutOrNull(timeoutMs) {
      suspendCancellableCoroutine { continuation ->
        session.frameWaiter.set { image ->
          val value = read(image)
          if (continuation.isActive) continuation.resume(value)
        }
        continuation.invokeOnCancellation { session.frameWaiter.set(null) }
      }
    }

  private fun metadata(session: Session, timestamp: Long): TotalCaptureResult? =
    synchronized(session.results) { session.results[timestamp] } ?: session.latest

  // -------------------------------------------------------------------------------------------
  // Lens test session
  // -------------------------------------------------------------------------------------------

  private var currentFocus: Double? = null

  suspend fun open(context: Context, id: String, physicalId: String?, width: Int, height: Int): Map<String, Any?> {
    close()
    val (session, error) = start(context, id, physicalId, width, height, withPreview = true)
    if (session == null) {
      return mapOf("ok" to false, "previewAttached" to false, "width" to null, "height" to null, "error" to error)
    }
    val afModes = session.chars.get(CameraCharacteristics.CONTROL_AF_AVAILABLE_MODES)?.toList() ?: emptyList()
    if (CameraMetadata.CONTROL_AF_MODE_CONTINUOUS_PICTURE in afModes) {
      session.builder.setBoth(CaptureRequest.CONTROL_AF_MODE, CameraMetadata.CONTROL_AF_MODE_CONTINUOUS_PICTURE, physicalId)
    }
    session.builder.setBoth(CaptureRequest.CONTROL_AE_MODE, CameraMetadata.CONTROL_AE_MODE_ON, physicalId)
    return try {
      setRepeating(session)
      current = session
      currentFocus = null
      mapOf(
        "ok" to true,
        "previewAttached" to (session.targets.size > 1),
        "width" to session.reader.width,
        "height" to session.reader.height,
        "error" to null
      )
    } catch (_: Exception) {
      session.close()
      mapOf("ok" to false, "previewAttached" to false, "width" to null, "height" to null, "error" to "failed")
    }
  }

  suspend fun grab(count: Int, intervalMs: Int, focusDiopters: Double?, downscale: Int): Map<String, Any?> {
    val session = current ?: return mapOf("frames" to emptyList<Any>(), "error" to "not_open")
    val factor = downscale.coerceIn(1, 16)
    if (focusDiopters != currentFocus) {
      try {
        if (focusDiopters == null) {
          session.builder.setBoth(CaptureRequest.CONTROL_AF_MODE, CameraMetadata.CONTROL_AF_MODE_CONTINUOUS_PICTURE, session.physicalId)
        } else {
          session.builder.setBoth(CaptureRequest.CONTROL_AF_MODE, CameraMetadata.CONTROL_AF_MODE_OFF, session.physicalId)
          session.builder.setBoth(CaptureRequest.LENS_FOCUS_DISTANCE, focusDiopters.toFloat(), session.physicalId)
        }
        setRepeating(session)
        currentFocus = focusDiopters
        delay(if (focusDiopters == null) 300 else 450)
      } catch (_: Exception) {
        return mapOf("frames" to emptyList<Any>(), "error" to "failed")
      }
    }
    val frames = ArrayList<Map<String, Any?>>()
    val start = SystemClock.elapsedRealtimeNanos()
    for (i in 0 until count.coerceIn(1, 60)) {
      val frame = nextFrame(session, 2000) { image -> lumaFrame(session, image, factor, start) }
        ?: return mapOf("frames" to frames, "error" to "timeout")
      frames += frame
      if (i < count - 1) delay(intervalMs.toLong())
    }
    return mapOf("frames" to frames, "error" to null)
  }

  private fun lumaFrame(session: Session, image: Image, factor: Int, start: Long): Map<String, Any?> {
    val plane = image.planes[0]
    val buffer = plane.buffer
    val rowStride = plane.rowStride
    val pixelStride = plane.pixelStride
    val width = image.width / factor
    val height = image.height / factor
    val out = ByteArray(width * height)
    val area = factor * factor
    for (y in 0 until height) {
      for (x in 0 until width) {
        var sum = 0
        for (dy in 0 until factor) {
          val row = (y * factor + dy) * rowStride
          for (dx in 0 until factor) {
            sum += buffer.get(row + (x * factor + dx) * pixelStride).toInt() and 0xFF
          }
        }
        out[y * width + x] = (sum / area).toByte()
      }
    }
    val result = metadata(session, image.timestamp)
    return mapOf(
      "tMs" to elapsedMs(start),
      "width" to width,
      "height" to height,
      "luma" to out,
      "exposureNs" to result?.get(CaptureResult.SENSOR_EXPOSURE_TIME)?.toDouble(),
      "iso" to result?.get(CaptureResult.SENSOR_SENSITIVITY),
      "focusDiopters" to result?.get(CaptureResult.LENS_FOCUS_DISTANCE)?.toDouble(),
      "afState" to result?.get(CaptureResult.CONTROL_AF_STATE)?.let { afStateNames[it] ?: "state_$it" }
    )
  }

  fun close() {
    current?.close()
    current = null
    currentFocus = null
  }

  /** The preview surface went away; a session drawing into it cannot continue. */
  fun onPreviewSurfaceDestroyed(surface: Surface) {
    if (current?.targets?.contains(surface) == true) close()
  }

  // -------------------------------------------------------------------------------------------
  // Flashlight test
  // -------------------------------------------------------------------------------------------

  private fun meanLuma(image: Image): Double {
    val plane = image.planes[0]
    val buffer = plane.buffer
    var sum = 0L
    var count = 0
    var y = 0
    while (y < image.height) {
      var x = 0
      while (x < image.width) {
        sum += buffer.get(y * plane.rowStride + x * plane.pixelStride).toInt() and 0xFF
        count++
        x += 4
      }
      y += 4
    }
    return if (count == 0) 0.0 else sum.toDouble() / count
  }

  /**
   * Back camera with a flash unit, exposure fixed, torch switched per phase. With the phone lying
   * face up the lens faces the table, so the torch light reflects straight into it.
   */
  suspend fun torch(context: Context, framesPerPhase: Int, phases: List<String>): Map<String, Any?> {
    close()
    val manager = manager(context)
    val id = runCatching {
      manager.cameraIdList.firstOrNull { cid ->
        val chars = manager.getCameraCharacteristics(cid)
        chars.get(CameraCharacteristics.LENS_FACING) == CameraMetadata.LENS_FACING_BACK &&
          chars.get(CameraCharacteristics.FLASH_INFO_AVAILABLE) == true
      }
    }.getOrNull()
    fun result(locked: Boolean, frames: List<Map<String, Any?>>, error: String?) = mapOf(
      "cameraId" to id,
      "flashAvailable" to (id != null),
      "exposureLocked" to locked,
      "frames" to frames,
      "error" to error
    )
    if (id == null) return result(false, emptyList(), "unsupported")

    val (session, error) = start(context, id, null, 320, 240, withPreview = false)
    if (session == null) return result(false, emptyList(), error)
    val frames = ArrayList<Map<String, Any?>>()
    var locked = false
    try {
      val chars = session.chars
      val manual = CameraMetadata.REQUEST_AVAILABLE_CAPABILITIES_MANUAL_SENSOR in capabilities(chars)
      val b = session.builder
      b.set(CaptureRequest.FLASH_MODE, CameraMetadata.FLASH_MODE_OFF)
      if (manual) {
        val exposureRange = chars.get(CameraCharacteristics.SENSOR_INFO_EXPOSURE_TIME_RANGE)
        val isoRange = chars.get(CameraCharacteristics.SENSOR_INFO_SENSITIVITY_RANGE)
        b.set(CaptureRequest.CONTROL_AE_MODE, CameraMetadata.CONTROL_AE_MODE_OFF)
        b.set(CaptureRequest.SENSOR_EXPOSURE_TIME, exposureRange?.clamp(10_000_000L) ?: 10_000_000L)
        b.set(CaptureRequest.SENSOR_SENSITIVITY, isoRange?.clamp(400) ?: 400)
        b.set(CaptureRequest.SENSOR_FRAME_DURATION, 33_333_333L)
        setRepeating(session)
        delay(400)
        locked = true
      } else {
        b.set(CaptureRequest.CONTROL_AE_MODE, CameraMetadata.CONTROL_AE_MODE_ON)
        setRepeating(session)
        delay(900) // let auto exposure settle with the torch off, then freeze it
        if (chars.get(CameraCharacteristics.CONTROL_AE_LOCK_AVAILABLE) == true) {
          b.set(CaptureRequest.CONTROL_AE_LOCK, true)
          setRepeating(session)
          delay(200)
          locked = true
        }
      }
      val start = SystemClock.elapsedRealtimeNanos()
      for (phase in phases) {
        val on = phase == "on"
        b.set(CaptureRequest.FLASH_MODE, if (on) CameraMetadata.FLASH_MODE_TORCH else CameraMetadata.FLASH_MODE_OFF)
        setRepeating(session)
        delay(500) // torch ramp and pipeline depth
        repeat(framesPerPhase.coerceIn(1, 30)) {
          val frame = nextFrame(session, 1500) { image ->
            val meta = metadata(session, image.timestamp)
            mapOf(
              "tMs" to elapsedMs(start),
              "torch" to on,
              "meanLuma" to meanLuma(image),
              "exposureNs" to meta?.get(CaptureResult.SENSOR_EXPOSURE_TIME)?.toDouble(),
              "iso" to meta?.get(CaptureResult.SENSOR_SENSITIVITY)
            )
          } ?: return result(locked, frames, "timeout")
          frames += frame
        }
      }
      b.set(CaptureRequest.FLASH_MODE, CameraMetadata.FLASH_MODE_OFF)
      runCatching { setRepeating(session) }
      delay(100)
      return result(locked, frames, null)
    } catch (_: Exception) {
      return result(locked, frames, "failed")
    } finally {
      session.close()
    }
  }
}
