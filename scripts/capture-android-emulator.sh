#!/usr/bin/env bash
set -euo pipefail

sdk_root="${ANDROID_HOME:-${ANDROID_SDK_ROOT:?Android SDK is unavailable}}"
emulator="$sdk_root/emulator/emulator"
real_emulator="$sdk_root/emulator/emulator.real"

if [[ ! -x "$emulator" ]]; then
  echo "::error title=Android emulator diagnostics::Emulator executable not found at $emulator"
  exit 1
fi

if [[ -e "$real_emulator" ]]; then
  echo "::error title=Android emulator diagnostics::Unexpected existing wrapper target at $real_emulator"
  exit 1
fi

mv "$emulator" "$real_emulator"
cat > "$emulator" <<'WRAPPER'
#!/usr/bin/env bash
set -euo pipefail
sdk_root="${ANDROID_HOME:-${ANDROID_SDK_ROOT:?Android SDK is unavailable}}"
exec -a "$sdk_root/emulator/emulator" "$sdk_root/emulator/emulator.real" "$@" >> "${RUNNER_TEMP:?RUNNER_TEMP is required}/android-emulator-startup.log" 2>&1
WRAPPER
chmod +x "$emulator"
echo "Installed temporary emulator startup log capture."
