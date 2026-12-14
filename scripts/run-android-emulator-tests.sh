#!/usr/bin/env bash
set -euo pipefail

api_level="${1:?Pass the Android API level as the first argument}"
runner_temp="${RUNNER_TEMP:?RUNNER_TEMP is required}"
step_summary="${GITHUB_STEP_SUMMARY:?GITHUB_STEP_SUMMARY is required}"
maestro_log="$runner_temp/android-maestro.log"

redact_auth_log() {
  sed -E \
    -e 's#To verify the email address .*#Auth Emulator verification link [REDACTED]#' \
    -e 's#To reset the password for .*#Auth Emulator password reset link [REDACTED]#' \
    -e 's#oobCode=[^&[:space:]]+#oobCode=[REDACTED]#g' \
    -e 's#idToken=[^&[:space:]]+#idToken=[REDACTED]#g' \
    -e 's#refreshToken=[^&[:space:]]+#refreshToken=[REDACTED]#g' \
    -e 's#Inputting text:.*#Inputting text: [REDACTED]#g' \
    -e 's#[[:alnum:]._%+-]+@example\.test#[TEST_EMAIL]#g' \
    "$1"
}

capture_android_js_logcat() {
  local script_status=$?
  mkdir -p artifacts
  local boot_completed surfaceflinger
  boot_completed="$(timeout 10s adb shell getprop sys.boot_completed 2>&1 || true)"
  surfaceflinger="$(timeout 10s adb shell pidof surfaceflinger 2>&1 || true)"
  printf 'boot_completed=%s\nsurfaceflinger=%s\n' "$boot_completed" "$surfaceflinger" \
    > "$runner_temp/android-emulator-runtime.txt"
  timeout 30s adb logcat -d -v threadtime 2>&1 |
    redact_auth_log /dev/stdin |
    tail -n 1000 > artifacts/android-logcat.txt || true
  timeout 20s adb logcat -d -v threadtime ReactNativeJS:E '*:S' 2>&1 |
    redact_auth_log /dev/stdin |
    tail -n 500 > artifacts/android-js-logcat.txt || true

  if [ "$script_status" -ne 0 ]; then
    local startup_detail
    startup_detail="$(grep -F '[database-init]' artifacts/android-js-logcat.txt | tail -n 1 | cut -c1-400 || true)"
    if [ -n "$startup_detail" ]; then
      startup_detail="${startup_detail//'%'/'%25'}"
      startup_detail="${startup_detail//$'\r'/'%0D'}"
      startup_detail="${startup_detail//$'\n'/'%0A'}"
      startup_detail="${startup_detail//'::'/'%3A%3A'}"
      {
        echo '### Android database initialization failure'
        echo 'Sanitized React Native log:'
        echo '```text'
        echo "$startup_detail"
        echo '```'
      } >> "$step_summary"
      echo "::error title=Android database initialization::$startup_detail"
    fi
    local app_detail
    app_detail="$(grep -Ei 'ReactNativeJS|Firebase|auth/|SQLite|network|CLEARTEXT|cleartext|database-init|Exception|Error' artifacts/android-js-logcat.txt | tail -n 30 | cut -c1-500 || true)"
    if [ -n "$app_detail" ]; then
      {
        echo '### Android React Native diagnostic excerpt'
        echo '```text'
        printf '%s\n' "$app_detail"
        echo '```'
      } >> "$step_summary"
    fi
  fi
}
trap capture_android_js_logcat EXIT

mkdir -p artifacts
adb emu geo fix -70.66 -33.45
adb install android/app/build/outputs/apk/release/app-release.apk

set +e
MAESTRO_CLI_NO_ANALYTICS=1 MAESTRO_DRIVER_STARTUP_TIMEOUT=180000 \
  npm run test:e2e:maestro:android > "$maestro_log" 2>&1
test_status=$?
set -e

sanitized_log="$runner_temp/android-maestro-sanitized.log"
redact_auth_log "$maestro_log" > "$sanitized_log"
if [ "$test_status" -ne 0 ]; then
  {
    echo '### Maestro Android E2E suite failure'
    echo 'Last 100 lines (Auth Emulator codes redacted):'
    echo '```text'
    tail -n 100 "$sanitized_log"
    echo '```'
  } >> "$step_summary"
  error_detail="$(grep -Ei 'Error:|failed|failure|timeout|assertion|not found|Unable|Exception' "$sanitized_log" | tail -n 5 | paste -sd ' | ' - | cut -c1-700 || true)"
  error_detail="${error_detail//'%'/'%25'}"
  error_detail="${error_detail//$'\r'/'%0D'}"
  error_detail="${error_detail//$'\n'/'%0A'}"
  error_detail="${error_detail//'::'/'%3A%3A'}"
  if [ -z "$error_detail" ]; then error_detail="Exit code $test_status; inspect the step summary."; fi
  echo "::error title=Maestro Android E2E suite failed::$error_detail"
  exit "$test_status"
fi

echo 'Maestro Android E2E suite: PASS' >> "$step_summary"

if [ "$api_level" = '36.1' ]; then
  # CI uses a throwaway emulator; reset its app data for a clean performance dataset.
  adb shell pm clear com.sebastianm69.eva2todo
  performance_log="$runner_temp/android-performance.log"
  performance_sanitized_log="$runner_temp/android-performance-sanitized.log"
  set +e
  MAESTRO_CLI_NO_ANALYTICS=1 MAESTRO_DRIVER_STARTUP_TIMEOUT=180000 \
    npm run test:performance:maestro:android > "$performance_log" 2>&1
  performance_status=$?
  set -e
  redact_auth_log "$performance_log" > "$performance_sanitized_log"
  if [ "$performance_status" -ne 0 ]; then
    {
      echo '### Maestro Android performance benchmark failure'
      echo 'Last 100 lines (Auth Emulator codes redacted):'
      echo '```text'
      tail -n 100 "$performance_sanitized_log"
      echo '```'
    } >> "$step_summary"
    tail -n 100 "$performance_sanitized_log" >&2
    exit "$performance_status"
  fi
  echo 'Maestro Android performance benchmark: PASS' >> "$step_summary"
fi
