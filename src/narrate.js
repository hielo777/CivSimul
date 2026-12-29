/** Turns chronicle events into readable sentences */
import { listNames } from './util.js';
import { TECH } from './tech.js';
import { DISASTERS } from './disasters.js';

/**
 * Turn an event into a readable line. Each society could later get its own biased version.
 * Every narrator gets (event, n, x): n(id) names a society; x.p(id) names a person, x.f(id) a faith,
 * x.e(id, capitalise) an epidemic.
 * Narration happens when the history is read, so people carry the epithets they earned later.
 */
/** "; about 1,200 die (a third of the people)." — deaths of an epidemic in one society */
function deathText(e) {
  const d = e.data.deaths, sh = e.data.share;
  if (!d) return '.';
  const part = sh >= 0.45 ? 'half the people' : sh >= 0.28 ? 'a third of the people' : sh >= 0.18 ? 'a fifth of the people'
             : sh >= 0.09 ? 'one in ten' : null;
  return `; about ${d.toLocaleString('en-US')} die${part ? ` (${part})` : ''}.`;
}

/** What happens to each kind of great work in a sack (cities.js) */
const RUIN = { walls: () => 'throw down its walls', temple: () => 'desecrate its great temple', palace: w => `loot ${w.name}`,
               library: () => 'burn its great library', harbour: () => 'burn its harbour' };

/** Personal lives (lives.js): P is the person, S the society */
const PERSONAL = {
  feast:        (e, P, S) => `${P} of the ${S} holds ${e.data.title}; the people speak of it for years.`,
  games:        (e, P, S) => `${P} holds ${e.data.title}, and the ${S} flock to watch.`,
  patronage:    (e, P, S) => `${P} becomes patron of the ${e.data.title}${e.data.city ? ` of ${e.data.city}` : ''}, and new ideas flourish among the ${S}.`,
  romance:      (e, P, S) => `The love of ${P} becomes a song sung across the land of the ${S}.`,
  generosity:   (e, P, S) => `In hard times ${P} opens the granaries to the hungry of the ${S}.`,
  treatise:     (e, P, S) => `${P} of the ${S} writes ${e.data.title}.`,
  fashion:      (e, P, S) => `${P} makes ${e.data.title} the fashion among the ${S}.`,
  ascetic:      (e, P, S) => `The prophet ${P} spends ${e.data.title} in prayer, and the ${S} marvel at it.`,
  feat:         (e, P, S) => `${P} of the ${S} ${e.data.title}.`,
  affair:       (e, P, S) => `Scandal among the ${S}: the love affair of ${P} with a courtier is the talk of the land.`,
  extravagance: (e, P, S) => `${P} empties the stores of the ${S} to build ${e.data.title}.`,
  corruption:   (e, P, S) => `${P} of the ${S} is caught taking bribes.`,
  madness:      (e, P, S) => `${P}, ruler of the ${S}, falls into madness.`,
  disgrace:     (e, P, S) => `The prophet ${P} falls from grace in a scandal that shakes the faithful of the ${S}.`,
  feud:         (e, P, S, x) => `A bitter feud between ${P} and ${x.p(e.people[1])} divides the ${S}.`,
};

export const NARRATE = {
  founding:       (e, n) => `${n(e.actors[0])} appear as a band of ${e.data.population} nomads.`,
  discovery:      (e, n, x) => e.data.inventor
    ? `${x.p(e.data.inventor)} of the ${n(e.actors[0])} invents ${TECH[e.data.tag].name}.`
    : `${n(e.actors[0])} discover ${TECH[e.data.tag].name}.`,
  knowledge_lost: (e, n) => `${n(e.actors[0])} have forgotten ${listNames(e.data.tags.map(t => TECH[t].name))}.`,
  famine:         (e, n) => `Famine strikes ${n(e.actors[0])}` +
                            (e.data.until > e.year ? `, lasting until year ${e.data.until}` : '') +
                            `; about ${e.data.deaths} perish.`,
  migration:      (e, n) => `${n(e.actors[0])} migrate from (${e.data.from}) to (${e.data.to}).`,
  settlement:     (e, n) => `${n(e.actors[0])} settle down to farm.`,
  split:          (e, n, x) => `${e.data.leavers} people leave the ${n(e.actors[0])} and found the ${n(e.actors[1])} at (${e.data.to})` +
                               (e.people.length ? `, led by ${x.p(e.people[0])}.` : '.'),
  extinction:     (e, n) => `The last of the ${n(e.actors[0])} die out or scatter.`,
  expansion:      (e, n) => `The ${n(e.actors[0])} claim new land` +
                            (e.data.until > e.year ? ` until year ${e.data.until}` : '') +
                            ` (+${e.data.gained}, now ${e.data.size} cells).`,
  contact:        (e, n) => `The ${n(e.actors[0])} meet the ${n(e.actors[1])}` +
                            (e.data?.bySea ? ' across the sea' : '') + '; any shared ancestry is long forgotten.',
  voyage:         (e, n, x) => `${e.data.leavers} settlers sail from the ${n(e.actors[0])} ` +
                               (e.data.overseas ? `to ${e.data.landmassKind === 'continent' ? 'a distant continent' : 'an island'} ` : 'across the water ') +
                               `and found the ${n(e.actors[1])} at (${e.data.to})` + (e.people.length ? `, led by ${x.p(e.people[0])}.` : '.'),
  trade_route:    (e, n) => `Ships begin to trade between the ${n(e.actors[0])} and the ${n(e.actors[1])}.`,
  learned:        (e, n) => `The ${n(e.actors[0])} learn ${listNames(e.data.tags.map(t => TECH[t].name))} from the ${n(e.actors[1])}` +
                            (e.data.bySea ? ' by sea.' : '.'),
  war:            (e, n, x) => {
    const [a, d] = e.actors;
    const deaths = Object.values(e.data.losses).reduce((s, v) => s + v, 0);
    const led = id => (e.data.leaders?.[id]?.length ? ` (led by ${listNames(e.data.leaders[id].map(x.p))})` : '');
    const f = e.data.fallen || [];
    const fallen = f.length ? ` ${listNames(f.map(x.p))} ${f.length === 1 ? 'falls' : 'fall'} in battle.` : '';
    const aided = e.data.allies?.length ? `, aided by the ${listNames(e.data.allies.map(n))}` : '';
    if (e.data.bySea) {
      const atSea = e.data.naval ? (e.data.naval.winner === a ? 'win the battle at sea, ' : '') : '';
      let end;
      if (!e.data.landed) end = `the fleet of the ${n(a)} is defeated at sea and turns back`;
      else if (e.data.winner !== a) end = `${atSea}land, and are driven back into the sea`;
      else if (e.data.cellsTaken) end = `${atSea}land, and seize a stretch of coast`;
      else if (e.data.raid) end = `${atSea}land, and sail home with plunder and ${e.data.raid.captives} captives`;
      else end = `${atSea}land, and win`;
      return `The ${n(a)}${led(a)} sail against the ${n(d)}${led(d)}${aided}; ` +
        (e.data.landed ? `they ${end}` : end) + `. About ${deaths} die.` + fallen;
    }
    if (e.data.raid && e.data.winner === a)
      return `The horsemen of the ${n(a)}${led(a)} raid the ${n(d)}${led(d)}${aided}, and ride home with grain and ${e.data.raid.captives} captives. About ${deaths} die.` + fallen;
    return `The ${n(a)}${led(a)} attack the ${n(d)}${led(d)}${aided}; ` +
      (e.data.winner === a ? `the ${n(a)} win` + (e.data.cellsTaken ? ` and take ${e.data.cellsTaken} cell(s)` : '')
                           : 'the attack is repelled') + `. About ${deaths} die.` + fallen;
  },
  conquest:       (e, n) => `The ${n(e.actors[1])} are conquered by the ${n(e.actors[0])}; ${e.data.absorbed} people are absorbed` +
                            (e.data.learned.length ? `, and the conquerors learn ${listNames(e.data.learned.map(t => TECH[t].name))}` : '') + '.',
  disaster:       (e, n) => {
    const deaths = Object.values(e.data.deaths).reduce((x, y) => x + y, 0);
    return `${DISASTERS[e.data.kind].label} strikes the ${listNames(e.actors.map(n))}` +
      (deaths ? `; about ${deaths} die` : '') + (e.data.devastated ? '; the land is left uninhabitable' : '') + '.';
  },
  secession:      (e, n, x) => `The ${n(e.actors[1])} break away from the ${n(e.actors[0])}` +
                               (e.people.length ? ` under ${x.p(e.people[0])}` : '') +
                               `, taking ${e.data.cells} cell(s) and ${e.data.people} people.`,
  revolt:         (e, n, x) => e.data.rejoined
    ? `The ${e.data.people} under the rule of the ${n(e.actors[0])} rise in revolt; ${e.data.cells} provinces return to the ${n(e.actors[1])}.`
    : `The ${e.data.people} rise against the ${n(e.actors[0])}` + (e.people.length ? ` under ${x.p(e.people[0])}` : '') +
      (e.data.revived ? `, and the ${n(e.actors[1])} are free again after ${e.data.years ? `${e.data.years} years of` : 'long'} foreign rule.`
                      : `, and win their freedom as the ${n(e.actors[1])}.`),
  dissolution:    (e, n, x) => `The ${n(e.actors[0])} fall apart` +
                               (e.people.length ? ` in a revolt led by ${x.p(e.people[0])}` : '') +
                               `; their people join the ${listNames(e.actors.slice(1).map(n))}.`,
  alliance:       (e, n) => `The ${n(e.actors[0])} and the ${n(e.actors[1])} swear an alliance` +
                            (e.data.against ? ` against the ${n(e.data.against)}.` : ' of friendship.'),
  alliance_broken: (e, n) => {
    const [a, b] = e.actors, years = e.data.years;
    switch (e.data.reason) {
      case 'abandoned': return `Abandoned in war, the alliance of the ${n(a)} and the ${n(b)} breaks after ${years} years.`;
      case 'ambition':  return `An ambitious ruler casts aside the ${years}-year alliance of the ${n(a)} and the ${n(b)}.`;
      case 'lapsed':    return `With the danger past, the alliance of the ${n(a)} and the ${n(b)} lapses after ${years} years.`;
      default:          return `Distrust ends the ${years}-year alliance of the ${n(a)} and the ${n(b)}.`;
    }
  },
  union:          (e, n, x) => {
    const [a, b] = e.actors;
    switch (e.data.kind) {
      case 'inheritance': return `With the death of ${x.p(e.data.dead)} without an heir, the crown of the ${n(b)} passes to ` +
                                 `${x.p(e.data.heir)} of the ${n(a)}${e.data.house ? ` (${e.data.house})` : ''}; the two realms are united.`;
      case 'federation':  return `After ${e.data.allianceYears} years of alliance, the ${n(b)} and the ${n(a)} unite as one people.`;
      default:            return `Stricken by ${e.data.reason === 'disorder' ? 'disorder' : e.data.reason}, the ${n(b)} ask to join the ${n(a)}, who take them in.`;
    }
  },
  royal_marriage: (e, n, x) => `A royal marriage joins the houses of ${x.p(e.people[0])} of the ${n(e.actors[0])} and ${x.p(e.people[1])} of the ${n(e.actors[1])}.`,
  collapse:       (e, n) => `The ${e.data.wasEmpire ? 'empire' : 'realm'} of the ${n(e.actors[0])} falls apart into ${e.data.pieces} states: ` +
                            `the ${listNames(e.actors.slice(1).map(n))} go their own way.`,
  refuge:         (e, n) => `The ${n(e.actors[0])} lose their home and wander as refugees to (${e.data.to}).`,
  epidemic:       (e, n, x) => `${x.e(e.data.epidemicId, true)} breaks out among the ${n(e.actors[0])}` + deathText(e).slice(0, -1) +
                               ((e.data.societies || 0) > 1 ? `; it will reach ${e.data.societies} societies and kill about ${e.data.totalDeaths.toLocaleString('en-US')} in all.` : '.'),
  plague:         (e, n, x) => `${x.e(e.data.epidemicId, true)} reaches the ${n(e.actors[0])} from the ${n(e.actors[1])}` +
                               (e.data.gap > 0.3 ? ', who have no defence against it' : '') + deathText(e),

  // --- Notable individuals
  dynasty_founded:   (e, n, x) => `${x.p(e.people[0])} becomes the first ruler of the ${n(e.actors[0])}, founding the ${e.data.house}.`,
  ruler_death:       (e, n, x) => `${x.p(e.people[0])}, ${e.data.title || 'ruler'} of the ${n(e.actors[0])}, ` +
                                  (e.data.cause === 'battle' ? 'falls in battle' : 'dies') + ` after a ${e.data.reign}-year reign.`,
  succession_crisis: (e, n, x) => e.data.outcome === 'usurped'
    ? `${e.data.heir ? `Brushing aside the heir ${x.p(e.data.heir)}, ` : `With no heir to follow ${x.p(e.data.dead)}, `}` +
      `${x.p(e.data.claimant)} seizes power over the ${n(e.actors[0])} and founds the ${e.data.house}.`
    : `The death of ${x.p(e.data.dead)} divides the ${n(e.actors[0])}: ${x.p(e.data.heir)} takes the throne, ` +
      `but ${x.p(e.data.claimant)} refuses to yield.`,
  usurpation:        (e, n, x) => `${x.p(e.data.general)}, victor of ${e.data.won} wars, overthrows ` +
                                  (e.data.ruler ? x.p(e.data.ruler) : `the ${e.data.from || 'government'}`) +
                                  ` and rules the ${n(e.actors[0])} by force, founding the ${e.data.house}.`,
  new_order:         (e, n, x) => {
    const s = n(e.actors[0]), lead = x.p(e.data.leader), dep = e.data.deposed ? x.p(e.data.deposed) : null;
    switch (e.data.to) {
      case 'empire':    return `${lead} proclaims the ${s} an empire.`;
      case 'theocracy': return `The prophet ${lead} takes power${dep ? `, deposing ${dep}` : ''}: the ${s} become a theocracy.`;
      case 'republic':  return `${lead} leads a revolution${dep ? ` against ${dep}` : ''}: the ${s} become a republic.`;
      case 'military':  return `General ${lead} ends the ${e.data.from} of the ${s} and rules by force.`;
      default:          return `${lead} ends the ${e.data.from} of the ${s} and restores rule by a single sovereign.`;
    }
  },
  faith_founded:     (e, n, x) => `The prophet ${x.p(e.people[0])} founds ${x.f(e.data.faithId)} among the ${n(e.actors[0])}` +
                                  (e.data.replaces ? `, replacing ${x.f(e.data.replaces)}.` : '.'),
  prophet_death:     (e, n, x) => `The prophet ${x.p(e.people[0])} dies; ${x.f(e.data.faithId)} is followed by ` +
                                  `${e.data.followers} ${e.data.followers === 1 ? 'society' : 'societies'}.`,
  conversion:        (e, n, x) => `The ${n(e.actors[0])} adopt ${x.f(e.data.faithId)} from the ${n(e.actors[1])}` +
                                  (e.data.from ? `, abandoning ${x.f(e.data.from)}.` : '.'),
  cultural_shift:    (e, n, x) => `${x.p(e.people[0])} turns the ${n(e.actors[0])} toward ${e.data.label}.`,
  horde_rises:       (e, n, x) => `${x.p(e.data.khan)} becomes khan of the ${n(e.actors[0])} and unites the ${listNames(e.actors.slice(1).map(n))} ` +
                                  `into one great horde of about ${e.data.population.toLocaleString('en-US')} people.`,
  horde_breaks:      (e, n, x) => `${e.data.khan ? `With the death of ${x.p(e.data.khan)}, t` : 'T'}he horde of the ${n(e.actors[0])} breaks apart` +
                                  (e.actors.length > 1 ? `; the ${listNames(e.actors.slice(1).map(n))} ride their own way.` : '.'),
  schism:            (e, n, x) => `${x.p(e.people[0])} breaks with ${x.f(e.data.from)} among the ${n(e.actors[0])} and preaches ${x.f(e.data.faithId)}` +
                                  (e.actors.length > 1 ? `; the ${listNames(e.actors.slice(1).map(n))} follow at once.` : '.'),

  // --- Cities and great works
  city_founded:      (e, n) => e.data.capital ? `The capital of the ${n(e.actors[0])} grows into the city of ${e.data.city}.`
                                              : `The city of ${e.data.city} grows up in the land of the ${n(e.actors[0])}.`,
  great_work:        (e, n, x) => `${e.data.builder ? `Under ${x.p(e.data.builder)}, t` : 'T'}he ${n(e.actors[0])} build ${e.data.name}` +
                                  (e.data.name.endsWith(e.data.city) ? '.' : ` in ${e.data.city}.`),
  sack:              (e, n) => `The ${n(e.actors[0])} sack ${e.data.city}` +
                                (e.data.destroyed.length ? ` and ${listNames(e.data.destroyed.map(w => RUIN[w.type](w)))}.` : '.'),
  city_ruined:       (e, n) => `${e.data.city}, once a city of the ${n(e.actors[0])}, is abandoned and falls into ruin` +
                                (e.data.works.length ? `, with ${listNames(e.data.works)}.` : '.'),
  personal:          (e, n, x) => PERSONAL[e.data.kind](e, x.p(e.people[0]), n(e.actors[0]), x),
  martyrdom:         (e, n, x) => `${x.p(e.people[0])} of the ${n(e.actors[0])} dies a martyr resisting the ${n(e.actors[1])}.`,
};
