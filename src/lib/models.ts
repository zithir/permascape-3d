// Models for every placeable thing: simple shapes for what is built, natural ones for what grows. Geometries and materials are shared,
// so a site with hundreds of trees stays cheap. The plants' shapes are grown in plantGeometry.ts;
// here they get their size, their season and their colour.
import * as THREE from 'three';
import { elevationOf, type SiteObject } from './types.ts';
import { SPECIES_BY_ID, growthFraction, leafState, seasonalMonth } from './plants.ts';
import { VARIANTS, cropRows, plantShape, type PartName, type PlantShape } from './plantGeometry.ts';
import { rng } from './plantLooks.ts';
import { picture } from './plantTextures.ts';

const geo = {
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

/**
 * What plants are painted with: a picture times the shape's own colours times `color`. Leaves are
 * single sheets lit by the direction their crown faces, so three.js must not flip the light on
 * their backs, and some light comes through a leaf from behind instead of leaving it black.
 */
const plantMats = new Map<string, THREE.Material>();
const LIGHT_THROUGH = THREE.ShaderChunk.lights_physical_pars_fragment.replace(
  'float dotNL = saturate( dot( geometryNormal, directLight.direction ) );',
  'float dotNL = saturate( dot( geometryNormal, directLight.direction ) * 0.72 + 0.28 );',
).replace(
  'reflectedLight.directSpecular += irradiance * BRDF_GGX( directLight.direction, geometryViewDir, geometryNormal, material );',
  '', // leaves are dull, and a crown is a great many overlapping pixels: skip the shine
);
function plantMat(pic: PlantShape['pictures'][PartName] = null, color = '#ffffff', rough = 0.85, leafy = false) {
  const key = `${pic?.name}|${pic?.dense}|${color}|${rough}|${leafy}`;
  let m = plantMats.get(key);
  if (!m) {
    const map = pic ? picture(pic.name, pic.dense) : null, cutOut = !!map && (leafy || pic?.name === 'blossom'), sprays = cutOut && !['vein', 'ruffle', 'banana', 'blade', 'pad', 'feather', 'frond'].includes(pic!.name);
    m = new THREE.MeshStandardMaterial({
      color, map, vertexColors: true, roughness: rough, metalness: 0, side: THREE.DoubleSide,
      alphaTest: cutOut ? 0.42 : 0, alphaToCoverage: cutOut,
      // soft leaf edges are written by coverage; keep the picture itself opaque, or the page shows through
      ...(cutOut ? { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.ZeroFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor } : {}),
      bumpMap: map && !cutOut ? map : null, bumpScale: 2.5,
    });
    m.onBeforeCompile = (shader) => {
      let f = shader.fragmentShader.replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace('gl_FrontFacing ? 1.0 : - 1.0', '1.0'));
      // one shadow sample instead of a soft edge's many: among leaves nobody sees the difference, and a wood draws a third faster
      if (sprays) f = '#undef SHADOWMAP_TYPE_PCF_SOFT\n' + f.replace('#include <lights_physical_pars_fragment>', LIGHT_THROUGH)
        // light that has bounced from leaf to leaf reaches the shaded side of a crown too
        .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n\treflectedLight.indirectDiffuse *= 1.7;');
      // far away a cut-out picture blurs below the cut and the tree would thin to nothing: make up for it
      if (cutOut) f = f.replace('#include <alphatest_fragment>', 'vec2 leafDx = dFdx( vMapUv * 512.0 ), leafDy = dFdy( vMapUv * 512.0 );\n\tdiffuseColor.a *= 1.0 + max( 0.0, 0.5 * log2( max( dot( leafDx, leafDx ), dot( leafDy, leafDy ) ) ) ) * 0.2;\n\t#include <alphatest_fragment>');
      shader.fragmentShader = f;
    };
    m.customProgramCacheKey = () => `plant|${leafy}|${cutOut}|${sprays}`;
    plantMats.set(key, m);
  }
  return m;
}

/**
 * A leaf colour as it looks outdoors: the record's colours are bright enough to tell plants apart in
 * a list, real foliage is duller and leans to olive. Plants of a species differ a touch, as in a real row.
 */
function leafTint(color: string, variant: number) {
  const c = new THREE.Color(color), hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl, THREE.SRGBColorSpace);
  const green = hsl.h > 0.17 && hsl.h < 0.45;
  if (green) hsl.h += (0.245 - hsl.h) * (hsl.h > 0.33 ? 0.6 : 0.4);
  hsl.h += [0, 0.008, -0.008][variant % 3];
  return '#' + c.setHSL(hsl.h, hsl.s * (green ? 0.8 : 0.88), hsl.l + Math.max(0, 0.5 - hsl.l) * 0.55 + [0, 0.02, -0.02][variant % 3], THREE.SRGBColorSpace).getHexString();
}

const WOODY = ['tree', 'bush', 'cane', 'conifer', 'trellis'];
const noPick = () => {};
const inv = new THREE.Matrix4(), ray = new THREE.Ray(), ball = new THREE.Sphere(new THREE.Vector3(), 1), hitAt = new THREE.Vector3();

/**
 * Clicks on a plant are tested against an egg round its leaves and a post for its stem, not its
 * thousands of small leaves: quick on a full site, and a thin plant (an onion, a bare tree) is as
 * easy to grab as a dense one.
 */
function pickable(g: THREE.Group, shape: PlantShape, k: number) {
  const r = Math.max(0.15, shape.crown.r * k * 0.92), y = shape.crown.y * k, ry = Math.max(0.08, shape.crown.ry * k);
  const eggs = [{ y, ry, r }];
  if (y - ry > 0.3) eggs.push({ y: y / 2, ry: y / 2, r: Math.max(0.12, r * 0.14) });
  g.raycast = (caster, hits) => {
    for (const e of eggs) {
      inv.makeScale(e.r, e.ry, e.r).setPosition(0, e.y, 0).premultiply(g.matrixWorld).invert();
      ray.copy(caster.ray).applyMatrix4(inv);
      if (!ray.intersectSphere(ball, hitAt)) continue;
      const point = hitAt.clone().applyMatrix4(inv.invert()), distance = caster.ray.origin.distanceTo(point);
      if (distance >= caster.near && distance <= caster.far) hits.push({ distance, point, object: g });
    }
  };
}

function buildPlant(o: SiteObject, ctx: ModelContext, g: THREE.Group) {
  const { sp, age, f, height: H } = plantSize(o, ctx);
  if (age < 0) {
    // planned but not planted yet at this point on the timeline: a marker only
    g.add(part(geo.ring, ghostMat, Math.max(0.4, sp.spreadM * 0.12), 1, Math.max(0.4, sp.spreadM * 0.12), 0, 0.05, 0));
    return;
  }
  if (H < 2.5 && (sp.layer === 'canopy' || sp.layer === 'subcanopy' || sp.layer === 'shrub')) {
    // a young tree is tiny on a big site: mark its planting circle so it can be seen and grabbed
    g.add(part(geo.ring, mat(sp.leaf, { emissive: '#0a2a10' }), Math.max(0.6, sp.spreadM * 0.15), 1, Math.max(0.6, sp.spreadM * 0.15), 0, 0.06, 0));
    g.add(part(geo.disc, mat('#463729', { rough: 1 }), Math.max(0.5, sp.spreadM * 0.13), 0.04, Math.max(0.5, sp.spreadM * 0.13)));
  }
  const rand = rng(o.id), variant = Math.floor(rand() * VARIANTS), turn = rand() * Math.PI * 2;
  const shape = plantShape(sp, variant, f < 0.45);
  const { look, parts } = shape;
  const nMonth = seasonalMonth(ctx.viewDate.getMonth() + 1, ctx.lat);
  const state = leafState(sp, nMonth);
  const woody = WOODY.includes(look.habit);
  // a crop's record has no months, as they depend on the site: it flowers and ripens by its age
  const grown = sp.crop && state !== 'bare' ? (age * 365.25) / sp.crop.days : 0;
  const blooming = !!sp.flower && (sp.bloom?.length ? sp.bloom.includes(nMonth) && age >= Math.min(0.5, sp.yearsToMature / 2) : grown > 0.7);
  const fruiting = sp.harvest.length ? sp.harvest.includes(nMonth) && age >= Math.min(2, sp.yearsToMature * 0.45) : grown >= 1;
  // hazel, forsythia and cornelian cherry flower on bare branches, before any leaf
  const bare = state === 'bare' || (state === 'bloom' && woody && sp.deciduous && [12, 1, 2, 3].includes(nMonth));

  const k = f * o.scale;
  const body = new THREE.Group();
  body.scale.setScalar(k);
  if (look.habit !== 'trellis') body.rotation.y = turn; // a trellis runs the way the person turned it
  g.add(body);
  const show = (name: PartName, m: THREE.Material, to: THREE.Object3D = body) => {
    const shapeOf = parts[name];
    if (!shapeOf) return;
    const mesh = new THREE.Mesh(shapeOf, m);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.raycast = noPick;
    to.add(mesh);
  };
  // stakes and trellises are full size from the first day
  if (parts.posts) {
    const posts = new THREE.Group();
    posts.scale.setScalar(o.scale);
    posts.rotation.y = body.rotation.y;
    g.add(posts);
    show('posts', plantMat(null), posts);
  }
  pickable(g, shape, k);

  const { pictures: pic } = shape, wood = () => show('wood', plantMat(pic.wood)), leaves = (color: string) => show('leaves', plantMat(pic.leaves, color, 0.8, true));
  // a fruit tree in full blossom hides its young leaves
  const smothered = state === 'bloom' && blooming && !!look.showy && sp.deciduous;
  if (woody && (bare || smothered)) { wood(); show('twigs', plantMat(null)); }
  else if (bare) {
    // herbs die back to dry stalks and leaves, so the spot can still be seen in winter
    body.scale.y *= look.habit === 'pole' ? 1 : 0.45;
    if (look.habit !== 'pole') leaves('#a89468');
    show('wood', plantMat(null, '#b8a078'));
  } else {
    leaves(o.color || leafTint(state === 'fall' ? sp.fall || sp.leaf : sp.leaf, variant));
    wood();
  }
  if (blooming) show('flowers', plantMat(pic.flowers ?? null, '#ffffff', 0.75, true));
  if (fruiting) show('fruit', plantMat(null, '#ffffff', 0.42));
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
      // the crop itself, in rows; a bed with nothing chosen yet shows salad
      const crop = (o.crop && SPECIES_BY_ID[o.crop]) || SPECIES_BY_ID.lettuce;
      const rows = cropRows(crop, w, d);
      for (const [name, geometry] of Object.entries(rows)) {
        const pic = plantShape(crop, 0, true).pictures[name as PartName] ?? null;
        const mesh = new THREE.Mesh(geometry, name === 'leaves' ? plantMat(pic, leafTint(crop.leaf, 0), 0.8, true) : plantMat(pic, '#ffffff', name === 'fruit' ? 0.42 : 0.8, name === 'flowers'));
        mesh.position.y = 0.41;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        g.add(mesh);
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

