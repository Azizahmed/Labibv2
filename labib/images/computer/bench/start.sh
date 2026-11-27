#!/bin/bash
# start.sh NAME PORT [runsc] : start one computer with hard limits; prints seconds until /api/health answers
n=$1; port=$2; rt=${3:+--runtime=$3}
t0=$(date +%s.%N)
docker run -d --name "$n" $rt --memory ${MEM:-2500m} --memory-swap ${MEM:-2500m} --cpus 1 --pids-limit 2048 --shm-size 512m \
  -e LABIB_CLOUD_CONTROL_TOKEN=bench-token-0123456789 -e LABIB_CLOUD_PORT=3000 -e LABIB_QUIET=1 \
  -p 127.0.0.1:$port:3000 labib-computer:bench >/dev/null || exit 1
for i in $(seq 600); do
  curl -fs -o /dev/null "http://127.0.0.1:$port/api/health" && { awk -v a=$t0 -v b=$(date +%s.%N) 'BEGIN{printf "%s boot_seconds=%.1f\n", "'$n'", b-a}'; exit 0; }
  sleep 0.5
done
echo "$n: no health after 300 s"; docker logs --tail 30 "$n"; exit 1
