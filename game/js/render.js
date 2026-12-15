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

  // Aim arrow geometry. The length encodes launch power, and the same numbers
  // are used by the input code to turn a drag along the arrow into a force.
  var ARROW_BASE = 62;
  var ARROW_SPAN = 104;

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
    var level = state.level;
    var bg = this.images[level.background] || this.images.bathroom;
    this.cover(bg, 1);
  };

  Renderer.prototype.drawGround = function (state) {
    var ctx = this.ctx;
    var level = state.level;
    var g = ctx.createLinearGradient(0, GROUND - 6, 0, H);
    if (level.theme === "forest") {
      g.addColorStop(0, "rgba(11, 31, 22, 0)");
      g.addColorStop(0.35, "rgba(7, 23, 16, 0.55)");
      g.addColorStop(1, "rgba(4, 14, 10, 0.9)");
    } else if (level.theme === "moon") {
      g.addColorStop(0, "rgba(20, 21, 40, 0)");
      g.addColorStop(0.35, "rgba(14, 15, 30, 0.55)");
      g.addColorStop(1, "rgba(6, 7, 16, 0.9)");
    } else {
      g.addColorStop(0, "rgba(10, 24, 37, 0)");
      g.addColorStop(0.35, "rgba(6, 18, 29, 0.55)");
      g.addColorStop(1, "rgba(3, 11, 18, 0.9)");
    }
    ctx.fillStyle = g;
    ctx.fillRect(0, GROUND - 6, W, H - GROUND + 6);

    ctx.strokeStyle = "rgba(0, 0, 0, 0.35)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, GROUND - 6);
    ctx.lineTo(W, GROUND - 6);
    ctx.stroke();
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

    ctx.save();
    if (img) {
      // Draw the original sprite only (no added rings/counters/overlays).
      // Scale is based on the level's toilet rect so placement stays diverse.
      var iw = level.theme === "moon" ? Math.max(t.w * 2.0, t.h * 2.3) : t.w * 1.78;
      var ih = iw * (img.height / img.width);
      var ix = t.x - iw / 2;
      var iy = t.y - ih * 0.56;
      ctx.globalAlpha = 0.98;
      ctx.drawImage(img, ix, iy, iw, ih);
      ctx.globalAlpha = 1;
    } else {
      // Fallback: simple neutral target silhouette (no glowing reticle).
      ctx.fillStyle = "rgba(235, 242, 248, 0.92)";
      ctx.beginPath();
      ctx.ellipse(t.x, t.y, t.w / 2, t.h / 2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "rgba(30, 45, 60, 0.35)";
      ctx.lineWidth = 2;
      ctx.stroke();
    }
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

  Renderer.prototype.arrowBase = function () { return ARROW_BASE; };
  Renderer.prototype.arrowSpan = function () { return ARROW_SPAN; };
  Renderer.prototype.arrowLength = function (force) {
    return ARROW_BASE + clamp(force, 0, 1) * ARROW_SPAN;
  };
  Renderer.prototype.arrowHeadLength = function (force) {
    var span = UrinightPhysics.FORCE_MAX - UrinightPhysics.FORCE_MIN;
    var t = clamp((force - UrinightPhysics.FORCE_MIN) / span, 0, 1);
    return 34 + t * 10;
  };

  /*
   * The arrow is the aiming reticle *and* the power grip:
   *  - it starts at the nozzle and points exactly where the stream will go;
   *  - its length, head size and colour encode power;
   *  - dragging it adjusts force only (handled in main.js).
   * It is deliberately thick so it is easy to grab on a phone.
   */
  Renderer.prototype.drawAimArrow = function (origin, aim) {
    var ctx = this.ctx;
    var rad = UrinightPhysics.deg2rad(aim.angle);
    var ux = Math.cos(rad), uy = Math.sin(rad);
    var len = this.arrowLength(aim.force);
    var startX = origin.x + ux * 6;
    var startY = origin.y + uy * 6;
    var tipX = origin.x + ux * len;
    var tipY = origin.y + uy * len;
    var t = clamp((aim.force - 0.32) / 0.68, 0, 1);
    var endR = Math.round(lerp(126, 255, t));
    var endG = Math.round(lerp(245, 214, t));
    var endB = Math.round(lerp(200, 120, t));

    // The head grows with power; the shaft stops under it so every round cap
    // stays hidden and the very point of the arrow is the measured tip.
    var headLen = this.arrowHeadLength(aim.force);
    var headHalf = 28 + t * 8;
    var shaftLen = Math.max(0, len - headLen + 10);
    var shaftX = origin.x + ux * shaftLen;
    var shaftY = origin.y + uy * shaftLen;

    ctx.save();
    ctx.lineCap = "round";

    // Soft halo.
    ctx.strokeStyle = "rgba(126, 245, 200, 0.15)";
    ctx.lineWidth = 46;
    ctx.beginPath();
    ctx.moveTo(startX, startY);
    ctx.lineTo(shaftX, shaftY);
    ctx.stroke();

    // Dark outline keeps the arrow readable over every background.
    ctx.strokeStyle = "rgba(4, 20, 18, 0.55)";
    ctx.lineWidth = 30;
    ctx.beginPath();
    ctx.moveTo(startX, startY);
    ctx.lineTo(shaftX, shaftY);
    ctx.stroke();

    // Shaft: teal at low power, warm gold at full power.
    var shaft = ctx.createLinearGradient(startX, startY, tipX, tipY);
    shaft.addColorStop(0, "rgba(126, 245, 200, 0.95)");
    shaft.addColorStop(1, "rgba(" + endR + ", " + endG + ", " + endB + ", 0.95)");
    ctx.strokeStyle = shaft;
    ctx.lineWidth = 20;
    ctx.beginPath();
    ctx.moveTo(startX, startY);
    ctx.lineTo(shaftX, shaftY);
    ctx.stroke();

    // Inner highlight gives the shaft a rounded, grip-able look.
    ctx.strokeStyle = "rgba(255, 255, 255, 0.35)";
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(startX, startY);
    ctx.lineTo(shaftX, shaftY);
    ctx.stroke();

    // Big arrow head; its point sits exactly at the measured tip.
    ctx.translate(tipX, tipY);
    ctx.rotate(rad);

    ctx.fillStyle = "rgba(4, 20, 18, 0.55)";
    ctx.beginPath();
    ctx.moveTo(5, 0);
    ctx.lineTo(-headLen - 6, headHalf + 9);
    ctx.lineTo(-headLen - 6, -headHalf - 9);
    ctx.closePath();
    ctx.fill();

    var head = ctx.createLinearGradient(-headLen - 6, 0, 5, 0);
    head.addColorStop(0, "rgba(126, 245, 200, 0.98)");
    head.addColorStop(1, "rgba(" + endR + ", " + endG + ", " + endB + ", 0.98)");
    ctx.fillStyle = head;
    ctx.beginPath();
    ctx.moveTo(1, 0);
    ctx.lineTo(-headLen - 2, headHalf);
    ctx.lineTo(-headLen - 2, -headHalf);
    ctx.closePath();
    ctx.fill();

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
