package dev.solidnative.core

import com.facebook.react.ReactPackage
import com.facebook.react.ViewManagerOnDemandReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.uimanager.ViewManager
import com.facebook.react.views.textinput.ReactTextInputManager

/**
 * Autolinked (react-native.config.js). Hands [SolidTextInputs] the React context, which it
 * needs to find a view by tag: a plain [ReactPackage] module hook, since React Native creates
 * modules when the instance starts, before any text input exists.
 *
 * Also provides `AndroidTextInput` ([SolidTextInputManager]), which takes over from RN's only
 * when this package comes before RN's `MainReactPackage` in the host's packages (view managers
 * are looked up in package order): `SolidCorePackage.first(PackageList(this).packages)`
 * (docs/textinput.md). Without it, a TextInput says so in dev.
 */
class SolidCorePackage : ReactPackage, ViewManagerOnDemandReactPackage {
  companion object {
    /** The app's packages with this one first, once (autolinking lists it among the others). */
    @JvmStatic
    fun first(packages: List<ReactPackage>): MutableList<ReactPackage> {
      val out = ArrayList<ReactPackage>(packages.size + 1)
      out.add(packages.firstOrNull { it is SolidCorePackage } ?: SolidCorePackage())
      packages.filterTo(out) { it !is SolidCorePackage }
      return out
    }
  }

  @Deprecated("ReactPackage's own; kept for the eager creation")
  override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> {
    SolidTextInputs.attach(reactContext)
    return emptyList()
  }

  override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> =
      listOf(SolidTextInputManager())

  override fun getViewManagerNames(reactContext: ReactApplicationContext): Collection<String> =
      listOf(ReactTextInputManager.REACT_CLASS)

  override fun createViewManager(reactContext: ReactApplicationContext, viewManagerName: String): ViewManager<*, *>? =
      if (viewManagerName == ReactTextInputManager.REACT_CLASS) SolidTextInputManager() else null
}
