/** Command-line demo: node demo.js [seed] [years] [--tree] [--as=<society>] [--book] */
import { byId, listNames } from './src/util.js';
import { totalPopulation } from './src/society.js';
import { describeCauses } from './src/chronicle.js';
import { NARRATE } from './src/narrate.js';
import { chronicleOf } from './src/perspective.js';
import { annotateImportance } from './src/importance.js';
import { historyToMarkdown, writeHistory, writeHistoryAs } from './src/history.js';
import { createSim, step } from './src/sim.js';
import { fullName, personById } from './src/individuals.js';

export function describeFate(sim, s) {
  const by = listNames(s.successorIds.map(id => byId(sim, id).name));
  switch (s.fate) {
    case 'conquered': return `conquered by the ${by} in ${s.endedYear}`;
    case 'dissolved': return `dissolved in ${s.endedYear}, people joined the ${by}`;
    case 'disaster':  return `destroyed by disaster in ${s.endedYear}`;
    default:          return `died out in ${s.endedYear}`;
  }
}

/** Print the family tree of societies */
export function printTree(sim, id = 1, depth = 0) {
  const s = byId(sim, id);
  const status = s.extinct ? describeFate(sim, s)
    : `${Math.round(totalPopulation(s))} people, ${s.lifestyle}, ${s.territory.length} cells, ${Object.keys(s.knowledge).length} skills`;
  console.log(`${'  '.repeat(depth)}${depth ? '└ ' : ''}${s.name} (founded ${s.foundedYear}; ${status})`);
  for (const c of sim.societies.filter(x => x.parentId === id)) printTree(sim, c.id, depth + 1);
}

export function summary(sim) {
  const counts = {};
  for (const e of sim.chronicle.events) counts[e.type] = (counts[e.type] || 0) + 1;
  const fates = {};
  for (const s of sim.societies) fates[s.fate || 'alive'] = (fates[s.fate || 'alive'] || 0) + 1;
  const alive = sim.societies.filter(s => !s.extinct).sort((a, b) => totalPopulation(b) - totalPopulation(a));
  console.log(`\nYear ${sim.year}. Events: ${JSON.stringify(counts)}`);
  console.log(`Societies: ${sim.societies.length} total — ${JSON.stringify(fates)}`);
  console.log('Largest today:');
  for (const s of alive.slice(0, 5)) {
    console.log(`  ${s.name}: ${Math.round(totalPopulation(s))} people, ${s.territory.length} cells, ${s.lifestyle}, ` +
      `happiness ${s.happiness.toFixed(2)}, knows ${Object.keys(s.knowledge).join(', ')}`);
  }
}

/** Notable people, dynasties and faiths */
export function people(sim) {
  const roles = {};
  for (const p of sim.individuals) roles[p.role] = (roles[p.role] || 0) + 1;
  console.log(`\nNotable people: ${sim.individuals.length} — ${JSON.stringify(roles)}`);
  const rulers = sim.individuals.filter(p => p.role === 'ruler' && p.died !== null)
    .sort((a, b) => (b.tally.conquests * 3 + b.tally.won) - (a.tally.conquests * 3 + a.tally.won)).slice(0, 5);
  console.log('Most famous rulers:');
  for (const r of rulers) {
    console.log(`  ${fullName(r)} of the ${byId(sim, r.societyId).name}, reigned ${r.died - r.roleSince} years ` +
      `(${r.tally.won} victories, ${r.tally.conquests} conquests; died: ${r.death})`);
  }
  const dyn = [...sim.dynasties].sort((a, b) => ((b.ended ?? sim.year) - b.founded) - ((a.ended ?? sim.year) - a.founded)).slice(0, 3);
  console.log('Longest dynasties:');
  for (const d of dyn) {
    console.log(`  ${d.name} (${byId(sim, d.societyId).name}), ${d.founded}–${d.ended ?? 'today'}, ${d.rulers.length} rulers`);
  }
  console.log('Faiths:');
  for (const f of sim.faiths) {
    const followers = sim.societies.filter(s => !s.extinct && s.faithId === f.id).length;
    if (followers) console.log(`  ${f.name}, founded ${f.foundedYear} among the ${byId(sim, f.originId).name}: ${followers} ${followers === 1 ? 'society' : 'societies'} today`);
  }
}

export function demo(seed = 7, years = 600, showTree = false, as = null, book = false) {
  const sim = createSim(seed);
  for (let t = 0; t < years; t += 5) step(sim, 5); // cycles of 5 years

  const name = id => byId(sim, id).name;
  const x = { p: id => fullName(personById(sim, id)), f: id => sim.faiths[id - 1].name, e: (id, cap) => { const s = sim.epidemics[id - 1].name; return cap ? s[0].toUpperCase() + s.slice(1) : s; } };
  const findTeller = () => sim.societies.find(s => s.name.toLowerCase() === String(as).toLowerCase() || s.id === +as);
  if (book) {
    // The history book: eras and chapters (history.js), or the book as one society tells it (with --as)
    annotateImportance(sim.chronicle);
    if (as === null) return console.log(historyToMarkdown(writeHistory(sim, name, x), `World ${seed}`));
    const teller = findTeller();
    if (!teller) return console.log(`No society called ${as}.`);
    return console.log(historyToMarkdown(writeHistoryAs(sim, teller, name, x), `World ${seed}`));
  }
  if (as !== null) {
    // The history as one society tells it (perspective.js)
    const teller = findTeller();
    if (!teller) return console.log(`No society called ${as}.`);
    annotateImportance(sim.chronicle);
    const all = chronicleOf(sim, teller, name, x);
    const told = all.filter(t => t.event.importance >= 2);
    console.log(`The chronicle of the ${teller.name}, as they tell it (${all.omitted} events left out):`);
    for (const t of told) console.log(`${t.form === 'legend' ? `c. ${String(t.year).padStart(4)}` : `Year ${String(t.year).padStart(4)}`}: ${t.text}${t.form === 'legend' ? '  [legend]' : ''}`);
    return;
  }
  for (const e of sim.chronicle.events) {
    if (e.data?.minor) continue;
    console.log(`Year ${String(e.year).padStart(4)}: ${NARRATE[e.type](e, name, x)}${describeCauses(e)}`);
  }
  summary(sim);
  people(sim);
  if (showTree) { console.log('\nFamily tree:'); printTree(sim); }
}

// node demo.js [seed] [years] [--tree] [--as=<society name or id>] [--book]
const args = process.argv.slice(2);
const nums = args.filter(a => !a.startsWith('--')).map(Number);
demo(nums[0] || 7, nums[1] || 600, args.includes('--tree'), args.find(a => a.startsWith('--as='))?.slice(5) ?? null, args.includes('--book'));
