#!/usr/bin/env bash
# Builds Labib's Linux AppImage (x86_64) from the committed tree, in a glibc system (Docker, node:22-bookworm-slim), so the
# packaged native modules are glibc's whatever this machine runs (an Alpine host would package musl ones).
#
# The version is stamped first (year.MMDD.n, no leading zeros: a valid semver, which electron-updater requires; the
# app does not start without one): AppuBot's release pipeline does this with scripts/stamp-version.mjs, and so does this.
#
# The local computer (labib-vmd, its helper, Cloud Hypervisor and its firmware) goes in when labib/vmd/build.sh has staged
# it in labib/vmd/dist/lib/labib (not in git): run labib/vmd/fetch-vm-tools.sh and labib/vmd/build.sh first. labib-sleeper
# (hibernation) goes in the same folder; it is built here if missing (labib/vmd/build.sh --sleeper-only).
#
# Usage: labib/scripts/build-appimage.sh [--local] [version] [targets]   (default: today's year.MMDD.1 in UTC; targets: AppImage)
#        labib/scripts/build-appimage.sh '' "AppImage deb"
#   --local  build on this machine instead of in Docker: a glibc Linux with Node 22, pnpm, python3, make and g++. The same
#            steps, with this machine's package store (much faster where containers reach the npm registry slowly).
# Out:   apps/desktop/release/Labib-x86_64.AppImage, labib_amd64.deb
set -euo pipefail
root="$(cd "$(dirname "$0")/../.." && pwd)"
local=""
if [ "${1:-}" = "--local" ]; then local=1; shift; fi
version="${1:-}"; [ -n "$version" ] || version="$(date -u +%Y).$((10#$(date -u +%m%d))).1"
targets="${2:-AppImage}"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
git -C "$root" archive -o "$work/src.tar" HEAD
# hibernation's sleeper (labib/packages/hibernate) is built here when it isn't staged yet: a static musl binary, so the
# Docker build can pack it as it is (`labib/vmd/build.sh --sleeper-only`; needs cargo and the musl target)
# rustup installs cargo in ~/.cargo/bin, which a non-login shell may not have on its PATH
[ -d "$HOME/.cargo/bin" ] && export PATH="$HOME/.cargo/bin:$PATH"
if [ ! -x "$root/labib/vmd/dist/lib/labib/labib-sleeper" ] && command -v cargo >/dev/null; then
  "$root/labib/vmd/build.sh" --sleeper-only >/dev/null || echo "labib-sleeper didn't build: this AppImage won't rest when idle"
fi
if [ -x "$root/labib/vmd/dist/lib/labib/labib-vmd" ] || [ -x "$root/labib/vmd/dist/lib/labib/labib-sleeper" ]; then
  tar -rf "$work/src.tar" -C "$root" labib/vmd/dist/lib/labib && echo "with labib/vmd/dist/lib/labib: $(ls "$root/labib/vmd/dist/lib/labib" | tr '\n' ' ')"
fi
[ -x "$root/labib/vmd/dist/lib/labib/labib-vmd" ] || echo "without the local computer: run labib/vmd/fetch-vm-tools.sh and labib/vmd/build.sh first to carry it"
[ -x "$root/labib/vmd/dist/lib/labib/labib-sleeper" ] || echo "without labib-sleeper: this AppImage won't rest when idle (labib/vmd/build.sh --sleeper-only)"

# the build itself: $IO holds src.tar and receives the packages, $B is where the source is unpacked
cat > "$work/build.sh" <<'EOF'
set -euo pipefail
export CI=1 DEBIAN_FRONTEND=noninteractive
if [ -z "${LOCAL:-}" ]; then
  apt-get update -qq && apt-get install -y -qq --no-install-recommends git ca-certificates python3 make g++ binutils xz-utils fakeroot >/dev/null
fi
mkdir -p "$B" && tar -xf "$IO/src.tar" -C "$B" && cd "$B"
corepack enable >/dev/null 2>&1 || true
node scripts/stamp-version.mjs "$VERSION"
pnpm install --frozen-lockfile --filter "@appubot/desktop..." --filter "@appubot/mcp-bridge..." --filter "@labib/office-mcp..." > "$IO/install.log" 2>&1 \
  || { echo "pnpm install failed:"; grep -v Progress "$IO/install.log" | tail -30; exit 1; }
pnpm -C packages/mcp-bridge build >/dev/null
pnpm -C labib/packages/office-mcp build >/dev/null
cd apps/desktop
npx electron-vite build --logLevel error
npx electron-builder --linux $TARGETS --x64 --publish never 2>&1 | grep -E "building|⨯|Error|error|stderr|exit code" || true
cp release/*.AppImage release/*.deb "$IO/" 2>/dev/null || true
EOF

if [ -n "$local" ]; then
  IO="$work" B="$work/build" LOCAL=1 VERSION="$version" TARGETS="$targets" bash "$work/build.sh"
else
  docker run --rm -v "$work:/io" -e IO=/io -e B=/build -e VERSION="$version" -e TARGETS="$targets" node:22-bookworm-slim bash /io/build.sh
fi
mkdir -p "$root/apps/desktop/release"
for f in "$work"/*.AppImage "$work"/*.deb; do [ -e "$f" ] || continue; mv "$f" "$root/apps/desktop/release/" && echo "built apps/desktop/release/$(basename "$f") (version $version)" && sha256sum "$root/apps/desktop/release/$(basename "$f")"; done
