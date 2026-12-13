/*
 * Small, defensive localStorage wrapper. Android WebView may deny storage in
 * rare configurations, in which case the game still works for the session.
 */
(function (root) {
  "use strict";

  var KEY = "urinight.progress.v1";

  function defaults() {
    return {
      completed: {},      // id -> stars (1..3)
      highest: 1,
      unlockAll: false,
      muted: false
    };
  }

  function safeParse(raw) {
    try {
      var data = JSON.parse(raw);
      if (!data || typeof data !== "object") return defaults();
      var out = defaults();
      out.completed = data.completed && typeof data.completed === "object" ? data.completed : {};
      out.highest = Number.isFinite(data.highest) ? Math.max(1, Math.min(150, data.highest)) : 1;
      out.unlockAll = !!data.unlockAll;
      out.muted = !!data.muted;
      return out;
    } catch (e) {
      return defaults();
    }
  }

  function Store() {
    this.data = defaults();
    this.available = true;
    this.load();
  }

  Store.prototype.load = function () {
    try {
      var raw = root.localStorage ? root.localStorage.getItem(KEY) : null;
      this.data = raw ? safeParse(raw) : defaults();
    } catch (e) {
      this.available = false;
      this.data = defaults();
    }
    this.recomputeHighest();
  };

  Store.prototype.save = function () {
    if (!this.available) return;
    try {
      root.localStorage.setItem(KEY, JSON.stringify(this.data));
    } catch (e) {
      this.available = false;
    }
  };

  Store.prototype.recomputeHighest = function () {
    var highest = 1;
    for (var k in this.data.completed) {
      if (!Object.prototype.hasOwnProperty.call(this.data.completed, k)) continue;
      var id = parseInt(k, 10);
      if (Number.isFinite(id) && id >= highest) highest = Math.min(150, id + 1);
    }
    this.data.highest = Math.max(this.data.highest || 1, highest);
    if (this.data.highest > 150) this.data.highest = 150;
  };

  Store.prototype.markComplete = function (id, stars) {
    var prev = this.data.completed[id] || 0;
    this.data.completed[id] = Math.max(prev, Math.max(1, Math.min(3, stars || 1)));
    if (id >= this.data.highest) this.data.highest = Math.min(150, id + 1);
    this.recomputeHighest();
    this.save();
  };

  Store.prototype.isCompleted = function (id) {
    return !!this.data.completed[id];
  };

  Store.prototype.starsFor = function (id) {
    return this.data.completed[id] || 0;
  };

  Store.prototype.completedCount = function () {
    return Object.keys(this.data.completed).length;
  };

  Store.prototype.completedInTier = function (lo, hi) {
    var n = 0;
    for (var id = lo; id <= hi; id++) if (this.data.completed[id]) n++;
    return n;
  };

  Store.prototype.isUnlocked = function (id) {
    if (this.data.unlockAll) return true;
    return id <= this.data.highest;
  };

  Store.prototype.setUnlockAll = function (on) {
    this.data.unlockAll = !!on;
    this.save();
  };

  Store.prototype.setMuted = function (muted) {
    this.data.muted = !!muted;
    this.save();
  };

  Store.prototype.reset = function () {
    this.data = defaults();
    this.save();
  };

  root.UrinightStore = Store;
})(typeof globalThis !== "undefined" ? globalThis : this);
