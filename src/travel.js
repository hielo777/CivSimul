/**
 * Travel: where a society can get to.
 *
 * By land, people walk from cell to neighbouring land cell — so a strait or a lake stops them.
 * By sea, a society that knows Boats can hop across a couple of ocean cells; one that knows
 * Sailing can cross open water and reach islands and other continents.
 */
import { byId } from './util.js';
import { BIOMES, neighbors } from './world.js';

/** How many ocean cells a society can cross */
export function seaRange(s) {
  const k = s.knowledge;
  if (k.sailing && !k.sailing.suppressed) return 7;
  if (k.boats && !k.boats.suppressed) return 2;
  return 0;
}

/**
 * Land cells reachable from a society's territory.
 * @returns {Map<number, {steps:number, bySea:boolean}>} cell id → how it is reached
 *   (cells reachable both ways are marked as by land)
 */
export function reachable(world, s, landSteps, { sea = true } = {}) {
  const out = new Map();
  const home = s.territory.map(id => world.cells[id]);

  // Over land: breadth-first through habitable land cells
  let frontier = home;
  const seen = new Set(s.territory);
  for (let step = 1; step <= landSteps && frontier.length; step++) {
    const next = [];
    for (const c of frontier) {
      for (const n of neighbors(world, c)) {
        if (seen.has(n.id) || !BIOMES[n.biome].habitable) continue;
        seen.add(n.id);
        out.set(n.id, { steps: step, bySea: false });
        next.push(n);
      }
    }
    frontier = next;
  }

  // Over sea: from the society's coast, through ocean cells, landing on any shore
  const range = sea ? seaRange(s) : 0;
  if (range > 0) {
    let waves = [];
    const wet = new Set();
    for (const c of home) {
      if (!c.coastal) continue;
      for (const n of neighbors(world, c)) if (n.biome === 'ocean' && !wet.has(n.id)) { wet.add(n.id); waves.push(n); }
    }
    for (let step = 1; step <= range && waves.length; step++) {
      const next = [];
      for (const w of waves) {
        for (const n of neighbors(world, w)) {
          if (n.biome === 'ocean') {
            if (!wet.has(n.id)) { wet.add(n.id); next.push(n); }
          } else if (BIOMES[n.biome].habitable && !seen.has(n.id) && !out.has(n.id)) {
            out.set(n.id, { steps: step, bySea: true });
          }
        }
      }
      waves = next;
    }
  }
  return out;
}

/**
 * Societies a society can reach by sea (for trade and contact). Land neighbours are handled
 * separately by relations.neighborSocieties.
 */
export function seaNeighbors(sim, s) {
  if (seaRange(s) === 0) return [];
  const ids = new Set();
  for (const [id, how] of reachable(sim.world, s, 0)) {
    const owner = sim.world.cells[id].ownerId;
    if (how.bySea && owner !== null && owner !== s.id) ids.add(owner);
  }
  return [...ids].map(id => byId(sim, id)).filter(x => x && !x.extinct);
}
