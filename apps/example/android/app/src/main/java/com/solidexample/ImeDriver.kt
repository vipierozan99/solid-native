package com.solidexample

import android.app.Activity
import android.content.ClipData
import android.content.ClipboardManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.util.Log
import android.view.accessibility.AccessibilityNodeInfo
import android.view.autofill.AutofillValue
import android.view.inputmethod.BaseInputConnection
import android.view.inputmethod.EditorInfo
import android.widget.EditText

/**
 * Text input checks (docs/textinput.md, src/TextInputDemo.tsx, e2e/textinput.e2e.ts): plays a
 * keyboard on the focused input through an InputConnection, as an IME does, for what `adb shell
 * input text` can't do (it sends key events, never a composing word):
 *
 *   adb shell am broadcast -a com.solidexample.IME -p com.solidexample --es ops compose=zh,commit=zhong
 *
 * `ops`, comma-separated `op=text` steps, the text URL-encoded: `compose` (setComposingText: the
 * keyboard's word in progress), `commit` (commitText), `finish` (finishComposingText), `state`
 * (nothing); `select=a:b` (setSelection), `delete=before:after` (deleteSurroundingText),
 * `region=a:b` (setComposingRegion: the keyboard taking up a word already there), `batch` and
 * `endbatch` (beginBatchEdit, endBatchEdit), `correct=n:text` (autocorrect as Gboard does it: in
 * one batch, delete the `n` characters before the cursor and commit `text`); and the paths that
 * aren't the keyboard: `paste=text` (the clipboard, then the menu's Paste), `autofill=text`
 * (an autofill service), `a11y=text` (an accessibility service's ACTION_SET_TEXT), `undo`. Each step runs on its own main-thread turn, after the writes the last one posted,
 * and logs the input's text, selection and composing range (`adb logcat -s ImeDriver`); `done`
 * after the last.
 *
 * One broadcast for a whole sequence: the system's keyboard, which didn't start the composing
 * word, ends it soon after (within ~100 ms on the emulator), so a word can't be kept across
 * broadcasts.
 */
class ImeDriver(private val activity: Activity) : BroadcastReceiver() {
  fun install() {
    val filter = IntentFilter(ACTION)
    if (Build.VERSION.SDK_INT >= 33) activity.registerReceiver(this, filter, Context.RECEIVER_EXPORTED)
    else activity.registerReceiver(this, filter)
  }

  override fun onReceive(context: Context, intent: Intent) {
    val input = activity.currentFocus as? EditText
    if (input == null) {
      Log.w(TAG, "no focused input")
      return
    }
    Log.i(TAG, "input ${input.javaClass.simpleName}")
    val steps =
        (intent.getStringExtra("ops") ?: "").split(',').filter { it.isNotEmpty() }.map {
          val (op, text) = if ('=' in it) it.split('=', limit = 2) else listOf(it, "")
          op to Uri.decode(text)
        }
    // One connection for the sequence, as a keyboard keeps.
    val connection = input.onCreateInputConnection(EditorInfo())
    fun run(i: Int) {
      if (i == steps.size) {
        Log.i(TAG, "done")
        return
      }
      val (op, text) = steps[i]
      when (op) {
        "compose" -> connection?.setComposingText(text, 1)
        "commit" -> connection?.commitText(text, 1)
        "finish" -> connection?.finishComposingText()
        "select" -> text.split(':').let { connection?.setSelection(it[0].toInt(), it[1].toInt()) }
        "delete" -> text.split(':').let { connection?.deleteSurroundingText(it[0].toInt(), it[1].toInt()) }
        "region" -> text.split(':').let { connection?.setComposingRegion(it[0].toInt(), it[1].toInt()) }
        "batch" -> connection?.beginBatchEdit()
        "endbatch" -> connection?.endBatchEdit()
        "correct" ->
            text.split(':', limit = 2).let {
              connection?.beginBatchEdit()
              connection?.deleteSurroundingText(it[0].toInt(), 0)
              connection?.commitText(it[1], 1)
              connection?.endBatchEdit()
            }
        "paste" -> {
          val clipboard = activity.getSystemService(ClipboardManager::class.java)
          clipboard.setPrimaryClip(ClipData.newPlainText("ImeDriver", text))
          input.onTextContextMenuItem(android.R.id.paste)
        }
        "autofill" -> input.autofill(AutofillValue.forText(text))
        "a11y" ->
            input.performAccessibilityAction(
                AccessibilityNodeInfo.ACTION_SET_TEXT,
                Bundle().apply { putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, text) },
            )
        "undo" -> input.onTextContextMenuItem(android.R.id.undo)
        // The soft keyboard's return key: the editor action the input asked for (imeOptions).
        "action" -> connection?.performEditorAction(input.imeOptions and android.view.inputmethod.EditorInfo.IME_MASK_ACTION)
        else -> Unit
      }
      // After this task (and the writes it posted to the front of the queue): what's there.
      input.post {
        val editable = input.text
        Log.i(
            TAG,
            "step $i $op text=[$editable] selection=${input.selectionStart},${input.selectionEnd} " +
                "composing=${BaseInputConnection.getComposingSpanStart(editable)},${BaseInputConnection.getComposingSpanEnd(editable)}",
        )
        run(i + 1)
      }
    }
    run(0)
  }

  companion object {
    const val TAG = "ImeDriver"
    const val ACTION = "com.solidexample.IME"
  }
}
