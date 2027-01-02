import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { ENEMY_TYPES, ENEMY_MAP, ENEMY_MAX_Y, isEnemyPhasedOff, enemyFitsArena } from '../src/enemies.js';
import {
  createSimulation, launch, stepSimulation, previewTrajectory,
  remainingEnemies, remainingDestructible, damageEnemy,
} from '../src/engine.js';
import { getShape, pointInArena } from '../src/shapes.js';

const blankRow = '. . . . . . . . .'.split(' ');

function makeTestLevel(overrides = {}) {
  return {
    id: 9500,
    name: 'Enemy Test',
    sub: 'test',
    hint: 'test hint',
    shape: 'rect',
    burst: 10,
    rows: [blankRow, blankRow, blankRow, blankRow],
    enemies: [],
    ...overrides,
  };
}

test('enemy catalogue: 5 distinct types, unique ids/names/sprites, valid stats', () => {
  assert.equal(ENEMY_TYPES.length, 5);
  assert.deepEqual(
    ENEMY_TYPES.map((e) => e.id),
    ['drifter', 'aegis_beetle', 'phaser', 'splitter_slime', 'pyro_imp'],
  );
  assert.equal(new Set(ENEMY_TYPES.map((e) => e.name)).size, 5);
  assert.equal(new Set(ENEMY_TYPES.map((e) => e.sprite)).size, 5);
  for (const e of ENEMY_TYPES) {
    assert.ok(ENEMY_MAP[e.id] === e);
    assert.ok(e.hp >= 1 && e.r >= 16 && e.score >= 100);
    assert.match(e.color[0], /^#[0-9a-f]{6}$/i);
    assert.ok(e.sprite.startsWith('assets/enemies/') && e.sprite.endsWith('.png'));
    assert.ok(existsSync(e.sprite), `missing generated sprite ${e.sprite}`);
    if (e.miniSprite) assert.ok(existsSync(e.miniSprite), `missing generated mini sprite ${e.miniSprite}`);
    assert.ok(e.desc.length > 15);
  }
  assert.ok(existsSync('assets/invasion-banner.png'), 'missing invasion-banner.png');
  assert.ok(existsSync('assets/bg-invasion.png'), 'missing bg-invasion.png');
  assert.ok(existsSync('assets/audio/enemy-death.mp3'), 'missing enemy-death.mp3');
  assert.ok(existsSync('assets/audio/enemy-split.mp3'), 'missing enemy-split.mp3');
  assert.ok(existsSync('assets/audio/enemy-phase.mp3'), 'missing enemy-phase.mp3');
});

test('all 5 motion types move deterministically, stay inside arena, and slow when chilled', () => {
  const arena = getShape('gable-pinch');
  const specs = [
    { type: 'drifter', x: 360, y: 520, minX: 200, maxX: 520, speed: 125 },
    { type: 'aegis_beetle', x: 360, y: 500, rx: 90, ry: 30, omega: 0.85 },
    { type: 'phaser', x: 360, y: 540, minX: 200, maxX: 520, speed: 105, ampY: 20, freq: 2.4 },
    { type: 'splitter_slime', x: 360, y: 560, speed: 115, angle: 35, minY: 420, maxY: 700 },
    { type: 'pyro_imp', x: 360, y: 520, rx: 76, ry: 36, omega: 1.45 },
  ];
  for (const spec of specs) {
    assert.equal(enemyFitsArena(arena, spec, []), true, `${spec.type} fits gable-pinch`);
    const lvl = makeTestLevel({ shape: 'gable-pinch', burst: 1, enemies: [spec] });
    const sim = createSimulation(lvl, { seed: 7 });
    const x0 = sim.enemies[0].x;
    const y0 = sim.enemies[0].y;
    launch(sim, 40);
    for (let i = 0; i < 60; i++) stepSimulation(sim, 1 / 60);
    const e = sim.enemies[0];
    assert.ok(Math.hypot(e.x - x0, e.y - y0) > 10, `${spec.type} moved`);
    assert.ok(e.y + e.r <= ENEMY_MAX_Y + 0.5, `${spec.type} stays above ENEMY_MAX_Y`);
    assert.ok(pointInArena(arena, e.x, e.y), `${spec.type} stays inside arena`);

    // Frost chill slows movement rate
    const simNorm = createSimulation(lvl, { seed: 7 });
    const simChill = createSimulation(lvl, { seed: 7 });
    simChill.enemies[0].chillT = 5;
    launch(simNorm, 45);
    launch(simChill, 45);
    for (let i = 0; i < 15; i++) {
      stepSimulation(simNorm, 1 / 60);
      stepSimulation(simChill, 1 / 60);
    }
    assert.ok(simChill.enemies[0].patrolT < simNorm.enemies[0].patrolT, `${spec.type} chilled patrolT slows`);
  }
});

test('Aegis Scarab: armor, shield absorption, Heavy bonus, and shield regen', () => {
  const lvl = makeTestLevel({
    burst: 10,
    enemies: [{ type: 'aegis_beetle', x: 360, y: 500, rx: 0, ry: 0 }],
  });
  const sim = createSimulation(lvl, { seed: 1 });
  const e = sim.enemies[0];
  assert.equal(e.shield, 4);
  assert.equal(e.armor, 1);

  // Standard hit (1 dmg) hits shield only
  damageEnemy(sim, e, 1, { kind: 'hit' });
  assert.equal(e.shield, 3);
  assert.equal(e.hp, 6);

  // Heavy ball deals 3 dmg * 1.5 shieldMul = 4.5 vs shield, drains remaining 3, spills 1 dmg to HP ignoring armor!
  damageEnemy(sim, e, 3, { kind: 'hit', sourceBall: { armorPierce: true, shieldMul: 1.5 } });
  assert.equal(e.shield, 0);
  assert.equal(e.hp, 5);

  // Normal hit after shield breaks is reduced by armor=1 (min 1)
  damageEnemy(sim, e, 2, { kind: 'hit' });
  assert.equal(e.hp, 4);

  // Shield regenerates after idle delay (2.5s delay + 3.5s interval = 6.0s)
  sim.phase = 'firing';
  sim.pending = 1;
  sim.spawnTimer = 99;
  e.lastHitT = sim.time;
  for (let i = 0; i < 420; i++) stepSimulation(sim, 1 / 60);
  assert.ok(e.shield >= 1, `expected shield regen, got ${e.shield}`);
});

test('Rift Wraith: phasing invulnerability during off-phase and solid during on-phase', () => {
  const lvl = makeTestLevel({
    burst: 1,
    enemies: [{ type: 'phaser', x: 360, y: 520, minX: 120, maxX: 600, speed: 0, pulsePhase: 0 }],
  });
  const sim = createSimulation(lvl, { seed: 1 });
  const e = sim.enemies[0];
  assert.equal(isEnemyPhasedOff(e, 0.5), false);
  assert.equal(isEnemyPhasedOff(e, 3.0), true);
  assert.equal(isEnemyPhasedOff(e, 4.1), false);

  sim.time = 0.5;
  assert.ok(damageEnemy(sim, e, 2, { kind: 'hit' }) > 0);
  assert.equal(e.hp, 3);

  sim.time = 3.2; // off-phase (ghost)
  assert.equal(damageEnemy(sim, e, 2, { kind: 'hit' }), 0);
  assert.equal(e.hp, 3);
  assert.ok(sim.events.some((ev) => ev.kind === 'enemyPhased'));
});

test('Nova Jelly: splits into 2 Mini-Jellies + bonus balls, minis do not re-split', () => {
  const lvl = makeTestLevel({
    burst: 1,
    enemies: [{ type: 'splitter_slime', x: 360, y: 520, speed: 0 }],
  });
  const sim = createSimulation(lvl, { seed: 1 });
  launch(sim, 0);
  // Advance until the ball strikes and kills the jelly (deal lethal damage directly)
  const jelly = sim.enemies[0];
  damageEnemy(sim, jelly, 10, { kind: 'hit' });
  stepSimulation(sim, 1 / 60);

  assert.equal(jelly.alive, false);
  const minis = sim.enemies.filter((e) => e.isMini);
  assert.equal(minis.length, 2);
  assert.equal(remainingEnemies(sim), 2);
  assert.ok(sim.totalSpawned >= 2, 'bonus balls spawned on split');

  // Killing both minis does NOT spawn more enemies and wins the level!
  for (const m of minis) damageEnemy(sim, m, 10, { kind: 'hit' });
  stepSimulation(sim, 1 / 60);
  assert.equal(sim.enemies.length, 3, 'minis must not re-split');
  assert.equal(remainingEnemies(sim), 0);
  assert.equal(sim.result, 'win');
});

test('Ember Imp: death explosion damages nearby blocks & enemies and applies burn DoT', () => {
  const rows = [
    '. . . . . . . . .'.split(' '),
    '. . . . 4 . . . .'.split(' '),
    '. . . . . . . . .'.split(' '),
    '. . . . . . . . .'.split(' '),
  ];
  const lvl = makeTestLevel({
    burst: 1,
    rows,
    enemies: [
      { type: 'pyro_imp', x: 360, y: 290, rx: 0, ry: 0 },
      { type: 'drifter', x: 465, y: 290, minX: 465, maxX: 465, speed: 0, hp: 6 },
    ],
  });
  const sim = createSimulation(lvl, { seed: 1 });
  const imp = sim.enemies[0];
  const strider = sim.enemies[1];
  const brick = sim.blocks[0];

  launch(sim, 0);
  damageEnemy(sim, imp, 10, { kind: 'hit' });
  stepSimulation(sim, 1 / 60);

  assert.equal(imp.alive, false);
  assert.ok(strider.hp < strider.maxHp, 'imp blast damaged nearby enemy');
  assert.ok(strider.burnT > 0, 'imp blast burned nearby enemy');
  assert.ok(brick.hp < brick.maxHp || !brick.alive, 'imp blast damaged nearby brick');
});

test('Piercer passes through enemies, Ember burn can win after ball drains', () => {
  const lvl = makeTestLevel({
    burst: 2,
    enemies: [{ type: 'drifter', x: 360, y: 520, minX: 360, maxX: 360, speed: 0, hp: 2 }],
  });
  // Direct piercer shot kills 2HP stationary drifter in one hit
  const simP = createSimulation(lvl, { seed: 1, loadout: ['piercer'] });
  launch(simP, 0);
  for (let i = 0; i < 60 && simP.phase !== 'done'; i++) stepSimulation(simP, 1 / 60);
  assert.equal(simP.result, 'win');
  assert.equal(remainingDestructible(simP), 0);
  assert.equal(remainingEnemies(simP), 0);

  // Burn DoT finishes a 1HP enemy after balls drain
  const simB = createSimulation(
    makeTestLevel({
      burst: 1,
      enemies: [{ type: 'drifter', x: 360, y: 520, minX: 360, maxX: 360, speed: 0, hp: 1.5 }],
    }),
    { seed: 1 },
  );
  simB.phase = 'firing';
  simB.pending = 0;
  simB.enemies[0].burnT = 3;
  simB.enemies[0].burnDps = 2;
  for (let i = 0; i < 120 && simB.phase !== 'done'; i++) stepSimulation(simB, 1 / 60);
  assert.equal(simB.result, 'win');
});

test('previewTrajectory predicts moving enemy intercept', () => {
  const lvl = makeTestLevel({
    burst: 1,
    enemies: [{ type: 'drifter', x: 360, y: 520, minX: 360, maxX: 360, speed: 0 }],
  });
  const sim = createSimulation(lvl, { seed: 1 });
  const info = {};
  const pts = previewTrajectory(sim.blocks, 0, 3, info, {
    arena: sim.arena,
    enemies: sim.enemies,
  });
  assert.ok(pts.length >= 2);
  assert.ok(info.firstHit?.isEnemy, 'expected firstHit to be moving enemy');
  assert.equal(info.firstHit.name, 'Void Strider');
  assert.ok(info.firstHit.interceptPoint);
});

test('previewTrajectory honors ball speedFactor for moving enemy intercept', () => {
  // Moving enemy starts left of center and sweeps right across x=360.
  // Faster Swarm (1.28x) reaches y=440 sooner than Heavy (0.92x), so intercept x differs.
  const lvl = makeTestLevel({
    burst: 4,
    enemies: [{ type: 'drifter', x: 250, y: 440, minX: 140, maxX: 580, speed: 170, dir: 1, ampY: 0 }],
  });
  const sim = createSimulation(lvl, { seed: 1 });
  const infoSwarm = {};
  previewTrajectory(sim.blocks, 0, 3, infoSwarm, {
    ballType: 'swarm',
    arena: sim.arena,
    enemies: sim.enemies,
  });
  const infoHeavy = {};
  previewTrajectory(sim.blocks, 0, 3, infoHeavy, {
    ballType: 'heavy',
    arena: sim.arena,
    enemies: sim.enemies,
  });
  assert.ok(infoSwarm.firstHit?.isEnemy || infoHeavy.firstHit?.isEnemy, 'at least one ball intercepts the lane');
  if (infoSwarm.firstHit?.isEnemy && infoHeavy.firstHit?.isEnemy) {
    assert.ok(
      infoSwarm.firstHit.interceptPoint.x < infoHeavy.firstHit.interceptPoint.x,
      `faster swarm should intercept earlier (x=${infoSwarm.firstHit.interceptPoint.x} < ${infoHeavy.firstHit.interceptPoint.x})`,
    );
  }
  // Verify the predicted intercept agrees with a real Swarm simulation (hits the enemy!)
  const realSwarm = createSimulation(lvl, { seed: 1, loadout: ['swarm'] });
  const preHp = realSwarm.enemies[0].hp;
  launch(realSwarm, 0);
  for (let i = 0; i < 90 && realSwarm.enemies[0].hp === preHp; i++) stepSimulation(realSwarm, 1 / 60);
  assert.equal(realSwarm.enemies[0].hp < preHp, Boolean(infoSwarm.firstHit?.isEnemy));
});

test('Aegis Scarab shield blocks Piercer pass-through in sim and preview until broken', () => {
  const lvl = makeTestLevel({
    burst: 4,
    enemies: [{ type: 'aegis_beetle', x: 360, y: 520, rx: 0, ry: 0 }],
  });
  const sim = createSimulation(lvl, { seed: 1, loadout: ['piercer'] });
  const e = sim.enemies[0];
  assert.ok(e.shield > 0);
  // Preview must bounce off the shielded scarab (producing a vertex at the bounce point, not passing straight through)
  const info = {};
  const pts = previewTrajectory(sim.blocks, 0, 3, info, {
    ballType: 'piercer',
    arena: sim.arena,
    enemies: sim.enemies,
  });
  assert.ok(info.firstHit?.isEnemy);
  assert.ok(pts.length >= 3 && pts[1].y > e.y, `expected bounce point below scarab center, got ${JSON.stringify(pts)}`);

  launch(sim, 0);
  for (let i = 0; i < 60 && sim.balls.length === 0; i++) stepSimulation(sim, 1 / 60);
  for (let i = 0; i < 40 && e.shield === e.maxShield; i++) stepSimulation(sim, 1 / 60);
  assert.ok(e.shield < e.maxShield, 'piercer damaged the shield');
  assert.equal(sim.balls[0]?.pierced.has(e.uid), false, 'piercer must NOT pass through active shield');

  // Once shield is broken, piercer passes through cleanly
  const sim2 = createSimulation(lvl, { seed: 1, loadout: ['piercer'] });
  const e2 = sim2.enemies[0];
  e2.shield = 0;
  launch(sim2, 0);
  for (let i = 0; i < 60 && !sim2.balls[0]?.pierced.has(e2.uid); i++) stepSimulation(sim2, 1 / 60);
  assert.equal(sim2.balls[0]?.pierced.has(e2.uid), true, 'piercer passes through unshielded scarab');
});

test('Rift Wraith dodges explosions and pauses burn DoT while phased off, blinks on Piercer hit', () => {
  const lvl = makeTestLevel({
    burst: 4,
    enemies: [{ type: 'phaser', x: 360, y: 520, minX: 120, maxX: 600, speed: 0, pulsePhase: 0 }],
  });
  const sim = createSimulation(lvl, { seed: 1 });
  const e = sim.enemies[0];
  // Off-phase (ghost): explosions deal 0 damage
  sim.time = 3.2;
  assert.equal(isEnemyPhasedOff(e, sim.time), true);
  assert.equal(damageEnemy(sim, e, 4, { kind: 'explosion' }), 0);
  assert.equal(e.hp, 5);
  // Off-phase burn DoT pauses (does not tick HP)
  sim.phase = 'firing';
  sim.pending = 1;
  sim.spawnTimer = 99;
  e.burnT = 2;
  e.burnDps = 2;
  for (let i = 0; i < 15; i++) stepSimulation(sim, 1 / 60);
  assert.equal(e.hp, 5, 'burn DoT paused while ghosted');

  // Solid phase: Piercer pass-through triggers blinkOnHit
  const simP = createSimulation(
    makeTestLevel({
      burst: 2,
      enemies: [{ type: 'phaser', x: 360, y: 520, minX: 120, maxX: 600, speed: 0, pulsePhase: 0, hp: 6 }],
    }),
    { seed: 1, loadout: ['piercer'] },
  );
  const ep = simP.enemies[0];
  launch(simP, 0);
  for (let i = 0; i < 60 && !simP.events.some((ev) => ev.kind === 'enemyBlink'); i++) stepSimulation(simP, 1 / 60);
  assert.ok(simP.events.some((ev) => ev.kind === 'enemyBlink'), 'piercer hit triggered Rift Wraith blink');
  assert.ok(ep.alive && ep.x !== 360, 'Rift Wraith blinked sideways');
});

test('Ember direct hit on moving enemy uses reduced thermal shedding duration and DPS, shields resist ignition', () => {
  const lvl = makeTestLevel({
    burst: 2,
    enemies: [{ type: 'drifter', x: 360, y: 520, minX: 360, maxX: 360, speed: 0, hp: 10 }],
  });
  const sim = createSimulation(lvl, { seed: 1, loadout: ['ember'] });
  const e = sim.enemies[0];
  launch(sim, 0);
  for (let i = 0; i < 60 && e.burnT === 0; i++) stepSimulation(sim, 1 / 60);
  assert.ok(e.burnT > 0 && e.burnT <= 1.5, `expected enemy burnT <= 1.5s, got ${e.burnT}`);
  assert.ok(e.burnDps <= 1.05, `expected enemy burnDps <= 1.05, got ${e.burnDps}`);

  // Shielded Aegis Scarab resists Ember ignition while shield > 0
  const simS = createSimulation(
    makeTestLevel({
      burst: 2,
      enemies: [{ type: 'aegis_beetle', x: 360, y: 520, rx: 0, ry: 0 }],
    }),
    { seed: 1, loadout: ['ember'] },
  );
  const scarab = simS.enemies[0];
  launch(simS, 0);
  for (let i = 0; i < 60 && scarab.shield === scarab.maxShield; i++) stepSimulation(simS, 1 / 60);
  assert.ok(scarab.shield > 0, 'shield still active');
  assert.equal(scarab.burnT, 0, 'shielded scarab must resist Ember ignition');
});

test('Heavy deals 2 dmg vs moving enemies (3 vs shields) and Explosive deals 3 total without double-hit', () => {
  const simScarab = createSimulation(
    makeTestLevel({ burst: 2, enemies: [{ type: 'aegis_beetle', x: 360, y: 520, rx: 0, ry: 0 }] }),
    { seed: 1, loadout: ['heavy'] },
  );
  const scarab = simScarab.enemies[0];
  launch(simScarab, 0);
  for (let i = 0; i < 60 && scarab.shield === scarab.maxShield; i++) stepSimulation(simScarab, 1 / 60);
  assert.equal(scarab.shield, 1, 'heavy 2 * 1.5 = 3 shield dmg vs 4-shield scarab');
  assert.equal(scarab.hp, scarab.maxHp, 'no overflow HP dmg on first hit');

  const simStrider = createSimulation(
    makeTestLevel({ burst: 2, enemies: [{ type: 'drifter', x: 360, y: 520, minX: 360, maxX: 360, speed: 0, hp: 10 }] }),
    { seed: 1, loadout: ['heavy'] },
  );
  const strider = simStrider.enemies[0];
  launch(simStrider, 0);
  for (let i = 0; i < 60 && strider.hp === 10; i++) stepSimulation(simStrider, 1 / 60);
  assert.equal(strider.hp, 8, 'heavy deals 2 dmg to unarmored/unshielded moving enemy');

  const simExp = createSimulation(
    makeTestLevel({ burst: 2, enemies: [{ type: 'drifter', x: 360, y: 520, minX: 360, maxX: 360, speed: 0, hp: 10 }] }),
    { seed: 1, loadout: ['explosive'] },
  );
  const expTarget = simExp.enemies[0];
  launch(simExp, 0);
  for (let i = 0; i < 60 && expTarget.hp === 10; i++) stepSimulation(simExp, 1 / 60);
  assert.equal(expTarget.hp, 7, 'explosive deals 1 direct + 2 self blast = 3 total dmg (no 4 dmg double-hit)');
});

test('determinism: identical enemy simulation yields byte-identical outcome', () => {
  const lvl = makeTestLevel({
    shape: 'chevron-vault',
    burst: 12,
    enemies: [
      { type: 'drifter', x: 260, y: 500, minX: 140, maxX: 380, speed: 120 },
      { type: 'splitter_slime', x: 460, y: 520, speed: 110, angle: 145 },
    ],
  });
  const run = () => {
    const sim = createSimulation(lvl, { seed: 42, loadout: ['heavy', 'ember', 'standard'] });
    launch(sim, -8);
    for (let i = 0; i < 360 && sim.phase !== 'done'; i++) stepSimulation(sim, 1 / 60);
    return {
      result: sim.result,
      score: sim.score,
      enemiesDestroyed: sim.enemiesDestroyed,
      left: remainingEnemies(sim),
      time: +sim.time.toFixed(4),
    };
  };
  assert.deepEqual(run(), run());
});
