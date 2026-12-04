# Network hold, phase 2: report

Branch `Azizahmed/nh-egress` from `a50ac6f`, 2026-12-04. What phase 2 built and how it differs from the design is in
`network-hold.md` §10. This file has the test results and what only the owner can do.

## Commits

- `1ba468b` the egress crate (`labib-egress`), the shared readers and rules (`labib-netrules`, also used by the door),
  the rules script (`labib-net-rules`), the integration test, `net-rules.json` with English words and `net-cases.json`.
- `a3910fc` image (iptables, `labib-net`, groups `labib-n00..n63` at gids 3000..3063, the binary, `labib-computer start`
  with the 64-group self-test and `net-ready`), hostd (`NET_ADMIN`/`NET_RAW` under gVisor only, `HOSTD_JOB_RUNTIME`,
  gVisor install steps fixed), the core's egress socket given group `labib-net`.
- `7ecbe84` `outward.list` says `netHold`; the Full access note (windows) and the phone's warning are softer where the
  hold is on (English and Arabic).
- `64cc7e2` fuzz targets (ClientHello, HTTP head, DNS) and the DNS fix the fuzzer found; design doc §10.

## Results

| Command | Result |
|---|---|
| `(cd labib/vmd && cargo test --locked)` | all pass except `labib-vmd` `protocol::screens_give_shots_frames_and_take_input_until_the_person_drives` (`unchanged` is `Null`): fails the same at `a50ac6f` on reruns (passed once on a fresh build), a timing flake this branch doesn't touch |
| `labib/vmd/crates/labib-egress/it/run.sh` | 66/66 PASS (egress 4.9 MB idle, 10.4 MB at 200 connections) |
| rules + egress + probes under rootless `runsc --net-raw` (spike's runsc) | rules load with `iptables-legacy-restore --noflush` and re-apply; probes for `labib-n05` and `labib-n63` pass, the person's traffic is not redirected |
| `cargo fuzz run -O <t> -- -max_total_time=60` (RUSTC_BOOTSTRAP=1, stable) | client_hello 395,537 runs, http_head 2,836,136, no crash; dns_message crashed before the fix, 19,150,389 runs clean after |
| `cargo clippy -p labib-netrules -p labib-egress --all-targets` | clean |
| `pnpm -C labib/packages/outward exec vitest run` | 233 passed |
| `pnpm -C apps/headless exec vitest run` | 100 passed, 1 skipped |
| `pnpm -C packages/mcp-bridge build && pnpm -C labib/packages/office-mcp build` | ok |
| `pnpm typecheck` | 33/33 |
| `pnpm exec turbo run test --continue` | failed: desktop `gateway.lan.test.ts` (known), ui `accounts.test.tsx` ×2 (known), mobile `pluralRules` (known flake; 3/3 alone), headless `e2e.test.ts` 9/10 timed out waiting for the computer to pair under the parallel run (10/10 alone in 6.75 s; not on the known list) |
| `docker build --target egress` | could not run: this machine's container engine (Kiri) has no DNS for builds or containers |

## What only the owner can do (root, never host1 until the yes)

The image's Docker end-to-end (§7 step 4), on a scratch Linux VM with dockerd, as root:

```sh
REL=20261130.0; ARCH=$(uname -m); URL=https://storage.googleapis.com/gvisor/releases/release/$REL/$ARCH
cd /tmp && curl -fsSLO $URL/gvisor.tar.bz2 && curl -fsSLO $URL/gvisor.tar.bz2.sha512 && sha512sum -c gvisor.tar.bz2.sha512
mkdir -p /opt/gvisor && tar xjf gvisor.tar.bz2 -C /opt/gvisor
/opt/gvisor/runsc install && /opt/gvisor/runsc install --runtime=runsc-net -- --net-raw && kill -HUP "$(pidof dockerd)"
# from a checkout of Azizahmed/nh-egress
docker build -f labib/images/computer/Dockerfile --build-arg WITH_VOXL=0 -t labib-computer:nh-egress .
CAPS="--cap-drop ALL --cap-add CHOWN --cap-add DAC_OVERRIDE --cap-add FOWNER --cap-add SETUID --cap-add SETGID --cap-add SETPCAP --cap-add KILL"
docker run -d --name nh-e2e --runtime=runsc-net $CAPS --cap-add NET_ADMIN --cap-add NET_RAW \
  --security-opt no-new-privileges:true --init -e LABIB_CLOUD_CONTROL_TOKEN=fake-control-token-e2e-0000 labib-computer:nh-egress
sleep 30; docker logs nh-e2e 2>&1 | grep 'network hold'   # network hold: on (64 session groups, egress self-test passed)
docker exec nh-e2e curl -s http://127.0.0.1:3199/health    # "ok":true,"core":true
# a session group with no chat is refused at once; the person goes straight out
docker exec nh-e2e setpriv --reuid=labib --regid=labib-n00 --groups=labib bash -c 'exec 3<>/dev/tcp/smtp.gmail.com/587; head -1 <&3'   # 554 ...
docker exec nh-e2e setpriv --reuid=labib --regid=labib --groups=labib bash -c 'exec 3<>/dev/tcp/smtp.gmail.com/587; head -1 <&3'       # 220 ...
docker rm -f nh-e2e
# the same image under runc, without the network capabilities: the hold must say it is off
docker run -d --name nh-runc --runtime=runc $CAPS --init -e LABIB_CLOUD_CONTROL_TOKEN=fake-control-token-e2e-0000 labib-computer:nh-egress
sleep 30; docker logs nh-runc 2>&1 | grep 'network hold'  # network hold: off, the rules could not be written ...
docker rm -f nh-runc
```

On host1, after the owner's yes: the hostd README "gVisor" steps, then `HOSTD_RUNTIME=runsc-net` and
`HOSTD_JOB_RUNTIME=runsc`, the new image, and a rebuild of the owner's computer.

## Not built in phase 2

The core's "internet paused" message while the egress restarts, the retry count on a settled card, the core restarting
the egress (the start script's loop does it), and TLS termination (phase 3; the handshake-abort classifier is ready).

## Next step

Run the scratch-VM commands above; if the logs say "network hold: on" and the two SMTP lines differ as shown, phase 2
is ready for host1, and phase 3 (the name-constrained CA) can start.
