// The plants' surfaces, painted in code: sprays of leaves on their twigs, needles, fronds, blossom
// and bark. A leaf picture is cut out along its leaves (alpha) and carried by a few flat cards, which
// is what lets a crown show thousands of small leaves for a couple of thousand triangles.
//
// Pictures are painted in greys with a trace of warmth, light over dark; the plant's own colour is
// multiplied in by the material, so one picture serves every species with that kind of leaf, in
// every season. Leaf pictures grow upwards: the twig enters at the middle of the bottom edge.
import * as THREE from 'three';
import { rng } from './plantLooks.ts';

export type LeafPicture =
  | 'ovate' | 'heart' | 'narrow' | 'lobed' | 'palmate' | 'pinnate' | 'fine' // sprays of a broadleaf
  | 'bough' | 'needles' | 'scales' // conifers
  | 'frond' | 'feather' | 'tuft' | 'bamboo' | 'hand' // palms, ferny leaves, grass, bamboo, papaya
  | 'vein' | 'ruffle' | 'banana' | 'blade' | 'pad'; // the surface of one big leaf
export type BarkPicture = 'furrowed' | 'smooth' | 'birch' | 'plated' | 'ringed' | 'cane';
export type Picture = LeafPicture | BarkPicture | 'blossom';

/** A small solid patch in the corner of every leaf picture, for stems and dark insides. */
export const SOLID: [number, number] = [0.018, 0.018];

type Ctx = CanvasRenderingContext2D;
type Rand = () => number;
const TAU = Math.PI * 2;
const span = (r: Rand, a: number, b: number) => a + (b - a) * r();

/** A leaf's grey: `l` 0 to 1, `warm` tips it towards yellow or blue. */
const grey = (l: number, warm = 0, a = 1) => { const v = Math.max(0, Math.min(1, l)) * 255; return `rgba(${Math.round(Math.min(255, v * (1 + warm)))},${Math.round(v)},${Math.round(v * (1 - warm * 1.6))},${a})`; };

type Outline = 'ovate' | 'heart' | 'narrow' | 'lobed' | 'palmate';

/** The outline of one leaf from (0,0) along +x, `len` long and `wid` across. */
function outline(x: Ctx, kind: Outline, len: number, wid: number) {
  x.beginPath();
  if (kind === 'palmate') {
    // five pointed lobes round the end of the stalk
    const c = len * 0.36, n = 80;
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * TAU - Math.PI, k = Math.abs(a) / Math.PI;
      const lobe = Math.pow(Math.abs(Math.cos(a * 2.5)), 0.75), r = (0.4 + 0.6 * lobe) * (1 - 0.45 * k * k) * (k > 0.94 ? 0.35 : 1) * (1 + 0.05 * Math.sin(a * 23));
      const px = c + Math.cos(a) * r * len * 0.64, py = Math.sin(a) * r * wid * 0.62;
      if (i) x.lineTo(px, py); else x.moveTo(px, py);
    }
    x.closePath();
    return;
  }
  const half = (t: number) => {
    switch (kind) {
      case 'narrow': return Math.pow(Math.max(0, Math.sin(Math.PI * Math.pow(t, 0.85))), 0.9);
      case 'heart': return Math.pow(Math.max(0, Math.sin(Math.PI * Math.pow(0.1 + 0.9 * t, 0.62))), 0.85) * (1 + 0.035 * Math.sin(t * 60));
      case 'lobed': return Math.max(0, Math.sin(Math.PI * Math.pow(t, 1.15))) * (0.72 + 0.34 * Math.cos(t * TAU * 4 + 2.6));
      default: return Math.pow(Math.max(0, Math.sin(Math.PI * Math.pow(t, 0.78))), 0.85) * (1 + 0.03 * Math.sin(t * 70));
    }
  };
  const n = 26;
  x.moveTo(0, 0);
  for (let i = 1; i <= n; i++) x.lineTo((len * i) / n, (-half(i / n) * wid) / 2);
  for (let i = n - 1; i >= 0; i--) x.lineTo((len * i) / n, (half(i / n) * wid) / 2);
  x.closePath();
}

/** One leaf with its midrib, side veins, a lit half and a shaded half, and its shadow on the leaves behind. */
function leaf(x: Ctx, rand: Rand, px: number, py: number, a: number, len: number, wid: number, kind: Outline, l: number) {
  x.save(); x.translate(px, py);
  // the shadow only falls on what is already painted, never on the empty part of the picture
  x.save(); x.globalCompositeOperation = 'source-atop'; x.translate(len * 0.04, len * 0.09); x.rotate(a); outline(x, kind, len * 1.05, wid * 1.1); x.fillStyle = 'rgba(0,0,0,0.38)'; x.fill(); x.restore();
  x.rotate(a);
  outline(x, kind, len, wid);
  const warm = span(rand, -0.02, 0.1), g = x.createLinearGradient(0, -wid / 2, 0, wid / 2), up = Math.cos(a) > 0 ? 1 : -1;
  g.addColorStop(0, grey(l * (1 + 0.1 * up), warm)); g.addColorStop(0.49, grey(l * (1 - 0.02 * up), warm)); g.addColorStop(0.51, grey(l * (0.94 - 0.06 * up), warm)); g.addColorStop(1, grey(l * (0.94 - 0.14 * up), warm));
  x.fillStyle = g; x.fill();
  x.save(); x.clip();
  x.strokeStyle = grey(l * 1.22, warm, 0.6); x.lineWidth = Math.max(0.8, len * 0.014);
  x.beginPath();
  if (kind === 'palmate') for (const b of [-1.9, -1.2, 0, 1.2, 1.9]) { x.moveTo(0.2 * len, 0); x.lineTo(len * 0.36 + Math.cos(b) * len * 0.55, Math.sin(b) * wid * 0.5); }
  else { x.moveTo(0, 0); x.lineTo(len, 0); }
  x.stroke();
  if (kind !== 'palmate' && len > 34) {
    x.lineWidth *= 0.55; x.beginPath();
    for (let t = 0.12; t < 0.85; t += 0.13) for (const s of [-1, 1]) { x.moveTo(len * t, 0); x.quadraticCurveTo(len * (t + 0.09), s * wid * 0.22, len * (t + 0.2), s * wid * 0.5); }
    x.stroke();
  }
  x.restore(); x.restore();
}

const twig = (x: Ctx, pts: [number, number][], w: number, l = 0.42) => {
  x.strokeStyle = grey(l, 0.16); x.lineCap = 'round'; x.lineJoin = 'round'; x.lineWidth = w;
  x.beginPath(); pts.forEach(([a, b], i) => { if (i) x.lineTo(a, b); else x.moveTo(a, b); }); x.stroke();
};

/** A leafy twig: side twigs both ways, every one lined with leaves, the back ones darker. */
function spray(x: Ctx, N: number, rand: Rand, kind: Outline, dense: boolean, aspect: number, size: number) {
  const L = N * size * (dense ? 0.42 : 1), bend = span(rand, -0.05, 0.05) * N;
  const at = (t: number): [number, number] => [N / 2 + bend * Math.sin(t * Math.PI), N * (0.995 - 0.86 * t)];
  const sides = dense ? 19 : 8, spots: { x: number; y: number; a: number }[] = [];
  twig(x, [0, 0.25, 0.5, 0.75, 1].map(at), N * 0.012);
  for (let i = 0; i < sides; i++) {
    const t = 0.08 + 0.8 * (i / sides), s = i % 2 ? 1 : -1, [bx, by] = at(t), a = -Math.PI / 2 + s * span(rand, 0.65, 1.1);
    const len = N * (kind === 'palmate' || kind === 'heart' ? 0.35 : 0.4) * (0.55 + 0.6 * Math.sin(Math.PI * (0.18 + 0.7 * t))) * span(rand, 0.85, 1.1), n = Math.max(3, Math.round(len / (L * 0.42)));
    const end = (q: number): [number, number] => [bx + Math.cos(a) * len * q, by + Math.sin(a) * len * q - N * 0.05 * q * q];
    twig(x, [end(0), end(0.4), end(0.78)], N * 0.006);
    for (let k = 0; k <= n; k++) { const [ex, ey] = end((k + 0.4) / (n + 0.4)); spots.push({ x: ex, y: ey, a: k === n ? a : a + (k % 2 ? 1 : -1) * span(rand, 0.55, 1.15) }); }
  }
  const tips = dense ? 18 : 7;
  for (let i = 0; i < tips; i++) { const [bx, by] = at(0.12 + 0.88 * (i / tips)); spots.push({ x: bx, y: by, a: -Math.PI / 2 + (i % 2 ? 1 : -1) * span(rand, 0.3, 0.9) }); }
  spots.push({ x: at(1)[0], y: at(1)[1], a: -Math.PI / 2 });
  for (const layer of [0, 1]) for (const s of spots) {
    if (layer === 0 && rand() < 0.35) continue;
    const len = L * span(rand, 0.72, 1.12), a = s.a + (layer ? 0 : span(rand, -0.8, 0.8));
    const px = s.x + (layer ? 0 : span(rand, -0.5, 0.5) * L), py = s.y + (layer ? 0 : span(rand, -0.5, 0.5) * L);
    // a leaf that would run off the picture would be cut straight: leave it out
    const c = Math.cos(a) * len, d = Math.sin(a) * len, w = kind === 'palmate' ? 0.62 : aspect * 0.55;
    if ([[1, 0], [0.45, w], [0.45, -w], [0.75, w * 0.8], [0.75, -w * 0.8]].some(([t, s]) => { const u = px + c * t - d * s, v = py + d * t + c * s; return u < 4 || u > N - 4 || v < 4 || v > N - 3; })) continue;
    leaf(x, rand, px, py, a, len, len * aspect * span(rand, 0.85, 1.1), kind, layer ? span(rand, 0.72, 0.98) : span(rand, 0.46, 0.62));
  }
}

/** Compound leaves (ash, walnut, locust, elder): leaflets in pairs down a stalk, several to a spray. */
function pinnate(x: Ctx, N: number, rand: Rand, dense: boolean) {
  twig(x, [[N / 2, N], [N * 0.51, N * 0.6], [N / 2, N * 0.3]], N * 0.012);
  const leaves = dense ? 26 : 13;
  for (const layer of [0, 1]) for (let i = 0; i < leaves; i++) {
    const t = i / (leaves - 1), s = i % 2 ? 1 : -1, a = -Math.PI / 2 + s * (1.35 - 1.2 * t) * span(rand, 0.8, 1.1) + (layer ? 0 : 0.35), len = N * (dense ? 0.3 : 0.4) * span(rand, 0.85, 1.05);
    const bx = N / 2, by = N * (0.93 - 0.55 * t), n = dense ? 8 : 6, l = layer ? span(rand, 0.74, 0.96) : span(rand, 0.45, 0.6);
    const at = (q: number): [number, number] => [bx + Math.cos(a) * len * q, by + Math.sin(a) * len * q + N * 0.05 * q * q];
    twig(x, [at(0), at(0.5), at(1)], N * 0.005, 0.55);
    const ll = (len / n) * 1.35;
    for (let k = 1; k <= n; k++) for (const w of k === n ? [0] : [-1, 1]) {
      const [px, py] = at(k / n), b = a + w;
      if (px + Math.cos(b) * ll < 3 || px + Math.cos(b) * ll > N - 3 || py + Math.sin(b) * ll < 3) continue;
      leaf(x, rand, px, py, b, ll * span(rand, 0.9, 1.1), ll * 0.4, 'narrow', l * span(rand, 0.92, 1.06));
    }
  }
}

const strokes = (x: Ctx, l: number, warm: number, w: number, lines: number[][]) => {
  x.strokeStyle = grey(l, warm); x.lineWidth = w; x.lineCap = 'round'; x.beginPath();
  for (const [a, b, c, d] of lines) { x.moveTo(a, b); x.lineTo(c, d); }
  x.stroke();
};

/** A flat spruce or fir branch: side twigs swept forward, each thick with short needles. */
function bough(x: Ctx, N: number, rand: Rand) {
  const arm = (bx: number, by: number, a: number, len: number, l: number, w: number) => {
    const ex = bx + Math.cos(a) * len, ey = by + Math.sin(a) * len;
    strokes(x, l * 0.45, 0.2, w, [[bx, by, ex, ey]]);
    const n = Math.round(len / 3.1), need = N * 0.026;
    for (const pass of [0.62, 1]) {
      const lines: number[][][] = [[], [], []];
      for (let k = 0; k < n; k++) for (const s of [-1, 1]) {
        const q = k / n, b = a + s * span(rand, 0.55, 1.1), nl = need * (1.1 - 0.5 * q) * span(rand, 0.8, 1.15), px = bx + (ex - bx) * q, py = by + (ey - by) * q;
        lines[Math.floor(rand() * 3)].push([px, py, px + Math.cos(b) * nl, py + Math.sin(b) * nl]);
      }
      lines.forEach((ln, i) => strokes(x, l * pass * (0.78 + 0.16 * i), 0.02, pass < 1 ? 3.2 : 1.9, ln));
    }
  };
  const mid = N / 2, tiers = 9;
  for (const back of [true, false]) for (let i = 0; i < tiers; i++) {
    const t = i / tiers, by = N * (0.97 - 0.84 * t);
    for (const s of [-1, 1]) {
      const a = -Math.PI / 2 + s * span(rand, 0.6, 1.0), len = N * 0.52 * Math.pow(1 - t, 0.6) * (0.55 + 0.45 * Math.min(1, t * 4)) * span(rand, 0.55, 1.05) * (back ? 0.8 : 1), l = back ? 0.5 : span(rand, 0.74, 0.96);
      arm(mid, by + (back ? N * 0.03 : 0), a, len, l, N * 0.007);
      if (len > N * 0.12) for (const q of [0.4, 0.66]) for (const w of [-1, 1]) arm(mid + Math.cos(a) * len * q, by + Math.sin(a) * len * q, a + w * 0.6, len * (0.42 - 0.3 * q), l * 0.95, N * 0.004);
    }
  }
  arm(mid, N * 0.99, -Math.PI / 2, N * 0.95, 0.9, N * 0.013);
}

/** Pine: tufts of long needles at the ends of short twigs. */
function needles(x: Ctx, N: number, rand: Rand) {
  const tuftAt = (bx: number, by: number, a: number, r: number, l: number) => {
    for (const pass of [0.55, 0.8, 1]) {
      const lines: number[][] = [];
      for (let k = 0; k < 85; k++) { const b = a + span(rand, -1.75, 1.75), len = r * span(rand, 0.65, 1.05), q = rand() * r * 0.45, px = bx + Math.cos(a) * q, py = by + Math.sin(a) * q; lines.push([px, py, px + Math.cos(b) * len, py + Math.sin(b) * len]); }
      strokes(x, l * pass, 0.02, 2.1, lines);
    }
  };
  const ends: [number, number, number][] = [[0.5, 0.24, 0], [0.27, 0.36, -0.55], [0.73, 0.38, 0.55], [0.36, 0.56, -0.7], [0.66, 0.6, 0.75], [0.5, 0.48, 0.05], [0.25, 0.68, -1], [0.75, 0.74, 1]];
  for (const [ex, ey] of ends) twig(x, [[N / 2, N * Math.min(0.99, ey + 0.32)], [N * (0.5 + (ex - 0.5) * 0.6), N * (ey + 0.1)], [N * ex, N * ey]], N * 0.011, 0.36);
  twig(x, [[N / 2, N], [N / 2, N * 0.4]], N * 0.016, 0.36);
  ends.reverse().forEach(([ex, ey, a], i) => tuftAt(N * ex, N * ey, -Math.PI / 2 + a, N * 0.215, 0.68 + 0.04 * i));
}

/** Juniper, thuja, cypress: flat ferny sprays of tiny scales. */
function scales(x: Ctx, N: number, rand: Rand) {
  const grow = (px: number, py: number, a: number, len: number, d: number, l: number) => {
    const ex = px + Math.cos(a) * len, ey = py + Math.sin(a) * len;
    if (ex < 6 || ex > N - 6 || ey < 6) return;
    x.lineCap = 'round'; x.strokeStyle = grey(l * 0.55, 0.05); x.lineWidth = 5 + 2.4 * d; x.beginPath(); x.moveTo(px, py + 2); x.lineTo(ex, ey + 2); x.stroke();
    x.strokeStyle = grey(l, 0.04); x.lineWidth = 3.2 + 1.6 * d; x.beginPath(); x.moveTo(px, py); x.lineTo(ex, ey); x.stroke();
    if (d === 0) return;
    const n = d === 3 ? 13 : d === 2 ? 7 : 5;
    for (let k = 1; k <= n; k++) { const q = k / (n + 0.6), s = k % 2 ? 1 : -1; grow(px + (ex - px) * q, py + (ey - py) * q, a + s * span(rand, 0.45, 0.72), len * (d === 3 ? 0.46 : 0.42) * (1.1 - q * 0.6), d - 1, l * span(rand, 0.86, 1.12)); }
  };
  for (const [dx, a, l] of [[-0.06, -0.34, 0.52], [0.06, 0.34, 0.52], [0, 0, 0.8]] as const) grow(N * (0.5 + dx), N * 0.995, -Math.PI / 2 + a, N * 0.9, 3, l);
}

/** A palm frond: long leaflets both ways off one rib, the whole length of the picture. */
function frond(x: Ctx, N: number, rand: Rand) {
  const n = 62, mid = N / 2;
  for (const back of [true, false]) for (let i = 0; i < n; i++) {
    const t = i / n, by = N * (0.93 - 0.88 * t), len = N * 0.47 * Math.pow(Math.sin(Math.PI * (0.14 + 0.8 * t)), 0.6) * span(rand, 0.88, 1.03);
    for (const s of [-1, 1]) {
      const a = -Math.PI / 2 + s * (1.2 - 0.62 * t) + span(rand, -0.06, 0.06), ex = mid + Math.cos(a) * len, ey = by + Math.sin(a) * len + N * 0.03, w = N * 0.0085, l = back ? 0.5 : span(rand, 0.72, 0.98);
      x.fillStyle = grey(l, span(rand, 0, 0.1)); x.beginPath(); x.moveTo(mid, by - w); x.quadraticCurveTo(mid + (ex - mid) * 0.5, by + (ey - by) * 0.62 - w, ex, ey); x.quadraticCurveTo(mid + (ex - mid) * 0.5, by + (ey - by) * 0.62 + w * 1.5, mid, by + w); x.fill();
    }
  }
  x.strokeStyle = grey(0.95, 0.12); x.lineCap = 'butt'; x.lineWidth = N * 0.014; x.beginPath(); x.moveTo(mid, N); x.lineTo(mid, N * 0.04); x.stroke();
}

/** A finely cut leaf: carrot, dill, yarrow, asparagus. */
function feather(x: Ctx, N: number, rand: Rand) {
  const grow = (px: number, py: number, a: number, len: number, d: number, l: number) => {
    const ex = px + Math.cos(a) * len, ey = py + Math.sin(a) * len;
    x.strokeStyle = grey(l, 0.05); x.lineCap = 'round'; x.lineWidth = d === 3 ? N * 0.011 : d === 2 ? 3.4 : d === 1 ? 3 : 3.6; x.beginPath(); x.moveTo(px, py); x.lineTo(ex, ey); x.stroke();
    if (!d) return;
    const n = d === 3 ? 13 : d === 2 ? 7 : 3;
    for (let k = 1; k <= n; k++) for (const s of [-1, 1]) { const q = (k + (d === 3 ? 1.5 : 0)) / (n + (d === 3 ? 2.2 : 0.6)); grow(px + (ex - px) * q, py + (ey - py) * q, a + s * span(rand, 0.6, 0.95), len * (d === 3 ? 0.48 * (1.12 - q) : 0.38 * (1.2 - q * 0.6)), d - 1, l * span(rand, 0.84, 1.08)); }
  };
  grow(N / 2, N * 0.995, -Math.PI / 2, N * 0.95, 3, 0.86);
}

/** A tuft of grass, its blades arching to both sides. */
function tuft(x: Ctx, N: number, rand: Rand) {
  for (let i = 0; i < 74; i++) {
    const front = i / 74, bx = N * span(rand, 0.4, 0.6), lean = span(rand, -1, 1), h = N * span(rand, 0.55, 0.97) * (1 - 0.22 * Math.abs(lean)), ex = bx + lean * N * 0.38, w = N * span(rand, 0.005, 0.0095), l = 0.42 + 0.5 * front * span(rand, 0.85, 1.1);
    const g = x.createLinearGradient(0, N, 0, N - h); g.addColorStop(0, grey(l * 0.62, 0.05)); g.addColorStop(0.5, grey(l, 0.04)); g.addColorStop(1, grey(l * 1.1, 0.16));
    x.fillStyle = g; x.beginPath(); x.moveTo(bx - w, N); x.quadraticCurveTo(bx + lean * N * 0.06 - w, N - h * 0.75, ex, N - h); x.quadraticCurveTo(bx + lean * N * 0.06 + w * 1.6, N - h * 0.7, bx + w, N); x.fill();
  }
}

function bamboo(x: Ctx, N: number, rand: Rand) {
  twig(x, [[N / 2, N], [N * 0.48, N * 0.55], [N * 0.52, N * 0.15]], N * 0.009, 0.6);
  for (const back of [true, false]) for (let i = 0; i < 26; i++) {
    const t = i / 26, s = i % 2 ? 1 : -1, a = -Math.PI / 2 + s * span(rand, 0.35, 1.25), len = N * span(rand, 0.24, 0.36), px = N / 2 + s * N * 0.02, py = N * (0.92 - 0.6 * t);
    if (py + Math.sin(a) * len > 3) leaf(x, rand, px, py, a, len, len * 0.13, 'narrow', back ? 0.52 : span(rand, 0.74, 0.98));
  }
}

/** One papaya leaf seen from above: deeply cut fingers round the stalk. */
function hand(x: Ctx, N: number, rand: Rand) {
  for (let k = -4; k <= 4; k++) {
    const a = -Math.PI / 2 + k * 0.66, l = span(rand, 0.76, 0.94), len = N * 0.46 * (1 - Math.abs(k) * 0.02), at = (t: number): [number, number] => [N / 2 + Math.cos(a) * len * t, N * 0.5 + Math.sin(a) * len * t];
    for (const [t, w, q] of [[0.32, 0.75, 0.36], [0.32, -0.75, 0.36], [0.55, 0.62, 0.34], [0.55, -0.62, 0.34]]) { const [px, py] = at(t); leaf(x, rand, px, py, a + w, len * q, len * 0.13, 'narrow', l * 0.94); }
    leaf(x, rand, N / 2, N * 0.5, a, len, len * 0.24, 'narrow', l);
  }
}

/** The face of one big leaf, filling the picture: midrib, side veins, faint blotches. */
function vein(x: Ctx, N: number, rand: Rand, kind: 'vein' | 'ruffle' | 'banana') {
  x.fillStyle = grey(0.78, 0.03); x.fillRect(0, 0, N, N);
  for (let i = 0; i < 260; i++) { x.fillStyle = grey(span(rand, 0.6, 0.95), span(rand, 0, 0.1), 0.1); x.beginPath(); x.ellipse(rand() * N, rand() * N, span(rand, 6, 34), span(rand, 6, 34), 0, 0, TAU); x.fill(); }
  const fine = kind === 'banana', n = fine ? 90 : 11, up = fine ? 0.05 : 0.2;
  for (let i = -3; i < n; i++) for (const s of [-1, 1]) {
    const y = N * (1 - i / n);
    if (!fine) { x.strokeStyle = grey(0.55, 0, 0.5); x.lineWidth = N * 0.012; x.beginPath(); x.moveTo(N / 2, y + 3); x.quadraticCurveTo(N / 2 + s * N * 0.25, y - N * up * 0.4 + 3, N / 2 + s * N * 0.5, y - N * up + 3); x.stroke(); }
    x.strokeStyle = grey(1, 0.08, fine ? 0.22 : 0.7); x.lineWidth = fine ? 1.4 : N * 0.0075; x.beginPath(); x.moveTo(N / 2, y); x.quadraticCurveTo(N / 2 + s * N * 0.25, y - N * up * 0.4, N / 2 + s * N * 0.5, y - N * up); x.stroke();
  }
  x.strokeStyle = grey(1, 0.12); x.lineWidth = N * (fine ? 0.03 : 0.022); x.beginPath(); x.moveTo(N / 2, N); x.lineTo(N / 2, 0); x.stroke();
  x.globalCompositeOperation = 'destination-out';
  // the wind tears a banana leaf along its veins; a ruffled leaf has a wavy edge
  if (fine) for (let i = 0; i < 13; i++) { const s = rand() < 0.5 ? -1 : 1, y = N * span(rand, 0.06, 0.8), w = span(rand, 3, 10); x.beginPath(); x.moveTo(N / 2 + s * N * 0.51, y - w - N * 0.05); x.lineTo(N / 2 + s * N * span(rand, 0.08, 0.3), y); x.lineTo(N / 2 + s * N * 0.51, y + w - N * 0.05); x.fill(); }
  if (kind === 'ruffle') for (const s of [-1, 1]) { x.beginPath(); x.moveTo(N / 2 + s * N * 0.52, N); for (let i = 0; i <= 90; i++) x.lineTo(N / 2 + s * N * (0.45 + 0.03 * Math.sin(i * 0.9) + 0.022 * Math.sin(i * 2.3 + s)), N * (1 - i / 90)); x.lineTo(N / 2 + s * N * 0.52, 0); x.fill(); }
  x.globalCompositeOperation = 'source-over';
}

/** A strap leaf's face: fine lines running its whole length. */
function blade(x: Ctx, N: number, rand: Rand) {
  x.fillStyle = grey(0.8, 0.03); x.fillRect(0, 0, N, N);
  for (let i = 0; i < 130; i++) { const u = rand() * N, l = span(rand, 0.55, 1); x.strokeStyle = grey(l, 0.05, 0.28); x.lineWidth = span(rand, 1, 7); x.beginPath(); x.moveTo(u, 0); x.lineTo(u + span(rand, -6, 6), N); x.stroke(); }
}

function pad(x: Ctx, N: number, rand: Rand) {
  x.fillStyle = grey(0.8, 0.03); x.fillRect(0, 0, N, N);
  for (let i = 0; i < 220; i++) { x.fillStyle = grey(span(rand, 0.65, 0.95), 0.06, 0.12); x.beginPath(); x.arc(rand() * N, rand() * N, span(rand, 5, 40), 0, TAU); x.fill(); }
  for (let i = 0; i < 9; i++) for (let k = 0; k < 9; k++) {
    const px = ((i + (k % 2) / 2 + 0.25) / 9) * N, py = ((k + 0.5) / 9) * N;
    x.fillStyle = grey(0.42, 0.1); x.beginPath(); x.arc(px, py, 5, 0, TAU); x.fill();
    strokes(x, 1, 0.1, 1.6, [0, 1, 2, 3].map((q) => [px, py, px + Math.cos(q * 1.7 + i) * 17, py + Math.sin(q * 1.7 + i) * 17]));
  }
}

/** A cluster of open five-petalled blossoms with their stamens. */
function blossom(x: Ctx, N: number, rand: Rand) {
  const spots: [number, number][] = [];
  for (let i = 0; i < 60 && spots.length < 17; i++) { const a = rand() * TAU, r = Math.sqrt(rand()) * N * 0.39, p: [number, number] = [N / 2 + Math.cos(a) * r, N / 2 + Math.sin(a) * r]; if (spots.every((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) > N * 0.1)) spots.push(p); }
  for (const [px, py] of spots) {
    const r = N * span(rand, 0.075, 0.105), t = rand() * TAU, l = span(rand, 0.84, 1);
    x.save(); x.translate(px, py); x.rotate(rand() * TAU); x.scale(1, span(rand, 0.65, 1));
    x.save(); x.globalCompositeOperation = 'source-atop'; x.fillStyle = 'rgba(40,30,30,0.3)'; x.beginPath(); x.arc(3, 6, r * 1.05, 0, TAU); x.fill(); x.restore();
    for (let k = 0; k < 5; k++) { const a = t + (k / 5) * TAU, g = x.createRadialGradient(0, 0, r * 0.1, 0, 0, r); g.addColorStop(0, grey(l * 0.72)); g.addColorStop(0.4, grey(l * 0.93)); g.addColorStop(1, grey(l)); x.fillStyle = g; x.beginPath(); x.ellipse(Math.cos(a) * r * 0.55, Math.sin(a) * r * 0.55, r * 0.5, r * 0.38, a, 0, TAU); x.fill(); }
    for (let k = 0; k < 9; k++) { const a = rand() * TAU, q = r * span(rand, 0.15, 0.38); x.fillStyle = 'rgb(176,140,60)'; x.beginPath(); x.arc(Math.cos(a) * q, Math.sin(a) * q, r * 0.05, 0, TAU); x.fill(); }
    x.restore();
  }
}

/** Bark, joined edge to edge both ways: whatever crosses an edge is painted again on the other side. */
function bark(x: Ctx, W: number, H: number, rand: Rand, kind: BarkPicture) {
  const wrap = (f: () => void) => { for (const dx of [-W, 0, W]) for (const dy of [-H, 0, H]) { x.save(); x.translate(dx, dy); f(); x.restore(); } };
  const dab = (n: number, l0: number, l1: number, w: [number, number], h: [number, number], a: number) => {
    for (let i = 0; i < n; i++) {
      const px = rand() * W, py = rand() * H, rw = span(rand, ...w), rh = span(rand, ...h);
      x.fillStyle = grey(span(rand, l0, l1), span(rand, 0, 0.08), a);
      wrap(() => { x.beginPath(); x.ellipse(px, py, rw, rh, 0, 0, TAU); x.fill(); });
    }
  };
  const crack = (n: number, l: number, w: [number, number], len: [number, number], a: number) => {
    for (let i = 0; i < n; i++) {
      let px = rand() * W, py = rand() * H;
      const pts: [number, number][] = [[px, py]], total = span(rand, ...len);
      for (let d = 0; d < total; d += 14) { px += span(rand, -6, 6); py += 14; pts.push([px, py]); }
      x.strokeStyle = grey(l, 0.05, a); x.lineWidth = span(rand, ...w); x.lineCap = 'round';
      wrap(() => { x.beginPath(); pts.forEach(([u, v], k) => { if (k) x.lineTo(u, v); else x.moveTo(u, v); }); x.stroke(); });
    }
  };
  x.fillStyle = grey(kind === 'birch' ? 0.95 : 0.74, 0.03); x.fillRect(0, 0, W, H);
  switch (kind) {
    case 'furrowed': dab(160, 0.6, 0.95, [4, 14], [20, 70], 0.22); crack(80, 0.98, [2, 6], [40, 160], 0.35); crack(100, 0.34, [2, 7], [50, 200], 0.55); crack(50, 0.22, [1, 3], [30, 120], 0.6); break;
    case 'plated':
      dab(150, 0.6, 1, [10, 26], [16, 46], 0.4); crack(46, 0.32, [3, 8], [60, 220], 0.55);
      for (let i = 0; i < 70; i++) { const px = rand() * W, py = rand() * H, w = span(rand, 12, 40); x.strokeStyle = grey(0.32, 0.05, 0.5); x.lineWidth = span(rand, 1.5, 4); wrap(() => { x.beginPath(); x.moveTo(px, py); x.lineTo(px + w, py + 1); x.stroke(); }); }
      break;
    case 'smooth': dab(220, 0.62, 0.92, [8, 34], [6, 22], 0.16); dab(60, 0.4, 0.55, [2, 8], [0.8, 2], 0.5); crack(16, 0.45, [1, 2], [20, 80], 0.35); break;
    case 'birch': dab(120, 0.8, 1, [10, 50], [4, 14], 0.3); dab(95, 0.12, 0.3, [5, 30], [0.8, 2.6], 0.8); dab(9, 0.08, 0.16, [8, 24], [5, 14], 0.85); break;
    case 'ringed':
      dab(160, 0.6, 0.9, [4, 20], [8, 30], 0.2);
      for (let k = 0; k < 9; k++) { const y = (k / 9) * H; x.fillStyle = grey(0.32, 0.06, 0.75); x.fillRect(0, y, W, 5); x.fillStyle = grey(0.98, 0.04, 0.45); x.fillRect(0, y + 6, W, 7); }
      crack(40, 0.35, [1, 2], [20, 60], 0.5); break;
    case 'cane':
      dab(120, 0.66, 0.92, [3, 10], [20, 80], 0.2);
      for (let k = 0; k < 3; k++) { const y = (k / 3) * H; x.fillStyle = grey(0.42, 0.1, 0.9); x.fillRect(0, y, W, 4); x.fillStyle = grey(1, 0.05, 0.8); x.fillRect(0, y + 4, W, 6); }
  }
}

const BARKS: Picture[] = ['furrowed', 'smooth', 'birch', 'plated', 'ringed', 'cane'];
const made = new Map<string, THREE.DataTexture | null>();

/** A picture as a texture, painted the first time it is asked for. Without a canvas (the unit tests) there is none. */
export function picture(name: Picture, dense = false): THREE.DataTexture | null {
  const key = `${name}|${dense}`;
  if (made.has(key)) return made.get(key)!;
  if (typeof document === 'undefined') { made.set(key, null); return null; }
  const solid = BARKS.includes(name), W = solid ? 256 : 512, H = 512, c = document.createElement('canvas');
  c.width = W; c.height = H;
  const x = c.getContext('2d', { willReadFrequently: true })!, rand = rng(key);
  switch (name) {
    case 'ovate': spray(x, W, rand, 'ovate', dense, 0.52, 0.2); break;
    case 'heart': spray(x, W, rand, 'heart', dense, 0.84, 0.19); break;
    case 'narrow': spray(x, W, rand, 'narrow', dense, 0.24, 0.26); break;
    case 'lobed': spray(x, W, rand, 'lobed', dense, 0.6, 0.23); break;
    case 'palmate': spray(x, W, rand, 'palmate', dense, 1.02, 0.23); break;
    case 'fine': spray(x, W, rand, 'narrow', true, 0.17, 0.19); break;
    case 'pinnate': pinnate(x, W, rand, dense); break;
    case 'bough': bough(x, W, rand); break;
    case 'needles': needles(x, W, rand); break;
    case 'scales': scales(x, W, rand); break;
    case 'frond': frond(x, W, rand); break;
    case 'feather': feather(x, W, rand); break;
    case 'tuft': tuft(x, W, rand); break;
    case 'bamboo': bamboo(x, W, rand); break;
    case 'hand': hand(x, W, rand); break;
    case 'vein': case 'ruffle': case 'banana': vein(x, W, rand, name); break;
    case 'blade': blade(x, W, rand); break;
    case 'pad': pad(x, W, rand); break;
    case 'blossom': blossom(x, W, rand); break;
    default: bark(x, W, H, rand, name);
  }
  if (!solid) { x.fillStyle = grey(0.72, 0.03); x.fillRect(0, H - 22, 22, 22); }
  const src = x.getImageData(0, 0, W, H).data, out = new Uint8Array(W * H * 4);
  // the empty part takes the leaves' average grey, so no dark or white rim shows far off
  let sum = 0, n = 0;
  for (let i = 0; i < src.length; i += 4) if (src[i + 3] > 200) { sum += src[i + 1]; n++; }
  const mean = n ? sum / n : 180;
  for (let y = 0; y < H; y++) for (let u = 0; u < W; u++) { // bottom row first: v runs up from the twig's foot
    const a = ((H - 1 - y) * W + u) * 4, b = (y * W + u) * 4, on = src[a + 3] > 12;
    for (let k = 0; k < 3; k++) out[b + k] = on ? src[a + k] : mean;
    out[b + 3] = src[a + 3];
  }
  const t = new THREE.DataTexture(out, W, H, THREE.RGBAFormat);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = solid ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4;
  t.needsUpdate = true;
  made.set(key, t);
  return t;
}
