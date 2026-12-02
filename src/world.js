/**
 * World map: biomes and cells.
 *
 * The world is generated in layers, each derived from the ones before:
 *   1. elevation   fractal noise, lowered toward the map edges → continents and coasts
 *   2. drainage    water flows downhill to the sea; where enough collects there is a river
 *   3. temperature warm at the equator (middle row), cold toward the poles and up mountains
 *   4. moisture    noise plus nearness to the sea; rivers keep their banks green
 *   5. biome       chosen from elevation, temperature and moisture
 *   6. details     soil, fresh water, game, wood, ores and disaster hazards
 */
import { makeNoise2D, fbm, ridged } from './noise.js';

/** Base properties per biome. Cells copy these, then vary them. */
export const BIOMES = {
  ocean:     { habitable: false, forage: 0,   farmable: 0,   pasture: 0   },
  grassland: { habitable: true,  forage: 0.5, farmable: 0.8, pasture: 0.9 },
  forest:    { habitable: true,  forage: 0.8, farmable: 0.4, pasture: 0.3 },
  steppe:    { habitable: true,  forage: 0.4, farmable: 0.3, pasture: 1.0 },
  desert:    { habitable: true,  forage: 0.1, farmable: 0.1, pasture: 0.1 },
  wetland:   { habitable: true,  forage: 0.7, farmable: 0.6, pasture: 0.2 },
  mountain:  { habitable: true,  forage: 0.3, farmable: 0.1, pasture: 0.4 },
  tundra:    { habitable: true,  forage: 0.2, farmable: 0,   pasture: 0.3 },
};

/** Generation settings. Pass overrides to createWorld to make other kinds of planets. */
export const WORLD_DEFAULTS = {
  landFraction: 0.42,   // share of cells above sea level
  continentScale: 9,    // larger → fewer, bigger landmasses
  edgeFalloff: 0.55,    // how strongly the map edges sink into ocean
  mountainShare: 0.1,   // highest share of land that is mountain
  riverFlow: 4.5,       // water needed for a river (in cells' worth of rain)
  polarCold: 1.0,       // how cold the top and bottom rows are
  dryBelt: 0.22,         // strength of the subtropical desert belts (0 = none)
  continents: 2,         // up to this many continents, divided by straits or ocean (1 = one main landmass)
};

/**
 * @typedef {Object} Cell
 * @property {number} id            index into world.cells (y * width + x)
 * @property {number} x
 * @property {number} y
 * @property {string} biome         key of BIOMES
 * @property {number} elevation     0–1; sea level is world.seaLevel
 * @property {number} temperature   0 (polar) – 1 (tropical)
 * @property {number} moisture      0 (arid) – 1 (wet)
 * @property {number} flow          water passing through (for rivers), in cells' worth of rain
 * @property {number|null} downstream  id of the cell water flows to (null for ocean)
 * @property {boolean} coastal      next to an ocean cell
 * @property {boolean} river
 * @property {number} freshWater    0–1
 * @property {{base:number, current:number}} soil   fertility; current degrades with overuse, recovers toward base
 * @property {{game:number, fish:number, wood:number, stone:number, copper:number, tin:number, iron:number}} resources  0–1 abundance
 * @property {{drought:number, flood:number, earthquake:number, volcano:number, storm:number}} hazards  annual probability
 * @property {{drought:number, devastated:number}} effects  temporary damage, in years remaining
 * @property {number|null} ownerId  society that holds this cell (null = free)
 * @property {number|null} landmass  id of the continent or island (null for ocean); see world.landmasses
 */

const clamp01 = v => Math.max(0, Math.min(1, v));

/** Value at the given quantile (0–1) of an array of numbers */
function quantile(values, q) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
}

/** Minimal binary heap keyed on .k, for the drainage flood fill */
class MinHeap {
  constructor() { this.a = []; }
  get size() { return this.a.length; }
  push(item) {
    const a = this.a; a.push(item);
    for (let i = a.length - 1; i > 0;) {
      const p = (i - 1) >> 1;
      if (a[p].k <= a[i].k) break;
      [a[p], a[i]] = [a[i], a[p]]; i = p;
    }
  }
  pop() {
    const a = this.a, top = a[0], last = a.pop();
    if (a.length) {
      a[0] = last;
      for (let i = 0; ;) {
        const l = 2 * i + 1, r = l + 1; let m = i;
        if (l < a.length && a[l].k < a[m].k) m = l;
        if (r < a.length && a[r].k < a[m].k) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]]; i = m;
      }
    }
    return top;
  }
}

export function createWorld(width, height, rng, options = {}) {
  const o = { ...WORLD_DEFAULTS, ...options };
  // Separate noise fields so each layer varies independently
  const nElev = makeNoise2D(rng), nMoist = makeNoise2D(rng), nTemp = makeNoise2D(rng);
  const nFault = makeNoise2D(rng), nOre = makeNoise2D(rng), nTin = makeNoise2D(rng), nIron = makeNoise2D(rng);
  const ox = rng() * 100, oy = rng() * 100; // random offset into the noise plane
  const sc = o.continentScale;

  // ---- 1. Elevation: noise, sinking toward the edges so the world is ringed by ocean.
  // With several continents, land also rises around a few well-separated centres and sinks
  // between them, so oceans open up in between.
  const centres = [];
  if (o.continents > 1) {
    for (let tries = 0; centres.length < o.continents && tries < 500; tries++) {
      const c = { x: 0.18 + rng() * 0.64, y: 0.3 + rng() * 0.4 }; // away from the poles
      const spacing = 0.95 / Math.sqrt(o.continents);
      if (centres.every(d => Math.hypot((c.x - d.x) * (width / height), c.y - d.y) > spacing)) centres.push(c);
    }
  }
  const radius = 0.5 / Math.sqrt(Math.max(1, o.continents)); // in map-height units
  const strait = new Set(); // cells where two continents meet; turned into shallow sea below
  const cells = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const nx = x / width - 0.5, ny = y / height - 0.5;
      const edge = Math.max(Math.abs(nx), Math.abs(ny)) * 2; // 0 centre → 1 edge
      const noise = (fbm(nElev, ox + x / sc, oy + y / sc, 5) + 1) / 2;
      let e = noise - o.edgeFalloff * Math.pow(edge, 3);
      if (centres.length) {
        // Nearness to a continent centre makes a broad plateau (likely land, not highest in the middle);
        // the noise still shapes coasts, mountains and interior seas
        const ds = centres.map(c => Math.hypot((x / width - c.x) * width / height, y / height - c.y)).sort((a, b) => a - b);
        const t = Math.max(0, Math.min(1, 1.3 - ds[0] / radius));
        const plateau = t * t * (3 - 2 * t); // smoothstep
        e = 0.75 * noise + 0.55 * plateau - 0.3 * o.edgeFalloff * Math.pow(edge, 3);
        // A sea strait where two continents meet (cells about equally close to two centres)
        if ((ds[1] - ds[0]) * height < 1.6) strait.add(y * width + x);
      }
      cells.push({ id: y * width + x, x, y, elevation: e });
    }
  }
  // Normalise to 0–1 and place sea level so that `landFraction` of the map is land
  const lo = Math.min(...cells.map(c => c.elevation)), hi = Math.max(...cells.map(c => c.elevation));
  for (const c of cells) c.elevation = (c.elevation - lo) / (hi - lo);
  const seaLevel = quantile(cells.map(c => c.elevation), 1 - o.landFraction);
  for (const id of strait) cells[id].elevation = Math.min(cells[id].elevation, seaLevel * 0.97);
  const isLand = c => c.elevation > seaLevel;
  const land = cells.filter(isLand);
  const mountainLevel = quantile(land.map(c => c.elevation), 1 - o.mountainShare);
  const world = { width, height, cells, seaLevel, options: o };

  // ---- 2. Drainage: flood inward from the ocean, lowest cells first (a "priority flood").
  // Each land cell drains to the cell the flood reached it from, so every drop finds the sea,
  // even out of hollows. Then rain is summed downstream: big sums are rivers.
  const visited = new Uint8Array(cells.length);
  const heap = new MinHeap();
  const order = [];
  for (const c of cells) {
    c.downstream = null;
    if (!isLand(c)) { visited[c.id] = 1; heap.push({ k: c.elevation, id: c.id }); }
  }
  while (heap.size) {
    const { k, id } = heap.pop();
    for (const n of neighbors(world, cells[id])) {
      if (visited[n.id]) continue;
      visited[n.id] = 1;
      n.downstream = id;
      order.push(n.id);
      heap.push({ k: Math.max(n.elevation, k + 1e-6), id: n.id });
    }
  }

  // ---- 3 + 4. Temperature and moisture (moisture needs distance to the sea first)
  const seaDist = new Array(cells.length).fill(Infinity);
  const queue = cells.filter(c => !isLand(c)).map(c => c.id);
  queue.forEach(id => (seaDist[id] = 0));
  for (let i = 0; i < queue.length; i++) {
    for (const n of neighbors(world, cells[queue[i]])) {
      if (seaDist[n.id] === Infinity) { seaDist[n.id] = seaDist[queue[i]] + 1; queue.push(n.id); }
    }
  }
  for (const c of cells) {
    const lat = Math.abs(c.y / (height - 1) - 0.5) * 2; // 0 at the equator, 1 at the poles
    const altitude = Math.max(0, c.elevation - seaLevel) / (1 - seaLevel);
    c.temperature = clamp01(1 - lat * o.polarCold - altitude * 0.45 + fbm(nTemp, ox + c.x / 6, oy + c.y / 6, 2) * 0.12);
    const marine = Math.exp(-seaDist[c.id] / 3); // coasts are wet, deep interiors dry
    // Rain belts as on Earth: wet tropics, dry subtropics (~30° → deserts), wetter mid-latitudes
    const belt = 0.15 * Math.exp(-((lat / 0.18) ** 2)) - o.dryBelt * Math.exp(-(((lat - 0.42) / 0.11) ** 2));
    c.moisture = clamp01(0.53 + fbm(nMoist, ox + c.x / 7, oy + c.y / 7, 3) * 0.5 + (marine - 0.35) * 0.7 + belt);
  }

  // Rain gathers downstream, upstream cells first (reverse of flood order)
  for (const c of cells) c.flow = 0;
  for (let i = order.length - 1; i >= 0; i--) {
    const c = cells[order[i]];
    c.flow += 0.2 + c.moisture;
    if (c.downstream !== null && isLand(cells[c.downstream])) cells[c.downstream].flow += c.flow;
  }
  for (const c of cells) {
    c.river = isLand(c) && c.flow >= o.riverFlow;
    if (c.river) c.moisture = clamp01(c.moisture + 0.15); // green river banks, even in deserts
  }

  // ---- 5. Biomes
  for (const c of cells) {
    if (!isLand(c)) c.biome = 'ocean';
    else if (c.elevation >= mountainLevel) c.biome = 'mountain';
    else if (c.temperature < 0.2) c.biome = 'tundra';
    else if (c.moisture > 0.75 && c.river && c.elevation < seaLevel + 0.15) c.biome = 'wetland';   // marshy river lowlands
    else if (c.moisture > 0.9 && seaDist[c.id] <= 1 && c.elevation < seaLevel + 0.05) c.biome = 'wetland'; // coastal marsh
    else if (c.moisture < 0.32) c.biome = c.temperature > 0.5 ? 'desert' : 'steppe';
    else if (c.moisture < 0.42) c.biome = 'steppe';
    else if (c.moisture < 0.63) c.biome = 'grassland';
    else c.biome = 'forest';
  }

  // ---- 6. Details: soil, water, resources, hazards
  const GAME = { grassland: 0.7, forest: 0.8, steppe: 0.6, desert: 0.15, wetland: 0.7, mountain: 0.4, tundra: 0.35 };
  const WOOD = { grassland: 0.2, forest: 0.9, steppe: 0.1, desert: 0, wetland: 0.4, mountain: 0.3, tundra: 0.1 };
  for (const c of cells) {
    const b = BIOMES[c.biome];
    const fault = ridged(nFault, ox + c.x / 10, oy + c.y / 10) > 0.92;
    c.coastal = isLand(c) && neighbors(world, c).some(n => !isLand(n));
    // River valleys get rich alluvial soil
    const soil = isLand(c) ? clamp01(b.farmable * (0.5 + 0.5 * c.moisture) + (c.river ? 0.2 : 0)) : 0;
    c.soil = { base: soil, current: soil };
    c.freshWater = !isLand(c) ? 0
      : clamp01((c.river ? 0.65 + Math.min(0.35, c.flow / 60) : 0.1 + 0.45 * c.moisture) + (c.biome === 'wetland' ? 0.2 : 0));
    const ore = (n, s) => (isLand(c) ? clamp01((fbm(n, ox + c.x / 4, oy + c.y / 4, 2) - s) * 3) : 0);
    const highland = c.elevation >= mountainLevel - 0.05 ? 0.25 : 0;
    c.resources = {
      game: isLand(c) ? clamp01(GAME[c.biome] + (rng() - 0.5) * 0.3) : 0,
      fish: (c.coastal ? 0.6 : 0) + (c.river ? 0.3 : 0),
      wood: isLand(c) ? clamp01(WOOD[c.biome] + (rng() - 0.5) * 0.2) : 0,
      stone: isLand(c) ? clamp01(0.2 + c.elevation) : 0,
      copper: ore(nOre, 0.3 - highland),    // ores cluster, more often in highlands
      tin: ore(nTin, 0.5 - highland),       // tin is the rarest, which makes bronze a prize
      iron: ore(nIron, 0.35 - highland),
    };
    c.hazards = !isLand(c) ? { drought: 0, flood: 0, earthquake: 0, volcano: 0, storm: 0 } : {
      drought: 0.01 + (1 - c.moisture) * 0.06,
      flood: c.river ? 0.02 + Math.min(0.05, c.flow / 400) : 0.004,
      earthquake: fault ? 0.012 : 0.0008,
      volcano: fault && c.elevation >= mountainLevel && rng() < 0.15 ? 0.006 : 0,
      storm: c.coastal ? 0.015 + c.temperature * 0.04 : 0.004,
    };
    c.effects = { drought: 0, devastated: 0 }; // years remaining
    c.ownerId = null;
  }

  // ---- 7. Landmasses: number each continent and island, largest first
  const groups = [];
  for (const c of cells) c.landmass = null;
  for (const c of cells) {
    if (!isLand(c) || c.landmass !== null) continue;
    const members = [c];
    c.landmass = -1;
    for (let i = 0; i < members.length; i++) {
      for (const n of neighbors(world, members[i])) if (isLand(n) && n.landmass === null) { n.landmass = -1; members.push(n); }
    }
    groups.push(members);
  }
  groups.sort((a, b) => b.length - a.length);
  world.landmasses = groups.map((g, i) => {
    g.forEach(c => (c.landmass = i));
    return { id: i, size: g.length, kind: g.length >= 120 ? 'continent' : g.length >= 12 ? 'island' : 'islet' };
  });
  return world;
}

export function neighbors(world, cell) {
  const out = [];
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const x = cell.x + dx, y = cell.y + dy;
    if (x >= 0 && y >= 0 && x < world.width && y < world.height) out.push(world.cells[y * world.width + x]);
  }
  return out;
}

export const dist = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
