// Perihelion Station — browser shell: game loop, input, demo staging.
// The simulation lives in sim.js; this file only renders it and turns
// clicks and keys into orders.

import { createGame, command, tick, planetVisible, HOME, MAP_W, MAP_H } from './sim.js';
import { drawStarMap, drawSurface } from './render.js';
import { grabEls, updateUI } from './ui.js';
import { sfx, setMuted, isMuted } from './audio.js';

const canvas = document.getElementById('map');
const g = canvas.getContext('2d');
const els = grabEls();
const params = new URLSearchParams(location.search);
const demo = params.get('demo');

let state = createGame(20261204);
let selected = null;
let started = false;
let lastLogLen = 0;

function order(o) {
  const r = command(state, o);
  if (r.ok) {
    if (o.type === 'scan') sfx.scan();
    else if (o.type === 'build' || o.type === 'research') sfx.build();
    else if (o.type === 'rover') sfx.collect();
    else sfx.click();
  }
  return r;
}

function watchLog() {
  if (state.log.length === lastLogLen) return;
  const fresh = state.log.slice(lastLogLen);
  lastLogLen = state.log.length;
  for (const l of fresh) {
    if (l.kind === 'core') sfx.core();
    else if (l.kind === 'danger' || l.kind === 'death') sfx.alarm();
    else if (l.kind === 'win') sfx.win();
  }
  if (state.over && !state.won) sfx.lose();
}

// ---- input ----------------------------------------------------------------

function canvasPos(ev) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: (ev.clientX - rect.left) * (MAP_W / rect.width),
    y: (ev.clientY - rect.top) * (MAP_H / rect.height),
  };
}

function roverStepToward(tx, ty) {
  const s = state.surface;
  if (!s) return;
  const W = 12, H = 9;
  const key = (x, y) => y * W + x;
  const prev = new Map([[key(s.rover.x, s.rover.y), null]]);
  const queue = [[s.rover.x, s.rover.y]];
  while (queue.length) {
    const [x, y] = queue.shift();
    if (x === tx && y === ty) break;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H || prev.has(key(nx, ny))) continue;
      prev.set(key(nx, ny), [x, y]);
      queue.push([nx, ny]);
    }
  }
  if (!prev.has(key(tx, ty))) return;
  const path = [];
  let cur = [tx, ty];
  while (cur) { path.unshift(cur); cur = prev.get(key(cur[0], cur[1])); }
  if (path.length > 1) {
    const [nx, ny] = path[1];
    order({ type: 'rover', dx: nx - s.rover.x, dy: ny - s.rover.y });
  }
}

canvas.addEventListener('click', (ev) => {
  if (!started || state.over) return;
  const { x, y } = canvasPos(ev);
  if (state.surface) {
    roverStepToward(Math.floor(x / (MAP_W / 12)), Math.floor(y / (MAP_H / 9)));
    return;
  }
  const planet = state.planets.find((p) => planetVisible(state, p) && Math.hypot(p.x - x, p.y - y) < p.r + 10);
  if (planet) {
    selected = planet;
    if (state.ship.at === planet.id) order({ type: 'land' });
    else order({ type: 'travel', planetId: planet.id });
    return;
  }
  if (Math.hypot(HOME.x - x, HOME.y - y) < 34) {
    selected = null;
    order({ type: 'travel', planetId: 'home' });
    return;
  }
  selected = null;
  order({ type: 'travelPoint', x, y });
});

document.addEventListener('keydown', (ev) => {
  if (!started) return;
  const k = ev.key.toLowerCase();
  if (state.surface) {
    const moves = { w: [0, -1], s: [0, 1], a: [-1, 0], d: [1, 0], arrowup: [0, -1], arrowdown: [0, 1], arrowleft: [-1, 0], arrowright: [1, 0] };
    if (moves[k]) { order({ type: 'rover', dx: moves[k][0], dy: moves[k][1] }); ev.preventDefault(); }
    if (k === 'l' || k === 'enter') order({ type: 'liftoff' });
  } else {
    if (k === ' ') { order({ type: 'scan' }); ev.preventDefault(); }
    if (k === 'l') order({ type: 'land' });
    if (k === 'h') order({ type: 'travel', planetId: 'home' });
  }
  if (k === '1') setSpeed(0);
  if (k === '2') setSpeed(1);
  if (k === '3') setSpeed(3);
});

function setSpeed(v) {
  state.speed = v;
  els.speedBtns.forEach((b) => b.classList.toggle('on', Number(b.dataset.speed) === v));
}
els.speedBtns.forEach((b) => b.addEventListener('click', () => setSpeed(Number(b.dataset.speed))));
els.soundBtn.addEventListener('click', () => {
  setMuted(!isMuted());
  els.soundBtn.textContent = isMuted() ? '🔇' : '🔊';
});

document.addEventListener('click', (ev) => {
  const act = ev.target.dataset?.act;
  const build = ev.target.dataset?.build;
  const research = ev.target.dataset?.research;
  if (act === 'scan') order({ type: 'scan' });
  else if (act === 'land') order({ type: 'land' });
  else if (act === 'liftoff') order({ type: 'liftoff' });
  else if (act === 'home') order({ type: 'travel', planetId: 'home' });
  else if (act === 'tow') order({ type: 'tow' });
  else if (act === 'recruit') order({ type: 'recruit' });
  else if (act === 'restart') location.reload();
  else if (build) order({ type: 'build', moduleId: build });
  else if (research) order({ type: 'research', researchId: research });
});

document.getElementById('startbtn').addEventListener('click', () => {
  started = true;
  document.getElementById('title').classList.add('hidden');
  sfx.scan();
});

// ---- demo staging (screenshots + headless tests) --------------------------
// A compact autopilot plays the real game through command(); demo modes stop
// it at staged moments so screenshots show genuine mid-game states.

function demoStep() {
  const s = state;
  if (s.over || s.ship.target) return;
  const remaining = (p) => {
    if (!p._surface) return p.alloys + p.ice + p.data + (p.core && !p.coreTaken ? 1 : 0);
    return p._surface.tiles.filter((t) => !t.taken && ['alloy', 'ice', 'data', 'core'].includes(t.type)).length;
  };
  if (s.surface) {
    const surf = s.surface;
    const targets = surf.tiles.filter((t) => !t.taken && ['core', 'alloy', 'ice', 'data'].includes(t.type));
    targets.sort((a, b) => (a.type === 'core' ? -1 : 0) - (b.type === 'core' ? -1 : 0)
      || (Math.abs(a.x - surf.rover.x) + Math.abs(a.y - surf.rover.y)) - (Math.abs(b.x - surf.rover.x) + Math.abs(b.y - surf.rover.y)));
    if (targets.length && surf.battery > 14) roverStepToward(targets[0].x, targets[0].y);
    else roverStepToward(1, 7);
    return;
  }
  if (s.ship.at === 'home') {
    for (const id of ['greenhouse', 'solar', 'refinery', 'lab']) {
      if (!s.modules[id] && order({ type: 'build', moduleId: id }).ok) return;
    }
    if (demo !== 'storm' && s.cores >= 3 && !s.modules.reactor && order({ type: 'build', moduleId: 'reactor' }).ok) return;
    if (demo === 'station' && s.sol > 5) return; // hold at the station for the shot
  }
  if (s.fuel < 16 && s.ship.at !== 'home') {
    if (order({ type: 'travel', planetId: 'home' }).ok || order({ type: 'tow' }).ok) return;
  }
  const p = s.planets.find((pl) => pl.id === s.ship.at);
  if (p && remaining(p) > 0 && s.fuel >= 14 && order({ type: 'land' }).ok) return;
  if (s.fuel < 20 && s.ship.at !== 'home') {
    if (order({ type: 'travel', planetId: 'home' }).ok || order({ type: 'tow' }).ok) return;
  }
  const todo = s.planets.filter((pl) => planetVisible(s, pl) && remaining(pl) > 0);
  if (todo.length && s.fuel >= 30) {
    todo.sort((a, b) => ((b.core && !b.coreTaken) - (a.core && !a.coreTaken))
      || Math.hypot(a.x - s.ship.x, a.y - s.ship.y) - Math.hypot(b.x - s.ship.x, b.y - s.ship.y));
    if (order({ type: 'travel', planetId: todo[0].id }).ok) return;
  }
  if (demo === 'station' && s.sol > 5) { order({ type: 'travel', planetId: 'home' }); return; }
  if (s.alloys >= 45 || s.cores > 0) { if (order({ type: 'travel', planetId: 'home' }).ok) return; }
  if (order({ type: 'scan' }).ok) return;
  let best = null, bd = Infinity;
  for (let sy = 0; sy < 16; sy++) for (let sx = 0; sx < 24; sx++) {
    if (s.sectors[sy * 24 + sx]) continue;
    const x = sx * 40 + 20, y = sy * 40 + 20;
    const d = Math.hypot(x - s.ship.x, y - s.ship.y);
    if (d < bd) { bd = d; best = { x, y }; }
  }
  if (best) order({ type: 'travelPoint', x: best.x, y: best.y });
}

function runDemo(mode) {
  started = true;
  document.getElementById('title').classList.add('hidden');
  const stopAt = {
    cover: () => state.sol > 3.1 && !state.surface && state.discoveries >= 4,
    surface: () => state.surface && state.surface.cargo.alloys + state.surface.cargo.ice >= 6,
    station: () => state.ship.at === 'home' && state.modules.greenhouse?.built && state.modules.solar?.built && state.sol > 5.5,
    storm: () => state.sol > 22.4,
  }[mode] || (() => state.sol > 3);
  let guard = 0;
  while (!stopAt() && !state.over && guard++ < 6000) {
    tick(state, 0.1);
    demoStep();
  }
  if (mode === 'cover' && !state.surface && !state.ship.target && !state.over) {
    // freeze mid-flight: send Meridian toward the farthest charted world
    const far = [...state.planets].filter((p) => planetVisible(state, p))
      .sort((a, b) => Math.hypot(b.x - state.ship.x, b.y - state.ship.y) - Math.hypot(a.x - state.ship.x, a.y - state.ship.y))[0];
    if (far && order({ type: 'travel', planetId: far.id }).ok) tick(state, 0.7);
  }
  setSpeed(0);
  lastLogLen = state.log.length;
}

// ---- main loop --------------------------------------------------------------

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (started && !demo) tick(state, dt * state.speed);
  watchLog();
  const t = now / 1000;
  if (state.surface) drawSurface(g, state, t);
  else drawStarMap(g, state, t);
  updateUI(state, els, selected);
  requestAnimationFrame(frame);
}

if (demo) runDemo(demo);
window.PERI = { get state() { return state; }, command: (o) => order(o), tick: (dt) => tick(state, dt), start: () => { started = true; } };
requestAnimationFrame(frame);
