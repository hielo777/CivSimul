/** Societies: creation, names, carrying capacity, land use, demography, discovery eligibility */
import { byId } from './util.js';
import { newOrder, orderOf } from './orderTypes.js';
import { AGE_BANDS, AGE_BAND_YEARS, BASE_MORTALITY, FERTILE_BANDS } from './config.js';
import { BIOMES, neighbors } from './world.js';
import { TECH } from './tech.js';
import { seaRange } from './travel.js';

/**
 * Can this society discover (or learn) a skill now? Pass `sim` so that resource-based skills
 * (tradable) can use trade partners' land — e.g. tin bought from a neighbour.
 */
export function canDiscover(society, world, tagId, sim = null) {
  const t = TECH[tagId];
  if (society.knowledge[tagId]) return false;
  if (!t.prereqs.every(p => society.knowledge[p] && !society.knowledge[p].suppressed)) return false;
  if (t.env) {
    let cells = territoryCells(society, world);
    if (t.tradable && sim && society.stats.tradeAccess?.length) {
      for (const id of society.stats.tradeAccess) {
        const partner = byId(sim, id);
        if (partner && !partner.extinct) cells = cells.concat(territoryCells(partner, world));
      }
    }
    if (!t.env(cells)) return false;
  }
  return totalPopulation(society) >= t.minPop;
}


/**
 * @typedef {Object} Society
 * @property {number} id
 * @property {string} name
 * @property {number|null} parentId     set when created by a split
 * @property {number} foundedYear
 * @property {{syllables:string[]}} language   drifts a little at every split; source of names
 * @property {boolean} extinct          true once the society has ended, for any reason
 * @property {number|null} endedYear
 * @property {'died_out'|'conquered'|'disaster'|'epidemic'|'dissolved'|'united'|null} fate
 * @property {number[]} successorIds     societies that absorbed its people
 * @property {'nomadic'|'settled'} lifestyle
 * @property {number[]} territory       cell ids
 * @property {number} capital           cell id (for nomads, the current camp)
 * @property {{female:number[], male:number[]}} cohorts   people per 5-year age band
 * @property {Object<string, number>} traits   0–1 weights that drift with experience
 * @property {number} happiness         0–1
 * @property {Object<string, KnowledgeEntry>} knowledge
 * @property {{capacity:number, pressure:number, yearsUnderPressure:number}} stats  recomputed each tick
 */

/* --- Language: a small syllable set per society. Splinters inherit it with mutations,
 *     so related societies have similar-sounding names that drift apart over generations. */
export const SYLLABLES = ['ka', 'ri', 'to', 'na', 'me', 'lu', 'sa', 've', 'do', 'ar', 'in', 'ul', 'ek', 'ma',
                   'ti', 'go', 'ra', 'sho', 'ne', 'ol', 'ba', 'ze', 'fi', 'yo', 'th', 'ash', 'or', 'qu'];

export function createLanguage(rng) {
  const pool = [...SYLLABLES];
  const out = [];
  while (out.length < 7) out.push(pool.splice(Math.floor(rng() * pool.length), 1)[0]);
  return { syllables: out };
}

export function deriveLanguage(parent, rng) {
  const syllables = [...parent.syllables];
  const changes = 1 + Math.floor(rng() * 2);
  for (let i = 0; i < changes; i++) {
    syllables[Math.floor(rng() * syllables.length)] = SYLLABLES[Math.floor(rng() * SYLLABLES.length)];
  }
  return { syllables };
}

export function makeName(lang, rng) {
  const n = 2 + Math.floor(rng() * 2);
  let w = '';
  for (let i = 0; i < n; i++) w += lang.syllables[Math.floor(rng() * lang.syllables.length)];
  return w[0].toUpperCase() + w.slice(1);
}

export function createSociety({ id, name = null, year, cellId, population = 60, parentId = null, language = null, rng }) {
  language ||= createLanguage(rng);
  name ||= makeName(language, rng);
  const female = new Array(AGE_BANDS).fill(0);
  const male = new Array(AGE_BANDS).fill(0);
  // A young pyramid: each age band smaller than the one below it
  const weights = BASE_MORTALITY.map((_, i) => Math.pow(0.82, i));
  const sum = weights.reduce((a, b) => a + b, 0);
  weights.forEach((w, i) => {
    const n = (population * w) / sum;
    female[i] = n * 0.5;
    male[i] = n * 0.5;
  });
  return {
    id, name, parentId, foundedYear: year,
    culture: id,         // the people it belongs to (peoples.js); a revived people takes an old id
    language,
    extinct: false,
    rulerId: null,       // current ruler (an Individual id), settled societies only
    order: newOrder('band', year, 0.8), // form of government; see orderTypes.js
    health: { load: 0.05, immunity: 0.05, seen: [] }, // disease load and immunity, see disease.js
    epidemic: null,      // the epidemic raging here now, if any
    lastDynastyId: null,
    faithId: null,       // null = ancestral folk beliefs
    endedYear: null,
    fate: null,          // 'died_out' | 'conquered' | 'disaster' | 'dissolved'
    successorIds: [],    // who absorbed the people when it ended
    lifestyle: 'nomadic',
    territory: [cellId], capital: cellId,
    cohorts: { female, male },
    traits: {
      martial: rng() * 0.5, mercantile: rng() * 0.3, pious: rng() * 0.5,
      insular: rng() * 0.5, seafaring: 0, egalitarian: 0.6 + rng() * 0.4, curious: rng(),
    },
    happiness: 0.6,
    knowledge: { foraging: { acquired: year, source: 'innate', fromId: null, retention: 1, suppressed: false } },
    // shock: recent losses (famine, war, disaster) that weigh on happiness; fades each year
    // weariness: exhaustion from recent wars (0–0.9), lowers the appetite for new ones
    // stores: food put by in granaries (person-years); hunger: pressure after drawing on stores
    stats: { capacity: 0, pressure: 0, yearsUnderPressure: 0, shock: 0, weariness: 0, stores: 0, hunger: 0 },
    // Lightweight per-society memory; grudges, sacred places etc. will live here later
    memory: { abandoned: {} }, // cellId -> year left
  };
}

export const totalPopulation = s =>
  s.cohorts.female.reduce((a, b) => a + b, 0) + s.cohorts.male.reduce((a, b) => a + b, 0);

export const territoryCells = (s, world) => s.territory.map(id => world.cells[id]);

/** How many people one cell can feed, given what the society knows. */
const DRY_OPEN = new Set(['steppe', 'desert']);

export function cellCapacity(cell, society) {
  const sources = {}; // e.g. { forage: [yields], farm: [yields] }
  const mults = {};
  for (const [tagId, k] of Object.entries(society.knowledge)) {
    if (k.suppressed) continue;
    const t = TECH[tagId];
    for (const [src, fn] of Object.entries(t.yield || {})) (sources[src] ||= []).push(fn(cell));
    for (const [src, fn] of Object.entries(t.mult || {})) (mults[src] ||= []).push(fn(cell));
  }
  let total = 0;
  for (const [src, ys] of Object.entries(sources)) {
    let m = (mults[src] || []).reduce((a, b) => a * b, 1);
    // The dry steppe feeds great herds only for those who move with them: penned herds of
    // settled farmers make little of it, which leaves the open steppe to the nomads (hordes.js)
    if (src === 'herd' && society.lifestyle === 'settled' && DRY_OPEN.has(cell.biome)) m *= 0.4;
    total += ys.reduce((a, b) => a + b, 0) * m;
  }
  if (cell.effects.devastated > 0) return 0;
  if (cell.effects.drought > 0) total *= 0.4;
  return total;
}

/** Extra carrying capacity from trade (food security, specialisation). Needs pottery to store and ship goods. */
export function tradeBonus(s) {
  if (!s.knowledge.pottery || !s.stats.tradePartners) return 0;
  return Math.min(0.12, 0.03 * s.stats.tradePartners * (0.5 + s.traits.mercantile)) * orderOf(s).trade;
}

export function updateCapacity(society, world) {
  const land = territoryCells(society, world).reduce((sum, c) => sum + cellCapacity(c, society), 0);
  const cap = land * (1 + tradeBonus(society));
  society.stats.capacity = cap;
  society.stats.pressure = totalPopulation(society) / Math.max(cap, 1);
  // People feel crowded — and start to look for new land — before they actually go hungry
  society.stats.yearsUnderPressure = society.stats.pressure > 0.95 ? society.stats.yearsUnderPressure + 1 : 0;
}

/** Overuse wears out the land. This is a source of slow, delayed crises. */
export function updateLand(society, world) {
  const farming = society.knowledge.agriculture && !society.knowledge.agriculture.suppressed;
  const p = society.stats.pressure;
  for (const c of territoryCells(society, world)) {
    if (farming && p > 0.7) c.soil.current = Math.max(0.05, c.soil.current - 0.015 * p);
    if (p > 0.8) c.resources.game = Math.max(0.05, c.resources.game - 0.01 * p);
  }
}

/** All land slowly recovers toward its natural state (abandoned land included). */
export function recoverLand(world) {
  for (const c of world.cells) {
    if (c.biome === 'ocean') continue;
    c.soil.current += (c.soil.base - c.soil.current) * 0.02;
    c.resources.game = Math.min(1, c.resources.game + 0.004);
    if (c.effects.drought > 0) c.effects.drought--;
    if (c.effects.devastated > 0) c.effects.devastated--;
  }
}

/**
 * Nomads roam a range (camp + free neighbouring cells); settled societies hold only what they claim.
 * Call whenever the camp moves.
 */
export function setNomadRange(society, world) {
  for (const id of society.territory) world.cells[id].ownerId = null;
  const camp = world.cells[society.capital];
  const range = [camp, ...neighbors(world, camp).filter(c => BIOMES[c.biome].habitable && c.ownerId === null)];
  range.forEach(c => (c.ownerId = society.id));
  society.territory = range.map(c => c.id);
}

/** Capacity of the range a nomad band would have if it camped at `cell` */
export function rangeCapacity(cell, society, world) {
  const range = [cell, ...neighbors(world, cell).filter(c =>
    BIOMES[c.biome].habitable && (c.ownerId === null || c.ownerId === society.id))];
  return range.reduce((sum, c) => sum + cellCapacity(c, society), 0);
}

/**
 * Granaries. Settled societies with pottery put by part of each good harvest and draw on it in bad
 * years. Stores are counted in person-years of food. Writing (records, administration) and a
 * legitimate government keep larger stores; spoilage and pests take a share every year; a lost war
 * plunders them (conflict.js).
 * Sets stats.hunger: how hungry people really are once the stores have been used (1 = just fed).
 */
export function updateStores(s) {
  const st = s.stats;
  const pop = totalPopulation(s), cap = Math.max(st.capacity, 1);
  st.granariesEmptied = false;
  if (s.lifestyle !== 'settled' || !s.knowledge.pottery) { st.stores = 0; st.hunger = st.pressure; return; }
  const admin = (s.knowledge.writing ? 1.6 : 1) * (0.5 + (s.order?.legitimacy ?? 0.5));
  st.stores = (st.stores || 0) * 0.93; // spoilage and pests
  // A small levy goes into the granaries every year — even in lean years, when people tighten
  // their belts a little rather than touch the stores. Half of any real surplus is put by as well.
  const levy = Math.min(Math.max(0, pop * 0.6 * admin - st.stores), cap * 0.04 * admin);
  const available = cap - levy;
  st.stores += levy;
  if (pop <= available) {
    st.stores = Math.min(pop * 0.6 * admin, st.stores + (available - pop) * 0.5 * admin);
    st.hunger = pop / cap;
  } else if (pop <= available * 1.04) {
    st.hunger = pop / available; // a little hungry, granaries untouched
  } else {
    const draw = Math.min(st.stores, pop - available * 1.04);
    st.granariesEmptied = st.stores > 1 && draw >= st.stores - 1; // they ran out this year
    st.stores -= draw;
    st.hunger = (pop - draw) / available;
  }
}

export function demographyYear(society) {
  const { female, male } = society.cohorts;
  const p = society.stats.pressure;               // how full the land is
  const fed = society.stats.hunger ?? p;          // how hungry people are after drawing on stores
  // Extra death rate from famine
  const hunger = fed > 1 ? Math.min(1, (fed - 1) * 0.6) : 0;
  let deaths = 0;
  for (let i = 0; i < AGE_BANDS; i++) {
    // Children and the elderly suffer most during a famine
    const vulnerability = i < 2 || i > 12 ? 1.5 : 1;
    const rate = Math.min(1, BASE_MORTALITY[i] + hunger * 0.15 * vulnerability);
    deaths += (female[i] + male[i]) * rate;
    female[i] *= 1 - rate;
    male[i] *= 1 - rate;
  }
  const mothers = FERTILE_BANDS.reduce((a, i) => a + female[i], 0);
  // Families have fewer children as the land fills up — well before famine — and fewer still when hungry
  const crowding = p < 0.85 ? 1 : Math.max(0.35, 1 - (p - 0.85) * 2.2);
  const births = mothers * 0.2 * crowding * (fed > 1 ? 1 / fed : 1);
  // Ageing: move 1/5 of each band up one band (oldest band accumulates)
  for (const arr of [female, male]) {
    for (let i = AGE_BANDS - 1; i > 0; i--) {
      const moving = arr[i - 1] / AGE_BAND_YEARS;
      arr[i - 1] -= moving;
      arr[i] += moving;
    }
  }
  female[0] += births * 0.49;
  male[0] += births * 0.51;
  return { births, deaths };
}


/**
 * @typedef {Object} Cause
 * @property {'event'|'condition'} kind
 * @property {string} key          e.g. 'famine', 'soil_depletion', 'overpopulation'
 * @property {number} [eventId]    when kind === 'event': link to an earlier event
 * @property {number} [value]      the measured value that triggered it
 */

/**
 * @typedef {Object} HistoryEvent
 * @property {number} id
 * @property {number} year
 * @property {string} type         'founding' | 'discovery' | 'knowledge_lost' | 'famine' | 'migration' | …
 * @property {number[]} actors     society ids
 * @property {number[]} cells
 * @property {Cause[]} causes
 * @property {Object} data         type-specific payload
 */

/** Fighting strength: men of fighting age, martial culture, weapons, morale, a general and the form of government */
const FIGHTING = i => i >= 3 && i <= 8; // 15–44
export function militaryStrength(s) {
  const fighters = s.cohorts.male.reduce((a, v, i) => a + (FIGHTING(i) ? v : 0), 0);
  let tech = 1;
  if (s.knowledge.copperWorking) tech *= 1.2;
  if (s.knowledge.bronzeWorking) tech *= 1.4;
  if (s.knowledge.ironWorking) tech *= 1.3;
  if (s.knowledge.animalHusbandry) tech *= 1.1;
  // morale matters; a living general (stats.commander) adds 30 %
  // horse peoples of the open steppe fight mounted (hordes.js)
  return fighters * (0.6 + s.traits.martial) * tech * (0.5 + s.happiness) * (s.stats.commander || 1) * orderOf(s).military *
         (s.stats.horse ? 1.5 : 1);
}

/**
 * Sea power: how many warships a society can put to sea. It needs boats (coastal craft, weak) or
 * sailing (real fleets), a coast to build on, and a people that looks to the sea; trade fleets
 * double as war fleets, so mercantile peoples are stronger at sea.
 */
export function navalStrength(s, world) {
  const range = seaRange(s);
  if (!range) return 0;
  const cells = territoryCells(s, world);
  const coast = cells.filter(c => c.coastal).length / Math.max(cells.length, 1);
  if (!coast) return 0;
  const fighters = s.cohorts.male.reduce((a, v, i) => a + (FIGHTING(i) ? v : 0), 0);
  return fighters * (0.15 + 0.85 * coast) * (range >= 7 ? 1 : 0.35) * (0.3 + s.traits.seafaring) *
         (1 + 0.5 * s.traits.mercantile) * (s.knowledge.bronzeWorking ? 1.2 : 1) * orderOf(s).military *
         (s.stats.works?.harbour ? 1.3 : 1); // a great harbour (cities.js)
}
