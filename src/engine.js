// BALLLLLLLS! — deterministic, headless-testable simulation engine.
// Pure logic only: no DOM, no rendering. The browser renderer (main.js)
// consumes sim.events for particles/sound. Node tests import this directly.
import { BLOCK_MAP } from './blocks.js';
import { expandLoadout, ballTypeById } from './balls.js';
import {
  FIELD_W, FIELD_H, COLS, CELL, GRID_TOP,
  getShape, resolveArenaWalls, clampInsideArena, isInsideSafeArena,
} from './shapes.js';
import {
  MAX_ENEMIES, ENEMY_MAX_Y, enemyTypeById, isEnemyPhasedOff, computeEnemyInitialPos,
} from './enemies.js';

export { FIELD_W, FIELD_H, COLS, CELL, GRID_TOP };
export const BALL_R = 9;
export const BALL_SPEED = 640;
export const SHOOTER = { x: FIELD_W / 2, y: 932 };
export const MAX_BALLS_ALIVE = 220;
export const MAX_TOTAL_BALLS = 900;
// Aim limit (degrees from straight-up): sculpted asymmetric stage walls let
// players use the full 180° upper hemisphere (-90°..+90°); lower angled lips
// and overhangs turn blind horizontal shots into intentional bank/risk plays.
export const MAX_AIM_DEG = 90;
// Burst cone: per-ball angle offsets (degrees) around the aim angle, cycled
// deterministically. Index 0 is 0 so the previewed first ball is exact.
export const BURST_SPREAD_DEG = [0, -1.1, 1.1, -2.2, 2.2, -3.3, 3.3, -4.4, 4.4];
const MAX_SIM_TIME = 80;

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export const degFromUp = (deg, speed = BALL_SPEED) => {
  const r = (deg * Math.PI) / 180;
  return { vx: Math.sin(r) * speed, vy: -Math.cos(r) * speed };
};
export const angleDegFromUp = (vx, vy) => (Math.atan2(vx, -vy) * 180) / Math.PI;
export function rotateVec(vx, vy, deg) {
  const r = (deg * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
  return { vx: vx * c - vy * s, vy: vx * s + vy * c };
}
function normBall(ball, { enforceMinVy = true } = {}) {
  const sp = BALL_SPEED * (ball.speedFactor || 1);
  let m = Math.hypot(ball.vx, ball.vy) || 1;
  ball.vx = (ball.vx / m) * sp; ball.vy = (ball.vy / m) * sp;
  // Direct-angle guard: never near-perfectly horizontal (would loop forever).
  if (enforceMinVy) {
    const minVy = 0.16 * sp;
    if (Math.abs(ball.vy) < minVy) {
      const sign = ball.vy <= 0 ? -1 : 1;
      ball.vy = sign * minVy;
      ball.vx = Math.sign(ball.vx || 1) * Math.sqrt(Math.max(sp * sp - ball.vy * ball.vy, 0));
    }
  }
}
function setBallVel(ball, vx, vy) { ball.vx = vx; ball.vy = vy; normBall(ball); }

function makeBlockInstance(sim, gid, col, row) {
  const def = BLOCK_MAP[gid];
  if (!def) throw new Error(`Unknown block id ${gid}`);
  const x = col * CELL + 4, y = GRID_TOP + row * CELL + 4;
  const b = {
    uid: sim.nextUid++, gid, def, col, row, x, y, w: CELL - 8, h: CELL - 8,
    cx: x + (CELL - 8) / 2, cy: y + (CELL - 8) / 2,
    hp: def.hp, maxHp: def.hp, shield: def.fx.shield || 0, maxShield: def.fx.shield || 0,
    alive: true, utility: !!def.utility, locked: !!def.fx.locked, armor: def.fx.armor || 0,
    spawned: false,
    burnT: 0, burnDps: 0, poisonT: 0, poisonDps: 0, acidT: 0, acidDps: 0,
    chillT: 0, chillBonus: 0, chillShatter: 0, lastHitT: -99, hitCount: 0, spongeHits: 0, cycleIdx: 0,
    flashT: 0, pulsePhase: (sim.nextUid % 7) * 0.31,
    nextPulseAt: def.fx.timedPulse ? def.fx.timedPulse.every + (sim.nextUid % 5) * 0.4 : Infinity,
    disabled: false, faceSeed: sim.rng(),
  };
  return b;
}

function makeEnemyInstance(sim, spec, overrides = {}) {
  const def = enemyTypeById(spec.type || spec.typeId);
  const d = def.defaults || {};
  const isMini = Boolean(overrides.isMini ?? spec.isMini);
  const r = overrides.r ?? spec.r ?? (isMini && def.fx?.splitOnDeath?.childR ? def.fx.splitOnDeath.childR : def.r);
  const hp = overrides.hp ?? spec.hp ?? (isMini && def.fx?.splitOnDeath?.childHp ? def.fx.splitOnDeath.childHp : def.hp);
  const shield = overrides.shield ?? spec.shield ?? (isMini ? 0 : (def.shield || 0));
  const armor = overrides.armor ?? spec.armor ?? (isMini ? 0 : (def.armor || 0));
  const score = overrides.score ?? spec.score ?? (isMini && def.fx?.splitOnDeath?.childScore ? def.fx.splitOnDeath.childScore : def.score);
  const motion = overrides.motion ?? spec.motion ?? def.motion ?? 'patrol';
  const startX = overrides.startX ?? spec.x ?? FIELD_W / 2;
  const startY = overrides.startY ?? spec.y ?? 420;
  const phase = overrides.phase ?? spec.phase ?? 0;
  const initPos = overrides.x != null && overrides.y != null
    ? { x: overrides.x, y: overrides.y }
    : computeEnemyInitialPos({ ...spec, motion, x: startX, y: startY, phase });
  const speed = overrides.speed ?? spec.speed ?? (isMini && def.fx?.splitOnDeath?.childSpeed ? def.fx.splitOnDeath.childSpeed : (d.speed ?? 120));
  const dir = overrides.dir ?? (spec.dir === -1 ? -1 : 1);
  const minX = overrides.minX ?? spec.minX ?? Math.max(r + 12, startX - 180);
  const maxX = overrides.maxX ?? spec.maxX ?? Math.min(FIELD_W - r - 12, startX + 180);
  const minY = overrides.minY ?? spec.minY ?? (GRID_TOP + r);
  const maxY = Math.min(ENEMY_MAX_Y - r, overrides.maxY ?? spec.maxY ?? 780);
  let vx = overrides.vx;
  let vy = overrides.vy;
  if (vx == null || vy == null) {
    if (motion === 'roam') {
      const ang = (spec.angle != null ? spec.angle : (dir > 0 ? 32 : 148)) * (Math.PI / 180);
      vx = Math.cos(ang) * speed;
      vy = Math.sin(ang) * speed;
    } else {
      vx = dir * speed;
      vy = 0;
    }
  }
  return {
    uid: sim.nextUid++,
    typeId: def.id,
    def,
    isMini,
    x: initPos.x,
    y: Math.min(ENEMY_MAX_Y - r, initPos.y),
    startX,
    startY,
    vx,
    vy,
    r,
    hp,
    maxHp: hp,
    shield,
    maxShield: shield,
    armor,
    score,
    motion,
    speed,
    dir,
    minX,
    maxX,
    minY,
    maxY,
    ampY: spec.ampY ?? d.ampY ?? 20,
    freq: spec.freq ?? d.freq ?? 2.4,
    rx: spec.rx ?? d.rx ?? 80,
    ry: spec.ry ?? d.ry ?? 38,
    omega: spec.omega ?? d.omega ?? 1.0,
    phase,
    patrolT: 0,
    pulsePhase: spec.pulsePhase ?? 0,
    facing: vx < 0 ? -1 : 1,
    alive: true,
    burnT: 0,
    burnDps: 0,
    poisonT: 0,
    poisonDps: 0,
    acidT: 0,
    acidDps: 0,
    chillT: 0,
    chillBonus: 0,
    flashT: 0,
    wobbleT: 0,
    lastHitT: -99,
    blinkCd: -99,
    _regenAcc: 0,
  };
}

export function createSimulation(level, { seed = 1, loadout = null, allocation = null, targetGids = null } = {}) {
  const expanded = expandLoadout(level.burst, loadout ?? allocation);
  const gridRows = Math.max(6, level.rows.length);
  const sim = {
    level, seed, rng: mulberry32(seed * 7919 + level.id * 104729 + 13),
    arena: getShape(level?.shape),
    time: 0, nextUid: 1, nextBallId: 1,
    blocks: [], balls: [], totalSpawned: 0,
    enemies: [], enemyByUid: new Map(), enemyDeathQueue: [],
    totalEnemies: 0, enemiesDestroyed: 0,
    gridRows, blockGrid: new Array(gridRows * COLS).fill(null),
    spawnedBlocks: [], blockByUid: new Map(), magnets: [], portalsByGid: new Map(),
    spawnTimer: 0, spawnSeq: 0, phase: 'aim', aimAngle: 0, result: null,
    score: 0, combo: 0, comboTimer: 0, bestCombo: 0,
    destroyedCount: 0, totalDestructible: 0, unlocked: false,
    // Target Hunt: when set, only blocks with these gids must die to win.
    targetGids: targetGids ? [...targetGids] : (level.targetGids ? [...level.targetGids] : null),
    totalTargets: 0,
    events: [], deathQueue: [], scheduled: [],
    // Burst loadout: level.burst is a point budget spent on ball types
    // (see balls.js). spawnQueue holds type ids in firing order; `pending`
    // is a live view of its length so += / = assignments (heart blocks,
    // tests clearing the queue) keep working exactly as before.
    spawnQueue: expanded.queue, loadout: expanded,
    burstBudget: expanded.budget, burstCost: expanded.cost,
  };
  Object.defineProperty(sim, 'pending', {
    enumerable: true,
    get() { return sim.spawnQueue.length; },
    set(v) {
      v = Math.max(0, Math.floor(v) || 0);
      if (v < sim.spawnQueue.length) sim.spawnQueue.length = v;
      else while (sim.spawnQueue.length < v) sim.spawnQueue.push('standard');
    },
  });
  level.rows.forEach((row, r) => {
    row.forEach((tok, c) => {
      if (tok === '.' || tok === 0 || tok == null) return;
      const b = makeBlockInstance(sim, Number(tok), c, r);
      sim.blocks.push(b);
      sim.blockGrid[r * COLS + c] = b;
      sim.blockByUid.set(b.uid, b);
      if (b.def.fx.magnet) sim.magnets.push(b);
      if (b.def.fx.portal) {
        let arr = sim.portalsByGid.get(b.gid);
        if (!arr) { arr = []; sim.portalsByGid.set(b.gid, arr); }
        arr.push(b);
      }
      if (!b.utility) sim.totalDestructible++;
    });
  });
  if (sim.blocks.some(b => b.locked) && !sim.blocks.some(b => b.def.fx.key)) {
    sim.unlocked = true;
  }
  if (Array.isArray(level.enemies)) {
    for (const spec of level.enemies) {
      if (sim.enemies.length >= MAX_ENEMIES) break;
      const e = makeEnemyInstance(sim, spec);
      sim.enemies.push(e);
      sim.enemyByUid.set(e.uid, e);
      sim.totalEnemies++;
    }
  }
  if (sim.targetGids) {
    sim.totalTargets = remainingTargets(sim);
  }
  return sim;
}

export function remainingEnemies(sim) {
  if (!sim?.enemies?.length) return 0;
  let count = 0;
  for (let i = 0; i < sim.enemies.length; i++) {
    if (sim.enemies[i].alive) count++;
  }
  return count;
}

export function remainingTargets(sim) {
  if (!sim?.targetGids) return 0;
  let count = 0;
  const blocks = sim.blocks;
  const targets = sim.targetGids;
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    if (b.alive && !b.utility && targets.includes(b.gid)) count++;
  }
  return count;
}

export function remainingDestructible(sim) {
  let count = 0;
  const blocks = sim.blocks;
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    if (b.alive && !b.utility) count++;
  }
  return count;
}
export function launch(sim, angleDeg) {
  if (sim.phase !== 'aim') return false;
  sim.phase = 'firing';
  sim.aimAngle = clamp(angleDeg, -MAX_AIM_DEG, MAX_AIM_DEG);
  sim.spawnTimer = 0;
  sim.events.push({ kind: 'launch', angle: sim.aimAngle });
  return true;
}

function ev(sim, e) { sim.events.push(e); }

function spawnBall(sim, x, y, vx, vy, opts = {}) {
  if (sim.balls.length >= MAX_BALLS_ALIVE || sim.totalSpawned >= MAX_TOTAL_BALLS) return null;
  if (sim.totalSpawned > 0 && sim.phase === 'aim') sim.phase = 'firing';
  const def = ballTypeById(opts.typeId);
  // dmgBonus is the ball's TOTAL damage bonus (type base included). Callers
  // that pass an explicit dmgBonus (block splits, gate clones) override the
  // type base so bonuses are never double-counted.
  const ball = {
    id: sim.nextBallId++, x, y, vx, vy,
    typeId: def.id, r: def.radius,
    speedFactor: opts.speedFactor != null ? opts.speedFactor : def.speedFactor,
    dmgBonus: opts.dmgBonus != null ? opts.dmgBonus : (def.dmgBonus || 0),
    pierceLimit: def.pierceLimit || 0, maxLife: opts.life != null ? opts.life : (def.life || 12),
    armorPierce: !!def.armorPierce, shieldMul: def.shieldMul || 1,
    burnOnHit: def.burnOnHit, chillOnHit: def.chillOnHit,
    explodeOnHit: def.explodeOnHit, splitOnHit: def.splitOnHit,
    splitUsed: false, explosionUsed: false,
    explosionsLeft: def.explodeOnHit ? (def.explodeOnHit.charges || 1) : 0,
    life: 0, bounces: 0,
    pierced: new Set(), phaseThrough: new Set(), gateHits: new Set(), portalCd: new Map(),
    vertStreak: 0, justBounced: false,
  };
  normBall(ball, { enforceMinVy: !opts.launch });
  sim.balls.push(ball); sim.totalSpawned++;
  if (!opts.silent) ev(sim, { kind: 'spawn', x, y, typeId: def.id });
  return ball;
}

function burstSpawn(sim, cx, cy, baseVx, baseVy, spec, sourceBall, opts = {}) {
  const n = spec.n || 1;
  const made = [];
  const push = (vx, vy, ox = 0, oy = 0) => {
    // Never birth a ball on a perfectly vertical heading (it only ever
    // bounces up/down a column): nudge near-vertical spawns by 6°.
    const sp = Math.hypot(vx, vy) || 1;
    if (Math.abs(vx) < 0.05 * sp) {
      const r = rotateVec(vx, vy, (made.length % 2 ? 6 : -6));
      vx = r.vx; vy = r.vy;
    }
    const clamped = sim.arena
      ? clampInsideArena(sim.arena, cx + ox, cy + oy, (opts.childType ? ballTypeById(opts.childType).radius : BALL_R))
      : { x: cx + ox, y: cy + oy };
    const b = spawnBall(sim, clamped.x, clamped.y, vx, vy, {
      dmgBonus: sourceBall ? (sourceBall.dmgBonus || 0) : 0,
      typeId: opts.childType || 'standard',
      life: spec.childLife != null ? spec.childLife : undefined,
    });
    if (b) made.push(b);
  };
  if (spec.pattern === 'reverse') {
    push(-baseVx, -baseVy);
  } else if (spec.pattern === 'splitPair') {
    // Splitter-ball children: ±28° off the (already reflected) heading,
    // born clear of the struck tile so they cannot immediately re-collide.
    [-28, 28].forEach(deg => {
      const r = rotateVec(baseVx, baseVy, deg);
      const m = Math.hypot(r.vx, r.vy) || 1;
      push(r.vx, r.vy, (r.vx / m) * 52, (r.vy / m) * 52);
    });
  } else if (spec.pattern === 'perpendicular') {
    const a = rotateVec(baseVx, baseVy, 90), b = rotateVec(baseVx, baseVy, -90);
    push(a.vx, a.vy, 14, 0); push(b.vx, b.vy, -14, 0);
    for (let i = 2; i < n; i++) { const r = rotateVec(baseVx, baseVy, i % 2 ? 65 : -65); push(r.vx, r.vy); }
  } else if (spec.pattern === 'mirror') {
    push(-baseVx * 0.7, baseVy * 0.7); push(baseVx * 0.7, baseVy * 0.7);
    for (let i = 2; i < n; i++) { const r = rotateVec(baseVx, baseVy, (i - 1) * 18); push(r.vx, r.vy); }
  } else if (spec.pattern === 'radial') {
    for (let i = 0; i < n; i++) {
      const deg = n === 1 ? 0 : -80 + (160 * i) / (n - 1);
      const v = degFromUp(deg); push(v.vx, v.vy, (i - (n - 1) / 2) * 3, 0);
    }
  } else if (spec.pattern === 'same') {
    for (let i = 0; i < n; i++) {
      const r = rotateVec(baseVx, baseVy, (sim.rng() - 0.5) * 4);
      push(r.vx, r.vy, (i % 5 - 2) * 5, (i % 3 - 1) * 5);
    }
  } else { // fan around incoming direction
    for (let i = 0; i < n; i++) {
      const spread = n === 1 ? 0 : -55 + (110 * i) / (n - 1);
      const r = rotateVec(baseVx, baseVy, spread);
      push(r.vx, r.vy, (i % 4 - 1.5) * 6, 0);
    }
  }
  if (made.length) ev(sim, { kind: 'split', x: cx, y: cy, n: made.length });
  return made;
}

export function damageBlock(sim, block, rawDmg, opts = {}) {
  const kind = opts.kind || 'hit';
  if (!block.alive || block.utility) return 0;
  if (block.locked && kind !== 'unlock') {
    if (!sim.unlocked) { ev(sim, { kind: 'clang', x: block.cx, y: block.cy }); return 0; }
  }
  if (block.def.fx.phasing && kind === 'hit') {
    const cyc = block.def.fx.phasing.onSec + block.def.fx.phasing.offSec;
    if (((sim.time + block.pulsePhase) % cyc) >= block.def.fx.phasing.onSec) {
      ev(sim, { kind: 'phased', x: block.cx, y: block.cy }); return 0;
    }
  }
  // Sponge: absorbs 2 of every 3 hits.
  if (kind === 'hit' && block.def.fx.sponge) {
    block.spongeHits++;
    if (block.spongeHits % 3 !== 0) { ev(sim, { kind: 'absorb', x: block.cx, y: block.cy }); return 0; }
  }
  let dmg = rawDmg;
  if (kind === 'hit' && block.chillT > 0) dmg += block.chillBonus;
  if (block.shield > 0) {
    const sMul = opts.sourceBall?.shieldMul || 1;
    const effDmg = dmg * sMul;
    const absorbed = Math.min(block.shield, effDmg);
    block.shield -= absorbed;
    dmg = sMul > 1 ? Math.max(0, effDmg - absorbed) / sMul : effDmg - absorbed;
    ev(sim, { kind: 'shieldHit', x: block.cx, y: block.cy, shieldLeft: block.shield });
    if (dmg <= 0) { block.lastHitT = sim.time; return absorbed; }
  }
  if (block.armor > 0 && (kind === 'hit' || kind === 'explosion') && !opts.sourceBall?.armorPierce) dmg = Math.max(1, dmg - block.armor);
  block.hp -= dmg;
  block.lastHitT = sim.time; block.flashT = 0.12;
  ev(sim, { kind: kind === 'explosion' ? 'blastHit' : 'hit', x: block.cx, y: block.cy, dmg: Math.round(dmg * 10) / 10, gid: block.gid });
  if (block.hp <= 0 && block.alive) {
    block.alive = false;
    sim.destroyedCount++;
    if (sim.comboTimer > 0) sim.combo++; else sim.combo = 1;
    sim.comboTimer = 1.5; sim.bestCombo = Math.max(sim.bestCombo, sim.combo);
    const gained = Math.round(block.def.score * (1 + Math.min(sim.combo - 1, 10) * 0.1));
    sim.score += gained;
    ev(sim, { kind: 'death', x: block.cx, y: block.cy, gid: block.gid, score: gained, combo: sim.combo });
    sim.deathQueue.push({ block, sourceBall: opts.sourceBall || null, vx: opts.vx || 0, vy: opts.vy || -1 });
  }
  return dmg;
}

function neighboursOf(sim, block) {
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const out = [];
  const grid = sim.blockGrid;
  const rows = sim.gridRows;
  for (let i = 0; i < dirs.length; i++) {
    const c = block.col + dirs[i][0];
    const r = block.row + dirs[i][1];
    if (c < 0 || c >= COLS || r < 0 || r >= rows) continue;
    const t = grid[r * COLS + c];
    if (t && t.alive) out.push(t);
  }
  return out;
}
function nearestBlocks(sim, from, n, radius, exclude) {
  const rSq = radius * radius;
  const blocks = sim.blocks;
  const candidates = [];
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    if (!b.alive || b.utility || b === exclude) continue;
    const dx = b.cx - from.cx, dy = b.cy - from.cy;
    const dSq = dx * dx + dy * dy;
    if (dSq <= rSq) candidates.push({ b, dSq });
  }
  candidates.sort((x, y) => x.dSq - y.dSq);
  const out = [];
  const lim = Math.min(n, candidates.length);
  for (let i = 0; i < lim; i++) out.push(candidates[i].b);
  return out;
}

export function damageEnemy(sim, enemy, rawDmg, opts = {}) {
  const kind = opts.kind || 'hit';
  if (!enemy || !enemy.alive) return 0;
  if ((kind === 'hit' || kind === 'explosion') && isEnemyPhasedOff(enemy, sim.time)) {
    ev(sim, { kind: 'enemyPhased', x: enemy.x, y: enemy.y, typeId: enemy.typeId });
    return 0;
  }
  let dmg = rawDmg;
  if (kind === 'hit' && enemy.chillT > 0) dmg += enemy.chillBonus;
  if (enemy.shield > 0) {
    const sMul = opts.sourceBall?.shieldMul || 1;
    const effDmg = dmg * sMul;
    const absorbed = Math.min(enemy.shield, effDmg);
    enemy.shield -= absorbed;
    dmg = sMul > 1 ? Math.max(0, effDmg - absorbed) / sMul : effDmg - absorbed;
    enemy.lastHitT = sim.time;
    enemy.wobbleT = 0.22;
    ev(sim, { kind: 'enemyShieldHit', x: enemy.x, y: enemy.y, shieldLeft: enemy.shield, typeId: enemy.typeId });
    if (dmg <= 0) return absorbed;
  }
  if (enemy.armor > 0 && (kind === 'hit' || kind === 'explosion') && !opts.sourceBall?.armorPierce) {
    dmg = Math.max(1, dmg - enemy.armor);
  }
  enemy.hp -= dmg;
  enemy.lastHitT = sim.time;
  enemy.flashT = 0.14;
  enemy.wobbleT = 0.26;
  ev(sim, { kind: 'enemyHit', x: enemy.x, y: enemy.y, dmg: Math.round(dmg * 10) / 10, typeId: enemy.typeId });
  if (enemy.hp <= 0 && enemy.alive) {
    enemy.alive = false;
    sim.enemiesDestroyed++;
    if (sim.comboTimer > 0) sim.combo++; else sim.combo = 1;
    sim.comboTimer = 1.5; sim.bestCombo = Math.max(sim.bestCombo, sim.combo);
    const gained = Math.round(enemy.score * (1 + Math.min(sim.combo - 1, 10) * 0.1));
    sim.score += gained;
    ev(sim, { kind: 'enemyDeath', x: enemy.x, y: enemy.y, typeId: enemy.typeId, isMini: enemy.isMini, score: gained, combo: sim.combo });
    sim.enemyDeathQueue.push({ enemy, sourceBall: opts.sourceBall || null, vx: opts.vx || 0, vy: opts.vy || -1 });
  }
  return dmg;
}

function triggerExplosion(sim, x, y, spec, originBlock, originEnemy = null) {
  const r = spec.r || 0;
  ev(sim, { kind: 'explode', x, y, r: r || 120, pagemode: spec.mode });
  const hurt = (b, dmg) => {
    if (!b.alive || b.utility || b === originBlock) return;
    let d = dmg;
    if (b.def.fx.flammable) d += 2;
    damageBlock(sim, b, d, { kind: 'explosion' });
  };
  const blocks = sim.blocks;
  if (spec.mode === 'row') {
    const row = originBlock?.row ?? -1;
    for (let i = 0; i < blocks.length; i++) {
      const b = blocks[i];
      if (b.alive && b.row === row) hurt(b, spec.dmg);
    }
  } else if (spec.mode === 'col') {
    const col = originBlock?.col ?? -1;
    for (let i = 0; i < blocks.length; i++) {
      const b = blocks[i];
      if (b.alive && b.col === col) hurt(b, spec.dmg);
    }
  } else if (spec.mode === 'cross' && originBlock) {
    const row = originBlock.row, col = originBlock.col;
    for (let i = 0; i < blocks.length; i++) {
      const b = blocks[i];
      if (b.alive && (b.row === row || b.col === col)) hurt(b, spec.dmg);
    }
  } else {
    const rSq = r * r;
    const falloffSq = (r * 0.6) * (r * 0.6);
    const noFalloff = !!spec.noFalloff;
    for (let i = 0; i < blocks.length; i++) {
      const b = blocks[i];
      if (!b.alive) continue;
      const dx = b.cx - x, dy = b.cy - y;
      const dSq = dx * dx + dy * dy;
      if (dSq <= rSq) {
        hurt(b, !noFalloff && dSq > falloffSq ? Math.max(1, spec.dmg - 2) : spec.dmg);
      }
    }
  }
  const enemies = sim.enemies;
  if (enemies && enemies.length > 0) {
    const falloffSq = (r * 0.6) * (r * 0.6);
    const noFalloff = !!spec.noFalloff;
    const band = CELL * 0.65;
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i];
      if (!e.alive || e === originEnemy) continue;
      if (spec.mode === 'row' && originBlock) {
        if (Math.abs(e.y - originBlock.cy) <= band + e.r) damageEnemy(sim, e, spec.dmg, { kind: 'explosion' });
      } else if (spec.mode === 'col' && originBlock) {
        if (Math.abs(e.x - originBlock.cx) <= band + e.r) damageEnemy(sim, e, spec.dmg, { kind: 'explosion' });
      } else if (spec.mode === 'cross' && originBlock) {
        if (Math.abs(e.y - originBlock.cy) <= band + e.r || Math.abs(e.x - originBlock.cx) <= band + e.r) {
          damageEnemy(sim, e, spec.dmg, { kind: 'explosion' });
        }
      } else {
        const dx = e.x - x, dy = e.y - y;
        const dSq = dx * dx + dy * dy;
        const reach = r + e.r * 0.5;
        if (dSq <= reach * reach) {
          const d = !noFalloff && dSq > falloffSq ? Math.max(1, spec.dmg - 2) : spec.dmg;
          damageEnemy(sim, e, d, { kind: 'explosion' });
        }
      }
    }
  }
  if (spec.secondaries) {
    for (let i = 0; i < spec.secondaries.length; i++) {
      const s = spec.secondaries[i];
      sim.scheduled.push({ at: sim.time + s.delay, kind: 'secondary', x, y, r: s.r, dmg: s.dmg });
    }
  }
}

function applyDeathEffects(sim, entry) {
  const { block, sourceBall } = entry;
  const fx = block.def.fx;
  if (fx.key) {
    sim.unlocked = true;
    ev(sim, { kind: 'unlock', x: block.cx, y: block.cy });
  }
  if (block.disabled) return; // EMP'd blocks die quietly
  if (block.chillT > 0 && block.chillShatter > 0) {
    neighboursOf(sim, block).forEach(b => damageBlock(sim, b, block.chillShatter, { kind: 'shatter' }));
    ev(sim, { kind: 'shatter', x: block.cx, y: block.cy });
  }
  const inVx = entry.vx || (sourceBall ? sourceBall.vx : 0);
  const inVy = entry.vy || (sourceBall ? sourceBall.vy : -BALL_SPEED);
  if (fx.explode) triggerExplosion(sim, block.cx, block.cy, fx.explode, block);
  if (fx.crumble && fx.crumble.dmg > 0) neighboursOf(sim, block).forEach(b => damageBlock(sim, b, fx.crumble.dmg, { kind: 'explosion' }));
  if (fx.dominoOnDeath) {
    const grid = sim.blockGrid;
    const rowOff = block.row * COLS;
    for (const dc of [-1, 1]) {
      const c = block.col + dc;
      if (c < 0 || c >= COLS) continue;
      const t = grid[rowOff + c];
      if (t && t.alive) damageBlock(sim, t, fx.dominoOnDeath.dmg, { kind: 'explosion' });
    }
  }
  if (fx.chainNearestOnDeath) {
    nearestBlocks(sim, block, fx.chainNearestOnDeath.targets, fx.chainNearestOnDeath.radius, block)
      .forEach(b => damageBlock(sim, b, fx.chainNearestOnDeath.dmg, { kind: 'zap' }));
    if (sim.enemies?.length) {
      const rad = fx.chainNearestOnDeath.radius;
      for (let i = 0; i < sim.enemies.length; i++) {
        const e = sim.enemies[i];
        if (!e.alive) continue;
        const dx = e.x - block.cx, dy = e.y - block.cy;
        const reach = rad + e.r * 0.5;
        if (dx * dx + dy * dy <= reach * reach) {
          ev(sim, { kind: 'zap', x: block.cx, y: block.cy, x2: e.x, y2: e.y });
          damageEnemy(sim, e, fx.chainNearestOnDeath.dmg, { kind: 'zap' });
        }
      }
    }
  }
  if (fx.solarOnDeath) {
    const blocks = sim.blocks;
    for (let i = 0; i < blocks.length; i++) {
      const b = blocks[i];
      if (b.alive && b.row === block.row) damageBlock(sim, b, fx.solarOnDeath.dmg, { kind: 'explosion' });
    }
    if (sim.enemies?.length) {
      const band = CELL * 0.65;
      for (let i = 0; i < sim.enemies.length; i++) {
        const e = sim.enemies[i];
        if (e.alive && Math.abs(e.y - block.cy) <= band + e.r) {
          damageEnemy(sim, e, fx.solarOnDeath.dmg, { kind: 'explosion' });
        }
      }
    }
  }
  if (fx.empOnDeath) {
    neighboursOf(sim, block).forEach(b => { if (b.def.fx.explode) { b.disabled = true; ev(sim, { kind: 'emp', x: b.cx, y: b.cy }); } });
  }
  if (fx.chillNeighboursOnDeath) neighboursOf(sim, block).forEach(b => { b.chillT = fx.chillNeighboursOnDeath.dur; b.chillBonus = fx.chillNeighboursOnDeath.bonus; });
  if (fx.chillRadiusOnDeath) {
    const cr = fx.chillRadiusOnDeath.radius;
    const crSq = cr * cr;
    const blocks = sim.blocks;
    for (let i = 0; i < blocks.length; i++) {
      const b = blocks[i];
      if (!b.alive) continue;
      const dx = b.cx - block.cx, dy = b.cy - block.cy;
      if (dx * dx + dy * dy <= crSq) {
        b.chillT = fx.chillRadiusOnDeath.dur;
        b.chillBonus = fx.chillRadiusOnDeath.bonus;
      }
    }
    if (sim.enemies?.length) {
      for (let i = 0; i < sim.enemies.length; i++) {
        const e = sim.enemies[i];
        if (!e.alive) continue;
        const dx = e.x - block.cx, dy = e.y - block.cy;
        const reach = cr + e.r * 0.5;
        if (dx * dx + dy * dy <= reach * reach) {
          e.chillT = Math.max(e.chillT, fx.chillRadiusOnDeath.dur);
          e.chillBonus = Math.max(e.chillBonus, fx.chillRadiusOnDeath.bonus);
        }
      }
    }
  }
  if (fx.igniteNeighboursOnDeath) neighboursOf(sim, block).forEach(b => { b.burnT = fx.igniteNeighboursOnDeath.dur; b.burnDps = fx.igniteNeighboursOnDeath.dps; });
  if (fx.acidSplashOnDeath) {
    const ar = fx.acidSplashOnDeath.radius;
    const arSq = ar * ar;
    const blocks = sim.blocks;
    for (let i = 0; i < blocks.length; i++) {
      const b = blocks[i];
      if (!b.alive) continue;
      const dx = b.cx - block.cx, dy = b.cy - block.cy;
      if (dx * dx + dy * dy <= arSq) damageBlock(sim, b, fx.acidSplashOnDeath.dmg, { kind: 'explosion' });
    }
    if (sim.enemies?.length) {
      for (let i = 0; i < sim.enemies.length; i++) {
        const e = sim.enemies[i];
        if (!e.alive) continue;
        const dx = e.x - block.cx, dy = e.y - block.cy;
        const reach = ar + e.r * 0.5;
        if (dx * dx + dy * dy <= reach * reach) {
          damageEnemy(sim, e, fx.acidSplashOnDeath.dmg, { kind: 'explosion' });
        }
      }
    }
  }
  if (fx.addBallsOnDeath) { sim.pending += fx.addBallsOnDeath; ev(sim, { kind: 'addBalls', x: block.cx, y: block.cy, n: fx.addBallsOnDeath }); }
  if (fx.spawnBallsOnDeath) burstSpawn(sim, block.cx, block.cy, inVx, inVy, fx.spawnBallsOnDeath, sourceBall);
  if (fx.spawnBlocksOnDeath) {
    const spots = [[-1, 0], [1, 0], [0, -1], [0, 1]];
    let made = 0;
    for (const [dc, dr] of spots) {
      if (made >= fx.spawnBlocksOnDeath.count) break;
      const c = block.col + dc, r = block.row + dr;
      if (c < 0 || c >= COLS || r < 0) continue;
      if (r >= sim.gridRows) {
        const extra = (r + 1 - sim.gridRows) * COLS;
        for (let k = 0; k < extra; k++) sim.blockGrid.push(null);
        sim.gridRows = r + 1;
      }
      const occ = sim.blockGrid[r * COLS + c];
      if (occ && occ.alive) continue;
      const nb = makeBlockInstance(sim, fx.spawnBlocksOnDeath.gid, c, r);
      nb.spawned = true;
      sim.blocks.push(nb);
      sim.blockGrid[r * COLS + c] = nb;
      sim.blockByUid.set(nb.uid, nb);
      sim.spawnedBlocks.push(nb);
      sim.totalDestructible++; made++;
      ev(sim, { kind: 'spawnBlock', x: nb.cx, y: nb.cy, gid: nb.gid });
    }
  }
  if (fx.chaosOnDeath) {
    const roll = sim.rng();
    if (roll < 0.4) triggerExplosion(sim, block.cx, block.cy, { r: 130, dmg: 3, mode: 'radius' }, block);
    else if (roll < 0.75) burstSpawn(sim, block.cx, block.cy, inVx, inVy, { n: 3, pattern: 'fan' }, sourceBall);
    else { sim.score += 500; ev(sim, { kind: 'bonusScore', x: block.cx, y: block.cy, n: 500 }); }
  }
}

function applyEnemyDeathEffects(sim, entry) {
  const { enemy, sourceBall } = entry;
  const fx = enemy.def.fx || {};
  const inVx = entry.vx || (sourceBall ? sourceBall.vx : 0);
  const inVy = entry.vy || (sourceBall ? sourceBall.vy : -BALL_SPEED);

  if (fx.explodeOnDeath) {
    const spec = fx.explodeOnDeath;
    triggerExplosion(sim, enemy.x, enemy.y, { r: spec.r, dmg: spec.dmg, mode: 'radius', noFalloff: false }, null);
    if (spec.burnDur && spec.burnDps) {
      const rSq = spec.r * spec.r;
      for (let i = 0; i < sim.blocks.length; i++) {
        const b = sim.blocks[i];
        if (!b.alive || b.utility) continue;
        const dx = b.cx - enemy.x, dy = b.cy - enemy.y;
        if (dx * dx + dy * dy <= rSq) {
          b.burnT = Math.max(b.burnT || 0, spec.burnDur);
          b.burnDps = Math.max(b.burnDps || 0, spec.burnDps + (b.def.fx.flammable ? 0.5 : 0));
        }
      }
      for (let i = 0; i < sim.enemies.length; i++) {
        const o = sim.enemies[i];
        if (!o.alive || o === enemy) continue;
        const dx = o.x - enemy.x, dy = o.y - enemy.y;
        if (dx * dx + dy * dy <= (spec.r + o.r * 0.5) * (spec.r + o.r * 0.5)) {
          o.burnT = Math.max(o.burnT || 0, spec.burnDur);
          o.burnDps = Math.max(o.burnDps || 0, spec.burnDps);
        }
      }
    }
  }

  if (fx.splitOnDeath && !enemy.isMini) {
    const sp = fx.splitOnDeath;
    const count = Math.min(sp.count || 2, Math.max(0, MAX_ENEMIES - sim.enemies.length));
    const speed = sp.childSpeed || 135;
    const spawnedMinis = [];
    for (let i = 0; i < count; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const clamped = sim.arena
        ? clampInsideArena(sim.arena, enemy.x + side * (sp.childR + 10), Math.min(ENEMY_MAX_Y - sp.childR, enemy.y), sp.childR)
        : { x: clamp(enemy.x + side * (sp.childR + 10), sp.childR + 8, FIELD_W - sp.childR - 8), y: Math.min(ENEMY_MAX_Y - sp.childR, enemy.y) };
      const ang = (side < 0 ? 155 : 25) * (Math.PI / 180);
      const child = makeEnemyInstance(sim, { type: enemy.typeId }, {
        isMini: true,
        r: sp.childR,
        hp: sp.childHp,
        shield: 0,
        armor: 0,
        score: sp.childScore,
        motion: 'roam',
        speed,
        x: clamped.x,
        y: clamped.y,
        startX: clamped.x,
        startY: clamped.y,
        vx: Math.cos(ang) * speed,
        vy: Math.sin(ang) * speed * (i % 2 === 0 ? -1 : 1),
      });
      sim.enemies.push(child);
      sim.enemyByUid.set(child.uid, child);
      sim.totalEnemies++;
      spawnedMinis.push(child);
    }
    ev(sim, { kind: 'enemySplit', x: enemy.x, y: enemy.y, count });
    if (sp.bonusBalls > 0) {
      const made = burstSpawn(sim, enemy.x, enemy.y, inVx, inVy, { n: sp.bonusBalls, pattern: 'fan' }, sourceBall);
      // Let newly birthed bonus balls exit past sibling Mini-Jellies cleanly instead of spawn-hitting them.
      for (const b of made) {
        for (const m of spawnedMinis) b.phaseThrough.add(m.uid);
      }
    }
  }
}

function processDeaths(sim) {
  let guard = 0;
  while ((sim.deathQueue.length > 0 || sim.enemyDeathQueue.length > 0) && guard++ < 64) {
    if (sim.deathQueue.length > 0) {
      const batch = sim.deathQueue.splice(0, sim.deathQueue.length);
      for (let i = 0; i < batch.length; i++) applyDeathEffects(sim, batch[i]);
    }
    if (sim.enemyDeathQueue.length > 0) {
      const eBatch = sim.enemyDeathQueue.splice(0, sim.enemyDeathQueue.length);
      for (let i = 0; i < eBatch.length; i++) applyEnemyDeathEffects(sim, eBatch[i]);
    }
  }
}

function applyOnHit(sim, block, ball, dmg) {
  const fx = block.def.fx;
  if (fx.igniteOnHit) { block.burnT = fx.igniteOnHit.dur; block.burnDps = fx.igniteOnHit.dps; }
  if (fx.poisonOnHit) { block.poisonT = fx.poisonOnHit.dur; block.poisonDps = Math.max(block.poisonDps || 0, fx.poisonOnHit.dps * Math.min(fx.poisonOnHit.stacks, 3)); }
  if (fx.acidOnHit) { block.acidT = fx.acidOnHit.dur; block.acidDps = fx.acidOnHit.dps; }
  if (fx.chainZapOnHit) {
    nearestBlocks(sim, block, fx.chainZapOnHit.targets, fx.chainZapOnHit.radius, block)
      .forEach(b => { ev(sim, { kind: 'zap', x: block.cx, y: block.cy, x2: b.cx, y2: b.cy }); damageBlock(sim, b, fx.chainZapOnHit.dmg, { kind: 'zap' }); });
    if (sim.enemies?.length) {
      const rad = fx.chainZapOnHit.radius;
      for (let i = 0; i < sim.enemies.length; i++) {
        const e = sim.enemies[i];
        if (!e.alive) continue;
        const dx = e.x - block.cx, dy = e.y - block.cy;
        const reach = rad + e.r * 0.5;
        if (dx * dx + dy * dy <= reach * reach) {
          ev(sim, { kind: 'zap', x: block.cx, y: block.cy, x2: e.x, y2: e.y });
          damageEnemy(sim, e, fx.chainZapOnHit.dmg, { kind: 'zap' });
        }
      }
    }
  }
  if (fx.spawnBallsOnHit && sim.rng() < (fx.spawnBallsOnHit.chance ?? 1)) {
    burstSpawn(sim, block.cx, block.cy, ball.vx, ball.vy, fx.spawnBallsOnHit, ball);
  }
  if (fx.chaosOnHit) {
    const roll = sim.rng();
    if (roll < 0.35) triggerExplosion(sim, block.cx, block.cy, { r: 115, dmg: 2, mode: 'radius' }, block);
    else if (roll < 0.65) burstSpawn(sim, block.cx, block.cy, ball.vx, ball.vy, { n: 2, pattern: 'fan' }, ball);
    else nearestBlocks(sim, block, 2, 200, block).forEach(b => damageBlock(sim, b, 2, { kind: 'zap' }));
  }
  if (fx.rainbowOnHit) {
    const mode = ['burn', 'poison', 'zap', 'chill'][block.cycleIdx % 4]; block.cycleIdx++;
    if (mode === 'burn') { block.burnT = 3; block.burnDps = 1; }
    else if (mode === 'poison') { block.poisonT = 4; block.poisonDps = 1; }
    else if (mode === 'chill') { block.chillT = 4; block.chillBonus = 2; }
    else nearestBlocks(sim, block, 2, 190, block).forEach(b => damageBlock(sim, b, 2, { kind: 'zap' }));
    ev(sim, { kind: 'rainbow', x: block.cx, y: block.cy, mode });
  }
}

// Ball-type on-hit effects (frost/ember/explosive/splitter). Runs after the
// block's own on-hit effects; deaths it causes are processed by the caller's
// processDeaths. Field checks make hand-made balls (tests) safe no-ops.
function applyBallOnHit(sim, block, ball) {
  if (ball.chillOnHit) {
    const applyChill = target => {
      target.chillT = Math.max(target.chillT || 0, ball.chillOnHit.dur);
      target.chillBonus = Math.max(target.chillBonus || 0, ball.chillOnHit.bonus || 0);
      if (ball.chillOnHit.shatterDmg) target.chillShatter = Math.max(target.chillShatter || 0, ball.chillOnHit.shatterDmg);
    };
    applyChill(block);
    if (ball.chillOnHit.r) {
      const cr = ball.chillOnHit.r;
      const crSq = cr * cr;
      const blocks = sim.blocks;
      for (let i = 0; i < blocks.length; i++) {
        const other = blocks[i];
        if (!other.alive || other.utility || other === block) continue;
        const dx = other.cx - block.cx, dy = other.cy - block.cy;
        if (dx * dx + dy * dy <= crSq) applyChill(other);
      }
      if (sim.enemies?.length) {
        for (let i = 0; i < sim.enemies.length; i++) {
          const e = sim.enemies[i];
          if (!e.alive) continue;
          const dx = e.x - block.cx, dy = e.y - block.cy;
          const reach = cr + e.r * 0.5;
          if (dx * dx + dy * dy <= reach * reach) {
            e.chillT = Math.max(e.chillT || 0, ball.chillOnHit.dur);
            e.chillBonus = Math.max(e.chillBonus || 0, ball.chillOnHit.bonus || 0);
          }
        }
      }
    }
  }
  if (ball.burnOnHit) {
    const flamBonus = block.def.fx.flammable ? 1 : 0;
    const baseDps = ball.burnOnHit.dps + flamBonus;
    const maxDps = (ball.burnOnHit.maxDps || ball.burnOnHit.dps) + flamBonus;
    block.burnT = Math.max(block.burnT || 0, ball.burnOnHit.dur);
    if (ball.burnOnHit.maxDps && block.burnDps > 0) {
      block.burnDps = Math.min(maxDps, block.burnDps + baseDps);
    } else {
      block.burnDps = Math.max(block.burnDps || 0, baseDps);
    }
    if (ball.burnOnHit.splashR && ball.burnOnHit.splashDps) {
      const rSq = ball.burnOnHit.splashR * ball.burnOnHit.splashR;
      const sDur = ball.burnOnHit.splashDur || ball.burnOnHit.dur;
      const sDpsBase = ball.burnOnHit.splashDps;
      const blocks = sim.blocks;
      for (let i = 0; i < blocks.length; i++) {
        const other = blocks[i];
        if (!other.alive || other.utility || other === block) continue;
        const dx = other.cx - block.cx, dy = other.cy - block.cy;
        if (dx * dx + dy * dy <= rSq) {
          other.burnT = Math.max(other.burnT || 0, sDur);
          other.burnDps = Math.max(other.burnDps || 0, sDpsBase + (other.def.fx.flammable ? 0.5 : 0));
        }
      }
      if (sim.enemies?.length) {
        const eSplashDur = sDur * 0.5;
        const eSplashDps = sDpsBase * 0.65;
        for (let i = 0; i < sim.enemies.length; i++) {
          const e = sim.enemies[i];
          if (!e.alive || e.shield > 0) continue;
          const dx = e.x - block.cx, dy = e.y - block.cy;
          const reach = ball.burnOnHit.splashR + e.r * 0.5;
          if (dx * dx + dy * dy <= reach * reach) {
            e.burnT = Math.max(e.burnT || 0, eSplashDur);
            e.burnDps = Math.max(e.burnDps || 0, eSplashDps);
          }
        }
      }
    }
  }
  if (ball.explodeOnHit && ball.explosionsLeft > 0) {
    ball.explosionsLeft--;
    if (ball.explosionsLeft <= 0) ball.explosionUsed = true;
    ev(sim, { kind: 'ballExplode', x: block.cx, y: block.cy });
    if (ball.explodeOnHit.selfDmg > 0 && block.alive) {
      damageBlock(sim, block, ball.explodeOnHit.selfDmg, { kind: 'explosion' });
    }
    triggerExplosion(sim, block.cx, block.cy,
      { r: ball.explodeOnHit.r, dmg: ball.explodeOnHit.dmg, mode: 'radius', noFalloff: !!ball.explodeOnHit.noFalloff }, block);
  }
  if (ball.splitOnHit && !ball.splitUsed) {
    ball.splitUsed = true;
    burstSpawn(sim, block.cx, block.cy, ball.vx, ball.vy,
      { n: ball.splitOnHit.n || 2, pattern: 'splitPair', childLife: ball.splitOnHit.childLife }, ball);
  }
}

function applyBallOnHitEnemy(sim, enemy, ball) {
  if (ball.chillOnHit) {
    const applyChill = target => {
      target.chillT = Math.max(target.chillT || 0, ball.chillOnHit.dur);
      target.chillBonus = Math.max(target.chillBonus || 0, ball.chillOnHit.bonus || 0);
    };
    applyChill(enemy);
    if (ball.chillOnHit.r) {
      const cr = ball.chillOnHit.r;
      const crSq = cr * cr;
      const blocks = sim.blocks;
      for (let i = 0; i < blocks.length; i++) {
        const b = blocks[i];
        if (!b.alive || b.utility) continue;
        const dx = b.cx - enemy.x, dy = b.cy - enemy.y;
        if (dx * dx + dy * dy <= crSq) applyChill(b);
      }
      const enemies = sim.enemies;
      for (let i = 0; i < enemies.length; i++) {
        const o = enemies[i];
        if (!o.alive || o === enemy) continue;
        const dx = o.x - enemy.x, dy = o.y - enemy.y;
        const reach = cr + o.r * 0.5;
        if (dx * dx + dy * dy <= reach * reach) applyChill(o);
      }
    }
  }
  if (ball.burnOnHit) {
    // Shielded moving enemies resist ignition; unshielded moving enemies shed
    // heat rapidly in flight (1.5s cap, 1.0/s base, 1.5/s max).
    if (!(enemy.shield > 0)) {
      const eDur = Math.min(1.5, ball.burnOnHit.dur * 0.5);
      const baseDps = Math.min(1.0, ball.burnOnHit.dps * 0.75);
      const maxDps = Math.min(1.5, (ball.burnOnHit.maxDps || ball.burnOnHit.dps) * 0.75);
      enemy.burnT = Math.max(enemy.burnT || 0, eDur);
      if (ball.burnOnHit.maxDps && enemy.burnDps > 0) {
        enemy.burnDps = Math.min(maxDps, enemy.burnDps + baseDps);
      } else {
        enemy.burnDps = Math.max(enemy.burnDps || 0, baseDps);
      }
    }
    if (ball.burnOnHit.splashR && ball.burnOnHit.splashDps) {
      const sR = ball.burnOnHit.splashR;
      const sRSq = sR * sR;
      const sDur = ball.burnOnHit.splashDur || ball.burnOnHit.dur;
      const sDps = ball.burnOnHit.splashDps;
      const blocks = sim.blocks;
      for (let i = 0; i < blocks.length; i++) {
        const b = blocks[i];
        if (!b.alive || b.utility) continue;
        const dx = b.cx - enemy.x, dy = b.cy - enemy.y;
        if (dx * dx + dy * dy <= sRSq) {
          b.burnT = Math.max(b.burnT || 0, sDur);
          b.burnDps = Math.max(b.burnDps || 0, sDps + (b.def.fx.flammable ? 0.5 : 0));
        }
      }
      const eSplashDur = sDur * 0.5;
      const eSplashDps = sDps * 0.65;
      const enemies = sim.enemies;
      for (let i = 0; i < enemies.length; i++) {
        const o = enemies[i];
        if (!o.alive || o === enemy || o.shield > 0) continue;
        const dx = o.x - enemy.x, dy = o.y - enemy.y;
        const reach = sR + o.r * 0.5;
        if (dx * dx + dy * dy <= reach * reach) {
          o.burnT = Math.max(o.burnT || 0, eSplashDur);
          o.burnDps = Math.max(o.burnDps || 0, eSplashDps);
        }
      }
    }
  }
  if (ball.explodeOnHit && ball.explosionsLeft > 0) {
    ball.explosionsLeft--;
    if (ball.explosionsLeft <= 0) ball.explosionUsed = true;
    ev(sim, { kind: 'ballExplode', x: enemy.x, y: enemy.y });
    if (ball.explodeOnHit.selfDmg > 0 && enemy.alive) {
      damageEnemy(sim, enemy, ball.explodeOnHit.selfDmg, { kind: 'explosion' });
    }
    triggerExplosion(sim, enemy.x, enemy.y,
      { r: ball.explodeOnHit.r, dmg: ball.explodeOnHit.dmg, mode: 'radius', noFalloff: !!ball.explodeOnHit.noFalloff }, null, enemy);
  }
  if (ball.splitOnHit && !ball.splitUsed) {
    ball.splitUsed = true;
    burstSpawn(sim, enemy.x, enemy.y, ball.vx, ball.vy,
      { n: ball.splitOnHit.n || 2, pattern: 'splitPair', childLife: ball.splitOnHit.childLife }, ball);
  }
}

function circleHitsRect(ball, b, r = BALL_R) {
  const cx = clamp(ball.x, b.x, b.x + b.w), cy = clamp(ball.y, b.y, b.y + b.h);
  const dx = ball.x - cx, dy = ball.y - cy;
  return dx * dx + dy * dy < r * r;
}

function portalPair(sim, block) {
  const list = sim.portalsByGid.get(block.gid);
  if (!list) return null;
  for (let i = 0; i < list.length; i++) {
    const b = list[i];
    if (b.alive && b.uid !== block.uid) return b;
  }
  return null;
}
function portalExitVel(sim, mode, ball) {
  // Every exit transform preserves the incoming angle structure (rotations /
  // reflections of the velocity) — no portal ever forces a cardinal direction.
  switch (mode) {
    case 'rotate-35': return rotateVec(ball.vx, ball.vy, -35);
    case 'rotate35': return rotateVec(ball.vx, ball.vy, 35);
    case 'rotate-70': return rotateVec(ball.vx, ball.vy, -70);
    case 'rotate70': return rotateVec(ball.vx, ball.vy, 70);
    case 'reverse': return { vx: -ball.vx, vy: -ball.vy };
    case 'rotate90': return rotateVec(ball.vx, ball.vy, 90);
    case 'mirrorX': return { vx: -ball.vx, vy: ball.vy };
    case 'mirrorY': return { vx: ball.vx, vy: -ball.vy };
    case 'chaos': { const degs = [-160, -120, -80, -50, 50, 80, 120, 160]; return rotateVec(ball.vx, ball.vy, degs[Math.floor(sim.rng() * degs.length)]); }
    default: return { vx: ball.vx, vy: ball.vy };
  }
}

function triggerPortal(sim, block, ball) {
  const cd = ball.portalCd.get(block.uid) || 0;
  if (sim.time < cd) return;
  const pair = portalPair(sim, block);
  if (!pair) return;
  const v = portalExitVel(sim, block.def.fx.portal.mode, ball);
  const sp = Math.hypot(ball.vx, ball.vy);
  const R = ball.r || BALL_R;
  const ux = v.vx / (Math.hypot(v.vx, v.vy) || 1), uy = v.vy / (Math.hypot(v.vx, v.vy) || 1);
  // Place the ball fully OUTSIDE the exit portal's rect (not just past centre),
  // otherwise a vertical pair immediately re-triggers / loops in place.
  let tExit = Infinity;
  if (Math.abs(ux) > 1e-6) tExit = Math.min(tExit, (pair.w / 2 + R + 3) / Math.abs(ux));
  if (Math.abs(uy) > 1e-6) tExit = Math.min(tExit, (pair.h / 2 + R + 3) / Math.abs(uy));
  const clamped = sim.arena
    ? clampInsideArena(sim.arena, pair.cx + ux * tExit, pair.cy + uy * tExit, R)
    : { x: clamp(pair.cx + ux * tExit, R, FIELD_W - R), y: clamp(pair.cy + uy * tExit, BALL_R, FIELD_H + 40) };
  ball.x = clamped.x;
  ball.y = clamped.y;
  setBallVel(ball, ux * sp, uy * sp);
  ball.justBounced = true; // teleports count toward the anti-vertical-loop streak
  ball.portalCd.set(block.uid, sim.time + 0.65);
  ball.portalCd.set(pair.uid, sim.time + 0.65);
  ev(sim, { kind: 'portal', x: block.cx, y: block.cy, x2: pair.cx, y2: pair.cy });
}

function triggerGate(sim, block, ball) {
  if (ball.gateHits.has(block.uid)) return;
  ball.gateHits.add(block.uid);
  const g = block.def.fx.gate;
  ev(sim, { kind: 'gate', x: block.cx, y: block.cy, mode: g.mode });
  const clone = (vx, vy, ox = 0, oy = 0) => {
    // Clones keep the source ball's type (radius/effects) and total bonus;
    // one-shot effects already spent stay spent so gates can't re-arm them.
    const clamped = sim.arena
      ? clampInsideArena(sim.arena, ball.x + ox, ball.y + oy, ball.r || BALL_R)
      : { x: ball.x + ox, y: ball.y + oy };
    const c = spawnBall(sim, clamped.x, clamped.y, vx, vy,
      { dmgBonus: ball.dmgBonus || 0, speedFactor: ball.speedFactor, typeId: ball.typeId });
    if (c) {
      c.splitUsed = true; // prevent pre-split Splitter cloning exploit through gates
      c.explosionUsed = !!ball.explosionUsed;
      c.explosionsLeft = ball.explosionsLeft || 0;
    }
    return c;
  };
  if (g.mode === 'clone') {
    if (g.count >= 2) clone(ball.vx, ball.vy, 16, 0);
    if (g.count >= 3) { const r = rotateVec(ball.vx, ball.vy, 18); clone(r.vx, r.vy, -16, 0); }
  } else if (g.mode === 'mirror') clone(-ball.vx, ball.vy, 16, 0);
  else if (g.mode === 'rotate') {
    const a = rotateVec(ball.vx, ball.vy, g.spread || 35), b = rotateVec(ball.vx, ball.vy, -(g.spread || 35));
    clone(a.vx, a.vy, 12, 0); clone(b.vx, b.vy, -12, 0);
  } else if (g.mode === 'amplify') {
    ball.dmgBonus = Math.min(6, ball.dmgBonus + (g.dmgBonus || 1));
  } else if (g.mode === 'slow') {
    ball.speedFactor = clamp(ball.speedFactor * (g.factor || 0.75), 0.45, 1.9); normBall(ball);
  } else if (g.mode === 'turbo') {
    ball.speedFactor = clamp(ball.speedFactor * (g.factor || 1.3), 0.45, 1.9); normBall(ball);
  } else if (g.mode === 'perpendicular') {
    const a = rotateVec(ball.vx, ball.vy, 90), b = rotateVec(ball.vx, ball.vy, -90);
    clone(a.vx, a.vy, 14, 0); clone(b.vx, b.vy, -14, 0);
  } else if (g.mode === 'prism') clone(ball.vy, ball.vx, 14, 0);
}

// Guarantee the exit velocity points AWAY from the block face that was hit.
// Without this, a deflector whose exit points into itself (e.g. "Up" hit from
// below) re-collides every substep and the ball sticks/jitters in place forever.
function separateExit(ball, normal) {
  let nx = normal.x, ny = normal.y;
  const nl = Math.hypot(nx, ny);
  if (!nl) return;
  nx /= nl; ny /= nl;
  const sp = Math.hypot(ball.vx, ball.vy) || BALL_SPEED;
  let ux = ball.vx / sp, uy = ball.vy / sp;
  let d = ux * nx + uy * ny;
  if (d < 0.3) {
    // Reflect the into-block component, then bias away from the face.
    ux -= 2 * d * nx; uy -= 2 * d * ny;
    ux += nx * 0.3; uy += ny * 0.3;
    const m = Math.hypot(ux, uy) || 1;
    setBallVel(ball, (ux / m) * sp, (uy / m) * sp);
  }
}

function reflectFor(sim, block, ball, normal) {
  const fx = block.def.fx;
  ball.bounces++;
  ball.justBounced = true;
  if (ball.bounces > 260) { ball.dead = true; ev(sim, { kind: 'ballFade', x: ball.x, y: ball.y }); return; }
  if (fx.plane || fx.cyclePlane || fx.randomPlane || fx.retroreflect) {
    // True planar reflection: angle-in = angle-out across the surface plane.
    // plane.deg = surface line angle from horizontal. Retroreflector uses the
    // incoming direction itself as the plane normal (corner-cube behaviour).
    let nx, ny;
    if (fx.retroreflect) {
      const m = Math.hypot(ball.vx, ball.vy) || 1;
      nx = -ball.vx / m; ny = -ball.vy / m;
    } else {
      let deg;
      if (fx.plane) deg = fx.plane.deg;
      else if (fx.cyclePlane) { deg = fx.cyclePlane.angles[block.cycleIdx % fx.cyclePlane.angles.length]; block.cycleIdx++; }
      else deg = 10 + sim.rng() * 70; // randomPlane: 10..80°
      const rad = (deg * Math.PI) / 180;
      nx = -Math.sin(rad); ny = Math.cos(rad);
    }
    const d = ball.vx * nx + ball.vy * ny;
    setBallVel(ball, ball.vx - 2 * d * nx, ball.vy - 2 * d * ny);
    // Separation safety for back-face hits (reflection would re-enter the tile).
    separateExit(ball, normal);
    const pl = fx.plane;
    if (pl && pl.speedMul) { ball.speedFactor = clamp(ball.speedFactor * pl.speedMul, 0.45, 2); normBall(ball); }
    if (pl && pl.dmgBonus) ball.dmgBonus = Math.min(6, ball.dmgBonus + pl.dmgBonus);
  } else {
    if (normal.x !== 0) ball.vx = -ball.vx;
    if (normal.y !== 0) ball.vy = -ball.vy;
    normBall(ball);
  }
  if (fx.onHitReturnBonus) ball.dmgBonus = Math.min(6, ball.dmgBonus + fx.onHitReturnBonus);
  if (fx.onHitSpeed) { ball.speedFactor = clamp(ball.speedFactor * fx.onHitSpeed.factor, 0.45, 2); normBall(ball); }
  ev(sim, { kind: 'bounce', x: ball.x, y: ball.y });
}

function processBallBlockCandidate(sim, ball, b, prevX, prevY, R) {
  if (!b.alive) return false;
  const fx = b.def.fx;
  if (fx.gate) { if (circleHitsRect(ball, b, R)) triggerGate(sim, b, ball); return false; }
  if (fx.portal) { if (circleHitsRect(ball, b, R)) triggerPortal(sim, b, ball); return false; }
  if (!circleHitsRect(ball, b, R)) return false;

  // Piercing first-touch: damage, pass through.
  if (fx.pierce && !ball.pierced.has(b.uid)) {
    ball.pierced.add(b.uid);
    if ((ball.pierceLimit || 0) > 0 && ball.phaseThrough) ball.phaseThrough.add(b.uid);
    const preVx = ball.vx, preVy = ball.vy;
    damageBlock(sim, b, 1 + (ball.dmgBonus || 0), { kind: 'hit', sourceBall: ball, vx: preVx, vy: preVy });
    applyBallOnHit(sim, b, ball);
    return false;
  }
  // Piercer balls phase through their first N destructible blocks
  // (mirrors and still-locked blocks still bounce them).
  if ((ball.pierceLimit || 0) > 0 && !ball.pierced.has(b.uid) && ball.pierced.size < ball.pierceLimit
    && !b.utility && !(b.locked && !sim.unlocked)) {
    ball.pierced.add(b.uid);
    if (ball.phaseThrough) ball.phaseThrough.add(b.uid);
    const preVx = ball.vx, preVy = ball.vy;
    damageBlock(sim, b, 1 + (ball.dmgBonus || 0), { kind: 'hit', sourceBall: ball, vx: preVx, vy: preVy });
    applyBallOnHit(sim, b, ball);
    processDeaths(sim);
    return false;
  }
  // Still inside a tile this piercer phased through: keep flying straight
  // (without this the next substep's normal collision bounces it back out).
  if (ball.phaseThrough && ball.phaseThrough.has(b.uid)) return false;
  // Collision normal from previous position vs expanded rect.
  const ex0 = b.x - R, ex1 = b.x + b.w + R, ey0 = b.y - R, ey1 = b.y + b.h + R;
  let nx = 0, ny = 0;
  const fromLeft = prevX <= ex0, fromRight = prevX >= ex1, fromTop = prevY <= ey0, fromBottom = prevY >= ey1;
  if ((fromLeft || fromRight) && (fromTop || fromBottom)) { nx = fromLeft ? -1 : 1; ny = fromTop ? -1 : 1; }
  else if (fromLeft) nx = -1; else if (fromRight) nx = 1;
  else if (fromTop) ny = -1; else if (fromBottom) ny = 1;
  else {
    const cxp = clamp(ball.x, b.x, b.x + b.w), cyp = clamp(ball.y, b.y, b.y + b.h);
    const dx = ball.x - cxp, dy = ball.y - cyp;
    if (Math.abs(dx) > Math.abs(dy)) nx = Math.sign(dx) || 1; else ny = Math.sign(dy) || 1;
  }
  // Push out.
  if (nx < 0) ball.x = ex0; else if (nx > 0) ball.x = ex1;
  if (ny < 0) ball.y = ey0; else if (ny > 0) ball.y = ey1;
  if (fromLeft && !fromTop && !fromBottom) ball.x = ex0;
  if (fromRight && !fromTop && !fromBottom) ball.x = ex1;
  if (fromTop && !fromLeft && !fromRight) ball.y = ey0;
  if (fromBottom && !fromLeft && !fromRight) ball.y = ey1;

  const isUtilitySolid = b.utility; // mirrors/deflectors take no damage
  const preVx = ball.vx, preVy = ball.vy;
  reflectFor(sim, b, ball, { x: nx, y: ny });
  if (!isUtilitySolid) {
    b.hitCount++;
    const dmg = 1 + (ball.dmgBonus || 0);
    damageBlock(sim, b, dmg, { kind: 'hit', sourceBall: ball, vx: preVx, vy: preVy });
    applyOnHit(sim, b, ball, dmg);
    applyBallOnHit(sim, b, ball);
  } else {
    ev(sim, { kind: 'deflectHit', x: b.cx, y: b.cy, gid: b.gid });
  }
  processDeaths(sim);
  return true;
}

function stepBall(sim, ball, h) {
  const R = ball.r || BALL_R;
  const prevX = ball.x, prevY = ball.y;
  ball.x += ball.vx * h; ball.y += ball.vy * h;
  const wall = resolveArenaWalls(sim.arena || getShape(), ball, prevX, prevY, R);
  if (wall.hit) {
    normBall(ball);
    ball.bounces++;
    ball.justBounced = true;
    ev(sim, { kind: 'wallBounce', x: ball.x, y: ball.y });
  }

  // Forget tiles or enemies a piercer/phased ball has finished passing through.
  if (ball.phaseThrough && ball.phaseThrough.size) {
    for (const uid of ball.phaseThrough) {
      const b = sim.blockByUid.get(uid);
      if (b) {
        if (!b.alive || !circleHitsRect(ball, b, R)) ball.phaseThrough.delete(uid);
        continue;
      }
      const e = sim.enemyByUid?.get(uid);
      if (!e || !e.alive) { ball.phaseThrough.delete(uid); continue; }
      const ddx = ball.x - e.x, ddy = ball.y - e.y, minD = R + e.r;
      if (ddx * ddx + ddy * ddy >= minD * minD) ball.phaseThrough.delete(uid);
    }
  }

  let hitSolid = false;
  let minIdx = -1;
  let gridPasses = 0;
  while (!hitSolid && gridPasses++ < 4) {
    let teleported = false;
    if (ball.y + R >= GRID_TOP && ball.y - R <= GRID_TOP + sim.gridRows * CELL) {
      const c0 = clamp(Math.floor((ball.x - R) / CELL), 0, COLS - 1);
      const c1 = clamp(Math.floor((ball.x + R) / CELL), 0, COLS - 1);
      const r0 = clamp(Math.floor((ball.y - R - GRID_TOP) / CELL), 0, sim.gridRows - 1);
      const r1 = clamp(Math.floor((ball.y + R - GRID_TOP) / CELL), 0, sim.gridRows - 1);
      const grid = sim.blockGrid;
      outer: for (let r = r0; r <= r1; r++) {
        const rowOff = r * COLS;
        for (let c = c0; c <= c1; c++) {
          const idx = rowOff + c;
          if (idx <= minIdx) continue;
          const b = grid[idx];
          if (!b || !b.alive || b.spawned) continue;
          const bx0 = ball.x, by0 = ball.y;
          if (processBallBlockCandidate(sim, ball, b, prevX, prevY, R)) {
            hitSolid = true;
            break outer;
          }
          if (ball.x !== bx0 || ball.y !== by0) {
            minIdx = idx;
            teleported = true;
            break outer;
          }
        }
      }
    }
    if (!teleported) break;
  }
  if (!hitSolid && sim.spawnedBlocks.length > 0) {
    const sp = sim.spawnedBlocks;
    for (let i = 0; i < sp.length; i++) {
      const b = sp[i];
      if (!b.alive) continue;
      if (processBallBlockCandidate(sim, ball, b, prevX, prevY, R)) { hitSolid = true; break; }
    }
  }

  // Ball-vs-moving-enemy circle collision.
  if (!hitSolid && sim.enemies && sim.enemies.length > 0) {
    const enemies = sim.enemies;
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i];
      if (!e.alive) continue;
      const dx = ball.x - e.x;
      const dy = ball.y - e.y;
      const minD = R + e.r;
      const distSq = dx * dx + dy * dy;
      if (distSq >= minD * minD) continue;
      if (isEnemyPhasedOff(e, sim.time)) {
        if (ball.phaseThrough && !ball.phaseThrough.has(e.uid)) {
          ball.phaseThrough.add(e.uid);
          ev(sim, { kind: 'enemyPhased', x: e.x, y: e.y, typeId: e.typeId });
        }
        continue;
      }
      if (ball.phaseThrough && ball.phaseThrough.has(e.uid)) continue;
      const preVx = ball.vx, preVy = ball.vy;
      // Piercer balls pass through unshielded enemies (counting toward pierceLimit).
      if ((ball.pierceLimit || 0) > 0 && !ball.pierced.has(e.uid) && ball.pierced.size < ball.pierceLimit && !(e.shield > 0)) {
        ball.pierced.add(e.uid);
        if (ball.phaseThrough) ball.phaseThrough.add(e.uid);
        const enemyDmgBonus = ball.armorPierce ? Math.min(1, ball.dmgBonus || 0) : (ball.dmgBonus || 0);
      damageEnemy(sim, e, 1 + enemyDmgBonus, { kind: 'hit', sourceBall: ball, vx: preVx, vy: preVy });
        applyBallOnHitEnemy(sim, e, ball);
        tryEnemyBlink(sim, e);
        processDeaths(sim);
        continue;
      }
      const dist = Math.sqrt(distSq) || 1;
      const nx = distSq > 1e-6 ? dx / dist : 0;
      const ny = distSq > 1e-6 ? dy / dist : 1;
      const pushX = e.x + nx * (minD + 0.5);
      const pushY = e.y + ny * (minD + 0.5);
      const clamped = sim.arena ? clampInsideArena(sim.arena, pushX, pushY, R) : { x: pushX, y: pushY };
      ball.x = clamped.x;
      ball.y = clamped.y;
      const vn = ball.vx * nx + ball.vy * ny;
      if (vn < 0) {
        ball.vx -= 2 * vn * nx;
        ball.vy -= 2 * vn * ny;
      } else {
        ball.vx = nx * BALL_SPEED;
        ball.vy = ny * BALL_SPEED;
      }
      normBall(ball);
      ball.bounces++;
      ball.justBounced = true;
      if (ball.bounces > 260) { ball.dead = true; ev(sim, { kind: 'ballFade', x: ball.x, y: ball.y }); break; }
      const enemyDmgBonus = ball.armorPierce ? Math.min(1, ball.dmgBonus || 0) : (ball.dmgBonus || 0);
      damageEnemy(sim, e, 1 + enemyDmgBonus, { kind: 'hit', sourceBall: ball, vx: preVx, vy: preVy });
      applyBallOnHitEnemy(sim, e, ball);
      tryEnemyBlink(sim, e);
      processDeaths(sim);
      hitSolid = true;
      break;
    }
  }

  // Anti-trap: consecutive near-vertical bounces (wall↔block lanes, portal
  // columns, deflector↔top-wall loops) tilt the ball out of the loop so it
  // "proceeds somewhere" instead of jumping in place until a cap kills it.
  if (ball.justBounced) {
    ball.justBounced = false;
    const sp = Math.hypot(ball.vx, ball.vy) || BALL_SPEED;
    const ax = Math.abs(ball.vx) / sp;
    // Escalating nudge: a perfectly vertical rebound (ax<0.06) is tilted 4°
    // on the FIRST bounce and 9° more on the next — loops break immediately
    // instead of after several visible up/down jumps. Specular bounces with
    // a healthy horizontal component are never touched.
    if (ax < 0.14) ball.vertStreak = (ball.vertStreak || 0) + 1; else ball.vertStreak = 0;
    let tilt = 0;
    if (ax < 0.06) tilt = ball.vertStreak >= 2 ? 9 : 4;
    else if (ball.vertStreak >= 2) tilt = 9;
    if (tilt) {
      const dir = ball.bounces % 2 ? 1 : -1;
      const r = rotateVec(ball.vx, ball.vy, dir * tilt);
      setBallVel(ball, r.vx, r.vy);
      if (ball.vertStreak >= 2) ball.vertStreak = 0;
      ev(sim, { kind: 'unstick', x: ball.x, y: ball.y });
    }
  }
}

function tryEnemyBlink(sim, e) {
  if (!e.alive || !e.def.fx.blinkOnHit || sim.time < e.blinkCd) return;
  const ox = e.x, oy = e.y;
  const bDist = e.def.fx.blinkOnHit.dist || 38;
  const targetX = clamp(e.x + (e.dir || 1) * bDist, e.minX, e.maxX);
  const bc = sim.arena ? clampInsideArena(sim.arena, targetX, e.y, e.r) : { x: targetX, y: e.y };
  if (!enemyOverlapsBlockGrid(sim, bc.x, bc.y, e.r)) {
    e.x = bc.x;
    e.y = Math.min(ENEMY_MAX_Y - e.r, bc.y);
    e.blinkCd = sim.time + 0.45;
    ev(sim, { kind: 'enemyBlink', x: ox, y: oy, x2: e.x, y2: e.y, typeId: e.typeId });
  }
}

function enemyOverlapsBlockGrid(sim, px, py, r) {
  const rSq = r * r;
  if (py + r >= GRID_TOP && py - r <= GRID_TOP + sim.gridRows * CELL) {
    const c0 = clamp(Math.floor((px - r) / CELL), 0, COLS - 1);
    const c1 = clamp(Math.floor((px + r) / CELL), 0, COLS - 1);
    const r0 = clamp(Math.floor((py - r - GRID_TOP) / CELL), 0, sim.gridRows - 1);
    const r1 = clamp(Math.floor((py + r - GRID_TOP) / CELL), 0, sim.gridRows - 1);
    const grid = sim.blockGrid;
    for (let row = r0; row <= r1; row++) {
      const rowOff = row * COLS;
      for (let col = c0; col <= c1; col++) {
        const b = grid[rowOff + col];
        if (!b || !b.alive || b.spawned || b.def.fx.gate || b.def.fx.portal) continue;
        const cx = clamp(px, b.x, b.x + b.w);
        const cy = clamp(py, b.y, b.y + b.h);
        const dx = px - cx, dy = py - cy;
        if (dx * dx + dy * dy < rSq) return b;
      }
    }
  }
  const sp = sim.spawnedBlocks;
  if (sp && sp.length > 0) {
    for (let i = 0; i < sp.length; i++) {
      const b = sp[i];
      if (!b.alive || b.def.fx.gate || b.def.fx.portal) continue;
      const cx = clamp(px, b.x, b.x + b.w);
      const cy = clamp(py, b.y, b.y + b.h);
      const dx = px - cx, dy = py - cy;
      if (dx * dx + dy * dy < rSq) return b;
    }
  }
  return null;
}

function enemyOverlapsBlock(blocksOrCollider, px, py, r) {
  if (!blocksOrCollider) return null;
  if (blocksOrCollider.blockGrid) return enemyOverlapsBlockGrid(blocksOrCollider, px, py, r);
  let blocks = blocksOrCollider;
  if (!Array.isArray(blocksOrCollider)) {
    if (py + r < blocksOrCollider.minY || py - r > blocksOrCollider.maxY) return null;
    blocks = blocksOrCollider.blocks;
  }
  const rSq = r * r;
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    if (!b.alive || b.def.fx.gate || b.def.fx.portal) continue;
    const cx = clamp(px, b.x, b.x + b.w);
    const cy = clamp(py, b.y, b.y + b.h);
    const dx = px - cx, dy = py - cy;
    if (dx * dx + dy * dy < rSq) return b;
  }
  return null;
}

function stepEnemyKinematic(e, dt, arena, blocks) {
  const effDt = e.chillT > 0 ? dt * 0.55 : dt;
  e.patrolT += effDt;
  if (e.motion === 'orbit') {
    const a = e.phase + e.patrolT * (e.omega ?? 1.2);
    const nx = e.startX + Math.cos(a) * (e.rx ?? 76);
    const ny = Math.min(ENEMY_MAX_Y - e.r, e.startY + Math.sin(a) * (e.ry ?? 44));
    e.vx = effDt > 0 ? (nx - e.x) / effDt : 0;
    e.vy = effDt > 0 ? (ny - e.y) / effDt : 0;
    e.x = nx; e.y = ny;
  } else if (e.motion === 'figure8') {
    const a = e.phase + e.patrolT * (e.omega ?? 0.85);
    const nx = e.startX + Math.sin(a) * (e.rx ?? 90);
    const ny = Math.min(ENEMY_MAX_Y - e.r, e.startY + Math.sin(2 * a) * (e.ry ?? 34));
    e.vx = effDt > 0 ? (nx - e.x) / effDt : 0;
    e.vy = effDt > 0 ? (ny - e.y) / effDt : 0;
    e.x = nx; e.y = ny;
  } else if (e.motion === 'wave') {
    const speed = Math.abs(e.speed ?? 105);
    const prevX = e.x;
    let nx = e.x + (e.dir || 1) * speed * effDt;
    if (nx <= e.minX) { nx = e.minX; e.dir = 1; }
    else if (nx >= e.maxX) { nx = e.maxX; e.dir = -1; }
    const ny = clamp(e.startY + Math.sin(e.phase + e.patrolT * (e.freq || 2.4)) * (e.ampY || 22), e.minY, e.maxY);
    if (blocks && enemyOverlapsBlock(blocks, nx, ny, e.r)) {
      e.dir = -(e.dir || 1);
      nx = prevX;
    }
    let cx = nx, cy = ny;
    if (arena && !isInsideSafeArena(arena, nx, ny, e.r + 0.5)) {
      const clamped = clampInsideArena(arena, nx, ny, e.r);
      if (Math.abs(clamped.x - nx) > 0.5) e.dir = -(e.dir || 1);
      cx = clamped.x; cy = clamped.y;
    }
    e.vx = (e.dir || 1) * speed;
    e.vy = effDt > 0 ? (cy - e.y) / effDt : 0;
    e.x = cx;
    e.y = Math.min(ENEMY_MAX_Y - e.r, cy);
  } else if (e.motion === 'roam') {
    const prevX = e.x, prevY = e.y;
    e.x += e.vx * effDt;
    e.y += e.vy * effDt;
    if (arena) {
      const wall = resolveArenaWalls(arena, e, prevX, prevY, e.r);
      if (wall.hit) {
        const sp = e.speed || 115;
        const m = Math.hypot(e.vx, e.vy) || 1;
        e.vx = (e.vx / m) * sp;
        e.vy = (e.vy / m) * sp;
      }
    }
    if (e.y < e.minY) { e.y = e.minY; e.vy = Math.abs(e.vy); }
    if (e.y > e.maxY) { e.y = e.maxY; e.vy = -Math.abs(e.vy); }
    if (blocks) {
      const hitB = enemyOverlapsBlock(blocks, e.x, e.y, e.r);
      if (hitB) {
        const cx = clamp(e.x, hitB.x, hitB.x + hitB.w);
        const cy = clamp(e.y, hitB.y, hitB.y + hitB.h);
        const dx = e.x - cx, dy = e.y - cy;
        if (Math.abs(dx) > Math.abs(dy)) e.vx = (dx >= 0 ? 1 : -1) * Math.abs(e.vx);
        else e.vy = (dy >= 0 ? 1 : -1) * Math.abs(e.vy);
        e.x = prevX; e.y = prevY;
      }
    }
    e.y = Math.min(ENEMY_MAX_Y - e.r, e.y);
  } else {
    // patrol
    const speed = Math.abs(e.speed || 125);
    const prevX = e.x;
    let nx = e.x + (e.dir || 1) * speed * effDt;
    if (nx <= e.minX) { nx = e.minX; e.dir = 1; }
    else if (nx >= e.maxX) { nx = e.maxX; e.dir = -1; }
    const ny = clamp(e.startY + Math.sin(e.patrolT * 1.8 + e.phase) * (e.ampY || 0), e.minY, e.maxY);
    if (blocks && enemyOverlapsBlock(blocks, nx, ny, e.r)) {
      e.dir = -(e.dir || 1);
      nx = prevX;
    }
    let cx = nx, cy = ny;
    if (arena && !isInsideSafeArena(arena, nx, ny, e.r + 0.5)) {
      const clamped = clampInsideArena(arena, nx, ny, e.r);
      if (Math.abs(clamped.x - nx) > 0.5) e.dir = -(e.dir || 1);
      cx = clamped.x; cy = clamped.y;
    }
    e.vx = (e.dir || 1) * speed;
    e.vy = effDt > 0 ? (cy - e.y) / effDt : 0;
    e.x = cx;
    e.y = Math.min(ENEMY_MAX_Y - e.r, cy);
  }
  if (Math.abs(e.vx) > 2) e.facing = e.vx < 0 ? -1 : 1;
}

function stepEnemies(sim, dt) {
  const enemies = sim.enemies;
  if (!enemies || !enemies.length) return;
  const arena = sim.arena || getShape();
  for (let i = 0; i < enemies.length; i++) {
    const e = enemies[i];
    if (!e.alive) continue;
    stepEnemyKinematic(e, dt, arena, sim);
  }
}

function tickStatusesAndPulses(sim, dt) {
  for (const b of sim.blocks) {
    if (!b.alive) continue;
    if (b.flashT > 0) b.flashT -= dt;
    if (b.chillT > 0) { b.chillT -= dt; if (b.chillT <= 0) b.chillShatter = 0; }
    let dps = 0;
    if (b.burnT > 0) { b.burnT -= dt; dps += b.burnDps; }
    if (b.poisonT > 0) { b.poisonT -= dt; dps += b.poisonDps; }
    if (b.acidT > 0) { b.acidT -= dt; dps += b.acidDps; }
    if (dps > 0 && !b.utility) damageBlock(sim, b, dps * dt, { kind: 'status' });
    if (b.def.fx.timedPulse && sim.time >= b.nextPulseAt && sim.phase === 'firing') {
      b.nextPulseAt = sim.time + b.def.fx.timedPulse.every;
      const p = b.def.fx.timedPulse;
      ev(sim, { kind: 'pulse', x: b.cx, y: b.cy, r: p.radius });
      if (p.mode === 'radius') {
        const pr = p.radius;
        const prSq = pr * pr;
        const blocks = sim.blocks;
        for (let bi = 0; bi < blocks.length; bi++) {
          const t = blocks[bi];
          if (!t.alive || t.utility || t === b) continue;
          const dx = t.cx - b.cx, dy = t.cy - b.cy;
          if (dx * dx + dy * dy <= prSq) damageBlock(sim, t, p.dmg, { kind: 'explosion' });
        }
        if (sim.enemies?.length) {
          for (let ei = 0; ei < sim.enemies.length; ei++) {
            const e = sim.enemies[ei];
            if (!e.alive) continue;
            const dx = e.x - b.cx, dy = e.y - b.cy;
            const reach = pr + e.r * 0.5;
            if (dx * dx + dy * dy <= reach * reach) damageEnemy(sim, e, p.dmg, { kind: 'explosion' });
          }
        }
      }
    }
    if (b.def.fx.regen && b.alive && !b.utility && b.hp > 0 && b.hp < b.maxHp) {
      const r = b.def.fx.regen;
      if (sim.time - b.lastHitT > r.delay) {
        b._regenAcc = (b._regenAcc || 0) + dt;
        if (b._regenAcc >= r.every) { b._regenAcc = 0; b.hp = Math.min(b.maxHp, b.hp + r.rate); ev(sim, { kind: 'regen', x: b.cx, y: b.cy }); }
      } else b._regenAcc = 0;
    }
  }
  if (sim.enemies?.length) {
    for (let i = 0; i < sim.enemies.length; i++) {
      const e = sim.enemies[i];
      if (!e.alive) continue;
      if (e.flashT > 0) e.flashT -= dt;
      if (e.wobbleT > 0) e.wobbleT -= dt;
      if (e.chillT > 0) e.chillT -= dt;
      let dps = 0;
      if (e.burnT > 0) { e.burnT -= dt; dps += e.burnDps; }
      if (e.poisonT > 0) { e.poisonT -= dt; dps += e.poisonDps; }
      if (e.acidT > 0) { e.acidT -= dt; dps += e.acidDps; }
      if (dps > 0 && !isEnemyPhasedOff(e, sim.time)) damageEnemy(sim, e, dps * dt, { kind: 'status' });
      const sr = e.def.fx.shieldRegen;
      if (sr && e.alive && e.maxShield > 0 && e.shield < e.maxShield) {
        if (sim.time - e.lastHitT > sr.delay) {
          e._regenAcc = (e._regenAcc || 0) + dt;
          if (e._regenAcc >= sr.every) {
            e._regenAcc = 0;
            e.shield = Math.min(e.maxShield, e.shield + sr.amount);
            ev(sim, { kind: 'enemyShieldRegen', x: e.x, y: e.y, shield: e.shield, typeId: e.typeId });
          }
        } else {
          e._regenAcc = 0;
        }
      }
    }
  }
  processDeaths(sim);
}

function applyMagnets(sim, dt) {
  const magnets = sim.magnets;
  if (!magnets.length) return;
  const balls = sim.balls;
  for (let i = 0; i < balls.length; i++) {
    const ball = balls[i];
    for (let j = 0; j < magnets.length; j++) {
      const b = magnets[j];
      if (!b.alive) continue;
      const dx = b.cx - ball.x, dy = b.cy - ball.y;
      const rad = b.def.fx.magnet.radius;
      const distSq = dx * dx + dy * dy;
      if (distSq > rad * rad || distSq < 1) continue;
      const dist = Math.sqrt(distSq);
      const dirx = dx / dist, diry = dy / dist;
      const sign = b.def.fx.magnet.mode === 'attract' ? 1 : -1;
      const tx = sign * dirx, ty = sign * diry;
      // Rotate velocity toward target by a capped, angle-snapped step (keeps direct angles).
      const cur = Math.atan2(ball.vy, ball.vx);
      const want = Math.atan2(ty, tx);
      let diff = want - cur;
      while (diff > Math.PI) diff -= 2 * Math.PI;
      while (diff < -Math.PI) diff += 2 * Math.PI;
      const stepA = clamp(diff, -b.def.fx.magnet.strength * dt, b.def.fx.magnet.strength * dt);
      const ang = Math.round((cur + stepA) * 180 / Math.PI) * Math.PI / 180;
      const sp = BALL_SPEED * (ball.speedFactor || 1);
      ball.vx = Math.cos(ang) * sp; ball.vy = Math.sin(ang) * sp;
      normBall(ball);
    }
  }
}

export function stepSimulation(sim, dt) {
  if (sim.phase === 'done') return;
  dt = clamp(dt, 0, 0.05);
  sim.time += dt;
  if (sim.comboTimer > 0) { sim.comboTimer -= dt; if (sim.comboTimer <= 0) sim.combo = 0; }

  // Scheduled secondary explosions.
  for (let i = sim.scheduled.length - 1; i >= 0; i--) {
    const s = sim.scheduled[i];
    if (sim.time >= s.at) {
      sim.scheduled.splice(i, 1);
      triggerExplosion(sim, s.x, s.y, { r: s.r, dmg: s.dmg, mode: 'radius' }, null);
      processDeaths(sim);
    }
  }

  if (sim.phase === 'firing') {
    // Spawn the burst stream: balls fan across a narrow cone around the aim
    // angle (first ball dead-center so the aim preview stays exact). Ball
    // types come from the loadout queue in order (first queued = first out).
    if (sim.spawnQueue && sim.spawnQueue.length > 0) {
      sim.spawnTimer -= dt;
      while (sim.spawnTimer <= 0 && sim.spawnQueue.length > 0) {
        sim.spawnTimer += 0.085;
        const spread = BURST_SPREAD_DEG[sim.spawnSeq % BURST_SPREAD_DEG.length];
        const v = degFromUp(clamp(sim.aimAngle + spread, -MAX_AIM_DEG, MAX_AIM_DEG));
        const off = (sim.spawnSeq % 5 - 2) * 3.2;
        const px = -v.vy / BALL_SPEED, py = v.vx / BALL_SPEED;
        const typeId = sim.spawnQueue.shift();
        spawnBall(sim, SHOOTER.x + px * off, SHOOTER.y + py * off, v.vx, v.vy, { silent: false, typeId, launch: true });
        sim.spawnSeq++;
      }
    }
    tickStatusesAndPulses(sim, dt);
    applyMagnets(sim, dt);
    const h = 1 / 240;
    const steps = Math.max(1, Math.ceil(dt / h));
    const hh = dt / steps;
    const balls = sim.balls;
    for (let s = 0; s < steps; s++) {
      if (sim.enemies && sim.enemies.length > 0) stepEnemies(sim, hh);
      const n = balls.length;
      let anyDead = false;
      for (let i = 0; i < n; i++) {
        const ball = balls[i];
        if (ball.dead) { anyDead = true; continue; }
        ball.life += hh;
        if (ball.life > (ball.maxLife || 12) || ball.bounces > 260) {
          ball.dead = true; anyDead = true;
          ev(sim, { kind: 'ballFade', x: ball.x, y: ball.y });
          continue;
        }
        stepBall(sim, ball, hh);
        if (ball.dead) anyDead = true;
      }
      if (anyDead) {
        let w = 0;
        for (let i = 0; i < balls.length; i++) {
          const b = balls[i];
          if (!b.dead) balls[w++] = b;
        }
        balls.length = w;
      }
      if (balls.length === 0 && sim.pending === 0) break;
    }
    let w = 0;
    for (let i = 0; i < balls.length; i++) {
      const b = balls[i];
      if (!b.dead && b.y <= FIELD_H + 40) balls[w++] = b;
    }
    balls.length = w;
    processDeaths(sim);
  }

  // Win / fail evaluation.
  if (sim.phase === 'firing' || sim.phase === 'aim') {
    const cleared = sim.targetGids
      ? (sim.totalTargets > 0 && remainingTargets(sim) === 0)
      : (remainingDestructible(sim) === 0 && remainingEnemies(sim) === 0 && (sim.totalDestructible > 0 || sim.totalEnemies > 0));
    if (cleared) {
      sim.phase = 'done'; sim.result = 'win';
      ev(sim, { kind: 'win', score: sim.score, target: !!sim.targetGids });
    } else if (sim.phase === 'firing' && sim.balls.length === 0 && sim.pending === 0 && sim.scheduled.length === 0) {
      const anyStatus = sim.blocks.some(b => b.alive && (b.burnT > 0 || b.poisonT > 0 || b.acidT > 0))
        || (sim.enemies && sim.enemies.some(e => e.alive && (e.burnT > 0 || e.poisonT > 0 || e.acidT > 0)));
      if (!anyStatus || sim.time > MAX_SIM_TIME) {
        sim.phase = 'done'; sim.result = 'fail';
        ev(sim, { kind: 'fail', remaining: remainingDestructible(sim), remainingEnemies: remainingEnemies(sim) });
      }
    } else if (sim.time > MAX_SIM_TIME) {
      sim.phase = 'done'; sim.result = 'fail';
      ev(sim, { kind: 'fail', remaining: remainingDestructible(sim), remainingEnemies: remainingEnemies(sim) });
    }
  }
}

// Convenience: run a whole level headlessly at a fixed angle (solver + tests).
export function simulate(level, angleDeg, { seed = 1, maxTime = 40, dt = 1 / 60, loadout = null, allocation = null, targetGids = null } = {}) {
  const sim = createSimulation(level, { seed, loadout, allocation, targetGids });
  launch(sim, angleDeg);
  let guard = 0;
  while (sim.phase !== 'done' && sim.time < maxTime && guard++ < maxTime / dt + 10) {
    stepSimulation(sim, dt);
  }
  if (sim.phase !== 'done') { sim.phase = 'done'; sim.result = sim.result || 'fail'; }
  return sim;
}

// Aim preview: ghost-ball polyline that mirrors the REAL first ball — blocks
// take clone damage and die on the path, portals teleport, deflectors
// separate from the face hit, and the anti-trap tilt applies. Optional
// `info` out-param receives { firstHit } (first destructible block touched).
// `opts.ballType` (type id) mirrors a non-Standard first ball: its radius,
// per-hit damage and pierce limit apply to the ghost path. One-shot on-hit
// effects (split/explode/status) do not change the first ball's own path.
export function previewTrajectory(blocks, angleDeg, maxPoints = 10, info = null, opts = {}) {
  const ballDef = ballTypeById(opts.ballType || opts.typeId);
  const arena = getShape(opts.arena || opts.shape);
  const maxDist = opts.maxDist != null ? opts.maxDist : Infinity;
  const R = ballDef.radius;
  const ballSpeed = BALL_SPEED * (ballDef.speedFactor || 1);
  const dmgPerHit = 1 + (ballDef.dmgBonus || 0);
  const shieldMul = ballDef.shieldMul || 1;
  const armorPierce = !!ballDef.armorPierce;
  const pierceLimit = ballDef.pierceLimit || 0;
  const unlocked = opts.unlocked != null
    ? !!opts.unlocked
    : !blocks.some(b => b.alive && b.def?.fx?.key);
  const clone = new Map();
  for (const b of blocks) if (b.alive) clone.set(b.uid, { hp: b.hp, shield: b.shield || 0, cycle: b.cycleIdx || 0, alive: true });
  const clonedEnemies = [];
  if (Array.isArray(opts.enemies)) {
    for (const e of opts.enemies) {
      if (!e.alive) continue;
      clonedEnemies.push({
        orig: e,
        uid: e.uid,
        def: e.def,
        x: e.x, y: e.y, startX: e.startX, startY: e.startY,
        vx: e.vx, vy: e.vy, r: e.r,
        hp: e.hp, shield: e.shield || 0,
        motion: e.motion, speed: e.speed, dir: e.dir,
        minX: e.minX, maxX: e.maxX, minY: e.minY, maxY: e.maxY,
        ampY: e.ampY, freq: e.freq, rx: e.rx, ry: e.ry, omega: e.omega,
        phase: e.phase, patrolT: e.patrolT || 0, pulsePhase: e.pulsePhase || 0,
        chillT: e.chillT || 0, alive: true,
      });
    }
  }
  const solid = [];
  const portals = [];
  let solidMinY = Infinity, solidMaxY = -Infinity;
  let needPhaseLookup = pierceLimit > 0;
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    if (!b.alive) continue;
    if (b.def.fx.portal) portals.push(b);
    else if (!b.def.fx.gate) {
      solid.push(b);
      if (b.y < solidMinY) solidMinY = b.y;
      if (b.y + b.h > solidMaxY) solidMaxY = b.y + b.h;
      if (b.def.fx.pierce) needPhaseLookup = true;
    }
  }
  const solidByUid = needPhaseLookup && solid.length ? new Map(solid.map(b => [b.uid, b])) : null;
  const enemyByUid = clonedEnemies.length ? new Map(clonedEnemies.map(e => [e.uid, e])) : null;
  const solidCollider = { blocks: solid, minY: solidMinY, maxY: solidMaxY };
  const stBall = { x: 0, y: 0, vx: 0, vy: 0 };
  let { vx, vy } = degFromUp(clamp(angleDeg, -MAX_AIM_DEG, MAX_AIM_DEG), ballSpeed);
  let x = SHOOTER.x, y = SHOOTER.y;
  const pts = [{ x, y }];
  const h = 1 / 120;
  let bounces = 0, t = 0, vStreak = 0, portalHits = 0;
  let traveled = 0;
  let segOriginX = x, segOriginY = y;
  const portalCd = new Map();
  const pierced = new Set();
  const phaseThrough = new Set();
  const normPrev = () => {
    const sp = ballSpeed;
    const m = Math.hypot(vx, vy) || 1;
    vx = (vx / m) * sp; vy = (vy / m) * sp;
    const minVy = 0.16 * sp;
    if (Math.abs(vy) < minVy) {
      const sign = vy <= 0 ? -1 : 1;
      vy = sign * minVy;
      vx = Math.sign(vx || 1) * Math.sqrt(Math.max(sp * sp - vy * vy, 0));
    }
  };
  const pushDist = (px, py, isJump = false) => {
    if (isJump) {
      pts.push({ x: px, y: py, jump: true });
      segOriginX = px; segOriginY = py;
      return false;
    }
    const segLen = Math.hypot(px - segOriginX, py - segOriginY);
    if (traveled + segLen >= maxDist) {
      const remain = Math.max(0, maxDist - traveled);
      const frac = segLen > 1e-6 ? remain / segLen : 0;
      const ex = segOriginX + (px - segOriginX) * frac;
      const ey = segOriginY + (py - segOriginY) * frac;
      pts.push({ x: ex, y: ey });
      traveled = maxDist;
      return true;
    }
    pts.push({ x: px, y: py });
    traveled += segLen;
    segOriginX = px; segOriginY = py;
    return false;
  };
  const overlaps = (px, py, b) => {
    const cxp = clamp(px, b.x, b.x + b.w), cyp = clamp(py, b.y, b.y + b.h);
    return (px - cxp) ** 2 + (py - cyp) ** 2 < R * R;
  };
  const separate = (nx, ny) => {
    const nl = Math.hypot(nx, ny); if (!nl) return;
    const ux0 = nx / nl, uy0 = ny / nl;
    const sp = Math.hypot(vx, vy) || ballSpeed;
    let ux = vx / sp, uy = vy / sp;
    const d = ux * ux0 + uy * uy0;
    if (d < 0.3) {
      ux -= 2 * d * ux0; uy -= 2 * d * uy0;
      ux += ux0 * 0.3; uy += uy0 * 0.3;
      const m = Math.hypot(ux, uy) || 1;
      vx = (ux / m) * sp; vy = (uy / m) * sp;
    }
  };
  const applyStreak = () => {
    const sp = Math.hypot(vx, vy) || ballSpeed;
    const ax = Math.abs(vx) / sp;
    if (ax < 0.14) vStreak++; else vStreak = 0;
    let tilt = 0;
    if (ax < 0.06) tilt = vStreak >= 2 ? 9 : 4;
    else if (vStreak >= 2) tilt = 9;
    if (tilt) {
      const r = rotateVec(vx, vy, (bounces % 2 ? 1 : -1) * tilt);
      vx = r.vx; vy = r.vy;
      if (vStreak >= 2) vStreak = 0;
    }
  };
  const damageClone = (b) => {
    const st = clone.get(b.uid);
    if (!st || !st.alive || b.utility) return;
    if (info && !info.firstHit) {
      info.firstHit = b;
      info.firstHitPoint = { x, y };
      info.firstHitDist = traveled + Math.hypot(x - segOriginX, y - segOriginY);
    }
    let dmg = dmgPerHit;
    if (st.shield > 0) {
      const effDmg = dmg * shieldMul;
      const absorbed = Math.min(st.shield, effDmg);
      st.shield -= absorbed;
      dmg = shieldMul > 1 ? Math.max(0, effDmg - absorbed) / shieldMul : effDmg - absorbed;
      if (dmg <= 0) return;
    }
    if (b.armor > 0 && !armorPierce) dmg = Math.max(1, dmg - b.armor);
    st.hp -= dmg;
    if (st.hp <= 0) st.alive = false;
  };
  for (let i = 0; i < 120 * 12 && pts.length < 80; i++) {
    t += h;
    for (let ei = 0; ei < clonedEnemies.length; ei++) {
      const ce = clonedEnemies[ei];
      if (ce.alive) stepEnemyKinematic(ce, h, arena, solidCollider);
    }
    const prevX = x, prevY = y;
    x += vx * h; y += vy * h;
    let hit = false, isPortal = false;
    stBall.x = x; stBall.y = y; stBall.vx = vx; stBall.vy = vy;
    const wall = resolveArenaWalls(arena, stBall, prevX, prevY, R);
    if (wall.hit) {
      x = stBall.x; y = stBall.y; vx = stBall.vx; vy = stBall.vy;
      normPrev();
      hit = true;
    }
    if (!hit) {
      for (const p of portals) {
        if (!overlaps(x, y, p)) continue;
        if (t < (portalCd.get(p.uid) || 0)) continue;
        const pair = portals.find(o => o.gid === p.gid && o.uid !== p.uid);
        if (!pair) continue;
        const mode = p.def.fx.portal.mode;
        let evx = vx, evy = vy;
        if (mode === 'rotate-35') { const r = rotateVec(vx, vy, -35); evx = r.vx; evy = r.vy; }
        else if (mode === 'rotate35') { const r = rotateVec(vx, vy, 35); evx = r.vx; evy = r.vy; }
        else if (mode === 'rotate-70') { const r = rotateVec(vx, vy, -70); evx = r.vx; evy = r.vy; }
        else if (mode === 'rotate70') { const r = rotateVec(vx, vy, 70); evx = r.vx; evy = r.vy; }
        else if (mode === 'reverse') { evx = -vx; evy = -vy; }
        else if (mode === 'rotate90') { const r = rotateVec(vx, vy, 90); evx = r.vx; evy = r.vy; }
        else if (mode === 'mirrorX') { evx = -vx; }
        else if (mode === 'mirrorY') { evy = -vy; }
        else if (mode === 'chaos') { const degs = [-160, -120, -80, -50, 50, 80, 120, 160]; const r = rotateVec(vx, vy, degs[portalHits % degs.length]); evx = r.vx; evy = r.vy; }
        const sp = Math.hypot(evx, evy) || ballSpeed;
        const ux = evx / sp, uy = evy / sp;
        let tExit = Infinity;
        if (Math.abs(ux) > 1e-6) tExit = Math.min(tExit, (pair.w / 2 + R + 3) / Math.abs(ux));
        if (Math.abs(uy) > 1e-6) tExit = Math.min(tExit, (pair.h / 2 + R + 3) / Math.abs(uy));
        if (pushDist(prevX, prevY, false)) break;
        const clamped = clampInsideArena(arena, pair.cx + ux * tExit, pair.cy + uy * tExit, R);
        x = clamped.x; y = clamped.y;
        vx = ux * ballSpeed; vy = uy * ballSpeed;
        normPrev();
        pushDist(x, y, true);
        portalCd.set(p.uid, t + 0.65); portalCd.set(pair.uid, t + 0.65);
        portalHits++;
        hit = true; isPortal = true;
        break;
      }
    }
    if (traveled >= maxDist) break;
    if (phaseThrough.size) {
      for (const uid of phaseThrough) {
        const b = solidByUid ? solidByUid.get(uid) : null;
        if (b) {
          if (!overlaps(x, y, b)) phaseThrough.delete(uid);
          continue;
        }
        const ce = enemyByUid ? enemyByUid.get(uid) : null;
        if (!ce || !ce.alive) { phaseThrough.delete(uid); continue; }
        const ddx = x - ce.x, ddy = y - ce.y, minD = R + ce.r;
        if (ddx * ddx + ddy * ddy >= minD * minD) phaseThrough.delete(uid);
      }
    }
    if (!hit && y + R >= solidMinY && y - R <= solidMaxY) {
      for (let si = 0; si < solid.length; si++) {
        const b = solid[si];
        const st = clone.get(b.uid);
        if (!st || !st.alive) continue;
        if (!overlaps(x, y, b)) continue;
        if (b.def.fx.pierce && !pierced.has(b.uid)) {
          pierced.add(b.uid);
          if (pierceLimit > 0) phaseThrough.add(b.uid);
          damageClone(b);
          continue; // passes through: no bounce point
        }
        if (pierceLimit > 0 && !pierced.has(b.uid) && pierced.size < pierceLimit && !b.utility && !(b.locked && !unlocked)) {
          pierced.add(b.uid);
          phaseThrough.add(b.uid);
          damageClone(b);
          continue; // piercer first ball phases through: no bounce point
        }
        if (phaseThrough.has(b.uid)) continue; // still inside a phased-through tile
        const ex0 = b.x - R, ex1 = b.x + b.w + R, ey0 = b.y - R, ey1 = b.y + b.h + R;
        let nx = 0, ny = 0;
        const fromLeft = prevX <= ex0, fromRight = prevX >= ex1, fromTop = prevY <= ey0, fromBottom = prevY >= ey1;
        if ((fromLeft || fromRight) && (fromTop || fromBottom)) { nx = fromLeft ? -1 : 1; ny = fromTop ? -1 : 1; }
        else if (fromLeft) nx = -1; else if (fromRight) nx = 1;
        else if (fromTop) ny = -1; else if (fromBottom) ny = 1;
        else { nx = 1; ny = 0; }
        const fx = b.def.fx;
        let special = false;
        if (fx.plane || fx.cyclePlane || fx.randomPlane || fx.retroreflect) {
          let pnx, pny;
          if (fx.retroreflect) {
            const m = Math.hypot(vx, vy) || 1;
            pnx = -vx / m; pny = -vy / m;
          } else {
            let deg;
            if (fx.plane) deg = fx.plane.deg;
            else if (fx.cyclePlane) { deg = fx.cyclePlane.angles[st.cycle % fx.cyclePlane.angles.length]; st.cycle++; }
            else { const degs = [12, 27, 41, 58, 71]; deg = degs[st.cycle++ % degs.length]; }
            const rad = (deg * Math.PI) / 180;
            pnx = -Math.sin(rad); pny = Math.cos(rad);
          }
          const d = vx * pnx + vy * pny;
          vx = vx - 2 * d * pnx; vy = vy - 2 * d * pny;
          special = true;
        } else {
          if (nx) vx = nx < 0 ? -Math.abs(vx) : Math.abs(vx);
          if (ny) vy = ny < 0 ? -Math.abs(vy) : Math.abs(vy);
          if (!nx && !ny) { vx = -vx; vy = -vy; }
        }
        if (special) separate(nx, ny);
        normPrev();
        if (nx < 0) x = ex0; else if (nx > 0) x = ex1;
        if (ny < 0) y = ey0; else if (ny > 0) y = ey1;
        damageClone(b);
        hit = true;
        break;
      }
    }
    if (!hit && clonedEnemies.length > 0) {
      for (let ei = 0; ei < clonedEnemies.length; ei++) {
        const ce = clonedEnemies[ei];
        if (!ce.alive) continue;
        const dx = x - ce.x, dy = y - ce.y;
        const minD = R + ce.r;
        if (dx * dx + dy * dy >= minD * minD) continue;
        if (isEnemyPhasedOff(ce, t)) continue;
        if (phaseThrough.has(ce.uid)) continue;
        if (pierceLimit > 0 && !pierced.has(ce.uid) && pierced.size < pierceLimit && !(ce.shield > 0)) {
          pierced.add(ce.uid);
          phaseThrough.add(ce.uid);
          if (info && !info.firstHit) {
            info.firstHit = {
              isEnemy: true,
              enemy: ce.orig,
              name: ce.def.name,
              hp: ce.hp,
              shield: ce.shield,
              interceptPoint: { x: ce.x, y: ce.y },
            };
            info.firstHitPoint = { x, y };
            info.firstHitDist = traveled + Math.hypot(x - segOriginX, y - segOriginY);
          }
          continue;
        }
        const dist = Math.hypot(dx, dy) || 1;
        const nx = dx / dist, ny = dy / dist;
        if (info && !info.firstHit) {
          info.firstHit = {
            isEnemy: true,
            enemy: ce.orig,
            name: ce.def.name,
            hp: ce.hp,
            shield: ce.shield,
            interceptPoint: { x: ce.x, y: ce.y },
          };
          info.firstHitPoint = { x, y };
          info.firstHitDist = traveled + Math.hypot(x - segOriginX, y - segOriginY);
        }
        const clamped = clampInsideArena(arena, ce.x + nx * (minD + 0.5), ce.y + ny * (minD + 0.5), R);
        x = clamped.x; y = clamped.y;
        const vn = vx * nx + vy * ny;
        if (vn < 0) { vx -= 2 * vn * nx; vy -= 2 * vn * ny; }
        else { vx = nx * ballSpeed; vy = ny * ballSpeed; }
        normPrev();
        hit = true;
        break;
      }
    }
    if (y > FIELD_H + 20) { pushDist(x, FIELD_H, false); break; }
    if (hit) {
      if (!isPortal) {
        applyStreak();
        normPrev();
        if (pushDist(x, y, false)) break;
      }
      if (++bounces >= maxPoints) break;
    } else if (traveled + Math.hypot(x - segOriginX, y - segOriginY) >= maxDist) {
      pushDist(x, y, false);
      break;
    }
  }
  return pts;
}
