/** Chronicle: the history log, where every event records its causes */

/**
 * @typedef {Object} Cause
 * @property {'event'|'condition'} kind
 * @property {string} key          e.g. 'famine', 'soil_depletion', 'overpopulation'
 * @property {number} [eventId]    when kind === 'event': link to an earlier event
 * @property {number} [value]      the measured value that triggered it
 * @property {number} [personId]   a person behind it ('ambitious_ruler', 'cruel_ruler'): see deeds.js
 */

/**
 * @typedef {Object} HistoryEvent
 * @property {number} id
 * @property {number} year
 * @property {string} type         'founding' | 'discovery' | 'knowledge_lost' | 'famine' | 'migration' | …
 * @property {number[]} actors     society ids
 * @property {number[]} people     notable individuals in the story (ids; people[0] is who led it)
 * @property {{id:number, as:string}[]} [credits]  people who shaped it, and how (deeds.js)
 * @property {number[]} cells
 * @property {Cause[]} causes
 * @property {Object} data         type-specific payload
 */

export class Chronicle {
  constructor() { this.events = []; this.nextId = 1; }

  /** @returns {number} the new event's id, so later events can cite it as a cause */
  record({ year, type, actors = [], cells = [], causes = [], people = [], data = {} }) {
    const ev = { id: this.nextId++, year, type, actors, cells, causes, people, data };
    this.events.push(ev);
    Chronicle.onRecord?.(this, ev); // deeds.js credits the people who shaped it
    return ev.id;
  }

  get(id) { return this.events[id - 1]; }

  forSociety(societyId) { return this.events.filter(e => e.actors.includes(societyId)); }

  /** Most recent event of a type for a society, used to link causes */
  lastOf(type, societyId, sinceYear = -Infinity) {
    for (let i = this.events.length - 1; i >= 0; i--) {
      const e = this.events[i];
      if (e.year < sinceYear) break;
      if (e.type === type && e.actors.includes(societyId)) return e;
    }
    return null;
  }

  /** Most recent event of a type involving both societies (e.g. the last war between them) */
  lastBetween(type, a, b) {
    for (let i = this.events.length - 1; i >= 0; i--) {
      const e = this.events[i];
      if (e.type === type && e.actors.includes(a) && e.actors.includes(b)) return e;
    }
    return null;
  }

  /** Walk back through causes: "why did this happen?" */
  causeChain(eventId, depth = 0, out = []) {
    const ev = this.get(eventId);
    out.push({ depth, ev });
    for (const c of ev.causes) if (c.kind === 'event') this.causeChain(c.eventId, depth + 1, out);
    return out;
  }
}

export function describeCauses(ev) {
  if (!ev.causes.length) return '';
  const words = ev.causes.map(c => c.key.replace(/_/g, ' '));
  return ` (because of ${words.join(', ')})`;
}
