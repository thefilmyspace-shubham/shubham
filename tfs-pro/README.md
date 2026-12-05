# TFS Pro

The Filmy Space ka apna video editor. Version 0.1 = **Option A (Classic Pro) Edit workspace**.

- **Desktop app:** Tauri 2 + Rust, Windows first.
- **UI:** React + TypeScript.
- **Render aur export:** FFmpeg.

## Is version mein kya chalta hai

| Area | Kya kaam karta hai |
|---|---|
| Media | Import (button, Ctrl+I, Explorer se drag-drop). Kai files ek saath ya **poora folder** (andar ke folders bhi). Video, photo aur audio. Thumbnail, duration aur size apne aap aate hain. Phone ki portrait video ka rotation sahi padha jaata hai. |
| Proxy | DJI / iPhone HEVC, 10-bit (D-Log), ProRes aur 4K video ki 720p preview copy background mein banti hai (GPU decode + encode, warna CPU). DJI ki .LRF file mile to wahi use hoti hai (1-2 sec). Timeline wali clips pehle. Card pe % dikhta hai. Export hamesha original file se. Copy cache mein rehti hai, dobara nahi banti. |
| Transitions | Dissolve, Black fade, Slide (left / right / up), Push (left / right), Zoom in / out. Cut pe beech mein (aadha pehle, aadha baad). Clip ke paas extra frames na hon to frame ruk jaata hai. Timeline pe ⋈ dabao = length aur type. "Har cut pe" button. Preview aur export dono mein. |
| Timeline visuals | Video clips pe filmstrip (frames), audio pe waveform (dB scale). Sirf timeline wali media ke liye bante hain, cache mein rehte hain. |
| Relink | File move / rename / drive nikal di: card aur clip pe laal "Offline". Relink dabao, nayi file chuno: usi folder mein baaki offline files bhi apne aap jud jaati hain. Export se pehle warning. |
| Keyframes | Scale, Position, Rotation, Opacity aur Volume pe ◆ keyframe (CapCut jaisa). Preview aur export dono mein animate. Timeline clip pe peele ◆ nishaan, click = wahan jao. |
| Properties | Har slider ke saath number box (CapCut jaisa): Scale %, Position px, Rotation °, Opacity %, Speed ×, Volume dB, Text size px. Enter = apply, Esc = cancel, ↑/↓ = step (Shift = ×10). |
| Timeline | Main track **Magnet** (gap nahi rehta, clips reorder hoti hain), **Snapping** (edges, playhead, markers), **Linkage** (video + uski alag audio saath chalti hai). Tracks: Text, Overlay, Main, Audio; zaroorat pe naye track apne aap bante hain. Lock, hide, mute. Zoom (slider ya Ctrl+scroll). |
| Edit | Blade tool (C), Split (Ctrl+B / Ctrl+K), Delete (ripple Magnet ke saath), Q/W (playhead ke left/right ka hissa hatao), trim (clip ke edges kheencho), move, track badalna, copy/paste, Separate audio, markers (M), Undo/Redo (200 steps). |
| Preview | Playback (video + audio sync). Aspect 9:16 / 16:9 / 1:1 / 4:5. Portrait project pe preview right mein bada (CapCut jaisa). Layout Auto / Vertical / Classic, aur saare panels resize ho sakte hain. Reels safe zone, preview axis. Clip ko preview mein drag karke move kar sakte ho. |
| Properties | Scale, position, rotation, opacity, speed (0.1× – 10×), volume. Text: content, size, colour, bold, background box, font. |
| Text | 4 presets (Title, Subtitle, Caption box, Highlight). |
| Save | Auto-save (har change ke 1.5 sec baad), Save / Open `.tfsproj`, app khulte hi last project wapas. Media copy nahi hota: sirf path save hota hai. |
| Export | Simple (CapCut jaisa), Advanced (codec, CRF, audio), Zero Loss (ProRes 4444 XQ / FFV1 lossless). 720p se 8K. NVIDIA GPU (NVENC) apne aap detect hota hai. -14 LUFS loudness. Progress bar aur Cancel. |
| Pre-export check | Pending markers, default text, missing media, safe zone ke bahar text, hidden tracks. Sirf warning deta hai, "Ignore & Export" se export phir bhi hota hai. |

Baaki saare features (color page, tracking, 3D, AI captions, Auto Edit, Telegram, co-editing, Android) plan ke hisaab se agle phases mein aayenge. UI mein unki jagah "Phase N" badge ke saath dikhti hai.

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
src/store.ts            state + undo/redo
src/actions.ts          commands (buttons aur shortcuts dono yahi use karte hain)
src/components/         Header, LeftPanel, Preview, Properties, Timeline, ExportDialog
src/lib/platform.ts     desktop (Tauri) vs browser ka fark
src-tauri/src/ffmpeg.rs probe, GPU encoder detection, export with progress/cancel
src-tauri/src/files.rs  save/open, auto-save (atomic write)
```

## Agla kaam (Phase 1 ke baaki hisse)

- Client folders aur Home screen
