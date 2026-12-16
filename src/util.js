/** Small shared helpers */

export const listNames = a => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`);

export const byId = (sim, id) => sim.societies.find(x => x.id === id);

export const clamp01 = v => Math.max(0, Math.min(1, v));

export const randInt = (rng, [a, b]) => a + Math.floor(rng() * (b - a + 1));

export const FIGHTING_AGE = i => i >= 3 && i <= 8; // 15–44

/** The faith a faith ultimately split from (itself, if it was never a schism) */
export const faithRoot = (sim, id) => { let f = sim.faiths[id - 1]; while (f?.parentFaithId) f = sim.faiths[f.parentFaithId - 1]; return f?.id ?? id; };

/** Two different faiths sprung from the same root: to each other, heretics */
export const faithKin = (sim, a, b) => !!(a && b && a !== b && faithRoot(sim, a) === faithRoot(sim, b));
