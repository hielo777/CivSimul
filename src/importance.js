/**
 * How much an event matters to the story, so a reader can follow the big picture
 * (0 = kept in the data but not told, e.g. an epidemic that passed almost unnoticed):
 *   3 = major (empires fall, faiths are born, firsts in the world)
 *   2 = notable (wars, splits, crises)
 *   1 = minor (small disasters, routine deaths, border growth)
 */

const BASE = {
  founding: 3, settlement: 3, conquest: 3, faith_founded: 3, secession: 3, dissolution: 3,
  extinction: 3, revolt: 3, usurpation: 3, new_order: 3, collapse: 3, union: 3, royal_marriage: 1,
  split: 2, war: 2, discovery: 2, contact: 2, conversion: 2, dynasty_founded: 2,
  succession_crisis: 2, martyrdom: 2, refuge: 2, famine: 2,
  voyage: 2, trade_route: 2, alliance: 2, alliance_broken: 2,
  migration: 1, expansion: 1, knowledge_lost: 1, disaster: 1, ruler_death: 1, learned: 1,
  prophet_death: 1, cultural_shift: 1,
  personal: 1,
  horde_rises: 3, horde_breaks: 2, schism: 2, city_founded: 1, great_work: 2, sack: 2, city_ruined: 1,
};

const sum = o => Object.values(o || {}).reduce((a, b) => a + b, 0);

/** Importance of one event (1–3). `firstInWorld` marks a first: first discovery of a skill, first trade between two landmasses. */
export function importance(e, firstInWorld = false) {
  let v = BASE[e.type] ?? 1;
  switch (e.type) {
    case 'discovery':  if (firstInWorld) v = 3; break;
    case 'personal':   if (['patronage', 'generosity', 'affair', 'extravagance', 'madness', 'disgrace'].includes(e.data.kind)) v = 2; break;
    case 'trade_route': if (!firstInWorld) v = 1; break; // only the first link between two landmasses is notable
    case 'famine':     if (e.data.deaths < 150) v = 1; break;
    case 'disaster':   if (e.data.devastated || sum(e.data.deaths) > 150) v = 2; break;
    case 'split':      if (e.data.leavers < 100) v = 1; break;
    case 'voyage':     if (e.data.overseas) v = 3; break;
    case 'learned':    if (e.data.tags.some(t => ['bronzeWorking', 'ironWorking', 'writing', 'sailing', 'agriculture'].includes(t))) v = 2; break;
    case 'secession':  if (e.data.people < 500) v = 2; break;
    case 'expansion':  if (e.data.gained >= 10) v = 2; break;
    case 'war':        if (sum(e.data.losses) < 60 && !e.data.naval) v = 1; break; // battles at sea are always told
    case 'ruler_death': if (e.data.reign >= 40 || e.data.cause === 'battle') v = 2; break;
    case 'prophet_death': if (e.data.followers >= 3) v = 2; break;
    case 'alliance_broken': if (e.data.reason === 'lapsed') v = 1; break;
    case 'union':      if (e.data.kind === 'consent' && e.data.cells <= 2) v = 2; break;
    // An outbreak is major when it grows into a pandemic; an arrival is notable when it kills a fifth or more
    case 'epidemic':   v = (e.data.totalDeaths || 0) >= 3000 ? 3 : (e.data.totalDeaths || 0) >= 500 ? 2 : 1; break;
    case 'schism':     if (e.data.joined >= 1 || e.data.loyal >= 4) v = 3; break;
    case 'city_founded': v = e.data.first ? 3 : e.data.capital ? 2 : 1; break;
    case 'great_work': if (e.data.first) v = 3; break;
    case 'sack':       if (e.data.destroyed.length >= 2 || e.data.destroyed.some(w => w.type === 'library')) v = 3; break;
    case 'city_ruined': if (e.data.works.length) v = 2; break;
    case 'plague':     v = e.data.minor ? 0 : e.data.share >= 0.2 ? 2 : 1; break;
  }
  return v;
}

/** Sets e.importance on every event in the chronicle (and e.data.firstInWorld on first discoveries). */
export function annotateImportance(chronicle) {
  const discovered = new Set();
  const routes = new Set(); // landmass pairs already linked by trade
  const coalitions = new Map(); // threat id → year of the first alliance against it
  for (const e of chronicle.events) {
    let first = false;
    if (e.type === 'discovery') { first = !discovered.has(e.data.tag); discovered.add(e.data.tag); }
    if (e.type === 'trade_route') { const k = e.data.landmasses.join('-'); first = !routes.has(k); routes.add(k); }
    if (e.type === 'discovery' && first) e.data.firstInWorld = true;
    e.importance = importance(e, first);
    // A coalition forms as many pacts; only the first against a threat (per decade) is notable
    if (e.type === 'alliance' && e.data.against) {
      const since = coalitions.get(e.data.against);
      if (since !== undefined && e.year - since < 10) e.importance = 1; else coalitions.set(e.data.against, e.year);
    }
  }
}
