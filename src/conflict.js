/** Contact and war */
import { orderOf, adjustLegitimacy } from './orderTypes.js';
import { militaryStrength, navalStrength } from './society.js';
import { seaNeighbors } from './travel.js';
import { callAllies } from './diplomacy.js';
import { FIGHTING_AGE, faithKin, randInt } from './util.js';
import { neighbors } from './world.js';
import { territoryCells } from './society.js';
import { createIndividual, currentRuler, killIndividual, livingWith, tryCoup } from './individuals.js';
import { addGrievance, endSociety, getRelation, grievanceOf, killFraction, learnFrom, movePeople, neighborSocieties, setRelation, treeKinship, allianceBetween, alliesOf } from './relations.js';


/** Neighbours get to know each other; some of them go to war. */
export function conflictPhase(sim) {
  const { rng, chronicle } = sim;
  const order = sim.societies.filter(s => !s.extinct);
  for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }

  for (const a of order) {
    if (a.extinct || a.memory.lastWarYear === sim.year) continue;
    // Targets: land neighbours, and — for peoples with ships — anyone across the water
    const land = neighborSocieties(sim, a);
    const targets = land.map(d => [d, false]);
    if (navalStrength(a, sim.world) > 0) {
      const near = new Set(land.map(d => d.id));
      for (const d of seaNeighbors(sim, a)) if (!near.has(d.id)) targets.push([d, true]);
    }
    for (const [d, bySea] of targets) {
      let rel = getRelation(sim, a.id, d.id);
      if (!rel) {
        const kinship = treeKinship(sim, a, d);
        rel = setRelation(sim, a.id, d.id, { kinship, trust: 0.4, grievance: {}, since: sim.year, origin: 'contact' });
        if (kinship < 0.1) chronicle.record({ year: sim.year, type: 'contact', actors: [a.id, d.id], data: bySea ? { bySea: true } : {} });
      }
      if (d.extinct || d.memory.lastWarYear === sim.year) continue;
      if (rel.truceUntil > sim.year) continue; // a truce holds after every war
      if (allianceBetween(sim, a.id, d.id)) continue; // allies don't attack each other

      // Across the sea, an army is only as large as the fleet that carries it
      const A = bySea ? Math.min(militaryStrength(a), 2.5 * navalStrength(a, sim.world)) : militaryStrength(a);
      // Defenders' advantage, greater behind city walls (cities.js)
      const D = militaryStrength(d) * (d.lifestyle === 'settled' ? 1.25 : 1) * (d.stats.works?.walls ? 1.25 : 1);
      // An attacker must reckon with the target's allies, who may come to its aid
      const backing = alliesOf(sim, d).filter(x => x.id !== a.id).reduce((sum, x) => sum + 0.6 * militaryStrength(x), 0);
      const grudge = grievanceOf(rel, a.id);
      // Land hunger: a crowded people covets its neighbours' land (growing stronger as it nears starvation)
      // (living at the limit is normal; only a land past full makes neighbours' fields look worth a war)
      const hungry = Math.max(0, a.stats.pressure - 0.97);
      let p = 0.0005 + a.traits.martial * 0.004 + grudge * 0.02 +
              Math.min(0.012, hungry * 0.12) + (a.happiness < 0.4 ? 0.004 : 0);
      // Lost lands: a free people wants back the provinces where its own people live under foreign rule
      let lost = 0;
      for (const id of d.territory) if (sim.world.cells[id].culture === a.culture) lost++;
      if (lost) p += Math.min(0.003, 0.0008 * lost);
      // Horse peoples ride against settled neighbours for grain and captives (hordes.js)
      const raiders = a.stats.horse && d.lifestyle === 'settled' && !bySea;
      if (raiders) p += 0.003 * (0.5 + a.traits.martial) * ((d.stats.stores || 0) > 0 ? 1.5 : 1);
      // Sea powers fight over the sea lanes: rich, mercantile seafarers are tempting prey and rivals
      const rivals = bySea && d.knowledge.sailing && a.traits.mercantile > 0.35 && a.traits.seafaring > 0.4;
      if (bySea) p = p * 0.5 + (rivals ? 0.0015 * a.traits.mercantile : 0) + 0.001 * a.traits.seafaring * a.traits.martial;
      // War weariness: a people exhausted by recent wars has little appetite for another
      p *= 1 - (a.stats.weariness || 0);
      // Rulers tilt the odds: ambitious and cruel ones start more wars
      const ruler = currentRuler(sim, a);
      if (ruler) p *= 0.7 + ruler.traits.ambition * 0.6 + ruler.traits.cruelty * 0.2;
      // Faith: shared faith restrains, different faiths give zealots a cause
      // Faiths of one root (a schism, schisms.js) hate each other most of all: heresy
      const heresy = faithKin(sim, a.faithId, d.faithId) && a.traits.pious > 0.35;
      const holy = !heresy && a.faithId && d.faithId && a.faithId !== d.faithId && a.traits.pious > 0.6;
      if (a.faithId && a.faithId === d.faithId) p *= 0.6;
      else if (heresy) p += 0.0015 * a.traits.pious * (ruler ? 1 + ruler.traits.zeal : 1) * orderOf(a).holyWar;
      else if (holy) p += 0.0006 * a.traits.pious * (ruler ? 1 + ruler.traits.zeal : 1) * orderOf(a).holyWar;
      // The form of government, and its vigour: young, confident orders expand; old ones stagnate
      p *= orderOf(a).war * (0.6 + 0.8 * (a.order?.legitimacy ?? 0.5));
      p *= Math.min(2, A / Math.max(D + backing, 1)); // rarely attack someone stronger, or well allied
      // Kinship restrains war between related peoples; trust built over time can do the same for strangers
      p *= (1 - rel.kinship * 0.8) * (1 - 0.85 * Math.max(0, Math.min(1, (rel.trust - 0.3) / 0.7)));
      if (rng() >= p) continue;

      const causes = [];
      const previous = chronicle.lastBetween('war', a.id, d.id);
      if (previous) causes.push({ kind: 'event', key: 'previous_war', eventId: previous.id });
      if (grudge > 0.2) causes.push({ kind: 'condition', key: 'grievance', value: +grudge.toFixed(2) });
      if (hungry > 0) causes.push({ kind: 'condition', key: 'land_hunger' });
      if (a.traits.martial > 0.5) causes.push({ kind: 'condition', key: 'martial_culture' });
      if (a.happiness < 0.4) causes.push({ kind: 'condition', key: 'unrest_at_home' });
      if (ruler && ruler.traits.ambition > 0.7) causes.push({ kind: 'condition', key: 'ambitious_ruler' });
      if (holy) causes.push({ kind: 'condition', key: 'holy_war' });
      if (heresy) causes.push({ kind: 'condition', key: 'heresy' });
      if (raiders) causes.push({ kind: 'condition', key: 'plunder' });
      if (a.order.type === 'horde') causes.push({ kind: 'condition', key: 'the_khans_ambition' });
      if (rivals) causes.push({ kind: 'condition', key: 'sea_rivalry' });
      if (lost) causes.push({ kind: 'condition', key: 'lost_lands', value: lost });
      if (!causes.length) causes.push({ kind: 'condition', key: A > D * 1.5 ? 'opportunity' : bySea ? 'plunder' : 'border_dispute' });
      wageWar(sim, a, d, A, D, causes, bySea);
      break; // one war per society per year
    }
  }
}

export function wageWar(sim, a, d, A, D, causes, bySea = false) {
  const { rng, world, chronicle } = sim;
  // Who leads each side: a general (one may rise to the occasion) and, if ambitious, the ruler
  const leaders = {};
  for (const side of [a, d]) {
    let g = livingWith(sim, side, 'general');
    if (!g && rng() < 0.2 * (0.5 + side.traits.martial)) g = createIndividual(sim, side, 'general', { age: randInt(rng, [22, 40]) });
    const r = currentRuler(sim, side);
    leaders[side.id] = [g, r && r.traits.ambition > 0.6 ? r : null].filter(Boolean);
    leaders[side.id].forEach(x => x.tally.wars++);
  }
  // The defender's allies decide whether to march (diplomacy.js)
  const allies = callAllies(sim, a, d);
  for (const x of allies) {
    killFraction(x, 0.03 + rng() * 0.05, FIGHTING_AGE, ['male']);
    x.stats.weariness = Math.min(0.9, (x.stats.weariness || 0) + 0.1);
    x.memory.lastWarYear = sim.year;
    const r = getRelation(sim, x.id, a.id);
    if (r) { addGrievance(r, x.id, 0.1); r.trust = Math.max(0, r.trust - 0.1); }
  }
  const losses = { [a.id]: 0, [d.id]: 0 };
  const sailors = (s, f) => (losses[s.id] += Math.round(killFraction(s, f, FIGHTING_AGE, ['male'])));

  // At sea: a defender with a fleet (its own and its allies') meets the invaders before they land
  let naval = null;
  if (bySea) {
    const Na = navalStrength(a, world);
    const Nd = navalStrength(d, world) + allies.reduce((sum, x) => sum + 0.7 * navalStrength(x, world), 0);
    if (Nd > 0.15 * Na) {
      const aRules = rng() < Na / (Na + Nd * 1.1);
      naval = { winner: aRules ? a.id : d.id };
      sailors(aRules ? a : d, 0.02 + rng() * 0.03);  // ships sink with all hands:
      sailors(aRules ? d : a, 0.07 + rng() * 0.08);  // the beaten fleet loses far more
    }
  }

  let aWins, landed = !naval || naval.winner === a.id;
  if (landed) {
    const D2 = D + allies.reduce((sum, x) => sum + 0.7 * militaryStrength(x), 0);
    aWins = rng() < A / (A + D2);
    const w = aWins ? a : d, l = aWins ? d : a;
    sailors(w, 0.05 + rng() * 0.08);
    losses[l.id] += Math.round(killFraction(l, 0.15 + rng() * 0.2, FIGHTING_AGE, ['male']) + killFraction(l, 0.02 + rng() * 0.03));
  } else aWins = false; // beaten at sea: the invasion never lands
  const w = aWins ? a : d, l = aWins ? d : a;
  w.stats.shock += 0.05;
  l.stats.shock += landed ? 0.2 : 0.1;

  // A victorious attacker takes land (settled) or captives (nomads). From the sea, it seizes a
  // stretch of coast when it wants land; otherwise it raids: grain and captives, then home.
  let cellsTaken = 0, raid = null;
  if (aWins && bySea) {
    const coast = territoryCells(d, world).filter(c => c.coastal && (c.id !== d.capital || d.territory.length === 1));
    const wantsLand = a.lifestyle === 'settled' && d.lifestyle === 'settled' && coast.length &&
                      (a.stats.pressure > 0.92 || rng() < 0.3);
    if (wantsLand) {
      const take = coast[Math.floor(rng() * coast.length)];
      const before = d.territory.length;
      take.ownerId = a.id; a.territory.push(take.id);
      d.territory = d.territory.filter(id => id !== take.id);
      movePeople(d, a, (1 / before) * 0.8);
      cellsTaken = 1;
    } else {
      const grain = (d.stats.stores || 0) * 0.4;
      d.stats.stores = (d.stats.stores || 0) - grain;
      if (a.lifestyle === 'settled' && a.knowledge.pottery) a.stats.stores = (a.stats.stores || 0) + grain * 0.7;
      raid = { captives: Math.round(movePeople(d, a, 0.03)), grain: Math.round(grain) };
    }
  } else if (aWins && a.lifestyle === 'settled' && d.lifestyle === 'settled') {
    const mine = new Set(a.territory);
    const border = territoryCells(d, world).filter(c => neighbors(world, c).some(n => mine.has(n.id)) &&
                                                       (c.id !== d.capital || d.territory.length === 1));
    // Land where the victors' own people live is taken first
    border.sort((x, y) => (y.culture === a.culture) - (x.culture === a.culture));
    const take = border.slice(0, 1 + (rng() < 0.4 ? 1 : 0));
    const before = d.territory.length;
    for (const c of take) { c.ownerId = a.id; a.territory.push(c.id); }
    d.territory = d.territory.filter(id => !take.some(c => c.id === id));
    if (take.length) movePeople(d, a, (take.length / before) * 0.8); // people come with the land
    cellsTaken = take.length;
  } else if (aWins && a.lifestyle === 'nomadic' && d.lifestyle === 'settled') {
    // Riders from the steppe: they carry off grain and captives, and ride home
    const grain = (d.stats.stores || 0) * 0.4;
    d.stats.stores = (d.stats.stores || 0) - grain;
    raid = { captives: Math.round(movePeople(d, a, 0.04)), grain: Math.round(grain) };
  } else if (aWins) {
    movePeople(d, a, 0.05);
  }

  const rel = getRelation(sim, a.id, d.id);
  addGrievance(rel, l.id, 0.3);
  addGrievance(rel, w.id, -0.1);
  rel.trust = Math.max(0, rel.trust - 0.2);
  a.memory.lastWarYear = d.memory.lastWarYear = sim.year;
  rel.truceUntil = sim.year + 10 + Math.floor(rng() * 16); // 10–25 years of truce between these two
  // Both sides grow weary of war (losers more); it fades over a generation (sim.js)
  w.stats.weariness = Math.min(0.9, (w.stats.weariness || 0) + 0.15);
  adjustLegitimacy(w, 0.03); // victory lends a government prestige; defeat costs it
  adjustLegitimacy(l, -0.05);
  l.stats.weariness = Math.min(0.9, (l.stats.weariness || 0) + 0.3);
  if (aWins && !raid) l.stats.stores = (l.stats.stores || 0) * 0.6; // the victors plunder the granaries

  leaders[w.id].forEach(x => x.tally.won++);
  w.traits.martial = Math.min(1, w.traits.martial + 0.01); // victory breeds a martial culture (it fades in peace, see sim.js)
  // Leaders may fall in battle (losers more often)
  const fallen = [...leaders[w.id].filter(() => rng() < 0.06), ...leaders[l.id].filter(() => rng() < 0.15)];

  const warId = chronicle.record({ year: sim.year, type: 'war', actors: [a.id, d.id], cells: [a.capital, d.capital],
    causes, people: [...leaders[a.id], ...leaders[d.id]].map(x => x.id),
    data: { attacker: a.id, winner: w.id, losses, cellsTaken, fallen: fallen.map(x => x.id), allies: allies.map(x => x.id),
            ...(bySea ? { bySea: true, naval, landed, raid } : raid ? { raid } : {}),
            leaders: { [a.id]: leaders[a.id].map(x => x.id), [d.id]: leaders[d.id].map(x => x.id) } } });
  for (const x of fallen) killIndividual(sim, x, 'battle');

  // A defeated defender may produce a martyr, whose death hardens the grudge
  if (aWins && rng() < 0.1) {
    const martyr = createIndividual(sim, d, 'martyr');
    killIndividual(sim, martyr, 'martyred');
    addGrievance(rel, d.id, 0.2);
    d.happiness = Math.min(1, d.happiness + 0.1);
    d.traits.pious = Math.min(1, d.traits.pious + 0.05);
    chronicle.record({ year: sim.year, type: 'martyrdom', actors: [d.id, a.id], people: [martyr.id],
      causes: [{ kind: 'event', key: 'war', eventId: warId }] });
  }

  const crushed = aWins && militaryStrength(l) < 0.3 * militaryStrength(w) && rng() < 0.5;
  if (l.territory.length === 0 || crushed) {
    leaders[w.id].forEach(x => x.tally.conquests++);
    adjustLegitimacy(w, 0.06);
    annex(sim, w, l, warId);
  }
  const general = livingWith(sim, w, 'general');
  if (general) tryCoup(sim, w, general, warId);
}

/** The loser is absorbed: most of its people and all its land go to the winner */
export function annex(sim, w, l, warId) {
  const absorbed = movePeople(l, w, 0.7);
  for (const id of l.territory) { sim.world.cells[id].ownerId = w.id; w.territory.push(id); }
  if (w.lifestyle === 'nomadic' && l.lifestyle === 'settled') w.lifestyle = 'settled'; // conquerors settle down
  l.territory = [];
  const learned = learnFrom(sim, w, l, 0.6);
  sim.chronicle.record({ year: sim.year, type: 'conquest', actors: [w.id, l.id],
    causes: [{ kind: 'event', key: 'war', eventId: warId }], data: { absorbed: Math.round(absorbed), learned } });
  endSociety(sim, l, 'conquered', [w]);
}
