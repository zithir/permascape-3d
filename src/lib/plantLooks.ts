// What each plant looks like in 3D: which builder in plantGeometry.ts draws it, and the details
// that set it apart (bark, leaf shape, how open the crown is, what its flowers and fruit are).
//
// A look is found from the Latin name's genus, so a plant from a pack or one the person added
// themselves gets a fitting model without anything to fill in; BY_ID is for plants that differ
// from the rest of their genus (a cabbage is not a kale). The plant's own `form`, `layer` and
// size always have the last word on the outline, so a "columnar" apple is a columnar apple.
import type { Species, Form } from './species.ts';
import type { BarkPicture, LeafPicture } from './plantTextures.ts';

/** A repeatable random number source: the same seed always grows the same plant. */
export function rng(seed: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return () => { h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); return ((h ^= h >>> 16) >>> 0) / 4294967296; };
}

export type Habit =
  | 'tree' | 'conifer' | 'cypress' | 'palm' | 'banana' | 'papaya' | 'bamboo' // trees
  | 'bush' | 'cane' | 'cactus' // shrubs
  | 'trellis' | 'pole' // climbers
  | 'grass' | 'corn' | 'rosette' | 'head' | 'bushy' | 'stalk' | 'bigleaf' | 'mushroom' // herbs
  | 'mat';

export type Crown = 'round' | 'columnar' | 'spreading' | 'vase' | 'weeping' | 'pyramid' | 'pine';
export type FlowerKind = 'blossom' | 'daisy' | 'spike' | 'umbel' | 'globe' | 'cup' | 'truss';
export type FruitKind = 'ball' | 'long' | 'cluster';

export interface Look {
  habit: Habit;
  /** the leaf picture its cards carry, and its bark (plantTextures.ts); worked out by lookOf */
  spray?: LeafPicture;
  rind?: BarkPicture;
  crown?: Crown;
  /** the tree's bark (and a shrub's stems) */
  bark?: string;
  /** clear trunk below the crown, as a part of the height */
  trunk?: number;
  /** stems from the ground instead of one trunk */
  stems?: number;
  /** leaf size against the usual for a plant this big, and how broad a leaf is for its length */
  leaf?: number;
  broad?: number;
  /** 0 a solid crown, 1 a light one you can see the branches through */
  airy?: number;
  /** blossoms before or with the leaves, so the whole crown takes the flower's colour */
  showy?: boolean;
  /** herbs: the shape of the leaves and how many */
  blade?: 'strap' | 'ovate' | 'stalked' | 'tube' | 'thick' | 'feather';
  blades?: number;
  /** herbs: how far the leaves lean out, 0 upright to 1 flat */
  lean?: number;
  /** the head in the middle: a cabbage, a broccoli */
  heart?: string;
  /** a grass's seed heads */
  ears?: 'wheat' | 'panicle';
  /** stands on a stake */
  stake?: boolean;
  flower?: FlowerKind;
  eye?: string;
  flowers?: number;
  /** flower head radius in metres */
  flowerR?: number;
  fruit?: FruitKind;
  /** fruit radius in metres, a little larger than life so it can be seen */
  fruitR?: number;
  fruits?: number;
  /** fruit on the trunk and big limbs (jackfruit, cacao, papaya) or lying on the ground (pumpkins) */
  fruitAt?: 'trunk' | 'ground';
}

type Part = Partial<Look>;

const BARK = { grey: '#8f877b', brown: '#7a6552', dark: '#665a4d', red: '#8a6350', white: '#e8e4da', orange: '#a87a58', smooth: '#98938a', tan: '#99856a', cherry: '#7a6058' };

const conifer = (o: Part = {}): Part => ({ habit: 'conifer', bark: BARK.brown, trunk: 0.06, ...o });
const pine = (o: Part = {}): Part => ({ habit: 'tree', crown: 'pine', bark: BARK.brown, trunk: 0.22, leaf: 0.9, broad: 0.16, ...o });
const stone = (o: Part = {}): Part => ({ habit: 'tree', bark: BARK.cherry, broad: 0.4, showy: true, flower: 'blossom', fruitR: 0.07, ...o });
const citrus = (o: Part = {}): Part => ({ habit: 'tree', bark: BARK.smooth, trunk: 0.18, broad: 0.5, leaf: 0.85, fruitR: 0.09, fruits: 22, ...o });
const nut = (o: Part = {}): Part => ({ habit: 'tree', bark: BARK.grey, broad: 0.34, leaf: 1.25, airy: 0.35, fruitR: 0.14, ...o });
const maple = (o: Part = {}): Part => ({ habit: 'tree', bark: BARK.grey, broad: 0.95, ...o });
const berry = (o: Part = {}): Part => ({ habit: 'bush', bark: BARK.brown, fruit: 'cluster', fruitR: 0.028, fruits: 16, flower: 'truss', ...o });
const allium = (o: Part = {}): Part => ({ habit: 'rosette', blade: 'tube', blades: 9, lean: 0.25, flower: 'globe', flowerR: 0.035, ...o });
const strap = (o: Part = {}): Part => ({ habit: 'rosette', blade: 'strap', blades: 14, lean: 0.4, flower: 'cup', flowers: 4, flowerR: 0.07, ...o });
const roots = (o: Part = {}): Part => ({ habit: 'rosette', blade: 'stalked', blades: 9, lean: 0.4, ...o });
const legume = (o: Part = {}): Part => ({ habit: 'bushy', broad: 0.7, fruit: 'long', fruitR: 0.014, fruits: 12, flower: 'truss', ...o });
const cereal = (o: Part = {}): Part => ({ habit: 'grass', blades: 22, ears: 'wheat', lean: 0.18, ...o });
const daisy = (o: Part = {}): Part => ({ habit: 'bushy', flower: 'daisy', eye: '#c98a1a', flowers: 9, flowerR: 0.045, broad: 0.35, ...o });
const spikes = (o: Part = {}): Part => ({ habit: 'bushy', flower: 'spike', flowers: 14, flowerR: 0.02, broad: 0.3, ...o });

const BY_GENUS: Record<string, Part> = {
  // ---- fruit trees
  Malus: { habit: 'tree', bark: BARK.grey, trunk: 0.24, showy: true, flower: 'blossom', fruitR: 0.09, fruits: 24 },
  Pyrus: { habit: 'tree', bark: BARK.dark, trunk: 0.24, showy: true, flower: 'blossom', fruitR: 0.085, fruits: 22 },
  Cydonia: { habit: 'tree', bark: BARK.dark, trunk: 0.2, broad: 0.75, fruitR: 0.1 },
  Prunus: stone(),
  Diospyros: { habit: 'tree', bark: BARK.dark, broad: 0.6, leaf: 1.2, fruitR: 0.09, fruits: 24 },
  Asimina: { habit: 'tree', crown: 'pyramid', bark: BARK.grey, leaf: 1.9, broad: 0.42, fruit: 'long', fruitR: 0.07 },
  Morus: { habit: 'tree', bark: BARK.orange, leaf: 1.2, broad: 0.8, fruit: 'long', fruitR: 0.035, fruits: 40 },
  Ficus: { habit: 'tree', bark: BARK.smooth, trunk: 0.12, stems: 3, leaf: 1.9, broad: 0.95, airy: 0.3, fruitR: 0.07 },
  Punica: { habit: 'bush', bark: BARK.tan, broad: 0.35, leaf: 0.75, fruitR: 0.09, fruits: 12, flower: 'blossom' },
  Ziziphus: { habit: 'tree', bark: BARK.dark, leaf: 0.7, airy: 0.3, fruitR: 0.05, fruits: 30 },
  Olea: { habit: 'tree', bark: BARK.grey, trunk: 0.2, stems: 2, leaf: 0.8, broad: 0.26, airy: 0.35, fruitR: 0.04, fruits: 34 },
  Citrus: citrus(),
  Persea: { habit: 'tree', bark: BARK.brown, leaf: 1.3, broad: 0.45, fruit: 'long', fruitR: 0.08 },
  Eriobotrya: { habit: 'tree', bark: BARK.grey, leaf: 1.7, broad: 0.34, fruit: 'cluster', fruitR: 0.045, flower: 'truss' },
  Acca: { habit: 'bush', bark: BARK.orange, broad: 0.55, fruit: 'long', fruitR: 0.045, flower: 'blossom' },
  Mangifera: { habit: 'tree', bark: BARK.dark, leaf: 1.2, broad: 0.28, fruit: 'long', fruitR: 0.11, fruits: 26 },
  Musa: { habit: 'banana', fruit: 'long', fruitR: 0.035 },
  Carica: { habit: 'papaya', bark: BARK.smooth, fruit: 'long', fruitR: 0.09, fruits: 12 },
  Psidium: { habit: 'tree', bark: BARK.orange, stems: 2, trunk: 0.18, fruitR: 0.07 },
  Litchi: { habit: 'tree', bark: BARK.grey, trunk: 0.18, broad: 0.32, fruit: 'cluster', fruitR: 0.05 },
  Macadamia: { habit: 'tree', bark: BARK.brown, broad: 0.3, leaf: 1.1, fruit: 'cluster', fruitR: 0.05 },
  Artocarpus: { habit: 'tree', bark: BARK.brown, leaf: 1.4, broad: 0.6, fruit: 'long', fruitR: 0.2, fruits: 12 },
  Averrhoa: { habit: 'tree', bark: BARK.brown, leaf: 0.8, airy: 0.2, fruit: 'long', fruitR: 0.06 },
  Theobroma: { habit: 'tree', bark: BARK.brown, trunk: 0.32, leaf: 1.7, broad: 0.4, fruit: 'long', fruitR: 0.08, fruits: 12, fruitAt: 'trunk' },
  Ceratonia: { habit: 'tree', bark: BARK.brown, broad: 0.75, fruit: 'long', fruitR: 0.04, fruits: 26 },
  Malpighia: { habit: 'bush', fruitR: 0.04, fruits: 26 },
  Coffea: { habit: 'bush', crown: 'pyramid', bark: BARK.tan, leaf: 1.3, broad: 0.42, fruit: 'cluster', fruitR: 0.03, fruits: 20, flower: 'truss' },
  Moringa: { habit: 'tree', crown: 'vase', bark: BARK.smooth, leaf: 0.6, airy: 0.75, broad: 0.5 },
  // ---- palms
  Cocos: { habit: 'palm', bark: BARK.smooth, fruitR: 0.17, fruits: 9 },
  Phoenix: { habit: 'palm', bark: BARK.tan, blades: 26, fruit: 'cluster', fruitR: 0.08, fruits: 7 },
  // ---- nuts and forest broadleaves
  Castanea: { habit: 'tree', bark: BARK.brown, leaf: 1.35, broad: 0.3, fruitR: 0.13, fruits: 26, flower: 'truss' },
  Juglans: nut(), Carya: nut({ bark: '#8a8378' }), Pistacia: nut({ airy: 0.2, fruit: 'cluster', fruitR: 0.05, trunk: 0.2, bark: BARK.dark }),
  Corylus: { habit: 'bush', stems: 8, bark: '#8a7a62', leaf: 1.25, broad: 0.85, fruit: 'cluster', fruitR: 0.035 },
  Quercus: { habit: 'tree', bark: BARK.grey, trunk: 0.2, broad: 0.6, leaf: 1.05, fruitR: 0.09, fruits: 30 },
  Fagus: { habit: 'tree', bark: '#9a978d', trunk: 0.18, broad: 0.65, leaf: 0.85 },
  Carpinus: { habit: 'tree', crown: 'pyramid', bark: '#8d8a80', trunk: 0.15, broad: 0.6, leaf: 0.8 },
  Tilia: { habit: 'tree', crown: 'pyramid', bark: BARK.grey, trunk: 0.16, broad: 0.9 },
  Betula: { habit: 'tree', bark: BARK.white, trunk: 0.24, leaf: 0.65, airy: 0.6, broad: 0.75 },
  Fraxinus: { habit: 'tree', bark: '#8f8b7f', trunk: 0.26, leaf: 1.1, broad: 0.3, airy: 0.4 },
  Aesculus: { habit: 'tree', bark: BARK.brown, trunk: 0.18, leaf: 1.7, broad: 0.5, fruitR: 0.11, flower: 'spike' },
  Sorbus: { habit: 'tree', bark: BARK.smooth, leaf: 1, broad: 0.32, airy: 0.4, fruit: 'cluster', fruitR: 0.055, fruits: 24, flower: 'truss' },
  Alnus: { habit: 'tree', crown: 'pyramid', bark: BARK.dark, trunk: 0.16, broad: 0.85, airy: 0.15 },
  Acer: maple(),
  Populus: { habit: 'tree', bark: '#a9a593', trunk: 0.12, broad: 0.95, leaf: 0.8 },
  Tectona: { habit: 'tree', bark: BARK.tan, trunk: 0.42, leaf: 1.9, broad: 0.65, airy: 0.25 },
  Maclura: { habit: 'tree', bark: BARK.orange, trunk: 0.2, fruitR: 0.13 },
  Robinia: { habit: 'tree', bark: BARK.dark, trunk: 0.34, leaf: 0.75, broad: 0.42, airy: 0.6, flower: 'truss' },
  Gleditsia: { habit: 'tree', bark: BARK.dark, trunk: 0.3, leaf: 0.6, broad: 0.35, airy: 0.75, fruit: 'long', fruitR: 0.05 },
  Prosopis: { habit: 'tree', bark: BARK.dark, trunk: 0.18, stems: 3, leaf: 0.6, broad: 0.25, airy: 0.75, fruit: 'long', fruitR: 0.03 },
  Gliricidia: { habit: 'tree', bark: BARK.grey, airy: 0.45, showy: true, flower: 'blossom' },
  Magnolia: { habit: 'tree', bark: BARK.smooth, trunk: 0.14, stems: 3, leaf: 1.4, broad: 0.55, airy: 0.3, showy: true, flower: 'cup', flowerR: 0.17 },
  // ---- conifers
  Picea: conifer(), Abies: conifer({ bark: BARK.grey, lean: -0.2 }), Pseudotsuga: conifer({ airy: 0.3 }),
  Larix: conifer({ airy: 0.6, trunk: 0.12 }), Taxodium: conifer({ airy: 0.5, trunk: 0.14, bark: BARK.red }),
  Pinus: pine(),
  Juniperus: { habit: 'cypress', bark: BARK.red }, Thuja: { habit: 'cypress', bark: BARK.red }, Cupressus: { habit: 'cypress', bark: BARK.brown },
  Taxus: { habit: 'tree', bark: BARK.red, trunk: 0.07, stems: 2, leaf: 0.8, broad: 0.2, fruitR: 0.04, fruits: 40 },
  // ---- bamboo
  Bambusa: { habit: 'bamboo', bark: '#7f9a45' }, Phyllostachys: { habit: 'bamboo', bark: '#9aa044' },
  // ---- shrubs
  Vaccinium: berry({ leaf: 0.85, fruitR: 0.026 }),
  Rubus: { habit: 'cane', bark: '#8a5a48', broad: 0.7, fruitR: 0.03, fruits: 26 },
  Ribes: berry({ leaf: 1.1, broad: 0.95 }),
  Sambucus: berry({ stems: 6, leaf: 1.2, broad: 0.4, airy: 0.25, flower: 'umbel', flowerR: 0.16, fruitR: 0.045 }),
  Lonicera: berry({ fruit: 'long', broad: 0.45 }), Amelanchier: berry({ stems: 6, airy: 0.3, fruitR: 0.035 }), Aronia: berry({ broad: 0.65 }),
  Lycium: { habit: 'cane', bark: BARK.tan, broad: 0.22, leaf: 0.7, fruit: 'long', fruitR: 0.02, fruits: 40 },
  Elaeagnus: { habit: 'bush', bark: BARK.brown, broad: 0.4, fruit: 'long', fruitR: 0.03, fruits: 34 },
  Hippophae: { habit: 'bush', bark: BARK.brown, broad: 0.13, airy: 0.35, fruitR: 0.03, fruits: 70 },
  Caragana: { habit: 'bush', broad: 0.35, leaf: 0.7, airy: 0.4, flower: 'truss' },
  Cajanus: { habit: 'bush', broad: 0.32, airy: 0.35, flower: 'truss' },
  Tithonia: { habit: 'bush', leaf: 1.6, broad: 0.7, airy: 0.2, flower: 'daisy', eye: '#d08a10', flowers: 18, flowerR: 0.1 },
  Cytisus: { habit: 'cane', bark: '#5a7a3a', blades: 22, broad: 0.25, leaf: 0.55, lean: 0.25, flower: 'blossom' },
  Salix: { habit: 'cane', bark: '#8d8250', blades: 20, broad: 0.13, leaf: 1, lean: 0.2 },
  Manihot: { habit: 'bush', stems: 4, bark: BARK.tan, trunk: 0.35, leaf: 1.6, broad: 0.35, airy: 0.5 },
  Cnidoscolus: { habit: 'bush', stems: 5, leaf: 1.7, broad: 0.9, airy: 0.2 },
  Sauropus: { habit: 'cane', bark: '#5a7a3a', broad: 0.5, lean: 0.25 },
  Opuntia: { habit: 'cactus', fruit: 'long', fruitR: 0.045, fruits: 26 },
  Rosa: { habit: 'cane', bark: '#5a5a35', blades: 12, broad: 0.65, flower: 'cup', flowers: 16, flowerR: 0.07, fruitR: 0.035, fruits: 34 },
  Crataegus: { habit: 'bush', stems: 3, trunk: 0.12, leaf: 0.8, broad: 0.85, fruit: 'cluster', fruitR: 0.035, fruits: 26, flower: 'truss' },
  Cornus: berry({ stems: 8, bark: '#8a3a30', broad: 0.6 }),
  Viburnum: berry({ broad: 0.9, flower: 'umbel', flowerR: 0.12, fruitR: 0.045 }),
  Euonymus: berry({ broad: 0.5, fruitR: 0.03 }), Ligustrum: berry({ leaf: 0.7, broad: 0.45, fruitR: 0.025 }),
  Ilex: { habit: 'cypress', bark: BARK.smooth, broad: 0.7, fruitR: 0.045, fruits: 50 },
  Syringa: { habit: 'bush', stems: 7, broad: 0.8, leaf: 1.1, flower: 'spike', flowers: 26, flowerR: 0.09 },
  Forsythia: { habit: 'cane', bark: '#9a7a4a', blades: 18, broad: 0.35, showy: true, flower: 'blossom' },
  Buxus: { habit: 'bush', leaf: 0.45, broad: 0.7, trunk: 0.02 },
  Hydrangea: { habit: 'bush', leaf: 1.6, broad: 0.75, flower: 'globe', flowers: 14, flowerR: 0.13 },
  Myrtus: { habit: 'bush', leaf: 0.6 },
  // ---- climbers
  Vitis: { habit: 'trellis', bark: BARK.brown, broad: 0.95, fruit: 'cluster', fruitR: 0.045, fruits: 20 },
  Actinidia: { habit: 'trellis', bark: BARK.brown, broad: 0.9, leaf: 1.2, fruit: 'long', fruitR: 0.05, fruits: 22 },
  Passiflora: { habit: 'trellis', bark: '#5a7a3a', broad: 0.85, flower: 'daisy', eye: '#5a3a7a', flowerR: 0.07, fruitR: 0.06, fruits: 18 },
  Hedera: { habit: 'trellis', bark: BARK.brown, broad: 0.95, leaf: 0.8, fruit: 'cluster', fruitR: 0.03 },
  Sechium: { habit: 'trellis', bark: '#6a8a3a', broad: 0.95, leaf: 1.2, fruit: 'long', fruitR: 0.07 },
  Humulus: { habit: 'pole', broad: 0.9, fruit: 'cluster', fruitR: 0.045, fruits: 26 },
  Selenicereus: { habit: 'cactus', fruit: 'long', fruitR: 0.07, fruits: 7 },
  Luffa: { habit: 'pole', broad: 0.95, flower: 'cup', flowers: 8, flowerR: 0.05, fruit: 'long', fruitR: 0.045 },
  Basella: { habit: 'pole', broad: 0.85 }, Pisum: { habit: 'pole', broad: 0.7, leaf: 0.8, fruit: 'long', fruitR: 0.012, fruits: 16 },
  // ---- grasses and grains
  Zea: { habit: 'corn' }, Sorghum: { habit: 'corn', heart: '#8a4a2a' },
  Triticum: cereal(), Hordeum: cereal({ lean: 0.28 }), Secale: cereal(), Avena: cereal({ ears: 'panicle' }), Panicum: cereal({ ears: 'panicle', lean: 0.35 }),
  Chrysopogon: { habit: 'grass', blades: 46, lean: 0.35 }, Cymbopogon: { habit: 'grass', blades: 42, lean: 0.5 }, Miscanthus: { habit: 'grass', blades: 46, lean: 0.35, ears: 'panicle' },
  Dactylis: { habit: 'grass', blades: 34, lean: 0.45, ears: 'panicle' }, Cynodon: { habit: 'grass', blades: 60, lean: 0.7 },
  // ---- vegetables
  Solanum: { habit: 'bushy', broad: 0.6, stake: true, fruitR: 0.045, fruits: 16 },
  Capsicum: { habit: 'bushy', broad: 0.45, fruit: 'long', fruitR: 0.024, fruits: 11 },
  Physalis: { habit: 'bushy', broad: 0.6, fruitR: 0.035 },
  Cucumis: { habit: 'mat', leaf: 1.5, broad: 1, fruitR: 0.09, fruits: 5, fruitAt: 'ground' },
  Cucurbita: { habit: 'mat', leaf: 2.1, broad: 1.05, flower: 'cup', flowers: 5, flowerR: 0.08, fruitR: 0.19, fruits: 4, fruitAt: 'ground' },
  Citrullus: { habit: 'mat', leaf: 1.4, broad: 0.8, fruitR: 0.17, fruits: 4, fruitAt: 'ground' },
  Phaseolus: legume(), Vigna: legume(), Vicia: legume({ habit: 'stalk', broad: 0.5 }), Arachis: legume({ broad: 0.6, flower: 'blossom' }),
  Crotalaria: { habit: 'stalk', broad: 0.25, blades: 22, flower: 'spike', flowerR: 0.03 },
  Abelmoschus: { habit: 'stalk', broad: 0.95, leaf: 1.4, flower: 'cup', flowerR: 0.05 },
  Hibiscus: { habit: 'bushy', broad: 0.8, bark: '#8a2a35', fruitR: 0.03, fruits: 24 },
  Ipomoea: { habit: 'mat', broad: 0.95, leaf: 1.2 },
  Lactuca: { habit: 'rosette', blade: 'ovate', blades: 18, lean: 0.55, broad: 0.75 },
  Spinacia: { habit: 'rosette', blade: 'stalked', blades: 12, lean: 0.55, broad: 0.5 },
  Eruca: { habit: 'rosette', blade: 'stalked', blades: 12, lean: 0.5, broad: 0.3 },
  Brassica: { habit: 'rosette', blade: 'stalked', blades: 13, lean: 0.45, broad: 0.5 },
  Daucus: roots({ blade: 'feather', blades: 9, lean: 0.35 }), Pastinaca: roots({ blade: 'feather' }), Apium: roots({ blade: 'feather', blades: 11, lean: 0.2, bark: '#a8c878' }),
  Beta: roots({ bark: '#a02048', broad: 0.36 }), Raphanus: roots({ broad: 0.34 }), Armoracia: roots({ blades: 11, broad: 0.28, lean: 0.25 }), Rumex: roots({ blades: 14, broad: 0.36 }),
  Allium: allium(),
  Amaranthus: { habit: 'stalk', bark: '#8a2a4a', heart: '#a02050', broad: 0.5 }, Chenopodium: { habit: 'stalk', heart: '#c08a4a', broad: 0.5 },
  Asparagus: { habit: 'rosette', blade: 'feather', blades: 9, lean: 0.22 },
  Rheum: { habit: 'bigleaf', bark: '#b03a4a', blades: 9, broad: 0.8 },
  Cynara: { habit: 'rosette', blade: 'feather', blades: 14, lean: 0.5, flower: 'globe', flowers: 4, flowerR: 0.08 },
  Colocasia: { habit: 'bigleaf', bark: '#6a8a4a', blades: 7, broad: 0.75 },
  Zingiber: { habit: 'stalk', stems: 7, broad: 0.18, blades: 9 }, Curcuma: { habit: 'bigleaf', blades: 8, broad: 0.32, lean: 0.2 },
  Ananas: { habit: 'rosette', blade: 'thick', blades: 24, lean: 0.55, heart: '#d8a040' },
  Fragaria: { habit: 'mat', leaf: 1.2, broad: 0.85, flower: 'daisy', eye: '#e8c040', flowers: 8, flowerR: 0.02, fruitR: 0.013, fruits: 14 },
  Pleurotus: { habit: 'mushroom' },
  // ---- herbs
  Ocimum: { habit: 'bushy', broad: 0.65, leaf: 1.1 }, Coriandrum: roots({ blade: 'feather', blades: 10 }), Anethum: { habit: 'rosette', blade: 'feather', blades: 7, lean: 0.15, flower: 'umbel', flowers: 4, flowerR: 0.07 },
  Foeniculum: { habit: 'rosette', blade: 'feather', blades: 9, lean: 0.15, flower: 'umbel', flowers: 5, flowerR: 0.08 },
  Petroselinum: roots({ blade: 'feather', blades: 14, lean: 0.55 }),
  Matricaria: daisy({ eye: '#e8b820', flowers: 16, flowerR: 0.022, leaf: 0.7, broad: 0.15 }),
  Salvia: spikes(), Lavandula: spikes({ flowers: 30, broad: 0.14, flowerR: 0.018 }), Mentha: spikes({ broad: 0.55, flowers: 8 }), Melissa: { habit: 'bushy', broad: 0.8 },
  Thymus: { habit: 'mat', leaf: 0.6, broad: 0.4, flower: 'blossom' }, Origanum: { habit: 'bushy', broad: 0.7, leaf: 0.8, flower: 'umbel', flowers: 9, flowerR: 0.035 },
  Artemisia: { habit: 'bushy', broad: 0.15 },
  Aloe: { habit: 'rosette', blade: 'thick', blades: 18, lean: 0.45 }, Agave: { habit: 'rosette', blade: 'thick', blades: 24, lean: 0.5 },
  // ---- flowers and support plants
  Calendula: daisy({ flowerR: 0.04, eye: '#b8650a' }), Tagetes: { habit: 'bushy', broad: 0.3, flower: 'globe', flowers: 9, flowerR: 0.028 },
  Tropaeolum: { habit: 'mat', leaf: 1.1, broad: 1.1, flower: 'cup', flowers: 12, flowerR: 0.03 },
  Borago: { habit: 'bushy', broad: 0.55, flower: 'daisy', eye: '#2a2a3a', flowers: 18, flowerR: 0.024 },
  Helianthus: { habit: 'stalk', leaf: 1.5, broad: 0.8, flower: 'daisy', eye: '#4a2f1a', flowers: 1, flowerR: 0.16 },
  Phacelia: { habit: 'bushy', broad: 0.3, flower: 'globe', flowers: 12, flowerR: 0.025 },
  Echinacea: daisy({ eye: '#9a4a1a', flowers: 8, flowerR: 0.055 }), Rudbeckia: daisy({ eye: '#3a2418', flowers: 10 }),
  Achillea: { habit: 'rosette', blade: 'feather', blades: 13, lean: 0.55, flower: 'umbel', flowers: 8, flowerR: 0.055 },
  Monarda: { habit: 'bushy', broad: 0.4, flower: 'globe', flowers: 9, flowerR: 0.035 },
  Symphytum: { habit: 'rosette', blade: 'ovate', blades: 18, lean: 0.5, broad: 0.3, flower: 'truss', flowers: 9 },
  Fagopyrum: { habit: 'bushy', broad: 0.85, flower: 'umbel', flowers: 10, flowerR: 0.03 },
  Trifolium: { habit: 'mat', leaf: 0.9, broad: 0.95, flower: 'globe', flowers: 16, flowerR: 0.018 },
  Medicago: { habit: 'bushy', leaf: 0.7, broad: 0.45, flower: 'globe', flowers: 14, flowerR: 0.018 },
  Cichorium: { habit: 'stalk', stems: 3, broad: 0.25, flower: 'daisy', eye: '#5a7ad0', flowers: 6, flowerR: 0.035 },
  Lupinus: { habit: 'bushy', broad: 0.25, flower: 'spike', flowers: 7, flowerR: 0.04 },
  Paeonia: { habit: 'bushy', broad: 0.4, leaf: 1.2, flower: 'cup', flowers: 8, flowerR: 0.085 },
  Iris: strap({ blades: 12, lean: 0.12, broad: 0.12 }), Hemerocallis: strap({ blades: 22, lean: 0.6 }), Narcissus: strap({ blades: 9, lean: 0.15, flowers: 3, flowerR: 0.04 }), Tulipa: strap({ blades: 5, broad: 0.2, flowers: 1, flowerR: 0.04 }),
};

const BY_ID: Record<string, Part> = {
  // trees and shrubs that part from their genus
  peach: { fruitR: 0.08, broad: 0.24 }, almond: { broad: 0.24, fruit: 'long', fruitR: 0.045 }, plum: { fruitR: 0.055 },
  cherry: { fruitR: 0.045, fruit: 'cluster', fruits: 24, bark: '#6a3a30' }, sourcherry: { fruitR: 0.04, fruit: 'cluster' },
  nanking: { habit: 'bush', fruitR: 0.03, fruits: 40 }, blackthorn: { habit: 'bush', leaf: 0.7, bark: '#2f2a28', fruitR: 0.03, fruits: 40 },
  cherrylaurel: { habit: 'bush', showy: false, leaf: 1.3, broad: 0.4, flower: 'spike', fruit: 'cluster', fruitR: 0.03 },
  asianpear: { fruitR: 0.095 }, lime: { fruitR: 0.06 }, mandarin: { fruitR: 0.07 }, grapefruit: { fruitR: 0.12 }, kumquat: { habit: 'bush', fruit: 'long', fruitR: 0.03, fruits: 30 },
  jackfruit: { fruitAt: 'trunk', fruitR: 0.24, fruits: 9 }, breadfruit: { leaf: 1.9, fruit: 'ball', fruitR: 0.17, fruits: 18 },
  scotspine: { bark: BARK.orange, trunk: 0.42 }, blackpine: { bark: BARK.grey, trunk: 0.28 },
  liveoak: { trunk: 0.12, leaf: 0.75, broad: 0.4 }, japanesemaple: { trunk: 0.14, stems: 2, leaf: 0.95, broad: 0.7, airy: 0.4 },
  sugarmaple: { trunk: 0.18 }, fieldmaple: { trunk: 0.12, leaf: 0.8 },
  hickory: { bark: '#8f887c' }, cranberry: { habit: 'mat', leaf: 0.5, broad: 0.45, fruitR: 0.014, fruits: 26 },
  raspberry: { blades: 7, lean: 0.25 }, blackberry: { blades: 9, lean: 0.6, fruitR: 0.032 }, tagasaste: { blades: 26, lean: 0.4, leaf: 0.8 },
  // vegetables that share a genus but nothing else
  eggplant: { stake: false, fruit: 'long', fruitR: 0.045, fruits: 7 }, potato: { stake: false },
  zucchini: { habit: 'bigleaf', blades: 11, broad: 0.95, leaf: 1, flowers: 4, fruit: 'long', fruitR: 0.04, fruits: 4, fruitAt: 'ground' },
  cucumber: { habit: 'pole', leaf: 1.2, broad: 0.95, fruit: 'long', fruitR: 0.024, fruits: 11, fruitAt: undefined },
  melon: { fruitR: 0.1 }, polebean: { habit: 'pole', leaf: 1 }, yardlong: { habit: 'pole', leaf: 1, fruitR: 0.012 }, fieldpea: { habit: 'bushy', broad: 0.6 },
  hairyvetch: { habit: 'mat', broad: 0.25, leaf: 0.8, flower: 'spike', flowers: 12, flowerR: 0.015 }, perennialpeanut: { habit: 'mat', flower: 'blossom' },
  cabbage: { habit: 'head', blades: 11, heart: 'leaf', broad: 0.85, lean: 0.65 }, cauliflower: { habit: 'head', blades: 12, heart: '#f1ead2', broad: 0.42, lean: 0.35 },
  broccoli: { habit: 'head', blades: 10, heart: '#3f6f4a', broad: 0.42, lean: 0.45 }, kohlrabi: { habit: 'head', blades: 9, heart: '#b4cf95', broad: 0.38, lean: 0.25 },
  kale: { blades: 16, lean: 0.4, broad: 0.4 }, bokchoy: { bark: '#eef2e0', blades: 11, lean: 0.25, broad: 0.5 }, chard: { blades: 11, lean: 0.25, broad: 0.42, bark: '#c83050' }, turnip: { broad: 0.3 },
  onion: { blades: 8 }, leek: { blade: 'strap', blades: 10, lean: 0.35, broad: 0.1, bark: '#eef2e0' }, garlic: { blade: 'strap', blades: 8, lean: 0.35, broad: 0.06 },
  chives: { blades: 36, lean: 0.3, flowers: 9, flowerR: 0.02 }, walkingonion: { blades: 8 }, scallion: { blades: 7 },
  sudangrass: { habit: 'grass', blades: 20, lean: 0.25, ears: 'panicle' },
  rosemary: { habit: 'bush', stems: 7, broad: 0.1, leaf: 0.8, flower: 'blossom' }, sage: { broad: 0.45, leaf: 1.1 },
  sunchoke: { stems: 4, flowers: 4, flowerR: 0.06 }, redclover: { habit: 'bushy', broad: 0.8, flowerR: 0.025 }, crimsonclover: { habit: 'bushy', broad: 0.9, flower: 'spike', flowers: 8, flowerR: 0.022 },
  gardenrose: { blades: 9, lean: 0.35, flowerR: 0.06, flowers: 12 },
  microgreens: { habit: 'rosette', blade: 'stalked', blades: 40, lean: 0.35, broad: 0.4 }, sprouts: { habit: 'rosette', blade: 'stalked', blades: 40, lean: 0.4, broad: 0.35 },
};

/** The kind of leaf, by genus. The rest are plain oval leaves, or narrow ones when `broad` is small. */
const SPRAY: Partial<Record<LeafPicture, string>> = {
  lobed: 'Quercus Crataegus Artemisia Tithonia Papaver',
  palmate: 'Acer Vitis Ribes Ficus Humulus Cucumis Cucurbita Citrullus Abelmoschus Hedera Viburnum Passiflora Luffa Sechium Hibiscus Manihot Cnidoscolus Platanus Paeonia Geranium',
  pinnate: 'Juglans Carya Fraxinus Sorbus Robinia Gleditsia Prosopis Moringa Sambucus Rosa Caragana Pistacia Solanum Ceratonia Gliricidia Wisteria Vicia Arachis Averrhoa Litchi Cicer Indigofera Aesculus Physalis',
  heart: 'Tilia Corylus Betula Alnus Morus Phaseolus Vigna Syringa Cydonia Actinidia Populus Cercis Ipomoea Fagopyrum Basella Tropaeolum Trifolium Fragaria Rubus Melissa Hydrangea',
  fine: 'Lavandula Matricaria Phacelia Tagetes Medicago Cytisus Lupinus Asparagus Erica Hippophae',
  needles: 'Pinus', bough: 'Picea Abies Pseudotsuga Larix Taxodium Taxus Tsuga', scales: 'Juniperus Thuja Cupressus Chamaecyparis',
};
const SPRAY_OF: Record<string, LeafPicture> = {};
for (const [name, genera] of Object.entries(SPRAY)) for (const g of genera.split(' ')) SPRAY_OF[g] = name as LeafPicture;
/** Habits whose leaves are not sprays. */
const HABIT_PICTURE: Partial<Record<Habit, LeafPicture>> = { palm: 'frond', banana: 'banana', papaya: 'hand', bamboo: 'bamboo', cactus: 'pad', grass: 'tuft', corn: 'blade', head: 'vein', stalk: 'vein', bigleaf: 'vein', mushroom: 'pad' };
const RIND: Record<string, BarkPicture> = { Betula: 'birch', Pinus: 'plated', Platanus: 'plated', Fagus: 'smooth', Carpinus: 'smooth', Ficus: 'smooth', Citrus: 'smooth', Magnolia: 'smooth', Prunus: 'smooth', Corylus: 'smooth', Sorbus: 'smooth', Populus: 'smooth', Ilex: 'smooth', Persea: 'smooth', Artocarpus: 'smooth', Moringa: 'smooth', Psidium: 'smooth' };

const TREES: Habit[] = ['tree', 'conifer', 'cypress', 'bamboo'];
const HERBS: Habit[] = ['grass', 'corn', 'rosette', 'head', 'bushy', 'stalk', 'bigleaf', 'mushroom', 'mat', 'pole'];
/** The habits that can stand for a form: anything else and the form's own habit is drawn. */
const FITS: Record<Form, Habit[]> = {
  round: ['bush', ...TREES], conical: ['bush', ...TREES], columnar: ['bush', ...TREES], spreading: ['bush', ...TREES], vase: ['bush', ...TREES], weeping: ['bush', ...TREES],
  palm: ['palm', 'banana', 'papaya'],
  shrub: ['bush', 'cane', 'cactus', 'cypress', 'bamboo'],
  clump: HERBS, mat: ['mat', 'grass'], vine: ['trellis', 'pole', 'cactus'],
};

/** The plain look for a form, when the genus says nothing. */
function plain(sp: Species): Habit {
  const woody = sp.layer === 'canopy' || sp.layer === 'subcanopy' || sp.layer === 'shrub';
  switch (sp.form) {
    case 'palm': return 'palm';
    case 'vine': return 'trellis';
    case 'mat': return 'mat';
    case 'shrub': return woody ? 'bush' : 'bushy';
    case 'clump': return sp.category === 'grain' ? 'grass' : woody && sp.heightM > 1.5 ? 'bush' : 'bushy';
    case 'conical': if (!sp.deciduous && woody) return 'conifer'; // falls through
    default: return !woody ? 'bushy' : sp.layer === 'shrub' ? 'bush' : 'tree';
  }
}

const CROWN: Partial<Record<Form, Crown>> = { columnar: 'columnar', spreading: 'spreading', vase: 'vase', weeping: 'weeping', conical: 'pyramid' };

export function lookOf(sp: Species): Look {
  const genus = (sp.latin || '').trim().split(/[\s,]+/)[0];
  const found: Part = { ...BY_GENUS[genus], ...BY_ID[sp.id] };
  const woody = sp.layer === 'canopy' || sp.layer === 'subcanopy' || sp.layer === 'shrub';
  let habit = found.habit;
  if (!habit || !FITS[sp.form]?.includes(habit) || (!woody && (TREES.includes(habit) || habit === 'bush'))) habit = plain(sp);
  // a genus's usual crown gives way to a form the plant sets itself
  const crown = found.crown === 'pine' ? 'pine' : CROWN[sp.form] ?? found.crown ?? 'round';
  let spray = HABIT_PICTURE[habit] ?? SPRAY_OF[genus] ?? ((found.broad ?? 0.6) < 0.18 ? 'fine' : (found.broad ?? 0.6) < 0.36 ? 'narrow' : 'ovate');
  if (habit === 'rosette') spray = found.blade === 'feather' ? 'feather' : ['Lactuca', 'Brassica', 'Beta'].includes(genus) && sp.id !== 'bokchoy' ? 'ruffle' : ['strap', 'tube', 'thick'].includes(found.blade ?? '') ? 'blade' : 'vein';
  if (habit === 'conifer' && spray !== 'bough') spray = 'bough';
  const rind = habit === 'palm' || habit === 'papaya' ? 'ringed' : habit === 'bamboo' ? 'cane' : habit === 'banana' ? 'smooth' : RIND[genus] ?? (habit === 'bush' ? 'smooth' : 'furrowed');
  return { ...found, habit, crown, spray, rind };
}
