// The plants' 3D models: every species grows a sound shape of the size its record gives, plants of
// different kinds get different models, and the seasons show.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { buildObject } from '../src/lib/models.ts';
import { plantShape, cropRows, VARIANTS } from '../src/lib/plantGeometry.ts';
import { lookOf } from '../src/lib/plantLooks.ts';
import { SPECIES_BY_ID } from '../src/lib/plants.ts';

const all = Object.values(SPECIES_BY_ID);
const plant = (species, more = {}) => ({ id: 'p1', type: 'plant', species, name: species, x: 0, y: 0, rotation: 0, scale: 1, events: [], planted: '1980-01-01', ...more });
const at = (day, lat = 45) => ({ viewDate: new Date(day + 'T12:00:00'), lat });
const meshes = (g) => { const out = []; g.traverse((m) => { if (m.isMesh) out.push(m); }); return out; };
/** which parts of the plant are drawn: wood, leaves, flowers ... */
const drawn = (o, ctx, low = false) => {
  const used = new Set(meshes(buildObject(o, ctx, false)).map((m) => m.geometry)), names = new Set();
  for (let v = 0; v < VARIANTS; v++) for (const [name, geo] of Object.entries(plantShape(SPECIES_BY_ID[o.species], v, low).parts)) if (used.has(geo)) names.add(name);
  return [...names].sort();
};

test('every plant grows a sound shape as tall as its record says, and light enough for a full site', () => {
  for (const sp of all) for (const low of [false, true]) {
    const s = plantShape(sp, 0, low);
    assert.ok(s.parts.leaves, `${sp.id} has leaves`);
    assert.ok(s.pictures.leaves?.name, `${sp.id}: its leaves have a picture`);
    let top = 0;
    for (const [name, geo] of Object.entries(s.parts)) {
      const p = geo.attributes.position.array, n = geo.attributes.normal.array, c = geo.attributes.color.array;
      assert.ok(p.every(Number.isFinite) && n.every(Number.isFinite), `${sp.id} ${name}: no broken corners`);
      assert.ok(c.every((x) => x >= 0 && x <= 1), `${sp.id} ${name}: colours in range`);
      const count = geo.attributes.position.count;
      assert.ok(geo.index.array.every((i) => i < count), `${sp.id} ${name}: every triangle has its corners`);
      assert.ok(geo.attributes.uv?.count === count && geo.attributes.uv.array.every(Number.isFinite), `${sp.id} ${name}: every corner has its place in the picture`);
      if (name === 'leaves') assert.ok(geo.attributes.uv.array.every((x) => x >= 0 && x <= 1), `${sp.id}: leaves stay inside their picture`);
      if (name === 'wood' || name === 'leaves' || name === 'flowers') for (let i = 1; i < p.length; i += 3) top = Math.max(top, p[i]);
    }
    assert.ok(top > sp.heightM * 0.9 && top < sp.heightM * 1.2 + 0.1, `${sp.id} stands ${top.toFixed(2)} m, its record says ${sp.heightM}`);
    assert.ok(s.triangles < (low ? 4000 : 13000), `${sp.id}${low ? ' (light)' : ''}: ${s.triangles} triangles`);
  }
});

test('kinds of plant have their own models', () => {
  const habit = (id) => lookOf(SPECIES_BY_ID[id]).habit;
  assert.equal(habit('apple'), 'tree');
  assert.equal(habit('norwayspruce'), 'conifer');
  assert.equal(habit('coconut'), 'palm');
  assert.equal(habit('banana'), 'banana');
  assert.equal(habit('bamboo'), 'bamboo');
  assert.equal(habit('grape'), 'trellis');
  assert.equal(habit('sweetcorn'), 'corn');
  assert.equal(habit('cabbage'), 'head');
  assert.equal(habit('pricklypear'), 'cactus');
  assert.ok(new Set(all.map((sp) => lookOf(sp).habit)).size >= 20);
});

test("a person's own plant takes its genus's looks but keeps the form they gave it", () => {
  const own = { ...SPECIES_BY_ID.apple, id: 'my-apple', latin: 'Malus domestica', form: 'columnar' };
  assert.deepEqual([lookOf(own).habit, lookOf(own).crown, lookOf(own).showy], ['tree', 'columnar', true]);
  // an unknown genus, or one that does not go with the form, falls back on the form
  assert.equal(lookOf({ ...own, latin: 'Nonsensia plantus', form: 'palm' }).habit, 'palm');
  assert.equal(lookOf({ ...own, latin: 'Cocos nucifera', form: 'round' }).habit, 'tree');
  assert.equal(lookOf({ ...own, latin: '', layer: 'herb', form: 'clump', heightM: 0.5 }).habit, 'bushy');
});

test('the seasons show: blossom, leaves, fruit, bare branches', () => {
  assert.deepEqual(drawn(plant('apple'), at('2026-01-15')), ['twigs', 'wood']);
  assert.ok(drawn(plant('apple'), at('2026-04-15')).includes('flowers'));
  assert.deepEqual(drawn(plant('apple'), at('2026-06-15')), ['leaves', 'wood']);
  assert.ok(drawn(plant('apple'), at('2026-09-15')).includes('fruit'));
  assert.ok(drawn(plant('apple'), at('2026-07-15', -35)).includes('twigs'), 'July is winter in the south');
  assert.deepEqual(drawn(plant('forsythia'), at('2026-03-15')), ['flowers', 'twigs', 'wood'].filter((n) => plantShape(SPECIES_BY_ID.forsythia).parts[n]), 'forsythia flowers on bare branches');
  assert.ok(drawn(plant('norwayspruce'), at('2026-01-15')).includes('leaves'));
});

test('an annual crop fruits by its age, as its record has no months', () => {
  const tomato = plant('tomato', { planted: '2026-05-15' });
  assert.ok(!drawn(tomato, at('2026-06-01'), true).includes('fruit') && !drawn(tomato, at('2026-06-01')).includes('fruit'));
  assert.ok(drawn(tomato, at('2026-09-01')).includes('fruit'));
});

test('a plant is a handful of meshes, shared with others of its kind', () => {
  const a = meshes(buildObject(plant('oak'), at('2026-07-01'), false)), b = meshes(buildObject(plant('oak', { x: 9 }), at('2026-07-01'), false));
  assert.ok(a.length <= 4, `${a.length} meshes`);
  assert.deepEqual(a.map((m) => m.geometry.uuid), b.map((m) => m.geometry.uuid));
});

test('a click lands on a plant, even a thin or a bare one, and misses beside it', () => {
  const click = (o, ctx, x, y) => {
    const g = buildObject(o, ctx, false);
    g.position.set(5, 2, -3); g.updateMatrixWorld(true);
    return new THREE.Raycaster(new THREE.Vector3(5 + x, 2 + y, 50), new THREE.Vector3(0, 0, -1)).intersectObject(g, true).filter((h) => h.object.userData.id === 'p1');
  };
  assert.ok(click(plant('apple'), at('2026-07-01'), 0.6, 4).length);
  assert.ok(click(plant('apple'), at('2026-01-15'), 0.6, 4).length, 'bare in winter');
  assert.ok(click(plant('onion'), at('2026-07-01'), 0.05, 0.25).length);
  assert.equal(click(plant('apple'), at('2026-07-01'), 4, 4).length, 0);
  assert.equal(click(plant('coconut'), at('2026-07-01'), 3, 5).length, 0, 'under the fronds, beside the trunk');
  const [hit] = click(plant('apple'), at('2026-07-01'), 0, 4);
  assert.ok(hit.point.z > -3 && hit.point.z < 1 && Math.abs(hit.distance - (50 - hit.point.z)) < 1e-6, 'the hit is on the near side of the crown');
});

test('a garden bed is planted with its crop, inside its edges and within its budget', () => {
  for (const id of ['tomato', 'cabbage', 'wintersquash', 'polebean', 'sunflower']) {
    const rows = cropRows(SPECIES_BY_ID[id], 4, 5);
    const tris = Object.values(rows).reduce((t, g) => t + g.index.count / 3, 0);
    assert.ok(tris > 500 && tris < 75000, `${id}: ${tris} triangles`);
    assert.equal(cropRows(SPECIES_BY_ID[id], 4, 5), rows, 'kept, not grown again');
  }
  assert.ok(meshes(buildObject({ ...plant('x'), type: 'garden', width: 4, depth: 5 }, at('2026-07-01'), false)).length >= 3, 'a bed with no crop chosen still shows greens');
});
