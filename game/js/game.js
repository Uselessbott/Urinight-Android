/*
 * Urinight bootstrap.
 *
 * Load order in index.html is: levels-data -> physics -> audio -> storage ->
 * render -> ui -> game (this file) -> main (UrinightGame). We defer creation
 * until the window "load" event so every dependency (and every image) is
 * ready, independent of script ordering.
 */
(function (root) {
  "use strict";

  // Small polyfills for older Android WebViews (minSdk 24). The UI relies on
  // padStart for level numbers; everything else targets Chrome 41+ APIs.
  if (!String.prototype.padStart) {
    String.prototype.padStart = function (targetLength, padString) {
      var str = String(this);
      var pad = padString === undefined ? " " : String(padString);
      if (str.length >= targetLength || !pad.length) return str;
      var fill = "";
      while (fill.length < targetLength - str.length) fill += pad;
      return fill.slice(0, targetLength - str.length) + str;
    };
  }

  function boot() {
    var stage = document.getElementById("stage");
    var canvas = document.getElementById("arena");
    var loading = document.getElementById("loading");

    var levels = root.URINIGHT_LEVELS;
    if (!levels || !levels.length) {
      if (loading) {
        loading.innerHTML = "<div>Level data could not be loaded.</div>" +
          "<div style=\"font-size:12px;opacity:.6\">Re-run tools/generate_levels.js</div>";
      }
      return;
    }

    // Fit the full 1280x720 arena with ZERO cropping. `min` guarantees the
    // whole HUD/character/toilet is visible on any landscape aspect ratio.
    // The page background fills any side/top gutters on ultra-wide/tall screens.
    function fit() {
      var w = root.innerWidth || document.documentElement.clientWidth || 1280;
      var h = root.innerHeight || document.documentElement.clientHeight || 720;
      var scale = Math.min(w / 1280, h / 720);
      stage.style.transform = "translate(-50%, -50%) scale(" + scale + ")";
      stage.style.width = "1280px";
      stage.style.height = "720px";
      stage.style.left = "50%";
      stage.style.top = "50%";
      stage.style.position = "absolute";
    }
    fit();
    root.addEventListener("resize", fit);
    root.addEventListener("orientationchange", fit);

    var audio = new root.UrinightAudio();
    var store = new root.UrinightStore();
    audio.setMuted(!!store.data.muted);
    audio.unlock = (function (original) {
      return function () {
        original.call(audio);
        // Ambient starts on the first gesture and is safe to re-call.
        if (game && game.state === "menu") audio.startAmbient("city");
      };
    })(audio.unlock);

    var renderer = new root.UrinightRender(canvas);
    var game = new root.UrinightGame({
      renderer: renderer,
      audio: audio,
      store: store
    });

    // Native Android wrapper bridge: MainActivity evaluates
    // `window.AndroidBack()` on hardware back. Return a real boolean so the
    // native side can distinguish "handled, stay open" from "let Android
    // finish the activity".
    root.AndroidBack = function () {
      return !!game.handleBack();
    };
    root.UrinightApp = game;

    // Android WebView (and mobile browsers) require a user gesture before any
    // audio may play. Unlock on the very first touch anywhere - menu included -
    // so the original ambient loops and sound effects start predictably.
    var unlockOnFirstTouch = function () {
      audio.unlock();
      root.removeEventListener("pointerdown", unlockOnFirstTouch, true);
      root.removeEventListener("touchstart", unlockOnFirstTouch, true);
    };
    root.addEventListener("pointerdown", unlockOnFirstTouch, true);
    root.addEventListener("touchstart", unlockOnFirstTouch, true);

    renderer.load().then(function () {
      if (loading) loading.classList.add("hidden");
      if (game.state === "menu") {
        game.ui.toast("Drag body to aim · pull the arrow for power", 3200);
      }
    });
  }

  if (document.readyState === "complete") {
    boot();
  } else {
    root.addEventListener("load", boot);
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
