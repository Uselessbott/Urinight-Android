package com.urinight.game

import android.annotation.SuppressLint
import android.app.Activity
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import android.util.Log
import android.view.View
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.view.WindowManager
import android.webkit.ConsoleMessage
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient

/**
 * Urinight Android wrapper.
 *
 * The game is a self-contained landscape HTML5 app in the repository's
 * `game/` folder, packaged verbatim as an asset. A single hardware-accelerated
 * WebView gives us the canvas renderer, WebAudio, localStorage and touch input
 * without re-implementing any gameplay in Kotlin.
 *
 * Landscape is enforced twice:
 *   1. AndroidManifest sets android:screenOrientation="sensorLandscape".
 *   2. The game stage keeps a fixed 16:9 design and scales to fit, so even
 *      unusual aspect ratios / cutouts remain playable.
 */
class MainActivity : Activity() {

    private lateinit var webView: WebView
    private var pageReady = false

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            window.attributes = window.attributes.apply {
                layoutInDisplayCutoutMode =
                    WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
            }
        }
        enterImmersiveMode()

        webView = WebView(this).apply {
            setBackgroundColor(Color.parseColor("#070D17"))
            isVerticalScrollBarEnabled = false
            isHorizontalScrollBarEnabled = false
            overScrollMode = View.OVER_SCROLL_NEVER

            settings.apply {
                javaScriptEnabled = true
                domStorageEnabled = true
                databaseEnabled = true

                // Assets are loaded from file:///android_asset/, so local file
                // access is required. The game performs no network requests.
                allowFileAccess = true
                allowContentAccess = true
                allowFileAccessFromFileURLs = true
                allowUniversalAccessFromFileURLs = true

                // Ambient loops + one-shots start after a touch; keeping this
                // false lets WebAudio resume reliably inside the WebView.
                mediaPlaybackRequiresUserGesture = false

                cacheMode = WebSettings.LOAD_DEFAULT
                useWideViewPort = true
                loadWithOverviewMode = true
                builtInZoomControls = false
                displayZoomControls = false
                setSupportZoom(false)
                textZoom = 100
            }

            webViewClient = object : WebViewClient() {
                override fun onPageFinished(view: WebView?, url: String?) {
                    pageReady = true
                    // Marks the DOM so CSS could add native-only tweaks later.
                    view?.evaluateJavascript(
                        "document.documentElement.classList.add('android-webview');",
                        null
                    )
                }

                override fun onReceivedError(
                    view: WebView?,
                    request: WebResourceRequest?,
                    error: WebResourceError?
                ) {
                    // Only a main-frame failure is fatal; missing optional
                    // images/audio should not replace a playable game.
                    if (request?.isForMainFrame == true) {
                        showAssetError(error?.description?.toString() ?: "unknown error")
                    }
                }
            }

            webChromeClient = object : WebChromeClient() {
                override fun onConsoleMessage(message: ConsoleMessage): Boolean {
                    Log.d(
                        "UrinightWeb",
                        "${message.message()} @ ${message.sourceId()}:${message.lineNumber()}"
                    )
                    return true
                }
            }

            loadUrl(ASSET_URL)
        }

        setContentView(webView)
    }

    /** Immersive sticky fullscreen; the stage draws its own UI safe areas. */
    private fun enterImmersiveMode() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            window.setDecorFitsSystemWindows(false)
            window.insetsController?.let { controller ->
                controller.hide(WindowInsets.Type.systemBars())
                controller.systemBarsBehavior =
                    WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            }
        } else {
            @Suppress("DEPRECATION")
            window.decorView.systemUiVisibility = (
                View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                    or View.SYSTEM_UI_FLAG_FULLSCREEN
                    or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                    or View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                    or View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                    or View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                )
        }
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) enterImmersiveMode()
    }

    /**
     * Hardware back is routed through the game first:
     *   playing / failed / won -> level select
     *   level select            -> main menu
     *   anything else           -> finish the activity
     *
     * The JS helper returns a boolean: true when the game handled navigation.
     */
    @Suppress("DEPRECATION")
    override fun onBackPressed() {
        if (!pageReady) {
            super.onBackPressed()
            return
        }
        webView.evaluateJavascript(
            "(function(){try{return (window.AndroidBack && window.AndroidBack()) ? 'true' : 'false';}" +
                "catch(e){return 'false';}})()"
        ) { result ->
            if (result?.contains("true") != true) {
                finish()
            }
        }
    }

    override fun onPause() {
        super.onPause()
        if (pageReady) {
            // Pause the active run immediately and show the in-game pause
            // modal. (document.hidden stays false inside a WebView, so
            // visibilitychange alone is not enough here.)
            webView.evaluateJavascript(
                "(function(){try{if(window.UrinightApp){window.UrinightApp.pauseForApp();}}catch(e){}})();",
                null
            )
        }
        webView.onPause()
    }

    override fun onResume() {
        super.onResume()
        enterImmersiveMode()
        webView.onResume()
    }

    override fun onDestroy() {
        if (::webView.isInitialized) {
            webView.loadUrl("about:blank")
            webView.destroy()
        }
        super.onDestroy()
    }

    /** Shown only if index.html itself could not be packaged/loaded. */
    private fun showAssetError(detail: String) {
        val html = """
            <!doctype html><html><head><meta name="viewport" content="width=device-width">
            <style>
              html,body{height:100%;margin:0;background:#070d17;color:#dfe9f5;
                font-family:sans-serif;display:flex;align-items:center;justify-content:center}
              .box{max-width:640px;padding:32px;text-align:center}
              h1{font-size:22px;font-weight:500;margin:0 0 10px}
              p{color:#8fa3b8;line-height:1.5;margin:0}
              code{color:#6ff0bf}
            </style></head><body><div class="box">
              <h1>Urinight assets are missing</h1>
              <p>The APK did not include <code>game/index.html</code>. Rebuild with
              <code>./build_android.sh</code> from the repository root.</p>
              <p style="margin-top:12px;font-size:12px;opacity:.6">$detail</p>
            </div></body></html>
        """.trimIndent()
        webView.loadDataWithBaseURL(null, html, "text/html", "utf-8", null)
    }

    companion object {
        private const val ASSET_URL = "file:///android_asset/index.html"
    }
}
