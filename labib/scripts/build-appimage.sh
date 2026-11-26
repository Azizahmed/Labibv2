#!/usr/bin/env bash
# Builds Labib's Linux AppImage (x86_64) from the committed tree, in a glibc system (Docker, node:22-bookworm-slim), so the
# packaged native modules are glibc's whatever this machine runs (an Alpine host would package musl ones).
#
# The version is stamped first (year.MMDD.n, no leading zeros: a valid semver, which electron-updater requires; the
# app does not start without one): AppuBot's release pipeline does this with scripts/stamp-version.mjs, and so does this.
#
# Usage: labib/scripts/build-appimage.sh [version] [targets]   (default: today's year.MMDD.1 in UTC; targets: AppImage)
#        labib/scripts/build-appimage.sh '' "AppImage deb"
# Out:   apps/desktop/release/Labib-x86_64.AppImage, labib_amd64.deb
set -euo pipefail
root="$(cd "$(dirname "$0")/../.." && pwd)"
version="${1:-}"; [ -n "$version" ] || version="$(date -u +%Y).$((10#$(date -u +%m%d))).1"
targets="${2:-AppImage}"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
git -C "$root" archive -o "$work/src.tar" HEAD
cat > "$work/build.sh" <<EOF
set -euo pipefail
export CI=1 DEBIAN_FRONTEND=noninteractive
apt-get update -qq && apt-get install -y -qq --no-install-recommends git ca-certificates python3 make g++ binutils xz-utils fakeroot >/dev/null
mkdir -p /build && tar -xf /io/src.tar -C /build && cd /build
corepack enable >/dev/null
node scripts/stamp-version.mjs "$version"
pnpm install --frozen-lockfile --filter "@appubot/desktop..." --filter "@appubot/mcp-bridge..." --filter "@labib/office-mcp..." >/dev/null
pnpm -C packages/mcp-bridge build >/dev/null
pnpm -C labib/packages/office-mcp build >/dev/null
cd apps/desktop
npx electron-vite build --logLevel error
npx electron-builder --linux $targets --x64 --publish never 2>&1 | grep -E "building|⨯|Error|error|stderr|exit code" || true
cp release/*.AppImage release/*.deb /io/ 2>/dev/null || true
EOF
docker run --rm -v "$work:/io" node:22-bookworm-slim bash /io/build.sh
mkdir -p "$root/apps/desktop/release"
for f in "$work"/*.AppImage "$work"/*.deb; do [ -e "$f" ] && mv "$f" "$root/apps/desktop/release/" && echo "built apps/desktop/release/$(basename "$f") (version $version)" && sha256sum "$root/apps/desktop/release/$(basename "$f")"; done
