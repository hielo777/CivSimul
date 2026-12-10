/** Happiness, unrest, secession and dissolution */
import { orderOf, newOrder, adjustLegitimacy } from './orderTypes.js';
import { clamp01 } from './util.js';
import { dist, neighbors } from './world.js';
import { navalStrength, territoryCells, totalPopulation } from './society.js';
import { endSociety, getRelation, grievanceOf, learnFrom, movePeople, recentTroubles, spawnChild, treeKinship } from './relations.js';
import { trySplit } from './growth.js';
import { createIndividual, enthrone, livingWith } from './individuals.js';
import { ethnogenesis } from './peoples.js';

/** @param {number} mood  extra from leadership and faith (individuals.leadershipMood) */
export function updateHappiness(s, mood = 0) {
  // Real hunger (after granaries) hurts most; a full land with no room for the young breeds resentment too
  const hunger = Math.max(0, (s.stats.hunger ?? s.stats.pressure) - 1) * 1.5 + Math.max(0, s.stats.pressure - 0.87) * 1.45;
  // Large states are harder to hold together: a slow pull, not a cliff
  // Writing (records, administration) lets a state hold twice as much land before it strains
  const admin = s.knowledge.writing ? 0.5 : 1;
  const overextension = s.lifestyle === 'settled'
    ? Math.min(0.25, Math.max(0, s.territory.length - 10) * 0.008 * admin * orderOf(s).admin) : 0;
  const crowding = Math.max(0, Math.log10(Math.max(totalPopulation(s), 1)) - 3) * 0.08;
  // Peoples under foreign rule (peoples.js) make a realm harder to keep content
  const target = clamp01(0.8 - hunger - s.stats.shock - overextension - crowding - (s.stats.diversity || 0) +
                         (s.traits.egalitarian - 0.5) * 0.1 + mood);
  s.happiness += (target - s.happiness) * 0.15;
  s.stats.shock *= 0.85;
}

/**
 * Low happiness can break a society apart:
 *  - a large settled society loses its far provinces (secession)
 *  - a small one falls apart and its people join neighbours (dissolution)
 *  - otherwise a faction leaves (split for internal conflict)
 */
export function handleUnrest(sim, s) {
  // A rebel makes unrest more likely to boil over, and leads whatever follows
  const rebel = livingWith(sim, s, 'rebel');
  // A discredited government makes unrest far more likely to boil over
  const L = s.order?.legitimacy ?? 0.5;
  const fragile = L < 0.3 ? 1 + (0.3 - L) * 3 : 1;
  if (s.happiness >= 0.3 || sim.rng() > (rebel ? 0.1 : 0.06) * fragile) return;
  const causes = [{ kind: 'condition', key: 'unrest', value: +s.happiness.toFixed(2) }];
  if (rebel) causes.push({ kind: 'condition', key: 'rebellion' });
  if (L < 0.3) causes.push({ kind: 'condition', key: 'low_legitimacy', value: +L.toFixed(2) });
  const people = rebel ? [rebel.id] : [];
  if ((s.stats.hunger ?? s.stats.pressure) > 1) causes.push({ kind: 'condition', key: 'hunger' });
  else if (s.stats.pressure > 0.95) causes.push({ kind: 'condition', key: 'land_shortage' });
  if (s.lifestyle === 'settled' && s.territory.length > 8) causes.push({ kind: 'condition', key: 'overextension' });
  causes.push(...recentTroubles(sim, s));

  let child = null;
  if (s.lifestyle === 'settled' && s.territory.length >= 4) child = secede(sim, s, causes, people);
  else if (totalPopulation(s) < 400 && dissolve(sim, s, causes, people)) return;
  else child = trySplit(sim, s, 'internal_conflict', causes.slice(1), people);
  // The rebel goes with the breakaway and leads it
  if (rebel && child) {
    rebel.societyId = child.id;
    if (child.lifestyle === 'settled') {
      enthrone(sim, child, rebel, { newDynasty: true });
      if (child.order.type !== 'republic') child.order = newOrder('monarchy', sim.year, 0.8);
    }
    else rebel.role = 'chief';
  }
  s.happiness = Math.min(1, s.happiness + 0.15); // tension released
}

/** The provinces farthest from the capital break away as a new society */
export function secede(sim, s, causes, people = []) {
  const { world, rng, chronicle } = sim;
  const capital = world.cells[s.capital];
  const cells = territoryCells(s, world);
  const n = Math.max(1, Math.floor(cells.length * (0.3 + rng() * 0.2)));
  let pool = cells;
  // Sea power holds an overseas empire together: the stronger the fleet (against the strongest in
  // the world), the likelier the unrest breaks out on the home landmass instead of across the water
  const home = cells.filter(c => c.landmass === capital.landmass && c.id !== s.capital);
  if (home.length >= 3 && home.length < cells.length - 1) {
    const fleet = navalStrength(s, world);
    const best = Math.max(1, ...sim.societies.filter(x => !x.extinct).map(x => navalStrength(x, world)));
    if (rng() < Math.min(0.85, fleet / best)) pool = home;
  }
  const seed = pool.reduce((a, b) => (dist(b, capital) > dist(a, capital) ? b : a));
  // Grow a connected block from the far seed, never taking the capital
  const owned = new Set(s.territory);
  const taken = [seed];
  const takenIds = new Set([seed.id]);
  for (let i = 0; i < taken.length && taken.length < n; i++) {
    for (const nb of neighbors(world, taken[i])) {
      if (taken.length >= n) break;
      if (owned.has(nb.id) && !takenIds.has(nb.id) && nb.id !== s.capital) { taken.push(nb); takenIds.add(nb.id); }
    }
  }
  const child = spawnChild(sim, s, { cellId: seed.id, frac: taken.length / cells.length,
    relation: { kinship: 0.8, trust: 0.2, grievance: 0.5, origin: 'secession' } });
  child.lifestyle = 'settled';
  // Republican ideas travel with the breakaway; otherwise it starts as a chiefdom under its leader
  child.order = newOrder(s.order?.type === 'republic' ? 'republic' : 'chiefdom', sim.year, 0.8);
  adjustLegitimacy(s, -0.1);
  child.territory = taken.map(c => c.id);
  taken.forEach(c => (c.ownerId = child.id));
  s.territory = s.territory.filter(id => !takenIds.has(id));
  ethnogenesis(sim, child, s.culture); // the breakaway province becomes a people of its own
  child.happiness = 0.55;
  s.stats.shock *= 0.5;
  chronicle.record({ year: sim.year, type: 'secession', actors: [s.id, child.id], cells: [...takenIds], causes, people,
    data: { cells: taken.length, people: Math.round(totalPopulation(child)) } });
  return child;
}

/** A small society falls apart; its people join nearby societies, preferring kin and friends */
export function dissolve(sim, s, causes, people = []) {
  const { world, chronicle } = sim;
  const home = world.cells[s.capital];
  const nearby = sim.societies.filter(o => !o.extinct && o.id !== s.id &&
    o.territory.some(id => dist(world.cells[id], home) <= 4));
  if (!nearby.length) return false;
  const appeal = o => {
    const r = getRelation(sim, s.id, o.id);
    return Math.max(0.05, 0.2 + (r ? r.kinship + r.trust - grievanceOf(r, s.id) : treeKinship(sim, s, o)));
  };
  const picks = nearby.map(o => ({ o, w: appeal(o) })).sort((a, b) => b.w - a.w).slice(0, 3);
  const total = picks.reduce((a, p) => a + p.w, 0);
  const joined = {};
  let left = 1;
  for (const { o, w } of picks) {
    const share = (w / total) * 0.85; // ~15 % scatter or die in the chaos
    joined[o.id] = Math.round(movePeople(s, o, share / left));
    left -= share;
    learnFrom(sim, o, s, 0.4);
  }
  chronicle.record({ year: sim.year, type: 'dissolution', people, actors: [s.id, ...picks.map(p => p.o.id)],
    cells: [...s.territory], causes, data: { joined } });
  endSociety(sim, s, 'dissolved', picks.map(p => p.o));
  return true;
}

/**
 * The fall of a great realm: an old, overstretched, discredited empire or kingdom breaks into
 * 2–4 successor states at once. The capital's region remains as a rump state; each other region
 * becomes a new kingdom under a ruler of its own.
 */
export function collapse(sim, s, causes) {
  const { world, rng, chronicle } = sim;
  const cells = territoryCells(s, world);
  const pieces = Math.min(2 + Math.floor(rng() * 3), Math.floor(cells.length / 6)); // each piece at least ~6 cells
  if (pieces < 2) return null;
  const own = new Set(s.territory);

  // Regions: grow from seed cells over the realm's own land; each new seed is the cell farthest from all others
  const grow = seeds => {
    const region = new Map(seeds.map((id, i) => [id, { seed: i, d: 0 }]));
    const queue = [...seeds];
    for (let i = 0; i < queue.length; i++) {
      const here = region.get(queue[i]);
      for (const n of neighbors(world, world.cells[queue[i]])) {
        if (own.has(n.id) && !region.has(n.id)) { region.set(n.id, { seed: here.seed, d: here.d + 1 }); queue.push(n.id); }
      }
    }
    return region;
  };
  const seeds = [s.capital];
  while (seeds.length < pieces) {
    const region = grow(seeds);
    const far = [...region.entries()].sort((a, b) => b[1].d - a[1].d)[0];
    if (!far || far[1].d < 2) break;
    seeds.push(far[0]);
  }
  if (seeds.length < 2) return null;
  const region = grow(seeds);
  const groups = seeds.map(() => []);
  for (const c of cells) groups[region.get(c.id)?.seed ?? 0].push(c); // cut-off enclaves stay with the rump

  const wasEmpire = s.order.type === 'empire';
  const successors = [];
  let left = 1;
  for (let i = 1; i < seeds.length; i++) {
    const share = groups[i].length / cells.length;
    const child = spawnChild(sim, s, { cellId: seeds[i], frac: share / left,
      relation: { kinship: 0.8, trust: 0.25, grievance: 0.3, origin: 'secession' } });
    left -= share;
    child.lifestyle = 'settled';
    child.territory = groups[i].map(c => c.id);
    groups[i].forEach(c => (c.ownerId = child.id));
    ethnogenesis(sim, child, s.culture);
    // Each successor is a kingdom from the start, under a local strongman or a provincial governor
    const founder = livingWith(sim, child, 'general') || createIndividual(sim, child, 'ruler', { age: 30 + Math.floor(rng() * 20) });
    enthrone(sim, child, founder, { newDynasty: true });
    child.order = newOrder('monarchy', sim.year, 0.75);
    child.happiness = 0.55;
    successors.push(child);
  }
  s.territory = groups[0].map(c => c.id);
  s.order = newOrder(wasEmpire ? 'monarchy' : s.order.type, sim.year, 0.45); // the rump carries on, chastened
  s.stats.shock *= 0.5;
  s.happiness = Math.min(1, s.happiness + 0.1);
  chronicle.record({ year: sim.year, type: 'collapse', actors: [s.id, ...successors.map(c => c.id)],
    cells: cells.map(c => c.id), causes, data: { pieces: seeds.length, wasEmpire, cells: cells.length } });
  return successors;
}
