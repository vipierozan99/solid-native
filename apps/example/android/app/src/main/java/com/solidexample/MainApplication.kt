package com.solidexample

import android.app.Application
import com.facebook.react.PackageList
import com.facebook.react.ReactApplication
import com.facebook.react.ReactHost
import com.facebook.react.ReactNativeApplicationEntryPoint.loadReactNative
import com.facebook.react.defaults.DefaultReactHost.getDefaultReactHost
import dev.solidnative.core.SolidCorePackage

class MainApplication : Application(), ReactApplication {

  override val reactHost: ReactHost by lazy {
    getDefaultReactHost(
      context = applicationContext,
      // Solid Native's core first: its `AndroidTextInput` takes over from RN's (view managers
      // are looked up in package order), so it owns the text input's edits.
      packageList = SolidCorePackage.first(PackageList(this).packages),
    )
  }

  override fun onCreate() {
    super.onCreate()
    loadReactNative(this)
    MountLogger.install(reactHost)
  }
}
