/** Constants and the seeded random number generator */

export const AGE_BAND_YEARS = 5;

export const AGE_BANDS = 16; // 0–4, 5–9, … 75+

export const FERTILE_BANDS = [3, 4, 5, 6, 7, 8]; // ages 15–44

// Annual death rate per age band, under normal conditions
export const BASE_MORTALITY = [0.06, 0.01, 0.005, 0.006, 0.008, 0.009, 0.01, 0.012,
                        0.015, 0.02, 0.03, 0.045, 0.07, 0.1, 0.15, 0.3];

/**
 * Seeded random numbers (mulberry32). The generator's whole state is one integer: rng.state() gives
 * it, and mulberry32(state) carries on from exactly there, which is how a saved world resumes (save.js).
 */
export function mulberry32(seed) {
  const rng = function () {
    seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  rng.state = () => seed | 0;
  return rng;
}
