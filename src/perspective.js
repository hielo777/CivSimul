/**
 * Biased chronicles: history as one society tells it.
 *
 * The chronicle in sim.chronicle is the true history. Each society also has its own account of
 * the events it took part in, and of its ancestors' past:
 *  - Events from before it (or the ancestor it descends from) could write are **legends**: told
 *    from memory, with numbers swollen and dates vague.
 *  - Written **records** are more exact, but they are still partisan: victories are glorious,
 *    defeats shrink or vanish, enemies are treacherous or heathen, borrowed skills become our own
 *    inventions, and the ruling house's founder is a saviour while its rivals are usurpers.
 *  - How biased a people is depends on its character and government: martial peoples, empires and
 *    military regimes boast most; republics and literate peoples least.
 *
 * Nothing here changes the simulation: accounts are made when the history is read, and are
 * deterministic (the same teller always tells an event the same way). By default a society tells
 * its history as it stands at the end of the run; pass `asOf` to hear it as it was told in an
 * earlier year — with the faith, government and ruling house of that time, and that year's allies.
 *
 * @typedef {Object} AsOf
 * @property {number} year
 * @property {number|null} [faithId]   the teller's faith then
 * @property {string} [order]          its form of government then
 * @property {number|null} [rulerId]   its ruler then
 * @property {(id:number) => ({faithId:number|null, lifestyle:string}|null|undefined)} [stateOf]
 *           how another society stood then (null if it didn't exist)
 */
import { NARRATE } from './narrate.js';
import { TECH } from './tech.js';
import { byId, clamp01, faithKin, listNames } from './util.js';
import { getRelation, grievanceOf } from './relations.js';
import { personById } from './individuals.js';

/** A stable pseudo-random number in [0, 1) for this teller, event and purpose */
function roll(tellerId, eventId, salt) {
  let h = Math.imul(tellerId, 73856093) ^ Math.imul(eventId, 19349663) ^ Math.imul(salt, 83492791);
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** The teller and its ancestors, nearest first */
export function lineage(sim, s) {
  const out = [];
  for (let c = s; c; c = c.parentId ? byId(sim, c.parentId) : null) out.push(c);
  return out;
}

/** Whose memory the teller inherits for a given year: itself, or the ancestor it had not yet left */
export const keeperAt = (chain, year) => chain.find(c => c.foundedYear <= year) || chain[chain.length - 1];

/** How a society tells its history: who "we" are, how proud, which faith and which ruling house */
export function voiceOf(sim, teller, asOf = null) {
  const chain = lineage(sim, teller);
  const type = asOf?.order ?? teller.order?.type;
  const pride = { empire: 0.2, military: 0.25, theocracy: 0.1, monarchy: 0.05, republic: -0.15 }[type] || 0;
  const rulerId = asOf && asOf.rulerId !== undefined ? asOf.rulerId : teller.rulerId;
  const ruler = rulerId ? personById(sim, rulerId) : null;
  return {
    teller, chain, ids: new Set(chain.map(c => c.id)),
    bias: clamp01(0.3 + teller.traits.martial * 0.45 + pride - (teller.knowledge.writing ? 0.1 : 0)),
    pious: teller.traits.pious,
    faithId: asOf && asOf.faithId !== undefined ? asOf.faithId : teller.faithId,
    dynastyId: ruler?.dynastyId ?? null, order: type,
    year: asOf?.year ?? sim.year,
    stateOf: asOf?.stateOf ?? (id => { const o = byId(sim, id); return o && !o.extinct ? o : null; }),
  };
}

/** Were these two allied in that year? */
const alliedIn = (sim, a, b, year) => (sim.alliances || []).some(x =>
  ((x.a === a && x.b === b) || (x.a === b && x.b === a)) && x.since <= year && (x.ended === null || x.ended > year));

/** Does this event belong in the teller's chronicle? */
export function concerns(v, e) {
  const keeper = keeperAt(v.chain, e.year);
  if (e.actors.includes(keeper.id)) return true;
  // The founding of the teller's own faith is told even when it happened elsewhere (a schism too)
  return (e.type === 'faith_founded' || e.type === 'schism') && e.data.faithId === v.faithId && v.faithId !== null;
}

/** Legends swell with each telling: numbers grow, so a band of 60 becomes "hundreds" */
const SWELL = new Set(['deaths', 'losses', 'population', 'leavers', 'absorbed', 'people', 'totalDeaths', 'joined']);
function swell(data, factor) {
  const out = {};
  for (const [k, val] of Object.entries(data || {})) {
    if (!SWELL.has(k)) out[k] = val;
    else if (typeof val === 'number') out[k] = roundish(val * factor);
    else if (val && typeof val === 'object') out[k] = Object.fromEntries(Object.entries(val).map(([id, x]) => [id, roundish(x * factor)]));
    else out[k] = val;
  }
  return out;
}
/** Round to two significant figures, as people do when retelling */
const roundish = x => { if (x < 10) return Math.round(x); const p = 10 ** (Math.floor(Math.log10(x)) - 1); return Math.round(x / p) * p; };
const num = x => roundish(x).toLocaleString('en-US');

/** Another society's name as the teller says it: allied, kindred, treacherous, heathen or barbarian */
export function nameOther(sim, v, n, id) {
  const ancestors = i => v.ids.has(i);
  if (ancestors(id)) return n(id);
  const o = v.stateOf(id) || byId(sim, id); // as they were in the telling year, if known
  if (!o) return n(id);
  const rel = getRelation(sim, v.teller.id, id);
  let adj = '';
  const grudge = rel ? grievanceOf(rel, v.teller.id) : 0;
  if (alliedIn(sim, v.teller.id, id, v.year)) adj = 'allied';
  else if (rel && rel.kinship > 0.5) adj = 'kindred';
  else if (grudge > 0.25) adj = 'treacherous';
  // Faiths of one root: the closest of strangers are heretics (schisms.js)
  else if (faithKin(sim, o.faithId, v.faithId) && v.pious > 0.35) adj = 'heretic';
  // Other faiths are "heathen" to the devout, and to anyone they have a quarrel with
  else if (o.faithId && v.faithId && o.faithId !== v.faithId && (v.pious > 0.7 || (v.pious > 0.45 && grudge > 0.1))) adj = 'heathen';
  else if (o.lifestyle === 'nomadic' && (v.stateOf(v.teller.id) || v.teller).lifestyle === 'settled') adj = 'barbarian';
  return adj ? `${adj} ${n(id)}` : n(id);
}

/**
 * Tell one event as the teller would.
 * @returns {{text:string, form:'record'|'legend', year:number}|null}  null when the teller leaves it out
 */
export function tellAs(sim, v, e, n, x) {
  if (!concerns(v, e)) return null;
  const keeper = keeperAt(v.chain, e.year);
  const written = keeper.memory?.literateSince != null && keeper.memory.literateSince <= e.year;
  const r = salt => roll(v.teller.id, e.id, salt);
  // Legends: numbers grow with age (up to ×3), years blur to the decade or the half-century
  const age = v.year - e.year;
  const ev = written ? e : { ...e, data: swell(e.data, 1.4 + Math.min(1.6, age / 300) + r(1)) };
  const year = written ? e.year : Math.round(e.year / (age > 300 ? 50 : 10)) * (age > 300 ? 50 : 10);
  const us = id => v.ids.has(id) && keeperAt(v.chain, e.year).id === id;
  const ancestors = id => v.ids.has(id);

  const N = id => nameOther(sim, v, n, id);
  const out = text => (text ? { text, form: written ? 'record' : 'legend', year } : null);
  const leaveOut = p => r(9) < p * v.bias * 2; // shameful events are left out, more often by proud peoples
  const plain = () => out(NARRATE[e.type] ? NARRATE[e.type](ev, N, x) : e.type);
  const d = ev.data;
  const sum = o => Object.values(o || {}).reduce((a, b) => a + b, 0);

  switch (e.type) {
    case 'war': {
      const [a, def] = e.actors, w = d.winner;
      const mine = us(a) ? a : us(def) ? def : null;
      if (mine === null) return plain();
      const other = mine === a ? def : a;
      const ours = num((d.losses[mine] || 0) * (1 - 0.6 * v.bias));
      // The enemy always lost more, whatever the truth
      const theirs = num(Math.max((d.losses[other] || 0) * (1 + 1.5 * v.bias), (d.losses[mine] || 0) * (1.2 + v.bias)));
      const fell = (d.fallen || []).filter(id => personById(sim, id)?.societyId === mine);
      const hero = fell.length ? ` ${listNames(fell.map(x.p))} ${fell.length === 1 ? 'dies' : 'die'} a hero's death.` : '';
      if (d.bySea) {
        // Wars across the sea: fleets, landings, raids — and storms to blame for any failure
        if (mine === a && w === a) return out(d.raid
          ? `The ships of the ${n(a)} return from the land of the ${N(def)} laden with plunder and ${num(d.raid.captives * (1 + v.bias))} captives.` + hero
          : `The fleet of the ${n(a)} carries its warriors across the sea and wins a foothold on the coast of the ${N(def)}. ${theirs} of the enemy fall.` + hero);
        if (mine === a) return leaveOut(0.4) ? null : out(d.landed
          ? `The ${n(a)} land on the shores of the ${N(def)}, teach them a lesson, and sail home.` + hero
          : `The fleet of the ${n(a)}, sailing against the ${N(def)}, is scattered by storms.`);
        if (w === def) return out(d.landed
          ? `The ${N(a)} land on the shores of the ${n(def)} and are thrown back into the sea; ${theirs} of the invaders perish.` + hero
          : `The fleet of the ${n(def)} destroys the armada of the ${N(a)}; ${theirs} of the invaders drown.` + hero);
        return d.raid ? out(`Pirates of the ${N(a)} fall upon the coast of the ${n(def)}, burning and pillaging.` + hero)
          : leaveOut(0.2) ? null : out(`By treachery, the ${N(a)} seize a stretch of the ${n(def)} coast.` + hero);
      }
      // Riders from the steppe (hordes.js): plunder for the riders, pillage for their victims
      if (d.raid && w === a) return mine === a
        ? out(`The riders of the ${n(a)} return from the land of the ${N(def)} laden with plunder and ${num(d.raid.captives * (1 + v.bias))} captives.` + hero)
        : out(`Raiders of the ${N(a)} fall upon the ${n(def)}, burning and pillaging; ${theirs} of the raiders are slain.` + hero);
      if (mine === a && w === a)
        return out(`The ${n(a)} march against the ${N(def)} and win a glorious victory` +
          (d.cellsTaken ? `, taking ${d.cellsTaken} cell(s) of their land` : '') + `. ${theirs} of the enemy fall; the ${n(a)} lose only ${ours}.` + hero);
      if (mine === a) return leaveOut(0.35) ? null
        : out(`The ${n(a)} lead a punitive raid against the ${N(def)} and return home` + (r(2) < v.bias ? ' with honour.' : '.') + hero);
      if (w === def)
        return out(`The ${N(a)} fall upon the ${n(def)} without cause and are crushed; ${theirs} of the invaders perish.` + hero);
      return leaveOut(0.2) ? null
        : out(`The ${N(a)} fall upon the ${n(def)}` + (d.cellsTaken ? ` and seize ${d.cellsTaken} cell(s) of their land` : '') +
              `; the ${n(def)} resist heroically against far greater numbers.` + hero);
    }
    case 'conquest': {
      const [w, l] = e.actors;
      if (us(w)) return out(`The ${n(w)} bring the ${N(l)} under their rule; ${num(d.absorbed)} people gain the protection of the ${n(w)}.`);
      return out(`After long and heroic resistance, the ${n(l)} fall at last to the ${N(w)}.`);
    }
    case 'secession': {
      const [p, c] = e.actors;
      const lead = e.people.length ? x.p(e.people[0]) : null;
      if (us(c)) return out(`The ${n(c)} throw off the yoke of the ${N(p)}` + (lead ? ` under the liberator ${lead}` : '') + ' and win their freedom.');
      return leaveOut(0.25) ? null
        : out(`Rebels` + (lead ? ` led by the traitor ${lead}` : '') + ` seize ${d.cells} province(s) of the ${n(p)} and call themselves the ${N(c)}.`);
    }
    case 'revolt': {
      const [realm, freed] = e.actors;
      if (us(freed)) return out(e.data.rejoined
        ? `Our brothers under the yoke of the ${N(realm)} rise and return to the ${n(freed)}.`
        : `The ${n(freed)} throw off the tyranny of the ${N(realm)}` + (e.people.length ? ` under the hero ${x.p(e.people[0])}` : '') +
          (e.data.revived ? ' and are a free people once more.' : ' and win their freedom.'));
      return leaveOut(0.3) ? null : out(`Ungrateful ${e.data.people} in the provinces of the ${n(realm)} rebel` +
        (e.data.rejoined ? `, stirred up by the ${N(freed)}.` : `, and call themselves the ${N(freed)}.`));
    }
    case 'split':
    case 'voyage': {
      const [p, c] = e.actors;
      if (!us(c)) return plain();
      const lead = e.people.length ? `, led by the great ${x.p(e.people[0])}` : '';
      return out(e.type === 'voyage'
        ? `Brave settlers sail from the ${N(p)} across the sea${lead}, and found the ${n(c)} in a land of plenty.`
        : `Our ancestors leave the ${N(p)} to seek a land of their own${lead}, and found the ${n(c)}.`);
    }
    case 'famine': {
      if (leaveOut(0.15)) return null;
      const deaths = num(d.deaths * (1 - 0.5 * v.bias));
      const why = v.pious > 0.55 ? 'The gods send hunger upon' : 'Hunger comes to';
      return out(`${why} the ${n(e.actors[0])}; about ${deaths} perish.`);
    }
    case 'plague':
      return out(`${x.e(d.epidemicId, true)} is brought to the ${n(e.actors[0])} by the ${N(e.actors[1])}` +
        (d.deaths ? `; about ${num(d.deaths * (1 - 0.4 * v.bias))} die.` : '.'));
    case 'learned': {
      const [learner, teacher] = e.actors;
      const tags = listNames(d.tags.map(t => TECH[t].name));
      if (us(learner) && r(3) < v.bias) return out(`The sages of the ${n(learner)} devise ${tags}.`);
      if (us(teacher)) return out(`The ${n(teacher)} generously teach ${tags} to the ${N(learner)}.`);
      return plain();
    }
    case 'discovery':
      return d.inventor ? out(`The wise ${x.p(d.inventor)} of the ${n(e.actors[0])} gives the world ${TECH[d.tag].name}.`) : plain();
    case 'usurpation': {
      const g = personById(sim, d.general);
      if (g?.dynastyId && g.dynastyId === v.dynastyId)
        return out(`${x.p(d.general)}, victor of ${d.won} wars, saves the ${n(e.actors[0])} from ` +
          (d.ruler ? `the weak rule of ${x.p(d.ruler)}` : `a failing ${d.from || 'government'}`) + ` and founds the ${d.house}.`);
      return out(`The usurper ${x.p(d.general)} seizes power over the ${n(e.actors[0])} by force` +
        (d.ruler ? `, casting down the rightful ${x.p(d.ruler)}.` : '.'));
    }
    case 'succession_crisis': {
      if (d.outcome !== 'usurped') return plain();
      const c = personById(sim, d.claimant);
      if (c?.dynastyId && c.dynastyId === v.dynastyId)
        return out(`When ${x.p(d.dead)} dies, ${x.p(d.claimant)} takes up the burden of rule over the ${n(e.actors[0])} and founds the ${d.house}.`);
      return out(`On the death of ${x.p(d.dead)}, the usurper ${x.p(d.claimant)} steals the throne of the ${n(e.actors[0])}` +
        (d.heir ? ` from the rightful heir ${x.p(d.heir)}.` : '.'));
    }
    case 'new_order': {
      if (!us(e.actors[0]) || e.actors[0] !== v.teller.id) return plain();
      const s = n(e.actors[0]), lead = x.p(d.leader);
      if (d.to === v.order) return out({
        empire: `${lead} raises the ${s} to the glory of empire.`,
        theocracy: `The holy ${lead} delivers the ${s} from corruption and rules in the name of the faith.`,
        republic: `${lead} frees the ${s} from tyranny: the people rule themselves.`,
        military: `General ${lead} restores order to the ${s} with a firm hand.`,
      }[d.to] || `${lead} restores rightful rule over the ${s}.`);
      return out(`${lead} imposes ${d.to === 'republic' ? 'the rule of the mob' : d.to === 'military' ? 'military tyranny' : `a false ${d.to}`} on the ${s}; the people suffer under it.`);
    }
    case 'collapse': {
      const [realm, ...parts] = e.actors;
      if (us(realm)) return out(`Ungrateful provinces turn against the ${n(realm)}: the ${listNames(parts.map(N))} break away.`);
      const me = parts.find(us);
      return out(`The ${n(me)} rise from the ruins of the decadent ${N(realm)}.`);
    }
    case 'dissolution':
      if (us(e.actors[0])) return plain();
      return out(`The ${N(e.actors[0])} fall into ruin; their people seek shelter among the ${n(e.actors.find(us))}.`);
    case 'union': {
      const [a, b] = e.actors;
      if (d.kind === 'consent') return us(a)
        ? out(`In their hour of need, the ${N(b)} beg the protection of the ${n(a)}, who take them in.`)
        : out(`The ${n(b)} join the ${N(a)} as equals, by their own free choice.`);
      return plain();
    }
    case 'horde_rises': {
      const [h, ...tribes] = e.actors;
      if (us(h)) return out(`The great khan ${x.p(d.khan)} gathers the tribes under the banner of the ${n(h)}: the ${listNames(tribes.map(N))} ride with him.`);
      const mine = tribes.find(us);
      return out(`Our fathers, the ${n(mine)}, swear to ride with the great khan ${x.p(d.khan)} of the ${N(h)}.`);
    }
    case 'horde_breaks':
      return us(e.actors[0]) && leaveOut(0.3) ? null : plain();
    case 'schism':
      if (d.faithId === v.faithId) return out(`The reformer ${x.p(e.people[0])} restores the true faith among the ${N(e.actors[0])}: ` +
        `${x.f(d.faithId)} is cleansed of the errors of ${x.f(d.from)}.`);
      if (d.from === v.faithId) return out(`The heretic ${x.p(e.people[0])} leads the ${n(e.actors[0])} astray from ${x.f(d.from)} into ${x.f(d.faithId)}.`);
      return plain();
    case 'sack': {
      const [taker, held] = e.actors;
      if (us(taker)) return out(`The ${n(taker)} take ${d.city} by storm, and its riches pass to the victors.`);
      return leaveOut(0.3) ? null : out(`The ${N(taker)} fall upon ${d.city} and put it to the sack` +
        (d.destroyed.length ? `; ${listNames(d.destroyed.map(w => w.name))} ${d.destroyed.length === 1 ? 'is' : 'are'} lost.` : '.'));
    }
    case 'great_work':
      return out(`${d.builder ? `The great ${x.p(d.builder)} raises` : `The ${n(e.actors[0])} raise`} ${d.name}` +
        `${d.name.endsWith(d.city) ? '' : ` in ${d.city}`}, a wonder of the world.`);
    case 'faith_founded':
      if (d.faithId === v.faithId) return out(`The prophet ${x.p(e.people[0])} receives the revelation of ${x.f(d.faithId)} among the ${N(e.actors[0])}.`);
      return out(`The false prophet ${x.p(e.people[0])} leads the ${n(e.actors[0])} astray with ${x.f(d.faithId)}.`);
    case 'conversion':
      if (!us(e.actors[0])) return d.faithId === v.faithId
        ? out(`The ${n(e.actors[1])} bring the light of ${x.f(d.faithId)} to the ${N(e.actors[0])}.`) : plain();
      if (d.faithId === v.faithId) return out(`The ${n(e.actors[0])} see the light of ${x.f(d.faithId)}, brought by the ${N(e.actors[1])}.`);
      return out(`The ${n(e.actors[0])} are led astray by the ${N(e.actors[1])} into ${x.f(d.faithId)}.`);
    case 'founding':
      return out(`In the beginning the ${n(e.actors[0])} were a people of ${num(d.population)}, wanderers under the open sky.`);
    case 'knowledge_lost':
    case 'refuge':
      return leaveOut(0.3) ? null : plain();
    case 'personal': {
      // Our own great are above reproach: their scandals are hushed up, or blamed on slanderers
      if (d.good || !us(e.actors[0])) return plain();
      if (leaveOut(0.6)) return null;
      return out(d.kind === 'madness' ? `${x.p(e.people[0])} grew weary in old age, and the ${n(e.actors[0])} grieved.`
        : `Enemies of ${x.p(e.people[0])} spread slanders about them among the ${n(e.actors[0])}.`);
    }
    default:
      return plain();
  }
}

/**
 * The teller's whole chronicle up to `until`, in order.
 * @returns {{event:HistoryEvent, text:string, form:'record'|'legend', year:number}[]}  plus .omitted (count)
 */
export function chronicleOf(sim, teller, n, x, until = sim.year, asOf = null) {
  const v = voiceOf(sim, teller, asOf);
  const out = [];
  let omitted = 0;
  for (const e of sim.chronicle.events) {
    if (e.year > until) break;
    if (e.data?.minor || !concerns(v, e)) continue;
    const told = tellAs(sim, v, e, n, x);
    if (told) out.push({ event: e, ...told }); else omitted++;
  }
  out.omitted = omitted;
  return out;
}

/** Every actor's account of one event, for comparing versions side by side.
 *  `asOfFor(society)` may give each teller's state at the time of telling. */
export function accountsOf(sim, e, n, x, asOfFor = null) {
  const out = [];
  for (const id of new Set(e.actors)) {
    const s = byId(sim, id);
    if (!s) continue;
    const told = tellAs(sim, voiceOf(sim, s, asOfFor ? asOfFor(s) : null), e, n, x);
    out.push({ society: s, told });
  }
  return out;
}
