// Solver & difficulty balance report for the 50-level Invasion campaign.
// Usage:
//   node tools/solve-invasion.mjs --base   (Stage A: 50 normal levels before enemies)
//   node tools/solve-invasion.mjs          (Stage B: 50 full moving-enemy levels)
import { INVASION_BASE_LEVELS, INVASION_LEVELS, INVASION_CHAPTERS, chapterForInvasionId } from '../src/invasionLevels.js';
import { simulate, remainingDestructible, remainingEnemies } from '../src/engine.js';
import { getShape, shapeFitsLevel } from '../src/shapes.js';
import { enemyFitsArena } from '../src/enemies.js';

const baseOnly = process.argv.includes('--base');
const list = baseOnly ? INVASION_BASE_LEVELS : INVASION_LEVELS;
const ANGLES = [];
for (let a = -48; a <= 48; a += 2) ANGLES.push(a);

console.log(`Solving ${list.length} Invasion ${baseOnly ? 'BASE (normal)' : 'FULL (moving enemies)'} levels...`);
let allOk = true;
const chStats = new Map(INVASION_CHAPTERS.map((c) => [c.id, { name: c.name, minPct: c.minWinPct, maxPct: c.maxWinPct, pcts: [], zeroWins: 0 }]));

for (const lvl of list) {
  const ch = chapterForInvasionId(lvl.id);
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
  for (const a of ANGLES) {
    const sim = simulate(lvl, a, { maxTime: 30 });
    const remB = remainingDestructible(sim);
    const remE = remainingEnemies(sim);
    const totalRem = remB + remE;
    if (sim.result === 'win') wins.push({ a, time: +sim.time.toFixed(1) });
    if (!best || totalRem < best.rem) best = { a, rem: totalRem, remB, remE, time: +sim.time.toFixed(1) };
  }
  const pct = Math.round((wins.length / ANGLES.length) * 100);
  const blindZero = wins.some((w) => w.a === 0);
  const st = chStats.get(ch.id);
  st.pcts.push(pct);
  if (blindZero) st.zeroWins++;

  const sol = baseOnly ? lvl.baseSolutionAngle : lvl.solutionAngle;
  const band = pct > ch.maxWinPct + 8 ? 'TOO EASY' : pct < ch.minWinPct - 4 ? 'TOO HARD' : 'OK';
  const ok = shapeOk && badEnemies.length === 0 && wins.length >= 1;
  if (!ok) allOk = false;
  console.log(
    `${ok ? 'PASS' : 'FAIL'} L${lvl.id} ${lvl.name.padEnd(20)} [Ch${ch.id} ${lvl.shape.padEnd(13)}] b=${String(lvl.burst).padStart(2)} win=${String(pct).padStart(3)}% (${String(wins.length).padStart(2)}/49) 0°=${blindZero ? 'W' : '-'} sol=${String(sol).padStart(3)}° ${band}`
    + (badEnemies.length ? ` badE=[${badEnemies.join(',')}]` : '')
    + (!wins.length ? ` best=${best.rem}(b=${best.remB},e=${best.remE})@${best.a}` : ''),
  );
}

console.log('\n=== CHAPTER DIFFICULTY SUMMARY ===');
for (const [cid, st] of chStats) {
  const avg = (st.pcts.reduce((a, b) => a + b, 0) / st.pcts.length).toFixed(1);
  const lo = Math.min(...st.pcts);
  const hi = Math.max(...st.pcts);
  console.log(`Ch${cid} ${st.name.padEnd(17)} target=${st.minPct}-${st.maxPct}% | avg=${avg}% (range ${lo}-${hi}%) | blind 0° wins=${st.zeroWins}/10`);
}
process.exit(allOk ? 0 : 1);
