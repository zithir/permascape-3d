// Fences as real 3D geometry: posts, boards, chain-link netting, brick or concrete, standing on the
// ground along the drawn line and following its slope. Each fence is merged into one mesh per
// material, so a long boundary fence with hundreds of boards stays cheap to draw.
import * as THREE from 'three';
import { fenceSpec, type Feature, type FenceType } from './types.ts';

type Pt = [number, number];
/** Ground height in metres at a site point (x east, y north), before vertical exaggeration. */
export type GroundAt = (x: number, y: number) => number;

const SINK = 0.15; // posts and walls go a little into the ground, so bumps never show a gap

interface Look { color: string; metal?: number; rough?: number; tex?: 'brick' | 'netting'; opacity?: number }
const LOOKS: Record<string, Look> = {
  post: { color: '#6b4a2b' },
  rail: { color: '#7a5634' },
  board: { color: '#9c7048' },
  board2: { color: '#8c6340' },
  // green PVC-coated steel: the chain-link netting, its tension wires and tube posts
  wire: { color: '#1f4a34', rough: 0.55 },
  netting: { color: '#24553c', rough: 0.55, tex: 'netting', opacity: 0.4 },
  steelpost: { color: '#1d4631', metal: 0.2, rough: 0.5 },
  brick: { color: '#a5543a', tex: 'brick' },
  coping: { color: '#c9c0b0' },
  concrete: { color: '#b8b5ad' },
  concrete2: { color: '#aeaba3' },
  cpost: { color: '#9a9a94' },
};

/** Everything a fence is made of, as boxes grouped by what they look like. */
export interface FenceParts { boxes: Record<string, number>; posts: number; bays: number; top: number }

const textures: Partial<Record<'brick' | 'netting', THREE.Texture | null>> = {};
function texture(kind: 'brick' | 'netting'): THREE.Texture | null {
  if (kind in textures) return textures[kind]!;
  if (typeof document === 'undefined') return (textures[kind] = null); // the tests run without a canvas
  const c = document.createElement('canvas');
  const x = c.getContext('2d')!;
  if (kind === 'brick') {
    // one tile is two bricks across (0.45 m) and two courses up (0.15 m)
    c.width = 128; c.height = 44;
    x.fillStyle = '#d8d0c4'; x.fillRect(0, 0, 128, 44);
    const shades = ['#b45f42', '#a5543a', '#9a4c34', '#ae5a3e'];
    for (let row = 0; row < 2; row++) {
      for (let k = -1; k < 3; k++) {
        const x0 = k * 64 + (row ? 32 : 0) + 2, y0 = row * 22 + 2;
        x.fillStyle = shades[(k + 1 + row * 2) % shades.length];
        x.fillRect(x0, y0, 60, 18);
      }
    }
  } else {
    // one diamond of chain link, 50 mm a side (about 71 mm corner to corner), its corners on the
    // tile's edges so the tiles join into the woven pattern; the gaps are cut out with alphaTest
    const N = 64, m = N / 2;
    c.width = N; c.height = N;
    x.clearRect(0, 0, N, N);
    x.strokeStyle = '#ffffff'; x.lineWidth = 3.2; x.lineCap = 'round'; x.lineJoin = 'round';
    // each side bows a little, like the wire bent around its neighbour at the crossings
    const side = (ax: number, ay: number, bx: number, by: number, bow: number) => {
      x.beginPath(); x.moveTo(ax, ay);
      x.quadraticCurveTo((ax + bx) / 2 + bow * (by - ay) / N, (ay + by) / 2 - bow * (bx - ax) / N, bx, by); x.stroke();
    };
    side(0, m, m, 0, 6); side(m, 0, N, m, 6); side(N, m, m, N, 6); side(m, N, 0, m, 6);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (kind === 'brick') t.repeat.set(1 / 0.45, 1 / 0.15); else t.repeat.set(1 / 0.071, 1 / 0.071);
  return (textures[kind] = t);
}

const materials = new Map<string, THREE.Material>();
function material(look: string, selected: boolean) {
  const key = `${look}|${selected}`;
  let m = materials.get(key);
  if (!m) {
    const L = LOOKS[look];
    const map = L.tex ? texture(L.tex) : null;
    m = new THREE.MeshStandardMaterial({
      color: map && L.tex === 'brick' ? '#ffffff' : L.color, map, roughness: L.rough ?? 0.9, metalness: L.metal ?? 0.02, flatShading: true,
      side: THREE.DoubleSide,
      transparent: L.tex === 'netting' && !map, opacity: L.tex === 'netting' && !map ? (L.opacity ?? 1) : 1,
      // the mesh fades to a green haze far off instead of vanishing, as real chain link does
      alphaTest: L.tex === 'netting' && map ? 0.02 : 0, alphaToCoverage: L.tex === 'netting' && !!map,
      emissive: new THREE.Color(selected ? '#5a4410' : '#000000'),
    });
    materials.set(key, m);
  }
  return m;
}

interface Buf { pos: number[]; uv: number[] }

/**
 * A box standing along the ground from a to b (site metres), `t` thick across the line and
 * moved `off` to one side of it. Its bottom and top are given at each end, already in scene
 * height, so a panel on a slope leans with the ground the way a real one is cut. UVs are in
 * metres along the fence and up from `uv0`, for the brick and netting textures.
 */
function box(buf: Buf, a: Pt, b: Pt, t: number, off: number, a0: number, a1: number, b0: number, b1: number, u0 = 0, uv0 = 0) {
  const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1e-6;
  const nx = -dy / L, ny = dx / L;
  const side = (p: Pt, s: number): Pt => [p[0] + nx * (off + s * t / 2), p[1] + ny * (off + s * t / 2)];
  const P = { aL: side(a, -1), aR: side(a, 1), bL: side(b, -1), bR: side(b, 1) };
  const v = (p: Pt, y: number) => [p[0], y, -p[1]];
  const quad = (q: number[][], uv: number[][]) => {
    for (const i of [0, 1, 2, 0, 2, 3]) { buf.pos.push(...q[i]); buf.uv.push(...uv[i]); }
  };
  const ua = u0, ub = u0 + L, ha = a1 - a0, hb = b1 - b0;
  // the two faces along the fence, then the top and the two ends
  quad([v(P.aR, a0), v(P.bR, b0), v(P.bR, b1), v(P.aR, a1)], [[ua, uv0], [ub, uv0], [ub, uv0 + hb], [ua, uv0 + ha]]);
  quad([v(P.bL, b0), v(P.aL, a0), v(P.aL, a1), v(P.bL, b1)], [[ub, uv0], [ua, uv0], [ua, uv0 + ha], [ub, uv0 + hb]]);
  quad([v(P.aL, a1), v(P.aR, a1), v(P.bR, b1), v(P.bL, b1)], [[ua, 0], [ua, t], [ub, t], [ub, 0]]);
  quad([v(P.aL, a0), v(P.aR, a0), v(P.aR, a1), v(P.aL, a1)], [[0, uv0], [t, uv0], [t, uv0 + ha], [0, uv0 + ha]]);
  quad([v(P.bR, b0), v(P.bL, b0), v(P.bL, b1), v(P.bR, b1)], [[0, uv0], [t, uv0], [t, uv0 + hb], [0, uv0 + hb]]);
}

const lerp = (a: Pt, b: Pt, k: number): Pt => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];

/**
 * The geometry of a fence, by look. Posts sit at every corner and at even spacing between
 * them (never wider than the type's post spacing), and the boards, wire, bricks or panels
 * fill each bay between two posts.
 */
export function fenceGeometry(f: Pick<Feature, 'points' | 'fenceType' | 'height'>, groundAt: GroundAt, ex = 1): { bufs: Record<string, Buf>; parts: FenceParts } {
  const { type, height: h, postEvery } = fenceSpec(f);
  const bufs: Record<string, Buf> = {};
  const counts: Record<string, number> = {};
  const add: Add = (look, ...args) => {
    box((bufs[look] ||= { pos: [], uv: [] }), ...args);
    counts[look] = (counts[look] || 0) + 1;
  };
  const g = (p: Pt) => (Number.isFinite(groundAt(p[0], p[1])) ? groundAt(p[0], p[1]) : 0) * ex;
  const pts = f.points.filter((p, i) => i === 0 || Math.hypot(p[0] - f.points[i - 1][0], p[1] - f.points[i - 1][1]) > 1e-3);
  const closed = pts.length > 2 && Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) < 1e-3;
  const S = STYLE[type];
  let posts = 0, bays = 0, along = 0, top = -Infinity;

  const post = (p: Pt, dir: Pt) => {
    const s = S.post, y0 = g(p) - SINK, y1 = g(p) + h + S.postAbove;
    const a: Pt = [p[0] - dir[0] * s / 2, p[1] - dir[1] * s / 2], b: Pt = [p[0] + dir[0] * s / 2, p[1] + dir[1] * s / 2];
    add(S.postLook, a, b, s, 0, y0, y1, y0, y1);
    if (S.cap) add('coping', [a[0] - dir[0] * 0.03, a[1] - dir[1] * 0.03], [b[0] + dir[0] * 0.03, b[1] + dir[1] * 0.03], s + 0.06, 0, y1, y1 + 0.06, y1, y1 + 0.06);
    top = Math.max(top, y1 + (S.cap ? 0.06 : 0));
    posts++;
  };

  for (let i = 1; i < pts.length; i++) {
    const A = pts[i - 1], B = pts[i], L = Math.hypot(B[0] - A[0], B[1] - A[1]);
    const dir: Pt = [(B[0] - A[0]) / L, (B[1] - A[1]) / L];
    const n = Math.max(1, Math.ceil(L / postEvery - 1e-6));
    if (i === 1) post(A, dir);
    for (let k = 0; k < n; k++) {
      // the bay between two posts, trimmed to their faces
      const inset = S.post / 2 / L;
      const pa = lerp(A, B, k / n + inset), pb = lerp(A, B, (k + 1) / n - inset);
      S.bay(add, pa, pb, g(pa), g(pb), h, along + (k / n) * L + S.post / 2);
      bays++;
      if (!(closed && i === pts.length - 1 && k === n - 1)) post(lerp(A, B, (k + 1) / n), dir);
    }
    along += L;
  }
  if (!Number.isFinite(top)) top = 0;
  return { bufs, parts: { boxes: counts, posts, bays, top } };
}

type Add = (look: string, a: Pt, b: Pt, t: number, off: number, a0: number, a1: number, b0: number, b1: number, u0?: number, uv0?: number) => void;
interface Style { post: number; postAbove: number; postLook: string; cap?: boolean; bay: (add: Add, a: Pt, b: Pt, ga: number, gb: number, h: number, u0: number) => void }

const STYLE: Record<FenceType, Style> = {
  // green PVC-coated chain link (50 mm diamonds) on green steel posts, held by tension
  // wires at the bottom, the middle and the top
  wire: {
    post: 0.06, postAbove: 0.05, postLook: 'steelpost',
    bay: (add, a, b, ga, gb, h, u0) => {
      add('netting', a, b, 0.006, 0.035, ga + 0.05, ga + h, gb + 0.05, gb + h, u0, 0.05);
      for (const z of [0.07, (h + 0.05) / 2, h - 0.02]) add('wire', a, b, 0.008, 0.035, ga + z - 0.004, ga + z + 0.004, gb + z - 0.004, gb + z + 0.004);
    },
  },
  // close boarded: two rails between the posts, boards nailed upright on one face
  'boards-vertical': {
    post: 0.1, postAbove: 0.05, postLook: 'post',
    bay: (add, a, b, ga, gb, h) => {
      for (const z of [0.3, h - 0.3]) add('rail', a, b, 0.04, 0.03, ga + z - 0.04, ga + z + 0.04, gb + z - 0.04, gb + z + 0.04);
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const n = Math.max(1, Math.round(len / 0.14));
      for (let k = 0; k < n; k++) {
        const k0 = k / n, k1 = (k + 1) / n - 0.02 / len;
        const y0 = ga + (gb - ga) * k0, y1 = ga + (gb - ga) * k1;
        add(k % 2 ? 'board2' : 'board', lerp(a, b, k0), lerp(a, b, Math.max(k0 + 0.001, k1)), 0.02, 0.065, y0 + 0.04, y0 + h, y1 + 0.04, y1 + h);
      }
    },
  },
  // boards laid across between the posts, a finger gap apart
  'boards-horizontal': {
    post: 0.1, postAbove: 0.05, postLook: 'post',
    bay: (add, a, b, ga, gb, h) => {
      const n = Math.max(1, Math.round((h - 0.05) / 0.16));
      const step = (h - 0.05) / n;
      for (let k = 0; k < n; k++) {
        const z0 = 0.05 + k * step, z1 = z0 + step - 0.018;
        add(k % 2 ? 'board2' : 'board', a, b, 0.022, 0.06, ga + z0, ga + z1, gb + z0, gb + z1);
      }
    },
  },
  // a one-brick wall between brick pillars, both with a stone coping on top
  brick: {
    post: 0.36, postAbove: 0.12, postLook: 'brick', cap: true,
    bay: (add, a, b, ga, gb, h, u0) => {
      add('brick', a, b, 0.23, 0, ga - SINK, ga + h, gb - SINK, gb + h, u0, -SINK);
      add('coping', a, b, 0.29, 0, ga + h, ga + h + 0.05, gb + h, gb + h + 0.05);
    },
  },
  // precast panels dropped into slotted concrete posts, stacked about half a metre each
  concrete: {
    post: 0.13, postAbove: 0.05, postLook: 'cpost',
    bay: (add, a, b, ga, gb, h) => {
      const n = Math.max(1, Math.round(h / 0.5));
      const step = h / n;
      for (let k = 0; k < n; k++) {
        const z0 = k * step + (k ? 0.008 : -SINK), z1 = (k + 1) * step - 0.008;
        add(k % 2 ? 'concrete2' : 'concrete', a, b, 0.05, 0, ga + z0, ga + z1, gb + z0, gb + z1);
      }
    },
  },
};

/** A fence as a three.js group, its pieces tagged with the fence's id. */
export function buildFence(f: Feature, groundAt: GroundAt, ex: number, selected: boolean): THREE.Group {
  const group = new THREE.Group();
  const { bufs } = fenceGeometry(f, groundAt, ex);
  for (const [look, b] of Object.entries(bufs)) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, material(look, selected));
    mesh.castShadow = look !== 'netting';
    mesh.receiveShadow = true;
    mesh.userData.featureId = f.id;
    group.add(mesh);
  }
  group.userData.featureId = f.id;
  return group;
}

/** How many posts (or pillars) and bays a fence has, for the inspector and the tests. */
export function fenceParts(f: Pick<Feature, 'points' | 'fenceType' | 'height'>): FenceParts {
  return fenceGeometry(f, () => 0).parts;
}
