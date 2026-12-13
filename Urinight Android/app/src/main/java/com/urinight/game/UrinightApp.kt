package com.urinight.game

import android.app.Application
import android.content.pm.ApplicationInfo

/**
 * Installs the crash reporter as early as possible so even a failure while
 * the Activity is being created leaves a readable log behind.
 */
class UrinightApp : Application() {
    override fun onCreate() {
        super.onCreate()
        CrashReporter.install(this)
        val debuggable = (applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE) != 0
        val version = try {
            @Suppress("DEPRECATION")
            packageManager.getPackageInfo(packageName, 0).versionName ?: "?"
        } catch (ignored: Throwable) {
            "?"
        }
        CrashReporter.log("Application.onCreate version=$version (debug=$debuggable)")
    }
}
