/**
 * Forms of government ("social orders") and what each one changes.
 * Pure data with no imports, so every system can read it.
 *
 * Multipliers are relative to a plain monarchy (1 = no change):
 *   war        appetite for starting wars
 *   holyWar    extra appetite for war against other faiths
 *   military   fighting strength
 *   happiness  added to the people's mood
 *   discovery  chance of new discoveries
 *   trade      food bonus from trade
 *   admin      strain of holding a large territory (lower = holds more land)
 *   crisis     chance that a succession turns into a crisis
 *   decay      how fast legitimacy wears away with age
 */
export const ORDERS = {
  band:      { label: 'Band',          title: ['elder', 'elder'],               colour: [150, 140, 125],
               war: 1,   holyWar: 1, military: 1,   happiness: 0,     discovery: 1,   trade: 1,   admin: 1,   crisis: 1,   decay: 0 },
  chiefdom:  { label: 'Chiefdom',      title: ['chief', 'chief'],               colour: [176, 140, 92],
               war: 1,   holyWar: 1, military: 1,   happiness: 0,     discovery: 1,   trade: 1,   admin: 1.4, crisis: 1,   decay: 0.5 },
  monarchy:  { label: 'Monarchy',      title: ['king', 'queen'],                colour: [150, 60, 60],
               war: 1,   holyWar: 1, military: 1,   happiness: 0,     discovery: 1,   trade: 1,   admin: 1,   crisis: 1,   decay: 1 },
  empire:    { label: 'Empire',        title: ['emperor', 'empress'],           colour: [110, 40, 120],
               war: 1.2, holyWar: 1, military: 1.1, happiness: -0.02, discovery: 1,   trade: 1,   admin: 0.6, crisis: 1,   decay: 1.6 },
  theocracy: { label: 'Theocracy',     title: ['high priest', 'high priestess'], colour: [212, 172, 50],
               war: 0.8, holyWar: 2, military: 1,   happiness: 0.04,  discovery: 0.8, trade: 1,   admin: 1,   crisis: 0.5, decay: 0.8 },
  republic:  { label: 'Republic',      title: ['consul', 'consul'],             colour: [50, 120, 170],
               war: 0.7, holyWar: 1, military: 1,   happiness: 0.03,  discovery: 1.3, trade: 1.5, admin: 1.3, crisis: 0,   decay: 1 },
  horde:     { label: 'Horde',         title: ['khan', 'khatun'],               colour: [196, 122, 40],
               war: 2.2, holyWar: 1, military: 1.3, happiness: 0,     discovery: 0.8, trade: 0.8, admin: 1.2, crisis: 2,   decay: 2.5 },
  military:  { label: 'Military rule', title: ['warlord', 'warlord'],           colour: [70, 70, 70],
               war: 1.5, holyWar: 1, military: 1.2, happiness: -0.08, discovery: 1,   trade: 1,   admin: 1,   crisis: 1.5, decay: 2 },
};

/**
 * A society's order: what form of government, since when, and how legitimate it still is.
 * @typedef {Object} Order
 * @property {keyof ORDERS} type
 * @property {number} since        year it was established
 * @property {number} legitimacy   0–1; high = young and vigorous, low = discredited and fragile
 */
export const newOrder = (type, year, legitimacy = 0.85) => ({ type, since: year, legitimacy });

/** The effects table for a society's current order */
export const orderOf = s => ORDERS[s.order?.type || 'band'];

/** A ruler's title under a given order */
export const rulerTitle = (type, sex) => ORDERS[type || 'monarchy'].title[sex === 'female' ? 1 : 0];

/** Change legitimacy, keeping it within 0.05–1 */
export function adjustLegitimacy(s, delta) {
  if (s.order) s.order.legitimacy = Math.max(0.05, Math.min(1, s.order.legitimacy + delta));
}
