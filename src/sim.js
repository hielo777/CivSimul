/** The simulation state and the yearly loop that connects all systems */
import { unionsPhase } from './unions.js';
import { peoplesPhase } from './peoples.js';
import { hordesPhase } from './hordes.js';
import { schismPhase } from './schisms.js';
import { citiesPhase } from './cities.js';
import { diplomacyPhase } from './diplomacy.js';
import { diseasePhase } from './disease.js';
import { ordersPhase } from './orders.js';
import { orderOf } from './orderTypes.js';
import { tradePhase } from './trade.js';
import { reachable } from './travel.js';
import { mulberry32 } from './config.js';
import { BIOMES, createWorld, dist } from './world.js';
import { TECH } from './tech.js';
import { canDiscover, cellCapacity, createSociety, demographyYear, rangeCapacity, recoverLand, setNomadRange, territoryCells, totalPopulation, updateCapacity, updateLand, updateStores } from './society.js';
import { Chronicle } from './chronicle.js';
import { watch } from './deeds.js';
import { livesPhase } from './lives.js';
import { checkExtinction, isAncestorOrSelf } from './relations.js';
import { tryExpand, trySplit } from './growth.js';
import { rollDisasters } from './disasters.js';
import { handleUnrest, updateHappiness } from './unrest.js';
import { conflictPhase } from './conflict.js';
import { createIndividual, individualsPhase, leadershipMood, livingWith } from './individuals.js';

export function step(sim, years) {
  const { world, chronicle, rng } = sim;
  watch(sim); // credit people in the events this sim records (deeds.js)
  for (let y = 0; y < years; y++) {
    sim.year++;
    recoverLand(world);
    rollDisasters(sim);

    // Snapshot: societies founded this year start acting next year
    for (const s of sim.societies.filter(x => !x.extinct)) {
      if (s.extinct) continue; // may have ended earlier this year
      updateCapacity(s, world);
      updateStores(s);
      const before = totalPopulation(s);
      const { deaths } = demographyYear(s);
      updateLand(s, world);

      // --- Famine: deaths clearly above normal. An ongoing famine extends its existing event.
      if (s.stats.hunger > 1.05 && deaths > before * 0.06) {
        s.stats.shock += Math.min(0.3, deaths / before);
        const last = chronicle.lastOf('famine', s.id);
        const ongoing = last && last.data.until >= sim.year - 2 ? last : null;
        const soilBad = territoryCells(s, world).some(c => c.soil.current < c.soil.base * 0.6);
        const drought = territoryCells(s, world).some(c => c.effects.drought > 0);
        if (ongoing) {
          ongoing.data.deaths += Math.round(deaths);
          ongoing.data.until = sim.year;
          if (soilBad && !ongoing.causes.some(c => c.key === 'soil_depletion'))
            ongoing.causes.push({ kind: 'condition', key: 'soil_depletion' });
        } else {
          const droughtEv = drought ? chronicle.lastOf('disaster', s.id, sim.year - 6) : null;
          chronicle.record({
            year: sim.year, type: 'famine', actors: [s.id], cells: [s.capital],
            causes: [{ kind: 'condition', key: 'overpopulation', value: +s.stats.pressure.toFixed(2) },
                     ...(s.knowledge.pottery && s.lifestyle === 'settled' ? [{ kind: 'condition', key: 'empty_granaries' }] : []),
                     ...(soilBad ? [{ kind: 'condition', key: 'soil_depletion' }] : []),
                     ...(droughtEv ? [{ kind: 'event', key: 'drought', eventId: droughtEv.id }] : [])],
            data: { deaths: Math.round(deaths), until: sim.year },
          });
        }
      }

      // --- Discovery. A living inventor doubles the chance; in a society of 150+ people
      // a discovery made without one has an even chance of being credited to a new inventor.
      let inventor = livingWith(sim, s, 'inventor');
      for (const tagId of Object.keys(TECH)) {
        if (!canDiscover(s, world, tagId, sim)) continue;
        const pop = totalPopulation(s);
        const chance = TECH[tagId].discovery * (0.5 + s.traits.curious) * Math.log10(Math.max(pop, 10)) *
                       (inventor ? 2 : 1) * (s.knowledge.writing ? 1.25 : 1) * orderOf(s).discovery *
                       (s.stats.works?.library ? 1.15 : 1) * // a great library
                       (1 + (s.stats.inspiration || 0)); // patrons, sages and their books (lives.js)
        if (rng() < chance) {
          s.knowledge[tagId] = { acquired: sim.year, source: 'invented', fromId: null, retention: 1, suppressed: false };
          if (!inventor && pop >= 150 && rng() < 0.5) inventor = createIndividual(sim, s, 'inventor');
          if (inventor) inventor.tally.discoveries++;
          chronicle.record({ year: sim.year, type: 'discovery', actors: [s.id], cells: [s.capital],
            people: inventor ? [inventor.id] : [], data: { tag: tagId, inventor: inventor ? inventor.id : null } });
        }
      }

      // From the first year with writing, a people keeps written records (see perspective.js)
      if (s.knowledge.writing && s.memory.literateSince == null) s.memory.literateSince = sim.year;

      // --- Knowledge loss: too few people to keep a skill alive.
      // Loss only starts well below minPop, so normal fluctuations don't erase skills.
      // Skills lost in the same year are grouped into one event.
      const pop = totalPopulation(s);
      const lost = [];
      for (const [tagId, k] of Object.entries(s.knowledge)) {
        const fade = s.knowledge.writing ? 0.05 : 0.1; // written records slow forgetting
        k.retention = pop < TECH[tagId].minPop * 0.6 ? k.retention - fade : Math.min(1, k.retention + 0.05);
        if (k.retention <= 0) { delete s.knowledge[tagId]; lost.push(tagId); }
      }
      if (lost.length) {
        const famine = chronicle.lastOf('famine', s.id, sim.year - 20);
        const recentSplit = s.parentId && s.foundedYear > sim.year - 30;
        chronicle.record({
          year: sim.year, type: 'knowledge_lost', actors: [s.id], data: { tags: lost },
          causes: [{ kind: 'condition', key: recentSplit ? 'too_few_people_after_split' : 'population_decline', value: Math.round(pop) },
                   ...(famine ? [{ kind: 'event', key: 'famine', eventId: famine.id }] : [])],
        });
      }

      // --- Settlement: nomads with agriculture settle once farming pays off
      if (s.lifestyle === 'nomadic' && s.knowledge.agriculture) {
        const c = world.cells[s.capital];
        if (cellCapacity(c, s) > 150) {
          s.lifestyle = 'settled';
          // Keep the camp cell plus farmable neighbours; release the rest of the range
          for (const id of s.territory) if (id !== c.id && cellCapacity(world.cells[id], s) < 100) world.cells[id].ownerId = null;
          s.territory = s.territory.filter(id => world.cells[id].ownerId === s.id);
          // Link to the discovery of agriculture, made by this society or an ancestor
          const found = chronicle.events.find(e => e.type === 'discovery' && e.data.tag === 'agriculture' &&
                                                   isAncestorOrSelf(sim, e.actors[0], s.id));
          chronicle.record({ year: sim.year, type: 'settlement', actors: [s.id], cells: [c.id],
            causes: [found ? { kind: 'event', key: 'agriculture', eventId: found.id }
                           : { kind: 'condition', key: 'agriculture' }] });
        }
      }

      // --- Migration: only when a clearly better place is in reach. Nomads look 2 cells away;
      // settled societies only move if they hold a single cell (larger ones expand instead).
      // Recently abandoned cells are avoided, which prevents moving back and forth.
      const patience = s.lifestyle === 'nomadic' ? 3 : 10;
      if (s.stats.yearsUnderPressure >= patience && (s.lifestyle === 'nomadic' || s.territory.length === 1)) {
        const here = world.cells[s.capital];
        const reach = s.lifestyle === 'nomadic' ? 2 : 1;
        const recentlyLeft = s.memory.abandoned;
        // Whole peoples migrate on foot: land paths only, from the current camp
        const routes = reachable(world, { ...s, territory: [here.id] }, reach, { sea: false });
        const options = [...routes.keys()].map(id => world.cells[id]).filter(c =>
          c.effects.devastated === 0 && (c.ownerId === null || c.ownerId === s.id) &&
          !(recentlyLeft[c.id] > sim.year - 50));
        const score = c => (s.lifestyle === 'nomadic' ? rangeCapacity(c, s, world) : cellCapacity(c, s));
        const best = options.sort((a, b) => score(b) - score(a))[0];
        if (best && score(best) > score(here) * 1.25) {
          const famine = chronicle.lastOf('famine', s.id, sim.year - 10);
          recentlyLeft[here.id] = sim.year;
          s.capital = best.id;
          if (s.lifestyle === 'nomadic') setNomadRange(s, world);
          else { here.ownerId = null; best.ownerId = s.id; s.territory = [best.id]; }
          s.stats.yearsUnderPressure = 0;
          chronicle.record({
            year: sim.year, type: 'migration', actors: [s.id], cells: [here.id, best.id],
            causes: [{ kind: 'condition', key: 'overpopulation', value: +s.stats.pressure.toFixed(2) },
                     ...(famine ? [{ kind: 'event', key: 'famine', eventId: famine.id }] : [])],
            data: { from: `${here.x},${here.y} ${here.biome}`, to: `${best.x},${best.y} ${best.biome}` },
          });
        }
      }

      // --- Growth: settled societies claim land next door; when they can't (or for nomads),
      // lasting pressure makes a group leave. Nomad bands also split when they get too big.
      let grew = false;
      if (s.lifestyle === 'settled' && s.stats.pressure > 0.8 && rng() < 0.25) grew = tryExpand(sim, s);
      if (!grew && s.stats.yearsUnderPressure >= patience + 5 && rng() < 0.12) {
        trySplit(sim, s, 'overpopulation');
      } else if (s.lifestyle === 'nomadic' && totalPopulation(s) > 500 && rng() < 0.02) {
        trySplit(sim, s, 'band_too_large');
      }

      // --- Happiness and unrest (secession, dissolution, factions leaving)
      updateHappiness(s, leadershipMood(sim, s));
      s.traits.martial += (0.25 - s.traits.martial) * 0.003; // martial fervour fades without new victories
      s.stats.weariness = (s.stats.weariness || 0) * 0.95;      // war weariness fades (half-life ~14 years)
      // A coastal people with boats turns to the sea; landlocked ones forget it
      const seaward = (s.knowledge.boats || s.knowledge.sailing) && territoryCells(s, world).some(c => c.coastal);
      s.traits.seafaring += ((seaward ? (s.knowledge.sailing ? 0.7 : 0.4) : 0) - s.traits.seafaring) * 0.01;

      // --- Colonisation: seafaring societies under pressure send settlers overseas
      if (!s.extinct && s.knowledge.sailing && s.stats.pressure > 0.9 &&
          rng() < 0.02 * (0.3 + s.traits.seafaring) * (0.5 + s.traits.mercantile)) {
        trySplit(sim, s, 'colonization');
      }
      handleUnrest(sim, s);
      checkExtinction(sim, s);
    }

    tradePhase(sim);
    diseasePhase(sim);
    individualsPhase(sim);
    livesPhase(sim);
    schismPhase(sim);
    hordesPhase(sim);
    ordersPhase(sim);
    peoplesPhase(sim);
    unionsPhase(sim);
    diplomacyPhase(sim);
    conflictPhase(sim);
    for (const s of sim.societies) checkExtinction(sim, s);
    citiesPhase(sim);

    // Relations fade: kinship over generations (half-life ~230 y), grudges faster (~70 y)
    for (const rel of Object.values(sim.relations)) {
      rel.kinship *= 0.997;
      for (const k of Object.keys(rel.grievance)) rel.grievance[k] *= 0.99;
      rel.trust += (0.4 - rel.trust) * 0.003; // trust slowly returns to neutral unless renewed
    }
    if (sim.year % 10 === 0) takeCensus(sim);
  }
}

/**
 * A world census every 10 years, for the history book: how many peoples and souls, and who is strongest.
 * Uses no randomness, so it never changes what happens.
 */
export function takeCensus(sim) {
  const alive = sim.societies.filter(s => !s.extinct);
  const realms = alive.filter(s => s.lifestyle === 'settled').sort((a, b) => b.territory.length - a.territory.length || a.id - b.id)
    .map(s => [s.id, s.territory.length, Math.round(totalPopulation(s))]);
  sim.census.push({ year: sim.year, pop: Math.round(alive.reduce((t, s) => t + totalPopulation(s), 0)),
    peoples: alive.length, realms });
}

/**
 * The whole simulation state. Everything in it is plain data, except the random generator and the
 * chronicle's class, so it can be saved as JSON (save.js).
 * @typedef {Object} Sim
 * @property {number} seed       the seed it was created from
 * @property {Object} options    map size and world settings it was created with
 * @property {number} year
 * @property {Object} world
 * @property {Society[]} societies   includes ended ones, so history can still name them
 * @property {Object<string, Relation>} relations
 * @property {Chronicle} chronicle
 * @property {number} nextSocietyId
 * @property {Individual[]} individuals  everyone who ever lived (index = id - 1)
 * @property {Individual[]} living
 * @property {Dynasty[]} dynasties
 * @property {Faith[]} faiths
 * @property {Object[]} cities     every city that ever stood (cities.js)
 * @property {Object[]} census     every 10 years: {year, pop, peoples, realms:[[id, cells, pop]] largest first}
 * @property {() => number} rng
 */
/**
 * @param {number} seed
 * @param {{width?:number, height?:number, world?:Object}} [opts]  map size and world-generation overrides (see WORLD_DEFAULTS)
 */
export function createSim(seed, { width = 48, height = 30, world: worldOptions = {} } = {}) {
  const rng = mulberry32(seed);
  const world = createWorld(width, height, rng, worldOptions);
  // The first band starts somewhere welcoming: a temperate river valley, chosen at random among the best
  const welcoming = world.cells
    .filter(c => BIOMES[c.biome].habitable && c.river && c.temperature > 0.35 && c.temperature < 0.85 &&
                 ['grassland', 'forest', 'wetland', 'steppe'].includes(c.biome))
    .sort((a, b) => (b.soil.base + b.freshWater + b.resources.game) - (a.soil.base + a.freshWater + a.resources.game))
    .slice(0, 10);
  const start = welcoming.length ? welcoming[Math.floor(rng() * welcoming.length)]
                                 : world.cells.find(c => BIOMES[c.biome].habitable);
  const s = createSociety({ id: 1, year: 0, cellId: start.id, rng });
  setNomadRange(s, world);
  const sim = { seed, options: { width, height, world: worldOptions }, year: 0, world, societies: [s], relations: {}, chronicle: new Chronicle(), nextSocietyId: 2, rng,
                individuals: [], living: [], dynasties: [], faiths: [], census: [], cities: [] };
  watch(sim);
  takeCensus(sim);
  sim.chronicle.record({ year: 0, type: 'founding', actors: [s.id], cells: [start.id],
    data: { population: Math.round(totalPopulation(s)) } });
  return sim;
}
