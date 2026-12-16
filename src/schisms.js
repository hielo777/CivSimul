/**
 * Schisms: great faiths split.
 *
 * Once a faith is followed by four or more peoples, a reformer may rise among one of them (likelier
 * among pious, unhappy peoples far from where the faith was born) and break with it, founding a
 * reformed faith of the same root: "the True Way of Kamelu". Neighbours of the same faith may side
 * with the reformer at once; afterwards the new faith spreads like any other, fastest while its
 * reformer lives. Those who stay loyal resent it, and faiths of one root hate each other more than
 * strangers: wars of heresy (conflict.js), and "heretics" in each other's chronicles (perspective.js).
 */
import { byId } from './util.js';
import { totalPopulation } from './society.js';
import { addGrievance, getRelation, neighborSocieties, recentTroubles } from './relations.js';
import { createIndividual } from './individuals.js';

const PREFIXES = ['the True', 'the Reformed', 'the Pure', 'the Old', 'the New', 'the Living', 'the Inner', 'the Free'];
const PREFIXED = new RegExp(`^(${PREFIXES.join('|')}) `);

export function schismPhase(sim) {
  const { rng, chronicle } = sim;
  for (const f of [...sim.faiths]) {
    const followers = sim.societies.filter(s => !s.extinct && s.faithId === f.id);
    if (followers.length < 4) continue;
    if (f.lastSchism && sim.year - f.lastSchism < 80) continue;
    if (sim.year - f.foundedYear < 40) continue;
    if (rng() >= 0.0015 * (followers.length - 3)) continue;

    // Where the reformer rises: pious, unhappy followers, away from the faith's birthplace
    const candidates = followers.filter(s => s.id !== f.originId && totalPopulation(s) >= 200);
    if (!candidates.length) continue;
    const w = s => (0.3 + s.traits.pious) * (1 + 2 * Math.max(0, 0.5 - s.happiness)) * (s.order?.legitimacy < 0.4 ? 1.3 : 1);
    let r = rng() * candidates.reduce((a, s) => a + w(s), 0), s = candidates[0];
    for (const c of candidates) { r -= w(c); if (r <= 0) { s = c; break; } }

    const reformer = createIndividual(sim, s, 'prophet');
    const stem = f.name.replace(PREFIXED, 'the ').replace(/^the /, '');
    const free = PREFIXES.filter(p => !sim.faiths.some(x => x.name === `${p} ${stem}`));
    if (!free.length) continue;
    const name = `${free[Math.floor(rng() * free.length)]} ${stem}`;
    const nf = { id: sim.faiths.length + 1, founderId: reformer.id, foundedYear: sim.year, originId: s.id, parentFaithId: f.id, name };
    sim.faiths.push(nf);
    f.lastSchism = sim.year;
    s.faithId = nf.id;
    s.traits.pious = Math.min(1, s.traits.pious + 0.1);
    s.happiness = Math.min(1, s.happiness + 0.05);

    // Neighbours of the old faith may side with the reformer at once
    const joined = [];
    for (const t of neighborSocieties(sim, s)) {
      if (t.faithId === f.id && rng() < 0.2 + 0.3 * t.traits.pious) { t.faithId = nf.id; joined.push(t); }
    }
    // Those who stay loyal resent the reformers
    const loyal = followers.filter(x => x.faithId === f.id);
    for (const x of loyal) for (const y of [s, ...joined]) {
      const rel = getRelation(sim, x.id, y.id);
      if (rel) addGrievance(rel, x.id, 0.15);
    }
    const causes = recentTroubles(sim, s);
    if (s.happiness < 0.45) causes.unshift({ kind: 'condition', key: 'discontent', value: +s.happiness.toFixed(2) });
    if (s.id !== f.originId && byId(sim, f.originId)?.extinct === false) causes.push({ kind: 'condition', key: 'far_from_where_the_faith_was_born' });
    chronicle.record({ year: sim.year, type: 'schism', actors: [s.id, ...joined.map(t => t.id)], people: [reformer.id], causes,
      data: { faithId: nf.id, from: f.id, joined: joined.length, loyal: loyal.length } });
  }
}
