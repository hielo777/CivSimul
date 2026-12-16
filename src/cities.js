/**
 * Cities and great works.
 *
 *  - A city grows at the capital of a settled people of 2,000+ that has farmed for 50 years. Large
 *    realms grow more cities, one for every 20 provinces, in their richest provinces.
 *  - Cities are places, not peoples: they keep their names and monuments when the land changes hands,
 *    and fall into ruin when their land is abandoned.
 *  - Great works: a prosperous, well-governed realm of 2,000+ builds monuments in its cities, most
 *    often under an ambitious ruler. Each kind has an effect for whoever holds the city (WORKS).
 *    Building costs the people toil, and lends the government glory.
 *  - Sack: a city taken by war may be sacked: walls thrown down, libraries burned, palaces looted,
 *    temples of another faith desecrated.
 */
import { byId } from './util.js';
import { cellCapacity, makeName, totalPopulation } from './society.js';
import { dist } from './world.js';
import { adjustLegitimacy } from './orderTypes.js';
import { currentRuler } from './individuals.js';

/** The kinds of great works: what a builder needs, what they are called, what they do */
export const WORKS = {
  walls:   { needs: s => !!s.knowledge.copperWorking, name: city => `the Walls of ${city}`,
             about: 'defenders fight a quarter harder', ruin: 'thrown down', chance: 0.7 },
  temple:  { needs: s => !!s.faithId, name: city => `the Great Temple of ${city}`,
             about: 'the faith spreads faster; the government is more secure', ruin: 'desecrated', chance: 0.5 },
  palace:  { needs: (s, ruler) => !!ruler && ['monarchy', 'empire', 'military'].includes(s.order.type), name: (city, ruler) => `the Palace of ${ruler.name}`,
             about: 'the government is more secure', ruin: 'looted', chance: 0.4 },
  library: { needs: s => !!s.knowledge.writing, name: city => `the Great Library of ${city}`,
             about: 'discoveries come faster', ruin: 'burned', chance: 0.35 },
  harbour: { needs: (s, ruler, cell) => !!s.knowledge.sailing && cell.coastal, name: city => `the Great Harbour of ${city}`,
             about: 'the fleet is a third stronger', ruin: 'burned', chance: 0.2 },
};

const standing = (c, year = Infinity) => c.works.filter(w => w.year <= year && (w.destroyed == null || w.destroyed > year));

/** A society's cities (standing, held by it) */
export const citiesOf = (sim, s) => (sim.cities || []).filter(c => c.ruined == null && c.ownerId === s.id);

function cityName(sim, s) {
  let name;
  do { name = makeName(s.language, sim.rng); } while ((sim.cities || []).some(c => c.name === name) || sim.societies.some(x => x.name === name));
  return name;
}

function foundCity(sim, s, cell, capital) {
  const first = !sim.cities.length;
  const city = { id: sim.cities.length + 1, name: cityName(sim, s), cellId: cell.id, founded: sim.year, foundedBy: s.id,
                 ownerId: s.id, works: [], ruined: null };
  sim.cities.push(city);
  sim.chronicle.record({ year: sim.year, type: 'city_founded', actors: [s.id], cells: [cell.id],
    causes: [{ kind: 'condition', key: capital ? 'growing_capital' : 'great_realm', value: capital ? Math.round(totalPopulation(s)) : s.territory.length }],
    data: { city: city.name, cityId: city.id, capital, first } });
}

/** Was this city taken by force this year? (a war won by its new owner, or a conquest) */
function takenBy(sim, newOwner, oldOwner) {
  const ev = sim.chronicle.events;
  for (let i = ev.length - 1; i >= 0 && ev[i].year === sim.year; i--) {
    const e = ev[i];
    if (e.type === 'conquest' && e.actors[0] === newOwner && e.actors[1] === oldOwner) return e;
    if (e.type === 'war' && e.data.winner === newOwner && e.actors.includes(oldOwner) && (e.data.cellsTaken || 0) > 0) return e;
  }
  return null;
}

function changeHands(sim, city, newOwner) {
  const oldOwner = city.ownerId;
  city.ownerId = newOwner;
  const by = takenBy(sim, newOwner, oldOwner);
  if (!by || sim.rng() >= 0.5) return; // taken whole, or passed on in peace
  const w = byId(sim, newOwner), l = byId(sim, oldOwner);
  const destroyed = [];
  for (const work of standing(city)) {
    const kind = WORKS[work.type];
    const foreignTemple = work.type === 'temple' && w.faithId !== l?.faithId;
    if (work.type === 'temple' && !foreignTemple) continue; // a temple of the victors' own faith is spared
    if (sim.rng() < kind.chance) { work.destroyed = sim.year; destroyed.push({ type: work.type, name: work.name }); }
  }
  sim.chronicle.record({ year: sim.year, type: 'sack', actors: [newOwner, oldOwner], cells: [city.cellId],
    causes: [{ kind: 'event', key: by.type, eventId: by.id }],
    data: { city: city.name, cityId: city.id, destroyed, works: standing(city).length } });
}

export function citiesPhase(sim) {
  const { rng, world, chronicle } = sim;
  sim.cities ||= [];

  // Cities follow the land: new owners, or ruin when the land is abandoned
  for (const c of sim.cities) {
    if (c.ruined != null) continue;
    const cell = world.cells[c.cellId];
    if (cell.ownerId === null || cell.effects.devastated > 0) {
      c.ruined = sim.year;
      chronicle.record({ year: sim.year, type: 'city_ruined', actors: [c.ownerId], cells: [c.cellId],
        causes: [{ kind: 'condition', key: cell.effects.devastated > 0 ? 'devastation' : 'abandoned' }],
        data: { city: c.name, cityId: c.id, works: standing(c).map(w => w.name) } });
      continue;
    }
    if (cell.ownerId !== c.ownerId) changeHands(sim, c, cell.ownerId);
  }

  for (const s of sim.societies) {
    if (s.extinct || s.lifestyle !== 'settled') continue;
    s.memory.settledYear ??= sim.year;
    const pop = totalPopulation(s);
    const mine = citiesOf(sim, s);
    const isCity = id => sim.cities.some(c => c.ruined == null && c.cellId === id);

    // A city grows at the capital; great realms grow more, in their richest provinces
    if (!isCity(s.capital) && pop >= 2000 && sim.year - s.memory.settledYear >= 50) {
      foundCity(sim, s, world.cells[s.capital], true);
    } else if (mine.length && mine.length < 1 + Math.floor(s.territory.length / 20) && rng() < 0.02) {
      const spots = s.territory.map(id => world.cells[id])
        .filter(cell => sim.cities.every(c => c.ruined != null || dist(world.cells[c.cellId], cell) > 3))
        .sort((a, b) => cellCapacity(b, s) - cellCapacity(a, s) || a.id - b.id);
      if (spots.length) foundCity(sim, s, spots[0], false);
    }

    // Great works: prosperous, well-governed realms build in their cities
    const L = s.order?.legitimacy ?? 0.5;
    if (!mine.length || pop < 2000 || s.happiness < 0.4 || L < 0.4 || s.stats.pressure > 1.05) continue;
    const ruler = currentRuler(sim, s);
    const p = 0.012 * (ruler ? 0.5 + ruler.traits.ambition : 0.8) * (s.order.type === 'empire' ? 1.5 : 1);
    if (rng() >= p) continue;
    const options = [];
    for (const c of mine) for (const [type, k] of Object.entries(WORKS)) {
      if (standing(c).some(w => w.type === type)) continue;
      if (k.needs(s, ruler, world.cells[c.cellId])) options.push([c, type]);
    }
    if (!options.length) continue;
    const [city, type] = options[Math.floor(rng() * options.length)];
    const name = WORKS[type].name(city.name, ruler);
    const first = !sim.cities.some(c => c.works.some(w => w.type === type));
    city.works.push({ type, name, year: sim.year, by: s.id, builderId: ruler?.id ?? null, destroyed: null });
    s.happiness = Math.max(0, s.happiness - 0.04); // toil
    adjustLegitimacy(s, 0.05);                       // and glory
    chronicle.record({ year: sim.year, type: 'great_work', actors: [s.id], people: ruler ? [ruler.id] : [], cells: [city.cellId],
      causes: [{ kind: 'condition', key: 'prosperity' }, ...(ruler && ruler.traits.ambition > 0.7 ? [{ kind: 'condition', key: 'ambitious_ruler' }] : [])],
      data: { city: city.name, cityId: city.id, work: type, name, first, builder: ruler?.id ?? null } });
  }

  // What each society's cities give it (read by conflict, orders, faith, discovery and fleets)
  for (const s of sim.societies) if (!s.extinct) s.stats.works = {};
  for (const c of sim.cities) {
    if (c.ruined != null) continue;
    const s = byId(sim, c.ownerId);
    if (!s || s.extinct) continue;
    for (const w of standing(c)) s.stats.works[w.type] = (s.stats.works[w.type] || 0) + 1;
  }
}

/** Cities standing in a given year, with the works standing then (for the viewer) */
export function citiesAt(sim, year) {
  return (sim.cities || []).filter(c => c.founded <= year && (c.ruined == null || c.ruined > year))
    .map(c => ({ id: c.id, name: c.name, cellId: c.cellId, works: standing(c, year).map(w => w.name) }));
}
