import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  FIELD_W, FIELD_H, GRID_TOP,
  SHAPES, getShape, pointInArena, shapeFitsLevel, resolveArenaWalls, clampInsideArena,
} from '../src/shapes.js';
import {
  createSimulation, launch, stepSimulation, previewTrajectory,
  BALL_SPEED, BALL_R, SHOOTER,
} from '../src/engine.js';
import { LEVELS, generateEndless } from '../src/levels.js';

const lvl = (rows, burst = 5, shape = 'rect') => ({
  id: 999, name: 'test', burst, solutionAngle: 0, shape,
  rows: rows.map(r => r.split(' ')),
});

test('all shapes in SHAPES have valid bounds, inward normals, clear shooter zone, and valid drain', () => {
  assert.ok(SHAPES.length >= 16, `expected >= 16 shapes, got ${SHAPES.length}`);
  for (const raw of SHAPES) {
    const sh = getShape(raw.id);
    assert.ok(sh.points.length >= 4, `${sh.id} has >= 4 points`);
    assert.ok(sh.drainLeft >= 0 && sh.drainLeft <= 190, `${sh.id} drainLeft=${sh.drainLeft}`);
    assert.ok(sh.drainRight >= 530 && sh.drainRight <= FIELD_W, `${sh.id} drainRight=${sh.drainRight}`);
    assert.equal(sh.points[0][1], FIELD_H, `${sh.id} starts at bottom`);
    assert.equal(sh.points[sh.points.length - 1][1], FIELD_H, `${sh.id} ends at bottom`);
    for (const [x, y] of sh.points) {
      assert.ok(x >= 0 && x <= FIELD_W && y >= 0 && y <= FIELD_H, `${sh.id} vertex (${x},${y}) in bounds`);
    }
    for (const seg of sh.segments) {
      const nl = Math.hypot(seg.nx, seg.ny);
      assert.ok(Math.abs(nl - 1) < 1e-6, `${sh.id} unit normal`);
      assert.ok(Math.abs(seg.tx * seg.nx + seg.ty * seg.ny) < 1e-6, `${sh.id} orthogonal normal`);
    }
    // Shooter must be strictly inside with clearance from all walls
    assert.ok(pointInArena(sh, SHOOTER.x, SHOOTER.y), `${sh.id} contains SHOOTER`);
    const clamped = clampInsideArena(sh, SHOOTER.x, SHOOTER.y, BALL_R + 20);
    assert.ok(Math.hypot(clamped.x - SHOOTER.x, clamped.y - SHOOTER.y) < 1e-3, `${sh.id} shooter clear`);
  }
});

test('shapeFitsLevel passes for all 100 campaign levels and 25 seeded Endless levels', () => {
  for (const l of LEVELS) {
    assert.notEqual(l.shape, 'rect', `L${l.id} ${l.name} should use an asymmetric non-rect shape`);
    assert.ok(shapeFitsLevel(l.shape, l), `L${l.id} ${l.name} fits shape ${l.shape}`);
  }
  for (let seed = 1; seed <= 25; seed++) {
    const e = generateEndless(seed);
    assert.notEqual(e.shape, 'rect', `Endless #${seed} should use non-rect shape`);
    assert.ok(shapeFitsLevel(e.shape, e), `Endless #${seed} fits shape ${e.shape}`);
  }
});

test('angled roof redirects a 0° shot sideways and overhang deflects extreme shot downward', () => {
  // gable-pinch roof: (0,104) -> (260,6) -> (720,98)
  // At x=360, shot straight up (0°) hits the down-right sloping roof facet (inward normal down-left)
  // and reflects leftward (vx < 0).
  const roofSim = createSimulation(lvl(['. . . . . . . . .'], 1, 'gable-pinch'), { seed: 1 });
  launch(roofSim, 0);
  for (let i = 0; i < 180; i++) {
    stepSimulation(roofSim, 1 / 60);
    if (roofSim.events.some(e => e.kind === 'wallBounce')) break;
  }
  assert.ok(roofSim.balls.length === 1, 'ball still alive after roof bounce');
  assert.ok(roofSim.balls[0].vx < -120, `0° shot deflected sideways by sloped roof: vx=${roofSim.balls[0].vx.toFixed(1)}`);

  // Overhang test: cant-left left overhang shelf [90,1000]->[12,830]->[165,675]
  // Extreme left shot (-58°) hits the underside of the overhang and deflects downward (vy > 0).
  const ohSim = createSimulation(lvl(['. . . . . . . . .'], 1, 'cant-left'), { seed: 1 });
  launch(ohSim, -58);
  for (let i = 0; i < 120; i++) {
    stepSimulation(ohSim, 1 / 60);
    if (ohSim.events.some(e => e.kind === 'wallBounce')) break;
  }
  assert.ok(ohSim.balls.length >= 1, 'ball present after overhang deflection');
  assert.ok(ohSim.balls[0].vy > 0, `extreme -58° shot deflected downward by overhang: vy=${ohSim.balls[0].vy.toFixed(1)}`);
});

test('corner and reflex-spur collision stability: no tunneling, no NaNs, speed preserved', () => {
  const shapesToTest = ['sawtooth-l', 'sawtooth-r', 'gable-pinch', 'cant-left', 'cant-right', 'chevron-vault', 'diamond-skew'];
  for (const shId of shapesToTest) {
    const sh = getShape(shId);
    for (const deg of [-90, -80, -60, -52, -35, -12, 0, 12, 35, 52, 60, 80, 90]) {
      const sim = createSimulation(lvl(['. . . . . . . . .'], 1, shId), { seed: 2 });
      launch(sim, deg);
      for (let i = 0; i < 240; i++) {
        stepSimulation(sim, 1 / 60);
        for (const b of sim.balls) {
          assert.ok(Number.isFinite(b.x) && Number.isFinite(b.y) && Number.isFinite(b.vx) && Number.isFinite(b.vy),
            `${shId}@${deg}° NaN`);
          assert.ok(b.x >= -1 && b.x <= FIELD_W + 1 && b.y >= -1 && b.y <= FIELD_H + 50,
            `${shId}@${deg}° tunneled (${b.x.toFixed(1)}, ${b.y.toFixed(1)})`);
          const sp = Math.hypot(b.vx, b.vy);
          assert.ok(Math.abs(sp - BALL_SPEED) < 2, `${shId}@${deg}° speed=${sp}`);
        }
      }
      // Verify direct resolveArenaWalls call on a concave corner point stays finite
      const st = { x: 20, y: 840, vx: -BALL_SPEED * 0.7, vy: -BALL_SPEED * 0.7 };
      resolveArenaWalls(sh, st, 60, 860, BALL_R);
      assert.ok(Number.isFinite(st.x + st.y + st.vx + st.vy));
    }
  }
});

test('previewTrajectory matches angled-wall reflection and maxDist truncates cleanly (excluding portal jumps)', () => {
  // 1. Sloped roof preview matches real first ball
  const sim = createSimulation(lvl(['. . . . . . . . .'], 1, 'gable-pinch'), { seed: 1 });
  const pts = previewTrajectory(sim.blocks, 0, 4, null, { arena: sim.arena });
  assert.ok(pts.length >= 3, 'preview bounces off roof');
  // Segment after roof hit should travel leftward (dx < 0), matching real physics
  assert.ok(pts[2].x < pts[1].x - 20, `preview reflects leftward: p1=(${pts[1].x.toFixed(0)},${pts[1].y.toFixed(0)}) p2=(${pts[2].x.toFixed(0)},${pts[2].y.toFixed(0)})`);

  // 2. maxDist truncates total non-jump distance
  const maxDist = 650;
  const info = {};
  const trunc = previewTrajectory(sim.blocks, 25, 8, info, { arena: sim.arena, maxDist });
  let dist = 0;
  for (let i = 1; i < trunc.length; i++) {
    if (!trunc[i].jump) dist += Math.hypot(trunc[i].x - trunc[i - 1].x, trunc[i].y - trunc[i - 1].y);
  }
  assert.ok(Math.abs(dist - maxDist) < 1.5, `truncated dist=${dist.toFixed(1)} expected=${maxDist}`);

  // 3. Portal teleport jumps are flagged with jump:true and excluded from maxDist
  const pSim = createSimulation(lvl([
    '. . . . 41 . . . .',
    '. . . . . . . . .',
    '. . . . 41 . . . .',
  ], 1, 'sawtooth-l'), { seed: 1 });
  const pPts = previewTrajectory(pSim.blocks, 0, 8, null, { arena: pSim.arena, maxDist: 1100 });
  assert.ok(pPts.some(p => p.jump), 'portal teleport landing point flagged jump:true');
  let pDist = 0;
  for (let i = 1; i < pPts.length; i++) {
    if (!pPts[i].jump) pDist += Math.hypot(pPts[i].x - pPts[i - 1].x, pPts[i].y - pPts[i - 1].y);
  }
  assert.ok(pDist <= 1101.5, `portal non-jump dist=${pDist.toFixed(1)} <= maxDist`);
  assert.ok(GRID_TOP === 112);
});
