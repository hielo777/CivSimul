/** Growth: splitting (mostly nomads) and expansion (settled societies) */
import { reachable } from './travel.js';
import { BIOMES, dist, neighbors } from './world.js';
import { cellCapacity, setNomadRange, territoryCells, totalPopulation } from './society.js';
import { spawnChild } from './relations.js';

/** How attractive a free cell is as a new home for a group that knows what `knower` knows */
export function homeScore(cell, knower, world) {
  const free = [cell, ...neighbors(world, cell).filter(c => BIOMES[c.biome].habitable && c.ownerId === null)];
  return free.reduce((sum, c) => sum + cellCapacity(c, knower), 0);
}

/**
 * Part of a society leaves to found a new, related society.
 * Returns the new society, or null when nowhere suitable is free (the pressure then stays,
 * which is where famine, unrest and war come from).
 * @param {'overpopulation'|'band_too_large'|'internal_conflict'} reason
 */
export function trySplit(sim, parent, reason, extraCauses = [], people = []) {
  const { world, rng, chronicle } = sim;
  const pop = totalPopulation(parent);
  if (pop < 80) return null;

  const reach = parent.lifestyle === 'nomadic' ? 4 : 3;
  let share = 0.25 + rng() * 0.15; // 25–40 % leave
  // Colonists sail in small parties (60–200 people), however large the mother society
  if (reason === 'colonization') share = Math.min(share, (60 + rng() * 140) / pop);
  // Where they can get to: by land, and over water if they have boats or ships.
  // Colonists (reason 'colonization') only go by sea.
  const routes = reachable(world, parent, reason === 'colonization' ? 0 : reach);
  const candidates = [...routes.keys()].map(id => world.cells[id])
    .filter(c => c.ownerId === null && c.effects.devastated === 0);
  if (!candidates.length) return null;
  const best = candidates.sort((a, b) => homeScore(b, parent, world) - homeScore(a, parent, world))[0];
  // The new home must feed the leavers with room to grow
  if (homeScore(best, parent, world) < pop * share * 1.5 || pop * share < 40) return null;

  const conflict = reason === 'internal_conflict';
  const child = spawnChild(sim, parent, {
    cellId: best.id, frac: share,
    weight: i => (i >= 3 && i <= 6 ? 1.6 : i <= 2 ? 1 : i >= 10 ? 0.3 : 0.8), // mostly young adults leave
    relation: { kinship: 1, trust: conflict ? 0.3 : 0.7, grievance: conflict ? 0.4 : 0.05, origin: 'parent-child' },
  });
  child.traits.insular = Math.max(0, child.traits.insular - 0.05);
  // Farmers settle at once if the new land supports it; otherwise they roam
  if (child.knowledge.agriculture && cellCapacity(best, child) > 150) {
    child.lifestyle = 'settled';
    best.ownerId = child.id;
    child.territory = [best.id];
  } else {
    setNomadRange(child, world);
  }
  parent.stats.yearsUnderPressure = 0;

  const famine = chronicle.lastOf('famine', parent.id, sim.year - 10);
  // Crossing water makes it a voyage; reaching another landmass makes it an overseas colony
  const bySea = routes.get(best.id).bySea;
  const overseas = bySea && best.landmass !== world.cells[parent.capital].landmass;
  chronicle.record({
    year: sim.year, type: bySea ? 'voyage' : 'split', people, actors: [parent.id, child.id], cells: [parent.capital, best.id],
    causes: [{ kind: 'condition', key: reason, value: reason === 'band_too_large' ? Math.round(pop) : +parent.stats.pressure.toFixed(2) },
             ...(famine && !conflict ? [{ kind: 'event', key: 'famine', eventId: famine.id }] : []),
             ...extraCauses],
    data: { leavers: Math.round(totalPopulation(child)), to: `${best.x},${best.y} ${best.biome}`, overseas,
            landmass: best.landmass, landmassKind: world.landmasses[best.landmass].kind },
  });
  return child;
}

/**
 * Settled societies grow by claiming the best free cell next to their land.
 * Consecutive claims are merged into one 'expansion' event.
 */
export function tryExpand(sim, s) {
  const { world, chronicle } = sim;
  const owned = new Set(s.territory);
  let best = null, bestCap = 0;
  for (const c of territoryCells(s, world)) {
    for (const n of neighbors(world, c)) {
      if (owned.has(n.id) || n.ownerId !== null || !BIOMES[n.biome].habitable) continue;
      const cap = cellCapacity(n, s);
      // Farmers leave the dry steppe to the herders, unless a river makes it worth ploughing
      if ((n.biome === 'steppe' || n.biome === 'desert') && cap < 90) continue;
      if (cap > bestCap) { best = n; bestCap = cap; }
    }
  }
  if (!best || bestCap < 30) return false;
  best.ownerId = s.id;
  s.territory.push(best.id);

  const last = chronicle.lastOf('expansion', s.id);
  if (last && last.data.until >= sim.year - 15) {
    last.data.until = sim.year;
    last.data.gained++;
    last.data.size = s.territory.length;
    last.cells.push(best.id);
  } else {
    chronicle.record({ year: sim.year, type: 'expansion', actors: [s.id], cells: [best.id],
      causes: [{ kind: 'condition', key: 'overpopulation', value: +s.stats.pressure.toFixed(2) }],
      data: { gained: 1, size: s.territory.length, until: sim.year } });
  }
  return true;
}
