// Re-solve: sweep aim angles for every level through the real engine and
// write the midpoint of the longest non-extreme winning run (|mid| < 48) into
// src/levels.js SOL map (falling back to overall longest run).
// Usage: node tools/resolve.mjs [from] [to] [step=2]   (defaults: all levels)
import { readFileSync, writeFileSync } from 'node:fs';
import { LEVELS } from '../src/levels.js';
import { simulate, remainingDestructible, MAX_AIM_DEG } from '../src/engine.js';

const _a = process.argv[2], _b = process.argv[3], _c = process.argv[4];
const from = _c !== undefined ? Number(_a) : _b !== undefined ? Number(_a) : 1;
const to = _c !== undefined ? Number(_b) : _b !== undefined ? Number(_b) : 100000;
const step = _c !== undefined ? Number(_c) : _b !== undefined ? 2 : Number(_a || 2);
const sol = {};
const failures = [];
for (const lvl of LEVELS.filter(l => l.id >= from && l.id <= to)) {
  const wins = [];
  let bestRem = Infinity, bestA = 0;
  for (let a = -MAX_AIM_DEG; a <= MAX_AIM_DEG; a += step) {
    const sim = simulate(lvl, a, { maxTime: 30 });
    if (sim.result === 'win') wins.push(Math.round(a));
    const rem = remainingDestructible(sim);
    if (rem < bestRem) { bestRem = rem; bestA = Math.round(a); }
  }
  if (!wins.length) { failures.push(lvl.id); console.log(`L${lvl.id} ${lvl.name}: NO WINNING ANGLE (best rem=${bestRem}@${bestA})`); continue; }
  // Split into consecutive runs (diff == step)
  const runs = [];
  let cur = [wins[0]];
  for (let i = 1; i < wins.length; i++) {
    if (wins[i] - wins[i - 1] === step) cur.push(wins[i]);
    else { runs.push(cur); cur = [wins[i]]; }
  }
  runs.push(cur);
  // Prefer longest run whose midpoint satisfies |mid| < 48
  const nonExtRuns = runs.filter(r => Math.abs(r[Math.floor(r.length / 2)]) < 48);
  const pool = nonExtRuns.length ? nonExtRuns : runs;
  pool.sort((a, b) => b.length - a.length);
  const best = pool[0];
  const mid = best[Math.floor(best.length / 2)];
  sol[lvl.id] = mid;
  console.log(`L${lvl.id} ${lvl.name}: wins=${wins.length} run=[${best[0]}..${best[best.length - 1]}] -> ${mid}`);
}
if (failures.length) { console.log('FAILURES (SOL not written):', failures.join(',')); process.exit(1); }
const path = new URL('../src/levels.js', import.meta.url);
let src = readFileSync(path, 'utf8');
// Merge into existing SOL (only swept range updated), sorted by id.
const existing = {};
const m0 = src.match(/const SOL = \{([^}]*)\};/);
if (m0) for (const part of m0[1].split(',')) { const mm = part.match(/(\d+)\s*:\s*(-?\d+)/); if (mm) existing[mm[1]] = Number(mm[2]); }
Object.assign(existing, sol);
const line = `const SOL = { ${Object.keys(existing).sort((x, y) => x - y).map(k => `${k}: ${existing[k]}`).join(', ')} };`;
src = src.replace(/const SOL = \{[^}]*\};/, line);
writeFileSync(path, src);
console.log('SOL updated in src/levels.js');
