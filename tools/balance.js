/**
 * Balancing report: runs many seeds and summarises how histories turn out, so tuning
 * can be judged on averages and ranges instead of one or two runs.
 *
 *   npm run balance                       → 40 seeds × 1000 years
 *   node tools/balance.js --seeds 100 --years 1500 --continents 1 --from 500
 *   node tools/balance.js --json > runs.json   (raw numbers per run)
 *
 * Seeds run in parallel on all CPU cores. TARGETS below say what "healthy" looks like;
 * edit them to match the kind of history you want.
 */
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';

/* ---------- what a healthy history looks like (edit freely) ---------- */
// [min, max] for the mean across seeds; values outside are flagged.
export const TARGETS = {
  'Wars per century':                 [15, 45],
  'Conquests per century':            [3, 10],
  'Secessions per century':           [3, 10],
  'Famines per century':              [3, 12],
  'Societies alive at end':           [15, 65], // the steppe keeps many small nomad tribes alive
  'Average lifespan (years)':         [100, 400],
  'Largest society, share of land':   [0.06, 0.3],
  'Land owned at end':                [0.75, 1],
  'First agriculture (year)':         [20, 300],
  'First writing (year)':             [200, 700],
  'Second continent reached (year)':  [200, 700],
  'Succession crises per succession': [0.05, 0.2],
  'Changes of government per century': [1, 6],
  'Pandemics (3,000+ deaths)': [1, 6],
  'Collapses of great realms': [1, 8],
};

/* ---------- one run ---------- */

async function measure(seed, years, continents) {
  const { createSim, step, totalPopulation } = await import('../index.js');
  const sim = createSim(seed, { world: { continents } });
  const habitable = sim.world.cells.filter(c => c.biome !== 'ocean').length;
  const continentIds = sim.world.landmasses.filter(l => l.kind === 'continent').map(l => l.id);
  const startLand = sim.world.cells[sim.societies[0].capital].landmass;
  let secondContinent = null;
  let peakShare = 0;
  const aliveByCentury = [];
  let aliveSum = 0, samples = 0;
  for (let t = 0; t < years; t += 5) {
    step(sim, 5);
    if (secondContinent === null && continentIds.length > 1 &&
        sim.world.cells.some(c => c.ownerId !== null && c.landmass !== startLand && continentIds.includes(c.landmass))) {
      secondContinent = sim.year;
    }
    const biggest = Math.max(0, ...sim.societies.filter(s => !s.extinct).map(s => s.territory.length));
    peakShare = Math.max(peakShare, biggest / habitable);
    aliveSum += sim.societies.filter(s => !s.extinct).length; samples++;
    if (sim.year % 100 === 0) { aliveByCentury.push(aliveSum / samples); aliveSum = 0; samples = 0; }
  }

  const ev = sim.chronicle.events;
  const count = type => ev.filter(e => e.type === type).length;
  const centuries = years / 100;
  const first = tag => ev.find(e => e.type === 'discovery' && e.data.tag === tag)?.year ?? null;
  const alive = sim.societies.filter(s => !s.extinct);
  const settled = alive.filter(s => s.lifestyle === 'settled');
  const ended = sim.societies.filter(s => s.extinct);
  const fates = {};
  for (const s of ended) fates[s.fate] = (fates[s.fate] || 0) + 1;
  const successions = sim.dynasties.reduce((a, d) => a + d.rulers.length - 1, 0) + sim.dynasties.length - 1;
  const warsByCentury = Array.from({ length: Math.ceil(centuries) }, (_, i) =>
    ev.filter(e => e.type === 'war' && e.year > i * 100 && e.year <= (i + 1) * 100).length);

  return {
    seed,
    'Wars per century': count('war') / centuries,
    'Wars across the sea per century': ev.filter(e => e.type === 'war' && e.data.bySea).length / centuries,
    'Battles at sea per century': ev.filter(e => e.type === 'war' && e.data.naval).length / centuries,
    'Sea raids per century': ev.filter(e => e.type === 'war' && e.data.raid && e.data.bySea).length / centuries,
    'Raids by horsemen per century': ev.filter(e => e.type === 'war' && e.data.raid && !e.data.bySea).length / centuries,
    'Hordes united by a khan': count('horde_rises'),
    'Hordes that conquered and settled': ev.filter(e => e.type === 'new_order' && e.data.from === 'horde').length,
    'Schisms': count('schism'),
    'Wars of heresy': ev.filter(e => e.type === 'war' && e.causes.some(c => c.key === 'heresy')).length,
    'First city (year)': ev.find(e => e.type === 'city_founded')?.year ?? null,
    'Cities standing at end': (sim.cities || []).filter(c => c.ruined == null).length,
    'Great works built': count('great_work'),
    'Cities sacked': count('sack'),
    'Conquests per century': count('conquest') / centuries,
    'Secessions per century': count('secession') / centuries,
    'Revolts of subject peoples per century': count('revolt') / centuries,
    'Peoples restored after conquest': ev.filter(e => e.type === 'revolt' && e.data.revived).length,
    'Famines per century': count('famine') / centuries,
    'Disasters per century': count('disaster') / centuries,
    'Voyages': count('voyage'),
    'Faiths founded': count('faith_founded'),
    'Societies ever': sim.societies.length,
    'Societies alive at end': alive.length,
    'Average lifespan (years)': ended.length ? ended.reduce((a, s) => a + s.endedYear - s.foundedYear, 0) / ended.length : null,
    'Population at end': alive.reduce((a, s) => a + totalPopulation(s), 0),
    'Largest society, share of land': Math.max(0, ...alive.map(s => s.territory.length)) / habitable,
    'Largest ever, share of land': peakShare,
    'Land owned at end': sim.world.cells.filter(c => c.ownerId !== null).length / habitable,
    'First agriculture (year)': first('agriculture'),
    'First writing (year)': first('writing'),
    'First sailing (year)': first('sailing'),
    'First iron (year)': first('ironWorking'),
    'Second continent reached (year)': secondContinent,
    'Succession crises per succession': successions > 0 ? count('succession_crisis') / successions : null,
    'Changes of government per century': (count('new_order') + count('usurpation')) / centuries,
    'Epidemics': sim.epidemics?.length || 0,
    'Pandemics (3,000+ deaths)': (sim.epidemics || []).filter(e => e.deaths >= 3000).length,
    'Worst epidemic, share of world killed': Math.max(0, ...(sim.epidemics || []).map(e => e.deaths)) / Math.max(1, alive.reduce((a, s) => a + totalPopulation(s), 0)),
    'Collapses of great realms': count('collapse'),
    'Unions by inheritance': ev.filter(e => e.type === 'union' && e.data.kind === 'inheritance').length,
    'Federations': ev.filter(e => e.type === 'union' && e.data.kind === 'federation').length,
    'Joined by consent': ev.filter(e => e.type === 'union' && e.data.kind === 'consent').length,
    'Alliances formed': count('alliance'),
    'Alliances broken by betrayal': ev.filter(e => e.type === 'alliance_broken' && ['abandoned', 'ambition'].includes(e.data.reason)).length,
    'Wars where allies joined': ev.filter(e => e.type === 'war' && e.data.allies?.length).length,
    'Average alliance length (years)': (() => { const al = (sim.alliances || []).filter(x => x.ended !== null); return al.length ? al.reduce((a, x) => a + x.ended - x.since, 0) / al.length : null; })(),
    'Average legitimacy at end': settled.length ? settled.reduce((a, s) => a + s.order.legitimacy, 0) / settled.length : null,
    'Average age of governments (years)': settled.length ? settled.reduce((a, s) => a + sim.year - s.order.since, 0) / settled.length : null,
    fates,
    aliveByCentury,
    governments: alive.reduce((g, s) => ({ ...g, [s.order.type]: (g[s.order.type] || 0) + 1 }), {}),
    changes: ev.filter(e => e.type === 'new_order' || e.type === 'usurpation')
      .reduce((g, e) => { const k = e.type === 'usurpation' ? 'military (coup)' : e.data.to; return { ...g, [k]: (g[k] || 0) + 1 }; }, {}),
    warsByCentury,
  };
}

/* ---------- worker: runs its share of seeds ---------- */

if (!isMainThread) {
  const { seeds, years, continents } = workerData;
  for (const seed of seeds) parentPort.postMessage(await measure(seed, years, continents));
}

/* ---------- main: spread seeds over workers, then summarise ---------- */

function parseArgs(argv) {
  const o = { seeds: 40, years: 1000, continents: 2, from: 1, json: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--json') o.json = true;
    else if (a.startsWith('--')) o[a.slice(2)] = Number(argv[++i]);
  }
  return o;
}

const stats = values => {
  const v = values.filter(x => x !== null && !Number.isNaN(x)).sort((a, b) => a - b);
  if (!v.length) return null;
  const mean = v.reduce((a, b) => a + b, 0) / v.length;
  return { n: v.length, mean, median: v[Math.floor(v.length / 2)], min: v[0], max: v[v.length - 1] };
};
const fmt = x => (x === null || x === undefined ? '—' : Math.abs(x) < 1 && x !== 0 ? x.toFixed(2) : Math.round(x).toLocaleString('en-US'));
const bars = '▁▂▃▄▅▆▇█';

async function main() {
  const o = parseArgs(process.argv.slice(2));
  const seeds = Array.from({ length: o.seeds }, (_, i) => o.from + i);
  const nWorkers = Math.min(availableParallelism(), seeds.length);
  const t0 = Date.now();
  const runs = [];
  await Promise.all(Array.from({ length: nWorkers }, (_, w) => new Promise((resolve, reject) => {
    const worker = new Worker(fileURLToPath(import.meta.url), {
      workerData: { seeds: seeds.filter((_, i) => i % nWorkers === w), years: o.years, continents: o.continents },
    });
    worker.on('message', r => {
      runs.push(r);
      if (!o.json) process.stderr.write(`\r  ${runs.length}/${seeds.length} seeds`);
    });
    worker.on('error', reject);
    worker.on('exit', resolve);
  })));
  runs.sort((a, b) => a.seed - b.seed);
  if (o.json) { console.log(JSON.stringify(runs, null, 1)); return; }
  process.stderr.write('\r');

  console.log(`\nCiv Simul balance report — ${runs.length} seeds (${o.from}–${o.from + runs.length - 1}), ` +
    `${o.years} years, continents: ${o.continents}  [${((Date.now() - t0) / 1000).toFixed(0)} s on ${nWorkers} cores]\n`);
  const keys = Object.keys(runs[0]).filter(k => !['seed', 'fates', 'warsByCentury', 'aliveByCentury', 'governments', 'changes'].includes(k));
  const width = Math.max(...keys.map(k => k.length));
  console.log(`${'Metric'.padEnd(width)}   ${'mean'.padStart(7)} ${'median'.padStart(7)} ${'min'.padStart(7)} ${'max'.padStart(7)}   target`);
  const flags = [];
  for (const k of keys) {
    const s = stats(runs.map(r => r[k]));
    if (!s) { console.log(`${k.padEnd(width)}   ${'—'.padStart(7)}`); continue; }
    const t = TARGETS[k];
    const off = t && (s.mean < t[0] || s.mean > t[1]);
    if (off) flags.push(`${k}: mean ${fmt(s.mean)}, target ${fmt(t[0])}–${fmt(t[1])}`);
    const missing = s.n < runs.length ? ` (${runs.length - s.n} runs: never)` : '';
    console.log(`${k.padEnd(width)}   ${fmt(s.mean).padStart(7)} ${fmt(s.median).padStart(7)} ${fmt(s.min).padStart(7)} ${fmt(s.max).padStart(7)}   ` +
      `${t ? `${fmt(t[0])}–${fmt(t[1])}${off ? '  ◀ off' : ''}` : ''}${missing}`);
  }

  const fates = {};
  for (const r of runs) for (const [f, n] of Object.entries(r.fates)) fates[f] = (fates[f] || 0) + n;
  const totalEnded = Object.values(fates).reduce((a, b) => a + b, 0);
  console.log(`\nHow societies ended: ${Object.entries(fates).sort((a, b) => b[1] - a[1])
    .map(([f, n]) => `${f} ${Math.round((100 * n) / totalEnded)}%`).join(', ')}`);

  const tally = field => {
    const t = {};
    for (const r of runs) for (const [k, n] of Object.entries(r[field])) t[k] = (t[k] || 0) + n;
    const total = Object.values(t).reduce((a, b) => a + b, 0) || 1;
    return Object.entries(t).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${Math.round((100 * n) / total)}%`).join(', ');
  };
  console.log(`Governments at the end: ${tally('governments')}`);
  console.log(`Changes of government: ${tally('changes')}`);

  const centuries = runs[0].warsByCentury.length;
  const mean = Array.from({ length: centuries }, (_, i) => runs.reduce((a, r) => a + r.warsByCentury[i], 0) / runs.length);
  const peak = Math.max(...mean, 1);
  console.log(`Wars by century (mean): ${mean.map(m => bars[Math.min(7, Math.floor((m / peak) * 7.99))]).join('')}  ` +
    `${mean.map(m => Math.round(m)).join(' ')}`);
  // Wars per 10 living societies: how warlike the world is, separate from how crowded it is
  const rate = Array.from({ length: centuries }, (_, i) =>
    runs.reduce((a, r) => a + r.warsByCentury[i] / Math.max(1, r.aliveByCentury[i]) * 10, 0) / runs.length);
  const peakRate = Math.max(...rate, 1);
  console.log(`Wars per 10 societies:  ${rate.map(m => bars[Math.min(7, Math.floor((m / peakRate) * 7.99))]).join('')}  ` +
    `${rate.map(m => m.toFixed(0)).join(' ')}`);

  console.log(flags.length ? `\nOutside target:\n${flags.map(f => `  • ${f}`).join('\n')}` : '\nAll metrics within target.');
}

if (isMainThread) main();
