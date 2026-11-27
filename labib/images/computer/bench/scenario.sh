#!/bin/bash
# scenario.sh TAG NAME... : idle 300 s, load 360 s (every computer at once), browser closed 180 s; marks phases in TAG.phases
tag=$1; shift; out=$tag.csv; rm -f $out
echo "idle $(date +%s)" > $tag.phases; ./sample.sh $out 300 "$@"
echo "load $(date +%s)" >> $tag.phases
for n in "$@"; do ./load.sh $n > $tag.$n.load.log 2>&1 & done
./sample.sh $out 360 "$@"; wait
echo "after $(date +%s)" >> $tag.phases
for n in "$@"; do docker exec $n pkill -f chromium; done
./sample.sh $out 180 "$@"; echo "end $(date +%s)" >> $tag.phases
for n in "$@"; do docker exec $n df -h / /home | tail -2; docker exec $n du -sh /home/labib /tmp 2>/dev/null; done > $tag.disk
echo DONE
