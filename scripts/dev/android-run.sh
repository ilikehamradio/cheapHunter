#!/usr/bin/env bash
# One-stop Android dev launch used by VS Code's "Run & debug on Android emulator":
# boots the emulator if needed, then builds, installs and opens the app with Metro.
# The debugger attaches on its own once Metro is up and the app has connected.
set -euo pipefail
cd "$(dirname "$0")/../.."

export ANDROID_HOME="${ANDROID_HOME:-$HOME/Android/Sdk}"
# This Gradle/AGP needs Android Studio's bundled JDK; the system JDK is too new.
export JAVA_HOME="${CHEAPHUNTER_JAVA_HOME:-/opt/android-studio/jbr}"
export PATH="$ANDROID_HOME/emulator:$ANDROID_HOME/platform-tools:$JAVA_HOME/bin:$PATH"
unset CI # CI=1 disables Metro's file watching (edits would never reach the app)

echo "Cheap Hunter: starting"
for tool in adb emulator java; do
  command -v "$tool" >/dev/null || { echo "Cheap Hunter: ERROR $tool not found (ANDROID_HOME=$ANDROID_HOME JAVA_HOME=$JAVA_HOME)"; exit 1; }
done

if ! adb devices | grep -qE '^(emulator-[0-9]+|[A-Za-z0-9]+)\s+device$'; then
  avd="${CHEAPHUNTER_AVD:-$(emulator -list-avds | head -n1)}"
  [ -n "$avd" ] || { echo "Cheap Hunter: ERROR no emulator found — create one in Android Studio's Device Manager"; exit 1; }
  echo "Cheap Hunter: booting emulator $avd"
  # Double fork + setsid: the emulator is re-parented away from this task, so stopping the
  # debug session (which kills the task's whole process tree) leaves the emulator running.
  (setsid nohup emulator -avd "$avd" >/dev/null 2>&1 < /dev/null &)
fi
adb wait-for-device
until [ "$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = 1 ]; do sleep 2; done
adb reverse tcp:8081 tcp:8081 >/dev/null 2>&1 || true
echo "Cheap Hunter: device ready"

metro_up() { curl -fsS --max-time 2 http://127.0.0.1:8081/status 2>/dev/null | grep -q 'packager-status:running'; }

# `expo run:android` only starts Metro AFTER Gradle finishes, which left the debugger stuck on
# "waiting for bundler" for the whole build (forever, if the build failed). So start Metro first,
# then build + install + open the app against it with --no-bundler (which targets :8081).
if metro_up; then
  echo "Cheap Hunter: reusing the bundler already running on :8081"
  metro_pid=""
else
  npx expo start --dev-client --port 8081 < /dev/null &
  metro_pid=$!
  trap '[ -n "$metro_pid" ] && kill "$metro_pid" 2>/dev/null' EXIT INT TERM
  for _ in $(seq 1 120); do
    metro_up && break
    kill -0 "$metro_pid" 2>/dev/null || { echo "Cheap Hunter: ERROR Metro exited during startup"; exit 1; }
    sleep 1
  done
  metro_up || { echo "Cheap Hunter: ERROR Metro did not come up on :8081 within 2 minutes"; exit 1; }
fi
echo "Cheap Hunter: bundler ready on :8081"

# Skip Gradle + install when nothing native changed since this device's last build: Expo's
# fingerprint hashes the native inputs (native packages, app config, config plugins, icons) —
# JS/TS edits don't affect it and reach the app through Metro anyway. Saves ~1 min per launch.
PKG=com.cheaphunter.app
serial="$(adb get-serialno 2>/dev/null | tr -d '\r')"
stamp="android/.cheaphunter-builds/${serial:-device}"
fingerprint="$(node -e 'require("@expo/fingerprint").createFingerprintAsync(".", { platforms: ["android"], ignorePaths: ["android/**", "ios/**"] }).then((f) => console.log(f.hash))' 2>/dev/null || true)"
installed=false
adb shell pm path "$PKG" 2>/dev/null | grep -q '^package:' && installed=true

if [ "${CHEAPHUNTER_FORCE_BUILD:-}" != 1 ] && $installed && [ -n "$fingerprint" ] && [ -d android ] \
   && [ "$(cat "$stamp" 2>/dev/null)" = "$fingerprint" ]; then
  echo "Cheap Hunter: no native changes since the last build — skipping the build"
  adb shell am force-stop "$PKG"
  adb shell "am start -a android.intent.action.VIEW -d 'exp+cheap-hunter://expo-development-client/?url=http%3A%2F%2F127.0.0.1%3A8081&__expo_disable_fab=1' $PKG" >/dev/null
else
  if ! $installed; then why="app not installed on this device"
  elif [ ! -d android ] || [ ! -f "$stamp" ]; then why="no previous build recorded"
  elif [ "${CHEAPHUNTER_FORCE_BUILD:-}" = 1 ]; then why="forced"
  else why="native code or config changed"; fi
  echo "Cheap Hunter: building ($why; a full native build takes a few minutes, otherwise ~1 min)"
  if ! npx expo run:android --no-bundler; then
    echo "Cheap Hunter: ERROR build/install failed (see above)"
    exit 1
  fi
  if [ -n "$fingerprint" ]; then mkdir -p "$(dirname "$stamp")" && echo "$fingerprint" > "$stamp"; fi
fi
echo "Cheap Hunter: app launched; Metro keeps running here (stop the debug session to quit)"
if [ -n "$metro_pid" ]; then wait "$metro_pid"; fi
