/**
 * Peaceful unions: how states grow larger without conquest.
 *
 *   Royal marriage   Rulers of friendly monarchies marry their houses together. When one line dies
 *                    out with no heir, its crown may pass to the other house, and the realms unite.
 *   Federation       Old allies who have trusted each other for generations, share a faith and are
 *                    not ruled by dynasties (republics, theocracies, chiefdoms) merge by agreement.
 *   Consent          A small people in distress (famine, plague, a failing government) asks to join
 *                    a trusted, prosperous neighbour.
 *
 * The larger or inheriting society absorbs the other: its people, land and skills. United realms can
 * still break apart later through secession and collapse (unrest.js).
 */
import { byId } from './util.js';
import { totalPopulation } from './society.js';
import { getRelation, neighborSocieties, allianceBetween, endSociety, learnFrom, movePeople, recentTroubles } from './relations.js';
import { createIndividual, currentRuler, enthrone, personById } from './individuals.js';
import { adjustLegitimacy, newOrder } from './orderTypes.js';

const DYNASTIC = ['monarchy', 'empire'];

/** Merge `absorbed` into `absorber`. Returns the union event id. */
export function unite(sim, absorber, absorbed, kind, causes, data = {}, people = []) {
  movePeople(absorbed, absorber, 1);
  const cells = [...absorbed.territory];
  for (const id of cells) { sim.world.cells[id].ownerId = absorber.id; absorber.territory.push(id); }
  absorbed.territory = [];
  if (absorber.lifestyle === 'nomadic' && absorbed.lifestyle === 'settled') absorber.lifestyle = 'settled';
  const learned = learnFrom(sim, absorber, absorbed, 0.8);
  // Notable people of the absorbed society now belong to the union; a ruler becomes a statesman
  for (const p of sim.living) {
    if (p.societyId !== absorbed.id) continue;
    p.societyId = absorber.id;
    if (p.role === 'ruler') { p.role = 'statesman'; p.roleSince = sim.year; }
  }
  absorbed.rulerId = null;
  for (const al of sim.alliances || []) if (al.ended === null && (al.a === absorbed.id || al.b === absorbed.id)) al.ended = sim.year;
  adjustLegitimacy(absorber, 0.05);
  const id = sim.chronicle.record({ year: sim.year, type: 'union', actors: [absorber.id, absorbed.id], cells, causes, people,
    data: { kind, learned, cells: cells.length, ...data } });
  endSociety(sim, absorbed, 'united', [absorber]);
  return id;
}

export function unionsPhase(sim) {
  const { rng, chronicle } = sim;
  const active = () => sim.societies.filter(s => !s.extinct);

  // ---- Crowns passing to a married house (set up in individuals.succession when a line dies out)
  for (const s of active()) {
    const inh = s.memory.inheritance;
    if (!inh) continue;
    s.memory.inheritance = null;
    const heirRealm = byId(sim, inh.partnerId);
    const heirRuler = heirRealm && !heirRealm.extinct ? currentRuler(sim, heirRealm) : null;
    if (heirRuler) {
      const house = sim.dynasties[heirRuler.dynastyId - 1];
      unite(sim, heirRealm, s, 'inheritance',
        [{ kind: 'condition', key: 'no_heir' }, { kind: 'condition', key: 'royal_marriage', value: inh.marriedYear },
         ...(inh.deathId ? [{ kind: 'event', key: 'death_of_ruler', eventId: inh.deathId }] : [])],
        { dead: inh.dead, heir: heirRuler.id, house: house ? house.name : null }, [inh.dead, heirRuler.id]);
    } else {
      // The married house is gone too: a new house takes the empty throne
      const ruler = createIndividual(sim, s, 'ruler', { age: 30 + Math.floor(rng() * 20) });
      enthrone(sim, s, ruler, { newDynasty: true });
      if (s.order) s.order.legitimacy = Math.min(s.order.legitimacy, 0.5);
    }
  }

  // ---- Royal marriages between friendly monarchies
  for (const a of active()) {
    if (!DYNASTIC.includes(a.order?.type) || !a.rulerId) continue;
    for (const b of neighborSocieties(sim, a)) {
      if (b.id < a.id || !DYNASTIC.includes(b.order?.type) || !b.rulerId) continue;
      const rel = getRelation(sim, a.id, b.id);
      if (!rel || (a.memory.marriages || []).some(m => m.withId === b.id)) continue;
      if (!(allianceBetween(sim, a.id, b.id) || rel.trust > 0.7) || rng() >= 0.01) continue;
      for (const [x, y] of [[a, b], [b, a]]) (x.memory.marriages ||= []).push({ withId: y.id, year: sim.year });
      const ra = currentRuler(sim, a), rb = currentRuler(sim, b);
      chronicle.record({ year: sim.year, type: 'royal_marriage', actors: [a.id, b.id], people: [ra.id, rb.id],
        causes: [{ kind: 'condition', key: allianceBetween(sim, a.id, b.id) ? 'alliance' : 'trust', value: +rel.trust.toFixed(2) }],
        data: { houses: [sim.dynasties[ra.dynastyId - 1]?.name, sim.dynasties[rb.dynastyId - 1]?.name] } });
    }
  }

  // ---- Federation of old, trusted allies of one faith, not ruled by dynasties
  for (const al of sim.alliances || []) {
    if (al.ended !== null || sim.year - al.since < 50) continue;
    const a = byId(sim, al.a), b = byId(sim, al.b);
    if (a.extinct || b.extinct || DYNASTIC.includes(a.order?.type) || DYNASTIC.includes(b.order?.type)) continue;
    if (a.faithId !== b.faithId || !neighborSocieties(sim, a).includes(b)) continue;
    const rel = getRelation(sim, a.id, b.id);
    if (rel.trust < 0.85 || rng() >= 0.01) continue;
    const [big, small] = totalPopulation(a) >= totalPopulation(b) ? [a, b] : [b, a];
    unite(sim, big, small, 'federation',
      [{ kind: 'condition', key: 'long_alliance', value: sim.year - al.since }, { kind: 'condition', key: 'trust', value: +rel.trust.toFixed(2) },
       ...(a.faithId ? [{ kind: 'condition', key: 'shared_faith' }] : [])],
      { allianceYears: sim.year - al.since });
  }

  // ---- A small people in distress asks to join a trusted, prosperous neighbour
  for (const s of active()) {
    if (s.extinct || totalPopulation(s) > 800 || s.territory.length > 5) continue;
    const plague = s.epidemic || chronicle.lastOf('plague', s.id, sim.year - 10);
    const famine = chronicle.lastOf('famine', s.id, sim.year - 10);
    const failing = (s.order?.legitimacy ?? 1) < 0.3;
    if (!plague && !famine && !failing) continue;
    const host = neighborSocieties(sim, s)
      .filter(t => t.stats.pressure < 1.05 && totalPopulation(t) > 2 * totalPopulation(s))
      .map(t => ({ t, rel: getRelation(sim, s.id, t.id) }))
      .filter(({ t, rel }) => rel && rel.trust >= 0.6 && (allianceBetween(sim, s.id, t.id) || (s.faithId && s.faithId === t.faithId)))
      .sort((x, y) => y.rel.trust - x.rel.trust)[0];
    if (!host || rng() >= 0.03) continue;
    unite(sim, host.t, s, 'consent',
      [...(plague?.id ? [{ kind: 'event', key: 'plague', eventId: plague.id }] : []), ...(famine ? [{ kind: 'event', key: 'famine', eventId: famine.id }] : []),
       ...(failing ? [{ kind: 'condition', key: 'failing_government' }] : []), { kind: 'condition', key: 'trust', value: +host.rel.trust.toFixed(2) }],
      { reason: plague ? 'plague' : famine ? 'famine' : 'disorder' });
  }
}
