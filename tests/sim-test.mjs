// Headless playthrough tests for the Perihelion Station simulation.
// Run: node tests/sim-test.mjs
// A greedy autopilot plays full missions through the same command() API the
// browser UI uses. The mission must be winnable by sensible play, losable by
// neglect, and deterministic for a fixed seed.

import { createGame, command, tick, planetVisible, HOME } from '../game/src/sim.js';

let failures = 0;
function check(name, cond, extra = '') {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? ' — ' + extra : ''}`);
  if (!cond) failures++;
}

function bfsPath(surface, tx, ty) {
  const W = 12, H = 9;
  const key = (x, y) => y * W + x;
  const prev = new Map();
  const queue = [[surface.rover.x, surface.rover.y]];
  prev.set(key(surface.rover.x, surface.rover.y), null);
  while (queue.length) {
    const [x, y] = queue.shift();
    if (x === tx && y === ty) break;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      if (prev.has(key(nx, ny))) continue;
      prev.set(key(nx, ny), [x, y]);
      queue.push([nx, ny]);
    }
  }
  if (!prev.has(key(tx, ty))) return null;
  const path = [];
  let cur = [tx, ty];
  while (cur) { path.unshift(cur); cur = prev.get(key(cur[0], cur[1])); }
  return path.slice(1);
}

function autopilot(seed) {
  const s = createGame(seed);
  const DT = 0.1;
  let guard = 0;
  const buildOrder = ['greenhouse', 'solar', 'refinery', 'lab', 'reactor', 'dock'];
  const darkSectorCenter = () => {
    let best = null, bestD = Infinity;
    for (let sy = 0; sy < 16; sy++) for (let sx = 0; sx < 24; sx++) {
      if (s.sectors[sy * 24 + sx]) continue;
      const x = sx * 40 + 20, y = sy * 40 + 20;
      const d = Math.hypot(x - s.ship.x, y - s.ship.y);
      if (d < bestD) { bestD = d; best = { x, y }; }
    }
    return best;
  };
  const remaining = (p) => {
    if (!p._surface) return { alloys: p.alloys, total: p.alloys + p.ice + p.data + (p.core && !p.coreTaken ? 1 : 0) };
    const t = p._surface.tiles.filter((x) => !x.taken);
    return {
      alloys: t.filter((x) => x.type === 'alloy').length,
      total: t.filter((x) => ['alloy', 'ice', 'data', 'core'].includes(x.type)).length,
    };
  };
  const headToTodo = () => {
    const todo = s.planets.filter((p) => planetVisible(s, p) && remaining(p).total > 0);
    if (!todo.length) return false;
    const score = (p) => (p.core && !p.coreTaken ? 100 : 0) + remaining(p).alloys * 12
      - Math.hypot(p.x - s.ship.x, p.y - s.ship.y) / 40;
    todo.sort((a, b) => score(b) - score(a));
    return command(s, { type: 'travel', planetId: todo[0].id }).ok;
  };
  const goHome = () => command(s, { type: 'travel', planetId: 'home' }).ok || command(s, { type: 'tow' }).ok;
  while (!s.over && guard++ < 20000) {
    tick(s, DT);
    if (s.over) break;
    if (s.surface) {
      const surf = s.surface;
      // head for the best remaining tile: core first, then nearest resource
      const targets = surf.tiles.filter((t) => !t.taken && ['core', 'alloy', 'ice', 'data'].includes(t.type));
      targets.sort((a, b) => {
        const rank = (t) => (t.type === 'core' ? 0 : 1);
        const da = Math.abs(a.x - surf.rover.x) + Math.abs(a.y - surf.rover.y);
        const db = Math.abs(b.x - surf.rover.x) + Math.abs(b.y - surf.rover.y);
        return rank(a) - rank(b) || da - db;
      });
      let moved = false;
      for (const t of targets) {
        const path = bfsPath(surf, t.x, t.y);
        if (!path || !path.length) continue;
        const home = bfsPath(surf, 1, 7);
        const reserve = home ? home.length : 0;
        if (path.length + reserve > surf.battery && t.type !== 'core') continue;
        const [nx, ny] = path[0];
        command(s, { type: 'rover', dx: nx - surf.rover.x, dy: ny - surf.rover.y });
        moved = true;
        break;
      }
      if (!moved) {
        const home = bfsPath(surf, 1, 7);
        if (home && home.length) {
          const [nx, ny] = home[0];
          command(s, { type: 'rover', dx: nx - surf.rover.x, dy: ny - surf.rover.y });
        } else command(s, { type: 'liftoff' });
      }
      continue;
    }
    if (s.ship.target) continue;
    // in orbit: decide
    if (s.ship.at === 'home') {
      let acted = false;
      for (const id of ['greenhouse', 'solar', 'refinery', 'lab']) {
        if (!s.modules[id] && command(s, { type: 'build', moduleId: id }).ok) { acted = true; break; }
      }
      if (acted) continue;
      if (s.cores >= 3 && !s.modules.reactor && command(s, { type: 'build', moduleId: 'reactor' }).ok) continue;
      if (s.modules.lab?.built && !s.research.drives && s.data >= 30 && command(s, { type: 'research', researchId: 'drives' }).ok) continue;
      if ((s.modules.reactor?.built || s.alloys > 110) && !s.modules.dock && command(s, { type: 'build', moduleId: 'dock' }).ok) continue;
      if (s.modules.reactor?.built && s.modules.dock?.built && s.data >= 20 && command(s, { type: 'recruit' }).ok) continue;
      if (headToTodo()) continue;
      if (command(s, { type: 'scan' }).ok && headToTodo()) continue;
      const dark = darkSectorCenter();
      if (dark && command(s, { type: 'travelPoint', x: dark.x, y: dark.y }).ok) continue;
      tick(s, 2); // wait for energy
      continue;
    }
    // orbiting a planet or holding in deep space
    if (s.fuel < 16 && goHome()) continue;
    const p = s.planets.find((pl) => pl.id === s.ship.at);
    if (p && remaining(p).total > 0) {
      if (command(s, { type: 'land' }).ok) continue;
      tick(s, 1); // wait for landing energy
      continue;
    }
    if (headToTodo()) continue;
    if (command(s, { type: 'scan' }).ok && headToTodo()) continue;
    const dark = darkSectorCenter();
    const rich = s.alloys >= 45 || s.cores > 0;
    if (!rich && dark && command(s, { type: 'travelPoint', x: dark.x, y: dark.y }).ok) continue;
    if (!goHome()) tick(s, 2);
  }
  return s;
}

const won = autopilot(20261204);
check('autopilot wins the mission', won.won, `sol ${Math.floor(won.sol) + 1}, cores ${won.cores}, crew ${won.crew.filter((c) => c.alive).length}, score ${won.score}`);
check('win happens before Sol 30 ends', won.won && won.sol < 30, `ended at sol ${won.sol.toFixed(1)}`);
check('all three cores recovered', won.cores === 3);
check('resources never negative at end', won.fuel >= 0 && won.oxygen >= 0 && won.alloys >= 0 && won.data >= 0);

const idle = createGame(20261204);
for (let i = 0; i < 20000 && !idle.over; i++) tick(idle, 0.1);
check('doing nothing loses', idle.over && !idle.won, idle.endReason);

const a = autopilot(20261204);
const b = autopilot(20261204);
check('deterministic for a fixed seed', a.score === b.score && a.won === b.won && a.log.length === b.log.length,
  `score ${a.score} vs ${b.score}`);

const other = autopilot(777);
check('autopilot also wins another seed', other.won, `sol ${Math.floor(other.sol) + 1}, score ${other.score}`);

console.log(failures ? `\n${failures} FAILURE(S)` : '\nALL TESTS PASSED');
process.exit(failures ? 1 : 0);
