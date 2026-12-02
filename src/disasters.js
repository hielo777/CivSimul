/** Natural disasters */
import { reachable } from './travel.js';
import { byId, randInt } from './util.js';
import { BIOMES, dist } from './world.js';
import { setNomadRange } from './society.js';
import { endSociety, killFraction } from './relations.js';
import { homeScore } from './growth.js';

/**
 * Each land cell rolls each hazard every year: chance = cell.hazards[kind] * scale.
 * radius: cells around the centre that are hit. lethality: share of people killed in hit cells.
 */
export const DISASTERS = {
  drought:    { label: 'A drought',            scale: 0.012, radius: 2, lethality: 0,    duration: [3, 6] },
  flood:      { label: 'A flood',              scale: 0.05, radius: 0, lethality: 0.06 },
  storm:      { label: 'A great storm',        scale: 0.04, radius: 1, lethality: 0.03, coastalOnly: true },
  earthquake: { label: 'An earthquake',        scale: 0.15, radius: 1, lethality: 0.08 },
  volcano:    { label: 'A volcanic eruption',  scale: 0.15, radius: 1, lethality: 0.08, centreLethality: 0.6, devastate: [15, 40] },
};

export function rollDisasters(sim) {
  for (const c of sim.world.cells) {
    if (c.biome === 'ocean') continue;
    for (const [kind, d] of Object.entries(DISASTERS)) {
      if (sim.rng() < c.hazards[kind] * d.scale) applyDisaster(sim, kind, c);
    }
  }
}

export function applyDisaster(sim, kind, centre) {
  const { world, rng, chronicle } = sim;
  const d = DISASTERS[kind];
  const area = world.cells.filter(c => c.biome !== 'ocean' && dist(c, centre) <= d.radius && (!d.coastalOnly || c.coastal));
  const hitBySociety = new Map();
  for (const c of area) {
    if (kind === 'drought') c.effects.drought = Math.max(c.effects.drought, randInt(rng, d.duration));
    if (c.ownerId !== null) {
      if (!hitBySociety.has(c.ownerId)) hitBySociety.set(c.ownerId, []);
      hitBySociety.get(c.ownerId).push(c);
    }
  }
  let devastated = false;
  if (d.devastate) {
    centre.effects.devastated = randInt(rng, d.devastate);
    centre.soil.current = 0.05;
    centre.soil.base = Math.min(1, centre.soil.base + 0.15); // volcanic soil is fertile — later
    devastated = true;
  }
  if (!hitBySociety.size) return null; // nobody lives there: not recorded in history

  const deaths = {};
  let significant = devastated;
  for (const [id, cells] of hitBySociety) {
    const s = byId(sim, id);
    if (!s || s.extinct) continue;
    const share = cells.length / s.territory.length; // rough share of people living in the hit area
    if (kind === 'drought' && share >= 0.5) significant = true; // only droughts covering most of a society's land are history
    let lethality = d.lethality * share * (0.5 + rng());
    if (d.centreLethality && cells.includes(centre)) lethality += d.centreLethality / s.territory.length;
    const killed = killFraction(s, lethality);
    deaths[id] = Math.round(killed);
    s.stats.shock += Math.min(0.4, lethality * 2) + (kind === 'drought' ? 0.05 : 0);
    if (lethality > 0.02) significant = true;
  }
  if (!significant) return null;

  const evId = chronicle.record({
    year: sim.year, type: 'disaster', actors: [...hitBySociety.keys()], cells: [centre.id],
    data: { kind, deaths, devastated },
  });
  if (devastated && centre.ownerId !== null) loseCell(sim, byId(sim, centre.ownerId), centre, evId);
  return evId;
}

/** A society loses a cell it can no longer live on. If that was its only home it must flee or end. */
export function loseCell(sim, s, cell, causeEventId) {
  const { world } = sim;
  cell.ownerId = null;
  s.territory = s.territory.filter(id => id !== cell.id);
  if (s.capital !== cell.id) return;
  if (s.territory.length) { s.capital = s.territory[0]; return; }
  // Homeless: look for refuge nearby
  // Where can they flee? (land within 4 steps of the lost home, or over water if they have boats)
  const routes = reachable(world, { ...s, territory: [cell.id] }, 4);
  const refuge = world.cells
    .filter(c => c.ownerId === null && c.effects.devastated === 0 && routes.has(c.id))
    .sort((a, b) => homeScore(b, s, world) - homeScore(a, s, world))[0];
  if (refuge) {
    s.capital = refuge.id;
    s.lifestyle = 'nomadic';
    setNomadRange(s, world);
    sim.chronicle.record({ year: sim.year, type: 'refuge', actors: [s.id], cells: [cell.id, refuge.id],
      causes: [{ kind: 'event', key: 'disaster', eventId: causeEventId }],
      data: { to: `${refuge.x},${refuge.y} ${refuge.biome}` } });
  } else {
    sim.chronicle.record({ year: sim.year, type: 'extinction', actors: [s.id],
      causes: [{ kind: 'event', key: 'disaster', eventId: causeEventId }] });
    endSociety(sim, s, 'disaster');
  }
}
