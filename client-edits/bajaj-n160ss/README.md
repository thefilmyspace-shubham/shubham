# Central Bajaj — Pulsar N160 SS feature reel (paper cut-out style)

Reference: Sethi Hero Vida promo (IG DfB1Zl_s54t) — breakdown in `editing-memory/references/2026-12-02_sethi_hero_DfB1Zl_s54t.md`.
Script: Shubham's Hinglish VO script (2 Dec 2026), unchanged. 53 s, 9:16, 4K 60 fps. 100% motion graphics, no footage.

## Files
- `exports/CentralBajaj_PulsarN160SS_Features_4K60.mp4` — final (2160×3840, 60 fps, AAC)
- `exports/preview_540p.mp4` — quick 540p preview
- `timeline_sheet.jpg` — 2 fps contact sheet of the whole edit
- `render.py` — the whole edit as code (scenes, labels, stickers, timings), `audio.py` — VO + music + SFX mix

- `exports/CentralBajaj_N160SS_CapCut.zip` — editable CapCut draft: 2 BG tracks + 18 layer tracks (73 keyframed PNG layers, 2160×3840), VO, music with ducking keyframes, 5 SFX tracks. Unzip into CapCut's drafts folder, run SETUP_WINDOWS.bat / SETUP_MAC.command once, restart CapCut. Built by `capcut_export.py` (pycapcut). Scene changes are a push (both sheets move) instead of the slide-over.
- `exports/premiere_workspace.png` — same, as a full Premiere-style workspace: Project panel, Program Monitor with the real frame at 7.6 s, timeline (`premiere_workspace_image.py`)
- `exports/timeline_premiere_style.png` — Premiere-style picture of the timeline, drawn from the draft's tracks by `premiere_timeline_image.py` (not a Premiere screenshot)

## Render
```sh
python3 audio.py                                  # -> mix.wav
python3 render.py --scale 0.5 --fps 30 --out preview_v.mp4
python3 render.py --scale 2 --fps 60 --start 0 --end 14 --out p0.mp4   # ...chunks 14-28, 28-41, 41-53, then ffmpeg concat
ffmpeg -i video4k.mp4 -i mix.wav -map 0:v -map 1:a -c:v copy -c:a aac -b:a 256k -shortest exports/CentralBajaj_PulsarN160SS_Features_4K60.mp4
python3 render.py --scale 0.5 --stills 2,8,16   # still_*.png for checks
```

## Scenes (VO take 1 word timings drive every pop)
| Time | Section | Paper | What happens |
|---|---|---|---|
| 0.0–4.6 | Hook | cream | SS sticker drops on a thread and swings; "SIRF LOOKS NAHI / FEATURES BHI AISE / JO AAPKO SURPRISE KAR DENGE!" labels pop on the words; bolt stickers |
| 4.6–8.5 | Presenting | navy | taped label, headlight polaroid, Pulsar logo sticker, huge "N160 SS" |
| 8.5–17.3 | Engine | kraft | "Sabse pehle," script; 165cc red tag, gear sticker, 4-VALVE, 18.5 PS green tag, fire + "DAMDAAR POWER!", side-shot polaroid over a road strip |
| 17.3–24.6 | Ride modes | blue | "4 RIDE MODES"; ROAD / RAIN / SPORT / OFF-ROAD cards pop on each spoken word; "HAR CONDITION KE LIYE PERFECT!" |
| 24.6–30.3 | Crawl tech | green | traffic light, car queue on the road, bike creeping forward with a turtle; "CRAWL TECHNOLOGY", "AUR BHI EASY!" |
| 30.3–34.9 | Safety | mustard | clothesline with TRACTION CONTROL and DUAL-CHANNEL ABS cards, shield sticker, studio polaroid |
| 34.9–41.2 | Tech | charcoal | drawn 5" TFT (tacho + maps), "5-INCH TFT DISPLAY", Bluetooth, Google Maps mirroring |
| 41.2–45.0 | Summary | red | yellow starburst: "TOH AB SIRF POWER NAHI, TECHNOLOGY AUR CONTROL BHI!" |
| 45.0–48.2 | Reveal | cream | serif "The All-New", big SS sticker on a thread, 4 white spec cards (receipt style, as in the reference's price section) |
| 48.2–53.0 | CTA | map | "EXPERIENCE IT TODAY AT", hanging CENTRAL BAJAJ signboard, pin + RATLAM, bike sticker, Pulsar logo |

Scene changes: the new paper sheet slides over the old one (0.32 s, alternating directions). Text stays inside IG safe zones (top 250 / bottom 420 / right 120 px).

## Assets (all licensed for this use)
- Bike: Bajaj Auto's official N160 SS product render (transparent) and 4 N160 gallery stills from bajajauto.com (dealer promo for a Bajaj dealer), plus the official Pulsar N160 logo (SVG). Studio-shot cut-outs via rembg are in `assets/bike/cut_*.png` but were not used (light-bar artefacts) — the stills are used as polaroids instead.
- Icons: Twemoji (CC-BY 4.0) and Tabler Icons (MIT), rasterised from SVG.
- Fonts: Oswald, Bebas Neue, Caveat, Kalam, Lora, Inter, Anton (Google Fonts, OFL).
- Paper texture: ambientCG Paper001 (CC0). Music: Mixkit "Sports Rock" (id 78, Mixkit licence). SFX: synthesised pops + the TFS whoosh/impact set.
- VO: ElevenLabs, voice "Viraj – Viral Ad & Content", model eleven_v4, 2 takes (677 credits each); take 1 used. `assets/audio/vo_words.json` has the word timings.

## Open points for Shubham
- Dealer address / phone: only "RATLAM" is on the end card (directories list Central Bajaj at Hotel Central, Do Batti / New Road, Ratlam — not verified). Add the exact address + number if wanted.
- Bike colour: Bajaj's official SS render is the blue/orange one; if the showroom stock is another colour, swap `assets/bike/cut_ss_official.png`.
- No Central Bajaj logo in the repo; the signboard is text. Drop a PNG in `assets/` and it can replace the text.
- Specs on screen are from the script + bajajauto.com (164.9 cc, 18.5 PS @ 9500, Road/Rain/Sport/Off-Road, Crawl Tech, 5" TFT with Google Maps on SS). Traction control is listed for the SS variant.
