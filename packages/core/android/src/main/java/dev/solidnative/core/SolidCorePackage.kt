package dev.solidnative.core

import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.uimanager.ViewManager

/**
 * Autolinked (react-native.config.js). Its only job is to hand [SolidTextInputs] the React
 * context, which it needs to find a view by tag. A plain [ReactPackage], not a lazy one: React
 * Native creates its modules when the instance starts, so the context is there before any
 * text input exists, without JS asking for a module.
 */
class SolidCorePackage : ReactPackage {
  @Deprecated("ReactPackage's own; kept for the eager creation")
  override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> {
    SolidTextInputs.attach(reactContext)
    return emptyList()
  }

  override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> = emptyList()
}
