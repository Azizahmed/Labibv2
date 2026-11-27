#!/bin/sh
# watchdog.sh : while any lb-* container runs, stop them all if the host's MemAvailable falls under 800 MiB
while docker ps --format '{{.Names}}' | grep -q '^lb-'; do
  a=$(awk '/MemAvailable/{printf "%d",$2/1024}' /proc/meminfo)
  if [ "$a" -lt 800 ]; then echo "$(date +%T) host MemAvailable ${a} MiB: stopping the bench"; docker ps --format '{{.Names}}' | grep '^lb-' | xargs -r docker rm -f; fi
  sleep 2
done
