#!/usr/bin/env bash
# Labib's computer image (docs/PLAN.md, phase 6.1): turns a fresh Debian 13 / Ubuntu 24.04+ machine into "a Labib
# computer": an Xfce desktop on TigerVNC (Xvnc) for the agents, Chromium, voxl for streaming the screen to the app and
# the phone (H.264 over WebSocket), Node 22 for Labib's headless core, and a user `labib` that owns /workspace.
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
  pulseaudio git jq unzip python3 locales xdg-utils at-spi2-core >/dev/null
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
  cargo install --locked voxl-server --version 0.4.0 --root /usr/local
fi

step "user labib and its folders"
id labib >/dev/null 2>&1 || useradd -m -s /bin/bash labib
mkdir -p /workspace "$LABIB_HOME/bin" /var/log/labib
chown labib:labib /workspace /var/log/labib

step "the start script"
install -m 0755 "$(dirname "$0")/labib-computer" "$LABIB_HOME/bin/labib-computer"
ln -sf "$LABIB_HOME/bin/labib-computer" /usr/local/bin/labib-computer

printf '\nLabib computer ready. Start it with: labib-computer start\n'
