#!/usr/bin/env bash
set -euo pipefail

api_level="${1:?Pass the Android API level as the first argument}"
runner_temp="${RUNNER_TEMP:?RUNNER_TEMP is required}"
step_summary="${GITHUB_STEP_SUMMARY:?GITHUB_STEP_SUMMARY is required}"
wdio_log="$runner_temp/android-wdio.log"

redact_auth_log() {
  sed -E \
    -e 's#To verify the email address .*#Auth Emulator verification link [REDACTED]#' \
    -e 's#To reset the password for .*#Auth Emulator password reset link [REDACTED]#' \
    -e 's#oobCode=[^&[:space:]]+#oobCode=[REDACTED]#g' \
    -e 's#idToken=[^&[:space:]]+#idToken=[REDACTED]#g' \
    -e 's#refreshToken=[^&[:space:]]+#refreshToken=[REDACTED]#g' \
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
  fi
}
trap capture_android_js_logcat EXIT

mkdir -p artifacts
adb emu geo fix -70.66 -33.45
adb install android/app/build/outputs/apk/release/app-release.apk

set +e
npm run test:e2e:android 2>&1 | tee "$wdio_log"
test_status=${PIPESTATUS[0]}
set -e

if [ "$test_status" -ne 0 ]; then
  sanitized_log="$runner_temp/android-wdio-sanitized.log"
  redact_auth_log "$wdio_log" > "$sanitized_log"
  {
    echo '### WDIO Android failure'
    echo 'Last 80 lines (Auth Emulator codes redacted):'
    echo '```text'
    tail -n 80 "$sanitized_log"
    echo '```'
  } >> "$step_summary"
  error_detail="$(grep -Ei 'Error:|failed|failure|timeout|assertion|NoSuch|not found|Unable' "$sanitized_log" | tail -n 5 | paste -sd ' | ' - | cut -c1-700 || true)"
  error_detail="${error_detail//'%'/'%25'}"
  error_detail="${error_detail//$'\r'/'%0D'}"
  error_detail="${error_detail//$'\n'/'%0A'}"
  error_detail="${error_detail//'::'/'%3A%3A'}"
  if [ -z "$error_detail" ]; then error_detail="Exit code $test_status; inspect the step summary."; fi
  echo "::error title=WDIO Android failed::$error_detail"
  exit "$test_status"
fi

if [ "$api_level" = '36.1' ]; then
  performance_log="$runner_temp/android-performance.log"
  set +e
  npm run test:performance:android 2>&1 | tee "$performance_log"
  test_status=${PIPESTATUS[0]}
  set -e
  if [ "$test_status" -ne 0 ]; then
    {
      echo '### Android performance test failure'
      echo 'Last 80 lines:'
      echo '```text'
      tail -n 80 "$performance_log"
      echo '```'
    } >> "$step_summary"
    echo "::error title=Android performance test failed::Exit code $test_status; inspect the step summary."
    exit "$test_status"
  fi
fi
