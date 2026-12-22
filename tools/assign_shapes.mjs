// Shape assigner & balancer: for each campaign level 1..100, evaluates all
// compatible non-rectangular asymmetric shapes from src/shapes.js, selects a
// shape that eliminates extreme-angle dominance and creates multiple real
// aiming options (corridors + center/mid viability), and writes SHAPE, SOL,
// and any gently tuned bursts into src/levels.js.
//
// Usage: node tools/assign_shapes.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { LEVELS } from '../src/levels.js';
import { SHAPES, shapeFitsLevel } from '../src/shapes.js';
import { simulate, MAX_AIM_DEG } from '../src/engine.js';

const target = id => id <= 5 ? 30 : id <= 15 ? 22 : id <= 25 ? 16 : id <= 60 ? 12 : id <= 80 ? 11 : 10;

const STEP4_ANGLES = [];
for (let a = -MAX_AIM_DEG; a <= MAX_AIM_DEG; a += 4) STEP4_ANGLES.push(a);
const STEP2_ANGLES = [];
for (let a = -MAX_AIM_DEG; a <= MAX_AIM_DEG; a += 2) STEP2_ANGLES.push(a);

function analyze(wins, allAngles, step) {
  const total = allAngles.length;
  const nExtAll = allAngles.filter(a => Math.abs(a) >= 48).length;
  const nMidAll = allAngles.filter(a => Math.abs(a) >= 20 && Math.abs(a) < 48).length;
  const nCtrAll = allAngles.filter(a => Math.abs(a) < 20).length;
  const ext = wins.filter(a => Math.abs(a) >= 48).length;
  const mid = wins.filter(a => Math.abs(a) >= 20 && Math.abs(a) < 48).length;
  const ctr = wins.filter(a => Math.abs(a) < 20).length;
  const extRate = ext / nExtAll;
  const midRate = mid / nMidAll;
  const ctrRate = ctr / nCtrAll;
  const nonExtRate = (mid + ctr) / (nMidAll + nCtrAll);
  const winPct = (wins.length / total) * 100;

  // Distinct consecutive corridors
  const runs = [];
  if (wins.length) {
    let cur = [wins[0]];
    for (let i = 1; i < wins.length; i++) {
      if (wins[i] - wins[i - 1] === step) cur.push(wins[i]);
      else { runs.push(cur); cur = [wins[i]]; }
    }
    runs.push(cur);
  }
  const corridors = runs.length;

  // Prefer longest run whose midpoint satisfies |mid| < 48
  const nonExtRuns = runs.filter(r => Math.abs(r[Math.floor(r.length / 2)]) < 48);
  const pickPool = nonExtRuns.length ? nonExtRuns : runs;
  pickPool.sort((a, b) => b.length - a.length);
  const sol = pickPool.length ? pickPool[0][Math.floor(pickPool[0].length / 2)] : null;

  return {
    wins, winCount: wins.length, winPct,
    ext, mid, ctr, extRate, midRate, ctrRate, nonExtRate,
    corridors, sol,
  };
}

function sweepLevel(level, shapeId, burst, angles, step, maxTime = 24) {
  const cand = { ...level, shape: shapeId, burst };
  const wins = [];
  for (const a of angles) {
    if (simulate(cand, a, { maxTime }).result === 'win') wins.push(a);
  }
  return analyze(wins, angles, step);
}

function scoreCandidate(st, lvlId, shapeId, prevShape, usageCount) {
  if (st.winCount === 0) return -1e9;
  const tgt = target(lvlId);
  let s = 0;

  // 1. Heavily reject extreme-only shapes if alternatives exist
  if (st.mid + st.ctr === 0) s -= 2000;

  // 2. Strongly penalize extreme-angle dominance over non-extreme angles
  if (st.extRate > st.nonExtRate) s -= (st.extRate - st.nonExtRate) * 450;
  // Bonus for mid & center beating extreme
  s += (st.midRate - st.extRate) * 180;
  s += st.ctrRate * 260;
  s += st.midRate * 110;

  // 3. Reward multiple distinct winning angle corridors (real choices!)
  s += Math.min(st.corridors, 6) * 28;
  if (st.corridors >= 2) s += 35;
  if (st.corridors >= 3) s += 20;

  // 4. Keep overall win% in a fair-yet-challenging band
  if (st.winPct < tgt) s -= (tgt - st.winPct) * 8;
  else if (st.winPct <= 55) s += 40;
  else s -= (st.winPct - 55) * 6;

  // 5. Avoid consecutive duplicate shapes & encourage variety across the 100 levels
  if (shapeId === prevShape) s -= 500;
  s -= (usageCount[shapeId] || 0) * 1.5;

  // 6. Mild preference for non-extreme solution midpoint
  if (st.sol != null && Math.abs(st.sol) < 48) s += 40;
  if (st.sol != null && Math.abs(st.sol) < 20) s += 20;

  return s;
}

const nonRectShapes = SHAPES.filter(s => s.id !== 'rect');
const shapeMap = {};
const solMap = {};
const burstChanges = {};
const usageCount = {};
let prevShape = null;

for (const lvl of LEVELS) {
  const compatible = nonRectShapes.filter(sh => shapeFitsLevel(sh, lvl));
  if (!compatible.length) {
    throw new Error(`No compatible non-rect shape found for L${lvl.id} ${lvl.name}`);
  }

  // Step-4 sweep across all compatible shapes
  const evaluated = [];
  for (const sh of compatible) {
    const st = sweepLevel(lvl, sh.id, lvl.burst, STEP4_ANGLES, 4, 22);
    evaluated.push({
      shapeId: sh.id,
      burst: lvl.burst,
      st,
      score: scoreCandidate(st, lvl.id, sh.id, prevShape, usageCount),
    });
  }
  evaluated.sort((a, b) => b.score - a.score);

  // Step-2 verification of top 4 candidates
  const top = evaluated.slice(0, 4);
  let best = null;
  for (const c of top) {
    const st2 = sweepLevel(lvl, c.shapeId, lvl.burst, STEP2_ANGLES, 2, 26);
    const sc2 = scoreCandidate(st2, lvl.id, c.shapeId, prevShape, usageCount);
    const rec = { shapeId: c.shapeId, burst: lvl.burst, st: st2, score: sc2 };
    if (!best || rec.score > best.score) best = rec;
  }

  // Gentle burst tuning only if win% is too low (< target) or trivial (> 65%)
  // NEVER modify LEVELS[0].burst (must stay 16 per tests/modes.test.js)
  const tgt = target(lvl.id);
  if (lvl.id !== 1 && best && (best.st.winPct < tgt || best.st.winPct > 65 || best.st.winCount === 0)) {
    let curBurst = best.burst;
    let curRec = best;
    for (let trial = 0; trial < 4; trial++) {
      let nextBurst;
      if (curRec.st.winCount === 0 || curRec.st.winPct < tgt) {
        nextBurst = Math.min(80, Math.round(curBurst * 1.2) + 2);
      } else if (curRec.st.winPct > 65) {
        nextBurst = Math.max(1, Math.round(curBurst * 0.8));
      } else {
        break;
      }
      if (nextBurst === curBurst) break;
      curBurst = nextBurst;
      const st2 = sweepLevel(lvl, best.shapeId, curBurst, STEP2_ANGLES, 2, 26);
      const sc2 = scoreCandidate(st2, lvl.id, best.shapeId, prevShape, usageCount);
      const rec = { shapeId: best.shapeId, burst: curBurst, st: st2, score: sc2 };
      // Accept if it improved toward the healthy band (or unlocked a win)
      if ((curRec.st.winCount === 0 && rec.st.winCount > 0) ||
          (curRec.st.winPct < tgt && rec.st.winPct >= curRec.st.winPct) ||
          (curRec.st.winPct > 65 && rec.st.winPct < curRec.st.winPct && rec.st.winPct >= tgt)) {
        curRec = rec;
      }
      if (curRec.st.winPct >= tgt && curRec.st.winPct <= 60) break;
    }
    best = curRec;
    if (best.burst !== lvl.burst) burstChanges[lvl.id] = best.burst;
  }

  // Final safety: ensure we have a verified winning angle at maxTime=30
  if (best.st.sol == null) {
    // Fallback to any compatible shape + burst up to 80
    for (const sh of compatible) {
      const st2 = sweepLevel(lvl, sh.id, 80, STEP2_ANGLES, 2, 30);
      if (st2.sol != null) {
        best = { shapeId: sh.id, burst: 80, st: st2, score: 0 };
        if (lvl.id !== 1) burstChanges[lvl.id] = 80;
        break;
      }
    }
  }
  if (best.st.sol == null) {
    throw new Error(`Could not solve L${lvl.id} ${lvl.name} under any compatible shape`);
  }

  shapeMap[lvl.id] = best.shapeId;
  solMap[lvl.id] = best.st.sol;
  usageCount[best.shapeId] = (usageCount[best.shapeId] || 0) + 1;
  prevShape = best.shapeId;

  console.log(`L${lvl.id} ${lvl.name} -> ${best.shapeId} (burst=${best.burst}${burstChanges[lvl.id] ? '*' : ''}) win%=${Math.round(best.st.winPct)} ext=${best.st.ext} mid=${best.st.mid} ctr=${best.st.ctr} corridors=${best.st.corridors} sol=${best.st.sol}°`);
}

// Write updated SOL, SHAPE, and any burst changes into src/levels.js
const path = new URL('../src/levels.js', import.meta.url);
let src = readFileSync(path, 'utf8');

const solLine = `const SOL = { ${Object.keys(solMap).sort((x, y) => x - y).map(k => `${k}: ${solMap[k]}`).join(', ')} };`;
src = src.replace(/const SOL = \{[^}]*\};/, solLine);

const shapeLine = `const SHAPE = { ${Object.keys(shapeMap).sort((x, y) => x - y).map(k => `${k}: '${shapeMap[k]}'`).join(', ')} };`;
src = src.replace(/const SHAPE = \{[^}]*\};/, shapeLine);

for (const [idStr, newBurst] of Object.entries(burstChanges)) {
  const id = Number(idStr);
  if (id === 1) continue;
  // Match L(<id>, '...', '...', '...', <burst>, [
  const re = new RegExp(`(L\\(${id},\\s*'[^']*',\\s*'[^']*',\\s*'[^']*',\\s*)(\\d+)(\\s*,\\s*\\[)`);
  if (!re.test(src)) {
    throw new Error(`Could not update burst for L${id}`);
  }
  src = src.replace(re, `$1${newBurst}$3`);
}

writeFileSync(path, src);

console.log(`\nUPDATED src/levels.js (${Object.keys(shapeMap).length} shapes, ${Object.keys(burstChanges).length} burst tweaks)`);
console.log('Shape usage:', JSON.stringify(usageCount, null, 2));
