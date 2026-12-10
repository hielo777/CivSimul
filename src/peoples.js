/**
 * Peoples inside states.
 *
 * Every cell remembers which people lives there (`cell.culture`: the id of the society whose people
 * they are). Settling empty land plants the settler's people; conquest, unions and lost provinces
 * move the land, but the people on it stay who they are. So a realm can hold several peoples:
 *  - its own (`society.culture`) and minorities: conquered or inherited peoples, perhaps of
 *    another faith, perhaps with a free kin state across the border;
 *  - minorities weigh on a realm's mood, more if they keep another faith (stats.diversity);
 *  - they assimilate slowly — faster under a shared faith, writing and a legitimate government;
 *  - a large, compact minority may **revolt**: it rejoins its free kin state if one borders it, or
 *    restores its own — the old name, language and faith of a people once conquered;
 *  - a free people that has lost land to a neighbour covets it back ("lost lands", conflict.js).
 * When a province breaks away (secession, collapse) its own people become a new people with it.
 */
import { byId, randInt } from './util.js';
import { neighbors } from './world.js';
import { totalPopulation } from './society.js';
import { newOrder, adjustLegitimacy } from './orderTypes.js';
import { movePeople, recentTroubles, spawnChild } from './relations.js';
import { createIndividual, enthrone } from './individuals.js';

/** The faith a people keeps: that of its own state, as it is now or was when the state fell */
const faithOfPeople = (sim, culture) => byId(sim, culture)?.faithId ?? null;

/** Cells of each people in a realm: Map culture → cell[] */
export function peoplesOf(sim, s) {
  const out = new Map();
  for (const id of s.territory) {
    const c = sim.world.cells[id];
    const k = c.culture ?? s.culture;
    (out.get(k) || out.set(k, []).get(k)).push(c);
  }
  return out;
}

/**
 * A breakaway region becomes a people of its own: its cells of the old realm's people now belong
 * to the new state's people (other minorities keep their identity).
 */
export function ethnogenesis(sim, child, parentCulture) {
  for (const id of child.territory) {
    const c = sim.world.cells[id];
    if ((c.culture ?? parentCulture) === parentCulture) c.culture = child.culture;
  }
}

/** The largest connected group of a realm's cells belonging to one people, never with the capital */
function largestBlock(sim, s, cells) {
  const set = new Set(cells.map(c => c.id));
  set.delete(s.capital);
  const seen = new Set();
  let best = [];
  for (const start of set) {
    if (seen.has(start)) continue;
    const block = [], queue = [start];
    seen.add(start);
    while (queue.length) {
      const id = queue.pop();
      block.push(sim.world.cells[id]);
      for (const n of neighbors(sim.world, sim.world.cells[id])) {
        if (set.has(n.id) && !seen.has(n.id)) { seen.add(n.id); queue.push(n.id); }
      }
    }
    if (block.length > best.length) best = block;
  }
  return best;
}

/** Yearly: who lives where, assimilation, how much the realm's diversity weighs, and revolts */
export function peoplesPhase(sim) {
  const { world, rng } = sim;
  // Empty land forgets its people; newly claimed land takes its claimant's
  for (const c of world.cells) {
    if (c.ownerId === null) { if (c.culture != null) c.culture = null; continue; }
    if (c.culture == null) c.culture = byId(sim, c.ownerId).culture;
  }

  for (const s of sim.societies.filter(x => !x.extinct)) {
    const groups = peoplesOf(sim, s);
    const L = s.order?.legitimacy ?? 0.5;
    let weight = 0;
    for (const [culture, cells] of groups) {
      if (culture === s.culture) continue;
      const otherFaith = faithOfPeople(sim, culture) !== s.faithId;
      weight += (cells.length / s.territory.length) * (otherFaith ? 1.5 : 1);
      // Assimilation: a few cells a century — fast under one faith, slow under another
      const p = 0.004 * (otherFaith ? 0.35 : 1.5) * (s.knowledge.writing ? 1.3 : 1) * (0.5 + L);
      for (const c of cells) if (rng() < p) c.culture = s.culture;
    }
    s.stats.diversity = Math.min(0.1, weight * 0.08);
    if (s.lifestyle === 'settled' && s.territory.length >= 5) tryRevolt(sim, s, groups);
  }
}

/** A large, compact people under foreign rule may rise */
function tryRevolt(sim, s, groups) {
  const { rng, chronicle, world } = sim;
  const L = s.order?.legitimacy ?? 0.5;
  for (const [culture, cells] of groups) {
    if (culture === s.culture) continue;
    const kin = byId(sim, culture);
    const free = kin && !kin.extinct;
    // Lands taken from a free neighbour are watched from across the border: even a few may rise
    if (cells.length < (free ? 2 : 3)) continue;
    const share = cells.length / s.territory.length;
    if (share < (free ? 0.06 : 0.12)) continue;
    const otherFaith = faithOfPeople(sim, culture) !== s.faithId;
    const troubles = recentTroubles(sim, s, 15);
    let p = 0.004 * Math.max(share, free ? 0.2 : 0) * (otherFaith ? 2 : 1) * (L < 0.4 ? 2 : 1) * (1 + 0.5 * troubles.length) * (free ? 1.3 : 1) *
            (1.3 - s.happiness);
    if (rng() >= p) continue;
    const block = largestBlock(sim, s, cells);
    if (block.length < (free ? 2 : 3) || block.length >= s.territory.length - 1) continue;

    const conquest = chronicle.lastBetween('conquest', s.id, culture);
    const causes = [{ kind: 'condition', key: 'foreign_rule', value: +share.toFixed(2) },
                    ...(conquest ? [{ kind: 'event', key: 'conquest', eventId: conquest.id }] : []),
                    ...(otherFaith ? [{ kind: 'condition', key: 'religious_oppression' }] : []),
                    ...(L < 0.4 ? [{ kind: 'condition', key: 'low_legitimacy', value: +L.toFixed(2) }] : []),
                    ...troubles];
    const ids = new Set(block.map(c => c.id));
    const frac = block.length / s.territory.length;
    const borders = free && block.some(c => neighbors(world, c).some(n => n.ownerId === kin.id));

    let to;
    if (borders) {
      // Rejoin the free kin state next door
      movePeople(s, kin, frac * 0.9);
      for (const c of block) { c.ownerId = kin.id; kin.territory.push(c.id); }
      s.territory = s.territory.filter(id => !ids.has(id));
      to = kin;
    } else {
      // Restore the people's own state: its old name, language and faith
      const child = spawnChild(sim, s, { cellId: block[0].id, frac,
        relation: { kinship: 0.15, trust: 0.1, grievance: 0.6, origin: 'secession' } });
      child.culture = culture;
      if (kin) { child.name = kin.name; child.language = kin.language; child.faithId = kin.faithId; }
      child.lifestyle = 'settled';
      child.territory = block.map(c => c.id);
      block.forEach(c => (c.ownerId = child.id));
      s.territory = s.territory.filter(id => !ids.has(id));
      const leader = createIndividual(sim, child, 'ruler', { age: randInt(rng, [25, 45]) });
      enthrone(sim, child, leader, { newDynasty: true });
      child.order = newOrder(totalPopulation(child) >= 400 ? 'monarchy' : 'chiefdom', sim.year, 0.85);
      child.happiness = 0.65;
      to = child;
    }
    adjustLegitimacy(s, -0.08);
    s.stats.shock += 0.1;
    chronicle.record({ year: sim.year, type: 'revolt', actors: [s.id, to.id], cells: [...ids], causes,
      people: borders ? [] : [to.rulerId],
      data: { people: kin ? kin.name : to.name, cells: block.length, years: conquest ? sim.year - conquest.year : null, rejoined: !!borders, revived: !borders && !!kin && kin.extinct,
              population: Math.round(totalPopulation(s) * frac) } });
    return; // one revolt per realm per year
  }
}
