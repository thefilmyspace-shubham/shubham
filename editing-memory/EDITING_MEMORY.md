# TFS Editing Memory

Living memory for The Filmy Space editing decisions. Update it after every reference studied, every review and every piece of feedback.
Rules: evidence only (no invented trends or performance numbers); one client's preference is never applied to every client; a pattern becomes a TFS standard only after a successful TFS test.

Status labels: LOW USE · HEALTHY · RISING · HIGH USE · OVERUSED · FATIGUED · CLIENT-SPECIFIC SIGNATURE · TESTING
Trend pipeline: DISCOVERED → VERIFIED → RECOMMENDED → APPROVED FOR TEST → TESTING → SUCCESSFUL / FAILED → REPEATABLE / REJECTED

---

## 1. Shubham Taste Memory

Everything below comes from Shubham's own messages in the TFS promo / brand-reel sessions (Oct 2026).

**Always / approved**
- Shubham approves the **script, storyboard or VO before any production starts**.
- Export **4K 60 fps**.
- **The TFS logo must never be changed** (use the original file only).
- Agency promo ending: **no outro, just the logo**.
- Royalty-free music + **sound effects are expected**. ElevenLabs is used for VO/SFX.
- **Client logos and client reels may be used** in TFS promos (brand reel, Oct 2026). **Update 2026-10-17:** for the motion-graphic film he said *"kisi bhi client ko mention mat karo"* and to write only **"20+ brands"**. Default to no client names unless he asks for them.
- "Clean and minimal" when the reference is clean and minimal: follow the reference's format, font feel, animation and timing closely.
- English only when asked (Foretell-style reel).
- Claim allowed: **20+ brands**.

**Never / rejected**
- **No price on screen** in TFS promos.
- No "local legacy" positioning.
- **Never repeat the same clip or moment** inside one edit ("ek hi chiz repeat mai mat use kro"). Pull from many different client reels (Funhoods was missed once and called out).
- A generic animation style that doesn't match the reference ("refrence jese animation nhi hai").
- A montage tacked on at the end ("outro edit") was removed from the vertical reel.
- **Dull client clips** in a promo ("bahut dull clips aa gayi thi", Oct 2026). When Shubham asks for a motion-graphic video, make it pure motion graphics with no feed footage, unless he supplies hero clips.
- **Spending credits on his behalf.** He asked for "koi bhi token kharch nahi hona chahiye". Use only free tools: the code renderer, Mixkit music and synth SFX.
  - Magnific Kling 2.5 costs **325 credits per 5 s** through the API connector here. Unlimited mode only applies inside the Magnific app.
  - Ask him to generate B-roll there himself if needed.

- **Jalsara teaser (2026-10-21):**
  - **Rejected:** beat-pulse zooms and shake (he called it "video jitter kar rhi hai"), text over faces, and punchy pop-scale caption animation.
  - **Asked for:**
    - the vertical canvas with the footage in a **rounded 3:4 window** with side margins
    - text above or below the window, or over a shadow
    - an elegant, dreamy text feel
    - "Daydream" (Günter Kallmann Choir) as the music, to be added via Instagram's library, not ripped
    - motion graphics around the footage are welcome

- **Jalsara 2.0 relaunch reel (2026-12-03):** Shubham supplied the script and the takes, and asked for *"thoda sa fast pace"*. With no B-roll available, he asked for animated text instead (*"B-roll mein kuch hai nahi to animated text le lena"*). The build:
  - full-screen kinetic text cards in place of B-roll
  - jump-cut punch-ins, with every pause cut
  - FLIP captions
  - no shake or beat-pulse zooms

  **Feedback on v1:**
  - he wanted music that goes with the video (the generic bed didn't fit)
  - some clips felt unstable: the hand-held montage at 2x and moving-camera backgrounds
  - he wants 4K 60 fps

  **v2:**
  - funk track, with its downbeat cut on the first present-day cut
  - the montage stabilised shot by shot
  - only static footage behind text cards
  - denoised low-res clips

  **Lessons:**
  - Check every background clip for camera moves (`vidstabdetect`) before using it.
  - Never speed up hand-held footage without stabilising it first.
  - **v2 → v3:** "music nhi hai, music add kro jo fast paced feel de". At −11 dB under the voice, the bed is inaudible on a phone.
    - For fast-paced reels, Shubham wants the music clearly present: about −5 dB under the voice, with an EDM/house energy track (120–130 BPM) and a drop on the first cut.
    - Measure the music-to-voice level before delivering.
  - **v3 → v4:** "why frame mai nhi ara chota kro". The WHY? card was 1300 px wide on a 1080 canvas.
    - Fixes: every headline is now kept under about 820 px, slam entrances start at ≤1.3x (was 1.7x), and track-in text starts at a narrower tracking.
    - **Rule:** measure every big word against the safe width (60–960 px) at its largest point in the animation, not just at rest.
  - **v5:** Shubham supplied the HQ originals on Drive, so all the blurry face shots were replaced. Lesson: ask for the original files (Drive) up front whenever a Google Photos album serves 320p copies.

**Open signals (investigate, don't just store the word)**
- Brand reel v1: "video is not engaging, edit wesa nhi hai". The underlying causes found were reused clips, small text layouts, timing off the music, and flat 2D graphics with no depth.
- Brand reel v2: "not getting the feel". Causes found: text arriving late versus the VO, layouts too small, no texture/depth, no 3D assets. These were fixed in v3, which is **awaiting feedback**.

---

## 2. Pattern Library

| Pattern | Purpose | Fits | CapCut | Status | Evidence |
|---|---|---|---|---|---|
| Big centred kinetic hero word (directional motion-blur entrance) | Rhythm + emphasis | Promos, explainers | PARTIAL | **HIGH USE** (TFS own promos) | Used in the TFS horizontal promo, the Foretell-style vertical reel and brand reel v1–v3. Vary it next time (see section 3). |
| Text behind subject (person cut-out over the text) | Depth; ties the word to the speaker | Talking head, founder reels, product hero | YES (Remove BG on a duplicate top track) | DISCOVERED | Brand Buddies ref (2026-10-17) |
| Hero word + tiny connector words (editorial sentence layout) | Captions that read like design | Talking head, agency/brand promos | YES | DISCOVERED | Brand Buddies ref |
| Letter-by-letter type-in for small words | Micro-motion between hero words | Any talking head | YES | DISCOVERED | Brand Buddies ref |
| Grey/blur exit instead of a hard cut | Smooth sentence handover | Talking head | PARTIAL | DISCOVERED | Brand Buddies ref |
| Location hop per script beat (same outfit) | Visual reset without B-roll | Founder / presenter reels | Shoot planning | DISCOVERED | Brand Buddies ref: 8 setups in 58 s |
| Metaphor graphic (headcount pile-up, lines → node, tile grid, progress bar, cash staircase, product selector) | Explains an idea faster than stock B-roll | Agency, service, education and brand-story content | PARTIAL | **VERIFIED** (2 creators) | Brand Buddies ref; Asma × Changan ref |
| B&W person cut-out / caricature sticker with one colour accent | Handmade premium feel; puts a person inside the graphic | Brand reels, explainers, creator stories | PARTIAL | **VERIFIED** (3 creators) · TESTING in TFS | Hyper Visuals ref → TFS brand reel v3; Brand Buddies (armchair man); Asma (big-head self + husband stickers) |
| 3D emoji / 3D objects as accents | Depth, playfulness | Brand reels, explainers | YES (PNG/loop overlays) | TESTING | TFS brand reel v3 (Fluent 3D emoji, 3D globe) |
| Real client work as proof cards on the matching line | Proof beats claims | Agency promos | YES | DISCOVERED | Brand Buddies ref; TFS brand reel v3 uses client reels |
| Music drop-out as punctuation (CTA, intro, chapter changes, before a reveal) | Makes key lines land; the viewer hears the structure | Any VO / talking-head reel | YES (volume keyframes) | **VERIFIED** (2 creators) | Brand Buddies (CTA 53.5–56 s); Asma (6 drop-outs at chapter changes) |
| UI / cursor interaction graphics (WhatsApp pill → chat, game-style product selector) | Shows an action or a choice | Agency, services, D2C, multi-product brands | PARTIAL | RISING (2 creators) | Brand Buddies CTA; Asma car selector + ecosystem signpost |
| Sparse SFX (≈8 hits per minute, on cuts and reveals only) | Sound restraint, premium feel | Talking head promos | YES | DISCOVERED | Brand Buddies ref |
| Whip / zoom transitions synced to music hits | Energy | Music-led brand reels | YES | RISING | TFS brand reel v2–v3 |
| Concept-as-format ("brand promo as a movie trailer": green rating card, film-leader countdown, credits, NOW SHOWING) | An own concept instead of a template; every scene is one metaphor | Agency self-promo, launches | PARTIAL | TESTING | TFS motion-graphic film 2026-10-17 |
| Letterbox → full 9:16 reveal ("cinema becomes your feed") | The frame change is the punchline | Promos, launches | YES (keyframed black bars) | TESTING | TFS film 2026-10-17 |
| Match transition via shape (camera iris closes on one scene, opens the next) | Seamless, purposeful transition | Any MG piece | PARTIAL (mask keyframes) | TESTING | TFS film 2026-10-17 |
| Split-flap board text change | Satisfying mechanical reveal + built-in SFX | Announcements, launches, offers | NO (AE / code) | TESTING | TFS film 2026-10-17 |
| Film strip that stops on the logo blocks | Logo reveal tied to the concept; the logo itself is unchanged | TFS brand assets | NO (AE / code) | TESTING | TFS film 2026-10-17 |
| Personal-stake hook (the brand story told as the creator's or founder's own story) | Trust before facts; a sponsored video feels genuine | Collabs, founder reels, brand journeys | n/a (script) | DISCOVERED | Asma ref ("4 years ago I bought my first car — a Changan") |
| Hook first, self-intro second (with silence under the intro) | The curiosity gap is set before "Hi, I'm…" | Creator / host-led series | YES | DISCOVERED | Asma ref (intro at 18 s) |
| B&W meme inserts + B&W self-asides | Humour stays on-brand; B&W = "aside mode" | Creator-led stories, explainers | YES (desaturate) | DISCOVERED | Asma ref. Avoid copyrighted film clips in client work |
| Document "receipts" (screenshot blur-in + highlighted line) | Credibility; feels researched | Explainers, brand facts, launches | YES | DISCOVERED | Asma ref |
| Animated-text cards as B-roll (full-screen kinetic card per noun/claim, VO continues underneath: red carpet, invites, calendar filling with BOOKED, checklist) | Fast pace when there's no B-roll; every claim is visualised | Talking-head announcements, launches | PARTIAL (CapCut text + shapes; the calendar and checklist work better from templates) | TESTING | Jalsara 2.0 reel 2026-12-03 |
| Stamp slam on the turn line ("WE CAN'T DO IT.", "SOLD OUT") | Punctuates the twist in a story | Announcements, offers | YES | TESTING | Jalsara 2.0 reel 2026-12-03 |
| Reusable graphic components + callbacks (product tag card, road "stage", selector reused at the end) | Continuity and a premium system feel; the story closes | Multi-product brands, series | YES (templates) | DISCOVERED | Asma ref |
| Single talking-head setup carried by about 55% cutaways + punch-ins + rack-focus returns | Retention without changing location | Studio / home-setup creators | YES | DISCOVERED | Asma ref (contrast: Brand Buddies changes location instead) |
| Minimal top captions (2–3 words, thin); big type only inside graphics | A clean frame lets the graphics carry emphasis | Story-led, longer reels | YES | DISCOVERED | Asma ref (watch the top safe zone) |
| Open-loop ending ("deserves its own video") instead of a CTA | Drives follows; builds a series | Series content, collabs | n/a (script) | DISCOVERED | Asma ref |

---

## 3. Repetition Watch (TFS)

- **Big centred motion-blur word entrance:** used across all TFS self-promo edits this month (horizontal promo, vertical reel, brand reel v1–v3).
  - Status: **HIGH USE**. It isn't fatigued yet, because there's no negative feedback specific to it.
  - Next TFS promo: test the editorial hero-word + connector layout with text behind subject instead.
- **TFS motion-graphic film (2026-10-17)** deliberately avoided the big centred motion-blur word. Each scene got a different entrance: tracking-in, mask rise, typewriter, focus pull, split-flap, credit-roll stagger and film-strip stop. Watch Shubham's reaction to this variety.
- **Same footage moment reused within one edit:** **REJECTED** by Shubham (brand reel v1). Always log clip + timestamp per shot and check for duplicates before rendering.

---

## 4. Client Editing Preferences

No client-specific editing feedback recorded yet. Add per client: pace, energy, text style, transitions, music, disliked patterns, winning formats.

---

## 5. Reference Log

| Date | Reference | Type | Key learning | File |
|---|---|---|---|---|
| 2026-10 | MILE Studios showreel / Sugar & Tea Skyworth SDE (YouTube) | Event films | Event breakdown (first session) | — |
| 2026-10 | Magnets Media | Editing style study | Guide written in chat | — |
| 2026-10 | Foretell-style reel (IG DRxMlniDbzR) | Clean minimal text reel | Shubham wants reference format, font feel and timing kept closely | — |
| 2026-10 | Hyper Visuals reel (IG DZxV_EEqKAj) | Brand reel, paper/cut-out explainer | Text must lead the VO; big layouts; depth via texture, shadow and 3D | — |
| 2026-10-17 | Brand Buddies Studio (IG DejZPQ1zkxE) | Presenter + kinetic type + motion graphics | Keep the shot long, change the layer; text behind subject; one outfit with many locations | [breakdown](references/2026-10-17_brandbuddies_DejZPQ1zkxE.md) |
| 2026-10-17 | Asma × Changan Pakistan (IG Deje_IEhM8c) | Creator-led brand story / collab, 130 s | Brand story as a personal story; chapters marked by music drops; one reusable graphic system + callbacks; B&W memes and receipts; open-loop ending | [breakdown](references/2026-10-17_asma_changan_Deje_IEhM8c.md) |

---

## 6. Next Experiments

1. **TFS "why TFS" presenter reel.** Shubham or a team face on camera in one outfit across 6–8 locations, editorial hero-word typography with text behind subject, a headcount pile-up graphic for the in-house problem, and real client reels as proof. Hook without price. Needs a shoot. CapCut handles about 80%; graphics in our code pipeline or After Effects.
2. **Client founder reel** (whichever client is happy on camera). Same system, one beat per location, music drop under the CTA.
3. **"Local brand stories" series on the TFS page** (Asma format). A TFS host tells one client's journey per episode:
   - a personal-stake hook
   - 3 chapters marked by music drops
   - a reusable product tag card + sticker system
   - receipts from the client's own footage
   - an open-loop "part 2" ending

   45–75 s per episode. Mostly CapCut with templates; the stickers come from our cut-out pipeline.
4. **A/B the caption system** on one client: the current big centred word vs. editorial hero + connectors. Compare 3-second hold and average watch time when Insights are available.
