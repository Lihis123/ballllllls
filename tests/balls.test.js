import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BALL_TYPES, BALL_MAP, ballTypeById, sanitizeAllocation, allocationCost,
  fillStandard, expandLoadout, PRESETS, presetAllocation,
  MAX_LOADOUT_TYPES, sanitizeSelectedTypes, mixBallTypes,
} from '../src/balls.js';
import {
  createSimulation, launch, stepSimulation, simulate, damageBlock,
  previewTrajectory, BALL_SPEED, BALL_R,
} from '../src/engine.js';
import { LEVELS } from '../src/levels.js';

const lvl = (rows, burst = 5) => ({ id: 999, name: 'test', burst, solutionAngle: 0, rows: rows.map(r => r.split(' ')) });
const block = (sim, gid) => sim.blocks.find(b => b.gid === gid && b.alive);
function stepN(sim, dt, n) { for (let i = 0; i < n; i++) stepSimulation(sim, dt); }

// Spawn the real first ball of a loadout, stop the queue, return the ball.
function firstBall(sim) {
  launch(sim, 0);
  stepSimulation(sim, 1 / 60);
  const b = sim.balls[0];
  assert.ok(b, 'first ball spawned');
  sim.pending = 0;
  return b;
}
function fireAt(ball, target, fromBelow = 34) {
  const sp = Math.hypot(ball.vx, ball.vy) || BALL_SPEED;
  ball.x = target.cx; ball.y = target.y + target.h + fromBelow;
  ball.vx = 0; ball.vy = -sp;
}

// ---------- catalogue ----------

test('ball catalogue: unique ids, sane stats, standard matches legacy constants', () => {
  assert.equal(new Set(BALL_TYPES.map(t => t.id)).size, BALL_TYPES.length);
  const std = BALL_MAP.standard;
  assert.equal(std.cost, 1);
  assert.equal(std.radius, BALL_R);
  assert.equal(std.speedFactor, 1);
  assert.equal(std.dmgBonus, 0);
  assert.equal(std.life, 12);
  for (const t of BALL_TYPES) {
    assert.ok(Number.isInteger(t.cost) && t.cost >= 1, `${t.id} cost`);
    assert.ok(t.radius >= 4 && t.radius <= 16, `${t.id} radius`);
    assert.ok(t.speedFactor >= 0.5 && t.speedFactor <= 1.6, `${t.id} speed`);
    assert.ok(t.life > 0 && /^#[0-9a-f]{6}$/i.test(t.color), `${t.id} life/color`);
    assert.ok(t.desc.length > 10, `${t.id} desc`);
    assert.equal(ballTypeById(t.id), t);
  }
  assert.equal(ballTypeById('nope'), std, 'unknown id falls back to standard');
});

// ---------- loadout expansion ----------

test('expandLoadout: default/null and empty allocation are the classic all-standard burst', () => {
  for (const loadout of [null, undefined, {}, { standard: 0 }]) {
    const e = expandLoadout(16, loadout);
    assert.equal(e.queue.length, 16);
    assert.ok(e.queue.every(id => id === 'standard'));
    assert.equal(e.cost, 16); assert.equal(e.remaining, 0);
  }
  assert.deepEqual(expandLoadout(0, null).queue, []);
});

test('expandLoadout: string loadout fills the budget with that type, topped up standard', () => {
  const e = expandLoadout(10, 'heavy');
  assert.deepEqual(e.counts, { heavy: 5 });
  assert.equal(e.cost, 10);
  const p = expandLoadout(9, 'piercer');
  assert.deepEqual(p.counts, { piercer: 4, standard: 1 });
  assert.equal(p.cost, 9);
});

test('expandLoadout: array queue keeps order, skips entries that no longer fit', () => {
  const e = expandLoadout(5, ['heavy', 'heavy', 'standard', 'standard']);
  assert.deepEqual(e.queue, ['heavy', 'heavy', 'standard']);
  assert.equal(e.cost, 5);
});

test('expandLoadout: allocation interleaves round-robin in catalogue order', () => {
  const e = expandLoadout(100, { heavy: 2, standard: 3 });
  assert.deepEqual(e.queue, ['standard', 'heavy', 'standard', 'heavy', 'standard']);
  assert.equal(e.cost, 7);
});

test('expandLoadout: overspent allocation trims to budget (first rounds win)', () => {
  const e = expandLoadout(5, { standard: 10, heavy: 10 });
  assert.deepEqual(e.queue, ['standard', 'heavy', 'standard', 'standard']);
  assert.equal(e.cost, 5); assert.equal(e.remaining, 0);
  // Under-spending is allowed (player choice) and stays under-spent.
  const u = expandLoadout(16, { heavy: 1 });
  assert.deepEqual(u.queue, ['heavy']); assert.equal(u.remaining, 14);
});

test('sanitize/fillStandard: junk counts dropped, fill spends remaining budget', () => {
  assert.deepEqual(sanitizeAllocation({ bogus: 9, heavy: -1, frost: 2.9, swarm: 'x' }), { frost: 2 });
  assert.equal(allocationCost({ heavy: 2, standard: 3 }), 7);
  assert.deepEqual(fillStandard({ heavy: 1 }, 10), { heavy: 1, standard: 8 });
  // fillStandard only tops up; trimming an overspent allocation is
  // expandLoadout's job (presets floor-divide so they never overspend).
  assert.equal(allocationCost(fillStandard({ explosive: 9 }, 10)), 18);
  assert.equal(expandLoadout(10, { explosive: 9 }).cost, 10);
});

test('every preset spends the full budget at any sane budget size', () => {
  for (const p of PRESETS) {
    for (const b of [1, 2, 5, 16, 80]) {
      const e = expandLoadout(b, presetAllocation(p.id, b));
      assert.equal(e.cost, b, `${p.id} @${b}`);
      assert.equal(e.remaining, 0, `${p.id} @${b}`);
    }
  }
  assert.deepEqual(expandLoadout(12, presetAllocation('standard', 12)).counts, { standard: 12 });
  assert.equal(presetAllocation('bogus', 6).standard, 6, 'unknown preset = standard');
});

test('sanitizeSelectedTypes: defaults, deduplicates, preserves order, caps at 3, migrates legacy', () => {
  assert.equal(MAX_LOADOUT_TYPES, 3);
  for (const bad of [null, undefined, [], {}, 'nope', ['nope']]) {
    assert.deepEqual(sanitizeSelectedTypes(bad), ['standard']);
  }
  assert.deepEqual(sanitizeSelectedTypes(['frost', 'heavy', 'ember', 'swarm']), ['frost', 'heavy', 'ember']);
  assert.deepEqual(sanitizeSelectedTypes(['frost', 'frost', 'heavy', 'bogus']), ['frost', 'heavy']);
  assert.deepEqual(sanitizeSelectedTypes('piercer'), ['piercer']);
  assert.deepEqual(sanitizeSelectedTypes({ heavy: 2, frost: 1, ember: 3, swarm: 0 }), ['heavy', 'frost', 'ember']);
});

test('mixBallTypes: interleaves 1, 2, and 3 selected types in order to fill budget', () => {
  assert.deepEqual(mixBallTypes(0, ['heavy']), []);
  assert.deepEqual(mixBallTypes(10, ['heavy']), ['heavy', 'heavy', 'heavy', 'heavy', 'heavy']);
  assert.deepEqual(mixBallTypes(6, ['frost', 'standard']), ['frost', 'standard', 'frost', 'standard']);
  assert.deepEqual(
    mixBallTypes(16, ['frost', 'heavy', 'ember']),
    ['frost', 'heavy', 'ember', 'frost', 'heavy', 'ember', 'frost', 'heavy'],
  );
  assert.deepEqual(mixBallTypes(5, ['heavy', 'standard']), ['heavy', 'standard', 'heavy']);
  assert.deepEqual(mixBallTypes(1, ['heavy']), ['standard']);
});

test('mixBallTypes engine integration: spawns selected types in order', () => {
  const sim = createSimulation(lvl(['. . . . 1 . . . .'], 10), {
    seed: 1,
    loadout: mixBallTypes(10, ['frost', 'heavy']),
  });
  assert.equal(sim.spawnQueue[0], 'frost');
  assert.equal(sim.spawnQueue[1], 'heavy');
  assert.equal(sim.spawnQueue[2], 'frost');
  assert.equal(sim.spawnQueue[3], 'heavy');
});

// ---------- engine integration ----------

test('default burst is byte-identical to explicit standard allocation (regression)', () => {
  const l = LEVELS[0];
  const a = simulate(l, l.solutionAngle, { seed: 7, maxTime: 40 });
  const b = simulate(l, l.solutionAngle, { seed: 7, maxTime: 40, allocation: { standard: l.burst } });
  const c = simulate(l, l.solutionAngle, { seed: 7, maxTime: 40, loadout: 'standard' });
  for (const s of [b, c]) {
    assert.equal(s.result, a.result);
    assert.equal(s.score, a.score);
    assert.equal(s.destroyedCount, a.destroyedCount);
    assert.deepEqual(s.events, a.events);
  }
  assert.ok(a.spawnQueue.every(id => id === 'standard') || a.pending === 0);
});

test('pending is a live view of the spawn queue (set += and = keep working)', () => {
  const sim = createSimulation(lvl(['. . . . 1 . . . .'], 5), { seed: 1 });
  assert.equal(sim.pending, 5);
  sim.pending = 2;
  assert.equal(sim.spawnQueue.length, 2);
  sim.pending += 3;
  assert.equal(sim.pending, 5);
  assert.ok(sim.spawnQueue.slice(2).every(id => id === 'standard'), 'grown entries are standard');
  sim.pending = 0;
  assert.equal(sim.spawnQueue.length, 0);
});

test('engine enforces the point budget and under-spending stays under-spent', () => {
  const sim = createSimulation(lvl(['. . . . 1 . . . .'], 8), { seed: 1, allocation: { heavy: 10 } });
  assert.equal(sim.burstBudget, 8);
  assert.equal(sim.burstCost, 8);
  assert.deepEqual(sim.spawnQueue, ['heavy', 'heavy', 'heavy', 'heavy']);
  const sim2 = createSimulation(lvl(['. . . . 1 . . . .'], 16), { seed: 1, allocation: { heavy: 1 } });
  assert.equal(sim2.pending, 1);
  assert.equal(sim2.loadout.remaining, 14);
});

test('mixed loadout: first queued type is the first ball out', () => {
  const sim = createSimulation(lvl(['. . . . 1 . . . .'], 10), { seed: 1, allocation: { piercer: 2, standard: 2 } });
  assert.equal(sim.spawnQueue[0], 'standard'); // round-robin in catalogue order
  const b = firstBall(sim);
  assert.equal(b.typeId, 'standard');
  const sim2 = createSimulation(lvl(['. . . . 1 . . . .'], 4), { seed: 1, loadout: 'piercer' });
  assert.equal(firstBall(sim2).typeId, 'piercer');
});

test('heavy: 3 damage in one hit kills a 3HP brick; ignores armor and chews shields', () => {
  const sim = createSimulation(lvl(['. . . . . . . . .', '. . . . 4 . . . .'], 3), { seed: 1, allocation: { heavy: 1 } });
  const brick = block(sim, 4);
  const ball = firstBall(sim);
  assert.equal(ball.typeId, 'heavy');
  assert.equal(ball.r, 12); assert.equal(ball.dmgBonus, 2);
  assert.equal(ball.armorPierce, true);
  assert.equal(ball.shieldMul, 1.5);
  assert.ok(Math.abs(Math.hypot(ball.vx, ball.vy) - BALL_SPEED * 0.92) < 1, 'heavy speed');
  fireAt(ball, brick);
  stepN(sim, 1 / 240, 60);
  assert.equal(brick.alive, false, 'brick died to a single heavy hit');
});

test('heavy ignores armor and deals bonus shield damage', () => {
  const sim = createSimulation(lvl(['. . 92 . 91 . . . .'], 4), { seed: 1, allocation: { heavy: 1 } });
  const bulwark = block(sim, 92);
  const aegis = block(sim, 91);
  const ball = firstBall(sim);
  const hpBefore = bulwark.hp;
  damageBlock(sim, bulwark, 3, { kind: 'hit', sourceBall: ball });
  assert.equal(bulwark.hp, hpBefore - 3, 'heavy ignores armor reduction');
  const shBefore = aegis.shield;
  damageBlock(sim, aegis, 2, { kind: 'hit', sourceBall: ball });
  assert.equal(aegis.shield, shBefore - 3, 'heavy deals 1.5x shield damage');
});

test('swarm: small fast ball keeps its speed through flight', () => {
  const sim = createSimulation(lvl(['. . . . 1 . . . .'], 2), { seed: 1, loadout: 'swarm' });
  const ball = firstBall(sim);
  assert.equal(ball.r, 6);
  assert.equal(ball.speedFactor, 1.28);
  assert.ok(Math.abs(Math.hypot(ball.vx, ball.vy) - BALL_SPEED * 1.28) < 1);
  stepN(sim, 1 / 240, 120);
  assert.ok(!ball.dead);
  assert.ok(Math.abs(Math.hypot(ball.vx, ball.vy) - BALL_SPEED * 1.28) < 1, 'speed preserved');
});

test('piercer: phases through 3 blocks dealing 2 dmg each, bounces off the 4th', () => {
  const sim = createSimulation(lvl([
    '. . . . 4 . . . .',
    '. . . . 4 . . . .',
    '. . . . 4 . . . .',
    '. . . . 4 . . . .',
  ], 2), { seed: 1, allocation: { piercer: 1 } });
  const bricks = sim.blocks.filter(b => b.alive);
  const ball = firstBall(sim);
  assert.equal(ball.pierceLimit, 3);
  assert.equal(ball.dmgBonus, 1);
  const bottom = bricks[bricks.length - 1];
  fireAt(ball, bottom, 26);
  let bouncedOffFourth = false;
  for (let i = 0; i < 600 && !bouncedOffFourth; i++) {
    stepSimulation(sim, 1 / 240);
    if (ball.bounces >= 1 && ball.vy > 0) bouncedOffFourth = true;
  }
  assert.ok(bouncedOffFourth, 'piercer eventually bounces (4th block)');
  assert.equal(ball.pierced.size, 3);
  for (const b of bricks) assert.equal(b.hp, 1, `brick row${b.row} hp`);
});

test('explosive: first 2 hits detonate (3 total dmg to struck target), 3rd hit does not', () => {
  const sim = createSimulation(lvl([
    '. . . . . . 1 1 1',
    '. . 1 4 1 . . . .',
    '1 1 . . . . . . .',
  ], 3), { seed: 1, allocation: { explosive: 1 } });
  const ball = firstBall(sim);
  const target = sim.blocks.find(b => b.row === 1 && b.col === 3);
  fireAt(ball, target);
  stepN(sim, 1 / 240, 40);
  assert.equal(target.alive, false, '3HP struck brick killed by 1 direct + 2 self blast');
  assert.equal(ball.explosionUsed, false);
  assert.equal(ball.explosionsLeft, 1);
  assert.ok(sim.events.some(e => e.kind === 'ballExplode'));
  assert.equal(sim.events.filter(e => e.kind === 'explode').length, 1);
  for (const b of sim.blocks.filter(b => b.row === 1)) assert.equal(b.alive, false, `row1 col${b.col} cleared`);
  // Second hit elsewhere: triggers 2nd detonation and exhausts charges.
  const far = sim.blocks.find(b => b.row === 0 && b.col === 7);
  fireAt(ball, far);
  stepN(sim, 1 / 240, 60);
  assert.equal(far.alive, false, 'direct hit still lands');
  assert.equal(ball.explosionUsed, true);
  assert.equal(ball.explosionsLeft, 0);
  assert.equal(sim.events.filter(e => e.kind === 'explode').length, 2, 'second boom fired');
  assert.equal(sim.blocks.find(b => b.row === 0 && b.col === 6).alive, false, 'neighbour blasted by 2nd boom');
  assert.equal(sim.blocks.find(b => b.row === 0 && b.col === 8).alive, false, 'neighbour blasted by 2nd boom');
  // Third hit: direct damage only, no third detonation.
  const third = sim.blocks.find(b => b.row === 2 && b.col === 1);
  fireAt(ball, third);
  stepN(sim, 1 / 240, 60);
  assert.equal(third.alive, false, 'direct hit still lands');
  assert.equal(sim.events.filter(e => e.kind === 'explode').length, 2, 'no third boom');
  assert.ok(sim.blocks.find(b => b.row === 2 && b.col === 0).alive, 'neighbour spared on 3rd hit');
});

test('splitter: first hit births 2 short-lived standard children, never re-splits', () => {
  const sim = createSimulation(lvl([
    '. . . . . . . . .',
    '. . . . 4 . . . .',
    '. . . . . . . . .',
    '. . . . 4 . . . .',
  ], 2), { seed: 1, allocation: { splitter: 1 } });
  const ball = firstBall(sim);
  const top = sim.blocks[0], lower = sim.blocks[1];
  const before = sim.totalSpawned;
  fireAt(ball, top);
  stepN(sim, 1 / 240, 40);
  assert.equal(ball.splitUsed, true);
  assert.equal(sim.totalSpawned, before + 2, 'two children spawned');
  const kids = sim.balls.filter(b => b.id !== ball.id);
  assert.ok(kids.length >= 1 && kids.every(k => k.typeId === 'standard' && k.r === BALL_R && k.maxLife === 4.0), 'children are short-lived standard');
  const settled = sim.totalSpawned;
  fireAt(ball, lower);
  stepN(sim, 1 / 240, 60);
  assert.equal(sim.totalSpawned, settled, 'no re-split on later hits');
});

test('gate clone of unspent splitter marks clone splitUsed to prevent exploit', () => {
  const sim = createSimulation(lvl(['. . . . . . . . .', '. . . . 51 . . . .'], 2), { seed: 1, allocation: { splitter: 1 } });
  const gate = block(sim, 51);
  const ball = firstBall(sim);
  assert.equal(ball.splitUsed, false);
  fireAt(ball, gate, 40);
  stepN(sim, 1 / 240, 90);
  const clone = sim.balls.find(b => b.id !== ball.id);
  assert.ok(clone, 'gate created a clone');
  assert.equal(clone.splitUsed, true, 'gate clone cannot chain-split');
});

test('frost: chill makes the next hit deal +2', () => {
  const sim = createSimulation(lvl(['. . . . . . . . .', '. . . . 4 . . . .'], 2), { seed: 1, allocation: { frost: 1 } });
  const brick = block(sim, 4);
  const ball = firstBall(sim);
  fireAt(ball, brick);
  stepN(sim, 1 / 240, 40);
  assert.equal(brick.hp, 2);
  assert.ok(brick.chillT > 0);
  assert.equal(brick.chillBonus, 2);
  damageBlock(sim, brick, 1, { kind: 'hit' });
  assert.equal(brick.alive, false, 'chilled 1-damage hit dealt 3 and killed');
});

test('ember: burn alone finishes a brick after the single ball drains', () => {
  const sim = simulate(lvl(['. . . . 4 . . . .'], 2), 0, { seed: 1, maxTime: 20, allocation: { ember: 1 } });
  assert.equal(sim.result, 'win', '1 direct + 3 burn > 3hp brick');
  assert.equal(sim.destroyedCount, 1);
});

test('gate clone preserves ball type and spent one-shot effects', () => {
  const sim = createSimulation(lvl(['. . . . . . . . .', '. . . . 51 . . . .'], 3), { seed: 1, allocation: { heavy: 1 } });
  const gate = block(sim, 51);
  const ball = firstBall(sim);
  fireAt(ball, gate, 40);
  stepN(sim, 1 / 240, 90);
  assert.ok(sim.balls.some(b => b.id !== ball.id && b.typeId === 'heavy' && b.r === 12), 'heavy clone exists');
});

test('explosive: 3 dmg to struck & adjacent blocks, 1 dmg to outer ring within 145px', () => {
  const sim = createSimulation(lvl([
    '. . . 4 4 4 . . .',
    '. . . 4 4 4 . . .',
    '. . . 4 . 4 . . .',
  ], 2), { seed: 1, allocation: { explosive: 1 } });
  const center = sim.blocks.find(b => b.row === 1 && b.col === 4);
  const ball = firstBall(sim);
  fireAt(ball, center);
  stepN(sim, 1 / 240, 40);
  assert.equal(center.alive, false, 'struck 3HP brick killed by 1 direct + 2 self blast');
  for (const b of sim.blocks) {
    if (b === center) continue;
    const isDiag = b.row !== center.row && b.col !== center.col;
    if (isDiag) {
      assert.equal(b.alive, true, `diagonal r${b.row}c${b.col} survives outer ring`);
      assert.equal(b.hp, 2, `diagonal r${b.row}c${b.col} took 1 outer-ring dmg`);
    } else {
      assert.equal(b.alive, false, `orthogonal neighbour r${b.row}c${b.col} killed by 3 dmg`);
    }
  }
});

test('frost: chills struck block and neighbours within 155px for 6s and shatters for 1 dmg on death', () => {
  const sim = createSimulation(lvl([
    '. . . 4 4 4 . . .',
    '. . . 4 4 4 . . .',
  ], 2), { seed: 1, allocation: { frost: 1 } });
  const target = sim.blocks.find(b => b.row === 1 && b.col === 4);
  const ortho = sim.blocks.find(b => b.row === 1 && b.col === 3);
  const diag = sim.blocks.find(b => b.row === 0 && b.col === 5);
  const ball = firstBall(sim);
  assert.equal(ball.speedFactor, 1.15);
  assert.equal(ball.maxLife, 13);
  fireAt(ball, target);
  stepN(sim, 1 / 240, 40);
  assert.ok(target.chillT > 5 && target.chillBonus === 2 && target.chillShatter === 1);
  assert.ok(ortho.chillT > 5 && ortho.chillBonus === 2 && ortho.chillShatter === 1, 'orthogonal neighbour chilled');
  assert.ok(diag.chillT > 5 && diag.chillBonus === 2 && diag.chillShatter === 1, 'diagonal neighbour chilled');

  // Verify shatter deals strictly 1 dmg to orthogonal neighbours (no double-dip).
  damageBlock(sim, target, 10, { kind: 'hit' });
  assert.equal(target.alive, false);
  stepN(sim, 1 / 60, 1);
  assert.ok(sim.events.some(e => e.kind === 'shatter'), 'shatter event emitted');
  assert.equal(ortho.hp, 2, 'orthogonal neighbour took strictly 1 shatter dmg from 3 HP');
});

test('ember: splashes non-stacking burn onto adjacent blocks', () => {
  const sim = createSimulation(lvl([
    '. . . 4 4 4 . . .',
  ], 2), { seed: 1, allocation: { ember: 1 } });
  const mid = sim.blocks.find(b => b.col === 4);
  const left = sim.blocks.find(b => b.col === 3);
  const right = sim.blocks.find(b => b.col === 5);
  const ball = firstBall(sim);
  fireAt(ball, mid);
  stepN(sim, 1 / 240, 40);
  assert.ok(mid.burnT > 0 && mid.burnDps === 1.3, 'struck block ignited');
  assert.ok(left.burnT > 0 && left.burnDps === 0.7, 'left neighbour splashed');
  assert.ok(right.burnT > 0 && right.burnDps === 0.7, 'right neighbour splashed');
});

test('ember: burn stacks on repeated hits up to maxDps', () => {
  const sim = createSimulation(lvl(['. . . . 8 . . . .'], 4), { seed: 1, allocation: { ember: 2 } });
  const diamond = block(sim, 8);
  const b1 = firstBall(sim);
  fireAt(b1, diamond);
  stepN(sim, 1 / 240, 40);
  assert.equal(diamond.burnDps, 1.3);
  fireAt(b1, diamond);
  stepN(sim, 1 / 240, 40);
  assert.equal(diamond.burnDps, 2.6);
  fireAt(b1, diamond);
  stepN(sim, 1 / 240, 40);
  assert.equal(diamond.burnDps, 3.0, 'burn capped at maxDps');
});

test('heart block appends standard balls to the tail of a typed queue', () => {
  const sim = createSimulation(lvl(['. . . . 89 . . . .'], 3), { seed: 1, allocation: { heavy: 1 } });
  launch(sim, 0);
  damageBlock(sim, block(sim, 89), 99, { kind: 'hit' });
  stepN(sim, 1 / 60, 3);
  assert.ok(sim.spawnQueue.length >= 5, `queue grew: ${sim.spawnQueue.length}`);
  assert.ok(sim.spawnQueue.slice(-5).every(id => id === 'standard'));
});

test('hand-made legacy balls (no type fields) still work', () => {
  const sim = createSimulation(lvl(['. . . . . . . . .', '. . . . 1 . . . .'], 1), { seed: 1 });
  launch(sim, 0); sim.pending = 0;
  const glass = block(sim, 1);
  const ball = { id: 1000, x: glass.cx, y: glass.cy + 60, vx: 0, vy: -BALL_SPEED, speedFactor: 1, dmgBonus: 0, life: 0, bounces: 0, pierced: new Set(), gateHits: new Set(), portalCd: new Map(), vertStreak: 0, justBounced: false, dead: false };
  sim.balls.push(ball);
  stepN(sim, 1 / 240, 60);
  assert.equal(glass.alive, false);
});

// ---------- preview ----------

test('preview mirrors a piercer first ball: no bounce points on pierced blocks, bounces off locked', () => {
  const sim = createSimulation(lvl([
    '. . . . 4 . . . .',
    '. . . . 4 . . . .',
    '. . . . 4 . . . .',
    '. . . . 4 . . . .',
    '. . . . 4 . . . .',
    '. . . . 4 . . . .',
  ], 2), { seed: 1 });
  const info = {};
  const pierced = previewTrajectory(sim.blocks, 0, 10, info, { ballType: 'piercer' });
  const standard = previewTrajectory(sim.blocks, 0, 10, {}, {});
  assert.ok(info.firstHit && info.firstHit.gid === 4);
  assert.ok(pierced[1].y < 380, `piercer first bounce high up (after piercing 3): y=${pierced[1].y}`);
  assert.ok(standard[1].y > 500, `standard first bounce at bottom brick: y=${standard[1].y}`);

  const lockedSim = createSimulation(lvl(['85 . . . 86 . . . .'], 2), { seed: 1 });
  const lockedPts = previewTrajectory(lockedSim.blocks, 0, 10, null, { ballType: 'piercer', unlocked: false });
  assert.ok(lockedPts[1].y > 100, `piercer bounces off locked block: y=${lockedPts[1].y}`);
});

test('preview mirrors heavy radius and damage', () => {
  const sim = createSimulation(lvl(['. . . . . . . . .', '. . . . 4 . . . .'], 3), { seed: 1 });
  const std = previewTrajectory(sim.blocks, 0, 10, null, {});
  const heavy = previewTrajectory(sim.blocks, 0, 10, null, { ballType: 'heavy' });
  assert.ok(heavy[1].y - std[1].y >= 2, `heavy bounce lower by radius delta: ${heavy[1].y} vs ${std[1].y}`);
});

// ---------- determinism + soak ----------

test('mixed loadout simulation is deterministic', () => {
  const l = LEVELS[3];
  const alloc = presetAllocation('balanced', l.burst);
  const a = simulate(l, l.solutionAngle, { seed: 7, maxTime: 40, allocation: alloc });
  const b = simulate(l, l.solutionAngle, { seed: 7, maxTime: 40, allocation: alloc });
  assert.equal(a.score, b.score);
  assert.equal(a.destroyedCount, b.destroyedCount);
  assert.equal(a.totalSpawned, b.totalSpawned);
  assert.deepEqual(a.events.map(e => e.kind), b.events.map(e => e.kind));
});

test('soak: every loadout family finishes cleanly on sampled levels/angles', () => {
  const loadouts = ['heavy', 'swarm', 'piercer', 'explosive', 'splitter', 'frost', 'ember', null];
  for (const l of LEVELS.slice(0, 5)) {
    for (const ang of [-45, 0, 40]) {
      for (const loadout of loadouts) {
        const sim = simulate(l, ang, { maxTime: 25, loadout });
        assert.equal(sim.phase, 'done', `L${l.id}@${ang} ${loadout}`);
        assert.ok(sim.result === 'win' || sim.result === 'fail');
        assert.ok(Number.isFinite(sim.score) && sim.score >= 0);
        assert.ok(sim.time <= 26, `L${l.id} time ${sim.time}`);
        assert.ok(sim.totalSpawned <= 900, 'ball cap respected');
        for (const bl of sim.balls) assert.ok(Number.isFinite(bl.x + bl.y + bl.vx + bl.vy));
        for (const bk of sim.blocks) assert.ok(Number.isFinite(bk.hp));
      }
      const preset = simulate(l, ang, { maxTime: 25, allocation: presetAllocation('balanced', l.burst) });
      assert.equal(preset.phase, 'done', `L${l.id}@${ang} balanced`);
    }
  }
});
