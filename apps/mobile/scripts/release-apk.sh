#!/usr/bin/env bash
set -euo pipefail
domain=${1:-}
if [[ ! "$domain" =~ ^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$ || ${#domain} -gt 253 ]]; then
  echo 'Usage: npm run apk:release -- your-domain.in' >&2
  exit 1
fi
: "${VALAM_KEYSTORE:?Set VALAM_KEYSTORE to the absolute path of your private PKCS12 file}"
[[ "$VALAM_KEYSTORE" = /* && -f "$VALAM_KEYSTORE" ]] || { echo 'Keystore not found'; exit 1; }
export EXPO_PUBLIC_API_URL="https://$domain/api"
export VALAM_ABI=${VALAM_ABI:-arm64-v8a,armeabi-v7a,x86_64}
source "$(dirname "$0")/build-android.sh"
tools="$ANDROID_HOME/build-tools/${ANDROID_BUILD_TOOLS:-36.0.0}"
manifest=$("$tools/aapt" dump xmltree "$apk" AndroidManifest.xml)
if grep -E 'networkSecurityConfig|usesCleartextTraffic.*0xffffffff' <<< "$manifest" >/dev/null; then
  echo 'Unexpected network security override in release APK.' >&2
  exit 1
fi
unzip -p "$apk" assets/index.android.bundle | grep -aF "$EXPO_PUBLIC_API_URL" >/dev/null ||
  { echo 'Release API address missing from app bundle.' >&2; exit 1; }
# Re-sign the Gradle output; apksigner prompts for the password on the terminal.
out=.local/Valam-release.apk
"$tools/apksigner" sign --ks "$VALAM_KEYSTORE" --ks-key-alias "${VALAM_KEY_ALIAS:-valam}" \
  --v4-signing-enabled false --out "$out" "$apk"
"$tools/apksigner" verify --print-certs "$out"
echo "Signed APK: apps/mobile/$out · $EXPO_PUBLIC_API_URL"
