/*
 * Urinight game state machine, fixed-step loop and touch input.
 *
 * Key safety properties requested by the design:
 *  - beginStream() refuses to start a second stream while one is active
 *  - the right-side tap is only a tap: drags are cancelled, so aiming can
 *    never accidentally fire
 *  - Reset clears the active stream instantly and never costs a life
 *  - Exit pauses and returns to level select without losing a life
 *  - failure is a modal state that stops patience/stream updates
 */
(function (root) {
  "use strict";

  var W = 1280;
  var H = 720;
  var FIXED = root.UrinightPhysics.FIXED_DT;
  var FIRE_ZONE_X = 776;
  var STARTING_LIVES = 3;

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function nowMs() { return (root.performance && root.performance.now) ? root.performance.now() : Date.now(); }

  function UrinightGame(opts) {
    this.renderer = opts.renderer;
    this.audio = opts.audio;
    this.store = opts.store;

    this.state = "menu";
    this.paused = false;
    this.level = null;
    this.currentLevelId = 1;
    this.lives = STARTING_LIVES;

    this.stats = { concentration: 5, disposition: 7, pressure: 1 };
    this.aim = { angle: -24, force: 0.82 };
    this.drops = [];
    this.particles = [];
    this.streaming = false;
    this.spawned = 0;
    this.dropTimer = 0;
    this.hits = 0;
    this.misses = 0;
    this.patienceRemaining = 0;
    this.elapsed = 0;
    this.runTime = 0;

    this.accumulator = 0;
    this.lastTs = 0;
    this.pointer = null;
    this.tap = null;

    this.ui = new root.UrinightUI(this);
    this.bindInput();
    this.bindKeys();
    this.ui.showMenu();
    this.lastTs = nowMs();
    this.loop = this.loop.bind(this);
    this.raf = root.requestAnimationFrame(this.loop);
  }

  /* ------------------------------------------------------------------ */
  /* Navigation                                                          */
  /* ------------------------------------------------------------------ */

  UrinightGame.prototype.playNext = function () {
    if (this.audio) this.audio.unlock();
    var next = this.store.completedCount() >= 150 ? 1 : Math.min(150, this.store.data.highest || 1);
    this.startLevel(next);
  };

  UrinightGame.prototype.startLevel = function (id, opts) {
    var levels = root.URINIGHT_LEVELS || [];
    var level = levels[id - 1];
    if (!level) return;
    if (this.lives <= 0) this.lives = STARTING_LIVES;

    this.state = "playing";
    this.paused = false;
    this.level = level;
    this.currentLevelId = id;
    this.streaming = false;
    this.spawned = 0;
    this.dropTimer = 0;
    this.hits = 0;
    this.misses = 0;
    this.drops = [];
    this.particles = [];
    this.patienceRemaining = level.patience;
    this.elapsed = 0;
    this.runTime = 0;
    this.accumulator = 0;
    this.lastTs = nowMs();

    this.stats = {
      concentration: clamp(level.physics.concentration.default, level.physics.concentration.min, level.physics.concentration.max),
      disposition: clamp(level.physics.disposition.default, level.physics.disposition.min, level.physics.disposition.max),
      pressure: clamp(level.physics.pressure.default, level.physics.pressure.min, level.physics.pressure.max)
    };

    var origin = root.UrinightPhysics.peeOrigin(level.character);
    var direct = Math.atan2(level.toilet.y - origin.y, level.toilet.x - origin.x) * 180 / Math.PI;
    this.aim.angle = clamp(direct - 10, -82, 4);
    this.aim.force = 0.82;

    this.audio.unlock();
    this.audio.stopPee();
    this.audio.startAmbient(level.theme);
    this.ui.showGame(level);
    if (opts && opts.fromSelect) {
      this.ui.toast("Level " + level.id + " · " + level.name);
    }
  };

  UrinightGame.prototype.retryLevel = function () {
    if (!this.level) {
      this.startLevel(1);
      return;
    }
    if (this.lives <= 0) this.lives = STARTING_LIVES;
    this.startLevel(this.level.id);
  };

  UrinightGame.prototype.restartLevel = function () {
    this.retryLevel();
  };

  UrinightGame.prototype.nextLevel = function () {
    if (!this.level) return;
    if (this.level.id >= 150) {
      this.exitToLevelSelect();
      return;
    }
    this.startLevel(this.level.id + 1);
  };

  UrinightGame.prototype.exitToLevelSelect = function () {
    this.openLevelSelect();
  };

  /** X button: stop/pause the run first, then show level selection. */
  UrinightGame.prototype.requestExit = function () {
    if (this.state === "playing" && !this.paused) {
      // Freeze the simulation immediately so no drop can land after the
      // player has asked to leave. The pause overlay is replaced by the level
      // select screen in the same tick, so this is not visible.
      this.paused = true;
      this.streaming = false;
      this.audio.stopPee();
    }
    this.exitToLevelSelect();
  };

  /** Open level selection from the menu (keeps native back in sync). */
  UrinightGame.prototype.openLevelSelect = function () {
    this.streaming = false;
    this.paused = false;
    this.drops = [];
    this.particles = [];
    this.audio.stopPee();
    this.state = "levelSelect";
    this.currentLevelId = this.currentLevelId || 1;
    this.ui.showLevelSelect();
    this.ui.updateMenu();
  };

  /** Return to the main menu (used by the Back button on level select). */
  UrinightGame.prototype.openMenu = function () {
    this.streaming = false;
    this.paused = false;
    this.drops = [];
    this.particles = [];
    this.audio.stopPee();
    this.state = "menu";
    this.ui.showMenu();
  };

  UrinightGame.prototype.pauseForApp = function () {
    if (this.state !== "playing" || this.paused) return;
    this.paused = true;
    this.streaming = false;
    this.audio.stopPee();
    this.audio.stopAmbient();
    this.ui.showPause();
  };

  UrinightGame.prototype.resumeFromPause = function () {
    if (this.state !== "playing") return;
    this.paused = false;
    this.accumulator = 0;
    this.lastTs = nowMs();
    this.ui.hideOverlay();
    if (this.level) this.audio.startAmbient(this.level.theme);
  };

  /**
   * Android hardware back button bridge. Returns true if the app should stay
   * open (we navigated to a parent screen), false to let Android finish.
   */
  UrinightGame.prototype.handleBack = function () {
    if (this.state === "playing" || this.state === "failed" || this.state === "won") {
      this.exitToLevelSelect();
      return true;
    }
    if (this.state === "levelSelect") {
      this.openMenu();
      return true;
    }
    return false;
  };

  /* ------------------------------------------------------------------ */
  /* Tuning                                                              */
  /* ------------------------------------------------------------------ */

  UrinightGame.prototype.setStat = function (key, value) {
    if (!this.level) return;
    var r = this.level.physics[key];
    if (!r) return;
    var next = clamp(Math.round(value), r.min, r.max);
    if (next === this.stats[key]) return;
    this.stats[key] = next;
  };

  UrinightGame.prototype.adjustStat = function (key, delta) {
    if (!this.level) return;
    this.setStat(key, this.stats[key] + delta);
  };

  UrinightGame.prototype.toggleMute = function () {
    var muted = !this.audio.muted;
    this.audio.setMuted(muted);
    this.store.setMuted(muted);
    if (!muted) {
      if (this.state === "playing" && this.level) this.audio.startAmbient(this.level.theme);
      else if (this.state === "levelSelect") this.audio.startAmbient("city");
    }
    this.ui.updateMenu();
    this.ui.toast(muted ? "Sound off." : "Sound on.");
  };

  /* ------------------------------------------------------------------ */
  /* Stream lifecycle                                                    */
  /* ------------------------------------------------------------------ */

  UrinightGame.prototype.beginStream = function () {
    if (this.state !== "playing" || this.paused) return false;
    if (this.streaming) return false; // never start a second stream
    if (this.patienceRemaining <= 0) {
      this.fail("patience");
      return false;
    }
    this.streaming = true;
    this.spawned = 0;
    this.dropTimer = 0;
    this.audio.playPee();
    var origin = root.UrinightPhysics.peeOrigin(this.level.character);
    this.burst(origin.x, origin.y, 8, "rgba(160, 255, 220, 0.8)", 90);
    return true;
  };

  UrinightGame.prototype.stopStream = function (spent) {
    if (!this.streaming) {
      this.audio.stopPee();
      return;
    }
    this.streaming = false;
    this.audio.stopPee();
    if (spent && this.state === "playing") {
      this.ui.toast("Stream spent — tap right to go again.");
    }
  };

  UrinightGame.prototype.toggleStream = function () {
    if (this.state !== "playing" || this.paused) return;
    if (this.streaming) this.stopStream(false);
    else this.beginStream();
  };

  /** Reset button / R key. Never costs a life. */
  UrinightGame.prototype.resetStream = function (manual) {
    if (this.state !== "playing" || this.paused) return;
    if (this.patienceRemaining <= 0) {
      this.fail("patience");
      return;
    }
    this.streaming = false;
    this.audio.stopPee();
    this.drops = [];
    this.spawned = 0;
    this.dropTimer = 0;
    var origin = root.UrinightPhysics.peeOrigin(this.level.character);
    this.burst(origin.x, origin.y, 14, "rgba(140, 240, 255, 0.85)", 140);
    if (manual) this.ui.toast("Stream reset · no life lost");
  };

  /* ------------------------------------------------------------------ */
  /* Simulation                                                          */
  /* ------------------------------------------------------------------ */

  UrinightGame.prototype.loop = function (ts) {
    this.raf = root.requestAnimationFrame(this.loop);
    if (!this.lastTs) this.lastTs = ts;
    var frame = Math.min(0.1, Math.max(0, (ts - this.lastTs) / 1000));
    this.lastTs = ts;

    if (this.state === "playing" && !this.paused) {
      this.accumulator += frame;
      var guard = 0;
      while (this.accumulator >= FIXED && guard < 10) {
        this.step(FIXED);
        this.accumulator -= FIXED;
        guard++;
        if (this.state !== "playing") break;
      }
    } else {
      this.accumulator = 0;
    }

    // Particles keep their subtle motion during paused/win/fail overlays.
    if (this.particles.length) this.updateParticles(frame);

    this.renderer.draw({
      state: this.state,
      paused: this.paused,
      level: this.level,
      elapsed: this.elapsed,
      aim: this.aim,
      stats: this.stats,
      streaming: this.streaming,
      drops: this.drops,
      particles: this.particles,
      hits: this.hits,
      targetHits: this.level ? this.level.targetHits : 0
    });

    this.ui.update(this);
  };

  UrinightGame.prototype.step = function (dt) {
    if (!this.level || this.state !== "playing" || this.paused) return;

    this.elapsed += dt;
    this.runTime += dt;
    this.patienceRemaining -= dt;
    if (this.patienceRemaining <= 0) {
      this.patienceRemaining = 0;
      this.fail("patience");
      return;
    }

    if (this.streaming) {
      this.dropTimer -= dt;
      var guard = 0;
      while (this.dropTimer <= 0 && this.spawned < this.level.maxDrops && guard++ < 6) {
        this.spawnDrop();
        this.dropTimer += this.level.dropInterval;
        if (this.spawned >= this.level.maxDrops) {
          this.stopStream(true);
          break;
        }
      }
    }

    this.updateDrops(dt);
  };

  UrinightGame.prototype.spawnDrop = function () {
    var origin = root.UrinightPhysics.peeOrigin(this.level.character);
    var drop = root.UrinightPhysics.createDrop(
      origin,
      this.aim.angle,
      this.aim.force,
      this.stats.concentration,
      this.stats.disposition,
      this.stats.pressure,
      Math.random
    );
    this.drops.push(drop);
    this.spawned++;
  };

  UrinightGame.prototype.updateDrops = function (dt) {
    var level = this.level;
    var toilet = level.toilet;
    var obstacles = level.obstacles || [];
    var i;

    // Cache obstacle positions for this tick (moving platforms).
    var moving = [];
    for (i = 0; i < obstacles.length; i++) moving.push(root.UrinightPhysics.obstacleAt(obstacles[i], this.elapsed));

    for (i = this.drops.length - 1; i >= 0; i--) {
      var drop = this.drops[i];
      var px = drop.x, py = drop.y;
      root.UrinightPhysics.stepDrop(drop, dt);

      if (root.UrinightPhysics.segmentIntersectsRect(px, py, drop.x, drop.y, toilet)) {
        this.drops.splice(i, 1);
        this.hits++;
        this.audio.water();
        this.burst(drop.x, drop.y, 6, "rgba(120, 245, 255, 0.9)", 120);
        if (this.hits >= level.targetHits) {
          this.win();
          return;
        }
        continue;
      }

      var missed = false;
      var reason = "";
      for (var j = 0; j < moving.length; j++) {
        var obs = moving[j];
        if (obs.type === "circle") {
          if (root.UrinightPhysics.segmentIntersectsCircle(px, py, drop.x, drop.y, obs)) {
            missed = true; reason = "obstacle"; break;
          }
        } else if (root.UrinightPhysics.segmentIntersectsRect(px, py, drop.x, drop.y, obs)) {
          missed = true; reason = "obstacle"; break;
        }
      }

      if (!missed && drop.y + root.UrinightPhysics.DROP_RADIUS >= root.UrinightPhysics.WORLD.groundY) {
        missed = true; reason = "ground";
      }
      if (!missed && (drop.x < -60 || drop.x > W + 60 || drop.y > H + 60 || drop.age > 10)) {
        missed = true; reason = "out";
      }

      if (missed) {
        this.drops.splice(i, 1);
        this.misses++;
        if (reason === "obstacle") {
          this.audio.bush();
          this.burst(drop.x, drop.y, 5, "rgba(255, 210, 140, 0.75)", 100);
        } else {
          this.burst(drop.x, Math.min(drop.y, root.UrinightPhysics.WORLD.groundY), 4, "rgba(190, 220, 255, 0.55)", 70);
        }
        if (this.misses >= level.missLimit) {
          this.fail("miss");
          return;
        }
      }
    }
  };

  UrinightGame.prototype.burst = function (x, y, count, color, spread) {
    for (var i = 0; i < count; i++) {
      var a = Math.random() * Math.PI * 2;
      var sp = (0.35 + Math.random() * 0.65) * (spread || 100);
      this.particles.push({
        x: x,
        y: y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - 30,
        life: 0.45 + Math.random() * 0.35,
        maxLife: 0.8,
        size: 1.8 + Math.random() * 3.2,
        color: color || "rgba(255, 240, 140, 0.8)"
      });
    }
    if (this.particles.length > 220) this.particles.splice(0, this.particles.length - 220);
  };

  UrinightGame.prototype.updateParticles = function (dt) {
    for (var i = this.particles.length - 1; i >= 0; i--) {
      var p = this.particles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 240 * dt;
      p.vx *= 0.99;
      p.life -= dt;
      if (p.life <= 0) this.particles.splice(i, 1);
    }
  };

  /* ------------------------------------------------------------------ */
  /* Win / fail                                                          */
  /* ------------------------------------------------------------------ */

  UrinightGame.prototype.fail = function (cause) {
    if (this.state !== "playing") return;
    this.state = "failed";
    this.streaming = false;
    this.audio.stopPee();
    this.audio.fail();
    this.lives = Math.max(0, this.lives - 1);
    var data = {
      cause: cause,
      level: this.level,
      lives: this.lives,
      hits: this.hits,
      targetHits: this.level.targetHits,
      patience: this.patienceRemaining
    };
    this.ui.showFailure(data);
  };

  UrinightGame.prototype.win = function () {
    if (this.state !== "playing") return;
    this.state = "won";
    this.streaming = false;
    this.audio.stopPee();
    this.audio.win();
    var missFrac = 1 - this.misses / Math.max(1, this.level.missLimit);
    var stars = this.misses === 0 ? 3 : missFrac > 0.5 ? 2 : 1;
    this.store.markComplete(this.level.id, stars);
    var data = {
      level: this.level,
      stars: stars,
      hits: this.hits,
      targetHits: this.level.targetHits,
      patience: this.patienceRemaining
    };
    this.ui.showWin(data);
  };

  /* ------------------------------------------------------------------ */
  /* Input                                                               */
  /* ------------------------------------------------------------------ */

  UrinightGame.prototype.toLogical = function (e) {
    var rect = this.renderer.canvas.getBoundingClientRect();
    return {
      x: (e.clientX - rect.left) * W / Math.max(1, rect.width),
      y: (e.clientY - rect.top) * H / Math.max(1, rect.height)
    };
  };

  UrinightGame.prototype.bindInput = function () {
    var self = this;
    var canvas = this.renderer.canvas;

    canvas.addEventListener("pointerdown", function (e) {
      if (self.state !== "playing" || self.paused) return;
      if (!self.ui.el.overlay.classList.contains("hidden")) return;
      self.audio.unlock();
      var p = self.toLogical(e);
      try { canvas.setPointerCapture(e.pointerId); } catch (err) {}

      if (p.x >= FIRE_ZONE_X) {
        // Right side: a short, still tap starts/stops peeing. Movement
        // cancels the candidate so a drag never fires by accident.
        self.tap = { id: e.pointerId, x: p.x, y: p.y, t: nowMs() };
        self.pointer = null;
      } else if (self.hitArrow(p)) {
        // Grabbing the arrow changes launch power only. Movement is applied
        // relative to where the grip started, so the arrow never jumps.
        self.pointer = {
          id: e.pointerId,
          mode: "power",
          moved: false,
          startDist: self.nozzleDistance(p),
          startForce: self.aim.force
        };
        self.tap = null;
      } else {
        // Anywhere else on the left: rotate the upper body. Movement is
        // relative to the press point, so the body (and the arrow glued to it)
        // rotates by exactly the angle the finger travels - no snap.
        self.pointer = {
          id: e.pointerId,
          mode: "angle",
          moved: false,
          startPointerAngle: self.nozzleAngle(p),
          startAim: self.aim.angle
        };
        self.tap = null;
      }
      e.preventDefault();
    });

    canvas.addEventListener("pointermove", function (e) {
      if (self.state !== "playing" || self.paused) return;
      var p = self.toLogical(e);
      if (self.pointer && self.pointer.id === e.pointerId) {
        self.pointer.moved = true;
        if (self.pointer.mode === "power") {
          self.updatePower(self.pointer, p.x, p.y);
        } else {
          self.updateAim(self.pointer, p.x, p.y);
        }
        e.preventDefault();
      } else if (self.tap && self.tap.id === e.pointerId) {
        var dx = p.x - self.tap.x, dy = p.y - self.tap.y;
        if (Math.hypot(dx, dy) > 16) self.tap = null;
      }
    });

    function endPointer(e) {
      if (self.tap && self.tap.id === e.pointerId) {
        var end = self.toLogical(e);
        var travel = Math.hypot(end.x - self.tap.x, end.y - self.tap.y);
        var dt = nowMs() - self.tap.t;
        // A tap must stay still for its whole lifetime. Checking the final
        // displacement as well as pointermove covers fast swipes where no move
        // event was delivered before pointerup.
        if (travel <= 16 && dt < 620) self.toggleStream();
        self.tap = null;
      }
      if (self.pointer && self.pointer.id === e.pointerId) self.pointer = null;
    }
    canvas.addEventListener("pointerup", endPointer);
    canvas.addEventListener("pointercancel", function (e) {
      if (self.pointer && self.pointer.id === e.pointerId) self.pointer = null;
      if (self.tap && self.tap.id === e.pointerId) self.tap = null;
    });
  };

  /*
   * Is the touch on the arrow? Only the arrow itself (its visible band) is the
   * power grip; the rest of the upper body rotates the aim. The band is kept
   * close to what is actually drawn so the player can always tell which one
   * they grabbed, and the fat head gets a wider tolerance than the shaft.
   */
  UrinightGame.prototype.hitArrow = function (p) {
    if (!this.level || !this.renderer) return false;
    var origin = root.UrinightPhysics.peeOrigin(this.level.character);
    var rad = this.aim.angle * Math.PI / 180;
    var ux = Math.cos(rad), uy = Math.sin(rad);
    var dx = p.x - origin.x, dy = p.y - origin.y;
    var along = dx * ux + dy * uy;
    var perp = Math.abs(dx * uy - dy * ux);
    var len = this.renderer.arrowLength(this.aim.force);
    // Arrow is rendered starting at an offset (34px) from the nozzle so it
    // doesn't cover the body; match hit testing to that visible band.
    var startOff = 34;
    var headBase = startOff + len - this.renderer.arrowHeadLength(this.aim.force) - 6;
    if (along <= startOff - 8 || along > startOff + len + 14) return false;
    return perp < (along > headBase ? 48 : 26);
  };

  UrinightGame.prototype.nozzleDistance = function (p) {
    var origin = root.UrinightPhysics.peeOrigin(this.level.character);
    return Math.hypot(p.x - origin.x, p.y - origin.y);
  };

  UrinightGame.prototype.nozzleAngle = function (p) {
    var origin = root.UrinightPhysics.peeOrigin(this.level.character);
    return Math.atan2(p.y - origin.y, p.x - origin.x) * 180 / Math.PI;
  };

  /*
   * Rotating the upper body rotates the arrow by the same delta. The aim is
   * computed from the angle the finger has travelled since the press, which
   * keeps the initial grab from snapping the body to the touch point.
   */
  UrinightGame.prototype.updateAim = function (drag, px, py) {
    if (!this.level) return;
    var origin = root.UrinightPhysics.peeOrigin(this.level.character);
    var dx = px - origin.x, dy = py - origin.y;
    if (Math.hypot(dx, dy) < 12) return;
    var pointerAngle = Math.atan2(dy, dx) * 180 / Math.PI;
    var delta = pointerAngle - drag.startPointerAngle;
    while (delta > 180) delta -= 360;
    while (delta <= -180) delta += 360;
    // Keep the stream in the useful up/right quadrant while still allowing a
    // near-horizontal or steep lob. The upper body and the arrow share it.
    this.aim.angle = clamp(drag.startAim + delta, -88, 8);
  };

  /*
   * Dragging the arrow changes power only. Force follows the finger's radial
   * travel one-to-one, so the tip stays under the thumb and the arrow visibly
   * grows or shrinks without a jump on grab.
   */
  UrinightGame.prototype.updatePower = function (drag, px, py) {
    if (!this.level || !this.renderer) return;
    var travel = this.nozzleDistance({ x: px, y: py }) - drag.startDist;
    var force = drag.startForce + travel / this.renderer.arrowSpan();
    this.aim.force = clamp(force, root.UrinightPhysics.FORCE_MIN, root.UrinightPhysics.FORCE_MAX);
  };

  UrinightGame.prototype.bindKeys = function () {
    var self = this;
    root.addEventListener("keydown", function (e) {
      if (e.key === " " || e.key === "Enter") {
        if (self.state === "playing" && !self.paused) {
          e.preventDefault();
          self.toggleStream();
        }
      } else if (e.key === "r" || e.key === "R") {
        if (self.state === "playing" && !self.paused) {
          e.preventDefault();
          self.resetStream(true);
        }
      } else if (e.key === "Escape") {
        if (self.state === "playing" || self.state === "failed" || self.state === "won") {
          e.preventDefault();
          self.exitToLevelSelect();
        }
      }
    });
  };

  /* ------------------------------------------------------------------ */
  /* Android bridge helpers                                              */
  /* ------------------------------------------------------------------ */

  UrinightGame.prototype.goBack = function () {
    return this.handleBack();
  };

  root.UrinightGame = UrinightGame;
})(typeof globalThis !== "undefined" ? globalThis : this);
