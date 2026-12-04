package com.solidexample

import android.os.Process
import android.util.Log
import com.facebook.react.ReactHost
import com.facebook.react.ReactInstanceEventListener
import com.facebook.react.bridge.ReactContext
import com.facebook.react.bridge.ReactMarker
import com.facebook.react.bridge.ReactMarkerConstants
import com.facebook.react.bridge.UIManager
import com.facebook.react.bridge.UIManagerListener
import com.facebook.react.common.annotations.UnstableReactNativeAPI
import com.facebook.react.uimanager.UIManagerHelper
import com.facebook.react.uimanager.common.UIManagerType

/**
 * Logs Fabric commits and mounts to logcat under [TAG], for checking one mount per task
 * (docs/architecture.md §9.2) and for the benchmark (docs/benchmark.md). Off unless enabled
 * before launch with `adb shell setprop log.tag.SolidMount DEBUG`.
 *
 * Times are `System.nanoTime()` in ms, the same monotonic clock as Hermes' `performance.now()`,
 * so they line up with JS timestamps.
 *
 * - `installed process=…`: when the process started (`SystemClock.uptimeMillis`, the same
 *   clock at ms resolution).
 * - `schedule t=…`: a committed tree produced a mount transaction (JS thread, once per
 *   `completeRoot` that changed something).
 * - `mount start=… end=…`: the UI thread executed a batch of mount items.
 * - `fabric layout=… diff=… affected=…`: Fabric's own telemetry for the commit just scheduled
 *   (ReactMarker): Yoga layout and diff durations in ms (whole-ms resolution), and how many
 *   nodes the layout pass touched.
 */
@OptIn(UnstableReactNativeAPI::class)
object MountLogger : UIManagerListener, ReactMarker.FabricMarkerListener {
  const val TAG = "SolidMount"

  private var mountStart = 0L
  private var layoutStart = 0L
  private var layoutEnd = 0L
  private var diffStart = 0L
  private var diffEnd = 0L
  private var affected = 0

  fun install(host: ReactHost) {
    if (!Log.isLoggable(TAG, Log.DEBUG)) return
    host.addReactInstanceEventListener(
        object : ReactInstanceEventListener {
          override fun onReactContextInitialized(context: ReactContext) {
            UIManagerHelper.getUIManager(context, UIManagerType.FABRIC)
                ?.addUIManagerEventListener(this@MountLogger)
            ReactMarker.addFabricListener(this@MountLogger)
            Log.d(TAG, "installed process=${Process.getStartUptimeMillis()}")
          }
        })
  }

  override fun didScheduleMountItems(uiManager: UIManager) {
    Log.d(TAG, "schedule t=${ms(System.nanoTime())}")
  }

  override fun willMountItems(uiManager: UIManager) {
    mountStart = System.nanoTime()
  }

  override fun didMountItems(uiManager: UIManager) {
    Log.d(TAG, "mount start=${ms(mountStart)} end=${ms(System.nanoTime())}")
  }

  // Fabric logs these for each commit, in order, ending with FABRIC_COMMIT_END.
  override fun logFabricMarker(name: ReactMarkerConstants, tag: String?, instanceKey: Int, timestamp: Long) =
      logFabricMarker(name, tag, instanceKey, timestamp, 0)

  override fun logFabricMarker(
      name: ReactMarkerConstants,
      tag: String?,
      instanceKey: Int,
      timestamp: Long,
      counter: Int,
  ) {
    when (name) {
      ReactMarkerConstants.FABRIC_LAYOUT_START -> layoutStart = timestamp
      ReactMarkerConstants.FABRIC_LAYOUT_END -> layoutEnd = timestamp
      ReactMarkerConstants.FABRIC_DIFF_START -> diffStart = timestamp
      ReactMarkerConstants.FABRIC_DIFF_END -> diffEnd = timestamp
      ReactMarkerConstants.FABRIC_LAYOUT_AFFECTED_NODES -> affected = counter
      ReactMarkerConstants.FABRIC_COMMIT_END ->
          Log.d(TAG, "fabric layout=${layoutEnd - layoutStart} diff=${diffEnd - diffStart} affected=$affected")
      else -> {}
    }
  }

  override fun willDispatchViewUpdates(uiManager: UIManager) {}

  override fun didDispatchMountItems(uiManager: UIManager) {}

  private fun ms(nanos: Long): String = "%.3f".format(nanos / 1e6)
}
