/**
 * Personal lives: what notable people do that sets them apart, and the scandals that bring them low.
 *
 * Beyond wars and reforms, the lives of the great move their people. A ruler's great feast or a famous
 * love lifts the mood of a realm; a patron of poets or a sage's treatise sparks new ideas; a fashion
 * or a festival gets people mixing, at home and with their neighbours. An affair, an extravagance or
 * a ruler's madness does the opposite.
 *
 * These effects work through three levels kept for each society, which fade over a decade or two:
 *   s.stats.glamour      happiness from the lives of its great (−0.15 to +0.15, added to the people's mood)
 *   s.stats.inspiration  creativity: discoveries, and skills learned from trade partners, up to 60% likelier
 *   s.stats.festivity    social life: trust grows faster with every neighbour, and new fashions catch on (0–1)
 * plus the government's legitimacy, which triumphs raise and scandals lower.
 *
 * Every episode is recorded as a 'personal' event (data.kind says which), names the person, and counts
 * toward their deeds, epithets and legacy (deeds.js).
 */
import { clamp01 } from './util.js';
import { totalPopulation } from './society.js';
import { adjustLegitimacy } from './orderTypes.js';
import { citiesOf } from './cities.js';

/** How often each role's life makes history (per person per year) */
const RATE = { ruler: 0.012, chief: 0.01, prophet: 0.03, inventor: 0.03, general: 0.02, statesman: 0.04, trendsetter: 0.05, rebel: 0.01 };

/**
 * Each kind of episode: who can have it, how likely (from their character), what it does.
 * good: a distinction (true) or a scandal (false). imp: how much it matters to the story.
 */
export const EPISODES = {
  feast:       { good: true,  imp: 1, roles: ['ruler', 'chief'], w: p => p.traits.charisma + p.traits.ambition * 0.5,
                 fx: { glamour: 0.06, festivity: 0.4, stores: 0.1 } },
  games:       { good: true,  imp: 1, roles: ['ruler', 'general'], w: p => p.traits.ambition * 0.8, need: s => s.lifestyle === 'settled',
                 fx: { glamour: 0.04, festivity: 0.5, martial: 0.02 } },
  patronage:   { good: true,  imp: 2, roles: ['ruler', 'statesman'], w: p => p.traits.curiosity * 1.2, need: s => s.lifestyle === 'settled',
                 fx: { inspiration: 0.3, glamour: 0.03, curious: 0.02 } },
  romance:     { good: true,  imp: 1, roles: ['ruler', 'general', 'rebel', 'trendsetter'], w: p => p.traits.charisma * 0.7,
                 fx: { glamour: 0.08 } },
  generosity:  { good: true,  imp: 2, roles: ['ruler', 'prophet', 'chief'], w: p => p.traits.charisma + p.traits.zeal * 0.5 - p.traits.cruelty,
                 need: s => (s.stats.hunger ?? 0) > 1 || s.stats.shock > 0.15, fx: { glamour: 0.08, legitimacy: 0.05, stores: 0.3 } },
  treatise:    { good: true,  imp: 1, roles: ['inventor', 'statesman', 'prophet'], w: p => p.traits.curiosity * 1.5,
                 fx: { inspiration: 0.25, curious: 0.01 } },
  fashion:     { good: true,  imp: 1, roles: ['trendsetter', 'ruler'], w: p => (p.role === 'trendsetter' ? 2 : 0.3) * p.traits.charisma,
                 fx: { festivity: 0.5, glamour: 0.04, mercantile: 0.02 } },
  ascetic:     { good: true,  imp: 1, roles: ['prophet'], w: p => p.traits.zeal * 1.5,
                 fx: { glamour: 0.03, pious: 0.03 } },
  feat:        { good: true,  imp: 1, roles: ['general', 'ruler'], w: p => (p.role === 'general' ? 1 : 0.3) * (p.traits.ambition + p.traits.cruelty * 0.5),
                 fx: { glamour: 0.04, martial: 0.02, legitimacy: 0.02 } },
  affair:      { good: false, imp: 2, roles: ['ruler', 'prophet', 'general', 'statesman'], w: p => (1 - p.traits.zeal) * 0.6 + p.traits.charisma * 0.2,
                 fx: { glamour: -0.06, legitimacy: -0.06 } },
  extravagance:{ good: false, imp: 2, roles: ['ruler'], w: p => p.traits.ambition * 0.5 + (1 - p.traits.curiosity) * 0.3, need: s => s.lifestyle === 'settled',
                 fx: { glamour: -0.07, legitimacy: -0.04, stores: 0.4, festivity: 0.2 } },
  corruption:  { good: false, imp: 1, roles: ['statesman', 'general'], w: p => p.traits.ambition * 0.8 + p.traits.cruelty * 0.4,
                 fx: { glamour: -0.04, legitimacy: -0.05 } },
  madness:     { good: false, imp: 2, roles: ['ruler'], w: (p, sim) => (sim.year - p.born >= 55 ? 0.35 : 0),
                 fx: { glamour: -0.08, legitimacy: -0.1, inspiration: -0.1 } },
  disgrace:    { good: false, imp: 2, roles: ['prophet'], w: p => (1 - p.traits.zeal) * 0.8,
                 fx: { glamour: -0.05, pious: -0.05 } },
  feud:        { good: false, imp: 1, roles: ['ruler', 'general', 'statesman', 'prophet', 'rebel'], w: p => p.traits.ambition * 0.6 + p.traits.cruelty * 0.3,
                 need: (s, sim, p) => !!rivalOf(sim, s, p), fx: { glamour: -0.05, festivity: -0.3 } },
};

const pick = (rng, list) => list[Math.floor(rng() * list.length)];
const rivalOf = (sim, s, p) => sim.living.find(q => q !== p && q.societyId === s.id && ['ruler', 'general', 'statesman', 'prophet', 'rebel'].includes(q.role)) || null;

const FEASTS = ['the Feast of a Hundred Days', 'the Feast of Lamps', 'the Feast of the Harvest Moon', 'the Great Feast', 'the Feast of Seven Courts'];
const GAMES = ['the Games', 'the Great Hunt', 'the Horse Races', 'the Contest of Champions'];
const ARTS = ['poets', 'singers', 'astronomers', 'builders', 'healers', 'scribes', 'mathematicians', 'storytellers', 'painters'];
const BOOKS = ['the Book of the Stars', 'the Book of Measures', 'the Treatise on Healing', 'the Book of Rivers', 'the Treatise on Numbers',
  'the Book of Seasons', 'the Sayings', 'the Book of the Earth', 'the Treatise on Metals'];
const FASHIONS = ['long braided hair', 'painted faces', 'bright woven cloaks', 'a new kind of dance', 'masks at festivals',
  'bronze rings', 'songs of the sea', 'tall headdresses', 'dyed robes', 'evening storytelling'];
const RETREATS = ['forty days in the desert', 'a year on a mountain', 'seven years of silence', 'a long fast'];
const FEATS = ['killed a great beast with a spear', 'won a famous single combat', 'swam a flooded river in armour', 'climbed the highest peak'];
const FOLLIES = ['a pleasure garden of a thousand lamps', 'a golden barge', 'a palace of mirrors', 'a hunting park walled in stone', 'a menagerie of strange beasts'];

/** The words of an episode, chosen when it happens (titles that set the person apart) */
function details(sim, s, p, kind) {
  const { rng } = sim;
  const city = citiesOf(sim, s)[0]?.name ?? null;
  switch (kind) {
    case 'feast': return { title: pick(rng, FEASTS) };
    case 'games': return { title: `${pick(rng, GAMES)} of ${p.name}` };
    case 'patronage': return { title: pick(rng, ARTS), city };
    case 'treatise': return { title: pick(rng, BOOKS) };
    case 'fashion': return { title: pick(rng, FASHIONS) };
    case 'ascetic': return { title: pick(rng, RETREATS) };
    case 'feat': return { title: pick(rng, FEATS) };
    case 'extravagance': return { title: pick(rng, FOLLIES) };
    case 'feud': return { rival: rivalOf(sim, s, p).id };
    default: return {};
  }
}

/** Apply an episode's effects to the society */
function apply(sim, s, fx) {
  const st = s.stats;
  if (fx.glamour) st.glamour = Math.max(-0.15, Math.min(0.15, (st.glamour || 0) + fx.glamour));
  if (fx.inspiration) st.inspiration = Math.max(0, Math.min(0.6, (st.inspiration || 0) + fx.inspiration));
  if (fx.festivity) st.festivity = clamp01((st.festivity || 0) + fx.festivity);
  if (fx.legitimacy) adjustLegitimacy(s, fx.legitimacy);
  if (fx.stores) st.stores = (st.stores || 0) * (1 - fx.stores);
  for (const t of ['martial', 'curious', 'mercantile', 'pious']) if (fx[t]) s.traits[t] = clamp01(s.traits[t] + fx[t]);
}

/** Each year: the levels fade, and some notable people do something worth remembering */
export function livesPhase(sim) {
  const { rng, chronicle } = sim;
  for (const s of sim.societies) {
    if (s.extinct) continue;
    const st = s.stats;
    if (st.glamour) st.glamour *= 0.93;
    if (st.inspiration) st.inspiration *= 0.95;
    if (st.festivity) st.festivity *= 0.93;
  }
  for (const p of [...sim.living]) {
    const rate = RATE[p.role];
    if (!rate || rng() >= rate) continue;
    const s = sim.societies.find(x => x.id === p.societyId);
    if (!s || s.extinct || totalPopulation(s) < 100) continue;
    const options = Object.entries(EPISODES).filter(([, k]) => k.roles.includes(p.role) && (!k.need || k.need(s, sim, p)))
      .map(([kind, k]) => [kind, Math.max(0, k.w(p, sim))]).filter(([, w]) => w > 0);
    const total = options.reduce((a, [, w]) => a + w, 0);
    if (!total) continue;
    let r = rng() * total, kind = options[0][0];
    for (const [k, w] of options) { if ((r -= w) <= 0) { kind = k; break; } }
    const k = EPISODES[kind];
    const data = { kind, good: k.good, ...details(sim, s, p, kind) };
    apply(sim, s, k.fx);
    const causes = [];
    if (kind === 'generosity') causes.push({ kind: 'condition', key: (s.stats.hunger ?? 0) > 1 ? 'hunger' : 'hard_times' });
    if (kind === 'madness') causes.push({ kind: 'condition', key: 'old_age', value: sim.year - p.born });
    chronicle.record({ year: sim.year, type: 'personal', actors: [s.id], people: [p.id, ...(data.rival ? [data.rival] : [])], causes, data });
  }
}

/** How the lives of its great colour a society now, in words (for the viewer) */
export function courtLife(s) {
  const st = s.stats || {};
  const out = [];
  if ((st.glamour || 0) > 0.03) out.push('admired');
  else if ((st.glamour || 0) < -0.03) out.push('scandalised');
  if ((st.inspiration || 0) > 0.1) out.push('inspired');
  if ((st.festivity || 0) > 0.2) out.push('festive');
  return out;
}
