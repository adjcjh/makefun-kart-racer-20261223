// Sunpetal Circuit: the closed-loop track Comet Kart Cup races on.
//
// The centre line is a Catmull-Rom spline through hand-placed control points,
// sampled once into evenly indexed points with tangents, normals, curvature
// and cumulative arc length. Everything else (grid slots, item rows, boost
// pads, AI racing lines, the minimap, off-track tests) is expressed in
// "s along the track, lateral offset from the centre" coordinates and
// converted through pointAt().

export const TRACK_WIDTH = 176;
export const HALF_WIDTH = TRACK_WIDTH / 2;
export const TOTAL_LAPS = 3;

// Control points, counter-clockwise from the start straight along the south
// edge. The shape mixes a long start straight, a fast eastern sweep, a tight
// north-east hairpin, a dipping northern esses and a western climb home.
const CONTROL_POINTS = [
  [-950, 470], [-420, 545], [180, 530], [720, 445], [1030, 190],
  [940, -160], [1010, -520], [640, -760], [190, -585], [-140, -815],
  [-610, -745], [-930, -430], [-730, -90], [-1040, 180],
];

const SAMPLE_COUNT = 900;

function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return [
    0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t
      + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2
      + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
    0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t
      + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2
      + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
  ];
}

function buildSamples() {
  const n = CONTROL_POINTS.length;
  const perSegment = Math.floor(SAMPLE_COUNT / n);
  const raw = [];
  for (let i = 0; i < n; i++) {
    const p0 = CONTROL_POINTS[(i + n - 1) % n];
    const p1 = CONTROL_POINTS[i];
    const p2 = CONTROL_POINTS[(i + 1) % n];
    const p3 = CONTROL_POINTS[(i + 2) % n];
    for (let j = 0; j < perSegment; j++) raw.push(catmullRom(p0, p1, p2, p3, j / perSegment));
  }
  const samples = raw.map(([x, y], i) => {
    const prev = raw[(i + raw.length - 1) % raw.length];
    const next = raw[(i + 1) % raw.length];
    let tx = next[0] - prev[0];
    let ty = next[1] - prev[1];
    const len = Math.hypot(tx, ty) || 1;
    tx /= len; ty /= len;
    return { x, y, tx, ty, nx: -ty, ny: tx, s: 0, curvature: 0 };
  });
  let total = 0;
  for (let i = 0; i < samples.length; i++) {
    const a = samples[i];
    const b = samples[(i + 1) % samples.length];
    a.s = total;
    total += Math.hypot(b.x - a.x, b.y - a.y);
  }
  // Curvature: heading change over a short window, smoothed, so the AI can
  // brake for corners and the renderer can place tyre stacks on the outside.
  const m = samples.length;
  for (let i = 0; i < m; i++) {
    const before = samples[(i + m - 14) % m];
    const after = samples[(i + 14) % m];
    const cross = before.tx * after.ty - before.ty * after.tx;
    const dot = before.tx * after.tx + before.ty * after.ty;
    samples[i].curvature = Math.atan2(cross, dot);
  }
  return { samples, totalLength: total };
}

const built = buildSamples();
export const samples = built.samples;
export const totalLength = built.totalLength;

// The start/finish line sits on the southern straight, a little east of the
// western climb, so the grid forms up behind it on a wide, flat piece of road.
export const startS = nearestSampleS(-260, 545);

function nearestSampleS(x, y) {
  let best = 0;
  let bestDist = Infinity;
  for (let i = 0; i < samples.length; i++) {
    const d = (samples[i].x - x) ** 2 + (samples[i].y - y) ** 2;
    if (d < bestDist) { bestDist = d; best = i; }
  }
  return samples[best].s;
}

export function wrapS(s) {
  return ((s % totalLength) + totalLength) % totalLength;
}

// Shortest signed distance along the track from a to b (positive = b ahead).
export function sDelta(a, b) {
  let d = wrapS(b) - wrapS(a);
  if (d > totalLength / 2) d -= totalLength;
  if (d < -totalLength / 2) d += totalLength;
  return d;
}

function sampleIndexAt(s) {
  const wrapped = wrapS(s);
  let lo = 0;
  let hi = samples.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (samples[mid].s <= wrapped) lo = mid; else hi = mid - 1;
  }
  return lo;
}

// World position at arc length s, shifted `lateral` units along the normal
// (positive lateral is left of the direction of travel). Also returns the
// heading and curvature there, interpolated between the two nearest samples.
export function pointAt(s, lateral = 0) {
  const i = sampleIndexAt(s);
  const a = samples[i];
  const b = samples[(i + 1) % samples.length];
  const segLen = (i === samples.length - 1 ? totalLength - a.s : b.s - a.s) || 1;
  const t = Math.min(1, Math.max(0, (wrapS(s) - a.s) / segLen));
  const x = a.x + (b.x - a.x) * t;
  const y = a.y + (b.y - a.y) * t;
  let tx = a.tx + (b.tx - a.tx) * t;
  let ty = a.ty + (b.ty - a.ty) * t;
  const tl = Math.hypot(tx, ty) || 1;
  tx /= tl; ty /= tl;
  return {
    x: x - ty * lateral,
    y: y + tx * lateral,
    tx, ty,
    heading: Math.atan2(ty, tx),
    curvature: a.curvature + (b.curvature - a.curvature) * t,
    index: i,
  };
}

// Nearest centre-line point to a world position. Searches a window around the
// caller's hint index first (karts move continuously), widening to a full
// scan only when the window result looks implausibly far away.
export function nearestOnTrack(x, y, hintIndex = 0) {
  const m = samples.length;
  let best = hintIndex;
  let bestDist = Infinity;
  const scan = (from, to) => {
    for (let k = from; k <= to; k++) {
      const i = ((k % m) + m) % m;
      const d = (samples[i].x - x) ** 2 + (samples[i].y - y) ** 2;
      if (d < bestDist) { bestDist = d; best = i; }
    }
  };
  scan(hintIndex - 70, hintIndex + 70);
  if (bestDist > 420 * 420) scan(0, m - 1);
  const p = samples[best];
  const dx = x - p.x;
  const dy = y - p.y;
  return {
    index: best,
    s: p.s,
    lateral: dx * p.nx + dy * p.ny,
    distance: Math.sqrt(bestDist),
    heading: Math.atan2(p.ty, p.tx),
    curvature: p.curvature,
  };
}

export function distanceToTrack(x, y) {
  let best = Infinity;
  for (let i = 0; i < samples.length; i += 5) {
    const d = (samples[i].x - x) ** 2 + (samples[i].y - y) ** 2;
    if (d < best) best = d;
  }
  return Math.sqrt(best);
}

// Item-box rows: three boxes across the road, six times a lap, so a racer
// who missed one row never waits long for the next chance at an item.
export const itemRows = [0.06, 0.21, 0.37, 0.52, 0.68, 0.85].map((f) => ({
  s: wrapS(startS + f * totalLength),
  lanes: [-54, 0, 54],
}));

// Boost pads come in pairs on corner exits, rewarding the wide line.
export const boostPads = [0.155, 0.45, 0.62, 0.93].flatMap((f) => [-42, 42].map((lane) => {
  const s = wrapS(startS + f * totalLength);
  const p = pointAt(s, lane);
  return { s, lane, x: p.x, y: p.y, heading: p.heading };
}));

// The dirt shortcut: a narrow ribbon cutting the inside of the north-east
// hairpin. It saves roughly a kart-length of road per use but is narrower
// than the asphalt, surfaced in loose dirt, and easy to overshoot into the
// grass — a line worth learning, not a free win. Sampled as a quadratic
// curve between two points on the centre line, bowed toward the infield.
export const shortcut = (() => {
  const aS = wrapS(startS + 0.318 * totalLength);
  const bS = wrapS(startS + 0.428 * totalLength);
  const a = pointAt(aS, -18);
  const b = pointAt(bS, 18);
  const midX = (a.x + b.x) / 2;
  const midY = (a.y + b.y) / 2;
  const ctrlX = midX + (0 - midX) * 0.22;
  const ctrlY = midY + (-120 - midY) * 0.22;
  const points = [];
  for (let i = 0; i <= 40; i++) {
    const t = i / 40;
    const u = 1 - t;
    points.push({
      x: u * u * a.x + 2 * u * t * ctrlX + t * t * b.x,
      y: u * u * a.y + 2 * u * t * ctrlY + t * t * b.y,
    });
  }
  return { aS, bS, points, width: 104 };
})();

// Distance from a world point to the shortcut ribbon's centre curve.
export function shortcutDistance(x, y) {
  let best = Infinity;
  for (const p of shortcut.points) {
    const d = (p.x - x) ** 2 + (p.y - y) ** 2;
    if (d < best) best = d;
  }
  return Math.sqrt(best);
}

// ---- Scenery (seeded, so every load plants the same forest) ----

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildScenery() {
  const rng = mulberry32(20261223);
  const trees = [];
  for (let tries = 0; tries < 2600 && trees.length < 340; tries++) {
    const x = -1500 + rng() * 3000;
    const y = -1180 + rng() * 2050;
    if (distanceToTrack(x, y) < HALF_WIDTH + 46) continue;
    trees.push({ x, y, r: 17 + rng() * 22, hue: rng(), pine: rng() < 0.42 });
  }
  const flowers = [];
  for (let tries = 0; tries < 900 && flowers.length < 130; tries++) {
    const x = -1400 + rng() * 2800;
    const y = -1100 + rng() * 1900;
    if (distanceToTrack(x, y) < HALF_WIDTH + 16) continue;
    flowers.push({ x, y, r: 5 + rng() * 9, hue: rng() });
  }
  // Tyre stacks guard the outside of the sharpest corners.
  const tyres = [];
  for (let i = 0; i < samples.length; i += 13) {
    const p = samples[i];
    if (Math.abs(p.curvature) < 0.38) continue;
    const side = p.curvature > 0 ? -1 : 1;
    tyres.push({
      x: p.x + p.nx * side * (HALF_WIDTH + 38),
      y: p.y + p.ny * side * (HALF_WIDTH + 38),
      r: 12,
    });
  }
  // Grandstand and banner poles along the start straight, south side.
  const stand = pointAt(startS + 40, -(HALF_WIDTH + 120));
  const banners = [];
  for (let d = -330; d <= 330; d += 110) {
    const p = pointAt(startS + d, HALF_WIDTH + 34);
    banners.push({ x: p.x, y: p.y, heading: p.heading });
  }
  return { trees, flowers, tyres, stand, banners };
}

export const scenery = buildScenery();

// World bounds, used by the minimap and the grass painter.
export const worldBounds = (() => {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of samples) {
    minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
  }
  return { minX: minX - 260, minY: minY - 260, maxX: maxX + 260, maxY: maxY + 260 };
})();
