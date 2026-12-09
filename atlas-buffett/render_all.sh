#!/bin/sh
# 4K60 render in 4 parallel chunks, then concat + mux with mix.wav
cd "$(dirname "$0")"
python3 edit.py --scale 2 --fps 60 --preset fast --crf 17 --start 0     --end 58.5  --out parts/p0.mp4 2>/dev/null &
python3 edit.py --scale 2 --fps 60 --preset fast --crf 17 --start 58.5  --end 117   --out parts/p1.mp4 2>/dev/null &
python3 edit.py --scale 2 --fps 60 --preset fast --crf 17 --start 117   --end 175.5 --out parts/p2.mp4 2>/dev/null &
python3 edit.py --scale 2 --fps 60 --preset fast --crf 17 --start 175.5               --out parts/p3.mp4 2>/dev/null &
wait
printf "file 'p0.mp4'\nfile 'p1.mp4'\nfile 'p2.mp4'\nfile 'p3.mp4'\n" > parts/list.txt
ffmpeg -y -v error -f concat -safe 0 -i parts/list.txt -i mix.wav -map 0:v -map 1:a -c:v copy -c:a aac -b:a 320k -shortest -movflags +faststart exports/Atlas_Warren_Buffett_4K60.mp4
echo RENDER_DONE
