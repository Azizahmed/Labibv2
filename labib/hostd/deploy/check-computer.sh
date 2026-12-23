#!/bin/bash
# Checks what a computer needs from its processor and its host, inside one: the screen (Xvnc, voxl), Chromium, Cua and
# AT-SPI, labib-doc (Weavon, LibreOffice, pdftotext), and the agents' programs (Claude Code, OpenCode, Codex). The same
# list on ARM64 and x86_64, so a new host or a new image is compared with the last.
#
#   check-computer.sh <container>       a running computer (lc-<id>)
#   check-computer.sh --run <image>     a throwaway one, with hostd's limits and capabilities, removed at the end
# Settings (environment): RUNTIME (runsc-net), PLATFORM (e.g. linux/arm64: an image for another processor, emulated),
# AGENT_WAIT (300: seconds the core gets to install the agents), CPUS (2), KEEP=1.
#
# PASS / FAIL / INFO lines; exit 0 only when nothing failed. It writes only in the computer's /tmp and prints no tokens.
set -uo pipefail
export MSYS_NO_PATHCONV=1   # Git Bash on Windows would rewrite the paths meant for the computer
RUNTIME=${RUNTIME:-runsc-net} AGENT_WAIT=${AGENT_WAIT:-300} FAILS=0 MADE=""
pass() { echo "PASS $1: $(printf %s "$2" | tr '\n' ' ' | head -c 200)"; }
fail() { echo "FAIL $1: $(printf %s "$2" | tr '\n' ' ' | head -c 500)"; FAILS=$((FAILS + 1)); }
info() { echo "INFO $*"; }
has() { case "$3" in *"$2"*) pass "$1" "$3" ;; *) fail "$1" "expected '$2', got: $3" ;; esac; }

if [ "${1:-}" = --run ]; then
  IMAGE=${2:?an image}; C=labib-check-$$; MADE=1
  net=(); case $RUNTIME in runsc*) net=(--cap-add NET_ADMIN --cap-add NET_RAW --dns 1.1.1.1 --dns 9.9.9.9 -e "LABIB_DNS=1.1.1.1 9.9.9.9") ;; *) net=(-e LABIB_CHROMIUM_NO_SANDBOX=1) ;; esac
  docker run -d --name "$C" ${PLATFORM:+--platform "$PLATFORM"} --runtime="$RUNTIME" --init --cap-drop ALL \
    --cap-add CHOWN --cap-add DAC_OVERRIDE --cap-add FOWNER --cap-add SETUID --cap-add SETGID --cap-add SETPCAP --cap-add KILL "${net[@]}" \
    --security-opt no-new-privileges:true --cpus "${CPUS:-2}" --memory 4g --memory-swap 4g --pids-limit 2048 --shm-size 512m \
    -v "labib-check-$$:/data" -e "LABIB_CLOUD_CONTROL_TOKEN=check-$(head -c 16 /dev/urandom | od -An -tx1 | tr -d ' \n')" -e LABIB_CLOUD_PORT=7443 "$IMAGE" >/dev/null || exit 1
else C=${1:?a container, or --run <image>}; fi
cleanup() { [ -n "$MADE" ] && [ "${KEEP:-0}" != 1 ] && docker rm -f "$C" >/dev/null 2>&1 && docker volume rm "labib-check-$$" >/dev/null 2>&1; }
trap cleanup EXIT

x() { docker exec -i "$C" "$@" 2>&1; }
# as the person and the agents' programs run: user labib, no capabilities, on the agents' screen
person() { x setpriv --reuid=labib --regid=labib --init-groups --inh-caps=-all --bounding-set=-all --no-new-privs env HOME=/data/home DISPLAY=:1 XDG_RUNTIME_DIR=/run/labib DBUS_SESSION_BUS_ADDRESS=unix:path=/run/labib/bus "$@"; }

info "$(x uname -m), $(docker inspect -f 'runtime {{.HostConfig.Runtime}}, image {{.Config.Image}}' "$C"), $(x sh -c '. /etc/os-release; echo $PRETTY_NAME')"

# --- the core and the screen
for _ in $(seq 90); do h=$(x curl -s -m 5 http://127.0.0.1:7443/api/health); case $h in *'"ok":true'*) break ;; esac; sleep 2; done
has "the core answers its health" '"ok":true' "$h"
for _ in $(seq 60); do x test -e /tmp/.X11-unix/X1 && x sh -c 'xhost >/dev/null 2>&1; pgrep -x xfwm4 >/dev/null' && break; sleep 2; done
has "the desktop is up (Xvnc, Xfce)" "1440x900" "$(person sh -c 'xrandr | grep -oE "current [0-9]+ x [0-9]+" | tr -d " " | sed s/current//')"
if x sh -c 'command -v voxl' >/dev/null; then
  has "voxl runs" "voxl" "$(x voxl --version)"
  has "voxl serves the screen" "200" "$(for _ in $(seq 20); do s=$(x curl -s -m 5 -o /dev/null -w '%{http_code}' http://127.0.0.1:7900/); [ "$s" = 200 ] && break; sleep 1; done; echo "$s")"
else fail "voxl" "not in this image (built with WITH_VOXL=0)"; fi
hold=$(docker logs "$C" 2>&1 | grep '^network hold:' | tail -1)
case $RUNTIME in runsc-net) for _ in $(seq 40); do [ -n "$hold" ] && break; sleep 3; hold=$(docker logs "$C" 2>&1 | grep '^network hold:' | tail -1); done; has "the agents' network hold" "network hold: on" "$hold" ;; *) info "${hold:-network hold: no word yet} (only runsc-net can turn it on)" ;; esac

# --- Chromium: a page of its own, read back; then on the screen for Cua
# QEMU's emulation can't start Chromium's zygote ("GPU process launch failed"), so only an emulated check goes without it
emu=(); [ -n "${PLATFORM:-}" ] && emu=(--no-zygote) && info "emulated ($PLATFORM): Chromium runs with --no-zygote here; check it again on a real host"
has "Chromium runs a page (JavaScript, Arabic)" "لبيب 42" "$(x sh -c 'cat > /tmp/labib-check.html; chmod 644 /tmp/labib-check.html' <<< '<!doctype html><meta charset=utf-8><title>labib-check</title><button id=b onclick="document.title=`labib-pressed`">Press me</button><p id=p></p><script>p.textContent="لبيب "+6*7</script>'; person timeout 90 chromium "${emu[@]}" --headless=new --user-data-dir=/tmp/labib-check-headless --dump-dom file:///tmp/labib-check.html | grep -o 'لبيب 42')"
docker exec -d "$C" setpriv --reuid=labib --regid=labib --init-groups --inh-caps=-all --bounding-set=-all --no-new-privs env HOME=/data/home DISPLAY=:1 XDG_RUNTIME_DIR=/run/labib DBUS_SESSION_BUS_ADDRESS=unix:path=/run/labib/bus \
  chromium "${emu[@]}" --user-data-dir=/tmp/labib-check-profile --no-first-run file:///tmp/labib-check.html
cua=$(x labib-computer as-core sh -c 'cd /opt/labib/headless && exec node --input-type=module -' <<'JS'
import { CuaDriver } from '@trycua/cua-driver';
const d = CuaDriver.create({ embedded: true });
const call = async (n, a = {}) => { const r = await d.callTool(n, JSON.stringify(a)); let j = {}; try { j = JSON.parse(r.structuredJson ?? '{}'); } catch {} return { ...r, j }; };
const h = await call('health_report', { include: ['ax_capability', 'screen_capture_capability'] });
console.log('health', (h.j.checks ?? []).map((c) => `${c.name}=${c.status}`).join(' ') || h.text);
let w;
for (let i = 0; i < 45 && !w; i++) { const l = await call('list_windows', { on_screen_only: true }); w = (l.j.windows ?? []).find((v) => /labib-check/.test(v.title ?? '')); if (!w) await new Promise((r) => setTimeout(r, 2000)); }
console.log('window', w ? w.title : 'none');
if (w) {
  const s = await call('get_window_state', { pid: w.pid, window_id: w.window_id });
  console.log('picture', s.j.screenshot_width ?? 0, 'x', s.j.screenshot_height ?? 0, 'images', s.images.length);
  console.log('elements', (s.j.elements ?? []).length, 'button', (s.j.elements ?? []).some((e) => /Press me/.test(e.label ?? '')), (s.text ?? '').match(/AT-SPI[^\n]*/)?.[0] ?? '');
}
await d.shutdown().catch(() => {});
process.exit(0);
JS
)
has "Cua's driver loads for this processor and reaches accessibility" "ax_capability=pass" "$cua"
has "... and the screen" "screen_capture_capability=pass" "$cua"
has "Cua finds Chromium's window" "window labib-check" "$cua"
has "... and takes its picture" "images 1" "$cua"
# docs/DEV-PLAN.md, 6.3: AT-SPI's tree doesn't reach Cua in the container on x86_64 either (its registry doesn't answer)
case $cua in *"button true"*) pass "AT-SPI gives the page's elements" "the button is listed" ;; *) info "AT-SPI gives no page elements (known on x86_64 as well, docs/DEV-PLAN.md 6.3): $(printf '%s\n' "$cua" | grep '^elements')" ;; esac
x pkill -f labib-check-profile >/dev/null

# --- documents
doc=$(person sh -c 'd=$(mktemp -d) && cd $d && printf "# تقرير لبيب\n\nهذا اختبار للغة العربية.\n\n| البند | القيمة |\n|---|---|\n| أ | 1 |\n" > r.md
  for t in docx pdf pptx html; do timeout 180 labib-doc r.md --to $t --lang ar >$t.log 2>&1 && [ -s r.$t ] && echo "made-$t" || { echo "no-$t"; tail -3 $t.log; }; done
  echo "pdf: $(pdftotext r.pdf - 2>&1 | tr "\n" " ")"; echo "docx: $(labib-doc read r.docx 2>&1 | tr "\n" " ")"; rm -rf $d')
for t in docx pdf pptx html; do has "labib-doc makes $t" "made-$t" "$doc"; done
has "pdftotext reads the PDF's Arabic in order" "هذا اختبار للغة العربية" "$(printf '%s\n' "$doc" | grep '^pdf:')"
has "labib-doc reads the Word file back" "هذا اختبار للغة العربية" "$(printf '%s\n' "$doc" | grep '^docx:')"

# --- the agents' programs: the core installs Claude Code and OpenCode by itself; Codex as its installer would get it
find_program() { x sh -c "find /data/home -path '*/.cache' -prune -o \\( -type f -o -type l \\) -name $1 -perm -u+x -print 2>/dev/null | head -1"; }
end=$(($(date +%s) + AGENT_WAIT))
for a in claude:"Claude Code" opencode:OpenCode; do
  bin=${a%%:*}; p=""
  while :; do p=$(find_program "$bin"); { [ -n "$p" ] || [ "$(date +%s)" -ge "$end" ]; } && break; sleep 5; done
  if [ -z "$p" ]; then fail "${a#*:} is installed by the core" "not there after $AGENT_WAIT s"; continue; fi
  v=$(for _ in 1 2 3 4 5 6; do o=$(person timeout 60 "$p" --version | tail -1); case $o in [0-9]*.*|*' '[0-9]*.*) break ;; esac; sleep 5; done; echo "$o")
  if grep -qE '[0-9]+\.[0-9]+\.[0-9]+' <<<"$v"; then pass "${a#*:} is installed by the core and runs" "$v ($p)"; else fail "${a#*:} runs" "$v"; fi
done
v=$(person bash -c 'set -e; d=$(mktemp -d); cd $d; a=$(node -p process.arch); npm pack --silent "@openai/codex@linux-$a" >/dev/null; tar -xzf *.tgz; package/vendor/*/bin/codex --version; rm -rf $d' | tail -3)
has "Codex's build for this processor runs" "codex" "$v"

[ "$FAILS" = 0 ] && echo "VERDICT: PASS" || echo "VERDICT: FAIL ($FAILS)"
[ "$FAILS" = 0 ]
