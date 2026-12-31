<a id="readme-top"></a>

![Status](https://img.shields.io/badge/status-under--development-yellow)
[![Play in Browser](https://img.shields.io/badge/Play--Now-Browser-green?logo=google-chrome&logoColor=white)](https://hielo777.github.io/CivSimul/)
![GitHub last commit](https://img.shields.io/github/last-commit/hielo777/CivSimul)

# 🔱 Civ Simul

Simulates the history of a fictional planet: a single nomad band grows into many societies that discover skills, settle, expand, split, fight, convert, collapse, and produce rulers, prophets, inventors, generals, martyrs and rebels. Every event records its causes, so the history can be read as cause and effect.

<p align="center">
  <a href="https://hielo777.github.io/CivSimul/">
    <img src="Screenshot01.png" alt="Civilization Simulator" />
  </a>
  <br />
  <a href="https://hielo777.github.io/CivSimul/">
    <sub>Click here to try the demo >></sub>
  </a>
</p>

## 💻 Run

Needs Node.js 18 or later; there are no dependencies.

**In the browser:**

```
npm run view      # then open http://localhost:8080/viewer/
```

The simulation runs in the page. Choose a seed, the number of continents, the map size (normal, or 2, 3 or 4 times the area) and a length, then explore:
- **Map modes:** political, faiths, trade, peoples, government, alliances and terrain. Squares mark cities, gold where great works stand. Hover a cell for details (and a city's monuments); click a society to follow it.
- **Family tree:** every society that ever lived as a bar through time, each directly below the people it came from, with a mark for how it ended and a dashed curve to whoever took in its people. Select a society to see its ancestors and descendants; the red line follows the timeline.
- **Timeline:** scrub through history, or press ▶ or the space bar to play it. The arrow keys step 5 years.
- **Chronicle:** shows major events by default (marked ◆), or notable ones, or everything. Tick "Only …" to follow the selected society.
- **Details:** pages for societies, people, ruling houses and events. An event's page shows why it happened (its chain of causes, which can name a person: "ambitious ruler: Riqu"), who took part and who shaped it, how each side tells it, and what it led to. A person's page shows what kind of ruler or prophet they were, their legacy, their deeds, and every event they took part in or shaped (and how); a ruling house's page shows each reign on a timeline.
- **Told by:** switch the chronicle from the true history to the selected society's own chronicle (see *Biased chronicles*).
- **Export chronicle:** downloads the chronicle exactly as shown (filters, year and teller) as a Markdown file.
- **History:** the whole run as a book of chapters, one per age (see *The history book*). The ages also appear as a band under the timeline; click one, or a chapter's years, to see the map at the start of that age. **Told by → The selected society** shows the selected society's own book instead (see below). **Export book** downloads the book shown as Markdown.
- **Continue:** carries the world on for 100, 250 or 500 more years. Everything up to now stays exactly as it was; the new years are the same as if the run had been that long from the start.
- **Save ⤓ / Load…:** downloads the world as a `.civ` file (with its whole map history), and opens one again later, here or on another computer. You can also drop a `.civ` file on the page. A save made in the terminal has no map history; the viewer rebuilds it from the seed when you load it. See *Save and load*.
- The address bar keeps the seed and settings (`#seed=42&years=1000&continents=2&size=4`), so a link reopens the same world.

`npm run build` writes `dist/civ-simul.html`, a single self-contained file that opens straight from disk and can be shared.

**Balancing report:**

```
npm run balance                                   # 40 seeds × 1000 years
node tools/balance.js --seeds 100 --years 1500 --continents 1
node tools/balance.js --json > runs.json          # raw numbers per run
```

This runs many seeds in parallel and prints the mean, median and range of wars (and wars, battles and raids at sea), conquests, secessions, revolts of subject peoples and famines per century, society lifespans, empire sizes, when key skills first appear, when the second continent is reached, and how societies end, governments, epidemics, collapses, alliances and unions, plus a wars-by-century curve and the same curve per 10 living societies (how warlike the world is, apart from how crowded). `TARGETS` at the top of `tools/balance.js` says what a healthy history looks like; metrics outside it are flagged. Use it to check any tuning change against many worlds instead of one.

**Tests:**

```
npm test          # regression tests on 7 worlds, then a build check (about 30 s)
```

`tests/run.js` checks what no change may break: the same seed always gives the same history; every cell's owner lists the cell and the other way round; capitals lie inside their land; no negative or NaN numbers; ended societies hold nothing; causes always point back in time; every event can be narrated and told by every society; and the history book covers the whole run in chapters without gaps, with no broken text, and comes out the same every time; every credit names someone alive at the time, and every person's deeds read without broken text; and a world saved halfway, loaded and run on, has exactly the history (credits and epithets included) of one run straight through. How history *feels* is the balance report's job.

**In the terminal:**

```
node demo.js [seed] [years] [--tree] [--as=<society>] [--book] [--save=<file>]
node demo.js --load=<file> [more years] [same options]
node demo.js 42 1000 --tree
node demo.js 7 1000 --as=Qufi         # history as the Qufi tell it
node demo.js 42 1000 --book           # the history book, as Markdown
node demo.js 42 1000 --book --as=Mago # the book as the Mago tell it
node demo.js 42 500 --save=w42.civ    # run 500 years and save the world
node demo.js --load=w42.civ 500 --book  # carry it on 500 more years: the same book as 42 1000 --book
```

The same seed always gives the same history.

<p align="right">(<a href="#readme-top">⬆  back to top  ⬆</a>)</p>

## 📊 Performance

Measured on one core of a small cloud machine (seed 7; your computer is likely faster). The default map is 48 × 30 cells; the larger ones keep its shape.

| Map | Cells | 1000 years | 2000 years | Per year, late in a full world | Societies alive | Save (1000 y) |
|---|---|---|---|---|---|---|
| Normal | 1,440 | 5–7 s | 19 s | 12 ms | ~50 | 0.7 MB |
| 2× | 2,856 | 5–11 s | 43 s | 35 ms | ~115 | 1.6 MB |
| 3× | 4,316 | 7–8 s | 56 s | 52 ms | ~220 | 1.1 MB |
| 4× | 5,760 | 8–15 s | 80 s | 77 ms | ~245 | 1.8 MB |

- Time follows the number of living societies, which grows with the map: on a larger map the world takes longer to fill (about 800 years at normal size, 1250 at 4×), so a 1000-year run at 4× costs only about twice as much, but its later centuries cost 6–7 times as much as at normal size.
- In the viewer at 4×, 1000 years take about 10 s, and moving along the timeline (6–14 ms per redraw), the History tab (~150 ms) and saving (~0.3 s) stay quick at every size. Memory stays under 120 MB even for 2000 years at 4×.
- What used to make large maps slow: looking up the last war between two peoples, the last event of a kind for a society, a society by id and the active alliances all scanned whole lists, so the cost grew with history itself (593 ms a year by year 2000 at 4×). These lookups are now indexed (`Chronicle` keeps the latest event per type for each society and pair), giving exactly the same history, 7–8 times faster on a large old world. What's left is spread over the real work: finding sea routes, war, diplomacy and trade.

<p align="right">(<a href="#readme-top">⬆  back to top  ⬆</a>)</p>

## ℹ️ 📝 Code layout

| File | What it holds |
|---|---|
| `src/config.js` | Age bands, mortality table, seeded random generator |
| `src/util.js` | Small shared helpers |
| `src/noise.js` | Seeded gradient noise for terrain |
| `src/world.js` | World generation: elevation, rivers, climate, biomes, resources, hazards |
| `src/tech.js` | Tech tags: prerequisites, environmental gates, effects (see *Skills* below) |
| `src/travel.js` | Where a society can reach: over land, and over sea with boats or ships |
| `src/diplomacy.js` | Trust built by shared experience, and defensive alliances |
| `src/unions.js` | Peaceful unions: royal marriages and inheritance, federations, joining by consent |
| `src/disease.js` | Disease load, immunity, epidemics and how they spread |
| `src/trade.js` | Trade between neighbours: food security, trust, spreading skills, access to resources |
| `src/society.js` | Societies, names and languages, carrying capacity, land use, demography |
| `src/chronicle.js` | The history log; events with linked causes |
| `src/narrate.js` | Turns events into sentences |
| `src/relations.js` | Kinship, trust and grievances; moving people; how a society ends |
| `src/growth.js` | Splitting (nomads) and expansion (settled societies) |
| `src/disasters.js` | Droughts, floods, storms, earthquakes, volcanoes |
| `src/unrest.js` | Happiness, secession, dissolution, collapse of great realms |
| `src/peoples.js` | Peoples inside states: minorities, assimilation, revolts and revived nations |
| `src/hordes.js` | Horse peoples of the steppe, their raids, and the khans who unite them into hordes |
| `src/schisms.js` | Great faiths split: reformers, reformed faiths, heresy |
| `src/cities.js` | Cities, great works (walls, temples, palaces, libraries, harbours) and the sack of cities |
| `src/history.js` | The history book: divides a run into ages and writes each as a chapter; also the book as one society tells it |
| `src/conflict.js` | Contact, war (by land and across the sea), conquest |
| `src/individuals.js` | Notable people, dynasties, faiths |
| `src/orderTypes.js` | Forms of government and their effects (pure data) |
| `src/orders.js` | Legitimacy, and how governments change |
| `src/lives.js` | Personal lives: feasts, patronage, famous loves, scandals, madness, and how they move a society |
| `src/deeds.js` | Who shaped each event; each person's deeds, character and legacy |
| `src/importance.js` | Scores events as major / notable / minor |
| `src/perspective.js` | Biased chronicles: each society's own account of its history |
| `src/sim.js` | Simulation state and the yearly loop |
| `src/save.js` | Save and load: the whole world as JSON |
| `index.js` | Re-exports everything, for a UI or experiments |
| `demo.js` | Command-line demo |
| `viewer/` | Browser viewer (`index.html`, `app.js`, `style.css`) |
| `serve.js` | Tiny local server for the viewer (`npm run view`) |
| `build.js` | Bundles everything into `dist/civ-simul.html` (`npm run build`) |
| `tools/balance.js` | Balancing report over many seeds (`npm run balance`) |
| `tests/run.js` | Regression tests (`npm test`) |

The modules are standard ES modules, so the same code can run in a browser later.

<p align="right">(<a href="#readme-top">⬆  back to top  ⬆</a>)</p>

## 🌎 World generation (`src/world.js`)

The planet is built in layers, each derived from the ones before:

1. **Elevation** from fractal noise, sinking toward the map edges, so there are continents ringed by ocean. Sea level is set so that about 42% of the map is land.
2. **Drainage.** Water flows downhill to the sea. Where enough rain collects, there is a river; river valleys get rich soil.
3. **Temperature** is warm at the equator (the middle row) and cold toward the poles and on mountains.
4. **Moisture** depends on distance to the sea and on rain belts: wet tropics, dry subtropics (deserts) and wetter mid-latitudes.
5. **Biome** is chosen from elevation, temperature and moisture.
6. **Details:** soil, fresh water, game, wood, ore deposits (tin is rare, so bronze is a prize), and hazards. Earthquakes and volcanoes follow fault lines, droughts hit dry land, floods hit rivers and storms hit coasts.

7. **Landmasses:** each continent and island is numbered (`cell.landmass`), so the simulation knows when settlers have crossed to a new one.

By default the planet has up to **two continents** separated by straits or open ocean (`continents: 1` gives one main landmass). Settings such as land share, continent size, number of continents and dry-belt strength are in `WORLD_DEFAULTS`. Override them with `createSim(seed, { width, height, world: { landFraction: 0.3 } })`. The default map is 48 × 30 cells, and the first band starts in a temperate river valley.

<p align="right">(<a href="#readme-top">⬆  back to top  ⬆</a>)</p>

## 🤺 Skills (`src/tech.js`)

Every skill has an effect. Skills that depend on a resource (copper, bronze, iron) can use a trade partner's land, so tin can be bought from a neighbour.

| Skill | Needs | Effect |
|---|---|---|
| Foraging | — | Hunting and gathering: food from wild plants and game. |
| Fishing | Foraging | Food from coasts and rivers. |
| Boats | Fishing | More fish (×1.5), and short hops across water: 2 ocean cells. |
| Sailing | Boats | Open-sea voyages (7 ocean cells): colonies overseas and trade by sea. |
| Pottery | Foraging | Storage: settled peoples fill granaries in good years and draw on them in bad ones; goods to trade (needed for the trade food bonus). |
| Agriculture | Foraging | Farming on fertile, watered land; lets nomads settle. |
| Animal husbandry | Foraging | Herds on pasture land; mounts add 10 % military strength. |
| Irrigation | Agriculture, Pottery | River farmland yields ×1.8. |
| Copper working | Pottery | Metal tools (farm yields ×1.1) and weapons (+20 % strength). Copper can come through trade. |
| Bronze working | Copper working | Bronze weapons (+40 % strength). Needs copper and rare tin, in own or trade partners' land. |
| Iron working | Bronze working | Iron ploughs (farm yields ×1.15) and weapons (+30 % strength on top of bronze). Needs iron. |
| Writing | Pottery, Agriculture | Records and administration: large states hold together better, granaries hold 60 % more, skills are forgotten half as fast, discoveries come 25 % faster. |

Skills spread in three ways: discovery (more likely with a living inventor, curiosity, writing and a large population), inheritance when a society splits, and learning from trade partners or from conquered and absorbed peoples.

**Travel.** People walk over land, so a strait stops them. Boats cross up to 2 ocean cells, which is enough for narrow straits; sailing crosses up to 7, which reaches islands and other continents. Seafaring societies under pressure send colonists overseas.

<p align="right">(<a href="#readme-top">⬆  back to top  ⬆</a>)</p>

## 🍖 Food and population (`src/society.js`)

Each society has a **capacity** (how many people its land feeds) and a **pressure** (people ÷ capacity).

- **Births follow crowding.** Families have fewer children once the land is about 85 % full, and fewer still when hungry, so most peoples live near the limit of their land rather than far beyond it.
- **Granaries.** Settled societies with pottery keep food stores, counted in years of food. Each year a small levy goes in, even in lean years, plus half of any real surplus. In a bad year (drought, lost land) they draw on the stores before anyone starves. Writing and a legitimate government let them keep more. Spoilage takes 7 % a year, a lost war plunders 40 %, and people who leave or are annexed take their share with them.
- **Hunger** is pressure after the granaries have been used. It decides famine deaths and births. Pressure itself (a full land) still drives expansion, splitting, land-hungry wars and discontent at having no room for the young.
- **Famines** now come mostly from shocks that outlast the stores, and from nomads, who keep none. When a storing people starves, the chronicle cites **empty granaries**.

<p align="right">(<a href="#readme-top">⬆  back to top  ⬆</a>)</p>

## 🧜🏼‍♂️ War at sea (`src/conflict.js`)

Peoples with ships can make war on anyone across the water, not just their land neighbours.
- **Sea power** (`navalStrength`) needs boats (coastal craft, weak) or sailing (sea-going fleets), a coast to build them on, and a people that looks to the sea. Mercantile peoples are stronger at sea, since trade fleets double as war fleets.
- **Why fight.** Across the sea, wars come from the same causes as on land (grudges, land hunger, ambition, faith), but are half as likely. To those, two motives are added: plunder, and rivalry between mercantile seafaring powers over the sea lanes.
- **An army is only as large as its fleet.** An invasion force can be at most 2.5 times the attacker's sea power.
- **Battle at sea.** If the defender (with its allies' fleets) has a real navy, the fleets meet first. A beaten fleet loses many more men, and a beaten invader never lands.
- **Landing.** Once ashore, the armies fight as on land. A winner that wants land seizes a stretch of coast, which may become an overseas province. Otherwise it raids: it takes part of the granaries and some captives, then sails home. A small island people can be conquered outright.

Overseas provinces lie far from the capital, so they are the first to break away when unrest leads to secession, unless the realm rules the waves: the stronger its fleet against the strongest in the world, the likelier unrest breaks out on the home landmass instead. In the viewer, a society's page shows its fleet compared with the strongest in the world.

<p align="right">(<a href="#readme-top">⬆  back to top  ⬆</a>)</p>

## 🧑🏽‍🤝‍🧑🏽 Peoples inside states (`src/peoples.js`)

Every cell remembers **which people lives there**, whoever rules it. Settling empty land plants the settlers' people; conquest, inherited crowns and seized provinces move the border, but the people on the land stay who they are. So a realm can hold several peoples: its own, and minorities it conquered or inherited.
- **Weight on the realm.** Minorities make a realm harder to keep content, more so if they keep another faith.
- **Assimilation.** Minorities slowly take on the ruling people's identity: within a few generations under a shared faith, writing and a legitimate government, over many centuries under another faith.
- **Revolt.** A large, compact minority may rise, most often under a discredited government, after famine, plague or defeat, or when its faith differs. It rejoins its free kin state if one borders it; otherwise it **restores its own state**, with the old name, language and faith of a people once conquered, sometimes centuries later.
- **Lost lands.** A free people wants back the provinces where its own people live under a neighbour's rule, and takes those first when it wins a war.
- **New peoples.** When a province breaks away (secession, collapse), its people become a people of their own.

In the viewer, the **Peoples** map colours each cell by the people living there and hatches the cells ruled by another people; a society's page lists the peoples in it.

<p align="right">(<a href="#readme-top">⬆  back to top  ⬆</a>)</p>

## 🏇 Steppe hordes (`src/hordes.js`)

The dry steppe feeds great herds only for those who move with them: a settled people's penned herds make little of steppe and desert, and farmers don't claim dry steppe unless a river makes it worth ploughing. So the open steppe stays with the nomads.
- **Horse peoples** are nomads with animal husbandry whose range lies mostly on open land (steppe, grassland, desert). Mounted, they fight half again as hard.
- **Raids.** They ride against settled neighbours for grain (two-fifths of the granaries) and captives, and ride home: "The horsemen of the Toyo raid the Luveka".
- **Khans.** Now and then a khan arises among a horse people (likelier among martial peoples, in hard times, with many horse peoples around) and unites the horse peoples within two steps of his own into one **horde**: a form of government with a khan or khatun at its head, more than twice as warlike as a monarchy and a third stronger.
- **Fate of a horde.** A horde that conquers settled land settles there, and its khans rule the conquered lands as emperors. A horde still on the move usually breaks apart when its khan dies (an heir holds it together about a third of the time), and its tribes ride their own way.

<p align="right">(<a href="#readme-top">⬆  back to top  ⬆</a>)</p>

## ⛓️‍💥 Schisms (`src/schisms.js`)

Once a faith is followed by four or more peoples (and is 40 years old), a reformer may rise among one of them, likelier among pious and unhappy peoples away from where the faith was born. The reformer breaks with it and founds a reformed faith of the same root ("the Pure Covenant of Olkara"); neighbours of the old faith may side with the reformer at once, and the new faith then spreads like any other, fastest while its reformer lives. A faith splits at most once in 80 years. Those who stay loyal resent the reformers, and faiths of one root hate each other more than strangers: **wars of heresy** are likelier than holy wars against other faiths, and the faiths call each other heretics in their chronicles.

<p align="right">(<a href="#readme-top">⬆  back to top  ⬆</a>)</p>

## 🌆 Cities and great works (`src/cities.js`)

- **Cities.** A city grows at the capital of a settled people of 2,000+ that has farmed for 50 years; large realms grow one more city for every 20 provinces, in their richest provinces. Cities are places, not peoples: they keep their names and monuments when the land changes hands, and fall into ruin when it is abandoned or devastated.
- **Great works.** A prosperous, well-governed realm of 2,000+ builds monuments in its cities, most often under an ambitious ruler (and half as often again as an empire). The people pay in toil (a little happiness); the government gains glory (legitimacy). Each kind of work helps whoever holds the city:

| Work | Needs | Effect |
|---|---|---|
| Walls | Copper working | Defenders fight a quarter harder |
| Great Temple | A faith | The faith spreads half again as fast; the government is more secure |
| Palace | A ruler (monarchy, empire, military rule) | The government is more secure |
| Great Library | Writing | Discoveries 15 % likelier |
| Great Harbour | Sailing, a coastal city | The fleet is a third stronger |

- **Sack.** A city taken in war is sacked half the time: walls thrown down, libraries and harbours burned, palaces looted, temples of another faith desecrated (each by chance). A city that passes in peace (inheritance, union, secession) keeps everything.

<p align="right">(<a href="#readme-top">⬆  back to top  ⬆</a>)</p>

## 🎭 Personal lives and scandals (`src/lives.js`)

The lives of the great move their people too. Now and then a notable person does something that sets them apart, or disgraces them (about 230 such episodes in a 1000-year run, two good for every scandal). Which it is depends on their role and character:

| Episode | Who | What it does to their society |
|---|---|---|
| A great feast ("the Feast of Lamps") | rulers, chiefs (charismatic) | happier, more festive; costs a tenth of the stores |
| Games, a great hunt | rulers, generals (ambitious) | festive, a little more martial |
| Patronage of poets, astronomers, healers… | rulers, statesmen (curious) | inspired: discoveries come faster |
| A treatise ("the Book of the Stars") | inventors, statesmen, prophets (curious) | inspired |
| A fashion ("painted faces", "a new kind of dance") | trendsetters, rulers | festive, a little more mercantile |
| A famous love, sung across the land | rulers, generals, rebels, trendsetters | happier |
| Opening the granaries in hard times | rulers, prophets, chiefs (kind) | happier, more legitimate; costs a third of the stores |
| A heroic feat, a long retreat in prayer | generals; prophets | happier; more martial or more pious |
| A love affair at court, bribes, a prophet's fall from grace | rulers, statesmen, generals, prophets | unhappier, less legitimate |
| Extravagance ("a palace of mirrors") | rulers | unhappier, less legitimate; costs two-fifths of the stores |
| Madness in old age | rulers over 55 | unhappier, much less legitimate, less inspired |
| A feud at court | two notable people of one society | unhappier, less festive |

The effects go through three levels kept for each society, which fade over a decade or two: **glamour** (−0.15 to +0.15, added to the people's mood), **inspiration** (up to +60 % to discoveries and to skills learned from trade partners) and **festivity** (trust grows faster with every neighbour, and new fashions catch on more often). Over 80 worlds this made wars about 10 % rarer and breakaways about 11 % rarer, and writing came about 28 years earlier; other measures stayed within chance.

Episodes are 'personal' events in the chronicle, count as deeds (`deedPhrases`: "held the Feast of Lamps", "was patron of the astronomers", "fell into madness in old age") and earn epithets: the Magnificent, the Generous, the Learned, the Debauched, the Mad. A society's own chronicle hushes up its rulers' scandals or blames them on slanderers. The history book has a thread for a golden age (one court's many distinctions) and for an age of scandal; told by the society itself, the golden age is kept and the scandals left to the editor's note. In the viewer, a society's page shows its court life (admired, scandalised, inspired, festive) and the latest episode.

<p align="right">(<a href="#readme-top">⬆  back to top  ⬆</a>)</p>

## 📖 Deeds and legacy (`src/deeds.js`)

Notable people tilt history all the time: an ambitious ruler makes war likelier, a living prophet spreads a faith three times faster, an unloved or cruel ruler drags the people's mood down until provinces break away. Each event records the people who shaped it as `credits`, alongside `people` (who appears in its story):

| Event | Credited |
|---|---|
| War | the ruler who ordered it, the ruler of the defenders, the generals who led |
| Conquest, sack | the conquering ruler and general; the ruler of the fallen realm |
| Conversion | the faith's prophet, while alive |
| Alliance, broken alliance | the rulers who swore it; the ruler who broke it out of ambition |
| Union of crowns | the ruler who took in the other realm |
| New land, new cities | the ruler of the time |
| Secession, revolt, collapse | the ruler who lost the provinces; an unloved (charisma under 0.3) or cruel (cruelty over 0.7) ruler is also named as a cause |

Causes like "ambitious ruler" name the person too (`personId`). Credits are given as each event is recorded, from who is alive and in office; they use no randomness and change nothing the simulation reads, so every seed still has exactly the same history.

From the credits come:
- **Deeds:** `deedPhrases(sim, id, n, x)`: "conquered the Fize, the Fima and the Veekri; united the crown of the Doashsho with their own; won all three of their wars; lost 52 provinces to rebels and breakaways". Achievements come first, setbacks last. Pass a list of events to see only part of a life.
- **Character:** `characterOf(sim, id)`: a conqueror, a builder, a peacemaker, a great khan, a ruler under whom the realm broke apart, the last of their realm, a prophet whose faith spread far.
- **Legacy:** `legacyOf(sim, id)`: how much a person changed the world, from their deeds (faiths and hordes count most, then conquests, unions, new governments and inventions; losing a realm counts too). As a rough guide, 10+ is notable, 30+ great, 60+ world-changing; in a 1000-year run, half of all notable people score under 2 and only about one in a hundred passes 20.
- **Epithets** at death are earned by deeds first: the Conqueror, the Victorious, the Builder, the Uniter, the Unlucky (the realm broke apart), the Faithless (broke an alliance), the Peacemaker.

The history book picks each age's figures by their legacy within that age and lists what they did in it. The terminal demo lists the greatest figures of the run.

<p align="right">(<a href="#readme-top">⬆  back to top  ⬆</a>)</p>

## 👑 Governments (`src/orderTypes.js`, `src/orders.js`)

Every society has a form of government, its **order**:

| Order | How it arises | Character |
|---|---|---|
| Band | Nomads | — |
| Chiefdom | Settling down | Small; strains when large |
| Monarchy | A chiefdom grows to 400+ people and gets its first ruler | The baseline |
| Empire | A ruler of 20+ cells who has conquered during the reign proclaims it | More warlike and stronger; holds more land; ages fast |
| Theocracy | A living prophet of the society's own faith takes power from a weak government | Fewer wars but more holy wars; happier; fewer discoveries; calm successions |
| Republic | A literate, mercantile, egalitarian people overthrows a discredited ruler, often led by a rebel | Fewer wars; more discoveries and trade; no successions |
| Military rule | A victorious general's coup, or a strongman ending a failing republic | Much more warlike and stronger; unhappy; becomes a monarchy when the general's heir succeeds |
| Horde | A khan unites the horse peoples of the steppe (hordes.js) | Far more warlike and stronger; breaks apart when the khan dies, unless it has settled conquered land (then an empire) |

Each order has a **legitimacy** (0–1). It starts high, wears away with age, falls with famine, defeat, unhappiness and succession crises, and rises with victories, prosperity, charismatic rulers and each new reign. Young, legitimate orders are confident and expansive; discredited ones invite unrest, secession, revolution and coups. Exact effects are in the `ORDERS` table.

<p align="right">(<a href="#readme-top">⬆  back to top  ⬆</a>)</p>

## 🤝 Diplomacy and alliances (`src/diplomacy.js`)

Kinship restrains war between related peoples, but it fades over the generations. **Trust** can take its place. It is built by trading, sharing a faith, and standing together as allies, and lost through war, betrayal and grudges. High trust restrains war between strangers almost as strongly as close kinship.

Neighbours that trust each other and face a **common threat** (a strong neighbour that has started wars recently, or any empire or military regime) swear **defensive alliances**, which often grow into coalitions against the aggressor:
- Allies never attack each other.
- An attacker must reckon with its target's allies, which makes well-allied societies much safer.
- When war comes, each ally decides whether to march. Allies who stay away lose much of the trust between them, and often the alliance.
- Alliances also end through distrust, through an ambitious ruler of a much stronger partner, or quietly once the threat has passed.

<p align="right">(<a href="#readme-top">⬆  back to top  ⬆</a>)</p>

## ☮️ Peaceful unions (`src/unions.js`)

States can also grow without conquest:
- **Inheritance.** Rulers of friendly or allied monarchies marry their houses together. When a line dies out with no heir, its crown may pass to the married house, and the two realms unite.
- **Federation.** Allies of 50+ years with deep trust (0.85+), one faith, and no ruling dynasty (republics, theocracies, chiefdoms) merge by agreement.
- **Consent.** A small society in distress (plague, famine or a failing government) asks to join a trusted, larger neighbour.

The inheriting or larger society takes in the other's people, land and most of its skills. United realms can still break apart later through secession and collapse.

<p align="right">(<a href="#readme-top">⬆  back to top  ⬆</a>)</p>

## ☣️ Epidemics (`src/disease.js`)

Every society has a **disease load**, which grows with farming, herding, crowding and trade, and an **immunity**, built over generations of living with that load and by surviving epidemics. Outbreaks start where the load is high. Each epidemic carries the strength of the society it came from and spreads along land borders and trade routes, by sea too. How deadly it is depends on the gap between its strength and the immunity of the people it reaches. A people that has never lived with such diseases ("virgin soil") can lose a fifth to a third of its population, while one that has lived with them loses little. Survivors gain some immunity. Epidemics rarely end a society outright; they weaken it, making it easier to conquer, more likely to fall apart, and liable to lose skills it no longer has the people to keep. Arrivals that kill under 3% are kept in the data but not told as history.

<p align="right">(<a href="#readme-top">⬆  back to top  ⬆</a>)</p>

## 🛘 Collapse of great realms

An old (60+ years), large (25+ cells) empire or kingdom whose legitimacy has fallen below 0.25 may fall apart all at once. It splits into 2–4 contiguous successor states, each under a ruler of its own, while the capital's region carries on as a chastened rump.

<p align="right">(<a href="#readme-top">⬆  back to top  ⬆</a>)</p>

## 🤥 Biased chronicles (`src/perspective.js`)

The chronicle is the true history. Each society also has **its own account** of the events it took part in, including those of the ancestors it split from:
- **Legends.** Whatever happened before the society (or its ancestor at the time) learned to write is remembered, not recorded. Numbers swell with the centuries, and dates blur to the decade or half-century ("c. 450").
- **Records.** Written history is more exact, but partisan. Victories are glorious and the enemy always lost more; failed attacks become "punitive raids", and lost fleets were "scattered by storms"; raiders are pirates, unless they are ours; invaders came "without cause"; rebels are traitors, unless we are the rebels, in which case they are liberators. Borrowed skills become our sages' inventions, plagues are brought by foreigners, and famines are sent by the gods.
- **Rulers and faiths.** The founder of the house that rules today saved the realm; rivals were usurpers. The current form of government is rightful, and the ones it replaced were tyranny or mob rule. The teller's faith was revealed, and other faiths are heresies.
- **Names.** Other peoples are allied, kindred, treacherous, heretic (a faith of the same root), heathen or barbarian, depending on alliances, kinship, grudges, faith and way of life.
- **Silence.** Some defeats, lost provinces, famines and forgotten skills are simply left out, more often by proud peoples: martial cultures, empires and military regimes boast most, republics and literate peoples least.

Accounts are made when the history is read, and the same teller always tells an event the same way; they don't change the simulation. In the viewer a society tells its history **as it would have in the year on the timeline**: with that year's faith, government, ruling house and allies (a house that falls later is not yet "the usurpers"). Choose **Told by → The selected society**, or open any event to compare each side's version. In code, pass an `asOf` to `chronicleOf`; without one, a society speaks as it stands at the end of the run.

<p align="right">(<a href="#readme-top">⬆  back to top  ⬆</a>)</p>

## 📗 The history book (`src/history.js`)

`writeHistory(sim, n, x)` turns a finished run into a book of chapters, about one per 120 years (between 2 and 12 for most runs):
1. **Ages begin at turning points:** the first fields, the first city, a new faith (the first counts most), a great schism, the rise of a horde, a great sack, the first discovery anywhere of writing, bronze, iron or sailing, the first crossing of the open sea, a pandemic, the collapse of a great realm, a new empire, a great conquest or union of crowns, and a new greatest power (a realm that leads the world for 30 years). The strongest are chosen, kept at least about half a chapter apart; an age that runs too long is split at its strongest moment.
2. **Each age is read for its threads:** a rising power, the fall or decline of the greatest realm, a long and costly rivalry, an age of war or a long peace, a new faith and how far it spread, a schism and its wars of heresy, a plague, hunger, realms breaking apart, conquered peoples restored, new arts, voyages, unions of crowns, a khan's horde and the years of the raiders, the first cities, great works, the sack of a city. War, hunger and breakups count as remarkable only against the rest of the history, per people and per soul, so a crowded late world is not always "an age of war". The strongest thread names the chapter (no two chapters share a title), and the strongest three write its summary, which ends with how the world stood: peoples, souls and the greatest realm.
3. **Key events and figures:** up to eight events, favouring the major ones and those of the main threads; and three figures of the age, with what they did in it (founded a faith, invented iron working, conquered the X, led three wars and won two).

**As one society tells it.** `writeHistoryAs(sim, teller, n, x, asOf)` writes the book a society would write about itself, from the first band to the telling year, through its own line of forefathers (the Mago descend from the Ashashsa, the Sasho, the Veri and the first band, and their book passes through each):
- **Its own ages.** Chapters begin at the teller's turning points: its own founding and its forefathers', the year its line learned to write, the first fields, the coming of its present faith (or the reformation that made it), changes of government, the founding of the house that rules it, the day its khan gathered the tribes, its wonders, the cities it took or lost, great conquests, collapses, plagues and unions.
- **Legend and record.** Chapters from before the line could write are told as legend: no counts, "long ago", dates marked c. Writing gets a chapter of its own ("The Coming of Letters").
- **Its own voice.** Titles and summaries take the teller's side: "The Liberation" for a secession, "Out of the Ruins" for rising from a collapsed realm, "The Revelation" for the founding of its faith (even among another people), "The Years of Error" for a faith it later left. Its present government was founded in glory ("The Freedom of the People"), and the ones before it were "The Rule of the Mob" or "The Military Tyranny". Plagues are brought by foreigners. Wars against its chief enemy count only the victories ("The Wars against the Treacherous Rimama"), and a proud people may leave its time of troubles out entirely. Others carry their epithets: allied, kindred, treacherous, heathen, barbarian.
- **Key events and figures** come from its own chronicle (the biased accounts above), and the figures of each age are its own people.
- **Editor's notes.** Each chapter ends with what the teller leaves out ("this chapter leaves out two defeats and a lost province"), so the book can be read against the true one.

The true book uses the true history, and the same world always gets the same book, true or told. It draws on `sim.census`, a count of peoples, souls and realm sizes taken every 10 years; the census uses no randomness, so it changes nothing that happens. `historyToMarkdown(book)` gives it as text.

<p align="right">(<a href="#readme-top">⬆  back to top  ⬆</a>)</p>

## 💾 Save and load (`src/save.js`)

`saveSim(sim)` turns a world into a plain object for JSON: the map, every society, person, dynasty, faith, city and event, the census, and the random generator's position (`mulberry32` exposes it as `rng.state()`). `loadSim(json)` makes it a world again, which steps on as if it had never stopped: a world saved in year 500 and run 500 more years has the same history, event for event, as one run straight to 1000 (`npm test` checks this on every test world). That is also why a save made in the viewer and continued there gives the same book as a longer run of the same seed.

A save file (`.civ`) is gzipped JSON, about 0.3 MB for 1000 years (1.8 MB unpacked); the viewer adds its map snapshots, stored as changes since the previous one. Plain `.json` loads too. Each file carries `format: 'civ-simul'` and a `version`; a file from a newer version is refused with a clear message.

What a save does *not* do yet: keep step with changes to the simulation's rules. A save loads fine after a rules change, and its past stays as it was, but the years after that follow the new rules, so they won't match a fresh run of the same seed. If a later version adds new kinds of state, old saves will need a small upgrade step in `loadSim` (the `version` field is there for that).

<p align="right">(<a href="#readme-top">⬆  back to top  ⬆</a>)</p>

## 🔂 The yearly loop (`src/sim.js`)

1. Land recovers; disasters roll.
2. For each society: capacity and pressure, granaries, births and deaths, famine, discovery, loss of skills, settling, migration, expansion or splitting, happiness and unrest.
3. Trade between neighbours, by land and by sea. Then epidemics: outbreaks, deaths, spread along borders and trade routes.
4. Notable individuals: ageing and death, succession, new prophets, trendsetters and rebels, spread of faiths. Then schisms of great faiths, and the steppe: horse peoples, khans and hordes. Then governments: legitimacy drifts, great realms may collapse, and orders may change. Then peoples: who lives where, assimilation, and revolts of subject peoples. Then peaceful unions (inherited crowns, federations, joining by consent). Then diplomacy: trust grows or fades, and alliances form and break.
5. Contact and war between neighbours, and across the sea for peoples with fleets. Wars start from grudges, land hunger (a land past full), lost lands, ambition, martial culture, faith and heresy, plunder (horse peoples raiding the settled), held back by kinship, trust, war weariness and a 10–25-year truce after each war.
6. Cities: new owners, sacks, ruins, new cities and great works.
7. Relations fade: kinship over generations, grudges over decades. Every 10 years, a census for the history book.

<p align="right">(<a href="#readme-top">⬆  back to top  ⬆</a>)</p>
