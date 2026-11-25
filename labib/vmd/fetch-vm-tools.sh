#!/usr/bin/env bash
# Fetches the programs the agents' computer runs on (docs/contracts/computer.md
# §2) into a cache outside the repository, each from its official release,
# pinned and checked by SHA-256:
#
#   cloud-hypervisor-v54.1       Cloud Hypervisor's static x86_64 binary
#   CLOUDHV-ch-97eeb7b09.fd      Cloud Hypervisor's own OVMF (UEFI) build
#   debian-13-genericcloud-amd64-20261111-2659.qcow2
#                                the cloud image (only with --image; Labib
#                                itself downloads it on the set-up page)
#
#   scripts/fetch-vm-tools.sh            the program and the firmware
#   scripts/fetch-vm-tools.sh --image    and the cloud image (about 330 MB)
#   scripts/fetch-vm-tools.sh --print    print the environment a development
#                                        build reads, fetching nothing
#
# The cache is $LABIB_VM_CACHE, or ~/.cache/labib-vm-dev. A development
# build of Labib finds the tools through LABIB_CLOUD_HYPERVISOR and
# LABIB_VM_FIRMWARE, and otherwise looks in this cache under these exact
# names (labib-vm's `Tools::locate`). Packages carry them next to `labib`
# (scripts/package.sh). Nothing here needs root.
set -euo pipefail
umask 022

cache="${LABIB_VM_CACHE:-$HOME/.cache/labib-vm-dev}"

# name|url|sha256
ch_name="cloud-hypervisor-v54.1"
ch_url="https://github.com/cloud-hypervisor/cloud-hypervisor/releases/download/v54.1/cloud-hypervisor-static"
ch_sha="f9ffb9646783233d1f0fb09e77db1fca66499d1041e63bc011b90683c0d49933"
fw_name="CLOUDHV-ch-97eeb7b09.fd"
fw_url="https://github.com/cloud-hypervisor/edk2/releases/download/ch-97eeb7b09/CLOUDHV.fd"
fw_sha="dc2fc8f0e43b96712d9fccc52a3a590769606412b3e1bc911d217addd3bef624"
# Keep in step with labib-vm's `image::DEBIAN_13` (Debian publishes SHA-512;
# this SHA-256 was taken from the file whose SHA-512 matched Debian's list).
img_name="debian-13-genericcloud-amd64-20261111-2659.qcow2"
img_url="https://cloud.debian.org/images/cloud/trixie/20261111-2659/debian-13-genericcloud-amd64-20261111-2659.qcow2"
img_sha="e2d95cfb631bf38e30017c32653c2536b8d95447d4083040faffd147942ab9e9"

die() { echo "fetch-vm-tools.sh: $*" >&2; exit 1; }

image=""
print=""
for arg in "$@"; do
  case "$arg" in
    --image) image=1 ;;
    --print) print=1 ;;
    -h|--help) awk 'NR > 1 && !/^#/ { exit } NR > 1 { sub(/^# ?/, ""); print }' "$0"; exit 0 ;;
    *) die "unknown option $arg" ;;
  esac
done

if [ -n "$print" ]; then
  echo "export LABIB_CLOUD_HYPERVISOR=$cache/$ch_name"
  echo "export LABIB_VM_FIRMWARE=$cache/$fw_name"
  echo "export LABIB_VM_IMAGE=$cache/$img_name"
  exit 0
fi

command -v curl >/dev/null || die "curl is needed"
command -v sha256sum >/dev/null || die "sha256sum is needed"
mkdir -p "$cache"

fetch() {
  local name="$1" url="$2" sha="$3" mode="$4"
  local dest="$cache/$name"
  if [ -f "$dest" ] && echo "$sha  $dest" | sha256sum -c --quiet - 2>/dev/null; then
    echo "have  $name"
    return
  fi
  local part
  part="$(mktemp "$cache/.$name.XXXXXX")"
  echo "fetch $name"
  if ! curl --proto '=https' --tlsv1.2 -sSfL -o "$part" "$url"; then
    rm -f "$part"
    die "could not download $url"
  fi
  if ! echo "$sha  $part" | sha256sum -c --quiet -; then
    rm -f "$part"
    die "$name does not match its pinned SHA-256; nothing was kept"
  fi
  chmod "$mode" "$part"
  mv -f "$part" "$dest"
}

fetch "$ch_name" "$ch_url" "$ch_sha" 0755
fetch "$fw_name" "$fw_url" "$fw_sha" 0644
if [ -n "$image" ]; then
  fetch "$img_name" "$img_url" "$img_sha" 0644
fi
"$cache/$ch_name" --version
echo "cache: $cache"
