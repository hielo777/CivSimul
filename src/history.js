/**
 * The history book: divides a run into eras and writes each one as a chapter.
 *
 * 1. Turning points: moments that change the world (the first fields, a new faith, a pandemic,
 *    the fall of an empire, a new greatest power). Chapters begin at the strongest of them.
 * 2. Threads: what happened within each chapter (a rising power, a long rivalry, a plague, a new
 *    faith, an age of discovery…). The strongest thread names the chapter; the next few write its summary.
 * 3. Key events and the figures of the age.
 *
 * Everything here reads the finished history and uses no randomness, so the same world always
 * gets the same book. Text is built with n(id) for societies and x.p / x.f / x.e for people, faiths
 * and epidemics, like the chronicle, so the viewer can pass functions that make links.
 */
import { NARRATE } from './narrate.js';
import { TECH } from './tech.js';
import { listNames } from './util.js';
import { annotateImportance } from './importance.js';
import { chronicleOf, concerns, keeperAt, nameOther, voiceOf } from './perspective.js';

const sum = o => Object.values(o || {}).reduce((a, b) => a + b, 0);
const num = v => Math.round(v).toLocaleString('en-US');
const cap = t => t[0].toUpperCase() + t.slice(1);
/** Capitalise the words of a title, leaving any HTML tags (links made by the viewer) untouched */
const titleCase = t => t.replace(/(^|>)([^<]*)/g, (m, a, txt) =>
  a + txt.split(' ').map(w => (!w || ['of', 'the', 'and'].includes(w) ? w : cap(w))).join(' '));
const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII', 'XIII', 'XIV', 'XV'];
const KEY_TECH = { writing: 'The Age of Letters', bronzeWorking: 'The Age of Bronze', ironWorking: 'The Age of Iron', sailing: 'The Age of Sail' };
const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
const count = (n, one, many = `${one}s`) => `${WORDS[n] ?? num(n)} ${n === 1 ? one : many}`;
const times = n => (n === 1 ? 'once' : n === 2 ? 'twice' : `${WORDS[n] ?? num(n)} times`);
const years = (a, b) => `${b - a} years`;

/* ---------- census helpers ---------- */

function censusAt(sim, year) {
  let best = sim.census[0];
  for (const c of sim.census) { if (c.year <= year) best = c; else break; }
  return best;
}
const cellsIn = (c, id) => c.realms.find(r => r[0] === id)?.[1] || 0;
/** Peoples × years and souls × years lived between two years: the yardstick for "a lot of war" or "a lot of hunger" */
function exposure(sim, from, to) {
  let peoples = 0, pop = 0;
  for (const c of sim.census) if (c.year > from && c.year <= Math.max(to, from + 10)) { peoples += c.peoples * 10; pop += c.pop * 10; }
  return { peoples: Math.max(10, peoples), pop: Math.max(1000, pop) };
}

/* ---------- 1. turning points ---------- */

function turningPoints(sim) {
  const out = [];
  const add = (year, weight, key, event = null, data = {}) => out.push({ year, weight, key, event, data });
  let settled = false, faiths = 0, crossed = false;
  for (const e of sim.chronicle.events) {
    switch (e.type) {
      case 'settlement': if (!settled) { settled = true; add(e.year, 5, 'settlement', e); } break;
      case 'faith_founded': add(e.year, faiths++ ? 3 : 5, 'faith', e); break;
      case 'discovery': if (e.data.firstInWorld && KEY_TECH[e.data.tag]) add(e.year, 3, 'discovery', e); break;
      case 'voyage': if (e.data.overseas && !crossed) { crossed = true; add(e.year, 4, 'voyage', e); } break;
      case 'epidemic': if (e.importance >= 3) add(e.year, 4, 'pandemic', e); break;
      case 'collapse': add(e.year, e.data.wasEmpire || e.data.cells >= 15 ? 5 : 3, 'collapse', e); break;
      case 'new_order': if (e.data.to === 'empire') add(e.year, 3, 'empire', e); break;
      case 'conquest': if (e.data.absorbed >= 1500) add(e.year, 3, 'conquest', e); break;
      case 'union': if (e.data.kind === 'inheritance' && e.data.cells >= 5) add(e.year, 2, 'union', e); break;
      case 'horde_rises': add(e.year, 4, 'horde', e); break;
      case 'city_founded': if (e.data.first) add(e.year, 4, 'city', e); break;
      case 'schism': if (e.importance >= 3) add(e.year, 3, 'schism', e); break;
      case 'sack': if (e.importance >= 3) add(e.year, 3, 'sack', e); break;
    }
  }
  // A new greatest power: a different realm leads for 30 years running
  let leader = null, run = 0, candidate = null;
  for (const c of sim.census) {
    const top = c.realms[0];
    const id = top && top[1] >= 8 ? top[0] : null;
    if (id === candidate) run++; else { candidate = id; run = 1; }
    if (candidate !== null && candidate !== leader && run === 3) {
      const since = c.year - 20;
      if (leader !== null) add(since, 3, 'hegemon', null, { id: candidate, prev: leader });
      leader = candidate;
    }
  }
  return out.sort((a, b) => a.year - b.year);
}

/** Chapter boundaries: the strongest turning points, spaced so that chapters are neither tiny nor endless */
function chapterBounds(sim, points, end = sim.year) {
  const target = Math.max(1, Math.min(12, Math.round(end / 120)));
  const minLen = Math.max(25, Math.round((end / target) * 0.45));
  const maxLen = Math.round((end / target) * 1.9);
  const chosen = [];
  const fits = y => y >= minLen && y <= end - minLen && chosen.every(c => Math.abs(c.year - y) >= minLen);
  for (const p of [...points].sort((a, b) => b.weight - a.weight || a.year - b.year)) {
    if (chosen.length >= target - 1) break;
    if (p.weight >= 3 && fits(p.year)) chosen.push(p);
  }
  // Split chapters that are too long, at their strongest moment (or a major event, or the middle)
  for (let guard = 0; guard < 20; guard++) {
    chosen.sort((a, b) => a.year - b.year);
    const edges = [0, ...chosen.map(c => c.year), end + 1];
    const i = edges.findIndex((y, k) => k < edges.length - 1 && edges[k + 1] - y > maxLen);
    if (i < 0) break;
    const [a, b] = [edges[i], edges[i + 1]];
    const inside = y => y >= a + minLen && y <= b - minLen;
    const mid = (a + b) / 2;
    const near = (p, q) => Math.abs(p.year - mid) - Math.abs(q.year - mid);
    let pick = points.filter(p => inside(p.year)).sort((p, q) => q.weight - p.weight || near(p, q))[0];
    if (!pick) {
      const e = (points.events || sim.chronicle.events).filter(e => inside(e.year) && e.importance >= 3).sort(near)[0];
      pick = e ? { year: e.year, weight: 1, key: 'event', event: e, data: {} } : { year: Math.round(mid / 10) * 10, weight: 0, key: 'none', event: null, data: {} };
    }
    chosen.push(pick);
  }
  return chosen.sort((a, b) => a.year - b.year);
}

/* ---------- 2. threads ---------- */

/** Events grouped by their first actor, in order of first appearance */
function byActor(evs) {
  const m = new Map();
  for (const e of evs) m.set(e.actors[0], (m.get(e.actors[0]) || []).concat(e));
  return [...m.entries()];
}

/** Who commanded on the winning side of a conquest: the leaders named in the war that caused it */
function conquerorOf(sim, e) {
  const war = e.causes.find(c => c.key === 'war');
  const w = war && sim.chronicle.get(war.eventId);
  return w?.data.leaders?.[e.actors[0]]?.[0] ?? null;
}

function threads(sim, ch, evs, n, x, stats) {
  const out = [];
  const add = (key, score, title, sentence, actors = [], ev = null) => out.push({ key, score, title, sentence, actors, ev });
  const span = ch.to - ch.from;
  const ex = exposure(sim, ch.from, ch.to);
  const perPeople = v => (v * 1000) / ex.peoples; // per 10 peoples per century
  const perSoul = v => (v * 1e5) / ex.pop;
  const of = t => evs.filter(e => e.type === t);
  const c0 = censusAt(sim, ch.from), c1 = censusAt(sim, ch.to);

  // The opening of the story
  if (ch.index === 0) {
    const first = sim.chronicle.events[0];
    const settledHere = of('settlement').length > 0;
    add('beginning', 20, settledHere ? 'The First Peoples' : 'The Wandering Years',
      `The story begins with a single band of ${first.data.population} wanderers, the ${n(first.actors[0])}. ` +
      (c1.peoples > 1 ? `In ${years(ch.from, ch.to)} they became ${count(c1.peoples, 'people')}, ${num(c1.pop)} souls in all.`
                      : `In ${years(ch.from, ch.to)} they grew to ${num(c1.pop)} souls, still a single people.`), [first.actors[0]]);
  }

  // The first fields
  const settle = of('settlement');
  if (settle.length && ch.opening?.key === 'settlement') {
    add('settlement', 9, 'The First Fields',
      `In year ${settle[0].year} the ${n(settle[0].actors[0])} were the first to settle down and farm` +
      (settle.length > 1 ? `; ${count(settle.length - 1, 'other people')} followed them before the age was over.` : '.'), [settle[0].actors[0]], settle[0]);
  }

  // A rising power: grew the most, and ended among the greatest
  let rise = null;
  for (const [id, cells] of c1.realms.slice(0, 3)) {
    // A realm born in this age (a breakaway) is measured from its first count, not from nothing
    const born = sim.census.find(c => c.year >= ch.from && cellsIn(c, id));
    const before = born ? cellsIn(born, id) : 0;
    const gain = cells - before;
    if (cells >= 10 && gain >= 8 && cells >= before * 1.8 && (!rise || gain > rise.gain)) rise = { id, cells, before, gain };
  }
  if (rise) {
    const won = of('conquest').filter(e => e.actors[0] === rise.id);
    const empire = of('new_order').find(e => e.actors[0] === rise.id && e.data.to === 'empire');
    const lead = won.map(e => conquerorOf(sim, e)).find(Boolean);
    add('rise', 3 + rise.gain / 8 + won.length * 1.2, empire ? `The Empire of the ${n(rise.id)}` : `The Rise of the ${n(rise.id)}`,
      `The ${n(rise.id)} grew from ${num(rise.before)} to ${count(rise.cells, 'province')}` +
      (won.length ? `, conquering the ${listNames(won.slice(0, 4).map(e => n(e.actors[1])))}${won.length > 4 ? ' and others' : ''}` : '') +
      (lead ? `; ${x.p(lead)} led them to victory` : '') +
      (empire ? `. In ${empire.year} ${x.p(empire.data.leader)} proclaimed them an empire.` : '.'), [rise.id]);
  }

  // The fall of the greatest realm
  const big = c0.realms[0];
  if (big && big[1] >= 10 && ch.index > 0) {
    const id = big[0];
    const end = evs.find(e => (['conquest', 'union'].includes(e.type) && e.actors[1] === id) ||
                              (['collapse', 'dissolution'].includes(e.type) && e.actors[0] === id) ||
                              (e.type === 'extinction' && e.actors[0] === id));
    const left = cellsIn(c1, id);
    let how = null;
    if (end?.type === 'conquest') how = `was conquered by the ${n(end.actors[0])} in ${end.year}`;
    else if (end?.type === 'union') how = `was joined to the ${n(end.actors[0])} in ${end.year}`;
    else if (end?.type === 'collapse') how = `fell apart into ${end.data.pieces} states in ${end.year}`;
    else if (end?.type === 'dissolution') how = `dissolved in ${end.year}`;
    else if (end) how = `died out in ${end.year}`;
    else if (left <= big[1] * 0.5) how = `shrank to ${count(left, 'province')}`;
    if (how) add('fall', end ? 8 : 4.5, end && end.type !== 'union' ? `The Fall of the ${n(id)}` : `The Decline of the ${n(id)}`,
      `The ${n(id)}, the greatest realm at the start of the age with ${count(big[1], 'province')}, ${how}.`, [id], end);
  }

  // A rivalry: the pair that fought the most
  const wars = of('war');
  const pairs = new Map();
  for (const e of wars) {
    const k = [...e.actors.slice(0, 2)].sort((a, b) => a - b).join('-');
    pairs.set(k, (pairs.get(k) || []).concat(e));
  }
  const [rk, rw] = [...pairs.entries()].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))[0] || [];
  if (rw && rw.length >= 3) {
    const [a, b] = rk.split('-').map(Number);
    const wins = id => rw.filter(e => e.data.winner === id).length;
    const dead = rw.reduce((t, e) => t + sum(e.data.losses), 0);
    const ended = evs.find(e => e.type === 'conquest' && [a, b].includes(e.actors[1]) && [a, b].includes(e.actors[0]));
    add('rivalry', 3 + rw.length * 1.4 + Math.min(3, dead / 500) - (dead < 300 ? 3 : 0), `The Wars of the ${n(a)} and the ${n(b)}`,
      `The ${n(a)} and the ${n(b)} fought ${count(rw.length, 'war')} in ${years(rw[0].year, rw.at(-1).year + 1)}, costing about ${num(dead)} lives` +
      (ended ? `, until the ${n(ended.actors[0])} conquered the ${n(ended.actors[1])} in ${ended.year}.`
             : wins(a) === wins(b) ? ', and neither side prevailed.' : `; the ${n(wins(a) > wins(b) ? a : b)} won more often.`), [a, b]);
  }

  // War or peace, compared with the whole history
  const rate = perPeople(wars.length), avg = stats.warRate;
  const conquests = of('conquest').length;
  const dead = wars.reduce((t, e) => t + sum(e.data.losses), 0);
  if (span >= 40 && wars.length >= 5 && rate >= avg * 1.25) {
    add('war', 3 + (rate / avg) * 2.5, rate >= avg * 1.8 ? 'The Years of the Sword' : 'An Age of War',
      `War was everywhere: ${count(wars.length, 'war')} in ${years(ch.from, ch.to)}, about ${num(dead)} dead` +
      (conquests ? `, and ${count(conquests, 'people')} conquered.` : '.'));
  } else if (span >= 50 && c1.peoples >= 4 && rate <= avg * 0.4) {
    add('peace', 3 + (1 - rate / Math.max(0.1, avg)) * 3, 'The Long Peace',
      `It was a quiet age: ${wars.length ? `only ${count(wars.length, 'war')}` : 'not a single war'} in ${years(ch.from, ch.to)}.`);
  }

  // A new faith
  const founded = of('faith_founded');
  for (const f of founded) {
    const id = f.data.faithId;
    const converts = new Set(evs.filter(e => e.type === 'conversion' && e.data.faithId === id).map(e => e.actors[0]));
    const first = !sim.chronicle.events.some(e => e.type === 'faith_founded' && e.year < f.year);
    add('faith', (first ? 5 : 3) + converts.size, first ? 'The First Prophets' : `The Coming of ${titleCase(x.f(id))}`,
      `The prophet ${x.p(f.people[0])} founded ${x.f(id)} among the ${n(f.actors[0])} in ${f.year}` +
      (converts.size ? `; before the age was over, ${count(converts.size, 'other people')} had taken it up.` : '.'), [f.actors[0]], f);
  }
  const conversions = of('conversion').filter(e => !founded.some(f => f.data.faithId === e.data.faithId));
  if (conversions.length >= 4) {
    const byFaith = new Map();
    for (const e of conversions) byFaith.set(e.data.faithId, (byFaith.get(e.data.faithId) || 0) + 1);
    const [fid, k] = [...byFaith.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0];
    if (k >= 3) add('spread', 2 + Math.min(5, k * 0.8), `The Spread of ${titleCase(x.f(fid))}`,
      `${cap(x.f(fid))} won over ${count(k, 'more people')}.`);
  }

  // Plague
  const epi = of('epidemic').sort((a, b) => (b.data.totalDeaths || 0) - (a.data.totalDeaths || 0))[0];
  if (epi && (epi.data.totalDeaths || 0) >= 500) {
    const d = epi.data.totalDeaths;
    const name = x.e(epi.data.epidemicId);
    add('plague', 2 + Math.min(6, (d / Math.max(1000, c0.pop)) * 50), d >= 3000 ? `The Years of ${titleCase(name)}` : `${cap(titleCase(name))}`,
      `${x.e(epi.data.epidemicId, true)}, first seen among the ${n(epi.actors[0])} in ${epi.year}, ` +
      `killed about ${num(d)} people` + ((epi.data.societies || 0) > 1 ? ` in ${count(epi.data.societies, 'society', 'societies')}.` : '.'), [epi.actors[0]], epi);
  }

  // Hunger
  const famines = of('famine');
  const starved = famines.reduce((t, e) => t + e.data.deaths, 0);
  if (famines.length >= 3 && perSoul(starved) >= stats.famineDeathRate * 1.5) {
    add('hunger', 2 + Math.min(6, perSoul(starved) / Math.max(1, stats.famineDeathRate)), 'The Hungry Years',
      `Famine struck ${times(famines.length)}, and about ${num(starved)} starved.`);
  }

  // Realms breaking apart
  const breaks = evs.filter(e => ['secession', 'collapse', 'revolt'].includes(e.type));
  if (breaks.length >= 3 && perPeople(breaks.length) >= stats.breakRate * 1.3) {
    const made = breaks.flatMap(e => (e.type === 'collapse' ? e.actors.slice(1) : [e.actors[1]]));
    const lost = new Map();
    for (const e of breaks) lost.set(e.actors[0], (lost.get(e.actors[0]) || 0) + 1);
    const [loser, times] = [...lost.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0];
    const fromLoser = breaks.filter(e => e.actors[0] === loser).flatMap(e => (e.type === 'collapse' ? e.actors.slice(1) : [e.actors[1]]));
    add('breakup', 3 + (perPeople(breaks.length) / stats.breakRate) * 1.5 + (times >= 3 ? 2 : 0),
      times >= 3 ? `The Breaking of the ${n(loser)}` : 'The Breaking of the Realms',
      times >= 3
        ? `${cap(count(fromLoser.length, 'state'))} broke away from the ${n(loser)}, among them the ${listNames(fromLoser.slice(0, 3).map(n))}` +
          (made.length > fromLoser.length ? `, and ${count(made.length - fromLoser.length, 'more', 'more')} from other rulers.` : '.')
        : `${cap(count(made.length, 'new state'))} broke away from their rulers, among them the ${listNames(made.slice(0, 3).map(n))}.`,
      times >= 3 ? [loser] : []);
  }

  // A great realm breaks apart
  const collapse = of('collapse').sort((a, b) => b.data.cells - a.data.cells)[0];
  if (collapse && collapse.data.cells >= 10) {
    const id = collapse.actors[0];
    add('collapse', 3 + Math.min(3, collapse.data.cells / 12), `The Breaking of the ${n(id)}`,
      `In ${collapse.year} the ${collapse.data.wasEmpire ? 'empire' : 'realm'} of the ${n(id)}, ${count(collapse.data.cells, 'province')} strong, ` +
      `broke into ${count(collapse.data.pieces, 'state')}: the ${listNames(collapse.actors.slice(1).map(n))} went their own way.`, [id], collapse);
  }

  // Peoples restored
  const revived = of('revolt').filter(e => e.data.revived);
  if (revived.length >= 2) {
    add('revival', 2 + revived.length, 'The Return of the Lost Peoples',
      `Conquered peoples rose again: the ${listNames([...new Set(revived.map(e => n(e.actors[1])))].slice(0, 4))} won back their freedom.`,
      revived.map(e => e.actors[1]));
  }

  // Discoveries that change the world
  const firsts = of('discovery').filter(e => e.data.firstInWorld && KEY_TECH[e.data.tag]);
  if (firsts.length) {
    const main = firsts.find(e => e === ch.opening?.event) || firsts[firsts.length - 1];
    add('discovery', 4 + firsts.length * 1.5, KEY_TECH[main.data.tag],
      `New arts appeared: ${listNames(byActor(firsts).map(([id, es]) =>
        `the ${n(id)} were the first to know ${listNames(es.map(e => `${TECH[e.data.tag].name.toLowerCase()} (${e.year})`))}`))}.`,
      firsts.map(e => e.actors[0]), main);
  }

  // Across the sea
  const voyages = of('voyage').filter(e => e.data.overseas);
  if (voyages.length >= 2 || ch.opening?.key === 'voyage') {
    add('voyages', 3 + Math.min(4, voyages.length) + (ch.opening?.key === 'voyage' ? 3 : 0), 'The Crossing of the Sea',
      `Settlers crossed the open sea ${times(voyages.length)}, beginning with the ${n(voyages[0].actors[0])} in ${voyages[0].year}.`,
      [voyages[0].actors[0]], voyages[0]);
  }

  // Unions of crowns
  const unions = of('union').filter(e => e.data.kind === 'inheritance');
  if (unions.length) {
    const u = unions.sort((a, b) => b.data.cells - a.data.cells)[0];
    add('union', 2 + Math.min(4, u.data.cells / 8), `The Union of the ${n(u.actors[0])} and the ${n(u.actors[1])}`,
      `By inheritance, the crown of the ${n(u.actors[1])} passed to the ${n(u.actors[0])} in ${u.year}` +
      (unions.length > 1 ? `, one of ${count(unions.length, 'union')} of crowns.` : '.'), [u.actors[0], u.actors[1]], u);
  }

  // A khan unites the steppe
  const horde = of('horde_rises').sort((a, b) => b.data.population - a.data.population)[0];
  if (horde) {
    const h = horde.actors[0];
    const won = evs.filter(e => e.type === 'conquest' && e.actors[0] === h && e.year >= horde.year);
    const broke = evs.find(e => e.type === 'horde_breaks' && e.actors[0] === h && e.year >= horde.year);
    const settled = evs.find(e => e.type === 'new_order' && e.actors[0] === h && e.data.from === 'horde');
    add('horde', 5 + won.length * 1.5 + horde.data.tribes * 0.5, `The Horde of ${x.p(horde.data.khan)}`,
      `In ${horde.year} ${x.p(horde.data.khan)} became khan of the ${n(h)} and united the ${listNames(horde.actors.slice(1).map(n))} into one horde` +
      (won.length ? `, which conquered the ${listNames(won.slice(0, 4).map(e => n(e.actors[1])))}` : '') +
      (settled ? `; the khans settled in the conquered lands and ruled them as emperors.`
               : broke ? `; it broke apart on ${broke.data.khan === horde.data.khan ? 'his' : 'the khan\'s'} death in ${broke.year}.` : '.'), [h], horde);
  }
  const raids = evs.filter(e => e.type === 'war' && e.data.raid && !e.data.bySea);
  if (raids.length >= 4) {
    const [top] = byActor(raids).sort((a, b) => b[1].length - a[1].length || a[0] - b[0])[0];
    add('raids', 2 + Math.min(5, raids.length * 0.5), 'The Years of the Raiders',
      `Horsemen from the steppe raided settled lands ${times(raids.length)}, the ${n(top)} most often.`, [top]);
  }

  // A great faith splits
  const schism = of('schism').sort((a, b) => b.data.joined - a.data.joined || a.id - b.id)[0];
  if (schism) {
    const fid = schism.data.faithId;
    const followers = new Set([...schism.actors, ...evs.filter(e => e.type === 'conversion' && e.data.faithId === fid).map(e => e.actors[0])]);
    const heresy = wars.filter(e => e.causes.some(c => c.key === 'heresy')).length;
    const firstEver = !sim.chronicle.events.some(e => e.type === 'schism' && e.id < schism.id);
    add('schism', 4 + followers.size + Math.min(3, heresy * 0.5) + (firstEver ? 1 : 0),
      firstEver ? 'The Great Schism' : `The Schism of ${titleCase(x.f(schism.data.from))}`,
      `${x.p(schism.people[0])} broke with ${x.f(schism.data.from)} among the ${n(schism.actors[0])} and founded ${x.f(fid)}` +
      (followers.size > 1 ? `; ${count(followers.size, 'people')} followed before the age was over` : '') +
      (heresy ? `, and the faithful and the heretics fought ${count(heresy, 'war')}.` : '.'), [schism.actors[0]], schism);
  }

  // Cities, great works, sacks
  const firstCity = of('city_founded').find(e => e.data.first);
  if (firstCity) {
    const standing = (sim.cities || []).filter(c => c.founded <= ch.to && (c.ruined == null || c.ruined > ch.to)).length;
    add('cities', 6, 'The First Cities', `In ${firstCity.year} the ${n(firstCity.actors[0])} built the first city, ${firstCity.data.city}` +
      (standing > 1 ? `; by ${ch.to} there were ${count(standing, 'city', 'cities')}.` : '.'), [firstCity.actors[0]], firstCity);
  }
  const works = of('great_work');
  if (works.length >= 2) {
    const famous = works.find(e => e.data.work === 'library') || works[0];
    add('works', 2 + Math.min(6, works.length), works.length >= 4 ? 'The Age of Monuments' : titleCase(famous.data.name),
      `Great works rose: ${listNames(byActor(works).slice(0, 3).map(([id, es]) => `the ${n(id)} built ${listNames(es.slice(0, 2).map(e => e.data.name))}`))}` +
      (works.length > 4 ? `, among ${count(works.length, 'monument')}.` : '.'), byActor(works).map(([id]) => id), famous);
  }
  const sack = of('sack').sort((a, b) => b.data.destroyed.length - a.data.destroyed.length || a.id - b.id)[0];
  if (sack && (sack.data.destroyed.length || of('sack').length >= 2)) {
    const lost = sack.data.destroyed;
    add('sack', 3 + lost.length * 1.5 + (lost.some(w => w.type === 'library') ? 2 : 0), `The Sack of ${sack.data.city}`,
      `In ${sack.year} the ${n(sack.actors[0])} sacked ${sack.data.city}, a city of the ${n(sack.actors[1])}` +
      (lost.length ? `; ${listNames(lost.map(w => w.name))} ${lost.length === 1 ? 'was' : 'were'} lost.` : '.'), [sack.actors[0], sack.actors[1]], sack);
  }

  // A turning point that names the chapter, even when nothing above fits it
  if (ch.opening?.key === 'hegemon' && !rise) {
    const { id, prev } = ch.opening.data;
    const still = c1.realms[0]?.[0] === id;
    add('hegemon', still ? 4 : 2, `The Ascendancy of the ${n(id)}`,
      `Around ${ch.opening.year} the ${n(id)} overtook the ${n(prev)} as the greatest power` +
      (still ? `, and they held that place to the end of the age with ${count(cellsIn(c1, id), 'province')}.`
             : c1.realms[0] ? `, but by ${ch.to} the ${n(c1.realms[0][0])} had passed them.` : '.'), [id]);
  }
  // A thread that involves the turning point which opens the chapter is the more likely story of it
  const opened = new Set(ch.opening?.event?.actors || []);
  for (const t of out) if (ch.index > 0 && (t.ev === ch.opening?.event || t.actors.some(a => opened.has(a)))) t.score += 2;
  return out.sort((a, b) => b.score - a.score);
}

/* ---------- 3. key events and figures ---------- */

function keyEvents(sim, ch, evs, main, n, x, max = 8, anchors = new Set()) {
  const perType = {};
  const scored = evs.filter(e => e.importance >= 2 && NARRATE[e.type]).map(e => ({
    e, score: e.importance * 10 + (e === ch.opening?.event ? 50 : 0) + (anchors.has(e) ? 15 : 0) + (e.data.firstInWorld ? 5 : 0) +
              e.actors.filter(a => main.has(a)).length * 4 + Math.min(5, sum(e.data.losses) / 200),
  })).sort((a, b) => b.score - a.score || a.e.id - b.e.id);
  const picked = [];
  for (const { e } of scored) {
    if (picked.length >= max) break;
    if ((perType[e.type] = (perType[e.type] || 0) + 1) > 3) continue;
    picked.push(e);
  }
  return picked.sort((a, b) => a.id - b.id).map(e => ({ event: e, text: NARRATE[e.type](e, n, x) }));
}

function figures(sim, evs, n, x, max = 3, only = null) {
  const score = new Map(), deeds = new Map(), led = new Map();
  const bump = (id, v) => score.set(id, (score.get(id) || 0) + v);
  const deed = (id, d) => { if (!deeds.has(id)) deeds.set(id, []); if (!deeds.get(id).includes(d)) deeds.get(id).push(d); };
  for (const e of evs) {
    const w = e.importance ** 2;
    for (const id of e.people) bump(id, w);
    if (e.type === 'war') for (const [side, ids] of Object.entries(e.data.leaders || {})) for (const id of ids) {
      bump(id, w * 0.6);
      const l = led.get(id) || { wars: 0, won: 0 };
      l.wars++; if (e.data.winner === +side) l.won++;
      led.set(id, l);
    }
    const p = e.people[0];
    switch (e.type) {
      case 'faith_founded': deed(p, `founded ${x.f(e.data.faithId)}`); break;
      case 'discovery': if (e.data.inventor) { deed(e.data.inventor, `invented ${TECH[e.data.tag].name.toLowerCase()}`); bump(e.data.inventor, w); } break;
      case 'dynasty_founded': deed(p, `founded the ${e.data.house}`); break;
      case 'succession_crisis': if (e.data.outcome === 'usurped') deed(e.data.claimant, 'seized the throne'); break;
      case 'usurpation': deed(e.data.general, `seized power over the ${n(e.actors[0])}`); break;
      case 'new_order': deed(e.data.leader, e.data.to === 'empire' ? `proclaimed the ${n(e.actors[0])} an empire`
                                          : `made the ${n(e.actors[0])} a${e.data.to === 'military' ? ' military state' : ` ${e.data.to}`}`); break;
      case 'secession': if (p) deed(p, `led the ${n(e.actors[1])} to independence`); break;
      case 'revolt': if (p) deed(p, `led the ${e.data.people} to freedom`); break;
      case 'martyrdom': deed(p, `died a martyr resisting the ${n(e.actors[1])}`); break;
      case 'conquest': { const c = conquerorOf(sim, e); if (c) { deed(c, `conquered the ${n(e.actors[1])}`); bump(c, w); } break; }
      case 'horde_rises': deed(e.data.khan, `united the ${listNames(e.actors.slice(1).map(n))} into a horde`); break;
      case 'schism': deed(p, `founded ${x.f(e.data.faithId)}`); break;
      case 'great_work': if (e.data.builder) { deed(e.data.builder, `built ${e.data.name}`); bump(e.data.builder, w); } break;
    }
  }
  for (const [id, d] of deeds) bump(id, d.length * 3);
  return [...score.entries()].filter(([id]) => !only || only.has(sim.individuals[id - 1].societyId)).sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, max).map(([id]) => {
    const ind = sim.individuals[id - 1];
    const l = led.get(id);
    const list = [...(deeds.get(id) || [])];
    if (l && l.wars >= 2) list.push(`led ${count(l.wars, 'war')}${l.won ? ` and won ${l.won === l.wars ? (l.wars === 2 ? 'both' : 'them all') : WORDS[l.won] ?? l.won}` : ''}`);
    const role = { chief: 'chief', ruler: 'ruler', prophet: 'prophet', inventor: 'inventor', general: 'general', martyr: 'martyr',
                   trendsetter: 'tastemaker', rebel: 'rebel', statesman: 'statesman' }[ind.role] || ind.role;
    const life = ind.died !== null ? `${Math.max(0, ind.born)}–${ind.died}` : `born ${Math.max(0, ind.born)}`;
    return { id, text: `${x.p(id)}, ${role} of the ${n(ind.societyId)} (${life})` + (list.length ? `: ${listNames(mergeDeeds(list).slice(0, 3))}.` : '.') };
  });
}

/** "invented Agriculture" + "invented Irrigation" → "invented Agriculture and Irrigation" */
function mergeDeeds(list) {
  const out = [];
  for (const d of list) {
    const [verb, ...rest] = d.split(' ');
    const same = out.find(o => o.verb === verb && ['invented', 'conquered', 'founded', 'built'].includes(verb));
    if (same) same.objs.push(rest.join(' ')); else out.push({ verb, objs: [rest.join(' ')] });
  }
  return out.map(o => `${o.verb} ${listNames(o.objs)}`);
}

/* ---------- the book ---------- */

/**
 * Write the history book of a run.
 * @param {Object} sim
 * @param {(id:number)=>string} n     names a society
 * @param {{p:Function, f:Function, e:Function}} x  names people, faiths, epidemics (as in the chronicle)
 * @returns {{from:number, to:number, chapters:Object[]}}
 *   each chapter: {index, numeral, from, to, title, epigraph:{event,text}|null, summary:string[], events:{event,text}[],
 *                  figures:{id,text}[], opening (the turning point), threads:{key,score}[] (strongest first)}
 */
export function writeHistory(sim, n, x) {
  if (!sim.chronicle.events.some(e => e.importance !== undefined)) annotateImportance(sim.chronicle);
  if (!sim.census?.length) throw new Error('this run has no census; it was made by an older version');
  const points = turningPoints(sim);
  const bounds = chapterBounds(sim, points);
  const all = sim.chronicle.events;
  const ex = exposure(sim, 0, sim.year);
  const stats = { // whole-history averages, per 10 peoples (or 100,000 souls) per century
    warRate: Math.max(0.2, (all.filter(e => e.type === 'war').length * 1000) / ex.peoples),
    famineDeathRate: (all.filter(e => e.type === 'famine').reduce((t, e) => t + e.data.deaths, 0) * 1e5) / ex.pop,
    breakRate: Math.max(0.1, (all.filter(e => ['secession', 'collapse', 'revolt'].includes(e.type)).length * 1000) / ex.peoples),
  };
  const starts = [{ year: 0, key: 'beginning', event: all[0], data: {} }, ...bounds];
  const used = new Set();
  const chapters = starts.map((opening, i) => {
    const from = opening.year, to = i + 1 < starts.length ? starts[i + 1].year : sim.year;
    const ch = { index: i, numeral: ROMAN[i] || String(i + 1), from, to, opening };
    const last = i === starts.length - 1;
    const evs = all.filter(e => e.year >= from && (last ? e.year <= to : e.year < to) && !e.data?.minor);
    const th = threads(sim, ch, evs, n, x, stats);

    // The title: the strongest thread whose title is still free
    const lead = th.find(t => !used.has(t.title)) || null;
    ch.title = lead ? lead.title : `Years ${from} to ${to}`;
    used.add(ch.title);

    // The summary: how it opened, the main threads, and how the world stood at the end
    const summary = [];
    // The turning point that opens the chapter, as its epigraph
    ch.epigraph = i > 0 && opening.event && NARRATE[opening.event.type]
      ? { event: opening.event, text: NARRATE[opening.event.type](opening.event, n, x) } : null;
    const told = [lead, ...th.filter(t => t !== lead)].filter(Boolean).filter((t, k, a) => a.findIndex(u => u.key === t.key) === k).slice(0, 3);
    // After the main thread, the others in the order they happened
    told.splice(1, Infinity, ...told.slice(1).sort((a, b) => (a.ev?.year ?? Infinity) - (b.ev?.year ?? Infinity)));
    if (ch.epigraph && told.some(t => t.ev === opening.event)) ch.epigraph = null; // the summary already tells it
    for (const t of told) summary.push(t.sentence);
    const c0 = censusAt(sim, from), c1 = censusAt(sim, to);
    const top = c1.realms[0];
    if (i > 0) summary.push(`${last ? `In ${to}, as this history ends,` : `By ${to}`} the world held ${count(c1.peoples, 'people')} and about ${num(c1.pop)} souls` +
      (i > 0 && c0.pop ? ` (${c1.pop >= c0.pop ? 'up' : 'down'} from ${num(c0.pop)})` : '') +
      (top && top[1] >= 5 ? `; the greatest realm was the ${n(top[0])}, with ${count(top[1], 'province')}.` : '.'));
    ch.summary = summary;

    const main = new Set(told.flatMap(t => t.actors));
    ch.events = keyEvents(sim, ch, evs, main, n, x, 8, new Set(told.map(t => t.ev).filter(Boolean))); // each story's own event is told
    ch.figures = figures(sim, evs, n, x);
    ch.threads = th.map(t => ({ key: t.key, score: +t.score.toFixed(1) }));
    return ch;
  });
  return { from: 0, to: sim.year, chapters };
}

/* ---------- the book as one society tells it ---------- */

const SILENCE = { war: ['defeat', 'defeats'], sack: ['sacked city', 'sacked cities'], horde_breaks: ['broken horde', 'broken hordes'], famine: ['famine', 'famines'], secession: ['lost province', 'lost provinces'],
  revolt: ['rising of subjects', 'risings of subjects'], knowledge_lost: ['forgotten skill', 'forgotten skills'],
  refuge: ['flight from home', 'flights from home'] };
const ORDER_GLORY = { empire: 'The Founding of the Empire', republic: 'The Freedom of the People', theocracy: 'The Holy Rule',
  military: 'The Restoration of Order', monarchy: 'The Restoration of the Crown', chiefdom: 'The Rule of the Chiefs' };
const ORDER_SHAME = { republic: 'The Rule of the Mob', military: 'The Military Tyranny', empire: 'The False Empire',
  theocracy: 'The Rule of the Priests', monarchy: 'The Tyranny', chiefdom: 'The Tyranny' };

/** A stable number in [0, 1) for this teller and chapter, so silences are the same at every reading */
function hush(a, b) {
  let h = Math.imul(a, 2654435761) ^ Math.imul(b + 7, 40503);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  return ((h ^ (h >>> 12)) >>> 0) / 4294967296;
}

/** The year from which the teller's line kept written records (null if it never did) */
function writingYear(v) {
  const chain = [...v.chain].reverse(); // oldest first
  for (let i = 0; i < chain.length; i++) {
    const c = chain[i], start = i ? c.foundedYear : 0, end = chain[i + 1]?.foundedYear ?? Infinity;
    const ls = c.memory?.literateSince;
    if (ls != null && ls < end) return Math.max(ls, start);
  }
  return null;
}

/** The event by which a society came into being (it is a later actor in it, founded that year) */
const birthOf = (evs, c) => evs.find(e => e.year === c.foundedYear && e.actors.indexOf(c.id) > 0);

/** The house that rules the teller in the telling year */
const houseOf = (sim, v) => (v.dynastyId ? sim.dynasties[v.dynastyId - 1]?.name ?? null : null);
const isHouseFounding = (e, house) => house && e.data?.house === house &&
  (e.type === 'dynasty_founded' || e.type === 'usurpation' || (e.type === 'succession_crisis' && e.data.outcome === 'usurped'));

/** The teller's own turning points: its birth and its ancestors', writing, faith, government, ruling house, great deeds */
function tellerPoints(sim, v, concerned, until) {
  const out = [];
  const add = (year, weight, key, event = null, data = {}) => { if (year > 0 && year <= until) out.push({ year, weight, key, event, data }); };
  const wy = writingYear(v);
  if (wy !== null) add(wy, 5, 'writing');
  for (const c of v.chain) if (c.foundedYear > 0) add(c.foundedYear, c === v.teller ? 6 : 4, c === v.teller ? 'origin' : 'ancestor', birthOf(concerned, c), { id: c.id });
  const house = houseOf(sim, v);
  let settled = false;
  for (const e of concerned) {
    const a = e.actors[0];
    const ours = id => keeperAt(v.chain, e.year).id === id; // "we" at the time: the teller or the forefather it had not yet left
    switch (e.type) {
      case 'settlement': if (!settled) { settled = true; add(e.year, 4, 'settlement', e); } break;
      case 'faith_founded': if (e.data.faithId === v.faithId) add(e.year, 5, 'faith', e); break;
      case 'conversion': if (ours(a)) add(e.year, e.data.faithId === v.faithId ? 4 : 2, 'faith', e); break;
      case 'new_order': if (ours(a)) add(e.year, a === v.teller.id && e.data.to === v.order ? 4 : 3, 'order', e); break;
      case 'conquest': if (ours(a) && e.data.absorbed >= 300) add(e.year, 3, 'conquest', e); break;
      case 'collapse': if (ours(a)) add(e.year, 4, 'collapse', e); break;
      case 'plague': if (ours(a) && e.data.share >= 0.15) add(e.year, 3, 'plague', e); break;
      case 'union': if (ours(a) && e.data.kind === 'inheritance') add(e.year, 3, 'union', e); break;
      case 'horde_rises': if (e.actors.some(ours)) add(e.year, 5, 'horde', e); break;
      case 'schism': if (e.data.faithId === v.faithId || ours(a)) add(e.year, 4, 'schism', e); break;
      case 'sack': if (e.actors.some(ours) && e.importance >= 3) add(e.year, 3, 'sack', e); break;
      case 'great_work': if (ours(a) && e.importance >= 3) add(e.year, 3, 'works', e); break;
      default: if (isHouseFounding(e, house)) add(e.year, 4, 'house', e);
    }
  }
  out.sort((a, b) => a.year - b.year);
  out.events = concerned;
  return out;
}

/** What happened in one chapter, as the teller would put it */
function tellerThreads(sim, v, ch, evs, tl, n, N, x, written) {
  const out = [];
  const add = (key, score, title, sentence, ev = null) => out.push({ key, score, title, sentence, ev, actors: ev ? ev.actors : [] });
  // "We" in an event: the teller, or the forefather it had not yet left in that year
  const us = (e, id) => keeperAt(v.chain, e.year).id === id;
  const me = v.teller;
  // Names of others; a shared epithet is said once ("the barbarian Fior, Arveve and Shosaol")
  const listN = ids => {
    const adj = ids.map(id => N(id).slice(0, N(id).length - n(id).length).trim());
    return adj.every(a => a && a === adj[0]) ? `${adj[0]} ${listNames(ids.map(n))}` : listNames(ids.map(N));
  };
  const K0 = keeperAt(v.chain, ch.from), K1 = keeperAt(v.chain, Math.max(ch.from, ch.to - 1));
  const of = t => tl.filter(e => e.type === t);
  const when = y => (written(y) ? `In ${y}, ` : 'Long ago, ');

  // The beginning, as the oldest legends tell it
  if (ch.index === 0) {
    const f = sim.chronicle.events[0];
    add('beginning', 20, 'In the Beginning',
      `In the beginning, the legends say, the ${n(f.actors[0])} were a people of many hundreds, wanderers under the open sky.` +
      (ch.legend ? ' Of those days only legends remain, told and retold by the fire.' : ''));
  }

  // How the teller, or one of its forefathers, came to be
  for (const c of v.chain) {
    if (c.foundedYear <= 0 || c.foundedYear < ch.from || c.foundedYear >= (ch.last ? ch.to + 1 : ch.to)) continue;
    const e = birthOf(evs, c);
    const p = e ? e.actors[0] : c.parentId; // whom they left: the parent, the old realm, or the conqueror
    const lead = e?.people?.length ? x.p(e.people[0]) : null;
    if (c === me) {
      let title = `The Founding of the ${n(c.id)}`, body = `the ${n(c.id)} came into being.`;
      switch (e?.type) {
        case 'split': body = `their ancestors left the ${N(p)} to seek a land of their own${lead ? `, led by the great ${lead}` : ''}, and founded the ${n(c.id)}.`; break;
        case 'voyage': title = 'The Great Voyage'; body = `brave settlers sailed from the ${N(p)} across the sea${lead ? `, led by the great ${lead}` : ''}, and founded the ${n(c.id)} in a land of plenty.`; break;
        case 'secession': title = 'The Liberation'; body = `the ${n(c.id)} threw off the yoke of the ${N(p)}${lead ? ` under the liberator ${lead}` : ''} and won their freedom.`; break;
        case 'revolt': title = e.data.revived ? 'The Return of Freedom' : 'The Liberation';
          body = `the ${n(c.id)} threw off the tyranny of the ${N(p)}${lead ? ` under the hero ${lead}` : ''}` + (e.data.revived ? ' and were a free people once more.' : ' and won their freedom.'); break;
        case 'collapse': title = 'Out of the Ruins'; body = `the ${n(c.id)} rose from the ruins of the decadent ${N(p)}.`; break;
      }
      add('origin', 10, title, cap(when(c.foundedYear) + body), e);
    } else {
      add('ancestor', 5, `The Days of the ${n(c.id)}`,
        cap(when(c.foundedYear) + `the ${n(c.id)}, forefathers of the ${n(me.id)}, went their own way from the ${N(p)}.`), e);
    }
  }

  // Legends: years before the line could write
  if (ch.legend && ch.index > 0) {
    add('legend', 3, K1 !== me ? `The Days of the ${n(K1.id)}` : 'The Age of Legends',
      `Of these years the ${n(me.id)} keep only legends${K1 !== me ? `, from the time when their forefathers were the ${n(K1.id)}` : ''}.`);
  }

  // Letters
  const wy = writingYear(v);
  if (wy !== null && wy >= ch.from && wy < (ch.last ? ch.to + 1 : ch.to)) {
    add('writing', 6, 'The Coming of Letters',
      `In ${wy} the ${n(keeperAt(v.chain, wy).id)} learned to write, and from then on their deeds were set down in records.`);
  }

  // The first fields
  const settle = of('settlement')[0];
  if (settle && !sim.chronicle.events.some(e => e.type === 'settlement' && e.id < settle.id && v.ids.has(e.actors[0]))) {
    add('settlement', 6, 'The First Fields', cap(when(settle.year) + `the ${n(settle.actors[0])} settled down and tilled the land.`), settle);
  }

  // Greatness: the realm grew
  const c1 = censusAt(sim, ch.to);
  const born = sim.census.find(c => c.year >= Math.max(ch.from, K1.foundedYear) && cellsIn(c, K1.id));
  const before = born ? cellsIn(born, K1.id) : 0, after = cellsIn(c1, K1.id);
  const won = of('conquest').filter(e => us(e, e.actors[0]));
  if (after >= 6 && after - before >= 5 && after >= before * 1.5) {
    add('glory', 4 + (after - before) / 6 + won.length * 1.5, `The Greatness of the ${n(K1.id)}`,
      (ch.legend ? `The ${n(K1.id)} spread far and wide` : `The ${n(K1.id)} grew from ${num(before)} to ${count(after, 'province')}`) +
      (won.length ? `, bringing the ${listN(won.slice(0, 4).map(e => e.actors[1]))} under their rule.` : '.'));
  } else if (won.length) {
    const big = [...won].sort((a, b) => b.data.absorbed - a.data.absorbed)[0];
    add('conquest', 3 + won.length * 1.5, `The Conquest of the ${titleCase(N(big.actors[1]))}`,
      `The ${n(big.actors[0])} brought the ${listN(won.slice(0, 4).map(e => e.actors[1]))} under their rule.`, big);
  }

  // Troubles: a shrinking realm, unless the teller would rather not say
  const lostTold = tl.filter(e => (e.type === 'secession' || e.type === 'revolt') && us(e, e.actors[0]));
  const fell = tl.find(e => e.type === 'collapse' && us(e, e.actors[0]));
  const shrank = K0 === K1 && cellsIn(censusAt(sim, ch.from), K1.id) >= 6 && after <= cellsIn(censusAt(sim, ch.from), K1.id) * 0.6;
  if ((fell || lostTold.length >= 2 || shrank) && hush(me.id, ch.from) >= v.bias * 0.8) {
    const gone = fell ? fell.actors.slice(1) : lostTold.map(e => e.actors[1]);
    add('troubles', 5, 'The Time of Troubles',
      `Ungrateful provinces turned against the ${n(K1.id)}` + (gone.length ? `: the ${listN(gone.slice(0, 4))} broke away.` : ', and enemies pressed on every side.'), fell);
  }

  // Wars: the enemy most often fought, counting only the wars the teller tells
  const wars = of('war').filter(e => us(e, e.actors[0]) || us(e, e.actors[1]));
  const foes = new Map();
  for (const e of wars) { const f = us(e, e.actors[0]) ? e.actors[1] : e.actors[0]; foes.set(f, (foes.get(f) || []).concat(e)); }
  const [foe, fw] = [...foes.entries()].sort((a, b) => b[1].length - a[1].length || a[0] - b[0])[0] || [];
  if (fw && fw.length >= 2) {
    const wins = fw.filter(e => us(e, e.data.winner)).length, losses = fw.length - wins;
    add('wars', 3 + fw.length * 1.2 + wins * 0.5, `The Wars against the ${titleCase(N(foe))}`,
      wins ? `Against the ${N(foe)}, the ${n(K1.id)} won ${count(wins, 'glorious victory', 'glorious victories')}` +
             (losses && v.bias < 0.4 ? ` and suffered ${count(losses, 'defeat')}` : '') + '.'
           : `The ${N(foe)} fell upon the ${n(K1.id)} ${times(fw.length)}; each time the ${n(K1.id)} resisted heroically.`);
  }
  const anyWar = evs.some(e => e.type === 'war' && (us(e, e.actors[0]) || us(e, e.actors[1])));
  if (!anyWar && ch.to - ch.from >= 60 && K1.foundedYear <= ch.from && !ch.legend) {
    add('peace', 3, 'The Long Peace', `The ${n(K1.id)} lived at peace with their neighbours.`);
  }

  // Faith
  for (const e of of('faith_founded')) {
    if (e.data.faithId === v.faithId) add('faith', 7, 'The Revelation',
      `${cap(when(e.year))}the prophet ${x.p(e.people[0])} received the revelation of ${x.f(e.data.faithId)} among the ${N(e.actors[0])}.`, e);
    else if (us(e, e.actors[0])) add('faith', 3, 'The False Prophet',
      `The false prophet ${x.p(e.people[0])} led the ${n(e.actors[0])} astray with ${x.f(e.data.faithId)}.`, e);
  }
  for (const e of of('conversion').filter(e => us(e, e.actors[0]))) {
    if (e.data.faithId === v.faithId) add('faith', 6, 'The Coming of the Light',
      `${cap(when(e.year))}the ${n(e.actors[0])} saw the light of ${x.f(e.data.faithId)}, brought by the ${N(e.actors[1])}.`, e);
    else add('error', 4, 'The Years of Error', `The ${n(e.actors[0])} were led astray by the ${N(e.actors[1])} into ${x.f(e.data.faithId)}.`, e);
  }

  // Government
  for (const e of of('new_order').filter(e => us(e, e.actors[0]))) {
    const L = x.p(e.data.leader), s = n(e.actors[0]), to = e.data.to;
    if (e.actors[0] === me.id && to === v.order) add('order', 6, ORDER_GLORY[to] || 'The Restoration', {
      empire: `${L} raised the ${s} to the glory of empire.`,
      theocracy: `The holy ${L} delivered the ${s} from corruption and ruled in the name of the faith.`,
      republic: `${L} freed the ${s} from tyranny, and the people ruled themselves.`,
      military: `General ${L} restored order to the ${s} with a firm hand.`,
    }[to] || `${L} restored rightful rule over the ${s}.`, e);
    else if (e.actors[0] === me.id) add('order', 4, ORDER_SHAME[to] || 'The Tyranny',
      `${L} imposed ${to === 'republic' ? 'the rule of the mob' : to === 'military' ? 'military tyranny' : `a false ${to}`} on the ${s}, and the people suffered under it.`, e);
    else add('order', 2.5, 'The New Order', `Under ${L}, the ${s} became ${/^[aeiou]/.test(to) ? 'an' : 'a'} ${to === 'military' ? 'military state' : to}.`, e);
  }

  // The ruling house, and the usurpers before it
  const house = houseOf(sim, v);
  for (const e of tl) {
    if (!us(e, e.actors[0])) continue;
    if (isHouseFounding(e, house)) {
      const founder = e.type === 'dynasty_founded' ? e.people[0] : e.type === 'usurpation' ? e.data.general : e.data.claimant;
      add('house', 5, `The Coming of the ${house}`, `${x.p(founder)} founded the ${house}, which rules the ${n(me.id)} to this day.`, e);
    } else if (e.type === 'usurpation' || (e.type === 'succession_crisis' && e.data.outcome === 'usurped')) {
      add('usurpers', 3, 'The Usurpers', `The usurper ${x.p(e.type === 'usurpation' ? e.data.general : e.data.claimant)} seized the throne of the ${n(e.actors[0])}.`, e);
    }
  }

  // Plague, always brought by others
  const plague = of('plague').filter(e => us(e, e.actors[0])).sort((a, b) => b.data.share - a.data.share)[0];
  const outbreak = of('epidemic').filter(e => us(e, e.actors[0])).sort((a, b) => (b.data.share || 0) - (a.data.share || 0))[0];
  const sick = plague || outbreak;
  if (sick && (sick.data.share || 0) >= 0.08) {
    const id = sick.data.epidemicId;
    add('plague', 2 + Math.min(6, (sick.data.share || 0) * 25), titleCase(x.e(id, true)),
      (plague ? `${x.e(id, true)} was brought to the ${n(plague.actors[0])} by the ${N(plague.actors[1])}`
              : `${x.e(id, true)} broke out among the ${n(outbreak.actors[0])}`) + ((sick.data.share || 0) >= 0.2 ? ', and many died.' : '.'), sick);
  }

  // Hunger, sent by the gods to the devout
  const famines = of('famine').filter(e => us(e, e.actors[0]));
  if (famines.length >= 2) {
    const pious = v.pious > 0.55;
    add('hunger', 2 + famines.length, pious ? 'The Years of Wrath' : 'The Hungry Years',
      `${pious ? 'The gods sent hunger upon' : 'Hunger came to'} the ${n(K1.id)} ${times(famines.length)}.`);
  }

  // Sages: inventions, and skills that were borrowed but are remembered as invented
  const arts = [...of('discovery').filter(e => us(e, e.actors[0])).map(e => e.data.tag),
                ...of('learned').filter(e => us(e, e.actors[0]) && ch.toldText.get(e.id)?.startsWith('The sages')).flatMap(e => e.data.tags)];
  const firsts = of('discovery').filter(e => us(e, e.actors[0]) && e.data.firstInWorld).length;
  if (arts.length >= 3 || firsts) {
    add('sages', 2 + Math.min(6, arts.length * 1.2) + Math.min(4, firsts * 2), 'The Age of Sages',
      `The sages of the ${n(K1.id)} gave the world ${listNames([...new Set(arts)].map(t => TECH[t].name.toLowerCase()))}.`);
  }

  // Realms and peoples gathered in
  for (const e of of('union').filter(e => us(e, e.actors[0]))) {
    if (e.data.kind === 'inheritance') add('union', 3 + Math.min(4, e.data.cells / 8), 'The Union of Crowns',
      `The crown of the ${N(e.actors[1])} passed to the ${n(e.actors[0])}, and the two realms became one.`, e);
    else if (e.data.kind === 'consent') add('union', 3, 'The Gathering of Peoples',
      `In their hour of need, the ${N(e.actors[1])} sought the protection of the ${n(e.actors[0])}.`, e);
  }
  for (const e of of('revolt').filter(e => e.data.rejoined && us(e, e.actors[1]))) {
    add('homecoming', 4, 'The Homecoming', `Their brothers under the yoke of the ${N(e.actors[0])} rose and returned to the ${n(e.actors[1])}.`, e);
  }

  // The khan
  for (const e of of('horde_rises')) {
    const [h, ...tribes] = e.actors;
    if (us(e, h)) add('horde', 8, 'The Gathering of the Tribes',
      `${cap(when(e.year))}the great khan ${x.p(e.data.khan)} gathered the tribes under the banner of the ${n(h)}: the ${listN(tribes)} rode with him.`, e);
    else if (tribes.some(t => us(e, t))) add('horde', 5, 'The Riding with the Khan',
      `${cap(when(e.year))}the ${n(tribes.find(t => us(e, t)))} swore to ride with the great khan ${x.p(e.data.khan)} of the ${N(h)}.`, e);
  }
  const rode = of('war').filter(e => e.data.raid && !e.data.bySea && us(e, e.actors[0]) && us(e, e.data.winner));
  if (rode.length >= 2) add('raids', 3 + rode.length * 0.6, 'The Years of Plunder',
    `The riders of the ${n(K1.id)} came home laden with plunder ${times(rode.length)}, from the lands of the ${listN([...new Set(rode.map(e => e.actors[1]))].slice(0, 4))}.`);

  // A faith reformed, or betrayed
  for (const e of of('schism')) {
    if (e.data.faithId === v.faithId) add('schism', 7, 'The Reformation',
      `${cap(when(e.year))}the reformer ${x.p(e.people[0])} restored the true faith, ${x.f(e.data.faithId)}, among the ${N(e.actors[0])}.`, e);
    else if (us(e, e.actors[0]) || e.actors.some(a => us(e, a))) add('schism', 4, 'The Heresy',
      `The heretic ${x.p(e.people[0])} led the ${n(e.actors[0])} astray from ${x.f(e.data.from)} into ${x.f(e.data.faithId)}.`, e);
  }

  // Wonders raised, cities taken and lost
  const built = of('great_work').filter(e => us(e, e.actors[0]));
  if (built.length) add('works', 3 + built.length * 1.2, built.length >= 3 ? 'The Age of Wonders' : titleCase(built[0].data.name),
    `The ${n(K1.id)} raised ${listNames(built.slice(0, 4).map(e => e.data.name))}${built.length > 4 ? ', and more' : ''}.`, built[0]);
  for (const e of of('sack')) {
    if (us(e, e.actors[0])) add('sack', 4, `The Taking of ${e.data.city}`, `The ${n(e.actors[0])} took ${e.data.city} by storm, and its riches passed to them.`, e);
    else if (us(e, e.actors[1])) add('sack', 5 + e.data.destroyed.length, `The Fall of ${e.data.city}`,
      `The ${N(e.actors[0])} fell upon ${e.data.city} and put it to the sack` +
      (e.data.destroyed.length ? `; ${listNames(e.data.destroyed.map(w => w.name))} ${e.data.destroyed.length === 1 ? 'was' : 'were'} lost.` : '.'), e);
  }

  // Before the teller existed, with nothing else to say
  if (K1 !== me) add('forefathers', 2, `The Days of the ${n(K1.id)}`, `In those days the forefathers of the ${n(me.id)} were the ${n(K1.id)}.`);

  const opened = ch.opening?.event;
  for (const t of out) if (ch.index > 0 && opened && t.ev === opened) t.score += 2;
  return out.sort((a, b) => b.score - a.score);
}

/**
 * The history book as one society tells it: its own ages, its own heroes, its own silences.
 * Covers the teller's line from the first band to the telling year (asOf.year, or the end of the run,
 * or the teller's own end).
 * @param {Object} teller   a society
 * @param {AsOf} [asOf]     as in perspective.js: tell it as it was told in an earlier year
 * @returns {{from, to, teller:number, tellerName:string, chapters:Object[]}}  chapters as in writeHistory, plus
 *   legend (told only in legend), silences (what this chapter leaves out, as a phrase, or null); events carry form and year
 */
export function writeHistoryAs(sim, teller, n, x, asOf = null) {
  if (!sim.chronicle.events.some(e => e.importance !== undefined)) annotateImportance(sim.chronicle);
  const v = voiceOf(sim, teller, asOf);
  const until = Math.max(1, Math.min(asOf?.year ?? sim.year, teller.extinct ? teller.endedYear : sim.year));
  const toldList = chronicleOf(sim, teller, n, x, until, asOf);
  const told = new Map(toldList.map(t => [t.event.id, t]));
  const concerned = sim.chronicle.events.filter(e => e.year <= until && !e.data?.minor && concerns(v, e));
  const N = id => nameOther(sim, v, n, id);
  const bounds = chapterBounds(sim, tellerPoints(sim, v, concerned, until), until);
  const wy = writingYear(v);
  const written = y => wy !== null && y >= wy;
  const toldText = new Map(toldList.map(t => [t.event.id, t.text]));
  const starts = [{ year: 0, key: 'beginning', event: concerned[0], data: {} }, ...bounds];
  const used = new Set();
  const chapters = starts.map((opening, i) => {
    const from = opening.year, last = i === starts.length - 1, to = last ? until : starts[i + 1].year;
    const ch = { index: i, numeral: ROMAN[i] || String(i + 1), from, to, opening, last, toldText,
                 legend: !written(Math.max(from, to - 1)) };
    const evs = concerned.filter(e => e.year >= from && (last ? e.year <= to : e.year < to));
    const tl = evs.filter(e => told.has(e.id));
    const th = tellerThreads(sim, v, ch, evs, tl, n, N, x, written);
    const lead = th.find(t => !used.has(t.title)) || null;
    ch.title = lead ? lead.title : `Years ${from} to ${to}`;
    used.add(ch.title);

    const told3 = [lead, ...th.filter(t => t !== lead)].filter(Boolean).filter((t, k, a) => a.findIndex(u => u.key === t.key) === k).slice(0, 3);
    told3.splice(1, Infinity, ...told3.slice(1).filter(t => t.key !== 'forefathers')
      .sort((a, b) => (a.ev?.year ?? Infinity) - (b.ev?.year ?? Infinity)));
    const summary = told3.map(t => t.sentence);
    // How the teller's people stood at the end of the age (records only: legends keep no counts)
    const K1 = keeperAt(v.chain, Math.max(from, to - 1));
    const r = censusAt(sim, to).realms.find(x => x[0] === K1.id);
    if (last && teller.extinct) summary.push(`Here the records of the ${n(teller.id)} fall silent.`);
    else if (!ch.legend && i > 0) summary.push(r
      ? `${last ? `So stand the ${n(K1.id)} in ${to}` : `By ${to} the ${n(K1.id)} held`}${last ? ': ' : ' '}${count(r[1], 'province')} and about ${num(r[2])} souls.`
      : `${last ? `In ${to}` : `By ${to}`} the ${n(K1.id)} still roamed the land as wanderers.`);
    ch.summary = summary;

    const ot = opening.event && told.get(opening.event.id);
    ch.epigraph = i > 0 && ot && !told3.some(t => t.ev === opening.event) ? { event: opening.event, text: ot.text, form: ot.form, year: ot.year } : null;

    // Key events, in the teller's words
    const perType = {};
    const anchors = new Set(told3.map(t => t.ev).filter(Boolean));
    ch.events = tl.filter(e => e.importance >= 2).map(e => ({ e, score: e.importance * 10 + (e === opening.event ? 50 : 0) + (anchors.has(e) ? 15 : 0) +
        (e.actors.some(a => v.ids.has(a)) ? 6 : 0) + (e.data.firstInWorld ? 5 : 0) }))
      .sort((a, b) => b.score - a.score || a.e.id - b.e.id)
      .filter(({ e }) => (perType[e.type] = (perType[e.type] || 0) + 1) <= 3).slice(0, 8)
      .map(({ e }) => e).sort((a, b) => a.id - b.id).map(e => ({ event: e, ...told.get(e.id) }));
    ch.figures = figures(sim, tl, n, x, 3, v.ids);

    // What the teller leaves out of this age (an editor's note; the teller would never say it)
    const hidden = {};
    for (const e of evs) if (!told.has(e.id) && e.importance >= 2) hidden[e.type] = (hidden[e.type] || 0) + 1;
    const parts = Object.entries(hidden).map(([t, k]) => {
      const [one, many] = SILENCE[t] || [t.replace(/_/g, ' '), `${t.replace(/_/g, ' ')}s`];
      return k === 1 ? `${/^[aeiou]/.test(one) ? 'an' : 'a'} ${one}` : count(k, one, many);
    });
    ch.silences = parts.length ? listNames(parts) : null;
    ch.threads = th.map(t => ({ key: t.key, score: +t.score.toFixed(1) }));
    delete ch.toldText; delete ch.last;
    return ch;
  });
  return { from: 0, to: until, teller: teller.id, tellerName: teller.name, chapters };
}

/** The book as Markdown (with plain names), for the terminal and for downloading */
export function historyToMarkdown(book, worldName = 'the World') {
  const lines = book.teller
    ? [`# The Book of the ${book.tellerName}`, '', `*The history of ${worldName} as the ${book.tellerName} tell it in ${book.to}, in ${book.chapters.length} chapters.*`, '']
    : [`# A History of ${worldName}`, '', `*Years ${book.from} to ${book.to}, in ${book.chapters.length} chapters.*`, ''];
  const yr = k => (k.form === 'legend' ? `c. ${k.year}` : k.event.year);
  for (const ch of book.chapters) {
    lines.push(`## ${ch.numeral}. ${ch.title}`, `*Years ${ch.from}–${ch.to}*`, '');
    if (ch.epigraph) lines.push(`> ${yr(ch.epigraph)}. ${ch.epigraph.text}`, '');
    lines.push(ch.summary.join(' '), '');
    if (ch.events.length) { lines.push('**Key events**', ''); for (const k of ch.events) lines.push(`- **${yr(k)}.** ${k.text}${k.form === 'legend' ? ' *(legend)*' : ''}`); lines.push(''); }
    if (ch.figures.length) { lines.push('**Figures of the age**', ''); for (const f of ch.figures) lines.push(`- ${f.text}`); lines.push(''); }
    if (ch.silences) lines.push(`*Editor's note: this chapter leaves out ${ch.silences}.*`, '');
  }
  return lines.join('\n');
}
