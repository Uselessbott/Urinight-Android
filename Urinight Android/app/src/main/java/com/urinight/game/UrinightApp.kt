package com.urinight.game

import android.app.Application

/**
 * Installs the crash reporter as early as possible so even a failure while
 * the Activity is being created leaves a readable log behind.
 */
class UrinightApp : Application() {
    override fun onCreate() {
        super.onCreate()
        CrashReporter.install(this)
        CrashReporter.log("Application.onCreate (debug=${(applicationInfo.flags and android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0})")
    }
}
