/**
 * Precomputed dot-matrix choreography for the ThemeToggle thumb (DESIGN_SYSTEM §7, MASTER_PROMPT Part 13).
 *
 * Every dot has four poses: moon (dark theme) → scatter (swirl) → sunrise (half disc over a horizon row) → sun
 * (light theme). Poses are polar (`a` angle in degrees, clockwise on screen; `r` radius in thumb radii), so the
 * browser interpolates along arcs and the dots swirl instead of sliding in straight lines. Angles are unwrapped
 * per dot so consecutive poses always turn the intended way. Pure TypeScript: no DOM, deterministic, computed once.
 */

export interface DotPose {
  /** Polar angle in degrees (unwrapped, clockwise on screen). */
  a: number;
  /** Distance from the thumb centre in thumb radii (0 to ~0.84). */
  r: number;
  /** Dot scale relative to the base dot size. */
  s: number;
  /** Opacity 0 to 1. */
  o: number;
}

export interface DotPlan {
  count: number;
  moon: DotPose[];
  scatter: DotPose[];
  sunrise: DotPose[];
  sun: DotPose[];
  /** Per-dot start offset as a fraction 0..1 of the stagger window. */
  stagger: number[];
}

/** Number of dots in every pose (29 disc + 16 long-ray + 8 short-ray dots form the sun). */
export const DOT_COUNT = 53;

/** Dots stay inside this radius so they never touch the thumb rim. */
const USABLE_RADIUS = 0.84;

interface Pt {
  x: number;
  y: number;
  s: number;
}

function gridPoints(spacing: number, include: (x: number, y: number) => boolean, scale = 1): Pt[] {
  const pts: Pt[] = [];
  const n = Math.ceil(1.2 / spacing);
  for (let j = -n; j <= n; j++) {
    for (let i = -n; i <= n; i++) {
      const x = i * spacing;
      const y = j * spacing;
      if (x * x + y * y <= USABLE_RADIUS * USABLE_RADIUS + 1e-9 && include(x, y)) pts.push({ x, y, s: scale });
    }
  }
  return pts;
}

function inCircle(x: number, y: number, cx: number, cy: number, r: number): boolean {
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r + 1e-9;
}

function polarPoint(radius: number, degrees: number, s: number, cx = 0, cy = 0): Pt {
  const t = (degrees * Math.PI) / 180;
  return { x: cx + radius * Math.cos(t), y: cy + radius * Math.sin(t), s };
}

/** Crescent (outer disc minus an offset disc, opening to the upper right) plus small star dots. */
export function moonPoints(): Pt[] {
  const crescent = gridPoints(
    0.125,
    (x, y) => inCircle(x, y, -0.1, 0.06, 0.66) && !inCircle(x, y, 0.2, -0.2, 0.54),
    0.92,
  );
  // Stars sit in the open sky of the crescent, clear of its two tips (about (0.54, 0.22) and (-0.17, -0.6)).
  const stars: Pt[] = [
    { x: 0.46, y: -0.48, s: 1.05 },
    { x: 0.7, y: -0.12, s: 0.7 },
    { x: 0.12, y: -0.72, s: 0.58 },
    { x: 0.24, y: -0.26, s: 0.5 },
    { x: 0.74, y: 0.26, s: 0.5 },
    { x: 0.5, y: -0.2, s: 0.4 },
  ];
  return [...crescent, ...stars];
}

/** Half sun over a horizon row, short rays above, one reflection row below. */
export function sunrisePoints(): Pt[] {
  const g = 0.13;
  const horizonY = 0.2;
  const discCy = horizonY - g * 0.4;
  const half = gridPoints(g, (x, y) => y < horizonY - g * 0.9 && inCircle(x, y, 0, discCy, 0.58));
  const horizon: Pt[] = [];
  for (let i = -6; i <= 6; i++) horizon.push({ x: i * g, y: horizonY, s: 0.95 });
  const rays: Pt[] = [];
  for (let k = 1; k <= 5; k++) rays.push(polarPoint(0.74, 180 + k * 30, 0.8, 0, discCy));
  const reflection: Pt[] = [];
  for (let i = -4; i <= 4; i++) reflection.push({ x: i * g, y: horizonY + g * 1.3, s: i % 2 === 0 ? 0.7 : 0.55 });
  return [...half, ...horizon, ...rays, ...reflection];
}

/** Dot-matrix sun disc with eight long rays (two dots) and eight short rays (one dot). */
export function sunPoints(): Pt[] {
  const disc = gridPoints(0.14, (x, y) => x * x + y * y <= 0.42 * 0.42 + 1e-9);
  const rays: Pt[] = [];
  for (let k = 0; k < 8; k++) {
    rays.push(polarPoint(0.62, k * 45, 0.9), polarPoint(0.8, k * 45, 0.78));
  }
  for (let k = 0; k < 8; k++) rays.push(polarPoint(0.69, k * 45 + 22.5, 0.62));
  return [...disc, ...rays];
}

/** Small deterministic PRNG (mulberry32) so the scatter is identical on every load. */
function seededRandom(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t = (t + 0x6d2b79f5) >>> 0;
    let x = Math.imul(t ^ (t >>> 15), 1 | t);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

/** Optimal assignment (Hungarian / Kuhn-Munkres, O(n³)). Returns, for each row, the assigned column. */
export function solveAssignment(cost: number[][]): number[] {
  const n = cost.length;
  const u = new Array<number>(n + 1).fill(0);
  const v = new Array<number>(n + 1).fill(0);
  const p = new Array<number>(n + 1).fill(0);
  const way = new Array<number>(n + 1).fill(0);
  for (let i = 1; i <= n; i++) {
    p[0] = i;
    let j0 = 0;
    const minv = new Array<number>(n + 1).fill(Number.POSITIVE_INFINITY);
    const used = new Array<boolean>(n + 1).fill(false);
    do {
      used[j0] = true;
      const i0 = p[j0];
      let delta = Number.POSITIVE_INFINITY;
      let j1 = 0;
      for (let j = 1; j <= n; j++) {
        if (used[j]) continue;
        const cur = cost[i0 - 1][j - 1] - u[i0] - v[j];
        if (cur < minv[j]) {
          minv[j] = cur;
          way[j] = j0;
        }
        if (minv[j] < delta) {
          delta = minv[j];
          j1 = j;
        }
      }
      for (let j = 0; j <= n; j++) {
        if (used[j]) {
          u[p[j]] += delta;
          v[j] -= delta;
        } else {
          minv[j] -= delta;
        }
      }
      j0 = j1;
    } while (p[j0] !== 0);
    do {
      const j1 = way[j0];
      p[j0] = p[j1];
      j0 = j1;
    } while (j0);
  }
  const assignment = new Array<number>(n);
  for (let j = 1; j <= n; j++) assignment[p[j] - 1] = j - 1;
  return assignment;
}

const toDegrees = (rad: number) => (rad * 180) / Math.PI;

function polarOf(pt: { x: number; y: number }): { a: number; r: number } {
  return { a: toDegrees(Math.atan2(pt.y, pt.x)), r: Math.hypot(pt.x, pt.y) };
}

function cartesian(a: number, r: number): { x: number; y: number } {
  const t = (a * Math.PI) / 180;
  return { x: r * Math.cos(t), y: r * Math.sin(t) };
}

/** Picks `target + 360k` so that the turn from `from` lies within (bias - 180, bias + 180]. */
function unwrapAngle(target: number, from: number, bias: number): number {
  let delta = target - from - bias;
  delta -= 360 * Math.ceil((delta - 180) / 360);
  return from + bias + delta;
}

/**
 * Moves every dot of `prev` to a slot of `next`, minimising the squared distance from where the dot would be after
 * turning `bias` degrees further (keeps the swirl going one way). Returns the poses in `prev` order.
 */
function morph(prev: DotPose[], next: Pt[], bias: number): DotPose[] {
  const predicted = prev.map((pose) => cartesian(pose.a + bias, pose.r));
  const cost = predicted.map((p) => next.map((q) => (p.x - q.x) ** 2 + (p.y - q.y) ** 2));
  const assignment = solveAssignment(cost);
  return prev.map((pose, i) => {
    const target = next[assignment[i]];
    const polar = polarOf(target);
    // A dot that lands on the centre keeps turning with the swirl rather than snapping to atan2(0, 0).
    const a = polar.r < 0.02 ? pose.a + bias : unwrapAngle(polar.a, pose.a, bias);
    return { a, r: polar.r, s: target.s, o: 1 };
  });
}

function assertCount(name: string, pts: Pt[]): void {
  if (pts.length !== DOT_COUNT) throw new Error(`ThemeToggle ${name} pattern has ${pts.length} dots, expected ${DOT_COUNT}`);
}

function computePlan(): DotPlan {
  const moonPts = moonPoints();
  const sunrisePts = sunrisePoints();
  const sunPts = sunPoints();
  assertCount('moon', moonPts);
  assertCount('sunrise', sunrisePts);
  assertCount('sun', sunPts);

  // Order dots by angle around the crescent so the stagger runs along the moon like a wave.
  const ordered = moonPts
    .map((pt) => ({ pt, polar: polarOf(pt) }))
    .sort((p, q) => ((p.polar.a + 270) % 360) - ((q.polar.a + 270) % 360));
  const moon: DotPose[] = ordered.map(({ pt, polar }) => ({ a: polar.a, r: polar.r, s: pt.s, o: 1 }));

  // Scatter: a clockwise vortex ring (polar offsets), deterministic jitter.
  const rand = seededRandom(0x6d67);
  const scatter: DotPose[] = moon.map((pose) => ({
    a: pose.a + 95 + rand() * 190,
    r: 0.36 + rand() * 0.46,
    s: 0.75 + rand() * 0.4,
    o: 0.85 + rand() * 0.15,
  }));

  const sunrise = morph(scatter, sunrisePts, 45);
  const sun = morph(sunrise, sunPts, 25);
  const stagger = moon.map((_, i) => i / (DOT_COUNT - 1));
  return { count: DOT_COUNT, moon, scatter, sunrise, sun, stagger };
}

let cached: DotPlan | null = null;

/** The choreography, computed on first use and cached (deterministic). */
export function getDotPlan(): DotPlan {
  if (!cached) cached = computePlan();
  return cached;
}
