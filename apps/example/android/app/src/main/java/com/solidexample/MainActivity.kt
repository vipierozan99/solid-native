package com.solidexample

import android.os.Bundle
import android.util.Log
import com.facebook.react.ReactActivity
import com.facebook.react.ReactActivityDelegate
import com.facebook.react.defaults.DefaultNewArchitectureEntryPoint.fabricEnabled
import com.facebook.react.defaults.DefaultReactActivityDelegate
import com.swmansion.rnscreens.fragment.restoration.RNScreensFragmentFactory

class MainActivity : ReactActivity() {

  /**
   * Returns the name of the main component registered from JavaScript. This is used to schedule
   * rendering of the component.
   */
  override fun getMainComponentName(): String = "SolidExample"

  override fun onCreate(savedInstanceState: Bundle?) {
    // react-native-screens (the native stack demo): its fragments can't be restored from saved
    // state, since JS rebuilds the stack; its factory recreates them empty instead of crashing.
    supportFragmentManager.fragmentFactory = RNScreensFragmentFactory()
    super.onCreate(savedInstanceState)
    // Same-frame check (src/SameFrame.tsx): watch what each drawn frame shows.
    if (intent.getStringExtra("screen") == "frame") FrameSampler(this).install()
    if (intent.getStringExtra("screen") == "textinput") TextSampler(this).install()
    // Text input checks: a keyboard's composing word, played through an InputConnection.
    if (BuildConfig.DEBUG) ImeDriver(this).install()
  }

  /**
   * Returns the instance of the [ReactActivityDelegate]. We use [DefaultReactActivityDelegate]
   * which allows you to enable New Architecture with a single boolean flags [fabricEnabled]
   */
  override fun createReactActivityDelegate(): ReactActivityDelegate =
      object : DefaultReactActivityDelegate(this, mainComponentName, fabricEnabled) {
        /**
         * The app's initial props: the launch intent's string extras (e.g.
         * `adb shell am start … --es screen bench`), plus `logCommits` when [MountLogger] is on,
         * so one switch logs both the JS and the native side.
         */
        override fun getLaunchOptions(): Bundle =
            Bundle().apply {
              intent.extras?.let { extras ->
                for (key in extras.keySet()) extras.getString(key)?.let { putString(key, it) }
              }
              if (Log.isLoggable(MountLogger.TAG, Log.DEBUG)) putBoolean("logCommits", true)
            }
      }
}
