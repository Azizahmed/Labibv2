#!/bin/sh
# summarize.sh TAG : per phase and per computer, average/peak memory (MiB) and CPU (% of one core), lowest host MemAvailable
tag=$1
awk -F, -v P="$tag.phases" 'BEGIN{ while((getline l < P)>0){ split(l,a," "); n++; ph[n]=a[1]; ts[n]=a[2] } }
NR==1{next}
{ p=""; for(i=1;i<n;i++) if($1>=ts[i] && $1<ts[i+1]) p=ph[i]; if(p=="") next
  k=p SUBSEP $2; c[k]++; ms[k]+=$4; if($4>mm[k]) mm[k]=$4; cs[k]+=$3; if($3>cm[k]) cm[k]=$3
  if(!(p in ha) || $6<ha[p]) ha[p]=$6; if($7>hl[p]) hl[p]=$7; seen[p]=1; names[$2]=1 }
END{ printf "%-6s %-6s %8s %8s %8s %8s %10s %6s\n","phase","box","mem_avg","mem_max","cpu_avg","cpu_max","host_min","load"
  split("idle load after",o," ")
  for(j=1;j<=3;j++){ p=o[j]; if(!(p in seen)) continue
    for(nm in names){ k=p SUBSEP nm; if(!c[k]) continue
      printf "%-6s %-6s %8d %8d %7.0f%% %7.0f%% %10d %6.2f\n",p,nm,ms[k]/c[k],mm[k],cs[k]/c[k],cm[k],ha[p],hl[p] } } }' $tag.csv
