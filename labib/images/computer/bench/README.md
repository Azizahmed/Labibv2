# Benchmark: one Labib cloud computer as a container

Measures what one computer costs on a host (memory, CPU, boot time), to size hosts (docs/DEV-PLAN.md).

Run on the host, from this folder:

```sh
node ../../../../apps/headless/scripts/pack.mjs --out ./headless        # the headless core, packed (no --install)
cp ../setup.sh ../labib-computer .
docker build -f Dockerfile.bench -t labib-computer:bench .               # small context: no repo, no node_modules
./watchdog.sh &                                                          # stops lb-* containers if host MemAvailable < 800 MiB
MEM=2500m ./start.sh lb-a 3101                                           # prints boot_seconds
./scenario.sh A lb-a                                                     # idle 5 min, load 6 min, after 3 min -> A.csv
./summarize.sh A
```

`load.sh` stands in for an agent: Chromium with four heavy pages, then git clone + npm install + a 60 s CPU loop.

## Result, 2026-11-27 (Hostinger VPS: 2 vCPU, 8 GB, no KVM; runc; WITH_VOXL=0; LABIB_QUIET=1; 1 CPU per computer)

| | memory avg / peak | CPU avg |
|---|---|---|
| idle | 180–250 MiB | ~0% |
| load | 1.0–1.2 GiB / 1.3 GiB | 0.8–0.9 core |
| after closing Chromium | 260–400 MiB | ~0% |

Image 2.61 GB (shared by all computers on a host). Container to `/api/health`: 2–4 s. Two loaded computers saturated the 2-vCPU host
(load 8.6). Not measured: a real agent (estimate +0.3–0.5 GB), voxl streaming, gVisor. Raw samples: `result-2026-11-27-*.csv`.
