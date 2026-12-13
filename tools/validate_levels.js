#!/usr/bin/env node
/*
 * Urinight - independent level solvability check
 * ------------------------------------------------
 * Reads game/levels.json and re-runs the *same* physics validator used by the
 * generator, then additionally replays every stored solution. This exists so
 * CI (or a reviewer) can prove the shipped data without regenerating it.
 *
 * Run: node tools/validate_levels.js
 * Exit code 0 only when all 150 levels pass both checks.
 */
"use strict";

const fs = require("fs");
const path = require("path");
const Physics = require("../game/js/physics.js");
const Validator = require("../game/js/level-validator.js");

const ROOT = path.resolve(__dirname, "..");
const file = path.join(ROOT, "game", "levels.json");

if (!fs.existsSync(file)) {
  console.error("Missing game/levels.json - run node tools/generate_levels.js first.");
  process.exit(1);
}

const levels = JSON.parse(fs.readFileSync(file, "utf8"));
const failures = [];
let replayed = 0;
let streams = 0;
let totalChecks = 0;

/**
 * Simulate one complete stream with the real (non-swept) obstacle motion.
 * The stored proof uses conservative swept bounds, so this is a stricter,
 * gameplay-shaped sanity check: firing at the proven angle/force at t=0 must
 * land at least `targetHits` droplets while the platforms are actually moving.
 */
function replayStream(level) {
  const origin = Physics.peeOrigin(level.character);
  const solution = level.solution;
  let hits = 0;
  for (let i = 0; i < level.maxDrops; i++) {
    const shot = Physics.simulateShot({
      origin: origin,
      toilet: level.toilet,
      obstacles: level.obstacles,
      angle: solution.angle,
      force: solution.force,
      concentration: solution.concentration,
      disposition: solution.disposition,
      pressure: solution.pressure,
      sweptMotion: false,
      motionTime: i * level.dropInterval,
      recordPath: false
    });
    if (shot.hit) hits++;
  }
  return hits;
}

for (const level of levels) {
  const result = Validator.validateLevel(level);
  totalChecks += result.checks;

  if (!result.solvable) {
    failures.push(`#${level.id} ${level.name}: no solvable C/D/P combination (${result.reason})`);
    continue;
  }

  // The stored proof must still replay through the exact same integrator.
  if (!level.solution) {
    failures.push(`#${level.id} ${level.name}: missing stored solution`);
    continue;
  }
  const replay = Validator.checkSolution(level, level.solution);
  replayed++;
  if (!replay.hit) {
    failures.push(`#${level.id} ${level.name}: stored solution no longer hits (${replay.reason})`);
  }

  const streamHits = replayStream(level);
  streams++;
  if (streamHits < level.targetHits) {
    failures.push(
      `#${level.id} ${level.name}: stream only lands ${streamHits}/${level.targetHits} required drops`
    );
  }

  if (level.solution.pressure !== 1) {
    failures.push(`#${level.id} ${level.name}: proof should use Pressure=1 (got ${level.solution.pressure})`);
  }
}

const easy = levels.filter(l => l.difficulty === "easy").length;
const medium = levels.filter(l => l.difficulty === "medium").length;
const hard = levels.filter(l => l.difficulty === "hard").length;

console.log("Urinight level validation");
console.log("-------------------------");
console.log(`levels        : ${levels.length} (easy ${easy}, medium ${medium}, hard ${hard})`);
console.log(`replayed      : ${replayed}`);
console.log(`physics checks: ${totalChecks.toLocaleString("en-US")}`);

if (failures.length) {
  console.error(`\n${failures.length} FAILURE(S):`);
  for (const f of failures) console.error("  - " + f);
  process.exit(1);
}

if (levels.length !== 150) {
  console.error(`\nExpected exactly 150 levels, found ${levels.length}.`);
  process.exit(1);
}

for (const level of levels) {
  const s = level.solution;
  console.log(
    `  [${String(level.id).padStart(3, "0")}] ${level.difficulty.padEnd(6)} C=${s.concentration} ` +
    `D=${s.disposition} P=${s.pressure} force=${s.force.toFixed(2)} angle=${s.angle.toFixed(2)}°  ${level.name}`
  );
}

console.log("\nALL 150 LEVELS SOLVABLE ✔");
