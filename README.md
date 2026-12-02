# Civ Simul

Simulates the history of a fictional planet: a single nomad band grows into many societies that discover skills, settle, expand, split, fight, convert, collapse, and produce rulers, prophets, inventors, generals, martyrs and rebels. Every event records its causes, so the history can be read as cause and effect.

## Run

Needs Node.js 18 or later; there are no dependencies.

**In the browser:**

```
npm run view      # then open http://localhost:8080/viewer/
```

The simulation runs in the page. Choose a seed and a length, then explore:
- **Map modes:** political, faiths and terrain. Hover a cell for details; click a society to follow it.
- **Timeline:** scrub through history, or press ▶ or the space bar to play it. The arrow keys step 5 years.
- **Chronicle:** shows major events by default (marked ◆), or notable ones, or everything. Tick "Only …" to follow the selected society.
- **Details:** pages for societies, people and events. An event's page shows why it happened (its chain of causes) and what it led to.
- The address bar keeps the seed (`#seed=42&years=1000`), so a link reopens the same world.

`npm run build` writes `dist/civ-simul.html`, a single self-contained file that opens straight from disk and can be shared.

**In the terminal:**

```
node demo.js [seed] [years] [--tree]
node demo.js 42 1000 --tree
```

The same seed always gives the same history.

## Code layout

| File | What it holds |
|---|---|
| `src/config.js` | Age bands, mortality table, seeded random generator |
| `src/util.js` | Small shared helpers |
| `src/noise.js` | Seeded gradient noise for terrain |
| `src/world.js` | World generation: elevation, rivers, climate, biomes, resources, hazards |
| `src/tech.js` | Tech tags: prerequisites, environmental gates, effects on food |
| `src/society.js` | Societies, names and languages, carrying capacity, land use, demography |
| `src/chronicle.js` | The history log; events with linked causes |
| `src/narrate.js` | Turns events into sentences |
| `src/relations.js` | Kinship, trust and grievances; moving people; how a society ends |
| `src/growth.js` | Splitting (nomads) and expansion (settled societies) |
| `src/disasters.js` | Droughts, floods, storms, earthquakes, volcanoes |
| `src/unrest.js` | Happiness, secession, dissolution |
| `src/conflict.js` | Contact, war, conquest |
| `src/individuals.js` | Notable people, dynasties, faiths |
| `src/importance.js` | Scores events as major / notable / minor |
| `src/sim.js` | Simulation state and the yearly loop |
| `index.js` | Re-exports everything, for a UI or experiments |
| `demo.js` | Command-line demo |
| `viewer/` | Browser viewer (`index.html`, `app.js`, `style.css`) |
| `serve.js` | Tiny local server for the viewer (`npm run view`) |
| `build.js` | Bundles everything into `dist/civ-simul.html` (`npm run build`) |

The modules are standard ES modules, so the same code can run in a browser later.

## World generation (`src/world.js`)

The planet is built in layers, each derived from the ones before:

1. **Elevation** from fractal noise, sinking toward the map edges, so there are continents ringed by ocean. Sea level is set so that about 42% of the map is land.
2. **Drainage.** Water flows downhill to the sea. Where enough rain collects, there is a river; river valleys get rich soil.
3. **Temperature** is warm at the equator (the middle row) and cold toward the poles and on mountains.
4. **Moisture** depends on distance to the sea and on rain belts: wet tropics, dry subtropics (deserts) and wetter mid-latitudes.
5. **Biome** is chosen from elevation, temperature and moisture.
6. **Details:** soil, fresh water, game, wood, ore deposits (tin is rare, so bronze is a prize), and hazards. Earthquakes and volcanoes follow fault lines, droughts hit dry land, floods hit rivers and storms hit coasts.

Settings such as land share, continent size and dry-belt strength are in `WORLD_DEFAULTS`. Override them with `createSim(seed, { width, height, world: { landFraction: 0.3 } })`. The default map is 48 × 30 cells, and the first band starts in a temperate river valley.

## The yearly loop (`src/sim.js`)

1. Land recovers; disasters roll.
2. For each society: capacity and pressure, births and deaths, famine, discovery, loss of skills, settling, migration, expansion or splitting, happiness and unrest.
3. Notable individuals: ageing and death, succession, new prophets, trendsetters and rebels, spread of faiths.
4. Contact and war between neighbours.
5. Relations fade: kinship over generations, grudges over decades.
