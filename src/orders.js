/**
 * Social orders: legitimacy, and how forms of government change.
 *
 * Every order starts with high legitimacy, which wears away with age and is lost faster
 * through famine, defeat, unhappiness and succession crises (and regained through victories,
 * prosperity and charismatic rulers). That gives each state a natural arc: a young order is
 * vigorous and expansive, an old one stagnant and fragile.
 *
 * Orders change when circumstances and people line up:
 *   monarchy → empire        a conquering ruler of a large realm proclaims an empire
 *   … → theocracy            a living prophet of the society's own faith takes power from a weak ruler
 *   … → republic             a literate, mercantile, egalitarian people overthrows a discredited ruler,
 *                            often led by a rebel or a trendsetter
 *   republic/theocracy → …   a failing republic or theocracy falls to a strongman
 *   … → military rule        a victorious general seizes power (see individuals.tryCoup)
 */
import { ORDERS, newOrder, adjustLegitimacy } from './orderTypes.js';
import { createIndividual, currentRuler, endDynasty, enthrone, killIndividual, livingWith } from './individuals.js';
import { recentTroubles } from './relations.js';
import { totalPopulation } from './society.js';
import { collapse } from './unrest.js';

const MIN_AGE = 20; // an order lasts at least this long before it can be replaced

export function ordersPhase(sim) {
  for (const s of sim.societies) {
    if (s.extinct) continue;
    // Form follows way of life: nomads live in bands, settled peoples start as chiefdoms
    if (s.lifestyle === 'nomadic') {
      if (s.order.type !== 'band' && s.order.type !== 'horde') s.order = newOrder('band', sim.year, 0.7); // hordes: hordes.js
      continue;
    }
    if (s.order.type === 'band') { s.order = newOrder('chiefdom', sim.year, 0.8); continue; }

    // Legitimacy drifts: age wears it down; prosperity and a charismatic ruler build it up
    const ruler = currentRuler(sim, s);
    let drift = -0.003 * ORDERS[s.order.type].decay;
    if (s.stats.pressure < 0.95) drift += 0.002;
    drift -= s.stats.shock * 0.02;
    if (s.happiness < 0.3) drift -= 0.004;
    if (ruler) drift += (ruler.traits.charisma - 0.5) * 0.004;
    if (s.stats.works?.palace) drift += 0.0015; // great works lend a government awe (cities.js)
    if (s.stats.works?.temple) drift += 0.001;
    adjustLegitimacy(s, drift);

    // An old, overstretched, discredited great realm may fall apart all at once
    const age = sim.year - s.order.since;
    if (s.territory.length >= 25 && s.order.legitimacy < 0.25 && age >= 60 && ['empire', 'monarchy'].includes(s.order.type) &&
        sim.rng() < 0.04) {
      const causes = [{ kind: 'condition', key: 'low_legitimacy', value: +s.order.legitimacy.toFixed(2) },
                      { kind: 'condition', key: 'overextension', value: s.territory.length },
                      { kind: 'condition', key: 'old_order', value: age }, ...recentTroubles(sim, s)];
      if (collapse(sim, s, causes)) continue;
    }

    if (totalPopulation(s) >= 200 && sim.year - s.order.since >= MIN_AGE) tryChange(sim, s, ruler);
  }
}

function tryChange(sim, s, ruler) {
  const { rng } = sim;
  const { type, legitimacy: L } = s.order;
  const cond = (key, value) => ({ kind: 'condition', key, ...(value !== undefined ? { value } : {}) });
  const low = cond('low_legitimacy', +L.toFixed(2));

  // An empire is proclaimed by the ruler of a large, confident realm that has conquered during the reign
  if (type === 'monarchy' && ruler && s.territory.length >= 20 && L > 0.5) {
    const conquests = sim.chronicle.events.filter(e => e.type === 'conquest' && e.actors[0] === s.id && e.year >= ruler.roleSince);
    if (conquests.length && rng() < 0.05) {
      return change(sim, s, 'empire', { leader: ruler,
        causes: [{ kind: 'event', key: 'conquest', eventId: conquests.at(-1).id }, cond('great_realm', s.territory.length)] });
    }
  }

  // A living prophet of the society's own faith takes power from a weak government
  const prophet = livingWith(sim, s, 'prophet');
  const ownProphet = prophet && s.faithId && sim.faiths[s.faithId - 1].founderId === prophet.id;
  if (['chiefdom', 'monarchy', 'empire', 'military'].includes(type) && ownProphet &&
      s.traits.pious > 0.5 && L < 0.6 && rng() < 0.04 * s.traits.pious) {
    return change(sim, s, 'theocracy', { leader: prophet, deposed: ruler,
      causes: [low, cond('devotion', +s.traits.pious.toFixed(2)), cond('living_prophet')] });
  }

  // A literate, mercantile, egalitarian people overthrows a discredited ruler
  const ideals = (s.traits.mercantile + s.traits.egalitarian) / 2;
  if (['monarchy', 'empire', 'military', 'theocracy'].includes(type) && s.knowledge.writing && ideals > 0.45 && L < 0.45) {
    const rebel = livingWith(sim, s, 'rebel'), trendsetter = livingWith(sim, s, 'trendsetter');
    if (rng() < 0.012 * (1 + (rebel ? 1 : 0) + (trendsetter ? 0.5 : 0))) {
      const leader = rebel || trendsetter || createIndividual(sim, s, 'statesman');
      return change(sim, s, 'republic', { leader, deposed: ruler,
        causes: [low, cond('civic_ideals', +ideals.toFixed(2)), cond('literacy'), ...(rebel ? [cond('rebellion')] : [])] });
    }
  }

  // A failing republic or theocracy falls to a strongman: a general if there is one
  if (['republic', 'theocracy'].includes(type) && L < 0.25 && rng() < 0.03) {
    const general = livingWith(sim, s, 'general');
    const leader = general || createIndividual(sim, s, 'ruler', { age: 30 + Math.floor(rng() * 20) });
    return change(sim, s, general ? 'military' : 'monarchy', { leader, deposed: ruler, causes: [low, cond('disorder')] });
  }
}

/** Replace a society's order, install its leader, and record it in the chronicle */
function change(sim, s, to, { leader, deposed = null, causes }) {
  const from = s.order.type;
  const legitimacy = to === 'empire' ? Math.min(1, s.order.legitimacy + 0.15) : 0.85;
  if (deposed && deposed !== leader) {
    s.rulerId = null; // so the deposed ruler's death doesn't trigger a succession
    killIndividual(sim, deposed, 'deposed');
  }
  if (to === 'republic') {
    if (s.lastDynastyId) endDynasty(sim, s.lastDynastyId);
    s.lastDynastyId = null;
    s.rulerId = null;
    leader.role = 'statesman';
    leader.roleSince = sim.year;
  } else if (to === 'theocracy') {
    enthrone(sim, s, leader, { dynastic: false });
  } else if (to !== 'empire') {
    enthrone(sim, s, leader, { newDynasty: true }); // military rule or a restored monarchy
  }
  s.order = newOrder(to, sim.year, legitimacy);
  s.happiness = Math.min(1, s.happiness + 0.05);
  s.stats.shock *= 0.5;
  sim.chronicle.record({ year: sim.year, type: 'new_order', actors: [s.id],
    people: [leader.id, ...(deposed && deposed !== leader ? [deposed.id] : [])],
    causes: [...causes, ...recentTroubles(sim, s)],
    data: { from, to, leader: leader.id, deposed: deposed && deposed !== leader ? deposed.id : null } });
}
