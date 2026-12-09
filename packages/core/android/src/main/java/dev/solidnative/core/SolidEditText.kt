package dev.solidnative.core

import android.content.ClipboardManager
import android.content.Context
import android.os.Bundle
import android.text.Editable
import android.text.InputFilter
import android.text.Selection
import android.text.Spanned
import android.text.TextWatcher
import android.view.DragEvent
import android.view.KeyEvent
import android.view.accessibility.AccessibilityNodeInfo
import android.view.autofill.AutofillValue
import android.view.inputmethod.BaseInputConnection
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputConnection
import android.view.inputmethod.InputConnectionWrapper
import android.view.inputmethod.InputMethodManager
import com.facebook.react.views.textinput.ReactEditText

/**
 * RN's text input, with the edit owned (docs/textinput.md, "Owning the edit"): each
 * way text comes in builds the edit, asks the input's controller before applying it, and
 * applies the decision once. Created for `<TextInput>` by [SolidTextInputManager].
 *
 * An edit the controller takes as it is goes the platform's way (the keyboard's own cursor and
 * composing rules). One it changes is applied here: one replace over the part that differs,
 * then the selection, and the composing span if the text is what the keyboard composed.
 */
class SolidEditText(context: Context) : ReactEditText(context) {
  /** Where the edit running now came from, for the [Net] (null: unknown, "native"). */
  private var source: String? = null

  /** An edit already decided is running the platform's way: the [Net] lets it through. */
  private var passing = false

  /** Our own apply is running. */
  private var applying = false

  /** A decision the [Net] couldn't return (it changes text outside the edit): applied at the change's end. */
  private var correction: SolidTextInputs.Decision? = null

  /** The selection of a decision the [Net] returned: set at the change's end. */
  private var selecting: SolidTextInputs.Decision? = null

  init {
    filters = arrayOf()
    addTextChangedListener(
        object : TextWatcher {
          override fun beforeTextChanged(s: CharSequence, start: Int, count: Int, after: Int) = Unit

          override fun onTextChanged(s: CharSequence, start: Int, before: Int, count: Int) = Unit

          override fun afterTextChanged(s: Editable) {
            selecting?.let {
              selecting = null
              select(s, it)
            }
            val pending = correction ?: return
            correction = null
            // Inside the change: Android's undo merges it into the edit (Editor's
            // UndoInputFilter, made for formatters), so an undo takes back both at once.
            apply(pending, composing = null, wasComposing = false, keyboard = null)
          }
        })
  }

  /** RN's filters (maxLength), after ours: the controller sees the edit as it comes. */
  override fun setFilters(filters: Array<out InputFilter>) {
    super.setFilters(arrayOf<InputFilter>(Net()) + filters.filterNot { it is Net })
  }

  /** Runs `block` with `source` marked as where its edits come from. */
  private inline fun <T> from(source: String, block: () -> T): T {
    val before = this.source
    this.source = source
    try {
      return block()
    } finally {
      this.source = before
    }
  }

  /** Runs the platform's way, for an edit already decided as is. */
  private inline fun <T> passing(block: () -> T): T {
    val before = passing
    passing = true
    try {
      return block()
    } finally {
      passing = before
    }
  }

  private fun select(editable: Editable, decision: SolidTextInputs.Decision) {
    if (editable.toString() != decision.text) return
    val length = editable.length
    Selection.setSelection(editable, decision.start.coerceIn(0, length), decision.end.coerceIn(0, length))
  }

  /** A replace of the whole text (autofill, an accessibility service), the cursor at its end. */
  private fun replaceAll(value: String, source: String): Boolean {
    if (text == null) return false
    val (prevText, _) = now()
    return decided(0, prevText.length, value, value, intArrayOf(value.length, value.length, -1, -1), source)
  }

  override fun onTextContextMenuItem(id: Int): Boolean {
    when (id) {
      android.R.id.paste, android.R.id.pasteAsPlainText -> {
        val clip = (context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager)?.primaryClip
        val pasted = if (clip != null && clip.itemCount > 0) clip.getItemAt(0).coerceToText(context).toString() else null
        if (pasted != null && text != null) {
          val (prevText, prev) = now()
          val nextText = prevText.substring(0, prev[0]) + pasted + prevText.substring(prev[1])
          val cursor = prev[0] + pasted.length
          if (decided(prev[0], prev[1], pasted, nextText, intArrayOf(cursor, cursor, -1, -1), "paste")) return true
          return passing { super.onTextContextMenuItem(id) }
        }
        return from("paste") { super.onTextContextMenuItem(id) }
      }
      android.R.id.cut -> return from("cut") { super.onTextContextMenuItem(id) }
      android.R.id.undo -> return from("undo") { super.onTextContextMenuItem(id) }
      android.R.id.redo -> return from("redo") { super.onTextContextMenuItem(id) }
    }
    return super.onTextContextMenuItem(id)
  }

  override fun autofill(value: AutofillValue) {
    if (value.isText && replaceAll(value.textValue.toString(), "autofill")) return
    passing { super.autofill(value) }
  }

  override fun performAccessibilityAction(action: Int, arguments: Bundle?): Boolean {
    if (action == AccessibilityNodeInfo.ACTION_SET_TEXT) {
      val value = arguments?.getCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE)?.toString() ?: ""
      if (replaceAll(value, "accessibility")) return true
      return passing { super.performAccessibilityAction(action, arguments) }
    }
    return super.performAccessibilityAction(action, arguments)
  }

  override fun dispatchKeyEvent(event: KeyEvent): Boolean = from("keyboard") { super.dispatchKeyEvent(event) }

  override fun onDragEvent(event: DragEvent): Boolean = from("drop") { super.onDragEvent(event) }

  /**
   * The net under the paths that aren't owned (key events, cut, undo, drag and drop, the spell
   * checker's suggestions): every replace of the text passes here before it applies. A decision
   * within the edit's range is the filter's return, a real veto; one outside it (a mask moving
   * separators) is applied at the change's end ([correction]).
   */
  private inner class Net : InputFilter {
    override fun filter(source: CharSequence, start: Int, end: Int, dest: Spanned, dstart: Int, dend: Int): CharSequence? {
      // `dest`, not `text`: while the view is built, getText() sets the text, which filters.
      if (passing || applying || isSettingTextFromJS || isSettingTextFromState || dest !is Editable) return null
      val inserted = source.subSequence(start, end).toString()
      val prevText = dest.toString()
      val head = prevText.substring(0, dstart)
      val tail = prevText.substring(dend)
      val nextText = head + inserted + tail
      val cursor = dstart + inserted.length
      val a = Selection.getSelectionStart(dest)
      val b = Selection.getSelectionEnd(dest)
      val prev = intArrayOf(minOf(a, b), maxOf(a, b), BaseInputConnection.getComposingSpanStart(dest), BaseInputConnection.getComposingSpanEnd(dest))
      val decision =
          SolidTextInputs.decide(id, prevText, prev, nextText, intArrayOf(cursor, cursor, -1, -1), intArrayOf(dstart, dend), inserted, this@SolidEditText.source ?: "native")
      if (decision == null || (decision.text == nextText && decision.start == cursor && decision.end == cursor)) return null
      val target = decision.text
      if (target.length >= head.length + tail.length && target.startsWith(head) && target.endsWith(tail)) {
        val replacement = target.substring(head.length, target.length - tail.length)
        // Its selection at the change's end. A refused edit with nothing to replace makes no
        // change: then the selection is set now (the platform leaves it where it was).
        if (replacement.isEmpty() && dstart == dend) select(dest, decision) else selecting = decision
        return replacement
      }
      correction = decision
      return null
    }
  }

  override fun onCreateInputConnection(outAttrs: EditorInfo): InputConnection? {
    val connection = super.onCreateInputConnection(outAttrs) ?: return null
    return Keyboard(connection)
  }

  /** The state now: text, and `[selectionStart, selectionEnd, composingStart, composingEnd]`. */
  private fun now(): Pair<String, IntArray> {
    val editable = text!!
    val a = Selection.getSelectionStart(editable)
    val b = Selection.getSelectionEnd(editable)
    return editable.toString() to
        intArrayOf(minOf(a, b), maxOf(a, b), BaseInputConnection.getComposingSpanStart(editable), BaseInputConnection.getComposingSpanEnd(editable))
  }

  /**
   * Asks the controller about an edit: `[start, end)` of the text now replaced by `inserted`,
   * leaving `nextText` with `next` (selection and composing). True if it decided otherwise and
   * the decision was applied; false to let the edit go the platform's way.
   */
  internal fun decided(start: Int, end: Int, inserted: String, nextText: String, next: IntArray, source: String, keyboard: Keyboard? = null): Boolean {
    if (text == null) return false
    val (prevText, prev) = now()
    val edit = if (start < 0) intArrayOf(-1, -1) else intArrayOf(start, end)
    val decision = SolidTextInputs.decide(id, prevText, prev, nextText, next, edit, inserted, source)
    if (decision == null) return false
    if (decision.text == nextText && decision.start == next[0] && decision.end == next[1]) return false
    applying = true
    try {
      apply(decision, composing = if (decision.text == nextText && next[2] >= 0) intArrayOf(next[2], next[3]) else null, wasComposing = prev[2] >= 0 || next[2] >= 0, keyboard)
    } finally {
      applying = false
    }
    return true
  }

  private fun apply(decision: SolidTextInputs.Decision, composing: IntArray?, wasComposing: Boolean, keyboard: Keyboard?) {
    val editable = text!!
    val wasApplying = applying
    applying = true
    beginBatchEdit()
    try {
      BaseInputConnection.removeComposingSpans(editable)
      val current = editable.toString()
      val target = decision.text
      if (current != target) {
        var head = 0
        val shorter = minOf(current.length, target.length)
        while (head < shorter && current[head] == target[head]) head++
        var tail = 0
        while (tail < shorter - head && current[current.length - 1 - tail] == target[target.length - 1 - tail]) tail++
        editable.replace(head, current.length - tail, target, head, target.length - tail)
      }
      val length = editable.length
      Selection.setSelection(editable, decision.start.coerceIn(0, length), decision.end.coerceIn(0, length))
      // The composing span, as the platform's connection makes it.
      if (composing != null) keyboard?.region(composing[0], composing[1])
    } finally {
      endBatchEdit()
      applying = wasApplying
    }
    // The keyboard composed a word that's no longer there as it was: it starts over, or it
    // writes its word back over the result.
    if (composing == null && wasComposing) {
      post { (context.getSystemService(Context.INPUT_METHOD_SERVICE) as? InputMethodManager)?.restartInput(this) }
    }
  }

  /** The keyboard's connection: its edits, decided before they're applied. */
  internal inner class Keyboard(target: InputConnection) : InputConnectionWrapper(target, true) {
    fun region(start: Int, end: Int) {
      super.setComposingRegion(start, end)
    }

    /** BaseInputConnection's replace: the composing word, or else the selection. */
    private fun replace(inserted: CharSequence, newCursorPosition: Int, composing: Boolean, native: () -> Boolean): Boolean {
      if (text == null) return native()
      val (prevText, prev) = now()
      var a = prev[2]
      var b = prev[3]
      if (a < 0 || b < 0) {
        a = prev[0]
        b = prev[1]
      } else if (a > b) {
        a = b.also { b = a }
      }
      val insertedText = inserted.toString()
      val nextText = prevText.substring(0, a) + insertedText + prevText.substring(b)
      var cursor = if (newCursorPosition > 0) a + insertedText.length + newCursorPosition - 1 else a + newCursorPosition
      cursor = cursor.coerceIn(0, nextText.length)
      val next =
          if (composing && insertedText.isNotEmpty()) intArrayOf(cursor, cursor, a, a + insertedText.length)
          else intArrayOf(cursor, cursor, -1, -1)
      return if (decided(a, b, insertedText, nextText, next, "keyboard", this)) true else passing { native() }
    }

    override fun commitText(text: CharSequence, newCursorPosition: Int): Boolean =
        replace(text, newCursorPosition, composing = false) { super.commitText(text, newCursorPosition) }

    override fun setComposingText(text: CharSequence, newCursorPosition: Int): Boolean =
        replace(text, newCursorPosition, composing = true) { super.setComposingText(text, newCursorPosition) }

    override fun deleteSurroundingText(beforeLength: Int, afterLength: Int): Boolean {
      val native = { super.deleteSurroundingText(beforeLength, afterLength) }
      if (this@SolidEditText.text == null) return native()
      val (prevText, prev) = now()
      // A composing word moves with the delete in BaseInputConnection: left to it.
      if (prev[2] >= 0) return from("keyboard") { native() }
      val start = (prev[0] - beforeLength).coerceAtLeast(0)
      val end = (prev[1] + afterLength).coerceAtMost(prevText.length)
      val kept = prevText.substring(prev[0], prev[1])
      val nextText = prevText.substring(0, start) + kept + prevText.substring(end)
      val next = intArrayOf(start, start + kept.length, -1, -1)
      return if (decided(start, end, kept, nextText, next, "keyboard")) true else passing { native() }
    }

    override fun finishComposingText(): Boolean {
      val native = { super.finishComposingText() }
      if (this@SolidEditText.text == null) return native()
      val (prevText, prev) = now()
      if (prev[2] < 0) return native()
      // No text change: the word is done (upperCase waited for it).
      return if (decided(-1, -1, "", prevText, intArrayOf(prev[0], prev[1], -1, -1), "keyboard")) true else passing { native() }
    }
  }
}
