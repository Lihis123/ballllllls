// Balance report: for each level, what fraction of aim angles (-60..60 step2)
// win in ONE burst? That fraction is the human difficulty tolerance:
// a level is fair when a good chunk of reasonable aims succeed.
// Targets: L1-5 >=30% | L6-15 >=22% | L16-25 >=16% | L26-35 >=12% | L36-60 >=12% | L61-80 >=11% | L81-100 >=10%
// Usage: node tools/balance.mjs [fromId] [toId]
import { LEVELS } from '../src/levels.js';
import { simulate, remainingDestructible } from '../src/engine.js';
import { BLOCK_MAP } from '../src/blocks.js';

const from = Number(process.argv[2] || 1), to = Number(process.argv[3] || 35);
const step = 2;
const target = id => id <= 5 ? 30 : id <= 15 ? 22 : id <= 25 ? 16 : id <= 60 ? 12 : id <= 80 ? 11 : 10;
for (const lvl of LEVELS.filter(l => l.id >= from && l.id <= to)) {
  const wins = [];
  let bestRem = Infinity;
  for (let a = -60; a <= 60; a += step) {
    const sim = simulate(lvl, a, { maxTime: 30 });
    if (sim.result === 'win') wins.push(a);
    bestRem = Math.min(bestRem, remainingDestructible(sim));
  }
  let best = [], cur = [];
  for (let i = 0; i < wins.length; i++) {
    if (i === 0 || wins[i] - wins[i - 1] !== step) cur = [wins[i]]; else cur.push(wins[i]);
    if (cur.length > best.length) best = [...cur];
  }
  const pct = Math.round((wins.length / 61) * 100);
  const tgt = target(lvl.id);
  const hpTotal = lvl.rows.flat().filter(t => t !== '.').reduce((s, t) => { const d = BLOCK_MAP[+t]; return s + (d.utility ? 0 : d.hp + (d.fx.shield || 0)); }, 0);
  console.log(`L${lvl.id} ${lvl.name}: burst=${lvl.burst} hp~${hpTotal} win%=${pct} (${wins.length}/61) target>=${tgt}% run=${best.length ? `[${best[0]}..${best[best.length-1]}]` : 'none'} ${pct >= tgt ? 'OK' : '<<<< TOO HARD'}${wins.length ? '' : ` bestRem=${bestRem}`}`);
}
