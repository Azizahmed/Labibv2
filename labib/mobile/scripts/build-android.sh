#!/usr/bin/env bash
# Builds Labib's Android debug APK with its JS inside (it runs without Metro), from a fresh native project.
#
#   labib/mobile/scripts/build-android.sh            # every ABI (a phone or an emulator)
#   ABIS=x86_64 labib/mobile/scripts/build-android.sh  # just the emulator's (faster, smaller)
#   METRO=1 ...                                       # a debug build that loads its JS from Metro instead
#   PHONEMIZER=0 ...                                  # leave piper-phonemize (espeak-ng, GPL-3.0) out: Nabra Saudi can't read
#
# Needs the Android SDK (ANDROID_HOME, default ~/Android/Sdk) and JDK 17 (JAVA_HOME, default ~/Android/jdk17), and
# `pnpm install` at the repository root. android/ is generated (Expo's prebuild, not committed). The first build
# downloads sherpa-onnx 2.0.0's and piper-phonemize 1.6.1's Android libraries from their GitHub releases (checked by
# sha256; modules/labib-voice/android/build.gradle). The APK: android/app/build/outputs/apk/debug/app-debug.apk.
set -euo pipefail
cd "$(dirname "$0")/.."
export ANDROID_HOME="${ANDROID_HOME:-$HOME/Android/Sdk}"
export JAVA_HOME="${JAVA_HOME:-$HOME/Android/jdk17}"
export PATH="$JAVA_HOME/bin:$ANDROID_HOME/platform-tools:$PATH"
ABIS="${ABIS:-armeabi-v7a,arm64-v8a,x86,x86_64}"

if [ "${METRO:-0}" = "1" ]; then unset LABIB_BUNDLE_DEBUG; else export LABIB_BUNDLE_DEBUG=1; fi
if [ "${PHONEMIZER:-1}" = "0" ]; then export LABIB_VOICE_PHONEMIZER=0; fi

CI=1 npx expo prebuild --platform android --clean --no-install
# prebuild points `npm run android` at `expo run:android`; this project keeps its own scripts
git checkout -- package.json 2>/dev/null || true

cd android
./gradlew :app:assembleDebug -PreactNativeArchitectures="$ABIS" --console=plain
echo "APK: $(pwd)/app/build/outputs/apk/debug/app-debug.apk"
