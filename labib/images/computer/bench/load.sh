#!/bin/bash
# load.sh NAME : what an agent's busy minutes look like, without an agent: Chromium with four heavy pages on the desktop,
# then a coding task in the terminal (clone + npm install + a CPU loop)
n=$1
docker exec -d -u labib -e DISPLAY=:1 "$n" bash -c 'chromium --no-sandbox --no-first-run --disable-dev-shm-usage --user-data-dir=/home/labib/.chrome-bench \
  https://www.aljazeera.net https://www.youtube.com https://www.amazon.sa https://www.bbc.com/arabic >/tmp/chromium.log 2>&1'
sleep 60
docker exec -u labib "$n" bash -c 'cd /tmp && rm -rf ex && git clone -q --depth 1 https://github.com/expressjs/express ex && cd ex && npm install --no-audit --no-fund --loglevel=error >/dev/null 2>&1; echo npm-done
  timeout 60 python3 -c "
while True: sum(i*i for i in range(10**6))" ; echo cpu-done'
