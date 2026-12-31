/** Relations between societies, moving people, and how a society ends */
import { AGE_BANDS } from './config.js';
import { byId, clamp01 } from './util.js';
import { neighbors } from './world.js';
import { createSociety, deriveLanguage, makeName, territoryCells, totalPopulation } from './society.js';

/**
 * Relations are stored once per pair, keyed "lowId-highId".
 * Grievance is directional: rel.grievance[holderId] is the grudge held BY that society.
 * @typedef {Object} Relation
 * @property {number} kinship    1 at the split, fades over generations
 * @property {number} trust      0–1, drifts back toward 0.4
 * @property {Object<number, number>} grievance  holderId -> 0–1; fades slowly, feeds wars
 * @property {number} since      year the relation started
 * @property {'parent-child'|'secession'|'contact'} origin
 */
export const relKey = (a, b) => (a < b ? `${a}-${b}` : `${b}-${a}`);

export const getRelation = (sim, a, b) => sim.relations[relKey(a, b)] || null;

export const setRelation = (sim, a, b, rel) => (sim.relations[relKey(a, b)] = rel);

export const grievanceOf = (rel, holder) => rel.grievance[holder] || 0;

export const addGrievance = (rel, holder, v) => (rel.grievance[holder] = clamp01(grievanceOf(rel, holder) + v));

/** True if `ancestorId` is `id` itself or one of its ancestors */
export function isAncestorOrSelf(sim, ancestorId, id) {
  for (let cur = byId(sim, id); cur; cur = byId(sim, cur.parentId)) if (cur.id === ancestorId) return true;
  return false;
}

/** Kinship of two societies that meet, from the family tree: fades from the moment their lines parted */
export function treeKinship(sim, a, b) {
  const chain = s => { const out = []; for (let c = s; c; c = byId(sim, c.parentId)) out.push(c); return out; };
  const ca = chain(a), cb = chain(b);
  const posB = new Map(cb.map((c, i) => [c.id, i]));
  for (let i = 0; i < ca.length; i++) {
    if (!posB.has(ca[i].id)) continue;
    const j = posB.get(ca[i].id);
    const branchFounders = [ca[i - 1], cb[j - 1]].filter(Boolean).map(x => x.foundedYear);
    const parted = branchFounders.length ? Math.min(...branchFounders) : sim.year;
    return Math.pow(0.997, sim.year - parted);
  }
  return 0;
}

/** Remove a fraction of people (optionally only some age bands / sexes). Returns how many. */
export function killFraction(s, frac, bandFilter = () => true, sexes = ['female', 'male']) {
  let n = 0;
  for (const sex of sexes) {
    for (let i = 0; i < AGE_BANDS; i++) {
      if (!bandFilter(i)) continue;
      const k = s.cohorts[sex][i] * Math.min(1, frac);
      s.cohorts[sex][i] -= k;
      n += k;
    }
  }
  return n;
}

/** Move a fraction of `from`'s people (all ages) into `to`. Returns how many. */
export function movePeople(from, to, frac) {
  // People carry their share of the stored grain with them
  const grain = (from.stats.stores || 0) * Math.min(1, frac);
  from.stats.stores = (from.stats.stores || 0) - grain;
  to.stats.stores = (to.stats.stores || 0) + grain;
  let n = 0;
  for (const sex of ['female', 'male']) {
    for (let i = 0; i < AGE_BANDS; i++) {
      const k = from.cohorts[sex][i] * Math.min(1, frac);
      from.cohorts[sex][i] -= k;
      to.cohorts[sex][i] += k;
      n += k;
    }
  }
  return n;
}

/** Absorbed people bring their skills; each missing skill is picked up with `chance`. */
export function learnFrom(sim, learner, teacher, chance) {
  const learned = [];
  for (const tagId of Object.keys(teacher.knowledge)) {
    if (learner.knowledge[tagId] || sim.rng() > chance) continue;
    learner.knowledge[tagId] = { acquired: sim.year, source: 'learned', fromId: teacher.id, retention: 1, suppressed: false };
    learned.push(tagId);
  }
  return learned;
}

/** Societies whose land touches s's land */
export function neighborSocieties(sim, s) {
  const ids = new Set();
  for (const c of territoryCells(s, sim.world)) {
    for (const n of neighbors(sim.world, c)) if (n.ownerId !== null && n.ownerId !== s.id) ids.add(n.ownerId);
  }
  return [...ids].map(id => byId(sim, id)).filter(x => x && !x.extinct);
}

/** Recent famines, wars and disasters, as causes that explain a crisis */
export function recentTroubles(sim, s, years = 20) {
  const out = [];
  for (const type of ['famine', 'war', 'disaster', 'succession_crisis', 'plague', 'epidemic', 'revolt']) {
    const e = sim.chronicle.lastOf(type, s.id, sim.year - years);
    if (e) out.push({ kind: 'event', key: type, eventId: e.id });
  }
  return out;
}

/** End a society. Its land is released; the caller decides what happens to the people first. */
export function endSociety(sim, s, fate, successors = []) {
  killFraction(s, 1); // whoever is left has died or scattered
  s.extinct = true;
  s.fate = fate;
  s.endedYear = sim.year;
  s.successorIds = successors.map(x => x.id);
  for (const id of s.territory) if (sim.world.cells[id].ownerId === s.id) sim.world.cells[id].ownerId = null;
  s.territory = [];
}

export function uniqueName(sim, language) {
  let name;
  do { name = makeName(language, sim.rng); } while (sim.societies.some(x => x.name === name));
  return name;
}

/**
 * Create a daughter society from part of `parent`'s people. Used by splits and secessions.
 * The caller assigns its territory.
 * @param {{cellId:number, frac:number, weight?:(band:number)=>number,
 *          relation:{kinship:number, trust:number, grievance:number, origin:string}}} opts
 */
export function spawnChild(sim, parent, { cellId, frac, weight = () => 1, relation }) {
  const { rng } = sim;
  const language = deriveLanguage(parent.language, rng);
  const child = createSociety({ id: sim.nextSocietyId++, name: uniqueName(sim, language), year: sim.year,
                                cellId, parentId: parent.id, language, rng });
  const pop = totalPopulation(parent);
  let weighted = 0;
  for (let i = 0; i < AGE_BANDS; i++) weighted += (parent.cohorts.female[i] + parent.cohorts.male[i]) * weight(i);
  const avgWeight = weighted / pop;
  const grain = (parent.stats.stores || 0) * Math.min(0.9, frac);   // a share of the granaries goes too
  parent.stats.stores = (parent.stats.stores || 0) - grain;
  child.stats.stores = grain;
  for (const sex of ['female', 'male']) {
    for (let i = 0; i < AGE_BANDS; i++) {
      const k = parent.cohorts[sex][i] * Math.min(0.9, (frac * weight(i)) / avgWeight);
      parent.cohorts[sex][i] -= k;
      child.cohorts[sex][i] = k;
    }
  }
  child.happiness = parent.happiness;
  for (const t of Object.keys(parent.traits)) child.traits[t] = clamp01(parent.traits[t] + (rng() - 0.5) * 0.2);
  // Knowledge is inherited. Skills the smaller group can't sustain will fade on their own.
  child.knowledge = {};
  for (const [tagId, k] of Object.entries(parent.knowledge)) {
    child.knowledge[tagId] = { ...k, source: tagId === 'foraging' ? k.source : 'inherited', fromId: parent.id };
  }
  child.faithId = parent.faithId;
  if (parent.memory.literateSince != null) child.memory.literateSince = sim.year; // the archives' copy goes with them
  child.health = { load: parent.health.load, immunity: parent.health.immunity, seen: [...parent.health.seen] };
  sim.societies.push(child);
  setRelation(sim, parent.id, child.id, {
    kinship: relation.kinship, trust: relation.trust, origin: relation.origin, since: sim.year,
    grievance: { [parent.id]: relation.grievance, [child.id]: relation.grievance },
  });
  return child;
}

/** A society too small to carry on disappears. */
export function checkExtinction(sim, s) {
  if (s.extinct || totalPopulation(s) >= 8) return;
  const troubles = recentTroubles(sim, s, 30);
  const disaster = sim.chronicle.lastOf('disaster', s.id, sim.year - 3);
  const plague = s.epidemic || sim.chronicle.lastOf('plague', s.id, sim.year - 10) || sim.chronicle.lastOf('epidemic', s.id, sim.year - 10);
  sim.chronicle.record({ year: sim.year, type: 'extinction', actors: [s.id],
    causes: troubles.length ? troubles : [{ kind: 'condition', key: 'too_few_people' }] });
  endSociety(sim, s, plague ? 'epidemic' : disaster ? 'disaster' : 'died_out');
}

/* ---------- alliances (formed and broken in diplomacy.js) ---------- */

/**
 * A defensive alliance between two societies.
 * @typedef {Object} Alliance
 * @property {number} id
 * @property {number} a
 * @property {number} b
 * @property {number} since
 * @property {number|null} againstId  the common threat it was formed against, if any
 * @property {number|null} ended      year it ended
 */

/**
 * Alliances that may still be active, in their original order: a cache over sim.alliances that takes in new
 * alliances as they are added and drops ended ones from time to time. Alliances never revive once ended,
 * so filtering this list on `ended === null` gives exactly the active ones. Not saved; rebuilt when needed.
 */
const MAYBE_ACTIVE = new WeakMap();
function maybeActive(sim) {
  const all = sim.alliances;
  if (!all) return [];
  let c = MAYBE_ACTIVE.get(all);
  if (!c) MAYBE_ACTIVE.set(all, c = { seen: 0, list: [] });
  if (c.seen !== all.length) {
    for (; c.seen < all.length; c.seen++) c.list.push(all[c.seen]);
    c.list = c.list.filter(x => x.ended === null);
  }
  return c.list;
}

/** The active alliance between two societies, if any */
export const allianceBetween = (sim, a, b) =>
  maybeActive(sim).find(x => x.ended === null && ((x.a === a && x.b === b) || (x.a === b && x.b === a))) || null;

/** Living allies of a society */
export function alliesOf(sim, s) {
  return maybeActive(sim).filter(x => x.ended === null && (x.a === s.id || x.b === s.id))
    .map(x => byId(sim, x.a === s.id ? x.b : x.a)).filter(x => x && !x.extinct);
}
