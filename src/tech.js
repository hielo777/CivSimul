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
 */

/** @type {Object<string, TechDef>} */
export const TECH = {
  foraging: {
    name: 'Foraging', prereqs: [], minPop: 0, discovery: 0,
    yield: { forage: c => (BIOMES[c.biome].forage + c.resources.game) * 25 },
  },
  fishing: {
    name: 'Fishing', prereqs: ['foraging'], minPop: 15, discovery: 0.03,
    env: cells => cells.some(c => c.coastal || c.river),
    yield: { fish: c => c.resources.fish * 40 },
  },
  boats: {
    name: 'Boats', prereqs: ['fishing'], minPop: 40, discovery: 0.01,
    env: cells => cells.some(c => c.coastal || c.river),
    mult: { fish: () => 1.5 },
  },
  sailing: {
    name: 'Sailing', prereqs: ['boats'], minPop: 300, discovery: 0.004,
    env: cells => cells.some(c => c.coastal),
  },
  pottery: {
    name: 'Pottery', prereqs: ['foraging'], minPop: 60, discovery: 0.01,
  },
  agriculture: {
    name: 'Agriculture', prereqs: ['foraging'], minPop: 80, discovery: 0.006,
    env: cells => cells.some(c => c.soil.base > 0.4 && c.freshWater > 0.4),
    yield: { farm: c => c.soil.current * BIOMES[c.biome].farmable * Math.min(1, c.freshWater * 1.5) * 300 },
    side: { disease: 0.1, hierarchy: 0.1 },
  },
  animalHusbandry: {
    name: 'Animal husbandry', prereqs: ['foraging'], minPop: 60, discovery: 0.006,
    env: cells => cells.some(c => BIOMES[c.biome].pasture > 0.5),
    yield: { herd: c => BIOMES[c.biome].pasture * 60 },
    side: { disease: 0.15 },
  },
  irrigation: {
    name: 'Irrigation', prereqs: ['agriculture', 'pottery'], minPop: 400, discovery: 0.004,
    env: cells => cells.some(c => c.river),
    mult: { farm: c => (c.river ? 1.8 : 1) },
  },
  copperWorking: {
    name: 'Copper working', prereqs: ['pottery'], minPop: 300, discovery: 0.004,
    env: cells => cells.some(c => c.resources.copper > 0.2),
  },
  bronzeWorking: {
    name: 'Bronze working', prereqs: ['copperWorking'], minPop: 800, discovery: 0.003,
    // Needs tin as well. Later, tin reached through trade could also count.
    env: cells => cells.some(c => c.resources.copper > 0.2) && cells.some(c => c.resources.tin > 0.2),
  },
  writing: {
    name: 'Writing', prereqs: ['pottery', 'agriculture'], minPop: 2000, discovery: 0.002,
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
