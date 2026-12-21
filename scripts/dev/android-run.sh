#!/usr/bin/env bash
# One-stop Android dev launch (VS Code "Run on Android emulator", or `npm run android`):
# boots the emulator if needed, starts the Vite dev server, and installs + opens the app.
#
# The dev build loads the app from Vite over `adb reverse`, so code edits show up
# instantly (hot reload) — no rebuild. Gradle only runs when something native changed
# (plugins, android/ project, Capacitor config). Set CHEAPHUNTER_FORCE_BUILD=1 to force it.
# Debug the WebView in Chrome/Chromium at chrome://inspect.
set -euo pipefail
cd "$(dirname "$0")/../.."

export ANDROID_HOME="${ANDROID_HOME:-$HOME/Android/Sdk}"
# This Gradle/AGP needs Android Studio's bundled JDK; the system JDK is too new.
export JAVA_HOME="${CHEAPHUNTER_JAVA_HOME:-/opt/android-studio/jbr}"
export PATH="$ANDROID_HOME/emulator:$ANDROID_HOME/platform-tools:$JAVA_HOME/bin:$PATH"
PORT=5173
PKG=com.cheaphunter.app

echo "Cheap Hunter: starting"
for tool in adb emulator java; do
  command -v "$tool" >/dev/null || { echo "Cheap Hunter: ERROR $tool not found (ANDROID_HOME=$ANDROID_HOME JAVA_HOME=$JAVA_HOME)"; exit 1; }
done

if ! adb devices | grep -qE '^(emulator-[0-9]+|[A-Za-z0-9]+)\s+device$'; then
  avd="${CHEAPHUNTER_AVD:-$(emulator -list-avds | head -n1)}"
  [ -n "$avd" ] || { echo "Cheap Hunter: ERROR no emulator found — create one in Android Studio's Device Manager"; exit 1; }
  echo "Cheap Hunter: booting emulator $avd"
  # Double fork + setsid: stopping the VS Code task (which kills its process tree) leaves the emulator running.
  (setsid nohup emulator -avd "$avd" >/dev/null 2>&1 < /dev/null &)
fi
adb wait-for-device
until [ "$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = 1 ]; do sleep 2; done
adb reverse tcp:$PORT tcp:$PORT >/dev/null
echo "Cheap Hunter: device ready"

vite_up() { curl -fsS --max-time 2 "http://127.0.0.1:$PORT/" >/dev/null 2>&1; }
if vite_up; then
  echo "Cheap Hunter: reusing the dev server already running on :$PORT"
  vite_pid=""
else
  npx vite --port $PORT --strictPort < /dev/null &
  vite_pid=$!
  trap '[ -n "$vite_pid" ] && kill "$vite_pid" 2>/dev/null' EXIT INT TERM
  for _ in $(seq 1 60); do
    vite_up && break
    kill -0 "$vite_pid" 2>/dev/null || { echo "Cheap Hunter: ERROR the dev server exited during startup"; exit 1; }
    sleep 0.5
  done
  vite_up || { echo "Cheap Hunter: ERROR dev server did not come up on :$PORT"; exit 1; }
fi
echo "Cheap Hunter: dev server ready on :$PORT"

# Native inputs: installed plugin versions, the android/ project, Capacitor config. JS/TS/Vue edits don't count.
native_hash() {
  {
    node -e 'const l=require("./package-lock.json").packages;for(const [k,v] of Object.entries(l))if(/@capacitor|@capawesome|jeep-sqlite/.test(k))console.log(k,v.version)'
    cat capacitor.config.ts
    find android -path android/app/build -prune -o -path android/build -prune -o -path android/.gradle -prune \
      -o -path android/app/src/main/assets -prune -o -path android/.cheaphunter-builds -prune -o -type f -print0 | sort -z | xargs -0 sha1sum
  } | sha1sum | cut -c1-40
}
serial="$(adb get-serialno 2>/dev/null | tr -d '\r')"
stamp="android/.cheaphunter-builds/${serial:-device}"
installed=false
adb shell pm path "$PKG" 2>/dev/null | grep -q '^package:' && installed=true
hash="$(native_hash)"

if [ "${CHEAPHUNTER_FORCE_BUILD:-}" != 1 ] && $installed && [ "$(cat "$stamp" 2>/dev/null)" = "$hash" ]; then
  echo "Cheap Hunter: no native changes since the last build — skipping Gradle"
else
  echo "Cheap Hunter: building the dev app (first build takes a few minutes; later native builds ~30 s)"
  # an empty web bundle is fine: the dev build loads everything from the dev server
  mkdir -p dist && [ -f dist/index.html ] || echo '<!doctype html><title>Cheap Hunter</title>' > dist/index.html
  CAP_SERVER_URL="http://localhost:$PORT" npx cap sync android
  (cd android && ./gradlew --quiet assembleDebug)
  apk=android/app/build/outputs/apk/debug/app-debug.apk
  if ! out="$(adb install -r -t "$apk" 2>&1)"; then
    if grep -qE "INSTALL_FAILED_(UPDATE_INCOMPATIBLE|VERSION_DOWNGRADE)" <<<"$out"; then
      # a build signed with another key, or a newer release build (e.g. from Obtainium): replace it (its app data goes too)
      echo "Cheap Hunter: replacing the installed build (different signature or newer version)"
      adb uninstall "$PKG" >/dev/null
      adb install -t "$apk" >/dev/null
    else
      echo "$out"; echo "Cheap Hunter: ERROR install failed"; exit 1
    fi
  fi
  # sync rewrote android/ assets; hash again so the stamp matches next time
  mkdir -p "$(dirname "$stamp")" && native_hash > "$stamp"
fi
adb shell am force-stop "$PKG"
adb shell monkey -p "$PKG" -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1
# Expose the app's WebView DevTools on :9222 for VS Code's "Attach to app WebView" (chrome://inspect works too).
for _ in $(seq 1 20); do
  pid="$(adb shell pidof "$PKG" 2>/dev/null | tr -d '\r' || true)"
  [ -n "$pid" ] && adb forward tcp:9222 "localabstract:webview_devtools_remote_$pid" >/dev/null && break
  sleep 0.5
done
echo "Cheap Hunter: app launched — edits reload live; debugger on :9222 (stop the task to quit)"
if [ -n "${vite_pid:-}" ]; then wait "$vite_pid"; fi
