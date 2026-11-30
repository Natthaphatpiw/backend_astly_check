package expo.modules.astlydiagnostics

import android.content.Context
import android.graphics.SurfaceTexture
import android.util.Size
import android.view.Surface
import android.view.TextureView
import android.view.ViewGroup
import expo.modules.astlydiagnostics.probes.CameraPreviewTarget
import expo.modules.astlydiagnostics.probes.CameraProbe
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.views.ExpoView
import java.lang.ref.WeakReference

/**
 * Shows the lens that cameraOpen is testing. The most recently attached view receives the
 * stream. The app is portrait-only; give this view a 3:4 box so the 4:3 frames are not stretched.
 */
class AstlyCameraPreviewView(context: Context, appContext: AppContext) :
  ExpoView(context, appContext), TextureView.SurfaceTextureListener, CameraPreviewTarget {

  override val shouldUseAndroidLayout = true

  private val textureView = TextureView(context)
  private var texture: SurfaceTexture? = null
  private var surface: Surface? = null

  init {
    textureView.surfaceTextureListener = this
    addView(textureView, ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    CameraProbe.previewTarget = WeakReference(this)
  }

  override fun onDetachedFromWindow() {
    if (CameraProbe.previewTarget?.get() === this) CameraProbe.previewTarget = null
    super.onDetachedFromWindow()
  }

  override fun previewSurface(bufferSize: Size): Surface? {
    val st = texture ?: return null
    st.setDefaultBufferSize(bufferSize.width, bufferSize.height)
    return surface ?: Surface(st).also { surface = it }
  }

  override fun onSurfaceTextureAvailable(surfaceTexture: SurfaceTexture, width: Int, height: Int) {
    texture = surfaceTexture
  }

  override fun onSurfaceTextureSizeChanged(surfaceTexture: SurfaceTexture, width: Int, height: Int) {}

  override fun onSurfaceTextureDestroyed(surfaceTexture: SurfaceTexture): Boolean {
    surface?.let { CameraProbe.onPreviewSurfaceDestroyed(it) }
    surface?.release()
    surface = null
    texture = null
    return true
  }

  override fun onSurfaceTextureUpdated(surfaceTexture: SurfaceTexture) {}
}
