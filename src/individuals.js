/**
 * Notable individuals: rulers and dynasties, prophets and faiths, inventors, generals,
 * martyrs, trendsetters and rebels.
 *
 * Individuals don't replace the society-level systems; they tilt them. A curious society
 * produces inventors, a miserable one prophets and rebels, a warlike one generals, and
 * each of them pushes the society further (discoveries, conversions, wars, coups, splits).
 */
import { AGE_BAND_YEARS, AGE_BANDS, BASE_MORTALITY } from './config.js';
import { byId, clamp01, randInt } from './util.js';
import { makeName, totalPopulation } from './society.js';
import { neighborSocieties, recentTroubles } from './relations.js';
import { ORDERS, newOrder, adjustLegitimacy, rulerTitle } from './orderTypes.js';
import { deedEpithet } from './deeds.js';

/**
 * @typedef {Object} Individual
 * @property {number} id            ids start at 1 and match sim.individuals[id - 1]
 * @property {string} name          personal name, from the society's language
 * @property {string|null} epithet  earned at death from deeds or character ('the Conqueror')
 * @property {number} societyId     current society (rebels can lead a breakaway)
 * @property {'ruler'|'chief'|'prophet'|'inventor'|'general'|'martyr'|'trendsetter'|'rebel'|'statesman'} role
 * @property {number} roleSince     year the current role began (a ruler's reign)
 * @property {'female'|'male'} sex
 * @property {number} born
 * @property {number|null} died
 * @property {string|null} death    'natural' | 'battle' | 'martyred' | 'deposed' | 'fell_with_people'
 * @property {{ambition:number, zeal:number, curiosity:number, cruelty:number, charisma:number}} traits  0–1
 * @property {number|null} dynastyId
 * @property {{wars:number, won:number, conquests:number, discoveries:number}} tally  wars led (as general, or as an ambitious ruler)
 * @property {Object<string, number>} [deeds]  counts of everything they did or shaped (deeds.js)
 */

/**
 * @typedef {Object} Dynasty
 * @property {number} id
 * @property {string} name          'House of <founder>'
 * @property {number} founderId
 * @property {number} societyId
 * @property {number} founded
 * @property {number|null} ended
 * @property {number[]} rulers
 */

/**
 * @typedef {Object} Faith
 * @property {number} id
 * @property {string} name
 * @property {number} founderId
 * @property {number} foundedYear
 * @property {number} originId      society where it began
 */

/* ---------- creating, finding and naming people ---------- */

const ROLE_BIAS = {
  ruler:       { ambition: 0.15 },
  chief:       {},
  prophet:     { zeal: 0.4, charisma: 0.3 },
  inventor:    { curiosity: 0.45 },
  general:     { ambition: 0.25, cruelty: 0.15 },
  martyr:      { zeal: 0.4 },
  trendsetter: { charisma: 0.35 },
  rebel:       { ambition: 0.3, charisma: 0.25 },
  statesman:   { charisma: 0.3, curiosity: 0.15 },
};

export function createIndividual(sim, s, role, { age = randInt(sim.rng, [20, 38]), dynastyId = null } = {}) {
  const { rng } = sim;
  const traits = {};
  for (const t of ['ambition', 'zeal', 'curiosity', 'cruelty', 'charisma']) {
    traits[t] = clamp01(rng() * 0.7 + (ROLE_BIAS[role][t] || 0) + (rng() < 0.08 ? 0.25 : 0));
  }
  const ind = {
    id: sim.individuals.length + 1, name: makeName(s.language, rng), epithet: null, societyId: s.id,
    role, roleSince: sim.year, sex: rng() < 0.1 + 0.4 * s.traits.egalitarian ? 'female' : 'male',
    born: sim.year - age, died: null, death: null, traits, dynastyId,
    tally: { wars: 0, won: 0, conquests: 0, discoveries: 0 },
  };
  sim.individuals.push(ind);
  sim.living.push(ind);
  return ind;
}

export const personById = (sim, id) => sim.individuals[id - 1];
export const fullName = ind => (ind.epithet ? `${ind.name} ${ind.epithet}` : ind.name);
export const livingWith = (sim, s, role) => sim.living.find(i => i.societyId === s.id && i.role === role) || null;
export const currentRuler = (sim, s) => (s.rulerId ? personById(sim, s.rulerId) : null);

/** An epithet is earned by deeds first, then by striking character */
function epithetFor(sim, ind) {
  if (!['ruler', 'general'].includes(ind.role)) return null;
  const reign = sim.year - ind.roleSince;
  if (ind.tally.conquests >= 2) return 'the Conqueror';
  const earned = deedEpithet(ind, reign);
  if (earned) return earned;
  if (ind.role === 'ruler' && reign <= 2) return 'the Brief';
  if (ind.role === 'ruler' && reign >= 40) return 'the Old';
  const t = ind.traits;
  const striking = [['cruelty', 'the Cruel'], ['charisma', 'the Beloved'], ['curiosity', 'the Wise'],
                    ['zeal', 'the Pious'], ['ambition', 'the Ambitious']].find(([k]) => t[k] > 0.85);
  return striking ? striking[1] : null;
}

/* ---------- rulers, dynasties and succession ---------- */

function foundDynasty(sim, s, ruler) {
  const d = { id: sim.dynasties.length + 1, name: `House of ${ruler.name}`, founderId: ruler.id,
              societyId: s.id, founded: sim.year, ended: null, rulers: [ruler.id] };
  sim.dynasties.push(d);
  ruler.dynastyId = d.id;
  return d;
}

export function endDynasty(sim, dynastyId) {
  const d = dynastyId && sim.dynasties[dynastyId - 1];
  if (d && d.ended === null) d.ended = sim.year;
}

/**
 * Put someone in power. A new dynasty starts unless they belong to the reigning one.
 * With dynastic: false (a theocracy's high priest) no dynasty is involved; the previous one ends.
 */
export function enthrone(sim, s, ind, { newDynasty = false, dynastic = true } = {}) {
  if (!dynastic) {
    if (s.lastDynastyId) endDynasty(sim, s.lastDynastyId);
    s.lastDynastyId = null;
    Object.assign(ind, { dynastyId: null, role: 'ruler', roleSince: sim.year, societyId: s.id });
    s.rulerId = ind.id;
    return null;
  }
  if (newDynasty || !ind.dynastyId) {
    const prev = s.lastDynastyId;
    if (prev) endDynasty(sim, prev);
    foundDynasty(sim, s, ind);
  } else {
    sim.dynasties[ind.dynastyId - 1].rulers.push(ind.id);
  }
  ind.role = 'ruler';
  ind.roleSince = sim.year;
  ind.societyId = s.id;
  s.rulerId = ind.id;
  s.lastDynastyId = ind.dynastyId;
  return sim.dynasties[ind.dynastyId - 1];
}

/** Ends someone's life and handles what follows (succession for rulers). */
export function killIndividual(sim, ind, cause) {
  if (ind.died !== null) return;
  ind.died = sim.year;
  ind.death = cause;
  sim.living = sim.living.filter(i => i !== ind);
  ind.epithet ||= epithetFor(sim, ind);
  const s = byId(sim, ind.societyId);
  if (!s || s.extinct) { if (ind.role === 'ruler') endDynasty(sim, ind.dynastyId); return; }

  if (ind.role === 'ruler' && s.rulerId === ind.id) onRulerDeath(sim, s, ind);
  if (ind.role === 'prophet') {
    const faith = sim.faiths.find(f => f.founderId === ind.id);
    if (faith) {
      const followers = sim.societies.filter(x => !x.extinct && x.faithId === faith.id).length;
      sim.chronicle.record({ year: sim.year, type: 'prophet_death', actors: [s.id], people: [ind.id],
        data: { faithId: faith.id, followers } });
    }
  }
}

function onRulerDeath(sim, s, ruler) {
  s.rulerId = null;
  const reign = sim.year - ruler.roleSince;
  const notable = reign >= 30 || ruler.tally.won >= 2 || ruler.tally.conquests >= 1 || ruler.death === 'battle';
  const deathId = notable
    ? sim.chronicle.record({ year: sim.year, type: 'ruler_death', actors: [s.id], people: [ruler.id],
        data: { reign, cause: ruler.death, title: rulerTitle(s.order?.type, ruler.sex) } })
    : null;
  succession(sim, s, ruler, deathId);
}

/**
 * Usually an heir quietly takes over. A crisis is likelier with no heir, a child heir,
 * an unhappy society, or an ambitious general or rebel waiting in the wings.
 * A contested crisis leaves a rebel behind, so the unrest system may split the society later.
 */
/** A new reign brings some hope: legitimacy recovers part of the way toward 0.6 */
function renewal(s) {
  if (s.order && s.order.legitimacy < 0.6) s.order.legitimacy += (0.6 - s.order.legitimacy) * 0.3;
}

function succession(sim, s, dead, deathId) {
  const { rng, chronicle } = sim;
  // A theocracy chooses a new high priest: no heirs, and seldom a crisis
  if (s.order?.type === 'theocracy') {
    const priest = createIndividual(sim, s, 'ruler', { age: randInt(rng, [40, 60]) });
    enthrone(sim, s, priest, { dynastic: false });
    renewal(s);
    return;
  }
  const hasHeir = rng() < 0.9;
  // No heir, but a house married into a friendly crown: the throne may pass to it (unions.js)
  if (!hasHeir) {
    const married = (s.memory.marriages || []).map(m => ({ m, p: byId(sim, m.withId) }))
      .find(({ p }) => p && !p.extinct && p.rulerId && ['monarchy', 'empire'].includes(p.order?.type));
    if (married && rng() < 0.7) {
      s.memory.inheritance = { partnerId: married.p.id, marriedYear: married.m.year, deathId, dead: dead.id };
      return;
    }
  }
  const heirAge = randInt(rng, [8, 45]);
  const general = livingWith(sim, s, 'general');
  const rival = general && general.traits.ambition > 0.5 ? general : livingWith(sim, s, 'rebel');
  const crisisChance = (0.02 + (hasHeir ? 0 : 0.5) + (hasHeir && heirAge < 16 ? 0.1 : 0) +
                       (s.happiness < 0.4 ? 0.05 : 0) + (rival ? 0.12 : 0)) * ORDERS[s.order?.type || 'monarchy'].crisis;
  const heir = hasHeir ? createIndividual(sim, s, 'ruler', { age: heirAge, dynastyId: dead.dynastyId }) : null;
  if (heir && rng() >= crisisChance) {
    enthrone(sim, s, heir);
    renewal(s);
    // A strongman's heir rules by birth, not by the sword: military rule becomes a monarchy
    if (s.order?.type === 'military') s.order = newOrder('monarchy', sim.year, 0.5);
    return;
  }

  // --- Crisis
  const claimant = rival || createIndividual(sim, s, 'rebel', { age: randInt(rng, [25, 50]) });
  const usurped = !heir || rng() < (claimant.role === 'general' ? 0.6 : 0.35);
  s.stats.shock += 0.25;
  const causes = [deathId ? { kind: 'event', key: 'death_of_ruler', eventId: deathId }
                          : { kind: 'condition', key: 'death_of_ruler' }];
  if (!heir) causes.push({ kind: 'condition', key: 'no_heir' });
  else if (heirAge < 16) causes.push({ kind: 'condition', key: 'child_heir' });
  if (rival) causes.push({ kind: 'condition', key: claimant.role === 'general' ? 'ambitious_general' : 'rebellion' });

  if (usurped) {
    if (heir) killIndividual(sim, heir, 'deposed');
    const house = enthrone(sim, s, claimant, { newDynasty: true });
    if (s.order) s.order.legitimacy = 0.55; // a new dynasty must earn its right to rule
    chronicle.record({ year: sim.year, type: 'succession_crisis', actors: [s.id], causes,
      people: [dead.id, claimant.id, ...(heir ? [heir.id] : [])],
      data: { outcome: 'usurped', dead: dead.id, claimant: claimant.id, heir: heir?.id ?? null, house: house.name } });
  } else {
    enthrone(sim, s, heir);
    adjustLegitimacy(s, -0.15);
    claimant.role = 'rebel';
    claimant.roleSince = sim.year;
    s.happiness = Math.max(0, s.happiness - 0.15);
    chronicle.record({ year: sim.year, type: 'succession_crisis', actors: [s.id], causes,
      people: [dead.id, heir.id, claimant.id],
      data: { outcome: 'contested', dead: dead.id, claimant: claimant.id, heir: heir.id } });
  }
}

/** A general with a string of victories may overthrow a weak or unpopular ruler */
export function tryCoup(sim, s, general, warId) {
  if (general.died !== null || general.tally.won < 3 || general.id === s.rulerId) return;
  const ruler = currentRuler(sim, s);
  const republic = s.order?.type === 'republic';
  if (!ruler && !republic) return;
  // A weak ruler, an unhappy people or a discredited government invites a coup
  const weak = (ruler && ruler.traits.charisma < 0.4) || s.happiness < 0.45 || (s.order?.legitimacy ?? 1) < 0.4;
  if (!weak || sim.rng() > 0.3 * general.traits.ambition) return;
  if (ruler) {
    s.rulerId = null; // so the deposed ruler's death doesn't trigger a succession
    killIndividual(sim, ruler, 'deposed');
  }
  const from = s.order?.type || 'monarchy';
  const house = enthrone(sim, s, general, { newDynasty: true });
  s.order = newOrder('military', sim.year, 0.65);
  sim.chronicle.record({ year: sim.year, type: 'usurpation', actors: [s.id], people: [general.id, ...(ruler ? [ruler.id] : [])],
    causes: [{ kind: 'event', key: 'victories', eventId: warId }],
    data: { general: general.id, ruler: ruler ? ruler.id : null, won: general.tally.won, house: house.name, from } });
}

/** Leadership and faith shift happiness: charisma lifts, cruelty weighs, a young faith gives hope */
export function leadershipMood(sim, s) {
  // The form of government, and whether people still believe in it
  let mood = ORDERS[s.order?.type || 'band'].happiness + ((s.order?.legitimacy ?? 0.5) - 0.5) * 0.15;
  const ruler = currentRuler(sim, s);
  if (ruler) mood += (ruler.traits.charisma - 0.5) * 0.15 - Math.max(0, ruler.traits.cruelty - 0.5) * 0.2;
  const faith = s.faithId && sim.faiths[s.faithId - 1];
  if (faith && sim.year - faith.foundedYear < 50) mood += 0.05;
  mood += s.stats.glamour || 0; // the lives of its great: feasts and famous loves, or scandals (lives.js)
  return mood;
}

/* ---------- faiths ---------- */

const FAITH_NAMES = ['the Way of', 'the Teachings of', 'the Light of', 'the Covenant of', 'the Path of'];

function foundFaith(sim, s, prophet) {
  const faith = { id: sim.faiths.length + 1, founderId: prophet.id, foundedYear: sim.year, originId: s.id,
                  name: `${FAITH_NAMES[Math.floor(sim.rng() * FAITH_NAMES.length)]} ${prophet.name}` };
  sim.faiths.push(faith);
  const replaces = s.faithId;
  s.faithId = faith.id;
  s.traits.pious = clamp01(s.traits.pious + 0.1);
  s.happiness = clamp01(s.happiness + 0.1);
  s.stats.shock *= 0.5;
  const causes = recentTroubles(sim, s);
  if (s.happiness < 0.45) causes.unshift({ kind: 'condition', key: 'despair', value: +s.happiness.toFixed(2) });
  sim.chronicle.record({ year: sim.year, type: 'faith_founded', actors: [s.id], people: [prophet.id], causes,
    data: { faithId: faith.id, replaces } });
}

/** Faiths spread to neighbours, faster while their prophet lives. Insular societies resist. */
function spreadFaiths(sim) {
  const { rng, chronicle } = sim;
  for (const s of sim.societies) {
    if (s.extinct || !s.faithId) continue;
    const faith = sim.faiths[s.faithId - 1];
    const founder = personById(sim, faith.founderId);
    const preaching = (founder.died === null ? 3 : 1) * (s.stats.works?.temple ? 1.5 : 1); // a great temple draws pilgrims
    for (const t of neighborSocieties(sim, s)) {
      if (t.faithId === s.faithId) continue;
      const p = 0.0025 * (0.3 + s.traits.pious) * preaching * (1 - t.traits.insular * 0.5) * (t.faithId ? 0.5 : 1);
      if (rng() >= p) continue;
      const from = t.faithId;
      t.faithId = s.faithId;
      chronicle.record({ year: sim.year, type: 'conversion', actors: [t.id, s.id],
        data: { faithId: s.faithId, from } });
    }
  }
}

/* ---------- other roles ---------- */

const SHIFTS = [
  ['mercantile', 'trade and markets'], ['seafaring', 'the sea'], ['egalitarian', 'equality'],
  ['curious', 'learning'], ['martial', 'martial glory'], ['pious', 'devotion'], ['insular', 'tradition'],
];

function culturalShift(sim, s, person) {
  const options = SHIFTS.filter(([t]) => t !== 'seafaring' || s.knowledge.boats);
  const [trait, label] = options[Math.floor(sim.rng() * options.length)];
  s.traits[trait] = clamp01(s.traits[trait] + 0.15);
  sim.chronicle.record({ year: sim.year, type: 'cultural_shift', actors: [s.id], people: [person.id],
    data: { trait, label } });
}

/* ---------- the yearly phase ---------- */

export function individualsPhase(sim) {
  const { rng, chronicle } = sim;

  // Ageing and natural death
  for (const ind of [...sim.living]) {
    const s = byId(sim, ind.societyId);
    if (s.extinct) { killIndividual(sim, ind, 'fell_with_people'); continue; }
    const band = Math.min(AGE_BANDS - 1, Math.floor((sim.year - ind.born) / AGE_BAND_YEARS));
    if (rng() < BASE_MORTALITY[band] + (s.stats.pressure > 1.1 ? 0.01 : 0)) killIndividual(sim, ind, 'natural');
  }

  for (const s of sim.societies) {
    if (s.extinct) continue;
    const pop = totalPopulation(s);
    s.stats.commander = livingWith(sim, s, 'general') ? 1.3 : 1;

    // A settled society that grows large enough gets its first ruler and dynasty
    if (!s.rulerId && s.lifestyle === 'settled' && pop >= 400 && s.order?.type === 'chiefdom') {
      const ruler = createIndividual(sim, s, 'ruler', { age: randInt(rng, [25, 45]) });
      const house = enthrone(sim, s, ruler, { newDynasty: true });
      s.order = newOrder('monarchy', sim.year, 0.8);
      chronicle.record({ year: sim.year, type: 'dynasty_founded', actors: [s.id], people: [ruler.id],
        causes: [{ kind: 'condition', key: 'growing_society', value: Math.round(pop) }], data: { house: house.name } });
    }
    if (pop < 150) continue;

    const misery = Math.max(0, 0.5 - s.happiness) * 2 + s.stats.shock;
    if (!livingWith(sim, s, 'prophet') && rng() < 0.0012 * (0.3 + s.traits.pious) * (1 + 4 * misery)) {
      foundFaith(sim, s, createIndividual(sim, s, 'prophet'));
    }
    if (s.happiness > 0.5 && pop > 300 && rng() < 0.0012 * (1 + 2 * (s.stats.festivity || 0))) { // fashions catch on in festive times (lives.js)
      culturalShift(sim, s, createIndividual(sim, s, 'trendsetter'));
    }
    if (s.happiness < 0.35 && pop >= 200 && !livingWith(sim, s, 'rebel') && rng() < 0.01) {
      createIndividual(sim, s, 'rebel');
    }
    // A rebel who never gets a chance to lead gives up after a generation
    const rebel = livingWith(sim, s, 'rebel');
    if (rebel && sim.year - rebel.roleSince > 25 && s.happiness > 0.4) rebel.role = 'chief';
  }

  spreadFaiths(sim);
}
