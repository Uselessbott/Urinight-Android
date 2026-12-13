/*
 * Urinight canvas renderer.
 * Reuses the original Godot art (character, toilet, bush, crater, backgrounds,
 * droplets) while drawing the ColorOS-inspired arena and live aim preview.
 */
(function (root) {
  "use strict";

  var W = 1280;
  var H = 720;
  var GROUND = 690;

  var IMAGE_FILES = {
    bathroom: "assets/img/bg/Bathroom.png",
    forest: "assets/img/bg/Forest.png",
    moon: "assets/img/bg/Moon.png",
    night: "assets/img/bg/Night.png",
    charBottom: "assets/img/CharBottom.png",
    charUpper: "assets/img/CharUpper.png",
    arrow: "assets/img/Arrow.png",
    drop: "assets/img/PeeDrop.png",
    toilet: "assets/img/Toilet.png",
    bush: "assets/img/Bush.png",
    crater: "assets/img/Crater.png",
    logo: "assets/img/ui/Logo.png"
  };

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function lerp(a, b, t) { return a + (b - a) * t; }

  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function roundRect(ctx, x, y, w, h, r) {
    var rr = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
  }

  function Renderer(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d", { alpha: false });
    this.images = {};
    this.loaded = false;
    this.previewKey = "";
    this.preview = null;
    this.resize();
  }

  Renderer.prototype.load = function () {
    var self = this;
    var names = Object.keys(IMAGE_FILES);
    return Promise.all(names.map(function (name) {
      return new Promise(function (resolve) {
        var img = new Image();
        img.onload = function () { self.images[name] = img; resolve(); };
        img.onerror = function () { self.images[name] = null; resolve(); };
        img.src = IMAGE_FILES[name];
      });
    })).then(function () {
      self.loaded = true;
    });
  };

  Renderer.prototype.resize = function () {
    // Cap the backing store for mobile GPUs: the stage is already scaled by
    // CSS, and 1.75x logical resolution stays crisp without melting phones.
    var dpr = Math.min(1.75, root.devicePixelRatio || 1);
    this.dpr = dpr;
    this.canvas.width = Math.round(W * dpr);
    this.canvas.height = Math.round(H * dpr);
  };

  Renderer.prototype.draw = function (state) {
    var ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = "#0b1422";
    ctx.fillRect(0, 0, W, H);

    if (!state.level) {
      this.drawIdleBackdrop(state);
      return;
    }

    this.drawBackground(state);
    this.drawGround(state);
    this.drawObstacles(state);
    this.drawToilet(state);
    this.drawCharacter(state);
    if (state.state === "playing" && !state.streaming && !state.paused) {
      this.drawAimPreview(state);
    }
    this.drawDrops(state);
    this.drawParticles(state);
    this.drawVignette(state);
  };

  Renderer.prototype.drawIdleBackdrop = function () {
    var ctx = this.ctx;
    var g = ctx.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, "#12233d");
    g.addColorStop(0.55, "#0b1a2c");
    g.addColorStop(1, "#07101d");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  };

  Renderer.prototype.cover = function (img, alpha, blur) {
    if (!img) return;
    var ctx = this.ctx;
    var s = Math.max(W / img.width, H / img.height);
    var w = img.width * s;
    var h = img.height * s;
    ctx.save();
    ctx.globalAlpha = alpha == null ? 1 : alpha;
    if (blur) ctx.filter = "blur(" + blur + "px)";
    ctx.drawImage(img, (W - w) / 2, (H - h) / 2, w, h);
    ctx.restore();
  };

  Renderer.prototype.drawBackground = function (state) {
    var ctx = this.ctx;
    var level = state.level;
    var bg = this.images[level.background] || this.images.bathroom;
    this.cover(bg, 1);

    // Original night gradient adds depth to every theme.
    var night = this.images.night;
    if (night) {
      ctx.save();
      ctx.globalAlpha = level.theme === "moon" ? 0.2 : 0.3;
      ctx.globalCompositeOperation = "multiply";
      this.cover(night, 1);
      ctx.restore();
    }

    var tint = level.theme === "forest"
      ? "rgba(20, 74, 54, 0.24)"
      : level.theme === "moon"
        ? "rgba(39, 40, 112, 0.26)"
        : "rgba(26, 58, 96, 0.18)";
    ctx.fillStyle = tint;
    ctx.fillRect(0, 0, W, H);

    // Soft ColorOS light bloom from the upper-left.
    var glow = ctx.createRadialGradient(240, -70, 20, 240, -70, 680);
    glow.addColorStop(0, "rgba(130, 200, 255, 0.22)");
    glow.addColorStop(0.55, "rgba(80, 150, 230, 0.06)");
    glow.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);

    if (level.theme === "moon") this.drawStars(state);
    if (level.theme === "forest") this.drawFireflies(state);
    if (level.theme === "bathroom") this.drawSteam(state);
  };

  Renderer.prototype.drawStars = function (state) {
    var ctx = this.ctx;
    var rng = mulberry32(1000 + state.level.id * 37);
    ctx.save();
    for (var i = 0; i < 46; i++) {
      var x = rng() * W;
      var y = rng() * 430;
      var r = 0.7 + rng() * 1.8;
      var tw = 0.45 + 0.55 * Math.abs(Math.sin(state.elapsed * (0.35 + rng()) + i));
      ctx.globalAlpha = 0.25 + tw * 0.55;
      ctx.fillStyle = i % 7 === 0 ? "#9fe8ff" : "#ffffff";
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  };

  Renderer.prototype.drawFireflies = function (state) {
    var ctx = this.ctx;
    var rng = mulberry32(2000 + state.level.id * 53);
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (var i = 0; i < 18; i++) {
      var bx = rng() * W;
      var by = 180 + rng() * 470;
      var x = bx + Math.sin(state.elapsed * (0.4 + rng() * 0.5) + i) * 34;
      var y = by + Math.cos(state.elapsed * (0.3 + rng() * 0.4) + i * 2) * 22;
      var a = 0.25 + 0.55 * Math.abs(Math.sin(state.elapsed * 1.4 + i));
      var gg = ctx.createRadialGradient(x, y, 0, x, y, 10);
      gg.addColorStop(0, "rgba(170, 255, 140, " + a + ")");
      gg.addColorStop(1, "rgba(170, 255, 140, 0)");
      ctx.fillStyle = gg;
      ctx.beginPath();
      ctx.arc(x, y, 10, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  };

  Renderer.prototype.drawSteam = function (state) {
    var ctx = this.ctx;
    var rng = mulberry32(3000 + state.level.id * 71);
    ctx.save();
    ctx.globalAlpha = 0.08;
    ctx.fillStyle = "#dff4ff";
    for (var i = 0; i < 7; i++) {
      var x = rng() * W;
      var base = 120 + rng() * 300;
      var y = base - ((state.elapsed * (9 + rng() * 9) + i * 70) % 260);
      var r = 30 + rng() * 60;
      ctx.beginPath();
      ctx.arc(x + Math.sin(state.elapsed + i) * 18, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  };

  Renderer.prototype.drawGround = function (state) {
    var ctx = this.ctx;
    var level = state.level;
    var g = ctx.createLinearGradient(0, GROUND - 8, 0, H);
    if (level.theme === "forest") {
      g.addColorStop(0, "#153a2b");
      g.addColorStop(1, "#071710");
    } else if (level.theme === "moon") {
      g.addColorStop(0, "#2a2c4a");
      g.addColorStop(1, "#0c0d1c");
    } else {
      g.addColorStop(0, "#13293d");
      g.addColorStop(1, "#07131f");
    }
    ctx.fillStyle = g;
    ctx.fillRect(0, GROUND - 6, W, H - GROUND + 6);

    ctx.save();
    ctx.strokeStyle = level.theme === "forest" ? "rgba(104, 229, 160, 0.55)"
      : level.theme === "moon" ? "rgba(156, 167, 255, 0.5)"
        : "rgba(115, 214, 255, 0.45)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, GROUND - 6);
    ctx.lineTo(W, GROUND - 6);
    ctx.stroke();

    var rng = mulberry32(4000 + level.id * 97);
    ctx.globalAlpha = 0.28;
    ctx.fillStyle = ctx.strokeStyle;
    if (level.theme === "forest") {
      for (var i = 0; i < 90; i++) {
        var x = rng() * W;
        var h = 4 + rng() * 12;
        ctx.fillRect(x, GROUND - 6 - h, 1.4, h);
      }
    } else if (level.theme === "moon") {
      for (var j = 0; j < 55; j++) {
        var cx = rng() * W;
        var cy = GROUND + 2 + rng() * 22;
        ctx.beginPath();
        ctx.ellipse(cx, cy, 3 + rng() * 12, 1.5 + rng() * 3, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      ctx.strokeStyle = "rgba(150, 220, 255, 0.25)";
      ctx.lineWidth = 1;
      for (var k = 0; k < 8; k++) {
        var lx = 80 + k * 160;
        ctx.beginPath();
        ctx.moveTo(lx, GROUND + 3);
        ctx.lineTo(lx, H);
        ctx.stroke();
      }
    }
    ctx.restore();

    // Soft contact shadow across the floor.
    var sh = ctx.createLinearGradient(0, GROUND, 0, H);
    sh.addColorStop(0, "rgba(0, 0, 0, 0.18)");
    sh.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = sh;
    ctx.fillRect(0, GROUND, W, H - GROUND);
  };

  Renderer.prototype.drawObstacles = function (state) {
    var ctx = this.ctx;
    var level = state.level;
    var obstacles = level.obstacles || [];
    for (var i = 0; i < obstacles.length; i++) {
      var base = obstacles[i];
      var obs = root.UrinightPhysics.obstacleAt(base, state.elapsed);
      if (obs.motion) this.drawMotionTrack(base, state.elapsed);
      if (obs.type === "circle") this.drawCircleObstacle(obs, level);
      else this.drawRectObstacle(obs, level, state.elapsed);
    }
  };

  Renderer.prototype.drawMotionTrack = function (obs, elapsed) {
    if (!obs.motion) return;
    var ctx = this.ctx;
    var m = obs.motion;
    ctx.save();
    ctx.strokeStyle = "rgba(120, 230, 200, 0.35)";
    ctx.lineWidth = 2;
    ctx.setLineDash([5, 8]);
    ctx.beginPath();
    if (m.axis === "y") {
      ctx.moveTo(obs.x, obs.y - m.amplitude);
      ctx.lineTo(obs.x, obs.y + m.amplitude);
    } else {
      ctx.moveTo(obs.x - m.amplitude, obs.y);
      ctx.lineTo(obs.x + m.amplitude, obs.y);
    }
    ctx.stroke();
    ctx.restore();
  };

  Renderer.prototype.drawRectObstacle = function (obs, level, elapsed) {
    var ctx = this.ctx;
    var x = obs.x - obs.w / 2;
    var y = obs.y - obs.h / 2;
    ctx.save();

    ctx.fillStyle = "rgba(0, 0, 0, 0.22)";
    ctx.beginPath();
    ctx.ellipse(obs.x, Math.min(GROUND + 2, y + obs.h + 8), obs.w * 0.62, 8, 0, 0, Math.PI * 2);
    ctx.fill();

    var top, bottom, edge;
    if (obs.visual === "trunk") {
      top = "#6b4a32"; bottom = "#3b2618"; edge = "rgba(255, 206, 150, 0.25)";
    } else if (obs.visual === "ridge") {
      top = "#4e5272"; bottom = "#23253b"; edge = "rgba(198, 205, 255, 0.25)";
    } else if (obs.visual === "platform") {
      top = "rgba(76, 140, 210, 0.9)"; bottom = "rgba(24, 66, 117, 0.9)"; edge = "rgba(180, 230, 255, 0.5)";
    } else if (obs.visual === "mover") {
      top = "rgba(41, 196, 156, 0.95)"; bottom = "rgba(8, 111, 91, 0.95)"; edge = "rgba(189, 255, 232, 0.65)";
    } else if (obs.visual === "glass") {
      top = "rgba(150, 220, 255, 0.35)"; bottom = "rgba(56, 111, 155, 0.35)"; edge = "rgba(220, 250, 255, 0.65)";
    } else {
      top = "#42566d"; bottom = "#223245"; edge = "rgba(172, 216, 255, 0.28)";
    }

    var g = ctx.createLinearGradient(0, y, 0, y + obs.h);
    g.addColorStop(0, top);
    g.addColorStop(1, bottom);
    ctx.fillStyle = g;
    roundRect(ctx, x, y, obs.w, obs.h, Math.min(12, obs.w * 0.25));
    ctx.fill();

    ctx.strokeStyle = edge;
    ctx.lineWidth = obs.visual === "glass" ? 2 : 1.5;
    ctx.stroke();

    if (obs.visual === "platform" || obs.visual === "mover" || obs.visual === "glass") {
      ctx.fillStyle = "rgba(255, 255, 255, 0.28)";
      roundRect(ctx, x + 5, y + 4, Math.max(0, obs.w - 10), Math.max(2, obs.h * 0.18), 4);
      ctx.fill();
    }
    if (obs.motion) {
      ctx.fillStyle = "rgba(190, 255, 238, 0.85)";
      for (var i = 0; i < 3; i++) {
        var dot = 0.5 + 0.5 * Math.sin((elapsed || 0) * 3 + i * 2);
        ctx.globalAlpha = 0.35 + dot * 0.5;
        ctx.beginPath();
        ctx.arc(x + obs.w * (0.28 + i * 0.22), y + obs.h / 2, 2.4, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
    ctx.restore();
  };

  Renderer.prototype.drawCircleObstacle = function (obs, level) {
    var ctx = this.ctx;
    var img = obs.visual === "bush" ? this.images.bush
      : obs.visual === "crater" ? this.images.crater : null;
    ctx.save();
    ctx.fillStyle = "rgba(0, 0, 0, 0.24)";
    ctx.beginPath();
    ctx.ellipse(obs.x, Math.min(GROUND + 2, obs.y + obs.r + 8), obs.r * 1.15, 8, 0, 0, Math.PI * 2);
    ctx.fill();

    if (img) {
      var size = obs.r * 2.8;
      var ratio = img.height / img.width;
      ctx.globalAlpha = 0.96;
      ctx.drawImage(img, obs.x - size / 2, obs.y - (size * ratio) / 2, size, size * ratio);
    } else {
      var g = ctx.createRadialGradient(obs.x - obs.r * 0.3, obs.y - obs.r * 0.4, 2, obs.x, obs.y, obs.r);
      g.addColorStop(0, "#8194a8");
      g.addColorStop(1, "#2a3848");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(obs.x, obs.y, obs.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  };

  Renderer.prototype.drawToilet = function (state) {
    var ctx = this.ctx;
    var level = state.level;
    var t = level.toilet;
    var img = level.theme === "forest" ? this.images.bush
      : level.theme === "moon" ? this.images.crater : this.images.toilet;
    var elapsed = state.elapsed;

    ctx.save();

    // Aura / target glow.
    var aura = ctx.createRadialGradient(t.x, t.y, 4, t.x, t.y, Math.max(t.w, t.h) * 1.25);
    aura.addColorStop(0, "rgba(90, 235, 185, 0.34)");
    aura.addColorStop(0.5, "rgba(60, 180, 255, 0.12)");
    aura.addColorStop(1, "rgba(60, 180, 255, 0)");
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(t.x, t.y, Math.max(t.w, t.h) * 1.25, 0, Math.PI * 2);
    ctx.fill();

    // The original art provides the silhouette; the glowing ellipse is the
    // exact sensor so the hitbox is always readable in landscape.
    if (img) {
      var iw = level.theme === "moon" ? Math.max(t.w * 1.9, t.h * 2.2) : t.w * 1.72;
      var ih = iw * (img.height / img.width);
      ctx.globalAlpha = level.theme === "moon" ? 0.88 : 0.92;
      ctx.drawImage(img, t.x - iw / 2, t.y - ih * 0.52, iw, ih);
      ctx.globalAlpha = 1;
    }

    var pulse = 0.5 + 0.5 * Math.sin(elapsed * 2.4);
    ctx.strokeStyle = "rgba(130, 255, 214, " + (0.28 + pulse * 0.3) + ")";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(t.x, t.y, t.w / 2 + 12 + pulse * 3, t.h / 2 + 10 + pulse * 3, 0, 0, Math.PI * 2);
    ctx.stroke();

    // Outer rim.
    var rim = ctx.createLinearGradient(t.x, t.y - t.h / 2, t.x, t.y + t.h / 2);
    rim.addColorStop(0, "#ffffff");
    rim.addColorStop(1, "#c9d8e8");
    ctx.fillStyle = rim;
    ctx.beginPath();
    ctx.ellipse(t.x, t.y, t.w / 2, t.h / 2, 0, 0, Math.PI * 2);
    ctx.fill();

    // Inner bowl.
    var bowl = ctx.createLinearGradient(t.x, t.y - t.h / 2, t.x, t.y + t.h / 2);
    bowl.addColorStop(0, "#0c2034");
    bowl.addColorStop(0.55, "#123f5e");
    bowl.addColorStop(1, "#0d2b42");
    ctx.fillStyle = bowl;
    ctx.beginPath();
    ctx.ellipse(t.x, t.y + 2, t.w / 2 - 10, t.h / 2 - 8, 0, 0, Math.PI * 2);
    ctx.fill();

    // Animated water highlight.
    var water = ctx.createRadialGradient(t.x - t.w * 0.08, t.y + t.h * 0.08, 2, t.x, t.y + 3, t.w * 0.4);
    water.addColorStop(0, "rgba(113, 235, 255, 0.65)");
    water.addColorStop(0.55, "rgba(46, 146, 209, 0.22)");
    water.addColorStop(1, "rgba(12, 52, 82, 0)");
    ctx.fillStyle = water;
    ctx.beginPath();
    ctx.ellipse(t.x, t.y + 4, t.w / 2 - 12, t.h / 2 - 11, 0, 0, Math.PI * 2);
    ctx.fill();

    // Ripples.
    ctx.save();
    ctx.globalAlpha = 0.5;
    ctx.strokeStyle = "rgba(160, 245, 255, 0.5)";
    ctx.lineWidth = 1.4;
    for (var r = 0; r < 2; r++) {
      var phase = (elapsed * 0.7 + r * 0.5) % 1;
      ctx.beginPath();
      ctx.ellipse(t.x, t.y + 2, 10 + phase * (t.w * 0.36), 5 + phase * (t.h * 0.3), 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();

    // Progress ring around the bowl.
    var progress = state.targetHits ? clamp(state.hits / state.targetHits, 0, 1) : 0;
    var radius = Math.max(t.w, t.h) * 0.68;
    ctx.strokeStyle = "rgba(17, 32, 51, 0.28)";
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(t.x, t.y, radius, -Math.PI / 2, Math.PI * 1.5);
    ctx.stroke();
    if (progress > 0) {
      ctx.strokeStyle = "#35e2a0";
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.arc(t.x, t.y, radius, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * progress);
      ctx.stroke();
    }

    // Hit counter floating above the bowl.
    var label = state.hits + " / " + state.targetHits;
    ctx.font = "500 18px Ubuntu, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    var lw = ctx.measureText(label).width + 26;
    ctx.fillStyle = "rgba(8, 20, 34, 0.72)";
    roundRect(ctx, t.x - lw / 2, t.y - t.h / 2 - 46, lw, 30, 15);
    ctx.fill();
    ctx.strokeStyle = "rgba(160, 245, 255, 0.25)";
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = "rgba(230, 253, 255, 0.94)";
    ctx.fillText(label, t.x, t.y - t.h / 2 - 30);
    ctx.restore();
  };

  Renderer.prototype.drawCharacter = function (state) {
    var ctx = this.ctx;
    var c = state.level.character;
    var aim = state.aim;
    var scale = c.scale || 1;
    var bob = state.streaming ? Math.sin(state.elapsed * 14) * 1.5 : 0;
    var hipY = c.y - 120 * scale;

    ctx.save();

    // Contact shadow.
    ctx.fillStyle = "rgba(0, 0, 0, 0.32)";
    ctx.beginPath();
    ctx.ellipse(c.x, c.y + 2, 52 * scale, 10 * scale, 0, 0, Math.PI * 2);
    ctx.fill();

    // Legs.
    var legs = this.images.charBottom;
    if (legs) {
      var lw = 186 * 0.55 * scale;
      var lh = 356 * 0.55 * scale;
      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.rotate(UrinightPhysics.deg2rad(clamp(aim.angle * 0.06, -6, 6)));
      ctx.drawImage(legs, -lw * 0.5 + 3 * scale, -lh + 3 * scale, lw, lh);
      ctx.restore();
    } else {
      ctx.fillStyle = "#2c4a6b";
      roundRect(ctx, c.x - 28 * scale, c.y - 90 * scale, 56 * scale, 90 * scale, 18 * scale);
      ctx.fill();
    }

    // Upper body rotates so its head points along the aim vector.
    var body = this.images.charUpper;
    var rot = UrinightPhysics.deg2rad(90 + aim.angle);
    ctx.save();
    ctx.translate(c.x, hipY + bob);
    ctx.rotate(rot);
    if (body) {
      var bw = 226 * 0.55 * scale;
      var bh = 564 * 0.55 * scale;
      ctx.drawImage(body, -bw * 0.5, -bh * 0.92, bw, bh);
    } else {
      ctx.fillStyle = "#3e6d9a";
      roundRect(ctx, -24 * scale, -150 * scale, 48 * scale, 150 * scale, 22 * scale);
      ctx.fill();
    }
    ctx.restore();

    // Nozzle glow at the actual physics origin.
    var origin = UrinightPhysics.peeOrigin(c);
    var glow = ctx.createRadialGradient(origin.x, origin.y, 1, origin.x, origin.y, state.streaming ? 22 : 12);
    glow.addColorStop(0, state.streaming ? "rgba(255, 245, 160, 0.95)" : "rgba(126, 245, 200, 0.85)");
    glow.addColorStop(1, "rgba(126, 245, 200, 0)");
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(origin.x, origin.y, state.streaming ? 22 : 12, 0, Math.PI * 2);
    ctx.fill();

    if (!state.streaming) this.drawAimArrow(origin, aim);
    ctx.restore();
  };

  Renderer.prototype.drawAimArrow = function (origin, aim) {
    var ctx = this.ctx;
    var rad = UrinightPhysics.deg2rad(aim.angle);
    var len = 62 + aim.force * 104;
    var ex = origin.x + Math.cos(rad) * len;
    var ey = origin.y + Math.sin(rad) * len;

    ctx.save();
    ctx.strokeStyle = "rgba(134, 255, 213, 0.9)";
    ctx.lineWidth = 4;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(origin.x + Math.cos(rad) * 10, origin.y + Math.sin(rad) * 10);
    ctx.lineTo(ex, ey);
    ctx.stroke();

    ctx.translate(ex, ey);
    ctx.rotate(rad);
    ctx.fillStyle = "rgba(134, 255, 213, 0.95)";
    ctx.beginPath();
    ctx.moveTo(10, 0);
    ctx.lineTo(-8, 7);
    ctx.lineTo(-8, -7);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Power tick marks.
    ctx.save();
    ctx.translate(origin.x, origin.y);
    ctx.rotate(rad);
    ctx.fillStyle = "rgba(255, 255, 255, 0.5)";
    for (var i = 1; i <= 5; i++) {
      var d = 34 + i * 25;
      var active = aim.force * 5 >= i;
      ctx.globalAlpha = active ? 0.9 : 0.25;
      ctx.fillRect(d, -1.5, 9, 3);
    }
    ctx.restore();
  };

  Renderer.prototype.getPreview = function (state) {
    var key = [
      state.level.id,
      state.stats.concentration,
      state.stats.disposition,
      state.stats.pressure,
      state.aim.angle.toFixed(2),
      state.aim.force.toFixed(2),
      state.elapsed.toFixed(1)
    ].join("|");
    if (key === this.previewKey && this.preview) return this.preview;
    var origin = UrinightPhysics.peeOrigin(state.level.character);
    var shot = UrinightPhysics.simulateShot({
      origin: origin,
      toilet: state.level.toilet,
      obstacles: state.level.obstacles || [],
      angle: state.aim.angle,
      force: state.aim.force,
      concentration: state.stats.concentration,
      disposition: state.stats.disposition,
      pressure: 1,
      sweptMotion: false,
      motionTime: state.elapsed,
      recordPath: true
    });
    this.previewKey = key;
    this.preview = shot;
    return shot;
  };

  Renderer.prototype.drawAimPreview = function (state) {
    var shot = this.getPreview(state);
    if (!shot || !shot.path || shot.path.length < 2) return;
    var ctx = this.ctx;
    var path = shot.path;
    var color = shot.hit ? "rgba(92, 255, 187, 0.9)" : "rgba(210, 235, 255, 0.55)";
    ctx.save();
    for (var i = 4; i < path.length; i += 4) {
      var p = path[i];
      var a = 0.18 + 0.5 * (1 - i / path.length);
      ctx.globalAlpha = a;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, shot.hit ? 3.1 : 2.4, 0, Math.PI * 2);
      ctx.fill();
    }
    var end = path[path.length - 1];
    ctx.globalAlpha = 1;
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(end.x, end.y, shot.hit ? 10 : 6, 0, Math.PI * 2);
    ctx.stroke();
    if (shot.hit) {
      ctx.fillStyle = "rgba(92, 255, 187, 0.95)";
      ctx.beginPath();
      ctx.arc(end.x, end.y, 3, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  };

  Renderer.prototype.drawDrops = function (state) {
    var ctx = this.ctx;
    var drops = state.drops || [];
    var img = this.images.drop;
    ctx.save();
    for (var i = 0; i < drops.length; i++) {
      var d = drops[i];
      var speed = Math.hypot(d.vx, d.vy);
      var tx = d.x - (d.vx / (speed || 1)) * 12;
      var ty = d.y - (d.vy / (speed || 1)) * 12;
      ctx.strokeStyle = "rgba(255, 239, 128, 0.32)";
      ctx.lineWidth = 3;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.lineTo(d.x, d.y);
      ctx.stroke();

      ctx.globalCompositeOperation = "lighter";
      var g = ctx.createRadialGradient(d.x, d.y, 0, d.x, d.y, 9);
      g.addColorStop(0, "rgba(255, 244, 160, 0.55)");
      g.addColorStop(1, "rgba(255, 244, 160, 0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(d.x, d.y, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalCompositeOperation = "source-over";

      if (img) {
        ctx.drawImage(img, d.x - 9, d.y - 9, 18, 18);
      } else {
        ctx.fillStyle = "#ffe36e";
        ctx.beginPath();
        ctx.arc(d.x, d.y, 5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  };

  Renderer.prototype.drawParticles = function (state) {
    var ctx = this.ctx;
    var particles = state.particles || [];
    ctx.save();
    for (var i = 0; i < particles.length; i++) {
      var p = particles[i];
      var a = clamp(p.life / p.maxLife, 0, 1);
      ctx.globalAlpha = a;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * (0.6 + a * 0.6), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  };

  Renderer.prototype.drawVignette = function (state) {
    var ctx = this.ctx;
    var v = ctx.createRadialGradient(W / 2, H / 2, 280, W / 2, H / 2, 820);
    v.addColorStop(0, "rgba(0, 0, 0, 0)");
    v.addColorStop(1, "rgba(1, 6, 14, 0.46)");
    ctx.fillStyle = v;
    ctx.fillRect(0, 0, W, H);

    var top = ctx.createLinearGradient(0, 0, 0, 190);
    top.addColorStop(0, "rgba(2, 8, 18, 0.42)");
    top.addColorStop(1, "rgba(2, 8, 18, 0)");
    ctx.fillStyle = top;
    ctx.fillRect(0, 0, W, 190);

    var bottom = ctx.createLinearGradient(0, H - 100, 0, H);
    bottom.addColorStop(0, "rgba(2, 8, 18, 0)");
    bottom.addColorStop(1, "rgba(2, 8, 18, 0.34)");
    ctx.fillStyle = bottom;
    ctx.fillRect(0, H - 100, W, 100);
  };

  root.UrinightRender = Renderer;
})(typeof globalThis !== "undefined" ? globalThis : this);
