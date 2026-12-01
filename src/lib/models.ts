// Stylised low-poly models for every placeable thing. Geometries and materials are shared,
// so a site with hundreds of trees stays cheap.
import * as THREE from 'three';
import { elevationOf, type SiteObject } from './types.ts';
import { SPECIES_BY_ID, growthFraction, leafState, seasonalMonth, type Species } from './plants.ts';

const geo = {
  trunk: new THREE.CylinderGeometry(0.35, 0.5, 1, 7).translate(0, 0.5, 0),
  blob: new THREE.IcosahedronGeometry(1, 1),
  blob0: new THREE.IcosahedronGeometry(1, 0),
  cone: new THREE.ConeGeometry(1, 1, 8).translate(0, 0.5, 0),
  disc: new THREE.CylinderGeometry(1, 1, 1, 16).translate(0, 0.5, 0),
  box: new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0),
  dot: new THREE.IcosahedronGeometry(1, 0),
  ring: new THREE.RingGeometry(0.92, 1, 40).rotateX(-Math.PI / 2),
  water: new THREE.CircleGeometry(1, 40).rotateX(-Math.PI / 2),
  halfTube: new THREE.CylinderGeometry(1, 1, 1, 16, 1, false, -Math.PI / 2, Math.PI).rotateZ(Math.PI / 2),
};

const mats = new Map<string, THREE.Material>();
export function mat(color: string, opts: { opacity?: number; emissive?: string; flat?: boolean; rough?: number } = {}) {
  const key = `${color}|${opts.opacity ?? 1}|${opts.emissive ?? ''}|${opts.flat ?? true}|${opts.rough ?? 0.85}`;
  let m = mats.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({
      color, roughness: opts.rough ?? 0.85, metalness: 0.02, flatShading: opts.flat ?? true,
      transparent: (opts.opacity ?? 1) < 1, opacity: opts.opacity ?? 1,
      emissive: opts.emissive ? new THREE.Color(opts.emissive) : new THREE.Color(0),
      depthWrite: (opts.opacity ?? 1) >= 1,
    });
    mats.set(key, m);
  }
  return m;
}

const waterMat = new THREE.MeshStandardMaterial({ color: '#2f7fb8', roughness: 0.15, metalness: 0.1, transparent: true, opacity: 0.82, emissive: new THREE.Color('#0b2a44') });
const glassMat = new THREE.MeshStandardMaterial({ color: '#d8f0ff', roughness: 0.1, metalness: 0, transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthWrite: false });
const selectMat = new THREE.MeshBasicMaterial({ color: '#34d399', transparent: true, opacity: 0.95, depthTest: false });
const ghostMat = new THREE.MeshBasicMaterial({ color: '#a7f3d0', transparent: true, opacity: 0.6, depthTest: false });

function part(g: THREE.BufferGeometry, m: THREE.Material, sx: number, sy: number, sz: number, x = 0, y = 0, z = 0) {
  const mesh = new THREE.Mesh(g, m);
  mesh.scale.set(sx, sy, sz);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

// deterministic pseudo random per object, so fruit does not jump around between frames
function rng(seed: string) {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return () => { h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); return ((h ^= h >>> 16) >>> 0) / 4294967296; };
}

export interface ModelContext {
  viewDate: Date; // the moment the design is shown at (today plus the timeline offset)
  lat: number | null;
}

export function plantAge(o: SiteObject, ctx: ModelContext) {
  const planted = o.planted ? new Date(o.planted + 'T00:00:00') : ctx.viewDate;
  return (ctx.viewDate.getTime() - planted.getTime()) / (365.25 * 86400000);
}

/** Mature-relative size (0 to 1) and real dimensions of a plant at the view date. */
export function plantSize(o: SiteObject, ctx: ModelContext) {
  const sp = SPECIES_BY_ID[o.species || ''] || SPECIES_BY_ID.apple;
  const age = plantAge(o, ctx);
  const f = growthFraction(age, sp.yearsToMature);
  return { sp, age, f, height: sp.heightM * f * o.scale, spread: sp.spreadM * f * o.scale };
}

function buildPlant(o: SiteObject, ctx: ModelContext, g: THREE.Group) {
  const { sp, age, height: H, spread: S } = plantSize(o, ctx);
  if (age < 0) {
    // planned but not planted yet at this point on the timeline: a marker only
    g.add(part(geo.ring, ghostMat, Math.max(0.4, sp.spreadM * 0.12), 1, Math.max(0.4, sp.spreadM * 0.12), 0, 0.05, 0));
    return;
  }
  if (H < 2.5 && (sp.layer === 'canopy' || sp.layer === 'subcanopy' || sp.layer === 'shrub')) {
    // a young tree is tiny on a big site: mark its planting circle so it can be seen and grabbed
    g.add(part(geo.ring, mat(sp.leaf, { emissive: '#0a2a10' }), Math.max(0.6, sp.spreadM * 0.15), 1, Math.max(0.6, sp.spreadM * 0.15), 0, 0.06, 0));
    g.add(part(geo.disc, mat('#6b4a2e'), Math.max(0.5, sp.spreadM * 0.13), 0.04, Math.max(0.5, sp.spreadM * 0.13)));
  }
  const nMonth = seasonalMonth(ctx.viewDate.getMonth() + 1, ctx.lat);
  const state = leafState(sp, nMonth);
  const foliage = state === 'fall' ? sp.fall || sp.leaf : state === 'bloom' ? mixHex(sp.leaf, sp.flower || '#ffffff', 0.55) : sp.leaf;
  const leafM = mat(o.color || foliage);
  const bark = mat('#5b4532');
  const R = S / 2;
  const tree = sp.layer === 'canopy' || sp.layer === 'subcanopy';
  if (tree) {
    const trunkH = sp.form === 'palm' ? H * 0.88 : sp.form === 'conical' ? H * 0.18 : H * 0.42;
    const tr = Math.max(0.05, S * 0.035);
    g.add(part(geo.trunk, bark, tr, trunkH, tr));
    if (state === 'bare') {
      const rand = rng(o.id);
      for (let k = 0; k < 5; k++) {
        const b = part(geo.trunk, bark, tr * 0.45, H * 0.45, tr * 0.45, 0, trunkH * 0.85, 0);
        b.rotation.set((rand() - 0.5) * 1.3, rand() * Math.PI * 2, (rand() - 0.5) * 1.3);
        g.add(b);
      }
      return;
    }
    const top = H - trunkH;
    switch (sp.form) {
      case 'conical': g.add(part(geo.cone, leafM, R, H * 0.85, R, 0, H * 0.15, 0)); break;
      case 'columnar': g.add(part(geo.blob, leafM, R, top * 0.6, R, 0, trunkH + top * 0.45, 0)); break;
      case 'spreading': g.add(part(geo.blob, leafM, R, top * 0.5, R, 0, trunkH + top * 0.5, 0)); break;
      case 'vase': g.add(part(geo.blob, leafM, R, top * 0.5, R, 0, trunkH + top * 0.55, 0)); break;
      case 'weeping':
        g.add(part(geo.blob, leafM, R, top * 0.62, R, 0, trunkH + top * 0.32, 0));
        break;
      case 'palm': {
        const rand = rng(o.id);
        for (let k = 0; k < 7; k++) {
          const leaf = part(geo.box, leafM, R * 0.25, 0.08, R, 0, H * 0.92, 0);
          leaf.geometry = geo.box;
          leaf.rotation.set(-0.5 - rand() * 0.3, (k / 7) * Math.PI * 2, 0);
          leaf.position.y = trunkH;
          g.add(leaf);
        }
        break;
      }
      default: g.add(part(geo.blob, leafM, R, top * 0.58, R, 0, trunkH + top * 0.45, 0));
    }
  } else if (sp.form === 'mat') {
    g.add(part(geo.disc, leafM, R, Math.max(0.03, H), R));
  } else if (sp.form === 'vine') {
    const post = mat('#7a5c3e');
    g.add(part(geo.box, post, 0.1, Math.max(0.8, sp.heightM * o.scale), 0.1, -R, 0, 0));
    g.add(part(geo.box, post, 0.1, Math.max(0.8, sp.heightM * o.scale), 0.1, R, 0, 0));
    g.add(part(geo.box, post, R * 2 + 0.1, 0.06, 0.06, 0, Math.max(0.8, sp.heightM * o.scale) - 0.06, 0));
    if (state !== 'bare') g.add(part(geo.blob, leafM, R, H * 0.3, Math.max(0.3, R * 0.25), 0, H * 0.72, 0));
  } else {
    // shrubs, clumps and the root layer
    if (state === 'bare' && sp.layer !== 'shrub') return addFruitAndBloom(o, sp, g, nMonth, age, 0, 0);
    const rand = rng(o.id);
    const n = sp.form === 'clump' ? 4 : 3;
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2 + rand();
      const rr = R * 0.45;
      const m = state === 'bare' ? mat('#6b5a45') : leafM;
      g.add(part(sp.form === 'clump' ? geo.blob0 : geo.blob, m, R * 0.62, H * 0.55, R * 0.62, Math.cos(a) * rr, H * 0.45, Math.sin(a) * rr));
    }
  }
  addFruitAndBloom(o, sp, g, nMonth, age, R, H);
}

function addFruitAndBloom(o: SiteObject, sp: Species, g: THREE.Group, nMonth: number, age: number, R: number, H: number) {
  const fruiting = sp.fruit && sp.harvest.includes(nMonth) && age >= Math.min(2, sp.yearsToMature * 0.45);
  const blooming = sp.flower && sp.bloom?.includes(nMonth) && age >= 0.5;
  if (!(fruiting || blooming) || R <= 0) return;
  const rand = rng(o.id + nMonth);
  const color = fruiting ? sp.fruit! : sp.flower!;
  const n = fruiting ? 14 : 22;
  const size = Math.max(0.05, Math.min(0.18, R * 0.06));
  const cy = sp.layer === 'canopy' || sp.layer === 'subcanopy' ? H * 0.68 : H * 0.5;
  for (let k = 0; k < n; k++) {
    const th = rand() * Math.PI * 2, ph = Math.acos(rand() * 1.6 - 0.8);
    g.add(part(geo.dot, mat(color, { flat: true, rough: 0.5 }), size, size, size,
      Math.sin(ph) * Math.cos(th) * R * 0.95, cy + Math.cos(ph) * H * 0.25, Math.sin(ph) * Math.sin(th) * R * 0.95));
  }
}

/** How far the roof rises above the walls: a gable peaks over the middle, a single slope climbs the full width. */
export function roofRise(o: SiteObject) {
  const style = o.roofStyle ?? 'gable';
  if (style === 'flat') return 0.25;
  const w = o.width ?? 6, t = Math.tan(((o.roofPitch ?? 30) * Math.PI) / 180);
  return style === 'shed' ? w * t : (w / 2) * t;
}

// The roof runs along the building's length (z). The gable ends or the high side wall are wall
// coloured, then the roof itself is a slab with a short overhang.
function addRoof(o: SiteObject, g: THREE.Group, w: number, d: number, h: number, wall: THREE.Material) {
  const style = o.roofStyle ?? 'gable';
  const roofMat = mat(o.roofColor || '#7c3f2c');
  const ov = 0.3, t = 0.15, len = d + 2 * ov;
  if (style === 'flat') {
    g.add(part(geo.box, roofMat, w + 2 * ov, 0.25, len, 0, h, 0));
    return;
  }
  const th = ((o.roofPitch ?? 30) * Math.PI) / 180, tan = Math.tan(th);
  const rise = roofRise(o);
  const shape = new THREE.Shape();
  if (style === 'gable') { shape.moveTo(-w / 2, 0); shape.lineTo(w / 2, 0); shape.lineTo(0, rise); }
  else { shape.moveTo(-w / 2, 0); shape.lineTo(w / 2, 0); shape.lineTo(-w / 2, rise); }
  shape.closePath();
  const ends = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: d, bevelEnabled: false }).translate(0, 0, -d / 2), wall);
  ends.position.y = h; ends.castShadow = true; ends.receiveShadow = true;
  g.add(ends);
  // a slab lying along a slope line from (x0, y0) down to (x1, y1), its underside on the line
  const slab = (x0: number, y0: number, x1: number, y1: number) => {
    if (x1 < x0) [x0, y0, x1, y1] = [x1, y1, x0, y0]; // left to right, so the slab's top faces up
    const L = Math.hypot(x1 - x0, y1 - y0);
    const m = part(geo.box, roofMat, L + t * tan, t, len, (x0 + x1) / 2, h + (y0 + y1) / 2, 0);
    m.rotation.z = Math.atan2(y1 - y0, x1 - x0);
    g.add(m);
  };
  if (style === 'gable') {
    slab(0, rise, w / 2 + ov, -ov * tan);
    slab(0, rise, -(w / 2 + ov), -ov * tan);
  } else {
    slab(-(w / 2 + ov), rise + ov * tan, w / 2 + ov, -ov * tan);
  }
}

// Lumber for stands and stilts, and a centred box for posts and braces at any angle.
const timber = () => mat('#7a5c3e');
const beam = new THREE.BoxGeometry(1, 1, 1);
const UP = new THREE.Vector3(0, 1, 0);

/** A timber member from a to b (local metres), t thick and w wide. */
function strut(g: THREE.Group, a: THREE.Vector3, b: THREE.Vector3, t: number, w = t) {
  const dir = b.clone().sub(a);
  const m = new THREE.Mesh(beam, timber());
  m.scale.set(w, dir.length(), t);
  m.position.copy(a).add(b).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(UP, dir.normalize());
  m.castShadow = true; m.receiveShadow = true;
  g.add(m);
}

/**
 * Simple scaffolding under a raised structure: a deck at `top`, posts at the corners (and every
 * 3 m or so along a long side) running into the ground so a slope never leaves one hanging, a
 * rail half way up and one diagonal brace per bay on the outside faces.
 */
function addStand(g: THREE.Group, cx: number, hw: number, hd: number, top: number) {
  const t = Math.max(0.08, Math.min(0.25, Math.max(hw, hd) * 0.05));
  const deck = 0.12;
  g.add(part(geo.box, timber(), hw * 2 + t, deck, hd * 2 + t, cx, top - deck, 0));
  const along = (half: number) => {
    const n = Math.max(1, Math.ceil((half * 2) / 3));
    return Array.from({ length: n + 1 }, (_, k) => -half + (k * half * 2) / n);
  };
  const xs = along(hw), zs = along(hd);
  const ring: [number, number][] = [ // the posts round the outside, in order
    ...xs.map((x) => [x, -hd] as [number, number]),
    ...zs.slice(1).map((z) => [hw, z] as [number, number]),
    ...xs.slice(0, -1).reverse().map((x) => [x, hd] as [number, number]),
    ...zs.slice(1, -1).reverse().map((z) => [-hw, z] as [number, number]),
  ];
  const sink = 2;
  for (const [x, z] of ring) g.add(part(geo.box, timber(), t, top - deck + sink, t, cx + x, -sink, z));
  if (top < 0.5) return; // a low stand is just posts under a deck
  const bt = t * 0.6;
  ring.forEach(([x0, z0], k) => {
    const [x1, z1] = ring[(k + 1) % ring.length];
    if (top > 1.2) strut(g, new THREE.Vector3(cx + x0, top / 2, z0), new THREE.Vector3(cx + x1, top / 2, z1), bt);
    const lo = k % 2 ? [x0, z0] : [x1, z1], hi = k % 2 ? [x1, z1] : [x0, z0];
    strut(g, new THREE.Vector3(cx + lo[0], 0.05, lo[1]), new THREE.Vector3(cx + hi[0], top - deck, hi[1]), bt);
  });
}

// A sunk structure's footprint, drawn on the ground: dashed like a hidden line on a plan, over a
// faint fill, so it can still be seen and clicked once the earth covers it.
const buriedLineMat = new THREE.MeshBasicMaterial({ color: '#f5f5f4', transparent: true, opacity: 0.9, depthTest: false });
const buriedFillMat = new THREE.MeshBasicMaterial({ color: '#f5f5f4', transparent: true, opacity: 0.14, depthWrite: false, depthTest: false, side: THREE.DoubleSide });
const plate = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);

function addBuriedOutline(g: THREE.Group, round: boolean, hw: number, hd: number) {
  const y = 0.06;
  const fill = new THREE.Mesh(round ? geo.water : plate, buriedFillMat);
  fill.scale.set(round ? hw : hw * 2, 1, round ? hd : hd * 2);
  fill.position.y = y;
  fill.renderOrder = 9;
  g.add(fill);
  const pts: [number, number][] = round
    ? Array.from({ length: 64 }, (_, k) => [Math.cos((k / 64) * Math.PI * 2) * hw, Math.sin((k / 64) * Math.PI * 2) * hd])
    : [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]];
  const dash = 0.5, gap = 0.3, t = 0.1;
  pts.forEach(([x0, z0], k) => {
    const [x1, z1] = pts[(k + 1) % pts.length];
    const len = Math.hypot(x1 - x0, z1 - z0), ux = (x1 - x0) / len, uz = (z1 - z0) / len;
    // a circle's short sides join into one dashed curve; a rectangle starts each side on a dash
    for (let a = round ? (k * len) % (dash + gap) * -1 : 0; a < len; a += dash + gap) {
      const s0 = Math.max(0, a), s1 = Math.min(len, a + dash);
      if (s1 - s0 < 0.02) continue;
      const m = new THREE.Mesh(plate, buriedLineMat);
      m.scale.set(s1 - s0, 1, t);
      m.position.set(x0 + ux * (s0 + s1) / 2, y + 0.005, z0 + uz * (s0 + s1) / 2);
      m.rotation.y = -Math.atan2(uz, ux);
      m.renderOrder = 10;
      g.add(m);
    }
  });
}

function buildStructure(o: SiteObject, g: THREE.Group, elev: number) {
  const w = o.width ?? 6, d = o.depth ?? 8, h = o.height ?? 3;
  // walls run into the ground so a building on a slope never floats; on a stand they stop at the deck
  const sink = elev > 0 ? 0 : 4;
  // the structure itself is lifted or sunk; its stand (and a coop's run) stay on the ground
  const ground = g;
  g = new THREE.Group();
  g.position.y = elev;
  ground.add(g);
  if (elev < 0) {
    if (o.type === 'tank') { const r = Math.sqrt((o.capacityL ?? 10000) / 1000 / (Math.PI * 2.2)); addBuriedOutline(ground, true, r, r); }
    else addBuriedOutline(ground, false, w / 2, d / 2);
  }
  switch (o.type) {
    case 'building': {
      const wall = mat(o.color || '#e7e2d6');
      g.add(part(geo.box, wall, w, h + sink, d, 0, -sink, 0));
      addRoof(o, g, w, d, h, wall);
      g.add(part(geo.box, mat('#4b3a2a'), 0.9, 2, 0.08, 0, 0, d / 2 + 0.02));
      if (elev > 0) addStand(ground, 0, w / 2, d / 2, elev);
      break;
    }
    case 'greenhouse': {
      g.add(part(geo.box, mat('#9a8f7a'), w, 0.3 + sink, d, 0, -sink, 0));
      const tube = new THREE.Mesh(geo.halfTube, glassMat);
      tube.scale.set(d, w / 2, w / 2);
      tube.rotation.y = Math.PI / 2;
      tube.position.y = 0.3;
      g.add(tube);
      break;
    }
    case 'tank': {
      const cap = (o.capacityL ?? 10000) / 1000; // m3
      const th = 2.2, r = Math.sqrt(cap / (Math.PI * th));
      const s = elev > 0 ? 0 : 1;
      g.add(part(geo.disc, mat(o.color || '#94a3b8', { rough: 0.4 }), r, th + s, r, 0, -s, 0));
      g.add(part(geo.cone, mat('#64748b', { rough: 0.4 }), r * 1.02, 0.35, r * 1.02, 0, th, 0));
      if (elev > 0) addStand(ground, 0, r, r, elev);
      break;
    }
    case 'pond': {
      const r = o.radius ?? 5;
      const water = new THREE.Mesh(geo.water, waterMat);
      water.scale.set(r, 1, r);
      water.receiveShadow = true;
      g.add(water);
      break;
    }
    case 'garden': {
      g.add(part(geo.box, mat('#6b4a2e'), w, 0.4 + sink, d, 0, -sink, 0));
      g.add(part(geo.box, mat('#3b2a1c'), w - 0.15, 0.02, d - 0.15, 0, 0.4, 0));
      const rows = Math.max(1, Math.floor(w / 0.6));
      for (let k = 0; k < rows; k++) {
        const x = -w / 2 + (k + 0.5) * (w / rows);
        const crop = o.crop ? SPECIES_BY_ID[o.crop] : null;
        const col = crop ? (k % 2 ? crop.leaf : crop.fruit || crop.flower || crop.leaf) : (k % 2 ? '#5a9a3a' : '#7ab648');
        const h = crop ? Math.min(1.5, Math.max(0.15, crop.heightM * 0.6)) : 0.25;
        g.add(part(geo.box, mat(col), Math.min(0.35, w / rows * 0.6), h, d - 0.5, x, 0.42, 0));
      }
      break;
    }
    case 'compost': {
      for (let k = -1; k <= 1; k++) {
        g.add(part(geo.box, mat('#8b6b45'), 1.1, 1 + sink, 1.1, k * 1.25, -sink, 0));
        g.add(part(geo.box, mat('#3a2a18'), 0.95, 0.02, 0.95, k * 1.25, 0.9, 0));
      }
      break;
    }
    case 'coop': {
      g.add(part(geo.box, mat(o.color || '#b45309'), 2.4, 1.8 + sink, 1.8, -1.5, -sink, 0));
      g.add(part(geo.cone, mat('#7c2d12'), 1.8, 0.7, 1.8, -1.5, 1.8, 0).rotateY(Math.PI / 4));
      // only the hen house goes up: the run stays on the ground, with a ramp up to the pop hole
      const run = new THREE.Mesh(geo.box, glassMat);
      run.scale.set(4, 1.5, 3); run.position.set(1.8, 0, 0);
      ground.add(run);
      if (elev > 0) {
        addStand(ground, -1.5, 1.2, 0.9, elev);
        strut(ground, new THREE.Vector3(-0.3, elev, 0), new THREE.Vector3(-0.3 + Math.max(0.8, elev * 1.4), 0.05, 0), 0.04, 0.35);
      }
      break;
    }
    case 'hive': {
      const s = elev > 0 ? 0 : 0.5;
      g.add(part(geo.box, mat('#d6b46a'), 0.5, 0.4 + s, 0.45, 0, -s, 0));
      if (elev > 0) addStand(ground, 0, 0.3, 0.27, elev);
      g.add(part(geo.box, mat('#f2d48a'), 0.52, 0.3, 0.47, 0, 0.4, 0));
      g.add(part(geo.box, mat('#ffffff'), 0.56, 0.06, 0.5, 0, 0.7, 0));
      break;
    }
    case 'irrigation': {
      g.add(part(geo.disc, mat('#0ea5e9', { rough: 0.3 }), 0.08, 1.2, 0.08));
      g.add(part(geo.dot, mat('#38bdf8', { emissive: '#0c4a6e' }), 0.18, 0.12, 0.18, 0, 1.2, 0));
      break;
    }
  }
}

/** Ground footprint radius in metres, used for selection rings and hit tests. */
export function footprint(o: SiteObject, ctx: ModelContext) {
  if (o.type === 'plant') return Math.max(0.3, plantSize(o, ctx).spread / 2);
  if (o.type === 'pond') return o.radius ?? 5;
  if (o.type === 'tank') return Math.sqrt((o.capacityL ?? 10000) / 1000 / (Math.PI * 2.2));
  if (o.type === 'compost') return 2;
  if (o.type === 'coop') return 3.5;
  if (o.type === 'hive') return 0.5;
  if (o.type === 'irrigation') return 0.5;
  return Math.hypot(o.width ?? 6, o.depth ?? 8) / 2;
}

/** Height that casts shade, for the sun-hours study. */
export function shadeHeight(o: SiteObject, ctx: ModelContext): number {
  if (o.type === 'plant') {
    const { sp, height, age } = plantSize(o, ctx);
    if (age < 0) return 0;
    const st = leafState(sp, seasonalMonth(ctx.viewDate.getMonth() + 1, ctx.lat));
    return st === 'bare' ? height * 0.15 : height;
  }
  // a raised structure shades from higher up; a sunk one only with what shows above the ground
  const up = (hgt: number) => Math.max(0, hgt + elevationOf(o));
  if (o.type === 'building') return up((o.height ?? 3) + roofRise(o));
  if (o.type === 'greenhouse') return 0; // glass lets the light through
  if (o.type === 'tank') return up(2.5);
  if (o.type === 'coop') return up(2.2);
  return 0;
}

export function buildObject(o: SiteObject, ctx: ModelContext, selected: boolean): THREE.Group {
  const g = new THREE.Group();
  if (o.type === 'plant') buildPlant(o, ctx, g); else buildStructure(o, g, elevationOf(o));
  if (selected) {
    const r = footprint(o, ctx) + 0.4;
    const ring = new THREE.Mesh(geo.ring, selectMat);
    ring.scale.set(r, 1, r);
    ring.position.y = 0.08;
    ring.renderOrder = 10;
    g.add(ring);
  }
  g.rotation.y = -((o.rotation || 0) * Math.PI) / 180;
  g.traverse((c) => { c.userData.id = o.id; });
  return g;
}

function mixHex(a: string, b: string, t: number) {
  const ca = new THREE.Color(a), cb = new THREE.Color(b);
  return '#' + ca.lerp(cb, t).getHexString();
}
