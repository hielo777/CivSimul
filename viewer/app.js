/**
 * Civ Simul viewer: runs the simulation in the browser, keeps a snapshot of the world every
 * 5 years, and lets you scrub through history on a map with a chronicle beside it.
 */
import {
  createSim, step, NARRATE, BIOMES, TECH, totalPopulation, fullName, personById,
  annotateImportance, ORDERS, rulerTitle, alliesOf, chronicleOf, accountsOf, navalStrength,
  writeHistory, writeHistoryAs, historyToMarkdown, citiesAt, saveSim, loadSim,
  involved, deedPhrases, legacyOf, characterOf, courtLife, byId,
} from '../index.js';

/* ---------- constants ---------- */

const BIOME_COLORS = {
  ocean: [40, 74, 122], grassland: [158, 190, 98], forest: [62, 112, 64], steppe: [204, 190, 128],
  desert: [228, 206, 150], wetland: [96, 150, 132], mountain: [136, 126, 118], tundra: [218, 226, 230],
};
const BIOME_LABELS = { grassland: 'Grassland', forest: 'Forest', steppe: 'Steppe', desert: 'Desert',
  wetland: 'Wetland', mountain: 'Mountain', tundra: 'Tundra', ocean: 'Ocean' };
const ROLE_LABELS = { ruler: 'Ruler', chief: 'Chief', prophet: 'Prophet', inventor: 'Inventor', general: 'General',
  martyr: 'Martyr', trendsetter: 'Trendsetter', rebel: 'Rebel', statesman: 'Statesman' };
const FATES = { conquered: 'conquered', dissolved: 'dissolved', disaster: 'destroyed by disaster', epidemic: 'wiped out by plague', united: 'united with another people', died_out: 'died out' };
const SNAP_EVERY = 5;
const CELL = 18; // canvas pixels per cell (before device-pixel scaling)
/** Map sizes by area: normal (48 × 30 cells), and 2, 3 and 4 times larger, keeping its shape */
const MAP_SIZES = { 1: [48, 30], 2: [68, 42], 3: [83, 52], 4: [96, 60] };
const sizeOf = sim => Object.keys(MAP_SIZES).find(k => MAP_SIZES[k][0] === sim.world.width && MAP_SIZES[k][1] === sim.world.height) ?? '1';

/* ---------- state ---------- */

const state = {
  sim: null, snaps: [], years: 1000, t: 1000, seed: null,
  mode: 'political', selected: null, focusEvent: null,
  minImportance: 3, onlySelected: false, limit: 250, voice: 'truth',
  playing: false, playTimer: null, filtered: null, book: null, bookVoice: 'truth', tellerBook: null,
};

const $ = sel => document.querySelector(sel);
const canvas = $('#map');
const ctx = canvas.getContext('2d');
let terrain = null; // offscreen canvas with biomes and rivers

/* ---------- small helpers ---------- */

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fmt = n => Math.round(n).toLocaleString('en-US');
const hueOf = id => (id * 137.508) % 360;
// Hue by golden angle, plus three lightness/saturation steps so neighbours rarely look alike
const socColor = (id, a = 1) => `hsla(${hueOf(id)}, ${[62, 78, 48][id % 3]}%, ${[48, 38, 58][(id >> 1) % 3]}%, ${a})`;
const faithColor = (id, a = 1) => `hsla(${(id * 97 + 20) % 360}, 70%, 42%, ${a})`;
const society = id => state.sim.societies.find(s => s.id === id);
const faith = id => state.sim.faiths[id - 1];
const snapAt = t => state.snaps[Math.min(state.snaps.length - 1, Math.max(0, Math.round(t / SNAP_EVERY)))];
const sumValues = o => Object.values(o || {}).reduce((a, b) => a + b, 0);

/** Narration with clickable names */
const linkSoc = id => {
  const s = society(id);
  return s ? `<a class="soc" data-soc="${id}" style="--c:${socColor(id)}">${esc(s.name)}</a>` : '?';
};
const linkPer = id => {
  const p = personById(state.sim, id);
  return p ? `<a class="per" data-per="${id}">${esc(fullName(p))}</a>` : '?';
};
const faithName = id => (id ? `<span class="faith">${esc(faith(id).name)}</span>` : 'ancestral beliefs');
const epidemicName = (id, cap) => {
  const s = state.sim.epidemics[id - 1].name;
  return `<span class="faith">${esc(cap ? s[0].toUpperCase() + s.slice(1) : s)}</span>`;
};
const X = { p: linkPer, f: faithName, e: epidemicName };
const linkDyn = id => { const d = state.sim.dynasties[id - 1]; return d ? `<a class="dyn" data-dyn="${id}">${esc(d.name)}</a>` : '?'; };
/** Plain-text versions of the name helpers, for export */
const plainSoc = id => society(id)?.name ?? '?';
const PLAIN = {
  p: id => { const p = personById(state.sim, id); return p ? fullName(p) : '?'; },
  f: id => (id ? faith(id).name : 'ancestral beliefs'),
  e: (id, cap) => { const s = state.sim.epidemics[id - 1].name; return cap ? s[0].toUpperCase() + s.slice(1) : s; },
};
/** Position on a time track, as a percentage */
const pct = (y, from, to) => `${(100 * (y - from)) / Math.max(1, to - from)}%`;
const narrate = e => (NARRATE[e.type] ? NARRATE[e.type](e, linkSoc, X) : e.type);
const linkEv = (e, text) => `<a class="ev" data-ev="${e.id}">${text}</a>`;
const causeText = c => esc(c.key.replace(/_/g, ' '));
/** A cause chip; a cause with a person behind it ('ambitious ruler') names them */
const causeChip = c => `<span class="chip">${causeText(c)}${c.personId ? `: ${linkPer(c.personId)}` : ''}</span>`;
/** How a person shaped an event (deeds.js credits) */
const PART = { ordered: 'ordered it', defended: 'ruled the defenders', led: 'led an army', conquered: 'the conqueror', fell: 'ruled the fallen realm',
  sacked: 'ordered the sack', expanded: 'ruled', founded: 'ruled', allied: 'swore it', betrayed: 'broke it', preached: 'their faith',
  united: 'took the crown', lost: 'ruled the losing side' };
/** Legacy in words (deeds.js legacyOf) */
const legacyWord = v => (v >= 60 ? 'world-changing' : v >= 30 ? 'great' : v >= 10 ? 'notable' : v >= 3 ? 'modest' : 'slight');

/* ---------- running the simulation ---------- */

function snapshot(sim) {
  const owners = new Int16Array(sim.world.cells.length);
  const cultures = new Int16Array(sim.world.cells.length);
  sim.world.cells.forEach((c, i) => { owners[i] = c.ownerId ?? -1; cultures[i] = c.culture ?? (c.ownerId !== null ? byId(sim, c.ownerId)?.culture ?? -1 : -1); });
  const soc = new Map();
  for (const s of sim.societies) {
    if (s.extinct) continue;
    soc.set(s.id, { pop: Math.round(totalPopulation(s)), cells: s.territory.length, capital: s.capital,
      faithId: s.faithId, rulerId: s.rulerId, happiness: s.happiness, lifestyle: s.lifestyle,
      tradePartners: s.stats.tradePartners || 0, order: s.order.type, orderSince: s.order.since, legitimacy: s.order.legitimacy,
      sick: s.epidemic ? s.epidemic.id : 0, load: s.health.load, immunity: s.health.immunity,
      pressure: s.stats.pressure, stores: s.stats.stores || 0, granaries: s.lifestyle === 'settled' && !!s.knowledge.pottery,
      navy: navalStrength(s, sim.world), sailing: !!s.knowledge.sailing, culture: s.culture, court: courtLife(s) });
  }
  const trade = (sim.trade || []).map(t => [t.a, t.b, t.bySea]);
  const alliances = (sim.alliances || []).filter(x => x.ended === null).map(x => [x.a, x.b, x.againstId]);
  return { year: sim.year, owners, cultures, soc, trade, alliances };
}

/** Step a world on by `years`, keeping a snapshot every 5 years, with a progress bar */
async function advance(sim, snaps, years, label = 'Simulating…') {
  stopPlaying();
  setBusy(true);
  const progress = $('#progress');
  progress.querySelector('span').textContent = label;
  progress.hidden = false;
  for (let y = 0; y < years; y += SNAP_EVERY) {
    step(sim, SNAP_EVERY);
    snaps.push(snapshot(sim));
    if (snaps.length % 10 === 0) {
      progress.querySelector('.bar').style.setProperty('--p', `${Math.round((100 * y) / years)}%`);
      await new Promise(r => setTimeout(r, 0)); // let the page repaint
    }
  }
  progress.hidden = true;
  setBusy(false);
}

function setBusy(busy) {
  for (const id of ['#run', '#save', '#load', '#continue']) $(id).disabled = busy;
}

/** Show a world that is ready: from a fresh run, a continued one, or a loaded file */
function present(sim, snaps, { keepView = false } = {}) {
  annotateImportance(sim.chronicle);
  const years = sim.year;
  const view = keepView ? {} : { t: years, selected: null, focusEvent: null };
  Object.assign(state, { sim, snaps, years, seed: sim.seed, filtered: null, limit: 250, tellerBook: null, ...view });
  if (keepView) state.t = Math.min(state.t, years);
  state.book = writeHistory(sim, linkSoc, X);
  const slider = $('#year');
  slider.max = years;
  slider.value = state.t;
  setupCanvas();
  $('#seed').value = sim.seed;
  if (sim.options?.world?.continents) $('#continents').value = sim.options.world.continents;
  $('#mapsize').value = sizeOf(sim);
  setYearsChoice(years);
  $('#continue-group').hidden = $('#save').hidden = false;
  // a saved world is the same as its seed run for as many years, so the link still finds it
  location.hash = `seed=${sim.seed}&years=${years}&continents=${sim.options?.world?.continents ?? 2}${sizeOf(sim) !== '1' ? `&size=${sizeOf(sim)}` : ''}`;
  if (!keepView) showDetailsHint();
  renderAll(!keepView);
}

async function run(seed, years, continents = 2, size = 1) {
  const [width, height] = MAP_SIZES[size] || MAP_SIZES[1];
  const sim = createSim(seed, { width, height, world: { continents } });
  const snaps = [snapshot(sim)];
  await advance(sim, snaps, years);
  present(sim, snaps);
}

/** Carry the current world on for more years; everything seen so far stays */
async function continueRun(more) {
  if (!state.sim) return;
  await advance(state.sim, state.snaps, more, `Carrying on to year ${state.sim.year + more}…`);
  present(state.sim, state.snaps, { keepView: true });
  setYear(state.years);
}

/** Choose a run length in the Years menu, adding it if it isn't one of the usual ones (as after Continue) */
function setYearsChoice(years) {
  if (!(years > 0)) return;
  const sel = $('#years');
  if (![...sel.options].some(o => +o.value === years)) {
    const o = new Option(String(years), String(years));
    const after = [...sel.options].find(x => +x.value > years);
    sel.add(o, after ?? null);
  }
  sel.value = String(years);
}

/* ---------- save and load ---------- */

/**
 * The viewer's snapshots go in the save too, so the map can still be scrubbed through all of history
 * after loading. Cell owners and cultures are stored as changes since the previous snapshot.
 */
function packSnaps(snaps) {
  let prevO = null, prevC = null;
  const diff = (now, prev) => {
    const out = [];
    for (let i = 0; i < now.length; i++) if (now[i] !== (prev ? prev[i] : -1)) out.push(i, now[i]);
    return out;
  };
  return snaps.map(s => {
    const p = { year: s.year, owners: diff(s.owners, prevO), cultures: diff(s.cultures, prevC),
      soc: [...s.soc], trade: s.trade, alliances: s.alliances };
    prevO = s.owners; prevC = s.cultures;
    return p;
  });
}

function unpackSnaps(packed, cells) {
  let prevO = new Int16Array(cells).fill(-1), prevC = new Int16Array(cells).fill(-1);
  return packed.map(p => {
    const owners = prevO.slice(), cultures = prevC.slice();
    for (let i = 0; i < p.owners.length; i += 2) owners[p.owners[i]] = p.owners[i + 1];
    for (let i = 0; i < p.cultures.length; i += 2) cultures[p.cultures[i]] = p.cultures[i + 1];
    prevO = owners; prevC = cultures;
    return { year: p.year, owners, cultures, soc: new Map(p.soc), trade: p.trade, alliances: p.alliances };
  });
}

async function gzip(text) {
  if (!window.CompressionStream) return new Blob([text]);
  return new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).blob();
}

async function readSaveFile(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) { // gzipped
    if (!window.DecompressionStream) throw new Error('this browser cannot open compressed saves');
    return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
  }
  return new TextDecoder().decode(bytes);
}

async function saveWorld() {
  if (!state.sim) return;
  const data = saveSim(state.sim, { savedAt: new Date().toISOString(), viewer: { every: SNAP_EVERY, snaps: packSnaps(state.snaps) } });
  const blob = await gzip(JSON.stringify(data));
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `civ-simul-seed${state.sim.seed}-year${state.sim.year}.civ`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

async function loadWorld(file) {
  stopPlaying();
  try {
    const data = JSON.parse(await readSaveFile(file));
    const sim = loadSim(data);
    let snaps;
    if (data.viewer?.every === SNAP_EVERY) snaps = unpackSnaps(data.viewer.snaps, sim.world.cells.length);
    else {
      // a save from the command line has no map history: replay it from the seed for the map
      if (sim.seed == null) throw new Error('this save has no map history and no seed to rebuild it from');
      const replay = createSim(sim.seed, sim.options);
      snaps = [snapshot(replay)];
      await advance(replay, snaps, sim.year, 'Rebuilding the map history…');
    }
    present(sim, snaps);
    flash(`Loaded ${file.name}: year ${sim.year}, ${sim.societies.filter(s => !s.extinct).length} societies alive.`);
  } catch (err) {
    flash(`Could not load ${file.name}: ${err.message}`, true);
  }
}

function flash(text, bad = false) {
  const el = $('#flash');
  el.textContent = text;
  el.classList.toggle('bad', bad);
  el.hidden = false;
  clearTimeout(flash.timer);
  flash.timer = setTimeout(() => (el.hidden = true), 6000);
}

/* ---------- map ---------- */

function setupCanvas() {
  const { width: W, height: H, cells, seaLevel } = state.sim.world;
  const dpr = window.devicePixelRatio || 1;
  canvas.width = W * CELL * dpr;
  canvas.height = H * CELL * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  terrain = document.createElement('canvas');
  terrain.width = canvas.width;
  terrain.height = canvas.height;
  const t = terrain.getContext('2d');
  t.setTransform(dpr, 0, 0, dpr, 0, 0);
  for (const c of cells) {
    const base = BIOME_COLORS[c.biome];
    const k = c.biome === 'ocean' ? 0.6 + 0.6 * (c.elevation / seaLevel)
                                  : 0.85 + 0.3 * ((c.elevation - seaLevel) / (1 - seaLevel));
    t.fillStyle = `rgb(${base.map(v => Math.min(255, Math.round(v * k))).join(',')})`;
    t.fillRect(c.x * CELL, c.y * CELL, CELL, CELL);
  }
  t.lineCap = 'round';
  for (const c of cells) {
    if (!c.river || c.downstream === null) continue;
    const d = cells[c.downstream];
    t.strokeStyle = 'rgba(70, 130, 220, 0.95)';
    t.lineWidth = Math.min(5, 1.5 + c.flow / 14);
    t.beginPath();
    t.moveTo(c.x * CELL + CELL / 2, c.y * CELL + CELL / 2);
    t.lineTo(d.x * CELL + CELL / 2, d.y * CELL + CELL / 2);
    t.stroke();
  }
}

function drawMap() {
  const { width: W, height: H, cells } = state.sim.world;
  const snap = snapAt(state.t);
  const { owners, soc } = snap;
  ctx.clearRect(0, 0, W * CELL, H * CELL);
  ctx.drawImage(terrain, 0, 0, W * CELL, H * CELL);

  // Fill: who owns each cell, or what they believe
  if (state.mode !== 'terrain') {
    for (const c of cells) {
      const o = owners[c.id];
      if (o < 0) continue;
      if (state.mode === 'political') ctx.fillStyle = socColor(o, 0.58);
      else if (state.mode === 'peoples') ctx.fillStyle = socColor(snap.cultures[c.id], 0.62);
      else if (state.mode === 'trade' || state.mode === 'alliances') ctx.fillStyle = socColor(o, 0.28);
      else if (state.mode === 'government') {
        // Colour by form of government; faded when its legitimacy is low
        const g = soc.get(o);
        ctx.fillStyle = `rgba(${ORDERS[g.order].colour.join(',')}, ${0.35 + 0.45 * g.legitimacy})`;
      }
      else {
        const f = soc.get(o)?.faithId;
        ctx.fillStyle = f ? faithColor(f, 0.6) : 'rgba(110, 100, 90, 0.35)';
      }
      ctx.fillRect(c.x * CELL, c.y * CELL, CELL, CELL);
    }
  }

  // Peoples under foreign rule: light hatching where a cell's people differs from its ruler's
  if (state.mode === 'peoples') {
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 250, 235, 0.7)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (const c of cells) {
      const o = owners[c.id];
      if (o < 0 || snap.cultures[c.id] === soc.get(o)?.culture) continue;
      for (let k = 3; k < CELL; k += 5) { ctx.moveTo(c.x * CELL + k, c.y * CELL); ctx.lineTo(c.x * CELL, c.y * CELL + k); }
    }
    ctx.stroke();
    ctx.restore();
  }

  // Societies in the grip of an epidemic: red hatching
  if (state.mode !== 'terrain' && state.mode !== 'peoples') {
    ctx.save();
    ctx.strokeStyle = 'rgba(170, 20, 20, 0.75)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (const c of cells) {
      const o = owners[c.id];
      if (o < 0 || !soc.get(o)?.sick) continue;
      for (let k = -CELL; k < CELL; k += 6) {
        ctx.moveTo(c.x * CELL + Math.max(0, k), c.y * CELL + Math.max(0, -k));
        ctx.lineTo(c.x * CELL + Math.min(CELL, k + CELL), c.y * CELL + Math.min(CELL, CELL - k));
      }
    }
    ctx.stroke();
    ctx.restore();
  }

  // Borders between societies
  const edge = (x1, y1, x2, y2) => { ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); };
  ctx.beginPath();
  ctx.strokeStyle = state.mode === 'terrain' ? 'rgba(30, 25, 20, 0.45)' : 'rgba(30, 25, 20, 0.8)';
  ctx.lineWidth = 1.2;
  for (const c of cells) {
    const o = owners[c.id];
    if (c.x + 1 < W && owners[c.id + 1] !== o && (o >= 0 || owners[c.id + 1] >= 0))
      edge((c.x + 1) * CELL, c.y * CELL, (c.x + 1) * CELL, (c.y + 1) * CELL);
    if (c.y + 1 < H && owners[c.id + W] !== o && (o >= 0 || owners[c.id + W] >= 0))
      edge(c.x * CELL, (c.y + 1) * CELL, (c.x + 1) * CELL, (c.y + 1) * CELL);
  }
  ctx.stroke();

  // Selected society: bright outline
  if (state.selected !== null && soc.has(state.selected)) {
    ctx.beginPath();
    ctx.strokeStyle = '#fff6d8';
    ctx.lineWidth = 3;
    const sel = state.selected;
    for (const c of cells) {
      if (owners[c.id] !== sel) continue;
      if (c.x + 1 >= W || owners[c.id + 1] !== sel) edge((c.x + 1) * CELL, c.y * CELL, (c.x + 1) * CELL, (c.y + 1) * CELL);
      if (c.x === 0 || owners[c.id - 1] !== sel) edge(c.x * CELL, c.y * CELL, c.x * CELL, (c.y + 1) * CELL);
      if (c.y + 1 >= H || owners[c.id + W] !== sel) edge(c.x * CELL, (c.y + 1) * CELL, (c.x + 1) * CELL, (c.y + 1) * CELL);
      if (c.y === 0 || owners[c.id - W] !== sel) edge(c.x * CELL, c.y * CELL, (c.x + 1) * CELL, c.y * CELL);
    }
    ctx.stroke();
  }

  // Focused event: rings around a few places, or shading when it covers a whole region
  const focus = state.focusEvent?.cells || [];
  if (focus.length > 3) {
    ctx.fillStyle = 'rgba(255, 223, 107, 0.55)';
    for (const id of focus) ctx.fillRect(cells[id].x * CELL, cells[id].y * CELL, CELL, CELL);
  } else {
    ctx.strokeStyle = '#ffdf6b';
    ctx.lineWidth = 2.5;
    for (const id of focus) {
      const c = cells[id];
      ctx.beginPath();
      ctx.arc(c.x * CELL + CELL / 2, c.y * CELL + CELL / 2, CELL * 0.9, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  // Trade network: land routes solid, sea routes dashed
  if (state.mode === 'trade') {
    const centre = id => { const c = cells[soc.get(id).capital]; return [c.x * CELL + CELL / 2, c.y * CELL + CELL / 2]; };
    ctx.lineCap = 'round';
    for (const [a, b, bySea] of snap.trade) {
      if (!soc.has(a) || !soc.has(b)) continue;
      const [x1, y1] = centre(a), [x2, y2] = centre(b);
      ctx.setLineDash(bySea ? [5, 4] : []);
      ctx.strokeStyle = bySea ? 'rgba(255, 236, 170, 0.95)' : 'rgba(40, 30, 20, 0.75)';
      ctx.lineWidth = bySea ? 2 : 1.6;
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    }
    ctx.setLineDash([]);
  }

  // Alliances: gold links between allies; red rings mark the threats they formed against
  if (state.mode === 'alliances') {
    const centre = id => { const c = cells[soc.get(id).capital]; return [c.x * CELL + CELL / 2, c.y * CELL + CELL / 2]; };
    const threats = new Set();
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(255, 214, 90, 0.95)';
    ctx.lineWidth = 2.5;
    for (const [a, b, against] of snap.alliances) {
      if (!soc.has(a) || !soc.has(b)) continue;
      if (against !== null && soc.has(against)) threats.add(against);
      const [x1, y1] = centre(a), [x2, y2] = centre(b);
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(190, 30, 30, 0.95)';
    ctx.lineWidth = 3;
    for (const id of threats) {
      const [x, y] = centre(id);
      ctx.beginPath(); ctx.arc(x, y, CELL * 0.8, 0, Math.PI * 2); ctx.stroke();
    }
  }

  // Cities: small squares, gold where great works stand (cities.js)
  if (state.mode !== 'lineage') {
    for (const city of citiesAt(state.sim, state.t)) {
      const c = cells[city.cellId], x = c.x * CELL + CELL / 2, y = c.y * CELL + CELL / 2;
      ctx.fillStyle = city.works.length ? '#f2c14e' : '#fffaf0';
      ctx.strokeStyle = 'rgba(20, 16, 12, 0.9)';
      ctx.lineWidth = 1.2;
      ctx.fillRect(x - 4, y + 2, 8, 8);
      ctx.strokeRect(x - 4, y + 2, 8, 8);
    }
  }

  // Capitals and names of the largest societies
  const top = [...soc.entries()].sort((a, b) => b[1].pop - a[1].pop).slice(0, 10);
  ctx.font = `600 ${Math.round(CELL * 0.72)}px "Iowan Old Style", Palatino, Georgia, serif`;
  ctx.textBaseline = 'middle';
  const placed = []; // label boxes already drawn, largest societies first
  const overlaps = r => placed.some(p => r.x < p.x + p.w && p.x < r.x + r.w && r.y < p.y + p.h && p.y < r.y + r.h);
  for (const [id, s] of top) {
    const c = cells[s.capital];
    const x = c.x * CELL + CELL / 2, y = c.y * CELL + CELL / 2;
    ctx.fillStyle = '#1d1915';
    ctx.beginPath();
    ctx.arc(x, y, 3.5, 0, Math.PI * 2);
    ctx.fill();
    const name = society(id).name;
    const w = ctx.measureText(name).width, h = CELL * 0.8;
    // Right of the dot, else left of it, else leave this label out
    const spot = [x + 6, x - 6 - w].map(tx => ({ x: tx, y: y - h / 2, w, h }))
      .find(r => r.x >= 0 && r.x + w <= W * CELL && !overlaps(r));
    if (!spot) continue;
    placed.push(spot);
    const tx = spot.x;
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(20, 16, 12, 0.85)';
    ctx.strokeText(name, tx, y - 1);
    ctx.fillStyle = '#fffaf0';
    ctx.fillText(name, tx, y - 1);
  }
}

function cellAt(evt) {
  const r = canvas.getBoundingClientRect();
  const { width: W, height: H } = state.sim.world;
  const x = Math.floor(((evt.clientX - r.left) / r.width) * W);
  const y = Math.floor(((evt.clientY - r.top) / r.height) * H);
  return x >= 0 && y >= 0 && x < W && y < H ? state.sim.world.cells[y * W + x] : null;
}

function showTooltip(evt) {
  const tip = $('#tooltip');
  const c = state.sim && cellAt(evt);
  if (!c) { tip.hidden = true; return; }
  const snap = snapAt(state.t);
  const o = snap.owners[c.id];
  const land = c.landmass !== null ? state.sim.world.landmasses[c.landmass] : null;
  const lines = [`<b>${BIOME_LABELS[c.biome]}</b>${c.river ? ' · river' : ''}${c.coastal ? ' · coast' : ''}` +
    (land ? ` · ${land.kind === 'continent' ? `continent ${land.id + 1}` : land.kind}` : '')];
  if (c.biome !== 'ocean') {
    lines.push(`Soil ${c.soil.base.toFixed(2)} · water ${c.freshWater.toFixed(2)} · ${c.temperature > 0.66 ? 'warm' : c.temperature > 0.33 ? 'temperate' : 'cold'}`);
    const ores = ['copper', 'tin', 'iron'].filter(k => c.resources[k] > 0.2);
    if (ores.length) lines.push(`Ores: ${ores.join(', ')}`);
  }
  if (o >= 0) {
    const s = snap.soc.get(o);
    lines.push(`<b>${esc(society(o).name)}</b> · ${fmt(s.pop)} people · ${s.order === 'horde' ? 'a horde' : s.lifestyle}`);
  }
  const city = citiesAt(state.sim, state.t).find(x => x.cellId === c.id);
  if (city) lines.push(`City of <b>${esc(city.name)}</b>${city.works.length ? `: ${esc(city.works.join(', '))}` : ''}`);
  tip.innerHTML = lines.join('<br>');
  tip.hidden = false;
  const frame = canvas.parentElement.getBoundingClientRect();
  let left = evt.clientX - frame.left + 14, top = evt.clientY - frame.top + 14;
  if (left + tip.offsetWidth > frame.width) left -= tip.offsetWidth + 28;
  if (top + tip.offsetHeight > frame.height) top -= tip.offsetHeight + 28;
  tip.style.left = `${left}px`;
  tip.style.top = `${top}px`;
}

/* ---------- side panels ---------- */

function renderLegend() {
  const el = $('#legend');
  if (state.mode === 'terrain') {
    el.innerHTML = Object.entries(BIOME_LABELS).map(([k, v]) =>
      `<span><i style="background:rgb(${BIOME_COLORS[k].join(',')})"></i>${v}</span>`).join('') +
      '<span><i style="background:rgb(70,130,220)"></i>River</span>';
  } else if (state.mode === 'faith') {
    const counts = new Map();
    for (const s of snapAt(state.t).soc.values()) counts.set(s.faithId || 0, (counts.get(s.faithId || 0) || 0) + s.pop);
    el.innerHTML = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([f, pop]) =>
      `<span><i style="background:${f ? faithColor(f) : 'rgba(110,100,90,0.5)'}"></i>${f ? esc(faith(f).name) : 'Ancestral beliefs'} (${fmt(pop)})</span>`).join('');
  } else if (state.mode === 'government') {
    const counts = {};
    for (const s of snapAt(state.t).soc.values()) counts[s.order] = (counts[s.order] || 0) + 1;
    el.innerHTML = Object.entries(ORDERS).filter(([k]) => counts[k]).map(([k, o]) =>
      `<span><i style="background:rgb(${o.colour.join(',')})"></i>${o.label} (${counts[k]})</span>`).join('') +
      '<span>Faded colour = low legitimacy.</span>';
  } else if (state.mode === 'alliances') {
    const n = snapAt(state.t).alliances.length;
    el.innerHTML = `<span><i style="background:rgb(255,214,90)"></i>Alliance (${n})</span>` +
      '<span><i style="background:rgb(190,30,30)"></i>Threat they formed against</span>' +
      '<span>Allies never fight each other and may come to each other\'s aid.</span>';
  } else if (state.mode === 'trade') {
    const t = snapAt(state.t).trade;
    el.innerHTML = `<span><i style="background:rgba(40,30,20,0.75)"></i>Land trade (${t.filter(x => !x.at(2)).length})</span>` +
      `<span><i style="background:rgb(255,236,170)"></i>Sea trade (${t.filter(x => x.at(2)).length})</span>` +
      '<span>Trade spreads skills, builds trust and adds food security.</span>';
  } else if (state.mode === 'peoples') {
    const snap = snapAt(state.t), counts = new Map();
    let ruled = 0;
    snap.cultures.forEach((k, i) => {
      if (k < 0 || snap.owners[i] < 0) return;
      counts.set(k, (counts.get(k) || 0) + 1);
      if (k !== snap.soc.get(snap.owners[i])?.culture) ruled++;
    });
    el.innerHTML = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, n]) =>
      `<span><i style="background:${socColor(k)}"></i>${esc(society(k).name)} (${n})</span>`).join('') +
      `<span>Colour = the people living there; hatching = ruled by another people (${ruled} cells).</span>`;
  } else if (state.mode === 'lineage') {
    el.innerHTML = '<div>Each bar is a society, from its founding to its end; lines join daughters to the people they came from. ' +
      'End marks: <b style="color:#a33">●</b> conquered, <b style="color:#b8902a">●</b> united, <b style="color:#777">●</b> dissolved or died out; ' +
      'dashed curves lead to whoever took in their people. ' +
      'The red line is the year on the timeline. Click a society to see its own line.</div>';
  } else {
    el.innerHTML = '<span>Colours are societies; black dots are capitals; squares are cities (gold: with great works); red hatching = epidemic. Click a society to follow it.</span>';
  }
}

function renderRanking() {
  const snap = snapAt(state.t);
  const top = [...snap.soc.entries()].sort((a, b) => b[1].pop - a[1].pop).slice(0, 12);
  $('#ranking').innerHTML = top.map(([id, s]) =>
    `<li data-soc="${id}" class="${id === state.selected ? 'sel' : ''}"><span class="swatch" style="background:${socColor(id)}"></span>` +
    `<span class="name">${esc(society(id).name)}</span><span class="num">${fmt(s.pop)} · ${s.cells} cells</span></li>`).join('');
  const total = [...snap.soc.values()].reduce((a, s) => a + s.pop, 0);
  $('#world-stats').textContent = `${snap.soc.size} societies · ${fmt(total)} people`;
}

function filteredEvents() {
  if (!state.filtered) {
    const sel = state.selected;
    state.filtered = state.sim.chronicle.events.filter(e =>
      e.importance >= state.minImportance && (!state.onlySelected || sel === null || e.actors.includes(sel)));
  }
  return state.filtered;
}

/**
 * How a society stood in the year being viewed, so it tells its history as it would have then:
 * with that year's faith, government, ruler and allies (perspective.js, asOf).
 * A society that had already ended speaks as it was at its end.
 */
function asOfView(s, t = state.t) {
  const snap = snapAt(t), now = snap.soc.get(s.id);
  const stateOf = id => snap.soc.get(id) || null;
  if (!now) return { year: Math.min(t, s.endedYear ?? t), stateOf: id => (id === s.id ? s : stateOf(id)) };
  return { year: t, faithId: now.faithId, order: now.order, rulerId: now.rulerId, stateOf };
}

/** The selected society's own chronicle: legends, partisan records, and what it leaves out (perspective.js) */
function renderTold(scroll) {
  const note = $('#voice-note');
  const s = state.selected !== null ? society(state.selected) : null;
  note.hidden = false;
  $('#show-earlier').hidden = true;
  if (!s) { note.textContent = 'Select a society to read its own chronicle.'; $('#chronicle').innerHTML = ''; return; }
  const all = chronicleOf(state.sim, s, linkSoc, X, state.t, asOfView(s));
  const list = all.filter(t => t.event.importance >= state.minImportance);
  const legends = list.filter(t => t.form === 'legend').length;
  note.innerHTML = `History as the ${linkSoc(s.id)} tell it in year ${asOfView(s).year}: ${list.length} entries, ${legends} of them legends from before they could write` +
    `${all.omitted ? `; ${all.omitted} events they would rather forget are left out` : ''}. Pick “The true history” to compare.`;
  $('#chronicle').innerHTML = list.slice(-state.limit).map(t =>
    `<li class="imp${t.event.importance} ${t.form}${state.focusEvent === t.event ? ' on' : ''}" data-ev="${t.event.id}">` +
    `<span class="yr">${t.form === 'legend' ? `c. ${t.year}` : t.year}</span><span class="txt">${t.text}` +
    `${t.form === 'legend' ? '<span class="tag">legend</span>' : ''}</span></li>`).join('') ||
    '<li><span></span><span class="txt">Nothing yet.</span></li>';
  if (scroll) { const tab = $('#tab-chronicle'); tab.scrollTop = tab.scrollHeight; }
}

function renderChronicle(scroll = true) {
  if (state.voice === 'selected') return renderTold(scroll);
  $('#voice-note').hidden = true;
  const list = filteredEvents();
  // Events up to the current year (the list is in time order)
  let end = list.length;
  while (end > 0 && list[end - 1].year > state.t) end--;
  const start = Math.max(0, end - state.limit);
  $('#show-earlier').hidden = start === 0;
  $('#chronicle').innerHTML = list.slice(start, end).map(e => {
    const because = e.causes.length ? `<span class="because">because of ${e.causes.map(causeText).join(', ')}</span>` : '';
    return `<li class="imp${e.importance}${state.focusEvent === e ? ' on' : ''}" data-ev="${e.id}">` +
      `<span class="yr">${e.year}</span><span class="txt">${narrate(e)}${because}</span></li>`;
  }).join('') || '<li><span></span><span class="txt">Nothing yet.</span></li>';
  if (scroll) {
    const tab = $('#tab-chronicle');
    tab.scrollTop = tab.scrollHeight;
  }
}

function showTab(name) {
  document.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === name));
  $('#tab-chronicle').hidden = name !== 'chronicle';
  $('#tab-details').hidden = name !== 'details';
  $('#tab-history').hidden = name !== 'history';
  if (name === 'history') {
    renderBook();
    const now = $('#book .chapter.now');
    if (now) now.scrollIntoView({ block: 'start' });
  }
}

/* ---------- the history book ---------- */

/** The book shown: the true history, or the selected society's own book as it tells it at the end of the run
 *  (or at its own end). It doesn't follow the timeline, so jumping to a chapter keeps the book whole. */
function shownBook() {
  if (state.bookVoice !== 'selected' || state.selected === null) return state.book;
  if (state.tellerBook?.teller !== state.selected) {
    const s = society(state.selected);
    state.tellerBook = writeHistoryAs(state.sim, s, linkSoc, X, asOfView(s, state.years));
  }
  return state.tellerBook;
}
const chapterAt = (book, t) => book.chapters.find((c, i, a) => t >= c.from && (t < c.to || i === a.length - 1)) ?? null;
const bookYear = k => (k.form === 'legend' ? `c. ${k.year}` : k.event.year);

/** The ages as a band under the timeline */
function renderEras() {
  const book = shownBook();
  const cur = chapterAt(book, state.t);
  $('#eras').innerHTML = book.chapters.map(c =>
    `<button class="era${c === cur ? ' now' : ''}" data-chapter="${c.index}" style="left:${pct(c.from, 0, state.years)};width:${pct(c.to, c.from, c.from + state.years)}" ` +
    `title="${esc(`${c.numeral}. ${c.title.replace(/<[^>]+>/g, '')} (${c.from}–${c.to})`)}">${c.numeral}</button>`).join('');
}

function renderBook() {
  const book = shownBook();
  const cur = chapterAt(book, state.t);
  const teller = book.teller ? society(book.teller) : null;
  if (teller) {
    $('#book-title').innerHTML = `The Book of the ${linkSoc(teller.id)}`;
    $('#book-note').innerHTML = `The history of the world as the ${linkSoc(teller.id)} tell it in ${book.to}: their own ages, heroes and enemies. ` +
      'Dates marked c. are legends from before they could write. The editor\'s notes say what each chapter leaves out. Pick “The true history” to compare.';
  } else {
    $('#book-title').textContent = `A History of World ${state.seed}`;
    $('#book-note').innerHTML = state.bookVoice === 'selected'
      ? 'Select a society to read the history as it tells it.'
      : 'Each age begins at a turning point. Click a chapter\'s years to see the map at the start of that age.';
  }
  $('#book').innerHTML = book.chapters.map(c => `
    <article class="chapter${c === cur ? ' now' : ''}${c.from > state.t ? ' later' : ''}" id="chapter-${c.index}">
      <h3><span class="num">${c.numeral}.</span> ${c.title}</h3>
      <p class="sub"><a href="#" data-chapter="${c.index}">Years ${c.from}–${c.to}</a>${c === cur ? ' · <b>the age shown on the map</b>' : ''}</p>
      ${c.epigraph ? `<blockquote data-ev="${c.epigraph.event.id}"><span class="yr">${bookYear(c.epigraph)}</span> ${c.epigraph.text}</blockquote>` : ''}
      <p class="summary">${c.summary.join(' ')}</p>
      ${c.events.length ? `<h4>Key events</h4><ul class="events">${c.events.map(k =>
        `<li data-ev="${k.event.id}"${k.form === 'legend' ? ' class="legend"' : ''}><span class="yr">${bookYear(k)}</span>${k.text}</li>`).join('')}</ul>` : ''}
      ${c.figures.length ? `<h4>Figures of the age</h4><ul class="figures">${c.figures.map(f => `<li>${f.text}</li>`).join('')}</ul>` : ''}
      ${c.silences ? `<p class="silence">Editor's note: this chapter leaves out ${c.silences}.</p>` : ''}
    </article>`).join('');
}

function goToChapter(i) {
  const c = shownBook().chapters[i];
  stopPlaying();
  setYear(Math.min(c.to, Math.ceil(c.from / SNAP_EVERY) * SNAP_EVERY)); // the map is kept every 5 years: the first one inside the age
  showTab('history');
  $(`#chapter-${i}`)?.scrollIntoView({ block: 'start' });
}

function exportBook() {
  const shown = shownBook();
  const teller = shown.teller ? society(shown.teller) : null;
  const book = teller ? writeHistoryAs(state.sim, teller, plainSoc, PLAIN, asOfView(teller, state.years)) : writeHistory(state.sim, plainSoc, PLAIN);
  const text = historyToMarkdown(book, `World ${state.seed}`) + `\n---\n*Civ Simul · seed ${state.seed} · ${state.years} years*\n`;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/markdown' }));
  a.download = `civ-simul-seed${state.seed}-${teller ? `book-of-the-${teller.name.toLowerCase()}` : 'history-book'}.md`;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 0);
}

function showDetailsHint() {
  $('#details').innerHTML = '<p class="hint">Click a society on the map, or any name or event in the chronicle.</p>';
}

function eventList(events, max = 25, personId = null) {
  if (!events.length) return '<p class="hint">None.</p>';
  const part = e => {
    if (personId === null || e.people.includes(personId)) return '';
    const as = (e.credits || []).filter(c => c.id === personId).map(c => PART[c.as] || c.as);
    return as.length ? ` <span class="part">${esc(as.join(', '))}</span>` : '';
  };
  return `<ul class="events">${events.slice(0, max).map(e =>
    `<li data-ev="${e.id}"><span class="yr">${e.year}</span>${narrate(e)}${part(e)}</li>`).join('')}</ul>`;
}

/**
 * The family tree of societies through time: one row per society, from founding to end, in
 * family order (each society directly below the one it came from), with a line where it split off.
 */
function renderLineage() {
  const sim = state.sim, el = $('#lineage');
  const kids = new Map();
  for (const s of sim.societies) if (s.parentId) (kids.get(s.parentId) || kids.set(s.parentId, []).get(s.parentId)).push(s);
  const rows = [];
  const walk = (s, depth) => {
    rows.push(s);
    for (const c of (kids.get(s.id) || []).sort((a, b) => a.foundedYear - b.foundedYear)) walk(c, depth + 1);
  };
  for (const root of sim.societies.filter(s => !s.parentId)) walk(root, 0);
  const index = new Map(rows.map((s, i) => [s.id, i]));

  // The selected society's line: its ancestors and all its descendants
  const line = new Set();
  if (state.selected !== null) {
    for (let c = society(state.selected); c; c = c.parentId ? society(c.parentId) : null) line.add(c.id);
    const down = id => { line.add(id); for (const c of kids.get(id) || []) down(c.id); };
    down(state.selected);
  }

  const W = Math.max(600, el.clientWidth - 2), ROW = 16, TOP = 24, H = TOP + rows.length * ROW + 10;
  const x = y => 6 + (y / state.years) * (W - 12);
  const end = s => s.endedYear ?? state.years;
  const fateColour = { conquered: '#a33', united: '#b8902a', dissolved: '#777', died_out: '#777', disaster: '#777', epidemic: '#777' };
  let svg = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`;
  // Century axis
  svg += '<g class="axis">';
  for (let y = 0; y <= state.years; y += 100) {
    svg += `<line x1="${x(y)}" x2="${x(y)}" y1="16" y2="${H}" stroke="#e3dac8"/><text x="${x(y) + 2}" y="12">${y}</text>`;
  }
  svg += '</g>';
  // Where each daughter split off: a line down from the parent's row
  svg += '<g stroke="#b9ae9a" stroke-width="1">';
  for (const s of rows) {
    if (!s.parentId || !index.has(s.parentId)) continue;
    const y1 = TOP + index.get(s.parentId) * ROW + 10, y2 = TOP + index.get(s.id) * ROW + 10;
    svg += `<line x1="${x(s.foundedYear)}" x2="${x(s.foundedYear)}" y1="${y1}" y2="${y2}"${line.size && !(line.has(s.id) && line.has(s.parentId)) ? ' opacity="0.2"' : ''}/>`;
  }
  svg += '</g>';
  // Where a society's people went when it ended: a dashed link to whoever absorbed them
  svg += '<g stroke-width="1" stroke-dasharray="2 3" fill="none">';
  for (const s of rows) {
    if (!s.extinct || !index.has(s.id)) continue;
    for (const to of s.successorIds) {
      if (!index.has(to) || to === s.parentId) continue;
      const xe = x(s.endedYear), y1 = TOP + index.get(s.id) * ROW + 10, y2 = TOP + index.get(to) * ROW + 10;
      const shown = !line.size || line.has(s.id) || line.has(to);
      svg += `<path d="M${xe} ${y1} C${xe + 14} ${y1}, ${xe + 14} ${y2}, ${xe} ${y2}" stroke="${fateColour[s.fate] || '#777'}" opacity="${shown ? 0.55 : 0.08}"/>`;
    }
  }
  svg += '</g>';
  for (const [i, s] of rows.entries()) {
    const y = TOP + i * ROW, x1 = x(s.foundedYear), x2 = Math.max(x1 + 2, x(end(s)));
    const tip = `${s.name}: ${s.foundedYear}–${s.extinct ? `${s.endedYear} (${FATES[s.fate] || 'ended'})` : 'today'}`;
    const dim = line.size && !line.has(s.id) ? ' dim' : '';
    svg += `<g class="row${dim}" data-soc="${s.id}"><title>${esc(tip)}</title>` +
      `<rect x="${x1}" y="${y + 6}" width="${x2 - x1}" height="8" rx="2" fill="${socColor(s.id, 0.85)}"` +
      `${s.id === state.selected ? ' stroke="#2a251f" stroke-width="1.5"' : ''}/>` +
      (s.extinct ? `<circle cx="${x2}" cy="${y + 10}" r="3" fill="${fateColour[s.fate] || '#777'}"/>` : '') +
      `<text x="${Math.min(x1 + 3, W - 80)}" y="${y + 4}" font-size="10" fill="#2a251f">${esc(s.name)}</text></g>`;
  }
  svg += `<line x1="${x(state.t)}" x2="${x(state.t)}" y1="14" y2="${H}" stroke="#c0392b" stroke-width="1.5"/></svg>`;
  el.innerHTML = svg;
  // Bring a newly selected society's row into view
  if (state.selected !== null && state.treeShown !== state.selected && index.has(state.selected)) {
    const y = TOP + index.get(state.selected) * ROW;
    if (y < el.scrollTop || y > el.scrollTop + el.clientHeight - 40) el.scrollTop = Math.max(0, y - el.clientHeight / 3);
  }
  state.treeShown = state.selected;
}

/** When each ruler of a dynasty reigned: until the next ruler took over, or the ruler died or the house fell */
function reignsOf(d) {
  const sim = state.sim;
  return d.rulers.map((id, i) => {
    const p = personById(sim, id);
    const next = d.rulers[i + 1] ? personById(sim, d.rulers[i + 1]).roleSince : null;
    const until = next ?? Math.min(p.died ?? sim.year, d.ended ?? sim.year);
    return { p, from: p.roleSince, to: Math.max(p.roleSince, until) };
  });
}

function showDynasty(id) {
  const sim = state.sim, d = sim.dynasties[id - 1];
  if (!d) return;
  const reigns = reignsOf(d), from = d.founded, to = d.ended ?? sim.year;
  const founder = personById(sim, d.founderId);
  const events = sim.chronicle.events.filter(e => e.year >= from && e.year <= to && e.importance >= 2 &&
    (involved(e).some(pid => d.rulers.includes(pid)) || e.data?.house === d.name));
  $('#details').innerHTML = `
    <h2>${esc(d.name)}</h2>
    <p class="sub">Rulers of the ${linkSoc(d.societyId)} · ${from}–${d.ended ?? 'today'} (${to - from} years) · founded by ${linkPer(founder.id)}</p>
    <h3>Reigns</h3>
    <ul class="reigns">${reigns.map(r => `<li><span class="who">${linkPer(r.p.id)}</span>` +
      `<span class="track" title="${r.from}–${r.to}"><span class="span role" style="left:${pct(r.from, from, to)};width:${pct(r.to, r.from, r.from + (to - from))}"></span></span></li>`).join('')}</ul>
    <div class="track-ends"><span>${from}</span><span>${d.ended ?? `today (${sim.year})`}</span></div>
    <h3>The house in history</h3>${eventList(events, 40)}`;
  showTab('details');
}

/** A life on a time track: lifetime, time in office, and the events the person appears in */
function personTimeline(p, events) {
  const from = p.born, to = p.died ?? state.sim.year;
  const role = p.roleSince != null ? `<span class="span role" style="left:${pct(p.roleSince, from, to)};width:${pct(to, p.roleSince, p.roleSince + (to - from))}" title="${p.role} from ${p.roleSince}"></span>` : '';
  const dots = events.map(e => `<span class="dot" data-ev="${e.id}" style="left:${pct(e.year, from, to)}" title="${e.year}: ${esc(e.type.replace(/_/g, ' '))}"></span>`).join('');
  return `<div class="track"><span class="span" style="left:0;width:100%;opacity:.35"></span>${role}${dots}</div>` +
    `<div class="track-ends"><span>born ${from}</span><span>${p.died !== null ? `died ${p.died}` : `alive in ${state.sim.year}`}</span></div>`;
}

/** Download the chronicle exactly as shown (true history or the selected society's own), as Markdown */
function exportChronicle() {
  const sim = state.sim;
  const levels = { 3: 'major events', 2: 'major and notable events', 1: 'all events' };
  let title, lines;
  const teller = state.voice === 'selected' && state.selected !== null ? society(state.selected) : null;
  if (teller) {
    const told = chronicleOf(sim, teller, plainSoc, PLAIN, state.t, asOfView(teller)).filter(t => t.event.importance >= state.minImportance);
    title = `The chronicle of the ${teller.name}, as they tell it`;
    lines = told.map(t => `- **${t.form === 'legend' ? `c. ${t.year}` : t.year}** ${t.text}${t.form === 'legend' ? ' *(legend)*' : ''}`);
    if (told.omitted) lines.push('', `*${told.omitted} events are left out of this chronicle.*`);
  } else {
    const list = filteredEvents().filter(e => e.year <= state.t);
    title = state.onlySelected && state.selected !== null ? `The history of the ${society(state.selected).name}` : 'The history of the world';
    lines = list.map(e => `- **${e.year}** ${NARRATE[e.type] ? NARRATE[e.type](e, plainSoc, PLAIN) : e.type}` +
      (e.causes.length ? ` *(because of ${e.causes.map(c => c.key.replace(/_/g, ' ')).join(', ')})*` : ''));
  }
  const text = [`# ${title}`, '', `Civ Simul · seed ${state.seed} · years 0–${state.t} · ${levels[state.minImportance]}`, '', ...lines, ''].join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/markdown' }));
  a.download = `civ-simul-seed${state.seed}-${teller ? teller.name.toLowerCase() : 'history'}-year${state.t}.md`;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 0);
}

/** Which peoples live in a realm, largest first (its own people first) */
function peoplesText(id, now, snap) {
  const counts = new Map();
  snap.owners.forEach((o, i) => { if (o === id) counts.set(snap.cultures[i], (counts.get(snap.cultures[i]) || 0) + 1); });
  const total = [...counts.values()].reduce((a, b) => a + b, 0) || 1;
  return [...counts.entries()].sort((a, b) => (b[0] === now.culture) - (a[0] === now.culture) || b[1] - a[1])
    .map(([k, n]) => `${linkSoc(k)} ${Math.round((100 * n) / total)}%`).join(' · ');
}

/** How the lives of its great colour a society in the year shown, and the last thing they did (lives.js) */
const COURT = { admired: 'admired (happier)', scandalised: 'scandalised (unhappier)', inspired: 'inspired (more discoveries)', festive: 'festive (closer to neighbours)' };
function courtText(id, now) {
  const words = (now.court || []).map(w => COURT[w]).join(' · ') || 'quiet';
  const last = state.sim.chronicle.events.findLast(e => e.type === 'personal' && e.actors[0] === id && e.year <= state.t);
  return words + (last ? `<br><span class="note">${last.year}: ${narrate(last)}</span>` : '');
}

/** A society's fleet, compared with the strongest in the world at the time */
function fleetText(now, snap) {
  if (!now.navy) return 'none';
  const best = Math.max(...[...snap.soc.values()].map(x => x.navy || 0));
  const share = now.navy / best;
  return `${now.sailing ? 'sea-going ships' : 'coastal boats'} · ` +
    (share >= 0.999 ? 'the strongest fleet in the world' : `${Math.max(1, Math.round(share * 100))}% of the strongest fleet`);
}

function showSociety(id) {
  const s = society(id);
  if (!s) return;
  const sim = state.sim;
  const snap = snapAt(state.t);
  const now = snap.soc.get(id);
  const parent = s.parentId ? society(s.parentId) : null;
  const children = sim.societies.filter(x => x.parentId === id);
  const ended = s.extinct ? `${FATES[s.fate] || 'ended'} in ${s.endedYear}` +
    (s.successorIds.length ? ` — people joined ${s.successorIds.map(linkSoc).join(', ')}` : '') : null;

  let status;
  if (state.t < s.foundedYear) status = `<p class="sub">Not yet founded in year ${state.t} (founded ${s.foundedYear}).</p>`;
  else if (!now) status = `<p class="sub">No longer exists in year ${state.t}.</p>`;
  else {
    const ruler = now.rulerId ? personById(sim, now.rulerId) : null;
    status = `<dl>
      <dt>Population</dt><dd>${fmt(now.pop)}</dd>
      <dt>Land</dt><dd>${now.cells} cells · ${now.lifestyle}</dd>
      <dt>Happiness</dt><dd>${Math.round(now.happiness * 100)}%</dd>
      <dt>Food</dt><dd>land ${Math.round(now.pressure * 100)}% full · ${now.granaries
        ? `granaries hold ${(now.stores / Math.max(now.pop, 1)).toFixed(1)} years' food` : 'no granaries'}</dd>
      <dt>Peoples</dt><dd>${peoplesText(id, now, snap)}</dd>
      <dt>Cities</dt><dd>${citiesAt(sim, state.t).filter(c => snap.owners[c.cellId] === id)
        .map(c => `${esc(c.name)}${c.works.length ? ` <span class="note">(${esc(c.works.join(', '))})</span>` : ''}`).join(' · ') || 'none'}</dd>
      <dt>Court life</dt><dd>${courtText(id, now)}</dd>
      <dt>Fleet</dt><dd>${fleetText(now, snap)}</dd>
      <dt>Government</dt><dd>${ORDERS[now.order].label} since ${now.orderSince} · legitimacy ${Math.round(now.legitimacy * 100)}%</dd>
      <dt>Faith</dt><dd>${faithName(now.faithId)}</dd>
      <dt>Trade partners</dt><dd>${now.tradePartners}</dd>
      <dt>Allies</dt><dd>${snap.alliances.filter(x => x[0] === id || x[1] === id).map(x => linkSoc(x[0] === id ? x[1] : x[0])).join(', ') || 'none'}</dd>
      <dt>Health</dt><dd>disease load ${Math.round(now.load * 100)}% · immunity ${Math.round(now.immunity * 100)}%` +
        `${now.sick ? ` · <b>suffering ${esc(state.sim.epidemics[now.sick - 1].name)}</b>` : ''}</dd>
      ${ruler ? `<dt>${esc(rulerTitle(now.order, ruler.sex).replace(/^./, c => c.toUpperCase()))}</dt><dd>${linkPer(ruler.id)}</dd>` : ''}
    </dl>`;
  }

  const skills = Object.entries(s.knowledge).filter(([, k]) => k.acquired <= state.t)
    .map(([t, k]) => `<span class="chip" title="${esc(TECH[t].about)} (${k.source} ${k.acquired})">${esc(TECH[t].name)}</span>`).join('');
  const traits = Object.entries(s.traits).map(([k, v]) =>
    `<span>${k}</span><span class="bar"><i style="width:${Math.round(v * 100)}%"></i></span>`).join('');
  const people = sim.individuals.filter(p => p.societyId === id && p.role !== 'martyr' && (p.tally.won || p.tally.discoveries || legacyOf(sim, p.id) >= 10 ||
    ['prophet', 'trendsetter', 'rebel', 'chief', 'statesman'].includes(p.role) || (p.role === 'ruler' && (p.died ?? sim.year) - p.roleSince >= 5)))
    .sort((a, b) => a.born - b.born);
  const events = sim.chronicle.events.filter(e => e.actors.includes(id) && e.importance >= 2);

  $('#details').innerHTML = `
    <h2><span class="swatch" style="background:${socColor(id)}"></span>${esc(s.name)}</h2>
    <p class="sub">Founded ${s.foundedYear}${parent ? ` by people from ${linkSoc(parent.id)}` : ' — the first people'}${ended ? `; ${ended}` : ''}</p>
    <h3>In year ${state.t}</h3>${status}
    <h3>Skills in year ${state.t} <span class="note">hover for what they do</span></h3><div class="chips">${skills || '—'}</div>
    <h3>Character today</h3><div class="bars">${traits}</div>
    ${children.length ? `<h3>Daughter societies</h3><div class="chips">${children.map(c => `<span class="chip">${linkSoc(c.id)} ${c.foundedYear}</span>`).join('')}</div>` : ''}
    ${sim.dynasties.some(d => d.societyId === id) ? `<h3>Ruling houses</h3><ul>${sim.dynasties.filter(d => d.societyId === id).map(d =>
      `<li>${linkDyn(d.id)} — ${d.founded}–${d.ended ?? 'today'}, ${d.rulers.length} ${d.rulers.length === 1 ? 'ruler' : 'rulers'}</li>`).join('')}</ul>` : ''}
    <h3>Notable people</h3>${people.length ? `<ul>${people.slice(0, 30).map(p =>
      `<li>${linkPer(p.id)} — ${p.role === 'ruler' ? `ruler ${p.roleSince}–${p.died ?? ''}` : `${ROLE_LABELS[p.role].toLowerCase()}, ${p.born}–${p.died ?? ''}`}</li>`).join('')}</ul>` : '<p class="hint">None recorded.</p>'}
    <h3>History</h3>${eventList(events, 60)}`;
  showTab('details');
}

function showPerson(id) {
  const sim = state.sim;
  const p = personById(sim, id);
  if (!p) return;
  const dyn = p.dynastyId ? sim.dynasties[p.dynastyId - 1] : null;
  const events = sim.chronicle.events.filter(e => involved(e).includes(id));
  const deeds = deedPhrases(sim, id, linkSoc, X);
  const legacy = legacyOf(sim, id);
  const character = characterOf(sim, id);
  const traits = Object.entries(p.traits).map(([k, v]) =>
    `<span>${k}</span><span class="bar"><i style="width:${Math.round(v * 100)}%"></i></span>`).join('');
  const deaths = { natural: 'of natural causes', battle: 'in battle', martyred: 'as a martyr', deposed: 'deposed',
                   fell_with_people: 'with their people' };
  $('#details').innerHTML = `
    <h2>${esc(fullName(p))}</h2>
    <p class="sub">${ROLE_LABELS[p.role]} of ${linkSoc(p.societyId)} · born ${p.born}` +
    `${p.died !== null ? `, died ${p.died} ${deaths[p.death] || ''} (aged ${p.died - p.born})` : ' · still alive'}</p>
    ${character ? `<p class="character">${esc(character[0].toUpperCase() + character.slice(1))}.</p>` : ''}
    <dl>
      <dt>Legacy</dt><dd>${legacyWord(legacy)} <span class="note">(${legacy})</span></dd>
      ${p.role === 'ruler' ? `<dt>Reign</dt><dd>${p.roleSince}–${p.died ?? 'today'}</dd>` : ''}
      ${dyn ? `<dt>Dynasty</dt><dd>${linkDyn(dyn.id)} (${dyn.founded}–${dyn.ended ?? 'today'}, ${dyn.rulers.length} rulers)</dd>` : ''}
    </dl>
    <h3>Deeds</h3>${deeds.length ? `<ul class="deeds">${deeds.map(d => `<li>${d[0].toUpperCase() + d.slice(1)}</li>`).join('')}</ul>` : '<p class="hint">Nothing that changed history.</p>'}
    <h3>Life <span class="note">dots are events; click one</span></h3>${personTimeline(p, events)}
    <h3>Character</h3><div class="bars">${traits}</div>
    <h3>Appears in <span class="note">and how they shaped it</span></h3>${eventList(events, 60, id)}`;
  showTab('details');
}

/** Who took part in an event, and who shaped it (deeds.js) */
function peopleOf(e) {
  const ids = involved(e);
  if (!ids.length) return '';
  const rows = ids.map(id => {
    const as = (e.credits || []).filter(c => c.id === id).map(c => PART[c.as] || c.as);
    const lead = e.people[0] === id && !as.length ? 'led it' : e.people.includes(id) && !as.length ? 'took part' : as.join(', ');
    return `<li>${linkPer(id)} <span class="part">${esc(lead)}</span></li>`;
  });
  return `<h3>People</h3><ul class="people-of">${rows.join('')}</ul>`;
}

/** Each society involved tells the event its own way, or leaves it out */
function accountsHtml(e) {
  const accounts = accountsOf(state.sim, e, linkSoc, X, asOfView);
  if (!accounts.length) return '<p class="hint">No one else tells it.</p>';
  return `<ul class="accounts">${accounts.map(({ society: s, told }) =>
    `<li><span class="who">The ${linkSoc(s.id)}${told?.form === 'legend' ? ', in legend' : told ? ', in their records' : ''}</span>` +
    (told ? told.text : '<i>Not a word: they leave it out of their chronicles.</i>') + '</li>').join('')}</ul>`;
}

function showEvent(id) {
  const sim = state.sim;
  const e = sim.chronicle.get(id);
  if (!e) return;
  state.focusEvent = e;
  // Why: conditions at the time, then the chain of earlier events, walked back in time
  const conds = ev => ev.causes.filter(c => c.kind === 'condition').map(causeChip).join(' ');
  const linked = ev => ev.causes.filter(c => c.kind === 'event').map(c => sim.chronicle.get(c.eventId));
  const tree = ev => `<li><span class="yr">${ev.year}</span>${linkEv(ev, narrate(ev))} ${conds(ev)}` +
    (linked(ev).length ? `<ul class="tree">${linked(ev).map(tree).join('')}</ul>` : '') + '</li>';
  const led = sim.chronicle.events.filter(x => x.causes.some(c => c.eventId === id));
  $('#details').innerHTML = `
    <p class="sub">Year ${e.year} · ${e.type.replace(/_/g, ' ')}</p>
    <p class="narr">${narrate(e)}</p>
    <h3>Why it happened</h3>
    ${e.causes.length ? `<div class="chips">${conds(e)}</div>` +
      (linked(e).length ? `<ul class="tree">${linked(e).map(tree).join('')}</ul>` : '') : '<p class="hint">No recorded causes.</p>'}
    ${peopleOf(e)}
    <h3>How each side tells it</h3>${accountsHtml(e)}
    <h3>What it led to</h3>${eventList(led)}`;
  showTab('details');
  setYear(e.year);
}

/* ---------- interaction ---------- */

function select(id) {
  state.selected = id;
  state.filtered = null;
  $('#selected-name').textContent = id !== null ? society(id).name : 'selected society';
}

function setYear(t) {
  state.t = Math.max(0, Math.min(state.years, Math.round(t / SNAP_EVERY) * SNAP_EVERY));
  $('#year').value = state.t;
  renderAll();
}

function renderAll(scroll = true) {
  if (!state.sim) return;
  $('#year-label').textContent = `Year ${state.t}`;
  const tree = state.mode === 'lineage';
  $('.map-frame').hidden = tree;
  $('#lineage').hidden = !tree;
  if (tree) renderLineage(); else drawMap();
  renderLegend();
  renderRanking();
  renderChronicle(scroll);
  renderEras();
  if (!$('#tab-history').hidden) renderBook();
}

function stopPlaying() {
  state.playing = false;
  clearInterval(state.playTimer);
  $('#play').textContent = '▶';
}

function togglePlay() {
  if (state.playing) return stopPlaying();
  if (state.t >= state.years) setYear(0);
  state.playing = true;
  $('#play').textContent = '❚❚';
  state.playTimer = setInterval(() => {
    if (state.t >= state.years) return stopPlaying();
    setYear(state.t + SNAP_EVERY);
  }, 90);
}

/** Clicks on names, events and list rows anywhere in the page */
document.addEventListener('click', evt => {
  const a = evt.target.closest('[data-soc], [data-per], [data-ev], [data-dyn], [data-chapter]');
  if (!a || !state.sim) return;
  evt.preventDefault();
  if (a.dataset.chapter !== undefined) return goToChapter(+a.dataset.chapter);
  if (a.dataset.soc) { select(+a.dataset.soc); showSociety(+a.dataset.soc); renderAll(false); }
  else if (a.dataset.per) showPerson(+a.dataset.per);
  else if (a.dataset.dyn) showDynasty(+a.dataset.dyn);
  else if (a.dataset.ev) showEvent(+a.dataset.ev);
});

canvas.addEventListener('click', evt => {
  if (!state.sim) return;
  const c = cellAt(evt);
  const o = c ? snapAt(state.t).owners[c.id] : -1;
  select(o >= 0 ? o : null);
  state.focusEvent = null;
  if (o >= 0) showSociety(o); else showDetailsHint();
  renderAll(false);
});
canvas.addEventListener('mousemove', showTooltip);
canvas.addEventListener('mouseleave', () => ($('#tooltip').hidden = true));

$('#year').addEventListener('input', e => { stopPlaying(); setYear(+e.target.value); });
$('#play').addEventListener('click', togglePlay);
document.querySelectorAll('.modes button').forEach(b => b.addEventListener('click', () => {
  state.mode = b.dataset.mode;
  document.querySelectorAll('.modes button').forEach(x => x.classList.toggle('on', x === b));
  renderAll(false);
}));
document.querySelectorAll('.tabs button').forEach(b => b.addEventListener('click', () => showTab(b.dataset.tab)));
$('#importance').addEventListener('change', e => { state.minImportance = +e.target.value; state.filtered = null; state.limit = 250; renderChronicle(); });
$('#only-selected').addEventListener('change', e => { state.onlySelected = e.target.checked; state.filtered = null; renderChronicle(); });
$('#voice').addEventListener('change', e => { state.voice = e.target.value; renderChronicle(); });
$('#export').addEventListener('click', () => state.sim && exportChronicle());
$('#export-book').addEventListener('click', () => state.sim && exportBook());
$('#book-voice').addEventListener('change', e => { state.bookVoice = e.target.value; renderEras(); renderBook(); });
window.addEventListener('resize', () => state.mode === 'lineage' && state.sim && renderLineage());
$('#show-earlier').addEventListener('click', () => { state.limit += 500; renderChronicle(false); });
$('#random-seed').addEventListener('click', () => { $('#seed').value = 1 + Math.floor(Math.random() * 99999); });
$('#save').addEventListener('click', saveWorld);
$('#load').addEventListener('click', () => $('#load-file').click());
$('#load-file').addEventListener('change', e => { const f = e.target.files[0]; e.target.value = ''; if (f) loadWorld(f); });
$('#continue').addEventListener('click', () => continueRun(+$('#more').value));
document.addEventListener('dragover', e => e.preventDefault());
document.addEventListener('drop', e => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) loadWorld(f); });
$('#run-form').addEventListener('submit', e => { e.preventDefault(); run(+$('#seed').value || 1, +$('#years').value, +$('#continents').value, +$('#mapsize').value); });
document.addEventListener('keydown', e => {
  if (!state.sim || e.target.matches('input, select')) return;
  if (e.code === 'Space') { e.preventDefault(); togglePlay(); }
  if (e.code === 'ArrowRight') { stopPlaying(); setYear(state.t + SNAP_EVERY); }
  if (e.code === 'ArrowLeft') { stopPlaying(); setYear(state.t - SNAP_EVERY); }
});

/* ---------- start ---------- */

const params = new URLSearchParams(location.hash.slice(1));
if (params.get('seed')) $('#seed').value = params.get('seed');
if (params.get('years')) setYearsChoice(+params.get('years'));
if (params.get('continents')) $('#continents').value = params.get('continents');
if (MAP_SIZES[params.get('size')]) $('#mapsize').value = params.get('size');
run(+$('#seed').value || 42, +$('#years').value || 1000, +$('#continents').value || 2, +$('#mapsize').value || 1);
