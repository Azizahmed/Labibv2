#!/bin/bash
# Prepares a compute host for labib-hostd: the same steps on x86_64 (Oracle Cloud E5.Flex, an OVH dedicated
# server) and ARM64, on Ubuntu 24.04+ or Debian 13+ with systemd. README.md, "Deploy: Ubuntu or Debian", says what to have ready.
# (host1, Hostinger, is Alpine and was set up by hand: README.md, "Deploy".)
#
# Run it as root on the host, from an export of the repository (no .git and no node_modules needed):
#   LABIB_HOST_NAME=oci1 LABIB_DISK=/dev/sdb bash labib/hostd/deploy/setup-host.sh
#
# Safe to run again: what is there is kept (the tokens, the disk, the certificates), the images are built again and hostd
# is brought up to date. It never formats a disk that holds anything, never prints a token, and never touches the backend:
# registering the host (COMPUTE_HOSTS, or the panel's Servers page) is the owner's last step.
#
# Settings (environment):
#   LABIB_HOST_NAME        required: the host's name in COMPUTE_HOSTS (a-z, 0-9, -): oci1, ovh1. hostd is https://<name>.labib.bot
#   LABIB_DISK             required: where Docker's data and the backups go, on XFS with project quotas (each computer's disk limit)
#                            /dev/sdb      an EMPTY disk or partition of its own (formatted here, once)
#                            file:120      a 120 GB file on the root disk, for a host with one disk
#                            none          no quotas (DISK_LIMIT=none): early tests only, one computer can fill the host
#   LABIB_COMPUTER_DOMAIN  <name>.c.labib.bot: a computer is https://<id>.<this>
#   LABIB_MAX_COMPUTERS, LABIB_MAX_MEMORY_MB, LABIB_MIN_AVAILABLE_MB   else worked out from this machine (limits, below)
#   LABIB_DNS_SERVERS      "1.1.1.1 9.9.9.9": what containers resolve names through
#   LABIB_SKIP_BUILD=1     keep the images already here
#   LABIB_SKIP_CERT=1      DNS isn't pointed here yet: a temporary self-signed certificate; run again later without it
set -euo pipefail

GVISOR_RELEASE=20261130.0      # the release host1 runs; both architectures are published
ACME_RELEASE=3.1.8
DATA=/srv/labib/disk           # the XFS filesystem; Docker's, containerd's, gVisor's and the backups' folders are bound from it
SCRATCH=/var/lib/labib-gvisor  # what a computer writes outside /data while it runs (gVisor's overlay; gone when it stops)
ENV_FILE=/srv/labib/hostd.env
HERE=$(cd "$(dirname "$0")" && pwd)
SRC=$(cd "$HERE/../../.." && pwd)

step() { printf '\n== %s\n' "$*"; }
note() { echo "   $*"; }
die() { echo "ERROR: $*" >&2; exit 1; }

# --- the limits hostd gets, from this machine's memory, processors and disk ------------------------------------------------
# prints MAX_COMPUTERS MAX_CPUS MAX_MEMORY_MB MAX_DISK_GB MIN_AVAILABLE_MB
#   MIN_AVAILABLE_MB  a tenth of the memory, 800 at least: under it the watchdog stops every computer
#   MAX_CPUS          the plans' 4, or all the processors there are (Docker refuses more)
#   MAX_MEMORY_MB     the largest plan that fits twice, so one computer can't take the host (4096 at least: Starter)
#   MAX_DISK_GB       that plan's disk (labib/server/src/plans.ts)
#   MAX_COMPUTERS     Starters whose whole 12 GB fits on the disk after 30 GB for images and backups, and at most one per GB of
#                     memory: a sleeping computer holds none, a light one awake about half a GB. A disk quota is a ceiling, not a
#                     reservation, so a higher number works until people fill their disks: that is the owner's choice to make.
limits() { # limits <memory MB> <processors> <disk GB, 0: unknown>
  local mem=$1 cpus=$2 disk=$3 min maxcpu maxmem maxdisk n byDisk
  min=$((mem / 10)); [ "$min" -ge 800 ] || min=800
  maxcpu=4; [ "$cpus" -ge 4 ] || maxcpu=$cpus
  local half=$(((mem - min - 1024) / 2))
  if [ "$half" -ge 32768 ]; then maxmem=32768 maxdisk=80
  elif [ "$half" -ge 16384 ]; then maxmem=16384 maxdisk=40
  elif [ "$half" -ge 8192 ]; then maxmem=8192 maxdisk=20
  else maxmem=4096 maxdisk=12; fi
  n=$(((mem - min - 1024) / 1024))
  if [ "$disk" -gt 0 ]; then byDisk=$(((disk - 30) / 12)); [ "$n" -le "$byDisk" ] || n=$byDisk; fi
  [ "$n" -le 100 ] || n=100    # hostd's ports, 32100 to 32199
  [ "$n" -ge 1 ] || n=1
  echo "$n $maxcpu $maxmem $maxdisk $min"
}
# `setup-host.sh limits <memory MB> <processors> <disk GB>`: only the sum, nothing is changed (the tests; or to plan a host)
if [ "${1:-}" = limits ]; then shift; limits "$@"; exit 0; fi

# --- what must be true before anything is changed ------------------------------------------------------------------------
[ "$(id -u)" = 0 ] || die "run it as root (sudo -E)"
NAME=${LABIB_HOST_NAME:-}
[[ $NAME =~ ^[a-z0-9]([a-z0-9-]{0,28}[a-z0-9])?$ ]] || die "set LABIB_HOST_NAME (a-z, 0-9, -), e.g. oci1"
[ "$NAME" != host1 ] || die "host1 is the Hostinger host; give this one its own name"
FQDN=$NAME.labib.bot
DOMAIN=${LABIB_COMPUTER_DOMAIN:-$NAME.c.labib.bot}
[[ $DOMAIN =~ ^[a-z0-9.-]+$ ]] || die "LABIB_COMPUTER_DOMAIN: $DOMAIN is not a domain"
# the apps and the backend trust computers only under c.labib.bot (labib/packages/brand/src/site.ts)
case $DOMAIN in *.c.labib.bot) ;; *) die "LABIB_COMPUTER_DOMAIN must end in .c.labib.bot: the apps refuse computers elsewhere" ;; esac
DISK=${LABIB_DISK:-}
[ -n "$DISK" ] || die "set LABIB_DISK: an empty disk (/dev/sdb), file:<GB>, or none (see the top of this script)"
DNS_SERVERS=${LABIB_DNS_SERVERS:-1.1.1.1 9.9.9.9}
ARCH=$(uname -m)
case $ARCH in x86_64 | aarch64) ;; *) die "no gVisor build for $ARCH" ;; esac
# gVisor on ARM64 needs 4 KB pages (some ARM64 distributions' kernels have 64 KB ones; Ubuntu's and Debian's don't)
[ "$(getconf PAGESIZE)" = 4096 ] || die "this kernel has $(getconf PAGESIZE)-byte pages; gVisor needs 4096: use Ubuntu's or Debian's standard kernel"
os() { (. /etc/os-release; eval "echo \"\${$1:-}\""); }   # in a subshell: the file sets NAME, too
ID=$(os ID) VERSION_CODENAME=$(os VERSION_CODENAME) PRETTY_NAME=$(os PRETTY_NAME)
case $ID in ubuntu | debian) ;; *) die "Ubuntu or Debian only (this is $ID); host1's Alpine steps are in README.md" ;; esac
[ -d /run/systemd/system ] || die "systemd isn't running here"
[ -f "$SRC/Dockerfile.hostd" ] && [ -f "$SRC/labib/images/computer/Dockerfile" ] || die "run it from an export of the whole repository ($SRC has no Dockerfile.hostd)"
grep -q $'\r' "$HERE/labib-nginx-sync" && die "the export has Windows line endings: make it with git -c core.autocrlf=false archive HEAD"

step "host $NAME: $PRETTY_NAME, $ARCH, $(nproc) processors, $(awk '/^MemTotal:/{print int($2/1024)}' /proc/meminfo) MB"

step "packages"
# logrotate: Oracle's image comes without it and nginx doesn't ask for it, so nginx's logs would grow without end (seen 2026-12-25)
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq --no-install-recommends ca-certificates curl gnupg jq xfsprogs nginx logrotate cron openssl bzip2 iptables git >/dev/null

# --- the disk ------------------------------------------------------------------------------------------------------------
step "disk: $DISK"
fstab() { grep -qxF "$1" /etc/fstab || echo "$1" >> /etc/fstab; }
if [ "$DISK" != none ] && ! mountpoint -q "$DATA"; then
  # Docker's data already here would be hidden under the new mount: moving it is the owner's call (README, "Disk")
  if [ -n "$(ls -A /var/lib/docker 2>/dev/null)" ]; then die "/var/lib/docker already has data on another disk: move it first (README.md, \"Disk\")"; fi
  mkdir -p "$DATA"
  case $DISK in
    /dev/*)
      [ -b "$DISK" ] || die "$DISK is not a disk here (lsblk lists them)"
      if [ "$(blkid -p -s LABEL -o value "$DISK" 2>/dev/null)" = LABIB ]; then note "$DISK was made by this script before: used as it is"
      else
        # never format what holds anything: a partition table, a filesystem, a RAID or LVM member, or a mount
        [ "$(lsblk -nro NAME "$DISK" | wc -l)" = 1 ] || die "$DISK has partitions: give an empty disk, or one of its empty partitions"
        [ -z "$(lsblk -nro MOUNTPOINTS "$DISK" | tr -d ' \n')" ] || die "$DISK is mounted"
        [ -z "$(wipefs -n "$DISK")" ] || die "$DISK is not empty ($(blkid -p -o value -s TYPE -s PTTYPE "$DISK" | xargs)): nothing was changed"
        mkfs.xfs -q -L LABIB "$DISK"; note "formatted $DISK (XFS)"
      fi
      fstab "UUID=$(blkid -p -s UUID -o value "$DISK") $DATA xfs defaults,pquota,nofail 0 2" ;;
    file:*)
      gb=${DISK#file:}; [[ $gb =~ ^[0-9]+$ ]] && [ "$gb" -ge 45 ] || die "LABIB_DISK=file:<GB>, 45 at least (30 for images and backups, 12 for one computer)"
      if [ ! -e /srv/labib/disk.img ]; then
        [ "$(df -BG --output=avail /srv/labib | tail -1 | tr -dc 0-9)" -ge "$((gb + 5))" ] || die "the root disk has no $gb GB free"
        # its space is taken now, so the root disk can't run out under Docker later
        fallocate -l "${gb}G" /srv/labib/disk.img && mkfs.xfs -q -L LABIB /srv/labib/disk.img
      fi
      fstab "/srv/labib/disk.img $DATA xfs loop,pquota,nofail 0 0" ;;
    *) die "LABIB_DISK: $DISK is neither a /dev/ disk, file:<GB> nor none" ;;
  esac
  systemctl daemon-reload; mount "$DATA"
fi
if [ "$DISK" != none ]; then
  for pair in docker:/var/lib/docker containerd:/var/lib/containerd gvisor:$SCRATCH backups:/srv/labib/backups; do
    from=$DATA/${pair%%:*} to=${pair#*:}
    mkdir -p "$from" "$to"
    fstab "$from $to none bind,nofail,x-systemd.requires-mounts-for=$DATA 0 0"
    systemctl daemon-reload; mountpoint -q "$to" || mount "$to"
  done
  grep -qE " $DATA xfs [^ ]*(prjquota|pquota)" /proc/mounts || die "$DATA is not XFS mounted with pquota"
  # without the disk, Docker must not start on the root disk: it would find no computers and give new ones no limit
  for unit in docker containerd; do
    mkdir -p "/etc/systemd/system/$unit.service.d"
    printf '[Unit]\nRequiresMountsFor=/var/lib/docker /var/lib/containerd %s\n' "$SCRATCH" > "/etc/systemd/system/$unit.service.d/labib-disk.conf"
  done
  systemctl daemon-reload
  note "$DATA: $(df -h --output=size "$DATA" | tail -1 | tr -d " "), $(df -h --output=avail "$DATA" | tail -1 | tr -d " ") free, project quotas on"
fi

# --- Docker --------------------------------------------------------------------------------------------------------------
step "Docker"
if ! command -v docker >/dev/null; then
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL "https://download.docker.com/linux/$ID/gpg" -o /etc/apt/keyrings/docker.asc
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/$ID $VERSION_CODENAME stable" > /etc/apt/sources.list.d/docker.list
  apt-get update -qq
  apt-get install -y -qq docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin >/dev/null
fi
# DNS is named here: on Oracle Cloud the host's own resolver is 169.254.169.254, the address of the instance metadata
# service too, which the firewall below keeps every container away from
mkdir -p /etc/docker; [ -s /etc/docker/daemon.json ] || echo '{}' > /etc/docker/daemon.json
want=$(jq --arg dns "$DNS_SERVERS" '.dns //= ($dns | split(" ")) | ."log-driver" //= "json-file" | ."log-opts" //= {"max-size": "10m", "max-file": "3"}' /etc/docker/daemon.json)
if [ "$want" != "$(jq . /etc/docker/daemon.json)" ]; then echo "$want" > /etc/docker/daemon.json; systemctl restart docker; fi
systemctl enable -q --now docker
note "$(docker version --format 'Docker {{.Server.Version}} {{.Server.Os}}/{{.Server.Arch}}')"

# --- the firewall ---------------------------------------------------------------------------------------------------------
step "firewall: 80 and 443 in; containers never reach the metadata service or a private network"
# the address the host's name leads to: behind a provider's NAT the machine doesn't have it itself (labib-host-firewall, 4)
public=$(getent ahostsv4 "$FQDN" | awk 'NR==1{print $1}' || true)
mkdir -p /etc/conf.d
if [[ $public =~ ^[0-9]{1,3}(\.[0-9]{1,3}){3}$ ]]; then printf 'PUBLIC_IP=%s\n' "$public" > /etc/conf.d/labib-host-firewall
else note "$FQDN has no address yet: run this again once its DNS is set, or computers can reach this host's ssh by its public address"; fi
install -m 0755 "$HERE/labib-host-firewall" /usr/local/sbin/labib-host-firewall
install -m 0644 "$HERE/labib-host-firewall.service" /etc/systemd/system/
systemctl daemon-reload; systemctl enable -q labib-host-firewall; systemctl restart labib-host-firewall

# --- gVisor --------------------------------------------------------------------------------------------------------------
step "gVisor $GVISOR_RELEASE ($ARCH, systrap)"
if [ "$(cat /opt/gvisor/labib-release 2>/dev/null)" != "$GVISOR_RELEASE-$ARCH" ]; then
  tmp=$(mktemp -d); url=https://storage.googleapis.com/gvisor/releases/release/$GVISOR_RELEASE/$ARCH
  curl -fsSL --proto '=https' -o "$tmp/gvisor.tar.bz2" "$url/gvisor.tar.bz2"
  curl -fsSL --proto '=https' -o "$tmp/gvisor.tar.bz2.sha512" "$url/gvisor.tar.bz2.sha512"
  (cd "$tmp" && sha512sum -c gvisor.tar.bz2.sha512)
  mkdir -p /opt/gvisor && tar -xjf "$tmp/gvisor.tar.bz2" -C /opt/gvisor && rm -rf "$tmp"
  ln -sf /opt/gvisor/containerd-shim-runsc-v1 /usr/local/bin/containerd-shim-runsc-v1
  echo "$GVISOR_RELEASE-$ARCH" > /opt/gvisor/labib-release
fi
# --platform=systrap: named, not left to the default. It needs no KVM, so it is the same on a cloud VM and a dedicated server.
# --oci-seccomp=false: this release applies Docker's own seccomp profile inside the sandbox by default, and that refuses the user
#   namespaces Chromium's sandbox is made of ("No usable sandbox!"). gVisor's own filter, between it and this host's kernel, stays.
# --overlay2=root:dir=…: by default gVisor keeps a running container's scratch file inside the container's own folder. A host that
#   loses power, or reboots before every computer has stopped, leaves it there, and Docker can't start that computer again
#   ("already has a filestore file"). In a folder of its own nothing is left behind.
mkdir -p "$SCRATCH"; chmod 0700 "$SCRATCH"
FLAGS="--platform=systrap --oci-seccomp=false --overlay2=root:dir=$SCRATCH"
/opt/gvisor/runsc install -- $FLAGS >/dev/null 2>&1
/opt/gvisor/runsc install --runtime=runsc-net -- $FLAGS --net-raw >/dev/null 2>&1
systemctl reload docker
for rt in runsc runsc-net; do
  for _ in $(seq 20); do grep -q "\"$rt\"" <<<"$(docker info --format '{{json .Runtimes}}')" && break; sleep 0.5; done
  grep -qi gvisor <<<"$(docker run --rm --runtime=$rt alpine cat /proc/version 2>/dev/null)" || die "a container doesn't start under $rt (docker run --rm --runtime=$rt alpine cat /proc/version)"
  docker run --rm --runtime=$rt --user 1000 --cap-drop ALL --security-opt no-new-privileges:true alpine unshare -Ur true || die "$rt refuses user namespaces, which Chromium's sandbox needs (/etc/docker/daemon.json: --oci-seccomp=false)"
  note "$rt works"
done

# --- hostd's settings and nginx ------------------------------------------------------------------------------------------
step "settings and nginx"
mkdir -p /etc/nginx/labib/certs /etc/nginx/labib/map /srv/labib/backups /var/lib/labib-acme /var/lib/labib-host /etc/conf.d
touch /etc/nginx/labib/map/computers.map
chown 1000:1000 /etc/nginx/labib/map /etc/nginx/labib/map/computers.map /srv/labib/backups   # hostd runs as uid 1000
rnd() { head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n'; }
if [ ! -s "$ENV_FILE" ]; then
  diskGb=0; [ "$DISK" = none ] || diskGb=$(df -BG --output=size "$DATA" | tail -1 | tr -dc 0-9)
  read -r n cpus mem gb min <<< "$(limits "$(awk '/^MemTotal:/{print int($2/1024)}' /proc/meminfo)" "$(nproc)" "$diskGb")"
  knock=$(rnd)
  ( umask 077
    { echo "HOSTD_TOKEN=$(rnd)"; echo "KNOCK_TOKEN=$knock"
      echo "COMPUTER_DOMAIN=$DOMAIN"
      echo "HOSTD_RUNTIME=runsc-net"; echo "HOSTD_JOB_RUNTIME=runsc"; echo "HOSTD_DNS=$DNS_SERVERS"
      echo "MAX_COMPUTERS=${LABIB_MAX_COMPUTERS:-$n}"; echo "MAX_CPUS=$cpus"; echo "MAX_MEMORY_MB=${LABIB_MAX_MEMORY_MB:-$mem}"; echo "MAX_DISK_GB=$gb"
      echo "MIN_AVAILABLE_MB=${LABIB_MIN_AVAILABLE_MB:-$min}"
      echo "DISK_LIMIT=$([ "$DISK" = none ] && echo none || echo quota)"
    } > "$ENV_FILE"
    printf 'proxy_set_header X-Labib-Knock "%s";\n' "$knock" > /etc/nginx/labib/knock-token.conf )
  note "wrote $ENV_FILE"
else note "$ENV_FILE is kept as it is"; fi
grep -E '^(COMPUTER_DOMAIN|HOSTD_RUNTIME|MAX_|MIN_|DISK_LIMIT)' "$ENV_FILE" | sed 's/^/   /'

# host1's two sites with this host's names. nginx before 1.25.1 (Ubuntu 24.04's) has no `http2 on;`: it goes on the listen lines
ver=$(nginx -v 2>&1 | grep -oE '[0-9]+\.[0-9]+\.[0-9]+')
old=0; [ "$(printf '%s\n1.25.1\n' "$ver" | sort -V | head -1)" = 1.25.1 ] || old=1
for f in labib-hostd.conf labib-computers.conf; do
  sed -e "s/host1\.labib\.bot/$FQDN/g" "$HERE/nginx/$f" > "/etc/nginx/conf.d/$f"
  [ "$old" = 0 ] || sed -i -e '/^ *http2 on;$/d' -e 's/\(listen .*443 ssl\);/\1 http2;/' "/etc/nginx/conf.d/$f"
  [ -e /proc/net/if_inet6 ] || sed -i '/listen \[::\]/d' "/etc/nginx/conf.d/$f"
done
group=$(id -gn "$(sed -n 's/^user  *\([^ ;]*\).*/\1/p' /etc/nginx/nginx.conf)")   # nginx's workers: www-data here, nginx on Alpine
CRT=/etc/nginx/labib/certs/$FQDN
if [ ! -s "$CRT.crt" ]; then   # nginx refuses the site without a certificate, and Let's Encrypt asks nginx: a temporary one first
  openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -days 30 -subj "/CN=$FQDN" -keyout "$CRT.key" -out "$CRT.crt" 2>/dev/null
  chmod 0600 "$CRT.key"
fi
nginx -t -q; systemctl enable -q --now nginx; systemctl reload nginx

ACME=/root/.acme.sh/acme.sh
if [ ! -x "$ACME" ]; then
  tmp=$(mktemp -d); git -c advice.detachedHead=false clone -q --depth 1 --branch "$ACME_RELEASE" https://github.com/acmesh-official/acme.sh "$tmp/acme"
  (cd "$tmp/acme" && sh ./acme.sh --install --home /root/.acme.sh --noprofile >/dev/null); rm -rf "$tmp"   # with its daily renewal in cron
fi
if [ "${LABIB_SKIP_CERT:-0}" = 1 ]; then note "LABIB_SKIP_CERT=1: $FQDN has a temporary self-signed certificate; the backend refuses it"
elif grep -q "$FQDN" <<<"$(openssl x509 -in "$CRT.crt" -noout -issuer)"; then
  "$ACME" --issue -d "$FQDN" -w /var/lib/labib-acme --server letsencrypt --keylength ec-384 >/tmp/labib-acme.log 2>&1 || [ $? -eq 2 ] \
    || die "Let's Encrypt refused $FQDN (/tmp/labib-acme.log). Its A record must point here and port 80 must be open in the provider's firewall as well; or run with LABIB_SKIP_CERT=1"
  "$ACME" --install-cert -d "$FQDN" --ecc --fullchain-file "$CRT.crt" --key-file "$CRT.key" --reloadcmd "nginx -t -q && nginx -s reload" >/dev/null 2>&1
  note "certificate issued for $FQDN"
fi
printf 'DOMAIN=%s\nNGINX_GROUP=%s\n' "$DOMAIN" "$group" > /etc/conf.d/labib-nginx-sync
install -m 0755 "$HERE/labib-nginx-sync" /usr/local/bin/labib-nginx-sync
install -m 0644 "$HERE/labib-nginx-sync.service" /etc/systemd/system/
systemctl daemon-reload; systemctl enable -q labib-nginx-sync; systemctl restart labib-nginx-sync

# --- the images, built here for this machine's architecture --------------------------------------------------------------
if [ "${LABIB_SKIP_BUILD:-0}" != 1 ]; then
  step "images for $(dpkg --print-architecture) (the computer's compiles voxl: the longest step)"
  docker build -q -f "$SRC/Dockerfile.hostd" -t labib-hostd:latest "$SRC"
  docker build -q -f "$SRC/labib/images/computer/Dockerfile" -t labib-computer:latest "$SRC"
fi

step "labib-hostd"
(cd "$HERE" && docker compose -p labib-hostd up -d --quiet-pull)
for _ in $(seq 30); do curl -fs -m 2 http://127.0.0.1:8787/health >/dev/null && break; sleep 1; done
curl -fsS -m 5 http://127.0.0.1:8787/health >/dev/null || die "hostd doesn't answer: docker compose -p labib-hostd logs hostd"
docker compose -p labib-hostd logs --no-log-prefix hostd | grep -E 'WARNING|listening' | tail -5 | sed 's/^/   /'

cat <<DONE

$NAME is ready. Left to do:
  1. check a computer on this host:   bash $HERE/check-computer.sh --run labib-computer:latest
  2. from outside:                    curl https://$FQDN/health          -> {"ok":true}
  3. register it, in the panel (Servers) or in the backend's COMPUTE_HOSTS beside the others:
       {"name":"$NAME","url":"https://$FQDN","token":"<HOSTD_TOKEN in $ENV_FILE>"}
DONE
