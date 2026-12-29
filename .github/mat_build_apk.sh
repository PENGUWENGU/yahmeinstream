#!/usr/bin/env bash
# Build the YahStream APK on a GitHub-hosted Ubuntu runner for Mobile Agent Testers.
# Uses the SDK and JDK already on the runner. The signing key is made fresh for
# each run in the throwaway workspace, so no signing secret is needed here.
set -euo pipefail

ROOT="${GITHUB_WORKSPACE:-$PWD}"
SDK="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-/usr/local/lib/android/sdk}}"
WORK="$RUNNER_TEMP/zs-tools"
BT="$SDK/build-tools/35.0.0"
PF="$SDK/platforms/android-35"
SDKMANAGER="$SDK/cmdline-tools/latest/bin/sdkmanager"
if [ ! -x "$SDKMANAGER" ]; then
  SDKMANAGER="$(find "$SDK/cmdline-tools" -maxdepth 3 -name sdkmanager -type f 2>/dev/null | sort -V | tail -1 || true)"
fi

if [ ! -f "$BT/lib/d8.jar" ] || [ ! -x "$BT/aapt2" ]; then
  if [ -x "$SDKMANAGER" ]; then
    yes | "$SDKMANAGER" --licenses >/dev/null 2>&1 || true
    "$SDKMANAGER" "build-tools;35.0.0" >/dev/null
  fi
fi
if [ ! -f "$PF/android.jar" ]; then
  if [ -x "$SDKMANAGER" ]; then
    yes | "$SDKMANAGER" --licenses >/dev/null 2>&1 || true
    "$SDKMANAGER" "platforms;android-35" >/dev/null
  fi
fi
if [ ! -f "$BT/lib/d8.jar" ] || [ ! -x "$BT/aapt2" ]; then
  echo "::error::Android build-tools 35.0.0 not found (SDK=$SDK)"
  exit 1
fi
if [ ! -f "$PF/android.jar" ]; then
  echo "::error::Android platform 35 not found (SDK=$SDK)"
  exit 1
fi
if [ -z "${JAVA_HOME:-}" ] || [ ! -x "$JAVA_HOME/bin/javac" ]; then
  echo "::error::JDK 17 JAVA_HOME not set"
  exit 1
fi

rm -rf "$WORK"
mkdir -p "$WORK/bt" "$WORK/pf"
ln -s "$BT" "$WORK/bt/android-15"
ln -s "$PF" "$WORK/pf/android-35"

export ZS_TOOLS="$WORK"
export ZS_JDK="$JAVA_HOME/bin"
export PYTHON="${PYTHON:-python3}"
export ZS_KS_PASS
ZS_KS_PASS="$(openssl rand -hex 24)"
export ZS_APK_URL="${ZS_APK_URL:-https://github.com/PENGUWENGU/yahmeinstream/releases/latest/download/YahStream.apk}"

cd "$ROOT"
bash tools/build_apk.sh
