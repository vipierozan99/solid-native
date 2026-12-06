package dev.solidnative.animated

import com.facebook.react.ReactPackage
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.uimanager.ViewManager

/** SolidView's view manager. The SolidUI module is C++ (cpp/SolidUIModule.h), autolinked apart. */
public class SolidUIPackage : ReactPackage {
  override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> =
      listOf(SolidViewManager())
}
