#!/usr/bin/env bash
# Builds dist/YahStream.apk without Gradle (aapt2 + javac + d8 + zipalign + apksigner).
# Needs an Android build-tools + platform + JDK 17 folder; point ZS_TOOLS at it:
#   ZS_TOOLS=/path/to/tools tools/build_apk.sh
# The folder layout expected inside ZS_TOOLS:
#   bt/android-15/{aapt2.exe|aapt2, zipalign, lib/d8.jar, lib/apksigner.jar}
#   pf/android-35/android.jar
#   jdk/jdk-17*/bin/{java, javac, jar, keytool}
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TOOLS="${ZS_TOOLS:-/tmp/zs-tools}"
BT="$TOOLS/bt/android-15"
PF="$TOOLS/pf/android-35/android.jar"
JDK="${ZS_JDK:-$TOOLS/jdk/jdk-17.0.21.1+2/bin}"
OUT="$ROOT/build/android"
DIST="$ROOT/dist"
APK="$DIST/YahStream.apk"
KS="$ROOT/android/keystore/zstream.keystore"
KS_PASS="${ZS_KS_PASS:-}"
if [ -z "$KS_PASS" ] && [ -f "$ROOT/android/keystore/keystore.pass" ]; then
  KS_PASS="$(tr -d '\r\n' < "$ROOT/android/keystore/keystore.pass")"
fi
if [ -z "$KS_PASS" ]; then
  echo "Missing signing key password. Set ZS_KS_PASS or write it to android/keystore/keystore.pass." >&2
  exit 1
fi
KS_ALIAS="zstream"
VERSION_CODE="${VERSION_CODE:-27}"
VERSION_NAME="${VERSION_NAME:-2.2.3-experimental}"
UPDATE_NOTES="${UPDATE_NOTES:-Experimental build 2.2.3: season button and season list in the player, better episode matching (JoJo Steel Ball Run and other anime), English source check and stronger source probing, reworked Browse with filters on the left and results on the right, Back returns to your last spot and exits on double press, Fire TV crop/fill and brightness fixes, color and contrast controls, smaller player popup, steadier subtitle auto-sync, live subtitle preview in Settings, grid posters match row size, working Home layout order, custom themes in Settings, and the Settings bottom cut-off fix.}"
ZS_UPDATE_CHANNEL="${ZS_UPDATE_CHANNEL:-experimental}"
ZS_APK_URL="${ZS_APK_URL:-https://github.com/PENGUWENGU/yahmeinstream/releases/download/v2.2.3-experimental/YahStream.apk}"

EXE=""
case "$(uname -s)" in MINGW*|MSYS*|CYGWIN*) EXE=".exe" ;; esac
JAVA="$JDK/java$EXE"; JAVAC="$JDK/javac$EXE"; JAR="$JDK/jar$EXE"; KEYTOOL="$JDK/keytool$EXE"
AAPT2="$BT/aapt2$EXE"; ZIPALIGN="$BT/zipalign$EXE"

cd "$ROOT"
mkdir -p "$DIST" "$ROOT/android/keystore"

if [ ! -f "$KS" ]; then
  echo "[0/8] creating signing key"
  "$KEYTOOL" -genkeypair -keystore "$KS" -alias "$KS_ALIAS" -keyalg RSA -keysize 2048 -validity 10000 \
    -storepass "$KS_PASS" -keypass "$KS_PASS" \
    -dname "CN=YahStream, OU=YahStream, O=YahStream, L=Local, ST=Local, C=US" >/dev/null 2>&1
fi

rm -rf "$OUT"
mkdir -p "$OUT/res" "$OUT/gen" "$OUT/classes" "$OUT/dex"

echo "[1/8] aapt2 compile"
"$AAPT2" compile --dir android/res -o "$OUT/res.zip"

echo "[2/8] aapt2 link"
# Assets and classes.dex are added afterwards by tools/package_apk.py so every zip
# entry uses forward slashes and no META-INF/MANIFEST.MF is injected by the jar tool.
"$AAPT2" link -o "$OUT/base.apk" -I "$PF" \
  --manifest android/AndroidManifest.xml \
  --java "$OUT/gen" "$OUT/res.zip" --auto-add-overlay \
  --min-sdk-version 24 --target-sdk-version 35 --version-code "$VERSION_CODE" --version-name "$VERSION_NAME"

echo "[3/8] javac"
# shellcheck disable=SC2046
"$JAVAC" -encoding UTF-8 --release 8 -Xlint:-options -classpath "$PF" \
  -d "$OUT/classes" $(find "$OUT/gen" android/java -name "*.java")

echo "[4/8] d8"
"$JAR" cf "$OUT/classes.jar" -C "$OUT/classes" .
"$JAVA" -cp "$BT/lib/d8.jar" com.android.tools.r8.D8 --release --min-api 24 --lib "$PF" --output "$OUT/dex" "$OUT/classes.jar"

echo "[5/8] package + zipalign"
"${PYTHON:-python}" tools/package_apk.py "$OUT/base.apk" "$OUT/dex" android/assets "$OUT/unsigned.apk"
"$ZIPALIGN" -f -p 4 "$OUT/unsigned.apk" "$OUT/aligned.apk"

echo "[6/8] sign"
"$JAVA" -jar "$BT/lib/apksigner.jar" sign --ks "$KS" --ks-pass "pass:$KS_PASS" --key-pass "pass:$KS_PASS" \
  --ks-key-alias "$KS_ALIAS" --v1-signing-enabled false --v2-signing-enabled true --v3-signing-enabled true \
  --out "$APK" "$OUT/aligned.apk"

echo "[7/8] verify"
"$JAVA" -jar "$BT/lib/apksigner.jar" verify --print-certs "$APK" | head -5
ls -l "$APK"

echo "[8/8] update manifest"
ZS_APK_URL="$ZS_APK_URL" ZS_UPDATE_CHANNEL="$ZS_UPDATE_CHANNEL" "${PYTHON:-python}" tools/make_update_manifest.py \
  "$APK" "$VERSION_CODE" "$VERSION_NAME" "$DIST/update.json" "$UPDATE_NOTES"
ls -l "$DIST/update.json"
echo "APK ready: $APK"
