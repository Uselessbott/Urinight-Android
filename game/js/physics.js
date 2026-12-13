/*
 * Urinight - deterministic projectile physics
 * -------------------------------------------
 * This module is a direct port of the Godot 3 physics used by the original
 * project (scenes/inst/Piss.gd + PissSpawner.gd):
 *
 *   impulse = polar2cartesian(force * disps, deg2rad(angle +/- pressure))
 *   gravity = 980 * salt
 *
 * In the remake the three original level constants are player-tunable:
 *   salt       -> Concentration (gravity / fall speed)
 *   disps      -> Disposition   (launch speed / distance)
 *   pressure   -> Pressure      (angular dispersion of the stream)
 *
 * The code is deliberately dependency-free and works both in the browser
 * (window.UrinightPhysics) and in Node (module.exports) so that the level
 * validator and the game run the *same* mathematics.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.UrinightPhysics = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  var WORLD = Object.freeze({
    width: 1280,
    height: 720,
    groundY: 690,
    uiSafeTop: 104
  });

  // Original Godot scene values, rescaled for the 1280x720 landscape arena.
  var GRAVITY_BASE = 980;          // px / s^2 at Concentration 1.0
  var CONCENTRATION_BASE = 0.45;   // gravity multiplier floor
  var CONCENTRATION_STEP = 0.11;   // added per Concentration step (1..10)
  var SPEED_BASE = 220;            // px / s at Disposition 1, force 1
  var SPEED_PER_DISPOSITION = 72;  // added per Disposition step (1..10)
  var PRESSURE_STEP_DEG = 0.85;    // half-angle of the spray cone per step
  var FORCE_MIN = 0.32;
  var FORCE_MAX = 1.0;
  var DROP_RADIUS = 5.1;           // matches CircleShape2D radius in Piss.tscn
  var FIXED_DT = 1 / 120;          // shared simulation step (game + validator)

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function deg2rad(d) { return d * Math.PI / 180; }
  function rad2deg(r) { return r * 180 / Math.PI; }

  /** Gravity in px/s^2 for a Concentration step in 1..10. */
  function gravityFor(concentration) {
    return GRAVITY_BASE * (CONCENTRATION_BASE + CONCENTRATION_STEP * (clamp(concentration, 1, 10) - 1));
  }

  /** Launch speed in px/s. `force` is the drag-power multiplier (0.32..1). */
  function speedFor(disposition, force) {
    var base = SPEED_BASE + SPEED_PER_DISPOSITION * (clamp(disposition, 1, 10) - 1);
    return base * clamp(force, FORCE_MIN, FORCE_MAX);
  }

  /** Maximum angular deviation of a droplet, in degrees. Pressure 1 = laser. */
  function spreadFor(pressure) {
    return Math.max(0, (clamp(pressure, 1, 10) - 1) * PRESSURE_STEP_DEG);
  }

  /** The pelvis/nozzle point. Character.y is the character's feet. */
  function peeOrigin(character) {
    var s = character.scale || 1;
    return {
      x: character.x + 12 * s,
      y: character.y - 124 * s
    };
  }

  function rectBounds(r) {
    return {
      left: r.x - r.w / 2,
      right: r.x + r.w / 2,
      top: r.y - r.h / 2,
      bottom: r.y + r.h / 2
    };
  }

  function pointInRect(px, py, r) {
    return px >= r.x - r.w / 2 && px <= r.x + r.w / 2 &&
           py >= r.y - r.h / 2 && py <= r.y + r.h / 2;
  }

  function pointInCircle(px, py, c) {
    var dx = px - c.x, dy = py - c.y;
    return dx * dx + dy * dy <= c.r * c.r;
  }

  /** Segment vs axis-aligned, centre-anchored rectangle (slab method). */
  function segmentIntersectsRect(x1, y1, x2, y2, r) {
    var b = rectBounds(r);
    if (pointInRect(x1, y1, r) || pointInRect(x2, y2, r)) return true;

    var dx = x2 - x1, dy = y2 - y1;
    var tmin = 0, tmax = 1;

    // X slab
    if (Math.abs(dx) < 1e-9) {
      if (x1 < b.left || x1 > b.right) return false;
    } else {
      var tx1 = (b.left - x1) / dx;
      var tx2 = (b.right - x1) / dx;
      if (tx1 > tx2) { var tmp = tx1; tx1 = tx2; tx2 = tmp; }
      tmin = Math.max(tmin, tx1);
      tmax = Math.min(tmax, tx2);
      if (tmin > tmax) return false;
    }

    // Y slab
    if (Math.abs(dy) < 1e-9) {
      if (y1 < b.top || y1 > b.bottom) return false;
    } else {
      var ty1 = (b.top - y1) / dy;
      var ty2 = (b.bottom - y1) / dy;
      if (ty1 > ty2) { var tmp2 = ty1; ty1 = ty2; ty2 = tmp2; }
      tmin = Math.max(tmin, ty1);
      tmax = Math.min(tmax, ty2);
      if (tmin > tmax) return false;
    }

    return tmax >= 0 && tmin <= 1;
  }

  /** Segment vs circle, including the case where the segment starts inside. */
  function segmentIntersectsCircle(x1, y1, x2, y2, c) {
    var dx = x2 - x1, dy = y2 - y1;
    var fx = x1 - c.x, fy = y1 - c.y;
    var a = dx * dx + dy * dy;
    if (a < 1e-9) return fx * fx + fy * fy <= c.r * c.r;
    var b = 2 * (fx * dx + fy * dy);
    var cc = fx * fx + fy * fy - c.r * c.r;
    var disc = b * b - 4 * a * cc;
    if (disc < 0) return false;
    disc = Math.sqrt(disc);
    var t1 = (-b - disc) / (2 * a);
    var t2 = (-b + disc) / (2 * a);
    return (t1 >= 0 && t1 <= 1) || (t2 >= 0 && t2 <= 1) || (t1 < 0 && t2 > 1);
  }

  /** Position of a moving obstacle at level-time t (seconds). */
  function obstacleAt(obstacle, t) {
    if (!obstacle.motion) return obstacle;
    var m = obstacle.motion;
    var phase = (m.phase || 0) * Math.PI * 2;
    var offset = Math.sin((t / Math.max(0.1, m.period)) * Math.PI * 2 + phase) * m.amplitude;
    var copy = {};
    for (var k in obstacle) if (Object.prototype.hasOwnProperty.call(obstacle, k)) copy[k] = obstacle[k];
    if (m.axis === "y") copy.y = obstacle.y + offset;
    else copy.x = obstacle.x + offset;
    return copy;
  }

  /**
   * Conservative shape used by the validator: the full swept volume of a
   * moving obstacle. A trajectory that clears this shape is safe regardless of
   * when the player fires. This is what makes the solvability proof robust.
   */
  function sweptObstacle(obstacle) {
    if (!obstacle.motion) return obstacle;
    var copy = {};
    for (var k in obstacle) if (Object.prototype.hasOwnProperty.call(obstacle, k)) copy[k] = obstacle[k];
    if (obstacle.type === "circle") {
      copy.r = obstacle.r + obstacle.motion.amplitude;
    } else if (obstacle.motion.axis === "y") {
      copy.h = obstacle.h + obstacle.motion.amplitude * 2;
    } else {
      copy.w = obstacle.w + obstacle.motion.amplitude * 2;
    }
    return copy;
  }

  /** Create a droplet using the original impulse model. */
  function createDrop(origin, angleDeg, force, concentration, disposition, pressure, rng) {
    var random = rng || Math.random;
    var spread = spreadFor(pressure);
    var angle = angleDeg + (random() * 2 - 1) * spread;
    var rad = deg2rad(angle);
    var speed = speedFor(disposition, force);
    return {
      x: origin.x,
      y: origin.y,
      vx: Math.cos(rad) * speed,
      vy: Math.sin(rad) * speed,
      age: 0,
      angle: angle,
      speed: speed,
      concentration: concentration
    };
  }

  /** One semi-implicit Euler step, identical in game and validator. */
  function stepDrop(drop, dt) {
    drop.vy += gravityFor(drop.concentration) * dt;
    drop.x += drop.vx * dt;
    drop.y += drop.vy * dt;
    drop.age += dt;
  }

  /**
   * Solve the ballistic equation for the two launch angles that pass through
   * `target`. Returns screen-space angles in degrees (negative = upwards).
   *
   *   y_up = x*tan(a) - g*x^2 / (2*v^2*cos^2(a))
   *
   * With t = tan(a), this becomes a quadratic:
   *   A*t^2 - dx*t + (dyUp + A) = 0,  A = g*dx^2 / (2*v^2)
   */
  function solveAngles(origin, target, gravity, speed) {
    var dx = target.x - origin.x;
    var dyUp = origin.y - target.y;
    if (Math.abs(dx) < 1) return [];
    if (dx < 0) {
      // Mirror horizontally; all generated levels face right, but keep the
      // helper general so future levels can be mirrored.
      var mirrored = solveAngles({ x: 0, y: origin.y }, { x: -dx, y: target.y }, gravity, speed);
      return mirrored.map(function (a) { return 180 - a; });
    }
    if (speed <= 0) return [];
    var A = gravity * dx * dx / (2 * speed * speed);
    if (A < 1e-7) {
      var linear = Math.atan2(-dyUp, dx);
      return [rad2deg(linear)];
    }
    var disc = dx * dx - 4 * A * (dyUp + A);
    if (disc < 0) return [];
    var root = Math.sqrt(disc);
    var t1 = (dx - root) / (2 * A);
    var t2 = (dx + root) / (2 * A);
    var a1 = -rad2deg(Math.atan(t1));
    var a2 = -rad2deg(Math.atan(t2));
    var out = [];
    if (isFinite(a1)) out.push(a1);
    if (isFinite(a2) && Math.abs(a2 - a1) > 1e-5) out.push(a2);
    return out;
  }

  /**
   * Simulate one droplet. This is the canonical "does it hit?" function used
   * by both gameplay and the level validator.
   *
   * options:
   *   recordPath       collect points for the aim preview
   *   sweptMotion      use the conservative swept boxes for moving obstacles
   *   ignoreObstacles  validator escape hatch (not used for final proof)
   */
  function simulateShot(options) {
    var origin = options.origin;
    var toilet = options.toilet;
    var groundY = options.groundY == null ? WORLD.groundY : options.groundY;
    var dt = options.dt || FIXED_DT;
    var maxTime = options.maxTime || 7;
    var obstacles = options.obstacles || [];
    var drop = createDrop(
      origin,
      options.angle,
      options.force,
      options.concentration,
      options.disposition,
      options.pressure == null ? 1 : options.pressure,
      options.rng
    );
    var path = options.recordPath ? [{ x: drop.x, y: drop.y }] : null;
    var stepIndex = 0;
    var useSwept = options.sweptMotion !== false;
    var motionTime = options.motionTime || 0;

    while (drop.age < maxTime) {
      var prevX = drop.x, prevY = drop.y;
      stepDrop(drop, dt);
      stepIndex++;

      // The toilet sensor is checked first: a droplet entering the bowl is a
      // hit even if the bowl is close to the ground.
      if (segmentIntersectsRect(prevX, prevY, drop.x, drop.y, toilet)) {
        if (path) path.push({ x: drop.x, y: drop.y });
        return { hit: true, reason: "toilet", time: drop.age, path: path, drop: drop };
      }

      for (var i = 0; i < obstacles.length; i++) {
        var obs = useSwept
          ? sweptObstacle(obstacles[i])
          : obstacleAt(obstacles[i], motionTime + drop.age);
        if (obs.type === "circle") {
          if (segmentIntersectsCircle(prevX, prevY, drop.x, drop.y, obs)) {
            if (path) path.push({ x: drop.x, y: drop.y });
            return { hit: false, reason: "obstacle", time: drop.age, path: path, drop: drop };
          }
        } else if (segmentIntersectsRect(prevX, prevY, drop.x, drop.y, obs)) {
          if (path) path.push({ x: drop.x, y: drop.y });
          return { hit: false, reason: "obstacle", time: drop.age, path: path, drop: drop };
        }
      }

      // Droplet radius against the ground line.
      if (drop.y + DROP_RADIUS >= groundY) {
        if (path) path.push({ x: drop.x, y: drop.y });
        return { hit: false, reason: "ground", time: drop.age, path: path, drop: drop };
      }

      if (drop.x < -60 || drop.x > WORLD.width + 60 || drop.y < -400 || drop.y > WORLD.height + 80) {
        if (path) path.push({ x: drop.x, y: drop.y });
        return { hit: false, reason: "out", time: drop.age, path: path, drop: drop };
      }

      if (path && stepIndex % 2 === 0) path.push({ x: drop.x, y: drop.y });
    }

    return { hit: false, reason: "timeout", time: drop.age, path: path, drop: drop };
  }

  return {
    WORLD: WORLD,
    GRAVITY_BASE: GRAVITY_BASE,
    FIXED_DT: FIXED_DT,
    FORCE_MIN: FORCE_MIN,
    FORCE_MAX: FORCE_MAX,
    DROP_RADIUS: DROP_RADIUS,
    clamp: clamp,
    deg2rad: deg2rad,
    rad2deg: rad2deg,
    gravityFor: gravityFor,
    speedFor: speedFor,
    spreadFor: spreadFor,
    peeOrigin: peeOrigin,
    rectBounds: rectBounds,
    pointInRect: pointInRect,
    pointInCircle: pointInCircle,
    segmentIntersectsRect: segmentIntersectsRect,
    segmentIntersectsCircle: segmentIntersectsCircle,
    obstacleAt: obstacleAt,
    sweptObstacle: sweptObstacle,
    createDrop: createDrop,
    stepDrop: stepDrop,
    solveAngles: solveAngles,
    simulateShot: simulateShot
  };
});
