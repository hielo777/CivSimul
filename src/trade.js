/**
 * Trade and the peaceful spread of skills.
 *
 * Neighbours that trust each other and haven't fought recently trade — over land, or over
 * the sea once they have boats or ships. Trade:
 *   - adds a little food security (up to +12 % capacity, more for mercantile societies with pottery)
 *   - builds trust between partners
 *   - spreads skills: partners can learn what the other knows
 *   - gives access to partners' resources (tin for bronze, iron, copper)
 */
import { TECH } from './tech.js';
import { neighborSocieties, getRelation, setRelation, treeKinship } from './relations.js';
import { seaNeighbors } from './travel.js';
import { canDiscover } from './society.js';

const PEACE_YEARS = 15; // no trade within this many years of a war between the two

/** Builds this year's trade network; stores it on sim.trade and each society's stats. */
export function tradePhase(sim) {
  const { rng, chronicle } = sim;
  const active = sim.societies.filter(s => !s.extinct);
  for (const s of active) { s.stats.tradePartners = 0; s.stats.tradeAccess = []; }

  const pairs = new Map(); // "a-b" → { a, b, bySea }
  for (const s of active) {
    for (const t of neighborSocieties(sim, s)) {
      const key = s.id < t.id ? `${s.id}-${t.id}` : `${t.id}-${s.id}`;
      pairs.set(key, { a: s, b: t, bySea: false });
    }
    for (const t of seaNeighbors(sim, s)) {
      const key = s.id < t.id ? `${s.id}-${t.id}` : `${t.id}-${s.id}`;
      if (!pairs.has(key)) pairs.set(key, { a: s, b: t, bySea: true });
    }
  }

  sim.trade = [];
  for (const { a, b, bySea } of pairs.values()) {
    let rel = getRelation(sim, a.id, b.id);
    if (!rel) {
      rel = setRelation(sim, a.id, b.id, { kinship: treeKinship(sim, a, b), trust: 0.4, grievance: {}, since: sim.year, origin: 'contact' });
      if (bySea && rel.kinship < 0.1) {
        chronicle.record({ year: sim.year, type: 'contact', actors: [a.id, b.id], data: { bySea: true } });
      }
    }
    const lastWar = chronicle.lastBetween('war', a.id, b.id);
    if (rel.trust < 0.3 || (lastWar && lastWar.year > sim.year - PEACE_YEARS)) continue;

    sim.trade.push({ a: a.id, b: b.id, bySea });
    rel.trust = Math.min(1, rel.trust + 0.004);
    for (const [x, y] of [[a, b], [b, a]]) {
      x.stats.tradePartners++;
      x.stats.tradeAccess.push(y.id);
    }
    // A trade route between different landmasses is worth recording; coastal trade within one isn't
    const landA = sim.world.cells[a.capital].landmass, landB = sim.world.cells[b.capital].landmass;
    if (bySea && !rel.seaTrade && landA !== landB) {
      rel.seaTrade = true;
      chronicle.record({ year: sim.year, type: 'trade_route', actors: [a.id, b.id], data: { landmasses: [landA, landB].sort() } });
    }
    // Skills travel along trade routes
    for (const [learner, teacher] of [[a, b], [b, a]]) {
      const learned = [];
      for (const tagId of Object.keys(teacher.knowledge)) {
        if (!canDiscover(learner, sim.world, tagId, sim)) continue;
        const p = 0.01 * (0.5 + learner.traits.curious) * (1 + (a.traits.mercantile + b.traits.mercantile) / 2) * (1 + (learner.stats.inspiration || 0));
        if (rng() >= p) continue;
        learner.knowledge[tagId] = { acquired: sim.year, source: 'learned', fromId: teacher.id, retention: 1, suppressed: false };
        learned.push(tagId);
      }
      if (learned.length) {
        chronicle.record({ year: sim.year, type: 'learned', actors: [learner.id, teacher.id], data: { tags: learned, bySea } });
      }
    }
  }
}

/** Tags that depend on resources can be satisfied through trade partners' land. */
export const isTradable = tagId => !!TECH[tagId].tradable;
