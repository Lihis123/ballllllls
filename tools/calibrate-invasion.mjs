// Parallelized difficulty calibrator for the 50-level Invasion campaign.
// Binary-searches burst budgets so every level lands squarely in its chapter's
// target win-rate band across -48°..+48° (step 2°), writes calibrated BASE_SOL,
// SOL, and INVASION_BURST_TUNING (plus base bursts) back into src/invasionLevels.js.
// Usage: node tools/calibrate-invasion.mjs [--workers N]
import os from 'node:os';
import { readFileSync, writeFileSync } from 'node:fs';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import { INVASION_BASE_LEVELS, INVASION_LEVELS, chapterForInvasionId } from '../src/invasionLevels.js';
import { simulate } from '../src/engine.js';

const __filename = fileURLToPath(import.meta.url);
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
  const corridors = [];
  let cur = [];
  for (let i = 0; i < wins.length; i++) {
    if (i === 0 || wins[i].a - wins[i - 1].a !== 2) { cur = [wins[i]]; corridors.push(cur); }
    else cur.push(wins[i]);
  }
  const midOf = (c) => c[Math.floor(c.length / 2)];
  const nonExtCorrs = corridors.filter((c) => Math.abs(midOf(c).a) <= 40);
  const pool = nonExtCorrs.length ? nonExtCorrs : corridors;
  const best = pool.reduce((a, b) => (b.length > a.length ? b : a), []);
  const pick = best.length ? midOf(best) : null;
  return {
    wins: wins.length,
    pct,
    sol: pick ? pick.a : 0,
    corridors: corridors.length,
    time: pick ? +pick.time.toFixed(1) : 0,
  };
}

function searchBurst(lvl, minPct, maxPct, { lo = 6, hi = 44 } = {}) {
  const midTarget = (minPct + maxPct) / 2;
  let best = null;
  const cache = new Map();
  const check = (b) => {
    if (cache.has(b)) return cache.get(b);
    const r = { burst: b, ...evalBurst(lvl, b) };
    cache.set(b, r);
    const inBand = r.pct >= minPct && r.pct <= maxPct && r.wins >= 1;
    const extPenalty = Math.abs(r.sol) > 40 ? 25 : 0;
    const corrPenalty = r.corridors < 2 ? 12 : 0;
    const score = (inBand ? 0 : (r.wins === 0 ? 1000 : 100 + Math.min(Math.abs(r.pct - minPct), Math.abs(r.pct - maxPct))))
      + Math.abs(r.pct - midTarget) * 0.5 + extPenalty + corrPenalty;
    if (!best || score < best.score) best = { ...r, inBand, score };
    return r;
  };

  let l = lo, r = hi;
  for (let iter = 0; iter < 7 && l <= r; iter++) {
    const m = Math.floor((l + r) / 2);
    const res = check(m);
    if (res.pct >= minPct && res.pct <= maxPct && res.wins >= 1 && res.corridors >= 2 && Math.abs(res.sol) <= 40) break;
    if (res.pct < minPct) l = m + 1;
    else r = m - 1;
  }
  for (let d = -2; d <= 2; d++) {
    const b = Math.max(lo, Math.min(hi, best.burst + d));
    check(b);
  }
  return best;
}

if (!isMainThread) {
  const { items } = workerData;
  const out = [];
  for (const item of items) {
    const res = searchBurst(item.lvl, item.minWinPct, item.maxWinPct, { lo: 6, hi: 44 });
    out.push({ id: item.lvl.id, name: item.lvl.name, ch: item.chId, stage: item.stage, ...res });
  }
  parentPort.postMessage(out);
  process.exit(0);
}

async function runPool(items, workers) {
  const k = Math.min(workers, items.length);
  if (k <= 1) {
    return items.map((item) => {
      const res = searchBurst(item.lvl, item.minWinPct, item.maxWinPct, { lo: 6, hi: 44 });
      return { id: item.lvl.id, name: item.lvl.name, ch: item.chId, stage: item.stage, ...res };
    });
  }
  const buckets = Array.from({ length: k }, () => []);
  items.forEach((it, i) => buckets[i % k].push(it));
  const chunks = await Promise.all(buckets.map((chunk) => new Promise((resolve, reject) => {
    const w = new Worker(__filename, { workerData: { items: chunk } });
    let data = null;
    w.on('message', (m) => { data = m; });
    w.on('error', reject);
    w.on('exit', (code) => (code === 0 ? resolve(data || []) : reject(new Error(`Worker exited ${code}`))));
  })));
  return chunks.flat();
}

const args = process.argv.slice(2);
const wIdx = args.indexOf('--workers');
const numWorkers = wIdx >= 0
  ? Math.max(1, Number(args[wIdx + 1]) || 4)
  : Math.min(os.availableParallelism ? os.availableParallelism() : 4, 8);

const t0 = Date.now();
const baseItems = INVASION_BASE_LEVELS.map((lvl) => {
  const ch = chapterForInvasionId(lvl.id);
  return { stage: 'base', chId: ch.id, minWinPct: ch.minWinPct, maxWinPct: ch.maxWinPct, lvl };
});
const fullItems = INVASION_LEVELS.map((lvl) => {
  const ch = chapterForInvasionId(lvl.id);
  return { stage: 'full', chId: ch.id, minWinPct: ch.minWinPct, maxWinPct: ch.maxWinPct, lvl };
});

console.log(`Calibrating 50 BASE + 50 FULL Invasion levels using ${numWorkers} workers...`);
const allResults = await runPool([...baseItems, ...fullItems], numWorkers);
const baseRes = allResults.filter((r) => r.stage === 'base').sort((a, b) => a.id - b.id);
const fullRes = allResults.filter((r) => r.stage === 'full').sort((a, b) => a.id - b.id);

const baseBursts = {};
const baseSol = {};
const fullBursts = {};
const fullSol = {};

console.log('\n--- Stage A (BASE) ---');
for (const r of baseRes) {
  baseBursts[r.id] = r.burst;
  baseSol[r.id] = r.sol;
  console.log(`  BASE L${r.id} ${r.name.padEnd(20)} ch=${r.ch} burst=${String(r.burst).padStart(2)} win=${r.pct.toFixed(0).padStart(3)}% (${r.wins}) c=${r.corridors} sol=${r.sol}° ${r.inBand ? 'OK' : 'EDGE'}`);
}
console.log('\n--- Stage B (FULL) ---');
for (const r of fullRes) {
  fullBursts[r.id] = r.burst;
  fullSol[r.id] = r.sol;
  console.log(`  FULL L${r.id} ${r.name.padEnd(20)} ch=${r.ch} burst=${String(r.burst).padStart(2)} win=${r.pct.toFixed(0).padStart(3)}% (${r.wins}) c=${r.corridors} sol=${r.sol}° ${r.inBand ? 'OK' : 'EDGE'}`);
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
src = src.replace(
  /(makeBase\((\d+),\s*'[^']+',\s*'[^']+',\s*'[^']+',\s*'[^']+',\s*)(\d+)/g,
  (_, prefix, idStr) => `${prefix}${baseBursts[Number(idStr)]}`,
);

writeFileSync(path, src);
console.log(`\nUpdated src/invasionLevels.js in ${((Date.now() - t0) / 1000).toFixed(1)}s.`);
