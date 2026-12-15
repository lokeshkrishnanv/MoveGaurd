# Swayline (Scrolltide): interaction reference for the MoveGuard hero

Researched 2026-12-14 by `research-swayline` for the landing-hero agent (MASTER_PROMPT Part 3).
Read together with `docs/briefs/landing-hero.md`, `docs/reference/animejs-v5.md`, `docs/reference/r3f-drei-three.md`.

Evidence labels used throughout:

- **Observed**: seen directly in the public preview video, the poster image or the page markup.
- **Measured**: computed from decoded frames of the preview (method in §13). Assumes the preview plays at real time.
- **Inferred**: a reasonable reading of what was observed, not confirmed by any source.
- **Not observable**: no public source shows it. Do not fill these gaps with guesses presented as facts.

---

## 0. Summary for the hero agent

1. Swayline is a paid "build prompt" hero template (tags: react, vite, three, physics, pendulum). **No live demo exists publicly.** The only behavioural evidence is a 35.9 s preview recording plus its poster. The prompt and source are paywalled; we did not access them and must not try.
2. **The wipe edge is the straight line from a fixed pivot through the object's hang point, extended to the viewport edges.** Above the object, the visible cord lies exactly on that edge. (Measured)
3. The pivot is off-screen: horizontally centred, about **1.06 viewport heights above the top edge**. So the line always enters through the top edge and leans like a long pendulum. (Measured)
4. Swing: **period ≈ 2.4 s** (behaves like a ≈ 1.4 m real pendulum) and **amplitude ≈ ±21–23°**, enough for the edge to sweep across the whole headline. In the preview the swing never decays. (Measured)
5. Two complete layers (statement, type colour, sometimes background) sit in identical positions. The edge shows one on each side and cuts words mid-glyph. **The 3D object is drawn once, over both layers, and is not split.** (Observed)
6. In 3 of 8 variations the background flips across the line. In the other 5 the background is shared and only the typography changes. (Measured)
7. **Hidden content changes only while fully covered.** Each return swing reveals a new "question"; nothing ever swaps in view. (Observed)
8. A variation switch is staged as a physical story lasting ≈ 1.3 s from click to fully revealed answer:
   - the old object is pulled up out of frame and its cord goes slack;
   - the statements exit through line masks;
   - copy and palette swap while one layer covers the screen;
   - the new object descends from the upper left and the new question rises in character by character;
   - the object's first swing sweeps the answer in. (Observed)
9. Not shown anywhere: mobile layout, keyboard use, reduced motion, cursor styles, actual grab/throw, the "Customise" panel. (Not observable)
10. Borrow the mechanics (§9). Copy nothing of the branding, text, objects, palettes, type or composition (§10). Where our brief differs from the reference (a damped swing, a split object, an off-centre anchor, a single accessible copy of the text), our brief wins (§11).

---

## 1. Sources and what they actually contain

| URL (fetched 2026-12-14) | What it is | What it reveals about Swayline |
|---|---|---|
| https://www.scrolltide.co/templates/swayline | Server-rendered Next.js listing page, title "Swayline · Scrolltide", `robots: noindex` | Description, category "Hero Section", "Premium" badge, tags, a note that it is "a 3D template, included with Yearly and Lifetime", and a muted looping `<video>` preview with a poster. No `<canvas>`, no iframe, no live demo. |
| https://www.scrolltide.co/#t-swayline | Homepage. The gallery code reads `#t-<slug>` and opens a `TemplateModal` (checked in the gallery bundle and in a headless render, `shots/home-t-swayline.png`) | The same preview video, description and tags, plus "Personal & client use" and "Upgrade to unlock". No live demo. |
| https://www.scrolltide.co/ | A library of AI build prompts ("Copy one, paste it into your AI, and launch...") | A gallery card with the same preview. Its workflow copy claims each preview "is a recording of the real build, not a mockup of one" (their claim, not verifiable). |
| https://animejs.com/ | anime.js homepage | Nothing about Swayline (see §8.3). |
| Preview MP4 and poster JPG on `pub-1e5b4001b36b47e28e6a2fb775966a79.r2.dev/previews/` | H.264, 1280×759, 30 fps, 1077 frames, 35.9 s, no audio track. Last modified 2026-11-30. | **All behavioural evidence in this document comes from here.** |

Official description, quoted only so the template can be identified (do not reuse the wording): "A hero where a real 3D object swings on a line and the line is the wipe — it sweeps the visitor's question into the brand's answer and back. Eight businesses, each with its own hanging object, type and colours; grab it, throw it, customise it."

Tags, verbatim: `hero, pendulum, physics, 3d, three, interactive, reveal, wipe, multi-brand, customizable, react, vite`.

The public page payload contains `minTier: "pro"`, `promptEnabled: true`, `sourceCodeEnabled: true`, and **empty** `promptContent`, `codeContent` and `sourceCodeFileUrl`. Beyond the tags, nothing about the implementation is public.

A web search on 2026-12-14 found no third-party write-up of Swayline's internals. Similarly named pendulum or wipe components on other marketplaces are unrelated and were not used as evidence.

---

## 2. Anatomy of the hero (preview at 1280×759)

**Persistent shell.** Identical in all eight variations. (Observed)

| Zone | Content |
|---|---|
| Top-left | Small rounded-square monogram plus a two-weight wordmark (first word bold, second word light) for the demo brand. |
| Top-centre | One translucent dark pill (≈ 75 % opaque, measured over both backgrounds) holding 8 text tabs. Each tab has a small dot in that variation's accent; the active tab is a solid light pill. At 1280 px the 8th tab is clipped, and the bar scrolls horizontally to keep the active tab in view. |
| Top-right | Primary CTA pill filled with the variation accent: a short verb phrase plus an arrow. |
| Centre | The statement: 1–3 short lines with tight leading, centred slightly above the middle (≈ 45 % of the height), about 27–41 % of the viewport width. |
| Bottom-centre | Three proof points in small, widely tracked uppercase separated by middots, with a monospace domain underneath. |
| Bottom-right | A "Customise" pill with a sliders icon. It is never opened in the preview. |
| Hanging object | Comes down on its cord from above the top edge. At the bottom of its swing the hang point would sit ≈ 55–65 % down the viewport, depending on the object (estimated from each object's distance to the pivot). |

**Layer order.** (Observed)
1. Backdrop colours (bottom).
2. The two statement layers, clipped by the edge.
3. The 3D object, its cord and its shadow. The object passes in front of the statement text.
4. UI chrome on top. The cord and the objects pass behind the tab pill.

**The eight variations.** Listed so they can be recognised and avoided (§10). (Observed)

| # | Business | Hanging object and cord | What changes across the line |
|---|---|---|---|
| 1 | Architecture studio | Brass plumb bob on a red string | Background flips charcoal ↔ ivory; type colours invert |
| 2 | Tea house | Pyramid tea bag on a thread | Shared sage background; type colour and style change |
| 3 | Lighting shop | Pendant lamp on a black flex, casting a soft light cone | Background flips amber ↔ navy |
| 4 | Boxing club | Heavy bag on a steel chain | Background flips red-orange ↔ near-black |
| 5 | Sleep app | Gold pocket watch on a chain | Shared lavender; type colour, weight and case change |
| 6 | Fashion atelier | Kraft garment tag on a string | Shared pale blue; italic serif vs serif capitals |
| 7 | Podcast studio | Dynamic microphone on its cable | Shared teal; type colour changes |
| 8 | Hotel | Brass key fob on a cord | Shared deep green; type colour changes |

The art-direction idea behind all eight: **the hanging object is something that naturally hangs or swings in that business's world.**

---

## 3. The line and the wipe

### 3.1 Geometry (Measured)

- I tracked the background boundary on rows y = 100 and y = 745 in the three variations with contrasting backgrounds, then intersected the edge lines from hundreds of frame pairs. All three give the same fixed pivot:

  | Variation | Pivot (x, y) in px |
  |---|---|
  | Architecture | (639, −802) |
  | Lighting | (636, −801) |
  | Boxing | (645, −804) |

  For a 1280×759 frame that is **x ≈ 50 % of the width and y ≈ −1.06 × the viewport height**, the same in every variation.
- The edge is the infinite straight line through that pivot and the object's hang point, extended to the viewport bounds:
  - above the object it coincides with the cord;
  - below the object it carries on as a plain boundary with no visible line.
- **The edge is hard.** There is no feather, glow or highlight along it; zooming shows only anti-aliasing.
- The hang point sits ≈ 1280 px from the pivot (≈ 1.7 viewport heights). In the poster the plumb bob is at 12.3° and its hang point at about (912, 450).

### 3.2 Which side shows what (Observed, consistent in all eight variations)

- **Left of the line:** the "answer" layer, i.e. the brand's statement.
- **Right of the line:** the "question" layer.
- Swinging the object right grows the answer. Swinging it left grows the question.

### 3.3 Sweep range (Measured)

At ±23° the edge crosses the top edge at ≈ 300 px and ≈ 980 px (23 % and 77 % of the width) and leaves through a side edge near y ≈ 710. So **at each extreme the whole centred statement lies on one side of the line.** Mid-swing, the edge passes through the statement and splices the two sentences together.

### 3.4 Two layers, one position (Observed)

The two statements share the same position and alignment. As the edge crosses them, single words are cut in half: one half comes from the other sentence, with a different colour and often a different font. **That spliced-sentence frame is the signature look.**

### 3.5 The object is not part of the wipe (Observed)

- The object is rendered once, over both layers, with the same materials on both sides.
- It casts a soft, silhouette-shaped shadow on the backdrop, offset down and to the right, which implies light from the upper left.
- Rendering the object differently on each side of the edge (as MoveGuard's brief asks: anatomy on the A side, analysis on the B side) is **not** in the reference. It is our original extension.

### 3.6 Background wipe vs type-only wipe (Measured: far-left vs far-right background samples)

| Wipe style | Variations | Measured backgrounds (RGB) |
|---|---|---|
| Contrasting backgrounds | Architecture | (32, 34, 38) / (231, 227, 216) |
| | Lighting | (229, 190, 119) / (19, 21, 41) |
| | Boxing | (204, 78, 59) / (21, 20, 19) |
| Shared background (only type colour, weight, case or family changes) | Tea, Sleep, Fashion, Podcast, Hotel | Left and right differ by ≤ 2 levels |

The type-only version is noticeably calmer.

### 3.7 Swap while covered (Observed)

- Each variation keeps one fixed answer and rotates its questions. I saw 2–4 different questions per variation; in the Sleep variation one question comes back, so they cycle.
- The question is different on each return swing, but the swap itself is never seen.
- It must therefore happen while the question text is fully covered by the answer side, i.e. around the right-hand extreme (Inferred).

### 3.8 Edge during transitions (Observed)

When the object is yanked away and its cord goes slack, the edge still follows the straight pivot-to-object line. Edge and cord visibly diverge for a few frames. Once the cord is taut again they coincide.

---

## 4. Pendulum behaviour

- **Period ≈ 2.38 s** (Measured). Five clean half-swings lasted 1.23, 1.13, 1.20, 1.13 and 1.27 s; sampling error is about ±0.07 s per extreme.
  - Equivalent simple pendulum: L = g·(T/2π)² ≈ 1.4 m.
  - The measured variations (plumb bob, pendant lamp, heavy bag) agree within that error, as a real pendulum should, since period does not depend on mass.
- **Amplitude ±21–23°** (Measured).

  | Variation | Extremes |
  |---|---|
  | Architecture | −21.3° @ 0.97 s, then +21.3° @ 2.20 s |
  | Lighting | +19.7° @ 8.07 s, −23.1° @ 9.20 s, +23.3° @ 10.40 s |
  | Boxing | +18.1° @ 12.80 s, −23.2° @ 13.93 s, +23.0° @ 15.20 s |

- **No visible damping** (Measured). Over the 4–5 s between switches the amplitude never decays; after an entry it grows from ≈ 18–20° to ≈ 23° while the cursor is nowhere near the object. Whether this comes from a drive, near-zero damping or entry energy cannot be told.
- **Twist** (Observed). A damped torsional oscillation about the cord axis. It is large on entry (the pocket watch turns edge-on) and settles within about a second to a small yaw wobble. The object's long axis follows the cord, so it tilts with the swing.
- **Cord** (Observed). Thin (≈ 1–2 px at 1280 px), with the material chosen per object: string, flex, chain or cable. During the exit yank it goes slack and loops.
  - Inferred: this points to a simulated rope (for example a particle chain) rather than a rigid segment.
- **Rest state** (Not observable). The object is never seen at rest. With a centred pivot, a resting cord would put the edge straight through the middle of the centred statement (Inferred).
- **Grab, throw, cursor influence, click/tap** (Not observable). The description claims "grab it, throw it", but the cursor never touches the object in the preview. Cursor styles on hover or grab are not shown either.

---

## 5. Variation switching and transitions (Observed)

All switches in the preview are user clicks on the tabs, roughly every 4–5 s. The timeline below is for Architecture → Tea house (click at ≈ 2.40 s). The Boxing → Sleep switch shows the same sequence.

| Time after click | What happens |
|---|---|
| 0.00–0.20 s | The active tab pill slides to the new tab (fast start, soft settle). |
| ≈ 0.10–0.35 s | The old object is pulled up and out through the top edge. Its cord goes slack and loops. The edge swings with it. |
| ≈ 0.20–0.35 s | Both old statements exit **upward through per-line masks**, top line first. |
| ≈ 0.40 s | The edge has swung far to one side, so the question layer covers almost the whole screen. Brand wordmark, CTA label, proof line and domain swap instantly at this moment. |
| ≈ 0.40–0.60 s | Backgrounds and the CTA fill tween to the new palette (≈ 0.2 s). The CTA label has already swapped, so for a moment the new label sits on the old fill colour. |
| ≈ 0.55–0.80 s | The new object descends from above the top edge on the question side (upper left) on a lengthening cord. The new question **rises in character by character, left to right**, clipped at the line's bottom edge. The footage cannot show whether the mask is per line or per character. |
| ≈ 0.80–1.30 s | The object's first swing carries the edge left to right across the statement, revealing the answer progressively. |
| Afterwards | Steady swinging. The question is swapped, unseen, each time it is fully covered. |

**Design takeaway:** the entry is positioned so that the **first natural swing performs the reveal**. No separate wipe animation exists.

Not observable: auto-advance, keyboard or swipe switching, and interrupting a switch mid-flight.

---

## 6. Typography, colour and copy patterns (Observed)

- **Type:** one pairing per variation, each with a strong character:
  - wide heavy grotesque capitals;
  - condensed grotesque capitals;
  - condensed italic serif;
  - high-contrast Didone;
  - rounded lowercase sans;
  - monospace;
  - soft text serif.

  The answer and the question may differ in colour, weight, case and family.
- **Scale:** display size, but not screen-filling (≈ 27–41 % of the width at 1280 px). 1–3 lines, tight leading, centred.
- **Colour:**
  - each variation either uses two contrasting backgrounds, or one background with two type colours;
  - the CTA takes the accent, and the tab dots preview each variation's accent;
  - backgrounds are flat with a very faint radial vignette (the centre is a few levels lighter);
  - no textures and no decorative graphics.
- **Copy formula:**
  - question: a short second-person pain point ending in "?";
  - answer: a 2–4 word promise;
  - small text: a tracked uppercase proof line plus a monospace domain.

---

## 7. Responsive and mobile behaviour

**Not observable.** The preview is a single 1280×759 desktop recording, and no mobile video, screenshot or text exists publicly. The only overflow behaviour seen is the tab bar: it clips at 1280 px and scrolls to keep the active tab visible.

Everything about tablet, mobile or touch in §11 is MoveGuard's own decision, not the reference's.

---

## 8. Technical hints

### 8.1 The template

- **From the tags:** React, Vite, three ("3D template"), physics, pendulum.
- **Not determinable:**
  - React Three Fiber or plain three.js;
  - the physics, rope or animation libraries;
  - whether the wipe is CSS `clip-path`, an SVG mask or a shader;
  - how the text is rendered;
  - DPR or frame-rate handling;
  - asset formats.

### 8.2 Visual evidence (Inferred)

- Real-time lit 3D: specular highlights move as objects twist, and foreshortening is correct when the watch turns edge-on.
- Soft real-time shadows on a backdrop plane. A transparent shadow-catcher plane (three's `ShadowMaterial`) would produce this look.
- A simulated rope.
- An additive light-cone element in the lamp variation.

### 8.3 Scrolltide's own site and the anime.js homepage

**Scrolltide's site** is not the template. It is Next.js with Turbopack on Vercel (`/_next/` chunks, `turbopack-*.js`, a `dpl_` deployment id), Tailwind-style classes, Framer Motion-style `motion.*` / `AnimatePresence` / `layoutId` in the gallery bundle, and Google Analytics. None of this applies to our stack.

**anime.js homepage**, fetched 2026-12-14:
- Its docs version selector says **"4.0.0"** (plus 3.2.2 and 2.1.0). We have **5.0.1** installed: `import('animejs')` exports `version === '5.0.1'`.
- It advertises these modules with sizes: Engine 3.58 KB plus Timer, Animation, Timeline, Animatable, Draggable, Layout, Scope, Scroll, SVG, Text, Utils, Stagger, Easings, Spring, WAAPI and the Three.js adapter (49.42 KB in total).
- Its snippets use `splitText`, `scrambleText`, `stagger` (including grid), `createMotionPath`, `createDrawable`, `morphTo`, `onScroll({ sync: true })` as `autoplay`, `createLayout`, `createScope({ mediaQueries })` and `import 'animejs/adapters/three'`.
- All of these names exist in the installed 5.0.1 type definitions. Usage details are in `animejs-v5.md`.

---

## 9. Principles we may borrow

These are generic interaction ideas. Each one says how MoveGuard would express it in its own form.

1. **The line is the wipe.**
   - One physical element (the cord) is also the reveal boundary.
   - Compute the boundary from the same two points that define the cord, so they agree exactly whenever the cord is taut.
2. **Long-pendulum geometry.**
   - A pivot above the viewport gives a slow, heavy, believable swing and a line that always enters from the top edge.
   - Tune the pivot so the largest swings sweep the edge across the whole text area.
3. **Complete duplicated states.**
   - Both states are full compositions in identical positions; the edge splices them and cuts through words.
   - In MoveGuard: State A (ivory, anatomy) and State B (lab-dark, analysis).
4. **Physical presence.**
   - The object sits above the layers and casts a soft shadow on the backdrop.
   - It twists slightly about the cord, and its orientation follows the cord.
5. **The swing direction carries meaning.** Swinging one way reveals the second statement; swinging back reveals the first, "and back".
6. **Swap content only while it is fully covered.** Never change visible text in place.
7. **A staged, physically motivated switch.**
   - The object leaves or receives an impulse, and accents and copy change while the transition hides them.
   - The reveal comes from the next swing, not from a separate tween.
   - Text uses masked line and character reveals.
8. **An identity system inside a stable shell.** Each variation gets its own object, accent and caption while the navigation, CTA and copy positions stay put. In MoveGuard, backgrounds do not change hue per variation (DESIGN_SYSTEM §2.6).
9. **Restraint.** Minimal chrome and no decorative clutter: the interaction is the hero, and the text stays legible.
10. **The hanging object belongs to the domain.** For MoveGuard that means our biomechanical models, never the reference's objects.

---

## 10. Things we must not copy

- **Names and marks:**
  - "Swayline" and "Scrolltide";
  - the eight demo brands: plumbline atelier, steep house, halflight lamps, southpaw boxing, lull sleep, tessuto atelier, room tone studios, alder house hotel;
  - their monograms and domains.
- **Any text:**
  - answers, questions, CTA labels, proof lines;
  - the question/answer copy device itself. Our A/B statements are fixed by MASTER_PROMPT §3.4.
- **Objects and graphics:**
  - plumb bob, tea bag, pendant lamp and light cone, heavy bag, pocket watch, garment tag, microphone, key fob, and their models, materials and textures;
  - our own logo concept (a suspended line plus a joint node) must also stay clearly original.
- **The exact composition:**
  - a centred statement under a centred off-screen pivot;
  - a top-centre tab pill with accent dots;
  - a top-right accent CTA;
  - a bottom-centre proof line plus monospace domain;
  - a bottom-right pill button;
  - a "Customise" control that mimics theirs.
- **Their palettes and type pairings.** We use DESIGN_SYSTEM tokens and our three type families.
- **Media:** never embed, hotlink, trace or ship the preview video, the poster or any frame. The copies under `.agent-builds/research-swayline/` (git-ignored) are for analysis only.
- **Code and prompt:** they are paywalled. Do not look for them, reconstruct them or use leaked copies.

---

## 11. MoveGuard mapping and deliberate differences

| Reference (Observed or Measured) | MoveGuard decision (landing-hero brief and MASTER_PROMPT) | Pointers |
|---|---|---|
| Edge = the pivot-to-hang-point line, extended | Same principle. Each frame, project the anchor and hang point with `Vector3.project(camera)`, extend the line to the viewport, and write the B layer's `clip-path` directly (no React state per frame). | Appendix A helper (tested) |
| Object drawn once over both layers | Render it twice with complementary world-space clipping planes. Use the plane through the camera position, anchor and hang point (`Plane.setFromCoplanarPoints`), set `renderer.localClippingEnabled = true` and `material.clippingPlanes`. | Our original extension; edge and cord must still coincide |
| Centred pivot about 1.06 H above the top, centred statement | Anchor at ≈ 64–68 % of the width (it may sit above the top), text column on the left. At rest the line sits right of the copy, so State A reads fully. | Different composition by design |
| A swing that never decays | **Damped oscillation** (MASTER_PROMPT §3.3), and "avoid constant movement" (Part 14). Re-energise it with drag and release, a click/tap push, the variation-switch impulse and gentle cursor influence, then let it settle. | Reduced motion: no autonomous swing, critically damped settle |
| Period ≈ 2.4 s, amplitude ±23° | A similar calm period (≈ 2.2–2.6 s at desktop scale) feels real. The largest swings must sweep the edge across the whole text column. | Physics tests: small-angle period ≈ 2π√(L/g) within 3 % |
| Twist excited on entry, then damped | A coupled torsional oscillator excited by impulses, giving subtle rotation. | Physics section of the brief |
| Background flip vs type-only wipe | A (ivory) and B (`--mg-lab`) always contrast (DESIGN_SYSTEM §2.6). | — |
| Questions rotate while covered | A/B statements are fixed copy. If anything rotates (for example a variation caption), swap it only while fully covered. | §3.7 |
| A ≈ 1.3 s physical switch story | Outgoing model dissolves (`appear` → 0) with a swing impulse, incoming model dissolves in, accents tween, caption transitions; under 900 ms and interruptible. The physics swing that sweeps the edge may continue after the choreography ends. | Appendix B skeleton |
| Lines exit upward and characters enter through masks | `splitText(el, { lines: { wrap: 'clip' } })` or `{ chars: { wrap: 'clip' } }` plus `stagger`. `wrap` wraps each piece in `<span style="overflow:clip">`; lines get `display:block` and words/characters `display:inline-block`, so `y` transforms work. | Duplicated visual copy: container `aria-hidden` and `accessible: false`. The single accessible copy keeps the default `accessible: true` (a visually hidden full-text span, pieces `aria-hidden`) or stays unsplit. |
| Tab pill with accent dots; the active pill slides | An accessible tablist or radiogroup "01 … 08" with mono labels, arrow keys, visible focus, and the active state in the accent. | Our own form, not their bar |
| Accent CTA top-right | Primary `Explore MoveGuard` → app, secondary `See how it works` → `#movement-analysis`. Never obstructed by the 3D interaction. | MASTER_PROMPT §3.2 |
| Grab and throw (claimed, not shown) | Pointer and touch drag via a spring-damper or kinematic angle with velocity estimation; release keeps the momentum. `touch-action: pan-y` on the hero; ignore pointerdowns that start on interactive elements. | If anime.js Draggable is used, use it only as an input source (`onGrab`, `onDrag`, `onRelease`, `velocity`, `angle`, `deltaX`, `deltaY`). The simulation owns the motion. See animejs-v5.md. |
| No visible a11y, reduced-motion or mobile handling | Required: a keyboard "push", visible focus, labels, a "Show analysis view" toggle under reduced motion, mobile recomposition, a DPR clamp and pausing when off-screen. | Brief: "Responsiveness, accessibility, reduced motion" |

---

## 12. Feel targets derived from the reference

Optional checks for screenshots and tuning:

- At 1× DPR, the edge and the taut cord coincide within about 1 px at every angle, including at the viewport edges.
- A full swing in either direction moves the edge across the entire text column.
- Period 2.2–2.6 s at desktop scale, and the swing visibly settles (unlike the reference).
- Text never changes while visible. It changes only behind the edge or during the masked exit and entry.
- Variation switch: the new state is readable within 900 ms of input, while the reveal swing continues under physics.
- The edge updates every frame from the physics state and never lags the object.

---

## 13. Evidence and reproduction

All scratch files are under `.agent-builds/research-swayline/`, which is git-ignored.

**Raw downloads:**
- `raw/swayline.html`, `raw/home.html`, `raw/animejs.html`
- `raw/js/*.js` (the Scrolltide bundles, read only for the `#t-` handler)
- `raw/video/swayline.mp4`, `raw/video/swayline-poster.jpg`

**Tools** (`tools/`):

| File | Purpose |
|---|---|
| `frames.mjs` | Seeks the MP4 in headless Chrome via `playwright-core`; no ffmpeg is installed |
| `sheet.py` | Builds contact sheets |
| `edge.py` | Locates the edge per frame row |
| `pendulum_fit.py` | Fits the pivot and finds the swing extremes |
| `mp4info.py` | Reads timing from the MP4 boxes |
| `extract_text.py`, `track_crop.py` | Page text extraction; crops that follow an object |

**Visual evidence:**

| File | Contents |
|---|---|
| `sheets/coarse_00..05.png` | 1 frame per second, the whole preview |
| `sheets/t1_00..02.png` | Architecture → Tea switch, every 0.1 s |
| `sheets/t4_00.png` | Boxing → Sleep switch |
| `sheets/end_00..01.png` | Last segment, with the cursor away from the object |
| `crops/text_switch.png` | Masked text exit and entry |
| `crops/tabbar.png` | Tab pill slide |
| `crops/watch_track.png` | Twist settling |
| `crops/edge_zoom.png` | Hard edge with the cord on it |
| `crops/nav_cord.png` | Cord passing behind the tab pill |
| `shots/home-t-swayline.png` | The `#t-swayline` modal |

**Numbers:** `measurements/summary.txt` and `measurements/edges_{arch,light,box}.txt`.

**Code checks:**
- `check/wipe-geometry.ts` with `check/wipe-geometry.test.ts`: `node .agent-builds/research-swayline/check/wipe-geometry.test.ts` → all checks pass.
- `check/anime-snippets.ts`: `npx tsc --noEmit --strict --target es2022 --module esnext --moduleResolution bundler --lib es2022,dom --skipLibCheck --allowImportingTsExtensions --types node <files>` → exit 0 against animejs 5.0.1.

**Reproduce the measurements** (run from `.agent-builds/research-swayline/`; `frames/` was deleted after analysis to save about 70 MB, and the first command regenerates it):

```sh
node tools/frames.mjs raw/video/swayline.mp4 frames/light 0.0666667 7.4 11.5 l
python -I tools/edge.py frames/light 100,745 > measurements/edges_light.txt
python -I tools/pendulum_fit.py measurements/edges_light.txt
```

---

## 14. Open questions (not answerable from public sources)

- How grabbing feels: the drag model, maximum angle, release-velocity handling and cursor styles.
- Whether the swing is driven or simply undamped, and whether it ever settles. Whether the cursor influences it. What a click or tap on the object does.
- What "Customise" changes.
- Mobile and tablet layout, touch handling, and how the hero interacts with page scroll.
- Reduced-motion, keyboard and screen-reader behaviour.
- How the wipe and text are rendered (CSS, SVG or shader), performance and DPR strategy, and how the 3D assets were made.
- Whether the preview plays at real time; all the timings above assume it does.

---

## Appendix A: wipe polygon helper (reference sketch, tested)

This is a pure-TS sketch that the hero agent may adapt; it owns the real implementation and its unit tests.

Tested cases (`check/wipe-geometry.test.ts`):
- complementary halves always sum to the full viewport from −35° to +35°;
- off-screen lines give the full rectangle or an empty polygon;
- the top-edge crossing at +23° equals 639 + 802·tan 23° (≈ 979 px).

```ts
export type Vec2 = { x: number; y: number };

/**
 * Part of the W x H viewport rectangle lying on one side of the infinite line through P (pivot) and B (hang point).
 * Screen coordinates (y down). With B below P: side = 1 keeps the screen-left part, side = -1 the screen-right part.
 * Works for pivots outside the viewport (e.g. above the top edge). Returns [] when nothing is on that side.
 */
export function halfPlanePolygon(W: number, H: number, P: Vec2, B: Vec2, side: 1 | -1): Vec2[] {
  const dx = B.x - P.x;
  const dy = B.y - P.y;
  const f = (q: Vec2) => side * (dx * (q.y - P.y) - dy * (q.x - P.x));
  const rect: Vec2[] = [
    { x: 0, y: 0 },
    { x: W, y: 0 },
    { x: W, y: H },
    { x: 0, y: H },
  ];
  const out: Vec2[] = [];
  for (let i = 0; i < 4; i++) {
    const a = rect[i]!;
    const b = rect[(i + 1) % 4]!;
    const fa = f(a);
    const fb = f(b);
    if (fa >= 0) out.push(a);
    if (fa >= 0 !== fb >= 0) {
      const t = fa / (fa - fb);
      out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    }
  }
  return out;
}

export function toClipPath(poly: Vec2[]): string {
  if (poly.length < 3) return 'polygon(0 0, 0 0, 0 0)';
  return `polygon(${poly.map((p) => `${p.x.toFixed(1)}px ${p.y.toFixed(1)}px`).join(', ')})`;
}
```

**Usage:** P and B are the projected anchor and hang point in hero-local CSS px. From `Vector3.project(camera)` NDC, use x = (ndc.x + 1) / 2 · w and y = (1 − ndc.y) / 2 · h. Apply `toClipPath(halfPlanePolygon(w, h, P, B, -1))` to the layer that should appear right of the line. The other layer needs no clip if it sits underneath.

---

## Appendix B: anime.js v5 switch skeleton (type-checked against 5.0.1)

This expresses principle 7 (§9) with MoveGuard's own timings. It is a skeleton only, and the `declare`d functions are placeholders.

```ts
import { createScope, createTimeline, splitText, stagger, type Timeline } from 'animejs';

declare const heroEl: HTMLElement;
declare const outgoingStatement: HTMLElement; // statement currently shown on the layer being replaced
declare const incomingStatement: HTMLElement; // new statement, already in the DOM, same position
declare function applyVariationTokens(id: string): void; // swaps copy/accents (no React state per frame)
declare function kickPendulum(impulse: number): void; // physics owns the object; the timeline only requests an impulse

export function playSwitch(nextId: string, reduceMotion: boolean): Timeline {
  const outLines = splitText(outgoingStatement, { lines: { wrap: 'clip' }, accessible: false });
  const inChars = splitText(incomingStatement, { chars: { wrap: 'clip' }, accessible: false });
  if (reduceMotion) {
    applyVariationTokens(nextId);
    return createTimeline({ autoplay: false });
  }
  return createTimeline({ defaults: { ease: 'out(3)' } })
    .call(() => kickPendulum(1), 0)
    .add(outLines.lines, { y: ['0%', '-105%'], duration: 180, delay: stagger(40) }, 0)
    .label('swap', 300)
    .call(() => applyVariationTokens(nextId), 'swap')
    .add(heroEl, { '--hero-accent-mix': [0, 1], duration: 240, ease: 'inOut(2)' }, 'swap')
    .add(inChars.chars, { y: ['105%', '0%'], duration: 300, delay: stagger(14) }, 'swap+=120');
}

export function mountHeroMotion(root: HTMLElement): () => void {
  const scope = createScope({
    root,
    mediaQueries: { reduceMotion: '(prefers-reduced-motion: reduce)' },
  }).add((self) => {
    const reduce = self?.matches.reduceMotion ?? false;
    if (!reduce) {
      createTimeline().add('.hero-eyebrow', { opacity: [0, 1], y: [8, 0], duration: 420 });
    }
  });
  return () => scope.revert();
}
```

Notes, verified in the installed sources:
- Label-relative positions such as `'swap+=120'` are parsed by `parseTimelinePosition`.
- Properties starting with `--` are tweened as CSS variables (`core/values.js`).
- `ScopeConstructorCallback` receives the scope, so `self?.matches` works.
- In real code, keep the `TextSplitter` instances and call `.revert()` (or create them inside the scope) so splits are undone on unmount.
- The switch must stay interruptible: pause or complete the running timeline before starting a new one.
