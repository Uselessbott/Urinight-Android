/*
 * DOM HUD, level selection and modal overlays.
 * All gameplay state lives in game.js; this file only renders it and forwards
 * user intent through small, explicit methods.
 */
(function (root) {
  "use strict";

  var TIERS = {
    easy: { lo: 1, hi: 30, label: "Easy" },
    medium: { lo: 31, hi: 80, label: "Medium" },
    hard: { lo: 81, hi: 150, label: "Hard" }
  };
  var PAGE_SIZE = 20;

  function byId(id) { return document.documentElement.querySelector("#" + id); }
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

  function tierOf(id) {
    return id <= 30 ? "easy" : id <= 80 ? "medium" : "hard";
  }

  function UrinightUI(game) {
    this.game = game;
    this.el = {};
    var ids = [
      "hud", "exitBtn", "resetBtn", "levelNumber", "levelName", "levelTier",
      "patienceValue", "patienceFill", "missChip", "livesHearts",
      "aimHint", "fireHint",
      "menuScreen", "levelSelectScreen", "overlay", "modal", "modalX",
      "modalIcon", "modalTitle", "modalMsg", "modalStats", "modalPrimary",
      "modalSecondary", "toast", "levelGrid", "tierTabs", "progressText",
      "progressFill", "pageInfo", "prevPage", "nextPage", "backToMenu",
      "playBtn", "levelsBtn", "soundToggle", "unlockToggle", "unlockAllBtn",
      "unlockMini", "resetProgress", "openHelp", "verifiedBadge", "loading"
    ];
    for (var i = 0; i < ids.length; i++) this.el[ids[i]] = byId(ids[i]);

    this.tier = "easy";
    this.page = 0;
    this.timer = null;
    this.resetArmedAt = 0;
    this.modalHandlers = { primary: null, secondary: null, close: null };
    this.cache = {};
    this.statDrag = null;
    this.helpReturnState = null;

    this.bind();
    this.initStats();
    this.setTier("easy", true);
  }

  UrinightUI.prototype.bind = function () {
    var self = this;
    var g = this.game;

    this.el.exitBtn.addEventListener("click", function () { g.requestExit(); });
    this.el.resetBtn.addEventListener("click", function () {
      self.el.resetBtn.classList.remove("spin");
      void self.el.resetBtn.offsetWidth;
      self.el.resetBtn.classList.add("spin");
      g.resetStream(true);
    });

    this.el.playBtn.addEventListener("click", function () { g.playNext(); });
    this.el.levelsBtn.addEventListener("click", function () { g.openLevelSelect(); });
    this.el.backToMenu.addEventListener("click", function () { g.openMenu(); });
    this.el.openHelp.addEventListener("click", function () { self.showHelp(); });

    this.el.soundToggle.addEventListener("click", function () { g.toggleMute(); });
    this.el.unlockToggle.addEventListener("click", function () { self.toggleUnlockAll(); });
    this.el.unlockAllBtn.addEventListener("click", function () { self.toggleUnlockAll(); });
    this.el.resetProgress.addEventListener("click", function () { self.resetProgress(); });

    this.el.tierTabs.addEventListener("click", function (e) {
      var tab = e.target.closest(".tab");
      if (!tab) return;
      self.setTier(tab.getAttribute("data-tier"));
    });

    this.el.prevPage.addEventListener("click", function () {
      self.page = Math.max(0, self.page - 1);
      self.renderGrid();
    });
    this.el.nextPage.addEventListener("click", function () {
      self.page++;
      self.renderGrid();
    });

    this.el.levelGrid.addEventListener("click", function (e) {
      var card = e.target.closest(".level-card");
      if (!card) return;
      var id = parseInt(card.getAttribute("data-id"), 10);
      if (!id) return;
      if (!self.game.store.isUnlocked(id)) {
        self.toast("Clear the earlier levels first — or enable Unlock all.");
        return;
      }
      self.game.startLevel(id, { fromSelect: true });
    });

    this.el.modalX.addEventListener("click", function () {
      if (self.modalHandlers.close) self.modalHandlers.close();
    });
    this.el.modalPrimary.addEventListener("click", function () {
      if (self.modalHandlers.primary) self.modalHandlers.primary();
    });
    this.el.modalSecondary.addEventListener("click", function () {
      if (self.modalHandlers.secondary) self.modalHandlers.secondary();
    });

    document.addEventListener("visibilitychange", function () {
      if (document.hidden) g.pauseForApp();
    });
  };

  UrinightUI.prototype.initStats = function () {
    var self = this;
    var stats = Array.prototype.slice.call(document.querySelectorAll(".stat"));
    stats.forEach(function (stat) {
      var key = stat.getAttribute("data-stat");
      if (!key) return;

      stat.addEventListener("pointerdown", function (e) {
        if (e.target.closest(".step")) return;
        if (self.game.state !== "playing" || self.game.paused) return;
        var rect = stat.getBoundingClientRect();
        self.statDrag = {
          key: key,
          startX: e.clientX,
          startValue: self.game.stats[key],
          width: rect.width,
          moved: false
        };
        try { stat.setPointerCapture(e.pointerId); } catch (err) {}
        e.preventDefault();
      });

      stat.addEventListener("pointermove", function (e) {
        if (!self.statDrag || self.statDrag.key !== key) return;
        var drag = self.statDrag;
        var dx = e.clientX - drag.startX;
        if (Math.abs(dx) > 3) drag.moved = true;
        var steps = Math.round(dx / Math.max(8, drag.width / 9));
        var next = clamp(drag.startValue + steps, 1, 10);
        if (next !== self.game.stats[key]) {
          self.game.setStat(key, next);
          self.updateStats();
        }
      });

      function endDrag() {
        self.statDrag = null;
      }
      stat.addEventListener("pointerup", endDrag);
      stat.addEventListener("pointercancel", endDrag);

      Array.prototype.slice.call(stat.querySelectorAll(".step")).forEach(function (btn) {
        btn.addEventListener("pointerdown", function (e) { e.stopPropagation(); });
        btn.addEventListener("click", function (e) {
          e.stopPropagation();
          var delta = parseInt(btn.getAttribute("data-delta"), 10) || 0;
          if (self.game.state !== "playing" || self.game.paused) return;
          self.game.adjustStat(key, delta);
          self.updateStats();
        });
      });

      stat.addEventListener("keydown", function (e) {
        if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
        if (self.game.state !== "playing" || self.game.paused) return;
        e.preventDefault();
        self.game.adjustStat(key, e.key === "ArrowRight" ? 1 : -1);
        self.updateStats();
      });
    });
  };

  /* ------------------------------------------------------------------ */
  /* Screens                                                             */
  /* ------------------------------------------------------------------ */

  UrinightUI.prototype.showMenu = function () {
    this.helpReturnState = null;
    this.el.menuScreen.classList.remove("hidden");
    this.el.levelSelectScreen.classList.add("hidden");
    this.el.hud.classList.add("hidden");
    this.hideOverlay();
    this.updateMenu();
    this.game.audio.stopAmbient();
    this.game.audio.stopPee();
  };

  UrinightUI.prototype.showLevelSelect = function () {
    this.helpReturnState = null;
    this.el.menuScreen.classList.add("hidden");
    this.el.levelSelectScreen.classList.remove("hidden");
    this.el.hud.classList.add("hidden");
    this.hideOverlay();
    this.updateMenu();
    this.setTier(this.tier, true);
    this.game.audio.startAmbient("city");
  };

  UrinightUI.prototype.showGame = function (level) {
    this.el.menuScreen.classList.add("hidden");
    this.el.levelSelectScreen.classList.add("hidden");
    this.el.hud.classList.remove("hidden");
    this.hideOverlay();
    this.setLevelHeader(level);
    this.cache = {};
    this.updateStats();
    this.update(this.game);
  };

  UrinightUI.prototype.setLevelHeader = function (level) {
    this.el.levelNumber.textContent = String(level.id).padStart(3, "0");
    this.el.levelName.textContent = level.name;
    var tier = level.difficulty;
    this.el.levelTier.textContent = tier.toUpperCase() + " · " + level.theme.toUpperCase();
    this.el.levelTier.className = "tier " + tier;
  };

  /* ------------------------------------------------------------------ */
  /* HUD                                                                 */
  /* ------------------------------------------------------------------ */

  UrinightUI.prototype.updateStats = function () {
    var self = this;
    var stats = this.game.stats;
    var level = this.game.level;
    if (!level) return;
    Array.prototype.slice.call(document.querySelectorAll(".stat")).forEach(function (stat) {
      var key = stat.getAttribute("data-stat");
      var value = stats[key];
      var range = level.physics[key];
      var lo = range.min, hi = range.max;
      var valEl = stat.querySelector("[data-value]");
      var meter = stat.querySelector("[data-meter]");
      if (valEl) valEl.textContent = String(value);
      if (meter) meter.style.width = (100 * (value - lo) / Math.max(1, hi - lo)) + "%";
      stat.setAttribute("aria-valuemin", String(lo));
      stat.setAttribute("aria-valuemax", String(hi));
      stat.setAttribute("aria-valuenow", String(value));
      stat.title = key + ": drag left/right to tune (" + lo + "–" + hi + ")";
    });
  };

  UrinightUI.prototype.update = function (game) {
    if (!game.level) return;
    var level = game.level;

    if (this.cache.levelId !== level.id) {
      this.cache.levelId = level.id;
      this.setLevelHeader(level);
      this.updateStats();
    }

    var total = Math.max(0.001, level.patience);
    var pct = clamp(game.patienceRemaining / total, 0, 1);
    var roundedPct = Math.round(pct * 1000) / 1000;
    if (this.cache.patience !== roundedPct) {
      this.cache.patience = roundedPct;
      this.el.patienceFill.style.width = (pct * 100).toFixed(2) + "%";
      this.el.patienceFill.className = "patience-fill" + (pct <= 0.22 ? " danger" : pct <= 0.45 ? " warn" : "");
      this.el.patienceValue.textContent = Math.ceil(Math.max(0, game.patienceRemaining)) + "s";
    }

    var missText = game.misses + " / " + level.missLimit;
    if (this.cache.miss !== missText) {
      this.cache.miss = missText;
      this.el.missChip.innerHTML = "Drops lost <strong>" + missText + "</strong>";
    }

    var lives = game.lives;
    if (this.cache.lives !== lives) {
      this.cache.lives = lives;
      var hearts = this.el.livesHearts.querySelectorAll(".heart");
      for (var i = 0; i < hearts.length; i++) {
        hearts[i].classList.toggle("lost", i >= lives);
      }
      this.el.livesHearts.setAttribute("aria-label", lives + " lives remaining");
    }

    var streaming = game.streaming;
    if (this.cache.streaming !== streaming) {
      this.cache.streaming = streaming;
      this.el.fireHint.classList.toggle("streaming", streaming);
      this.el.fireHint.innerHTML = streaming
        ? '<span class="dot"></span><span>Tap right side</span><strong>to stop</strong>'
        : '<span class="dot"></span><span>Tap right side</span><strong>to pee</strong>';
      this.el.hud.classList.toggle("dim", streaming);
      this.el.aimHint.textContent = streaming ? "Reset ↻ to re-aim instantly" : "Drag left side to aim · pull for power";
    }
  };

  /* ------------------------------------------------------------------ */
  /* Level select                                                        */
  /* ------------------------------------------------------------------ */

  UrinightUI.prototype.setTier = function (tier, force) {
    if (!TIERS[tier]) tier = "easy";
    if (!force && this.tier === tier) return;
    this.tier = tier;
    this.page = 0;
    Array.prototype.slice.call(this.el.tierTabs.querySelectorAll(".tab")).forEach(function (tab) {
      tab.classList.toggle("active", tab.getAttribute("data-tier") === tier);
    });
    this.renderGrid();
  };

  UrinightUI.prototype.tierPages = function () {
    var t = TIERS[this.tier];
    return Math.max(1, Math.ceil((t.hi - t.lo + 1) / PAGE_SIZE));
  };

  UrinightUI.prototype.renderGrid = function () {
    var t = TIERS[this.tier];
    var store = this.game.store;
    var levels = root.URINIGHT_LEVELS || [];
    var pages = this.tierPages();
    this.page = clamp(this.page, 0, pages - 1);
    var start = t.lo + this.page * PAGE_SIZE;
    var end = Math.min(t.hi, start + PAGE_SIZE);
    var current = this.game.currentLevelId || store.data.highest;
    var html = [];

    for (var id = start; id <= end; id++) {
      var level = levels[id - 1];
      if (!level) continue;
      var completed = store.isCompleted(id);
      var unlocked = store.isUnlocked(id);
      var stars = store.starsFor(id);
      var classes = ["level-card", level.difficulty];
      if (completed) classes.push("completed");
      if (!unlocked) classes.push("locked");
      if (id === current && !completed) classes.push("current");
      var starStr = "★★★".slice(0, Math.max(0, stars)) + "☆☆☆".slice(0, 3 - Math.max(0, stars));
      html.push(
        '<button class="' + classes.join(" ") + '" data-id="' + id + '" title="' +
        level.name.replace(/"/g, "&quot;") + '">' +
        '<span class="lc-top"><span class="lc-num">' + String(id).padStart(3, "0") + '</span>' +
        '<span class="lc-stars">' + (completed ? starStr : "") + '</span>' +
        '<span class="lc-check">✓</span></span>' +
        '<span class="lc-name">' + level.name + '</span>' +
        '<span class="lc-meta">' + level.difficulty.toUpperCase() + " · " + level.theme.toUpperCase() + '</span>' +
        "</button>"
      );
    }

    this.el.levelGrid.innerHTML = html.join("");
    this.el.pageInfo.textContent = "Page " + (this.page + 1) + " / " + pages;
    this.el.prevPage.disabled = this.page <= 0;
    this.el.nextPage.disabled = this.page >= pages - 1;

    this.updateProgress();
    this.updateUnlockControls();
  };

  UrinightUI.prototype.updateProgress = function () {
    var store = this.game.store;
    var total = (root.URINIGHT_META && root.URINIGHT_META.levelCount) || 150;
    var done = store.completedCount();
    this.el.progressText.textContent = done + " / " + total;
    this.el.progressFill.style.width = (100 * done / total).toFixed(1) + "%";

    var counts = {
      easy: store.completedInTier(1, 30),
      medium: store.completedInTier(31, 80),
      hard: store.completedInTier(81, 150)
    };
    Array.prototype.slice.call(this.el.tierTabs.querySelectorAll("[data-count]")).forEach(function (el) {
      var key = el.getAttribute("data-count");
      var max = key === "easy" ? 30 : key === "medium" ? 50 : 70;
      el.textContent = counts[key] + "/" + max;
    });
  };

  UrinightUI.prototype.updateUnlockControls = function () {
    var on = this.game.store.data.unlockAll;
    this.el.unlockMini.classList.toggle("on", on);
    this.el.unlockAllBtn.setAttribute("aria-pressed", on ? "true" : "false");
    this.el.unlockToggle.classList.toggle("off", !on);
    this.el.unlockToggle.innerHTML = '<span class="mini-dot"></span>Unlock all <span class="state">' + (on ? "On" : "Off") + "</span>";
    this.el.unlockToggle.setAttribute("aria-pressed", on ? "true" : "false");
  };

  UrinightUI.prototype.updateMenu = function () {
    var store = this.game.store;
    var on = store.data.unlockAll;
    var muted = this.game.audio.muted;
    this.el.soundToggle.classList.toggle("off", muted);
    this.el.soundToggle.innerHTML = '<span class="mini-dot"></span>Sound <span class="state">' + (muted ? "Off" : "On") + "</span>";
    this.el.soundToggle.setAttribute("aria-pressed", muted ? "false" : "true");
    this.el.unlockToggle.classList.toggle("off", !on);
    this.el.unlockToggle.innerHTML = '<span class="mini-dot"></span>Unlock all <span class="state">' + (on ? "On" : "Off") + "</span>";
    this.el.unlockToggle.setAttribute("aria-pressed", on ? "true" : "false");
    var meta = root.URINIGHT_META;
    if (meta) {
      this.el.verifiedBadge.textContent = meta.solvableCount + " / " + meta.levelCount + " levels verified solvable";
    }
    var next = Math.min(150, store.data.highest);
    if (store.completedCount() >= 150) this.el.playBtn.innerHTML = "▶&nbsp; Play again";
    else this.el.playBtn.innerHTML = "▶&nbsp; Continue · " + String(next).padStart(2, "0");
    this.updateProgress();
  };

  UrinightUI.prototype.toggleUnlockAll = function () {
    var store = this.game.store;
    var next = !store.data.unlockAll;
    store.setUnlockAll(next);
    this.updateUnlockControls();
    this.updateMenu();
    this.renderGrid();
    this.toast(next ? "All 150 levels unlocked." : "Progression locks restored.");
  };

  UrinightUI.prototype.resetProgress = function () {
    var now = Date.now();
    if (now - this.resetArmedAt > 3200) {
      this.resetArmedAt = now;
      this.toast("Tap “Reset progress” again to confirm.");
      return;
    }
    this.resetArmedAt = 0;
    this.game.store.reset();
    this.game.currentLevelId = 1;
    this.updateMenu();
    this.renderGrid();
    this.toast("Progress reset. Fresh bladder, fresh start.");
  };

  /* ------------------------------------------------------------------ */
  /* Modal overlays                                                      */
  /* ------------------------------------------------------------------ */

  UrinightUI.prototype.configureModal = function (opts) {
    var el = this.el;
    el.modal.className = "modal glass" + (opts.kind ? " " + opts.kind : "");
    el.modalIcon.textContent = opts.icon || "!";
    el.modalTitle.textContent = opts.title || "";
    el.modalMsg.textContent = opts.msg || "";
    el.modalStats.innerHTML = (opts.stats || []).map(function (s) {
      return '<div class="mstat"><span>' + s.label + "</span><strong>" + s.value + "</strong></div>";
    }).join("");
    el.modalPrimary.textContent = opts.primaryText || "OK";
    el.modalSecondary.textContent = opts.secondaryText || "Back";
    el.overlay.classList.remove("hidden");
    this.modalHandlers.primary = opts.onPrimary || null;
    this.modalHandlers.secondary = opts.onSecondary || null;
    this.modalHandlers.close = opts.onClose || opts.onSecondary || null;
    this.game.audio.duckAmbient(true);
  };

  UrinightUI.prototype.hideOverlay = function () {
    this.el.overlay.classList.add("hidden");
    this.modalHandlers.primary = null;
    this.modalHandlers.secondary = null;
    this.modalHandlers.close = null;
    this.game.audio.duckAmbient(false);
  };

  UrinightUI.prototype.showFailure = function (data) {
    var g = this.game;
    var lines = [
      "YOU'VE WET YOURSELF", "YOU PEED YOUR PANTS", "YOU PEED YOURSELF",
      "YOU SOAKED YOUR PANTS", "GOODBYE UNDERWEAR", "YOU JUST HAD TO GO",
      "YOUR BLADDER EXPLODED", "OOPS", "OH NO"
    ];
    var title = lines[Math.floor(Math.random() * lines.length)];
    var msg = data.cause === "patience"
      ? "Patience ran out. The bathroom is right there…"
      : "Too many drops missed the bowl. Aim with the dashed preview.";
    this.configureModal({
      kind: "",
      icon: "!",
      title: title,
      msg: msg,
      stats: [
        { label: "Level", value: String(data.level.id).padStart(3, "0") },
        { label: "Drops", value: data.hits + " / " + data.targetHits },
        { label: "Lives", value: String(data.lives) },
        { label: "Patience", value: Math.ceil(Math.max(0, data.patience)) + "s" }
      ],
      primaryText: "Retry",
      secondaryText: "Level Select",
      onPrimary: function () { g.retryLevel(); },
      onSecondary: function () { g.exitToLevelSelect(); },
      onClose: function () { g.exitToLevelSelect(); }
    });
  };

  UrinightUI.prototype.showWin = function (data) {
    var g = this.game;
    var stars = data.stars || 1;
    var starStr = "★".repeat(stars) + "☆".repeat(3 - stars);
    var last = data.level.id >= 150;
    this.configureModal({
      kind: "win",
      icon: "✓",
      title: "YOU DID IT",
      msg: last
        ? "All 150 arenas cleared. Your bladder is legendary."
        : "The bowl is full and your dignity is intact.",
      stats: [
        { label: "Rating", value: starStr },
        { label: "Drops", value: data.hits + " / " + data.targetHits },
        { label: "Patience left", value: Math.ceil(data.patience) + "s" },
        { label: "Level", value: String(data.level.id).padStart(3, "0") }
      ],
      primaryText: last ? "Level Select" : "Next Level",
      secondaryText: "Replay",
      onPrimary: last ? function () { g.exitToLevelSelect(); } : function () { g.nextLevel(); },
      onSecondary: function () { g.restartLevel(); },
      onClose: function () { g.exitToLevelSelect(); }
    });
  };

  UrinightUI.prototype.showPause = function () {
    var g = this.game;
    this.configureModal({
      kind: "pause",
      icon: "❚❚",
      title: "PAUSED",
      msg: "The bathroom will wait. Your patience, however, will not.",
      stats: [
        { label: "Level", value: String(g.level.id).padStart(3, "0") },
        { label: "Patience", value: Math.ceil(g.patienceRemaining) + "s" },
        { label: "Drops", value: g.hits + " / " + g.level.targetHits }
      ],
      primaryText: "Resume",
      secondaryText: "Level Select",
      onPrimary: function () { g.resumeFromPause(); },
      onSecondary: function () { g.exitToLevelSelect(); },
      onClose: function () { g.exitToLevelSelect(); }
    });
  };

  UrinightUI.prototype.showHelp = function () {
    var self = this;
    var wasSelect = !this.el.levelSelectScreen.classList.contains("hidden");
    this.configureModal({
      kind: "pause",
      icon: "?",
      title: "HOW TO PLAY",
      msg: "Drag the left side to aim. Pull farther for power. Tap the right side to start or stop peeing. Tune Concentration (fall speed), Disposition (distance) and Pressure (spread) on the top bar. Reset ↻ clears the stream without losing a life — the X pauses and returns to levels.",
      stats: [
        { label: "Goal", value: "Fill the bowl" },
        { label: "Patience", value: "Don't empty it" },
        { label: "Misses", value: "Keep low" }
      ],
      primaryText: "Got it",
      secondaryText: "Levels",
      onPrimary: function () { self.hideOverlay(); },
      onSecondary: function () {
        self.hideOverlay();
        if (!wasSelect) self.game.openLevelSelect();
      },
      onClose: function () {
        self.hideOverlay();
        if (!wasSelect) self.game.openLevelSelect();
      }
    });
  };

  UrinightUI.prototype.toast = function (message, ms) {
    var el = this.el.toast;
    el.textContent = message;
    el.classList.add("show");
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(function () {
      el.classList.remove("show");
    }, ms || 2400);
  };

  root.UrinightUI = UrinightUI;
})(typeof globalThis !== "undefined" ? globalThis : this);
