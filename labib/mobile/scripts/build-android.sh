#!/usr/bin/env bash
# Builds Labib's Android debug APK with its JS inside (it runs without Metro), from a fresh native project.
#
#   labib/mobile/scripts/build-android.sh            # every ABI (a phone or an emulator)
#   ABIS=x86_64 labib/mobile/scripts/build-android.sh  # just the emulator's (faster, smaller)
#   METRO=1 ...                                       # a debug build that loads its JS from Metro instead
#
# Needs the Android SDK (ANDROID_HOME, default ~/Android/Sdk) and JDK 17 (JAVA_HOME, default ~/Android/jdk17), and
# `pnpm install` at the repository root. android/ is generated (Expo's prebuild, not committed). The first build
# downloads sherpa-onnx 2.0.0's Android library from its GitHub release (checked by sha256;
# modules/labib-voice/android/build.gradle). No espeak-ng (GPL-3.0) or piper-phonemize goes in: Nabra Saudi reads
# through the paired computer, and the build fails if espeak-ng comes back (`checkNoEspeak`).
# Notifications: with the owner's google-services.json in labib/mobile (or GOOGLE_SERVICES_JSON=its full path) the app can
# get them; without it everything else works (README.md, "Push notifications").
# The APK: android/app/build/outputs/apk/debug/app-debug.apk.
set -euo pipefail
cd "$(dirname "$0")/.."
export ANDROID_HOME="${ANDROID_HOME:-$HOME/Android/Sdk}"
export JAVA_HOME="${JAVA_HOME:-$HOME/Android/jdk17}"
export PATH="$JAVA_HOME/bin:$ANDROID_HOME/platform-tools:$PATH"
ABIS="${ABIS:-armeabi-v7a,arm64-v8a,x86,x86_64}"

if [ "${METRO:-0}" = "1" ]; then unset LABIB_BUNDLE_DEBUG; else export LABIB_BUNDLE_DEBUG=1; fi

CI=1 npx expo prebuild --platform android --clean --no-install
# prebuild points `npm run android` at `expo run:android`; this project keeps its own scripts
git checkout -- package.json 2>/dev/null || true

if [ -f android/app/google-services.json ]; then echo "Notifications: on (google-services.json is in the build)"
else echo "Notifications: OFF (no google-services.json: README.md, \"Push notifications\")"; fi

cd android
./gradlew :app:assembleDebug -PreactNativeArchitectures="$ABIS" --console=plain
echo "APK: $(pwd)/app/build/outputs/apk/debug/app-debug.apk"
