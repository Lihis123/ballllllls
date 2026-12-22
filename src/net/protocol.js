// Shared constants and pure helpers for BALLLLLLLS! 1-4P Multiplayer Race.
// Zero imports so it runs identically in Cloudflare Workers, browsers, and Node tests.

export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const ROOM_CODE_LENGTH = 4;
export const MAX_ROOM_PLAYERS = 4;
export const TOTAL_CAMPAIGN_LEVELS = 100;
export const MIN_RACE_LEVELS = 1;
export const MAX_RACE_LEVELS = 100;
export const DEFAULT_RACE_LEVELS = 10;
export const COURSE_MODES = ['campaign', 'escalating', 'random'];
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
