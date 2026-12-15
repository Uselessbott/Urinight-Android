# Urinight — ColorOS Landscape Remake

A complete fan remake of **Urinight** (the GMTK Game Jam 2020 game by
[Fupicat](https://fupicat.itch.io/)) rebuilt from the original Godot assets,
sounds and physics. It ships as:

* a **portable HTML5 game** in [`game/`](game) that runs in any modern browser,
  and
* a **native Android wrapper** in [`Urinight Android/`](Urinight%20Android) that
  packages the exact same files in a landscape-only, fullscreen WebView app.

This repository is intentionally scoped to the Android app: it contains the
game core that the APK packages, the native wrapper, the level tooling and CI.
The original Godot project files are not included. Art, audio and the Ubuntu
font live under `game/assets/`; the projectile mathematics from the original
`Piss.gd` / `PissSpawner.gd` scripts is ported into a shared deterministic
JavaScript engine used by both gameplay and the level validator.

---

## Quick start

### Browser

No build step, no server required:

```bash
# open the file directly …
xdg-open game/index.html
# … or serve it (recommended for consistent audio behaviour)
cd game && python3 -m http.server 8000
# then visit http://localhost:8000
```

The game uses classic `<script>` tags and generated `levels-data.js`, so it
also works from `file://` inside the Android WebView.

### Android

```bash
# from the repository root
chmod +x build_android.sh
./build_android.sh              # debug APK
./build_android.sh installDebug # build + install on a device
```

Or open **`Urinight Android/`** in Android Studio and press **Run**.
Debug APK output:
`Urinight Android/app/build/outputs/apk/debug/app-debug.apk`.

See [Building the Android app](#building-the-android-app) for prerequisites and
details.

---

## How to play

Hold it in, aim, and fill the bowl before your patience (or your underwear)
gives out.

| Action | Touch | Mouse / keyboard |
| --- | --- | --- |
| Aim | Drag the character’s upper body; the arrow follows it | Drag the body |
| Power | Drag the arrow itself in/out (its length is the power) | Drag the arrow |
| Start / stop peeing | **Tap** the right side | Right side / `Space` / `Enter` |
| Tune stats | Drag a HUD pill, or tap its `−` / `+` | Click pills / `←` `→` |
| Reset stream | `↻` button (top right) | `R` |
| Exit to levels | `✕` button (top left) | `Esc` |
| Pause | Leave the app (Android) | — |

**Tap vs. drag safety:** the right side only fires on a *short, still tap*
(< 620 ms, < 16 px of movement). A drag that starts on the right side is
discarded, and the left aiming drag can never start a stream. Starting a stream
while one is already active is also rejected in `beginStream()`.

### HUD

* **Concentration** — gravity / fall speed. Low values give long, floaty arcs.
* **Disposition** — launch speed / distance. High values reach farther.
* **Pressure** — spray dispersion. `1` is a precise, repeatable stream;
  higher values fan droplets out.
* **Patience** — seconds left in the run; reaching zero fails the level.
* **Lives** — three hearts. A miss-based failure or empty patience removes one.
* **Reset `↻`** — instantly clears the active stream/character without losing a
  life (only an already-empty patience bar can still fail you).
* **Exit `✕`** — stops the run and returns to **Level Selection**.

Failing on a miss or patience shows an overlay with **Retry** and an `✕` /
**Level Select**. Winning shows the star rating and **Next Level**.

Progression, stars and audio preferences are stored in `localStorage`
(`window.UrinightStore`), with an **Unlock all** toggle for testing.

---

## Level design

**150 distinct levels**, all generated and machine-verified:

| Tier | Levels | Theme | Toilet | Distance | Patience | Obstacles |
| --- | --- | --- | --- | --- | --- | --- |
| Easy | 1–30 | Bathroom | large, close | near | generous | decorative floor props only |
| Medium | 31–80 | Forest | smaller | farther | faster drain | ground walls + floating blocks |
| Hard | 81–150 | Moon | small | far | strict | cliffs, floating blocks, moving platforms |

Each level also has its own arena layout, hit target (`targetHits`), miss budget
(`missLimit`) and per-stat ranges (`physics.concentration/disposition/pressure`).

Level data lives in **`game/levels.json`** (source of truth) and is mirrored into
**`game/js/levels-data.js`** as `window.URINIGHT_LEVELS` /
`window.URINIGHT_META` for `file://` WebView loading.

### Level schema

```jsonc
{
  "id": 1,
  "name": "Morning Relief",
  "difficulty": "easy",          // easy | medium | hard
  "theme": "bathroom",           // bathroom | forest | moon
  "background": "bathroom",
  "character": { "x": 260.8, "y": 690, "scale": 1 },
  "toilet":    { "x": 687.4, "y": 594, "w": 286, "h": 144.6,
                 "visual": "toilet" },       // centre-anchored sensor AABB
  "obstacles": [
    { "type": "rect",   "x": 520, "y": 640, "w": 40, "h": 100,
      "visual": "wall" },
    { "type": "circle", "x": 560, "y": 678, "r": 20, "visual": "rock" },
    { "type": "rect",   "x": 700, "y": 430, "w": 90, "h": 30,
      "visual": "mover",
      "motion": { "axis": "x", "amplitude": 70, "period": 6, "phase": 0.25 } }
  ],
  "patience": 61,
  "targetHits": 9,
  "missLimit": 9,
  "maxDrops": 23,
  "dropInterval": 0.085,
  "physics": {
    "concentration": { "min": 1, "max": 10, "default": 4 },
    "disposition":   { "min": 2, "max": 10, "default": 8 },
    "pressure":      { "min": 1, "max": 10, "default": 1 }
  },
  "solution":    { "concentration": 4, "disposition": 8, "pressure": 1,
                   "force": 1, "angle": -14.269, "target": "center", "time": 0.392 },
  "validation":  { "solvable": true, "checks": 1, "attempts": 1,
                   "adjusted": false }
}
```

---

## Physics model

`game/js/physics.js` is a dependency-free UMD module shared by the browser and
Node. It is the authoritative simulation; there is no second implementation.

Ported from the original Godot scripts:

```
impulse   = polar2cartesian(force * disposition, angle ± pressure_spread)
gravity   = 980 * concentration_multiplier
```

Remake constants (chosen after surveying the original levels' `salt`, `disps`,
`pressure` and `cap` values):

| Quantity | Formula |
| --- | --- |
| Gravity | `980 * (0.45 + 0.11 * (C - 1))` px/s² |
| Launch speed | `(220 + 72 * (D - 1)) * force` px/s |
| Spray half-angle | `(P - 1) * 0.85°` |
| Drop radius | `5.1 px` (matches the original `CircleShape2D`) |
| Fixed step | `1/120 s` (semi-implicit Euler) |
| World | `1280 x 720`, `groundY = 690` |
| Pee origin | `(x + 12*scale, y - 124*scale)` |

Pressure `1` produces **zero spread**, so a proven shot is exactly repeatable.
That is the parameter choice used for the solvability proof; higher pressure is
a player-facing difficulty/feel option.

Collision helpers include slab-based segment/rectangle tests, segment/circle
tests, actual moving-obstacle positions for gameplay, and a conservative
**swept volume** for validation (so a proof cannot rely on firing at the one
moment a platform happens to be out of the way).

---

## Mandatory solvability validation

Every level must have at least one `(Concentration, Disposition, Pressure, force,
angle)` combination that actually lands in the bowl under the real integrator.

`game/js/level-validator.js` exposes:

```js
validateLevel(levelConfig)  // brute-force search; returns { solvable, solution, checks, … }
checkSolution(level, sol)   // replay one stored proof
```

The search:

1. iterates every valid `C` and `D` in the level's ranges (P at its minimum),
2. solves the analytic ballistic equation for five toilet target points plus
   `±0.3°` perturbations,
3. simulates each candidate with the same 1/120 s integrator used in gameplay,
4. returns the first hit, along with the exact force/angle to reproduce it.

The generator (`tools/generate_levels.js`) builds each level from a seeded PRNG,
calls `validateLevel`, and if it fails, applies **auto-repair** steps (shorten
ground walls, lift floating blocks, move/enlarge the bowl, remove an obstacle,
widen stat ranges, then a safe fallback geometry) until it passes. It writes:

* `game/levels.json`
* `game/js/levels-data.js`
* `levels.validation.log`

Run it with:

```bash
node tools/generate_levels.js      # regenerate + prove
node tools/validate_levels.js      # re-prove shipped data, replay every solution
```

Latest result:

```
============================================================
  URINIGHT LEVEL VALIDATION
============================================================
  Levels generated : 150
  Solvable         : 150
  Unsolvable       : 0
  Auto-adjusted    : 0
  Physics checks   : 397
  Result           : ALL 150 LEVELS SOLVABLE ✔
============================================================
```

The validator exits non-zero if any level (or any stored solution replay) fails,
so it can be used in CI.

> Design note: validation starts from each level's **default** stat values
> (easy `C=4, D=8`; medium `C=3, D=9`; hard `C=2, D=10`) and expands outward,
> so the stored proof doubles as proof that a fresh run is winnable without
> mandatory tuning. A separate harness confirms that all 150 defaults are
> hittable and that replaying each complete stream reaches `targetHits`. The
> player still has to find the angle/force with the live preview and can tune
> the stats further.

---

## Project structure

```
Urinight-Android/                  # repository root
├── game/                          # portable game core (packaged into the APK)
│   ├── index.html
│   ├── levels.json                # generated + validated level data
│   ├── css/style.css              # ColorOS-inspired landscape UI
│   ├── js/
│   │   ├── physics.js             # shared deterministic projectile engine
│   │   ├── level-validator.js     # validateLevel() / checkSolution()
│   │   ├── levels-data.js         # generated window.URINIGHT_LEVELS
│   │   ├── audio.js               # original sfx + ambient loops
│   │   ├── storage.js             # defensive localStorage progress
│   │   ├── render.js              # canvas renderer + aim preview
│   │   ├── ui.js                  # HUD, level select, modals
│   │   ├── main.js                # UrinightGame state machine + input
│   │   └── game.js                # bootstrap / Android back bridge
│   └── assets/                    # sprites, backgrounds, UI, sfx, font
├── tools/
│   ├── generate_levels.js         # generator + mandatory validation/repair
│   └── validate_levels.js         # standalone re-validation
├── levels.validation.log          # human-readable proof report
├── build_android.sh               # validate + Gradle build helper
├── .github/workflows/android.yml  # CI: validate levels + build debug APK
├── Urinight Android/              # native Android wrapper
│   ├── settings.gradle
│   ├── build.gradle
│   ├── gradle.properties
│   ├── gradle/wrapper/gradle-wrapper.properties
│   └── app/
│       ├── build.gradle           # adds ../../game as an assets root
│       └── src/main/
│           ├── AndroidManifest.xml
│           ├── java/com/urinight/game/MainActivity.kt
│           └── res/…
└── README.md
```

The Android wrapper does **not** copy game files. `app/build.gradle` adds the
repository's `game/` directory as an extra assets source:

```groovy
sourceSets {
    main {
        assets.srcDirs = ['src/main/assets', file("$rootDir/../game")]
    }
}
```

so `game/index.html` becomes `file:///android_asset/index.html` automatically.

---

## Building the Android app

### Prerequisites

* **JDK 17**
* **Android SDK** platform 34 and build-tools 34
* **Gradle 8.2+** *or* Android Studio (which can generate the wrapper)
* `ANDROID_HOME` / `ANDROID_SDK_ROOT` configured, or `local.properties` with
  `sdk.dir=/path/to/Android/Sdk`

The Gradle **wrapper JAR is a binary and is not checked in**. `build_android.sh`
creates it with a system Gradle when needed, or you can simply open the project
in Android Studio once.

### CLI

```bash
export ANDROID_HOME="$HOME/Android/Sdk"
./build_android.sh                 # validate levels + assembleDebug
./build_android.sh assembleRelease # unsigned release APK
```

### Android Studio

1. **Open** the `Urinight Android` folder (not the repository root).
2. Let Gradle sync and download AGP/Kotlin/Gradle.
3. Connect a landscape-capable device or start an emulator.
4. **Run**.

### Landscape-only details

* `AndroidManifest.xml` declares
  `android:screenOrientation="sensorLandscape"` (rotates between the two
  landscape orientations, never portrait).
* `MainActivity` uses immersive sticky fullscreen, keeps the screen on, and
  draws edge-to-edge with `LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES` on API 28+.
* The game stage is a fixed **1280×720 (16:9)** design that JS scales to the
  largest fitting rectangle, so the HUD stays legible and touch targets stay
  generous on any landscape aspect ratio.
* `configChanges` handles rotation/resize without recreating the Activity, so an
  active run is not lost when the device flips between landscape directions.

### Native wrapper behaviour

* Single `Activity` + hardware-accelerated `WebView` (no Compose, no AndroidX).
* `WebSettings`: JavaScript, DOM storage, file access and media playback enabled;
  no network permission is requested at all.
* Console messages are forwarded to logcat under the `UrinightWeb` tag.
* Hardware **back** is routed into the game:
  `playing/failed/won → level select → main menu → exit`.
  The bridge is `window.AndroidBack()` in `game/js/game.js`.
* `onPause` calls `window.UrinightApp.pauseForApp()` so the pause overlay is
  shown immediately and the run freezes while backgrounded.
* If `index.html` cannot be packaged, a clear dark error screen names the missing
  asset instead of showing a blank WebView.

---

## Tuning, testing and troubleshooting

| Symptom | Fix |
| --- | --- |
| Blank/black WebView | Ensure `game/index.html` exists and rebuild so assets are packaged; check logcat tag `UrinightWeb`. |
| Levels missing / old data | Run `node tools/generate_levels.js`, then rebuild the APK. |
| “Level data could not be loaded” | `game/js/levels-data.js` is missing or invalid; regenerate it. |
| No sound | WebAudio needs a user gesture (tap Play); check the system volume and the in-game Sound toggle. |
| Rotation recreates the game | Keep the manifest's `configChanges` and `sensorLandscape` values. |
| Gradle wrapper missing | Open in Android Studio, or install Gradle 8.2+ and run `./build_android.sh`. |
| Validator fails after edits | `validateLevel` returns `reason`; the generator's `autoAdjust` shows the accepted repair strategy. |

Useful commands:

```bash
node tools/generate_levels.js   # deterministic regeneration + repair
node tools/validate_levels.js   # verify shipped JSON + stored solutions
node --check game/js/main.js    # syntax check
```

---

## Implementation notes

* **No ES modules / fetch in the web build.** Classic scripts plus a generated
  `levels-data.js` keep `file://` working in the Android WebView.
* **One physics implementation.** The validator imports the same
  `physics.js` used by the renderer and game loop; there is no risk of the proof
  drifting from gameplay.
* **State machine:** `menu → levelSelect → playing → won | failed`, with an
  explicit `paused` flag. Patience/stream/drop updates stop on failure, win and
  pause. Reset never decrements lives; only misses/patience do.
* **Rendering:** original sprites (character, toilet/bush/crater, droplet,
  backgrounds) plus vector HUD and a live ballistic preview; all drawn at a
  fixed logical resolution and scaled by CSS.
* **Accessibility / ergonomics:** ARIA labels on status/slider regions, keyboard
  alternatives, large landscape touch targets, reduced-motion CSS support.

---

## Credits

* Original **Urinight** concept and assets: **Fupicat** (GMTK Game Jam 2020).
* This remake: fan project, non-commercial.
* Font: **Ubuntu** (Ubuntu Font Licence).
* Backgrounds, sprites and sound effects from the original game are bundled
  under `game/assets/`.
