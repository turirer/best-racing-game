// Track definitions and geometry for Apex Circuit GP.
// A track is a closed Catmull-Rom loop through control points, sampled into
// a centerline. Each sample carries its tangent, normal, curvature and the
// fastest speed a car should carry through it, so both the AI drivers and
// the off-road test read from the same table.

export const ROAD_HALF = 47; // half the road width in world pixels

const TRACK_DEFS = [
  {
    id: 'sunset',
    name: 'Sunset Loop',
    tagline: 'Fast sweepers and one brave hairpin',
    sky: '#2b1d3a',
    grass: '#2e6b34',
    grassDark: '#265c2c',
    points: [
      [620, 1620], [1250, 1680], [1850, 1600], [2200, 1320], [2120, 980],
      [1760, 800], [1880, 480], [1520, 290], [1040, 340], [800, 600],
      [980, 910], [660, 1110], [450, 1380],
    ],
  },
  {
    id: 'harbor',
    name: 'Harbor Hairpins',
    tagline: 'Tight, technical, all elbows',
    sky: '#12262e',
    grass: '#2a5d3f',
    grassDark: '#214d34',
    points: [
      [520, 1520], [1120, 1580], [1520, 1310], [1210, 1040], [1560, 790],
      [1920, 900], [2070, 590], [1710, 340], [1240, 440], [900, 300],
      [610, 560], [810, 870], [510, 1110], [430, 1360],
    ],
  },
];

export const TRACKS = TRACK_DEFS;

function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return [
    0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
    0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
  ];
}

/** Small seeded RNG so trackside dressing is identical on every load. */
export function seededRng(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Build the sampled centerline for a track definition.
 * Returns samples [{x, y, tx, ty, nx, ny, angle, speedLimit}], the sample
 * spacing ds, the total length and the world bounds.
 */
export function buildTrack(def, seed = 7) {
  const pts = def.points;
  const n = pts.length;
  const raw = [];
  const perSegment = 26;
  for (let i = 0; i < n; i += 1) {
    const p0 = pts[(i - 1 + n) % n];
    const p1 = pts[i];
    const p2 = pts[(i + 1) % n];
    const p3 = pts[(i + 2) % n];
    for (let j = 0; j < perSegment; j += 1) {
      raw.push(catmullRom(p0, p1, p2, p3, j / perSegment));
    }
  }

  // Resample to near-uniform spacing so index distance means road distance.
  const targetDs = 13;
  const samples = [];
  let acc = 0;
  let prev = raw[0];
  samples.push({ x: prev[0], y: prev[1] });
  for (let i = 1; i <= raw.length; i += 1) {
    const p = raw[i % raw.length];
    const d = Math.hypot(p[0] - prev[0], p[1] - prev[1]);
    acc += d;
    if (acc >= targetDs) {
      samples.push({ x: p[0], y: p[1] });
      acc = 0;
    }
    prev = p;
  }

  const count = samples.length;
  let length = 0;
  for (let i = 0; i < count; i += 1) {
    const a = samples[i];
    const b = samples[(i + 1) % count];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    length += len;
    a.tx = dx / len;
    a.ty = dy / len;
    a.nx = -a.ty;
    a.ny = a.tx;
    a.angle = Math.atan2(dy, dx);
    a.ds = len;
  }

  // Curvature from the heading change over a window, then a corner speed
  // from a lateral-acceleration budget, then a braking pass backwards so
  // the limit already accounts for slowing down in time.
  const LAT_ACCEL = 300;
  const MAX_SPEED = 360;
  const windowAhead = 7;
  for (let i = 0; i < count; i += 1) {
    const a = samples[i].angle;
    const b = samples[(i + windowAhead) % count].angle;
    let d = b - a;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    const curv = Math.abs(d) / (windowAhead * targetDs);
    samples[i].curv = curv;
    samples[i].speedLimit = curv < 0.0004 ? MAX_SPEED : Math.min(MAX_SPEED, Math.sqrt(LAT_ACCEL / curv));
  }
  const BRAKE = 210;
  for (let k = 0; k < count * 2; k += 1) {
    const i = (count - 1 - (k % count) + count) % count;
    const next = samples[(i + 1) % count];
    const allowed = Math.sqrt(next.speedLimit * next.speedLimit + 2 * BRAKE * samples[i].ds);
    if (allowed < samples[i].speedLimit) samples[i].speedLimit = allowed;
  }

  const bounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const s of samples) {
    bounds.minX = Math.min(bounds.minX, s.x);
    bounds.minY = Math.min(bounds.minY, s.y);
    bounds.maxX = Math.max(bounds.maxX, s.x);
    bounds.maxY = Math.max(bounds.maxY, s.y);
  }
  bounds.minX -= 320;
  bounds.minY -= 320;
  bounds.maxX += 320;
  bounds.maxY += 320;

  // Trackside dressing: trees and grandstand spots placed off the road.
  const rng = seededRng(seed * 7919 + def.id.length * 131);
  const trees = [];
  for (let tries = 0; tries < 900 && trees.length < 130; tries += 1) {
    const x = bounds.minX + rng() * (bounds.maxX - bounds.minX);
    const y = bounds.minY + rng() * (bounds.maxY - bounds.minY);
    let clear = true;
    for (let i = 0; i < count; i += 4) {
      const dx = samples[i].x - x;
      const dy = samples[i].y - y;
      if (dx * dx + dy * dy < 130 * 130) { clear = false; break; }
    }
    if (clear) trees.push({ x, y, r: 16 + rng() * 20, tone: rng() });
  }

  return { def, samples, count, length, bounds, trees };
}

/** Nearest sample index to (x, y), searched in a window around `near`. */
export function nearestIndex(track, x, y, near) {
  const { samples, count } = track;
  let best = near;
  let bestD = Infinity;
  for (let k = -8; k <= 24; k += 1) {
    const i = (((near + k) % count) + count) % count;
    const dx = samples[i].x - x;
    const dy = samples[i].y - y;
    const d = dx * dx + dy * dy;
    if (d < bestD) { bestD = d; best = i; }
  }
  if (bestD > 320 * 320) {
    for (let i = 0; i < count; i += 1) {
      const dx = samples[i].x - x;
      const dy = samples[i].y - y;
      const d = dx * dx + dy * dy;
      if (d < bestD) { bestD = d; best = i; }
    }
  }
  return { index: best, dist: Math.sqrt(bestD) };
}

/** Signed shortest wrap from index `from` to index `to` on a loop of `count`. */
export function wrapDelta(from, to, count) {
  let d = to - from;
  if (d > count / 2) d -= count;
  if (d < -count / 2) d += count;
  return d;
}

/** World position at a (possibly fractional) progress in samples, offset sideways. */
export function pointAt(track, progress, lateral = 0) {
  const { samples, count } = track;
  const wrapped = ((progress % count) + count) % count;
  const i = Math.floor(wrapped);
  const f = wrapped - i;
  const a = samples[i];
  const b = samples[(i + 1) % count];
  const x = a.x + (b.x - a.x) * f + a.nx * lateral;
  const y = a.y + (b.y - a.y) * f + a.ny * lateral;
  return { x, y, angle: a.angle };
}
