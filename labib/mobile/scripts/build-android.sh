#!/usr/bin/env bash
# Builds Labib's Android debug APK with its JS inside (it runs without Metro), from a fresh native project.
#
#   labib/mobile/scripts/build-android.sh            # every ABI (a phone or an emulator)
#   ABIS=x86_64 labib/mobile/scripts/build-android.sh  # just the emulator's (faster, smaller)
#   METRO=1 ...                                       # a debug build that loads its JS from Metro instead
#   RELEASE=1 ...                                     # the APK people download: a release build for arm64-v8a (small)
#
# Needs the Android SDK (ANDROID_HOME, default ~/Android/Sdk) and JDK 17 (JAVA_HOME, default ~/Android/jdk17), and
# `pnpm install` at the repository root. On Windows it also needs CMake 3.31.6 from the SDK and
# a repository in a short folder (C:\Users\<name>\lbr works, a T3 worktree is too deep). android/ is generated (Expo's
# prebuild, not committed). The first build downloads sherpa-onnx 2.0.0's Android library from its GitHub release (checked by sha256;
# modules/labib-voice/android/build.gradle). No espeak-ng (GPL-3.0) or piper-phonemize goes in: Nabra Saudi reads
# through the paired computer, and the build fails if espeak-ng comes back (`checkNoEspeak`).
# Notifications: with the owner's google-services.json in labib/mobile (or GOOGLE_SERVICES_JSON=its full path) the app can
# get them; without it everything else works (README.md, "Push notifications").
# The APK: android/app/build/outputs/apk/debug/app-debug.apk, or apk/release/app-release.apk. The release one is signed
# with Labib's own private key (plugins/withReleaseSigning.js), kept outside the repository in LABIB_KEYS (default
# ~/labib-keys: labib-android.keystore and labib-android.password.txt). An APK signed with another key can't update an
# installed Labib, so losing it means everyone installs again. A new APK for people needs a higher `versionCode`.
set -euo pipefail
cd "$(dirname "$0")/.."
export ANDROID_HOME="${ANDROID_HOME:-$HOME/Android/Sdk}"
export JAVA_HOME="${JAVA_HOME:-$HOME/Android/jdk17}"
export PATH="$JAVA_HOME/bin:$ANDROID_HOME/platform-tools:$PATH"
if [ "${RELEASE:-0}" = "1" ]; then VARIANT=release TASK=assembleRelease ABIS="${ABIS:-arm64-v8a}"
else VARIANT=debug TASK=assembleDebug ABIS="${ABIS:-armeabi-v7a,arm64-v8a,x86,x86_64}"; fi

if [ "$VARIANT" = release ]; then
  KEYS="${LABIB_KEYS:-$HOME/labib-keys}"
  for f in labib-android.keystore labib-android.password.txt; do
    [ -f "$KEYS/$f" ] || { echo "Labib's signing key is missing: $KEYS/$f. Bring it back from its backup; don't make a new one."; exit 1; }
  done
  native() { if command -v cygpath >/dev/null; then cygpath -m "$1"; else echo "$1"; fi; }
  LABIB_ANDROID_KEYSTORE="$(native "$KEYS/labib-android.keystore")"
  LABIB_ANDROID_KEYSTORE_PASSWORD_FILE="$(native "$KEYS/labib-android.password.txt")"
  export LABIB_ANDROID_KEYSTORE LABIB_ANDROID_KEYSTORE_PASSWORD_FILE
fi

if [ "${METRO:-0}" = "1" ]; then unset LABIB_BUNDLE_DEBUG; else export LABIB_BUNDLE_DEBUG=1; fi

CI=1 pnpm exec expo prebuild --platform android --clean --no-install
# prebuild points `npm run android` at `expo run:android`; this project keeps its own scripts
git checkout -- package.json 2>/dev/null || true

if [ -f android/app/google-services.json ]; then echo "Notifications: on (google-services.json is in the build)"
else echo "Notifications: OFF (no google-services.json: README.md, \"Push notifications\")"; fi

# Windows: a short folder and a newer CMake for the libraries' native code (windows-native.init.gradle)
NATIVE=()
case "$(uname -s)" in MINGW*|MSYS*)
  [ -d "$ANDROID_HOME/cmake/3.31.6" ] || { echo "Install CMake 3.31.6 first: sdkmanager 'cmake;3.31.6'"; exit 1; }
  NATIVE=(--init-script "$(cygpath -w "$PWD/scripts/windows-native.init.gradle")") ;;
esac

cd android
./gradlew "${NATIVE[@]}" ":app:$TASK" -PreactNativeArchitectures="$ABIS" --console=plain
echo "APK: $(pwd)/app/build/outputs/apk/$VARIANT/app-$VARIANT.apk"
