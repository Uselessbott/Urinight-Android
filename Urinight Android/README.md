# Urinight Android wrapper

This folder is a minimal, native Android project that packages the portable game
in [`../game`](../game) as a **landscape-only, fullscreen WebView app**.

* **Language:** Kotlin (`app/src/main/java/com/urinight/game/MainActivity.kt`)
* **UI:** one `WebView`, no Compose / no AndroidX dependencies
* **Orientation:** `android:screenOrientation="sensorLandscape"`
* **Assets:** `game/` is added directly as an assets source root — nothing is
  duplicated or copied.

## Build

From the repository root:

```bash
./build_android.sh              # validates levels, then assembleDebug
./build_android.sh installDebug
```

Or open this folder in Android Studio and press **Run**.

Requirements: JDK 17, Android SDK 34, Gradle 8.2+ (or Android Studio). The Gradle
wrapper JAR is binary and intentionally not committed; `build_android.sh`
generates it from a system Gradle if needed.

APK output:
`app/build/outputs/apk/debug/app-debug.apk`

## How the game is loaded

`app/build.gradle`:

```groovy
sourceSets {
    main {
        assets.srcDirs = ['src/main/assets', file("$rootDir/../game")]
    }
}
```

At runtime `MainActivity` calls:

```kotlin
loadUrl("file:///android_asset/index.html")
```

The web build uses classic scripts and a generated `levels-data.js`, so no
local web server or `fetch()` is required.

## Runtime behaviour

* Immersive sticky fullscreen, keep-screen-on, edge-to-edge with display cutout
  support on API 28+.
* JavaScript, DOM storage (progress) and local file access enabled; media
  playback allowed after the first touch.
* Console output goes to logcat with tag `UrinightWeb`.
* Hardware back is routed into the game:
  `playing/failed/won → level select → main menu → exit`.
* `onPause` pauses the active run via `window.UrinightApp.pauseForApp()`.
* A main-frame asset failure shows a readable error page instead of a blank
  screen.

## Configuration

| Value | Where |
| --- | --- |
| Application id / namespace | `app/build.gradle` → `com.urinight.game` |
| Version | `app/build.gradle` → `versionCode` / `versionName` |
| Orientation | `app/src/main/AndroidManifest.xml` |
| Theme / colours | `app/src/main/res/values/themes.xml`, `colors.xml` |
| Icon | `app/src/main/res/drawable/ic_launcher.png` |

See the [root README](../README.md) for gameplay, physics, level validation and
full project structure.
