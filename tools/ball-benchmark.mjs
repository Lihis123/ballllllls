// BALLLLLLLS! — parallelized ball-type testing & balance benchmark harness.
// Usage:
//   node tools/ball-benchmark.mjs --suite micro|tier1|tier2|combos|modes|all [--out path.json] [--compare base.json]
//   --workers N   (defaults to min(availableParallelism, 8))
import os from 'node:os';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';

import { LEVELS, generateEndless } from '../src/levels.js';
import { INVASION_LEVELS } from '../src/invasionLevels.js';
import { BLOCK_MAP } from '../src/blocks.js';
import { BALL_TYPES, PRESETS, mixBallTypes, presetAllocation } from '../src/balls.js';
import {
  simulate,
  remainingDestructible,
  MAX_BALLS_ALIVE,
  MAX_TOTAL_BALLS,
} from '../src/engine.js';
import {
  targetLevelFor,
  targetLevelIds,
  gauntletLevelFor,
  scoreForStage,
  validateForgeBoard,
  forgeRowsToLevel,
  emptyForgeRows,
} from '../src/modes.js';

const __filename = fileURLToPath(import.meta.url);

// ---------- Synthetic Micro-Arenas ----------
function makeGrid(rows, burst, id = 9900, name = 'micro', shape = 'rect') {
  const padded = rows.map(r => (typeof r === 'string' ? r.trim().split(/\s+/) : r));
  return { id, name, sub: 'micro', hint: 'micro', burst, solutionAngle: 0, shape, rows: padded };
}

const MICRO_ARENAS = [
  {
    id: 'wide-glass',
    tag: 'coverage',
    level: makeGrid([
      '1 . 1 . 1 . 1 . 1',
      '. 1 . 1 . 1 . 1 .',
      '1 . 1 . 1 . 1 . 1',
      '. 1 . 1 . 1 . 1 .',
      '1 . 1 . 1 . 1 . 1',
    ], 10, 9901, 'wide-glass'),
    angles: stepAngles(-60, 60, 4),
  },
  {
    id: 'brick-shelf',
    tag: 'general',
    level: makeGrid([
      '. 4 4 4 4 4 4 4 .',
      '. 4 4 4 4 4 4 4 .',
      '. 4 4 4 4 4 4 4 .',
    ], 16, 9902, 'brick-shelf'),
    angles: stepAngles(-60, 60, 4),
  },
  {
    id: 'dense-cluster',
    tag: 'explosive',
    level: makeGrid([
      '. . 3 4 3 4 3 . .',
      '. . 4 5 4 5 4 . .',
      '. . 3 4 3 4 3 . .',
    ], 12, 9903, 'dense-cluster'),
    angles: stepAngles(-45, 45, 3),
  },
  {
    id: 'single-boss',
    tag: 'boss',
    level: makeGrid([
      '. . . . . . . . .',
      '. . . 96 . 9 . . .',
    ], 16, 9904, 'single-boss'),
    angles: stepAngles(-45, 45, 3),
  },
  {
    id: 'armor-wall',
    tag: 'armor',
    level: makeGrid([
      '. . . 87 . 87 . . .',
      '. . 92 . 85 . 92 . .',
    ], 20, 9905, 'armor-wall'),
    angles: stepAngles(-45, 45, 3),
  },
  {
    id: 'shield-bastion',
    tag: 'shield',
    level: makeGrid([
      '. . . . 100 . . . .',
      '. . 91 . . . 91 . .',
      '. . . . 91 . . . .',
    ], 26, 9906, 'shield-bastion'),
    angles: stepAngles(-45, 45, 3),
  },
  {
    id: 'sponge-phasing-regen',
    tag: 'gimmick',
    level: makeGrid([
      '. . 78 . 94 . 93 . .',
      '. . . 4 . 4 . . .',
    ], 18, 9907, 'sponge-phasing-regen'),
    angles: stepAngles(-45, 45, 3),
  },
  {
    id: 'backline-key',
    tag: 'pierce',
    level: makeGrid([
      '. . 86 . 85 . 86 . .',
      '. . 5 5 5 5 5 . .',
      '. . 4 4 4 4 4 . .',
    ], 12, 9908, 'backline-key'),
    angles: stepAngles(-45, 45, 3),
  },
  {
    id: 'tight-mirror-slit',
    tag: 'swarm',
    level: makeGrid([
      '. 4 . 4 . 4 . 4 .',
      '31 . 31 . 31 . 31 . 31',
      '. 4 . 4 . 4 . 4 .',
    ], 14, 9909, 'tight-mirror-slit'),
    angles: stepAngles(-60, 60, 4),
  },
  {
    id: 'gate-multiplier',
    tag: 'gate',
    level: makeGrid([
      '. 6 6 6 6 6 6 6 .',
      '. . 51 . 52 . 51 . .',
      '. . . . 55 . . . .',
    ], 8, 9910, 'gate-multiplier'),
    angles: stepAngles(-45, 45, 3),
  },
  {
    id: 'chain-tnt',
    tag: 'explosive',
    level: makeGrid([
      '. 11 13 11 13 11 13 11 .',
      '. 4 4 4 4 4 4 4 .',
      '. . 1 1 1 1 1 . .',
    ], 6, 9911, 'chain-tnt'),
    angles: stepAngles(-45, 45, 3),
  },
  {
    id: 'low-budget-edge',
    tag: 'budget',
    level: makeGrid([
      '. . 4 . 4 . 4 . .',
      '. . 1 . 1 . 1 . .',
    ], 5, 9912, 'low-budget-edge'),
    angles: stepAngles(-45, 45, 3),
  },
];

// Canonical Forge Duel 60HP defenses
function forgeBoard(name, cells) {
  const rows = emptyForgeRows();
  for (const [r, c, gid] of cells) rows[r][c] = String(gid);
  const v = validateForgeBoard(rows);
  if (!v.ok) {
    // Still build so benchmark doesn't crash, but log warning once if needed.
    return forgeRowsToLevel(rows, { id: 9300, name: `forge:${name}`, burst: 40 });
  }
  return forgeRowsToLevel(v.rows, { id: 9300, name: `forge:${name}`, burst: v.burst });
}

const FORGE_TEMPLATES = [
  forgeBoard('boss-turtle', [[0, 4, 91], [0, 3, 6], [0, 5, 6], [1, 2, 4], [1, 3, 4], [1, 4, 4], [1, 5, 4], [1, 6, 4]]),
  forgeBoard('armored-vault', [[0, 3, 86], [0, 5, 86], [1, 4, 85], [1, 2, 6], [1, 6, 6], [2, 3, 4], [2, 4, 4], [2, 5, 4], [2, 1, 1], [2, 7, 1]]),
  forgeBoard('mirror-funnel', [[0, 2, 8], [0, 6, 8], [1, 1, 31], [1, 7, 32], [2, 3, 4], [2, 4, 4], [2, 5, 4], [3, 2, 1], [3, 6, 1]]),
  forgeBoard('dense-wall', [
    [0, 1, 4], [0, 2, 4], [0, 3, 4], [0, 4, 4], [0, 5, 4], [0, 6, 4], [0, 7, 4],
    [1, 1, 3], [1, 2, 4], [1, 3, 3], [1, 4, 4], [1, 5, 3], [1, 6, 4], [1, 7, 3],
  ]),
  forgeBoard('splitter-trap', [[0, 3, 8], [0, 5, 8], [1, 2, 22], [1, 4, 23], [1, 6, 22], [2, 1, 4], [2, 7, 4], [3, 3, 1], [3, 5, 1]]),
  forgeBoard('regen-bunker', [[0, 2, 6], [0, 4, 8], [0, 6, 6], [1, 2, 4], [1, 3, 4], [1, 4, 4], [1, 5, 4], [1, 6, 4]]),
  forgeBoard('elemental-mix', [[0, 2, 61], [0, 4, 64], [0, 6, 61], [1, 1, 6], [1, 3, 6], [1, 5, 6], [1, 7, 6], [2, 2, 1], [2, 4, 1], [2, 6, 1]]),
  forgeBoard('mixed-standard', [[0, 4, 96], [1, 2, 13], [1, 6, 13], [2, 1, 4], [2, 3, 4], [2, 5, 4], [2, 7, 4]]),
];

function stepAngles(from, to, step) {
  const out = [];
  for (let a = from; a <= to; a += step) out.push(a);
  return out;
}

// ---------- Archetype Tagging ----------
function tagLevel(lvl) {
  const tags = [];
  let destructible = 0, hpSum = 0, effHpTotal = 0;
  let hasBoss = false, hasArmorShield = false, hasGimmick = false;
  let hasKey = false, hasLock = false, explosives = 0, utilities = 0;
  for (const row of lvl.rows) {
    for (const tok of row) {
      if (tok === '.' || tok == null) continue;
      const gid = Number(tok);
      const def = BLOCK_MAP[gid];
      if (!def) continue;
      if (def.utility) { utilities++; continue; }
      destructible++;
      hpSum += def.hp;
      effHpTotal += def.hp + (def.fx.shield || 0);
      if (gid >= 91 && gid <= 100) hasBoss = true;
      if ([87, 91, 92, 100].includes(gid)) hasArmorShield = true;
      if ([78, 93, 94].includes(gid)) hasGimmick = true;
      if (gid === 85) hasKey = true;
      if (gid === 86 || gid === 87) hasLock = true;
      if (gid >= 11 && gid <= 20) explosives++;
    }
  }
  const meanHp = destructible ? hpSum / destructible : 0;
  if (meanHp <= 2.5) tags.push('low-hp-swarm');
  if (hasBoss || effHpTotal >= 90) tags.push('heavy-hp-boss');
  if (hasArmorShield) tags.push('armor-shield');
  if (hasGimmick) tags.push('anti-hit-gimmick');
  if (hasKey && hasLock) tags.push('key-locked');
  if (explosives >= 2) tags.push('explosive-chain');
  if (utilities >= 3) tags.push('utility-heavy');
  if (lvl.burst <= 12) tags.push('tight-budget');
  if (lvl.burst >= 50) tags.push('high-budget');
  return tags;
}

const LEVEL_TAGS = new Map(LEVELS.map(l => [l.id, tagLevel(l)]));

// Stratified 30-level Tier 1 sample spanning all 5 chapters & archetypes
function buildTier1Levels() {
  const chosen = new Set();
  for (let i = 1; i <= 150; i += 10) chosen.add(i); // 15 evenly spaced
  const wantedTags = ['armor-shield', 'heavy-hp-boss', 'anti-hit-gimmick', 'key-locked', 'explosive-chain', 'utility-heavy', 'tight-budget', 'high-budget', 'low-hp-swarm'];
  for (const tag of wantedTags) {
    let added = 0;
    for (const l of LEVELS) {
      if (chosen.size >= 30 && added >= 2) break;
      if (!chosen.has(l.id) && LEVEL_TAGS.get(l.id).includes(tag)) {
        chosen.add(l.id);
        added++;
        if (added >= 2) break;
      }
    }
  }
  return LEVELS.filter(l => chosen.has(l.id)).slice(0, 30);
}

// ---------- Simulation Worker ----------
function runTask(task) {
  const { level, loadoutSpec, angles, mode, maxTime = 28 } = task;
  const loadout = loadoutSpec.preset
    ? null
    : mixBallTypes(level.burst, loadoutSpec.types);
  const allocation = loadoutSpec.preset
    ? presetAllocation(loadoutSpec.preset, level.burst)
    : null;

  let wins = 0, nonExtWins = 0, threeStars = 0;
  let scoreSum = 0, winTimeSum = 0, remOnFailSum = 0, fails = 0;
  let capHits = 0, dmgEffSum = 0;
  const winTimes = [];

  for (const a of angles) {
    const sim = simulate(level, a, { seed: 1, maxTime, loadout, allocation });
    const isWin = sim.result === 'win';
    const score = scoreForStage(sim.score, isWin, mode);
    scoreSum += score;
    if (sim.totalSpawned >= MAX_TOTAL_BALLS || sim.balls.length >= MAX_BALLS_ALIVE) capHits++;
    if (isWin) {
      wins++;
      winTimeSum += sim.time;
      winTimes.push(sim.time);
      if (Math.abs(a) < 48) nonExtWins++;
      if (sim.pending > 0) threeStars++;
    } else {
      fails++;
      remOnFailSum += remainingDestructible(sim);
    }
  }
  winTimes.sort((x, y) => x - y);
  const medWinTime = winTimes.length ? winTimes[Math.floor(winTimes.length / 2)] : null;
  return {
    key: task.key,
    loadoutId: loadoutSpec.id,
    boardId: task.boardId,
    tags: task.tags || [],
    mode,
    n: angles.length,
    wins,
    nonExtWins,
    threeStars,
    scoreSum,
    winTimeSum,
    medWinTime,
    remOnFailSum,
    fails,
    capHits,
    clearable: wins > 0 ? 1 : 0,
  };
}

if (!isMainThread) {
  const { tasks } = workerData;
  const results = [];
  for (const t of tasks) results.push(runTask(t));
  parentPort.postMessage(results);
  process.exit(0);
}

// ---------- Main Thread Orchestration ----------
function parseArgs() {
  const args = process.argv.slice(2);
  const opts = { suite: 'tier1', out: null, compare: null, workers: Math.min(os.availableParallelism ? os.availableParallelism() : os.cpus().length, 8) };
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--suite' && args[i + 1]) opts.suite = args[++i];
    else if (args[i] === '--out' && args[i + 1]) opts.out = args[++i];
    else if (args[i] === '--compare' && args[i + 1]) opts.compare = args[++i];
    else if (args[i] === '--workers' && args[i + 1]) opts.workers = Math.max(1, Number(args[++i]) || 1);
  }
  return opts;
}

async function runParallel(tasks, numWorkers) {
  if (!tasks.length) return [];
  const k = Math.min(numWorkers, tasks.length);
  if (k <= 1) return tasks.map(runTask);
  const buckets = Array.from({ length: k }, () => []);
  tasks.forEach((t, i) => buckets[i % k].push(t));
  const chunks = await Promise.all(buckets.map(chunk => new Promise((resolve, reject) => {
    const w = new Worker(__filename, { workerData: { tasks: chunk } });
    let out = null;
    w.on('message', m => { out = m; });
    w.on('error', reject);
    w.on('exit', code => code === 0 ? resolve(out || []) : reject(new Error(`Worker exited ${code}`)));
  })));
  return chunks.flat();
}

function summarizeByLoadout(rows) {
  const map = new Map();
  for (const r of rows) {
    let s = map.get(r.loadoutId);
    if (!s) {
      s = { id: r.loadoutId, n: 0, wins: 0, nonExtWins: 0, threeStars: 0, scoreSum: 0, winTimeSum: 0, fails: 0, remSum: 0, capHits: 0, boards: 0, cleared: 0 };
      map.set(r.loadoutId, s);
    }
    s.n += r.n;
    s.wins += r.wins;
    s.nonExtWins += r.nonExtWins;
    s.threeStars += r.threeStars;
    s.scoreSum += r.scoreSum;
    s.winTimeSum += r.winTimeSum;
    s.fails += r.fails;
    s.remSum += r.remOnFailSum;
    s.capHits += r.capHits;
    s.boards += 1;
    s.cleared += r.clearable;
  }
  const out = {};
  for (const [id, s] of map) {
    out[id] = {
      id,
      winPct: +(s.wins / s.n * 100).toFixed(2),
      nonExtPct: +(s.nonExtWins / s.n * 100).toFixed(2),
      clearPct: +(s.cleared / s.boards * 100).toFixed(1),
      cleared: `${s.cleared}/${s.boards}`,
      avgScore: Math.round(s.scoreSum / s.n),
      avgWinTime: s.wins ? +(s.winTimeSum / s.wins).toFixed(2) : null,
      threeStarPct: s.wins ? +(s.threeStars / s.wins * 100).toFixed(1) : 0,
      avgRemFail: s.fails ? +(s.remSum / s.fails).toFixed(2) : 0,
      capHitPct: +(s.capHits / s.n * 100).toFixed(2),
    };
  }
  return out;
}

function bestInSlotShare(rows) {
  const byBoard = new Map();
  for (const r of rows) {
    if (!byBoard.has(r.boardId)) byBoard.set(r.boardId, []);
    byBoard.get(r.boardId).push(r);
  }
  const share = {};
  let totalBoards = 0;
  for (const [, list] of byBoard) {
    totalBoards++;
    const best = Math.max(...list.map(x => x.wins / x.n));
    const winners = list.filter(x => Math.abs((x.wins / x.n) - best) < 1e-6);
    for (const w of winners) share[w.loadoutId] = (share[w.loadoutId] || 0) + 1 / winners.length;
  }
  for (const id of Object.keys(share)) share[id] = +(share[id] / totalBoards * 100).toFixed(1);
  return share;
}

function printSummary(title, summary, baseSummary = null, bis = null) {
  console.log(`\n=== ${title} ===`);
  const list = Object.values(summary).sort((a, b) => b.winPct - a.winPct);
  const std = summary.standard?.winPct ?? 0;
  for (const s of list) {
    const dStd = (s.winPct - std >= 0 ? '+' : '') + (s.winPct - std).toFixed(1);
    let cmp = '';
    if (baseSummary && baseSummary[s.id]) {
      const d = s.winPct - baseSummary[s.id].winPct;
      cmp = ` Δ=${d >= 0 ? '+' : ''}${d.toFixed(1)}`;
    }
    const bisStr = bis && bis[s.id] ? ` BiS=${bis[s.id].toFixed(1)}%` : '';
    const tStr = s.avgWinTime != null ? `${s.avgWinTime.toFixed(1)}s` : '  -  ';
    console.log(
      `${s.id.padEnd(22)} win=${s.winPct.toFixed(1).padStart(5)}% (${dStd.padStart(5)})${cmp.padEnd(9)} clr=${s.cleared.padStart(6)} score=${String(s.avgScore).padStart(5)} t=${tStr.padStart(5)} cap=${s.capHitPct.toFixed(1)}%${bisStr}`,
    );
  }
}

async function main() {
  const opts = parseArgs();
  const t0 = Date.now();
  const suites = opts.suite === 'all' ? ['micro', 'tier1', 'combos', 'modes', 'invasion'] : [opts.suite];

  const soloLoadouts = BALL_TYPES.map(t => ({ id: t.id, types: [t.id] }));
  const report = { meta: { suite: opts.suite, workers: opts.workers, timestamp: new Date().toISOString() } };
  const base = opts.compare ? JSON.parse(readFileSync(opts.compare, 'utf8')) : null;

  // --- MICRO ---
  if (suites.includes('micro')) {
    const tasks = [];
    for (const arena of MICRO_ARENAS) {
      for (const lo of soloLoadouts) {
        tasks.push({ key: `micro:${arena.id}:${lo.id}`, boardId: arena.id, tags: [arena.tag], level: arena.level, loadoutSpec: lo, angles: arena.angles, mode: 'campaign', maxTime: 25 });
      }
      // Also include frost+standard and frost+heavy in micro probes
      for (const pair of [['frost', 'standard'], ['frost', 'heavy'], ['frost', 'swarm'], ['frost', 'explosive']]) {
        const id = pair.join('+');
        tasks.push({ key: `micro:${arena.id}:${id}`, boardId: arena.id, tags: [arena.tag], level: arena.level, loadoutSpec: { id, types: pair }, angles: arena.angles, mode: 'campaign', maxTime: 25 });
      }
    }
    const rows = await runParallel(tasks, opts.workers);
    report.micro = { summary: summarizeByLoadout(rows), byArena: {} };
    for (const arena of MICRO_ARENAS) {
      const ar = rows.filter(r => r.boardId === arena.id);
      report.micro.byArena[arena.id] = summarizeByLoadout(ar);
    }
    printSummary('MICRO ARENAS (overall)', report.micro.summary, base?.micro?.summary);
    console.log('\n--- Micro Winners by Arena (win%) ---');
    for (const arena of MICRO_ARENAS) {
      const list = Object.values(report.micro.byArena[arena.id]).sort((a, b) => b.winPct - a.winPct);
      const top = list.slice(0, 4).map(x => `${x.id}:${x.winPct.toFixed(1)}%`).join(' | ');
      const std = report.micro.byArena[arena.id].standard?.winPct ?? 0;
      console.log(`  ${arena.id.padEnd(22)} (std ${std.toFixed(1).padStart(5)}%) -> ${top}`);
    }
  }

  // --- TIER 1 (30 stratified campaign levels, step 4°) ---
  if (suites.includes('tier1')) {
    const lvls = buildTier1Levels();
    const angles = stepAngles(-90, 90, 6); // 31 angles
    const tasks = [];
    for (const l of lvls) {
      const tags = LEVEL_TAGS.get(l.id);
      for (const lo of soloLoadouts) {
        tasks.push({ key: `t1:${l.id}:${lo.id}`, boardId: `L${l.id}`, tags, level: l, loadoutSpec: lo, angles, mode: 'campaign', maxTime: 28 });
      }
      tasks.push({ key: `t1:${l.id}:preset:balanced`, boardId: `L${l.id}`, tags, level: l, loadoutSpec: { id: 'preset:balanced', preset: 'balanced' }, angles, mode: 'campaign', maxTime: 28 });
    }
    const rows = await runParallel(tasks, opts.workers);
    const bis = bestInSlotShare(rows.filter(r => !r.loadoutId.startsWith('preset:')));
    report.tier1 = { summary: summarizeByLoadout(rows), bis, byTag: {} };
    printSummary('TIER 1 CAMPAIGN (30 levels x 31 angles)', report.tier1.summary, base?.tier1?.summary, bis);

    const allTags = ['low-hp-swarm', 'heavy-hp-boss', 'armor-shield', 'anti-hit-gimmick', 'key-locked', 'explosive-chain', 'utility-heavy', 'tight-budget', 'high-budget'];
    console.log('\n--- Tier 1 Archetype Breakdown (solo win%) ---');
    for (const tag of allTags) {
      const tr = rows.filter(r => r.tags.includes(tag) && !r.loadoutId.startsWith('preset:'));
      if (!tr.length) continue;
      const sum = summarizeByLoadout(tr);
      report.tier1.byTag[tag] = sum;
      const sorted = Object.values(sum).sort((a, b) => b.winPct - a.winPct);
      const top = sorted.slice(0, 4).map(x => `${x.id}:${x.winPct.toFixed(1)}%`).join(' | ');
      const std = sum.standard?.winPct ?? 0;
      console.log(`  ${tag.padEnd(18)} (std ${std.toFixed(1).padStart(5)}%) -> ${top}`);
    }
  }

  // --- TIER 2 (All 150 campaign levels, step 4° = 46 angles) ---
  if (suites.includes('tier2')) {
    const angles = stepAngles(-90, 90, 4); // 46 angles
    const tasks = [];
    for (const l of LEVELS) {
      const tags = LEVEL_TAGS.get(l.id);
      for (const lo of soloLoadouts) {
        tasks.push({ key: `t2:${l.id}:${lo.id}`, boardId: `L${l.id}`, tags, level: l, loadoutSpec: lo, angles, mode: 'campaign', maxTime: 28 });
      }
    }
    const rows = await runParallel(tasks, opts.workers);
    const bis = bestInSlotShare(rows);
    report.tier2 = { summary: summarizeByLoadout(rows), bis };
    printSummary('TIER 2 FULL CAMPAIGN (150 levels x 46 angles)', report.tier2.summary, base?.tier2?.summary, bis);
  }

  // --- COMBOS (All 28 unordered pairs + top ordered swaps on 50% Gauntlet & 100% Campaign) ---
  if (suites.includes('combos')) {
    const lvls = buildTier1Levels().slice(0, 15);
    const angles = stepAngles(-60, 60, 10); // 13 angles
    const ids = BALL_TYPES.map(t => t.id);
    const pairSpecs = [];
    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) {
        pairSpecs.push({ id: `${ids[i]}+${ids[j]}`, types: [ids[i], ids[j]] });
      }
    }
    const allSpecs = [...soloLoadouts, ...pairSpecs];
    const tasks = [];
    for (const l of lvls) {
      const gl = gauntletLevelFor(l, 50);
      for (const spec of allSpecs) {
        tasks.push({ key: `c50:${l.id}:${spec.id}`, boardId: `G${l.id}`, level: gl, loadoutSpec: spec, angles, mode: 'gauntlet', maxTime: 25 });
      }
    }
    const rows = await runParallel(tasks, opts.workers);
    const sum = summarizeByLoadout(rows);
    const soloMap = {};
    for (const s of soloLoadouts) soloMap[s.id] = sum[s.id].winPct;
    const synergy = [];
    for (const p of pairSpecs) {
      const [a, b] = p.types;
      const maxConst = Math.max(soloMap[a], soloMap[b]);
      const syn = +(sum[p.id].winPct - maxConst).toFixed(2);
      synergy.push({ id: p.id, winPct: sum[p.id].winPct, maxConst, synergy: syn });
    }
    synergy.sort((x, y) => y.synergy - x.synergy);
    report.combos = { summary: sum, synergy };
    console.log('\n=== COMBOS: 50% GAUNTLET (15 levels x 13 angles) — TOP 10 PAIRS BY WIN% ===');
    for (const p of pairSpecs.map(x => sum[x.id]).sort((a, b) => b.winPct - a.winPct).slice(0, 10)) {
      const syn = synergy.find(s => s.id === p.id);
      console.log(`  ${p.id.padEnd(22)} win=${p.winPct.toFixed(1).padStart(5)}%  syn=${syn.synergy >= 0 ? '+' : ''}${syn.synergy.toFixed(1)}pp (vs max solo ${syn.maxConst.toFixed(1)}%)`);
    }
    console.log('\n=== COMBOS: TOP 8 POSITIVE SYNERGIES ===');
    for (const s of synergy.slice(0, 8)) {
      console.log(`  ${s.id.padEnd(22)} win=${s.winPct.toFixed(1).padStart(5)}%  syn=${s.synergy >= 0 ? '+' : ''}${s.synergy.toFixed(1)}pp`);
    }
  }

  // --- MODES ---
  if (suites.includes('modes')) {
    const tLvls = buildTier1Levels().slice(0, 15);
    const angles = stepAngles(-70, 70, 10); // 15 angles
    const tasks = [];

    // Gauntlet 50%
    for (const l of tLvls) {
      const gl = gauntletLevelFor(l, 50);
      for (const lo of soloLoadouts) {
        tasks.push({ key: `g50:${l.id}:${lo.id}`, boardId: `G50_${l.id}`, level: gl, loadoutSpec: lo, angles, mode: 'gauntlet50', maxTime: 26 });
      }
    }
    // Gauntlet 75%
    for (const l of tLvls) {
      const gl = gauntletLevelFor(l, 75);
      for (const lo of soloLoadouts) {
        tasks.push({ key: `g75:${l.id}:${lo.id}`, boardId: `G75_${l.id}`, level: gl, loadoutSpec: lo, angles, mode: 'gauntlet75', maxTime: 26 });
      }
    }
    // Target Hunt (15 target levels)
    const targetPool = targetLevelIds().filter((_, i) => i % Math.max(1, Math.floor(targetLevelIds().length / 15)) === 0).slice(0, 15);
    for (const id of targetPool) {
      const baseL = LEVELS.find(l => l.id === id);
      if (!baseL) continue;
      const tl = targetLevelFor(baseL);
      for (const lo of soloLoadouts) {
        tasks.push({ key: `th:${id}:${lo.id}`, boardId: `TH_${id}`, level: tl, loadoutSpec: lo, angles, mode: 'target-hunt', maxTime: 26 });
      }
    }
    // Score Rush (15 levels)
    for (const l of tLvls) {
      for (const lo of soloLoadouts) {
        tasks.push({ key: `sr:${l.id}:${lo.id}`, boardId: `SR_${l.id}`, level: l, loadoutSpec: lo, angles, mode: 'score-rush', maxTime: 26 });
      }
    }
    // Endless (20 seeds)
    for (let seed = 1; seed <= 20; seed++) {
      const el = generateEndless(seed * 37);
      for (const lo of soloLoadouts) {
        tasks.push({ key: `end:${seed}:${lo.id}`, boardId: `END_${seed}`, level: el, loadoutSpec: lo, angles, mode: 'endless', maxTime: 26 });
      }
    }
    // Forge Duel (8 templates)
    for (const fl of FORGE_TEMPLATES) {
      for (const lo of soloLoadouts) {
        tasks.push({ key: `fg:${fl.name}:${lo.id}`, boardId: fl.name, level: fl, loadoutSpec: lo, angles, mode: 'forge-duel', maxTime: 26 });
      }
    }

    const rows = await runParallel(tasks, opts.workers);
    report.modes = {};
    for (const m of ['gauntlet50', 'gauntlet75', 'target-hunt', 'score-rush', 'endless', 'forge-duel']) {
      const mr = rows.filter(r => r.mode === m);
      report.modes[m] = summarizeByLoadout(mr);
      printSummary(`MODE: ${m.toUpperCase()}`, report.modes[m], base?.modes?.[m]);
    }
  }

  // --- INVASION (15 stratified levels: 3 per chapter x 25 angles) ---
  if (suites.includes('invasion')) {
    const sampleIds = [201, 205, 210, 211, 215, 220, 221, 225, 230, 231, 235, 240, 241, 245, 250];
    const invLvls = sampleIds.map(id => INVASION_LEVELS.find(l => l.id === id)).filter(Boolean);
    const angles = stepAngles(-48, 48, 4); // 25 angles
    const tasks = [];
    for (const l of invLvls) {
      for (const lo of soloLoadouts) {
        tasks.push({ key: `inv:${l.id}:${lo.id}`, boardId: `INV_${l.id}`, tags: [`ch${l.chapter}`], level: l, loadoutSpec: lo, angles, mode: 'invasion', maxTime: 30 });
      }
      tasks.push({ key: `inv:${l.id}:preset:balanced`, boardId: `INV_${l.id}`, tags: [`ch${l.chapter}`], level: l, loadoutSpec: { id: 'preset:balanced', preset: 'balanced' }, angles, mode: 'invasion', maxTime: 30 });
    }
    const rows = await runParallel(tasks, opts.workers);
    const bis = bestInSlotShare(rows.filter(r => !r.loadoutId.startsWith('preset:')));
    report.invasion = { summary: summarizeByLoadout(rows), bis, byChapter: {} };
    printSummary('INVASION (15 stratified levels x 25 angles)', report.invasion.summary, base?.invasion?.summary, bis);
    console.log('\n--- Invasion Chapter Breakdown (solo win%) ---');
    for (let ch = 1; ch <= 5; ch++) {
      const cr = rows.filter(r => r.tags.includes(`ch${ch}`) && !r.loadoutId.startsWith('preset:'));
      if (!cr.length) continue;
      const sum = summarizeByLoadout(cr);
      report.invasion.byChapter[`ch${ch}`] = sum;
      const line = BALL_TYPES.map(t => `${t.id.slice(0, 3)}:${(sum[t.id]?.winPct ?? 0).toFixed(0)}%`).join(' ');
      console.log(`  Ch${ch}: ${line}`);
    }
  }

  const elapsed = ((Date.now() - t0) / 1000).toFixed(1);
  console.log(`\nCompleted in ${elapsed}s using ${opts.workers} workers.`);
  if (opts.out) {
    mkdirSync(dirname(opts.out), { recursive: true });
    writeFileSync(opts.out, JSON.stringify(report, null, 2));
    console.log(`Saved report to ${opts.out}`);
  }
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
