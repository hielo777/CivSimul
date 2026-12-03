/** Tech tags: the knowledge graph */
import { BIOMES } from './world.js';

/**
 * @typedef {Object} TechDef
 * @property {string}   name
 * @property {string[]} prereqs       tags that must already be known
 * @property {(cells:Cell[]) => boolean} [env]  environmental gate, checked against the society's territory
 * @property {number}   minPop        population needed to KEEP the knowledge alive
 * @property {number}   discovery     base annual chance to invent, once eligible
 * @property {Object<string, (c:Cell)=>number>} [yield]  people supported per cell, added to a food source
 * @property {Object<string, (c:Cell)=>number>} [mult]   multiplier on a food source
 * @property {Object<string, number>} [side]  side effects (disease, hierarchy…), used by later systems
 * @property {string}   about         what the skill does, in a sentence (shown in the viewer)
 * @property {boolean}  [tradable]    its resource gate (env) can be met through trade partners' land
 */

/** @type {Object<string, TechDef>} */
export const TECH = {
  foraging: {
    name: 'Foraging', prereqs: [], minPop: 0, discovery: 0,
    about: 'Hunting and gathering: food from wild plants and game.',
    yield: { forage: c => (BIOMES[c.biome].forage + c.resources.game) * 25 },
  },
  fishing: {
    name: 'Fishing', prereqs: ['foraging'], minPop: 15, discovery: 0.03,
    about: 'Food from coasts and rivers.',
    env: cells => cells.some(c => c.coastal || c.river),
    yield: { fish: c => c.resources.fish * 40 },
  },
  boats: {
    name: 'Boats', prereqs: ['fishing'], minPop: 40, discovery: 0.01,
    about: 'More fish (×1.5), and short hops across water: 2 ocean cells.',
    env: cells => cells.some(c => c.coastal || c.river),
    mult: { fish: () => 1.5 },
  },
  sailing: {
    name: 'Sailing', prereqs: ['boats'], minPop: 300, discovery: 0.004,
    about: 'Open-sea voyages (7 ocean cells): colonies overseas and trade by sea.',
    env: cells => cells.some(c => c.coastal),
  },
  pottery: {
    name: 'Pottery', prereqs: ['foraging'], minPop: 60, discovery: 0.01,
    about: 'Storage: settled peoples fill granaries in good years and draw on them in bad ones; goods to trade (needed for the trade food bonus).',
  },
  agriculture: {
    name: 'Agriculture', prereqs: ['foraging'], minPop: 80, discovery: 0.006,
    about: 'Farming on fertile, watered land; lets nomads settle.',
    env: cells => cells.some(c => c.soil.base > 0.4 && c.freshWater > 0.4),
    yield: { farm: c => c.soil.current * BIOMES[c.biome].farmable * Math.min(1, c.freshWater * 1.5) * 300 },
    side: { disease: 0.1, hierarchy: 0.1 },
  },
  animalHusbandry: {
    name: 'Animal husbandry', prereqs: ['foraging'], minPop: 60, discovery: 0.006,
    about: 'Herds on pasture land; mounts add 10 % military strength.',
    env: cells => cells.some(c => BIOMES[c.biome].pasture > 0.5),
    yield: { herd: c => BIOMES[c.biome].pasture * 60 },
    side: { disease: 0.15 },
  },
  irrigation: {
    name: 'Irrigation', prereqs: ['agriculture', 'pottery'], minPop: 400, discovery: 0.004,
    about: 'River farmland yields ×1.8.',
    env: cells => cells.some(c => c.river),
    mult: { farm: c => (c.river ? 1.8 : 1) },
  },
  copperWorking: {
    name: 'Copper working', prereqs: ['pottery'], minPop: 300, discovery: 0.004,
    about: 'Metal tools (farm yields ×1.1) and weapons (+20 % strength). Copper can come through trade.',
    env: cells => cells.some(c => c.resources.copper > 0.2), tradable: true,
    mult: { farm: () => 1.1 },
  },
  bronzeWorking: {
    name: 'Bronze working', prereqs: ['copperWorking'], minPop: 800, discovery: 0.003,
    about: 'Bronze weapons (+40 % strength). Needs copper and rare tin, in own or trade partners\' land.',
    env: cells => cells.some(c => c.resources.copper > 0.2) && cells.some(c => c.resources.tin > 0.2), tradable: true,
  },
  ironWorking: {
    name: 'Iron working', prereqs: ['bronzeWorking'], minPop: 1500, discovery: 0.002,
    about: 'Iron ploughs (farm yields ×1.15) and weapons (+30 % strength on top of bronze). Needs iron.',
    env: cells => cells.some(c => c.resources.iron > 0.3), tradable: true,
    mult: { farm: () => 1.15 },
  },
  writing: {
    name: 'Writing', prereqs: ['pottery', 'agriculture'], minPop: 2000, discovery: 0.002,
    about: 'Records and administration: large states hold together better, granaries hold 60 % more, skills are forgotten half as fast, discoveries come 25 % faster.',
    side: { chronicles: 1 },
  },
};

/**
 * What a society knows. Stored per society as  knowledge[tagId] = KnowledgeEntry
 * @typedef {Object} KnowledgeEntry
 * @property {number}  acquired    year acquired
 * @property {'innate'|'invented'|'learned'|'inherited'} source
 * @property {number|null} fromId  society it was learned or inherited from
 * @property {number}  retention   0–1; falls while population < minPop, and the tag is lost at 0
 * @property {boolean} suppressed  culturally banned: known, but its effects are not used
 */
