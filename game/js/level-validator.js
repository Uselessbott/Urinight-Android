/*
 * Urinight - level solvability validator
 * --------------------------------------
 * `validateLevel(levelConfig)` brute-forces the playable parameter space
 * (Concentration x Disposition x drag force x launch angle) and simulates the
 * real projectile integrator from physics.js. The toilet sensor is a rectangle;
 * obstacles, ground and moving platforms are all honoured. Pressure is tested
 * at its minimum (usually 1 = zero dispersion) which proves that at least one
 * exact, repeatable stream exists. Higher Pressure values still hit on the
 * centreline but add spread, so P=1 is the canonical proof.
 *
 * The generator calls this until it gets a PASS, automatically moving or
 * enlarging the toilet and simplifying obstacles when necessary.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory(require("./physics.js"));
  } else {
    root.UrinightValidator = factory(root.UrinightPhysics);
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (Physics) {
  "use strict";

  var FORCE_CANDIDATES = [1.0, 0.95, 0.85, 0.72, 0.58, 0.45, 0.34];

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

  function targetPoints(toilet) {
    var hw = toilet.w / 2;
    var hh = toilet.h / 2;
    return [
      { x: toilet.x, y: toilet.y, label: "center" },
      { x: toilet.x - hw * 0.45, y: toilet.y + hh * 0.25, label: "lower-left" },
      { x: toilet.x + hw * 0.45, y: toilet.y + hh * 0.25, label: "lower-right" },
      { x: toilet.x - hw * 0.35, y: toilet.y - hh * 0.35, label: "upper-left" },
      { x: toilet.x + hw * 0.35, y: toilet.y - hh * 0.35, label: "upper-right" }
    ];
  }

  /**
   * Values from min..max ordered by closeness to the level's *default* stat.
   * Validating near the default first means the reported proof uses settings a
   * player can actually start from, instead of always pinning every level to
   * the cheapest extreme (C=min, D=max).
   */
  function orderedRange(range, preferred) {
    var values = [];
    for (var v = range.min; v <= range.max; v++) values.push(v);
    var target = preferred == null ? range.default : preferred;
    target = clamp(Math.round(target == null ? (range.min + range.max) / 2 : target), range.min, range.max);
    values.sort(function (a, b) {
      var da = Math.abs(a - target);
      var db = Math.abs(b - target);
      if (da !== db) return da - db;
      return a - b;
    });
    return values;
  }

  function rangeOf(config, key) {
    var r = config.physics && config.physics[key];
    if (!r) return { min: 1, max: 10, default: 5 };
    return {
      min: clamp(Math.round(r.min == null ? 1 : r.min), 1, 10),
      max: clamp(Math.round(r.max == null ? 10 : r.max), 1, 10),
      default: r.default
    };
  }

  /**
   * Try one exact parameter combination. This is public because the in-game
   * "hint" badge and the report use it to re-check stored solutions.
   */
  function checkSolution(levelConfig, solution, options) {
    var opts = options || {};
    var origin = Physics.peeOrigin(levelConfig.character);
    var result = Physics.simulateShot({
      origin: origin,
      toilet: levelConfig.toilet,
      obstacles: levelConfig.obstacles || [],
      angle: solution.angle,
      force: solution.force,
      concentration: solution.concentration,
      disposition: solution.disposition,
      pressure: solution.pressure == null ? 1 : solution.pressure,
      sweptMotion: opts.useActualMotion ? false : true,
      recordPath: false
    });
    return {
      hit: result.hit,
      reason: result.reason,
      time: result.time,
      solution: solution
    };
  }

  /**
   * Main required function. Returns:
   * {
   *   solvable: boolean,
   *   solution: {...} | null,
   *   checks: number,
   *   reason: string
   * }
   */
  function validateLevel(levelConfig, options) {
    var opts = options || {};
    if (!levelConfig || !levelConfig.character || !levelConfig.toilet) {
      return { solvable: false, solution: null, checks: 0, reason: "malformed-level" };
    }
    var cRange = rangeOf(levelConfig, "concentration");
    var dRange = rangeOf(levelConfig, "disposition");
    var pRange = rangeOf(levelConfig, "pressure");
    var toilet = levelConfig.toilet;
    var obstacles = levelConfig.obstacles || [];
    var checks = 0;
    var maxChecks = opts.maxChecks || 60000;

    if (Math.abs(levelConfig.character.y - Physics.WORLD.groundY) > 1) {
      // Characters stand on the arena floor in this remake.
      levelConfig.character.y = Physics.WORLD.groundY;
    }
    var origin = Physics.peeOrigin(levelConfig.character);
    var points = targetPoints(toilet);

    // Prefer the level's default-ish stats (verified reachable by the
    // generator), then expand outward. Low concentration = low gravity = long
    // range; high disposition/force also produce long arcs. P=1 removes all
    // randomness, making the proof exactly repeatable.
    var cValues = orderedRange(cRange, cRange.default);
    var dValues = orderedRange(dRange, dRange.default);
    for (var ci = 0; ci < cValues.length; ci++) {
      var c = cValues[ci];
      for (var di = 0; di < dValues.length; di++) {
        var d = dValues[di];
        for (var f = 0; f < FORCE_CANDIDATES.length; f++) {
          var force = FORCE_CANDIDATES[f];
          var gravity = Physics.gravityFor(c);
          var speed = Physics.speedFor(d, force);
          if (!isFinite(gravity) || !isFinite(speed) || speed <= 0) continue;

          for (var t = 0; t < points.length; t++) {
            var angles = Physics.solveAngles(origin, points[t], gravity, speed);
            for (var a = 0; a < angles.length; a++) {
              var baseAngle = angles[a];
              var offsets = [0, -0.3, 0.3];
              for (var o = 0; o < offsets.length; o++) {
                var angle = baseAngle + offsets[o];
                if (angle > 8 || angle < -88) continue;
                checks++;
                var shot = Physics.simulateShot({
                  origin: origin,
                  toilet: toilet,
                  obstacles: obstacles,
                  angle: angle,
                  force: force,
                  concentration: c,
                  disposition: d,
                  pressure: pRange.min,
                  sweptMotion: true,
                  recordPath: false
                });
                if (shot.hit) {
                  return {
                    solvable: true,
                    solution: {
                      concentration: c,
                      disposition: d,
                      pressure: pRange.min,
                      force: force,
                      angle: Number(angle.toFixed(3)),
                      target: points[t].label,
                      time: Number(shot.time.toFixed(3))
                    },
                    checks: checks,
                    reason: "hit",
                    pressureNote: pRange.min === 1
                      ? "Pressure=1 gives a deterministic stream; every droplet follows the proven centreline."
                      : "Pressure minimum used for the proof."
                  };
                }
                if (checks >= maxChecks) {
                  return { solvable: false, solution: null, checks: checks, reason: "check-budget" };
                }
              }
            }
          }
        }
      }
    }

    return { solvable: false, solution: null, checks: checks, reason: "no-ballistic-path" };
  }

  return {
    FORCE_CANDIDATES: FORCE_CANDIDATES,
    targetPoints: targetPoints,
    checkSolution: checkSolution,
    validateLevel: validateLevel
  };
});
