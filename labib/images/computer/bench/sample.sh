#!/bin/sh
# sample.sh OUT.csv SECONDS NAME... : every 5 s, one row per container (docker stats) + one row for the host
out=$1; dur=$2; shift 2
[ -f "$out" ] || echo "t,name,cpu_pct,mem_mib,pids,host_avail_mib,host_load1" > "$out"
end=$(( $(date +%s) + dur ))
while [ "$(date +%s)" -lt "$end" ]; do
  t=$(date +%s); avail=$(awk '/MemAvailable/{printf "%d",$2/1024}' /proc/meminfo); load=$(cut -d' ' -f1 /proc/loadavg)
  docker stats --no-stream --format '{{.Name}},{{.CPUPerc}},{{.MemUsage}},{{.PIDs}}' "$@" 2>/dev/null | while IFS=, read n c m p; do
    c=${c%\%}; mu=${m%% /*}
    case "$mu" in *GiB) v=$(echo "${mu%GiB}" | awk '{printf "%d",$1*1024}');; *MiB) v=$(echo "${mu%MiB}" | awk '{printf "%d",$1}');; *KiB) v=0;; *) v=$mu;; esac
    echo "$t,$n,$c,$v,$p,$avail,$load" >> "$out"
  done
  sleep 4
done
