// BALLLLLLLS! — CPU simulation & aim-preview micro-benchmark (with JIT warm-up).
// Usage: node tools/perf-benchmark.mjs
import { performance } from 'node:perf_hooks';
import { invasionLevelById } from '../src/invasionLevels.js';
import { levelById } from '../src/levels.js';
import { createSimulation, launch, stepSimulation, previewTrajectory } from '../src/engine.js';

function benchLevel(lvl, { loadout = null, angle = null, label = null } = {}) {
  const ang = angle ?? (lvl.solutionAngle || 0);

  // Warm up JIT for stepSimulation
  {
    const ws = createSimulation(lvl, { seed: 1, loadout });
    launch(ws, ang);
    for (let i = 0; i < 120 && ws.phase !== 'done'; i++) stepSimulation(ws, 1 / 60);
  }

  const sim = createSimulation(lvl, { seed: 1, loadout });
  launch(sim, ang);

  let frames = 0;
  let totalMs = 0;
  let worstMs = 0;
  let peakBalls = 0;
  const maxFrames = 60 * 30;
  while (sim.phase !== 'done' && frames < maxFrames) {
    const t0 = performance.now();
    stepSimulation(sim, 1 / 60);
    const dt = performance.now() - t0;
    totalMs += dt;
    if (dt > worstMs) worstMs = dt;
    if (sim.balls.length > peakBalls) peakBalls = sim.balls.length;
    frames++;
  }

  // Warm up JIT for previewTrajectory
  const prevSim = createSimulation(lvl, { seed: 1, loadout });
  for (let w = 0; w < 3; w++) {
    for (let a = -48; a <= 48; a += 12) {
      previewTrajectory(prevSim.blocks, a, 4, {}, {
        ballType: prevSim.spawnQueue?.[0],
        arena: prevSim.arena,
        unlocked: prevSim.unlocked,
        maxDist: 1100,
        enemies: prevSim.enemies,
      });
    }
  }
  const prevT0 = performance.now();
  let prevRuns = 0;
  for (let a = -48; a <= 48; a += 2) {
    previewTrajectory(prevSim.blocks, a, 4, {}, {
      ballType: prevSim.spawnQueue?.[0],
      arena: prevSim.arena,
      unlocked: prevSim.unlocked,
      maxDist: 1100,
      enemies: prevSim.enemies,
    });
    prevRuns++;
  }
  const previewAvg = (performance.now() - prevT0) / prevRuns;
  const avgStep = frames ? totalMs / frames : 0;
  const name = label || `L${lvl.id} ${lvl.name}`;
  console.log(
    `${name.padEnd(28)} burst=${String(lvl.burst).padStart(2)} frames=${String(frames).padStart(4)} ` +
    `avgStep=${avgStep.toFixed(3)}ms worstStep=${worstMs.toFixed(3)}ms peakBalls=${String(peakBalls).padStart(3)} ` +
    `previewAvg=${previewAvg.toFixed(3)}ms`,
  );
}

console.log('=== ENGINE CPU BENCHMARK (JIT-warmed) ===');
const cases = [
  { lvl: invasionLevelById(210), label: 'L210 Mothership (std)' },
  { lvl: invasionLevelById(210), loadout: 'splitter', label: 'L210 Mothership (splitter)' },
  { lvl: invasionLevelById(229), label: 'L229 Locked Crucible' },
  { lvl: invasionLevelById(245), label: 'L245 Singularity Wall' },
  { lvl: invasionLevelById(250), label: 'L250 Overlord Citadel' },
  { lvl: levelById(150), label: 'L150 Campaign Finale' },
];
for (const c of cases) {
  if (c.lvl) benchLevel(c.lvl, c);
}
