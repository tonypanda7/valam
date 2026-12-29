#!/usr/bin/env bash
set -euo pipefail
export EXPO_PUBLIC_API_URL=http://127.0.0.1:3200
source "$(dirname "$0")/build-android.sh"
cp "$apk" .local/Valam-USB.apk
echo "Test APK: apps/mobile/.local/Valam-USB.apk"
