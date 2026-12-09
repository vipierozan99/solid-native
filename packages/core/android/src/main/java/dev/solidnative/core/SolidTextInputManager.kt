package dev.solidnative.core

import android.text.InputType
import android.view.ViewGroup
import com.facebook.react.uimanager.ThemedReactContext
import com.facebook.react.views.textinput.ReactEditText
import com.facebook.react.views.textinput.ReactTextInputManager

/**
 * RN's `AndroidTextInput` manager, making [SolidEditText]s. Same name, so RN's C++ component,
 * measurement and state are RN's; it's used when core's package comes before RN's
 * `MainReactPackage` in the host's packages (view managers are looked up in order).
 */
class SolidTextInputManager : ReactTextInputManager() {
  /** RN's own setup (RN 0.88.1's `createViewInstance`), on a [SolidEditText]. */
  override fun createViewInstance(context: ThemedReactContext): ReactEditText {
    val editText = SolidEditText(context)
    editText.inputType = editText.inputType and InputType.TYPE_TEXT_FLAG_MULTI_LINE.inv()
    editText.returnKeyType = "done"
    editText.layoutParams = ViewGroup.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT)
    return editText
  }
}
