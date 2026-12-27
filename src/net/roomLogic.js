// Pure multiplayer room state machine (directly unit-testable with node:test).
// Supports Race (legacy first-finisher) plus Score Rush, Gauntlet, Target
// Hunt, Endless Duel and Forge Duel. The default config is Race, and
// recordLevelCleared keeps its exact legacy semantics for race rooms.
import {
  COURSE_MODES,
  DEFAULT_RACE_LEVELS,
  GAME_MODES,
  GAUNTLET_BUDGET_OPTIONS,
  LOADOUT_PRESET_IDS,
  MAX_RACE_LEVELS,
  MAX_ROOM_PLAYERS,
  MIN_RACE_LEVELS,
  PLAYER_COLORS,
  TOTAL_CAMPAIGN_LEVELS,
  buildRaceLevelIds,
  buildTargetLevelIds,
  hashSeedString,
  sanitizePlayerName,
  sortModeStandings,
} from './protocol.js';
import {
  FORGE_DEFENSE_POINTS,
  FORGE_MAX_ATTEMPTS,
  GAUNTLET_LIVES,
  forgeClearBonus,
  targetLevelIds,
  validateForgeBoard,
} from '../modes.js';
import { BALL_TYPES } from '../balls.js';
import { MAX_AIM_DEG } from '../engine.js';
import { INVASION_LEVELS, isInvasionLevelId } from '../invasionLevels.js';

const BALL_TYPE_IDS = new Set(BALL_TYPES.map((t) => t.id));
const SPECTATE_SPEEDS = new Set([1, 2, 4]);
const clampAngle = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(-MAX_AIM_DEG, Math.min(MAX_AIM_DEG, n)) : 0;
};
const normalizeSpectateSpeed = (v) => {
  const n = Number(v);
  return Number.isFinite(n) && SPECTATE_SPEEDS.has(n) ? n : 1;
};

// Validate/normalize a spectator relay message from a player. Returns a
// whitelisted copy or null. Streamers send: attempt-start (board identity +
// loadout queue), aim updates, launch, and speed changes. Spectators rebuild
// the exact board with the deterministic engine and re-simulate it locally.
export function sanitizeSpectateMessage(room, sender, data) {
  if (!room || room.status !== 'RACING' || !room.race || !sender || sender.eliminated) return null;
  if (!data || typeof data !== 'object') return null;
  const gm = room.race.gameMode || 'race';
  if (data.kind === 'speed') {
    const n = Number(data.speed);
    if (!Number.isFinite(n) || !SPECTATE_SPEEDS.has(n)) return null;
    return { kind: 'speed', speed: n };
  }
  if (data.kind === 'aim') {
    if (!Number.isFinite(Number(data.angle))) return null;
    return { kind: 'aim', angle: clampAngle(data.angle) };
  }
  if (data.kind === 'launch') {
    if (!Number.isFinite(Number(data.angle))) return null;
    return { kind: 'launch', angle: clampAngle(data.angle), speed: normalizeSpectateSpeed(data.speed) };
  }
  if (data.kind !== 'attempt') return null;
  if (data.gameMode !== gm) return null;
  const queue = Array.isArray(data.loadoutQueue)
    ? data.loadoutQueue.filter((id) => BALL_TYPE_IDS.has(id)).slice(0, 400)
    : [];
  if (!queue.length) return null;
  const base = {
    kind: 'attempt',
    gameMode: gm,
    loadoutQueue: queue,
    aimAngle: clampAngle(data.aimAngle),
    speed: normalizeSpectateSpeed(data.speed),
  };
  if (gm === 'endless-duel') {
    const seed = Math.floor(Number(data.endlessSeed));
    if (!Number.isFinite(seed) || seed <= 0) return null;
    const depth = Math.floor(Number(data.depth));
    return { ...base, endlessSeed: seed >>> 0 || 1, depth: Number.isFinite(depth) && depth > 0 ? Math.min(100000, depth) : 1 };
  }
  if (gm === 'forge-duel') {
    const verdict = validateForgeBoard(data.forgeRows);
    if (!verdict.ok) return null;
    const rawStage = Math.floor(Number(data.stageIndex));
    const stageIndex = Number.isFinite(rawStage) && rawStage >= 0 ? Math.min(100, rawStage) : 0;
    return { ...base, forgeRows: verdict.rows, forgeBurst: verdict.burst, stageIndex };
  }
  const levelId = Math.floor(Number(data.levelId));
  if (gm === 'invasion') {
    if (!isInvasionLevelId(levelId)) return null;
    return { ...base, levelId };
  }
  if (!Number.isFinite(levelId) || levelId < 1 || levelId > TOTAL_CAMPAIGN_LEVELS) return null;
  return { ...base, levelId };
}

export const ROOM_STALE_MS = 6 * 60 * 60 * 1000;

export function createInitialRoom(roomCode, now = Date.now()) {
  return {
    roomCode,
    initialized: true,
    createdAt: now,
    status: 'LOBBY', // 'LOBBY' | 'FORGING' | 'RACING' | 'FINISHED'
    hostId: '',
    config: {
      gameMode: 'race',
      levelCount: DEFAULT_RACE_LEVELS,
      courseMode: 'campaign',
      startLevel: 1,
      seedRaw: '',
      budgetPct: 75,
      loadoutPreset: 'standard',
      lockLoadout: false,
    },
    race: null,
    players: [],
  };
}

export function isRoomActiveForCollision(room, now = Date.now()) {
  return Boolean(
    room &&
      room.initialized &&
      now - room.createdAt < ROOM_STALE_MS &&
      Array.isArray(room.players) &&
      room.players.some((p) => p.connected),
  );
}

export function stageCountForRoom(room) {
  const race = room?.race;
  if (!race) return 0;
  const gm = race.gameMode || room.config?.gameMode || 'race';
  if (gm === 'forge-duel') {
    const n = Array.isArray(race.playerIds) ? race.playerIds.length : 0;
    return n <= 1 ? n : n - 1; // break every other player's board once (solo: own board)
  }
  if (gm === 'endless-duel') return 0; // depths are unbounded
  return Array.isArray(race.levelIds) ? race.levelIds.length : 0;
}

function publicForgeBoards(room) {
  const race = room.race;
  if (!race || race.gameMode !== 'forge-duel') return null;
  if (Array.isArray(race.forgeBoards) && (room.status === 'RACING' || room.status === 'FINISHED')) {
    return race.forgeBoards.map((b) => ({
      ownerId: b.ownerId,
      ownerName: b.ownerName,
      burst: b.burst,
      hpTotal: b.hpTotal,
      rows: b.rows.map((r) => [...r]),
    }));
  }
  if (room.status === 'FORGING') {
    // Hide submitted boards until every builder is done.
    return (race.playerIds || []).map((pid) => {
      const p = room.players.find((x) => x.id === pid);
      return { ownerId: pid, ownerName: p?.name || '', submitted: Boolean(p?.forgeSubmitted), rows: null };
    });
  }
  return null;
}

export function toPublicRoom(room, serverNow = Date.now()) {
  const elapsedMs = room.race && room.race.startedAt
    ? Math.max(0, (room.race.finishedAt ?? serverNow) - room.race.startedAt)
    : 0;
  return {
    roomCode: room.roomCode,
    status: room.status,
    hostId: room.hostId,
    maxPlayers: MAX_ROOM_PLAYERS,
    config: { ...room.config },
    race: room.race
      ? {
          gameMode: room.race.gameMode || room.config.gameMode || 'race',
          levelIds: [...(room.race.levelIds || [])],
          playerIds: [...(room.race.playerIds || [])],
          stageCount: stageCountForRoom(room),
          forgeBoards: publicForgeBoards(room),
          resolvedSeed: room.race.resolvedSeed,
          startedAt: room.race.startedAt,
          finishedAt: room.race.finishedAt,
          winnerId: room.race.winnerId,
        }
      : null,
    serverNow,
    elapsedMs,
    players: room.players.map((p) => ({
      id: p.id,
      name: p.name,
      color: p.color,
      ready: Boolean(p.ready),
      connected: Boolean(p.connected),
      isHost: p.id === room.hostId,
      completedLevels: p.completedLevels || 0,
      attempts: p.attempts || 0,
      attemptsOnStage: p.stageAttempts || 0,
      score: p.score || 0,
      lives: p.lives ?? GAUNTLET_LIVES,
      eliminated: Boolean(p.eliminated),
      forgeSubmitted: Boolean(p.forgeSubmitted),
      lastAdvanceMs: p.lastAdvanceMs || 0,
      finishMs: p.finishMs ?? null,
      finishRank: p.finishRank ?? null,
    })),
  };
}

function resetPlayerRaceFields(player) {
  player.completedLevels = 0;
  player.attempts = 0;
  player.stageAttempts = 0;
  player.score = 0;
  player.lives = GAUNTLET_LIVES;
  player.eliminated = false;
  player.forgeBoard = null;
  player.forgeSubmitted = false;
  player.lastAdvanceMs = 0;
  player.finishMs = null;
  player.finishRank = null;
}

export function joinRoomPlayer(room, { name, reconnectToken, makeId, now = Date.now() }) {
  if (!room || !room.initialized) {
    return { ok: false, error: 'Room not found. Check the 4-letter code or create a new room.' };
  }
  const cleanName = sanitizePlayerName(name);

  if (reconnectToken) {
    const existing = room.players.find(
      (p) => p.reconnectToken && p.reconnectToken === reconnectToken,
    );
    if (existing) {
      existing.connected = true;
      if (typeof name === 'string' && name.trim()) {
        existing.name = cleanName;
      }
      return { ok: true, player: existing, reconnected: true };
    }
  }

  if (room.status !== 'LOBBY') {
    return {
      ok: false,
      error: 'Race already in progress. Wait for the host to return to the lobby.',
    };
  }
  if (room.players.length >= MAX_ROOM_PLAYERS) {
    return { ok: false, error: 'Room is full (4/4 players).' };
  }

  const usedColors = new Set(room.players.map((p) => p.color));
  const color = PLAYER_COLORS.find((c) => !usedColors.has(c)) ?? PLAYER_COLORS[0];
  const isFirst = room.players.length === 0 || !room.hostId;
  const player = {
    id: makeId('p'),
    reconnectToken: makeId('rt'),
    name: cleanName,
    color,
    ready: isFirst,
    connected: true,
    completedLevels: 0,
    attempts: 0,
    stageAttempts: 0,
    score: 0,
    lives: GAUNTLET_LIVES,
    eliminated: false,
    forgeBoard: null,
    forgeSubmitted: false,
    lastAdvanceMs: 0,
    finishMs: null,
    finishRank: null,
    joinedAt: now,
  };
  if (isFirst) room.hostId = player.id;
  room.players.push(player);
  return { ok: true, player, reconnected: false };
}

export function updateLobbyConfig(room, playerId, patch = {}) {
  if (!room || room.status !== 'LOBBY') {
    return { ok: false, error: 'Lobby settings can only be changed between races.' };
  }
  const player = room.players.find((p) => p.id === playerId);
  if (!player) return { ok: false, error: 'Unknown player.' };

  if (patch.name !== undefined) {
    player.name = sanitizePlayerName(patch.name, player.name);
  }
  if (patch.ready !== undefined) {
    player.ready = playerId === room.hostId ? true : Boolean(patch.ready);
  }

  if (playerId === room.hostId) {
    if (patch.gameMode !== undefined && GAME_MODES.includes(patch.gameMode)) {
      room.config.gameMode = patch.gameMode;
    }
    if (patch.levelCount !== undefined) {
      const n = Math.floor(Number(patch.levelCount));
      if (Number.isFinite(n)) {
        room.config.levelCount = Math.max(MIN_RACE_LEVELS, Math.min(MAX_RACE_LEVELS, n));
      }
    }
    if (patch.courseMode !== undefined && COURSE_MODES.includes(patch.courseMode)) {
      room.config.courseMode = patch.courseMode;
    }
    if (patch.startLevel !== undefined) {
      const s = Math.floor(Number(patch.startLevel));
      if (Number.isFinite(s)) {
        room.config.startLevel = Math.max(1, Math.min(TOTAL_CAMPAIGN_LEVELS, s));
      }
    }
    if (patch.seedRaw !== undefined) {
      room.config.seedRaw = String(patch.seedRaw ?? '').trim().slice(0, 32);
    }
    if (patch.budgetPct !== undefined && GAUNTLET_BUDGET_OPTIONS.includes(Number(patch.budgetPct))) {
      room.config.budgetPct = Number(patch.budgetPct);
    }
    if (patch.loadoutPreset !== undefined && LOADOUT_PRESET_IDS.includes(patch.loadoutPreset)) {
      room.config.loadoutPreset = patch.loadoutPreset;
    }
    if (patch.lockLoadout !== undefined) {
      room.config.lockLoadout = Boolean(patch.lockLoadout);
    }
  }

  return { ok: true };
}

function buildStages(room, resolvedSeed) {
  const gm = room.config.gameMode || 'race';
  if (gm === 'endless-duel' || gm === 'forge-duel') return [];
  if (gm === 'invasion') {
    const count = Math.min(INVASION_LEVELS.length, Math.max(1, Math.floor(Number(room.config.levelCount) || INVASION_LEVELS.length)));
    return INVASION_LEVELS.slice(0, count).map((l) => l.id);
  }
  if (gm === 'target-hunt') {
    return buildTargetLevelIds({
      levelCount: room.config.levelCount,
      seed: resolvedSeed,
      sorted: room.config.courseMode === 'escalating',
      targetLevelIds: targetLevelIds(),
    });
  }
  return buildRaceLevelIds({ ...room.config, seed: resolvedSeed });
}

export function startRace(
  room,
  playerId,
  now = Date.now(),
  randomSeedFn = () => Math.floor(Math.random() * 1e9) + 1,
) {
  if (!room || room.status !== 'LOBBY') {
    return { ok: false, error: 'Race is already running or finished.' };
  }
  if (playerId !== room.hostId) {
    return { ok: false, error: 'Only the host can start the race.' };
  }

  room.players = room.players.filter((p) => p.connected);
  if (room.players.length === 0) {
    return { ok: false, error: 'No connected players in the room.' };
  }
  const notReady = room.players.find((p) => p.id !== room.hostId && !p.ready);
  if (notReady) {
    return { ok: false, error: 'All players must be Ready before starting.' };
  }

  const resolvedSeed = hashSeedString(room.config.seedRaw, randomSeedFn());
  const gameMode = GAME_MODES.includes(room.config.gameMode) ? room.config.gameMode : 'race';
  const playerIds = room.players.map((p) => p.id);
  for (const p of room.players) resetPlayerRaceFields(p);

  if (gameMode === 'forge-duel') {
    room.status = 'FORGING';
    room.race = {
      gameMode,
      levelIds: [],
      playerIds,
      forgeBoards: null,
      resolvedSeed,
      startedAt: null,
      finishedAt: null,
      winnerId: null,
    };
    return { ok: true };
  }

  room.status = 'RACING';
  room.race = {
    gameMode,
    levelIds: buildStages(room, resolvedSeed),
    playerIds,
    forgeBoards: null,
    resolvedSeed,
    startedAt: now,
    finishedAt: null,
    winnerId: null,
  };
  return { ok: true };
}

function assignedForgeOwner(room, breaker, stageIndex = breaker.completedLevels) {
  const ids = room.race?.playerIds || room.players.map((p) => p.id);
  const idx = ids.indexOf(breaker.id);
  if (idx < 0 || ids.length === 0) return null;
  const ownerId = ids[(idx + 1 + Math.max(0, Math.floor(stageIndex) || 0)) % ids.length];
  return room.players.find((p) => p.id === ownerId) || null;
}

function finishRoom(room, now, winnerId) {
  const winner = room.players.find((p) => p.id === winnerId);
  room.status = 'FINISHED';
  room.race.winnerId = winnerId;
  room.race.finishedAt = now;
  if (winner) {
    winner.finishRank = 1;
    if (winner.finishMs == null && room.race.startedAt != null) {
      winner.finishMs = Math.max(0, now - room.race.startedAt);
    }
  }
  // Ensure a connected player holds host controls for rematch
  if (!room.players.some((p) => p.id === room.hostId && p.connected)) {
    const nextHost = room.players.find((p) => p.connected);
    if (nextHost) room.hostId = nextHost.id;
  }
  return true;
}

function maybeFinishRoom(room, now) {
  if (!room || room.status !== 'RACING' || !room.race) return false;
  const gm = room.race.gameMode || 'race';
  const connected = room.players.filter((p) => p.connected);
  const winnerByStandings = () => sortModeStandings(room.players, gm)[0]?.id || '';

  if (gm === 'race' || gm === 'target-hunt' || gm === 'invasion') {
    const finisher = room.players.find(
      (p) => p.completedLevels >= room.race.levelIds.length && room.race.levelIds.length > 0,
    );
    if (!finisher) return false;
    finisher.finishMs = Math.max(0, now - room.race.startedAt);
    return finishRoom(room, now, finisher.id);
  }
  if (gm === 'score-rush') {
    const total = room.race.levelIds.length;
    if (total === 0 || connected.length === 0) return false;
    if (!connected.every((p) => p.completedLevels >= total)) return false;
    return finishRoom(room, now, winnerByStandings());
  }
  if (gm === 'forge-duel') {
    const total = stageCountForRoom(room);
    if (total === 0 || connected.length === 0) return false;
    if (!connected.every((p) => p.completedLevels >= total)) return false;
    return finishRoom(room, now, winnerByStandings());
  }
  // gauntlet / endless-duel: furthest progress wins. Eliminated players can
  // still win on depth, so the run only ends when every connected player is
  // out — or (gauntlet only) someone clears the whole ladder.
  const anyConnected = connected.length > 0;
  if (gm === 'gauntlet') {
    const total = room.race.levelIds.length;
    if (total > 0 && room.players.some((p) => p.completedLevels >= total)) {
      return finishRoom(room, now, winnerByStandings());
    }
  }
  if (!anyConnected || !connected.every((p) => p.eliminated)) return false;
  return finishRoom(room, now, winnerByStandings());
}

export function recordAttemptResult(
  room,
  playerId,
  { stageIndex, outcome = 'cleared', score = 0, attemptsDelta = 1 } = {},
  now = Date.now(),
) {
  if (!room || room.status !== 'RACING' || !room.race) {
    return { ok: false, error: 'No active race.' };
  }
  const player = room.players.find((p) => p.id === playerId);
  if (!player) return { ok: false, error: 'Unknown player.' };
  if (outcome !== 'cleared' && outcome !== 'failed') {
    return { ok: false, error: 'Invalid outcome.' };
  }
  const idx = Math.floor(Number(stageIndex));
  if (!Number.isFinite(idx) || idx < 0) {
    return { ok: false, error: 'Invalid stage index.' };
  }
  if (player.eliminated || (player.finishRank !== null && player.finishRank !== undefined)) {
    return { ok: true, advanced: false, finishedRace: false, eliminated: Boolean(player.eliminated), player };
  }
  if (idx < player.completedLevels) {
    return { ok: true, advanced: false, finishedRace: false, eliminated: false, player };
  }
  if (idx !== player.completedLevels) {
    return { ok: false, error: 'Out-of-order stage report.' };
  }

  const gm = room.race.gameMode || 'race';
  const addAttempts = Math.max(1, Math.min(999, Math.floor(Number(attemptsDelta) || 1)));
  const elapsed = Math.max(0, now - room.race.startedAt);
  player.attempts += addAttempts;
  player.stageAttempts += addAttempts;
  player.score += Math.max(0, Math.min(10_000_000, Math.floor(Number(score) || 0)));

  let advanced = false;
  const advance = () => {
    player.completedLevels += 1;
    player.stageAttempts = 0;
    player.lastAdvanceMs = elapsed;
    advanced = true;
  };

  if (gm === 'forge-duel' && outcome === 'cleared') {
    player.score += forgeClearBonus(player.stageAttempts);
    advance();
  } else if (gm === 'score-rush') {
    advance(); // win or lose, the board is done (exactly one burst)
  } else if (gm === 'gauntlet') {
    if (outcome === 'cleared') {
      advance();
    } else {
      player.lives = Math.max(0, (player.lives ?? GAUNTLET_LIVES) - addAttempts);
      if (player.lives <= 0) {
        player.eliminated = true;
        player.lastAdvanceMs = elapsed;
      }
    }
  } else if (gm === 'endless-duel') {
    if (outcome === 'cleared') {
      advance();
    } else {
      player.eliminated = true;
      player.lastAdvanceMs = elapsed;
    }
  } else if (gm === 'forge-duel') {
    // failed: breaker keeps retrying until the attempt cap, then the board
    // counts as defended and the builder is paid.
    if (player.stageAttempts >= FORGE_MAX_ATTEMPTS) {
      const owner = assignedForgeOwner(room, player, idx);
      if (owner && owner.id !== player.id) owner.score += FORGE_DEFENSE_POINTS;
      advance();
    }
  } else {
    // race / target-hunt: only a clear advances.
    if (outcome === 'cleared') advance();
  }

  const finishedRace = maybeFinishRoom(room, now);
  return { ok: true, advanced, finishedRace, eliminated: Boolean(player.eliminated), player };
}

export function recordLevelCleared(
  room,
  playerId,
  { stageIndex, score = 0, attemptsDelta = 1 } = {},
  now = Date.now(),
) {
  return recordAttemptResult(room, playerId, { stageIndex, outcome: 'cleared', score, attemptsDelta }, now);
}

export function recordLevelFailed(
  room,
  playerId,
  { stageIndex, score = 0, attemptsDelta = 1 } = {},
  now = Date.now(),
) {
  return recordAttemptResult(room, playerId, { stageIndex, outcome: 'failed', score, attemptsDelta }, now);
}

function maybeStartForge(room, now = Date.now()) {
  if (!room || room.status !== 'FORGING' || !room.race) return false;
  const connected = room.players.filter((p) => p.connected);
  if (connected.length === 0 || !connected.every((p) => p.forgeSubmitted && p.forgeBoard)) return false;
  const boards = (room.race.playerIds || [])
    .map((pid) => room.players.find((p) => p.id === pid))
    .filter((p) => p && p.forgeBoard)
    .map((p) => ({
      ownerId: p.id,
      ownerName: p.name,
      burst: p.forgeBoard.burst,
      hpTotal: p.forgeBoard.hpTotal,
      rows: p.forgeBoard.rows.map((r) => [...r]),
    }));
  if (boards.length !== (room.race.playerIds || []).length) return false;
  room.race.forgeBoards = boards;
  room.race.startedAt = now;
  room.status = 'RACING';
  for (const p of room.players) p.stageAttempts = 0;
  return true;
}

export function submitForgeBoard(room, playerId, rows, now = Date.now()) {
  if (!room || room.status !== 'FORGING' || !room.race) {
    return { ok: false, error: 'Not in the forging phase.' };
  }
  const player = room.players.find((p) => p.id === playerId);
  if (!player) return { ok: false, error: 'Unknown player.' };
  const verdict = validateForgeBoard(rows);
  if (!verdict.ok) {
    return { ok: false, error: `Invalid board: ${verdict.errors.join(' ')}` };
  }
  player.forgeBoard = {
    rows: verdict.rows,
    burst: verdict.burst,
    hpTotal: verdict.hpTotal,
    ownerId: player.id,
    ownerName: player.name,
  };
  player.forgeSubmitted = true;
  const started = maybeStartForge(room, now);
  return { ok: true, started };
}

export function returnToLobby(room, playerId) {
  if (!room || (room.status !== 'FINISHED' && room.status !== 'RACING' && room.status !== 'FORGING')) {
    return { ok: false, error: 'Already in lobby.' };
  }
  if (playerId !== room.hostId) {
    return { ok: false, error: 'Only the host can return to the lobby.' };
  }
  room.status = 'LOBBY';
  room.race = null;
  room.players = room.players.filter((p) => p.connected);
  room.hostId = room.players[0]?.id ?? '';
  for (const p of room.players) {
    p.ready = p.id === room.hostId;
    resetPlayerRaceFields(p);
  }
  return { ok: true };
}

export function handlePlayerDisconnect(room, playerId, { explicitLeave = false } = {}) {
  if (!room) return { changed: false };
  const idx = room.players.findIndex((p) => p.id === playerId);
  if (idx === -1) return { changed: false };

  if (room.status === 'LOBBY' || room.status === 'FORGING') {
    room.players.splice(idx, 1);
    if (room.race && Array.isArray(room.race.playerIds)) {
      room.race.playerIds = room.race.playerIds.filter((id) => id !== playerId);
    }
    if (room.hostId === playerId) {
      room.hostId = room.players[0]?.id ?? '';
      if (room.players[0]) room.players[0].ready = true;
    }
    if (room.status === 'FORGING' && room.players.length === 0) {
      room.status = 'LOBBY';
      room.race = null;
    } else if (room.status === 'FORGING') {
      maybeStartForge(room);
    }
    return { changed: true };
  }

  const player = room.players[idx];
  player.connected = false;
  if (explicitLeave) {
    player.eliminated = true;
    player.reconnectToken = '';
  }

  if (room.status === 'RACING') maybeFinishRoom(room, Date.now());

  if (room.hostId === playerId && (room.status === 'FINISHED' || explicitLeave)) {
    const nextHost = room.players.find((p) => p.connected);
    if (nextHost) room.hostId = nextHost.id;
  }
  return { changed: true };
}
