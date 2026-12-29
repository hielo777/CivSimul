/**
 * Deeds and legacy: who shaped each event, what each person did in their life, and how much they changed the world.
 *
 * People tilt history all the time (an ambitious ruler makes war likelier, a living prophet spreads a faith three
 * times faster, an unloved ruler drives provinces to break away), but an event's `people` only lists who appears
 * in its story ("a revolt led by X"). So every event also gets `credits`: the people who shaped it, each with a part:
 *
 *   ordered   the ruler whose realm started a war        defended   the ruler whose realm was attacked
 *   led       a general or ruler who led an army          conquered  a ruler or general whose realm conquered another
 *   sacked    the ruler whose armies sacked a city        expanded   the ruler under whom new land was settled
 *   allied    a ruler who swore an alliance               betrayed   a ruler who broke one out of ambition
 *   preached  a living prophet whose faith won a people   united     a ruler whose crown took in another realm
 *   founded   the ruler under whom a city was founded     lost       a ruler under whom provinces broke away or rose
 *   fell      a ruler whose realm was conquered, broke apart or dissolved
 *
 * Causes such as "ambitious ruler" or "unloved ruler" also name the person (`personId`), so an event's
 * chain of causes leads to people as well as to events.
 *
 * Credits are given as each event is recorded, from who is alive and in office at that moment. They use no
 * randomness and change nothing the simulation reads, so the same seed gives exactly the same history as before.
 * Each person also keeps counts of their deeds (`person.deeds`), which earn epithets at death ('the Builder').
 */
import { Chronicle } from './chronicle.js';
import { byId, listNames } from './util.js';
import { TECH } from './tech.js';

/* ---------- crediting events as they are recorded ---------- */

const SIMS = new WeakMap(); // chronicle → its sim, so the chronicle can credit events as they are recorded

/** Called by createSim, step and loadSim: events recorded in this sim's chronicle are credited */
export function watch(sim) { SIMS.set(sim.chronicle, sim); }

Chronicle.onRecord = (chronicle, e) => { const sim = SIMS.get(chronicle); if (sim) creditEvent(sim, e); };

const rulerOf = (sim, id) => { const s = byId(sim, id); return s?.rulerId ? sim.individuals[s.rulerId - 1] : null; };
const alive = p => p && p.died === null;

/** An unloved ruler drags the people's mood down (individuals.js leadershipMood); name them as a cause of unrest */
function unloved(p) {
  if (!alive(p)) return null;
  if (p.traits.cruelty > 0.7) return 'cruel_ruler';
  if (p.traits.charisma < 0.3) return 'unloved_ruler';
  return null;
}

/** Everyone an event involves: those in its story, then those who shaped it */
export const involved = e => [...new Set([...(e.people || []), ...(e.credits || []).map(c => c.id)])];

export function creditEvent(sim, e) {
  const credits = [];
  const give = (p, as) => {
    if (!alive(p) || credits.some(c => c.id === p.id && c.as === as)) return;
    credits.push({ id: p.id, as });
  };
  const d = e.data || {};
  const [a, b] = e.actors;

  // "Ambitious ruler": the ruler of the society that acted
  for (const c of e.causes) if (c.key === 'ambitious_ruler' && c.personId == null) {
    const r = rulerOf(sim, d.brokenBy ?? a);
    if (r) c.personId = r.id;
  }

  switch (e.type) {
    case 'war': {
      for (const [side, ids] of Object.entries(d.leaders || {})) for (const id of ids) give(sim.individuals[id - 1], 'led');
      give(rulerOf(sim, a), 'ordered');
      give(rulerOf(sim, b), 'defended');
      break;
    }
    case 'conquest': {
      const war = e.causes.find(c => c.key === 'war');
      for (const id of (war && sim.chronicle.get(war.eventId)?.data.leaders?.[a]) || []) give(sim.individuals[id - 1], 'conquered');
      give(rulerOf(sim, a), 'conquered');
      give(rulerOf(sim, b), 'fell');
      break;
    }
    case 'sack': give(rulerOf(sim, a), 'sacked'); break;
    case 'expansion': give(rulerOf(sim, a), 'expanded'); break;
    case 'city_founded': give(rulerOf(sim, a), 'founded'); break;
    case 'alliance': give(rulerOf(sim, a), 'allied'); give(rulerOf(sim, b), 'allied'); break;
    case 'alliance_broken': if (d.brokenBy != null) give(rulerOf(sim, d.brokenBy), 'betrayed'); break;
    case 'conversion': {
      const f = sim.faiths[d.faithId - 1];
      if (f) give(sim.individuals[f.founderId - 1], 'preached');
      break;
    }
    case 'union': give(rulerOf(sim, a), 'united'); break;
    case 'secession': case 'revolt': case 'collapse': case 'dissolution': {
      const r = rulerOf(sim, a);
      give(r, e.type === 'collapse' || e.type === 'dissolution' ? 'fell' : 'lost');
      const why = unloved(r);
      if (why && !e.causes.some(c => c.personId === r.id)) e.causes.push({ kind: 'condition', key: why, personId: r.id });
      break;
    }
  }
  if (credits.length) e.credits = credits;
  countDeeds(sim, e);
}

/* ---------- counting deeds (for epithets, and quick summaries) ---------- */

const add = (p, k, v = 1) => { if (p && v) { p.deeds ||= {}; p.deeds[k] = (p.deeds[k] || 0) + v; } };

function countDeeds(sim, e) {
  const P = id => (id ? sim.individuals[id - 1] : null);
  const d = e.data || {};
  const parts = new Map(); // person → parts in this event
  for (const c of e.credits || []) parts.set(c.id, [...(parts.get(c.id) || []), c.as]);
  const has = (id, as) => (parts.get(id) || []).includes(as);
  switch (e.type) {
    case 'war': {
      const done = new Set();
      for (const [id] of parts) {
        if (done.has(id)) continue; done.add(id);
        const p = P(id), side = p.societyId === e.actors[0] ? e.actors[0] : e.actors[1];
        add(p, 'wars');
        add(p, side === d.winner ? 'won' : 'lost');
        if (side === e.actors[0]) add(p, 'begun');
        const taken = d.cellsTaken || 0;
        if (taken) add(p, side === d.winner ? 'gained' : 'ceded', taken);
      }
      break;
    }
    case 'conquest': for (const [id] of parts) add(P(id), has(id, 'fell') ? 'realmsLost' : 'conquests'); break;
    case 'sack': for (const [id] of parts) add(P(id), 'sacks'); break;
    case 'expansion': for (const [id] of parts) add(P(id), 'gained'); break;
    case 'city_founded': for (const [id] of parts) add(P(id), 'cities'); break;
    case 'alliance': for (const [id] of parts) add(P(id), 'alliances'); break;
    case 'alliance_broken': for (const [id] of parts) add(P(id), 'betrayals'); break;
    case 'conversion': for (const [id] of parts) add(P(id), 'converts'); break;
    case 'union': for (const [id] of parts) add(P(id), 'unions'); break;
    case 'secession': case 'revolt':
      for (const [id] of parts) add(P(id), 'ceded', d.cells || 0);
      if (e.people?.[0]) add(P(e.people[0]), 'freed');
      break;
    case 'collapse': for (const [id] of parts) add(P(id), 'collapses'); break;
    case 'dissolution': for (const [id] of parts) add(P(id), 'realmsLost'); break;
    case 'great_work': add(P(d.builder), 'works'); break;
    case 'faith_founded': add(P(e.people[0]), 'faiths'); break;
    case 'schism': add(P(e.people[0]), 'faiths'); add(P(e.people[0]), 'converts', (d.joined || []).length); break;
    case 'discovery': add(P(d.inventor), 'discoveries'); break;
    case 'dynasty_founded': add(P(e.people[0]), 'houses'); break;
    case 'usurpation': add(P(d.general), 'seized'); break;
    case 'succession_crisis': if (d.outcome === 'usurped') add(P(d.claimant), 'seized'); break;
    case 'new_order': add(P(d.leader ?? e.people?.[0]), 'orders'); break;
    case 'horde_rises': add(P(d.khan), 'hordes'); break;
    case 'personal': add(P(e.people[0]), d.kind); if (d.rival) add(P(d.rival), 'feud'); break;
  }
}

/* ---------- a person's deeds, legacy and character ---------- */

/**
 * A person's deeds, from the chronicle: what they did and where, each with the events behind it.
 * Pass `events` to look only at part of a life (a chapter of the history book).
 * @returns {{kind:string, events:Object[], data?:any}[]}
 */
export function deedsOf(sim, id, events = sim.chronicle.events) {
  const out = new Map();
  const put = (kind, e, data) => {
    const k = out.get(kind) || out.set(kind, { kind, events: [], items: [] }).get(kind);
    k.events.push(e);
    if (data !== undefined && data !== null && !k.items.includes(data)) k.items.push(data);
  };
  const p = sim.individuals[id - 1];
  for (const e of events) {
    const parts = (e.credits || []).filter(c => c.id === id).map(c => c.as);
    const first = e.people?.[0] === id;
    const d = e.data || {};
    switch (e.type) {
      case 'faith_founded': if (first) put('faith', e, d.faithId); break;
      case 'schism': if (first) put('faith', e, d.faithId); break;
      case 'conversion': if (parts.includes('preached')) put('converted', e, e.actors[0]); break;
      case 'discovery': if (d.inventor === id) put('invented', e, d.tag); break;
      case 'dynasty_founded': if (first) put('house', e, d.house); break;
      case 'usurpation': if (d.general === id) put('seized', e, e.actors[0]); break;
      case 'succession_crisis': if (d.outcome === 'usurped' && d.claimant === id) put('seized', e, e.actors[0]); break;
      case 'new_order': if ((d.leader ?? e.people?.[0]) === id) put('order', e, { soc: e.actors[0], to: d.to }); break;
      case 'horde_rises': if (d.khan === id) put('horde', e, e.actors.slice(1)); break;
      case 'secession': if (first) put('freed', e, e.actors[1]); else if (parts.includes('lost')) put('lostLand', e, d.cells); break;
      case 'revolt': if (first) put('freed', e, e.actors[1]); else if (parts.includes('lost')) put('lostLand', e, d.cells); break;
      case 'collapse': if (parts.includes('fell')) put('realmBroke', e, e.actors[0]); break;
      case 'dissolution': if (parts.includes('fell')) put('realmFell', e, e.actors[0]); break;
      case 'conquest':
        if (parts.includes('conquered')) put('conquered', e, e.actors[1]);
        else if (parts.includes('fell')) put('realmFell', e, e.actors[0]);
        break;
      case 'war': if (parts.length) {
        const side = p.societyId === e.actors[0] ? e.actors[0] : e.actors[1];
        put(side === d.winner ? 'warWon' : 'warLost', e, side === e.actors[0] ? e.actors[1] : e.actors[0]);
      } break;
      case 'sack': if (parts.includes('sacked')) put('sacked', e, d.city); break;
      case 'great_work': if (d.builder === id) put('built', e, d.name); break;
      case 'city_founded': if (parts.includes('founded')) put('city', e, d.city); break;
      case 'expansion': if (parts.includes('expanded')) put('expanded', e); break;
      case 'alliance': if (parts.includes('allied')) put('allied', e); break;
      case 'alliance_broken': if (parts.includes('betrayed')) put('betrayed', e, e.actors.find(s => s !== p.societyId)); break;
      case 'union': if (parts.includes('united')) put('united', e, e.actors[1]); break;
      case 'martyrdom': if (first) put('martyr', e, e.actors[1]); break;
      case 'personal': if (first) put(d.kind, e, d.kind === 'feud' ? d.rival : d.title); else if (d.rival === id) put('feud', e, e.people[0]); break;
    }
  }
  return [...out.values()];
}

const DEED_WEIGHT = {
  faith: 10, converted: 3, invented: 6, house: 4, seized: 5, order: 6, horde: 8, freed: 6, lostLand: 1, realmFell: 6, realmBroke: 6,
  conquered: 7, warWon: 1.5, warLost: 0.5, sacked: 3, built: 4, city: 2, expanded: 0.6, allied: 1, betrayed: 2, united: 6, martyr: 4,
  // personal lives (lives.js): distinctions, and scandals (infamy is remembered too)
  feast: 1.5, games: 1.5, patronage: 3, romance: 1, generosity: 3, treatise: 3, fashion: 2, ascetic: 1.5, feat: 1.5,
  affair: 1, extravagance: 1.5, corruption: 1, madness: 2, disgrace: 1.5, feud: 1,
};

/**
 * Legacy: how much a person changed the world, from their deeds (in `events`, or their whole life).
 * Infamy counts too: a ruler who lost a realm left a mark. A rough guide: 10+ is notable, 30+ is great, 60+ is world-changing.
 */
export function legacyOf(sim, id, events) {
  let v = 0;
  for (const k of deedsOf(sim, id, events)) {
    let w = DEED_WEIGHT[k.kind] || 0;
    if (k.kind === 'invented') w += 6 * k.events.filter(e => e.data.firstInWorld || isFirstDiscovery(sim, e)).length / Math.max(1, k.events.length);
    if (k.kind === 'lostLand') { v += Math.min(8, 0.25 * lostCells(k)); continue; } // losses mark a reign, but less than gains
    v += w * k.events.length;
  }
  return Math.round(v * 10) / 10;
}

function isFirstDiscovery(sim, e) {
  for (const x of sim.chronicle.events) {
    if (x.id >= e.id) return true;
    if (x.type === 'discovery' && x.data.tag === e.data.tag) return false;
  }
  return true;
}

const lostCells = k => k.events.reduce((a, e) => a + (e.data.cells || 1), 0);

const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
const num = k => WORDS[k] ?? String(k);
const times = k => (k === 1 ? 'once' : k === 2 ? 'twice' : `${num(k)} times`);
const peoples = (ids, n, max = 3) => {
  const names = [...new Set(ids)].map(id => `the ${n(id)}`);
  return names.length > max ? `${listNames(names.slice(0, max))} and ${num(names.length - max)} more` : listNames(names);
};

/**
 * A person's deeds as short phrases, greatest first ("conquered the Mago and the Rii", "won four of five wars").
 * `n` names societies and `x` names faiths (x.f), as everywhere else.
 */
export function deedPhrases(sim, id, n, x, events) {
  const ds = deedsOf(sim, id, events);
  const by = k => ds.find(d => d.kind === k);
  const out = [];
  const say = (k, text, weight) => { if (by(k)) out.push({ text: text(), weight: weight ?? (DEED_WEIGHT[k] || 0) * by(k).events.length }); };
  const g = k => by(k) || { events: [], items: [] };
  say('faith', () => `founded ${listNames(g('faith').items.map(f => x.f(f)))}`);
  say('converted', () => `won ${peoples(g('converted').items, n)} to the faith`);
  say('invented', () => `invented ${listNames(g('invented').items.map(t => TECH[t].name.toLowerCase()))}`);
  say('horde', () => `united the tribes of the steppe into a horde`);
  say('conquered', () => `conquered ${peoples(g('conquered').items, n)}`);
  say('united', () => `united the crown of ${peoples(g('united').items, n)} with their own`);
  say('freed', () => `led the ${listNames(g('freed').items.map(n))} to freedom`);
  say('seized', () => `seized power`);
  say('order', () => g('order').items.map(o => o.to === 'empire' ? `proclaimed the ${n(o.soc)} an empire` : `made the ${n(o.soc)} a${o.to === 'military' ? ' military state' : o.to === 'horde' ? ' horde' : ` ${o.to}`}`).join(', '));
  say('house', () => `founded the ${g('house').items[0]}`);
  say('built', () => `built ${listNames(g('built').items)}`);
  say('sacked', () => `sacked ${listNames(g('sacked').items)}`);
  say('city', () => `founded the ${g('city').items.length === 1 ? 'city' : 'cities'} of ${listNames(g('city').items)}`);
  const won = g('warWon').events.length, lost = g('warLost').events.length, wars = won + lost;
  if (wars >= 2 || (wars === 1 && won)) out.push({ text: wars === 1 ? `won a war against the ${n(g('warWon').items[0])}`
    : won === wars ? (wars === 2 ? 'won both their wars' : `won all ${num(wars)} of their wars`) : won === 0 ? `lost all ${num(wars)} of their wars` : `won ${num(won)} of ${num(wars)} wars`,
    weight: 1.5 * won + 0.5 * lost });
  const ally = g('allied').events.length;
  if (ally >= 2) out.push({ text: `swore ${num(ally)} alliances`, weight: ally });
  say('betrayed', () => `broke faith with ${peoples(g('betrayed').items, n)}`);
  const lostN = lostCells(g('lostLand'));
  if (by('lostLand')) out.push({ text: `lost ${num(lostN)} ${lostN === 1 ? 'province' : 'provinces'} to rebels and breakaways`, weight: Math.min(8, 0.25 * lostN) - 20 }); // losses after gains
  // personal lives: what set them apart
  say('patronage', () => `was patron of the ${listNames(g('patronage').items)}`);
  say('treatise', () => `wrote ${listNames(g('treatise').items)}`);
  say('generosity', () => `opened the granaries to the hungry${g('generosity').events.length > 1 ? ` ${times(g('generosity').events.length)}` : ''}`);
  say('feast', () => `held ${listNames(g('feast').items)}`);
  say('games', () => `held ${listNames(g('games').items)}`);
  say('fashion', () => `made ${listNames(g('fashion').items)} the fashion`);
  say('ascetic', () => `spent ${listNames(g('ascetic').items)} in prayer`);
  say('feat', () => listNames(g('feat').items));
  say('romance', () => 'was famed for a great love');
  // scandals, after achievements
  say('affair', () => 'caused a scandal with a love affair', -4);
  say('extravagance', () => `squandered the stores on ${listNames(g('extravagance').items)}`, -4);
  say('corruption', () => 'was caught taking bribes', -4);
  say('disgrace', () => 'fell from grace in a scandal', -4);
  say('feud', () => `feuded with ${listNames(g('feud').items.map(id => (x.p ? x.p(id) : 'a rival')))}`, -5);
  say('madness', () => 'fell into madness in old age', -3);
  // setbacks come after achievements
  say('realmBroke', () => `saw the realm of the ${listNames(g('realmBroke').items.map(n))} break apart`, -10);
  say('realmFell', () => `saw the realm of the ${listNames(g('realmFell').items.map(n))} fall`, -10);
  say('martyr', () => `died a martyr resisting the ${n(g('martyr').items[0])}`);
  return out.filter(o => o.text).sort((a, b) => b.weight - a.weight).map(o => o.text);
}

/**
 * What kind of ruler (or prophet, general…) a person was, in a few words, from their whole life:
 * 'a conqueror', 'a builder', 'a peacemaker', 'a ruler under whom the realm broke apart'. Null if nothing stands out.
 */
export function characterOf(sim, id) {
  const p = sim.individuals[id - 1];
  const D = p.deeds || {};
  const reign = (p.died ?? sim.year) - p.roleSince;
  if (p.role === 'prophet') return (D.converts || 0) >= 3 ? 'a prophet whose faith spread far' : (D.faiths ? 'a prophet' : null);
  if (p.role === 'inventor') return D.discoveries >= 2 ? 'a great inventor' : null;
  if (D.hordes) return 'a great khan';
  if ((D.realmsLost || 0) && !(D.conquests || 0)) return 'the last of their realm';
  if (D.collapses) return 'a ruler under whom the realm broke apart';
  if ((D.conquests || 0) >= 2 || (D.gained || 0) >= 10 || ((D.conquests || 0) && (D.won || 0) >= 3)) return 'a conqueror';
  if ((D.ceded || 0) >= 6) return p.role === 'ruler' ? 'a ruler under whom the realm broke apart' : 'a commander of lost causes';
  if (D.madness) return 'a ruler who fell into madness';
  const scandals = (D.affair || 0) + (D.extravagance || 0) + (D.corruption || 0) + (D.disgrace || 0);
  if (scandals >= 2) return 'dogged by scandal';
  if ((D.works || 0) + (D.cities || 0) >= 2) return 'a builder';
  if ((D.patronage || 0) + (D.treatise || 0) >= 2) return p.role === 'inventor' ? 'a great sage' : 'a patron of learning';
  if ((D.feast || 0) + (D.games || 0) + (D.fashion || 0) >= 2) return p.role === 'trendsetter' ? 'the arbiter of taste' : 'a magnificent host';
  if (D.generosity) return 'beloved for their generosity';
  if ((D.wars || 0) >= 4) return (D.won || 0) >= (D.wars || 0) * 0.6 ? 'a warrior' : 'an unlucky warrior';
  if ((D.unions || 0)) return 'a uniter of crowns';
  if ((D.alliances || 0) >= 2 && !(D.begun || 0) && reign >= 15) return 'a peacemaker';
  if ((D.converts || 0) >= 3) return 'a spreader of the faith';
  if (p.role === 'ruler' && reign >= 30 && !(D.wars || 0)) return 'a ruler of a long peace';
  return null;
}

/** An epithet earned by deeds (individuals.js gives one at death; character is the fallback there) */
export function deedEpithet(p, reign) {
  const D = p.deeds || {};
  if ((D.conquests || 0) >= 2) return 'the Conqueror';
  if (D.madness) return 'the Mad';
  if ((D.won || 0) >= 3 && (D.won || 0) >= 2 * (D.lost || 0)) return 'the Victorious';
  if ((D.works || 0) >= 2) return 'the Builder';
  if ((D.feast || 0) + (D.games || 0) + (D.patronage || 0) >= 2) return 'the Magnificent';
  if (D.generosity) return 'the Generous';
  if ((D.affair || 0) + (D.extravagance || 0) >= 2) return 'the Debauched';
  if ((D.patronage || 0) + (D.treatise || 0) >= 1 && p.traits.curiosity > 0.7) return 'the Learned';
  if ((D.unions || 0) >= 1 && (D.wars || 0) <= 1) return 'the Uniter';
  if (p.role === 'ruler' && (D.collapses || (D.ceded || 0) >= 15)) return 'the Unlucky'; // the realm broke apart under them
  if ((D.betrayals || 0) >= 1) return 'the Faithless';
  if ((D.alliances || 0) >= 3 && !(D.begun || 0) && reign >= 15) return 'the Peacemaker';
  return null;
}
