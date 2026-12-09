# Atlas — Warren Buffett (MagnatesMedia-style documentary edit)

16:9 YouTube, **3840×2160, 60 fps, 3:54**. Hinglish VO, motion graphics, one-colour grade (gold on warm ink).

Export: `exports/Atlas_Warren_Buffett_4K60.mp4` (not in git — too big for GitHub; rebuild with `./render_all.sh`).

## Pipeline
```sh
pip install skia-python numpy pillow      # Linux also needs: apt-get install libegl1
python3 prep.py        # grades every plate/cutout into graded/ (duotone + 22% original colour), grain tiles, paper bg
python3 audio.py       # mix.wav: VO + ducked score + SFX, loudnorm -14 LUFS / -1.5 dBTP
python3 edit.py --scale 1 --stills 36,98.5     # preview frames -> stills/
./render_all.sh        # 4 parallel chunks -> exports/Atlas_Warren_Buffett_4K60.mp4
```
`edit.py` holds the whole edit: 47 shots, each a function keyed to VO word timings (`v(x)` = VO time x on the video clock, VO starts at 1.0 s).
Transitions: push (motion blur), blur-dissolve, zoom-through, dip-to-black (chapters), crossfade.

## Sources (all through Magnific unless noted)
| What | Where |
|---|---|
| Voiceover | Magnific TTS, ElevenLabs v4, voice **Nikhil Bhardwaj** (deep male storyteller), numbers written out in Hindi for correct reading |
| Music | Magnific music (ElevenLabs Music v2), 240 s instrumental documentary score made for this edit |
| SFX | Magnific SFX (vinyl crackle, clock, typewriter, cash register, paper, booms) + earlier TFS whoosh/impact files + synth ticks/risers |
| 24 archival-style plates | Magnific image generation (no real person's face is generated) |
| Cutouts | Magnific background removal |
| Warren Buffett photo 1 | Wikimedia Commons, "Warren Buffett KU Visit.jpg" — Mark Hirschey, **CC BY-SA 2.0** (confirmed via the Commons API) → credit in the YouTube description |
| Warren Buffett photo 2 | Wikimedia Commons, "Warren Buffett at the 2015 SelectUSA Investment Summit.jpg" — USA International Trade Administration, public domain (licence confirmed via the Commons API) |
| Benjamin Graham photo | Wikimedia Commons, "Benjamin Graham (1894-1976) portrait on 23 March 1950.jpg" — check the licence on the file page before publishing |
| Fonts | Anton, Bebas Neue, Playfair Display, Courier Prime, Inter Tight, Cinzel (all OFL) |

Suggested description credit: *Photos: Mark Hirschey (CC BY-SA 2.0), U.S. Department of Commerce, Wikimedia Commons.*

## Fact notes
On-screen facts added beyond the script: Cities Service preferred $38 → $27 → sold $40 → later ~$200 (1942); Berkshire mill in New Bedford, MA;
Seabury Stanton's $11.50 promise vs $11.375 offer; "The dumbest stock I ever bought" (Buffett on Berkshire, 2010);
house bought 1958 for $31,500; the four family foundations (Susan Thompson Buffett, Sherwood, Howard G. Buffett, NoVo);
the "enough to do anything, not so much they do nothing" quote.
The death date (1 Dec 2026), the $160B figure and the "2034" timeline come from the script as given.
