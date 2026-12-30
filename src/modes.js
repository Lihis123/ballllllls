// BALLLLLLLS! — shared game-mode rules (pure data/logic, no DOM).
// Used identically by the browser client, the Cloudflare Worker room logic,
// and node tests. Mode ids mirror GAME_MODES in src/net/protocol.js.
import { BLOCK_MAP } from './blocks.js';
import { LEVELS } from './levels.js';
import { INVASION_LEVELS, invasionLevelById, isInvasionLevelId } from './invasionLevels.js';
import { buildRaceLevelIds, buildTargetLevelIds, pickSeededIds } from './net/protocol.js';

export { INVASION_LEVELS, invasionLevelById, isInvasionLevelId };

export const SCORE_RUSH_CLEAR_BONUS = 1000;
export const GAUNTLET_LIVES = 3;
export const GAUNTLET_DEFAULT_BUDGET_PCT = 75;

export const TARGET_GIDS = [8, 84, 88, 91, 96, 99, 100]; // Diamond, Chest, Crown, Aegis, Mini-Core, Idol, THE CORE
// One target per board: the most valuable prize/core block present wins.
const TARGET_PRIORITY = [100, 99, 96, 88, 84, 91, 8];

export function targetGidsInLevel(level) {
  const found = new Set();
  for (const row of level?.rows || []) {
    for (const tok of row) {
      const gid = Number(tok);
      if (tok !== '.' && TARGET_GIDS.includes(gid)) found.add(gid);
    }
  }
  return [...found];
}

export function targetLevelIds() {
  return LEVELS.filter((l) => targetGidsInLevel(l).length > 0).map((l) => l.id);
}

// Clone of a campaign level where only the target blocks must die (engine
// reads `targetGids`). The solver-verified full-clear angle still wins.
export function targetLevelFor(level) {
  if (!level) return level;
  const present = targetGidsInLevel(level);
  const picked = TARGET_PRIORITY.find((g) => present.includes(g));
  const gids = picked ? [picked] : present;
  const names = gids.map((g) => BLOCK_MAP[g]?.name || `#${g}`).join(' + ');
  return {
    ...level,
    name: `Target: ${level.name}`,
    sub: `Destroy the ${names} — everything else is optional`,
    targetGids: gids,
  };
}

export function scaledBurst(burst, budgetPct) {
  const pct = Math.min(100, Math.max(1, Number(budgetPct) || 100));
  return Math.max(1, Math.round((Number(burst) || 0) * pct / 100));
}

export function gauntletLevelFor(level, budgetPct = GAUNTLET_DEFAULT_BUDGET_PCT) {
  if (!level) return level;
  return {
    ...level,
    burst: scaledBurst(level.burst, budgetPct),
    sub: `Gauntlet · ${scaledBurst(level.burst, budgetPct)}pt burst (was ${level.burst})`,
  };
}

// UTC YYYYMMDD as a seed integer — the same Endless Duel board for everyone
// who starts a solo daily run on the same day.
export function dailySeed(date = new Date()) {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return Number(`${y}${m}${d}`) || 1;
}

export const endlessSeedFor = (baseSeed, depthIndex = 0) =>
  (((Number(baseSeed) >>> 0) || 1) + Math.max(0, Math.floor(depthIndex) || 0)) >>> 0 || 1;

// Stage lists for solo runs (multiplayer stages are built by the room logic).
export function buildSoloStages(gameMode, { levelCount = 5, seed = 1, startLevel = 1 } = {}) {
  switch (gameMode) {
    case 'score-rush':
      return buildRaceLevelIds({ levelCount, courseMode: 'random', seed });
    case 'gauntlet':
      return buildRaceLevelIds({ levelCount, courseMode: 'campaign', startLevel, seed });
    case 'target-hunt':
      return buildTargetLevelIds({ levelCount, seed, targetLevelIds: targetLevelIds() });
    case 'invasion':
      return INVASION_LEVELS.map((l) => l.id);
    default:
      return [];
  }
}

export { pickSeededIds };

export const scoreForStage = (simScore, cleared, gameMode) =>
  Math.max(0, Math.floor(Number(simScore) || 0)) + (gameMode === 'score-rush' && cleared ? SCORE_RUSH_CLEAR_BONUS : 0);

// ---------------- Forge Duel ----------------
export const FORGE_COLS = 9;
export const FORGE_ROWS = 6;
export const FORGE_HP_BUDGET = 60;
export const FORGE_MIN_HP = 12;
export const FORGE_MIN_BLOCKS = 3;
export const FORGE_MAX_ATTEMPTS = 3;
export const FORGE_CLEAR_BONUS_PER_UNUSED = 250;
export const FORGE_DEFENSE_POINTS = 500;
// Curated editor palette: every family represented, incl. utilities.
export const FORGE_PALETTE = [1, 4, 6, 8, 11, 13, 16, 22, 23, 31, 41, 51, 61, 64, 71, 81, 84, 88, 91, 96];

export const FORGE_OBJECTIVES = [
  { name: 'Boom Ready', desc: 'Place at least one Explosive-family block.', family: 'Explosive' },
  { name: 'Birth Blind', desc: 'Place at least one Splitter-family block.', family: 'Splitter' },
  { name: 'Trickery', desc: 'Place at least one indestructible utility (mirror, portal or gate).', utility: true },
  { name: 'Boss Tax', desc: 'Place at least one Boss-family block.', family: 'Boss' },
  { name: 'Hot Seat', desc: 'Place at least one Elemental-family block.', family: 'Elemental' },
  { name: 'Special Delivery', desc: 'Place at least one Special-family block.', family: 'Special' },
];

const effectiveHp = (def) => (def.utility ? 0 : def.hp + (def.fx.shield || 0));

export function emptyForgeRows() {
  return Array.from({ length: FORGE_ROWS }, () => Array(FORGE_COLS).fill('.'));
}

function normalizeForgeRows(rows) {
  if (!Array.isArray(rows) || rows.length === 0 || rows.length > FORGE_ROWS) return null;
  const out = [];
  for (const row of rows) {
    if (!Array.isArray(row) || row.length !== FORGE_COLS) return null;
    const r = [];
    for (const tok of row) {
      if (tok === '.' || tok === 0 || tok == null) { r.push('.'); continue; }
      const gid = Number(tok);
      if (!Number.isInteger(gid) || !BLOCK_MAP[gid]) return null;
      r.push(String(gid));
    }
    out.push(r);
  }
  while (out.length < FORGE_ROWS) out.push(Array(FORGE_COLS).fill('.'));
  return out;
}

export function forgeBoardStats(rows) {
  const norm = normalizeForgeRows(rows) || rows || [];
  let hpTotal = 0, blockCount = 0, destructibleCount = 0, utilityCount = 0;
  const families = new Set();
  for (const row of norm) {
    for (const tok of row || []) {
      if (tok === '.' || tok == null) continue;
      const def = BLOCK_MAP[Number(tok)];
      if (!def) continue;
      blockCount++;
      families.add(def.family);
      if (def.utility) utilityCount++;
      else { destructibleCount++; hpTotal += effectiveHp(def); }
    }
  }
  return { hpTotal, blockCount, destructibleCount, utilityCount, families };
}

export function forgeObjectiveMet(rows, objectiveIndex = 0) {
  const obj = FORGE_OBJECTIVES[objectiveIndex % FORGE_OBJECTIVES.length];
  if (!obj) return true;
  const stats = forgeBoardStats(rows);
  return obj.utility ? stats.utilityCount > 0 : stats.families.has(obj.family);
}

//burst mirrors generateEndless: generous relative to total HP so boards
// built inside the HP budget stay beatable.
export const forgeBurstForHp = (hpTotal) => Math.max(10, Math.ceil((Number(hpTotal) || 0) * 0.55) + 8);

export function validateForgeBoard(rows, { objectiveIndex = null } = {}) {
  const errors = [];
  const norm = normalizeForgeRows(rows);
  if (!norm) {
    return { ok: false, errors: ['Board must be a 9×6 grid of empty cells or block ids 1–100.'], rows: null, hpTotal: 0, blockCount: 0, destructibleCount: 0, utilityCount: 0, burst: 0 };
  }
  const stats = forgeBoardStats(norm);
  if (stats.destructibleCount < FORGE_MIN_BLOCKS) errors.push(`Place at least ${FORGE_MIN_BLOCKS} destructible blocks.`);
  if (stats.hpTotal < FORGE_MIN_HP) errors.push(`Board needs at least ${FORGE_MIN_HP} HP (now ${stats.hpTotal}).`);
  if (stats.hpTotal > FORGE_HP_BUDGET) errors.push(`HP budget exceeded: ${stats.hpTotal}/${FORGE_HP_BUDGET}.`);
  let hasLocked = false, hasKey = false;
  for (const row of norm) {
    for (const tok of row) {
      if (tok === '.') continue;
      const def = BLOCK_MAP[Number(tok)];
      if (def?.fx?.locked) hasLocked = true;
      if (def?.fx?.key) hasKey = true;
    }
  }
  if (hasLocked && !hasKey) errors.push('Locked blocks require at least one Key Block.');
  if (objectiveIndex != null && !forgeObjectiveMet(norm, objectiveIndex)) {
    errors.push(`Objective unmet: ${FORGE_OBJECTIVES[objectiveIndex % FORGE_OBJECTIVES.length].desc}`);
  }
  return {
    ok: errors.length === 0,
    errors,
    rows: norm,
    hpTotal: stats.hpTotal,
    blockCount: stats.blockCount,
    destructibleCount: stats.destructibleCount,
    utilityCount: stats.utilityCount,
    burst: forgeBurstForHp(stats.hpTotal),
  };
}

export function forgeRowsToLevel(rows, { id = 9200, name = 'Forge Board', sub = 'Player-built board', burst = null, shape = 'gable-pinch' } = {}) {
  const norm = normalizeForgeRows(rows) || emptyForgeRows();
  const stats = forgeBoardStats(norm);
  return {
    id,
    name,
    sub,
    hint: 'Built by a rival. One burst — make it count.',
    burst: burst != null ? Math.max(1, Math.floor(burst) || 1) : forgeBurstForHp(stats.hpTotal),
    solutionAngle: 0,
    shape: shape || 'gable-pinch',
    rows: norm,
  };
}

export const forgeClearBonus = (attemptsOnStage) =>
  FORGE_CLEAR_BONUS_PER_UNUSED * Math.max(0, FORGE_MAX_ATTEMPTS - Math.max(1, Math.floor(attemptsOnStage) || 1));

// Decide how retry / restart should behave across modes, especially during an
// active or unresolved burst (before showResult() has run).
export function resolveMidBurstRetry({
  gameMode,
  phase = 'aim',
  simResult = null,
  resultShown = false,
  lives = GAUNTLET_LIVES,
  stageAttempts = 0,
  provingForge = false,
  eliminated = false,
} = {}) {
  if (eliminated) return 'blocked';
  if (gameMode === 'gauntlet' && lives <= 0) return 'blocked';
  if (resultShown) {
    if (gameMode === 'campaign') return 'reset';
    if (gameMode === 'invasion') return 'reset';
    if (simResult === 'win') return 'blocked';
    if (gameMode === 'endless' || gameMode === 'endless-duel' || gameMode === 'score-rush') return 'blocked';
    if (gameMode === 'forge-duel' && !provingForge && stageAttempts >= FORGE_MAX_ATTEMPTS) return 'blocked';
    return 'reset';
  }
  if (phase === 'aim') return 'reset';
  if (phase === 'done' && simResult === 'win') return 'flush-win';
  if (gameMode === 'campaign') return 'reset';
  if (gameMode === 'race' || gameMode === 'target-hunt' || gameMode === 'invasion' || (gameMode === 'forge-duel' && provingForge)) {
    return 'reset-count-attempt';
  }
  if (gameMode === 'gauntlet') {
    return lives > 1 ? 'forfeit-retry' : 'forfeit-end';
  }
  if (gameMode === 'forge-duel') {
    return stageAttempts + 1 < FORGE_MAX_ATTEMPTS ? 'forfeit-retry' : 'forfeit-end';
  }
  if (gameMode === 'endless' || gameMode === 'endless-duel' || gameMode === 'score-rush') {
    return 'forfeit-end';
  }
  return 'reset';
}
