// The plants' 3D shapes, grown from a few rules. A tree is a real branching frame: twig ends are
// scattered through the masses of its crown, each joins the nearest branch, and every limb is as
// thick as the twigs it feeds. The leaves are pictures of leafy twigs (plantTextures.ts) on cards
// set along the ends. Herbs, palms and grasses are built leaf by leaf in the same way.
//
// A shape is built once per species, variant and detail level, at its mature size in metres, and
// shared by every plant that uses it; the model just scales it. Everything of one kind is merged
// into one mesh (wood, leaves, flowers, fruit), so a plant costs two to four draws however
// detailed it is. Which of them show is up to the season (models.ts).
//
// Colours: wood, flowers and fruit carry their own colours. Leaves carry only light and shade, and
// take their colour from the material, so autumn or a person's own colour needs no new shape.
import * as THREE from 'three';
import type { Species } from './species.ts';
import { lookOf, rng, type Look } from './plantLooks.ts';
import { SOLID, type LeafPicture, type Picture } from './plantTextures.ts';

type V = [number, number, number];
type Rand = () => number;

const add = (a: V, b: V, k = 1): V => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const mix = (a: V, b: V, t: number): V => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const norm = (a: V): V => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const dist = (a: V, b: V) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const polar = (a: number, r: number, y: number): V => [Math.cos(a) * r, y, Math.sin(a) * r];
const GOLDEN = 2.39996;
const TAU = Math.PI * 2;

const between = (r: Rand, lo: number, hi: number) => lo + (hi - lo) * r();
function onSphere(r: Rand, up = 0): V {
  const y = clamp(r() * 2 - 1 + up, -1, 1), a = r() * TAU, s = Math.sqrt(1 - y * y);
  return [Math.cos(a) * s, y, Math.sin(a) * s];
}
const rgb = (hex: string): V => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };
const shaded = (c: V, k: number): V => [Math.min(1, c[0] * k), Math.min(1, c[1] * k), Math.min(1, c[2] * k)];

/** One growing mesh. A corner with no place in a picture sits on its solid patch. */
class Mesh {
  pos: number[] = []; nor: number[] = []; col: number[] = []; uv: number[] = []; idx: number[] = [];
  v(p: V, n: V, c: V, u = SOLID[0], w = SOLID[1]) { this.pos.push(p[0], p[1], p[2]); this.nor.push(n[0], n[1], n[2]); this.col.push(c[0], c[1], c[2]); this.uv.push(u, w); return this.pos.length / 3 - 1; }
  tri(a: number, b: number, c: number) { this.idx.push(a, b, c); }
}

// unit icosahedra with shared corners, at three levels of detail
const ICO = [0, 1, 2].map((d) => {
  const p = new THREE.IcosahedronGeometry(1, d).attributes.position;
  const verts: V[] = [], faces: number[] = [], seen = new Map<string, number>();
  for (let i = 0; i < p.count; i++) {
    const v: V = [p.getX(i), p.getY(i), p.getZ(i)], key = v.map((x) => x.toFixed(4)).join();
    if (!seen.has(key)) { seen.set(key, verts.length); verts.push(v); }
    faces.push(seen.get(key)!);
  }
  return { verts, faces };
});

/** A lumpy ball, its colour asked for point by point. */
function blob(m: Mesh, c: V, r: V, color: (p: V, n: V) => V, rand: Rand | null = null, lump = 0, detail = 1) {
  const { verts, faces } = ICO[detail];
  const pts = verts.map((v): V => { const k = rand ? 1 + lump * (rand() * 2 - 1) : 1; return [c[0] + v[0] * r[0] * k, c[1] + v[1] * r[1] * k, c[2] + v[2] * r[2] * k]; });
  const ns: V[] = verts.map((v) => { const n = norm([v[0] / r[0], v[1] / r[1], v[2] / r[2]]); return [n[0] * 0.4, n[1] * 0.4, n[2] * 0.4]; });
  if (lump) for (let i = 0; i < faces.length; i += 3) {
    const [a, b, d] = [faces[i], faces[i + 1], faces[i + 2]];
    const n = norm(cross(add(pts[b], pts[a], -1), add(pts[d], pts[a], -1)));
    for (const k of [a, b, d]) ns[k] = add(ns[k], n, 0.2);
  }
  const base = m.pos.length / 3;
  pts.forEach((p, i) => { const n = norm(ns[i]); m.v(p, n, color(p, n)); });
  for (const f of faces) m.idx.push(base + f);
}

/**
 * A round stem along points, thinning by radius. `bark` is how many metres one height of the bark
 * picture covers; without it the stem is plain.
 */
function tube(m: Mesh, pts: V[], radii: number[], sides: number, color: (k: number) => V, bark = 0) {
  const first = norm(add(pts[1], pts[0], -1));
  let u: V = norm(cross(first, Math.abs(first[1]) > 0.8 ? [1, 0, 0] : [0, 1, 0]));
  const round = bark ? Math.max(1, Math.round((TAU * radii[0]) / (bark * 0.5))) : 0, cols = bark ? sides + 1 : sides;
  let prev = -1, run = 0;
  pts.forEach((p, k) => {
    const t = norm(add(pts[Math.min(k + 1, pts.length - 1)], pts[Math.max(k - 1, 0)], -1));
    // carry the frame along, so a bending limb never twists
    u = norm(add(u, t, -dot(u, t)));
    const w = cross(t, u), row = m.pos.length / 3, c = color(k / (pts.length - 1));
    if (k) run += dist(p, pts[k - 1]);
    for (let i = 0; i < cols; i++) {
      const a = (i / sides) * TAU, n: V = add([u[0] * Math.cos(a), u[1] * Math.cos(a), u[2] * Math.cos(a)], w, Math.sin(a));
      if (bark) m.v(add(p, n, radii[k]), n, c, (i / sides) * round, run / bark); else m.v(add(p, n, radii[k]), n, c);
    }
    if (prev >= 0) for (let i = 0; i < sides; i++) {
      const j = bark ? i + 1 : (i + 1) % sides;
      m.tri(prev + i, prev + j, row + i); m.tri(prev + j, row + j, row + i);
    }
    prev = row;
  });
}

/**
 * A card with a leafy twig on it, from p along d, `wid` across. It sags and cups a little so it is
 * never seen as a flat sheet, and is lit as if it faced n, which is what melts the cards of a crown
 * into one soft mass.
 */
function card(m: Mesh, p: V, d: V, face: V, n: V, len: number, wid: number, foot: V, tip: V, sag = 0.12, segs = 2) {
  let side = cross(d, face);
  if (Math.hypot(...side) < 0.05) side = cross(d, [face[1], face[2], face[0]]);
  side = norm(side);
  const up = norm(cross(side, d));
  let prev = -1;
  for (let k = 0; k <= segs; k++) {
    const t = k / segs, c = mix(foot, tip, t), mid = add(add(p, d, len * t), [0, -1, 0], len * sag * t * t);
    const row = m.v(add(add(mid, side, -wid / 2), up, wid * 0.1), norm(add(n, side, -0.45)), c, 0.05, t);
    m.v(add(add(mid, side, wid / 2), up, wid * 0.1), norm(add(n, side, 0.45)), c, 0.95, t);
    if (prev >= 0) { m.tri(prev, prev + 1, row); m.tri(prev + 1, row + 1, row); }
    prev = row;
  }
}

/** One petal or plain leaflet: a rounded blade from p along d, lit as if it faced n. */
function leaf(m: Mesh, p: V, d: V, n: V, len: number, wid: number, c: V, sag = 0.12) {
  const side = norm(cross(d, n)), at = (t: number, w: number) => add(add(add(p, d, len * t), side, (wid * w) / 2), [0, -1, 0], len * sag * t * t);
  const nl = norm(add(n, side, 0.3)), nr = norm(add(n, side, -0.3));
  const a = m.v(p, n, shaded(c, 0.7)), l1 = m.v(at(0.3, 0.8), nl, shaded(c, 0.9)), r1 = m.v(at(0.3, -0.8), nr, shaded(c, 0.9));
  const l2 = m.v(at(0.74, 0.9), nl, c), r2 = m.v(at(0.74, -0.9), nr, c), t = m.v(at(1, 0), norm(add(n, d, 0.3)), c);
  m.tri(a, r1, l1); m.tri(l1, r1, l2); m.tri(l2, r1, r2); m.tri(l2, r2, t);
}

/** Points along an arc that leaves `from` at `rise` radians above level and bends down by `bend`. */
function arc(from: V, a: number, rise: number, len: number, bend: number, segs: number): V[] {
  const out: V[] = [from];
  let p = from;
  for (let k = 0; k < segs; k++) {
    const e = rise - bend * ((k + 0.5) / segs), s = len / segs;
    p = [p[0] + Math.cos(a) * Math.cos(e) * s, p[1] + Math.sin(e) * s, p[2] + Math.sin(a) * Math.cos(e) * s];
    out.push(p);
  }
  return out;
}

/**
 * A long leaf along points: `width(t)` across, folded along its middle by `fold`. With `cut` the
 * picture spans the full width and its own outline makes the edge; otherwise the picture narrows
 * with the leaf, so its veins always reach the edge.
 */
function ribbon(m: Mesh, pts: V[], a: number, width: (t: number) => number, color: (t: number) => V, fold = 0.25, wave = 0) {
  const side: V = [-Math.sin(a), 0, Math.cos(a)], open: V = [Math.cos(a) * 0.55, 0.7, Math.sin(a) * 0.55];
  let prev = -1;
  pts.forEach((p, k) => {
    const t = k / (pts.length - 1), w = width(t) / 2, c = color(t);
    const along = norm(add(pts[Math.min(k + 1, pts.length - 1)], pts[Math.max(k - 1, 0)], -1));
    let n = norm(cross(side, along));
    if (n[1] < 0) n = [-n[0], -n[1], -n[2]];
    // lit as if it faced outwards and up, or the outside of every upright leaf would be black
    const lit = norm(add(open, n, 0.6)), row = m.pos.length / 3;
    for (let i = 0; i < 5; i++) {
      const s = i / 2 - 1, lift = w * (fold * s * s + (i % 4 === 0 ? wave * Math.sin(k * 2.1 + i) : 0));
      m.v(add(add(p, side, s * w), n, lift), norm(add(lit, side, -s * fold * 1.6)), shaded(c, 0.9 + 0.1 * Math.abs(s)), 0.5 + s * 0.45, t);
    }
    if (prev >= 0) for (let i = 0; i < 4; i++) { m.tri(prev + i, prev + i + 1, row + i); m.tri(prev + i + 1, row + i + 1, row + i); }
    prev = row;
  });
}

/** Where a fruit or a flower can sit: a point on the outside of the plant and which way is out. */
interface Spot { p: V; n: V }

interface Grow {
  H: number; R: number; look: Look; rand: Rand;
  /** the light version: young plants, and crops in a bed */
  low: boolean;
  wood: Mesh; leaves: Mesh; flowers: Mesh; fruit: Mesh; twigs: Mesh; posts: Mesh;
  spots: Spot[];
  /** how far the spots stand out from the twigs, to clear the leaves */
  clear: number;
  flower: V; fruitC: V;
  /** what a card of leaves shows, and the bark */
  pic: { leaves: LeafPicture; dense: boolean; wood: Picture; flowers: Picture | null };
}

const tint = (r: Rand, k: number): V => { const h = between(r, -0.07, 0.07), s = k * between(r, 0.9, 1.06); return [clamp(s * (1 + h), 0, 1), clamp(s, 0, 1), clamp(s * (1 - h * 1.4), 0, 1)]; };
const barkOf = (g: Grow, fallback = '#6b5a48') => { const c = rgb(g.look.bark ?? fallback); return (k: number) => shaded(c, 0.8 + 0.25 * k); };

// ------------------------------------------------------------------------------ trees and shrubs

/** How wide the crown is, 0 to 1, from its bottom (0) to its top (1). */
const OUTLINE: Record<string, (t: number) => number> = {
  round: (t) => Math.pow(Math.max(0, 1 - Math.pow(Math.abs(2 * t - 0.9), 2.3)), 0.55),
  columnar: (t) => Math.pow(Math.max(0, 1 - Math.pow(Math.abs(2 * t - 0.95), 3)), 0.6),
  spreading: (t) => (t < 0.45 ? 0.62 + 0.85 * t : Math.pow(Math.max(0, 1 - Math.pow((t - 0.45) / 0.58, 2.4)), 0.6)),
  vase: (t) => (t < 0.68 ? 0.3 + 1.03 * t : Math.pow(Math.max(0, 1 - Math.pow((t - 0.68) / 0.36, 2.4)), 0.6)),
  weeping: (t) => Math.pow(Math.max(0, 1 - Math.pow(Math.abs(t - 0.36) / 0.68, 2.2)), 0.7),
  pyramid: (t) => (t < 0.18 ? 0.75 + 1.4 * t : Math.pow(Math.max(0, 1.1 - t), 0.75) * 1.12),
  pine: (t) => (t < 0.15 ? 0.8 + t : Math.pow(Math.max(0, 1.12 - t), 0.7)),
  bush: (t) => Math.pow(Math.max(0, 1 - Math.pow(Math.abs(t - 0.45) / 0.62, 2.4)), 0.55),
};

interface Node { p: V; up: number; run: number; r: number; kids: number[]; end: boolean }

/** Joins points to a frame, nearest first, each by the shortest way that still leads back to the root without doubling back. */
function branch(nodes: Node[], ends: V[], step: number, rand: Rand, rise: number) {
  const root = nodes[0].p, order = ends.map((p, i) => ({ p, i, d: dist(p, root) })).sort((a, b) => a.d - b.d), at: number[] = [];
  for (const { p, i } of order) {
    let best = 0, cost = Infinity;
    for (let k = 0; k < nodes.length; k++) {
      const q = nodes[k], d = dist(q.p, p);
      // limbs leave below their leaves and never turn back towards the trunk
      let c = d + 0.3 * q.run + Math.max(0, q.p[1] - p[1] + d * rise) * 1.6;
      if (q.up >= 0) { const b = nodes[q.up].p; const turn = dot(norm(add(q.p, b, -1)), norm(add(p, q.p, -1))); if (turn < 0.2) c += d * (0.2 - turn) * 0.9; }
      if (c < cost) { cost = c; best = k; }
    }
    const from = nodes[best].p, L = dist(from, p), n = Math.max(1, Math.round(L / step));
    for (let k = 1; k <= n; k++) {
      const t = k / n, j = k < n ? L * 0.05 : 0;
      const q = add(add(mix(from, p, t), [0, 1, 0], -Math.sin(Math.PI * t) * L * 0.07), onSphere(rand), j);
      nodes.push({ p: q, up: best, run: nodes[best].run + dist(q, nodes[best].p), r: 0, kids: [], end: k === n });
      nodes[best].kids.push(nodes.length - 1);
      best = nodes.length - 1;
    }
    at[i] = best;
  }
  return at;
}

/** Limbs as thick as what they carry, drawn as unbroken stems from the root out. */
function drawFrame(g: Grow, nodes: Node[], thick: number, color: (k: number) => V, sides: number, scale: number, hide: number) {
  const e = 2.3;
  for (let i = nodes.length - 1; i >= 0; i--) { const n = nodes[i]; n.r = n.kids.length ? Math.pow(n.kids.reduce((t, k) => t + Math.pow(nodes[k].r, e), 0) + (n.end ? 1 : 0), 1 / e) : 1; }
  const k0 = thick / nodes[0].r, tip = thick * 0.03;
  for (const n of nodes) n.r = Math.max(tip, n.r * k0);
  // the thin ends are inside the leaves: they are only drawn when the leaves are off
  const thin = thick * hide;
  const run = (start: number, from: number) => {
    const chain = from >= 0 ? [from, start] : [start];
    for (let k = start; ;) {
      const kids = nodes[k].kids.slice().sort((a, b) => nodes[b].r - nodes[a].r);
      if (!kids.length) break;
      for (const b of kids.slice(1)) run(b, k);
      k = kids[0]; chain.push(k);
    }
    if (chain.length < 2) return;
    const r = chain.map((k, i) => (i === 0 && from >= 0 ? Math.min(nodes[k].r, nodes[chain[1]].r * 1.25) : nodes[k].r));
    r[r.length - 1] *= 0.5;
    const mesh = r[0] > thin ? g.wood : g.twigs, q = r[0] / thick;
    tube(mesh, chain.map((k) => nodes[k].p), r, q > 0.6 ? sides : q > 0.25 ? 5 : 3, color, scale);
  };
  run(0, -1);
}

/** Leafy crown on a branching frame: every broadleaf tree, the pines, the shrubs, and small leafy herbs. */
function growTree(g: Grow, kind: 'tree' | 'shrub' | 'herb') {
  const { H, R, look: L, rand, low } = g, shrubby = kind !== 'tree', herb = kind === 'herb';
  const crown = shrubby && (L.crown ?? 'round') === 'round' ? 'bush' : L.crown ?? 'round', env = OUTLINE[crown];
  const isPine = crown === 'pine', airy = L.airy ?? 0, bark = barkOf(g, herb ? '#7d9455' : undefined);
  const y0 = H * (L.trunk ?? (shrubby ? 0.05 : crown === 'columnar' ? 0.14 : 0.24)), cH = H - y0, turn = rand() * TAU;

  // no crown is a perfect egg: it bulges and dents, more so when it is open
  const f1 = rand() * TAU, f2 = rand() * TAU, rough = herb ? 0.1 : 0.12 + airy * 0.08;
  const reach = (a: number, t: number) => env(t) * R * (1 + rough * Math.sin(a * 2 + f1 + t * 4) + rough * 0.7 * Math.sin(a * 5 + f2 - t * 7));

  // the masses of foliage a big limb carries, with darker gaps between them
  const slim = crown === 'columnar' || isPine, lanky = clamp(Math.max(cH / (R * 2.6), (R * 1.5) / cH), 1, 2), count = Math.round((low ? 0.72 : 1) * (herb ? 13 * lanky : shrubby ? 13 : slim ? 22 : 19) * (1 + airy * 0.25));
  const mr = (isPine ? R * 0.44 : Math.min(R * (herb ? 0.6 : slim ? 0.62 : 0.5), cH * (herb ? 0.34 : 0.27))) * (low ? 1.25 : 1) * (1 - airy * 0.12), squash = isPine ? 0.42 : crown === 'spreading' ? 0.62 : 0.78;
  const masses: { c: V; r: number }[] = [];
  for (let i = 0; i < count; i++) {
    const t = clamp((i + between(rand, 0.15, 0.85)) / count, 0, 1), a = turn + i * GOLDEN + between(rand, -0.35, 0.35), r = mr * between(rand, 0.72, 1.2) * (isPine ? 1.15 - 0.55 * t : 1);
    const y = y0 + r * squash * 0.6 + t * Math.max(0.01, cH - r * squash * 1.35), out = Math.max(0, reach(a, t) - r * 0.72) * (i % (herb ? 3 : 4) === 2 ? between(rand, herb ? 0 : 0.3, 0.6) : between(rand, 0.86, 1));
    masses.push({ c: polar(a, out, y), r });
  }
  const per = low ? 5 : herb ? 6 : shrubby ? 9 : 11, ends: { p: V; m: number; d: V }[] = [];
  masses.forEach((m, i) => { for (let k = 0; k < per; k++) { const d = onSphere(rand, 0.3), s = m.r * between(rand, 0.45, 0.95); ends.push({ p: [m.c[0] + d[0] * s, Math.max(H * 0.03, m.c[1] + d[1] * s * squash), m.c[2] + d[2] * s], m: i, d }); } });

  // the trunk, or several stems from one foot
  const stems = L.stems ?? (herb ? 4 : shrubby ? 6 : 1), thick = herb ? H * 0.011 : (H * 0.013 + R * 0.028) * (stems > 1 ? 0.6 : 1) * (shrubby ? 0.6 : 1);
  const straight = crown === 'pyramid' || slim, fork = shrubby ? H * 0.3 : y0 + cH * (straight ? 0.8 : 0.22);
  const near: number[][] = Array.from({ length: stems }, () => []);
  ends.forEach((e, i) => { let best = 0, d = Infinity; for (let s = 0; s < stems; s++) { const f = polar(turn + (s / stems) * TAU, stems > 1 ? R * 0.42 : 0, e.p[1]), q = dist(f, e.p) + rand() * R * 0.15; if (q < d) { d = q; best = s; } } near[best].push(i); });
  const dirs: V[] = [];
  for (let s = 0; s < stems; s++) {
    if (!near[s].length) continue;
    const a = turn + (s / stems) * TAU, foot = polar(a, stems > 1 ? thick * 2.6 : 0, -Math.min(0.35, H * 0.04)), lean = stems > 1 ? R * (shrubby ? 0.24 : 0.3) : R * 0.05, segs = low ? 4 : 7;
    const nodes: Node[] = [{ p: foot, up: -1, run: 0, r: 0, kids: [], end: false }];
    const w1 = rand() * TAU, wob = stems > 1 ? thick * 0.8 : thick * 0.55;
    for (let k = 1; k <= segs; k++) {
      const t = k / segs, q: V = add(polar(a, thick * 2.6 * (stems > 1 ? 1 : 0) + lean * Math.pow(t, 1.3), fork * t), [Math.sin(w1 + t * 5) * wob * t, 0, Math.cos(w1 * 2 + t * 4) * wob * t]);
      nodes.push({ p: q, up: k - 1, run: nodes[k - 1].run + dist(q, nodes[k - 1].p), r: 0, kids: [], end: false });
      nodes[k - 1].kids.push(k);
    }
    // the way up the trunk is free, or every limb would leave from the ground
    for (const n of nodes) n.run *= straight ? 0.2 : 0.35;
    const mine = near[s], at = branch(nodes, mine.map((i) => ends[i].p), Math.max(H, R) * 0.07, rand, isPine ? 0.02 : crown === 'weeping' || straight ? 0.25 : 0.12);
    mine.forEach((i, k) => { const n = nodes[at[k]]; dirs[i] = norm(add(n.p, nodes[n.up].p, -1)); });
    drawFrame(g, nodes, thick, bark, low || shrubby ? 5 : 8, herb ? 0 : clamp(thick * 9, 0.25, 2.2), shrubby ? 0.34 : 0.17);
    if (!shrubby && stems === 1) tube(g.wood, [add(foot, [0, 0, 0]), polar(a, 0, H * 0.012), polar(a, 0, H * 0.05)], [thick * 1.75, thick * 1.35, thick * 0.98], low ? 6 : 9, bark, clamp(thick * 9, 0.25, 2.2));
  }

  // leaves: each twig end carries a few cards. The deeper in the crown, the darker
  const mid: V = [0, y0 + cH * 0.38, 0];
  const depth = (p: V, m: { c: V; r: number }, d: V) => {
    const t = clamp((p[1] - y0) / cH, 0, 1), out = clamp(Math.hypot(p[0], p[2]) / Math.max(0.01, env(clamp(t, 0.05, 0.97)) * R), 0, 1.1);
    return clamp(0.4 + 0.3 * out * out + 0.16 * t + 0.16 * clamp(d[1] * 0.6 + 0.4, 0, 1) + 0.08 * clamp((p[1] - m.c[1]) / m.r, -1, 1), 0.34, 1);
  };
  const size = clamp(mr * (isPine ? 0.8 : herb ? 1.3 : 0.92) * (0.62 + 0.38 * (L.leaf ?? 1)), 0.05, 2.6) * (low ? 1.45 : 1);
  g.clear = size * 0.42;
  const cards = airy > 0.5 || (low && shrubby) ? 2 : 3;
  ends.forEach((e, i) => {
    const m = masses[e.m], out = norm(add(e.p, mid, -1));
    for (let k = 0; k < cards; k++) {
      const dir = norm(add(add(add(dirs[i], e.d, 0.5), onSphere(rand), k ? 1.05 : 0.45), [0, 1, 0], isPine ? 0.5 : crown === 'weeping' ? -0.7 : -0.12));
      const n = norm(add(add(add(out, e.d, 0.55), [0, 1, 0], 0.6), onSphere(rand), 0.22)), len = size * between(rand, 0.8, 1.2), foot = add(e.p, dir, -len * 0.42), sh = depth(e.p, m, e.d);
      card(g.leaves, foot, dir, norm(add(n, onSphere(rand), 0.75)), n, len, len * 0.95, tint(rand, sh * 0.7), tint(rand, sh * 1.12), isPine ? 0 : crown === 'weeping' ? 0.3 : 0.14, low ? 1 : 2);
    }
    if (e.d[1] > -0.55) g.spots.push({ p: add(e.p, e.d, size * 0.46), n: e.d });
  });
  // a few dark cards in the heart of every mass, so a dense crown is not see-through
  if (airy < 0.5) for (const m of masses) for (let k = 0; k < (low ? 1 : 3); k++) { const d = onSphere(rand), n = norm(add(m.c, mid, -1)), c = tint(rand, 0.34); card(g.leaves, add(m.c, d, -size * 0.6), d, onSphere(rand), n, size * 1.25, size * 1.25, c, c, 0, 1); }

  if (crown === 'weeping') for (let k = 0; k < (low ? 26 : 90); k++) {
    // long hanging twigs
    const a = k * GOLDEN + rand(), t = between(rand, 0.1, 0.7), r = reach(a, t) * between(rand, 0.6, 0.97), top = y0 + t * cH, drop = clamp(cH * between(rand, 0.12, 0.26), 0, top - H * 0.07), o: V = [Math.cos(a), 0, Math.sin(a)];
    card(g.leaves, polar(a, r, top), norm([o[0] * 0.12, -1, o[2] * 0.12]), norm(add(o, onSphere(rand), 0.6)), norm([o[0], 0.5, o[2]]), drop, Math.min(drop * 0.4, size), tint(rand, 0.62 + 0.2 * t), tint(rand, 0.86), 0, 2);
  }
}

/** Whorls of needled boughs down one straight stem: spruce, fir, larch, Douglas fir. */
function growConifer(g: Grow) {
  const { H, R, look: L, rand, low } = g, bark = barkOf(g), airy = L.airy ?? 0;
  const tr = H * 0.009 + R * 0.022, y0 = H * (L.trunk ?? 0.06), droop = 0.34 + (L.lean ?? 0);
  tube(g.wood, [[0, -Math.min(0.4, H * 0.05), 0], [0, H * 0.02, 0], [0, H * 0.5, 0], [0, H * 0.985, 0]], [tr * 1.6, tr * 1.05, tr * 0.6, tr * 0.06], low ? 6 : 9, bark, clamp(tr * 7, 0.3, 2));
  const whorls = low ? 19 : Math.round(clamp(H * 1.3, 20, 34)), f = rand() * TAU;
  for (let i = 0; i < whorls; i++) {
    const t = i / whorls, y1 = y0 + (H - y0) * (0.02 + 0.95 * Math.pow(t, 0.95)), arms = Math.max(4, Math.round((low ? 6 : 9 - airy * 2) * (1 - t * 0.4)));
    for (let k = 0; k < arms; k++) {
      const y = y1 + between(rand, -0.7, 0.7) * ((H - y0) / whorls), a = i * 0.7 + (k / arms) * TAU + between(rand, -0.25, 0.25), len = R * Math.pow(1 - t, 0.82) * between(rand, 0.66, 1.14) * (1 + 0.07 * Math.sin(a * 3 + f)) + H * 0.02;
      // the bough leaves level, sinks under its own weight and lifts again at the tip
      const sink = droop * (1 - t * 1.25), o: V = [Math.cos(a), 0, Math.sin(a)], at = (q: number): V => [o[0] * len * q, y - len * sink * Math.sin(q * 2.2) + len * 0.12 * q * q * q, o[2] * len * q];
      const segs = low ? 2 : 4, wid = Math.max(len * 0.62, Math.min(len, H * 0.05)) * between(rand, 0.8, 1.15) * (low ? 1.8 : 1), side: V = [-o[2], 0, o[0]], sh = 0.5 + 0.2 * t;
      let prev = -1;
      for (let q = 0; q <= segs; q++) {
        const u = q / segs, p = at(u), c = tint(rand, sh + 0.4 * u), hang = wid * 0.13;
        const nn = norm([o[0] * 0.55, 0.85, o[2] * 0.55]);
        const row = g.leaves.v(add(add(p, side, -wid / 2), [0, -1, 0], hang), norm(add(nn, side, -0.45)), c, 0.05, u);
        g.leaves.v(p, nn, c, 0.5, u); g.leaves.v(add(add(p, side, wid / 2), [0, -1, 0], hang), norm(add(nn, side, 0.45)), c, 0.95, u);
        if (prev >= 0) for (const j of [0, 1]) { g.leaves.tri(prev + j, prev + j + 1, row + j); g.leaves.tri(prev + j + 1, row + j + 1, row + j); }
        prev = row;
      }
      // twigs hanging under the bough close the gaps seen from the side
      for (const q of low ? [0.6] : [0.28, 0.52, 0.76]) { const c = tint(rand, sh * 0.8 + 0.18 * q); card(g.leaves, at(q), norm([o[0] * 0.45, -1, o[2] * 0.45]), add(side, onSphere(rand), 0.5), norm([o[0], 0.35, o[2]]), Math.max(len * 0.42, H * 0.03) * between(rand, 0.7, 1.2), wid * 0.62, c, shaded(c, 1.25), 0, 1); }
      tube(g.twigs, [at(0), at(0.35), at(0.7), at(1)], [tr * 0.2 * (1 - t * 0.6), tr * 0.14 * (1 - t * 0.6), tr * 0.08, tr * 0.02], 3, bark);
      if (!low && airy >= 0.5) for (const s of [-1, 1]) for (const q of [0.4, 0.65]) { const p = at(q); tube(g.twigs, [p, add(add(p, o, len * 0.18), side, s * len * 0.2)], [tr * 0.06, tr * 0.012], 3, bark); }
      if (k % 3 === 0) g.spots.push({ p: at(0.9), n: nnOf(o) });
    }
  }
  // the dark inside, close round the stem
  if (airy < 0.5) for (let k = 0; k < (low ? 8 : 26); k++) { const t = k / (low ? 8 : 26), a = k * GOLDEN, c = tint(rand, 0.2), r = R * 0.5 * (1 - t) + H * 0.006; card(g.leaves, [0, y0 + (H - y0) * t * 0.93, 0], norm([Math.cos(a), 0.7, Math.sin(a)]), [0, 1, 0.2], norm([Math.cos(a), 0.4, Math.sin(a)]), r * 1.7, r * 1.7, c, c, 0, 1); }
  // the leader at the top
  for (let k = 0; k < 3; k++) card(g.leaves, [0, H * 0.94, 0], [0, 1, 0], polar(k * 1.05, 1, 0), norm(polar(k * 1.05, 1, 0.6)), H * 0.06, H * 0.03, tint(rand, 0.8), tint(rand, 0.95), 0, 1);
}
const nnOf = (o: V): V => norm([o[0], 0.4, o[2]]);

/** A dense flame of upright sprays: juniper, thuja, holly. */
function growCypress(g: Grow) {
  const { H, R, look: L, rand, low } = g, bark = barkOf(g), tr = H * 0.01 + R * 0.03;
  tube(g.wood, [[0, -Math.min(0.3, H * 0.05), 0], [0, H * 0.04, 0], [0, H * 0.7, 0]], [tr * 1.5, tr, tr * 0.4], 7, bark, clamp(tr * 7, 0.3, 1.6));
  const f = rand() * TAU, w = (t: number, a: number) => (t < 0.2 ? 0.8 + t : Math.pow(Math.max(0, 1.0 - t) / 0.8, 0.8)) * (1 + 0.09 * Math.sin(a * 3 + f + t * 9) + 0.06 * Math.sin(a * 7 - t * 14));
  const n = low ? 110 : 430, size = Math.max(R * 0.62, H * 0.075) * (low ? 1.45 : 1) * (0.7 + 0.3 * (L.leaf ?? 1));
  for (const inner of [true, false]) for (let k = 0; k < (inner ? n * 0.3 : n); k++) {
    const t = Math.pow((k + 0.5) / (inner ? n * 0.3 : n), 0.85) * 0.93, a = k * GOLDEN + rand() * 0.4, r = R * w(t, a) * (inner ? 0.45 : between(rand, 0.68, 0.84)), o: V = [Math.cos(a), 0, Math.sin(a)], p = polar(a, r, H * (0.015 + t * 0.93)), s = size * between(rand, 0.75, 1.15) * (1 - t * 0.5);
    const d = norm(add([o[0] * 0.42 * (1 - t), 1, o[2] * 0.42], onSphere(rand), 0.28)), sh = inner ? 0.36 : (0.7 + 0.22 * t) * between(rand, 0.75, 1.15);
    card(g.leaves, add(p, d, -s * 0.25), d, norm(add(o, onSphere(rand), 0.55)), norm([o[0], 0.35, o[2]]), s, s * 0.72, tint(rand, sh * 0.6), tint(rand, Math.min(1, sh * 1.4)), -0.04, low ? 1 : 2);
    if (!inner && k % 5 === 0) g.spots.push({ p: add(p, o, R * 0.14), n: o });
  }
  for (let k = 0; k < 4; k++) card(g.leaves, [0, H * (0.87 + 0.02 * k), 0], [0, 1, 0], polar(k * 0.8, 1, 0), norm(polar(k * 0.8, 1, 0.6)), H * (0.12 - 0.015 * k), H * 0.05, tint(rand, 0.6), tint(rand, 0.9), 0, 1);
}

function growPalm(g: Grow) {
  const { H, R, look: L, rand, low } = g, bark = barkOf(g);
  const tr = clamp(H * 0.013, 0.09, 0.26), top = H * 0.84, lean = H * 0.07 * between(rand, -1, 1), a0 = rand() * TAU, segs = low ? 5 : 10;
  const at = (t: number): V => polar(a0, lean * t * t, top * t);
  tube(g.wood, [[0, -0.3, 0], ...Array.from({ length: segs + 1 }, (_, k) => at(k / segs))], [tr * 1.9, ...Array.from({ length: segs + 1 }, (_, k) => tr * (1 + 0.6 * Math.exp((-k / segs) * 9) - 0.25 * (k / segs)))], low ? 7 : 11, bark, 1.5);
  const head = at(1), n = low ? 14 : L.blades ?? 24;
  for (let k = 0; k < n; k++) {
    const t = (k + 0.5) / n, a = k * GOLDEN + between(rand, -0.15, 0.15), len = R * between(rand, 1.05, 1.28), line = arc(head, a, 1.35 - 1.65 * t, len, 1.5 - 0.5 * t, low ? 5 : 9);
    // the oldest fronds hang and yellow
    const old = clamp((t - 0.8) * 5, 0, 1);
    ribbon(g.leaves, line, a, () => R * 0.42, (q) => { const c = tint(rand, 0.98 - 0.34 * t - 0.2 * (1 - q) * (1 - t)); return [clamp(c[0] * (1 + 0.4 * old), 0, 1), c[1] * (1 - 0.1 * old), c[2] * (1 - 0.4 * old)]; }, -0.42);
  }
  for (let k = 0; k < (L.fruits ?? 8); k++) g.spots.push({ p: add(head, polar(k * GOLDEN, tr * 2, -tr * between(rand, 0.6, 2.6))), n: [Math.cos(k * GOLDEN), -0.3, Math.sin(k * GOLDEN)] });
}

/** A leaf blade on its stalk, as a banana's or a taro's: `stalk` is the bare part, 0 to 1. */
const paddle = (w: number, stalk: number, thin = 0.05) => (t: number) => (t < stalk ? w * thin : w * Math.max(0.03, Math.pow(Math.sin(Math.PI * Math.pow((t - stalk) / (1 - stalk), 0.72)), 0.75)));

function growBanana(g: Grow) {
  const { H, R, rand, low } = g, stem = rgb('#8a9a4e');
  const stems = low ? 1 : 3;
  for (let s = 0; s < stems; s++) {
    const k = s === 0 ? 1 : between(rand, 0.5, 0.72), foot = polar(s * 2.2 + rand(), s === 0 ? 0 : R * 0.26, 0), h = H * 0.62 * k, tr = H * 0.03 * k;
    const top = add(foot, [0, h, 0]);
    tube(g.wood, [add(foot, [0, -0.2, 0]), mix(foot, top, 0.5), top], [tr * 1.5, tr * 1.15, tr * 0.7], low ? 6 : 10, (t) => shaded(stem, 0.7 + 0.35 * t), 1);
    const n = s === 0 ? (low ? 6 : 9) : 6;
    for (let i = 0; i < n; i++) {
      const a = i * GOLDEN + s, t = i / n;
      const pts = arc(top, a, 1.42 - 0.85 * t, R * 1.15 * k * between(rand, 0.9, 1.1), 1.65, low ? 6 : 11);
      ribbon(g.leaves, pts, a, paddle(R * 0.4 * k, 0.1, 0.12), (q) => tint(rand, 0.98 - 0.26 * t - 0.1 * q), -0.3);
    }
    if (s === 0) for (let i = 0; i < 26; i++) g.spots.push({ p: add(top, polar(0.6 + (i % 5) * 0.55, tr * 2.4, -tr * (1.2 + Math.floor(i / 5) * 1.6))), n: polar(0.6 + (i % 5) * 0.55, 1, 0.6) });
  }
}

function growPapaya(g: Grow) {
  const { H, R, rand, low } = g, bark = barkOf(g), tr = H * 0.024, top: V = [0, H * 0.8, 0];
  tube(g.wood, [[0, -0.2, 0], [0, H * 0.4, 0], top], [tr * 1.5, tr, tr * 0.7], low ? 6 : 9, bark, 0.8);
  const n = low ? 9 : 16;
  for (let i = 0; i < n; i++) {
    const a = i * GOLDEN, t = i / n, line = arc(top, a, 1.25 - 1.2 * t, R * 0.72, 0.5, 2);
    tube(g.leaves, line, [tr * 0.22, tr * 0.18, tr * 0.12], 3, () => [0.8, 0.8, 0.62]);
    const hub = line[2], d = norm([Math.cos(a), -0.25 - t * 0.3, Math.sin(a)]), s = R * 0.95;
    card(g.leaves, add(hub, d, -s * 0.48), d, [0, 1, 0], norm([Math.cos(a) * 0.4, 1, Math.sin(a) * 0.4]), s, s, tint(rand, 0.85 - 0.3 * t), tint(rand, 0.98 - 0.3 * t), 0.2, 3);
  }
  for (let i = 0; i < 14; i++) g.spots.push({ p: add(top, polar(i * GOLDEN, tr * 1.9, -H * 0.03 - H * 0.016 * i)), n: polar(i * GOLDEN, 1, -0.4) });
}

function growBamboo(g: Grow) {
  const { H, R, rand, low } = g, c = rgb(g.look.bark ?? '#8a9a45'), n = low ? 9 : 22;
  for (let i = 0; i < n; i++) {
    const a = i * GOLDEN, r0 = R * 0.42 * Math.sqrt((i + 0.5) / n), h = H * between(rand, 0.72, 1), lean = R * between(rand, 0.25, 0.62);
    const at = (t: number): V => [Math.cos(a) * (r0 + lean * t * t * t), h * (t - 0.06 * t * t * t) / 0.94, Math.sin(a) * (r0 + lean * t * t * t)];
    const tr = H * 0.0065 * between(rand, 0.8, 1.2), segs = low ? 3 : 6, k0 = between(rand, 0.75, 1.1);
    tube(g.wood, Array.from({ length: segs + 1 }, (_, k) => at(k / segs)), Array.from({ length: segs + 1 }, (_, k) => tr * (1 - 0.8 * (k / segs))), low ? 4 : 6, (t) => shaded(c, k0 * (0.75 + 0.35 * t)), 1);
    for (let k = 0; k < (low ? 5 : 15); k++) {
      const t = between(rand, 0.28, 1), p = at(t), b = rand() * TAU, len = clamp(R * 0.62, 0.3, 1.5) * between(rand, 0.75, 1.2) * (low ? 1.4 : 1), o: V = [Math.cos(b), 0, Math.sin(b)], sh = 0.45 + 0.45 * t;
      card(g.leaves, p, norm([o[0], 0.25, o[2]]), norm(add([0, 1, 0], onSphere(rand), 0.6)), norm([o[0] * 0.7, 0.8, o[2] * 0.7]), len, len * 0.85, tint(rand, sh * 0.75), tint(rand, sh * 1.1), 0.4);
    }
  }
}

/** Long shoots from the ground: raspberries, roses, willow whips, broom. */
function growCanes(g: Grow) {
  const { H, R, look: L, rand, low } = g, bark = barkOf(g), n = Math.round((L.blades ?? 9) * (low ? 0.6 : 1));
  const lean = L.lean ?? 0.4, tr = H * 0.006;
  for (let i = 0; i < n; i++) {
    const a = i * GOLDEN, foot = polar(a, R * 0.18 * Math.sqrt(i / n), 0), reach = R * Math.sqrt((i + 0.6) / n), h = H * between(rand, 0.75, 1);
    const at = (t: number): V => add(foot, [Math.cos(a) * reach * Math.pow(t, 1.6), h * (t - lean * 0.42 * t * t * t) / (1 - lean * 0.42), Math.sin(a) * reach * Math.pow(t, 1.6)]);
    const segs = 5;
    tube(g.wood, Array.from({ length: segs + 1 }, (_, k) => at(k / segs)), Array.from({ length: segs + 1 }, (_, k) => tr * (1.2 - 0.95 * (k / segs))), 4, bark);
    const m = Math.round((low ? 5 : 9) + 40 / n), size = clamp(Math.max(R, H * 0.22) * 0.62, 0.06, 0.75) * (0.6 + 0.4 * (L.leaf ?? 1)) * (low ? 1.3 : 1);
    for (let k = 0; k < m; k++) {
      const t = 0.1 + 0.9 * ((k + rand()) / m), p = at(Math.min(1, t)), b = k * GOLDEN + rand(), o: V = [Math.cos(b), 0, Math.sin(b)], n1 = norm([o[0] * 0.6 + Math.cos(a) * 0.4, 0.75, o[2] * 0.6 + Math.sin(a) * 0.4]), sh = 0.42 + 0.42 * (p[1] / H);
      card(g.leaves, p, norm([o[0], lean < 0.3 ? 1 : 0.45, o[2]]), norm(add(n1, onSphere(rand), 0.4)), n1, size * between(rand, 0.75, 1.15), size * 0.9, tint(rand, sh * 0.72), tint(rand, sh * 1.18), 0.22);
      if (t > 0.35) for (const q of [0.4, 0.75]) g.spots.push({ p: add(p, [o[0], 0.25, o[2]], size * q * 0.7), n: n1 });
    }
  }
}

function growCactus(g: Grow) {
  const { H, R, look: L, rand, low } = g;
  if (L.fruits && L.fruits < 10) {
    // a climbing cactus: a post with stems spilling over the top
    tube(g.posts, [[0, -0.3, 0], [0, H * 0.86, 0]], [0.06, 0.06], 6, () => rgb('#8a6a48'));
    for (let i = 0; i < (low ? 9 : 16); i++) {
      const a = i * GOLDEN, line = arc([0, H * 0.84, 0], a, 1.1, H * between(rand, 0.75, 1), 3.2, 8), w = clamp(R * 0.075, 0.03, 0.08);
      tube(g.leaves, line, line.map((_, k) => w * (1 - 0.6 * (k / 8))), 3, (t) => tint(rand, 0.9 - 0.3 * t));
      g.spots.push({ p: line[4 + (i % 3)], n: polar(a, 1, 0.2) });
    }
    for (let i = 0; i < 4; i++) { const a = i * 1.6; tube(g.leaves, [0, 0.35, 0.7, 1].map((t) => polar(a + t * 1.4, 0.09, H * 0.86 * t)), [0.05, 0.045, 0.045, 0.04], 3, (t) => tint(rand, 0.55 + 0.3 * t)); }
    return;
  }
  // flat pads, each growing from the rim of the last
  const pad = (foot: V, a: number, up: number, size: number, depth: number) => {
    const d = norm([Math.cos(a) * Math.cos(up), Math.sin(up), Math.sin(a) * Math.cos(up)]), c = add(foot, d, size * 0.92), face = a + Math.PI / 2 + between(rand, -0.5, 0.5);
    const { verts, faces } = ICO[low ? 1 : 2], base = g.leaves.pos.length / 3, x = norm(cross(d, [Math.cos(face), 0.01, Math.sin(face)])), z = cross(d, x), k0 = between(rand, 0.85, 1);
    for (const v of verts) {
      const p = add(add(add(c, d, v[1] * size), x, v[0] * size * 0.72), z, v[2] * size * 0.17), n = norm(add(add([d[0] * v[1], d[1] * v[1], d[2] * v[1]], x, v[0]), z, v[2] * 3));
      g.leaves.v(p, n, shaded([1, 1, 1], k0 * (0.6 + 0.4 * clamp(p[1] / H, 0, 1))), 0.5 + v[0] * 0.42, 0.5 + v[1] * 0.42);
    }
    for (const f of faces) g.leaves.idx.push(base + f);
    const rim = (b: number): V => add(add(c, d, Math.cos(b) * size * 0.95), x, Math.sin(b) * size * 0.7);
    if (depth >= 2) for (const b of [-0.7, 0, 0.7]) g.spots.push({ p: rim(b), n: d });
    if (depth >= (low ? 2 : 3) || c[1] + size > H * 0.95) return;
    for (const b of [-0.75, 0.6]) if (depth < 2 || rand() < 0.75) pad(rim(b), a + (b > 0 ? 0.5 : -0.6) + between(rand, -0.5, 0.5), clamp(up + b * 0.5 + 0.12, 0.7, 2.4), size * between(rand, 0.72, 0.9), depth + 1);
  };
  for (let i = 0; i < (low ? 3 : 5); i++) pad(polar(i * 1.26, R * 0.2, -H * 0.02), i * 1.26, 1.05, H * 0.17, 0);
}

// ------------------------------------------------------------------------------------- climbers

function growTrellis(g: Grow) {
  const { H, R, look: L, rand, low } = g, bark = barkOf(g), post = rgb('#7a5c3e'), wire = rgb('#9a9a94');
  const pw = 0.05;
  for (const x of [-R, R]) tube(g.posts, [[x, -0.4, 0], [x, H, 0]], [pw, pw], 6, (t) => shaded(post, 0.8 + 0.25 * t));
  for (const y of [0.42, 0.7, 0.96]) tube(g.posts, [[-R, H * y, 0], [R, H * y, 0]], [0.012, 0.012], 3, () => wire);
  const tr = clamp(H * 0.014, 0.02, 0.05);
  tube(g.wood, [[0, -0.1, 0], [tr, H * 0.25, tr], [-tr, H * 0.44, 0], [0, H * 0.94, 0]], [tr * 1.6, tr * 1.2, tr, tr * 0.6], 7, bark, 0.4);
  for (const y of [0.44, 0.71, 0.94]) for (const s of [-1, 1]) tube(g.wood, [[0, H * y, 0], [s * R * 0.5, H * (y + 0.012), 0.02], [s * R * 0.94, H * y, 0]], [tr * 0.7, tr * 0.5, tr * 0.2], 5, bark, 0.4);
  const rz = clamp(R * 0.16, 0.12, 0.3), size = clamp(H * 0.22, 0.2, 0.62) * (0.6 + 0.4 * (L.leaf ?? 1)) * (low ? 1.35 : 1), m = low ? 60 : 230;
  for (const inner of [true, false]) for (let k = 0; k < (inner ? m * 0.25 : m); k++) {
    // shoots off the wires: most hang over, a few still climb
    const x = between(rand, -1, 1) * R * 0.95, row = [0.44, 0.71, 0.94][k % 3], s = Math.floor(k / 3) % 2 ? 1 : -1, y = H * (row + between(rand, -0.03, 0.02)), climbs = rand() < 0.2;
    const p: V = [x, y, s * rz * (inner ? 0 : between(rand, 0.1, 0.6))], n = norm([between(rand, -0.35, 0.35), 0.55, s]), d = norm([between(rand, -0.8, 0.8), climbs ? 1 : -0.75, s * between(rand, 0.1, 0.8)]), sh = inner ? 0.22 : (0.5 + 0.34 * (y / H)) * between(rand, 0.75, 1.15);
    card(g.leaves, p, d, norm(add([0, 0.3, s], onSphere(rand), 0.5)), n, size * between(rand, 0.75, 1.15) * (climbs ? 0.55 : 1), size * 0.95, tint(rand, sh * 0.75), tint(rand, Math.min(1, sh * 1.15)), 0.08);
    if (!inner && k % 4 === 0) g.spots.push({ p: [x, H * (row - 0.09), s * (rz + size * 0.22)], n });
    if (k % 6 === 0) tube(g.twigs, [[x, H * row, 0], [x + between(rand, -0.1, 0.1), H * (row + between(rand, 0.07, 0.15)), between(rand, -0.4, 0.4) * rz]], [tr * 0.25, tr * 0.06], 3, bark);
  }
}

function growPole(g: Grow) {
  const { H, look: L, rand, low } = g, R = Math.max(g.R, H * 0.12), post = rgb('#9a7a52');
  const tall = H > 3, legs = tall ? 1 : 3;
  for (let i = 0; i < legs; i++) {
    const a = (i / legs) * TAU + 0.4;
    tube(g.posts, [polar(a, tall ? 0 : R * 0.8, -0.2), polar(a + Math.PI, tall ? 0 : R * 0.12, H)], [tall ? 0.05 : 0.014, tall ? 0.045 : 0.011], 5, (t) => shaded(post, 0.8 + 0.25 * t));
  }
  const w = (t: number) => R * (tall ? 0.5 + 0.35 * Math.sin(t * 5 + 1) : 0.92 - 0.62 * t);
  for (let i = 0; i < 2; i++) tube(g.wood, Array.from({ length: 13 }, (_, k) => polar(i * Math.PI + k * 0.9, w(k / 12) * 0.62, (H * 0.96 * k) / 12)), Array.from({ length: 13 }, (_, k) => H * 0.005 * (1.2 - k / 13)), 3, () => rgb('#6a8a3a'));
  const size = clamp(R * 0.95, 0.1, 0.65) * (0.6 + 0.4 * (L.leaf ?? 1)) * (low ? 1.3 : 1), m = low ? 34 : 130;
  for (const inner of [true, false]) for (let k = 0; k < (inner ? m * 0.25 : m); k++) {
    const t = (k + rand()) / (inner ? m * 0.25 : m), a = k * GOLDEN, o: V = [Math.cos(a), 0, Math.sin(a)], p = polar(a, w(t) * (inner ? 0.1 : between(rand, 0.4, 0.75)), H * (0.02 + 0.93 * t)), n = norm([o[0], 0.45, o[2]]), sh = inner ? 0.22 : (0.45 + 0.4 * t) * between(rand, 0.75, 1.15);
    card(g.leaves, p, norm(add([o[0] * 0.5, between(rand, -0.8, 0.6), o[2] * 0.5], onSphere(rand), 0.5)), norm(add(n, onSphere(rand), 0.5)), n, size * between(rand, 0.75, 1.15), size, tint(rand, sh * 0.75), tint(rand, Math.min(1, sh * 1.15)), 0.12);
    if (!inner && k % 2 === 0 && t > 0.12) g.spots.push({ p: polar(a, w(t) + size * 0.12, p[1]), n });
  }
}

// ---------------------------------------------------------------------------------------- herbs

function growGrass(g: Grow) {
  const { H, look: L, rand, low } = g, R = Math.max(g.R, H * 0.16), n = Math.round(((L.blades ?? 30) * (low ? 0.2 : 0.42)) + 4), lean = L.lean ?? 0.35;
  const eared = !!L.ears, h = eared ? H * 0.82 : H;
  // tufts of blades on cards, upright in the middle and arching out round the edge
  for (let i = 0; i < n; i++) {
    const a = i * GOLDEN + rand() * 0.4, q = Math.sqrt((i + 0.3) / n), out = lean * 0.75 * q, len = (h * between(rand, 0.85, 1.05)) / Math.max(0.6, Math.cos(out)), pts = arc(polar(a, R * 0.3 * q, -0.01), a, Math.PI / 2 - out, len, lean * 1.5 * q, low ? 2 : 4), wid = Math.max(len * 0.75, R * 0.5), k0 = between(rand, 0.72, 1);
    // half of them stand edge on, or the clump would look like an open flower
    ribbon(g.leaves, pts, a + (i % 2 ? between(rand, 0.9, 1.6) : between(rand, -0.3, 0.3)), () => wid, (t) => tint(rand, k0 * (0.45 + 0.55 * t)), 0.12);
  }
  if (eared) {
    const straw = rgb('#d8b860');
    for (let i = 0; i < (low ? 8 : 24); i++) {
      const a = i * GOLDEN + 1, pts = arc(polar(a, R * 0.3 * Math.sqrt(i / 24), 0), a, Math.PI / 2 - lean * 0.3, H * between(rand, 0.86, 0.98), lean * 0.7, 3), top = pts[3];
      tube(g.leaves, pts, pts.map(() => H * 0.0035), 3, (t) => tint(rand, 0.55 + 0.35 * t));
      if (L.ears === 'wheat') blob(g.fruit, add(top, [0, H * 0.04, 0]), [H * 0.009, H * 0.05, H * 0.009], (_, nn) => shaded(straw, 0.8 + 0.2 * nn[1]), rand, 0.2, 0);
      else for (let k = 0; k < 6; k++) { const b = k * GOLDEN; blob(g.fruit, add(top, polar(b, H * 0.03 * (1 - k / 8), H * 0.018 * k - H * 0.03)), [H * 0.011, H * 0.016, H * 0.011], () => shaded(straw, between(rand, 0.75, 1)), null, 0, 0); }
    }
  }
}

function growCorn(g: Grow) {
  const { H, look: L, rand, low } = g, R = Math.max(g.R, H * 0.22), a0 = rand() * TAU, n = low ? 7 : 11;
  const tr = H * 0.012;
  tube(g.leaves, [[0, 0, 0], [0, H * 0.5, 0], [0, H * 0.9, 0]], [tr * 1.4, tr, tr * 0.5], 5, (t) => tint(rand, 0.6 + 0.25 * t));
  for (let i = 0; i < n; i++) {
    const t = 0.07 + 0.72 * (i / n), a = a0 + i * Math.PI + between(rand, -0.3, 0.3), len = R * 2.3 * Math.sin(Math.PI * (0.28 + 0.52 * (i / n)));
    ribbon(g.leaves, arc([0, H * t, 0], a, 1.15, len, 2, low ? 5 : 10), a, (q) => H * 0.066 * Math.pow(Math.sin(Math.PI * (0.12 + 0.87 * q)), 0.7), (q) => tint(rand, 0.62 + 0.25 * t + 0.1 * (1 - q)), 0.4);
  }
  if (L.heart) { blob(g.fruit, [0, H * 0.93, 0], [H * 0.028, H * 0.075, H * 0.028], () => shaded(rgb(L.heart!), between(rand, 0.75, 1.1)), rand, 0.2, 1); return; }
  const straw = rgb('#d8c078');
  for (let k = 0; k < 7; k++) tube(g.leaves, [[0, H * 0.88, 0], polar(k * 0.9, H * 0.018, H * 0.95), polar(k * 0.9, H * (k ? 0.045 : 0), H * 0.99)], [tr * 0.4, tr * 0.3, tr * 0.12], 3, () => shaded(straw, 1.05));
  for (const s of [0, 1]) {
    const a = a0 + s * Math.PI + 0.5, p = polar(a, H * 0.022, H * (0.42 + 0.09 * s));
    blob(g.leaves, p, [H * 0.018, H * 0.05, H * 0.018], () => [0.95, 1, 0.8], null, 0, 0);
    blob(g.fruit, add(p, [0, H * 0.036, 0]), [H * 0.014, H * 0.034, H * 0.014], () => rgb('#eec845'), null, 0, 0);
  }
}

const ovate = (w: number) => (t: number) => w * Math.max(0.03, Math.pow(Math.sin(Math.PI * clamp(0.06 + 0.94 * Math.pow(t, 1.15), 0, 1)), 0.6));

/** Leaves from one crown at the ground: salads, roots, onions, bulbs, aloes, ferny herbs. */
function growRosette(g: Grow, floor = 0) {
  const { H, look: L, rand, low } = g, R = Math.max(g.R, H * 0.22), flowering = !!L.flower && floor === 0;
  const kind = L.blade ?? 'stalked', n = Math.max(4, Math.round((L.blades ?? 12) * (low ? 0.65 : 1))), lean = L.lean ?? 0.45;
  const h = H * (flowering && kind !== 'tube' ? 0.72 : kind === 'tube' && flowering ? 0.88 : 1), stalk = rgb(L.bark ?? '#8fb060');
  for (let i = 0; i < n; i++) {
    const q = Math.sqrt((i + 0.6) / n), a = i * GOLDEN + between(rand, -0.15, 0.15), out = clamp(lean * 1.35 * q, 0.02, 1.3);
    const len = Math.min(Math.hypot(h, R * 0.6), Math.max(h / Math.max(0.35, Math.cos(out)), R)) * between(rand, 0.86, 1.08) * (1 - 0.12 * q);
    const foot = polar(a, R * 0.1 * q, floor), light = (t: number) => tint(rand, 0.5 + 0.34 * t + 0.16 * (1 - q));
    const rise = Math.PI / 2 - out, segs = low ? 4 : 8;
    if (kind === 'tube') tube(g.leaves, arc(foot, a, rise, len, lean * 1.1 * between(rand, 0.4, 1.3), segs), Array.from({ length: segs + 1 }, (_, k) => H * (low ? 0.02 : 0.015) * (1.15 - k / segs)), 4, light);
    else if (kind === 'strap') {
      const pts = arc(foot, a, rise, len, lean * 1.9, segs + 1);
      if (L.bark) tube(g.leaves, [foot, mix(foot, pts[2], 0.8)], [H * 0.022, H * 0.016], 5, () => [1, 1, 1]);
      ribbon(g.leaves, pts, a, (t) => H * 0.62 * (L.broad ?? 0.09) * (t < 0.6 ? 1 : Math.max(0.05, 1 - Math.pow((t - 0.6) / 0.4, 2))), light, 0.35);
    } else if (kind === 'thick') {
      const w = len * 0.15, pts = arc(foot, a, rise, len, -0.3, segs);
      ribbon(g.leaves, pts, a, (t) => w * Math.pow(1 - t, 0.75) + 0.001, light, 0.7);
    } else if (kind === 'feather') {
      const pts = arc(foot, a, rise, len, lean * 1.5, low ? 3 : 6);
      ribbon(g.leaves, pts, a, () => len * 0.52, light, -0.2);
    } else {
      const pts = arc(foot, a, rise, len, lean * 2, low ? 5 : 9), broad = len * (L.broad ?? 0.42);
      if (kind === 'stalked') tube(g.wood, [pts[0], pts[1], pts[2]], [H * 0.022, H * 0.016, H * 0.009], 4, (t) => shaded(stalk, 1.05 - 0.15 * t));
      const wave = between(rand, 0.85, 1.15);
      ribbon(g.leaves, pts, a, kind === 'ovate' ? ovate(broad * wave) : paddle(broad * wave, 0.28, 0.06), light, 0.3, g.pic.leaves === 'ruffle' ? 0.16 : 0.08);
    }
  }
  if (kind === 'thick' && L.heart) {
    blob(g.fruit, [0, H * 0.5, 0], [H * 0.11, H * 0.17, H * 0.11], () => shaded(rgb(L.heart!), between(rand, 0.75, 1.05)), rand, 0.07, 1);
    for (let k = 0; k < 9; k++) leaf(g.fruit, [0, H * 0.64, 0], norm([Math.cos(k * GOLDEN) * 0.6, 1, Math.sin(k * GOLDEN) * 0.6]), norm([Math.cos(k * GOLDEN), 0.6, Math.sin(k * GOLDEN)]), H * 0.22, H * 0.05, rgb('#6a8a5a'), 0);
  }
  if (flowering) stemFlowers(g, R, h * 0.4);
}

/** A cabbage or its kin: outer leaves round a tight heart. */
function growHead(g: Grow) {
  const { H, look: L, rand, low } = g, R = Math.max(g.R, H * 0.3), kohl = L.lean != null && L.lean < 0.3;
  growRosette(kohl ? { ...g, look: { ...L, flower: undefined } } : { ...g, look: { ...L, flower: undefined, blade: 'ovate' } }, kohl ? H * 0.3 : 0);
  const inLeaf = L.heart === 'leaf', c: V = inLeaf ? [1, 1, 0.92] : rgb(L.heart!), m = inLeaf ? g.leaves : g.wood;
  if (kohl) { blob(m, [0, H * 0.22, 0], [H * 0.24, H * 0.21, H * 0.24], (_, n) => shaded(c, 0.8 + 0.2 * n[1]), null, 0, 1); return; }
  const r = Math.min(R * 0.5, H * (inLeaf ? 0.42 : 0.3)), y = inLeaf ? H - r * 0.86 : H * 0.62;
  blob(m, [0, y, 0], [r, r * 0.82, r], (_, n) => shaded(c, 0.72 + 0.28 * n[1]), rand, inLeaf ? 0.05 : 0.09, 1);
  if (inLeaf) for (let k = 0; k < 7; k++) { const a = k * GOLDEN; ribbon(m, arc(polar(a, r * 0.8, y - r * 0.85), a, 1.15, r * 2.5, -1.7, low ? 5 : 9), a, ovate(r * 2.1), (t) => tint(rand, 0.72 + 0.26 * t), -0.35, 0.1); }
  else for (let k = 0; k < (low ? 10 : 46); k++) { const d = onSphere(rand, 0.75), q = r * between(rand, 0.16, 0.26) * (low ? 1.5 : 1); blob(m, [d[0] * r * 0.92, y + Math.abs(d[1]) * r * 0.74, d[2] * r * 0.92], [q, q, q], (_, n) => shaded(c, 0.62 + 0.42 * n[1]), rand, 0.18, 0); }
}

/** A leafy, branching herb: tomatoes, beans, basil, mint, most garden flowers. */
function growBushy(g: Grow) {
  const { H, look: L } = g, R = Math.max(g.R, H * 0.2), tops = !!L.flower && !['blossom', 'truss'].includes(L.flower);
  const h = H * (tops ? (L.flower === 'spike' ? 0.66 : 0.82) : 1);
  if (L.stake) tube(g.posts, [[R * 0.12, -0.15, 0], [R * 0.12, H * 1.02, 0]], [0.012, 0.011], 6, () => rgb('#9a8058'));
  growTree({ ...g, H: h, R }, 'herb');
  if (tops) stemFlowers(g, R, h * 0.7);
}

/** Upright stems with leaves all the way up: sunflowers, okra, amaranth, ginger. */
function growStalk(g: Grow) {
  const { H, look: L, rand, low } = g, R = Math.max(g.R, H * 0.13), stems = L.stems ?? 1, stem = rgb(L.bark ?? '#7f9a4a');
  const tops: V[] = [];
  for (let s = 0; s < stems; s++) {
    const a0 = s * GOLDEN, foot = stems > 1 ? polar(a0, R * 0.3 * Math.sqrt((s + 0.5) / stems), 0) : [0, 0, 0] as V, h = H * (s ? between(rand, 0.72, 0.95) : 1) * (L.heart ? 0.86 : 0.94);
    const top = add(foot, polar(a0, stems > 1 ? R * 0.3 : 0, h)), tr = H * (stems > 2 ? 0.006 : 0.0095);
    tube(g.wood, [foot, add(mix(foot, top, 0.5), polar(a0 + 2, H * 0.008, 0)), top], [tr * 1.4, tr * 1.1, tr * 0.6], 5, (t) => shaded(stem, 0.8 + 0.25 * t));
    tops.push(top);
    const n = Math.round((L.blades ?? 13) * (low ? 0.65 : 1));
    for (let i = 0; i < n; i++) {
      const t = 0.1 + 0.86 * ((i + 0.5) / n), a = i * GOLDEN + s, len = Math.max(R * 0.95, H * 0.12) * (L.leaf ?? 1) * 0.8 * (0.62 + 0.6 * Math.sin(Math.PI * Math.pow(t, 0.8)));
      ribbon(g.leaves, arc(mix(foot, top, t), a, 0.75, len, 1.3, low ? 4 : 7), a, paddle(len * (L.broad ?? 0.5), 0.14, 0.07), (q) => tint(rand, 0.5 + 0.38 * t + 0.08 * q), 0.3);
      if (t > 0.3) g.spots.push({ p: add(mix(foot, top, t), polar(a + 0.8, H * 0.03, H * 0.02)), n: polar(a, 1, 0.3) });
    }
    if (L.heart) {
      const c = rgb(L.heart), r = H * 0.026;
      for (let k = 0; k < 6; k++) blob(g.wood, add(top, [0, H * (0.105 - 0.03 * k), 0]), [r * (0.45 + 0.13 * k), H * 0.03, r * (0.45 + 0.13 * k)], () => shaded(c, between(rand, 0.75, 1.1)), rand, 0.3, 0);
      for (let k = 0; k < 7; k++) blob(g.wood, add(top, polar(k * GOLDEN, r * 1.5, -H * 0.01 * k)), [r * 0.5, H * 0.03, r * 0.5], () => shaded(c, between(rand, 0.7, 1)), rand, 0.3, 0);
    }
  }
  if (L.flower === 'daisy' && (L.flowers ?? 1) <= 4) tops.forEach((t, i) => { const a = 0.9 + i, r = Math.max(L.flowerR ?? 0.1, R * 0.3); flowerHead(g, add(t, polar(a, r * 0.25, 0)), norm([Math.cos(a), 0.55, Math.sin(a)]), r); });
  else if (L.flower && L.flower !== 'truss' && L.flower !== 'cup') tops.forEach((t) => flowerHead(g, t, [0, 1, 0], L.flowerR ?? 0.04));
}

/** A few very big leaves, each on its own stalk: rhubarb, taro, courgettes. */
function growBigLeaf(g: Grow) {
  const { H, look: L, rand, low } = g, R = Math.max(g.R, H * 0.3), n = Math.round((L.blades ?? 8) * (low ? 0.75 : 1)), stalk = rgb(L.bark ?? '#8fae62');
  for (let i = 0; i < n; i++) {
    const q = Math.sqrt((i + 0.4) / n), a = i * GOLDEN + between(rand, -0.2, 0.2), hub = polar(a, R * 0.62 * q, H * (0.92 - 0.42 * q * q) * between(rand, 0.9, 1.04)), len = Math.max(R * 0.7, H * 0.34) * (L.leaf ?? 1) * between(rand, 0.85, 1.1);
    tube(g.wood, [polar(a, R * 0.05, 0), add(mix([0, 0, 0], hub, 0.55), [0, H * 0.1, 0]), hub], [H * 0.022, H * 0.016, H * 0.01], 4, (t) => shaded(stalk, 0.85 + 0.2 * t));
    const back = add(hub, polar(a, -len * 0.22, 0)), pts = arc(back, a, L.lean ? 0.9 : 0.3, len, 1.1, low ? 5 : 9);
    ribbon(g.leaves, pts, a, (t) => len * (L.broad ?? 0.8) * Math.max(0.04, Math.pow(Math.sin(Math.PI * clamp(0.1 + 0.89 * Math.pow(t, 0.75), 0, 1)), 0.7)), (t) => tint(rand, 0.94 - 0.26 * q - 0.08 * t), 0.22, 0.14);
  }
  for (let i = 0; i < 8; i++) g.spots.push({ p: polar(i * GOLDEN, R * 0.3, H * (L.flower ? 0.42 : 0.06)), n: [0, 1, 0] });
}

function growMushroom(g: Grow) {
  const { H, R, rand } = g, c = rgb('#e6ddca');
  for (let i = 0; i < 9; i++) {
    const a = i * GOLDEN, r = R * 0.42 * between(rand, 0.6, 1.1), p = polar(a, R * 0.55 * Math.sqrt(i / 9), H * between(rand, 0.45, 0.9));
    tube(g.wood, [[0, 0, 0], p], [H * 0.05, H * 0.035], 5, () => c);
    blob(g.leaves, p, [r, r * 0.32, r], (_, n) => tint(rand, 0.8 + 0.2 * n[1]), rand, 0.08, 1);
  }
}

/** Low growth that covers the ground: clover, thyme, strawberries, pumpkins. */
function growMat(g: Grow) {
  const { H, R, look: L, rand, low } = g, big = L.fruitAt === 'ground', size = clamp(Math.min(R * 0.55, H * (big ? 1.5 : 1.35)), 0.05, 1) * (low ? 1.35 : 1);
  const f = rand() * TAU, edge = (a: number) => R * (0.9 + 0.1 * Math.sin(a * 3 + f) + 0.07 * Math.sin(a * 7 - f)), n = low ? 34 : 150;
  for (let k = 0; k < n; k++) {
    // shoots running outwards, lying low at the rim and rising in the middle, a dark layer under them
    const under = k % 5 === 0, q = Math.sqrt((k + 0.5) / n), a = k * GOLDEN, b = a + between(rand, -1.3, 1.3), rise = under ? 0.1 : between(rand, 0.35, 1.5) * (1 - q * 0.4), r = Math.max(0, edge(a) * q - size * 0.45), o: V = [Math.cos(b), 0, Math.sin(b)];
    const d = norm([o[0], rise, o[2]]), sh = under ? 0.42 : between(rand, 0.66, 0.98), p = polar(a, r, under ? 0.01 : H * between(rand, 0.02, 0.35) * (1 - q * 0.6)), len = Math.min(size * between(rand, 0.8, 1.2), (H * 1.05 - p[1]) / Math.max(0.08, d[1]));
    card(g.leaves, p, d, norm(add([-o[0] * 0.2, 1, -o[2] * 0.2], onSphere(rand), 0.5)), norm([o[0] * 0.3, 1, o[2] * 0.3]), len, size, tint(rand, sh * 0.7), tint(rand, Math.min(1, sh * 1.12)), under ? 0 : 0.18);
    if (!under && k % 3 === 0) g.spots.push({ p: big ? polar(a, r, H * 0.28) : add(p, d, len * 0.75), n: [0, 1, 0] });
  }
}

// ---------------------------------------------------------------------------- flowers and fruit

function flowerHead(g: Grow, c: V, up: V, r: number) {
  const { look: L, rand, flowers: m, flower } = g, eye = rgb(L.eye ?? '#e8c040');
  const u = norm(cross(up, Math.abs(up[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0])), w = cross(up, u);
  const ring = (a: number): V => add([u[0] * Math.cos(a), u[1] * Math.cos(a), u[2] * Math.cos(a)], w, Math.sin(a));
  const col = () => shaded(flower, between(rand, 0.82, 1.04));
  switch (loosely(L) ? 'blossom' : L.flower) {
    case 'daisy': {
      const n = g.low ? 8 : 17;
      for (let k = 0; k < n; k++) { const d = ring((k / n) * TAU); leaf(m, add(c, d, r * 0.25), norm(add(d, up, 0.12)), up, r * 0.8, r * (g.low ? 0.5 : 0.3), col(), 0.12); }
      blob(m, add(c, up, r * 0.04), [r * 0.36, r * 0.36, r * 0.36].map((x, i) => x * (0.45 + 0.55 * (1 - Math.abs(up[i])))) as V, (_, nn) => shaded(eye, 0.8 + 0.2 * dot(nn, up)), null, 0, g.low ? 0 : 1);
      break;
    }
    case 'spike': {
      const h = r * 9;
      for (let k = 0; k < (g.low ? 8 : 18); k++) { const t = k / (g.low ? 8 : 18), a = k * GOLDEN, d = ring(a), s = r * (1.15 - 0.75 * t); leaf(m, add(add(c, up, h * (t - 0.75)), d, s * 0.2), norm(add(d, up, 0.7)), d, s * 1.5, s * 1.1, shaded(flower, between(rand, 0.75, 1.05)), 0); }
      break;
    }
    case 'umbel':
      for (let k = 0; k < (g.low ? 5 : 10); k++) { const q = Math.sqrt(k / 10), p = add(add(c, ring(k * GOLDEN), r * q), up, -r * 0.25 * q * q); blob(m, p, [r * 0.3, r * 0.17, r * 0.3], (_, nn) => shaded(flower, 0.78 + 0.22 * nn[1]), rand, 0.2, 0); }
      break;
    case 'globe':
      blob(m, c, [r, r * 0.92, r], (_, nn) => shaded(flower, between(rand, 0.72, 0.95) + 0.12 * nn[1]), rand, 0.16, 1);
      if (!g.low) for (let k = 0; k < 10; k++) { const d = onSphere(rand, 0.3); leaf(m, add(c, d, r * 0.8), norm(add(d, onSphere(rand), 0.3)), d, r * 0.55, r * 0.35, col(), 0); }
      break;
    case 'cup':
      for (let k = 0; k < 9; k++) { const inner = k >= 5, d = ring(k * (TAU / (inner ? 4 : 5)) + (inner ? 0.5 : 0)); leaf(m, add(c, up, -r * 0.2), norm(add(d, up, inner ? 1.5 : 0.45)), norm(add(up, d, 0.4)), r * (inner ? 0.85 : 1.15), r * 0.9, shaded(flower, inner ? 0.82 : between(rand, 0.92, 1.05)), 0); }
      break;
    case 'truss':
      for (let k = 0; k < (g.low ? 4 : 7); k++) { const d = onSphere(rand); blob(m, add(c, [d[0] * r, d[1] * r * 1.3, d[2] * r]), [r * 0.42, r * 0.42, r * 0.42], (_, nn) => shaded(flower, 0.8 + 0.2 * nn[1]), null, 0, 0); }
      break;
    default: { // a cluster of open blossoms, on a card
      if (L.flower === 'globe') { // a mophead: blossom all round a ball
        for (let k = 0; k < (g.low ? 6 : 14); k++) { const n = onSphere(rand, 0.15), d = norm(cross(n, onSphere(rand))), k0 = 0.72 + 0.28 * n[1]; card(m, add(add(c, n, r * 0.6), d, -r * 0.7), d, n, n, r * 1.4, r * 1.4, shaded(flower, k0), shaded(flower, k0 * 1.1), 0.15, 2); }
        break;
      }
      const d = ring(rand() * TAU);
      card(m, add(c, d, -r), d, L.flower === 'umbel' ? up : onSphere(rand), up, r * 2, r * 2, col(), col(), 0, 1);
    }
  }
}

/** Flower heads held above a herb on their own stems. */
function stemFlowers(g: Grow, R: number, from: number) {
  const { H, look: L, rand, low } = g, n = Math.max(1, Math.round((L.flowers ?? 7) * (low ? 0.6 : 1))), r = L.flowerR ?? 0.04, green = rgb('#7a9a4a');
  for (let i = 0; i < n; i++) {
    const a = i * GOLDEN + 0.4, q = Math.sqrt((i + 0.3) / n), top = polar(a, R * 0.72 * q, (H - r * (L.flower === 'spike' ? 2.2 : 0.8)) * between(rand, 0.84, 1) * (1 - 0.1 * q));
    tube(g.flowers, [polar(a, R * 0.25 * q, Math.min(from, top[1] * 0.6)), top], [Math.max(0.002, H * 0.005), Math.max(0.0015, H * 0.004)], 3, () => green);
    flowerHead(g, top, norm([Math.cos(a) * q * 0.55, 1, Math.sin(a) * q * 0.55]), r);
  }
}

/** Spread n picks over the spots, the same ones every time. */
function pick(spots: Spot[], n: number, rand: Rand): Spot[] {
  const from = spots.slice(), out: Spot[] = [];
  while (out.length < n && from.length) out.push(from.splice(Math.floor(rand() * from.length), 1)[0]);
  return out;
}

/** Open blossom, single or in clusters: painted on cards. The small flowers of herbs are modelled. */
const loosely = (L: Look) => (L.flower ?? 'blossom') === 'blossom' || (['truss', 'umbel', 'globe'].includes(L.flower!) && ['bush', 'cane', 'tree', 'cypress', 'trellis'].includes(L.habit));

/** `early`: it flowers before its leaves come, so the flowers sit right on the twigs. */
function addBlossom(g: Grow, early: boolean) {
  const { look: L, R, rand, low } = g, kind = L.flower ?? 'blossom';
  if (loosely(L)) g.pic.flowers = 'blossom';
  if (g.flowers.pos.length) return; // the herb's own flower stems are already there
  const loose = loosely(L), big = ['bush', 'cane', 'tree', 'cypress', 'trellis'].includes(L.habit);
  const n = L.flowers ?? (loose ? (L.showy ? 1000 : kind === 'umbel' || kind === 'globe' ? 40 : big ? 110 : 26) : kind === 'cup' ? (L.showy ? 110 : 26) : big ? 38 : 10);
  const r = Math.max(L.flowerR ?? 0, loose ? clamp(R * (L.showy ? 0.068 : 0.055), 0.02, 0.3) : big ? clamp(R * 0.06, 0.03, 0.3) : 0.02);
  let spots = early ? g.spots.map((s) => ({ p: add(s.p, s.n, -g.clear), n: s.n })) : g.spots;
  // a tree in full blossom has more clusters than twig ends: they line the twigs
  while (loose && L.showy && spots.length < n) spots = [...spots, ...spots.slice(0, g.spots.length).map((s) => ({ p: add(s.p, onSphere(rand), r * 1.4), n: norm(add(s.n, onSphere(rand), 0.5)) }))];
  // flat flower plates lie on top of the leaves, looking up
  if (kind === 'umbel' && loose) spots = spots.filter((s) => s.n[1] > 0.15).map((s) => ({ p: add(s.p, s.n, -g.clear * 0.3), n: norm(add(s.n, [0, 1, 0], 0.8)) }));
  for (const { p, n: up } of pick(spots, Math.round(n * (low ? 0.4 : 1)), rand)) {
    if (kind === 'spike') flowerHead(g, add(p, [0, 1, 0], r * 5), norm([up[0] * 0.3, 1, up[2] * 0.3]), r);
    else flowerHead(g, add(p, up, loose ? r * 0.2 : r * 0.9), up, r);
  }
}

function addFruit(g: Grow) {
  const { look: L, R, H, rand, low, fruitC } = g, m = g.fruit;
  if (m.pos.length) return; // grain and pineapples carry their own
  const tree = L.habit === 'tree', kind = L.fruit ?? 'ball';
  // big trees get bigger fruit than life, or none of it would show
  const r = Math.max((L.fruitR ?? 0.05) * (kind === 'cluster' ? 0.85 : 0.75), tree ? clamp(R * 0.021, 0, 0.12) : 0);
  let spots = g.spots;
  if (L.fruitAt === 'trunk') spots = Array.from({ length: 24 }, (_, i) => { const a = i * GOLDEN, y = H * between(rand, 0.1, 0.42); return { p: polar(a, H * 0.02 + R * 0.03 + r * 0.5, y), n: polar(a, 1, 0) }; });
  // pods and long fruit hang, so none of them stands on the top of the plant
  if (kind === 'long' && L.fruitAt !== 'ground' && spots.some((s) => s.n[1] < 0.35)) spots = spots.filter((s) => s.n[1] < 0.35);
  for (const { p, n } of pick(spots, Math.max(3, Math.round((L.fruits ?? 20) * (tree && kind !== 'cluster' && L.fruitAt !== 'trunk' ? 2.4 : 1.2) * (low ? 0.5 : 1))), rand)) {
    const c = shaded(fruitC, between(rand, 0.84, 1.06)), lit = (_: V, nn: V): V => shaded(c, 0.82 + 0.2 * nn[1]);
    const at = L.fruitAt === 'ground' ? p : add(add(p, n, r * 0.4), [0, -r * 0.4, 0]);
    if (kind === 'cluster') { const k0 = low ? 5 : tree ? 6 : 9; for (let k = 0; k < k0; k++) { const t = k / k0, d = polar(k * GOLDEN, r * 1.15 * (1 - t * 0.75), -r * 3.4 * t); blob(m, add(at, d), [r * 0.75, r * 0.75, r * 0.75], lit, null, 0, 0); } }
    else if (kind === 'long') { if (L.fruitAt === 'ground') blob(m, at, [r * 3.2, r, r], lit, null, 0, 1); else blob(m, add(at, [0, -r * 0.9, 0]), [r < 0.02 ? r * 0.6 : r, r * (r < 0.02 ? 4.2 : r < 0.04 ? 2.6 : 1.8), r < 0.02 ? r * 0.6 : r], lit, null, 0, !low && (r > 0.08 || H < 2) ? 1 : 0); }
    else blob(m, at, [r, r * (L.fruitAt === 'ground' ? 0.78 : 0.95), r], lit, null, 0, low || H > 9 ? 0 : 1);
  }
}

// ----------------------------------------------------------------------------------- the shapes

const GROWERS: Record<Look['habit'], (g: Grow) => void> = {
  tree: (g) => growTree(g, 'tree'), bush: (g) => growTree(g, 'shrub'), conifer: growConifer, cypress: growCypress, palm: growPalm, banana: growBanana, papaya: growPapaya,
  bamboo: growBamboo, cane: growCanes, cactus: growCactus, trellis: growTrellis, pole: growPole, grass: growGrass, corn: growCorn, rosette: growRosette, head: growHead,
  bushy: growBushy, stalk: growStalk, bigleaf: growBigLeaf, mushroom: growMushroom, mat: growMat,
};

export type PartName = 'wood' | 'leaves' | 'flowers' | 'fruit' | 'twigs' | 'posts';
export interface PlantShape {
  parts: Partial<Record<PartName, THREE.BufferGeometry>>;
  look: Look;
  /** the picture each part wears; stems and posts of herbs wear none */
  pictures: Partial<Record<PartName, { name: Picture; dense: boolean } | null>>;
  /** what a click is tested against: the crown as an egg, and the stem under it as a post */
  crown: { y: number; ry: number; r: number };
  triangles: number;
}

/** Tall herbs are planted closer than their leaves reach: at least this wide for their height. */
const SLIM: Partial<Record<Look['habit'], number>> = { corn: 0.24, grass: 0.24, stalk: 0.18, rosette: 0.2, bushy: 0.18 };

export const VARIANTS = 3;
const KEEP = 400; // shapes held at once; the one unused longest goes first
const shapes = new Map<string, PlantShape>();

/** The shape of a species at its mature size in metres, foot at the origin. */
export function plantShape(sp: Species, variant = 0, low = false): PlantShape {
  const key = [sp.id, sp.latin, sp.form, sp.layer, sp.heightM, sp.spreadM, sp.fruit, sp.flower, variant, low].join('|');
  const hit = shapes.get(key);
  if (hit) { shapes.delete(key); shapes.set(key, hit); return hit; }
  const shape = build(sp, variant, low);
  shapes.set(key, shape);
  if (shapes.size > KEEP) {
    const [old, s] = shapes.entries().next().value!;
    for (const geo of Object.values(s.parts) as THREE.BufferGeometry[]) geo.dispose(); // still safe if on screen: three.js uploads it again
    shapes.delete(old);
  }
  return shape;
}

function build(sp: Species, variant: number, low: boolean): PlantShape {
  // with no flower on its record a plant needs no room for flower stems above its leaves
  const look = sp.flower ? lookOf(sp) : { ...lookOf(sp), flower: undefined }, H = sp.heightM, R = sp.spreadM / 2;
  const g: Grow = {
    H, R, look, low, rand: rng(`${sp.id}#${variant}`), spots: [], clear: 0, pic: { leaves: look.spray ?? 'ovate', dense: look.habit === 'tree' && R > 2.8 && (look.leaf ?? 1) < 1.4, wood: look.rind ?? 'furrowed', flowers: null },
    wood: new Mesh(), leaves: new Mesh(), flowers: new Mesh(), fruit: new Mesh(), twigs: new Mesh(), posts: new Mesh(),
    flower: rgb(sp.flower || '#ffffff'), fruitC: rgb(sp.fruit || '#c0392b'),
  };
  GROWERS[look.habit](g);

  // fit the plant to the height and spread its record gives, so what is drawn is what is planned
  let top = 0, reach = 0;
  for (const m of [g.wood, g.leaves]) for (let i = 0; i < m.pos.length; i += 3) { top = Math.max(top, m.pos[i + 1]); reach = Math.max(reach, Math.hypot(m.pos[i], m.pos[i + 2])); }
  // herbs that send flowers up above their leaves reach full height with the flowers
  let above = top;
  for (let i = 1; i < g.flowers.pos.length; i += 3) above = Math.max(above, g.flowers.pos[i]);
  const ky = above > 0 ? H / above : 1, kr = reach > 0 ? clamp((Math.max(R, H * (SLIM[look.habit] ?? 0.12)) * 1.04) / reach, 0.6, 1.5) : 1;
  const fit = (p: V): V => [p[0] * kr, p[1] * ky, p[2] * kr];
  for (const m of [g.wood, g.leaves, g.twigs, g.flowers, g.fruit]) for (let i = 0; i < m.pos.length; i += 3) { m.pos[i] *= kr; m.pos[i + 1] *= ky; m.pos[i + 2] *= kr; }
  g.spots = g.spots.map((s) => ({ p: fit(s.p), n: s.n }));
  if (sp.flower) addBlossom(g, sp.deciduous && (!!look.showy || !!sp.bloom?.some((m) => m <= 3 || m === 12)));
  if (sp.fruit || g.fruit.pos.length) addFruit(g);

  const parts: PlantShape['parts'] = {};
  let triangles = 0, lo = Infinity, hi = 0, wide = 0;
  for (let i = 0; i < g.leaves.pos.length; i += 3) { lo = Math.min(lo, g.leaves.pos[i + 1]); hi = Math.max(hi, g.leaves.pos[i + 1]); wide = Math.max(wide, Math.hypot(g.leaves.pos[i], g.leaves.pos[i + 2])); }
  for (const name of ['wood', 'leaves', 'flowers', 'fruit', 'twigs', 'posts'] as PartName[]) {
    const m = g[name];
    if (!m.idx.length) continue;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(m.pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(m.nor, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(m.col, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(m.uv, 2));
    geo.setIndex(m.idx);
    parts[name] = geo;
    if (name !== 'twigs') triangles += m.idx.length / 3;
  }
  lo = Math.max(0, lo);
  const woody = ['tree', 'bush', 'conifer', 'cypress', 'palm', 'banana', 'papaya', 'bamboo', 'trellis'].includes(look.habit);
  const pictures: PlantShape['pictures'] = {
    leaves: { name: g.pic.leaves, dense: g.pic.dense }, wood: woody ? { name: g.pic.wood, dense: false } : null,
    flowers: g.pic.flowers ? { name: g.pic.flowers, dense: false } : null,
  };
  return { parts, look, pictures, triangles, crown: { y: (lo + hi) / 2, ry: Math.max(0.05, (hi - lo) / 2), r: Math.max(0.05, wide) } };
}

const BED_TRIANGLES = 60000;

/** A bed planted with one crop: its light shape repeated along the rows, merged into one geometry a part. */
export function cropRows(sp: Species, w: number, d: number): Partial<Record<PartName, THREE.BufferGeometry>> {
  const key = `${sp.id}|${sp.latin}|${sp.heightM}|${sp.spreadM}|${sp.fruit}|${w.toFixed(2)}|${d.toFixed(2)}`;
  const hit = beds.get(key);
  if (hit) return hit;
  const k = Math.min(1, 1.6 / sp.heightM); // corn and climbers stay under head height
  const gap = clamp(sp.spreadM * k * 0.95, 0.24, 1.5); // squash and melons run into each other
  const rows = Math.max(1, Math.floor(w / Math.max(0.6, gap)));
  const per = clamp(Math.floor((d - 0.3) / gap), 1, Math.max(1, Math.floor(Math.min(110, BED_TRIANGLES / plantShape(sp, 0, true).triangles) / rows)));
  const out: Record<string, THREE.BufferGeometry> = {};
  const rand = rng(key), at: THREE.Matrix4[] = [], q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  for (let r = 0; r < rows; r++) for (let i = 0; i < per; i++) {
    const s = k * between(rand, 0.85, 1.05);
    at.push(new THREE.Matrix4().compose(new THREE.Vector3(-w / 2 + ((r + 0.5) * w) / rows, 0, -d / 2 + 0.15 + ((i + 0.5) * (d - 0.3)) / per), q.setFromAxisAngle(up, rand() * TAU).clone(), new THREE.Vector3(s, s, s)));
  }
  for (const name of ['wood', 'leaves', sp.fruit ? 'fruit' : 'flowers', 'posts'] as const) {
    const pos: number[] = [], nor: number[] = [], col: number[] = [], uv: number[] = [], idx: number[] = [], v = new THREE.Vector3();
    at.forEach((m, i) => {
      const src = plantShape(sp, i % VARIANTS, true).parts[name];
      if (!src) return;
      const base = pos.length / 3, P = src.attributes.position, N = src.attributes.normal;
      for (let j = 0; j < P.count; j++) { v.fromBufferAttribute(P, j).applyMatrix4(m); pos.push(v.x, v.y, v.z); v.fromBufferAttribute(N, j).transformDirection(m); nor.push(v.x, v.y, v.z); }
      for (const c of src.attributes.color.array as Float32Array) col.push(c);
      for (const c of src.attributes.uv.array as Float32Array) uv.push(c);
      for (const f of src.index!.array as Uint16Array) idx.push(base + f);
    });
    if (!idx.length) continue;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    out[name] = geo;
  }
  beds.set(key, out);
  if (beds.size > 24) { const [old, b] = beds.entries().next().value!; for (const geo of Object.values(b) as THREE.BufferGeometry[]) geo.dispose(); beds.delete(old); }
  return out;
}
const beds = new Map<string, Record<string, THREE.BufferGeometry>>();
