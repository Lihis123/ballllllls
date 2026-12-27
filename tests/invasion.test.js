import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TOTAL_INVASION_LEVELS,
  INVASION_CHAPTERS,
  INVASION_BASE_LEVELS,
  INVASION_LEVELS,
  invasionLevelById,
  isInvasionLevelId,
} from '../src/invasionLevels.js';
import { LEVELS } from '../src/levels.js';
import { BLOCK_MAP } from '../src/blocks.js';
import { ENEMY_TYPES, enemyFitsArena } from '../src/enemies.js';
import { getShape, shapeFitsLevel } from '../src/shapes.js';
import { simulate, remainingDestructible, remainingEnemies } from '../src/engine.js';

test('50 Invasion base levels and 50 full levels are unique, valid, and distinct from campaign', () => {
  assert.equal(TOTAL_INVASION_LEVELS, 50);
  assert.equal(INVASION_CHAPTERS.length, 5);
  assert.equal(INVASION_BASE_LEVELS.length, 50);
  assert.equal(INVASION_LEVELS.length, 50);
  assert.deepEqual(INVASION_LEVELS.map((l) => l.id), Array.from({ length: 50 }, (_, i) => 201 + i));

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

    assert.notEqual(lvl.shape, 'rect', `L${lvl.id} must use sculpted shape`);
    assert.notEqual(lvl.shape, prevShape, `Consecutive duplicate shape ${lvl.shape} at L${lvl.id}`);
    prevShape = lvl.shape;

    const arena = getShape(lvl.shape);
    assert.equal(shapeFitsLevel(arena, lvl), true, `L${lvl.id} does not fit ${lvl.shape}`);

    const tokens = lvl.rows.flat();
    for (const row of lvl.rows) {
      assert.equal(row.length, 9);
      for (const tok of row) {
        if (tok === '.') continue;
        assert.ok(BLOCK_MAP[Number(tok)], `L${lvl.id} unknown block ${tok}`);
      }
    }
    if (tokens.some((t) => t === '86' || t === '87')) {
      assert.ok(tokens.includes('85'), `L${lvl.id} has locked/vault blocks without Key Block`);
    }

    // Matching non-adjacent portal pairs
    const portalPos = new Map();
    lvl.rows.forEach((row, r) => row.forEach((t, c) => {
      const id = Number(t);
      if (t !== '.' && id >= 41 && id <= 50) {
        if (!portalPos.has(id)) portalPos.set(id, []);
        portalPos.get(id).push([r, c]);
      }
    }));
    for (const [pid, pos] of portalPos) {
      assert.ok(pos.length >= 2, `L${lvl.id} portal ${pid} needs pair`);
      for (let i = 0; i < pos.length; i++) {
        for (let j = i + 1; j < pos.length; j++) {
          const dist = Math.max(Math.abs(pos[i][0] - pos[j][0]), Math.abs(pos[i][1] - pos[j][1]));
          assert.ok(dist > 1, `L${lvl.id} portal ${pid} adjacent at ${pos[i]} and ${pos[j]}`);
        }
      }
    }
  }

  assert.equal(isInvasionLevelId(201), true);
  assert.equal(isInvasionLevelId(250), true);
  assert.equal(isInvasionLevelId(251), false);
  assert.equal(isInvasionLevelId(1), false);
  assert.equal(invasionLevelById(205)?.name, 'Phantom Corridor');
  assert.equal(invasionLevelById(250)?.name, 'Overlord Citadel');
});

test('all 5 enemy types appear across Invasion, L10 & L50 have all 5, and all tracks fit their arena', () => {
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
  assert.equal(new Set(INVASION_LEVELS[9].enemies.map((e) => e.type)).size, 5, 'Level 10 must include all 5 enemy types');
  assert.equal(new Set(INVASION_LEVELS[49].enemies.map((e) => e.type)).size, 5, 'Level 50 must include all 5 enemy types');
  assert.ok(INVASION_LEVELS[49].rows.flat().includes('100'), 'Level 50 must include THE CORE (100)');
});

test('Stage A: all 50 normal base Invasion levels are solvable in one burst', () => {
  for (const lvl of INVASION_BASE_LEVELS) {
    const sim = simulate(lvl, lvl.baseSolutionAngle, { maxTime: 30 });
    assert.equal(sim.result, 'win', `BASE L${lvl.id} ${lvl.name}@${lvl.baseSolutionAngle}° rem=${remainingDestructible(sim)}`);
    assert.ok(sim.time <= 30);
  }
});

test('Stage B: all 50 full moving-enemy Invasion levels are solvable in one burst', () => {
  for (const lvl of INVASION_LEVELS) {
    assert.ok(lvl.burst >= 6 && lvl.burst <= 46, `L${lvl.id} burst=${lvl.burst} out of [6, 46]`);
    const sim = simulate(lvl, lvl.solutionAngle, { maxTime: 30 });
    assert.equal(
      sim.result,
      'win',
      `FULL L${lvl.id} ${lvl.name}@${lvl.solutionAngle}° remB=${remainingDestructible(sim)} remE=${remainingEnemies(sim)} t=${sim.time.toFixed(1)}`,
    );
    assert.equal(remainingDestructible(sim), 0);
    assert.equal(remainingEnemies(sim), 0);
    assert.ok(sim.time <= 30);
    assert.ok(Math.abs(lvl.solutionAngle) <= 44, `L${lvl.id} sol=${lvl.solutionAngle}° too extreme`);
  }
});

test('difficulty sanity: sampled Invasion levels are not trivial and late tiers are harder than Ch1', () => {
  const angles = [-48, -40, -32, -24, -16, -8, 0, 8, 16, 24, 32, 40, 48];
  const sampleWinRate = (id) => {
    const lvl = invasionLevelById(id);
    let wins = 0;
    for (const a of angles) {
      if (simulate(lvl, a, { maxTime: 26 }).result === 'win') wins++;
    }
    return wins / angles.length;
  };
  const ch1 = [201, 203, 205, 207, 209].reduce((s, id) => s + sampleWinRate(id), 0) / 5;
  const ch5 = [241, 243, 245, 247, 249].reduce((s, id) => s + sampleWinRate(id), 0) / 5;
  assert.ok(ch1 < 0.85, `Ch1 too easy: ${(ch1 * 100).toFixed(0)}%`);
  assert.ok(ch5 < 0.40, `Ch5 too easy: ${(ch5 * 100).toFixed(0)}%`);
  assert.ok(ch5 < ch1, `Expected Ch5 (${(ch5 * 100).toFixed(0)}%) harder than Ch1 (${(ch1 * 100).toFixed(0)}%)`);
});
