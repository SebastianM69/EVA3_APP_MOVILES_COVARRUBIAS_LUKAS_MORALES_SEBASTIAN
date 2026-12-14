#!/usr/bin/env bash
set -euo pipefail

api_level="${1:?Pass the Android API level as the first argument}"
scenario="${2:-${MAESTRO_SCENARIO:-all}}"
runner_temp="${RUNNER_TEMP:-${TMPDIR:-/tmp}}"
step_summary="${GITHUB_STEP_SUMMARY:-/dev/null}"
apk_path="${ANDROID_APK_PATH:-android/app/build/outputs/apk/release/app-release.apk}"
maestro_log="$runner_temp/android-maestro.log"
maestro_sanitized_log="$runner_temp/android-maestro-sanitized.log"

redact_auth_log() {
  sed -E \
    -e 's#To verify the email address .*#Auth Emulator verification link [REDACTED]#' \
    -e 's#To reset the password for .*#Auth Emulator password reset link [REDACTED]#' \
    -e 's#oobCode=[^&[:space:]]+#oobCode=[REDACTED]#g' \
    -e 's#idToken=[^&[:space:]]+#idToken=[REDACTED]#g' \
    -e 's#refreshToken=[^&[:space:]]+#refreshToken=[REDACTED]#g' \
    -e 's#newPassword=[^&[:space:]]+#newPassword=[REDACTED]#g' \
    -e 's#Bearer[[:space:]]+[^[:space:]]+#Bearer [REDACTED]#g' \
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
if [ ! -f "$apk_path" ]; then
  echo "::error title=Android APK missing::No release APK at $apk_path."
  exit 1
fi
if [ "$scenario" = 'performance' ] && [ "$api_level" != '36.1' ]; then
  echo "::error title=Unsupported benchmark API::Performance runs on Android API 36.1; received $api_level."
  exit 1
fi

export ANDROID_API_LEVEL="$api_level"
export MOBILE_BUILD_MANIFEST="${MOBILE_BUILD_MANIFEST:-}"
adb emu geo fix -70.66 -33.45
adb install -r "$apk_path"

if [ "$scenario" = 'performance' ]; then
  performance_log="$runner_temp/android-performance.log"
  performance_sanitized_log="$runner_temp/android-performance-sanitized.log"
  set +e
  MAESTRO_CLI_NO_ANALYTICS=1 MAESTRO_DISABLE_UPDATE_CHECK=true MAESTRO_DRIVER_STARTUP_TIMEOUT=180000 \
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
    error_detail="$(grep -Ei 'Error:|failed|failure|timeout|assertion|not found|Unable|Exception' "$performance_sanitized_log" | tail -n 5 | paste -sd ' | ' - | cut -c1-700 || true)"
    error_detail="${error_detail//'%'/'%25'}"
    error_detail="${error_detail//$'\r'/'%0D'}"
    error_detail="${error_detail//$'\n'/'%0A'}"
    error_detail="${error_detail//'::'/'%3A%3A'}"
    if [ -z "$error_detail" ]; then error_detail="Exit code $performance_status; inspect the step summary and Maestro artifacts."; fi
    echo "::error title=Maestro Android performance failed::$error_detail"
    exit "$performance_status"
  fi
  echo 'Maestro Android performance benchmark: PASS' >> "$step_summary"
  exit 0
fi

set +e
MAESTRO_CLI_NO_ANALYTICS=1 MAESTRO_DISABLE_UPDATE_CHECK=true MAESTRO_DRIVER_STARTUP_TIMEOUT=180000 \
  MAESTRO_SCENARIO="$scenario" npm run test:e2e:maestro:android > "$maestro_log" 2>&1
suite_status=$?
set -e
redact_auth_log "$maestro_log" > "$maestro_sanitized_log"
if [ "$suite_status" -ne 0 ]; then
  {
    echo "### Maestro Android scenario '$scenario' failure (API $api_level)"
    echo 'Last 100 lines (Auth Emulator codes redacted):'
    echo '```text'
    tail -n 100 "$maestro_sanitized_log"
    echo '```'
  } >> "$step_summary"
  error_detail="$(grep -Ei 'Error:|failed|failure|timeout|assertion|not found|Unable|Exception' "$maestro_sanitized_log" | tail -n 5 | paste -sd ' | ' - | cut -c1-700 || true)"
  error_detail="${error_detail//'%'/'%25'}"
  error_detail="${error_detail//$'\r'/'%0D'}"
  error_detail="${error_detail//$'\n'/'%0A'}"
  error_detail="${error_detail//'::'/'%3A%3A'}"
  if [ -z "$error_detail" ]; then error_detail="Exit code $suite_status; inspect the step summary and Maestro artifacts."; fi
  echo "::error title=Maestro Android scenario failed::$error_detail"
  exit "$suite_status"
fi

echo "Maestro Android scenario '$scenario' (API $api_level): PASS" >> "$step_summary"
