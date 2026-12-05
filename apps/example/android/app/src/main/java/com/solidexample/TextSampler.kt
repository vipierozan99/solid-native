package com.solidexample

import android.app.Activity
import android.os.SystemClock
import android.util.Log
import android.view.View
import android.view.ViewGroup
import android.view.ViewTreeObserver
import android.widget.TextView

/**
 * Text input check (docs/textinput.md), with the `textinput` screen (src/TextInputDemo.tsx):
 * logs the text the `formatted` input holds right before each draw (`OnPreDrawListener`), each
 * time it changes. Every logged text is one a frame was drawn with, so a raw keystroke that
 * `format` rewrites must never appear.
 */
class TextSampler(private val activity: Activity) : ViewTreeObserver.OnPreDrawListener {
  private var view: TextView? = null
  private var last: String? = null

  fun install() {
    activity.window.decorView.viewTreeObserver.addOnPreDrawListener(this)
    Log.i(TAG, "installed")
  }

  override fun onPreDraw(): Boolean {
    val input = view?.takeIf { it.isAttachedToWindow } ?: (find(activity.window.decorView) as? TextView).also { view = it }
    val text = input?.text?.toString() ?: return true
    if (text != last) {
      Log.i(TAG, "drawn text=[$text] t=${SystemClock.uptimeMillis()}")
      last = text
    }
    return true
  }

  private fun find(view: View): View? {
    if (view.getTag(com.facebook.react.R.id.react_test_id) == "formatted") return view
    if (view is ViewGroup) {
      for (i in 0 until view.childCount) find(view.getChildAt(i))?.let { return it }
    }
    return null
  }

  companion object {
    const val TAG = "TextSampler"
  }
}
