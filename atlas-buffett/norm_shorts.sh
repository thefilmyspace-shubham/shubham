#!/bin/sh
# Normalize finished shorts to -14 LUFS (video stream copied). Usage: sh norm_shorts.sh 3 4
cd "$(dirname "$0")/exports/shorts_hook"
for i in "$@"; do f=Atlas_Buffett_Short_Part$i.mp4
  l=$(ffmpeg -nostats -i part$i.wav -af ebur128 -f null - 2>&1 | grep -A3 Summary | grep "I:" | awk '{print $2}')
  g=$(python3 -c "print(round(-14-($l),2))")
  ffmpeg -y -v error -i $f -i part$i.wav -map 0:v -map 1:a -c:v copy -af "volume=${g}dB,alimiter=limit=0.84:level=false" \
    -c:a aac -b:a 256k -shortest -movflags +faststart tmp_$i.mp4 && mv tmp_$i.mp4 $f; echo "part $i gain $g"
done
