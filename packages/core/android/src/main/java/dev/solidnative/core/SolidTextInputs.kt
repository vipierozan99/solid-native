package dev.solidnative.core

import android.os.Handler
import android.os.Looper
import android.text.SpanWatcher
import android.text.Spannable
import android.text.Editable
import android.text.Spanned
import android.text.TextWatcher
import android.view.inputmethod.BaseInputConnection
import android.view.inputmethod.InputMethodManager
import android.content.Context
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.JavaOnlyArray
import com.facebook.react.bridge.ReactContext
import com.facebook.react.uimanager.UIManagerHelper
import com.facebook.react.uimanager.common.UIManagerType
import com.facebook.react.uimanager.events.Event
import com.facebook.react.views.textinput.ReactEditText
import com.facebook.react.views.textinput.ReactTextInputManager
import java.lang.ref.WeakReference

/**
 * A text input's text, from the UI runtime (docs/textinput.md, "Proposed: control on the UI
 * thread"). Called through JNI by @vipierozan99/solid-native-animated's C++ module
 * (cpp/SolidUIModule.cpp, `TextInputs`), always on the main thread: the thread that owns the
 * text, where keystrokes are ordered.
 *
 * - [write] sets text and selection with RN's own `setTextAndSelection` command, applied now
 *   instead of at the next mount, so the result is known: refused if the user typed since
 *   `eventCount` (RN's guard). During a keystroke (`deferred`) it waits for the keystroke's
 *   task to end: the keyboard sets the cursor after the change listeners run, and would undo
 *   a write made inside them. Its text, though, is set inside the change, from our
 *   `afterTextChanged` (see [Changes]); only the selection waits.
 * - [composing] is the keyboard's word in progress, from the text's composing spans. Reading it
 *   also starts watching the spans: when the keyboard ends a word without changing the text
 *   (`finishComposingText`: a tap elsewhere, the keyboard closing), no change event says so,
 *   so the input gets a `topComposingEnd` event, and a controller that waited for the word
 *   (`upperCase`) runs.
 * - A write that changes the text while a word is composing ends the composition first, and
 *   restarts the keyboard's input: RN's write replaces the whole text and drops the spans, and
 *   a keyboard that still thinks it's composing writes its word back over the result.
 */
object SolidTextInputs {
  private var context: WeakReference<ReactContext>? = null
  private val manager by lazy { ReactTextInputManager() }
  private val main by lazy { Handler(Looper.getMainLooper()) }

  /** Tags with a write posted or running: their selection events are the write's, not the user's. */
  private val busy = HashMap<Int, Int>()

  fun attach(reactContext: ReactContext) {
    context = WeakReference(reactContext)
  }

  private fun view(tag: Int): ReactEditText? {
    val reactContext = context?.get() ?: return null
    return try {
      UIManagerHelper.getUIManager(reactContext, UIManagerType.FABRIC)?.resolveView(tag) as? ReactEditText
    } catch (_: Exception) {
      null
    }
  }

  /** `[start, end]` of the composing word, or null (none, or no such input). */
  @JvmStatic
  fun composing(tag: Int): IntArray? {
    val view = view(tag) ?: return null
    val text = view.text ?: return null
    watch(view, text)
    val start = BaseInputConnection.getComposingSpanStart(text)
    val end = BaseInputConnection.getComposingSpanEnd(text)
    if (start < 0 || end < 0 || start == end) return null
    return intArrayOf(minOf(start, end), maxOf(start, end))
  }

  /** Tags whose composing word our own write is ending: no `topComposingEnd` for those. */
  private val ending = HashSet<Int>()

  /** The inputs with a [Changes] listener. */
  private val listened = java.util.WeakHashMap<ReactEditText, Changes>()

  /**
   * Watches `text`'s composing spans (once per Editable: clearing the text, or a `setText`,
   * makes a new one), and the view's changes (once per view: its listeners carry over to a new
   * Editable). The UI side reads the composing range on focus (`onFocusUI`) and on each change,
   * so both are there before the first keystroke.
   */
  private fun watch(view: ReactEditText, text: Spannable) {
    if (view !in listened) {
      val changes = Changes(view.id)
      listened[view] = changes
      // RN keeps its listeners in a CopyOnWriteArrayList: safe to add during a change.
      view.addTextChangedListener(changes)
    }
    if (text.getSpans(0, text.length, ComposingWatcher::class.java).isNotEmpty()) return
    val composing = BaseInputConnection.getComposingSpanStart(text) >= 0
    text.setSpan(ComposingWatcher(view.id, composing), 0, text.length, Spanned.SPAN_INCLUSIVE_INCLUSIVE)
  }

  /** Tags with a text change running (between `beforeTextChanged` and `afterTextChanged`). */
  private val changing = HashMap<Int, Int>()

  /** A controller's text, waiting for the end of the change it corrects. */
  private class Correction(val eventCount: Int, val text: String, val start: Int, val end: Int)

  private val corrections = HashMap<Int, Correction>()

  /**
   * A text change on the view, start to end (its listeners carry over to a new Editable).
   *
   * While it runs, the input is [busy]: the selection events inside it aren't the user's. A
   * `setText` (an autofill, an accessibility service) makes a new Editable whose cursor is at 0
   * before the change event comes; taken as a cursor move, a controller refusing the text
   * would put the cursor there.
   *
   * At its end, sets a controller's text, inside the change it corrects (the
   * controller runs in RN's `onTextChanged`). Android's undo history merges an edit made inside
   * a text watcher into the change (Editor's UndoInputFilter, for formatters), so an undo takes
   * back the keystroke and its correction together, and gives the text as it was before them,
   * which the controller has already decided. Set after the change instead, the correction
   * would be an edit of its own: an undo would bring back what the controller rewrote, the
   * controller would rewrite it again, and undo would never get past it.
   */
  private class Changes(private val tag: Int) : TextWatcher {
    override fun beforeTextChanged(s: CharSequence, start: Int, count: Int, after: Int) {
      changing[tag] = (changing[tag] ?: 0) + 1
    }

    override fun onTextChanged(s: CharSequence, start: Int, before: Int, count: Int) = Unit

    override fun afterTextChanged(s: Editable) {
      // Added during a change, the listener sees its end and not its start.
      val left = (changing[tag] ?: 1) - 1
      if (left <= 0) changing.remove(tag) else changing[tag] = left
      val correction = corrections.remove(tag) ?: return
      val view = view(tag) ?: return
      if (view.text !== s || !view.canUpdateWithEventCount(correction.eventCount)) return
      manager.receiveCommand(view, "setTextAndSelection", JavaOnlyArray.of(correction.eventCount, correction.text, correction.start, correction.end))
    }
  }

  private class ComposingWatcher(private val tag: Int, private var was: Boolean) : SpanWatcher {
    private fun check(text: Spannable) {
      val now = BaseInputConnection.getComposingSpanStart(text) >= 0
      if (was && !now && tag !in ending) {
        // After the keyboard's edit (a batch may end the word and start another): if no
        // word is composing then, it ended. A word committed with new text was already a
        // change; the controller has nothing left to do then.
        main.post { if (composing(tag) == null) dispatchComposingEnd(tag) }
      }
      was = now
    }

    override fun onSpanAdded(text: Spannable, what: Any, start: Int, end: Int) = check(text)

    override fun onSpanRemoved(text: Spannable, what: Any, start: Int, end: Int) = check(text)

    override fun onSpanChanged(text: Spannable, what: Any, ostart: Int, oend: Int, nstart: Int, nend: Int) = check(text)
  }

  private class ComposingEndEvent(surfaceId: Int, tag: Int) : Event<ComposingEndEvent>(surfaceId, tag) {
    override fun getEventName(): String = "topComposingEnd"

    override fun canCoalesce(): Boolean = false

    override fun getEventData() = Arguments.createMap().apply { putInt("target", viewTag) }
  }

  private fun dispatchComposingEnd(tag: Int) {
    val reactContext = context?.get() ?: return
    val view = view(tag) ?: return
    UIManagerHelper.getEventDispatcherForReactTag(reactContext, tag)
        ?.dispatchEvent(ComposingEndEvent(UIManagerHelper.getSurfaceId(view), tag))
  }

  /** A controller's decision on an edit: the text and selection to apply. */
  class Decision(val text: String, val start: Int, val end: Int)

  private var decider = true

  /** Registered by @vipierozan99/solid-native-animated's C++ module (cpp/SolidUIModule.cpp). */
  @JvmStatic
  private external fun decideNative(
      tag: Int,
      prevText: String,
      prev: IntArray,
      nextText: String,
      next: IntArray,
      edit: IntArray,
      editText: String,
      source: String,
      out: IntArray,
  ): String?

  /**
   * Runs input `tag`'s controller on an edit before it's applied (docs/textinput.md, "Proposed:
   * owning the edit"), on the UI runtime, synchronously: this is the main thread, where it runs.
   * `prev` and `next` are `[selectionStart, selectionEnd, composingStart, composingEnd]` (-1:
   * none); `edit` is `[start, end]` of `prevText` replaced by `editText` ([-1, -1]: no text
   * change). Null: apply the edit as is (or no UI runtime, or no controller).
   */
  fun decide(tag: Int, prevText: String, prev: IntArray, nextText: String, next: IntArray, edit: IntArray, editText: String, source: String): Decision? {
    if (!decider) return null
    val out = IntArray(2)
    return try {
      decideNative(tag, prevText, prev, nextText, next, edit, editText, source, out)?.let { Decision(it, out[0], out[1]) }
    } catch (_: UnsatisfiedLinkError) {
      // No UI runtime in this app (or not yet): the controller runs as today.
      null
    }
  }

  /** Whether a write to `tag` is posted or running, or a change to its text is running. */
  @JvmStatic
  fun busy(tag: Int): Boolean = busy.containsKey(tag) || changing.containsKey(tag)

  /**
   * Sets the text (null: keeps it) and selection. 1: applied (or posted, when `deferred`);
   * 0: refused, the user typed since `eventCount`; -1: no such input mounted.
   */
  @JvmStatic
  fun write(tag: Int, eventCount: Int, text: String?, start: Int, end: Int, endComposing: Boolean, deferred: Boolean): Int {
    if (view(tag) == null) return -1
    busy[tag] = (busy[tag] ?: 0) + 1
    if (!deferred) {
      try {
        return apply(tag, eventCount, text, start, end, endComposing)
      } finally {
        release(tag)
      }
    }
    // A correction of the text, with no word to end and some text left (RN replaces the
    // Editable for an empty one): its text inside the change, if a change is running.
    val inside = text?.isNotEmpty() == true && !endComposing
    if (inside) corrections[tag] = Correction(eventCount, text!!, start, end)
    main.postAtFrontOfQueue {
      try {
        // The text went in inside the change: now the selection, which the keyboard set
        // after the change, from where its edit was.
        val textNow = if (inside && corrections.remove(tag) == null) null else text
        apply(tag, eventCount, textNow, start, end, endComposing)
      } finally {
        release(tag)
      }
    }
    return 1
  }

  private fun release(tag: Int) {
    val left = (busy[tag] ?: 1) - 1
    if (left <= 0) busy.remove(tag) else busy[tag] = left
  }

  private fun apply(tag: Int, eventCount: Int, text: String?, start: Int, end: Int, endComposing: Boolean): Int {
    val view = view(tag) ?: return -1
    if (!view.canUpdateWithEventCount(eventCount)) return 0
    val editable = view.text
    val ending = endComposing && editable != null && BaseInputConnection.getComposingSpanStart(editable) >= 0
    // The controller has decided this word's text already: not a word the keyboard ended.
    if (ending) this.ending.add(tag)
    try {
      if (ending) BaseInputConnection.removeComposingSpans(editable!!)
      manager.receiveCommand(view, "setTextAndSelection", JavaOnlyArray.of(eventCount, text, start, end))
      if (ending) {
        val keyboard = view.context.getSystemService(Context.INPUT_METHOD_SERVICE) as? InputMethodManager
        keyboard?.restartInput(view)
      }
    } finally {
      this.ending.remove(tag)
    }
    return 1
  }
}
