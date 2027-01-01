#!/usr/bin/env bash
# Labib's computer image (docs/PLAN.md, phase 6.1): turns a fresh Debian 13 / Ubuntu 24.04+ machine into "a Labib
# computer": an Xfce desktop on TigerVNC (Xvnc) for the agents, Chromium, voxl for streaming the screen to the app and
# the phone (H.264 over WebSocket), Node 22 for Labib's headless core, and a user `labib` that owns /workspace (/data/workspace).
#
# The same script builds the Docker image (Dockerfile) and prepares a CranL sandbox in place (labib/server's CranL
# provider runs it through the sandbox API on first start), so both paths give the same machine.
#
# Usage (as root): ./setup.sh [--no-voxl]   Idempotent: running it again only fills in what is missing.
set -euo pipefail

WITH_VOXL=1
for a in "$@"; do case "$a" in --no-voxl) WITH_VOXL=0 ;; esac; done

export DEBIAN_FRONTEND=noninteractive
LABIB_HOME=/opt/labib

step() { printf '\n== %s\n' "$*"; }

step "packages: desktop, VNC, browser, fonts (Arabic included), audio, build tools for voxl"
apt-get update -qq
apt-get install -y -qq --no-install-recommends \
  ca-certificates curl gnupg sudo dbus-x11 xauth x11-xserver-utils xdotool \
  xfce4 xfce4-terminal tigervnc-standalone-server tigervnc-tools \
  chromium fonts-noto-core fonts-noto-color-emoji fonts-kacst-one fonts-hosny-amiri \
  pulseaudio git jq unzip python3 locales acl xdg-utils at-spi2-core iptables >/dev/null
sed -i 's/^# *\(ar_SA.UTF-8\)/\1/; s/^# *\(en_US.UTF-8\)/\1/' /etc/locale.gen && locale-gen >/dev/null

step "Node 22 (Labib's headless core)"
if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 22 ]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash - >/dev/null
  apt-get install -y -qq nodejs >/dev/null
fi
corepack enable >/dev/null 2>&1 || true

if [ "$WITH_VOXL" = 1 ] && ! command -v voxl >/dev/null; then
  step "voxl (MIT; links GPL-2.0 libx264: it lives on this machine only, never in the desktop app)"
  apt-get install -y -qq --no-install-recommends build-essential pkg-config clang libclang-dev libx264-dev libyuv-dev libopus-dev \
    libpulse-dev libx11-dev libxext-dev libxfixes-dev libxtst-dev libxrandr-dev libxdamage-dev nasm esbuild >/dev/null
  if ! command -v cargo >/dev/null; then
    curl -fsSL https://sh.rustup.rs | sh -s -- -y --profile minimal >/dev/null
    . "$HOME/.cargo/env"
  fi
  cargo install --locked ${LABIB_CARGO_JOBS:+-j "$LABIB_CARGO_JOBS"} voxl-server --version 0.4.1 --root /usr/local
fi

step "users labib and labib-core, and their folders"
# Everything the computer keeps is under /data: the volume of a container computer (labib-hostd mounts labib-c-<id>
# there), plain folders elsewhere. /data/home is labib's home (the agents' sign-ins, and /data/home/.labib their programs
# and profiles), /data/workspace the bots' folders (/workspace points there), /data/core the headless core's data (its keys,
# chats, memory), which only labib-core, the core's own user, can open (labib-computer prepare sets the owners at each start).
mkdir -p /data/home/.labib /data/workspace /data/core
id labib >/dev/null 2>&1 || useradd -d /data/home -s /bin/bash labib
id labib-core >/dev/null 2>&1 || useradd -r -M -d /data/core -s /usr/sbin/nologin labib-core
cp -rn /etc/skel/. /data/home/ 2>/dev/null || true
if [ ! -e /workspace ]; then ln -s /data/workspace /workspace; fi
mkdir -p "$LABIB_HOME/bin" /var/log/labib
chown -R labib:labib /data/home /data/workspace /var/log/labib
chown -R labib-core:labib-core /data/core
chmod 0700 /data/core

step "a company's people: 200 users, one for each person's agents"
# apps/headless/src/people.ts: on a company's computer each person's agents run as one of labib-p000 to labib-p199, so no
# colleague's agent can open their work, memory or sign-ins. The numbers are fixed (4000 to 4199): the files under /data keep
# them across a new image. No password, no shell of their own; nobody uses them on a personal computer.
for n in $(seq 0 199); do
  p=$(printf 'labib-p%03d' "$n")
  getent group "$p" >/dev/null || groupadd -g $((4000 + n)) "$p"
  id "$p" >/dev/null 2>&1 || useradd -M -N -u $((4000 + n)) -g "$p" -d /nonexistent -s /usr/sbin/nologin "$p"
done

step "the network hold: the egress's user, the agent sessions' 64 groups, the rules"
# docs/design/network-hold.md: each agent session's programs run with one of labib-n00 to labib-n63 as their group
# (apps/headless/src/agentUser.ts), and the rules (labib-net-rules) send that group's connections to the egress, which runs
# as labib-net with no capabilities. The groups' numbers are fixed (3000 to 3063) so files an agent made keep the same group
# across a new image. gVisor's netstack takes the legacy iptables only (the spike, docs/design/network-hold-spike.md).
id labib-net >/dev/null 2>&1 || useradd -r -M -d /nonexistent -s /usr/sbin/nologin labib-net
for n in $(seq 0 63); do
  g=$(printf 'labib-n%02d' "$n")
  getent group "$g" >/dev/null || groupadd -g $((3000 + n)) "$g"
done
update-alternatives --set iptables /usr/sbin/iptables-legacy >/dev/null 2>&1 || true
update-alternatives --set ip6tables /usr/sbin/ip6tables-legacy >/dev/null 2>&1 || true
install -m 0755 "$(dirname "$0")/labib-net-rules" "$LABIB_HOME/bin/labib-net-rules"
ln -sf "$LABIB_HOME/bin/labib-net-rules" /usr/local/bin/labib-net-rules

step "computer use for the core"
# The core (labib-core) drives the agents' screen with Cua, which reads windows through AT-SPI: it needs the desktop's
# session bus (at the address labib-computer gives it) and the accessibility bus that bus hands out. Both let only their
# own user (labib) and root in: let labib-core in too. The agents still can't reach anything of the core's.
cat > /etc/dbus-1/session-local.conf <<'CONF'
<!DOCTYPE busconfig PUBLIC "-//freedesktop//DTD D-Bus Bus Configuration 1.0//EN" "http://www.freedesktop.org/standards/dbus/1.0/busconfig.dtd">
<busconfig><policy context="default"><allow user="labib-core"/></policy></busconfig>
CONF
A11Y=/usr/share/defaults/at-spi2/accessibility.conf
grep -q 'allow user="labib-core"' "$A11Y" || sed -i 's|<allow user="root"/>|<allow user="root"/>\n    <allow user="labib-core"/>|' "$A11Y"
grep -q 'allow user="labib-core"' "$A11Y"

step "browser: container-safe Chromium flags, low-RAM policies, AT-SPI accessibility, default browser"
# Chromium keeps its own sandbox: under gVisor (labib-hostd's HOSTD_RUNTIME=runsc) the container can make the user
# namespaces it needs, even with no-new-privileges and every other capability dropped. Only a host without gVisor, whose
# Docker refuses those namespaces, sets the documented fallback (hostd CHROMIUM_NO_SANDBOX=1): `labib-computer start` then
# leaves /run/labib/chromium-no-sandbox and this adds --no-sandbox. --disable-dev-shm-usage is for the container's small
# /dev/shm. The rest trims RAM on Xvnc (no hardware GPU, capped renderers, Memory Saver, no background persistence or
# keyring prompts) and exposes web content over AT-SPI for Cua.
mkdir -p /etc/chromium.d /etc/chromium/policies/managed /etc/xdg/xfce4
cat > /etc/chromium.d/labib <<'CONF'
export CHROMIUM_FLAGS="${CHROMIUM_FLAGS:-} --disable-dev-shm-usage --disable-gpu --no-first-run --no-default-browser-check --password-store=basic --disable-background-networking --disable-component-extensions-with-background-pages --disable-sync --renderer-process-limit=2 --force-renderer-accessibility"
# the fallback for a host without gVisor only (off by default)
if [ -e /run/labib/chromium-no-sandbox ]; then export CHROMIUM_FLAGS="$CHROMIUM_FLAGS --no-sandbox"; fi
CONF
chmod 0644 /etc/chromium.d/labib
cat > /etc/chromium/policies/managed/labib.json <<'CONF'
{
  "BackgroundModeEnabled": false,
  "HighEfficiencyModeEnabled": true,
  "MemorySaverModeSavings": 2,
  "MetricsReportingEnabled": false
}
CONF
chmod 0644 /etc/chromium/policies/managed/labib.json
if grep -q '^WebBrowser=' /etc/xdg/xfce4/helpers.rc 2>/dev/null; then
  sed -i 's|^WebBrowser=.*|WebBrowser=chromium|' /etc/xdg/xfce4/helpers.rc
else
  printf 'WebBrowser=chromium\n' >> /etc/xdg/xfce4/helpers.rc
fi
update-alternatives --set x-www-browser /usr/bin/chromium >/dev/null 2>&1 || true

step "the start script"
install -m 0755 "$(dirname "$0")/labib-computer" "$LABIB_HOME/bin/labib-computer"
ln -sf "$LABIB_HOME/bin/labib-computer" /usr/local/bin/labib-computer

printf '\nLabib computer ready. Start it with: labib-computer start\n'
