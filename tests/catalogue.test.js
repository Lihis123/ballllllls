import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BLOCKS, BLOCK_MAP, FAMILIES } from '../src/blocks.js';
import { LEVELS, generateEndless } from '../src/levels.js';

// Every fx key the engine understands — a typo here means a dead effect.
const KNOWN_FX = new Set([
  'crumble', 'flammable', 'explode', 'spawnBallsOnDeath', 'spawnBallsOnHit',
  'mirror', 'deflect', 'cycleDeflect', 'randomDeflect', 'portal', 'gate',
  'igniteOnHit', 'igniteNeighboursOnDeath', 'chillNeighboursOnDeath',
  'chillRadiusOnDeath', 'chainZapOnHit', 'poisonOnHit', 'acidOnHit',
  'acidSplashOnDeath', 'pierce', 'empOnDeath', 'solarOnDeath', 'timedPulse',
  'dominoOnDeath', 'chainNearestOnDeath', 'magnet', 'onHitSpeed',
  'onHitReturnBonus', 'sponge', 'chaosOnDeath', 'chaosOnHit', 'rainbowOnHit',
  'key', 'locked', 'armor', 'shield', 'regen', 'phasing', 'addBallsOnDeath',
  'spawnBlocksOnDeath',
]);

test('catalogue has exactly 100 blocks, ids 1..100, unique names', () => {
  assert.equal(BLOCKS.length, 100);
  assert.deepEqual(BLOCKS.map(b => b.id), Array.from({ length: 100 }, (_, i) => i + 1));
  assert.equal(new Set(BLOCKS.map(b => b.name)).size, 100, 'names must be unique');
  assert.equal(FAMILIES.length, 10);
});

test('every block is well-formed', () => {
  for (const b of BLOCKS) {
    assert.ok(b.hp >= 1, `#${b.id} hp`);
    assert.ok(b.score >= 0, `#${b.id} score`);
    assert.match(b.color[0], /^#[0-9a-f]{6}$/i, `#${b.id} color`);
    assert.ok(b.desc.length > 5, `#${b.id} desc`);
    assert.ok(b.icon, `#${b.id} icon`);
    for (const k of Object.keys(b.fx)) assert.ok(KNOWN_FX.has(k), `#${b.id} unknown fx key ${k}`);
    if (b.fx.explode) {
      assert.ok(['radius', 'row', 'col', 'cross'].includes(b.fx.explode.mode), `#${b.id} explode mode`);
      assert.ok(b.fx.explode.dmg >= 1);
    }
    if (b.fx.spawnBallsOnDeath) assert.ok(b.fx.spawnBallsOnDeath.n >= 1 && b.fx.spawnBallsOnDeath.pattern);
    if (b.fx.gate) assert.ok(b.fx.gate.mode);
    if (b.fx.portal) assert.ok(b.fx.portal.mode);
  }
});

test('utility blocks are exactly mirrors/deflectors (31-40), portals (41-50), gates (51-60)', () => {
  for (const b of BLOCKS) {
    const expectUtility = b.id >= 31 && b.id <= 60;
    assert.equal(!!b.utility, expectUtility, `#${b.id} ${b.name}`);
  }
});

test('effects are actually distinct across the catalogue', () => {
  const sigs = new Set(BLOCKS.map(b => JSON.stringify(b.fx)));
  assert.ok(sigs.size >= 80, `only ${sigs.size} distinct fx signatures`);
});

test('campaign uses every one of the 100 blocks at least once', () => {
  const used = new Set();
  for (const l of LEVELS) for (const row of l.rows) for (const t of row) if (t !== '.') used.add(+t);
  assert.equal(used.size, 100, `missing: ${[...Array(100).keys()].map(i => i + 1).filter(i => !used.has(i))}`);
});

test('endless generator produces valid levels from the full catalogue', () => {
  for (let seed = 1; seed <= 25; seed++) {
    const lvl = generateEndless(seed);
    assert.ok(lvl.burst >= 10);
    assert.equal(lvl.rows.length, 6);
    for (const row of lvl.rows) {
      assert.equal(row.length, 9);
      for (const t of row) if (t !== '.') assert.ok(BLOCK_MAP[+t], `bad gid ${t}`);
    }
    // deterministic
    assert.deepEqual(generateEndless(seed).rows, lvl.rows);
  }
});
