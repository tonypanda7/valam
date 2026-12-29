#!/usr/bin/env bash
# Shared build step, sourced by the USB and signed release scripts.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
export ANDROID_HOME="${ANDROID_HOME:-$HOME/Android/sdk}"
if [[ -z "${JAVA_HOME:-}" && -x "$HOME/Android/jdk17/bin/java" ]]; then
  export JAVA_HOME="$HOME/Android/jdk17"
fi
if [[ -n "${JAVA_HOME:-}" ]]; then
  export PATH="$JAVA_HOME/bin:$PATH"
fi
export NODE_ENV=production EXPO_NO_DOTENV=1
npx expo prebuild --platform android --no-install
# Gradle does not track EXPO_PUBLIC_API_URL as an input. Always rebundle
# when switching between the USB and public builds.
(
  cd android
  ./gradlew :app:createBundleReleaseJsAndAssets --rerun :app:assembleRelease --max-workers=2 \
    -PreactNativeArchitectures="${VALAM_ABI:-arm64-v8a}" \
    -Dorg.gradle.parallel=false \
    -Dorg.gradle.jvmargs="-Xmx3g -XX:MaxMetaspaceSize=1g"
)
mkdir -p .local
apk=android/app/build/outputs/apk/release/app-release.apk
