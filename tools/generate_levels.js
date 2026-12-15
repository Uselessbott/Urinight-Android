#!/usr/bin/env node
/*
 * Urinight - level generator + mandatory solvability proof
 * ---------------------------------------------------------
 * Run with:  node tools/generate_levels.js
 *
 * For every level the script:
 *   1. builds a deterministic arena from a seeded PRNG (reproducible output)
 *   2. calls validateLevel() which simulates the real projectile physics
 *   3. if unsolvable, automatically moves/enlarges the toilet, lowers or
 *      removes obstacles, then retries
 *   4. writes game/levels.json, game/js/levels-data.js and a human-readable
 *      levels.validation.log
 *
 * The process exits non-zero if a single level cannot be proven solvable.
 */
"use strict";

const fs = require("fs");
const path = require("path");
const Physics = require("../game/js/physics.js");
const Validator = require("../game/js/level-validator.js");

const ROOT = path.resolve(__dirname, "..");
const LEVEL_COUNT = 150;
const GROUND = Physics.WORLD.groundY;

const BATHROOM_NAMES = [
  "Morning Relief", "Marble Rush", "Steamy Start", "Towel Trouble", "Tap Dance",
  "Brush By", "Soap Sprint", "Mirror Aim", "Ceramic Curve", "Bathroom Break",
  "Plumbing Lesson", "Water Pressure", "Sink or Swim", "Porcelain Path", "Shower Thought",
  "Toothbrush Timing", "Drain the Pain", "Tile Trial", "Loo Lullaby", "Flush Forward",
  "Bubble Trouble", "Rinse and Repeat", "Slippery Slope", "Cabinet Clearance", "Mint Condition",
  "Glass Half Full", "Rubber Duck", "Steam Rising", "Bath Mat Bounce", "Last Drop"
];

const FOREST_NAMES = [
  "Wilderness Break", "Leaf It Be", "Bark and Bite", "Mossy Aim", "Fern Gully",
  "Canopy Curve", "Pine Pitch", "Beaver Dam", "River Bend", "Mushroom Mile",
  "Clearing Shot", "Thicket Trick", "Root Canal", "Fallen Log", "Bushwhacker",
  "Deer Trail", "Acorn Arc", "Woodland Whiz", "Sap Time", "Branch Manager",
  "Forest Floor", "Campfire Call", "Trail Mix", "Oak Alley", "Cedar Swing",
  "Birch Please", "Puddle Jump", "Grove Groove", "Stump Session", "Wild Fern",
  "Nettle Nudge", "Clover Cover", "Moss Boss", "Pebble Path", "Stream Line",
  "Valley Vault", "Ridge Runner", "Twig Snapper", "Bramble Ramble", "Thornfield",
  "Pinecone Pop", "Dew Drop", "Canopy Climb", "Ranger's Rest", "Woodpecker Watch",
  "Beetle Break", "Squirrel Scout", "Hidden Hollow", "Ancient Arc", "Last Leaf"
];

const MOON_NAMES = [
  "Lunar Leak", "Crater Control", "Moon Shot", "Gravity Games", "Sea of Relief",
  "Apollo Aim", "Star Spray", "Orbit Break", "Cosmic Curve", "Rocket Relief",
  "Meteor Miss", "Comet Tail", "Nebula Nudge", "Satellite Stream", "Zero-G Whiz",
  "Space Race", "Galaxy Gulch", "Titanium Tank", "Asteroid Arc", "Eclipse Aim",
  "Lunar Loo", "Dust Devil", "Mare Marathon", "Tranquility Test", "Crater Lake",
  "Moonwalk", "Stardust Stream", "Rover Route", "Mission Control", "Launch Window",
  "Gravity Well", "Solar Wind", "Meteor Shower", "Orbital Decay", "Celestial Aim",
  "Deep Space Drip", "Lunar Eclipse", "Rille Runner", "Regolith Run", "Impact Zone",
  "Crater Hop", "Far Side", "New Moon", "Full Moon", "Blue Moon",
  "Harvest Moon", "Moonrise", "Moonbeam", "Moonstone", "Lunacy",
  "Selenite Shot", "Space Station", "Docking Bay", "Airlock Aim", "Payload",
  "Perigee", "Apogee", "Escape Velocity", "Trajectory", "Gravity Assist",
  "Slingshot", "Mare Nubium", "Mare Imbrium", "Mare Serenitatis", "Oceanus Procellarum",
  "Tycho Target", "Copernicus Curve", "Kepler Crater", "Aristarchus Arc", "Mons Huygens"
];

const THEME_INFO = {
  bathroom: { names: BATHROOM_NAMES, background: "bathroom", toilet: "toilet" },
  forest: { names: FOREST_NAMES, background: "forest", toilet: "bush" },
  moon: { names: MOON_NAMES, background: "moon", toilet: "crater" }
};

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeRng(seed) {
  const r = mulberry32(seed);
  return {
    next: r,
    range(lo, hi) { return lo + (hi - lo) * r(); },
    int(lo, hi) { return Math.floor(lo + (hi - lo + 1) * r()); },
    pick(arr) { return arr[Math.floor(r() * arr.length)]; },
    chance(p) { return r() < p; }
  };
}

function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
function round1(v) { return Math.round(v * 10) / 10; }

function rect(x, y, w, h, visual, motion) {
  const o = { type: "rect", x: round1(x), y: round1(y), w: round1(w), h: round1(h), visual: visual || "wall" };
  if (motion) o.motion = motion;
  return o;
}

function circle(x, y, r, visual, motion) {
  const o = { type: "circle", x: round1(x), y: round1(y), r: round1(r), visual: visual || "rock" };
  if (motion) o.motion = motion;
  return o;
}

function overlapsRect(a, b, pad) {
  pad = pad || 0;
  return Math.abs(a.x - b.x) * 2 < a.w + b.w + pad * 2 &&
         Math.abs(a.y - b.y) * 2 < a.h + b.h + pad * 2;
}

function overlapsCircleRect(c, r, pad) {
  pad = pad || 0;
  const nx = clamp(c.x, r.x - r.w / 2, r.x + r.w / 2);
  const ny = clamp(c.y, r.y - r.h / 2, r.y + r.h / 2);
  return Math.hypot(c.x - nx, c.y - ny) < c.r + pad;
}

function obstacleHitsToilet(obs, toilet) {
  if (obs.type === "circle") return overlapsCircleRect(obs, toilet, 26);
  return overlapsRect(obs, toilet, 26);
}

function looksClear(obs, char, toilet, origin) {
  if (obstacleHitsToilet(obs, toilet)) return false;
  if (obs.type === "circle") {
    if (Math.hypot(obs.x - origin.x, obs.y - origin.y) < obs.r + 70) return false;
  } else {
    if (Math.hypot(obs.x - char.x, obs.y - char.y) < Math.max(obs.w, obs.h) / 2 + 90) return false;
  }
  return true;
}

function difficultyFor(id) {
  if (id <= 30) return "easy";
  if (id <= 80) return "medium";
  if (id <= 120) return "hard";
  return "expert";
}

function themeFor(id) {
  // Cycle themes across tiers so visuals stay varied (bathroom/forest/moon).
  if (id <= 30) return "bathroom";
  if (id <= 55) return "forest";
  if (id <= 80) return "bathroom";
  if (id <= 100) return "moon";
  if (id <= 120) return "forest";
  if (id <= 135) return "moon";
  return "bathroom";
}

function buildBaseLevel(id) {
  const rng = makeRng(0x5eed0000 + id * 7919);
  const difficulty = difficultyFor(id);
  const theme = themeFor(id);
  const tierIndex = id - (difficulty === "easy" ? 1 : difficulty === "medium" ? 31 : difficulty === "hard" ? 81 : 121);

  let charX, toiletX, toiletY, toiletW, toiletH, patience, targetHits, missLimit, maxDrops;
  let cMin, cMax, dMin, dMax, pMax;

  if (difficulty === "easy") {
    charX = 170 + rng.range(0, 140);
    toiletX = 620 + rng.range(0, 220);
    toiletY = 500 + rng.range(0, 110);
    toiletW = 220 + rng.range(0, 100);
    toiletH = 118 + rng.range(0, 36);
    patience = 45 + rng.range(0, 15); // 45-60
    targetHits = 8 + (id % 5);
    missLimit = 8 + (id % 3);
    maxDrops = targetHits + 14;
    cMin = 1; cMax = 10; dMin = 2; dMax = 10; pMax = 10;
  } else if (difficulty === "medium") {
    charX = 150 + rng.range(0, 170);
    toiletX = 760 + rng.range(0, 280);
    toiletY = 430 + rng.range(0, 170);
    toiletW = 150 + rng.range(0, 80);
    toiletH = 86 + rng.range(0, 38);
    patience = 30 + rng.range(0, 15); // 30-45
    targetHits = 12 + (id % 5);
    missLimit = 5 + (id % 3);
    maxDrops = targetHits + 12;
    cMin = 1; cMax = 10; dMin = 3; dMax = 10; pMax = 8;
  } else if (difficulty === "hard") {
    charX = 140 + rng.range(0, 190);
    toiletX = 900 + rng.range(0, 260);
    toiletY = 390 + rng.range(0, 200);
    toiletW = 110 + rng.range(0, 60);
    toiletH = 70 + rng.range(0, 32);
    patience = 20 + rng.range(0, 10); // 20-30
    targetHits = 16 + (id % 7);
    missLimit = 3 + (id % 3);
    maxDrops = targetHits + 10;
    cMin = 1; cMax = 10; dMin = 4; dMax = 10; pMax = 6;
  } else {
    // Expert
    charX = 130 + rng.range(0, 200);
    toiletX = 980 + rng.range(0, 200);
    toiletY = 360 + rng.range(0, 240);
    toiletW = 96 + rng.range(0, 48);
    toiletH = 62 + rng.range(0, 28);
    patience = 12 + rng.range(0, 13); // 12-25
    targetHits = 18 + (id % 7);
    missLimit = 2 + (id % 2);
    maxDrops = targetHits + 9;
    cMin = 1; cMax = 10; dMin = 5; dMax = 10; pMax = 5;
  }

  // Keep the bowl inside the arena and above the floor (varied elevations).
  var minY = difficulty === "easy" ? 430 : (difficulty === "medium" ? 360 : 320);
  toiletY = clamp(toiletY, minY, GROUND - toiletH / 2 - 8);
  var minGap = difficulty === "easy" ? 320 : (difficulty === "medium" ? 360 : 420);
  toiletX = clamp(toiletX, charX + minGap, Physics.WORLD.width - toiletW / 2 - 24);

  const character = { x: round1(charX), y: GROUND, scale: 1 };
  const toilet = {
    x: round1(toiletX),
    y: round1(toiletY),
    w: round1(toiletW),
    h: round1(toiletH),
    visual: THEME_INFO[theme].toilet
  };
  const origin = Physics.peeOrigin(character);
  const dx = toilet.x - character.x;

  const obstacles = [];

  function pushObstacle(obs) {
    if (looksClear(obs, character, toilet, origin)) obstacles.push(obs);
  }

  if (difficulty === "easy") {
    // A decorative low rock/bush near the floor. It cannot block a sensible arc.
    if (id % 3 === 0) {
      const x = charX + dx * rng.range(0.4, 0.7);
      const y = GROUND - 12;
      const r = rng.range(18, 30);
      pushObstacle(circle(x, y, r, theme === "bathroom" ? "rock" : theme === "forest" ? "bush" : "crater"));
    }
  } else if (difficulty === "medium") {
    // One ground wall forces the player to find a higher arc.
    const wallHeight = 100 + rng.range(0, 130);
    const wallWidth = 32 + rng.range(0, 22);
    const wallX = charX + dx * rng.range(0.32, 0.48);
    pushObstacle(rect(wallX, GROUND - wallHeight / 2, wallWidth, wallHeight,
      theme === "forest" ? "trunk" : theme === "moon" ? "ridge" : "wall"));

    // Sometimes a floating obstacle creates a gap above the wall.
    if (id % 2 === 0) {
      const w = 80 + rng.range(0, 100);
      const h = 24 + rng.range(0, 20);
      const y = 320 + rng.range(0, 140);
      const x = charX + dx * rng.range(0.58, 0.74);
      pushObstacle(rect(x, y, w, h, theme === "forest" ? "platform" : theme === "moon" ? "platform" : "glass"));
    }
  } else {
    // Hard/Expert: tall cliff + floating block + a genuinely moving platform.
    const wallHeight = 170 + rng.range(0, 170) + (difficulty === "expert" ? 30 : 0);
    const wallWidth = 38 + rng.range(0, 28);
    const wallX = charX + dx * rng.range(0.28, 0.46);
    pushObstacle(rect(wallX, GROUND - wallHeight / 2, wallWidth, wallHeight,
      theme === "forest" ? "trunk" : theme === "moon" ? "ridge" : "wall"));

    const fw = 90 + rng.range(0, 110);
    const fh = 24 + rng.range(0, 20);
    pushObstacle(rect(charX + dx * rng.range(0.52, 0.72), 330 + rng.range(0, 150), fw, fh,
      theme === "moon" ? "platform" : "platform"));

    const moving = {
      axis: rng.chance(0.65) ? "x" : "y",
      amplitude: 45 + rng.range(0, 80),
      period: 4.2 + rng.range(0, 4.2),
      phase: rng.range(0, 1)
    };
    const mw = 76 + rng.range(0, 80);
    const mh = 24 + rng.range(0, 16);
    const mx = charX + dx * rng.range(0.46, 0.74);
    const my = 380 + rng.range(0, 140);
    pushObstacle(rect(mx, my, mw, mh, "mover", moving));

    // Occasionally add a ground-level bush/rock to punish flat shots.
    if (id % 2 === 0) {
      pushObstacle(circle(charX + dx * rng.range(0.38, 0.62), GROUND - 14,
        20 + rng.range(0, 20), theme === "forest" ? "bush" : (theme === "moon" ? "crater" : "rock")));
    }
  }

  const nameList = THEME_INFO[theme].names;
  const name = nameList[tierIndex % nameList.length] || ("Level " + id);

  return {
    id: id,
    name: name,
    difficulty: difficulty,
    theme: theme,
    background: THEME_INFO[theme].background,
    character: character,
    toilet: toilet,
    obstacles: obstacles,
    patience: Math.round(patience),
    targetHits: targetHits,
    missLimit: missLimit,
    maxDrops: maxDrops,
    dropInterval: 0.085,
    physics: {
      // Defaults are deliberately varied by tier. The validator separately
      // proves that *some* combination in the ranges is solvable; the player
      // is expected to tune the values and aim.
      concentration: {
        min: cMin,
        max: cMax,
        // Tier defaults are chosen so a skilled aim can reach the bowl without
        // mandatory tuning, while still leaving room to fine-tune the arc.
        default: difficulty === "easy" ? 4 : difficulty === "medium" ? 3 : 2
      },
      disposition: {
        min: dMin,
        max: dMax,
        default: difficulty === "easy" ? 8 : difficulty === "medium" ? 9 : 10
      },
      pressure: { min: 1, max: pMax, default: 1 }
    },
    solution: null,
    validation: null
  };
}

/**
 * Automatic repair. Each step makes a level strictly easier to solve while
 * preserving its identity/theme, then validation is attempted again.
 */
function autoAdjust(level, attempt) {
  const char = level.character;
  const toilet = level.toilet;
  const step = attempt % 8;

  function lowerGroundWalls(factor) {
    for (const obs of level.obstacles) {
      if (obs.type !== "rect") continue;
      const bottom = obs.y + obs.h / 2;
      if (bottom >= GROUND - 8 && !obs.motion) {
        obs.h = Math.max(50, obs.h * factor);
        obs.y = GROUND - obs.h / 2;
      }
    }
  }

  if (step === 1) {
    lowerGroundWalls(0.72);
  } else if (step === 2) {
    // Raise floating blocks out of the likely arc.
    for (const obs of level.obstacles) {
      if (obs.type === "rect" && !obs.motion && obs.y + obs.h / 2 < GROUND - 80) {
        obs.y = Math.max(170, obs.y - 55);
      }
    }
  } else if (step === 3) {
    // Bring the bowl closer and make it more forgiving.
    toilet.x = Math.max(char.x + 400, toilet.x - 45);
    toilet.w = Math.min(340, toilet.w * 1.14);
    toilet.h = Math.min(190, toilet.h * 1.12);
    toilet.y = clamp(toilet.y, 430, GROUND - toilet.h / 2 - 8);
  } else if (step === 4) {
    // Remove one obstacle: moving platforms first, then floating, then walls.
    let idx = level.obstacles.findIndex(o => o.motion);
    if (idx < 0) idx = level.obstacles.findIndex(o => o.type === "rect" && o.y + o.h / 2 < GROUND - 70);
    if (idx < 0) idx = level.obstacles.length - 1;
    if (idx >= 0) level.obstacles.splice(idx, 1);
  } else if (step === 5) {
    level.physics.concentration.min = 1;
    level.physics.concentration.max = 10;
    level.physics.disposition.min = 1;
    level.physics.disposition.max = 10;
    level.physics.pressure.max = 10;
  } else if (step === 6) {
    // Guaranteed-friendly geometry, still visually inside the level theme.
    toilet.x = Math.min(toilet.x, char.x + 560);
    toilet.y = 545;
    toilet.w = Math.max(toilet.w, 270);
    toilet.h = Math.max(toilet.h, 145);
    level.obstacles = level.obstacles.filter(o => o.type === "circle" && o.y > GROUND - 30);
  } else if (step === 7) {
    // Absolute fallback used only if every other repair failed.
    level.obstacles = [];
    toilet.x = char.x + 430;
    toilet.y = 545;
    toilet.w = Math.max(toilet.w, 300);
    toilet.h = Math.max(toilet.h, 160);
    toilet.x = clamp(toilet.x, char.x + 360, Physics.WORLD.width - toilet.w / 2 - 24);
    level.physics.concentration.min = 1;
    level.physics.concentration.max = 10;
    level.physics.disposition.min = 1;
    level.physics.disposition.max = 10;
    level.physics.pressure.max = 10;
  }
}

function validateAndRepair(level) {
  let attempts = 0;
  let adjusted = false;
  let last = null;
  for (let attempt = 0; attempt < 16; attempt++) {
    attempts++;
    if (attempt > 0) {
      autoAdjust(level, attempt);
      adjusted = true;
    }
    last = Validator.validateLevel(level);
    if (last.solvable) {
      level.solution = last.solution;
      level.validation = {
        solvable: true,
        checks: last.checks,
        attempts: attempts,
        adjusted: adjusted,
        reason: last.reason
      };
      // Keep the player-facing defaults varied by tier; the validated
      // combination is stored in level.solution and can be re-checked at any
      // time. The in-game aim assist previews the real trajectory, so the
      // player can tune toward a hit without the level auto-solving itself.
      return { ok: true, attempts: attempts, adjusted: adjusted, checks: last.checks };
    }
  }
  return { ok: false, attempts: attempts, adjusted: adjusted, checks: last ? last.checks : 0, reason: last && last.reason };
}

function main() {
  const started = Date.now();
  const levels = [];
  const logLines = [];
  let adjustedCount = 0;
  let totalChecks = 0;

  for (let id = 1; id <= LEVEL_COUNT; id++) {
    const level = buildBaseLevel(id);
    const result = validateAndRepair(level);
    if (!result.ok) {
      console.error(`FAIL level ${id}: ${result.reason}`);
      process.exitCode = 1;
      return;
    }
    totalChecks += result.checks;
    if (result.adjusted) adjustedCount++;
    levels.push(level);
    const sol = level.solution;
    logLines.push(
      `[${String(id).padStart(3, "0")}] PASS  ${level.difficulty.padEnd(6)}  ` +
      `${level.theme.padEnd(8)}  C=${sol.concentration} D=${sol.disposition} P=${sol.pressure} ` +
      `force=${sol.force.toFixed(2)} angle=${sol.angle.toFixed(2)}deg  ` +
      `checks=${result.checks}${result.adjusted ? "  (auto-adjusted)" : ""}  ${level.name}`
    );
  }

  const elapsed = ((Date.now() - started) / 1000).toFixed(2);
  const summary = [
    "",
    "============================================================",
    `  URINIGHT LEVEL VALIDATION`,
    "============================================================",
    `  Levels generated : ${levels.length}`,
    `  Solvable         : ${levels.filter(l => l.validation && l.validation.solvable).length}`,
    `  Unsolvable       : ${levels.filter(l => !l.validation || !l.validation.solvable).length}`,
    `  Auto-adjusted    : ${adjustedCount}`,
    `  Physics checks   : ${totalChecks.toLocaleString("en-US")}`,
    `  Generator time   : ${elapsed}s`,
    `  Result           : ${levels.every(l => l.validation.solvable) ? "ALL 150 LEVELS SOLVABLE ✔" : "FAILED"}`,
    "============================================================"
  ];

  const report = [
    "Urinight - mandatory level solvability report",
    `Generated: ${new Date().toISOString()}`,
    `Physics: Godot-derived gravity=980*salt, impulse speed=(220+72*(D-1))*force, spread=(P-1)*0.85deg`,
    `Validator: Concentration x Disposition x force x ballistic angle, swept moving obstacles, toilet sensor AABB`,
    ""
  ].concat(logLines, summary).join("\n");

  fs.writeFileSync(path.join(ROOT, "game", "levels.json"), JSON.stringify(levels, null, 2) + "\n");
  fs.writeFileSync(path.join(ROOT, "levels.validation.log"), report + "\n");

  const meta = {
    game: "Urinight",
    version: "2.0.0",
    generatedAt: new Date().toISOString(),
    levelCount: levels.length,
    solvableCount: levels.filter(l => l.validation.solvable).length,
    autoAdjustedCount: adjustedCount,
    totalChecks: totalChecks,
    difficultyCounts: {
      easy: levels.filter(l => l.difficulty === "easy").length,
      medium: levels.filter(l => l.difficulty === "medium").length,
      hard: levels.filter(l => l.difficulty === "hard").length,
      expert: levels.filter(l => l.difficulty === "expert").length
    },
    themeCounts: {
      bathroom: levels.filter(l => l.theme === "bathroom").length,
      forest: levels.filter(l => l.theme === "forest").length,
      moon: levels.filter(l => l.theme === "moon").length
    }
  };

  const dataJs = [
    "/* AUTO-GENERATED by tools/generate_levels.js - do not edit by hand. */",
    "/* Source of truth: game/levels.json (validated by tools/validate_levels.js) */",
    "window.URINIGHT_LEVELS = " + JSON.stringify(levels) + ";",
    "window.URINIGHT_META = " + JSON.stringify(meta) + ";",
    ""
  ].join("\n");
  fs.writeFileSync(path.join(ROOT, "game", "js", "levels-data.js"), dataJs);

  console.log(logLines.join("\n"));
  console.log(summary.join("\n"));
  console.log("");
  console.log("Wrote game/levels.json");
  console.log("Wrote game/js/levels-data.js");
  console.log("Wrote levels.validation.log");
}

if (require.main === module) {
  main();
}

module.exports = {
  buildBaseLevel: buildBaseLevel,
  autoAdjust: autoAdjust,
  validateAndRepair: validateAndRepair,
  main: main
};
