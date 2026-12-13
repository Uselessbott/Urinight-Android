/*
 * Urinight audio - loops + one-shots from the original sfx folder.
 * The WebView autoplay policy requires a user gesture before Audio.play(),
 * so unlock() is called from the first pointer event.
 */
(function (root) {
  "use strict";

  var FILES = {
    city: "assets/sfx/City.ogg",
    forest: "assets/sfx/Forest.ogg",
    moon: "assets/sfx/Moon.ogg",
    pee: "assets/sfx/PeeOut.wav",
    water: "assets/sfx/WaterHit.wav",
    win: "assets/sfx/Win.wav",
    fail: "assets/sfx/BassDrop.wav",
    bush: "assets/sfx/Bush.wav"
  };

  function AudioManager() {
    this.muted = false;
    this.unlocked = false;
    this.ambient = null;
    this.ambientKey = null;
    this.pee = null;
    this.peePlaying = false;
    this.lastPlayed = {};
    this.pools = {};
  }

  AudioManager.prototype.make = function (src, volume, loop) {
    var a = new Audio(src);
    a.preload = "auto";
    a.volume = volume;
    a.loop = !!loop;
    return a;
  };

  AudioManager.prototype.setMuted = function (muted) {
    this.muted = !!muted;
    if (this.muted) {
      this.stopAmbient();
      this.stopPee();
      Object.keys(this.pools).forEach(function (k) {
        this.pools[k].forEach(function (a) { try { a.pause(); } catch (e) {} });
      }, this);
    }
  };

  AudioManager.prototype.unlock = function () {
    this.unlocked = true;
    if (this.ambientKey && !this.muted) this.startAmbient(this.ambientKey);
  };

  AudioManager.prototype.startAmbient = function (theme) {
    if (this.muted) return;
    var key = theme === "forest" ? "forest" : theme === "moon" ? "moon" : "city";
    if (this.ambientKey === key && this.ambient && !this.ambient.paused) return;
    this.stopAmbient();
    this.ambientKey = key;
    this.ambient = this.make(FILES[key], 0.12, true);
    if (this.unlocked) {
      var p = this.ambient.play();
      if (p && p.catch) p.catch(function () {});
    }
  };

  AudioManager.prototype.stopAmbient = function () {
    if (this.ambient) {
      try { this.ambient.pause(); } catch (e) {}
      this.ambient = null;
    }
    this.ambientKey = null;
  };

  AudioManager.prototype.duckAmbient = function (duck) {
    if (this.ambient) this.ambient.volume = this.muted ? 0 : (duck ? 0.05 : 0.12);
  };

  AudioManager.prototype.playPee = function () {
    if (this.muted || !this.unlocked) return;
    if (!this.pee) this.pee = this.make(FILES.pee, 0.18, true);
    if (this.peePlaying) return;
    this.peePlaying = true;
    var p = this.pee.play();
    if (p && p.catch) p.catch(function () {});
  };

  AudioManager.prototype.stopPee = function () {
    this.peePlaying = false;
    if (this.pee) {
      try { this.pee.pause(); } catch (e) {}
      try { this.pee.currentTime = 0; } catch (e) {}
    }
  };

  AudioManager.prototype.pool = function (key) {
    if (!this.pools[key]) {
      var arr = [];
      for (var i = 0; i < 4; i++) arr.push(this.make(FILES[key], 0.28, false));
      this.pools[key] = arr;
    }
    return this.pools[key];
  };

  AudioManager.prototype.play = function (key, volume, throttleMs) {
    if (this.muted || !this.unlocked || !FILES[key]) return;
    var now = Date.now();
    var wait = throttleMs == null ? 35 : throttleMs;
    if (this.lastPlayed[key] && now - this.lastPlayed[key] < wait) return;
    this.lastPlayed[key] = now;
    var list = this.pool(key);
    var use = null;
    for (var i = 0; i < list.length; i++) {
      if (list[i].paused || list[i].ended) { use = list[i]; break; }
    }
    if (!use) use = list[0];
    try {
      use.currentTime = 0;
      use.volume = volume == null ? 0.28 : volume;
      var p = use.play();
      if (p && p.catch) p.catch(function () {});
    } catch (e) {}
  };

  AudioManager.prototype.water = function () { this.play("water", 0.22, 55); };
  AudioManager.prototype.bush = function () { this.play("bush", 0.2, 90); };
  AudioManager.prototype.win = function () { this.play("win", 0.4, 400); };
  AudioManager.prototype.fail = function () { this.play("fail", 0.42, 400); };

  root.UrinightAudio = AudioManager;
})(typeof globalThis !== "undefined" ? globalThis : this);
