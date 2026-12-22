package com.strabospot2

import android.app.Application
import android.content.res.Configuration
import android.util.Log
import com.facebook.react.PackageList
import com.facebook.react.ReactApplication
import com.facebook.react.ReactHost
import com.facebook.react.ReactNativeApplicationEntryPoint.loadReactNative
import expo.modules.ApplicationLifecycleDispatcher
import expo.modules.ExpoReactHostFactory
import io.sentry.react.RNSentrySDK

class MainApplication : Application(), ReactApplication {

  override val reactHost: ReactHost by lazy {
    // Expo's host lets expo-updates choose which JS bundle to launch
    ExpoReactHostFactory.getDefaultReactHost(
      context = applicationContext,
      packageList =
        PackageList(this).packages.apply {
          // Packages that cannot be autolinked yet can be added manually here, for example:
          // add(MyReactNativePackage())
          add(MyAppPackage())
        },
    )
  }

  override fun onCreate() {
    super.onCreate()
    startSentry()
    loadReactNative(this)
    ApplicationLifecycleDispatcher.onApplicationCreate(this)
  }

  override fun onConfigurationChanged(newConfig: Configuration) {
    super.onConfigurationChanged(newConfig)
    ApplicationLifecycleDispatcher.onConfigurationChanged(this, newConfig)
  }

  /**
   * Starts Sentry before React Native, from sentry.options.json, so a crash while the app launches is reported.
   * Release and dist match what App.js reports (RELEASE_NAME and the build number), so these events land in the
   * same release as JS errors. Without the options file (no env.json when it was built) Sentry rejects the missing
   * DSN; App.js then starts it from JS as before, so that must not stop the app from opening.
   */
  private fun startSentry() {
    try {
      RNSentrySDK.init(this) { options ->
        options.release = "org.strabospot2-${BuildConfig.VERSION_NAME}"
        options.dist = BuildConfig.VERSION_CODE.toString()
        options.environment = if (BuildConfig.DEBUG) "development" else "production"
      }
    } catch (e: Exception) {
      Log.w("MainApplication", "Sentry didn't start natively, so it starts from JS", e)
    }
  }
}
