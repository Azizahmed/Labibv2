#!/usr/bin/env bash
# Builds labib-vz on a Mac and signs it (docs/PLAN.md, 8.1). Run it on macOS 13 or newer with Xcode or the Command
# Line Tools (Swift 5.9 or newer). Nothing here runs on Linux.
#
#   ./build.sh                       build, sign ad hoc (the helper runs on THIS Mac only: development)
#   SIGN_ID="Developer ID Application: Name (TEAMID)" ./build.sh
#                                    build, sign with the Developer ID and the hardened runtime (a release)
#   SIGN_ID=... NOTARY_PROFILE=labib-notary ./build.sh
#                                    ... and notarize it (the profile is made once with `xcrun notarytool store-credentials`)
#   ./build.sh --universal           arm64 and x86_64 in one binary (a release for Apple Silicon and Intel Macs)
#
# The result is .build/labib-vz (signed), the file `labib/vmd/build.sh` stages into lib/labib/ on a Mac.
set -euo pipefail
cd "$(dirname "$0")"

universal=""
for arg in "$@"; do
  case "$arg" in
    --universal) universal=1 ;;
    -h|--help) awk 'NR > 1 && !/^#/ { exit } NR > 1 { sub(/^# ?/, ""); print }' "$0"; exit 0 ;;
    *) echo "build.sh: unknown option $arg" >&2; exit 1 ;;
  esac
done

if [ "$(uname -s)" != Darwin ]; then
  echo "build.sh: labib-vz builds only on macOS" >&2
  exit 1
fi

archs=()
if [ -n "$universal" ]; then
  archs=(--arch arm64 --arch x86_64)
fi

swift build -c release ${archs[@]+"${archs[@]}"}
bin="$(swift build -c release ${archs[@]+"${archs[@]}"} --show-bin-path)/labib-vz"
mkdir -p .build
cp "$bin" .build/labib-vz

sign_id="${SIGN_ID:--}"   # "-" is an ad hoc signature
if [ "$sign_id" = "-" ]; then
  # Ad hoc: enough for this Mac (the entitlement is honoured for a locally built, ad hoc signed binary on a Mac
  # with SIP on; if `labib-vz check` says not_entitled, see README.md, "Signing").
  codesign --force --sign - --entitlements labib-vz.entitlements .build/labib-vz
else
  codesign --force --timestamp --options runtime --sign "$sign_id" --entitlements labib-vz.entitlements .build/labib-vz
fi
codesign --verify --verbose=2 .build/labib-vz
codesign -d --entitlements - .build/labib-vz 2>&1 | grep -q com.apple.security.virtualization \
  || { echo "build.sh: the entitlement is missing from the signed binary" >&2; exit 1; }

if [ -n "${NOTARY_PROFILE:-}" ]; then
  if [ "$sign_id" = "-" ]; then
    echo "build.sh: notarization needs SIGN_ID (a Developer ID Application certificate)" >&2
    exit 1
  fi
  # Notarization takes a zip (a bare binary cannot be stapled; the app's own notarization covers it once it is
  # inside the app bundle, and this check makes sure the helper passes on its own first).
  zip -j .build/labib-vz.zip .build/labib-vz
  xcrun notarytool submit .build/labib-vz.zip --keychain-profile "$NOTARY_PROFILE" --wait
  rm -f .build/labib-vz.zip
fi

echo "built and signed: $PWD/.build/labib-vz"
.build/labib-vz version
.build/labib-vz check || true
