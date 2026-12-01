// The AI designer. Every answer comes from Claude Code running headless on this computer
// (`claude -p`) on the owner's own Claude sign-in: no API key is read, and ANTHROPIC_API_KEY is
// removed from the child so a stray key can never start per-token billing.
//
// Each call runs in an empty temp folder with no MCP servers, no skills and no project settings.
// Ask may use web search (nurseries, local rules); Design gets no tools at all. The model only
// ever PROPOSES changes as structured actions; the app shows them and the person applies them.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const WIN = process.platform === 'win32';
// Windows: the native installer puts claude.exe in %USERPROFILE%\.local\bin; an npm install leaves a
// claude.cmd shim, which is run through its cli.js with Node so no shell has to quote the arguments.
const CANDIDATES = (WIN
  ? [process.env.CLAUDE_BIN, path.join(os.homedir(), '.local', 'bin', 'claude.exe'), path.join(process.env.LOCALAPPDATA || '', 'Programs', 'claude', 'claude.exe'),
    path.join(process.env.APPDATA || '', 'npm', 'node_modules', '@anthropic-ai', 'claude-code', 'cli.js')]
  : [process.env.CLAUDE_BIN, path.join(os.homedir(), '.local/bin/claude'), '/usr/local/bin/claude', '/opt/homebrew/bin/claude']).filter(Boolean);

export function claudeBinary() {
  for (const c of CANDIDATES) { try { fs.accessSync(c, WIN ? fs.constants.F_OK : fs.constants.X_OK); return c; } catch { /* next */ } }
  return null;
}
/** The program and leading arguments that start Claude Code. */
const claudeCommand = (bin) => (bin.endsWith('.js') ? [process.execPath, [bin]] : [bin, []]);

const ACTION = {
  type: 'object',
  properties: {
    kind: { type: 'string', enum: ['plant', 'guild', 'hedge', 'zone', 'swale', 'pond', 'structure', 'garden', 'path', 'paddock', 'fence'] },
    label: { type: 'string', description: 'Short name shown on the map, e.g. "Apple guild" or "Zone 1: kitchen garden".' },
    why: { type: 'string', description: 'One sentence: the permaculture reason for this placement on THIS land.' },
    species: { type: 'string', description: 'Plant library id (plant, guild centre tree, hedge tall species, garden crop). Must be one of the ids given.' },
    x: { type: 'number', description: 'Metres east of the site centre.' },
    y: { type: 'number', description: 'Metres north of the site centre.' },
    points: { type: 'array', items: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2 }, description: 'For zone, paddock (polygon corners) and hedge, path, fence (a line): [[x,y],...] in metres.' },
    zone: { type: 'integer', minimum: 0, maximum: 5 },
    structure: { type: 'string', enum: ['building', 'shed', 'greenhouse', 'tank', 'compost', 'coop', 'hive'], description: 'building is a house; shed is any barn, shed, workshop or animal shelter.' },
    size: { type: 'number', description: 'Pond radius m, swale length m, or tank litres.' },
    width: { type: 'number', description: 'Metres across, for buildings, sheds, greenhouses and beds.' },
    depth: { type: 'number', description: 'Metres long, for buildings, sheds, greenhouses and beds.' },
    animal: { type: 'string', enum: ['chickens', 'ducks', 'geese', 'goats', 'sheep', 'pigs', 'cattle', 'rabbits'] },
    head: { type: 'integer', minimum: 0, description: 'How many animals graze this paddock: the number the person asked for.' },
    phase: { type: 'integer', minimum: 1, maximum: 3, description: 'Build year: 1 for water, access and the first plantings, 2 and 3 for what follows.' },
  },
  required: ['kind', 'label', 'why'],
};

const ANSWER = { type: 'string', description: 'The reply to the person, plain text, short paragraphs and simple lists. No markdown headings, no em dashes.' };
const SCHEMA = {
  type: 'object',
  properties: { answer: ANSWER, actions: { type: 'array', items: ACTION, maxItems: 60 } },
  required: ['answer', 'actions'],
};
const CRITIC_SCHEMA = {
  type: 'object',
  properties: {
    answer: { type: 'string', description: 'What you checked and what you changed, as a short list. Plain text, no em dashes.' },
    drop: { type: 'array', items: { type: 'integer' }, description: 'Indexes (from 0) of proposed changes to remove because they are mistakes.' },
    actions: { type: 'array', items: ACTION, maxItems: 20, description: 'Replacement or missing changes, in the same format.' },
  },
  required: ['answer', 'drop', 'actions'],
};
const BRIEF_FIELDS = {
  client: { type: 'string', description: 'Client name(s).' }, contact: { type: 'string', description: 'Email or phone.' },
  people: { type: 'integer', description: 'People living on the land.' }, hoursPerWeek: { type: 'number', description: 'Hours a week they can give the land.' },
  budget: { type: 'number', description: 'Total budget as a plain number in the client\'s own currency (do not convert).' }, years: { type: 'integer', description: 'Over how many years.' },
  water: { type: 'string', enum: ['rain', 'well', 'mains', 'spring', 'creek'], description: 'Main water source today.' },
  animals: { type: 'string' }, keep: { type: 'string', description: 'Things to keep: trees, buildings, views.' },
  problems: { type: 'string', description: 'What is not working now.' }, access: { type: 'string', description: 'Mobility, age or access needs.' },
  wants: { type: 'string', description: 'What they want from the land, in their words.' }, notes: { type: 'string' },
  goals: { type: 'array', items: { type: 'string', enum: ['Food forest', 'Market garden', 'Self-reliant homestead', 'Water first', 'Wildlife and pollinators', 'Small backyard', 'Animals and pasture', 'Low maintenance', 'Fire-wise'] } },
};
const BRIEF_SCHEMA = {
  type: 'object',
  properties: { answer: { type: 'string', description: 'One or two lines: what you filled in, and the questions still worth asking the client.' }, brief: { type: 'object', properties: BRIEF_FIELDS } },
  required: ['answer', 'brief'],
};
const PROPOSAL_SCHEMA = { type: 'object', properties: { answer: { type: 'string', description: 'The letter. Plain text with blank lines between paragraphs. No markdown, no em dashes.' } }, required: ['answer'] };

// Plant lookup (My plants editor): fill in a plant's record from its common or Latin name, or
// list the plants an ambiguous name could mean. The fields are the ones species.ts explains.
const MONTHS_ARR = { type: 'array', items: { type: 'integer', minimum: 1, maximum: 12 } };
const COLOR = { type: 'string', description: 'Hex colour like #4f8a34.' };
export const PLANT_FIELDS = {
  name: { type: 'string', description: 'Common name, capitalised like "Bay laurel". Keep a cultivar the person named.' },
  latin: { type: 'string', description: 'Botanical name, with the cultivar in single quotes if one was named.' },
  category: { type: 'string', enum: ['vegetable', 'herb', 'flower', 'perennial-veg', 'fruit-tree', 'nut-tree', 'berry', 'vine', 'support', 'grain', 'cover', 'pasture', 'timber', 'indoor', 'hedgerow', 'ornamental'] },
  life: { type: 'string', enum: ['annual', 'biennial', 'perennial'], description: 'How it is grown: tomatoes and basil are annual even where they are perennial in the wild.' },
  layer: { type: 'string', enum: ['canopy', 'subcanopy', 'shrub', 'herb', 'groundcover', 'vine', 'root'], description: 'Forest garden layer. subcanopy is fruit-tree height.' },
  form: { type: 'string', enum: ['round', 'conical', 'columnar', 'spreading', 'vase', 'weeping', 'palm', 'shrub', 'clump', 'mat', 'vine'] },
  deciduous: { type: 'boolean', description: 'false for evergreens.' },
  heightM: { type: 'number', description: 'Usual mature height in a garden, metres.' },
  spreadM: { type: 'number', description: 'Usual mature spread, metres.' },
  yearsToMature: { type: 'number', description: 'Years to full size (0.25 for a fast annual).' },
  zoneMin: { type: 'number', description: 'Coldest USDA hardiness zone it survives and produces in.' },
  zoneMax: { type: 'number', description: 'Warmest USDA zone it does well in.' },
  chill: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2, description: 'Only for plants that need winter chill to fruit: [lowest-chill variety, typical] hours between 0 and 7.2 C.' },
  heatMaxC: { type: 'number', description: 'Only if heat limits it: the hottest-month mean daily maximum above which it struggles, C.' },
  humidOk: { type: 'boolean', description: 'false only if humid summers bring disease or rot.' },
  dryOk: { type: 'boolean', description: 'false only if it needs humid air and struggles in deserts.' },
  water: { type: 'string', enum: ['low', 'medium', 'high'] },
  sun: { type: 'string', enum: ['full', 'part', 'shade'], description: 'The least sun it still crops or grows well in.' },
  ph: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2, description: 'Soil pH range [low, high].' },
  wetOk: { type: 'boolean', description: 'true if it takes wet or waterlogged ground, false if it rots there.' },
  droughtOk: { type: 'boolean' },
  spacingM: { type: 'number', description: 'Planting distance for perennials, metres.' },
  firstHarvestYears: { type: 'number', description: 'Years from planting to the first real harvest.' },
  stock: { type: 'string', description: 'How it is usually bought and planted, like "bare-root tree" or "seed".' },
  pz: { type: 'array', items: { type: 'integer', minimum: 0, maximum: 5 }, description: 'Permaculture zones it belongs in: 0 indoors, 1 kitchen garden, 2 orchard and food forest, 3 main crops and pasture, 4 managed woodland, 5 wild.' },
  functions: { type: 'array', items: { type: 'string' }, maxItems: 8, description: 'Uses, lower case, preferring these words: fruit, nut, nitrogen fixer, pollinator, dynamic accumulator, windbreak, medicine, drought tolerant, shade tolerant, culinary, wildlife, timber, fodder, ground cover, hedge.' },
  harvest: { ...MONTHS_ARR, description: 'Northern-hemisphere harvest months, 1 to 12.' },
  prune: { ...MONTHS_ARR, description: 'Northern-hemisphere pruning months.' },
  bloom: { ...MONTHS_ARR, description: 'Northern-hemisphere flowering months.' },
  leaf: COLOR, flower: COLOR, fruit: COLOR,
  costUSD: { type: 'number', description: 'Typical retail price for one plant (or a packet of seed for annuals), in the currency named in the task.' },
  notes: { type: 'string', description: 'One or two practical sentences for a designer. No em dashes.' },
  caution: { type: 'string', description: 'Only if it matters: poisonous, invasive, thorny, allergenic. No em dashes.' },
  crop: {
    type: 'object', description: 'Only for annual or biennial vegetables, herbs and flowers grown from seed each year.',
    properties: {
      season: { type: 'string', enum: ['cool', 'warm'] },
      killC: { type: 'number', description: 'Air temperature that kills it, C.' },
      plantMinC: { type: 'number', description: 'Mean daily air temperature needed at sowing or planting out, C.' },
      growMaxC: { type: 'number', description: 'Mean daily maximum above which it bolts or will not set, C.' },
      days: { type: 'integer', description: 'Days to first harvest, from transplanting for transplants.' },
      method: { type: 'string', enum: ['direct', 'transplant', 'either', 'tuber', 'slips', 'sets', 'fall'] },
      harvestWeeks: { type: 'integer' }, depthCm: { type: 'number' }, spacingCm: { type: 'number' }, rowCm: { type: 'number' },
    },
    required: ['season', 'killC', 'plantMinC', 'growMaxC', 'days', 'method', 'harvestWeeks', 'depthCm', 'spacingCm'],
  },
};
const PLANT_SCHEMA = {
  type: 'object',
  properties: {
    answer: { type: 'string', description: 'One or two lines: what you filled in and anything the person should check against their nursery. Or, with matches, one short sentence on why the name is ambiguous, without asking a question (the app asks). No em dashes.' },
    matches: {
      type: 'array', maxItems: 8, description: 'Only when the name could mean clearly different plants: each candidate. Leave empty when the plant is clear.',
      items: { type: 'object', properties: { name: { type: 'string' }, latin: { type: 'string' }, note: { type: 'string', description: 'A few words that tell it apart, like "evergreen culinary tree, Mediterranean".' } }, required: ['name', 'latin', 'note'] },
    },
    plant: { type: 'object', properties: PLANT_FIELDS, required: ['name', 'latin', 'category', 'life', 'layer', 'form', 'deciduous', 'heightM', 'spreadM', 'yearsToMature', 'zoneMin', 'zoneMax', 'water', 'sun', 'pz', 'functions', 'harvest', 'prune', 'leaf', 'costUSD'], description: 'The filled-in plant, only when it is clear which plant is meant.' },
  },
  required: ['answer'],
};

const RULES = `You are Permie, the design assistant inside Permascape 3D, a permaculture site designer.
You are an experienced permaculture designer (PDC teacher level) who knows Mollison, Holmgren, Yeomans' keyline scale of permanence, Toensmeier and Jacke's forest garden work, and regional extension advice.

Coordinates: metres from the site centre, x to the east, y to the north. The site is a square; stay at least 2 m inside its edge.
Everything you add must suit the real land described below: put swales on slopes across the flow above what they water, ponds in low wet spots or below swales, zone 1 next to the house, frost-tender things off the frost pocket, windbreaks across the prevailing or cold wind, sun traps opening to the sun side of the sky for this hemisphere.
Only use plant ids from the PLANT IDS list. Prefer plants marked "good". Never use an id that is not listed. Never use a plant marked "caution": it is a listed weed or invasive at this site. If plants are marked "not checked", the climate data did not load: tell the person, and choose only plants you are sure suit their location.
Do not move or delete what is already placed; build around it and avoid overlapping existing objects (keep trees at least their spread apart).
Write for a practical person, warm and direct. Never use an em dash or en dash; use commas and full stops.
In everything the person reads, give sizes, amounts and temperatures in the units named in the context ("units"): for "US" that is feet, acres, gallons, inches and degrees F. Numbers in actions (x, y, size, width, depth) stay in metres and litres. Never write a placeholder in square brackets such as [name]; leave out what you do not know.
Use "guild" for a fruit or nut tree plus its support plants (the app adds the support plants itself). Use "hedge" with a line of points for windbreaks and hedgerows (the app chooses spacing and a shrub row).
A swale action needs only x, y on sloping ground and a length in size; the app snaps it to the exact contour.

Hard rules a senior designer never breaks:
- Never put eastern red cedar (redcedar) on the same site as apple, pear, quince or serviceberry: it spreads cedar-apple rust. Never put black walnut within 20 m of apples, tomatoes, potatoes, blueberries or asparagus. Never pair white or Korean pine with currants or gooseberries.
- Avoid plants that spread past where they are put (running bamboo, sea buckthorn, Siberian pea shrub, white mulberry, black locust outside its native range) unless the person asks; prefer natives and named fruiting varieties.
- Swales only where the slope is under about 15%; on steeper ground use terraces, hedgerows on contour or tree belts. Never dig across a road, driveway or path in the existing conditions.
- Keep every building, tank, pond and hive at least 15 m from a stream, and compost, coops and paddock fences at least 30 m from it. Keep buildings, coops and greenhouses out of mapped flood areas, wetlands and drainage lines. Paddocks never take in a stream.
- Use the numbers the person gives: if they say 2 goats, a paddock action has head 2. Size sheds and animal shelters with width and depth in metres (a goat shelter for two is about 3 by 4 m); only a house is house-sized.
- Give every action a phase: 1 for water, access, structures and the first trees (what to do this year), 2 and 3 for what follows, so the client can spread the cost. Keep the year 1 cost inside the budget if one is given (the context has the price list and the current cost estimate).
- Things marked existing are already on the land: build around them, never on top of them.`;

export function buildPrompt({ mode, question, context, proposal }) {
  const ctx = typeof context === 'string' ? context : JSON.stringify(context, null, 1);
  if (mode === 'critic') {
    return `${RULES}

TASK: You are now the senior designer checking a junior's proposal before the client sees it. Go through the PROPOSED CHANGES against the land and the hard rules: disease hosts and plant conflicts, invasive or unsuitable plants for this climate and soil, windbreaks on the wrong side of the prevailing or winter wind, swales on steep ground or across roads, anything in a flood area, wetland, stream buffer or drainage line, sizes and animal numbers that do not match the person's brief, frost-tender trees in frost pockets, missing pollination partners, and the year 1 cost against the budget.
Drop the changes that are mistakes (by index) and add the corrected or missing ones. Leave good changes alone. If the proposal is sound, say so and return no drops and no actions.
In "answer", list what you checked and what you changed in at most 8 short lines.

THE PERSON'S BRIEF: ${question || 'see the land context'}

PROPOSED CHANGES (index: change):
${(proposal || []).map((a, i) => `${i}: ${JSON.stringify(a)}`).join('\n')}

THE LAND AND DESIGN SO FAR:
${ctx}`;
  }
  if (mode === 'brief') {
    return `You are the intake assistant for a permaculture designer. Read the client's notes, email or call transcript below and fill in the design brief. Only fill a field when the notes say it or clearly imply it; leave the rest out. Never invent a budget, a name or a number. Plain text, never an em dash or en dash.

THE CLIENT'S NOTES:
${question}`;
  }
  if (mode === 'proposal') {
    return `You write for a permaculture designer. Draft the cover letter for the design proposal below, addressed to the client, in the designer's voice: warm, plain and confident, no jargon without a one-line explanation, no hype. Never use an em dash or en dash. Never suggest a plant marked "caution" in the plant list (a listed weed here). Use the cost figures in the context as they are; never invent a cost. Use the units named in the context ("units") for every size, amount and temperature. Never write a placeholder in square brackets: if the designer's name is not given, end with the sign-off line alone.
Structure it as: a greeting; one paragraph on what you heard they want; a paragraph on what the land is telling us (slope, water, soil, climate, flood or stream limits); the big moves of the design and why each one suits this land; what happens in year 1, year 2 and year 3 and roughly what each costs (use the cost estimate in the context); what you need from them next; a sign-off with the designer's name if given. About 350 to 500 words.
${question ? `Notes from the designer: ${question}` : ''}

THE LAND, THE BRIEF AND THE DESIGN:
${ctx}`;
  }
  if (mode === 'plant') {
    return `You fill in a plant record for the plant library of Permascape 3D, a permaculture design app. The app's advisor judges every plant against each site's real climate with these numbers, so give the plant's real tolerances (for the named cultivar if there is one), not advice for one region. Use what horticultural references agree on (RHS, university extension guides, USDA PLANTS, Plants For A Future); when sources differ, take the usual middle value. Leave out an optional field rather than guess it.
If the Latin name is given, it decides which plant is meant. If only a common name is given and it is used for clearly different plants (like "bay", "myrtle", "cedar", "laurel", "sage" or "mallow" can be), return each candidate in "matches" (most likely first, at most 8) and no plant. Otherwise return the plant and no matches.
Never use an em dash or en dash. Prices are in ${context?.currency || 'US dollars'}.

${question}`;
  }
  if (mode === 'design') {
    return `${RULES}

TASK: Draw a complete starter permaculture design for this land, in the order a designer would build it (water and access first, then structures, zones, then plants). Aim for 12 to 40 actions sized to the site. The person's goals and wishes: ${question || 'a productive, low-maintenance homestead food system'}.
In "answer", explain the design in 6 to 10 short lines: the big moves and why they suit this land, then what to do first this season.

THE LAND AND DESIGN SO FAR:
${ctx}`;
  }
  return `${RULES}

TASK: Answer the person's question about their land and design. Be specific to the data below (their climate, slope, soil, plants and dates). If changes on the map would help, propose them as actions (zero actions is fine for a pure question). Keep the answer under 250 words unless they ask for more.

THEIR QUESTION: ${question}

THE LAND AND DESIGN SO FAR:
${ctx}`;
}

let running = 0;
const MAX_PARALLEL = 2;

const SCHEMAS = { design: SCHEMA, ask: SCHEMA, critic: CRITIC_SCHEMA, brief: BRIEF_SCHEMA, proposal: PROPOSAL_SCHEMA, plant: PLANT_SCHEMA };

export async function askClaude({ mode, question, context, model, proposal }) {
  const bin = claudeBinary();
  if (!bin) throw Object.assign(new Error(`Claude Code is not installed on this computer. Install it from claude.ai/download and sign in once by typing claude in ${WIN ? 'a Command Prompt' : 'Terminal'}, then try again.`), { status: 503 });
  if (running >= MAX_PARALLEL) throw Object.assign(new Error('Permie is already working on two requests. Try again in a minute.'), { status: 429 });
  running++;
  const started = Date.now();
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'permascape-claude-'));
  try {
    const web = mode === 'ask';  // only Ask may search the web (nurseries, local rules)
    const tools = web ? 'WebSearch,WebFetch' : '';
    const args = ['-p', '--model', model === 'opus' ? 'opus' : 'sonnet', '--output-format', 'json', '--json-schema', JSON.stringify(SCHEMAS[mode] || SCHEMA),
      '--no-session-persistence', '--strict-mcp-config', '--disable-slash-commands', '--setting-sources', '', '--tools', tools];
    if (tools) args.push('--allowedTools', tools);
    const env = { ...process.env };
    delete env.ANTHROPIC_API_KEY;
    delete env.CLAUDECODE;
    const out = await new Promise((resolve, reject) => {
      const [cmd, pre] = claudeCommand(bin);
      const child = spawn(cmd, [...pre, ...args], { cwd, env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
      let stdout = '', stderr = '';
      const timer = setTimeout(() => { child.kill('SIGTERM'); reject(Object.assign(new Error('Permie took too long to answer. Try again, or ask something narrower.'), { status: 504 })); }, 8 * 60_000);
      child.stdout.on('data', (d) => (stdout += d));
      child.stderr.on('data', (d) => (stderr += d));
      child.on('error', (e) => { clearTimeout(timer); reject(e); });
      child.on('close', (code) => {
        clearTimeout(timer);
        if (code === 0 || stdout.trim().startsWith('{')) resolve(stdout);
        else reject(new Error(friendly(stderr || stdout)));
      });
      child.stdin.end(buildPrompt({ mode, question, context, proposal }));
    });
    let parsed;
    try { parsed = JSON.parse(out); } catch { throw new Error(friendly(out)); }
    if (parsed.is_error || parsed.subtype !== 'success') throw new Error(friendly(String(parsed.result ?? parsed.subtype ?? 'unknown error')));
    let data = parsed.structured_output;
    if (data == null && typeof parsed.result === 'string') { const m = parsed.result.match(/\{[\s\S]*\}/); if (m) { try { data = JSON.parse(m[0]); } catch { data = null; } } }
    if (!data || typeof data.answer !== 'string') throw new Error('Permie answered without the structured result. Try again.');
    const result = { answer: scrubDashes(data.answer), actions: (Array.isArray(data.actions) ? data.actions : []).filter(validAction).map((a) => ({ ...a, label: scrubDashes(a.label || ''), why: scrubDashes(a.why || '') })), seconds: Math.round((Date.now() - started) / 1000), costUsd: parsed.total_cost_usd ?? null };
    if (mode === 'critic') result.drop = (Array.isArray(data.drop) ? data.drop : []).filter((i) => Number.isInteger(i) && i >= 0 && i < (proposal || []).length);
    if (mode === 'plant') Object.assign(result, cleanPlantAnswer(data));
    if (mode === 'brief') result.brief = Object.fromEntries(Object.entries(data.brief || {}).map(([k, v]) => [k, typeof v === 'string' ? scrubDashes(v) : v]));
    return result;
  } finally {
    running--;
    fs.rmSync(cwd, { recursive: true, force: true });
    cleanTranscripts(cwd);
  }
}

/** claude -p files a folder per working directory under ~/.claude/projects even when told not to keep sessions. */
function cleanTranscripts(cwd) {
  try {
    const root = path.join(os.homedir(), '.claude', 'projects');
    const tag = path.basename(cwd);
    for (const d of fs.readdirSync(root)) if (d.includes(tag)) fs.rmSync(path.join(root, d), { recursive: true, force: true });
  } catch { /* nothing to clean */ }
}

const KINDS = new Set(ACTION.properties.kind.enum);
const finite = (v) => v == null || (typeof v === 'number' && Number.isFinite(v));
/** Only well formed changes reach the app: a known kind, numbers that are numbers, points that are pairs. */
export function validAction(a) {
  if (!a || typeof a !== 'object' || !KINDS.has(a.kind)) return false;
  if (!['x', 'y', 'size', 'width', 'depth', 'zone', 'head', 'phase'].every((k) => finite(a[k]))) return false;
  if (a.points != null && !(Array.isArray(a.points) && a.points.every((p) => Array.isArray(p) && p.length === 2 && p.every((v) => typeof v === 'number' && Number.isFinite(v))))) return false;
  if (a.species != null && typeof a.species !== 'string') return false;
  return true;
}

export const scrubDashes = (s) => String(s).replace(/\s*[—–]\s*/g, ', ').replace(/,\s*,/g, ',');

function friendly(text) {
  const t = String(text || '').trim();
  if (/not logged in|login|authenticat|sign in/i.test(t)) return `Claude Code is not signed in on this computer. Open ${WIN ? 'a Command Prompt' : 'Terminal'}, type claude, sign in once, then try again.`;
  if (/rate.?limit|usage limit|quota|too many requests|\b429\b/i.test(t)) return 'Your Claude plan has hit its usage limit for now. Try again later.';
  if (/^\s*[{[]/.test(t) || /JSON|position \d+|Cannot read properties/i.test(t)) return 'Permie answered in a form the app could not read. Try again.';
  return `Permie could not answer: ${t.slice(0, 200) || 'no reply'}`;
}

// ---------------------------------------------------------------- plant lookup answers
const str = (v, max = 400) => (typeof v === 'string' && v.trim() ? scrubDashes(v.trim()).slice(0, max) : undefined);
const numIn = (v, lo, hi) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : undefined);
const oneOf = (v, field) => (PLANT_FIELDS[field].enum.includes(v) ? v : undefined);
const months = (v) => (Array.isArray(v) ? [...new Set(v.filter((m) => Number.isInteger(m) && m >= 1 && m <= 12))].sort((a, b) => a - b) : []);
const hex = (v) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : undefined);
const pair = (v, lo, hi) => { if (!Array.isArray(v) || v.length !== 2) return undefined; const a = numIn(v[0], lo, hi), b = numIn(v[1], lo, hi); return a == null || b == null ? undefined : [Math.min(a, b), Math.max(a, b)]; };
const bool = (v) => (typeof v === 'boolean' ? v : undefined);
const drop = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));

/** Only well formed values reach the plant editor: known words, numbers in sane ranges, months 1 to 12. */
export function cleanPlant(p) {
  if (!p || typeof p !== 'object' || !str(p.name)) return null;
  const crop = p.crop && typeof p.crop === 'object' ? drop({
    season: p.crop.season === 'cool' ? 'cool' : 'warm', killC: numIn(p.crop.killC, -40, 15) ?? 0, plantMinC: numIn(p.crop.plantMinC, -5, 35) ?? 10,
    growMaxC: numIn(p.crop.growMaxC, 10, 50) ?? 30, days: Math.round(numIn(p.crop.days, 10, 400) ?? 70),
    method: PLANT_FIELDS.crop.properties.method.enum.includes(p.crop.method) ? p.crop.method : 'either',
    harvestWeeks: Math.round(numIn(p.crop.harvestWeeks, 1, 52) ?? 4), depthCm: numIn(p.crop.depthCm, 0, 30) ?? 1,
    spacingCm: numIn(p.crop.spacingCm, 1, 500) ?? 30, rowCm: numIn(p.crop.rowCm, 1, 500),
  }) : undefined;
  let zoneMin = numIn(p.zoneMin, 0, 13) ?? 4, zoneMax = numIn(p.zoneMax, 0, 14) ?? 9;
  if (zoneMin > zoneMax) [zoneMin, zoneMax] = [zoneMax, zoneMin];
  const pz = Array.isArray(p.pz) ? [...new Set(p.pz.filter((z) => Number.isInteger(z) && z >= 0 && z <= 5))].sort() : [];
  const life = oneOf(p.life, 'life') ?? 'perennial';
  return drop({
    name: str(p.name, 80), latin: str(p.latin, 120) ?? '', category: oneOf(p.category, 'category') ?? 'herb',
    life: life === 'annual' && !crop ? 'perennial' : life,
    layer: oneOf(p.layer, 'layer') ?? 'herb', form: oneOf(p.form, 'form') ?? 'clump', deciduous: bool(p.deciduous) ?? true,
    heightM: numIn(p.heightM, 0.01, 120) ?? 1, spreadM: numIn(p.spreadM, 0.01, 60) ?? 1, yearsToMature: numIn(p.yearsToMature, 0.1, 200) ?? 2,
    zoneMin, zoneMax, chill: pair(p.chill, 0, 3000), heatMaxC: numIn(p.heatMaxC, 15, 55),
    humidOk: bool(p.humidOk), dryOk: bool(p.dryOk), water: oneOf(p.water, 'water') ?? 'medium', sun: oneOf(p.sun, 'sun') ?? 'full',
    ph: pair(p.ph, 3, 10), wetOk: bool(p.wetOk), droughtOk: bool(p.droughtOk), spacingM: numIn(p.spacingM, 0.05, 50),
    firstHarvestYears: numIn(p.firstHarvestYears, 0, 100), stock: str(p.stock, 80), pz: pz.length ? pz : [2],
    functions: (Array.isArray(p.functions) ? p.functions : []).map((f) => str(f, 40)?.toLowerCase()).filter(Boolean).slice(0, 8),
    harvest: months(p.harvest), prune: months(p.prune), bloom: months(p.bloom).length ? months(p.bloom) : undefined,
    leaf: hex(p.leaf) ?? '#4f8a34', flower: hex(p.flower), fruit: hex(p.fruit), costUSD: numIn(p.costUSD, 0, 100000) ?? 10,
    notes: str(p.notes, 600), caution: str(p.caution, 400), crop,
  });
}

/** A plant lookup answer: either the plant, or the candidates an ambiguous name could mean. */
export function cleanPlantAnswer(data) {
  const matches = (Array.isArray(data?.matches) ? data.matches : []).map((m) => drop({ name: str(m?.name, 80), latin: str(m?.latin, 120), note: str(m?.note, 160) })).filter((m) => m.name && m.latin).slice(0, 8);
  const plant = cleanPlant(data?.plant);
  return matches.length > 1 ? { matches, plant: null } : { matches: [], plant };
}
