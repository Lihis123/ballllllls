// Solver: sweep aim angles for every level, report winning angles.
// Usage: node tools/solve.mjs [fromId] [toId] [step]
// A level is only shippable if this finds at least one winning angle
// (tests then assert the recorded solutionAngle actually wins).
import { LEVELS } from '../src/levels.js';
import { simulate, remainingDestructible, MAX_AIM_DEG } from '../src/engine.js';

const from = Number(process.argv[2] || 1), to = Number(process.argv[3] || 150);
const step = Number(process.argv[4] || 2);
for (const lvl of LEVELS.filter(l => l.id >= from && l.id <= to)) {
  const wins = [];
  let best = null;
  for (let a = -MAX_AIM_DEG; a <= MAX_AIM_DEG; a += step) {
    const sim = simulate(lvl, a, { maxTime: 35 });
    const rem = remainingDestructible(sim);
    if (sim.result === 'win') wins.push(+a.toFixed(1));
    if (!best || rem < best.rem) best = { a: +a.toFixed(1), rem, score: sim.score };
  }
  const mid = wins.length ? wins[Math.floor(wins.length / 2)] : null;
  console.log(`L${lvl.id} ${lvl.name}: burst=${lvl.burst} wins=[${wins.join(',')}] mid=${mid} bestRem=${best.rem}@${best.a}`);
}
