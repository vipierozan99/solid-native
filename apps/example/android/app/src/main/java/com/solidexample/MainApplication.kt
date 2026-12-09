package com.solidexample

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
      // are looked up in package order), so it owns the text input's edits.
      packageList = listOf(SolidCorePackage()) + PackageList(this).packages.filterNot { it is SolidCorePackage },
    )
  }

  override fun onCreate() {
    super.onCreate()
    loadReactNative(this)
    // RN's C++ AnimationBackend (UI-thread prop updates), off in the stable release; the M3
    // spike (SolidUISpike.cpp) needs it. Android only applies its non-layout updates with
    // cxxNativeAnimatedEnabled too (FabricUIManagerBinding::
    // schedulerShouldSynchronouslyUpdateViewOnUIThread). Set before the React host starts.
    ReactNativeFeatureFlags.dangerouslyForceOverride(
      object : ReactNativeFeatureFlagsProvider by ReactNativeFeatureFlagsOverrides_RNOSS_Stable_Android() {
        override fun useSharedAnimatedBackend(): Boolean = true
        override fun cxxNativeAnimatedEnabled(): Boolean = true
      },
    )
    MountLogger.install(reactHost)
  }
}
