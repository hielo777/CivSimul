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

const sum = o => Object.values(o || {}).reduce((a, b) => a + b, 0);
const num = v => Math.round(v).toLocaleString('en-US');
const cap = t => t[0].toUpperCase() + t.slice(1);
const titleCase = t => t.split(' ').map(w => (['of', 'the', 'and'].includes(w) ? w : cap(w))).join(' ');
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
function chapterBounds(sim, points) {
  const end = sim.year;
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
      const e = sim.chronicle.events.filter(e => inside(e.year) && e.importance >= 3).sort(near)[0];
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
      `Conquered peoples rose again: the ${listNames(revived.slice(0, 4).map(e => n(e.actors[1])))} won back their freedom.`,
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

function keyEvents(sim, ch, evs, main, n, x, max = 8) {
  const perType = {};
  const scored = evs.filter(e => e.importance >= 2 && NARRATE[e.type]).map(e => ({
    e, score: e.importance * 10 + (e === ch.opening?.event ? 50 : 0) + (e.data.firstInWorld ? 5 : 0) +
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

function figures(sim, evs, n, x, max = 3) {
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
    }
  }
  for (const [id, d] of deeds) bump(id, d.length * 3);
  return [...score.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, max).map(([id]) => {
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
    const same = out.find(o => o.verb === verb && ['invented', 'conquered', 'founded'].includes(verb));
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
    ch.events = keyEvents(sim, ch, evs, main, n, x);
    ch.figures = figures(sim, evs, n, x);
    ch.threads = th.map(t => ({ key: t.key, score: +t.score.toFixed(1) }));
    return ch;
  });
  return { from: 0, to: sim.year, chapters };
}

/** The book as Markdown (with plain names), for the terminal and for downloading */
export function historyToMarkdown(book, worldName = 'the World') {
  const lines = [`# A History of ${worldName}`, '', `*Years ${book.from} to ${book.to}, in ${book.chapters.length} chapters.*`, ''];
  for (const ch of book.chapters) {
    lines.push(`## ${ch.numeral}. ${ch.title}`, `*Years ${ch.from}–${ch.to}*`, '');
    if (ch.epigraph) lines.push(`> ${ch.epigraph.event.year}. ${ch.epigraph.text}`, '');
    lines.push(ch.summary.join(' '), '');
    if (ch.events.length) { lines.push('**Key events**', ''); for (const k of ch.events) lines.push(`- **${k.event.year}.** ${k.text}`); lines.push(''); }
    if (ch.figures.length) { lines.push('**Figures of the age**', ''); for (const f of ch.figures) lines.push(`- ${f.text}`); lines.push(''); }
  }
  return lines.join('\n');
}
