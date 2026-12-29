/**
 * Regression tests: npm test
 *
 * Checks the things a tuning change must never break, on a handful of short worlds:
 *  - determinism: the same seed gives exactly the same history
 *  - invariants, checked every 25 years: every cell's owner lists the cell and vice versa,
 *    capitals lie inside their society's land, no negative or NaN numbers, ended societies own nothing,
 *    standing cities lie on their owner's land with at most one work of each kind
 *  - the chronicle: event ids in order, causes point back in time, every event can be narrated,
 *    and every society can tell its own history (perspective.js)
 *  - importance scores are 0–3
 *  - the history book: chapters cover the whole run without gaps, every chapter has a title and summary,
 *    no text says undefined or NaN, and the same world always gets the same book; the same for the book
 *    as every other society tells it (now, and as told in an earlier year)
 *  - personal lives: glamour, inspiration and festivity stay within their bounds
 *  - deeds: credits and causes name real people who were alive at the time; every person's deeds, character and
 *    legacy can be written without broken text; credits and epithets come out the same after a save and load
 *  - save and load: a world saved halfway, loaded and run on, has exactly the history of one run straight
 *    through, including after a save made from an annotated world, and a save survives a second round trip
 * Balance (how history feels) is checked separately by tools/balance.js.
 */
import {
  createSim, step, NARRATE, annotateImportance, chronicleOf, accountsOf, fullName, personById, totalPopulation,
  writeHistory, writeHistoryAs, historyToMarkdown, serializeSim, loadSim, deedPhrases, legacyOf, characterOf,
} from '../index.js';

const SEEDS = [1, 2, 3, 7, 11, 42, 99];
const YEARS = 600;
let failures = 0, checks = 0;
const fail = (seed, msg) => { failures++; if (failures <= 30) console.log(`  ✗ seed ${seed}: ${msg}`); };
const check = (cond, seed, msg) => { checks++; if (!cond) fail(seed, msg()); };

/** A compact fingerprint of a whole history (leaving out what annotateImportance adds) */
const NOT_HISTORY = (k, v) => (k === 'firstInWorld' ? undefined : v);
function fingerprint(sim) {
  let h = 2166136261;
  const add = s => { for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); };
  for (const e of sim.chronicle.events) add(`${e.year}|${e.type}|${e.actors.join(',')}|${JSON.stringify(e.data, NOT_HISTORY)}|${JSON.stringify(e.credits || [])}|${e.causes.map(c => c.personId ?? '').join()}`);
  for (const p of sim.individuals) add(`${p.epithet}`);
  add(String(sim.rng.state()));
  for (const s of sim.societies) add(`${s.id}:${Math.round(totalPopulation(s))}:${s.territory.length}`);
  return (h >>> 0).toString(16);
}

function invariants(sim, seed) {
  const { world } = sim;
  for (const s of sim.societies) {
    const where = `year ${sim.year}, ${s.name} (${s.id})`;
    if (s.extinct) { check(s.territory.length === 0, seed, () => `${where}: ended but still holds land`); continue; }
    check(s.territory.length > 0, seed, () => `${where}: alive with no land`);
    check(new Set(s.territory).size === s.territory.length, seed, () => `${where}: a cell is listed twice`);
    for (const id of s.territory) check(world.cells[id].ownerId === s.id, seed, () => `${where}: holds cell ${id} owned by ${world.cells[id].ownerId}`);
    check(s.territory.includes(s.capital), seed, () => `${where}: capital ${s.capital} outside its land`);
    for (const sex of ['female', 'male']) {
      check(s.cohorts[sex].every(n => Number.isFinite(n) && n >= -1e-9), seed, () => `${where}: bad ${sex} cohort ${s.cohorts[sex].join(',')}`);
    }
    for (const [k, v] of Object.entries(s.stats)) {
      if (typeof v === 'number') check(Number.isFinite(v), seed, () => `${where}: stats.${k} = ${v}`);
    }
    check(s.stats.stores >= -1e-6, seed, () => `${where}: negative stores ${s.stats.stores}`);
    check(s.happiness >= 0 && s.happiness <= 1, seed, () => `${where}: happiness ${s.happiness}`);
    const st = s.stats; // court life (lives.js) stays in its bounds
    check(Math.abs(st.glamour || 0) <= 0.15 + 1e-9 && (st.inspiration || 0) >= 0 && (st.inspiration || 0) <= 0.6 + 1e-9 &&
          (st.festivity || 0) >= 0 && (st.festivity || 0) <= 1, seed, () => `${where}: court life out of bounds ${st.glamour} ${st.inspiration} ${st.festivity}`);
  }
  // Cities stand on land held by their owner; a horde has a khan
  for (const c of sim.cities || []) {
    if (c.ruined != null) continue;
    check(world.cells[c.cellId].ownerId === c.ownerId, seed, () => `year ${sim.year}: city ${c.name} held by ${c.ownerId}, its land by ${world.cells[c.cellId].ownerId}`);
    check(new Set(c.works.filter(w => w.destroyed == null).map(w => w.type)).size === c.works.filter(w => w.destroyed == null).length, seed, () => `city ${c.name} has two standing works of one kind`);
  }
  for (const s of sim.societies) if (!s.extinct && s.order.type === 'horde') check(s.memory.horde, seed, () => `${s.name}: a horde without a khan's record`);
  for (const c of world.cells) {
    if (c.culture != null) check(sim.societies.some(s => s.id === c.culture), seed, () => `cell ${c.id}: unknown people ${c.culture}`);
    if (c.ownerId === null) continue;
    const o = sim.societies.find(s => s.id === c.ownerId);
    check(o && !o.extinct && o.territory.includes(c.id), seed, () => `year ${sim.year}: cell ${c.id} owned by ${c.ownerId}, which doesn't list it`);
  }
}

function chronicleChecks(sim, seed) {
  const n = id => sim.societies.find(s => s.id === id)?.name ?? (fail(seed, `unknown society ${id}`), '?');
  const x = { p: id => fullName(personById(sim, id)), f: id => sim.faiths[id - 1].name,
              e: id => sim.epidemics[id - 1].name };
  annotateImportance(sim.chronicle);
  sim.chronicle.events.forEach((e, i) => {
    check(e.id === i + 1, seed, () => `event ${e.id} out of order`);
    check(e.importance >= 0 && e.importance <= 3, seed, () => `event ${e.id} importance ${e.importance}`);
    for (const c of e.causes) if (c.kind === 'event') check(c.eventId < e.id, seed, () => `event ${e.id} cites a later event ${c.eventId}`);
    let text = '';
    try { text = NARRATE[e.type](e, n, x); } catch (err) { fail(seed, `narrating ${e.type} #${e.id}: ${err.message}`); }
    check(text && !/undefined|NaN/.test(text), seed, () => `narration of ${e.type} #${e.id}: "${text}"`);
    try { accountsOf(sim, e, n, x); } catch (err) { fail(seed, `accounts of ${e.type} #${e.id}: ${err.message}`); }
  });
  for (const s of sim.societies) {
    try {
      for (const t of chronicleOf(sim, s, n, x)) check(!/undefined|NaN|null/.test(t.text), seed, () => `${s.name} tells ${t.event.type}: "${t.text}"`);
    } catch (err) { fail(seed, `${s.name}'s chronicle: ${err.message}`); }
  }
}

function deedChecks(sim, seed) {
  const n = id => sim.societies.find(s => s.id === id)?.name ?? (fail(seed, `deeds name unknown society ${id}`), '?');
  const x = { f: id => sim.faiths[id - 1]?.name ?? (fail(seed, `deeds name unknown faith ${id}`), '?') };
  for (const e of sim.chronicle.events) {
    for (const c of [...(e.credits || []), ...e.causes.filter(c => c.personId).map(c => ({ id: c.personId, as: c.key }))]) {
      const p = sim.individuals[c.id - 1];
      check(p && p.born <= e.year && (p.died === null || p.died >= e.year), seed, () => `${e.type} #${e.id} credits ${c.id} (${c.as}), not alive in ${e.year}`);
    }
  }
  for (const p of sim.individuals) {
    const text = [...deedPhrases(sim, p.id, n, x), characterOf(sim, p.id) ?? ''].join('; ');
    check(!/undefined|NaN|null|\[object/.test(text), seed, () => `deeds of ${p.name}: ${text}`);
    check(Number.isFinite(legacyOf(sim, p.id)), seed, () => `legacy of ${p.name}`);
  }
}

function bookChecks(sim, seed) {
  const n = id => sim.societies.find(s => s.id === id)?.name ?? (fail(seed, `book names unknown society ${id}`), '?');
  const x = { p: id => fullName(personById(sim, id)), f: id => sim.faiths[id - 1].name, e: id => sim.epidemics[id - 1].name };
  let book, md = '';
  try { book = writeHistory(sim, n, x); md = historyToMarkdown(book); } catch (err) { return fail(seed, `history book: ${err.message}`); }
  const ch = book.chapters;
  check(ch.length >= 2, seed, () => `only ${ch.length} chapter(s)`);
  check(ch[0].from === 0 && ch.at(-1).to === sim.year, seed, () => `book covers ${ch[0].from}–${ch.at(-1).to}`);
  ch.forEach((c, i) => {
    if (i) check(c.from === ch[i - 1].to, seed, () => `gap or overlap before chapter ${c.numeral}`);
    check(c.to > c.from, seed, () => `chapter ${c.numeral} is empty`);
    check(c.title && c.summary.length, seed, () => `chapter ${c.numeral} has no title or summary`);
    for (const k of c.events) check(k.event.year >= c.from && k.event.year <= c.to, seed, () => `chapter ${c.numeral} tells an event from ${k.event.year}`);
  });
  check(new Set(ch.map(c => c.title)).size === ch.length, seed, () => 'two chapters share a title');
  check(!/undefined|NaN|null|\[object/.test(md), seed, () => `book text: ${md.match(/.{0,60}(undefined|NaN|null|\[object).{0,30}/)?.[0]}`);
  check(md === historyToMarkdown(writeHistory(sim, n, x)), seed, () => 'the book differs when written twice');

  // The book as societies tell it
  sim.societies.filter((s, i) => i % 2 === 0).forEach(s => {
    for (const asOf of [null, { year: Math.max(s.foundedYear + 1, Math.round(sim.year / 2)) }]) {
      let b, text = '';
      try { b = writeHistoryAs(sim, s, n, x, asOf); text = historyToMarkdown(b); } catch (err) { return fail(seed, `${s.name}'s book: ${err.message}`); }
      const c = b.chapters, who = `${s.name}'s book${asOf ? ` as of ${asOf.year}` : ''}`;
      check(c[0].from === 0 && c.at(-1).to === b.to && c.every((k, i) => !i || k.from === c[i - 1].to), seed, () => `${who}: chapters don't cover 0–${b.to}`);
      check(new Set(c.map(k => k.title)).size === c.length && c.every(k => k.summary.length), seed, () => `${who}: a repeated title or empty chapter`);
      check(!/undefined|NaN|null|\[object/.test(text), seed, () => `${who}: ${text.match(/.{0,60}(undefined|NaN|null|\[object).{0,30}/)?.[0]}`);
      check(text === historyToMarkdown(writeHistoryAs(sim, s, n, x, asOf)), seed, () => `${who} differs when written twice`);
    }
  });
}

const t0 = Date.now();
for (const seed of SEEDS) {
  const sim = createSim(seed);
  for (let y = 0; y < YEARS; y += 25) { step(sim, 25); invariants(sim, seed); }
  const print = fingerprint(sim); // before chronicleChecks, which annotates events
  const again = createSim(seed);
  step(again, YEARS);
  check(print === fingerprint(again), seed, () => 'not deterministic: two runs of the same seed differ');
  // save halfway (from an annotated world, as the viewer does), load, run on: the same history
  const half = createSim(seed);
  step(half, YEARS / 2);
  annotateImportance(half.chronicle);
  const text = serializeSim(half);
  const loaded = loadSim(text);
  check(serializeSim(loaded) === text, seed, () => 'a loaded world saves differently from the save it came from');
  check(loaded.living.every(p => loaded.individuals.includes(p)), seed, () => 'loaded living people are copies, not the people themselves');
  step(loaded, YEARS / 2);
  check(print === fingerprint(loaded), seed, () => 'a world saved halfway and loaded goes on differently from one run straight through');
  chronicleChecks(sim, seed);
  deedChecks(sim, seed);
  bookChecks(sim, seed);
  console.log(`  seed ${seed}: ${sim.chronicle.events.length} events, ${sim.societies.length} societies`);
}
console.log(`\n${checks.toLocaleString('en-US')} checks, ${failures} failed  [${((Date.now() - t0) / 1000).toFixed(0)} s]`);
process.exit(failures ? 1 : 0);
