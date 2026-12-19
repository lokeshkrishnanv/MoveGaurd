# anime.js v5 reference notes (MoveGuard)

Installed: **`animejs@5.0.1`** (npm, published 2026-12-08). The product brief says "Anime.js v4". v5 replaces it and is what we use. GitHub has no release notes for 5.0.1. The newest tagged release is v5.0.0 (2026-12-01).

Sources: `node_modules/animejs/dist/modules/**/*.d.ts` (authoritative), the JS source next to those files, `node_modules/animejs/README.md`, https://animejs.com/documentation, and the GitHub release notes for v5.0.0, v4.5.0 and v4.4.0. Everything here was checked against the installed package. Behaviour notes marked *(verified)* were run in Node 26, in headless Chrome, in a React 19.3 StrictMode build, or with `tsc` 7.0.2 (see §19). Items I could not verify are listed in §19.

---

## 0. House rules

1. Import named functions from `'animejs'`. For three.js, add the side-effect import `import 'animejs/adapters/three'` once.
2. In React, create every animation inside a `createScope({ root })`, inside `useLayoutEffect`/`useEffect`, and return `() => scope.revert()` (§11).
3. Handle reduced motion through the scope's `mediaQueries` and branch on `scope.matches.reduceMotion` (§17).
4. Pass `steps()`, `cubicBezier()`, `linear()` and `irregular()` as **imported functions**. Their string forms (`'steps(4)'`) play as linear without any warning *(verified)*.
5. `duration` is read-only. Use `anim.stretch(ms)`. A `spring()` ease **replaces** `duration` with its `settlingDuration` *(verified)*.
6. Pendulum physics belongs to our own simulation. anime.js only orchestrates it and supplies input (Draggable, §10).

## 1. Imports, tree-shaking, TypeScript

```ts
import {
  animate, createTimeline, createTimer, createAnimatable, stagger, utils, eases, spring, cubicBezier, steps, linear, irregular,
  onScroll, createDraggable, createScope, splitText, scrambleText, svg, createLayout, waapi, engine, version,
} from 'animejs';
```

Root runtime exports (from `Object.keys(await import('animejs'))`): `$ Animatable AutoLayout Draggable JSAnimation Scope ScrollObserver Spring TextSplitter Timeline Timer WAAPIAnimation addChild animate clamp cleanInlineStyles createAnimatable createDraggable createDrawable createLayout createMotionPath createScope createSeededRandom createSpring createTimeline createTimer cubicBezier damp degToRad eases easings engine forEachChildren get globals irregular keepTime lerp linear mapRange morphTo onScroll padEnd padStart parseColor radToDeg random randomPick refreshTweens remove removeChild round roundPad scrambleText scrollContainers set shuffle snap split splitText spring stagger steps stretchAnimation svg sync text utils version waapi wrap`.
The namespaces `utils`, `easings`, `svg` and `text`, plus the `waapi` object, are exported as well.

Subpath entry points (`package.json#exports`): `animejs/animation`, `/timer`, `/timeline`, `/animatable`, `/draggable`, `/scope`, `/engine`, `/events` (`onScroll`, `ScrollObserver`), `/layout`, `/easings` (also `/easings/eases`, `/easings/spring`, `/easings/cubic-bezier`, `/easings/steps`, `/easings/linear`, `/easings/irregular`), `/utils`, `/svg`, `/text`, `/waapi`, `/adapters` (`registerAdapter`) and `/adapters/three` (side effects plus `getInstances`, `commitChanges`, `threeAdapter`). The root entry does **not** re-export the adapters.
The package is ESM, and `"sideEffects"` covers only the adapters, so named root imports tree-shake in Vite. Per the release notes, an `animate()`-only bundle is 13.3 KB gzipped and the full bundle is 45.4 KB gzipped.

TypeScript type names, all importable with `import type { … } from 'animejs'` *(verified with tsc)*:
- **Classes, usable as types:** `JSAnimation`, `Timeline`, `Timer`, `Animatable`, `Draggable`, `ScrollObserver`, `Scope`, `TextSplitter`, `AutoLayout`, `WAAPIAnimation`, `Spring`.
- **Parameter types:** `AnimationParams`, `TimelineParams`, `TimerParams`, `AnimatableParams`, `DraggableParams`, `ScrollObserverParams`, `ScopeParams`, `TextSplitterParams`, `AutoLayoutParams`, `LayoutAnimationParams`, `WAAPIAnimationParams`, `SpringParams`, `StaggerParams`, `ScrambleTextParams`, `RandomParams`, `DefaultsParams`.
- **Other types:** `EasingParam`, `EasingFunction`, `TargetsParam`, `Target`, `DOMTarget`, `JSTarget`, `Callback<T>`, `Tickable` (= `Timer | JSAnimation | Timeline`), `Renderable` (= `JSAnimation | Timeline`), `Revertible`, `StaggerFunction<T>`, `TweenModifier`, `FunctionValue`, `TimelinePosition`, `ScrollThresholdParam`, `AnimatableObject`, `ReactRef`, `DrawableSVGGeometry`, `ChainableUtil`.
- **From `animejs/adapters/three`:** `InstanceTarget`, `InstanceParent`.

Type quirks:
- **`NodeJS.Timeout`:** `engine.d.ts` and `split.d.ts` reference it. Keep `skipLibCheck: true` (as in `tsconfig.base.json`) or list `"node"` in `types`. Without either, `tsc` reports `Cannot find namespace 'NodeJS'` *(verified)*.
- **`fromTo`:** it appears in the types (`TweenValues`) but is **not implemented**, so it does nothing *(verified)*.
- **`WAAPIAnimationOptions`:** it declares `Reversed`/`Alternate` (capitalised, a typo). The runtime reads lowercase `reversed`/`alternate`, which still type-checks through the index signature.
- **Scope callback parameter:** it is typed optional (`(scope?: Scope) => …`), so `self.matches` fails under `strict` *(verified)*. Use the outer variable or `self!` (see §11).

## 2. What changed from v4 (read this if you learned v4)

**Breaking changes in 5.0.0:**
- The `duration`/`iterationDuration` of timers, animations and timelines, the `waapi.animate()` duration and spring `settlingDuration` are read-only. Use `stretch()` instead.
- `deltaTime` is read-only and `computeDeltaTime()` is gone. `currentTime` reads whole milliseconds, and a zero duration reads `1e-7`.
- `engine.pause()` now also freezes draggables and scroll-synced animations.
- `muted` is now a parameter, so a target property named `muted` cannot be animated. Draggable `velocity` is read-only.
- `utils.get()` returns colours as `rgba(r,g,b,a)` instead of hex *(verified)*. The TS type `RandomNumberGenerator` was removed: use `ReturnType<typeof utils.createSeededRandom>`.

**Behaviour changes:**
- A new animation now replaces same-property animations that start later. If you `.restart()`/`.play()`/`.seek()` a replaced animation, it takes its properties back.
- Timeline children apply their `from` values at `.add()`, so no `.init()` is needed.
- `.then(cb)` resolves with `cb`'s return value, awaits a returned promise or animation, and rejects if `cb` throws.
- Individual transforms (`x`, `rotate`) always win over `transform`.
- A custom ease function runs once per frame per group that shares the same ease, delay and duration.
- In a stagger range, `start` now **adds** to the first value.
- A function-based `delay` runs before the other function values.
- Numeric `onScroll` `sync` uses a new smoothing curve. To port a 4.5 value: `Math.log(-150 * Math.log(.99 - .19 * s)) / Math.log(227)`, so `.5` becomes `.52`.

**New in 5.0:**
- `muted` on animations, timelines, timers and single properties. A muted animation writes no values and fires no callbacks *(verified)*.
- `spring().stretch(ms)`, `minSettlingDuration`, `utils.parseColor()`, `engine.update(time)`, the `version` export, and `oklab()`/`oklch()`/`color()` colours.
- Timeline `.call({ id, callback, muted }, pos)`, `.sync({ id, target, muted }, pos)` and `.sync([a, b], stagger(200))`. `.revert(false)` is a soft revert that restores values without rendering time 0.
- `utils.random({ min, max, decimals, seed, perTarget })`, `randomPick(arr, rng)`, `irregular(n, r, seed)` and `onScroll({ debug: true })` markers.

**Added during the v4 line (4.4/4.5), in case you only know v4.0–4.3:**
- Fixed transform order: perspective, then translate, rotate, scale, skew. `matrix`/`matrix3d` can no longer be animated.
- Function values receive `(target, index, targets, prevTween)`. The third argument is the **targets array**.
- `scrambleText()`, stagger `grid: true` (auto-grid), 3D grids, `jitter`/`seed`, and the `priority` timer parameter.
- `revert()` also restores JS object properties and attributes. The adapters API and the built-in three.js adapter.

**Deprecated (logs a warning):** `createSpring()` → use `spring()`, and `text.split()` → use `splitText()`.

## 3. `animate()`

`animate(targets: TargetsParam, parameters: AnimationParams): JSAnimation`

- **Targets.** A CSS selector (resolved with `querySelectorAll` **inside the active scope root**), an element, a NodeList, a plain JS object, or arrays of these. If nothing matches, it warns `No target found…`.
- **Properties:**
  - CSS properties, camelCase.
  - Individual transforms: `x`/`y`/`z` (= `translateX/Y/Z`), `rotate`, `rotateX/Y/Z`, `scale`, `scaleX/Y/Z`, `skew`, `skewX/Y`, `perspective`.
  - CSS variables, as `'--name'` keys *(verified)*.
  - HTML/SVG attributes (`r`, `cx`, `points`, …).
  - Numeric, colour or complex-string fields of JS objects.
- **Values:**
  - A number, or a unit string such as `'2rem'` (anime.js converts units).
  - Relative values: `'+=20'`, `'-=20'`, `'*=2'` *(verified)*.
  - Colours: hex, rgb, hsl, oklab, oklch, `color()`.
  - `[from, to]`. Three or more array items are keyframes spread evenly *(verified)*.
  - `{ from, to, delay, duration, ease, composition, modifier, muted }` for per-property parameters. `{ from }` alone animates from that value to the current value.
  - A function `(target, index, targets, prevTween) => value`.
- **Keyframes:**
  - Per property: `x: [{ to: 100, duration: 300 }, { to: 0 }]`.
  - Duration-based: `keyframes: [{ x: 100, duration: 300 }, { y: 50 }]`.
  - Percentage-based: `keyframes: { '0%': { x: 0 }, '40%': { x: 120, ease: 'out(2)' }, '100%': { x: 0 } }`.
- **Playback parameters (defaults):**
  - `duration` 1000, `delay` 0, `ease` `'out(2)'`, `loop` 0 (`true` means infinite; `loop: 2` means 3 iterations *(verified)*), `loopDelay`, `alternate`, `reversed`, `autoplay` `true` (or an `onScroll(...)` observer).
  - `frameRate` (max 240), `playbackRate`, `playbackEase` (eases the whole timeline of the animation), `persist`, `muted`, `priority`, `id`, `modifier: (v) => v` (e.g. `utils.round(0)`).
  - `composition`: `'replace'` (default, a new animation of the same target and property cancels the old one), `'blend'` (additive layering) or `'none'`.
- **Callbacks.** Each is `(self) => any`: `onBegin`, `onBeforeUpdate`, `onUpdate`, `onRender`, `onLoop`, `onPause`, `onComplete`. Also `then(cb?)`.
- **Methods.** Each returns `this`:
  - `play()` (forward), `reverse()` (backward from the current state), `alternate()` (flips direction in place without resuming), `pause()`, `resume()`, `restart()`, `seek(ms, muteCallbacks?)`.
  - `complete()` (jumps to the end and fires `onComplete`), `cancel()` (stops and keeps the current values) *(verified)*, `revert(render = true)` (cancels and restores the original values).
  - `reset()`, `stretch(ms)`, `refresh()` (re-evaluates function values), `init()`.
- **Properties:** read-only `duration`, `deltaTime`; read/write `currentTime`, `progress` (0..1), `iterationProgress`, `currentIteration`, `reversed`, `speed`; state flags `paused`, `began`, `completed`, `cancelled`; also `targets`, `id`.
- `from` values are applied **synchronously when `animate()` is called**, even with `delay` or `autoplay: false` *(verified)*. Timeline children behave the same way.
- `then()` resolves only on completion. It stays **pending forever** after `cancel()`, `revert()` or `pause()` *(verified)*. Do not `await` animations that an unmount can revert. Use `onComplete` instead.

```ts
animate('.card', {
  opacity: [0, 1],
  y: { from: 24, to: 0, ease: 'out(3)' },                    // per-property params
  scale: [{ to: 1.04, duration: 150 }, { to: 1, duration: 250 }],
  '--mg-glow': ['0%', '100%'],                               // CSS custom property
  delay: stagger(60), duration: 600, ease: 'outQuint',
  onComplete: utils.cleanInlineStyles,                        // hand control back to CSS
});
const state = { progress: 0 };                                // plain object, read by R3F/useFrame
animate(state, { progress: 1, duration: 1200, ease: 'inOutSine', onUpdate: () => scene.setProgress(state.progress) });
```

## 4. `createTimeline()`

`createTimeline(parameters?: TimelineParams): Timeline`

`TimelineParams` takes the timer options (`delay`, `loop`, `loopDelay`, `alternate`, `reversed`, `autoplay` (incl. `onScroll`), `frameRate`, `playbackRate`, `muted`, `priority`, `id`). It also takes:
- `defaults` (`DefaultsParams`, applied to the children)
- `playbackEase`
- `composition: boolean` (default `true`)
- the callbacks, including `onRender`

| Method | Notes |
|---|---|
| `add(targets, animParams, position?)` | Animation child. `position` can also be `stagger(n)` to offset each target. |
| `add(timerParams, position?)` | Timer child (e.g. `{ duration: 300, onUpdate }`). |
| `set(targets, params, position?)` | Instant set. |
| `call(cb \| { callback, id?, muted? }, position?)` | Callback at a time. |
| `sync(x \| x[] \| { target, id?, muted? }, position?)` | Nests a timer, animation, timeline, `WAAPIAnimation` or native `Animation`. |
| `label(name, position?)` | Defaults to the current end. Read back from `tl.labels`. |
| `remove(targets, prop?)` | Removes children or properties and updates `duration`. |
| `init()`, `refresh()`, `stretch(ms)`, `revert(render?)` | Plus every Timer/animation method in §3. |

Positions (`TimelinePosition`):
- A number of ms.
- `'+=N'`: N ms after the last child.
- `'-=N'`: N ms before the last child's end.
- `'*=.5'`: a fraction of the duration.
- `'<'`: the previous child's end.
- `'<<'`: the previous child's start.
- `'<<+=N'` / `'<<-=N'`.
- `'label'` or `'label+=N'`. A missing label resolves to the end.
- If omitted, the child goes at the end.

Example *(verified)*: `.add(a)` takes 0–100, then `'-=50'` places the next child at 50–150, `'<<'` at 50–150 again, and `'<<+=25'` at 75–175.

Toggling a timeline mid-flight works without jumps *(verified)*. Build it once with `autoplay: false`, then call `on ? tl.play() : tl.reverse()`. `play()` after a reversed completion plays forward, and `reverse()` after a forward completion plays back. This is the pattern for the theme toggle.

For interruptible transitions (variation switches, < 900 ms), cancel the previous timeline before building the next one. The new one starts from the current values:

```ts
let switchTl: Timeline | null = null;
function switchVariation(onSwap: () => void, reduce: boolean) {
  switchTl?.cancel();                                    // freeze where it is; its pending call()s will not fire
  switchTl = createTimeline({ defaults: { ease: 'out(3)', duration: reduce ? 0 : 320 } })
    .add(modelState, { appear: 0 })                      // JS object read in useFrame
    .add('.hero-caption', { opacity: 0, y: -6 }, 0)
    .call(onSwap, reduce ? 0 : 340)
    .add(modelState, { appear: 1 }, reduce ? 0 : 380)
    .add('.hero-caption', { opacity: [0, 1], y: [6, 0] }, reduce ? 0 : 400);
}
```

With the default `composition: 'replace'`, a new timeline that takes all of an old timeline's properties cancels the old one, including its `call()`s *(verified)*. If any property is not taken, the old timeline keeps running. Call `cancel()` explicitly.

## 5. `createTimer()` as a frame driver, and `createAnimatable()`

`createTimer(parameters?: TimerParams): Timer`. Without a `duration` it runs forever (Infinity, clamped to 1e12 ms) *(verified)*.
- `onUpdate(self)` fires on every engine frame.
- `self.deltaTime` is the number of ms since the timer's previous frame.
- Use `frameRate: 30` to throttle.
- Other members: `loop`, `onLoop`, `pause()`, `resume()`, `revert()`.

The engine pauses while the tab is hidden (§17). Clamp large frame gaps anyway:

```ts
const STEP = 1000 / 240; let acc = 0;
const driver = createTimer({ onUpdate: (self) => {
  acc += Math.min(self.deltaTime, 100);                     // clamp gaps (tab switch, long frames)
  while (acc >= STEP) { sim.step(STEP); acc -= STEP; }
} });
// cleanup: driver.revert()
```

Inside an R3F scene, prefer `useFrame`, which only runs while that canvas renders. Use `createTimer` for loops outside R3F (e.g. writing the wipe position into CSS).

`createAnimatable(targets, params): AnimatableObject` returns setter/getter functions for each property:
- Setter: `obj.x(value, duration?, ease?)`.
- Getter: `obj.x()`.
- `revert()`.

Use it for values that change constantly (cursor followers, indicators) instead of creating an animation per event:

```ts
const dot = createAnimatable('.cursor-dot', { x: 200, y: 200, ease: 'out(3)' });   // a number here = that property's duration (ms)
window.addEventListener('pointermove', (e) => { dot.x(e.clientX); dot.y(e.clientY); });
```

## 6. `stagger()`

`stagger(value: number | string | [number, number] | [string, string], params?: StaggerParams): StaggerFunction`

Use it for `delay`, for values, and for timeline positions.

`StaggerParams`:
- `start`: an offset. For ranges it adds to the first value.
- `from`: `'first'` (default), `'center'`, `'last'`, `'random'`, an index, or `[x, y(, z)]` normalised coordinates.
- `reversed`.
- `ease`: shapes the distribution.
- `grid`: `[cols, rows(, depth)]`, or `true` to compute an auto-grid from element positions or `{x, y, z}` objects.
- `axis`: `'x' | 'y' | 'z'`.
- `modifier`.
- `use`: an attribute name, or `(target, i, total) => index`.
- `total`.
- `jitter`: `number | [start, end]`, a random offset.
- `seed`: makes `jitter`/`'random'` reproducible.

Examples *(verified)*:
- `stagger(100, { start: 50 })` gives 50, 150, 250.
- `stagger([0, 300], { from: 'center' })` over 5 targets gives 300, 150, 0, 150, 300.

```ts
animate('.dot', { scale: [0, 1], delay: stagger(40, { grid: [12, 8], from: 'center', ease: 'outQuad' }) });
```

## 7. Easings

`EasingParam` accepts a string name, an `EasingFunction` (`(t) => number`) or a `Spring`. The default is `'out(2)'`.

**String names**, with optional parameters in parentheses *(verified)*:
- `linear`, `none`.
- Power eases: `in`, `out`, `inOut`, `outIn`, with power `p`, default 1.675, e.g. `'out(3)'`.
- Fixed curves: `in|out|inOut|outIn` + `Quad Cubic Quart Quint Sine Circ Expo Bounce` (e.g. `'inOutQuad'`).
- `in|out|inOut|outIn` + `Back(overshoot = 1.7)`.
- `in|out|inOut|outIn` + `Elastic(amplitude = 1, period = .3)`, e.g. `'outElastic(1, .4)'`.
- An unknown name plays as linear, silently.

The `eases` object exposes the same curves as functions: `eases.outQuad(t)`, `eases.out(3)`, `eases.outBack(1.4)`.

**Imported easing factories:**
- `cubicBezier(x1, y1, x2, y2)`.
- `steps(n, fromStart = false)`.
- `linear(0, '0.6 30%', 1)`: CSS-`linear()`-like stops, where a string carries a value and a position.
- `irregular(length?, randomness?, seed?)`.
- `spring(params)`.

**`spring()`:** `spring({ bounce = .5 /* -1..1 */, duration = 628 /* perceived ms */ })`, or the physical form `{ mass = 1, stiffness = 100, damping = 10, velocity = 0 }`.
- `onComplete` fires when the perceived duration is reached.
- Read-only members: `settlingDuration`, `minSettlingDuration`. Also `stretch(ms)`, which keeps the bounce and curve.
- Measured values *(verified)*:
  - `spring({ bounce: .3, duration: 600 })` has a `settlingDuration` of 1260, and any animation using it lasts 1260 ms even with `duration: 5000`.
  - A bare `spring()` lasts 1760 ms.

`waapi.animate()` also accepts CSS easing strings (`'ease-out'`, `'cubic-bezier(…)'`, `'steps(6, start)'`, `'linear(…)'`).

## 8. `utils`

| Function | Signature / behaviour |
|---|---|
| `set` | `set(targets, params): JSAnimation`. Instant. Respects transforms, units and scope. |
| `get` | `get(el, 'opacity')` gives a string. `get(el, 'y', false)` gives a number. `get(el, 'width', 'rem')` converts. On a JS object it returns the raw value. |
| `remove` | `remove(targets, renderable?, prop?): TargetsArray`. Removes targets or properties from running animations, which become cancelled. |
| `cleanInlineStyles` | `cleanInlineStyles(renderable)`. Pauses and restores the pre-animation **inline styles and transforms** only. Usable as `onComplete: utils.cleanInlineStyles`. |
| `$` | `$(targets)`. Resolves selectors (scope-aware) to an array. |
| `sync` | `sync(cb?): Timer`. Runs `cb` on the next engine frame. |
| `keepTime` | `keepTime(fn)`. Wraps a constructor so a recreated animation keeps its time. |
| `clamp`, `round`, `snap`, `wrap` | `clamp(v, min, max)`, `round(v, decimals)`, `snap(v, step \| number[])`, `wrap(v, min, max)`. |
| `mapRange`, `lerp` | `mapRange(v, inLow, inHigh, outLow, outHigh)`, `lerp(a, b, t)`. |
| `damp` | `damp(a, b, deltaTime, factor)`. Frame-rate independent: `lerp(a, b, 1 - exp(-factor * dtMs * .1))`, where `deltaTime` is in `engine.timeUnit`. |
| String formatting | `roundPad(v, n)` returns a string. Also `padStart(v, len, ch)`, `padEnd(…)`. |
| Angles | `degToRad(deg)`, `radToDeg(rad)`. |
| `random`, `createSeededRandom`, `randomPick`, `shuffle` | `random(min = 0, max = 1, decimals = 0)` or `random({ min, max, decimals, seed, perTarget })`. `createSeededRandom(seed)` returns a generator with the same call forms. `randomPick(arr \| string, rng?)`. `shuffle(arr, rng?)`. |
| `parseColor` | `parseColor(str): [r, g, b, a]`. Unsupported strings (named colours, `lab()`) return `[0, 0, 0, 1]`. |
| `stagger` | Also available as `utils.stagger`. |

Chainable forms *(verified)*: calling `clamp`, `round`, `snap`, `wrap`, `lerp`, `damp`, `mapRange`, `roundPad`, `padStart`, `padEnd`, `degToRad` or `radToDeg` with fewer arguments returns a chainable `(v) => result`, for example `utils.clamp(0, 1).mapRange(0, 1, 0, 360).round(0)`. These work well as `modifier`s.

## 9. Scroll: `onScroll()` / `ScrollObserver`

`onScroll(parameters?: ScrollObserverParams): ScrollObserver`. Either link it (`autoplay: onScroll(...)` on an animation, timeline or timer, or `waapi.animate`) or use it on its own for its callbacks.

| Param | Default | Notes |
|---|---|---|
| `container` | `document.body` (= window scrolling) | Pass the scrollable element for inner scrollers. |
| `target` | First DOM target of the linked animation, else `document.body` | **Required** when the linked animation targets a JS object. |
| `axis` | `'y'` | `'x'` for horizontal scrollers. |
| `enter` / `leave` | `'end start'` / `'start end'` | Threshold syntax below. |
| `sync` | `'play pause'` | Sync modes below. |
| `repeat` | `true` | With `false`, the observer reverts itself after its first completion (one-shot reveals). |
| `debug` | `false` | Draws the threshold markers. |

Callbacks: `onEnter`, `onLeave`, `onEnterForward`, `onLeaveForward`, `onEnterBackward`, `onLeaveBackward`, `onUpdate`, `onSyncComplete`, `onResize`, each `(self: ScrollObserver) => any`.

Members:
- Read-only getters: `progress` (0..1, raw, unsmoothed), `scroll` (px), `velocity`, `backward`.
- Bounds: `offsetStart`, `offsetEnd`, `distance`.
- State: `isInView`, `linked`.
- Methods: `link(tickable)`, `refresh()` (call it after layout changes the observer cannot see), `revert()`, `debug()`.

**Threshold syntax.** A string is `'<container> <target>'`. The first word is the **container** position, the second the **target** position. Thresholds are met when those two points coincide.
- Keywords: `top`/`left`/`start` = 0, `bottom`/`right`/`end` = 100%, and `center` = 50%.
- Values can also be numbers (px), units (`'2rem'`, `'10vh'`) or percentages.
- Relative offsets attach to a keyword with `+=`, `-=` or `*=`: `'bottom-=15%'`, `'center+=1em'`, `'top-=100%'`.
- `min`/`max` clamp to the scrollable range: `enter: 'max bottom'`, `leave: 'min top'`.
- Object form: `{ container: 'top', target: 'bottom-=10%' }`.
- A single word or number sets only the container. The target then defaults to `start` for `enter` and `end` for `leave`.

Thresholds were checked in Chrome *(verified)*:
- Section at y=1500, 1000 px tall, viewport 800, with `enter: 'bottom top'` and `leave: 'top bottom'`: scroll range 700–2500, and progress 0.5 at scroll 1600.
- Pinned (sticky) pattern: a 3200 px wrapper with a sticky 100vh child, using `enter: 'top top'` and `leave: 'bottom bottom'`, gives progress 0 to 1 over `wrapperHeight - viewportHeight`. While measuring, the observer temporarily sets sticky ancestors to static and seeks the linked animation to 0.

**Sync modes:**

| `sync` value | Behaviour |
|---|---|
| `'play pause'` (default) | Method names, one called per crossing: `'enter leave'`. The 4-name form is `'enterFwd leaveFwd enterBwd leaveBwd'`, e.g. `'play pause reverse reset'`. With the default, the animation **plays on its own clock** when the target enters *(verified)*. It does not scrub. |
| `true` (or `'linear'`) | Scrub. Linked progress = scroll progress *(verified)*. |
| A number in `0..1` | Smoothed scrub. `.99` is barely smoothed, `.5` catches up in about 1 s, `.1` in about 8 s. Smoothing delays only the animation, never the page scroll. |
| An ease name or function, e.g. `'inOutCirc'` | Scrub with the scroll progress passed through that ease. |

Behaviour of linked and callback-only observers *(verified)*:
- A linked animation stays `paused`. The observer seeks it.
- `onUpdate` fires **every frame while the target is in view**, for about 500 ms after scrolling stops, and once more on leave. It is not change-based, so guard expensive work.
- Reverting the last observer of a container removes its listeners (`scrollContainers.size === 0`).

**Driving JS values (e.g. a Three.js scene).** Option A: link a plain object and read it in `useFrame`. With R3F `frameloop="demand"`, add `onUpdate: () => invalidate()`.

```ts
const scrollState = { p: 0 };
animate(scrollState, {
  p: [0, 1], ease: 'linear', duration: 1000,
  autoplay: onScroll({ target: wrapperEl, enter: 'top top', leave: 'bottom bottom', sync: 0.85 }),
});
// useFrame(() => { group.rotation.y = scrollState.p * Math.PI; });
```

Option B: create `const obs = onScroll({ target: wrapperEl, enter: 'top top', leave: 'bottom bottom' })` with nothing linked. In `useFrame((_, dt) => { p = utils.damp(p, obs.progress, dt * 1000, 0.15) })`, read the raw `obs.progress` and smooth it yourself (frame-rate independent). Revert the observer (or its scope) on unmount.

**No scroll hijacking:**
- Keep native scrolling. `onScroll` only reads scroll positions.
- Never `preventDefault` wheel or touch events, never lock `body` overflow, and never `scrollTo` in response to wheel input.
- Pin with CSS `position: sticky` inside a tall wrapper, and scrub with `sync: true` or light smoothing (`.8`–`.95`).
- For "See how it works" links, use native `el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth' })`.
- Content must stay readable without the scrubbed motion (see reduced motion, §17).

## 10. `createDraggable()`

`createDraggable(target: TargetsParam, parameters?: DraggableParams): Draggable`. The target can be an element or selector, or a **plain JS object**, which is wrapped in an internal proxy that is not rendered.

**Parameters (defaults from the source):**
- **Core:**
  - `trigger`: the element that receives grabs. Default: the target.
  - `container`: a selector, element, `[top, right, bottom, left]` or a function. Default: unbounded.
  - `containerPadding` 0, `containerFriction` .8, `releaseContainerFriction` (= `containerFriction`).
  - `x` / `y`: `true | false | { snap, modifier, mapTo, composition }`. `mapTo` drives another property, e.g. `x: { mapTo: 'rotateY' }`.
  - `snap`, `modifier`.
- **Drag tuning:** `dragSpeed` 1, `dragThreshold` `{ mouse: 3, touch: 7 }`, `scrollSpeed` 1.5, `scrollThreshold` 20.
- **Release:** `minVelocity` 0, `maxVelocity` 50 px/ms, `velocityMultiplier` 1, `releaseMass` 1, `releaseStiffness` 80, `releaseDamping` 20, `releaseEase` (default `outQuint`; pass `spring({...})` for a spring release).
- **Cursor:** `cursor` `{ onHover: 'grab', onGrab: 'grabbing' }`, or `false`.

**Callbacks:** each is `(self: Draggable) => any`: `onGrab`, `onDrag`, `onUpdate` (fires when x/y actually change), `onRelease`, `onSnap`, `onSettle`, `onResize`, `onAfterResize`.

**Methods:** `disable()`, `enable()`, `setX(x, muteUpdate?)`, `setY(y, muteUpdate?)`, `stop()`, `reset()`, `refresh()`, `revert()`, `animateInView(…)`, `scrollInView(…)`.

**Properties:**
- Read/write: `x`, `y`, `progressX`, `progressY`.
- `velocity`: read-only magnitude in px per time unit (px/ms by default).
- `angle`: direction of pointer movement in radians.
- `deltaX`, `deltaY`, `destX`, `destY`.
- `pointer`: an 8-tuple. `[0]`/`[1]` are the current pointer position in the target's parent space, which is client px for a JS-object target.
- State: `grabbed`, `dragged`, `released`, `enabled`, `disabled`.
- Elements: `$target`, `$trigger`, `$container`.

Event and DOM side effects (from the source, *verified* where noted):
- It listens for **mouse and touch events, not Pointer Events**: `mousedown`/`touchstart` on the trigger, and `mousemove`/`mouseup`/`touch*` on `document`.
- `mousedown` calls `stopPropagation()`. Only `<input type="range">` targets are ignored, so **buttons and links inside the trigger can start a grab**. Keep CTAs outside it.
- The trigger gets an inline `touch-action`: `none`, `pan-y` when `y: false`, or `pan-x` when `x: false` *(verified)*. While dragging, the trigger gets `pointer-events: none`, which suppresses the click after release. `selectstart` is prevented and touch scrolling on the trigger is blocked. So do **not** use the R3F `<canvas>`/event source as the trigger if R3F needs pointer events during the drag.
- Grabbing did not scroll the page *(verified)*. Edge auto-scroll needs an explicit element `container` (a scrollable element, or `document.body`). It is off for an array container or no container.

**As an input device for our own physics.** The Draggable reports the gesture, and the simulation owns the motion *(verified in Chrome)*:

```ts
const input = { x: 0, y: 0 };                       // proxy target: Draggable "moves" this, nothing renders it
const trail: Array<[number, number, number]> = [];  // [time ms, clientX, clientY]
const drag = createDraggable(input, {
  trigger: grabEl,                                  // a DOM element over the object (not the canvas)
  y: false,                                         // horizontal swing only → touch-action: pan-y, page still scrolls
  cursor: { onHover: 'grab', onGrab: 'grabbing' },
  onGrab: (self) => { trail.length = 0; sim.grab(self.pointer[0], self.pointer[1]); },
  onDrag: (self) => {
    trail.push([performance.now(), self.pointer[0], self.pointer[1]]);
    if (trail.length > 6) trail.shift();
    sim.pointer(self.pointer[0], self.pointer[1]);  // spring-damper target for the pendulum
  },
  onRelease: (self) => {
    self.stop();                                    // cancels Draggable's own release throw (verified)
    self.reset();                                   // back to x = 0 for the next grab (verified)
    sim.release(velocityFrom(trail));               // your own estimate, px/ms
  },
});
// cleanup: drag.revert() (or the scope's revert)
```

- `self.x`/`self.y` follow the pointer delta since the grab, e.g. a 100 px right / 50 px down drag gives 100/50 *(verified)*. The original object is only written when you use `x: { mapTo: 'x' }, y: { mapTo: 'y' }` *(verified)*.
- An element that must never move: `createDraggable(el, { container: [0, 0, 0, 0], containerFriction: 1 })`. The transform stays `translate(0px, 0px)`, `onUpdate` never fires, and `onDrag` still reports `pointer`, `velocity` and `angle` *(verified)*.
- `x: false, y: false` together are **useless** as input: `onGrab`/`onRelease` fire but `onDrag` never does *(verified)*.
- `velocity` has no sign. It is sampled at most every 17 ms, as the max of the last 3 samples, and resets to 0 when the target settles. With sparse events it often reads **0 at release** *(verified with synthetic events)*. A continuous 7 ms burst released at 0.49 px/ms and threw the proxy about 73 px. So for physics, compute velocity from your own timestamped `pointer` samples. Draggable cannot hit-test 3D geometry. For grabs that must start only on the mesh, use R3F `onPointerDown` (raycast), or position a grab element over the object's projected screen position.
- `onSettle` can fire **before** `onRelease`, once per enabled axis, when there is no throw *(verified)*. Do not rely on their order.

## 11. `createScope()` and the React 19 pattern

`createScope(params?: ScopeParams): Scope`. Parameters: `root` (selector, element, React ref `{ current }` or Angular ref), `defaults` (`DefaultsParams`, active as global defaults while scope code runs) and `mediaQueries` (`Record<name, query>`).

Everything created while scope code runs registers with the scope and is reverted with it: animations, timelines, timers, animatables, draggables, scroll observers, text splitters, layouts and WAAPI animations.

- **Selectors.** They resolve only inside `root` *(verified)*.
- **`root`.** It is read at construction time. Create the scope **inside the effect**. If `ref.current` is still null, the root falls back to `document`.
- **`scope.add(fn)`.** Runs `fn` immediately. `fn` may return a cleanup function.
- **`scope.add('name', fn)`.** Registers `scope.methods.name(...args)`, which runs inside the scope.
- **`scope.addOnce(fn)`.** Not re-run on refresh.
- **`scope.keepTime(fn)`.** Recreates an animation while keeping its time across refreshes.
- **`scope.refresh()`.** Reverts, then re-runs the `add` constructors. It happens automatically when a media query flips, with updated `scope.matches` *(verified)*.
- **`scope.revert()`.** Reverts everything, removes the media query listeners and clears the constructors and methods. A reverted scope cannot be reused.
- **Other members:** `scope.matches`, `scope.data` (free storage), `scope.root`.

StrictMode-safe component. Verified in a real React 19.3 StrictMode build: effect → cleanup → effect, one split with one hidden copy, methods still callable, cleanup on unmount, no errors.

```tsx
import { useLayoutEffect, useRef } from 'react';
import { animate, createScope, createTimeline, splitText, stagger, type Scope } from 'animejs';

export function HeroCopy() {
  const root = useRef<HTMLDivElement>(null);
  const scope = useRef<Scope | null>(null);
  useLayoutEffect(() => {          // layout effect: `from` values land before the first paint (no flash)
    const s = createScope({ root, mediaQueries: { reduceMotion: '(prefers-reduced-motion: reduce)' } });
    s.add(() => {                  // re-runs automatically when the media query changes
      const reduce = s.matches.reduceMotion;
      const split = splitText('.hero-title', { words: { wrap: 'clip' } });
      createTimeline({ defaults: { ease: 'out(3)' } })
        .add(split.words, { y: reduce ? 0 : ['100%', '0%'], opacity: [0, 1], duration: reduce ? 0 : 700, delay: stagger(reduce ? 0 : 60) })
        .add('.hero-cta', { opacity: [0, 1], duration: reduce ? 0 : 400 }, '-=300');
      s.add('pulse', () => animate('.hero-cta', { scale: [1, 1.04, 1], duration: reduce ? 0 : 400 }));
    });
    scope.current = s;
    return () => { s.revert(); scope.current = null; };   // reverts the split text, animations, observers, draggables
  }, []);
  return (
    <div ref={root}>
      <h1 className="hero-title">Every movement tells a story.</h1>
      <button className="hero-cta" onClick={() => scope.current?.methods.pulse?.()}>Explore MoveGuard</button>
    </div>
  );
}
```

Use `useEffect` for animations that do not hide content at mount. Effects run twice under StrictMode, so never create anime.js instances during render or in `useMemo`.

## 12. Text: `splitText()` and `scrambleText()`

`splitText(target: Element | NodeList | string | Element[], params?: TextSplitterParams): TextSplitter`. It splits **only the first matching element**, so use one splitter per element.

**Parameters:**
- `lines`, `words`, `chars`. `words` defaults to **on**, so pass `words: false` to split lines only. Each accepts:
  - `true`;
  - a template string such as `'<span class="w">{value}</span>'` (`{i}` gives the index);
  - `{ class?, wrap?: boolean | 'clip' | 'hidden' | …, clone?: boolean | 'top' | 'bottom' | … }`;
  - a function.
- `accessible` (default `true`), `includeSpaces` (default `false`), `debug`.

**Output:** `lines`, `words` and `chars` are `HTMLElement[]`. The spans carry `data-line`/`data-word`/`data-char` and inline `display: inline-block`. `wrap: 'clip'` adds an outer `overflow: clip` span, useful for reveal masks *(verified)*.

**Methods:**
- `addEffect(fn)`: `fn(splitter)` returns an animation or a cleanup function, and is re-run after every re-split.
- `revert()`: restores the original `innerHTML` *(verified)*.
- `refresh()`.

**Accessibility *(verified)*:**
- **No `aria-label` is added.** With `accessible: true` (the default), anime.js inserts a visually hidden `<span>` holding the original HTML as the first child, and sets `aria-hidden="true"` on every line, word and char span. Screen readers read the intact sentence once.
- The clone duplicates any focusable children, so split only plain text, not links or buttons.

**Lines.** Lines are measured **asynchronously** after `document.fonts.ready` (0 lines right after the call, 3 later, *verified*). They re-split on resize through a ResizeObserver with a 150 ms debounce. Animate lines inside `addEffect` so the animation is rebuilt after each re-split. Words and chars split synchronously.

`scrambleText(params?: ScrambleTextParams)` is a function value assigned to `innerHTML`: `animate('.status', { innerHTML: scrambleText({ text: 'Ready', chars: 'uppercase' }) })`.
- Parameters: `text`, `chars` (named sets `'lowercase' | 'uppercase' | 'numbers' | 'symbols' | 'braille' | 'blocks' | 'shades'` or ranges such as `'A-Z'`), `from`, `reversed`, `cursor`, `perturbation`, `seed`, `override`, `revealRate`, `revealDelay`, `settleRate`, `settleDuration`, `duration`, `delay`, `onChange(text, progress)`.
- It rewrites the real text, so assistive tech may read the intermediate scrambled text. Use it only on short decorative labels, and skip it under reduced motion (set the final text instead). Its runtime output was not tested here.

## 13. SVG: `svg.createDrawable`, `svg.morphTo`, `svg.createMotionPath`

- **`createDrawable(selector, start = 0, end = 0): DrawableSVGGeometry[]`.**
  - It returns proxies that accept a `draw: '<start> <end>'` attribute (fractions 0..1) and sets `pathLength="1000"`.
  - **The stroke is hidden immediately**, because the default is `'0 0'` *(verified)*. Use `createDrawable(el, 0, 1)` for a visible start, or set `draw` to `'0 1'` under reduced motion.
  - Example: `animate(line, { draw: ['0 0', '0 1'], ease: 'inOutQuad' })`.
- **`morphTo(path2, precision?): FunctionValue`.** Use it as `animate('#a', { d: svg.morphTo('#b') })`. `points` also works for polygons. I only checked that it returns a function, not the visual result.
- **`createMotionPath(path, offset?)`.** Returns `{ translateX, translateY, rotate }` function values. Spread them into `animate()`: `animate('.marker', { ...svg.createMotionPath('#track'), ease: 'linear' })`. At the end of a path, `#c` ended at `translate(190px, 90px) rotate(23.96deg)` *(verified)*.

## 14. Layout: `createLayout()`

In v5 the layout module is **AutoLayout**: FLIP-style animation between two DOM/CSS layout states, such as display/flex/grid changes, reordering, entering and leaving elements, and moves to a new parent. It works on HTML only (not SVG).

`createLayout(root, params?: AutoLayoutParams): AutoLayout`. Defaults:
- `duration` 350, `ease` `'inOut(3.5)'`, `children` `'*'`.
- `enterFrom`/`leaveTo`/`swapAt`: `{ opacity: 0 }`.
- Interpolated properties: `opacity`, `fontSize`, `color`, `backgroundColor`, `borderRadius`, `border`, `filter`, `clipPath`, plus `properties`. Position and size go through transforms.

There are two ways to run it:
- `layout.update((layout) => mutate(), params?)`, which returns a `Timeline` *(verified)*.
- `layout.record()`, then mutate, then `layout.animate(params?)`.

While it runs, the root has the class `is-animated`, and elements get `data-layout-id`.

Gotchas from the docs:
- `enterFrom`/`leaveTo`/`swapAt` need a full `transform: 'scale(0)'` (shorthands like `scale`/`x` do not work).
- The root's own position never animates. Wrap it if it has to move.
- Animating `fontSize` with size changes can rewrap text. Use `white-space: nowrap`.

## 15. WAAPI: `waapi.animate()`

`waapi.animate(targets: DOMTargetsParam, params: WAAPIAnimationParams): WAAPIAnimation`. It uses the browser's Web Animations API with anime.js conveniences:
- multiple targets
- individual transforms (`x`, `rotate`)
- default units
- function values and per-property parameters
- `ease` as anime.js names or functions, including `spring()`, converted to CSS `linear()`
- `loop` (repeat count) / `alternate` / `reversed` / `autoplay` (including `onScroll`) / `persist`
- `onComplete`, `then()`

Methods are like §3, plus `commitStyles()`. `.animations` holds the native `Animation` objects *(verified)*. `waapi.convertEase(fn, samples = 100)` returns a CSS `linear(...)` string; `(t) => t * t` with 5 samples gave `linear(0, 0.04, 0.16, 0.36, 0.64, 1)` *(verified)*.

The docs recommend WAAPI for transform/opacity UI while the main thread is busy (e.g. during pose inference in the app) and for complex CSS values. Use `animate()` for JS objects, canvas/WebGL, SVG attributes, more than about 500 targets, complex timelines or keyframes, and richer callbacks.

## 16. Three.js adapter (`animejs/adapters/three`)

```ts
import 'animejs/adapters/three';   // once (side effect). Registers for every animate()/utils.set() call. Needs three >= 0.150 (we use 0.187)
```

Without this import, `animate(mesh, { x: 2 })` silently writes `mesh.x` and nothing moves *(verified)*. Animating `mesh.position` / `mesh.rotation` directly (plain fields, rotation in radians) works with or without the adapter.

**Object3D properties:**
- `x`/`y`/`z` (position); `rotateX/Y/Z` in **degrees**, written to `rotation.x/y/z` (requires Euler order `'XYZ'`); `scale` (uniform) and `scaleX/Y/Z`.
- `opacity`: writes `material.opacity` and needs `material.transparent = true`. On a `Group` it is stored and does not fade the children.
- `color` (`material.color`, or `light.color` for lights), `visible`, `groundColor` (HemisphereLight), `background` (Scene).
- Camera `fov`, `aspect`, `near`, `far`, `zoom` (and `left`/`right`/`top`/`bottom` for orthographic cameras), which auto-call `updateProjectionMatrix()`. Also `focalLength`.
- Audio `volume` (and `refDistance`, `rolloffFactor`, `maxDistance`); `skewX/Y/Z`, `transformOriginX/Y/Z` and `transformOrigin: 'x y z'`.

**Auto-resolved names:**
- Any numeric or boolean field (`intensity`, `metalness`, `roughness`, `emissiveIntensity`, …) and any `Color` field (`emissive`).
- A vector axis written as base name + `X`/`Y`/`Z`/`W`: `positionZ`, `normalScaleX`, texture `offsetX`.
- `ShaderMaterial` **uniforms by name** (`uTime`, a colour uniform such as `uTint`, `uOffsetY` for a Vector2 uniform) and TSL `UniformNode` slots (`colorNode`, `offsetNodeY`). A bare `uniform(…)` node uses `value`/`color`/`x`…`w`.
- Angle-named scalars (`angle`, `rotation`) are in degrees.
- Names that are not found on the mesh fall through to `mesh.material` (all materials of an array). Shared materials therefore change for every mesh that uses them, so clone them to animate one mesh.
- Not supported: Texture/Matrix3/Matrix4 uniforms, `UniformArrayNode`, `BufferNode`.

**Auto-hide:** `opacity` or `scale` reaching 0 sets `visible = false`, and a value above 0 shows the object again (only through `animate()`/`utils.set()`).

**Instanced meshes:** `getInstances(instancedOrBatchedMesh)` returns per-instance targets (`x`, `y`, `z`, `rotate*`, `scale*`, `color`); their `opacity` writes the shared material. `commitChanges(mesh)` flushes them before you read `instanceMatrix` *(verified)*.

**Verified in Node** with three 0.187: `rotateY: 90` gives 1.5708 rad; uniform, camera `fov` and light writes work; `revert()` restores the original values.

anime.js **does not render**. R3F `frameloop="always"` picks up changes automatically; with `"demand"`, call `invalidate()` from `onUpdate`; with `"never"`, you render yourself. Keep a single `three` copy (duplicates are silently skipped), and do not also drive the same field from a changing React prop.

```tsx
function Pulse() {
  const ref = useRef<Mesh>(null);
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    const mesh = ref.current; if (!mesh) return;
    (mesh.material as MeshStandardMaterial).transparent = true;
    const anim = animate(mesh, { rotateY: 360, y: [0.2, 0], scale: [0.9, 1], opacity: [0, 1], emissiveIntensity: [0, 0.6],
      duration: 1200, ease: 'out(3)', onUpdate: () => invalidate() });
    return () => { anim.revert(); };
  }, [invalidate]);
  return <mesh ref={ref}><sphereGeometry args={[1, 32, 16]} /><meshStandardMaterial color="#cccccc" /></mesh>;
}
```

For values that change every frame (e.g. the pendulum), write the fields in `useFrame`. Use anime.js for discrete transitions such as appear/dissolve uniforms and accent colours.

## 17. Engine, global settings, reduced motion

`engine` (a `Clock` subclass):
- `timeUnit` `'ms' | 's'`. Keep `'ms'`, since it changes how every duration is read. `speed` is the global playback rate, `fps` defaults to 240 (the max), and `precision` is 4 decimals in CSS strings.
- `pauseOnDocumentHidden` (default `true`): `visibilitychange` pauses and resumes the engine. `resume()` re-bases every running timer (`resetTime()`).
- `useDefaultMainLoop` (default `true`) together with `update(time?)`, to drive the engine from your own loop.
- `pause()` / `resume()`. In v5, `pause()` also freezes draggables and scroll sync.
- `defaults`: the mutable global defaults, `{ duration: 1000, ease: 'out(2)', delay: 0, loop: 0, autoplay: true, frameRate: 240, playbackRate: 1, composition: replace, … }`.

`globals` and `version` are exported too. Prefer `engine`.

A custom main loop (`engine.useDefaultMainLoop = false` with `engine.update(performance.now())` in `useFrame`) stops **all** anime.js animations, DOM ones included, whenever that loop stops. Keep the default rAF loop on our pages. anime.js and R3F each run their own rAF callback, so an anime.js-driven value can be one frame late in a render (about 16 ms). That is fine for UI.

**Reduced-motion strategy.** WCAG requires it, and so does our design system.
1. Use a scope with `mediaQueries: { reduceMotion: '(prefers-reduced-motion: reduce)' }` and branch on `scope.matches.reduceMotion`: use `duration: 0` / `delay: 0`, skip `loop: true` idle animations, set final states with `utils.set`, skip `scrambleText`, and call `createDrawable(el, 0, 1)` (drawn). The scope refreshes itself when the user changes the setting.
2. Scroll-linked sections. Do not scrub transforms or parallax. Show static or final states, or instant reveals. The content must be complete without the motion.
3. Draggable stays usable because it is user-initiated. Drop release throws and bounces (`self.stop()` in `onRelease`) and use critically damped motion in the simulation.
4. Do **not** use `engine.pause()` or `engine.speed` as a reduced-motion switch. They freeze draggables, scroll sync and every UI transition.
5. Outside React, read `matchMedia('(prefers-reduced-motion: reduce)')` and listen for `change`.

## 18. Gotchas

**Easing and timing:**
- String eases `'steps(4)'`, `'cubicBezier(…)'`, `'linear(…)'`, `'irregular(…)'` and unknown names play as **linear** with no warning *(verified)*.
- `spring()` overrides `duration` *(verified)*.
- `duration` is read-only, so use `stretch()`.
- `then()` never settles after `cancel()`, `revert()` or `pause()` *(verified)*.

**Scope and React:**
- The scope root is resolved at construction, and selectors only match inside it. Create scopes in effects, after mount.
- `self` in `scope.add((self) => …)` is typed `Scope | undefined` under `strict`. Use the outer `s` as in §11.
- `from` values are applied at creation *(verified)*. Use `useLayoutEffect` for entrance animations to avoid a painted frame of the final state.

**Text and SVG:**
- `splitText` splits only the first match. Line splits are async and re-split on resize, so use `addEffect`.
- The accessible clone duplicates focusable children. `createDrawable` hides the stroke immediately (`'0 0'`).

**Scroll:**
- The default `sync` is `'play pause'`, which plays rather than scrubs. An observer linked to a JS object needs an explicit `target`.
- `onUpdate` fires every frame while the target is in view.

**Draggable:**
- It uses mouse and touch events, and ignores only range inputs on grab. During a drag it sets inline `touch-action`, `pointer-events: none` and `z-index`.
- `velocity` is an unsigned magnitude that is often 0 at release.
- Calling `revert()` during an active touch drag leaves its scroll-blocking touch listeners on the trigger, so the page can no longer scroll. Call `handleUp()` first while `grabbed` (see `apps/landing/src/hero/drag.ts`).
- Browsers send compatibility mouse events after a touch tap, which start a second grab. Ignore mouse presses shortly after a touch.
- In jsdom, `requestAnimationFrame` timestamps come from a different clock and stall the engine; `apps/landing/src/hero/drag.test.ts` works around it with `vi.hoisted`.

**Three.js adapter:** forgetting the import does nothing and raises no error; opacity needs `transparent`; shared materials change together; Group opacity does nothing; keep a single three copy.

**Composition and muting:**
- Default `'replace'` composition cancels older animations of the same target and property, possibly a whole older timeline *(verified)*. To layer an idle motion with an interaction, use `composition: 'blend'` on both.
- `muted: true` disables writes as well as callbacks *(verified)*.

**Engine:** the engine pauses on hidden tabs, so timers stop too. `resume()` re-bases them, but still clamp `deltaTime` in physics loops.

## 19. Verification log and unverified items

Scratch files are in `.agent-builds/research-anime/`.

| Check | Command | Result |
|---|---|---|
| Export list | `node -e "import('animejs').then(m=>console.log(Object.keys(m).sort().join(' ')))"` | The §1 list. `version` = `5.0.1`. |
| utils, plain objects, timelines, easings, engine | `node .agent-builds/research-anime/node-check.mjs`, `node-check-2.mjs`, `node-check-3.mjs` | Values match the doc. |
| Three adapter | `node .agent-builds/research-anime/node-check-three.mjs` | Pass. |
| DOM behaviour in headless Chrome (playwright-core) | `node .agent-builds/research-anime/browser-check.mjs` and `browser-check-2.mjs` … `-7.mjs` | Draggable, splitText, onScroll, Scope/media queries, SVG, WAAPI, layout, CSS variables. Saved outputs: `browser-check.out.json`, `browser-check-3.out.txt`. |
| React 19.3 StrictMode | Vite dev-mode build in `react-strict/`, loaded by `react-strict-check.mjs` | Pass in both reduced-motion modes. |
| Types | `npx tsc -p .agent-builds/research-anime/tsconfig.scope.json` over `doc-examples.tsx` (every code block in this doc, verbatim), `examples.tsx` (extra API usage, including three/R3F) and `type-names.ts` (every type name listed in §1) | 0 errors. |

**Not verified:**
- Real touch, pen or trackpad input on Draggable (only synthetic mouse events).
- The visual output of `morphTo`.
- The runtime output of `scrambleText` (types only).
- `layout.record()`/`animate()` beyond a smoke test of `update()`.
- TSL/WebGPU uniform-node paths (read from the source only).
- The frame ordering between the anime.js and R3F rAF callbacks (reasoned, not measured).
- How 5.0.1 differs from 5.0.0 (it has no changelog).
