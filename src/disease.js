/**
 * Epidemics.
 *
 * Every society has a disease load and an immunity (both 0–1):
 *   - load grows with farming, herding (animals pass diseases to people), crowding and trade
 *   - immunity is built by exposure: living with a heavy load for generations, and surviving epidemics
 *
 * Outbreaks start where the load is high. An epidemic carries the strength of the society it came
 * from and travels along land borders and trade routes (sea routes included). How deadly it is to
 * each new society depends on the gap between the epidemic's strength and that society's immunity:
 * a people that has never lived with such diseases — "virgin soil", like the Americas after 1492 —
 * can lose a third of its population, while one that has lived with them loses little.
 */
import { AGE_BANDS } from './config.js';
import { byId, clamp01, randInt } from './util.js';
import { makeName, totalPopulation } from './society.js';
import { neighborSocieties } from './relations.js';
import { adjustLegitimacy } from './orderTypes.js';

/**
 * @typedef {Object} Epidemic
 * @property {number} id
 * @property {string} name        e.g. 'the Ashri fever'
 * @property {number} originId    society where it broke out
 * @property {number} year
 * @property {number} strength    0–1, from the origin's disease load
 * @property {number[]} reached   societies it has reached
 * @property {number} deaths
 */

const KINDS = ['fever', 'plague', 'pox', 'sickness', 'flux', 'sweat'];
const SPREAD = 0.08;    // yearly chance to pass to each contact (before insularity)
const MINOR = 0.03;     // an arrival that kills less than this share is kept in the data but not told as history
const DURATION = [3, 7]; // years an epidemic rages in one society

/** Disease load and immunity drift each year */
function updateHealth(s, world) {
  const h = s.health;
  const k = s.knowledge;
  const crowding = Math.min(1, totalPopulation(s) / Math.max(1, s.territory.length) / 400);
  const target = clamp01((k.agriculture ? 0.25 : 0) + (k.animalHusbandry ? 0.3 : 0) + crowding * 0.3 +
                         Math.min(0.15, (s.stats.tradePartners || 0) * 0.03));
  h.load += (target - h.load) * 0.01;
  // Generations of living with diseases build resistance toward (most of) the load
  h.immunity += (h.load * 0.85 - h.immunity) * 0.004;
}

/** Deaths from one year of an epidemic, falling hardest on children and the old */
function sicken(s, rate) {
  let killed = 0;
  for (const sex of ['female', 'male']) {
    for (let i = 0; i < AGE_BANDS; i++) {
      const r = Math.min(0.9, rate * (i < 2 ? 1.4 : i > 11 ? 1.8 : 1));
      const k = s.cohorts[sex][i] * r;
      s.cohorts[sex][i] -= k;
      killed += k;
    }
  }
  return killed;
}

/** Bring an epidemic to a society (from `sourceId`, or null where it broke out) */
function infect(sim, s, epi, sourceId) {
  const gap = epi.strength - s.health.immunity;
  const lethality = clamp01(epi.strength * 0.35 * clamp01(gap + 0.25)); // share of people it will kill
  const years = randInt(sim.rng, DURATION);
  s.epidemic = { id: epi.id, yearsLeft: years, rate: 1 - Math.pow(1 - lethality, 1 / years), deaths: 0 };
  epi.reached.push(s.id);
  s.health.seen.push(epi.id);
  if (s.health.seen.length > 20) s.health.seen.shift();
  s.epidemic.eventId = sim.chronicle.record({
    year: sim.year, type: sourceId === null ? 'epidemic' : 'plague', actors: sourceId === null ? [s.id] : [s.id, sourceId],
    cells: [s.capital],
    causes: sourceId === null
      ? [{ kind: 'condition', key: 'disease_load', value: +s.health.load.toFixed(2) }]
      : [{ kind: 'event', key: 'epidemic', eventId: epi.eventId }, { kind: 'condition', key: gap > 0.3 ? 'no_immunity' : 'contact' }],
    data: { epidemicId: epi.id, deaths: 0, share: 0, gap: +gap.toFixed(2) },
  });
}

export function diseasePhase(sim) {
  const { rng, chronicle } = sim;
  sim.epidemics ||= [];
  const active = sim.societies.filter(s => !s.extinct);
  const trade = new Map();
  for (const t of sim.trade || []) {
    (trade.get(t.a) || trade.set(t.a, []).get(t.a)).push(t.b);
    (trade.get(t.b) || trade.set(t.b, []).get(t.b)).push(t.a);
  }

  for (const s of active) updateHealth(s, sim.world);

  // New outbreaks where disease load is high
  for (const s of active) {
    if (s.epidemic || totalPopulation(s) < 300) continue;
    if (rng() >= 0.0008 * s.health.load ** 2) continue;
    const epi = { id: sim.epidemics.length + 1, originId: s.id, year: sim.year, strength: clamp01(s.health.load + rng() * 0.15),
                  name: `the ${makeName(s.language, rng)} ${KINDS[Math.floor(rng() * KINDS.length)]}`, reached: [], deaths: 0 };
    sim.epidemics.push(epi);
    infect(sim, s, epi, null);
    epi.eventId = s.epidemic.eventId;
  }

  // Raging epidemics kill, then spread to neighbours and trade partners
  for (const s of active) {
    const e = s.epidemic;
    if (!e) continue;
    const epi = sim.epidemics[e.id - 1];
    const before = totalPopulation(s);
    const killed = sicken(s, e.rate);
    e.deaths += killed;
    epi.deaths += killed;
    const origin = chronicle.get(epi.eventId);
    origin.data.totalDeaths = Math.round(epi.deaths);
    origin.data.societies = epi.reached.length;
    s.stats.shock += Math.min(0.3, (killed / Math.max(1, before)) * 3);
    adjustLegitimacy(s, -(killed / Math.max(1, before)) * 0.8);
    const ev = chronicle.get(e.eventId);
    ev.data.deaths = Math.round(e.deaths);
    ev.data.share = +(e.deaths / (totalPopulation(s) + e.deaths)).toFixed(2);

    const contacts = new Set([...neighborSocieties(sim, s).map(x => x.id), ...(trade.get(s.id) || [])]);
    for (const id of contacts) {
      const t = byId(sim, id);
      if (!t || t.extinct || t.epidemic || t.health.seen.includes(e.id)) continue;
      if (rng() < SPREAD * (1 - t.traits.insular * 0.5)) infect(sim, t, epi, s.id);
    }

    if (--e.yearsLeft <= 0) {
      // Survivors are somewhat hardened against diseases this strong
      if (epi.strength > s.health.immunity) s.health.immunity += 0.15 * (epi.strength - s.health.immunity);
      if (ev.data.share < MINOR) ev.data.minor = true;
      s.epidemic = null;
    }
  }
}
