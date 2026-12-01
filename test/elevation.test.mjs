// Raising a structure on a stand or sinking it into the ground: a tank stand, a buried cistern,
// a house on stilts, a pit greenhouse, a hen house or hive on legs.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { buildObject, shadeHeight } from '../src/lib/models.ts';
import { ELEVATION_RANGE, elevationOf } from '../src/lib/types.ts';

const obj = (type, more = {}) => ({ id: type, type, name: type, x: 0, y: 0, rotation: 0, scale: 1, events: [], width: 6, depth: 8, height: 3, capacityL: 10000, ...more });
const ctx = { viewDate: new Date('2026-06-01'), lat: 45 };
const box = (o) => new THREE.Box3().setFromObject(buildObject(o, ctx, false));
// solid parts only: the dashed outline of a sunk structure is drawn over everything
const meshes = (o) => { let n = 0; buildObject(o, ctx, false).traverse((m) => { if (m.isMesh && m.material.depthTest !== false) n++; }); return n; };

test('elevation is held inside what each type allows, and other types ignore it', () => {
  assert.equal(elevationOf(obj('tank', { elevation: 3 })), 3);
  assert.equal(elevationOf(obj('tank', { elevation: 50 })), ELEVATION_RANGE.tank[1]);
  assert.equal(elevationOf(obj('tank', { elevation: -50 })), ELEVATION_RANGE.tank[0]);
  assert.equal(elevationOf(obj('greenhouse', { elevation: 2 })), 0, 'a greenhouse only sinks');
  assert.equal(elevationOf(obj('hive', { elevation: -1 })), 0, 'a hive only rises');
  assert.equal(elevationOf(obj('compost', { elevation: 2 })), 0);
  assert.equal(elevationOf(obj('tank')), 0);
});

test('a raised tank sits on a stand that reaches the ground; a buried one drops below it', () => {
  const flat = box(obj('tank')), up = box(obj('tank', { elevation: 3 })), down = box(obj('tank', { elevation: -2.5 }));
  assert.ok(Math.abs(up.max.y - flat.max.y - 3) < 0.01, `top rises by the elevation: ${flat.max.y} to ${up.max.y}`);
  assert.ok(up.min.y < 0, 'the stand posts run into the ground');
  assert.ok(meshes(obj('tank', { elevation: 3 })) > meshes(obj('tank')) + 4, 'scaffolding is drawn');
  assert.equal(meshes(obj('tank', { elevation: -2 })), meshes(obj('tank')), 'no stand under a buried tank');
  assert.ok(down.max.y < 0.5, `the lid is at the surface: ${down.max.y}`);
});

test('every raisable structure gets scaffolding when raised', () => {
  for (const [type, [, hi]] of Object.entries(ELEVATION_RANGE)) {
    if (hi <= 0) continue;
    assert.ok(meshes(obj(type, { elevation: hi })) > meshes(obj(type)), `${type} on a stand`);
  }
});

test('a raised structure shades from higher up, a buried one shades nothing', () => {
  assert.equal(shadeHeight(obj('tank', { elevation: 2 }), ctx), 4.5);
  assert.equal(shadeHeight(obj('tank', { elevation: -2.5 }), ctx), 0);
  assert.equal(shadeHeight(obj('coop', { elevation: 1 }), ctx), 3.2);
});

test('a sunk structure leaves a clickable outline on the ground', () => {
  const caster = new THREE.Raycaster(new THREE.Vector3(0.3, 50, 0.2), new THREE.Vector3(0, -1, 0));
  for (const o of [obj('tank', { elevation: -2.5 }), obj('building', { elevation: -3 }), obj('greenhouse', { elevation: -2 })]) {
    const g = buildObject(o, ctx, false);
    g.updateMatrixWorld(true);
    const hits = caster.intersectObject(g, true);
    assert.ok(hits.some((h) => Math.abs(h.point.y - 0.06) < 0.02 && h.object.userData.id === o.id), `${o.type}: a click from above lands on the ground outline`);
  }
  let flat = 0;
  buildObject(obj('tank'), ctx, false).traverse((m) => { if (m.isMesh && m.material.depthTest === false) flat++; });
  assert.equal(flat, 0, 'no outline when it sits on the ground');
});
