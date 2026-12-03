#!/bin/sh
# Stabilise the handheld flashback montage (clip09: old Project B reels) shot by shot with vid.stab,
# so cuts don't confuse the smoother. Output: $1/clip09s.mp4 (1080x1920, 60 fps).
set -e
D="$1"; T="$D/stab_tmp"; mkdir -p "$T"
CUTS="0 0.683 1.8 2.917 4.0 5.2 6.49"
set -- $CUTS; i=0; : > "$T/list.txt"
prev=$1; shift
for c in "$@"; do
  dur=$(python3 -c "print($c-$prev)")
  ffmpeg -v error -y -ss $prev -t $dur -i "$D/clip09.mp4" -an -vf "scale=1080:1920:flags=lanczos,vidstabdetect=shakiness=8:accuracy=15:result=$T/s$i.trf" -f null -
  ffmpeg -v error -y -ss $prev -t $dur -i "$D/clip09.mp4" -an -vf "scale=1080:1920:flags=lanczos,vidstabtransform=input=$T/s$i.trf:smoothing=18:optzoom=1:interpol=bicubic,unsharp=5:5:0.4:3:3:0,fps=60" \
    -c:v libx264 -crf 10 -preset medium -pix_fmt yuv420p "$T/s$i.mp4"
  echo "file 's$i.mp4'" >> "$T/list.txt"; prev=$c; i=$((i+1))
done
ffmpeg -v error -y -f concat -safe 0 -i "$T/list.txt" -c copy "$D/clip09s.mp4"
