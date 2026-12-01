// Add or edit one of the designer's own plants (My plants). Only the fields a designer can
// sensibly fill in are shown; everything else either comes from the kind of plant (tree, shrub,
// perennial, annual) or, when copying a library plant, is kept from it, so the advisor still has
// the chill hours, heat limit and crop timing to judge it by. species.ts explains every field.
import React, { useEffect, useRef, useState } from 'react';
import { Sparkles, Loader2, Undo2, Info } from 'lucide-react';
import { Modal, Btn, Field, inputCls, Segmented, Toggle, Chip } from './ui';
import { tree, shrub, perennial, annual, cool, warm } from '../lib/species';
import type { Species, Category, Layer, Form, Crop } from '../lib/species';
import { CATEGORY_NAMES, CUSTOM_PACK, PLANT_PACKS, newCustomId } from '../lib/library';
import { lookupPlant, PlantMatch } from '../lib/api';
import { LAYER_NAMES } from '../lib/plants';
import { currency } from '../lib/money';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const FORMS: Form[] = ['round', 'conical', 'columnar', 'spreading', 'vase', 'weeping', 'palm', 'shrub', 'clump', 'mat', 'vine'];
const METHODS: Crop['method'][] = ['direct', 'transplant', 'either', 'tuber', 'slips', 'sets', 'fall'];
const METHOD_NAMES: Record<Crop['method'], string> = { direct: 'Sown in place', transplant: 'Transplanted', either: 'Sown or transplanted', tuber: 'Tubers', slips: 'Slips', sets: 'Sets', fall: 'Planted in autumn' };
const ZONES = [0, 1, 2, 3, 4, 5];

type Kind = 'tree' | 'shrub' | 'perennial' | 'annual';
const fresh = (kind: Kind, name = ''): Species => {
  const base = { id: '', name, latin: '' };
  switch (kind) {
    case 'tree': return tree(base);
    case 'shrub': return shrub(base);
    case 'perennial': return perennial(base);
    case 'annual': return annual({ ...base, crop: warm({ days: 70, method: 'either', spacingCm: 40 }) });
  }
};

/** A copy of a library plant to start from: a new plant, so it loses the id, pack and the variety advice written for the original. */
export const copyOf = (sp: Species): Species => ({ ...structuredClone(sp), id: '', pack: undefined, varieties: undefined, name: `${sp.name} (my copy)` });

/** The library plant (core or a pack) with the same species, so the person can copy its hand-checked values instead. */
const inLibrary = (latin: string) => {
  const key = (l: string) => l.toLowerCase().replace(/'.*?'|".*?"|\bvar\..*|\bcv\..*/g, '').trim().split(/\s+/).slice(0, 2).join(' ');
  const k = key(latin);
  if (!k.includes(' ')) return null;
  for (const pack of PLANT_PACKS) for (const sp of pack.species) if (sp.latin.split(/,\s*/).some((l) => key(l) === k)) return { sp, pack: pack.name };
  return null;
};

export function PlantEditor({ start, from, ai, onSave, onClose }: {
  /** the plant to edit; a plant with no id is a new one */
  start: Species | null;
  /** the library plant it was copied from, if any (only to say so) */
  from?: Species | null;
  /** Claude Code is set up on this computer (null while still asking) */
  ai?: boolean | null;
  onSave: (sp: Species) => Promise<void>;
  onClose: () => void;
}) {
  // Permie fill-in: the lookup in flight, the candidates for an ambiguous name, what it said, and the draft before it filled in
  const [look, setLook] = useState<{ since: number; what: string } | null>(null);
  const [matches, setMatches] = useState<PlantMatch[]>([]);
  const [aiNote, setAiNote] = useState<string | null>(null);
  const [before, setBefore] = useState<{ d: Species; fn: string } | null>(null);
  const [, tick] = useState(0);
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);
  useEffect(() => { if (!look) return; const t = setInterval(() => tick((n) => n + 1), 1000); return () => clearInterval(t); }, [look]);
  const [kind, setKind] = useState<Kind>('tree');
  const [d, setD] = useState<Species>(() => start ?? fresh('tree'));
  const [fnText, setFnText] = useState((start?.functions || []).join(', '));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  // Esc would close the whole Plant library behind and lose the draft: swallow it while editing
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') e.stopImmediatePropagation(); };
    window.addEventListener('keydown', k, true);
    return () => window.removeEventListener('keydown', k, true);
  }, []);
  const isNew = !d.id;
  const scratch = isNew && !from;
  const set = (patch: Partial<Species>) => setD((x) => ({ ...x, ...patch }));
  const setCrop = (patch: Partial<Crop>) => setD((x) => ({ ...x, crop: { ...x.crop!, ...patch } }));
  const num = (v: string) => (v === '' ? NaN : Number(v));

  const pickKind = (k: Kind) => { setKind(k); setD((x) => ({ ...fresh(k, x.name), latin: x.latin, notes: x.notes, caution: x.caution })); setFnText(''); };

  const problems = (): string | null => {
    if (!d.name.trim()) return 'Give the plant a name.';
    if (!(d.heightM > 0) || !(d.spreadM > 0)) return 'Height and spread must be more than 0.';
    if (!(d.yearsToMature > 0)) return 'Years to full size must be more than 0.';
    if (!Number.isFinite(d.zoneMin) || !Number.isFinite(d.zoneMax) || d.zoneMin > d.zoneMax) return 'The coldest hardiness zone must not be above the warmest.';
    if (!d.pz.length) return 'Pick at least one permaculture zone.';
    if (d.crop && !(d.crop.days > 0 && d.crop.spacingCm > 0)) return 'Days to harvest and spacing must be more than 0.';
    if (!(d.costUSD >= 0)) return 'The price cannot be negative.';
    return null;
  };

  const fill = async (name: string, latin: string, picked: boolean) => {
    setLook({ since: Date.now(), what: picked ? name : name || latin }); setErr(null); setMatches([]); setAiNote(null);
    try {
      const r = await lookupPlant(name, latin, picked);
      if (!alive.current) return;
      if (r.matches.length > 1) { setMatches(r.matches); setAiNote(r.note); return; }
      if (!r.plant) { setErr(r.note || 'Permie could not identify that plant. Try the Latin name.'); return; }
      setBefore({ d, fn: fnText });
      const next = { ...(r.plant as Species), id: d.id, pack: d.pack };
      setD(next); setFnText(next.functions.join(', ')); setAiNote(r.note);
    } catch (e: any) { if (alive.current) setErr(e.message); }
    finally { if (alive.current) setLook(null); }
  };
  const undoFill = () => { if (!before) return; setD(before.d); setFnText(before.fn); setBefore(null); setAiNote(null); };
  const dup = before && !look ? inLibrary(d.latin) : null;

  const save = async () => {
    const p = problems();
    if (p) { setErr(p); return; }
    const functions = fnText.split(',').map((f) => f.trim()).filter(Boolean);
    const out: Species = { ...d, name: d.name.trim(), latin: d.latin.trim(), functions, pack: CUSTOM_PACK, id: d.id || newCustomId(d.name) };
    for (const k of ['notes', 'caution', 'flower', 'fruit', 'spacingM'] as const) if (out[k] === '' || (typeof out[k] === 'number' && !Number.isFinite(out[k] as number))) delete out[k];
    setBusy(true); setErr(null);
    try { await onSave(out); } catch (e: any) { setErr(`Could not save: ${e.message}`); setBusy(false); }
  };

  const months = (key: 'harvest' | 'prune' | 'bloom', label: string) => {
    const cur = d[key] || [];
    return (
      <Field label={label}>
        <div className="flex flex-wrap gap-1" data-months={key}>
          {MONTHS.map((m, i) => <Chip key={m} active={cur.includes(i + 1)} onClick={() => set({ [key]: cur.includes(i + 1) ? cur.filter((x) => x !== i + 1) : [...cur, i + 1].sort((a, b) => a - b) })}>{m}</Chip>)}
        </div>
      </Field>
    );
  };

  const numIn = (value: number | undefined, onChange: (n: number) => void, attrs: { step?: number; min?: number; max?: number; field: string }) => (
    <input type="number" value={value == null || Number.isNaN(value) ? '' : value} step={attrs.step ?? 0.1} min={attrs.min ?? 0} max={attrs.max}
      onChange={(e) => onChange(num(e.target.value))} className={inputCls} data-plant-field={attrs.field} />
  );

  const colour = (key: 'leaf' | 'flower' | 'fruit', label: string) => (
    <label className="flex items-center gap-2 text-[11px] text-zinc-400">
      <input type="color" value={d[key] || '#888888'} onChange={(e) => set({ [key]: e.target.value })} className="w-8 h-8 rounded-md bg-transparent border border-zinc-700/70 cursor-pointer" data-plant-field={key} />
      {label}
      {key !== 'leaf' && d[key] && <button className="text-zinc-500 hover:text-zinc-200" onClick={() => set({ [key]: undefined })}>none</button>}
    </label>
  );

  const section = (title: string, children: React.ReactNode) => (
    <section className="space-y-3">
      <div className="text-[10px] uppercase tracking-[0.1em] text-zinc-500 font-semibold">{title}</div>
      {children}
    </section>
  );

  return (
    <Modal wide backdropCloses={false} title={isNew ? 'Add a plant' : `Edit ${start?.name}`} subtitle={from ? `Starting from ${from.name}: its chill hours, heat limits and crop timing are kept unless you change them here.` : 'Saved to My plants, offered in every project and judged against each site\'s climate.'} onClose={onClose}>
      <div className="space-y-6" data-plant-editor>
        {scratch && !before && (
          <Field label="What kind of plant">
            <Segmented value={kind} onChange={pickKind} size="md" options={[{ id: 'tree', label: 'Tree' }, { id: 'shrub', label: 'Shrub' }, { id: 'perennial', label: 'Perennial or herb' }, { id: 'annual', label: 'Annual vegetable' }]} />
          </Field>
        )}
        {section('Name', (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Common name"><input autoFocus value={d.name} onChange={(e) => set({ name: e.target.value })} placeholder="Bramley apple" className={inputCls} data-plant-field="name" /></Field>
            <Field label="Latin name"><input value={d.latin} onChange={(e) => set({ latin: e.target.value })} placeholder="Malus domestica 'Bramley'" className={`${inputCls} italic`} data-plant-field="latin" /></Field>
            {ai !== false && (
              <div className="col-span-2 space-y-2" data-plant-fill>
                <div className="flex items-center gap-3">
                  <Btn kind="blue" disabled={!!look || !(d.name.trim() || d.latin.trim())} onClick={() => fill(d.name, d.latin, false)} data-plant-fill-button
                    title="Permie looks the plant up by its names and fills in every field below. Nothing is saved until you press Add or Save.">
                    {look ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />} Fill in with Permie
                  </Btn>
                  <span className="text-[11px] text-zinc-400">
                    {look ? `Looking up ${look.what}, ${Math.round((Date.now() - look.since) / 1000)} s (usually under a minute)` : 'Type a common or Latin name, then let Permie fill in the rest. The Latin name gives an exact match.'}
                  </span>
                </div>
                {matches.length > 0 && (
                  <div className="rounded-xl border border-sky-400/25 bg-sky-400/[0.05] p-3 space-y-2" data-plant-matches>
                    <div className="text-xs text-sky-100">{aiNote || 'That name is used for more than one plant.'} Which one do you mean?</div>
                    <div className="grid grid-cols-2 gap-2">
                      {matches.map((m) => (
                        <button key={m.latin} onClick={() => { set({ name: m.name, latin: m.latin }); fill(m.name, m.latin, true); }} data-plant-match={m.latin}
                          className="text-left rounded-lg border border-white/10 bg-zinc-950/60 hover:border-sky-400/50 px-3 py-2">
                          <div className="text-[13px] text-zinc-50 font-medium">{m.name} <span className="italic text-zinc-400 font-normal">{m.latin}</span></div>
                          {m.note && <div className="text-[11px] text-zinc-400">{m.note}</div>}
                        </button>
                      ))}
                    </div>
                    <button className="text-[11px] text-zinc-400 hover:text-zinc-200" onClick={() => { setMatches([]); setAiNote(null); }}>None of these: I will type the Latin name</button>
                  </div>
                )}
                {before && !look && (
                  <div className="rounded-xl border border-white/10 bg-zinc-950/50 p-3 text-xs text-zinc-300 space-y-1.5" data-plant-filled>
                    <div className="flex gap-2"><Sparkles size={13} className="text-sky-300 shrink-0 mt-0.5" /><span><b className="font-semibold text-zinc-100">Filled in by Permie.</b> {aiNote} Check the numbers before you rely on them.</span></div>
                    {dup && <div className="flex gap-2 text-amber-200"><Info size={13} className="shrink-0 mt-0.5" /><span>{dup.sp.name} ({dup.sp.latin}) is already in the {dup.pack}. Its values were checked by hand: Copy and edit on it may be the better start.</span></div>}
                    <button className="inline-flex items-center gap-1 text-zinc-400 hover:text-zinc-100" onClick={undoFill} data-plant-undo-fill><Undo2 size={12} /> Undo the fill-in</button>
                  </div>
                )}
              </div>
            )}
            <Field label="Category">
              <select value={d.category} onChange={(e) => set({ category: e.target.value as Category })} className={inputCls} data-plant-field="category">
                {Object.entries(CATEGORY_NAMES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </Field>
            <Field label="Lives for">
              <select value={d.life} onChange={(e) => { const life = e.target.value as Species['life']; set({ life, ...(life === 'annual' && !d.crop ? { crop: warm({ days: 70, method: 'either', spacingCm: 40 }) } : {}) }); }} className={inputCls} data-plant-field="life">
                <option value="annual">One season (annual)</option><option value="biennial">Two seasons (biennial)</option><option value="perennial">Many years (perennial)</option>
              </select>
            </Field>
          </div>
        ))}
        {section('Shape and size', (
          <div className="grid grid-cols-3 gap-3">
            <Field label="Forest garden layer">
              <select value={d.layer} onChange={(e) => set({ layer: e.target.value as Layer })} className={inputCls} data-plant-field="layer">
                {Object.entries(LAYER_NAMES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </Field>
            <Field label="Shape in 3D">
              <select value={d.form} onChange={(e) => set({ form: e.target.value as Form })} className={inputCls} data-plant-field="form">
                {FORMS.map((f) => <option key={f} value={f}>{f}</option>)}
              </select>
            </Field>
            <div className="flex items-end pb-1.5"><Toggle id="pe-evergreen" label="Evergreen" checked={!d.deciduous} onChange={(v) => set({ deciduous: !v })} /></div>
            <Field label="Height when grown (m)">{numIn(d.heightM, (n) => set({ heightM: n }), { field: 'heightM' })}</Field>
            <Field label="Spread when grown (m)">{numIn(d.spreadM, (n) => set({ spreadM: n }), { field: 'spreadM' })}</Field>
            <Field label="Years to full size">{numIn(d.yearsToMature, (n) => set({ yearsToMature: n }), { field: 'yearsToMature', step: 0.25 })}</Field>
            {!d.crop && <Field label="Planting distance (m)">{numIn(d.spacingM, (n) => set({ spacingM: n }), { field: 'spacingM' })}</Field>}
            {!d.crop && <Field label="Years to first harvest">{numIn(d.firstHarvestYears, (n) => set({ firstHarvestYears: n }), { field: 'firstHarvestYears', step: 1 })}</Field>}
          </div>
        ))}
        {section('Climate and site', (
          <div className="grid grid-cols-3 gap-3">
            <Field label="Hardy from USDA zone">{numIn(d.zoneMin, (n) => set({ zoneMin: n }), { field: 'zoneMin', step: 0.5, max: 13 })}</Field>
            <Field label="Up to USDA zone">{numIn(d.zoneMax, (n) => set({ zoneMax: n }), { field: 'zoneMax', step: 0.5, max: 14 })}</Field>
            <div />
            <Field label="Water"><Segmented value={d.water} onChange={(water) => set({ water })} options={[{ id: 'low', label: 'Low' }, { id: 'medium', label: 'Medium' }, { id: 'high', label: 'High' }]} /></Field>
            <Field label="Sun"><Segmented value={d.sun} onChange={(sun) => set({ sun })} options={[{ id: 'full', label: 'Full sun' }, { id: 'part', label: 'Part' }, { id: 'shade', label: 'Shade' }]} /></Field>
            <div className="space-y-2 pt-5">
              <Toggle id="pe-drought" label="Takes drought" checked={!!d.droughtOk} onChange={(v) => set({ droughtOk: v })} />
              <Toggle id="pe-wet" label="Takes wet ground" checked={d.wetOk !== false} onChange={(v) => set({ wetOk: v ? undefined : false })} />
            </div>
          </div>
        ))}
        {d.crop && section('Crop timing', (
          <div className="grid grid-cols-3 gap-3">
            <Field label="Season">
              <Segmented value={d.crop.season} onChange={(season) => setCrop({ ...(season === 'cool' ? cool : warm)({ days: d.crop!.days, method: d.crop!.method, spacingCm: d.crop!.spacingCm }) })} options={[{ id: 'cool', label: 'Cool season' }, { id: 'warm', label: 'Warm season' }]} />
            </Field>
            <Field label="How it is started">
              <select value={d.crop.method} onChange={(e) => setCrop({ method: e.target.value as Crop['method'] })} className={inputCls} data-plant-field="method">
                {METHODS.map((m) => <option key={m} value={m}>{METHOD_NAMES[m]}</option>)}
              </select>
            </Field>
            <Field label="Days to first harvest">{numIn(d.crop.days, (n) => setCrop({ days: n }), { field: 'days', step: 1 })}</Field>
            <Field label="Spacing in the row (cm)">{numIn(d.crop.spacingCm, (n) => setCrop({ spacingCm: n }), { field: 'spacingCm', step: 1 })}</Field>
            <Field label="Weeks of harvest">{numIn(d.crop.harvestWeeks, (n) => setCrop({ harvestWeeks: n }), { field: 'harvestWeeks', step: 1 })}</Field>
            <Field label="Killed by frost at (°C)">{numIn(d.crop.killC, (n) => setCrop({ killC: n }), { field: 'killC', step: 1, min: -40 })}</Field>
          </div>
        ))}
        {section('In the design', (
          <div className="space-y-3">
            <Field label="Permaculture zones it belongs in">
              <div className="flex gap-1" data-plant-field="pz">
                {ZONES.map((z) => <Chip key={z} active={d.pz.includes(z)} onClick={() => set({ pz: d.pz.includes(z) ? d.pz.filter((x) => x !== z) : [...d.pz, z].sort() })}>Zone {z}</Chip>)}
              </div>
            </Field>
            <Field label="Uses, separated by commas (the library filters on these: fruit, nut, nitrogen fixer, pollinator, windbreak, medicine...)">
              <input value={fnText} onChange={(e) => setFnText(e.target.value)} placeholder="fruit, pollinator, wildlife" className={inputCls} data-plant-field="functions" />
            </Field>
            {months('harvest', 'Harvest months')}
            {months('prune', 'Pruning months')}
            {months('bloom', 'Flowering months')}
          </div>
        ))}
        {section('Look and cost', (
          <div className="flex flex-wrap items-end gap-5">
            {colour('leaf', 'Leaves')}
            {colour('flower', 'Flowers')}
            {colour('fruit', 'Fruit')}
            <div className="w-40"><Field label={`Price each (${currency()})`}>{numIn(d.costUSD, (n) => set({ costUSD: n }), { field: 'costUSD', step: 0.5 })}</Field></div>
            <div className="flex-1 min-w-[200px]"><Field label="Usually planted as"><input value={d.stock || ''} onChange={(e) => set({ stock: e.target.value || undefined })} placeholder="bare-root tree" className={inputCls} data-plant-field="stock" /></Field></div>
          </div>
        ))}
        {section('Notes', (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Notes (shown in the library and the report)"><textarea rows={3} value={d.notes || ''} onChange={(e) => set({ notes: e.target.value })} className={inputCls} data-plant-field="notes" /></Field>
            <Field label="Caution (poisonous, invasive, thorny...)"><textarea rows={3} value={d.caution || ''} onChange={(e) => set({ caution: e.target.value })} className={inputCls} data-plant-field="caution" /></Field>
          </div>
        ))}
      <div className="sticky -bottom-6 -mx-6 -mb-6 mt-6 flex items-center gap-3 px-6 py-4 border-t hairline bg-zinc-900">
        {err && <div className="text-xs text-red-300 flex-1" data-plant-error>{err}</div>}
        <div className="flex-1" />
        <Btn kind="ghost" onClick={onClose}>Cancel</Btn>
        <Btn kind="primary" disabled={busy} onClick={save} data-plant-save>{isNew ? 'Add to My plants' : 'Save changes'}</Btn>
      </div>
      </div>
    </Modal>
  );
}
