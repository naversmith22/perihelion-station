// Perihelion Station — simulation core.
//
// Pure logic, no DOM, no canvas: the browser shell (main.js) renders this
// state and forwards orders; the Node test-suite imports the same module and
// plays whole missions headlessly. Time advances in fixed simulation seconds
// through tick(); one sol (mission day) lasts SOL_SECONDS of sim time.
//
// The mission: command the survey ship *Meridian* from Perihelion Station.
// Chart a fog-covered star map, land rovers on eight worlds, mine alloys and
// water ice, recover the three anomaly cores, grow the station, and bring
// its reactor online before Sol 30 ends. Oxygen, fuel and hull are always
// draining somewhere — exploration is how you refill them.

import { makeRng, rngInt, rngPick } from './rng.js';

export const MAP_W = 960;
export const MAP_H = 640;
export const SECTORS_X = 24;
export const SECTORS_Y = 16;
export const SOL_SECONDS = 20;
export const MISSION_SOLS = 30;
export const STORM_START = 22;
export const STORM_END = 28;

export const MODULES = {
  solar:    { name: 'Solar Array',  icon: '☀', cost: 15, sols: 1, blurb: '+8 energy per sol. Storms halve it.' },
  greenhouse:{ name: 'Greenhouse',  icon: '🌿', cost: 20, sols: 1, blurb: '+8 oxygen per sol from the algae beds.' },
  refinery: { name: 'Refinery',     icon: '⚗', cost: 25, sols: 2, blurb: '+3 fuel per sol; water ice refines into more fuel.' },
  lab:      { name: 'Research Lab', icon: '🔬', cost: 30, sols: 2, blurb: 'Unlocks research: drives, sensors, hull plating.' },
  dock:     { name: 'Docking Bay',  icon: '🛰', cost: 20, sols: 1, blurb: 'Recruit crew from passing freighters (10 data each).' },
  reactor:  { name: 'Reactor',      icon: '⚛', cost: 55, sols: 2, blurb: 'Needs 3 anomaly cores. Online = mission won.' },
};

export const RESEARCH = {
  drives:  { name: 'Efficient Drives', cost: 30, blurb: 'Travel burns 25% less fuel.' },
  sensors: { name: 'Deep Sensors',     cost: 25, blurb: 'Scans reveal a wider sector ring.' },
  plating: { name: 'Hull Plating',     cost: 25, blurb: 'Storms and flares damage the hull half as much.' },
};

const CREW_START = [
  { name: 'Mara Voss',   role: 'Captain',   trait: 'Steady hand: crew morale falls slower.' },
  { name: 'Jun Park',    role: 'Engineer',  trait: 'Modules cost 20% fewer alloys.' },
  { name: 'Aisha Rahman',role: 'Botanist',  trait: 'Greenhouse yields +2 oxygen.' },
  { name: 'Tomás Rivera',role: 'Geologist', trait: 'Alloy nodes yield +1 alloy.' },
  { name: 'Nia Okafor',  role: 'Pilot',     trait: 'Travel burns 15% less fuel.' },
];

const RECRUITS = [
  { name: 'Petra Lindqvist', role: 'Medic',     trait: 'Crew shrug off the first oxygen crisis.' },
  { name: 'Dario Fontaine',  role: 'Prospector',trait: 'Ice nodes yield +1 ice.' },
  { name: 'Sana Iqbal',      role: 'Archivist', trait: 'Ruins and signals yield +5 data.' },
];

// Eight worlds to chart. Three carry anomaly cores; the rest hold ruins,
// signals and resource fields worth the fuel. Positions are fixed so the map
// reads the same every run; surface layouts are seeded per planet.
const PLANETS = [
  { id: 'cinder', name: 'Cinder',  x: 150, y: 120, r: 17, color: '#e07a4a', kind: 'volcanic',  alloys: 5, ice: 1, data: 1, hazard: 3,
    blurb: 'A cracked furnace world. Rich alloy seams, brutal heat.' },
  { id: 'vesper', name: 'Vesper',  x: 330, y: 90,  r: 21, color: '#b48ce0', kind: 'anomaly',   alloys: 3, ice: 2, data: 3, hazard: 2, core: true,
    blurb: 'Something down there hums in a perfect fifth. The first core.' },
  { id: 'thale',  name: 'Thale',   x: 540, y: 140, r: 15, color: '#7ac7a3', kind: 'ruins',     alloys: 2, ice: 3, data: 4, hazard: 1,
    blurb: 'Terraced ruins under green mist. Someone farmed here once.' },
  { id: 'ondine', name: 'Ondine',  x: 760, y: 110, r: 23, color: '#5aa9e6', kind: 'ice',       alloys: 1, ice: 6, data: 1, hazard: 1,
    blurb: 'A frozen ocean moon. Ice as far as the rover can see.' },
  { id: 'khar',   name: 'Khar',    x: 210, y: 330, r: 19, color: '#d9b45b', kind: 'anomaly',   alloys: 4, ice: 1, data: 2, hazard: 3, core: true,
    blurb: 'A desert of glass spires. The second core sings through them.' },
  { id: 'sable',  name: 'Sable',   x: 470, y: 300, r: 14, color: '#8d99ae', kind: 'signal',    alloys: 2, ice: 2, data: 4, hazard: 2,
    blurb: 'A repeating signal, 41 seconds apart. It knows our callsign.' },
  { id: 'ilex',   name: 'Ilex',    x: 700, y: 330, r: 16, color: '#95c46a', kind: 'garden',    alloys: 2, ice: 4, data: 2, hazard: 1,
    blurb: 'Spore forests and shallow seas. Gentle, generous, alive.' },
  { id: 'morrow', name: 'Morrow',  x: 860, y: 470, r: 20, color: '#e0655f', kind: 'anomaly',   alloys: 3, ice: 2, data: 3, hazard: 4, core: true,
    blurb: 'The far red giant\'s captive. The third core, and the hardest road.' },
];

export const HOME = { id: 'home', name: 'Perihelion Station', x: 480, y: 520, r: 12 };

const SURFACE_W = 12;
const SURFACE_H = 9;

function sectorIndex(x, y) {
  const sx = Math.min(SECTORS_X - 1, Math.max(0, Math.floor(x / (MAP_W / SECTORS_X))));
  const sy = Math.min(SECTORS_Y - 1, Math.max(0, Math.floor(y / (MAP_H / SECTORS_Y))));
  return sy * SECTORS_X + sx;
}

function log(state, text, kind = 'info') {
  state.log.push({ sol: Math.floor(state.sol) + 1, text, kind });
  if (state.log.length > 120) state.log.splice(0, state.log.length - 120);
}

function makeSurface(rng, planet) {
  const tiles = [];
  for (let y = 0; y < SURFACE_H; y++) {
    for (let x = 0; x < SURFACE_W; x++) tiles.push({ x, y, type: 'plain', taken: false });
  }
  const at = (x, y) => tiles[y * SURFACE_W + x];
  at(1, SURFACE_H - 2).type = 'lander';
  const place = (type, count) => {
    let placed = 0, guard = 0;
    while (placed < count && guard++ < 300) {
      const t = tiles[rngInt(rng, 0, tiles.length - 1)];
      if (t.type !== 'plain') continue;
      if (Math.abs(t.x - 1) + Math.abs(t.y - (SURFACE_H - 2)) < 3) continue;
      t.type = type; placed++;
    }
  };
  place('alloy', planet.alloys);
  place('ice', planet.ice);
  place('data', planet.data);
  place('hazard', planet.hazard);
  if (planet.core && !planet.coreTaken) place('core', 1);
  return { planetId: planet.id, tiles, rover: { x: 1, y: SURFACE_H - 2 }, battery: 34, cargo: { alloys: 0, ice: 0, data: 0, core: false } };
}

export function createGame(seed = 20261204) {
  const rng = makeRng(seed);
  const state = {
    seed,
    rngState: null,
    sol: 0,               // fractional sols elapsed
    speed: 1,
    over: false,
    won: false,
    endReason: '',
    fuel: 80,
    oxygen: 85,
    alloys: 30,
    data: 6,
    energy: 100,
    hull: 100,
    cores: 0,
    discoveries: 0,
    crew: CREW_START.map((c) => ({ ...c, alive: true, morale: 80 })),
    recruitIndex: 0,
    modules: {},          // id -> {built:true} | {progress: solsLeft}
    research: {},
    ship: { x: HOME.x, y: HOME.y, at: 'home', target: null, tx: 0, ty: 0, trail: [] },
    planets: PLANETS.map((p) => ({ ...p, scanned: false, landed: false, coreTaken: false, depleted: false })),
    sectors: new Array(SECTORS_X * SECTORS_Y).fill(false),
    surface: null,
    log: [],
    flareSols: [rngInt(rng, 5, 9), rngInt(rng, 13, 18)],
    stormWarned: false,
    o2CrisisUsed: false,
    score: 0,
  };
  state._rng = rng;
  revealAround(state, HOME.x, HOME.y, 2);
  log(state, 'Sol 1 — Meridian undocked. Chart the dark, bring home three cores, light the reactor.', 'mission');
  log(state, 'Perihelion Station holds 5 crew. Oxygen is finite: find ice, grow food, build.', 'info');
  return state;
}

function revealAround(state, x, y, radius) {
  const cx = Math.floor(x / (MAP_W / SECTORS_X));
  const cy = Math.floor(y / (MAP_H / SECTORS_Y));
  for (let sy = cy - radius; sy <= cy + radius; sy++) {
    for (let sx = cx - radius; sx <= cx + radius; sx++) {
      if (sx < 0 || sy < 0 || sx >= SECTORS_X || sy >= SECTORS_Y) continue;
      state.sectors[sy * SECTORS_X + sx] = true;
    }
  }
}

export function planetVisible(state, planet) {
  return state.sectors[sectorIndex(planet.x, planet.y)];
}

function hasCrew(state, role) {
  return state.crew.some((c) => c.alive && c.role === role);
}

function aliveCrew(state) {
  return state.crew.filter((c) => c.alive).length;
}

function fuelCost(state, dist) {
  let cost = dist / 40;
  if (hasCrew(state, 'Pilot')) cost *= 0.85;
  if (state.research.drives) cost *= 0.75;
  return Math.max(1, Math.round(cost));
}

function moduleCost(state, id) {
  let cost = MODULES[id].cost;
  if (hasCrew(state, 'Engineer')) cost = Math.round(cost * 0.8);
  return cost;
}

// ---- orders ---------------------------------------------------------------

export function command(state, order) {
  if (state.over) return { ok: false, msg: 'The mission is over.' };
  switch (order.type) {
    case 'travel': return travel(state, order.planetId);
    case 'travelPoint': return travelPoint(state, order.x, order.y);
    case 'tow': return tow(state);
    case 'scan': return scan(state);
    case 'land': return land(state);
    case 'rover': return roverMove(state, order.dx, order.dy);
    case 'liftoff': return liftoff(state, false);
    case 'build': return build(state, order.moduleId);
    case 'research': return research(state, order.researchId);
    case 'recruit': return recruit(state);
    default: return { ok: false, msg: 'Unknown order.' };
  }
}

function setCourse(state, destId, x, y, label) {
  const dist = Math.hypot(x - state.ship.x, y - state.ship.y);
  if (dist < 4) return { ok: false, msg: 'Already there.' };
  const cost = fuelCost(state, dist);
  if (state.fuel < cost) return { ok: false, msg: `Not enough fuel: need ${cost}, have ${Math.floor(state.fuel)}.` };
  state.fuel -= cost;
  state.ship.target = destId;
  state.ship.tx = x; state.ship.ty = y;
  state.ship.at = null;
  log(state, `Meridian burns for ${label} (−${cost} fuel).`, 'travel');
  return { ok: true, msg: `Under way to ${label}.` };
}

function travel(state, planetId) {
  if (state.surface) return { ok: false, msg: 'The rover is still on the surface.' };
  if (state.ship.target) return { ok: false, msg: 'Already under way.' };
  const dest = planetId === 'home' ? HOME : state.planets.find((p) => p.id === planetId);
  if (!dest) return { ok: false, msg: 'No such destination.' };
  if (state.ship.at === planetId) return { ok: false, msg: 'Already there.' };
  if (planetId !== 'home' && !planetVisible(state, dest)) return { ok: false, msg: 'That sector is still dark. Fly closer and scan.' };
  return setCourse(state, planetId, dest.x, dest.y, dest.name);
}

// Open-space course: the heart of exploration. Fly into the dark; the ship
// charts sectors as it goes, and a scan from deep space reveals more.
function travelPoint(state, x, y) {
  if (state.surface) return { ok: false, msg: 'The rover is still on the surface.' };
  if (state.ship.target) return { ok: false, msg: 'Already under way.' };
  const cx = Math.min(MAP_W - 10, Math.max(10, x));
  const cy = Math.min(MAP_H - 10, Math.max(10, y));
  return setCourse(state, 'deep', cx, cy, 'uncharted space');
}

// Distress tow: the station's tug hauls a stranded ship home. Expensive in
// hull, free in fuel — a bad day, never a dead end.
function tow(state) {
  if (state.surface) return { ok: false, msg: 'The rover is still on the surface.' };
  if (state.ship.target) return { ok: false, msg: 'Already under way.' };
  if (state.ship.at === 'home') return { ok: false, msg: 'Already home.' };
  const dist = Math.hypot(HOME.x - state.ship.x, HOME.y - state.ship.y);
  if (state.fuel >= fuelCost(state, dist)) return { ok: false, msg: 'You have fuel to fly home yourself.' };
  state.hull = Math.max(0, state.hull - 8);
  state.fuel = 0;
  state.ship.target = 'home';
  state.ship.tx = HOME.x; state.ship.ty = HOME.y;
  state.ship.at = null;
  log(state, 'Distress tow: the station tug drags Meridian home (−8 hull).', 'danger');
  return { ok: true, msg: 'Tow engaged. Hold on.' };
}

function scan(state) {
  if (state.surface) return { ok: false, msg: 'Scans run from orbit, not the surface.' };
  if (state.energy < 8) return { ok: false, msg: 'Not enough energy to scan (needs 8).' };
  state.energy -= 8;
  const before = state.sectors.filter(Boolean).length;
  revealAround(state, state.ship.x, state.ship.y, state.research.sensors ? 4 : 3);
  const revealed = state.sectors.filter(Boolean).length - before;
  let found = 0;
  for (const p of state.planets) {
    if (!p.scanned && planetVisible(state, p)) {
      p.scanned = true; found++; state.discoveries++;
      state.data += 2;
      log(state, `Charted ${p.name} — ${p.blurb} (+2 data)`, 'discovery');
    }
  }
  if (found === 0 && revealed > 0) log(state, 'Scan complete. Nothing new in range.', 'info');
  return { ok: true, msg: found ? `Charted ${found} new world${found > 1 ? 's' : ''}.` : revealed > 0 ? 'Scan complete.' : 'This region is already charted.' };
}

function land(state) {
  if (state.surface) return { ok: false, msg: 'Already on the surface.' };
  const p = state.planets.find((pl) => pl.id === state.ship.at);
  if (!p) return { ok: false, msg: 'Orbit a planet before landing.' };
  if (state.energy < 8) return { ok: false, msg: 'Not enough energy to land (needs 8).' };
  state.energy -= 8;
  // Surfaces persist: mined nodes stay mined, so a world is a finite prize.
  if (!p._surface) p._surface = makeSurface(state._rng, p);
  p._surface.rover = { x: 1, y: 7 };
  p._surface.battery = 34;
  p._surface.cargo = { alloys: 0, ice: 0, data: 0, core: false };
  state.surface = p._surface;
  if (!p.landed) {
    p.landed = true; state.discoveries++;
    log(state, `Rover down on ${p.name}. ${p.blurb}`, 'discovery');
  } else {
    log(state, `Rover down on ${p.name} again.`, 'travel');
  }
  return { ok: true, msg: `Landed on ${p.name}.` };
}

function roverMove(state, dx, dy) {
  const s = state.surface;
  if (!s) return { ok: false, msg: 'No rover deployed.' };
  const nx = s.rover.x + dx, ny = s.rover.y + dy;
  if (nx < 0 || ny < 0 || nx >= SURFACE_W || ny >= SURFACE_H) return { ok: false, msg: 'Edge of the survey grid.' };
  if (s.battery <= 0) return liftoff(state, true);
  s.rover.x = nx; s.rover.y = ny; s.battery--;
  const tile = s.tiles[ny * SURFACE_W + nx];
  const planet = state.planets.find((p) => p.id === s.planetId);
  if (!tile.taken) {
    if (tile.type === 'alloy') {
      tile.taken = true;
      const n = 7 + (hasCrew(state, 'Geologist') ? 1 : 0);
      s.cargo.alloys += n;
      log(state, `Rover cut ${n} alloys from a seam on ${planet.name}.`, 'resource');
    } else if (tile.type === 'ice') {
      tile.taken = true;
      const n = 3 + (hasCrew(state, 'Prospector') ? 1 : 0);
      s.cargo.ice += n;
      log(state, `Rover mined ${n} water ice on ${planet.name}.`, 'resource');
    } else if (tile.type === 'data') {
      tile.taken = true;
      const n = 6 + (hasCrew(state, 'Archivist') ? 5 : 0);
      s.cargo.data += n;
      log(state, `Recovered a data cache on ${planet.name} (+${n} data).`, 'discovery');
    } else if (tile.type === 'core') {
      tile.taken = true;
      s.cargo.core = true;
      state.discoveries++;
      log(state, `ANOMALY CORE recovered on ${planet.name}! Return it to the station.`, 'core');
    } else if (tile.type === 'hazard') {
      tile.taken = true;
      s.battery = Math.max(0, s.battery - 3);
      log(state, `Radiation pocket on ${planet.name} — rover battery drained (−3).`, 'danger');
    }
  }
  if (tile.type === 'lander' && (s.cargo.alloys || s.cargo.ice || s.cargo.data || s.cargo.core)) {
    return liftoff(state, false);
  }
  if (s.battery <= 0) return liftoff(state, true);
  return { ok: true, msg: `Rover at ${nx},${ny} · battery ${s.battery}.` };
}

function liftoff(state, emergency) {
  const s = state.surface;
  if (!s) return { ok: false, msg: 'No rover deployed.' };
  const planet = state.planets.find((p) => p.id === s.planetId);
  state.alloys += s.cargo.alloys;
  state.data += s.cargo.data;
  const fuelGain = s.cargo.ice * (state.modules.refinery?.built ? 3 : 2);
  state.fuel += fuelGain;
  if (s.cargo.core) {
    state.cores++;
    planet.coreTaken = true;
    log(state, `Core secured aboard Meridian (${state.cores}/3).`, 'core');
  }
  const parts = [];
  if (s.cargo.alloys) parts.push(`+${s.cargo.alloys} alloys`);
  if (s.cargo.ice) parts.push(`+${fuelGain} fuel from ice`);
  if (s.cargo.data) parts.push(`+${s.cargo.data} data`);
  if (emergency) {
    state.hull = Math.max(0, state.hull - 4);
    log(state, `Emergency recall from ${planet.name} — rover hauled up on a frayed cable (−4 hull). ${parts.join(', ') || 'Empty hold.'}`, 'danger');
  } else {
    log(state, `Liftoff from ${planet.name}. ${parts.join(', ') || 'Nothing gathered.'}`, 'travel');
  }
  state.surface = null;
  return { ok: true, msg: `Back in orbit over ${planet.name}.` };
}

function build(state, moduleId) {
  const def = MODULES[moduleId];
  if (!def) return { ok: false, msg: 'No such module.' };
  if (state.ship.at !== 'home') return { ok: false, msg: 'Modules are built at Perihelion Station.' };
  if (state.modules[moduleId]) return { ok: false, msg: `${def.name} is already built or under way.` };
  if (moduleId === 'reactor' && state.cores < 3) return { ok: false, msg: `The reactor needs 3 anomaly cores (have ${state.cores}).` };
  const cost = moduleCost(state, moduleId);
  if (state.alloys < cost) return { ok: false, msg: `Not enough alloys: need ${cost}, have ${Math.floor(state.alloys)}.` };
  state.alloys -= cost;
  state.modules[moduleId] = { progress: def.sols };
  log(state, `Construction started: ${def.name} (−${cost} alloys, ${def.sols} sol${def.sols > 1 ? 's' : ''}).`, 'build');
  return { ok: true, msg: `Building ${def.name}.` };
}

function research(state, researchId) {
  const def = RESEARCH[researchId];
  if (!def) return { ok: false, msg: 'No such research.' };
  if (!state.modules.lab?.built) return { ok: false, msg: 'Research needs a Research Lab.' };
  if (state.research[researchId]) return { ok: false, msg: `${def.name} is already researched.` };
  if (state.data < def.cost) return { ok: false, msg: `Not enough data: need ${def.cost}, have ${Math.floor(state.data)}.` };
  state.data -= def.cost;
  state.research[researchId] = true;
  log(state, `Research complete: ${def.name}. ${def.blurb}`, 'build');
  return { ok: true, msg: `${def.name} online.` };
}

function recruit(state) {
  if (!state.modules.dock?.built) return { ok: false, msg: 'Recruiting needs a Docking Bay.' };
  if (state.ship.at !== 'home') return { ok: false, msg: 'Freighters dock at Perihelion Station.' };
  if (state.recruitIndex >= RECRUITS.length) return { ok: false, msg: 'No more volunteers in range.' };
  if (state.data < 10) return { ok: false, msg: 'A berth contract costs 10 data.' };
  state.data -= 10;
  const r = RECRUITS[state.recruitIndex++];
  state.crew.push({ ...r, alive: true, morale: 75 });
  log(state, `${r.name} (${r.role}) signed on. ${r.trait}`, 'crew');
  return { ok: true, msg: `${r.name} joined the crew.` };
}

// ---- time -----------------------------------------------------------------

function onSol(state) {
  const sol = Math.floor(state.sol) + 1;
  const storm = sol >= STORM_START && sol <= STORM_END;
  // life support
  let o2 = -aliveCrew(state);
  if (state.modules.greenhouse?.built) o2 += 8 + (hasCrew(state, 'Botanist') ? 2 : 0);
  state.oxygen += o2;
  // energy
  let energy = 8 + (state.modules.solar?.built ? 8 : 0);
  if (storm) energy = Math.floor(energy / 2);
  state.energy = Math.min(100, state.energy + energy);
  // the station cracks a trickle of fuel from sunlight and regolith, so a
  // ship that limps home empty is never stranded for good
  state.fuel = Math.min(120, state.fuel + 2 + (state.modules.refinery?.built ? 3 : 0));
  // construction
  for (const [id, m] of Object.entries(state.modules)) {
    if (m.progress > 0) {
      m.progress--;
      if (m.progress === 0) {
        m.built = true;
        log(state, `${MODULES[id].name} is online.`, 'build');
        if (id === 'reactor') {
          state.won = true; state.over = true;
          state.endReason = `The reactor lit on Sol ${sol}. Perihelion Station will outlive the dark.`;
          log(state, 'REACTOR ONLINE. The station hums with its own dawn.', 'win');
        }
      }
    }
  }
  if (state.over) return;
  // events
  if (sol === STORM_START - 1) log(state, 'Forecast: a system-wide dust storm, Sols 22–28. Solar output will halve.', 'danger');
  if (storm && sol === STORM_START) log(state, 'The dust storm is here. Panels choke, radios hiss.', 'danger');
  if (storm) {
    const dmg = state.research.plating ? 1 : 2;
    state.hull -= dmg;
    for (const c of state.crew) if (c.alive) c.morale -= hasCrew(state, 'Captain') ? 2 : 4;
  }
  if (state.flareSols.includes(sol)) {
    state.energy = Math.max(0, state.energy - 30);
    state.hull -= state.research.plating ? 3 : 6;
    log(state, 'Solar flare! Batteries drained, hull scorched.', 'danger');
  }
  // oxygen crisis
  if (state.oxygen <= 0) {
    state.oxygen = 0;
    if (hasCrew(state, 'Medic') && !state.o2CrisisUsed) {
      state.o2CrisisUsed = true;
      state.oxygen = 6;
      log(state, 'Oxygen hit zero — Petra\'s emergency scrubbers bought one more sol.', 'danger');
    } else {
      const victim = [...state.crew].reverse().find((c) => c.alive);
      if (victim) {
        victim.alive = false;
        state.oxygen = 8;
        log(state, `Oxygen ran out. ${victim.name} (${victim.role}) did not survive the sol.`, 'death');
      }
    }
  }
  state.oxygen = Math.min(120, state.oxygen);
  for (const c of state.crew) if (c.alive) c.morale = Math.max(0, Math.min(100, c.morale + (state.cores ? 1 : 0)));
  // endings
  if (state.hull <= 0) {
    state.over = true;
    state.endReason = 'The hull gave way. Meridian became another signal that repeats every 41 seconds.';
  } else if (aliveCrew(state) < 3) {
    state.over = true;
    state.endReason = 'Too few hands remain to fly her home.';
  } else if (sol >= MISSION_SOLS) {
    state.over = true;
    state.endReason = 'Sol 30 ended with the reactor still dark. The charter expired; the station was mothballed.';
  }
  if (state.over) log(state, state.endReason, state.won ? 'win' : 'death');
}

export function tick(state, dt) {
  if (state.over) return state;
  const prevSol = Math.floor(state.sol);
  state.sol += dt / SOL_SECONDS;
  // ship travel: 90 px per sim-second
  const ship = state.ship;
  if (ship.target) {
    const dx = ship.tx - ship.x, dy = ship.ty - ship.y;
    const dist = Math.hypot(dx, dy);
    const step = 120 * dt;
    if (dist <= step) {
      ship.x = ship.tx; ship.y = ship.ty;
      ship.at = ship.target; ship.target = null;
      revealAround(state, ship.x, ship.y, 2);
      if (ship.at === 'deep') {
        log(state, 'Holding in uncharted space. Scan to chart the dark around you.', 'travel');
      } else {
        const dest = ship.at === 'home' ? HOME : state.planets.find((p) => p.id === ship.at);
        log(state, `Arrived at ${dest.name}.`, 'travel');
      }
    } else {
      ship.x += (dx / dist) * step;
      ship.y += (dy / dist) * step;
      revealAround(state, ship.x, ship.y, 2);
    }
    ship.trail.push({ x: ship.x, y: ship.y });
    if (ship.trail.length > 40) ship.trail.shift();
  }
  if (Math.floor(state.sol) > prevSol) onSol(state);
  state.score = state.discoveries * 100 + state.cores * 500 + aliveCrew(state) * 50
    + Object.values(state.modules).filter((m) => m.built).length * 150
    + (state.won ? 2000 : 0) - Math.floor(state.sol) * 10;
  return state;
}

export function solNumber(state) {
  return Math.min(MISSION_SOLS, Math.floor(state.sol) + 1);
}

export function isStorm(state) {
  const s = solNumber(state);
  return s >= STORM_START && s <= STORM_END;
}
