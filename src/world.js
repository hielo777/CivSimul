/** World map: biomes and cells */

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

/**
 * @typedef {Object} Cell
 * @property {number} id            index into world.cells (y * width + x)
 * @property {number} x
 * @property {number} y
 * @property {string} biome         key of BIOMES
 * @property {boolean} coastal      next to an ocean cell
 * @property {boolean} river
 * @property {number} freshWater    0–1
 * @property {{base:number, current:number}} soil   fertility; current degrades with overuse, recovers toward base
 * @property {{game:number, fish:number, wood:number, stone:number, copper:number, tin:number, iron:number}} resources  0–1 abundance
 * @property {{drought:number, flood:number, earthquake:number, volcano:number, storm:number}} hazards  annual probability
 * @property {{drought:number, devastated:number}} effects  temporary damage, in years remaining
 * @property {number|null} ownerId  society that holds this cell (null = free)
 */

export function createWorld(width, height, rng) {
  const biomeKeys = Object.keys(BIOMES).filter(b => b !== 'ocean');
  const cells = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      // Placeholder generator: ocean around the edges, random land inside.
      // Replace with noise-based terrain later.
      const edge = x === 0 || y === 0 || x === width - 1 || y === height - 1;
      const biome = edge || rng() < 0.12 ? 'ocean' : biomeKeys[Math.floor(rng() * biomeKeys.length)];
      const soil = biome === 'ocean' ? 0 : BIOMES[biome].farmable * (0.6 + rng() * 0.4);
      cells.push({
        id: y * width + x, x, y, biome,
        coastal: false,
        river: biome !== 'ocean' && biome !== 'desert' && rng() < 0.25,
        freshWater: 0,
        soil: { base: soil, current: soil },
        resources: {
          game: biome === 'ocean' ? 0 : rng(),
          fish: 0,
          wood: biome === 'forest' ? 0.7 + rng() * 0.3 : rng() * 0.3,
          stone: rng(),
          copper: rng() < 0.15 ? rng() : 0,
          tin: rng() < 0.06 ? rng() : 0,
          iron: rng() < 0.12 ? rng() : 0,
        },
        hazards: {
          drought: biome === 'desert' || biome === 'steppe' ? 0.08 : 0.02,
          flood: 0, earthquake: rng() * 0.01, volcano: rng() < 0.03 ? 0.004 : 0,
          storm: 0,
        },
        effects: { drought: 0, devastated: 0 }, // years remaining
        ownerId: null,
      });
    }
  }
  const world = { width, height, cells };
  // Derived fields that depend on neighbours
  for (const c of cells) {
    if (c.biome === 'ocean') continue;
    c.coastal = neighbors(world, c).some(n => n.biome === 'ocean');
    c.freshWater = Math.min(1, (c.river ? 0.7 : 0.2) + (c.biome === 'wetland' ? 0.3 : 0) + rng() * 0.2);
    c.resources.fish = (c.coastal ? 0.6 : 0) + (c.river ? 0.3 : 0);
    c.hazards.flood = c.river ? 0.05 : 0.01;
    c.hazards.storm = c.coastal ? 0.04 : 0.01;
  }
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


/**
 * @typedef {Object} TechDef
 * @property {string}   name
 * @property {string[]} prereqs       tags that must already be known
 * @property {(cells:Cell[]) => boolean} [env]  environmental gate, checked against the society's territory
 * @property {number}   minPop        population needed to KEEP the knowledge alive
 * @property {number}   discovery     base annual chance to invent, once eligible
 * @property {Object<string, (c:Cell)=>number>} [yield]  people supported per cell, added to a food source
 * @property {Object<string, (c:Cell)=>number>} [mult]   multiplier on a food source
 * @property {Object<string, number>} [side]  side effects (disease, hierarchy…), used by later systems
 */

export const dist = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
