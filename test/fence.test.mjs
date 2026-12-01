// Fences stand in 3D: a type (wire netting, upright or crossways boards, brick, concrete) and a height.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { buildFence, fenceGeometry, fenceParts } from '../src/lib/fence3d.ts';
import { fenceSpec, FENCE_TYPES } from '../src/lib/types.ts';
import { estimate } from '../src/lib/estimate.ts';

const fence = (more = {}) => ({ id: 'f', kind: 'fence', name: 'Fence', points: [[0, 0], [10, 0]], ...more });
const flat = () => 0;
const top = (f, ground = flat, ex = 1) => new THREE.Box3().setFromObject(buildFence(f, ground, ex, false)).max.y;

test('an old fence with no type or height is green chain-link netting, 1.2 m high, as before', () => {
  const s = fenceSpec(fence());
  assert.equal(s.type, 'wire');
  assert.equal(s.height, 1.2);
  // 10 m at no more than 2.5 m apart: 4 bays, 5 posts
  assert.deepEqual([fenceParts(fence()).bays, fenceParts(fence()).posts], [4, 5]);
});

test('the height set is the height drawn, for every type', () => {
  for (const type of Object.keys(FENCE_TYPES)) {
    for (const height of [0.8, 2.2]) {
      const t = top(fence({ fenceType: type, height }));
      // posts and pillars stand a little proud of the infill, a brick pillar by its coping
      assert.ok(t >= height && t <= height + 0.25, `${type} at ${height} m stands ${t.toFixed(2)} m`);
    }
  }
  assert.ok(top(fence({ height: 9 })) < 3.3, 'height is kept within the slider range');
});

test('each type is built from its own parts', () => {
  const looks = (type) => Object.keys(fenceGeometry(fence({ fenceType: type }), flat).parts.boxes).sort();
  assert.deepEqual(looks('wire'), ['netting', 'steelpost', 'wire']);
  assert.deepEqual(looks('boards-vertical'), ['board', 'board2', 'post', 'rail']);
  assert.deepEqual(looks('boards-horizontal'), ['board', 'board2', 'post']);
  assert.deepEqual(looks('brick'), ['brick', 'coping']);
  assert.deepEqual(looks('concrete'), ['concrete', 'concrete2', 'cpost']);
  // upright boards run along the fence, crossways boards stack up it
  const up = fenceGeometry(fence({ fenceType: 'boards-vertical' }), flat).parts.boxes;
  assert.ok(up.board + up.board2 > 60);
  const across = fenceGeometry(fence({ fenceType: 'boards-horizontal', height: 1.8 }), flat).parts.boxes;
  assert.equal((across.board + across.board2) / fenceParts(fence({ fenceType: 'boards-horizontal' })).bays, 11);
});

test('a fence stands on sloping ground and follows the exaggerated terrain', () => {
  const slope = (x) => x * 0.5; // 5 m rise over the 10 m fence
  const g = new THREE.Box3().setFromObject(buildFence(fence({ height: 1.5 }), slope, 2, false));
  assert.ok(g.max.y > 10 && g.max.y < 10 + 1.5 + 0.2, `top ${g.max.y}`);
  assert.ok(g.min.y < 0 && g.min.y > -0.3, 'posts go a little into the ground, not under it');
});

test('a closed loop shares its first post, and every corner gets one', () => {
  const loop = fence({ points: [[0, 0], [5, 0], [5, 5], [0, 5], [0, 0]] });
  const p = fenceParts(loop);
  assert.equal(p.bays, 8);
  assert.equal(p.posts, 8);
  assert.equal(fenceParts(fence({ points: [[0, 0], [5, 0], [5, 5]] })).posts, 5);
});

test('the budget prices each fence type on its own line, scaled by height', () => {
  const lines = (f) => estimate([], [f], { contingency: 0 }).lines.filter((l) => l.group === 'Fencing');
  const wire = lines(fence())[0], brick = lines(fence({ fenceType: 'brick' }))[0];
  assert.equal(wire.item, 'Fencing');
  assert.equal(brick.item, 'Brick garden wall');
  assert.ok(brick.total > wire.total * 10);
  const tall = lines(fence({ fenceType: 'brick', height: 3 }))[0];
  assert.ok(Math.abs(tall.total - brick.total * 2) < 1);
});
