# TFS Pro

The Filmy Space ka apna video editor. Version 0.1 = **Option A (Classic Pro) Edit workspace**.

- **Desktop app:** Tauri 2 + Rust, Windows first.
- **UI:** React + TypeScript.
- **Render aur export:** FFmpeg.

## Is version mein kya chalta hai

| Area | Kya kaam karta hai |
|---|---|
| Media | Import (button, Ctrl+I, Explorer se drag-drop). Kai files ek saath ya **poora folder**: panel mein folder hi banta hai, andar ke folders bhi (CapCut jaisa). Double-click = folder kholo, upar path se wapas. + Folder, ✎ naam badlo, cards ko folder ya path pe drag karo = move. Click / Ctrl / Shift se select, Delete se hatao (timeline pe ho to pehle poochta hai, Ctrl+Z se wapas). Video, photo aur audio. Thumbnail, duration aur size apne aap aate hain. Phone ki portrait video ka rotation sahi padha jaata hai. |
| Proxy | DJI / iPhone HEVC, 10-bit (D-Log), ProRes aur 4K video ki 720p preview copy background mein banti hai (GPU decode + encode, warna CPU). DJI ki .LRF file mile to wahi use hoti hai (1-2 sec). Timeline wali clips pehle. Card pe % dikhta hai. Export hamesha original file se. Copy cache mein rehti hai, dobara nahi banti. |
| Transitions | Dissolve, Black fade, Slide (left / right / up), Push (left / right), Zoom in / out. Cut pe beech mein (aadha pehle, aadha baad). Clip ke paas extra frames na hon to frame ruk jaata hai. Timeline pe ⋈ dabao = length aur type. "Har cut pe" button. Preview aur export dono mein. |
| Timeline visuals | Video clips pe filmstrip (frames), audio pe waveform (dB scale). Sirf timeline wali media ke liye bante hain, cache mein rehte hain. |
| Relink | File move / rename / drive nikal di: card aur clip pe laal "Offline". Relink dabao, nayi file chuno: usi folder mein baaki offline files bhi apne aap jud jaati hain. Export se pehle warning. |
| Keyframes | Scale, Position, Rotation, Opacity aur Volume pe ◆ keyframe (CapCut jaisa). Preview aur export dono mein animate. Timeline clip pe peele ◆ nishaan, click = wahan jao. |
| Properties | Har slider ke saath number box (CapCut jaisa): Scale %, Position px, Rotation °, Opacity %, Speed ×, Volume dB, Text size px. Enter = apply, Esc = cancel, ↑/↓ = step (Shift = ×10). |
| Timeline (CapCut jaisa) | Icon toolbar: Select / Blade, Undo, Redo, Split, Delete left, Delete right, Delete, Freeze, Mirror, Rotate, Marker, Beats. Right side: **Magnet** (main track gap-free), **Snapping** (edges, playhead, markers, beats), **Linkage** (video + audio saath), **Preview axis** (mouse timeline pe ghumao = preview wahi frame dikhata hai), Zoom − / slider / + / fit. Har button pe tooltip mein uska shortcut. |
| Timeline mouse | **Right-click** clip pe: Copy, Cut, Paste, Delete, Split, Freeze, Mirror, Rotate, Clip off/on, Audio alag karo, Link / Unlink, Copy / Paste attributes, Auto Beats, Auto ducking. Khaali jagah right-click: Paste, Marker, Sab select, Fit. Khaali jagah se **kheencho = box select** (Shift ke saath = selection mein jodo), sirf click = playhead wahan. Alt+click = linked jodi mein se sirf ek. Scroll = upar/neeche, Ctrl+scroll = zoom (mouse wali jagah pe), Shift ya Alt+scroll = left/right. |
| Clip tools | **Freeze** (playhead wala frame 3 sec, baaki clip aage khisakti hai), **Mirror**, **Rotate 90°**, **Clip off** (V: na dikhe na sune, export mein bhi nahi). Video clip ke neeche uski awaaz ka waveform. Tracks: Text, Overlay, Main, Audio; zaroorat pe naye track apne aap. Lock, hide, mute. |
| Auto Captions (Phase 2) | Text tab ya timeline ka CC button. Whisper AI **isi computer pe** sunta hai (awaaz bahar nahi jaati, koi charge nahi; pehli baar model download: Best 548 MB ya Tez 181 MB). Bhasha: **Hinglish (Roman: "kya baat hai")**, Hindi (देवनागरी), English, ya khud pehchane. Ek baar mein 1-5 shabd, 5 styles (white / peela outline, kaala box, TFS laal box, simple subtitle), CAPITAL, comma hatao, sirf selected clips. Upar "Captions" track pe har caption alag text clip. List mein seedha likh ke galti theek karo, time pe click = wahan jao. Ek caption ka style badlo → "Ye style saare captions pe". SRT file (YouTube / client). Dobara banao = purane badal jaate hain. Sirf timeline wala hissa suna jaata hai (10 min ki file ka 5 sec use hua to 5 sec hi). |
| HDR footage | DJI / iPhone ki HLG (aur PQ) video ab preview aur export dono mein sahi rang mein (pehle grey / dull dikhti thi). Purane projects ki HDR video ka proxy apne aap dobara banta hai. Proxy ab zyada sharp (lanczos, behtar quality). D-Log M jaan-boojh ke flat hota hai: uske liye LUT Color page ke saath aayega. |
| Auto Beats (Phase 2) | Music clip pe Beats dabao: app khud gaane ki beat dhundhta hai (sab computer pe, internet nahi). Clip pe peele dot, BPM dikhta hai, aur Snapping on ho to clips / kinare beat pe chipakte hain. Dobara dabao = hatao. Desktop app mein. |
| Auto ducking (Phase 2) | Music select karo → Properties › Audio › Ducking lagao (−6 se −24 dB). Jahan V.O. ya video ki awaaz hai wahan music apne aap dheema, 0.25 sec mein neeche aur 0.5 sec mein wapas. Volume keyframes bante hain: timeline pe ◆ dikhte hain, haath se badal sakte ho, Hatao se wapas. |
| Animation (Phase 2) | Clip ya text select karo → Properties › Animation. **In** (Fade, Pop, Zoom in, Stamp, Slide up/down/left/right, Drop, Spin), **Out** (Fade, Pop, Zoom out, Slide, Spin), **Loop** (Pulse, Wobble, Float, Shake, Blink) + duration. Sab Ease Out / overshoot ke saath (linear nahi). Preview aur export same. Clip trim karo to Out aakhir mein hi rehta hai; chhoti clip mein In aur Out time baant lete hain. Click karte hi chal ke dikhata hai. Auto Captions mein "Har caption ka animation" (default Pop, 0.2 sec). Keyframes mein bhi easing. |
| Fonts (Phase 2) | App ke saath 5 free fonts (OFL): **Baloo 2** (Desi Bold, Hindi + English, Hinglish ka default), **Poppins** (Hindi + English), Montserrat ExtraBold, Anton, Bebas Neue. Har computer pe preview aur export same. Hindi text kisi bhi English font mein ho to Hindi wale shabd Baloo 2 mein (dabba nahi). Captions ka naya default style: Desi Bold. |
| Color (Phase 2) | Upar **Color** dabao (ya clip ka Color tab). 8 looks (Punchy, Warm reel, Cool clean, Soft film, Moody, Food pop, B&W), sliders: Exposure, Temperature, Tint, Contrast, Highlights, Shadows, Saturation, Vibrance. **.cube LUT** add karo (DJI D-Log M → Rec.709 etc.), "LUT kitna" %, LUT list yaad rehti hai. Exposure + white balance LUT se pehle (camera jaisa). Before / After, Reset, Same file wale clips pe, Saare clips pe. Sab ek LUT mein bake hota hai: preview (GPU) aur export (FFmpeg lut3d) bilkul same rang. |
| Color page (DaVinci jaisa) | Header › **Color**: poora grading workspace. Left: **Nodes** (01 Primary + jitne chaho, upar se neeche lagte hain, on/off, rename, order). Beech: preview with **After / Before-After split / Before**. Right: **Color Match**. Neeche clip strip (graded clip pe laal dot). Tools: **Wheels** (Lift / Gamma / Gain / Offset: dot = rang, slider = roshni, Shift = bareek, double click = reset), **Curves** (Y, R, G, B + Hue vs Sat, Hue vs Hue, Luma vs Sat), **HSL Qualifier** (Picker se preview pe rang chuno ya Skin / Sky / Hariyali / Orange, sirf wahi rang ka Hue / Saturation / Exposure badlo, Highlight = chuna hua rang mein baaki grey, Invert, soft edge), **Primaries · LUT** (purane sliders, looks, .cube LUT). **Scopes**: Waveform, RGB Parade, Vectorscope (skin tone line ke saath), Histogram. **Color Match**: reference picture ya doosri clip → Strength, Skin tone protection, Auto exposure / WB first → "Match this clip" ya "Match all clips". **Save as LUT (.cube)**: poora grade ek LUT file mein. Sab kuch clip ke ek LUT mein bake hota hai (qualifier / hue curves pe 49³), isliye preview aur export same (test se check). |
| Speed curve (Phase 2) | Clip › Speed › Curve: Montage, Hero, Bullet, Jump cut, Flash in, Flash out, Speed ramp. Graph pe dot upar = tez, neeche = slow (0.1× se 10×), double click = naya dot, right click = hatao. Clip ki lambai same rehti hai. Awaaz bhi curve ke saath chalti hai (export mein tukdon mein). Linked audio pe bhi same curve. **Smooth slow-mo**: Frame blend (tez) ya Optical flow (sabse smooth, export dheema) – sirf export mein. |
| Mask (Phase 2) | Clip › Mask: Line, Mirror (patti), Circle, Rectangle (round corners), Heart, Star. Position, size, rotation, Feather (soft edge), Invert. Mask clip ke saath chalta hai (scale / position / rotation / keyframes / mirror). Preview aur export same shape. AI object mask (sirf insaan kaatna) abhi nahi. |
| Tracking (Phase 2) | Video clip › Track: frame pe box banao (chehra, logo, product) → **Track karo**: har frame pe box dhundha jaata hai (aage aur peeche dono taraf), raasta peeli line se dikhta hai. **Follow karao**: text / sticker / overlay track ke saath chalta hai (x / y keyframes, export mein bhi). **Stabilize**: clip track ke ulta chalti hai, tracked cheez tiki rehti hai (zoom se kinare chhupte hain). Point tracking hai: cheez ka size / rotation follow nahi hota, chhup jaaye to track wahin rukta hai aur batata hai. |
| Settings | Header › **Settings**: **General** (bhasha), **Integrations** (har service on/off + API key: Pexels, Pixabay, Freepik, ElevenLabs, AudD, ComfyUI; keys sirf is computer pe, project file mein nahi), **Credits & limits** (ElevenLabs characters, Freepik downloads + AI images, AudD searches: mahine ki limit, 80% pe warning, 100% pe us mahine ke liye ruk jaata hai; ginti is computer pe, asli bill service ke dashboard pe). Paid kaam se pehle hamesha poochta hai. Team / approvals, Drive proxies, learning data: abhi nahi (server chahiye). |
| Language | Header aur Home pe **Hinglish / English**. Poori app (buttons, hints, toasts, confirm) English mein; aapka apna content (clip naam, captions, preview) nahi badalta. Setting is computer pe yaad rehti hai. |
| B-roll (Phase 3) | **TFS library**: apna B-roll folder chuno, naam / folder se dhundo (Food/Chai/pour.mp4 → "chai"). **Pexels, Pixabay** (free), **Freepik** (paid, har download pe credits). Video / photo, vertical / horizontal (project ke hisaab se). Hover = preview. Click = download (Downloads/TFS Pro/…) aur Overlay track pe playhead pe. Frame jitni quality ki file (4K tabhi jab chahiye). |
| Voice / SFX / Music (Phase 3) | **Voice** tab: ElevenLabs voice-over (Hindi / Hinglish / English, apni clone awaaz bhi), stability, speed; selected text se bhi. **Audio** tab: SFX (prompt se, 0.5-22 s), AI Music (ElevenLabs Music, paid plan), sab Audio track pe. Local free voice abhi nahi. |
| Song Finder (Phase 3) | Audio tab › Song Finder: clip select karo → 15 sec AudD ko → gaana, artist, label (copyright kiska), Spotify / Apple link. Gungunana se nahi. |
| TFS transitions (Phase 3) | Transitions tab mein **TFS presets**: Whip left / right, Zoom through, Spin, Shake cut (+ Slide down). Preview aur export same. |
| Auto Edit v1 (Phase 3) | Shots + gaana chuno → **beat montage**: har 1 / 2 / 4 / 8 beat pe cut, 15 / 30 / 60 s ya poora gaana, gaana kahan se shuru, transition (TFS presets bhi), shuffle, frame bharo. Clip dobara aaye to aage ka hissa. Undo se wapas. Reference reel jaisa edit aur "edit ideas" abhi nahi. |
| Generate (Phase 4) | **Local ComfyUI (free, aapke GPU pe)**: ComfyUI chalu karo → checkpoint chuno → prompt → image Overlay track pe. Apna workflow bhi (ComfyUI › Export (API) wali JSON): prompt, seed aur project ka size (9:16 → 768×1344) apne aap bharte hain; video workflow (VideoCombine / SaveVideo) bhi. Roko button. **Magnific / Freepik AI** (Freepik key, credits): Mystic text → image (1K / 2K / 4K), Magnific upscale 2× / 4× (photo se). Har paid kaam se pehle poochta hai. Higgsfield aur Canva abhi nahi. |
| Spelling (Phase 2) | Text / caption mein galat English shabd pe peela box: ek click mein sahi shabd, ya "+ Dictionary". Hinglish (kya, doston, bhujia…), Hindi (देवनागरी), @handle, #tag, link, number galat nahi maane jaate. Client ke brand / product naam Client Kit dictionary mein. Captions list mein galat wale pe laal line. Export se pehle poore project ka spelling check (click = us text pe jao). Sab computer pe, internet nahi. |
| Edit | Blade tool (C), Split (Ctrl+B / Ctrl+K), Delete (ripple Magnet ke saath), Q/W (playhead ke left/right ka hissa hatao), trim (clip ke edges kheencho), move, track badalna, copy/paste, Separate audio, markers (M), Undo/Redo (200 steps). |
| Preview | Playback (video + audio sync). Aspect 9:16 / 16:9 / 1:1 / 4:5. Portrait project pe preview right mein bada (CapCut jaisa). Layout Auto / Vertical / Classic, aur saare panels resize ho sakte hain. Reels safe zone, preview axis. Clip ko preview mein drag karke move kar sakte ho. |
| Properties | Scale, position, rotation, opacity, speed (0.1× – 10×), volume. Text: content, size, colour, bold, background box, font. |
| Text | 4 presets (Title, Subtitle, Caption box, Highlight). |
| Home screen | App khulte hi Home: har client ka folder (logo / color), andar sub-folders (jaise "Dec 2026", "Reels"). Naya project: Reel / YouTube / Post / Feed. Project cards pe thumbnail, duration, kab edit hua. Search (project ya client naam). Card ko client ya folder pe drag karo = move. ⋯ menu: kholo, naam badlo, copy, move, delete. Delete kiya project 30 din "Recently deleted" mein rehta hai. Editor mein Home button aur client ka naam. |
| Client Kit | Har client ki settings: naam, logo, color, naye project ka size aur fps, footage folder (Import wahin khulta hai), notes. **Brand:** fonts (Text tab mein ★ upar), brand colours (text colour mein ek click), LUT (Color page pe "Client LUT"), dictionary (spell check), saved text looks (Text tab › Client styles › + Save look, animation ke saath). **Export:** default quality + resolution. **Telegram:** group / channel id; bot token sirf is computer pe save; export ke baad "Telegram pe bhejo" (50 MB tak, bot ki limit). |
| Auto Edit notes | Har project ka editing style (shot length, transitions, text, kaunse tools kitni baar, kitni der edit hua) client ke saath record hota hai, sirf is computer pe. Auto Edit wale phase mein kaam aayega. |
| Save | Auto-save (har change ke 1.5 sec baad) Home library mein. Save as file = `.tfsproj` kahin bhi (share / backup), Open se bahar ki file library mein aa jaati hai. Purane auto-save projects pehli baar Home pe apne aap aa jaate hain. Media copy nahi hota: sirf path save hota hai. |
| Export | Simple (CapCut jaisa), Advanced (codec, CRF, audio), Zero Loss (ProRes 4444 XQ / FFV1 lossless). 720p se 8K. NVIDIA GPU (NVENC) apne aap detect hota hai. -14 LUFS loudness. Progress bar aur Cancel. |
| Pre-export check | Pending markers, default text, missing media, safe zone ke bahar text, hidden tracks. Sirf warning deta hai, "Ignore & Export" se export phir bhi hota hai. |

Abhi nahi: 3D / 2.5D camera, AI object mask, reference se edit / effects, font finder, local free voice, co-editing, Android, team logins / approvals, Drive proxies. Higgsfield / Canva generate bhi abhi nahi. Color page mein window / power window (shape se ek hissa grade karna) aur parallel nodes abhi nahi.

## Shortcuts (TFS default: CapCut + C blade)

| Key | Kaam | Key | Kaam |
|---|---|---|---|
| Space | Play / Pause | C / B | Blade tool: clip pe click = wahan cut (Shift+click = saare tracks) |
| A / V | Select tool | Ctrl+B / Ctrl+K | Playhead pe cut |
| Delete | Delete | Q / W | Left / right hissa delete |
| ↑ / ↓ | Pichhla / agla cut | Shift+Z | Poori timeline fit |
| M | Marker | N | Snapping on/off |
| Ctrl+Z / Ctrl+Shift+Z | Undo / Redo | Ctrl+S | Save |
| Ctrl+E | Export | Ctrl+I | Import |
| ← / → | 1 frame | Shift+← / → | 1 second |
| Ctrl+= / Ctrl+- | Zoom | T | Text add |
| Ctrl+C / Ctrl+X / Ctrl+V | Copy / Cut / Paste | Ctrl+A / Esc | Sab select / deselect (Esc blade se bhi bahar) |
| Ctrl+Shift+S | Audio alag karo | Ctrl+/ | Shortcuts screen |
| P | Magnet on/off | S | Preview axis (skimming) on/off |
| Shift+V | Clip off / on | Shift+F | Freeze frame |
| [ / ] | Playhead ke left / right ki saari clips select | Alt+X | Deselect |
| Shift+M / Alt+Shift+M | Agla / pichhla marker | Ctrl+Shift+B | Saare tracks pe cut |
| Shift+` | Linkage on/off | | |

Header mein **Shortcuts** button: preset chuno (TFS, CapCut, Premiere Pro, DaVinci Resolve), kisi bhi kaam pe + dabake naya key lagao, × se hatao, ↺ se preset wala wapas. Badlaav is computer pe save rehte hain. Keys physical button se padhi jaati hain, isliye Caps Lock ya Hindi keyboard on hone par bhi chalti hain. Slider ya dropdown chhoone ke baad bhi shortcuts chalte hain; sirf text likhne wale box mein band rehte hain.

## Windows installer kaise milega

**Option 1: GitHub se (koi setup nahi chahiye)**
1. Repo ke **Actions** tab mein **"TFS Pro Windows build"** kholo.
2. Har push pe ye apne aap chalta hai, ya "Run workflow" dabao.
3. Run complete hone ke baad **Artifacts** section se `TFS-Pro-Windows` download karo. Zip ke andar ek hi `TFS Pro_x.y.z_x64-setup.exe` installer hai, aur FFmpeg pehle se bundled hai.

**Option 2: Apne laptop pe build**
1. Ye install karo: [Node.js 22](https://nodejs.org), [Rust](https://rustup.rs), aur Visual Studio Build Tools ("Desktop development with C++").
2. FFmpeg ka Windows build (gyan.dev "release full") download karo. `ffmpeg.exe` aur `ffprobe.exe` ko `src-tauri/bin/` mein rakho.
3. In commands se build karo:
   ```
   cd tfs-pro
   npm install
   npx tauri dev      # app chalao (development)
   npx tauri build    # installer banao: src-tauri/target/release/bundle/
   ```

FFmpeg in jagahon pe dhoondha jaata hai, isi order mein:
1. `TFS_FFMPEG` environment variable wala folder
2. App ke andar `bin/`
3. `.exe` ke saath wala folder
4. PATH

## Browser preview

`npm run dev` chala ke http://localhost:1420 kholo. Poora editor browser mein bhi chalta hai, bas teen fark hain:
- **Export:** sirf desktop app mein hota hai.
- **Auto-save:** browser ke storage mein hota hai.
- **Videos:** jo format browser chala sake, wahi chalte hain.

## Tests

```
npm test             # timeline + export (FFmpeg installed ho to asli video render karke check)
cd src-tauri && cargo test
```

## Code ka naksha

```
src/model/types.ts      project, track, clip, media ka data model
src/model/timeline.ts   magnet, snapping, split, trim, move, linkage (pure functions, tested)
src/model/export.ts     project -> FFmpeg filter graph (tested with a real render)
src/model/ducking.ts    Auto ducking: awaaz kahan hai -> music ke volume keyframes
src/model/captions.ts   Auto Captions: shabd -> timeline time -> chhote captions, SRT
src/model/hinglish.ts   Devanagari -> Roman Hinglish (rules + common words)
src/store.ts            state + undo/redo
src/actions.ts          commands (buttons aur shortcuts dono yahi use karte hain)
src/home.ts             Home screen: clients, folders, projects, Auto Edit notes
src/model/library.ts    library data (clients, sub-folders, Client Kit, trash)
src/components/         Header, LeftPanel, Preview, Properties, Timeline, ExportDialog
src/lib/platform.ts     desktop (Tauri) vs browser ka fark
src-tauri/src/ffmpeg.rs probe, GPU encoder detection, export with progress/cancel
src-tauri/src/files.rs  save/open, auto-save (atomic write)
src-tauri/src/beats.rs  Auto Beats: onset (FFT) -> tempo -> beat tracking, tested on click tracks
src-tauri/src/captions.rs  Auto Captions: Whisper (whisper.cpp), model download, word timings
```

## Agla kaam

Phase 1 poora. Phase 2: Auto Beats, Auto ducking aur Auto Captions ho gaye. Agla: spelling checker (captions + text, client ka brand dictionary), Client Kit (fonts, LUT, Telegram, default export), caption animations (word highlight), speed curve + smooth slow-mo, mask / tracking / 2.5D, Color page (LUT, D-Log M), text animation presets.
