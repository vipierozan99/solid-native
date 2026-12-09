package com.hellosolid

import android.app.Application
import com.facebook.react.PackageList
import com.facebook.react.ReactApplication
import com.facebook.react.ReactHost
import com.facebook.react.ReactNativeApplicationEntryPoint.loadReactNative
import com.facebook.react.defaults.DefaultReactHost.getDefaultReactHost
import com.facebook.react.internal.featureflags.ReactNativeFeatureFlags
import com.facebook.react.internal.featureflags.ReactNativeFeatureFlagsOverrides_RNOSS_Stable_Android
import com.facebook.react.internal.featureflags.ReactNativeFeatureFlagsProvider
import dev.solidnative.core.SolidCorePackage

class MainApplication : Application(), ReactApplication {

  override val reactHost: ReactHost by lazy {
    getDefaultReactHost(
      context = applicationContext,
      // Solid Native's core first: its `AndroidTextInput` takes over from RN's (view managers
      // are looked up in package order), so it decides the text input's edits.
      packageList = SolidCorePackage.first(PackageList(this).packages),
    )
  }

  override fun onCreate() {
    super.onCreate()
    loadReactNative(this)
    // Solid Native's UI-thread layer (@vipierozan99/solid-native-core) applies UI-thread values
    // through RN's C++ AnimationBackend, which the stable release leaves off. Set before the React host starts.
    ReactNativeFeatureFlags.dangerouslyForceOverride(
      object : ReactNativeFeatureFlagsProvider by ReactNativeFeatureFlagsOverrides_RNOSS_Stable_Android() {
        override fun useSharedAnimatedBackend(): Boolean = true
        override fun cxxNativeAnimatedEnabled(): Boolean = true
      },
    )
  }
}
