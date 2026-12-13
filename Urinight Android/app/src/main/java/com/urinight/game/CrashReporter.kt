package com.urinight.game

import android.content.ContentValues
import android.content.Context
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.util.Log
import java.io.File
import java.io.PrintWriter
import java.io.StringWriter
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import kotlin.system.exitProcess

/**
 * Minimal crash/diagnostic reporter.
 *
 * The wrapper runs on a phone we cannot attach a debugger to, so every fatal
 * error and every WebView console error is appended to a readable file:
 *
 *   Download/Urinight-log.txt     (MediaStore, visible in any file manager)
 *   Android/data/…/files/urinight.log (app-private copy)
 *   logcat tag UrinightCrash
 *
 * This is intentionally dependency-free.
 */
object CrashReporter {

    private const val TAG = "UrinightCrash"
    private const val FILE_NAME = "Urinight-log.txt"
    private const val MAX_BYTES = 256 * 1024

    private var installed = false
    private var appContext: Context? = null

    fun install(context: Context) {
        if (installed) return
        installed = true
        appContext = context.applicationContext

        val previous = Thread.getDefaultUncaughtExceptionHandler()
        Thread.setDefaultUncaughtExceptionHandler { thread, error ->
            try {
                log("FATAL crash on thread '${thread.name}'", error)
            } catch (ignored: Throwable) {
                // Never mask the original crash.
            }
            if (previous != null) {
                previous.uncaughtException(thread, error)
            } else {
                android.os.Process.killProcess(android.os.Process.myPid())
                exitProcess(10)
            }
        }
    }

    /** Records a message and, optionally, a throwable stack trace. */
    fun log(title: String, error: Throwable? = null, extra: String? = null) {
        val stamp = SimpleDateFormat("yyyy-MM-dd HH:mm:ss", Locale.US).format(Date())
        val body = StringBuilder()
        body.append('[').append(stamp).append("] ").append(title).append('\n')
        if (!extra.isNullOrEmpty()) body.append(extra).append('\n')
        if (error != null) {
            val buffer = StringWriter()
            error.printStackTrace(PrintWriter(buffer))
            body.append(buffer.toString()).append('\n')
        }
        val text = body.toString()
        try {
            Log.e(TAG, text)
        } catch (ignored: Throwable) {
        }

        val context = appContext ?: return

        try {
            val dir = context.getExternalFilesDir(null)
            if (dir != null) {
                val file = File(dir, "urinight.log")
                if (file.length() > MAX_BYTES) file.delete()
                file.appendText(text + "\n")
            }
        } catch (ignored: Throwable) {
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            try {
                writeToDownloads(context, text)
            } catch (ignored: Throwable) {
            }
        }
    }

    /** Keeps a single, always-current log in the public Downloads folder. */
    private fun writeToDownloads(context: Context, text: String) {
        val resolver = context.contentResolver
        val collection = MediaStore.Downloads.EXTERNAL_CONTENT_URI
        val where = "${MediaStore.MediaColumns.DISPLAY_NAME}=?"
        val args = arrayOf(FILE_NAME)

        // Read the previous log so a session accumulates instead of
        // overwriting the interesting part with a later, trivial message.
        var previous = ""
        try {
            resolver.query(collection, arrayOf(MediaStore.MediaColumns._ID), where, args, null)
                ?.use { cursor ->
                    if (cursor.moveToFirst()) {
                        val id = cursor.getLong(0)
                        val uri = android.content.ContentUris.withAppendedId(collection, id)
                        previous = resolver.openInputStream(uri)?.bufferedReader()?.use {
                            it.readText()
                        } ?: ""
                    }
                }
        } catch (ignored: Throwable) {
        }

        if (previous.length > MAX_BYTES) {
            previous = previous.takeLast(MAX_BYTES)
        }

        resolver.delete(collection, where, args)

        val values = ContentValues().apply {
            put(MediaStore.MediaColumns.DISPLAY_NAME, FILE_NAME)
            put(MediaStore.MediaColumns.MIME_TYPE, "text/plain")
            put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS)
        }
        val target = resolver.insert(collection, values) ?: return
        resolver.openOutputStream(target)?.use { stream ->
            stream.write((previous + text + "\n").toByteArray())
        }
    }
}
