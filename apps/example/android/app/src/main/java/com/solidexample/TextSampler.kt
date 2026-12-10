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
 * the controller (`onChangeUI`) rewrites must never appear.
 */
class TextSampler(private val activity: Activity) : ViewTreeObserver.OnPreDrawListener, ViewTreeObserver.OnDrawListener {
  private var view: TextView? = null
  private var last: String? = null
  private var notes: TextView? = null
  private var lastNotes: String? = null

  fun install() {
    activity.window.decorView.viewTreeObserver.addOnPreDrawListener(this)
    // The multiline's state at draw time: after every pre-draw listener (TextView fixes its
    // scroll in one of its own).
    activity.window.decorView.viewTreeObserver.addOnDrawListener(this)
    Log.i(TAG, "installed")
  }

  override fun onDraw() {
    val notesView = notes?.takeIf { it.isAttachedToWindow } ?: (find(activity.window.decorView, "notes") as? TextView).also { notes = it }
    if (notesView != null) {
      // The multiline's frame as drawn: its height and its lines, to catch a size that jumps back.
      val state = "h=${notesView.height} lines=${notesView.lineCount} scrollY=${notesView.scrollY}"
      if (state != lastNotes) {
        Log.i(TAG, "notes $state t=${SystemClock.uptimeMillis()}")
        lastNotes = state
      }
    }
  }

  override fun onPreDraw(): Boolean {
    val input = view?.takeIf { it.isAttachedToWindow } ?: (find(activity.window.decorView, "formatted") as? TextView).also { view = it }
    val text = input?.text?.toString() ?: return true
    if (text != last) {
      Log.i(TAG, "drawn text=[$text] t=${SystemClock.uptimeMillis()}")
      last = text
    }
    return true
  }

  private fun find(view: View, testID: String): View? {
    if (view.getTag(com.facebook.react.R.id.react_test_id) == testID) return view
    if (view is ViewGroup) {
      for (i in 0 until view.childCount) find(view.getChildAt(i), testID)?.let { return it }
    }
    return null
  }

  companion object {
    const val TAG = "TextSampler"
  }
}
