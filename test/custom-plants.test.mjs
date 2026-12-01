// My plants: the designer's own plants are offered beside the core library, judged by the
// advisor like any other, and a design using one keeps working after it is deleted.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { LIBRARY, LIBRARY_BY_ID, activeSpecies, setCustomPlants, customPlants, rememberPlants, customPlantsUsed, newCustomId, isCustom, CUSTOM_PACK } from '../src/lib/library.ts';
import { buildSiteClimate, advise } from '../src/lib/advisor.ts';
import { tree } from '../src/lib/species.ts';

const FIX = JSON.parse(fs.readFileSync(new URL('./fixtures/climates.json', import.meta.url)));
const sc = (k) => buildSiteClimate(FIX[k].climate, FIX[k].lat, {});
const bramley = { ...tree({ id: 'my-bramley', name: 'Bramley apple', latin: 'Malus domestica', zoneMin: 4, zoneMax: 8, chill: [800, 1000] }), pack: CUSTOM_PACK };

test('custom plants are offered, looked up and judged like library plants', () => {
  try {
    setCustomPlants([bramley]);
    assert.ok(activeSpecies().some((s) => s.id === 'my-bramley'));
    assert.equal(activeSpecies().length, LIBRARY.length + 1);
    assert.equal(LIBRARY_BY_ID['my-bramley'].name, 'Bramley apple');
    assert.ok(isCustom(LIBRARY_BY_ID['my-bramley']));
    for (const k of Object.keys(FIX)) assert.ok(['good', 'possible', 'no'].includes(advise(LIBRARY_BY_ID['my-bramley'], sc(k), null, 2, null).status), k);
  } finally { setCustomPlants([]); }
});

test('a plant without an id starting with my- is never taken, and gaps are filled in', () => {
  try {
    setCustomPlants([{ id: 'apple', name: 'Fake apple' }, { id: 'my-thing', name: 'Thing', life: 'annual' }]);
    assert.notEqual(LIBRARY_BY_ID.apple?.name, 'Fake apple', 'a library plant cannot be overwritten');
    assert.equal(customPlants().length, 1);
    const t = LIBRARY_BY_ID['my-thing'];
    assert.equal(t.life, 'perennial', 'an annual without crop timing would break the advisor');
    assert.ok(t.pz.length && t.heightM > 0 && Array.isArray(t.functions));
  } finally { setCustomPlants([]); }
});

test('a deleted plant still resolves, and projects keep copies of what they use', () => {
  setCustomPlants([bramley]);
  setCustomPlants([]);
  assert.ok(!activeSpecies().some((s) => s.id === 'my-bramley'), 'no longer offered');
  assert.equal(LIBRARY_BY_ID['my-bramley']?.name, 'Bramley apple', 'still on the design');
  const used = customPlantsUsed([{ species: 'my-bramley' }, { species: 'apple' }, { crop: 'my-bramley' }, { species: 'my-gone' }]);
  assert.deepEqual(used.map((s) => s.id), ['my-bramley']);
  rememberPlants([{ ...bramley, id: 'my-from-elsewhere', name: 'From another Mac' }]);
  assert.equal(LIBRARY_BY_ID['my-from-elsewhere'].name, 'From another Mac');
  assert.ok(!activeSpecies().some((s) => s.id === 'my-from-elsewhere'), 'a project copy is not offered');
});

test('new ids are unique and safe', () => {
  assert.equal(newCustomId('Bramley apple'), 'my-bramley-apple');
  assert.equal(newCustomId('Bramley'), 'my-bramley-2', 'my-bramley is taken above');
  assert.equal(newCustomId('Švestka česká!'), 'my-svestka-ceska');
  assert.equal(newCustomId('  '), 'my-plant');
  assert.match(newCustomId('x'.repeat(200)), /^my-[a-z0-9-]{1,60}$/);
});

// ---------------------------------------------------------------- Permie fills in a plant
import { cleanPlant, cleanPlantAnswer, buildPrompt } from '../server/ai.mjs';

test('a looked-up plant is cleaned: known words, sane numbers, months 1 to 12, no dashes', () => {
  const p = cleanPlant({ name: 'Bay laurel', latin: 'Laurus nobilis', category: 'spice', life: 'annual', layer: 'subcanopy', form: 'blob', deciduous: false,
    heightM: 900, spreadM: -2, yearsToMature: 10, zoneMin: 10, zoneMax: 8, chill: [400, 100], water: 'lots', sun: 'part', pz: [1, 2, 9, 2],
    functions: ['Culinary', 'hedge — clipped', 7], harvest: [1, 13, 1, 0, 12], prune: [], leaf: 'green', flower: '#F0E8A0', costUSD: 30, notes: 'Clip it — often.' });
  assert.equal(p.category, 'herb', 'unknown category falls back');
  assert.equal(p.life, 'perennial', 'an annual without crop timing would break the advisor');
  assert.equal(p.form, 'clump');
  assert.equal(p.heightM, 120); assert.ok(p.spreadM > 0);
  assert.deepEqual([p.zoneMin, p.zoneMax], [8, 10], 'a reversed zone range is put right');
  assert.deepEqual(p.chill, [100, 400]);
  assert.equal(p.water, 'medium');
  assert.deepEqual(p.pz, [1, 2]);
  assert.deepEqual(p.functions, ['culinary', 'hedge, clipped']);
  assert.deepEqual(p.harvest, [1, 12]);
  assert.equal(p.leaf, '#4f8a34'); assert.equal(p.flower, '#f0e8a0');
  assert.ok(!/[—–]/.test(p.notes));
  assert.equal(cleanPlant({ latin: 'No name' }), null);
});

test('an annual keeps its crop timing, cleaned', () => {
  const p = cleanPlant({ name: 'Okra', latin: 'Abelmoschus esculentus', life: 'annual', crop: { season: 'warm', killC: 0, plantMinC: 18, growMaxC: 40, days: 60.4, method: 'teleport', harvestWeeks: 8, depthCm: 2, spacingCm: 45 } });
  assert.equal(p.life, 'annual');
  assert.equal(p.crop.days, 60);
  assert.equal(p.crop.method, 'either');
});

test('an ambiguous name returns the matches and no plant; one match is not ambiguous', () => {
  const two = cleanPlantAnswer({ matches: [{ name: 'Bay laurel', latin: 'Laurus nobilis', note: 'culinary' }, { name: 'California bay', latin: 'Umbellularia californica' }], plant: { name: 'x' } });
  assert.equal(two.matches.length, 2); assert.equal(two.plant, null);
  const one = cleanPlantAnswer({ matches: [{ name: 'Bay laurel', latin: 'Laurus nobilis' }], plant: { name: 'Bay laurel', latin: 'Laurus nobilis' } });
  assert.equal(one.matches.length, 0); assert.equal(one.plant.name, 'Bay laurel');
});

test('the lookup prompt names the currency and asks for matches only when the name is ambiguous', () => {
  const t = buildPrompt({ mode: 'plant', question: 'Common name: bay\nLatin name: ', context: { currency: '€' } });
  assert.match(t, /Prices are in €/);
  assert.match(t, /Latin name is given, it decides/);
  assert.match(t, /Common name: bay/);
  assert.ok(!/[—–]/.test(t));
});
