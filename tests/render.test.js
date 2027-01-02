import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GRAPHICS_DEFAULTS,
  GRAPHICS_DEFAULT_VERSION,
  sanitizeGraphicsSettings,
  migrateSavedGraphicsSettings,
  particleDensityScale,
  resolveAudioSettings,
  QualityGovernor,
} from '../src/render/settings.js';
import {
  MAX_PARTICLES,
  ParticlePool,
  trailEmitChance,
} from '../src/render/particles.js';
import { drawSingularityLauncher, computeLauncherQueue, DOCK_BOTTOM_Y } from '../src/render/launcher.js';
import {
  isTargetBlock,
  computeTargetPulseState,
  drawTargetUnderlay,
  drawTargetOverlay,
} from '../src/render/targetBeacon.js';
import { drawEnemyPaths, drawEnemies } from '../src/render/enemies.js';
import { ENEMY_MAP } from '../src/enemies.js';
import { SHAPES } from '../src/shapes.js';
import { SHOOTER } from '../src/engine.js';

test('sanitizeGraphicsSettings: defaults and invalid values fall back cleanly', () => {
  assert.equal(GRAPHICS_DEFAULTS.graphicsSet, 'v2');
  assert.deepEqual(sanitizeGraphicsSettings(), GRAPHICS_DEFAULTS);
  assert.deepEqual(sanitizeGraphicsSettings(null), GRAPHICS_DEFAULTS);
  assert.deepEqual(
    sanitizeGraphicsSettings({ graphicsSet: 'ultra', quality: 'bogus', particles: 'max', screenshake: 'yes', showFps: 1 }),
    GRAPHICS_DEFAULTS,
  );
  assert.equal(sanitizeGraphicsSettings({ graphicsSet: 'classic' }).graphicsSet, 'classic');
  assert.deepEqual(
    sanitizeGraphicsSettings({ graphicsSet: 'v2', quality: 'low', particles: 'reduced', screenshake: false, showFps: true }),
    { graphicsSet: 'v2', quality: 'low', particles: 'reduced', screenshake: false, showFps: true },
  );
  assert.equal(particleDensityScale('normal'), 1);
  assert.equal(particleDensityScale('reduced'), 0.4);
  assert.equal(particleDensityScale('off'), 0);
});

test('resolveAudioSettings: migrates legacy sound boolean and preserves independent sfx/music', () => {
  assert.deepEqual(resolveAudioSettings(), { sfx: true, music: true, sound: true });
  assert.deepEqual(resolveAudioSettings({ sound: false }), { sfx: false, music: false, sound: false });
  assert.deepEqual(resolveAudioSettings({ sound: true, music: false }), { sfx: true, music: false, sound: true });
  assert.deepEqual(resolveAudioSettings({ sfx: false, music: true }), { sfx: false, music: true, sound: true });
  assert.deepEqual(resolveAudioSettings({ sfx: false, music: false, sound: true }), { sfx: false, music: false, sound: false });
});

test('migrateSavedGraphicsSettings: upgrades legacy saved classic to v2 once, then preserves choice', () => {
  const empty = migrateSavedGraphicsSettings();
  assert.equal(empty.migrated, true);
  assert.equal(empty.settings.graphicsSet, 'v2');
  assert.equal(empty.settings.graphicsSetVersion, GRAPHICS_DEFAULT_VERSION);

  const legacy = migrateSavedGraphicsSettings({ graphicsSet: 'classic', quality: 'low' });
  assert.equal(legacy.migrated, true);
  assert.equal(legacy.settings.graphicsSet, 'v2');
  assert.equal(legacy.settings.quality, 'low');
  assert.equal(legacy.settings.graphicsSetVersion, GRAPHICS_DEFAULT_VERSION);

  const explicitClassic = migrateSavedGraphicsSettings({ graphicsSet: 'classic', graphicsSetVersion: GRAPHICS_DEFAULT_VERSION });
  assert.equal(explicitClassic.migrated, false);
  assert.equal(explicitClassic.settings.graphicsSet, 'classic');
  assert.equal(explicitClassic.settings.graphicsSetVersion, GRAPHICS_DEFAULT_VERSION);

  const explicitV2 = migrateSavedGraphicsSettings({ graphicsSet: 'v2', graphicsSetVersion: GRAPHICS_DEFAULT_VERSION });
  assert.equal(explicitV2.migrated, false);
  assert.equal(explicitV2.settings.graphicsSet, 'v2');
  assert.equal(explicitV2.settings.graphicsSetVersion, GRAPHICS_DEFAULT_VERSION);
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

test('computeLauncherQueue: chambers first ball, keeps exact order in safe dock rails, slides inward', () => {
  assert.deepEqual(computeLauncherQueue([]), { chambered: null, dockSlots: [] });
  assert.deepEqual(computeLauncherQueue(null), { chambered: null, dockSlots: [] });

  const queue = ['heavy', 'explosive', 'swarm', 'piercer', 'frost', 'ember', 'splitter', 'standard', 'heavy', 'swarm'];
  const rest = computeLauncherQueue(queue, 0);
  assert.equal(rest.chambered, 'heavy');
  assert.equal(rest.dockSlots.length, 8);
  assert.deepEqual(rest.dockSlots.map(s => s.typeId), queue.slice(1, 9));

  // Verify ball size ordering (swarm < standard < explosive < heavy)
  const swarmR = rest.dockSlots.find(s => s.typeId === 'swarm').r;
  const stdR = rest.dockSlots.find(s => s.typeId === 'standard').r;
  const expR = rest.dockSlots.find(s => s.typeId === 'explosive').r;
  const heavyR = rest.dockSlots.find(s => s.typeId === 'heavy').r;
  assert.ok(swarmR < stdR && stdR < expR && expR < heavyR, `radii: ${swarmR}, ${stdR}, ${expR}, ${heavyR}`);

  // All rest positions lie strictly inside bottom dock bounds & clear of every arena shape drain
  for (const s of rest.dockSlots) {
    assert.ok(Math.abs(s.x) <= 125, `slot x=${s.x} within ±125`);
    assert.ok(s.y >= 44 && s.y <= 62, `slot y=${s.y} within [44, 62]`);
    assert.ok(s.y + s.r + 1.5 < DOCK_BOTTOM_Y, `slot bottom ${s.y + s.r + 1.5} must stay above ${DOCK_BOTTOM_Y}`);
    const worldX = SHOOTER.x + s.x;
    for (const sh of SHAPES) {
      const drainLeft = sh.points[0][0];
      const drainRight = sh.points[sh.points.length - 1][0];
      assert.ok(worldX > drainLeft + 20 && worldX < drainRight - 20, `${sh.id} drain clears x=${worldX}`);
    }
  }

  // dockSlide > 0 shifts every slot outward (prior lane) so settling to 0 animates inward
  const sliding = computeLauncherQueue(queue, 1);
  for (let i = 0; i < rest.dockSlots.length; i++) {
    assert.ok(Math.abs(sliding.dockSlots[i].x) > Math.abs(rest.dockSlots[i].x), `slot ${i} slides inward`);
  }
});

test('isTargetBlock: handles null/empty lists, utility blocks, and matches', () => {
  const normal = { gid: 8, utility: false };
  const other = { gid: 1, utility: false };
  const util = { gid: 8, utility: true };

  assert.equal(isTargetBlock(null, normal), false);
  assert.equal(isTargetBlock([], normal), false);
  assert.equal(isTargetBlock([8], null), false);
  assert.equal(isTargetBlock([8], util), false);
  assert.equal(isTargetBlock([8], other), false);
  assert.equal(isTargetBlock([8], normal), true);
  assert.equal(isTargetBlock([91, 8, 100], normal), true);
});

test('computeTargetPulseState: bounded across timestamps and respects reducedMotion', () => {
  for (const t of [0, 0.25, 1.37, 100, -3.5, NaN, Infinity]) {
    const s = computeTargetPulseState(t);
    assert.ok(Number.isFinite(s.breath) && s.breath >= 0 && s.breath <= 1);
    assert.ok(Number.isFinite(s.ripple) && s.ripple >= 0 && s.ripple < 1);
    assert.ok(Number.isFinite(s.rippleAlpha) && s.rippleAlpha >= 0 && s.rippleAlpha <= 0.82);
    assert.ok(Number.isFinite(s.rippleExpand) && s.rippleExpand >= 2 && s.rippleExpand <= 18);
    assert.ok(Number.isFinite(s.auraScale) && s.auraScale >= 1.65 && s.auraScale <= 2.1);
    assert.ok(Number.isFinite(s.auraAlpha) && s.auraAlpha >= 0.52 && s.auraAlpha <= 0.92);
    assert.ok(Number.isFinite(s.rimAlpha) && s.rimAlpha >= 0.72 && s.rimAlpha <= 1);
    assert.ok(Number.isFinite(s.sheenAlpha) && s.sheenAlpha >= 0.06 && s.sheenAlpha <= 0.2);
    assert.ok(Number.isFinite(s.bracketInset) && s.bracketInset >= 2 && s.bracketInset <= 5.5);
  }

  const a = computeTargetPulseState(0);
  const b = computeTargetPulseState(0.35);
  assert.notEqual(a.auraScale, b.auraScale);
  assert.notEqual(a.auraAlpha, b.auraAlpha);
  assert.notEqual(a.bracketInset, b.bracketInset);

  const reduced = computeTargetPulseState(0.5, { reducedMotion: true });
  assert.equal(reduced.rippleAlpha, 0);
  assert.equal(reduced.rippleExpand, 0);
  assert.equal(reduced.auraAlpha, 0.72);
  assert.equal(reduced.auraScale, 1.85);
});

test('drawTargetUnderlay and drawTargetOverlay: balance save/restore across variants', () => {
  const makeMockCtx = () => {
    const state = { saveCount: 0, restoreCount: 0, drawImageCount: 0, strokeCount: 0, fillCount: 0 };
    const noop = () => {};
    return {
      state,
      globalAlpha: 1,
      globalCompositeOperation: 'source-over',
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      lineCap: 'butt',
      lineJoin: 'miter',
      save() { state.saveCount++; },
      restore() { state.restoreCount++; },
      translate: noop,
      scale: noop,
      beginPath: noop,
      moveTo: noop,
      lineTo: noop,
      arcTo: noop,
      closePath: noop,
      fill() { state.fillCount++; },
      stroke() { state.strokeCount++; },
      drawImage() { state.drawImageCount++; },
    };
  };
  const mockCache = { targetGlowSprite: () => ({}) };
  const b1 = { x: 40, y: 100, w: 68, h: 68, cx: 74, cy: 134 };
  const b2 = { x: 120, y: 100, w: 68, h: 68, cx: 154, cy: 134 };

  // Empty lists are no-ops
  const cEmpty = makeMockCtx();
  drawTargetUnderlay(cEmpty, [], 1, mockCache, 1);
  drawTargetOverlay(cEmpty, [], 1);
  assert.equal(cEmpty.state.saveCount, 0);
  assert.equal(cEmpty.state.drawImageCount, 0);
  assert.equal(cEmpty.state.strokeCount, 0);

  // Single target V2 high quality
  const c1 = makeMockCtx();
  drawTargetUnderlay(c1, [{ b: b1, sc: 1 }], 0.25, mockCache, 2);
  drawTargetOverlay(c1, [{ b: b1, sc: 1 }], 0.25, { isV2: true, lowQuality: false, reducedMotion: false });
  assert.equal(c1.state.saveCount, c1.state.restoreCount);
  assert.equal(c1.state.drawImageCount, 1);
  assert.ok(c1.state.strokeCount >= 5);
  assert.equal(c1.state.fillCount, 1);

  // Multiple targets, intro scale < 1, classic skin, low quality
  const c2 = makeMockCtx();
  drawTargetUnderlay(c2, [{ b: b1, sc: 0.6 }, { b: b2, sc: 1 }], 0.1, mockCache, 1, { lowQuality: true });
  drawTargetOverlay(c2, [{ b: b1, sc: 0.6 }, { b: b2, sc: 1 }], 0.1, { isV2: false, lowQuality: true, reducedMotion: false });
  assert.equal(c2.state.saveCount, c2.state.restoreCount);
  assert.equal(c2.state.drawImageCount, 2);
  assert.ok(c2.state.strokeCount < c1.state.strokeCount * 2);

  // Reduced motion skips ripple strokes
  const c3 = makeMockCtx();
  drawTargetOverlay(c3, [{ b: b1, sc: 1 }], 0.25, { reducedMotion: true });
  assert.equal(c3.state.saveCount, c3.state.restoreCount);
  assert.equal(c3.state.strokeCount, 4);
});

test('drawEnemyPaths and drawEnemies balance save/restore across all 5 enemy types', () => {
  const makeMockCtx = () => {
    const state = { saveCount: 0, restoreCount: 0 };
    const noop = () => {};
    return {
      state,
      globalAlpha: 1,
      globalCompositeOperation: 'source-over',
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      lineCap: 'butt',
      lineJoin: 'miter',
      lineDashOffset: 0,
      font: '',
      textAlign: 'center',
      textBaseline: 'middle',
      save() { state.saveCount++; },
      restore() { state.restoreCount++; },
      translate: noop,
      rotate: noop,
      scale: noop,
      setLineDash: noop,
      beginPath: noop,
      moveTo: noop,
      lineTo: noop,
      arc: noop,
      arcTo: noop,
      ellipse: noop,
      closePath: noop,
      quadraticCurveTo: noop,
      fill: noop,
      stroke: noop,
      fillText: noop,
      drawImage: noop,
      createRadialGradient: () => ({ addColorStop: noop }),
    };
  };
  const enemies = Object.values(ENEMY_MAP).map((def, idx) => ({
    uid: idx + 1,
    typeId: def.id,
    def,
    isMini: false,
    x: 200 + idx * 60,
    y: 420,
    startX: 200 + idx * 60,
    startY: 420,
    vx: 100,
    vy: 0,
    r: def.r,
    hp: def.hp,
    shield: def.shield || 0,
    motion: def.motion,
    alive: true,
    flashT: idx === 0 ? 0.1 : 0,
    wobbleT: idx === 1 ? 0.1 : 0,
    burnT: idx === 2 ? 1 : 0,
    chillT: idx === 3 ? 1 : 0,
    poisonT: idx === 4 ? 1 : 0,
    pulsePhase: 0,
  }));
  const ctx = makeMockCtx();
  drawEnemyPaths(ctx, enemies, 0.5, { aiming: true });
  // Static tracks should be cached on non-roam enemies
  const drifter = enemies.find((e) => e.typeId === 'drifter');
  assert.ok(Array.isArray(drifter._trackPts) && drifter._trackPts.length >= 2);
  const cachedRef = drifter._trackPts;
  drawEnemyPaths(ctx, enemies, 0.6, { aiming: true });
  assert.equal(drifter._trackPts, cachedRef, 'static track polyline reused across frames');
  drawEnemies(ctx, enemies, 0.5, 0.5, null, 2, { reducedMotion: false, lowQuality: false });
  assert.equal(ctx.state.saveCount, ctx.state.restoreCount);

  // lowQuality skips enemy paths while firing
  const ctxLow = makeMockCtx();
  drawEnemyPaths(ctxLow, enemies, 0.5, { aiming: false, lowQuality: true });
  assert.equal(ctxLow.state.saveCount, 0);
});

test('drawSingularityLauncher uses cached dock/parts/dotSprite and balances save/restore', () => {
  const noop = () => {};
  const calls = { dock: 0, parts: [], dots: 0, save: 0, restore: 0 };
  const mockCtx = {
    globalAlpha: 1,
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    font: '',
    textAlign: 'center',
    textBaseline: 'alphabetic',
    save() { calls.save++; },
    restore() { calls.restore++; },
    translate: noop,
    rotate: noop,
    scale: noop,
    beginPath: noop,
    moveTo: noop,
    lineTo: noop,
    arc: noop,
    arcTo: noop,
    ellipse: noop,
    quadraticCurveTo: noop,
    closePath: noop,
    fill: noop,
    stroke: noop,
    fillText: noop,
    measureText: (t) => ({ width: t.length * 6 }),
    drawImage: noop,
    createLinearGradient: () => ({ addColorStop: noop }),
    createRadialGradient: () => ({ addColorStop: noop }),
  };
  const mockCache = {
    launcherDockCanvas() { calls.dock++; return { canvas: {}, x0: -136, y0: -30, w: 272, h: 102 }; },
    launcherPartCanvas(key, x0, y0, w, h) { calls.parts.push(key); return { canvas: {}, x0, y0, w, h }; },
    dotSprite() { calls.dots++; return {}; },
    ballSprite() { return { canvas: {}, halfSize: 12 }; },
  };
  drawSingularityLauncher(mockCtx, {
    angleRad: 0.2,
    recoilPx: 2,
    launchPulse: 0.5,
    aimCharge: 0.4,
    dockSlide: 0.2,
    aiming: true,
    firing: false,
    t: 1.2,
    spawnQueue: Array(12).fill('standard'),
    renderCache: mockCache,
    pxScale: 2,
    qualityTier: 0,
  });
  assert.equal(calls.save, calls.restore);
  assert.equal(calls.dock, 1);
  assert.ok(calls.parts.includes('yoke') && calls.parts.includes('arm-l') && calls.parts.includes('arm-r'));
  assert.ok(calls.dots >= 2, 'seam and core aura use dotSprite cache');
});
