/**
 * Steppe hordes: the horse peoples of the open grasslands, their raids, and the khans who unite them.
 *
 *  - Horse peoples are nomads with animal husbandry whose range lies mostly on open land (steppe,
 *    grassland, desert). Mounted, they fight half again as hard (society.militaryStrength reads
 *    stats.horse), and they ride against settled neighbours for grain and captives (conflict.js).
 *  - Now and then a khan arises among them and unites the horse peoples around his own into one
 *    horde (order 'horde'): far more warlike than any tribe, and led by a single will.
 *  - A horde that conquers settled land settles there; its khans rule the conquered lands as
 *    emperors. A horde still on the move usually breaks apart when its khan dies.
 */
import { randInt } from './util.js';
import { newOrder, adjustLegitimacy } from './orderTypes.js';
import { territoryCells, totalPopulation } from './society.js';
import { endSociety, learnFrom, movePeople, neighborSocieties, recentTroubles } from './relations.js';
import { createIndividual, endDynasty, enthrone, personById } from './individuals.js';
import { trySplit } from './growth.js';

const OPEN = new Set(['steppe', 'grassland', 'desert']);

/** Nomads with herds and horses, living mostly on open land */
export function isHorsePeople(s, world) {
  if (s.extinct || s.lifestyle !== 'nomadic' || !s.knowledge.animalHusbandry) return false;
  const cells = territoryCells(s, world);
  return cells.filter(c => OPEN.has(c.biome)).length >= cells.length * 0.5;
}

export function hordesPhase(sim) {
  const { rng, world } = sim;
  for (const s of sim.societies) {
    if (!s.extinct) s.stats.horse = isHorsePeople(s, world) || (s.order.type === 'horde' && s.lifestyle === 'nomadic') ? 1 : 0;
  }
  for (const s of sim.societies) {
    if (s.extinct) continue;
    if (s.order.type === 'horde') { tendHorde(sim, s); continue; }
    if (!s.stats.horse || totalPopulation(s) < 250) continue;
    // A khan arises: likelier among martial peoples, in hard times, with many horse peoples around
    const kin = neighborSocieties(sim, s).filter(t => t.stats.horse && t.order.type !== 'horde');
    if (!kin.length) continue;
    const hard = s.happiness < 0.45 || s.stats.pressure > 0.95;
    if (rng() < 0.0015 * (0.4 + s.traits.martial) * Math.min(3, kin.length) * (hard ? 1.5 : 1)) raiseHorde(sim, s);
  }
}

/** The khan's own people takes in a tribe that rides with him */
function absorbTribe(sim, horde, tribe) {
  movePeople(tribe, horde, 1);
  for (const id of tribe.territory) { sim.world.cells[id].ownerId = horde.id; horde.territory.push(id); }
  tribe.territory = [];
  learnFrom(sim, horde, tribe, 0.8);
  for (const p of sim.living) if (p.societyId === tribe.id) { p.societyId = horde.id; if (p.role === 'ruler') { p.role = 'general'; p.roleSince = sim.year; } }
  tribe.rulerId = null;
  for (const al of sim.alliances || []) if (al.ended === null && (al.a === tribe.id || al.b === tribe.id)) al.ended = sim.year;
  endSociety(sim, tribe, 'united', [horde]);
}

function raiseHorde(sim, s) {
  const { rng } = sim;
  // Who rides with him: horse peoples within two steps of the khan's people; a few refuse
  const joined = [], seen = new Set([s.id]);
  let frontier = [s];
  for (let depth = 0; depth < 2; depth++) {
    const next = [];
    for (const f of frontier) for (const t of neighborSocieties(sim, f)) {
      if (seen.has(t.id) || !t.stats.horse || t.order.type === 'horde') continue;
      seen.add(t.id);
      next.push(t);
      if (rng() < 0.75) joined.push(t);
    }
    frontier = next;
  }
  if (!joined.length) return;
  const khan = createIndividual(sim, s, 'ruler', { age: randInt(rng, [25, 40]) });
  khan.traits.ambition = Math.max(khan.traits.ambition, 0.75);
  khan.traits.charisma = Math.max(khan.traits.charisma, 0.7);
  const house = enthrone(sim, s, khan, { newDynasty: true });
  const causes = [{ kind: 'condition', key: 'great_khan' }, ...recentTroubles(sim, s)];
  if (s.stats.pressure > 0.95) causes.push({ kind: 'condition', key: 'crowded_pastures', value: +s.stats.pressure.toFixed(2) });
  for (const t of joined) absorbTribe(sim, s, t);
  s.order = newOrder('horde', sim.year, 0.9);
  s.traits.martial = Math.min(1, s.traits.martial + 0.25);
  s.memory.horde = { khanId: khan.id, since: sim.year };
  sim.chronicle.record({ year: sim.year, type: 'horde_rises', actors: [s.id, ...joined.map(t => t.id)], people: [khan.id],
    cells: [s.capital], causes, data: { khan: khan.id, tribes: joined.length, population: Math.round(totalPopulation(s)), house: house.name } });
}

function tendHorde(sim, s) {
  const h = s.memory.horde || (s.memory.horde = { khanId: s.rulerId, since: s.order.since });
  // Settled by conquest: the khan's line rules the conquered lands as emperors
  if (s.lifestyle === 'settled') {
    const ruler = s.rulerId ? personById(sim, s.rulerId) : createIndividual(sim, s, 'ruler', { age: 35 });
    if (!s.rulerId) enthrone(sim, s, ruler, { newDynasty: true });
    s.order = newOrder('empire', sim.year, 0.75);
    delete s.memory.horde;
    const won = sim.chronicle.lastOf('conquest', s.id, sim.year - 3);
    sim.chronicle.record({ year: sim.year, type: 'new_order', actors: [s.id], people: [ruler.id],
      causes: [won ? { kind: 'event', key: 'conquest', eventId: won.id } : { kind: 'condition', key: 'settled_conquerors' }],
      data: { from: 'horde', to: 'empire', leader: ruler.id, deposed: null } });
    return;
  }
  const khan = personById(sim, h.khanId);
  if (khan && khan.died === null) return;
  // The khan is dead. An heir may hold the horde together for a while; usually it falls apart
  if (s.rulerId && sim.rng() < 0.35) { h.khanId = s.rulerId; adjustLegitimacy(s, -0.2); return; }
  breakHorde(sim, s, khan, h);
}

function breakHorde(sim, s, khan, h) {
  const { rng, chronicle } = sim;
  const death = chronicle.lastOf('ruler_death', s.id, sim.year - 3);
  const cause = death ? { kind: 'event', key: 'death_of_khan', eventId: death.id } : { kind: 'condition', key: 'death_of_khan' };
  const parts = [];
  for (let i = 1 + Math.floor(rng() * 3); i > 0; i--) {
    const c = trySplit(sim, s, 'horde_breakup', [cause]);
    if (c) parts.push(c);
  }
  if (s.lastDynastyId) endDynasty(sim, s.lastDynastyId);
  const heir = s.rulerId ? personById(sim, s.rulerId) : null;
  if (heir) { heir.role = 'chief'; heir.roleSince = sim.year; }
  s.rulerId = null;
  s.lastDynastyId = null;
  s.order = newOrder('band', sim.year, 0.7);
  s.traits.martial = Math.max(0, s.traits.martial - 0.15);
  delete s.memory.horde;
  chronicle.record({ year: sim.year, type: 'horde_breaks', actors: [s.id, ...parts.map(c => c.id)], people: khan ? [khan.id] : [],
    causes: [cause], data: { khan: khan?.id ?? null, years: sim.year - h.since } });
}
