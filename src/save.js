/**
 * Save and load: a whole world as plain JSON, to keep, share, or carry on later.
 *
 * A loaded world carries on exactly as if it had never stopped: saved in year 300, loaded and run
 * on to 600, it has the same history as a world run straight to 600 (checked in tests/run.js).
 * The file holds everything: the map, every society, person, faith, city and event, and the
 * random generator's position.
 *
 * Format (version 1), a JSON object:
 *   format: 'civ-simul', version: 1, seed, year, rng (the generator's state),
 *   state: the sim itself, with `living` as person ids and the chronicle as {events, nextId}
 * plus anything the caller adds (the viewer adds its map snapshots under `viewer`).
 * Files are usually gzipped (.civ): demo.js reads and writes them in Node, the viewer in the browser.
 * Loading accepts the plain JSON too.
 */
import { Chronicle } from './chronicle.js';
import { mulberry32 } from './config.js';
import { watch } from './deeds.js';

export const SAVE_VERSION = 1;

/** The world as a plain object, ready for JSON.stringify. `extra` adds fields of your own. */
export function saveSim(sim, extra = {}) {
  const { rng, living, chronicle, ...rest } = sim;
  if (typeof rng?.state !== 'function') throw new Error("this world's random generator can't be saved");
  return {
    ...extra,
    format: 'civ-simul', version: SAVE_VERSION, seed: sim.seed ?? null, year: sim.year, rng: rng.state(),
    state: { ...rest, living: living.map(p => p.id), chronicle: { events: chronicle.events, nextId: chronicle.nextId } },
  };
}

/** The world as a JSON string */
export const serializeSim = (sim, extra) => JSON.stringify(saveSim(sim, extra));

/** A world from a save (the object, or its JSON string), ready to step on */
export function loadSim(data) {
  if (typeof data === 'string') data = JSON.parse(data);
  if (data?.format !== 'civ-simul' || !data.state) throw new Error('this is not a Civ Simul save');
  if (!(data.version <= SAVE_VERSION)) throw new Error(`this save was made by a newer version (format ${data.version}); this one reads up to ${SAVE_VERSION}`);
  const s = data.state;
  const sim = { ...s, rng: mulberry32(data.rng) };
  sim.chronicle = Object.assign(new Chronicle(), s.chronicle);
  sim.living = s.living.map(id => sim.individuals[id - 1]); // the same people, not copies
  watch(sim);
  return sim;
}
