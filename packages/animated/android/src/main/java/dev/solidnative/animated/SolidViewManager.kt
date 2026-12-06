package dev.solidnative.animated

import com.facebook.react.module.annotations.ReactModule
import com.facebook.react.views.view.ReactViewManager

/**
 * SolidView on Android: a plain View. Its own props (`solidLayoutTransition`, `solidSharedFrom`)
 * are read in C++ by the layout animator (cpp/LayoutAnimator.cpp); here they're ignored.
 */
@ReactModule(name = SolidViewManager.NAME)
public class SolidViewManager : ReactViewManager() {
  override fun getName(): String = NAME

  public companion object {
    public const val NAME: String = "SolidView"
  }
}
