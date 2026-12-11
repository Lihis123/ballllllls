// Re-solve: sweep aim angles for every level through the real engine and
// write the midpoint of the longest winning run into src/levels.js SOL map.
// Usage: node tools/resolve.mjs [step=2]
import { readFileSync, writeFileSync } from 'node:fs';
import { LEVELS } from '../src/levels.js';
import { simulate, remainingDestructible } from '../src/engine.js';

const step = Number(process.argv[2] || 2);
const sol = {};
const failures = [];
for (const lvl of LEVELS) {
  const wins = [];
  let bestRem = Infinity, bestA = 0;
  for (let a = -75; a <= 75; a += step) {
    const sim = simulate(lvl, a, { maxTime: 30 });
    if (sim.result === 'win') wins.push(Math.round(a));
    const rem = remainingDestructible(sim);
    if (rem < bestRem) { bestRem = rem; bestA = Math.round(a); }
  }
  if (!wins.length) { failures.push(lvl.id); console.log(`L${lvl.id} ${lvl.name}: NO WINNING ANGLE (best rem=${bestRem}@${bestA})`); continue; }
  // longest consecutive run (diff == step)
  let best = [wins[0]], cur = [wins[0]];
  for (let i = 1; i < wins.length; i++) {
    if (wins[i] - wins[i - 1] === step) cur.push(wins[i]); else cur = [wins[i]];
    if (cur.length > best.length) best = [...cur];
  }
  const mid = best[Math.floor(best.length / 2)];
  sol[lvl.id] = mid;
  console.log(`L${lvl.id} ${lvl.name}: wins=${wins.length} run=[${best[0]}..${best[best.length - 1]}] -> ${mid}`);
}
if (failures.length) { console.log('FAILURES (SOL not written):', failures.join(',')); process.exit(1); }
const path = new URL('../src/levels.js', import.meta.url);
let src = readFileSync(path, 'utf8');
const line = `const SOL = { ${Object.entries(sol).map(([k, v]) => `${k}: ${v}`).join(', ')} };`;
src = src.replace(/const SOL = \{[^}]*\};/, line);
writeFileSync(path, src);
console.log('SOL updated in src/levels.js');
