// Balance report: for each level, what fraction of aim angles (-60..60 step2)
// win in ONE burst, broken down by extreme (|a|>=48), mid (20..46), and center (|a|<20),
// plus distinct winning angle corridor count and arena shape id.
// Targets: L1-5 >=30% | L6-15 >=22% | L16-25 >=16% | L26-35 >=12% | L36-60 >=12% | L61-80 >=11% | L81-150 >=10%
// Usage: node tools/balance.mjs [fromId] [toId]
import { LEVELS } from '../src/levels.js';
import { simulate, remainingDestructible, MAX_AIM_DEG } from '../src/engine.js';
import { BLOCK_MAP } from '../src/blocks.js';

const from = Number(process.argv[2] || 1), to = Number(process.argv[3] || 150);
const step = 2;
const target = id => id <= 5 ? 30 : id <= 15 ? 22 : id <= 25 ? 16 : id <= 60 ? 12 : id <= 80 ? 11 : 10;

const angles = [];
for (let a = -MAX_AIM_DEG; a <= MAX_AIM_DEG; a += step) angles.push(a);
const totalExtAngles = angles.filter(a => Math.abs(a) >= 48).length;
const totalMidAngles = angles.filter(a => Math.abs(a) >= 20 && Math.abs(a) < 48).length;
const totalCtrAngles = angles.filter(a => Math.abs(a) < 20).length;

let sumExt = 0, sumMid = 0, sumCtr = 0, sumLevels = 0;
let multiCorridorLevels = 0, nonExtSolLevels = 0;

for (const lvl of LEVELS.filter(l => l.id >= from && l.id <= to)) {
  const wins = [];
  let bestRem = Infinity;
  for (const a of angles) {
    const sim = simulate(lvl, a, { maxTime: 30 });
    if (sim.result === 'win') wins.push(a);
    bestRem = Math.min(bestRem, remainingDestructible(sim));
  }
  const ext = wins.filter(a => Math.abs(a) >= 48).length;
  const mid = wins.filter(a => Math.abs(a) >= 20 && Math.abs(a) < 48).length;
  const ctr = wins.filter(a => Math.abs(a) < 20).length;
  sumExt += ext; sumMid += mid; sumCtr += ctr; sumLevels++;
  if (Math.abs(lvl.solutionAngle) < 48) nonExtSolLevels++;

  let corridors = 0;
  let best = [], cur = [];
  for (let i = 0; i < wins.length; i++) {
    if (i === 0 || wins[i] - wins[i - 1] !== step) { cur = [wins[i]]; corridors++; }
    else cur.push(wins[i]);
    if (cur.length > best.length) best = [...cur];
  }
  if (corridors >= 2) multiCorridorLevels++;

  const pct = Math.round((wins.length / angles.length) * 100);
  const tgt = target(lvl.id);
  const hpTotal = lvl.rows.flat().filter(t => t !== '.').reduce((s, t) => { const d = BLOCK_MAP[+t]; return s + (d.utility ? 0 : d.hp + (d.fx.shield || 0)); }, 0);
  console.log(`L${lvl.id} ${lvl.name} [${lvl.shape || 'rect'}]: burst=${lvl.burst} hp~${hpTotal} win%=${pct} (${wins.length}/${angles.length}) ext=${ext} mid=${mid} ctr=${ctr} corridors=${corridors} sol=${lvl.solutionAngle}° ${pct >= tgt ? 'OK' : '<<<< TOO HARD'}${wins.length ? '' : ` bestRem=${bestRem}`}`);
}

if (sumLevels > 0) {
  const extRate = ((sumExt / (sumLevels * totalExtAngles)) * 100).toFixed(1);
  const midRate = ((sumMid / (sumLevels * totalMidAngles)) * 100).toFixed(1);
  const ctrRate = ((sumCtr / (sumLevels * totalCtrAngles)) * 100).toFixed(1);
  console.log(`\nSUMMARY (${sumLevels} levels): extRate=${extRate}% (${sumExt}/${sumLevels * totalExtAngles}) | midRate=${midRate}% (${sumMid}/${sumLevels * totalMidAngles}) | ctrRate=${ctrRate}% (${sumCtr}/${sumLevels * totalCtrAngles}) | multiCorridor=${multiCorridorLevels}/${sumLevels} | nonExtSOL=${nonExtSolLevels}/${sumLevels}`);
}
