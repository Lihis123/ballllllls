import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LEVELS } from '../src/levels.js';
import { BLOCK_MAP } from '../src/blocks.js';
import { simulate, MAX_AIM_DEG } from '../src/engine.js';

test('100 levels, ids 1..100, structurally valid', () => {
  assert.equal(LEVELS.length, 100);
  assert.deepEqual(LEVELS.map(l => l.id), Array.from({ length: 100 }, (_, i) => i + 1));
  for (const l of LEVELS) {
    assert.ok(l.burst >= 1 && l.burst <= 80, `L${l.id} burst`);
    assert.ok(l.hint.length > 10, `L${l.id} hint`);
    assert.ok(l.solutionAngle >= -MAX_AIM_DEG && l.solutionAngle <= MAX_AIM_DEG, `L${l.id} angle`);
    let destructible = 0;
    for (const row of l.rows) {
      assert.equal(row.length, 9, `L${l.id} row width`);
      for (const t of row) {
        if (t === '.') continue;
        const def = BLOCK_MAP[+t];
        assert.ok(def, `L${l.id} unknown block ${t}`);
        if (!def.utility) destructible++;
      }
    }
    assert.ok(destructible >= 1, `L${l.id} has destructible targets`);
  }
});

// THE core guarantee: every shipped level is winnable in ONE burst at its
// designer-verified angle (found by tools/solve.mjs angle sweep).
test('every level is solvable in one burst at its solution angle', () => {
  for (const l of LEVELS) {
    const sim = simulate(l, l.solutionAngle, { maxTime: 40 });
    assert.equal(sim.result, 'win',
      `L${l.id} ${l.name}@${l.solutionAngle}° should win, remaining=${sim.blocks.filter(b => b.alive && !b.utility).length} time=${sim.time.toFixed(1)}`);
  }
});
