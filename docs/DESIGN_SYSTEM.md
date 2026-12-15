# MoveGuard Design System

Tokens are implemented in [packages/ui/src/styles/tokens.css](../packages/ui/src/styles/tokens.css). Use tokens, never raw hex values, in components.

## 1. Direction

A sports-science laboratory with editorial confidence: warm ivory paper, deep warm charcoal, precise hairlines, measured typography, and colour used as **signal**, not decoration. The Soda Pop palette appears as accents with fixed meanings. Large calm surfaces, dense precise data.

Reference qualities: lab instrumentation (scales, ticks, crosshair registration marks, monospace readouts), scientific figures (annotated diagrams, angle arcs, alignment axes), editorial magazines (big serif headlines, asymmetric grids, generous margins).

Avoid (brief Part 15): harsh or rainbow gradients, glassmorphism, neon, radial orbs, random dot grids, sparkle icons, stock icon sets used as decoration, emoji, coloured left stripes on cards, three-identical-card rows, bento grids as a default, terminal windows, fake testimonials, pricing tiers, excessive shadows, very soft radii, generic purple-on-black "AI" styling, em-dash-heavy copy, "It's not X, it's Y" copy.

## 2. Colour

### 2.1 Brand palette (exact values)

| Token | Hex | Role |
|---|---|---|
| `--mg-pink` | #F62979 | Brand highlight; primary action (via accessible shade) |
| `--mg-coral` | #F36B83 | Secondary highlight; coaching accent |
| `--mg-orange` | #FF8129 | Attention; "Elevated" risk fill |
| `--mg-golden` | #F2B936 | Caution; "Moderate" risk fill |
| `--mg-lemon` | #F7E75C | Small highlights on dark surfaces only |
| `--mg-mint` | #A5E7C4 | Positive feedback tint |
| `--mg-teal` | #42BFA9 | Positive feedback; "Low" risk fill |
| `--mg-sky` | #55C5E2 | Technical viz; **Left side** |
| `--mg-periwinkle` | #858DE4 | Technical viz secondary |
| `--mg-lavender` | #B88CE7 | **Right side** on dark surfaces |
| `--mg-purple` | #743DC1 | **Right side** on light surfaces; secondary accent |
| `--mg-indigo` | #40349D | Technical viz primary; skeleton bones; links on light |

### 2.2 Neutrals (warm)

| Token | Light theme | Dark theme |
|---|---|---|
| `--mg-bg` (page) | #FBF8F2 ivory | #161513 |
| `--mg-surface` | #F5F0E6 | #1F1D1A |
| `--mg-surface-raised` | #FFFDF8 | #2A2723 |
| `--mg-surface-sunken` | #ECE5D8 | #121110 |
| `--mg-line` (hairline) | #D9D1C3 | #3A3631 |
| `--mg-line-strong` | #B5AC9C | #5A544B |
| `--mg-text` | #1D1B19 | #F3EEE4 |
| `--mg-text-muted` | #6B6458 (5.3:1) | #A79F92 (7:1) |
| `--mg-text-inverse` | #FBF8F2 | #161513 |

Pure white (#FFF) is never used as a page background.

### 2.3 Accessible inks (text and thin strokes on light surfaces)

Brand colours are too light for text on ivory. Use these derived shades (all ≥ 4.5:1 on `--mg-bg` light):

| Token | Hex | Derived from |
|---|---|---|
| `--mg-ink-teal` | #1B7363 | teal |
| `--mg-ink-amber` | #8A5B00 | golden |
| `--mg-ink-orange` | #B04A00 | orange |
| `--mg-ink-pink` | #C2185E | pink |
| `--mg-ink-coral` | #B83A55 | coral |
| `--mg-ink-sky` | #1D6F8A | sky |
| `--mg-ink-indigo` | #40349D | indigo |
| `--mg-ink-purple` | #743DC1 | purple |

On dark surfaces the base brand colours pass AA for text and are used directly.

### 2.4 Semantic roles

| Role | Light | Dark | Notes |
|---|---|---|---|
| `--mg-action-bg` | #D81E6A (pink-600) | #F62979 | Primary buttons |
| `--mg-action-fg` | #FBF8F2 | #161513 | ≥ 4.6:1 |
| `--mg-action-bg-hover` | #BF1A5D | #FF4D90 | |
| `--mg-focus` | #40349D | #B88CE7 | 2px outline + 2px offset, always visible |
| `--mg-link` | #40349D | #A9AFF0 | underlined |
| `--mg-positive` | teal / ink-teal | teal | improvement, pass |
| `--mg-caution` | golden / ink-amber | golden | warnings |
| `--mg-attention` | orange / ink-orange | orange | errors needing action (not alarming red) |
| `--mg-danger` | #B3261E | #FF8A80 | destructive actions only (delete data) |
| `--mg-left` | ink-sky | sky | Left body side, always with "L" label |
| `--mg-right` | ink-purple | lavender | Right body side, always with "R" label |

### 2.5 Risk and confidence encoding (never colour alone)

| Category | Shape | Label | Fill | Ink (light / dark) |
|---|---|---|---|---|
| Low | circle ● | "Low" | teal | #1B7363 / #6FD6C2 |
| Moderate | triangle ▲ | "Moderate" | golden | #8A5B00 / #F2B936 |
| Elevated | diamond ◆ | "Elevated" | orange | #B04A00 / #FF9A52 |
| Not scored | dashed ring ◌ | "Retake needed" or "Unavailable" | none | text-muted |

Confidence: a three-segment meter (filled segments = High 3 / Medium 2 / Low 1) in indigo (light) or periwinkle (dark), always with the word label and the percentage.

Every score is accompanied by its source label: **"Trained model vX"** or **"Development heuristic (not validated)"**.

### 2.6 Hero states and variation accents

Hero wipe layers:
- **State A, Anatomy** ("Every movement tells a story"): `--mg-bg`/`--mg-surface` canvas, `--mg-text` type. The 3D object rendered with anatomical PBR materials.
- **State B, Analysis** ("Turn insight into better movement"): the lab-dark surface `--mg-lab` (#1A1830 light theme / #0F0E1C dark theme), ivory type, the 3D object rendered in analysis mode (graphite body, luminous landmark markers, contour/measurement lines in the variation accent).

Variation accents (accent / secondary), applied to markers, measurement lines, the active index, eyebrow text and the object's analysis glow. Backgrounds do not change hue per variation (prevents rainbow).

| # | Variation | Accent | Secondary |
|---|---|---|---|
| 01 | Jump & Landing Analysis | orange | lemon |
| 02 | Squat Mechanics | teal | mint |
| 03 | Running Analysis | sky | periwinkle |
| 04 | Knee Alignment | pink | coral |
| 05 | Movement Symmetry | sky (L) | lavender (R) |
| 06 | Fatigue & Form Drift | golden | orange |
| 07 | Live Movement Coaching | coral | golden |
| 08 | Progress & Risk Passport | periwinkle | purple |

## 3. Typography

| Family | Package | Use |
|---|---|---|
| **Newsreader** (variable, optical sizes) | `@fontsource-variable/newsreader` | Display and editorial headlines, pull quotes, large numerals in reports |
| **Atkinson Hyperlegible Next** (variable) | `@fontsource-variable/atkinson-hyperlegible-next` | All interface and body text. Chosen for legibility (designed for low-vision readers), fitting a health product |
| **Atkinson Hyperlegible Mono** (variable) | `@fontsource-variable/atkinson-hyperlegible-mono` | Measurements, angles, timestamps, eyebrows, technical labels. Always `font-variant-numeric: tabular-nums` |

Scale (tokens `--mg-type-*`; fluid with `clamp`):

| Token | Size | Line height | Family / weight | Tracking |
|---|---|---|---|---|
| `display-xl` | clamp(3rem, 1.9rem + 4.6vw, 6.75rem) | 0.94 | Newsreader 420, opsz 72 | -0.025em |
| `display-l` | clamp(2.5rem, 1.7rem + 3.2vw, 4.75rem) | 0.98 | Newsreader 420 | -0.02em |
| `display-m` | clamp(2rem, 1.5rem + 2vw, 3.25rem) | 1.04 | Newsreader 450 | -0.015em |
| `headline` | clamp(1.5rem, 1.25rem + 1vw, 2.125rem) | 1.15 | Newsreader 500 | -0.01em |
| `title` | 1.25rem | 1.3 | Atkinson Next 650 | 0 |
| `body-l` | 1.125rem | 1.6 | Atkinson Next 400 | 0 |
| `body` | 1rem | 1.6 | Atkinson Next 400 | 0 |
| `body-s` | 0.875rem | 1.5 | Atkinson Next 400 | 0.005em |
| `label` | 0.8125rem | 1.3 | Atkinson Next 650 | 0.01em |
| `eyebrow` | 0.75rem | 1.2 | Atkinson Mono 500, uppercase | 0.08em |
| `data-xl` | clamp(2.5rem, 2rem + 2vw, 4rem) | 1 | Atkinson Mono 450 | -0.02em |
| `data` | 0.9375rem | 1.4 | Atkinson Mono 450 | 0 |

Italic Newsreader is used sparingly for emphasis inside headlines. Body measure 60 to 72 characters.

## 4. Space, layout, shape

- Spacing scale (`--mg-space-*`): 4, 8, 12, 16, 24, 32, 48, 64, 96, 128, 160 px.
- Grid: 12 columns, max content width 1320px, gutters 24px desktop / 16px mobile, outer margins clamp(16px, 5vw, 64px).
- Editorial asymmetry is encouraged: 5/7 and 4/8 splits, offset columns, hanging captions, big numerals. Each landing section has its own composition.
- Radii (`--mg-radius-*`): 0, 2, 4, 8, 12 px; pills (999px) only for toggles, chips, segmented controls, the theme switch. Panels max 12px.
- Hairlines (1px `--mg-line`) and whitespace separate content. Cards are the exception, not the rule.
- Elevation: one shadow token `--mg-shadow-float` for dialogs, menus and popovers. No shadows on resting cards.

## 5. Motion

| Token | Value |
|---|---|
| `--mg-dur-instant` | 80ms |
| `--mg-dur-fast` | 160ms |
| `--mg-dur-base` | 240ms |
| `--mg-dur-slow` | 420ms |
| `--mg-dur-theme` | 620ms |
| `--mg-ease-standard` | cubic-bezier(.2, .7, .2, 1) |
| `--mg-ease-emphasized` | cubic-bezier(.16, 1, .3, 1) |
| `--mg-ease-exit` | cubic-bezier(.4, 0, 1, 1) |

anime.js (v5, installed) orchestrates timelines, scroll-linked animation, text reveals, particles and micro-interactions; Three.js/R3F renders 3D; the pendulum is a numerical physics simulation. Under `prefers-reduced-motion: reduce`: no autoplay motion, no parallax, transitions become instant or ≤ 120ms opacity fades; scroll-driven 3D becomes discrete stages. Animations never block input and never run during camera tracking screens beyond essential feedback.

## 6. Components (packages/ui)

Primitives: Button (primary / secondary / ghost / danger; sm / md / lg; renders `<a>` when given `href`), IconButton (requires `label`), TextField (label, hint, error, password visibility toggle), Checkbox, RadioGroup, Select, Switch, SegmentedControl, Dialog and ConfirmDialog (focus trap, `aria-modal`, Esc, return focus), Disclosure/Accordion, Tooltip (hover + focus, Esc), Toast + polite live region, Banner (info / caution / attention / offline), EmptyState, ErrorState, ProgressBar (determinate only), Steps (assessment progress), SkipLink, BackToTop, ScrollProgress, CopyButton, VisuallyHidden, Logo, CookieConsent, ErrorBoundary, OfflineIndicator, LoadingScreen, Kbd.

Data viz (accessible SVG, each with a text alternative or data table): TrendChart (gaps drawn as breaks and labelled "No data"), SymmetryBar (L/R distribution), ScoreDial (0 to 100 with category shape), RiskBadge, ConfidenceMeter, Sparkline, BaselineCompare, AngleReadout.

Pose rendering: `drawPose(ctx, landmarks, options)` canvas renderer and `<PoseCanvas>` wrapper. Bones in indigo (light) / periwinkle (dark), left side sky, right side purple/lavender, low-visibility landmarks drawn hollow and faded, flagged joints with an orange ring and an angle arc with a mono readout.

Icons: a small custom set drawn on a 24px grid with a 1.5px stroke and square caps. Icons appear only where they aid recognition (controls, status), never as decoration beside every heading.

## 7. Theme switch (brief Part 13)

Bespoke pill (approx. 64 × 32 px): recessed rim (inset hairline + subtle inner shadow), track interpolates slate (#24222B) ↔ off-white (#ECE8E0). Circular thumb slides left (dark) → right (light). Dot matrix of about 40 to 60 dots: dark = white crescent moon + small star dots with a cool periwinkle rim highlight on a dark thumb; transition = dots scatter and swirl through an amber/violet glow, pass through a sunrise motif (half disc over a horizon row), then settle into the light-mode charcoal sun disc with radiating ray dots on a bright thumb with a soft amber glow. 500 to 700 ms, reversible mid-flight, implemented with anime.js timelines on real dot elements. `role="switch"`, `aria-checked`, label "Dark theme", keyboard operable, visible focus, reduced motion = instant state change.

## 8. Writing

Plain, calm, specific. Short sentences. No hype, no fear. Say what MoveGuard measures and what it cannot know. Use "movement screening", "movement pattern", "may", "suggests"; never "diagnose", "injury probability" (unless validated), "guaranteed", "clinically proven". Prefer commas and full stops to em dashes. Sentence case for headings and buttons.
