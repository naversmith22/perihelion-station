// Perihelion Station — canvas rendering.
// Two views share one canvas: the star map (ship, planets, fog, station) and
// a planet surface (rover grid). Everything is drawn with vector shapes and
// gradients — no image assets, so the game plays offline from its own files.

import { MAP_W, MAP_H, SECTORS_X, SECTORS_Y, HOME, planetVisible, isStorm } from './sim.js';
import { makeRng } from './rng.js';

const SURFACE_W = 12, SURFACE_H = 9;

function buildBackdrop() {
  const c = document.createElement('canvas');
  c.width = MAP_W; c.height = MAP_H;
  const g = c.getContext('2d');
  const grad = g.createLinearGradient(0, 0, MAP_W, MAP_H);
  grad.addColorStop(0, '#070b1d');
  grad.addColorStop(0.55, '#0b1030');
  grad.addColorStop(1, '#120a24');
  g.fillStyle = grad;
  g.fillRect(0, 0, MAP_W, MAP_H);
  const rng = makeRng(4242);
  const nebulas = [
    ['rgba(64,90,180,0.16)', 220, 160, 260], ['rgba(140,70,180,0.12)', 720, 420, 300],
    ['rgba(40,160,170,0.10)', 560, 120, 200], ['rgba(220,120,70,0.08)', 120, 520, 220],
  ];
  for (const [color, x, y, r] of nebulas) {
    const rg = g.createRadialGradient(x, y, 0, x, y, r);
    rg.addColorStop(0, color); rg.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = rg;
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  }
  for (let i = 0; i < 420; i++) {
    const x = rng() * MAP_W, y = rng() * MAP_H, r = rng() * 1.4 + 0.3;
    g.fillStyle = `rgba(255,255,255,${0.25 + rng() * 0.65})`;
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  }
  return c;
}

let backdrop = null;

function drawPlanet(g, p, t) {
  const grad = g.createRadialGradient(p.x - p.r * 0.35, p.y - p.r * 0.35, p.r * 0.15, p.x, p.y, p.r);
  grad.addColorStop(0, '#ffffff');
  grad.addColorStop(0.25, p.color);
  grad.addColorStop(1, '#101426');
  g.fillStyle = grad;
  g.beginPath(); g.arc(p.x, p.y, p.r, 0, Math.PI * 2); g.fill();
  g.strokeStyle = 'rgba(255,255,255,0.25)';
  g.lineWidth = 1;
  g.beginPath(); g.arc(p.x, p.y, p.r, 0, Math.PI * 2); g.stroke();
  // surface bands for gas-giant flavour
  g.save();
  g.beginPath(); g.arc(p.x, p.y, p.r, 0, Math.PI * 2); g.clip();
  g.fillStyle = 'rgba(0,0,0,0.14)';
  g.fillRect(p.x - p.r, p.y - p.r * 0.2, p.r * 2, p.r * 0.18);
  g.fillRect(p.x - p.r, p.y + p.r * 0.35, p.r * 2, p.r * 0.12);
  g.restore();
  if (p.core && !p.coreTaken) {
    const pulse = 0.5 + 0.5 * Math.sin(t * 3);
    g.strokeStyle = `rgba(255,209,102,${0.35 + pulse * 0.5})`;
    g.lineWidth = 2;
    g.beginPath(); g.arc(p.x, p.y, p.r + 5 + pulse * 3, 0, Math.PI * 2); g.stroke();
  }
  g.fillStyle = '#e8ecff';
  g.font = '600 12px system-ui, sans-serif';
  g.textAlign = 'center';
  g.fillText(p.name, p.x, p.y + p.r + 15);
  if (p.scanned) {
    g.font = '10px system-ui, sans-serif';
    g.fillStyle = 'rgba(200,210,255,0.75)';
    g.fillText(p.core && !p.coreTaken ? '◆ anomaly core' : p.kind, p.x, p.y + p.r + 28);
  }
}

function drawStation(g, state, t) {
  const { x, y } = HOME;
  g.strokeStyle = 'rgba(160,190,255,0.5)';
  g.lineWidth = 2;
  g.beginPath(); g.arc(x, y, 20, 0, Math.PI * 2); g.stroke();
  g.strokeStyle = 'rgba(160,190,255,0.3)';
  g.beginPath(); g.arc(x, y, 27, t * 0.4, t * 0.4 + 4.2); g.stroke();
  g.fillStyle = '#cfe0ff';
  g.beginPath(); g.arc(x, y, 5, 0, Math.PI * 2); g.fill();
  const built = Object.values(state.modules).filter((m) => m.built).length;
  for (let i = 0; i < built; i++) {
    const a = (i / Math.max(built, 1)) * Math.PI * 2 + t * 0.15;
    g.fillStyle = '#ffd166';
    g.beginPath(); g.arc(x + Math.cos(a) * 20, y + Math.sin(a) * 20, 2.6, 0, Math.PI * 2); g.fill();
  }
  if (state.modules.reactor?.built) {
    const rg = g.createRadialGradient(x, y, 0, x, y, 46);
    rg.addColorStop(0, 'rgba(255,209,102,0.35)'); rg.addColorStop(1, 'rgba(255,209,102,0)');
    g.fillStyle = rg;
    g.beginPath(); g.arc(x, y, 46, 0, Math.PI * 2); g.fill();
  }
  g.fillStyle = '#e8ecff';
  g.font = '600 12px system-ui, sans-serif';
  g.textAlign = 'center';
  g.fillText('Perihelion Station', x, y + 44);
}

function drawShip(g, state, t) {
  const s = state.ship;
  // engine trail
  g.strokeStyle = 'rgba(120,200,255,0.35)';
  g.lineWidth = 2;
  g.beginPath();
  s.trail.forEach((pt, i) => (i === 0 ? g.moveTo(pt.x, pt.y) : g.lineTo(pt.x, pt.y)));
  g.stroke();
  if (s.target) {
    g.strokeStyle = 'rgba(255,255,255,0.3)';
    g.setLineDash([5, 6]);
    g.beginPath(); g.moveTo(s.x, s.y); g.lineTo(s.tx, s.ty); g.stroke();
    g.setLineDash([]);
    g.strokeStyle = 'rgba(255,209,102,0.8)';
    g.beginPath(); g.arc(s.tx, s.ty, 7 + Math.sin(t * 4) * 1.5, 0, Math.PI * 2); g.stroke();
  }
  const ang = s.target ? Math.atan2(s.ty - s.y, s.tx - s.x) : -Math.PI / 2;
  g.save();
  g.translate(s.x, s.y);
  g.rotate(ang);
  g.fillStyle = '#f2f5ff';
  g.beginPath();
  g.moveTo(11, 0); g.lineTo(-8, 6); g.lineTo(-4, 0); g.lineTo(-8, -6); g.closePath();
  g.fill();
  g.fillStyle = '#ffd166';
  g.beginPath(); g.arc(2, 0, 2.6, 0, Math.PI * 2); g.fill();
  if (s.target) {
    g.fillStyle = 'rgba(255,160,80,0.85)';
    g.beginPath();
    g.moveTo(-8, 3); g.lineTo(-16 - Math.sin(t * 18) * 3, 0); g.lineTo(-8, -3); g.closePath();
    g.fill();
  }
  g.restore();
  g.fillStyle = 'rgba(232,236,255,0.9)';
  g.font = '10px system-ui, sans-serif';
  g.textAlign = 'center';
  g.fillText('Meridian', s.x, s.y - 14);
}

function drawFog(g, state) {
  const tw = MAP_W / SECTORS_X, th = MAP_H / SECTORS_Y;
  g.fillStyle = 'rgba(3,5,14,0.86)';
  for (let sy = 0; sy < SECTORS_Y; sy++) {
    for (let sx = 0; sx < SECTORS_X; sx++) {
      if (!state.sectors[sy * SECTORS_X + sx]) g.fillRect(sx * tw, sy * th, tw + 1, th + 1);
    }
  }
  g.strokeStyle = 'rgba(120,140,220,0.07)';
  g.lineWidth = 1;
  for (let sx = 0; sx <= SECTORS_X; sx++) { g.beginPath(); g.moveTo(sx * tw, 0); g.lineTo(sx * tw, MAP_H); g.stroke(); }
  for (let sy = 0; sy <= SECTORS_Y; sy++) { g.beginPath(); g.moveTo(0, sy * th); g.lineTo(MAP_W, sy * th); g.stroke(); }
}

export function drawStarMap(g, state, t) {
  if (!backdrop) backdrop = buildBackdrop();
  g.drawImage(backdrop, 0, 0);
  // faint orbit rings around home for depth
  g.strokeStyle = 'rgba(150,170,255,0.06)';
  for (const r of [120, 240, 360]) { g.beginPath(); g.arc(HOME.x, HOME.y, r, 0, Math.PI * 2); g.stroke(); }
  for (const p of state.planets) if (planetVisible(state, p)) drawPlanet(g, p, t);
  drawStation(g, state, t);
  drawShip(g, state, t);
  drawFog(g, state);
  // re-draw labels of visible planets above fog edges
  for (const p of state.planets) {
    if (!planetVisible(state, p)) continue;
    g.fillStyle = '#e8ecff';
    g.font = '600 12px system-ui, sans-serif';
    g.textAlign = 'center';
    g.fillText(p.name, p.x, p.y + p.r + 15);
  }
  if (isStorm(state)) {
    g.fillStyle = 'rgba(214,150,80,0.10)';
    g.fillRect(0, 0, MAP_W, MAP_H);
    g.fillStyle = 'rgba(255,205,140,0.9)';
    g.font = '700 13px system-ui, sans-serif';
    g.textAlign = 'left';
    g.fillText('⚠ DUST STORM — solar output halved', 12, 22);
  }
}

const TILE_STYLE = {
  plain: null, // planet tint
  alloy: { color: '#ffd166', glyph: '◆', label: 'Alloys' },
  ice: { color: '#aee7ff', glyph: '❄', label: 'Water ice' },
  data: { color: '#b48ce0', glyph: '✦', label: 'Data cache' },
  hazard: { color: '#ff6b5e', glyph: '☢', label: 'Radiation' },
  core: { color: '#ffe9a8', glyph: '⬢', label: 'ANOMALY CORE' },
  lander: { color: '#ffffff', glyph: '⌂', label: 'Lander' },
};

export function drawSurface(g, state, t) {
  const s = state.surface;
  const planet = state.planets.find((p) => p.id === s.planetId);
  const tw = MAP_W / SURFACE_W, th = MAP_H / SURFACE_H;
  const grad = g.createLinearGradient(0, 0, 0, MAP_H);
  grad.addColorStop(0, '#0a0d20');
  grad.addColorStop(1, '#141126');
  g.fillStyle = grad;
  g.fillRect(0, 0, MAP_W, MAP_H);
  // horizon glow in the planet's colour
  const rg = g.createRadialGradient(MAP_W / 2, -80, 40, MAP_W / 2, -80, 520);
  rg.addColorStop(0, planet.color + '55'); rg.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = rg;
  g.fillRect(0, 0, MAP_W, MAP_H);
  for (const tile of s.tiles) {
    const x = tile.x * tw, y = tile.y * th;
    const shade = ((tile.x * 7 + tile.y * 13) % 5) * 0.03;
    g.fillStyle = planet.color + '14';
    g.fillRect(x + 1, y + 1, tw - 2, th - 2);
    g.fillStyle = `rgba(255,255,255,${0.05 + shade})`;
    g.fillRect(x + 1, y + 1, tw - 2, th - 2);
    // craters and rocks, deterministic per tile
    const seed = (tile.x * 31 + tile.y * 57) % 11;
    if (seed < 3) {
      g.strokeStyle = 'rgba(0,0,0,0.28)';
      g.beginPath(); g.arc(x + tw * (0.3 + seed * 0.18), y + th * 0.62, 5 + seed * 2, 0, Math.PI * 2); g.stroke();
    }
    if (seed === 7) {
      g.fillStyle = 'rgba(255,255,255,0.10)';
      g.beginPath(); g.arc(x + tw * 0.7, y + th * 0.3, 3.5, 0, Math.PI * 2); g.fill();
    }
    g.strokeStyle = 'rgba(140,160,230,0.14)';
    g.strokeRect(x + 1, y + 1, tw - 2, th - 2);
    const style = TILE_STYLE[tile.type];
    if (style && !tile.taken) {
      g.fillStyle = style.color;
      g.font = tile.type === 'core' ? '30px system-ui, sans-serif' : '22px system-ui, sans-serif';
      g.textAlign = 'center';
      const bob = tile.type === 'core' ? Math.sin(t * 3) * 3 : 0;
      g.fillText(style.glyph, x + tw / 2, y + th / 2 + 8 + bob);
      g.font = '9px system-ui, sans-serif';
      g.fillStyle = 'rgba(230,235,255,0.65)';
      g.fillText(style.label, x + tw / 2, y + th - 7);
    } else if (tile.taken && tile.type !== 'plain' && tile.type !== 'lander') {
      g.fillStyle = 'rgba(255,255,255,0.18)';
      g.font = '14px system-ui, sans-serif';
      g.textAlign = 'center';
      g.fillText('·', x + tw / 2, y + th / 2 + 5);
    }
  }
  // rover
  const rx = s.rover.x * tw + tw / 2, ry = s.rover.y * th + th / 2;
  g.fillStyle = '#f2f5ff';
  g.fillRect(rx - 13, ry - 7, 26, 13);
  g.fillStyle = '#ffd166';
  g.fillRect(rx - 4, ry - 15, 8, 8);
  g.fillStyle = '#2a3350';
  g.beginPath(); g.arc(rx - 9, ry + 8, 4.5, 0, Math.PI * 2); g.fill();
  g.beginPath(); g.arc(rx + 9, ry + 8, 4.5, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#e8ecff';
  g.font = '600 11px system-ui, sans-serif';
  g.textAlign = 'center';
  g.fillText('Rover', rx, ry - 22);
  // header strip
  g.fillStyle = 'rgba(5,8,20,0.72)';
  g.fillRect(0, 0, MAP_W, 34);
  g.fillStyle = '#e8ecff';
  g.font = '700 14px system-ui, sans-serif';
  g.textAlign = 'left';
  g.fillText(`${planet.name} surface — ${planet.kind}`, 12, 22);
  g.textAlign = 'right';
  g.fillStyle = s.battery <= 6 ? '#ff8a7a' : '#aee7ff';
  g.fillText(`Battery ${s.battery} · Cargo ◆${s.cargo.alloys} ❄${s.cargo.ice} ✦${s.cargo.data}${s.cargo.core ? ' ⬢ CORE' : ''}`, MAP_W - 12, 22);
}
