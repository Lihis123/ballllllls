// Shared constants and pure helpers for BALLLLLLLS! global online highscores.
// Zero DOM / Cloudflare dependencies so it runs identically in Workers, browsers, and Node tests.
import { TOTAL_CAMPAIGN_LEVELS, sanitizePlayerName } from './protocol.js';

export const LEADERBOARD_LIMIT_DEFAULT = 50;
export const LEADERBOARD_LIMIT_MAX = 100;
export const LEADERBOARD_MAX_STORED = 500;

export const STATIC_BOARDS = [
  'endless',
  'score-rush',
  'gauntlet',
  'target-hunt',
  'campaign',
  'forge-duel',
  'invasion',
];

export const BOARD_META = {
  endless: { label: 'Endless', desc: 'Deepest run in Endless mode, ranked by depth then score.' },
  'endless-duel': { label: 'Daily', desc: 'Today’s shared daily seed — resets daily at 00:00 UTC.' },
  'score-rush': { label: 'Score Rush', desc: 'Highest total score across 5 one-burst boards.' },
  gauntlet: { label: 'Gauntlet', desc: '3 lives, cut burst budget — ranked by boards cleared then score.' },
  'target-hunt': { label: 'Target Hunt', desc: 'Ranked by targets eliminated then score.' },
  campaign: { label: 'Campaign', desc: `Combined best score across all ${TOTAL_CAMPAIGN_LEVELS} campaign levels.` },
  'forge-duel': { label: 'Forge Duel', desc: 'Highest solo Forge Duel builder score.' },
  invasion: { label: 'Invasion', desc: 'Combined best score across the 10-level Invasion moving-enemy demo.' },
};

const MAX_SCORE = 50_000_000;
const MAX_DEPTH = 10_000;
const MAX_STARS = TOTAL_CAMPAIGN_LEVELS * 3;
const PLAYER_ID_RE = /^[a-zA-Z0-9_-]{8,48}$/;
const DAILY_BOARD_RE = /^endless-duel:(20\d{2})(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])$/;

export function dailyBoardKey(date = new Date()) {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `endless-duel:${y}${m}${d}`;
}

export function formatDailyBoardDate(boardKey) {
  if (typeof boardKey !== 'string') return null;
  const match = boardKey.trim().match(DAILY_BOARD_RE);
  if (!match) return null;
  const [, y, m, d] = match;
  return `${y}-${m}-${d}`;
}

export function normalizeBoardKey(raw) {
  if (typeof raw !== 'string') return null;
  const key = raw.trim();
  if (STATIC_BOARDS.includes(key)) return key;
  const match = key.match(DAILY_BOARD_RE);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== month - 1 ||
    dt.getUTCDate() !== day
  ) {
    return null;
  }
  return key;
}

export function boardBaseId(boardKey) {
  if (typeof boardKey === 'string' && boardKey.startsWith('endless-duel:')) {
    return 'endless-duel';
  }
  return boardKey;
}

export function normalizePlayerId(raw) {
  if (typeof raw !== 'string') return null;
  const id = raw.trim();
  return PLAYER_ID_RE.test(id) ? id : null;
}

function toSafeNonNegInt(val, max) {
  if (val === undefined || val === null || val === '') return 0;
  const n = Number(val);
  if (!Number.isFinite(n) || !Number.isInteger(n) || n < 0 || n > max) return null;
  return n;
}

function maxClearsForBoard(baseBoard) {
  if (
    baseBoard === 'campaign' ||
    baseBoard === 'gauntlet' ||
    baseBoard === 'target-hunt' ||
    baseBoard === 'score-rush'
  ) {
    return TOTAL_CAMPAIGN_LEVELS;
  }
  if (baseBoard === 'invasion') return 10;
  if (baseBoard === 'forge-duel') return 1000;
  return MAX_DEPTH;
}

export function validateScoreSubmission(body, now = Date.now()) {
  if (!body || typeof body !== 'object') {
    return { ok: false, error: 'Invalid submission payload.' };
  }
  const board = normalizeBoardKey(body.board);
  if (!board) {
    return { ok: false, error: 'Unknown leaderboard board.' };
  }
  const baseBoard = boardBaseId(board);
  const playerId = normalizePlayerId(body.playerId);
  if (!playerId) {
    return { ok: false, error: 'Invalid player id.' };
  }
  const name = sanitizePlayerName(body.name, 'Player');

  const score = toSafeNonNegInt(body.score, MAX_SCORE);
  if (score === null) return { ok: false, error: 'Score is out of valid range.' };

  const depth = toSafeNonNegInt(body.depth, MAX_DEPTH);
  if (depth === null) return { ok: false, error: 'Depth is out of valid range.' };

  const clears = toSafeNonNegInt(body.clears, maxClearsForBoard(baseBoard));
  if (clears === null) return { ok: false, error: 'Clears count is out of valid range.' };

  const stars = toSafeNonNegInt(body.stars, MAX_STARS);
  if (stars === null) return { ok: false, error: 'Stars count is out of valid range.' };

  if ((baseBoard === 'endless' || baseBoard === 'endless-duel') && depth < 1) {
    return { ok: false, error: 'Depth must be at least 1 for Endless boards.' };
  }
  if (score === 0 && depth === 0 && clears === 0) {
    return { ok: false, error: 'Score submission cannot be empty.' };
  }

  return {
    ok: true,
    entry: {
      board,
      baseBoard,
      playerId,
      name,
      score,
      depth,
      clears,
      stars,
      updatedAt: Math.floor(now),
    },
  };
}

function getField(row, camel, snake) {
  return Number(row?.[camel] ?? row?.[snake] ?? 0) || 0;
}

function comparePerformance(baseBoard, a, b) {
  const aScore = getField(a, 'score', 'score');
  const bScore = getField(b, 'score', 'score');
  const aDepth = getField(a, 'depth', 'depth');
  const bDepth = getField(b, 'depth', 'depth');
  const aClears = getField(a, 'clears', 'clears');
  const bClears = getField(b, 'clears', 'clears');
  const aStars = getField(a, 'stars', 'stars');
  const bStars = getField(b, 'stars', 'stars');

  if (baseBoard === 'endless' || baseBoard === 'endless-duel') {
    if (aDepth !== bDepth) return bDepth - aDepth;
    if (aScore !== bScore) return bScore - aScore;
    return 0;
  }
  if (baseBoard === 'gauntlet' || baseBoard === 'target-hunt') {
    if (aClears !== bClears) return bClears - aClears;
    if (aScore !== bScore) return bScore - aScore;
    return 0;
  }
  if (baseBoard === 'score-rush' || baseBoard === 'forge-duel') {
    if (aScore !== bScore) return bScore - aScore;
    if (aClears !== bClears) return bClears - aClears;
    return 0;
  }
  // campaign
  if (aScore !== bScore) return bScore - aScore;
  if (aClears !== bClears) return bClears - aClears;
  if (aStars !== bStars) return bStars - aStars;
  return 0;
}

export function compareLeaderboardEntries(baseBoard, a, b) {
  const perf = comparePerformance(baseBoard, a, b);
  if (perf !== 0) return perf;
  const aTime = getField(a, 'updatedAt', 'updated_at');
  const bTime = getField(b, 'updatedAt', 'updated_at');
  return aTime - bTime;
}

export function isBetterScore(baseBoard, incoming, existing) {
  if (!existing) return true;
  return comparePerformance(baseBoard, incoming, existing) < 0;
}

export function sqlOrderByForBoard(baseBoard) {
  if (baseBoard === 'endless' || baseBoard === 'endless-duel') {
    return 'depth DESC, score DESC, updated_at ASC';
  }
  if (baseBoard === 'gauntlet' || baseBoard === 'target-hunt') {
    return 'clears DESC, score DESC, updated_at ASC';
  }
  if (baseBoard === 'score-rush' || baseBoard === 'forge-duel') {
    return 'score DESC, clears DESC, updated_at ASC';
  }
  // campaign
  return 'score DESC, clears DESC, stars DESC, updated_at ASC';
}

export function rankAheadWhereClause(baseBoard, row) {
  const score = getField(row, 'score', 'score');
  const depth = getField(row, 'depth', 'depth');
  const clears = getField(row, 'clears', 'clears');
  const stars = getField(row, 'stars', 'stars');
  const updatedAt = getField(row, 'updatedAt', 'updated_at');

  if (baseBoard === 'endless' || baseBoard === 'endless-duel') {
    return {
      sql: '(depth > ? OR (depth = ? AND score > ?) OR (depth = ? AND score = ? AND updated_at < ?))',
      params: [depth, depth, score, depth, score, updatedAt],
    };
  }
  if (baseBoard === 'gauntlet' || baseBoard === 'target-hunt') {
    return {
      sql: '(clears > ? OR (clears = ? AND score > ?) OR (clears = ? AND score = ? AND updated_at < ?))',
      params: [clears, clears, score, clears, score, updatedAt],
    };
  }
  if (baseBoard === 'score-rush' || baseBoard === 'forge-duel') {
    return {
      sql: '(score > ? OR (score = ? AND clears > ?) OR (score = ? AND clears = ? AND updated_at < ?))',
      params: [score, score, clears, score, clears, updatedAt],
    };
  }
  // campaign
  return {
    sql: '(score > ? OR (score = ? AND clears > ?) OR (score = ? AND clears = ? AND stars > ?) OR (score = ? AND clears = ? AND stars = ? AND updated_at < ?))',
    params: [score, score, clears, score, clears, stars, score, clears, stars, updatedAt],
  };
}

export function formatLeaderboardMetric(baseBoard, entry) {
  const score = getField(entry, 'score', 'score');
  const depth = getField(entry, 'depth', 'depth');
  const clears = getField(entry, 'clears', 'clears');
  const stars = getField(entry, 'stars', 'stars');

  if (baseBoard === 'endless' || baseBoard === 'endless-duel') {
    return { primary: `Depth ${depth}`, secondary: `${score.toLocaleString()} pts` };
  }
  if (baseBoard === 'gauntlet') {
    return { primary: `${clears}/10 cleared`, secondary: `${score.toLocaleString()} pts` };
  }
  if (baseBoard === 'target-hunt') {
    return { primary: `${clears}/5 targets`, secondary: `${score.toLocaleString()} pts` };
  }
  if (baseBoard === 'score-rush') {
    return { primary: `${score.toLocaleString()} pts`, secondary: `${clears}/5 clears` };
  }
  if (baseBoard === 'forge-duel') {
    return { primary: `${score.toLocaleString()} pts`, secondary: `${clears} board${clears === 1 ? '' : 's'}` };
  }
  if (baseBoard === 'invasion') {
    return { primary: `${score.toLocaleString()} pts`, secondary: `${clears}/10 cleared · ${stars}★` };
  }
  return { primary: `${score.toLocaleString()} pts`, secondary: `${clears}/${TOTAL_CAMPAIGN_LEVELS} lvls · ${stars}★` };
}
