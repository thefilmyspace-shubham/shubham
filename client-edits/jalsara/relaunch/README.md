# Jalsara 2.0: "No launch party" reel (9:16, 47 s, 4K60)

Footage comes from Shubham's Google Photos album (9 clips, Dec 2026):
- **Clips 01–06:** talking-head takes, only 320×568 in the album.
- **Clips 07–08:** HD talking-head takes.
- **Clip 09:** a 4K montage of old Project B reels, used for the flashback.

The brief was a fast pace, with animated text in place of B-roll.

**Exports**
- `Jalsara20_Relaunch_4K60.mp4`: voice + music + SFX.
- `Jalsara20_Relaunch_4K60_noMusic.mp4`: voice + SFX only, for adding a song from Instagram's library.

## Structure
| Time (s) | Line | Visual |
|---|---|---|
| 0–3.1 | "For the past few months we've been hyping up Project B" | Rewind montage of old Project B reels in a rounded window: muffled music, "-90 DAYS" counter, then a Project B title slam. |
| 3.1–5.0 | "and honestly we have planned a…" | Face, with a jump-cut punch-in. |
| 5.0–7.7 | "…very big event just like the current trend in Ratlam" | Card: A VERY BIG **EVENT**. |
| 7.7–10.3 | "Red carpet, big invites and everything" | Three quick cards: an unrolling red carpet, invites fanning in, THE WHOLE SHOW with spotlights. |
| 10.3–11.8 | "but… we can't do it." | Face, with a red **WE CAN'T DO IT.** stamp. |
| 11.8–12.2 | "Why?" | Gold card. |
| 12.2–15.9 | "Because the exact day our renovation finished. We were already packed with…" | Face, with a RENOVATION 0→100% bar. |
| 15.9–18.6 | "back-to-back bookings of rooms and events" | Calendar card that fills with BOOKED, plus ROOMS / EVENTS pills. |
| 18.6–22.2 | "Before we could block a date for our relaunch party," | Face, then a RELAUNCH PARTY card with confetti and a "DATE: ?? / ??" field. |
| 22.2–23.4 | "you guys booked us out" | Terracotta card: BOOKED US OUT! + SOLD OUT stamp. |
| 23.4–30.2 | "And honestly… serving our guests will always come before throwing a party for ourselves" | Face, then an OUR GUESTS / *always.* card, then face. |
| 30.2–33.5 | "So consider this official, Jalsara Project B is live" | Face (India-map wall), then JALSARA / Project B / ● IS LIVE. |
| 33.5–38.7 | "Brand new interior, all-new menu, upgraded comfort, whole new experience" | Checklist ticking over unused venue footage: corridor, map wall, lounge, night arches. |
| 38.7–40.3 | "All open and running right now" | HD face with a flickering OPEN NOW neon sign. |
| 40.3–44.4 | "No grand party needed… the love of Ratlam. Come experience…" | HD face, with "the love of RATLAM ♥". |
| 44.4–47.1 | "…the new Jalsara today." | End card: the new JALSARA · Hotel & Resto · Ratlam · OPEN TODAY. |

**Edit notes**
- Every pause in the takes is cut out, and face shots alternate punch-in scales on jump cuts.
- There is no shake and no beat-pulse zoom, because Shubham rejected those on the teaser.
- Text stays off faces and inside Instagram's safe zones.

**Captions** use the FLIP style from `tfs-text-animation`: the spoken word flips to gold with a small pop, in Inter ExtraBold.

**Card typefaces:** Anton, Playfair Display XBold Italic and Cinzel.

**Brand palette** (cream / gold / terracotta / deep brown), carried over from the Project B teaser:
- cream `#F6EBDD`
- gold `#E9C48E`
- terracotta `#C8643B`
- deep brown `#1C0E09`

## Sound
- **Voice:** gaps between words are cut out, levels are matched per clip, then EQ and a compressor.
- **Music:** Mixkit "Pick it Up" (https://assets.mixkit.co/music/1116/1116.mp3, Mixkit license). It is muffled during the flashback, opens on the first cut, and is ducked under speech.
- **SFX:**
  - whooshes and impacts from `tfs-promo/audio`
  - synth ticks on the checklist and calendar
  - a reversed whoosh as the rewind
- **Loudness:** −14 LUFS.

## Rebuild
The clips are in the album (download each with the `=dv` suffix and save them as `clip01..09.mp4` in capture order). Then:
```sh
python3 audio.py --src DIR --music m1116.mp3 --out mix.wav        # add --no-music for the IG version
python3 edit.py  --src DIR --out c0.mp4 --start 0 --end 11.7625   # 4 chunks in parallel, concat
ffmpeg -i v.mp4 -i mix.wav -vf scale=2160:3840:flags=lanczos ... Jalsara20_Relaunch_4K60.mp4
```
You need `pip install pillow numpy`. Fonts come from `tfs-promo/fonts` and `tfs-promo/film/fonts`.

**Known limit:** clips 01–06 are 320×568 in the album, so those face shots are soft even after upscaling and sharpening. Send the original phone files (Drive / AirDrop) and the same scripts will re-render them sharp.

## v2 (Shubham: better-fitting music, fix the unstable clips, 4K60)
**Files:** `Jalsara20_Relaunch_v2_4K60.mp4` and `Jalsara20_Relaunch_v2_4K60_noMusic.mp4`.

**Stability**
- The talking-head takes measure tripod-steady (vid.stab motion ≈ 0). The shake came from three places:
  - the hand-held flashback montage, which plays at 2x
  - the "ALL-NEW MENU" background (clip05 5–10 s is a hand-held pan)
  - the "UPGRADED COMFORT" background (clip06 after 9.3 s is the camera being picked up)
- Fixes:
  - `stabilize.sh` stabilises clip09 shot by shot with vid.stab (smoothing 18, static optzoom). Residual jitter dropped from about 0.4 px to about 0.1 px.
  - The checklist backgrounds now use only static stretches.
  - Clips 01–06 get `hqdn3d` before upscaling, which calms the compression shimmer of the 320p files.

**Music:** Mixkit "Gimme that Groove!" (funk, 112 BPM), from https://assets.mixkit.co/music/872/872.mp3 under the Mixkit license.
- The flashback plays a later, busier part of the track, muffled with a tape-stop.
- The track's first downbeat (1.11 s) lands on the first present-day cut, with an impact.
- The music is ducked under the voice and fades out over the end card.
- Build with `python3 audio.py --src DIR --music m872.mp3 --out mix2.wav`.

**4K export:**
- the 1080p60 render, lanczos-upscaled to 2160x3840 with a light unsharp
- x264 slow, CRF 15, 60 fps
- AAC at 320 kbps

## v3: fast music (Shubham: "music nhi hai, fast paced feel de")
**Problem:** in v2 the funk bed sat about 11 dB under the voice, so on a phone it read as no music at all.

**Change:** the music is now Mixkit "House Fest" (EDM, 123 BPM), from https://assets.mixkit.co/music/113/113.mp3 under the Mixkit license. It is stereo and plays as one continuous piece:
- **Flashback:** it rides the build before the track's drop, with a low-pass sweep from 300 Hz to 9 kHz and a half-beat gap.
- **Drop:** the drop at 15.30 s lands exactly on the first present-day cut, with an impact.
- **Level:** about 5 dB under the voice (music −12 dB, duck 30%), at −14 LUFS.

The video is the same as v2.

**Output:** `Jalsara20_Relaunch_v3_4K60_FastMusic.mp4`. Build the mix with:
```sh
python3 audio.py --src DIR --music m113.mp3 --out mix3.wav
```

## v4: text fits the frame (Shubham: "why frame mai nhi ara chota kro")
**Problem:** WHY? measured about 1300 px on the 1080 canvas. SHOW., WE'VE BEEN HYPING UP, the end-card JALSARA and the flashback "Project B" also ran past the 60–960 px safe width.

**Changes:**
- **Smaller sizes:** WHY? 430→255, SHOW. 270→225, HYPING UP 108→94, JALSARA 190→150, Project B 200→170, RED CARPET 190→170.
- **Gentler entrances:** slam entrances start at ≤1.3x (was 1.7x), stamps at 1.4x, and the end-card track-in at 28 (was 70).
- **Invite cards:** pulled in from ±230 to ±190.

**Output:** `Jalsara20_Relaunch_v4_4K60.mp4`, with the v3 music.

## v5: HQ footage from Drive (folder "Relaunch")
**Source:** Shubham shared the original phone files on Drive (https://drive.google.com/drive/folders/1chEbfaYBeE3_DOoNIqtKdIxsuImKQqA9). These are 1080x1920, mostly 60 fps.

**Matching to the album copies** (by duration + audio cross-correlation):
- **Exact matches (corr 1.00):** 01=721D3715, 02=53C468DD, 03=6286CD62, 05=69B9FC40, 06=39F4CBFD, 07=4985ED16, 08=88FD6B17. All swap in with identical timing.
- **2EE13084 (`clip04h`)** is a different take of the red-jali setup ("…serving our customers comes always first").
  - Its "And honestly, we wouldn't want it any other way" is used as D1/D2 (HQ video + audio).
  - The script line "because serving our guests… throwing a party for ourselves" only exists in the 320p album take, so its audio is kept. The face shot for "throwing a party for ourselves" is replaced by the guests card, now extended with THROWING A PARTY / FOR OURSELVES, struck through in red.

**Result:** no low-res face shots remain. `LOWRES = {'04'}` now applies denoise/sharpen only to the album clip04, which appears only blurred, behind the guests card.

**Build:** use `--src` pointing to a dir with `clip01..08.mp4` (HQ), `clip04.mp4` (album), `clip04h.mp4` (HQ take) and `clip09.mp4`/`clip09s.mp4`.

**Output:** `Jalsara20_Relaunch_v5_HQ_4K60.mp4`.
