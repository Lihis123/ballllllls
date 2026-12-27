// BALLLLLLLS! — Invasion Mode moving enemy catalogue (pure data/helpers, no DOM).
// Shared identically by engine.js, invasionLevels.js, main.js, Cloudflare Worker, and tests.
import { FIELD_W, CELL, GRID_TOP, pointInArena } from './shapes.js';

export const MAX_ENEMIES = 32;
export const ENEMY_MAX_Y = 810; // Well clear of SHOOTER.y = 932

export const ENEMY_TYPES = [
  {
    id: 'drifter',
    name: 'Void Strider',
    role: 'Patrol Drone',
    r: 26,
    hp: 4,
    shield: 0,
    armor: 0,
    score: 450,
    color: ['#5ce1ff', '#2854d8'],
    glow: '#5ce1ff',
    sprite: 'assets/enemies/void-strider.png',
    motion: 'patrol',
    defaults: { speed: 125, ampY: 6 },
    fx: {},
    desc: 'Sweeps horizontally along patrol lanes. Predict its bounce to intercept it.',
  },
  {
    id: 'aegis_beetle',
    name: 'Aegis Scarab',
    role: 'Shield Guardian',
    r: 30,
    hp: 6,
    shield: 4,
    armor: 1,
    score: 800,
    color: ['#ffd23f', '#3868f0'],
    glow: '#ffd23f',
    sprite: 'assets/enemies/aegis-scarab.png',
    motion: 'figure8',
    defaults: { rx: 90, ry: 34, omega: 0.85 },
    fx: { shieldRegen: { delay: 2.5, every: 3.5, amount: 1 } },
    desc: 'Weaves in a figure-8 with regenerating shields that deflect Piercers. Heavy balls shred it.',
  },
  {
    id: 'phaser',
    name: 'Rift Wraith',
    role: 'Phase Phantom',
    r: 25,
    hp: 5,
    shield: 0,
    armor: 0,
    score: 700,
    color: ['#d48cff', '#7a1ed8'],
    glow: '#c77dff',
    sprite: 'assets/enemies/rift-wraith.png',
    motion: 'wave',
    defaults: { speed: 105, ampY: 22, freq: 2.4 },
    fx: { phasing: { onSec: 2.8, offSec: 1.2 }, blinkOnHit: { dist: 38 } },
    desc: 'Cycles between solid and ghost phases (dodging blasts), blinking sideways when struck.',
  },
  {
    id: 'splitter_slime',
    name: 'Nova Jelly',
    role: 'Mitosis Slime',
    r: 28,
    hp: 4,
    shield: 0,
    armor: 0,
    score: 600,
    color: ['#63f5b2', '#12965e'],
    glow: '#63f5b2',
    sprite: 'assets/enemies/nova-jelly.png',
    miniSprite: 'assets/enemies/nova-jelly-mini.png',
    motion: 'roam',
    defaults: { speed: 115 },
    fx: {
      splitOnDeath: {
        count: 2,
        childHp: 2,
        childR: 18,
        childSpeed: 135,
        childScore: 250,
        bonusBalls: 2,
      },
    },
    desc: 'Roams and bounces off walls. Splits into 2 Mini-Jellies and births 2 bonus balls.',
  },
  {
    id: 'pyro_imp',
    name: 'Ember Imp',
    role: 'Volatile Orbiter',
    r: 25,
    hp: 3,
    shield: 0,
    armor: 0,
    score: 650,
    color: ['#ff6a5c', '#c82038'],
    glow: '#ff6a5c',
    sprite: 'assets/enemies/ember-imp.png',
    motion: 'orbit',
    defaults: { rx: 76, ry: 44, omega: 1.45 },
    fx: {
      explodeOnDeath: {
        r: 155,
        dmg: 4,
        burnDur: 2.5,
        burnDps: 1,
      },
    },
    desc: 'Orbits fast in an ellipse. Detonates on death in a burning 155px blast.',
  },
];

export const ENEMY_MAP = Object.fromEntries(ENEMY_TYPES.map((e) => [e.id, e]));

export const enemyTypeById = (id) => ENEMY_MAP[id] || ENEMY_TYPES[0];

export function isEnemyPhasedOff(enemy, simTime) {
  const ph = enemy?.def?.fx?.phasing;
  if (!ph) return false;
  const cyc = ph.onSec + ph.offSec;
  if (cyc <= 0) return false;
  const t = ((Number(simTime) || 0) + (Number(enemy.pulsePhase) || 0)) % cyc;
  const wrapped = t < 0 ? t + cyc : t;
  return wrapped >= ph.onSec;
}

export function computeEnemyInitialPos(spec) {
  const def = enemyTypeById(spec?.type);
  const d = def.defaults || {};
  const motion = spec?.motion || def.motion || 'patrol';
  const phase = Number(spec?.phase) || 0;
  const x0 = Number(spec?.x) || FIELD_W / 2;
  const y0 = Number(spec?.y) || 400;

  if (motion === 'orbit') {
    const rx = spec?.rx ?? d.rx ?? 76;
    const ry = spec?.ry ?? d.ry ?? 44;
    return {
      x: x0 + Math.cos(phase) * rx,
      y: y0 + Math.sin(phase) * ry,
    };
  }
  if (motion === 'figure8') {
    const rx = spec?.rx ?? d.rx ?? 90;
    const ry = spec?.ry ?? d.ry ?? 34;
    return {
      x: x0 + Math.sin(phase) * rx,
      y: y0 + Math.sin(2 * phase) * ry,
    };
  }
  if (motion === 'wave') {
    const ampY = spec?.ampY ?? d.ampY ?? 22;
    return {
      x: x0,
      y: y0 + Math.sin(phase) * ampY,
    };
  }
  return { x: x0, y: y0 };
}

export function sampleEnemyTrack(enemyOrSpec, samples = 36) {
  const spec = enemyOrSpec || {};
  const def = enemyTypeById(spec.type || spec.typeId);
  const d = def.defaults || {};
  const motion = spec.motion || def.motion || 'patrol';
  const cx = spec.startX ?? spec.x ?? FIELD_W / 2;
  const cy = spec.startY ?? spec.y ?? 400;
  const pts = [];

  if (motion === 'orbit') {
    const rx = spec.rx ?? d.rx ?? 76;
    const ry = spec.ry ?? d.ry ?? 44;
    for (let i = 0; i <= samples; i++) {
      const a = (i / samples) * Math.PI * 2;
      pts.push([cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]);
    }
    return pts;
  }
  if (motion === 'figure8') {
    const rx = spec.rx ?? d.rx ?? 90;
    const ry = spec.ry ?? d.ry ?? 34;
    for (let i = 0; i <= samples; i++) {
      const a = (i / samples) * Math.PI * 2;
      pts.push([cx + Math.sin(a) * rx, cy + Math.sin(2 * a) * ry]);
    }
    return pts;
  }
  if (motion === 'wave') {
    const minX = spec.minX ?? Math.max(48, cx - 140);
    const maxX = spec.maxX ?? Math.min(FIELD_W - 48, cx + 140);
    const ampY = spec.ampY ?? d.ampY ?? 22;
    const freq = spec.freq ?? d.freq ?? 2.4;
    const speed = Math.max(10, Math.abs(spec.speed ?? d.speed ?? 105));
    const phase = Number(spec.phase) || 0;
    for (let i = 0; i <= samples; i++) {
      const u = i / samples;
      const x = minX + (maxX - minX) * u;
      const t = Math.abs(x - cx) / speed;
      pts.push([x, cy + Math.sin(phase + t * freq) * ampY]);
    }
    return pts;
  }
  if (motion === 'patrol') {
    const minX = spec.minX ?? Math.max(48, cx - 160);
    const maxX = spec.maxX ?? Math.min(FIELD_W - 48, cx + 160);
    pts.push([minX, cy], [maxX, cy]);
    return pts;
  }
  // roam: short heading indicator from current position
  const vx = spec.vx ?? 1;
  const vy = spec.vy ?? 0.5;
  const m = Math.hypot(vx, vy) || 1;
  const curX = spec.x ?? cx;
  const curY = spec.y ?? cy;
  pts.push([curX, curY], [curX + (vx / m) * 56, curY + (vy / m) * 56]);
  return pts;
}

function circleOverlapsBlockRect(px, py, r, col, row) {
  const bx = col * CELL + 4;
  const by = GRID_TOP + row * CELL + 4;
  const bw = CELL - 8;
  const bh = CELL - 8;
  const cx = Math.max(bx, Math.min(px, bx + bw));
  const cy = Math.max(by, Math.min(py, by + bh));
  const dx = px - cx;
  const dy = py - cy;
  return dx * dx + dy * dy < r * r;
}

export function enemyFitsArena(arena, spec, rows = []) {
  const def = enemyTypeById(spec?.type);
  if (!def) return false;
  const r = spec.r ?? def.r;
  const init = computeEnemyInitialPos(spec);
  if (init.y + r > ENEMY_MAX_Y || init.y - r < 8) return false;
  if (!pointInArena(arena, init.x, init.y)) return false;

  const checkInside = (px, py) => {
    if (py + r > ENEMY_MAX_Y || py - r < 8) return false;
    return (
      pointInArena(arena, px, py) &&
      pointInArena(arena, px - r * 0.7, py) &&
      pointInArena(arena, px + r * 0.7, py) &&
      pointInArena(arena, px, py - r * 0.7) &&
      pointInArena(arena, px, py + r * 0.7)
    );
  };
  if (!checkInside(init.x, init.y)) return false;

  const track = sampleEnemyTrack(spec, 24);
  const motion = spec.motion || def.motion;
  if (motion !== 'roam') {
    for (const [px, py] of track) {
      if (!checkInside(px, py)) return false;
    }
  }

  // Ensure initial spawn point does not overlap any placed block tile
  for (let row = 0; row < rows.length; row++) {
    const line = rows[row];
    for (let col = 0; col < line.length; col++) {
      const tok = line[col];
      if (tok === '.' || tok === 0 || tok == null) continue;
      if (circleOverlapsBlockRect(init.x, init.y, r + 2, col, row)) return false;
    }
  }
  return true;
}
