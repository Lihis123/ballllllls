// Browser REST client for BALLLLLLLS! global online highscores.
import { resolveRaceServerUrl } from './client.js';
import { sanitizePlayerName } from './protocol.js';
import { boardBaseId, isBetterScore, normalizeBoardKey } from './leaderboardLogic.js';

const PLAYER_ID_KEY = 'bbb_player_id';
const PENDING_KEY = 'bbb_lb_pending';

function readJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {}
}

function randomHex(byteCount) {
  const bytes = new Uint8Array(byteCount);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

export function getLocalPlayerId() {
  try {
    const existing = localStorage.getItem(PLAYER_ID_KEY);
    if (existing && /^[a-zA-Z0-9_-]{8,48}$/.test(existing)) return existing;
  } catch {}
  const id = `p_${randomHex(12)}`;
  try {
    localStorage.setItem(PLAYER_ID_KEY, id);
  } catch {}
  return id;
}

function queuePending(payload) {
  const board = normalizeBoardKey(payload?.board);
  if (!board) return;
  const base = boardBaseId(board);
  const pending = readJson(PENDING_KEY, {});
  const cur = pending[board];
  if (!cur || isBetterScore(base, payload, cur)) {
    pending[board] = payload;
    writeJson(PENDING_KEY, pending);
  }
}

function clearPending(board) {
  const pending = readJson(PENDING_KEY, {});
  if (pending && board in pending) {
    delete pending[board];
    writeJson(PENDING_KEY, pending);
  }
}

export async function fetchLeaderboard(board, { limit = 50, serverUrl, signal } = {}) {
  const key = normalizeBoardKey(board) || 'endless';
  const base = (serverUrl || resolveRaceServerUrl()).replace(/\/+$/, '');
  const playerId = getLocalPlayerId();
  const params = new URLSearchParams({
    board: key,
    limit: String(limit),
    playerId,
  });
  const res = await fetch(`${base}/api/leaderboard?${params.toString()}`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal,
  });
  if (!res.ok) {
    let message = `Could not load leaderboard (HTTP ${res.status}).`;
    try {
      const err = await res.json();
      if (err?.error) message = err.error;
    } catch {}
    throw new Error(message);
  }
  return res.json();
}

export async function submitLeaderboardScore({
  board,
  name,
  score = 0,
  depth = 0,
  clears = 0,
  stars = 0,
  serverUrl,
}) {
  const key = normalizeBoardKey(board);
  if (!key) throw new Error('Invalid leaderboard board.');
  const base = (serverUrl || resolveRaceServerUrl()).replace(/\/+$/, '');
  const payload = {
    board: key,
    playerId: getLocalPlayerId(),
    name: sanitizePlayerName(name, 'Player'),
    score: Math.max(0, Math.floor(Number(score) || 0)),
    depth: Math.max(0, Math.floor(Number(depth) || 0)),
    clears: Math.max(0, Math.floor(Number(clears) || 0)),
    stars: Math.max(0, Math.floor(Number(stars) || 0)),
  };

  let res;
  try {
    res = await fetch(`${base}/api/leaderboard`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  } catch (err) {
    queuePending(payload);
    throw err;
  }

  if (!res.ok) {
    if (res.status >= 500 || res.status === 429) {
      queuePending(payload);
    }
    let message = `Could not save score (HTTP ${res.status}).`;
    try {
      const err = await res.json();
      if (err?.error) message = err.error;
    } catch {}
    throw new Error(message);
  }

  clearPending(key);
  return res.json();
}

export async function renameLeaderboardPlayer(name, { serverUrl } = {}) {
  const base = (serverUrl || resolveRaceServerUrl()).replace(/\/+$/, '');
  const cleanName = sanitizePlayerName(name, 'Player');
  const res = await fetch(`${base}/api/leaderboard/rename`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      playerId: getLocalPlayerId(),
      name: cleanName,
    }),
  });
  if (!res.ok) {
    let message = `Could not update name (HTTP ${res.status}).`;
    try {
      const err = await res.json();
      if (err?.error) message = err.error;
    } catch {}
    throw new Error(message);
  }
  return res.json();
}

export async function flushPendingSubmissions(name, { serverUrl } = {}) {
  const pending = readJson(PENDING_KEY, {});
  const keys = Object.keys(pending || {});
  if (!keys.length) return;
  for (const key of keys) {
    const item = pending[key];
    if (!item) continue;
    try {
      await submitLeaderboardScore({
        ...item,
        name: sanitizePlayerName(name || item.name, 'Player'),
        serverUrl,
      });
    } catch {
      // Leave in pending queue for next retry.
    }
  }
}
