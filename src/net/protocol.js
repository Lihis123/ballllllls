// Shared constants and pure helpers for BALLLLLLLS! 1-4P Multiplayer Race.
// Zero imports so it runs identically in Cloudflare Workers, browsers, and Node tests.

export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const ROOM_CODE_LENGTH = 4;
export const MAX_ROOM_PLAYERS = 4;
export const TOTAL_CAMPAIGN_LEVELS = 150;
export const MIN_RACE_LEVELS = 1;
export const MAX_RACE_LEVELS = 150;
export const DEFAULT_RACE_LEVELS = 10;
export const COURSE_MODES = ['campaign', 'escalating', 'random'];
export const GAME_MODES = ['race', 'score-rush', 'gauntlet', 'target-hunt', 'endless-duel', 'forge-duel', 'invasion'];
export const GAME_MODE_LABELS = {
  race: 'Race',
  'score-rush': 'Score Rush',
  gauntlet: 'Gauntlet',
  'target-hunt': 'Target Hunt',
  'endless-duel': 'Endless Duel',
  'forge-duel': 'Forge Duel',
  invasion: 'Invasion',
};
// Mirrors PRESETS ids in src/balls.js (asserted in tests).
export const LOADOUT_PRESET_IDS = ['standard', 'balanced', 'swarm', 'heavy', 'piercer', 'explosive', 'splitter', 'frost', 'ember'];
export const GAUNTLET_BUDGET_OPTIONS = [50, 75, 100];
export const DEFAULT_GAME_CONFIG = Object.freeze({
  gameMode: 'race',
  levelCount: DEFAULT_RACE_LEVELS,
  courseMode: 'campaign',
  startLevel: 1,
  seedRaw: '',
  budgetPct: 75,
  loadoutPreset: 'standard',
  lockLoadout: false,
});
export const PLAYER_COLORS = ['#5ce1ff', '#ffd23f', '#ff6b9d', '#63f5b2'];
export const DEFAULT_RACE_SERVER_URL = 'https://ballllllls-race.ville-mannermaa.workers.dev';
export const PUBLIC_GAME_URL = 'https://lihis123.github.io/ballllllls/';

export function generateRoomCode(randomFn = Math.random) {
  let code = '';
  for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
    const idx = Math.floor(randomFn() * ROOM_CODE_ALPHABET.length);
    code += ROOM_CODE_ALPHABET[idx % ROOM_CODE_ALPHABET.length];
  }
  return code;
}

export function normalizeRoomCode(raw) {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (cleaned.length !== ROOM_CODE_LENGTH) return null;
  return cleaned;
}

export function sanitizePlayerName(raw, fallback = 'Player') {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw.replace(/\s+/g, ' ').trim().slice(0, 16);
  return cleaned || fallback;
}

export function sanitizeGameConfig(raw = {}) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const gameMode = GAME_MODES.includes(src.gameMode) ? src.gameMode : DEFAULT_GAME_CONFIG.gameMode;
  const levelCount = clampInt(src.levelCount, MIN_RACE_LEVELS, MAX_RACE_LEVELS, DEFAULT_GAME_CONFIG.levelCount);
  const courseMode = COURSE_MODES.includes(src.courseMode) ? src.courseMode : DEFAULT_GAME_CONFIG.courseMode;
  const startLevel = clampInt(src.startLevel, 1, TOTAL_CAMPAIGN_LEVELS, DEFAULT_GAME_CONFIG.startLevel);
  const seedRaw = typeof src.seedRaw === 'string' ? src.seedRaw.trim().slice(0, 32) : DEFAULT_GAME_CONFIG.seedRaw;
  const rawBudget = Number(src.budgetPct);
  const budgetPct = GAUNTLET_BUDGET_OPTIONS.includes(rawBudget) ? rawBudget : DEFAULT_GAME_CONFIG.budgetPct;
  const loadoutPreset = LOADOUT_PRESET_IDS.includes(src.loadoutPreset)
    ? src.loadoutPreset
    : DEFAULT_GAME_CONFIG.loadoutPreset;
  const lockLoadout = typeof src.lockLoadout === 'boolean' ? src.lockLoadout : DEFAULT_GAME_CONFIG.lockLoadout;
  return { gameMode, levelCount, courseMode, startLevel, seedRaw, budgetPct, loadoutPreset, lockLoadout };
}

export function isDefaultGameConfig(raw = {}) {
  const cfg = sanitizeGameConfig(raw);
  return cfg.gameMode === DEFAULT_GAME_CONFIG.gameMode
    && cfg.levelCount === DEFAULT_GAME_CONFIG.levelCount
    && cfg.courseMode === DEFAULT_GAME_CONFIG.courseMode
    && cfg.startLevel === DEFAULT_GAME_CONFIG.startLevel
    && cfg.seedRaw === DEFAULT_GAME_CONFIG.seedRaw
    && cfg.budgetPct === DEFAULT_GAME_CONFIG.budgetPct
    && cfg.loadoutPreset === DEFAULT_GAME_CONFIG.loadoutPreset
    && cfg.lockLoadout === DEFAULT_GAME_CONFIG.lockLoadout;
}

export function formatGameConfigSummary(raw = {}) {
  const cfg = sanitizeGameConfig(raw);
  const gmLabel = GAME_MODE_LABELS[cfg.gameMode] || 'Race';
  if (cfg.gameMode === 'endless-duel') return `${gmLabel} · Shared seed`;
  if (cfg.gameMode === 'forge-duel') return `${gmLabel} · Build & break`;
  if (cfg.gameMode === 'invasion') return `${gmLabel} · ${Math.min(cfg.levelCount, 50)} levels · Moving enemies`;

  const courseLabel = {
    campaign: 'Campaign',
    escalating: 'Escalating',
    random: 'Random',
  }[cfg.courseMode] || 'Campaign';
  const lvlWord = cfg.levelCount === 1 ? 'level' : 'levels';
  const parts = [gmLabel, `${cfg.levelCount} ${lvlWord}`];

  if (cfg.gameMode === 'gauntlet') {
    parts.push(`${cfg.budgetPct}% burst`);
    if (cfg.lockLoadout) {
      const presetLabel = cfg.loadoutPreset.charAt(0).toUpperCase() + cfg.loadoutPreset.slice(1);
      parts.push(`Locked: ${presetLabel}`);
    } else {
      parts.push('Free loadout');
    }
    return parts.join(' · ');
  }

  if (cfg.courseMode === 'campaign' && cfg.gameMode !== 'target-hunt') {
    parts.push(`${courseLabel} (Lv ${cfg.startLevel})`);
  } else {
    parts.push(courseLabel);
  }
  if (cfg.courseMode !== 'campaign' && cfg.seedRaw) {
    parts.push(`Seed "${cfg.seedRaw}"`);
  }
  return parts.join(' · ');
}

export function hashSeedString(seedRaw, fallbackSeed = 1) {
  const s = typeof seedRaw === 'string' ? seedRaw.trim() : '';
  if (!s) return (Number(fallbackSeed) >>> 0) || 1;
  if (/^\d+$/.test(s)) {
    const n = Number(s) >>> 0;
    return n || 1;
  }
  // FNV-1a 32-bit hash
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0) || 1;
}

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clampInt(v, lo, hi, fallback) {
  const n = Math.floor(Number(v));
  if (!Number.isFinite(n)) return fallback;
  return Math.max(lo, Math.min(hi, n));
}

export function buildRaceLevelIds({
  levelCount = DEFAULT_RACE_LEVELS,
  courseMode = 'campaign',
  startLevel = 1,
  seed = 1,
} = {}) {
  const count = clampInt(levelCount, MIN_RACE_LEVELS, MAX_RACE_LEVELS, DEFAULT_RACE_LEVELS);
  const start = clampInt(startLevel, 1, TOTAL_CAMPAIGN_LEVELS, 1);
  const mode = COURSE_MODES.includes(courseMode) ? courseMode : 'campaign';

  if (mode === 'campaign') {
    const ids = [];
    for (let i = 0; i < count; i++) {
      ids.push(((start - 1 + i) % TOTAL_CAMPAIGN_LEVELS) + 1);
    }
    return ids;
  }

  const pool = [];
  for (let id = 1; id <= TOTAL_CAMPAIGN_LEVELS; id++) pool.push(id);
  const rng = mulberry32((Number(seed) >>> 0) || 1);
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = pool[i];
    pool[i] = pool[j];
    pool[j] = tmp;
  }
  const picked = pool.slice(0, count);
  if (mode === 'escalating') picked.sort((a, b) => a - b);
  return picked;
}

// Seeded pick from an arbitrary id pool (used for Target Hunt level pools).
export function pickSeededIds(pool, count, seed = 1, { sorted = false } = {}) {
  const ids = [...new Set((pool || []).filter((n) => Number.isFinite(Number(n))))].map(Number);
  const want = Math.max(0, Math.min(ids.length, clampInt(count ?? ids.length, 0, ids.length, ids.length)));
  const rng = mulberry32((Number(seed) >>> 0) || 1);
  for (let i = ids.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = ids[i]; ids[i] = ids[j]; ids[j] = tmp;
  }
  const picked = ids.slice(0, want);
  if (sorted) picked.sort((a, b) => a - b);
  return picked;
}

export function buildTargetLevelIds({ levelCount = 5, seed = 1, sorted = false, targetLevelIds = [] } = {}) {
  return pickSeededIds(targetLevelIds, levelCount, seed, { sorted });
}

export function sortModeStandings(players, gameMode = 'race') {
  const gm = GAME_MODES.includes(gameMode) ? gameMode : 'race';
  if (gm === 'race' || gm === 'invasion') return sortRaceStandings(players);
  const byLastAdvance = (a, b) => (a.lastAdvanceMs || 0) - (b.lastAdvanceMs || 0);
  return [...(players || [])].sort((a, b) => {
    if (gm === 'score-rush' || gm === 'forge-duel') {
      if ((b.score || 0) !== (a.score || 0)) return (b.score || 0) - (a.score || 0);
      if (b.completedLevels !== a.completedLevels) return b.completedLevels - a.completedLevels;
      if ((a.attempts || 0) !== (b.attempts || 0)) return (a.attempts || 0) - (b.attempts || 0);
      return byLastAdvance(a, b);
    }
    if (gm === 'gauntlet') {
      if (b.completedLevels !== a.completedLevels) return b.completedLevels - a.completedLevels;
      if (!!a.eliminated !== !!b.eliminated) return a.eliminated ? 1 : -1;
      if ((b.lives ?? 3) !== (a.lives ?? 3)) return (b.lives ?? 3) - (a.lives ?? 3);
      if ((b.score || 0) !== (a.score || 0)) return (b.score || 0) - (a.score || 0);
      return (a.attempts || 0) - (b.attempts || 0);
    }
    if (gm === 'target-hunt') {
      if (b.completedLevels !== a.completedLevels) return b.completedLevels - a.completedLevels;
      if ((b.score || 0) !== (a.score || 0)) return (b.score || 0) - (a.score || 0);
      if ((a.attempts || 0) !== (b.attempts || 0)) return (a.attempts || 0) - (b.attempts || 0);
      return byLastAdvance(a, b);
    }
    // endless-duel: deepest first, then score.
    if (b.completedLevels !== a.completedLevels) return b.completedLevels - a.completedLevels;
    if ((b.score || 0) !== (a.score || 0)) return (b.score || 0) - (a.score || 0);
    if (!!a.eliminated !== !!b.eliminated) return a.eliminated ? 1 : -1;
    return (a.attempts || 0) - (b.attempts || 0);
  });
}

export function sortRaceStandings(players) {
  return [...(players || [])].sort((a, b) => {
    const af = a.finishRank !== null && a.finishRank !== undefined;
    const bf = b.finishRank !== null && b.finishRank !== undefined;
    if (af !== bf) return af ? -1 : 1;
    if (af && bf && a.finishRank !== b.finishRank) return a.finishRank - b.finishRank;
    if (b.completedLevels !== a.completedLevels) return b.completedLevels - a.completedLevels;
    if (a.completedLevels > 0 && a.lastAdvanceMs !== b.lastAdvanceMs) {
      return a.lastAdvanceMs - b.lastAdvanceMs;
    }
    return (b.score || 0) - (a.score || 0);
  });
}

export function formatRaceTime(ms) {
  const totalSec = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function formatRaceTimePrecise(ms) {
  const clamped = Math.max(0, Math.floor(Number(ms) || 0));
  const tenths = Math.floor((clamped % 1000) / 100);
  const totalSec = Math.floor(clamped / 1000);
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${tenths}`;
}
