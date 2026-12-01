# Civ Simul

Simulates the history of a fictional planet: a single nomad band grows into many societies that discover skills, settle, expand, split, fight, convert, collapse, and produce rulers, prophets, inventors, generals, martyrs and rebels. Every event records its causes, so the history can be read as cause and effect.

## Run

Needs Node.js 18 or later; there are no dependencies.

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
| `src/world.js` | Biomes and the cell grid |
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
| `src/sim.js` | Simulation state and the yearly loop |
| `index.js` | Re-exports everything, for a UI or experiments |
| `demo.js` | Command-line demo |

The modules are standard ES modules, so the same code can run in a browser later.

## The yearly loop (`src/sim.js`)

1. Land recovers; disasters roll.
2. For each society: capacity and pressure, births and deaths, famine, discovery, loss of skills, settling, migration, expansion or splitting, happiness and unrest.
3. Notable individuals: ageing and death, succession, new prophets, trendsetters and rebels, spread of faiths.
4. Contact and war between neighbours.
5. Relations fade: kinship over generations, grudges over decades.
