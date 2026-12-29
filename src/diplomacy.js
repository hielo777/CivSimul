/**
 * Diplomacy: trust built by shared experience, and defensive alliances.
 *
 * Kinship restrains war between related peoples, but it fades over the generations. What can take
 * its place is trust, built by shared experience:
 *   - trading with each other (trade.js)
 *   - sharing a faith
 *   - standing together against a common enemy, and staying allied
 * and lost through war, betrayal and old grudges.
 *
 * Neighbours that trust each other and face a common threat (a strong, aggressive neighbour) swear
 * defensive alliances. Allies never attack each other, a would-be attacker must reckon with the
 * target's allies (conflict.js), and when war comes allies may march to help — or abandon their
 * partner, which breaks trust and often the alliance.
 */
import { byId } from './util.js';
import { getRelation, neighborSocieties, allianceBetween, alliesOf, addGrievance } from './relations.js';
import { seaNeighbors } from './travel.js';
import { currentRuler } from './individuals.js';
import { militaryStrength } from './society.js';

const THREAT_MEMORY = 40; // years an aggressor's wars are remembered

/** Societies a society deals with: land neighbours and sea neighbours */
const contactsOf = (sim, s) => {
  const out = new Map();
  for (const t of neighborSocieties(sim, s)) out.set(t.id, t);
  for (const t of seaNeighbors(sim, s)) out.set(t.id, t);
  return [...out.values()];
};

/**
 * Who is threatening? A society that has started wars recently and is markedly stronger than
 * the average of its neighbours — or any empire or military regime.
 */
function findThreats(sim) {
  const started = new Map();
  for (let i = sim.chronicle.events.length - 1; i >= 0; i--) {
    const e = sim.chronicle.events[i];
    if (e.year < sim.year - THREAT_MEMORY) break;
    if (e.type === 'war') started.set(e.data.attacker, (started.get(e.data.attacker) || 0) + 1);
  }
  const threats = new Set();
  for (const s of sim.societies) {
    if (s.extinct || s.lifestyle !== 'settled') continue;
    const near = neighborSocieties(sim, s);
    if (!near.length) continue;
    const mine = militaryStrength(s);
    const theirs = near.reduce((a, t) => a + militaryStrength(t), 0) / near.length;
    const aggressive = (started.get(s.id) || 0) >= 2 || ['empire', 'military'].includes(s.order?.type);
    if (aggressive && mine > 1.3 * theirs) threats.add(s.id);
  }
  return threats;
}

function endAlliance(sim, al, reason, causes = [], brokenBy = null) {
  al.ended = sim.year;
  const a = byId(sim, al.a), b = byId(sim, al.b);
  if (a.extinct || b.extinct) return; // nothing to tell: one side is gone
  sim.chronicle.record({ year: sim.year, type: 'alliance_broken', actors: [al.a, al.b], causes,
    data: { reason, years: sim.year - al.since, allianceId: al.id, ...(brokenBy !== null ? { brokenBy } : {}) } });
}

export function diplomacyPhase(sim) {
  const { rng, chronicle } = sim;
  sim.alliances ||= [];
  const active = sim.societies.filter(s => !s.extinct);
  const threats = findThreats(sim);
  const contacts = new Map(active.map(s => [s.id, contactsOf(sim, s)]));

  // ---- Trust from shared experience
  for (const s of active) {
    for (const t of contacts.get(s.id)) {
      if (t.id < s.id) continue; // each pair once
      const rel = getRelation(sim, s.id, t.id);
      if (!rel) continue;
      if (s.faithId && s.faithId === t.faithId) rel.trust = Math.min(1, rel.trust + 0.002);
      if (allianceBetween(sim, s.id, t.id)) rel.trust = Math.min(1, rel.trust + 0.003);
      // Feasts, games and fashions bring neighbours together (lives.js)
      const festive = (s.stats.festivity || 0) + (t.stats.festivity || 0);
      if (festive) rel.trust = Math.min(1, rel.trust + 0.0015 * festive);
    }
  }

  // ---- Alliances end: distrust, ambition, or a threat that has passed
  for (const al of sim.alliances) {
    if (al.ended !== null) continue;
    const a = byId(sim, al.a), b = byId(sim, al.b);
    if (a.extinct || b.extinct) { al.ended = sim.year; continue; }
    const rel = getRelation(sim, al.a, al.b);
    if (rel.trust < 0.45) { endAlliance(sim, al, 'distrust', [{ kind: 'condition', key: 'distrust', value: +rel.trust.toFixed(2) }]); continue; }
    // An ambitious ruler of a much stronger partner may cast the alliance aside
    for (const [x, y] of [[a, b], [b, a]]) {
      const ruler = currentRuler(sim, x);
      if (ruler && ruler.traits.ambition > 0.8 && militaryStrength(x) > 2 * militaryStrength(y) && rng() < 0.01) {
        addGrievance(rel, y.id, 0.2);
        endAlliance(sim, al, 'ambition', [{ kind: 'condition', key: 'ambitious_ruler' }], x.id);
        al.brokenBy = x.id;
        break;
      }
    }
    if (al.ended !== null) continue;
    // The common enemy is gone or tamed: the alliance quietly lapses after a generation
    const threat = al.againstId !== null ? byId(sim, al.againstId) : null;
    if (threat && (threat.extinct || !threats.has(threat.id))) {
      al.calmSince ??= sim.year;
      if (sim.year - al.calmSince > 40 && rng() < 0.02) endAlliance(sim, al, 'lapsed', [{ kind: 'condition', key: 'threat_passed' }]);
    } else al.calmSince = null;
  }

  // ---- New alliances: trusted neighbours facing a common threat (or very close friends)
  for (const a of active) {
    for (const b of contacts.get(a.id)) {
      if (b.id < a.id || allianceBetween(sim, a.id, b.id) || threats.has(a.id) || threats.has(b.id)) continue;
      const rel = getRelation(sim, a.id, b.id);
      if (!rel || rel.trust < 0.6) continue;
      const lastWar = chronicle.lastBetween('war', a.id, b.id);
      if (lastWar && lastWar.year > sim.year - 30) continue;
      const nearA = new Set(contacts.get(a.id).map(t => t.id));
      const common = contacts.get(b.id).map(t => t.id).filter(id => nearA.has(id) && threats.has(id));
      const sameFaith = a.faithId && a.faithId === b.faithId;
      const chance = common.length ? 0.06 : rel.trust > 0.85 && sameFaith ? 0.004 : 0;
      if (rng() >= chance) continue;

      const enemy = common.length ? byId(sim, common[0]) : null;
      const al = { id: sim.alliances.length + 1, a: a.id, b: b.id, since: sim.year, againstId: enemy ? enemy.id : null, ended: null };
      sim.alliances.push(al);
      const enemyWar = enemy && chronicle.events.findLast?.(e => e.type === 'war' && e.data.attacker === enemy.id);
      chronicle.record({ year: sim.year, type: 'alliance', actors: enemy ? [a.id, b.id, enemy.id] : [a.id, b.id],
        causes: [
          ...(enemy ? [enemyWar ? { kind: 'event', key: 'common_threat', eventId: enemyWar.id } : { kind: 'condition', key: 'common_threat' }] : []),
          { kind: 'condition', key: 'trust', value: +rel.trust.toFixed(2) },
          ...(sameFaith ? [{ kind: 'condition', key: 'shared_faith' }] : []),
        ],
        data: { allianceId: al.id, against: enemy ? enemy.id : null } });
    }
  }
}

/**
 * When `d` is attacked by `a`, its allies decide whether to help. Returns the allies who join.
 * Those who don't lose much of the trust between them, and often the alliance itself.
 */
export function callAllies(sim, a, d) {
  const joined = [];
  for (const ally of alliesOf(sim, d)) {
    if (ally.id === a.id || allianceBetween(sim, ally.id, a.id)) continue; // allied to both: stays out
    const rel = getRelation(sim, ally.id, d.id);
    const willing = 0.35 + 0.6 * rel.trust - 0.4 * (ally.stats.weariness || 0);
    if (sim.rng() < willing) {
      joined.push(ally);
      rel.trust = Math.min(1, rel.trust + 0.05); // comrades in arms
    } else {
      rel.trust = Math.max(0, rel.trust - 0.35);
      addGrievance(rel, d.id, 0.2);
      const al = allianceBetween(sim, ally.id, d.id);
      if (al && sim.rng() < 0.6) {
        al.brokenBy = ally.id;
        endAlliance(sim, al, 'abandoned', [{ kind: 'condition', key: 'abandoned_ally' }]);
      }
    }
  }
  return joined;
}
