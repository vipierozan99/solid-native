package com.solidexample

import android.app.Activity
import android.os.SystemClock
import android.util.Log
import android.view.View
import android.view.ViewGroup
import android.view.ViewTreeObserver
import kotlin.math.roundToInt

/**
 * Same-frame check (docs/ui-thread-spike.md, "Same frame"), with the `frame` screen
 * (src/SameFrame.tsx). JS changes two views in one task: `frameA`'s opacity through an
 * ordinary commit and `frameB`'s translateX or width through the path under test. Both encode the same
 * step, so on every frame they're drawn with, they must agree.
 *
 * Reads both right before each draw (`OnPreDrawListener`, after that frame's mounting) and logs
 * `a=… b=…` whenever either changes; `MISMATCH` marks a drawn frame where they disagree.
 */
class FrameSampler(private val activity: Activity) : ViewTreeObserver.OnPreDrawListener {
  private var a: View? = null
  private var b: View? = null
  private var lastA = -1
  private var lastB = -1
  private var frames = 0
  private var mismatches = 0

  fun install() {
    activity.window.decorView.viewTreeObserver.addOnPreDrawListener(this)
    Log.i(TAG, "installed")
  }

  override fun onPreDraw(): Boolean {
    val viewA = a?.takeIf { it.isAttachedToWindow } ?: find("frameA").also { a = it }
    val viewB = b?.takeIf { it.isAttachedToWindow } ?: find("frameB").also { b = it }
    if (viewA == null || viewB == null) return true
    // Must match SameFrame.tsx: opacity 0.05 + 0.04·k; translateX 10·k dp or width 80 + 10·k dp
    // (one of the two stays at its base), k in 0..19.
    val density = viewB.resources.displayMetrics.density
    val stepA = ((viewA.alpha - 0.05f) / 0.04f).roundToInt()
    val stepB =
        (viewB.translationX / density / 10f).roundToInt() + ((viewB.width / density - 80f) / 10f).roundToInt()
    if (stepA != lastA || stepB != lastB) {
      frames++
      val t = SystemClock.uptimeMillis()
      if (stepA != stepB) {
        mismatches++
        Log.i(TAG, "MISMATCH a=$stepA b=$stepB t=$t frames=$frames mismatches=$mismatches")
      } else {
        Log.i(TAG, "a=$stepA b=$stepB t=$t frames=$frames mismatches=$mismatches")
      }
      lastA = stepA
      lastB = stepB
    }
    return true
  }

  private fun find(testID: String): View? = find(activity.window.decorView, testID)

  private fun find(view: View, testID: String): View? {
    if (view.getTag(com.facebook.react.R.id.react_test_id) == testID) return view
    if (view is ViewGroup) {
      for (i in 0 until view.childCount) find(view.getChildAt(i), testID)?.let { return it }
    }
    return null
  }

  companion object {
    const val TAG = "FrameSampler"
  }
}
