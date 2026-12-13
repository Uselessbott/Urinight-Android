#!/usr/bin/env bash
#
# Urinight - Android build helper
# -------------------------------
# 1. Re-proves that all 150 levels are solvable with the shipped physics.
# 2. Builds the native WebView wrapper in "Urinight Android".
#
# Usage:
#   ./build_android.sh              # debug APK
#   ./build_android.sh assembleRelease
#   ./build_android.sh installDebug # build + install on a connected device
#
# Requirements:
#   * Node.js (only for the level validation step)
#   * JDK 17
#   * Android SDK with platform 34 + build-tools 34
#   * Gradle 8.2+ OR Android Studio (which supplies the Gradle wrapper)
#
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$REPO_ROOT/Urinight Android"
TASK="${1:-assembleDebug}"

echo "============================================================"
echo " Urinight Android build"
echo "============================================================"

cd "$REPO_ROOT"

# --- 1. Solvability proof -------------------------------------------------
if command -v node >/dev/null 2>&1; then
  if [ -f tools/validate_levels.js ]; then
    echo "==> Validating all levels against the shipped physics"
    node tools/validate_levels.js
  else
    echo "!!  tools/validate_levels.js missing; skipping validation"
  fi
else
  echo "!!  Node.js not found; skipping level validation"
fi

# --- 2. Locate a usable Gradle -------------------------------------------
cd "$PROJECT_DIR"

GRADLE_CMD=""
if [ -x ./gradlew ]; then
  GRADLE_CMD="./gradlew"
elif command -v gradle >/dev/null 2>&1; then
  GRADLE_CMD="gradle"
else
  cat <<'EOF'
!!  Gradle was not found.

Options:
  * Open the "Urinight Android" folder in Android Studio and press Run
    (Android Studio will generate/download the Gradle wrapper), or
  * install Gradle 8.2+ and re-run this script.

The build needs the Gradle wrapper JAR (a binary) which is not checked in.
EOF
  exit 1
fi

# If we only have a system Gradle and no wrapper JAR, create the wrapper once.
if [ "$GRADLE_CMD" = "gradle" ] && [ ! -f gradle/wrapper/gradle-wrapper.jar ]; then
  echo "==> Generating Gradle wrapper (one-time)"
  gradle wrapper --gradle-version 8.2 --distribution-type bin
  GRADLE_CMD="./gradlew"
fi

echo "==> Running: $GRADLE_CMD $TASK"
"$GRADLE_CMD" "$TASK"

echo
echo "============================================================"
echo " Build finished."
echo " APK (debug):   Urinight Android/app/build/outputs/apk/debug/app-debug.apk"
echo " APK (release): Urinight Android/app/build/outputs/apk/release/app-release-unsigned.apk"
echo "============================================================"
