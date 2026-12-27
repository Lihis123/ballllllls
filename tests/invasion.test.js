import test from 'node:test';
import assert from 'node:assert/strict';
import { INVASION_BASE_LEVELS, INVASION_LEVELS, invasionLevelById, isInvasionLevelId } from '../src/invasionLevels.js';
import { LEVELS } from '../src/levels.js';
import { BLOCK_MAP } from '../src/blocks.js';
import { ENEMY_TYPES, enemyFitsArena } from '../src/enemies.js';
import { getShape, shapeFitsLevel } from '../src/shapes.js';
import { simulate, remainingDestructible, remainingEnemies } from '../src/engine.js';

test('10 Invasion base levels and 10 full levels are unique, valid, and distinct from campaign', () => {
  assert.equal(INVASION_BASE_LEVELS.length, 10);
  assert.equal(INVASION_LEVELS.length, 10);
  assert.deepEqual(INVASION_LEVELS.map((l) => l.id), Array.from({ length: 10 }, (_, i) => 201 + i));

  const campNames = new Set(LEVELS.map((l) => l.name));
  const campLayouts = new Set(LEVELS.map((l) => l.rows.map((r) => r.join(' ')).join('|')));
  const seenNames = new Set();
  const seenLayouts = new Set();
  let prevShape = null;

  for (const lvl of INVASION_BASE_LEVELS) {
    assert.ok(!campNames.has(lvl.name), `Invasion name collides with campaign: ${lvl.name}`);
    assert.ok(!seenNames.has(lvl.name), `Duplicate Invasion name: ${lvl.name}`);
    seenNames.add(lvl.name);

    const key = lvl.rows.map((r) => r.join(' ')).join('|');
    assert.ok(!campLayouts.has(key), `Invasion layout collides with campaign: L${lvl.id}`);
    assert.ok(!seenLayouts.has(key), `Duplicate Invasion layout: L${lvl.id}`);
    seenLayouts.add(key);

    assert.notEqual(lvl.shape, 'rect');
    assert.notEqual(lvl.shape, prevShape, `Consecutive duplicate shape ${lvl.shape} at L${lvl.id}`);
    prevShape = lvl.shape;

    const arena = getShape(lvl.shape);
    assert.equal(shapeFitsLevel(arena, lvl), true, `L${lvl.id} does not fit ${lvl.shape}`);

    for (const row of lvl.rows) {
      assert.equal(row.length, 9);
      for (const tok of row) {
        if (tok === '.') continue;
        assert.ok(BLOCK_MAP[Number(tok)], `L${lvl.id} unknown block ${tok}`);
      }
    }
  }

  assert.equal(isInvasionLevelId(201), true);
  assert.equal(isInvasionLevelId(210), true);
  assert.equal(isInvasionLevelId(1), false);
  assert.equal(invasionLevelById(205)?.name, 'Phantom Corridor');
});

test('all 5 enemy types appear in Invasion, Level 10 has all 5, and all tracks fit their arena', () => {
  const seenTypes = new Set();
  for (const lvl of INVASION_LEVELS) {
    const arena = getShape(lvl.shape);
    assert.ok(Array.isArray(lvl.enemies) && lvl.enemies.length >= 2, `L${lvl.id} needs >= 2 enemies`);
    for (const spec of lvl.enemies) {
      seenTypes.add(spec.type);
      assert.equal(enemyFitsArena(arena, spec, lvl.rows), true, `L${lvl.id} enemy ${spec.type} out of bounds`);
    }
  }
  assert.equal(seenTypes.size, ENEMY_TYPES.length, 'all 5 enemy types must appear');
  const bossTypes = new Set(INVASION_LEVELS[9].enemies.map((e) => e.type));
  assert.equal(bossTypes.size, 5, 'Level 10 must include all 5 enemy types');
});

test('Stage A: all 10 normal base Invasion levels are solvable in one burst', () => {
  for (const lvl of INVASION_BASE_LEVELS) {
    const sim = simulate(lvl, lvl.baseSolutionAngle, { maxTime: 30 });
    assert.equal(sim.result, 'win', `BASE L${lvl.id} ${lvl.name}@${lvl.baseSolutionAngle}° rem=${remainingDestructible(sim)}`);
    assert.ok(sim.time <= 30);
  }
});

test('Stage B: all 10 full moving-enemy Invasion levels are solvable in one burst', () => {
  for (const lvl of INVASION_LEVELS) {
    const sim = simulate(lvl, lvl.solutionAngle, { maxTime: 30 });
    assert.equal(
      sim.result,
      'win',
      `FULL L${lvl.id} ${lvl.name}@${lvl.solutionAngle}° remB=${remainingDestructible(sim)} remE=${remainingEnemies(sim)} t=${sim.time.toFixed(1)}`,
    );
    assert.equal(remainingDestructible(sim), 0);
    assert.equal(remainingEnemies(sim), 0);
    assert.ok(sim.time <= 30);
    assert.ok(Math.abs(lvl.solutionAngle) <= 48);
  }
});
