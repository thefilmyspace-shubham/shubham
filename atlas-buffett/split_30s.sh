#!/bin/sh
# Split the master into ~30 s parts at silent VO points on shot changes (1080p60, short audio/video fades at the edges)
cd "$(dirname "$0")"
B="0 30.7 58.66 92.62 119.9 154.1 186.24 208.02 233.92"
set -- $B; i=1; prev=$1; shift
for cur in "$@"; do
  d=$(python3 -c "print(round($cur-$prev,3))"); fo=$(python3 -c "print(round($cur-$prev-0.35,3))")
  ffmpeg -y -v error -ss $prev -i exports/Atlas_Warren_Buffett_4K60.mp4 -t $d \
    -vf "scale=1920:1080:flags=lanczos,fade=t=in:st=0:d=0.2,fade=t=out:st=$fo:d=0.35" \
    -af "afade=t=in:st=0:d=0.15,afade=t=out:st=$fo:d=0.35" \
    -c:v libx264 -preset fast -b:v 10M -maxrate 14M -bufsize 20M -pix_fmt yuv420p -r 60 \
    -c:a aac -b:a 256k -movflags +faststart "exports/parts_30s/Atlas_Buffett_Part$i.mp4" &
  if [ $((i % 4)) -eq 0 ]; then wait; fi
  prev=$cur; i=$((i+1))
done
wait; echo SPLIT_DONE
