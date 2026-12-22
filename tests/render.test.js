import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GRAPHICS_DEFAULTS,
  sanitizeGraphicsSettings,
  particleDensityScale,
  QualityGovernor,
} from '../src/render/settings.js';
import {
  MAX_PARTICLES,
  ParticlePool,
  trailEmitChance,
} from '../src/render/particles.js';

test('sanitizeGraphicsSettings: defaults and invalid values fall back cleanly', () => {
  assert.deepEqual(sanitizeGraphicsSettings(), GRAPHICS_DEFAULTS);
  assert.deepEqual(sanitizeGraphicsSettings(null), GRAPHICS_DEFAULTS);
  assert.deepEqual(
    sanitizeGraphicsSettings({ graphicsSet: 'ultra', quality: 'bogus', particles: 'max', screenshake: 'yes', showFps: 1 }),
    GRAPHICS_DEFAULTS,
  );
  assert.deepEqual(
    sanitizeGraphicsSettings({ graphicsSet: 'v2', quality: 'low', particles: 'reduced', screenshake: false, showFps: true }),
    { graphicsSet: 'v2', quality: 'low', particles: 'reduced', screenshake: false, showFps: true },
  );
  assert.equal(particleDensityScale('normal'), 1);
  assert.equal(particleDensityScale('reduced'), 0.4);
  assert.equal(particleDensityScale('off'), 0);
});

test('QualityGovernor: auto steps down on slow frames and steps back up on fast frames', () => {
  const gov = new QualityGovernor({ mode: 'auto' });
  assert.equal(gov.getProfile().tier, 0);
  assert.equal(gov.getProfile().dprCap, 2);

  // Sustained slow frames (>20ms) step tier 0 -> 1 -> 2
  for (let i = 0; i < 120; i++) gov.recordFrame(32);
  assert.equal(gov.getProfile().tier, 1);
  assert.equal(gov.getProfile().dprCap, 1.5);

  for (let i = 0; i < 140; i++) gov.recordFrame(32);
  assert.equal(gov.getProfile().tier, 2);
  assert.equal(gov.getProfile().dprCap, 1.25);
  assert.equal(gov.getProfile().twinkleStars, false);

  // Sustained fast frames (<13ms) step back down with hysteresis
  for (let i = 0; i < 300; i++) gov.recordFrame(8);
  assert.equal(gov.getProfile().tier, 1);

  for (let i = 0; i < 320; i++) gov.recordFrame(8);
  assert.equal(gov.getProfile().tier, 0);
});

test('QualityGovernor: manual high/low modes lock profile', () => {
  const gov = new QualityGovernor({ mode: 'high' });
  for (let i = 0; i < 200; i++) gov.recordFrame(50);
  assert.equal(gov.getProfile().tier, 0);
  assert.equal(gov.getProfile().dprCap, 2);

  gov.setMode('low');
  assert.equal(gov.getProfile().tier, 2);
  for (let i = 0; i < 500; i++) gov.recordFrame(5);
  assert.equal(gov.getProfile().tier, 2);
});

test('ParticlePool: enforces fixed capacity and swap-removes expired particles', () => {
  const pool = new ParticlePool(MAX_PARTICLES);
  for (let i = 0; i < MAX_PARTICLES + 150; i++) {
    pool.spawn(i, i, 10, 0, 0.2, 3, i % 2 === 0 ? '#fff' : '#0ff');
  }
  assert.equal(pool.count, MAX_PARTICLES);

  // Advance partway: all stay alive
  pool.update(0.1);
  assert.equal(pool.count, MAX_PARTICLES);

  // Spawn one longer-lived particle, then advance past 0.2s
  pool.spawn(50, 50, 0, 0, 1.0, 4, '#f0f');
  pool.update(0.15);
  assert.equal(pool.count, 1);

  pool.clear();
  assert.equal(pool.count, 0);
});

test('trailEmitChance: scales down as ball count rises and respects zero scale', () => {
  assert.equal(trailEmitChance(10, 0), 0);
  const low = trailEmitChance(5, 1);
  const high = trailEmitChance(200, 1);
  assert.ok(low > high, `expected ${low} > ${high}`);
  assert.ok(high > 0 && high < 0.15, `expected bounded chance for 200 balls, got ${high}`);
  assert.equal(trailEmitChance(100, 0.5), trailEmitChance(100, 1) * 0.5);
});
