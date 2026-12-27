// Difficulty calibrator for the 50-level Invasion campaign.
// Binary-searches burst budgets so every level lands squarely in its chapter's
// target win-rate band across -48°..+48° (step 2°), writes calibrated BASE_SOL,
// SOL, and INVASION_BURST_TUNING (plus base bursts) back into src/invasionLevels.js.
// Usage: node tools/calibrate-invasion.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { INVASION_BASE_LEVELS, INVASION_LEVELS, chapterForInvasionId } from '../src/invasionLevels.js';
import { simulate } from '../src/engine.js';

const ANGLES = [];
for (let a = -48; a <= 48; a += 2) ANGLES.push(a);

function evalBurst(lvl, burst, maxTime = 26) {
  const cand = { ...lvl, burst };
  const wins = [];
  for (const a of ANGLES) {
    const sim = simulate(cand, a, { maxTime });
    if (sim.result === 'win') wins.push({ a, time: sim.time });
  }
  const pct = (wins.length / ANGLES.length) * 100;
  // Midpoint of longest contiguous winning corridor
  let best = [];
  let cur = [];
  for (let i = 0; i < wins.length; i++) {
    if (i === 0 || wins[i].a - wins[i - 1].a !== 2) cur = [wins[i]];
    else cur.push(wins[i]);
    if (cur.length > best.length) best = [...cur];
  }
  const pick = best.length ? best[Math.floor(best.length / 2)] : null;
  return { wins: wins.length, pct, sol: pick ? pick.a : 0, time: pick ? +pick.time.toFixed(1) : 0 };
}

function searchBurst(lvl, minPct, maxPct, { lo = 2, hi = 80 } = {}) {
  const midTarget = (minPct + maxPct) / 2;
  let best = null;
  const cache = new Map();
  const check = (b) => {
    if (cache.has(b)) return cache.get(b);
    const r = { burst: b, ...evalBurst(lvl, b) };
    cache.set(b, r);
    const inBand = r.pct >= minPct && r.pct <= maxPct && r.wins >= 1;
    const score = (inBand ? 0 : (r.wins === 0 ? 1000 : 100 + Math.min(Math.abs(r.pct - minPct), Math.abs(r.pct - maxPct))))
      + Math.abs(r.pct - midTarget) * 0.5;
    if (!best || score < best.score) best = { ...r, inBand, score };
    return r;
  };

  let l = lo, r = hi;
  for (let iter = 0; iter < 8 && l <= r; iter++) {
    const m = Math.floor((l + r) / 2);
    const res = check(m);
    if (res.pct >= minPct && res.pct <= maxPct && res.wins >= 1) break;
    if (res.pct < minPct) l = m + 1;
    else r = m - 1;
  }
  // Fine local neighborhood search around best
  for (let d = -3; d <= 3; d++) {
    const b = Math.max(lo, Math.min(hi, best.burst + d));
    check(b);
  }
  return best;
}

const baseBursts = {};
const baseSol = {};
const fullBursts = {};
const fullSol = {};

console.log('Calibrating Stage A (50 base normal levels)...');
for (const lvl of INVASION_BASE_LEVELS) {
  const ch = chapterForInvasionId(lvl.id);
  const res = searchBurst(lvl, ch.minWinPct, ch.maxWinPct, { lo: 2, hi: 65 });
  baseBursts[lvl.id] = res.burst;
  baseSol[lvl.id] = res.sol;
  console.log(`  BASE L${lvl.id} ${lvl.name.padEnd(20)} ch=${ch.id} burst=${String(res.burst).padStart(2)} win=${res.pct.toFixed(0).padStart(3)}% (${res.wins}) sol=${res.sol}° ${res.inBand ? 'OK' : 'EDGE'}`);
}

console.log('\nCalibrating Stage B (50 full moving-enemy levels)...');
for (const lvl of INVASION_LEVELS) {
  const ch = chapterForInvasionId(lvl.id);
  const res = searchBurst(lvl, ch.minWinPct, ch.maxWinPct, { lo: 4, hi: 80 });
  fullBursts[lvl.id] = res.burst;
  fullSol[lvl.id] = res.sol;
  console.log(`  FULL L${lvl.id} ${lvl.name.padEnd(20)} ch=${ch.id} burst=${String(res.burst).padStart(2)} win=${res.pct.toFixed(0).padStart(3)}% (${res.wins}) sol=${res.sol}° ${res.inBand ? 'OK' : 'EDGE'}`);
}

const path = new URL('../src/invasionLevels.js', import.meta.url);
let src = readFileSync(path, 'utf8');

const fmtMap = (obj) => {
  const lines = [];
  for (let row = 0; row < 5; row++) {
    const parts = [];
    for (let c = 0; c < 10; c++) {
      const id = 201 + row * 10 + c;
      parts.push(`${id}: ${obj[id]}`);
    }
    lines.push(`  ${parts.join(', ')},`);
  }
  return `{\n${lines.join('\n')}\n}`;
};

src = src.replace(/const BASE_SOL = \{[\s\S]*?\};/, `const BASE_SOL = ${fmtMap(baseSol)};`);
src = src.replace(/const SOL = \{[\s\S]*?\};/, `const SOL = ${fmtMap(fullSol)};`);
src = src.replace(/const INVASION_BURST_TUNING = \{[\s\S]*?\};/, `const INVASION_BURST_TUNING = ${fmtMap(fullBursts)};`);

// Update each makeBase(...) burst literal
src = src.replace(
  /(makeBase\((\d+),\s*'[^']+',\s*'[^']+',\s*'[^']+',\s*'[^']+',\s*)(\d+)/g,
  (_, prefix, idStr) => `${prefix}${baseBursts[Number(idStr)]}`,
);

writeFileSync(path, src);
console.log('\nUpdated src/invasionLevels.js with calibrated bursts and verified solution angles.');
