// Level generator: builds solver-verified campaign levels 36..100.
// Usage: node tools/generate_levels.mjs <fromId> <toId>
// For each id: seeded motif templates -> burst search (quick step-5 sweep)
// -> step-2 verification sweep. Only levels whose winning-angle fraction
// lands in the target band (or the best fallback found) are written into
// src/levels.js (LEVELS array + SOL map). resolve.mjs re-verifies all later.
import { readFileSync, writeFileSync } from 'node:fs';
import { LEVELS } from '../src/levels.js';
import { BLOCK_MAP } from '../src/blocks.js';
import { simulate, remainingDestructible, mulberry32, MAX_AIM_DEG } from '../src/engine.js';

const from = Number(process.argv[2] || 36), to = Number(process.argv[3] || 100);
const tierOf = id => (id <= 50 ? 0 : id <= 65 ? 1 : id <= 80 ? 2 : 3);
const lowBand = id => (id <= 50 ? 0.18 : id <= 65 ? 0.16 : id <= 80 ? 0.14 : id <= 90 ? 0.12 : 0.11);
const TOUGH = [[4, 4, 6, 3], [6, 6, 7, 4], [7, 7, 8, 6], [8, 8, 9, 7]];
const pick = (rnd, arr) => arr[Math.floor(rnd() * arr.length)];

function maskRow(rnd, choices, density, minFilled = 4) {
  const row = Array.from({ length: 9 }, () => (rnd() < density ? String(pick(rnd, choices)) : '.'));
  let filled = row.filter(t => t !== '.').length;
  for (let c = 4; filled < minFilled && c >= 0; c--) if (row[c] === '.') { row[c] = String(pick(rnd, choices)); filled++; }
  return row;
}
const blankRow = () => Array(9).fill('.');
function set(row, col, tok) { row[col] = String(tok); return row; }

const TEMPLATES = [
  { key: 'wall', factor: 0.55, names: ['The Wall', 'Siege Line', 'Rampart', 'Bulwark Shelf', 'Iron Curtain', 'High Wall'],
    sub: 'Splitters feed the fight', hint: 'Destroy splitters in the middle row to multiply your balls against the wall above.',
    build(rnd, t) {
      const rows = [maskRow(rnd, TOUGH[t], 0.75), maskRow(rnd, [22, 23, 25], 0.6), maskRow(rnd, [1, 1, 4], 0.85)];
      if (t >= 1) rows.push(maskRow(rnd, [11, 13, 1], 0.45, 2));
      return rows;
    } },
  { key: 'explosive', factor: 0.38, names: ['Demolition Shelf', 'Chain Reaction', 'Powder Line', 'Boom Garden', 'Shelf Life'],
    sub: 'One spark should do it', hint: 'Ignite the explosive row once and let the chain reaction clear the shelf.',
    build(rnd, t) {
      const r1 = maskRow(rnd, [11, 12, 13, 13, 1, 4], 0.55, 3);
      set(r1, 2, 13); set(r1, 6, 13);
      const rows = [maskRow(rnd, [...TOUGH[t], 1], 0.8), r1, maskRow(rnd, [4, 1, 3], 0.75)];
      if (t >= 2) rows.push(maskRow(rnd, [1, 82], 0.6, 3));
      return rows;
    } },
  { key: 'staircase', factor: 0.95, names: ['Staircase II', 'Diagonal Ascent', 'Ricochet Steps', 'The Long Diagonal'],
    sub: 'Angles are everything', hint: 'Diagonal shots can ricochet along the steps. Start steep, let walls help.',
    build(rnd, t) {
      const dir = rnd() < 0.5 ? 1 : -1;
      const rows = [];
      for (let r = 0; r < 5; r++) {
        const row = blankRow();
        const c = dir > 0 ? 7 - r : 1 + r;
        set(row, clampCol(c), pick(rnd, TOUGH[t]));
        if (rnd() < 0.5) set(row, clampCol(c + (dir > 0 ? -1 : 1)), 1);
        rows.push(row);
      }
      rows.push(maskRow(rnd, [1, 1, 4], 0.9, 6));
      return rows;
    } },
  { key: 'vault', factor: 0.7, names: ['Deep Vault', 'The Treasury', 'Locked Away', 'Vault Door'],
    sub: 'Keys open locks', hint: 'Kill the Key Block first. Locked blocks are invulnerable until the key falls.',
    build(rnd, t) {
      const r0 = maskRow(rnd, [86], 0.65, 4);
      const r1 = blankRow(); set(r1, 1 + Math.floor(rnd() * 7), 85);
      if (rnd() < 0.6) set(r1, 1 + Math.floor(rnd() * 7), 22);
      const r2 = blankRow();
      if (rnd() < 0.8) set(r2, 1, 87);
      if (rnd() < 0.8) set(r2, 7, 87);
      maskRow(rnd, [1], 0.5, 2).forEach((v, c) => { if (r2[c] === '.') r2[c] = v; });
      return [r0, r1, r2, maskRow(rnd, [4, 4, 1], 0.6, 3)];
    } },
  { key: 'portal', factor: 0.55, names: ['Portal Chamber', 'Through the Gap', 'Twin Doors', 'The Slipway'],
    sub: 'In one hole, out the other', hint: 'Balls entering a portal exit its twin. Angle into the upper portal to reach the far side.',
    build(rnd, t) {
      const r0 = maskRow(rnd, TOUGH[t], 0.7); set(r0, 4, 41);
      const r2 = maskRow(rnd, [3, 4], 0.9, 7); set(r2, 4, 41);
      return [r0, maskRow(rnd, [22, 1, 4], 0.5, 3), r2, maskRow(rnd, [1], 0.5, 2)];
    } },
  { key: 'gate', factor: 0.32, names: ['Gate Barrage', 'Twin Stream', 'Clone Corridor', 'The Multiplier'],
    sub: 'Through the gate, twice as many', hint: 'Aim through the gates so cloning twins fly up into the dense rows above.',
    build(rnd, t) {
      const gates = blankRow();
      const gateCols = [2, 4, 6].filter(() => rnd() < 0.75);
      if (!gateCols.length) gateCols.push(4);
      for (const c of gateCols) set(gates, c, pick(rnd, [51, 51, 55, 58]));
      return [maskRow(rnd, [...TOUGH[t], 1], 0.85), maskRow(rnd, [4, 6], 0.75), gates, maskRow(rnd, [22, 24, 1], 0.5, 3)];
    } },
  { key: 'ramp', factor: null, est: t => 26 + t * 7, names: ['Ramp Gallery II', 'True Reflection', 'Angle Economy', 'The Wedges'],
    sub: 'Balls obey planes', hint: 'Ramp planes reflect at the true incidence angle. Bounce shots off them into the top row.',
    build(rnd, t) {
      const r2 = blankRow();
      const cols = [1, 2, 3, 4, 5, 6].filter(() => rnd() < 0.7);
      if (cols.length < 4) [1, 3, 4, 6].forEach(c => { if (!cols.includes(c)) cols.push(c); });
      for (const c of cols) set(r2, c, pick(rnd, [31, 32, 33, 34, 35, 36, 38]));
      return [maskRow(rnd, [1, 1, 4], 0.85), maskRow(rnd, [22, 23], 0.5, 2), r2];
    } },
  { key: 'elemental', factor: 0.6, names: ['Elemental Field', 'Burning Garden', 'Toxic Shelf', 'Storm Season'],
    sub: 'Fields and reactions', hint: 'Elemental blocks keep working after your last ball drains. Ignite, poison, then let damage over time finish.',
    build(rnd, t) {
      const rows = [maskRow(rnd, [61, 62, 63, 64, 65], 0.6, 3), maskRow(rnd, t >= 2 ? [7, 8] : [6, 7], 0.8), maskRow(rnd, [1, 4], 0.8)];
      if (t >= 2) rows.push(maskRow(rnd, [70, 79, 3], 0.4, 2));
      return rows;
    } },
  { key: 'boss', factor: 0.42, names: ['Boss Room', 'Core Chamber', 'The Guardian', 'Aegis Prime'],
    sub: 'Shields first, core second', hint: 'Strip shields and feed splitters into the boss. Finish it before it regenerates or phases.',
    build(rnd, t) {
      const boss = t === 0 ? 91 : t === 1 ? pick(rnd, [91, 92]) : t === 2 ? pick(rnd, [91, 92, 93, 94]) : pick(rnd, [94, 96, 91, 93]);
      const r0 = blankRow();
      set(r0, 1, pick(rnd, TOUGH[t])); set(r0, 2, pick(rnd, TOUGH[t])); set(r0, 4, boss);
      set(r0, 6, pick(rnd, TOUGH[t])); set(r0, 7, pick(rnd, TOUGH[t]));
      if (rnd() < 0.5) set(r0, 0, 1);
      if (rnd() < 0.5) set(r0, 8, 1);
      return [r0, maskRow(rnd, [22, 23, 26], 0.55, 3), maskRow(rnd, [91, 92, 4, 8], 0.45, 2), maskRow(rnd, [1, 4], 0.8)];
    } },
  { key: 'rocket', factor: 0.6, names: ['Rocket Rows', 'Crossfire Line', 'Row Zero', 'Mortar Pit'],
    sub: 'Sideways thinking', hint: 'Rocket and Mortar blocks blast whole rows and columns. Hit them and let geometry clear the shelf.',
    build(rnd, t) {
      const r0 = maskRow(rnd, [4, 6], 0.85); set(r0, pick(rnd, [1, 2, 6, 7]), 16);
      const r2 = maskRow(rnd, [4, 1], 0.7); set(r2, pick(rnd, [1, 3, 5, 7]), 17);
      return [r0, maskRow(rnd, [...TOUGH[t], 1], 0.6, 4), r2, maskRow(rnd, [1], 0.8, 5)];
    } },
  { key: 'diamond', factor: 0.55, names: ['Diamond District', 'Hard Line', 'Obsidian Row', 'Gem Field'],
    sub: 'Twelve-hit diamonds', hint: 'Splitter help required. Do not waste balls on clutter — birth balls under the gems.',
    build(rnd, t) {
      const gems = t >= 2 ? [8, 8, 9] : [8, 8, 8];
      const r2 = maskRow(rnd, [1, 1, 89], 0.8, 5);
      return [maskRow(rnd, gems, 0.55, 3), maskRow(rnd, [25, 23, 26], 0.6, 3), r2];
    } },
  { key: 'chaos', factor: 0.45, names: ['Chaos Theory II', 'Unpredictable', 'Entropy', 'Wild Shelf'],
    sub: 'Random is a strategy', hint: 'Chaos blocks do anything. Cover the field and let explosions and splits chain.',
    build(rnd, t) {
      return [maskRow(rnd, [97, 98, 80], 0.5, 2), maskRow(rnd, [11, 12, 13, 14], 0.5, 2), maskRow(rnd, [1, 4, 81, 82], 0.8)];
    } },
];
function clampCol(c) { return Math.max(0, Math.min(8, c)); }

function hpTotal(rows) {
  let s = 0;
  for (const row of rows) for (const tok of row) {
    if (tok === '.') continue;
    const d = BLOCK_MAP[+tok];
    if (d && !d.utility) s += d.hp + (d.fx.shield || 0);
  }
  return s;
}
function sweep(rows, burst, stepDeg, id) {
  const lvl = { id, name: 'cand', burst, solutionAngle: 0, rows };
  const wins = [];
  for (let a = -MAX_AIM_DEG; a <= MAX_AIM_DEG; a += stepDeg) {
    const sim = simulate(lvl, a, { maxTime: 24 });
    if (sim.result === 'win') wins.push(Math.round(a));
  }
  return wins;
}
function longestMid(wins, stepDeg) {
  let best = [wins[0]], cur = [wins[0]];
  for (let i = 1; i < wins.length; i++) {
    if (wins[i] - wins[i - 1] === stepDeg) cur.push(wins[i]); else cur = [wins[i]];
    if (cur.length > best.length) best = [...cur];
  }
  return best[Math.floor(best.length / 2)];
}

const usedNames = new Set(LEVELS.map(l => l.name));
const existingIds = new Set(LEVELS.map(l => l.id));
const accepted = [];

for (let id = from; id <= to; id++) {
  if (existingIds.has(id)) { console.log(`L${id} exists, skip`); continue; }
  const t = tierOf(id), low = lowBand(id), high = Math.min(0.6, low + 0.38);
  let bestFallback = null;
  let chosen = null;
  for (let attempt = 0; attempt < 8 && !chosen; attempt++) {
    const seed = id * 100003 + attempt * 7919 + 13;
    const rnd = mulberry32(seed);
    const tpl = TEMPLATES[(id * 3 + attempt * 5 + Math.floor(rnd() * 3)) % TEMPLATES.length];
    const rows = tpl.build(rnd, t);
    const hp = hpTotal(rows);
    let burst = tpl.factor ? Math.round(hp * tpl.factor) : tpl.est(t);
    burst = Math.max(4, Math.min(80, burst));
    // adaptive burst search on quick sweep
    let cand = null;
    for (let trial = 0; trial < 6; trial++) {
      const wins = sweep(rows, burst, 5, id);
      const frac = wins.length / 25;
      cand = { rows, burst, frac, tpl };
      if (frac >= low && frac <= high) break;
      if (frac < low) burst = Math.min(80, Math.round(burst * 1.35) + 2);
      else burst = Math.max(4, Math.round(burst * 0.7));
    }
    if (!cand) continue;
    // step-2 verify with burst adjustment (max 3 rounds)
    for (let adj = 0; adj < 3; adj++) {
      const wins2 = sweep(cand.rows, cand.burst, 2, id);
      const frac2 = wins2.length / 61;
      const rec = { rows: cand.rows, burst: cand.burst, tpl: tpl, frac: frac2, angle: wins2.length ? longestMid(wins2, 2) : 0, seed };
      if (wins2.length && (!bestFallback || (frac2 >= low * 0.9 && bestFallback.frac < low * 0.9) || Math.abs(frac2 - low) < Math.abs(bestFallback.frac - low))) bestFallback = rec;
      if (frac2 >= low * 0.9 && frac2 <= 0.62) { chosen = rec; break; }
      if (!wins2.length || frac2 < low * 0.9) cand.burst = Math.min(80, Math.round(cand.burst * 1.25) + 2);
      else cand.burst = Math.max(4, Math.round(cand.burst * 0.75));
    }
  }
  if (!chosen) chosen = bestFallback;
  if (!chosen) {
    // Emergency fallback: proven layout of an early level (verified solvable).
    const base = LEVELS[(id * 11) % 35];
    chosen = { rows: base.rows.map(r => [...r]), burst: base.burst, tpl: TEMPLATES[0], frac: 1, angle: base.solutionAngle, seed: 0 };
    console.log(`L${id} FALLBACK clone of L${base.id}`);
  }
  let name = pick(mulberry32(chosen.seed + id), chosen.tpl.names);
  if (usedNames.has(name)) {
    for (const suf of [' II', ' Redux', ' Encore', ' Ascendant', ' MK-II']) { if (!usedNames.has(name + suf)) { name += suf; break; } }
  }
  if (usedNames.has(name)) name = `${name} ${id}`;
  usedNames.add(name);
  accepted.push({ id, name, sub: chosen.tpl.sub, hint: chosen.tpl.hint, burst: chosen.burst, rows: chosen.rows, angle: chosen.angle, frac: chosen.frac, tplKey: chosen.tpl.key });
  console.log(`L${id} ${name} [${chosen.tpl.key}] burst=${chosen.burst} win%=${Math.round(chosen.frac * 100)} angle=${chosen.angle}`);
}

if (!accepted.length) { console.log('nothing generated'); process.exit(0); }
const path = new URL('../src/levels.js', import.meta.url);
let src = readFileSync(path, 'utf8');
const entries = accepted.map(l =>
  `  L(${l.id}, '${l.name}', '${l.sub}', '${l.hint}', ${l.burst}, [\n` +
  l.rows.map(r => `    '${r.join(' ')}',`).join('\n') + `\n  ]),`
).join('\n');
const levelsIdx = src.indexOf('export const LEVELS');
const closeIdx = src.indexOf('\n];', levelsIdx);
if (!(closeIdx > 0)) throw new Error('LEVELS closing bracket not found');
src = src.slice(0, closeIdx + 1) + entries + '\n' + src.slice(closeIdx + 1);
// SOL merge
const solMap = {};
const m0 = src.match(/const SOL = \{([^}]*)\};/);
if (m0) for (const part of m0[1].split(',')) { const mm = part.match(/(\d+)\s*:\s*(-?\d+)/); if (mm) solMap[mm[1]] = Number(mm[2]); }
for (const l of accepted) solMap[l.id] = l.angle;
const line = `const SOL = { ${Object.keys(solMap).sort((x, y) => x - y).map(k => `${k}: ${solMap[k]}`).join(', ')} };`;
src = src.replace(/const SOL = \{[^}]*\};/, line);
writeFileSync(path, src);
console.log(`WROTE ${accepted.length} levels (${from}..${to}) into src/levels.js`);
