#!/bin/bash
# Builds a release APK for trying the app on Android phones by sideloading.
# Not for the Play Store: the APK is signed with the debug keystore that `expo prebuild` generates.
#
#   npm run apk --workspace apps/mobile
#
# Output: builds/astly-check-<version>-<date>-<time>.apk at the repo root. Needs JDK 17 and the Android SDK.
set -euo pipefail

cd "$(dirname "$0")/.."

# Expo CLI reports anonymous usage statistics unless told not to.
export EXPO_NO_TELEMETRY=1
export ANDROID_HOME="${ANDROID_HOME:-$HOME/Library/Android/sdk}"
if [ ! -d "$ANDROID_HOME/platform-tools" ]; then
  echo "Android SDK not found at $ANDROID_HOME. Set ANDROID_HOME (docs/plan.md, section 2)." >&2
  exit 1
fi

# Regenerate apps/mobile/android from app.config.ts. --no-clean keeps the previous Gradle output
# so the next build is incremental; delete apps/mobile/android to start from scratch.
npx expo prebuild --platform android --no-install --no-clean

# ARM only, which covers phones and tablets. An emulator on an Intel machine would also need x86_64.
(cd android && ./gradlew :app:assembleRelease -PreactNativeArchitectures=arm64-v8a,armeabi-v7a)

version=$(node -p "require('./package.json').version")
out_dir="$(cd ../.. && pwd)/builds"
out="$out_dir/astly-check-$version-$(date +%Y%m%d-%H%M).apk"

mkdir -p "$out_dir"
cp android/app/build/outputs/apk/release/app-release.apk "$out"
echo "APK: $out"
echo "Built from commit $(git describe --always --dirty 2>/dev/null || echo unknown)"
