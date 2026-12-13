#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT_DIR"

CAPACITOR_VERSION="8.7.1"
KOTLIN_GRADLE_VERSION="2.2.20"
APP_ID="np.info.wildlifemanagement"
PACKAGE_PATH="${APP_ID//./\/}"
PLUGIN_PACKAGE_PATH="np/wlms/nativecommunication"

NODE_MAJOR="$(node -p 'Number(process.versions.node.split(".")[0])')"
if (( NODE_MAJOR < 22 )); then
  echo "Capacitor 8 requires Node.js 22 or newer; found $(node --version)." >&2
  exit 1
fi

if [[ ! -f capacitor.config.json ]]; then
  echo "capacitor.config.json is missing; refusing to generate an app with guessed identity." >&2
  exit 1
fi

# Pin every Capacitor package to the same stable v8 patch. Do not mutate the
# WLMS app manifest or lockfile during this bootstrap; package-lock=false keeps
# the existing web dependency lock untouched until a deliberate adoption PR.
npm install --no-save --package-lock=false \
  "@capacitor/core@${CAPACITOR_VERSION}" \
  "@capacitor/cli@${CAPACITOR_VERSION}" \
  "@capacitor/android@${CAPACITOR_VERSION}"

npm run build

if [[ -d android ]]; then
  npx cap sync android
else
  npx cap add android
fi

python3 - "$KOTLIN_GRADLE_VERSION" <<'PY'
from pathlib import Path
import sys

kotlin_version = sys.argv[1]
root_gradle = Path("android/build.gradle")
app_gradle = Path("android/app/build.gradle")

root = root_gradle.read_text()
classpath = f"classpath 'org.jetbrains.kotlin:kotlin-gradle-plugin:{kotlin_version}'"
if classpath not in root:
    anchor = "classpath 'com.android.tools.build:gradle:"
    if anchor not in root:
        raise SystemExit("Could not find the Capacitor Android Gradle plugin declaration.")
    line_end = root.index("\n", root.index(anchor))
    root = root[:line_end + 1] + f"        {classpath}\n" + root[line_end + 1:]
    root_gradle.write_text(root)

app = app_gradle.read_text()
if "apply plugin: 'kotlin-android'" not in app:
    anchor = "apply plugin: 'com.android.application'"
    if anchor not in app:
        raise SystemExit("Could not find the Android application plugin declaration.")
    app = app.replace(anchor, anchor + "\napply plugin: 'kotlin-android'", 1)
    app_gradle.write_text(app)
PY

PLUGIN_DIR="android/app/src/main/java/${PLUGIN_PACKAGE_PATH}"
mkdir -p "$PLUGIN_DIR"
cp native/android/WLMSNativeCommunicationPlugin.kt "$PLUGIN_DIR/WLMSNativeCommunicationPlugin.kt"

APP_SOURCE_DIR="android/app/src/main/java/${PACKAGE_PATH}"
mkdir -p "$APP_SOURCE_DIR"
cat > "$APP_SOURCE_DIR/MainActivity.java" <<'JAVA'
package np.info.wildlifemanagement;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;
import np.wlms.nativecommunication.WLMSNativeCommunicationPlugin;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(WLMSNativeCommunicationPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
JAVA

npx cap sync android
(
  cd android
  ./gradlew --no-daemon assembleDebug
)

echo "Android debug APK: android/app/build/outputs/apk/debug/app-debug.apk"
