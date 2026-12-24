import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LEVELS } from '../src/levels.js';
import { BLOCK_MAP } from '../src/blocks.js';
import { simulate, MAX_AIM_DEG } from '../src/engine.js';

const NEW_IDS = Array.from({ length: 50 }, (_, i) => i + 101);
const isNew = (l) => l.id >= 101 && l.id <= 150;

test('150 levels, ids 1..150, structurally valid', () => {
  assert.equal(LEVELS.length, 150);
  assert.deepEqual(LEVELS.map(l => l.id), Array.from({ length: 150 }, (_, i) => i + 1));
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

test('regression: unique names and layouts across all 150 levels', () => {
  const names = new Set();
  const layouts = new Set();
  for (const l of LEVELS) {
    assert.equal(names.has(l.name), false, `duplicate level name: ${l.name} (L${l.id})`);
    names.add(l.name);
    assert.ok(l.sub && l.sub.length > 0, `L${l.id} missing sub`);
    const key = l.rows.map(r => r.join(' ')).join('|');
    assert.equal(layouts.has(key), false, `duplicate layout at L${l.id}`);
    layouts.add(key);
  }
});

test('regression: locked/vault boards contain a reachable key block', () => {
  for (const l of LEVELS) {
    const tokens = l.rows.flat();
    const hasLock = tokens.some(t => t === '86' || t === '87');
    if (hasLock) {
      assert.ok(tokens.includes('85'), `L${l.id} ${l.name} has locked/vault blocks but no Key Block`);
    }
  }
});

test('regression: portal blocks appear in matching same-id pairs (new levels also avoid adjacent pairs)', () => {
  for (const l of LEVELS) {
    const counts = new Map();
    const positions = new Map();
    l.rows.forEach((row, r) => row.forEach((t, c) => {
      if (t === '.') return;
      const id = Number(t);
      if (id < 41 || id > 50) return;
      counts.set(id, (counts.get(id) || 0) + 1);
      if (!positions.has(id)) positions.set(id, []);
      positions.get(id).push([r, c]);
    }));
    for (const [id, count] of counts) {
      assert.ok(count >= 2, `L${l.id} portal ${id} count=${count}`);
      if (!isNew(l)) continue;
      const pos = positions.get(id);
      for (let i = 0; i < pos.length; i++) {
        for (let j = i + 1; j < pos.length; j++) {
          const dist = Math.max(Math.abs(pos[i][0] - pos[j][0]), Math.abs(pos[i][1] - pos[j][1]));
          assert.ok(dist > 1, `L${l.id} portal ${id} adjacent stacked at ${pos[i]} and ${pos[j]}`);
        }
      }
    }
  }
});

test('regression: levels 101-150 use varied non-rect shapes with no consecutive duplicates', () => {
  let prev = null;
  for (const l of LEVELS.filter(isNew)) {
    assert.notEqual(l.shape, 'rect', `L${l.id} must not use rect shape`);
    assert.notEqual(l.shape, prev, `L${l.id} repeats shape ${l.shape} from previous level`);
    prev = l.shape;
  }
  assert.ok(new Set(LEVELS.filter(isNew).map(l => l.shape)).size >= 6, 'new levels should spread across shapes');
});

// THE core guarantee: every shipped level is winnable in ONE burst at its
// designer-verified angle (found by tools/solve.mjs angle sweep).
test('every level is solvable in one burst at its solution angle', () => {
  for (const l of LEVELS) {
    const sim = simulate(l, l.solutionAngle, { maxTime: 35 });
    assert.equal(sim.result, 'win',
      `L${l.id} ${l.name}@${l.solutionAngle}° should win, remaining=${sim.blocks.filter(b => b.alive && !b.utility).length} time=${sim.time.toFixed(1)}`);
    if (isNew(l)) {
      assert.ok(sim.time <= 30, `L${l.id} win time ${sim.time.toFixed(1)}s exceeds 30s`);
      assert.ok(Math.abs(l.solutionAngle) < 48, `L${l.id} solution angle ${l.solutionAngle}° is extreme`);
    }
  }
});
