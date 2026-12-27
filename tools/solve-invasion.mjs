// Solver for the 10-level Invasion demo set.
// Usage:
//   node tools/solve-invasion.mjs --base   (Stage A: 10 normal levels before enemies)
//   node tools/solve-invasion.mjs          (Stage B: 10 full moving-enemy levels)
import { INVASION_BASE_LEVELS, INVASION_LEVELS } from '../src/invasionLevels.js';
import { simulate, remainingDestructible, remainingEnemies } from '../src/engine.js';
import { getShape, shapeFitsLevel } from '../src/shapes.js';
import { enemyFitsArena } from '../src/enemies.js';

const baseOnly = process.argv.includes('--base');
const list = baseOnly ? INVASION_BASE_LEVELS : INVASION_LEVELS;

console.log(`Solving ${list.length} Invasion ${baseOnly ? 'BASE (normal)' : 'FULL (moving enemies)'} levels...`);
let allOk = true;
for (const lvl of list) {
  const arena = getShape(lvl.shape);
  const shapeOk = shapeFitsLevel(arena, lvl);
  const badEnemies = [];
  if (!baseOnly && Array.isArray(lvl.enemies)) {
    for (let i = 0; i < lvl.enemies.length; i++) {
      if (!enemyFitsArena(arena, lvl.enemies[i], lvl.rows)) {
        badEnemies.push(`${i}:${lvl.enemies[i].type}`);
      }
    }
  }
  const wins = [];
  let best = null;
  for (let a = -48; a <= 48; a += 2) {
    const sim = simulate(lvl, a, { maxTime: 30 });
    const remB = remainingDestructible(sim);
    const remE = remainingEnemies(sim);
    const totalRem = remB + remE;
    if (sim.result === 'win') wins.push({ a, time: +sim.time.toFixed(1) });
    if (!best || totalRem < best.rem) best = { a, rem: totalRem, remB, remE, time: +sim.time.toFixed(1) };
  }
  const mid = wins.length ? wins[Math.floor(wins.length / 2)] : null;
  const ok = shapeOk && badEnemies.length === 0 && wins.length >= 1;
  if (!ok) allOk = false;
  console.log(
    `${ok ? 'PASS' : 'FAIL'} L${lvl.id} ${lvl.name} [${lvl.shape}] burst=${lvl.burst} shape=${shapeOk} badE=[${badEnemies.join(',')}] wins=${wins.length} (${wins.slice(0, 12).map((w) => w.a).join(',')}${wins.length > 12 ? ',...' : ''}) mid=${mid ? `${mid.a}@${mid.time}s` : 'NONE'} best=${best.rem}(b=${best.remB},e=${best.remE})@${best.a}`
  );
}
process.exit(allOk ? 0 : 1);
