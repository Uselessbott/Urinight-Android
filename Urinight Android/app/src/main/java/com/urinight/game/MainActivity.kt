package com.urinight.game

import android.annotation.SuppressLint
import android.app.Activity
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import android.util.Log
import android.view.View
import android.view.ViewGroup
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.view.WindowManager
import android.webkit.ConsoleMessage
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.ScrollView
import android.widget.TextView

/**
 * Urinight Android wrapper.
 *
 * The game is a self-contained landscape HTML5 app in the repository's
 * `game/` folder, packaged verbatim as an asset. A single hardware-accelerated
 * WebView gives us the canvas renderer, WebAudio, localStorage and touch input
 * without re-implementing any gameplay in Kotlin.
 *
 * Robustness notes (v2.0.1):
 *  - every startup step is guarded, so a WebView/OEM failure shows a readable
 *    error screen instead of a silent process death;
 *  - a crashed renderer (WebView runs in a separate process on modern Android)
 *    is recovered instead of taking the whole app down;
 *  - JS errors are painted as a banner on top of the game and appended to
 *    Download/Urinight-log.txt, so problems are visible without a PC.
 */
class MainActivity : Activity() {

    private var webView: WebView? = null
    private var pageReady = false

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        CrashReporter.log("MainActivity.onCreate")
        try {
            configureWindow()
            setupWebView()
        } catch (error: Throwable) {
            showFatalScreen("Urinight could not start the WebView", error)
        }
    }

    private fun configureWindow() {
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            window.attributes = window.attributes.apply {
                layoutInDisplayCutoutMode =
                    WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
            }
        }
        // NOTE: immersive mode is applied *after* setContentView. Asking for
        // window.insetsController before the decor view exists throws a
        // NullPointerException inside PhoneWindow on several OEM builds.
    }

    private fun setupWebView() {
        val view = WebView(this).apply {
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
                    CrashReporter.log("Game page loaded: ${url ?: "unknown"}")
                    // Marks the DOM so CSS could add native-only tweaks later.
                    view?.evaluateJavascript(
                        "document.documentElement.classList.add('android-webview');",
                        null
                    )
                    view?.let { installJsDiagnostics(it) }
                }

                override fun onReceivedError(
                    view: WebView?,
                    request: WebResourceRequest?,
                    error: WebResourceError?
                ) {
                    // Only a main-frame failure is fatal; missing optional
                    // images/audio should not replace a playable game.
                    if (request?.isForMainFrame == true) {
                        val detail = error?.description?.toString() ?: "unknown error"
                        CrashReporter.log("Main frame failed to load: $detail")
                        showAssetError(detail)
                    }
                }

                // WebView renders in a separate process. Without this override
                // any renderer crash kills the hosting app, which is the most
                // common reason a WebView app "opens and immediately closes".
                override fun onRenderProcessGone(
                    view: WebView?,
                    detail: RenderProcessGoneDetail?
                ): Boolean {
                    CrashReporter.log(
                        "WebView renderer process gone (crashed=${detail?.didCrash()})"
                    )
                    pageReady = false
                    try {
                        (view?.parent as? ViewGroup)?.removeView(view)
                        view?.destroy()
                    } catch (ignored: Throwable) {
                    }
                    webView = null
                    try {
                        setupWebView()
                    } catch (error: Throwable) {
                        showFatalScreen("Urinight could not restart the renderer", error)
                    }
                    return true
                }
            }

            webChromeClient = object : WebChromeClient() {
                override fun onConsoleMessage(message: ConsoleMessage): Boolean {
                    val line = "${message.message()} @ ${message.sourceId()}:${message.lineNumber()}"
                    Log.d("UrinightWeb", line)
                    if (message.messageLevel() == ConsoleMessage.MessageLevel.ERROR) {
                        CrashReporter.log("WebView console error", null, line)
                    }
                    return true
                }
            }

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.KITKAT) {
                WebView.setWebContentsDebuggingEnabled(true)
            }

            loadUrl(ASSET_URL)
        }

        webView = view
        setContentView(view)
        // The decor view now exists, so insets controller access is safe.
        enterImmersiveMode()
    }

    /**
     * Paints uncaught JS errors as a banner and mirrors them into the log.
     * A broken script otherwise looks like an unexplained blank screen.
     */
    private fun installJsDiagnostics(view: WebView) {
        val script = """
            (function () {
              if (window.__urinightDiag) return;
              window.__urinightDiag = true;
              function show(text) {
                try {
                  var el = document.getElementById('__urinight_diag');
                  if (!el) {
                    el = document.createElement('div');
                    el.id = '__urinight_diag';
                    el.style.cssText = 'position:fixed;left:0;right:0;top:0;z-index:2147483647;'
                      + 'background:#8b1e1e;color:#fff;font:12px/1.45 monospace;padding:8px 12px;'
                      + 'white-space:pre-wrap;max-height:45%;overflow:auto;';
                    (document.body || document.documentElement).appendChild(el);
                  }
                  el.textContent += text + '\n';
                } catch (e) {}
              }
              window.addEventListener('error', function (event) {
                show('JS error: ' + (event.message || 'unknown')
                  + (event.filename ? ' @ ' + event.filename + ':' + event.lineno : ''));
              });
              window.addEventListener('unhandledrejection', function (event) {
                var reason = event.reason;
                show('Promise rejection: ' + (reason && reason.message ? reason.message : reason));
              });
            })();
        """.trimIndent()
        view.evaluateJavascript(script, null)
    }

    /**
     * Immersive sticky fullscreen. Uses the modern insets controller when it
     * is available and silently falls back to the legacy flags otherwise -
     * some OEM builds throw from getInsetsController() even after the decor
     * view exists, so this must never be allowed to crash the activity.
     */
    private fun enterImmersiveMode() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            try {
                window.setDecorFitsSystemWindows(false)
                val controller = window.insetsController
                if (controller != null) {
                    controller.hide(WindowInsets.Type.systemBars())
                    controller.systemBarsBehavior =
                        WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                    return
                }
            } catch (ignored: Throwable) {
                // Fall through to the legacy flags below.
            }
        }
        applyLegacyImmersiveFlags()
    }

    @Suppress("DEPRECATION")
    private fun applyLegacyImmersiveFlags() {
        try {
            window.decorView.systemUiVisibility = (
                View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                    or View.SYSTEM_UI_FLAG_FULLSCREEN
                    or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                    or View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                    or View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                    or View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                )
        } catch (ignored: Throwable) {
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
     */
    @Suppress("DEPRECATION")
    override fun onBackPressed() {
        val view = webView
        if (!pageReady || view == null) {
            super.onBackPressed()
            return
        }
        view.evaluateJavascript(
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
        val view = webView
        if (pageReady && view != null) {
            view.evaluateJavascript(
                "(function(){try{if(window.UrinightApp){window.UrinightApp.pauseForApp();}}catch(e){}})();",
                null
            )
        }
        view?.onPause()
    }

    override fun onResume() {
        super.onResume()
        enterImmersiveMode()
        webView?.onResume()
    }

    override fun onDestroy() {
        val view = webView
        if (view != null) {
            try {
                view.loadUrl("about:blank")
                view.destroy()
            } catch (ignored: Throwable) {
            }
        }
        webView = null
        super.onDestroy()
    }

    /** Last-resort screen when even WebView creation fails. */
    private fun showFatalScreen(title: String, error: Throwable?) {
        CrashReporter.log(title, error)
        val message = buildString {
            append(title).append("\n\n")
            if (error != null) append(Log.getStackTraceString(error)).append("\n\n")
            append("A full log was written to Download/Urinight-log.txt.")
        }
        try {
            val text = TextView(this).apply {
                this.text = message
                setTextColor(Color.parseColor("#DFE9F5"))
                textSize = 12f
                setPadding(48, 48, 48, 48)
            }
            val scroll = ScrollView(this).apply {
                setBackgroundColor(Color.parseColor("#070D17"))
                addView(text)
            }
            setContentView(scroll)
        } catch (ignored: Throwable) {
            CrashReporter.log("Could not display fatal screen", ignored)
        }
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
        webView?.loadDataWithBaseURL(null, html, "text/html", "utf-8", null)
    }

    companion object {
        private const val ASSET_URL = "file:///android_asset/index.html"
    }
}
