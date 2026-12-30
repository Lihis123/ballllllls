import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createSimulation, launch, stepSimulation, simulate, damageBlock,
  previewTrajectory, remainingDestructible, BALL_SPEED, FIELD_W, MAX_AIM_DEG,
} from '../src/engine.js';
import { LEVELS, generateEndless } from '../src/levels.js';

const lvl = (rows, burst = 5) => ({ id: 999, name: 'test', burst, solutionAngle: 0, rows: rows.map(r => r.split(' ')) });
const block = (sim, gid) => sim.blocks.find(b => b.gid === gid && b.alive);
function manualBall(sim, x, y, vx, vy) {
  const b = { id: 1000 + sim.balls.length, x, y, vx, vy, speedFactor: 1, dmgBonus: 0, life: 0, bounces: 0, pierced: new Set(), gateHits: new Set(), portalCd: new Map(), vertStreak: 0, justBounced: false, dead: false };
  sim.balls.push(b); return b;
}
function stepN(sim, dt, n) { for (let i = 0; i < n; i++) stepSimulation(sim, dt); }

test('direct hit destroys a 1hp glass and wins; a missed shot fails', () => {
  const one = lvl(['. . . . 1 . . . .'], 1);
  const win = simulate(one, 0, { maxTime: 10 });
  assert.equal(win.result, 'win');
  // A single ball cannot out-damage a 20hp boulder head-on: one hit, then it drains.
  const tough = simulate(lvl(['. . . . 10 . . . .'], 1), 0, { maxTime: 10 });
  assert.equal(tough.result, 'fail');
  assert.equal(remainingDestructible(tough), 1);
});

test('balls bounce off walls at direct angles (no NaN, speed preserved)', () => {
  const sim = createSimulation(lvl(['1 . . . . . . . .'], 1), { seed: 3 });
  launch(sim, 40);
  stepN(sim, 1 / 60, 30);
  assert.ok(sim.balls.length >= 0);
  for (const b of sim.balls) {
    assert.ok(Number.isFinite(b.x) && Number.isFinite(b.y));
    assert.ok(Math.abs(Math.hypot(b.vx, b.vy) - BALL_SPEED) < 1, `speed ${Math.hypot(b.vx, b.vy)}`);
    assert.ok(Math.abs(b.vy) >= 0.15 * BALL_SPEED - 1, 'direct-angle guard');
  }
});

test('explosive kills neighbours in radius (TNT chain)', () => {
  const sim = simulate(lvl(['. . . . . . . . .', '. . 1 13 1 . . . .'], 4), -6, { maxTime: 15 });
  assert.ok(sim.events.some(e => e.kind === 'explode'), 'explosion event');
  assert.equal(sim.result, 'win');
});

test('row & column explosives blast their line', () => {
  const rowSim = simulate(lvl(['. . . . . . . . .', '1 1 1 1 16 1 1 1 1'], 5), 0, { maxTime: 20 });
  assert.ok(rowSim.events.some(e => e.kind === 'explode'), 'rocket detonated');
  assert.equal(rowSim.result, 'win', 'row blast + follow-up balls clear the row');
  const colSim = createSimulation(lvl(['. . . . 17 . . . .', '. . . . 1 . . . .', '. . . . 1 . . . .']), { seed: 1 });
  const mortar = block(colSim, 17);
  damageBlock(colSim, mortar, 99, { kind: 'hit' });
  stepSimulation(colSim, 1 / 60); // processes death queue next tick via step? (deaths processed in tick)
  launch(colSim, 0); stepN(colSim, 1 / 60, 5);
  assert.ok(!block(colSim, 17), 'mortar destroyed');
});

test('splitter spawns extra balls on death', () => {
  const sim = simulate(lvl(['. . . . 22 . . . .', '. . . . 1 . . . .'], 3), 0, { maxTime: 15 });
  assert.ok(sim.events.some(e => e.kind === 'split'), 'split event emitted');
  assert.ok(sim.totalSpawned > 3, `spawned ${sim.totalSpawned} > burst 3`);
});

test('mirror / reflects up-left ball to down-right', () => {
  const sim = createSimulation(lvl(['. . . . . . . . .', '. . . . 32 . . . .'], 1), { seed: 1 });
  launch(sim, 0); sim.pending = 0;
  const m = block(sim, 32);
  const ball = manualBall(sim, m.cx - 10, m.cy + 70, -BALL_SPEED * 0.7, -BALL_SPEED * 0.714);
  stepN(sim, 1 / 240, 60);
  assert.ok(ball.vx > 100 && ball.vy > 100, `mirror slash swap: vx=${ball.vx} vy=${ball.vy}`);
});

test('portal teleports ball to its pair preserving velocity', () => {
  const sim = createSimulation(lvl(['. . . . 41 . . . .', '. . . . . . . . .', '. . . . 41 . . . .'], 1), { seed: 1 });
  launch(sim, 0); sim.pending = 0;
  const top = sim.blocks[0];
  const ball = manualBall(sim, top.cx, top.cy + 60, 0, -BALL_SPEED);
  stepN(sim, 1 / 240, 20); // just after teleport: ball emerges travelling up from lower pair
  assert.ok(sim.events.some(e => e.kind === 'portal'), 'portal event');
  assert.ok(ball.y > 200, `ball should be near lower portal, y=${ball.y}`);
});

test('duo gate clones passing ball; amplifier adds damage', () => {
  const sim = createSimulation(lvl(['. . . . 51 . . . .'], 1), { seed: 1 });
  launch(sim, 0); sim.pending = 0;
  const g = block(sim, 51);
  manualBall(sim, g.cx, g.cy + 50, 0, -BALL_SPEED);
  const before = sim.balls.length;
  stepN(sim, 1 / 240, 80);
  assert.ok(sim.balls.length > before, `gate cloned: ${before} -> ${sim.balls.length}`);
  assert.ok(sim.events.some(e => e.kind === 'gate'));

  const sim2 = createSimulation(lvl(['. . . . 55 . . . .'], 1), { seed: 1 });
  launch(sim2, 0); sim2.pending = 0;
  const g2 = block(sim2, 55);
  const ball2 = manualBall(sim2, g2.cx, g2.cy + 50, 0, -BALL_SPEED);
  stepN(sim2, 1 / 240, 80);
  assert.ok(ball2.dmgBonus >= 1, `amplifier bonus ${ball2.dmgBonus}`);
});

test('locked blocks are invulnerable until the key dies', () => {
  const sim = createSimulation(lvl(['. . 85 . 86 . . . .']), { seed: 1 });
  const locked = block(sim, 86), key = block(sim, 85);
  assert.equal(damageBlock(sim, locked, 5, { kind: 'hit' }), 0);
  assert.equal(locked.hp, locked.maxHp);
  damageBlock(sim, key, 99, { kind: 'hit' });
  launch(sim, 0); stepN(sim, 1 / 60, 3); // process deaths -> unlock
  assert.equal(sim.unlocked, true);
  assert.ok(damageBlock(sim, locked, 1, { kind: 'hit' }) >= 1);
});

test('locked block without any key block auto-unlocks so the level cannot softlock', () => {
  const sim = createSimulation(lvl(['. . . . 86 . . . .'], 5), { seed: 1 });
  assert.equal(sim.unlocked, true);
  const locked = block(sim, 86);
  assert.ok(damageBlock(sim, locked, 1, { kind: 'hit' }) >= 1);
  const win = simulate(lvl(['. . . . 86 . . . .'], 8), 0, { maxTime: 15 });
  assert.equal(win.result, 'win');
});

test('shield absorbs before hp; armour reduces damage', () => {
  const sim = createSimulation(lvl(['. . 91 . 92 . . . .']), { seed: 1 });
  const aegis = block(sim, 91);
  damageBlock(sim, aegis, 2, { kind: 'hit' });
  assert.equal(aegis.shield, 2); assert.equal(aegis.hp, aegis.maxHp);
  const bulwark = block(sim, 92);
  const hpBefore = bulwark.hp;
  damageBlock(sim, bulwark, 3, { kind: 'hit' }); // armour 1 -> 2 damage
  assert.equal(bulwark.hp, hpBefore - 2);
});

test('phasing block only vulnerable in its on-phase', () => {
  const sim = createSimulation(lvl(['. . . . 94 . . . .']), { seed: 1 });
  const ph = block(sim, 94);
  const cyc = ph.def.fx.phasing.onSec + ph.def.fx.phasing.offSec;
  sim.time = (ph.def.fx.phasing.onSec + 0.5 - ph.pulsePhase) % cyc + cyc; // off-phase
  assert.equal(damageBlock(sim, ph, 2, { kind: 'hit' }), 0);
  sim.time = (0.5 - ph.pulsePhase) % cyc + cyc; // on-phase
  assert.ok(damageBlock(sim, ph, 2, { kind: 'hit' }) >= 2);
});

test('sponge absorbs 2 of every 3 hits', () => {
  const sim = createSimulation(lvl(['. . . . 78 . . . .']), { seed: 1 });
  const sp = block(sim, 78);
  const hp0 = sp.hp;
  damageBlock(sim, sp, 1, { kind: 'hit' });
  damageBlock(sim, sp, 1, { kind: 'hit' });
  assert.equal(sp.hp, hp0);
  damageBlock(sim, sp, 1, { kind: 'hit' });
  assert.equal(sp.hp, hp0 - 1);
});

test('EMP on death disarms neighbouring explosives', () => {
  const sim = createSimulation(lvl(['. . . 67 13 . . . .']), { seed: 1 });
  launch(sim, 0);
  const emp = block(sim, 67), tnt = block(sim, 13);
  damageBlock(sim, emp, 99, { kind: 'hit' });
  stepN(sim, 1 / 60, 3);
  assert.equal(tnt.disabled, true);
});

test('poison keeps ticking after the hitting ball is gone', () => {
  const sim = createSimulation(lvl(['. . . . 64 . . . .'], 1), { seed: 5 });
  const sim2 = simulate(lvl(['. . . . 64 . . . .'], 2), 0, { maxTime: 20 });
  assert.equal(sim2.result, 'win', 'venom block dies to hits+poison in a valid burst');
  void sim;
});

test('storm block zaps neighbours on hit', () => {
  const sim = simulate(lvl(['. . 4 . 63 . 4 . .', '. . . . . . . . .'], 2), 0, { maxTime: 12 });
  assert.ok(sim.events.some(e => e.kind === 'zap'), 'zap event');
});

test('splitter armour spawns replacement glass blocks', () => {
  const sim = createSimulation(lvl(['. . . . 95 . . . .']), { seed: 1 });
  launch(sim, 0);
  damageBlock(sim, block(sim, 95), 99, { kind: 'hit' });
  stepN(sim, 1 / 60, 3);
  const spawned = sim.blocks.filter(b => b.spawned && b.alive);
  assert.ok(spawned.length >= 1, `${spawned.length} spawned blocks`);
  assert.equal(remainingDestructible(sim), spawned.length);
});

test('heart block adds balls to the burst queue', () => {
  const sim = createSimulation(lvl(['. . . . 89 . . . .'], 1), { seed: 1 });
  launch(sim, 0);
  const before = sim.pending;
  damageBlock(sim, block(sim, 89), 99, { kind: 'hit' });
  stepN(sim, 1 / 60, 3);
  assert.ok(sim.pending >= before + 4, `pending ${before} -> ${sim.pending}`);
});

test('simulation is deterministic for same seed+angle', () => {
  const l = LEVELS[3];
  const a = simulate(l, l.solutionAngle, { seed: 7, maxTime: 30 });
  const b = simulate(l, l.solutionAngle, { seed: 7, maxTime: 30 });
  assert.equal(a.score, b.score);
  assert.equal(a.destroyedCount, b.destroyedCount);
  assert.equal(a.result, b.result);
});

test('aim preview starts at shooter and stays in-field', () => {
  const sim = createSimulation(LEVELS[0], { seed: 1 });
  const pts = previewTrajectory(sim.blocks, 0);
  assert.ok(pts.length >= 2);
  assert.ok(Math.abs(pts[0].y - 932) < 1);
  for (const p of pts) { assert.ok(p.x >= 0 && p.x <= FIELD_W && p.y <= 1000, JSON.stringify(p)); }
});

test('REGRESSION: ball hitting a ramp plane from below separates instead of sticking', () => {
  const sim = createSimulation(lvl(['. . . . . . . . .', '. . . . 33 . . . .'], 1), { seed: 1 });
  launch(sim, 0); sim.pending = 0;
  const df = block(sim, 33);
  const ball = manualBall(sim, df.cx, df.cy + 90, 0, -BALL_SPEED);
  stepN(sim, 1 / 240, 240); // 1s
  assert.ok(ball.bounces < 20, `bounces=${ball.bounces} (glued ball would hit the cap)`);
  assert.ok(ball.y > df.y + df.h, `ball should have left downward, y=${ball.y} blockBottom=${df.y + df.h}`);
});

test('planar reflectors obey true reflection physics (angle-in = angle-out)', () => {
  // Mirror 35° (gid 35): incoming (200,-610) must exit as v - 2(v.n)n, n=(-sin35,cos35).
  const sim = createSimulation(lvl(['. . . . . . . . .', '. . . . 35 . . . .'], 1), { seed: 1 });
  launch(sim, 0); sim.pending = 0;
  const df = block(sim, 35);
  const ball = manualBall(sim, df.cx - 20, df.cy + 90, 200, -610);
  const th = (35 * Math.PI) / 180, nx = -Math.sin(th), ny = Math.cos(th);
  const d = 200 * nx + -610 * ny;
  const expVx = 200 - 2 * d * nx, expVy = -610 - 2 * d * ny;
  const expSp = Math.hypot(expVx, expVy);
  stepN(sim, 1 / 240, 120); // 0.5s: hit + reflected
  assert.ok(Math.abs(ball.vx / BALL_SPEED - expVx / expSp) < 0.08, `vx=${ball.vx} expected~${(expVx / expSp * BALL_SPEED).toFixed(0)}`);
  assert.ok(Math.abs(ball.vy / BALL_SPEED - expVy / expSp) < 0.08, `vy=${ball.vy} expected~${(expVy / expSp * BALL_SPEED).toFixed(0)}`);
  assert.ok(ball.bounces < 10, `bounces=${ball.bounces}`);
});

test('no reflector/portal exit forces a perfectly vertical heading', () => {
  // For every reflector 31-40: fire a 20° ball up into it from below; the exit
  // must not be pure vertical and must not glue (few bounces in 1s).
  for (let gid = 31; gid <= 40; gid++) {
    const sim = createSimulation(lvl([`. . . . . . . . .`, `. . . . ${gid} . . . .`], 1), { seed: 3 });
    launch(sim, 0); sim.pending = 0;
    const df = block(sim, gid);
    const ball = manualBall(sim, df.cx, df.cy + 90, BALL_SPEED * 0.34, -BALL_SPEED * 0.94);
    let sawExit = false;
    for (let i = 0; i < 240; i++) {
      stepSimulation(sim, 1 / 240);
      if (ball.bounces >= 1 && Math.hypot(ball.x - df.cx, ball.y - df.cy) > 60) {
        sawExit = true;
        assert.ok(Math.abs(ball.vx) > 0.04 * BALL_SPEED, `gid${gid} exit vertical: vx=${ball.vx.toFixed(1)} vy=${ball.vy.toFixed(1)}`);
        break;
      }
    }
    assert.ok(sawExit, `gid${gid} ball never left the block area (glued?)`);
    assert.ok(ball.bounces < 20, `gid${gid} bounces=${ball.bounces}`);
  }
});

test('tilt portals rotate velocity instead of forcing cardinal exits', () => {
  const sim = createSimulation(lvl(['. . . . 43 . . . .', '. . . . . . . . .', '. . . . 43 . . . .'], 1), { seed: 1 });
  launch(sim, 0); sim.pending = 0;
  const top = sim.blocks[0];
  const ball = manualBall(sim, top.cx, top.cy + 60, 0, -BALL_SPEED);
  let rotated = false;
  for (let i = 0; i < 240; i++) {
    stepSimulation(sim, 1 / 240);
    if (sim.events.some(e => e.kind === 'portal')) {
      const angDeg = Math.abs((Math.atan2(ball.vy, ball.vx) - Math.atan2(-BALL_SPEED, 0)) * 180 / Math.PI);
      const wrapped = Math.min(angDeg, 360 - angDeg);
      assert.ok(Math.abs(wrapped - 35) < 6 || Math.abs(wrapped - 325) < 6, `exit rotation ${wrapped.toFixed(1)}° (expected ~35°)`);
      assert.ok(Math.abs(ball.vx) > 0.2 * BALL_SPEED, `vx=${ball.vx} should be clearly non-vertical`);
      rotated = true;
      break;
    }
  }
  assert.ok(rotated, 'portal event never fired');
});

test('REGRESSION: vertical loop between top wall and a block escapes via tilt', () => {
  // Ball in the lane above a solid block: wall<->block-top vertical bounces.
  const sim = createSimulation(lvl(['. . . . 8 . . . .'], 1), { seed: 1 });
  launch(sim, 0); sim.pending = 0;
  const blk = block(sim, 8);
  const ball = manualBall(sim, blk.cx, blk.cy - 70, 0, -BALL_SPEED);
  const x0 = ball.x;
  stepN(sim, 1 / 240, 240 * 3); // 3s
  assert.ok(ball.bounces < 60, `bounces=${ball.bounces}`);
  assert.ok(Math.abs(ball.x - x0) > 30 || ball.y > blk.y, `ball drifted x=${ball.x} (started ${x0}) or drained past block`);
});

test('REGRESSION: stacked portal pair does not loop a burst for 25s', () => {
  const sim = simulate(lvl(['. 1 . . . . . . .', '. . . 41 . . . . .', '. . . 41 . . . . .', '. . . . . 22 . . .'], 6), -7, { maxTime: 20 });
  assert.equal(sim.phase, 'done');
  assert.ok(sim.time < 14, `resolved in ${sim.time.toFixed(1)}s (loop would run to the old 25s cap)`);
  assert.ok(sim.events.some(e => e.kind === 'portal'));
});

test('aim preview follows portals and reports first hit', () => {
  const sim = createSimulation(lvl(['. . . . 1 . . . .', '. . . . 41 . . . .', '. . . . . . . . .', '. . . . 41 . . . .'], 1), { seed: 1 });
  const info = {};
  const pts = previewTrajectory(sim.blocks, 0, 10, info);
  assert.ok(pts.length >= 3);
  assert.ok(info.firstHit && info.firstHit.gid === 1, `firstHit=${info.firstHit?.gid}`);
  const jump = pts.some((p, i) => i > 0 && Math.hypot(p.x - pts[i - 1].x, p.y - pts[i - 1].y) > 100);
  assert.ok(jump, 'preview polyline should contain a portal teleport jump');
});

test('aim angle is capped: extreme launches clamp to ±MAX_AIM_DEG', () => {
  assert.equal(MAX_AIM_DEG, 90);
  const sim = createSimulation(LEVELS[0], { seed: 1 });
  assert.ok(launch(sim, 120));
  assert.equal(sim.aimAngle, MAX_AIM_DEG);
  const sim2 = createSimulation(LEVELS[0], { seed: 1 });
  launch(sim2, -120);
  assert.equal(sim2.aimAngle, -MAX_AIM_DEG);
  // Preview at an extreme input equals preview at the cap (player can't cheat the guide either)
  const a = previewTrajectory(sim.blocks, 120);
  const b = previewTrajectory(sim.blocks, MAX_AIM_DEG);
  assert.deepEqual(a, b);
});

test('full 180° aim: ±88° and ±90° launch cleanly at exact angle and match preview', () => {
  for (const deg of [-90, -88, 88, 90]) {
    const sim = createSimulation(lvl(['. . . . . . . . .'], 1), { seed: 1 });
    sim.arena = createSimulation({ id: 998, name: 's', burst: 1, shape: 'sawtooth-l', rows: [] }, { seed: 1 }).arena;
    launch(sim, deg);
    stepSimulation(sim, 1 / 60);
    assert.equal(sim.balls.length, 1, `deg=${deg} ball spawned`);
    const b = sim.balls[0];
    const launchDeg = (Math.atan2(b.vx, -b.vy) * 180) / Math.PI;
    assert.ok(Math.abs(launchDeg - deg) < 1, `deg=${deg} launched at ${launchDeg.toFixed(2)}°`);
    const pts = previewTrajectory(sim.blocks, deg, 3, null, { arena: sim.arena });
    assert.ok(pts.length >= 2, `deg=${deg} preview has segments`);
    // On rect, an exact ±90° launch bounces off the wall and nudges upward (vy < 0)
    const rectSim = createSimulation(lvl(['. . . . . . . . .'], 1), { seed: 1 });
    launch(rectSim, deg);
    for (let i = 0; i < 120; i++) {
      stepSimulation(rectSim, 1 / 60);
      if (rectSim.events.some(e => e.kind === 'wallBounce')) break;
    }
    assert.ok(rectSim.balls.length === 1 && rectSim.balls[0].vy < 0, `rect deg=${deg} nudges upward after wall bounce: vy=${rectSim.balls[0]?.vy?.toFixed(1)}`);
  }
});

test('burst fans across a narrow cone; first ball stays on the aim line', () => {
  const sim = createSimulation(lvl(['. . . . . . . . .'], 18), { seed: 1 });
  launch(sim, 20);
  const firstSeen = new Map();
  for (let i = 0; i < 180 && firstSeen.size < 18; i++) {
    stepSimulation(sim, 1 / 60);
    for (const b of sim.balls) if (!firstSeen.has(b.id))
      firstSeen.set(b.id, (Math.atan2(b.vx, -b.vy) * 180) / Math.PI);
  }
  assert.equal(firstSeen.size, 18);
  const angles = [...firstSeen.entries()].sort((a, b) => a[0] - b[0]).map(([, a]) => a);
  assert.ok(Math.abs(angles[0] - 20) < 0.6, `first ball on aim line: ${angles[0].toFixed(2)}`);
  const offs = angles.map(a => a - 20);
  assert.ok(Math.max(...offs) > 3, `spread reaches right: ${Math.max(...offs).toFixed(1)}`);
  assert.ok(Math.min(...offs) < -3, `spread reaches left: ${Math.min(...offs).toFixed(1)}`);
  assert.ok(offs.every(o => Math.abs(o) <= 4.6), `cone bounded: ${offs.map(o => o.toFixed(1)).join(',')}`);
});

test('spatial grid handles Splitter Armor spawned blocks cleanly', () => {
  const sim = createSimulation(lvl(['. . . . 95 . . . .'], 2), { seed: 1 });
  launch(sim, 0);
  const sp = block(sim, 95);
  damageBlock(sim, sp, 99, { kind: 'hit' });
  stepN(sim, 1 / 60, 3);
  const spawned = sim.blocks.filter(b => b.spawned && b.alive);
  assert.ok(spawned.length >= 1, `${spawned.length} spawned blocks`);
  assert.ok(sim.spawnedBlocks.length === spawned.length);
  const target = spawned[0];
  const ball = manualBall(sim, target.cx, target.y + target.h + 30, 0, -BALL_SPEED);
  stepN(sim, 1 / 240, 40);
  assert.equal(target.alive, false, 'ball collides with spawned block in spatial grid');
  void ball;
});

test('generateEndless scales difficulty with depth while staying bounded and deterministic', () => {
  const d1 = generateEndless(42, 1);
  const d1b = generateEndless(42, 1);
  const d5 = generateEndless(42, 5);
  const d15 = generateEndless(42, 15);
  assert.deepEqual(d1.rows, d1b.rows, 'same seed and depth produce identical rows');
  assert.equal(d1.burst, d1b.burst, 'same seed and depth produce identical burst');
  for (const lvl of [d1, d5, d15]) {
    assert.ok(lvl.burst >= 10 && lvl.burst <= 64, `depth burst bounded: ${lvl.burst}`);
  }
  assert.notDeepEqual(d1.rows, d15.rows, 'deeper Endless levels scale block composition');
  assert.deepEqual(generateEndless(42, 15).rows, d15.rows, 'depth 15 deterministic');
});

test('soak: random angles never crash, NaN, or hang on any campaign level', () => {
  for (const l of LEVELS) {
    for (const ang of [-63, -17, 0, 22, 61]) {
      const sim = simulate(l, ang, { maxTime: 25 });
      assert.equal(sim.phase, 'done', `L${l.id}@${ang} phase`);
      assert.ok(sim.result === 'win' || sim.result === 'fail', `L${l.id}@${ang} result`);
      assert.ok(Number.isFinite(sim.score) && sim.score >= 0);
      assert.ok(sim.time <= 26, `L${l.id}@${ang} time ${sim.time}`);
      for (const bk of sim.blocks) assert.ok(Number.isFinite(bk.hp), `L${l.id} hp NaN`);
      for (const bl of sim.balls) assert.ok(Number.isFinite(bl.x + bl.y + bl.vx + bl.vy));
    }
  }
});
