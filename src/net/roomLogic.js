// Pure multiplayer race room state machine (directly unit-testable with node:test).
import {
  COURSE_MODES,
  DEFAULT_RACE_LEVELS,
  MAX_RACE_LEVELS,
  MAX_ROOM_PLAYERS,
  MIN_RACE_LEVELS,
  PLAYER_COLORS,
  TOTAL_CAMPAIGN_LEVELS,
  buildRaceLevelIds,
  hashSeedString,
  sanitizePlayerName,
} from './protocol.js';

export const ROOM_STALE_MS = 6 * 60 * 60 * 1000;

export function createInitialRoom(roomCode, now = Date.now()) {
  return {
    roomCode,
    initialized: true,
    createdAt: now,
    status: 'LOBBY', // 'LOBBY' | 'RACING' | 'FINISHED'
    hostId: '',
    config: {
      levelCount: DEFAULT_RACE_LEVELS,
      courseMode: 'campaign',
      startLevel: 1,
      seedRaw: '',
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

export function toPublicRoom(room, serverNow = Date.now()) {
  const elapsedMs = room.race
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
          levelIds: [...room.race.levelIds],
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
      score: p.score || 0,
      lastAdvanceMs: p.lastAdvanceMs || 0,
      finishMs: p.finishMs ?? null,
      finishRank: p.finishRank ?? null,
    })),
  };
}

function resetPlayerRaceFields(player) {
  player.completedLevels = 0;
  player.attempts = 0;
  player.score = 0;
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
    score: 0,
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
  }

  return { ok: true };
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
  const levelIds = buildRaceLevelIds({ ...room.config, seed: resolvedSeed });

  for (const p of room.players) resetPlayerRaceFields(p);
  room.status = 'RACING';
  room.race = {
    levelIds,
    resolvedSeed,
    startedAt: now,
    finishedAt: null,
    winnerId: null,
  };
  return { ok: true };
}

export function recordLevelCleared(
  room,
  playerId,
  { stageIndex, score = 0, attemptsDelta = 1 } = {},
  now = Date.now(),
) {
  if (!room || room.status !== 'RACING' || !room.race) {
    return { ok: false, error: 'No active race.' };
  }
  const player = room.players.find((p) => p.id === playerId);
  if (!player) return { ok: false, error: 'Unknown player.' };

  const idx = Math.floor(Number(stageIndex));
  if (!Number.isFinite(idx) || idx < 0) {
    return { ok: false, error: 'Invalid stage index.' };
  }
  if (idx < player.completedLevels) {
    return { ok: true, advanced: false, finishedRace: false, player };
  }
  if (idx !== player.completedLevels) {
    return { ok: false, error: 'Out-of-order stage report.' };
  }

  player.completedLevels += 1;
  player.score += Math.max(0, Math.min(10_000_000, Math.floor(Number(score) || 0)));
  player.attempts += Math.max(1, Math.min(999, Math.floor(Number(attemptsDelta) || 1)));
  const elapsed = Math.max(0, now - room.race.startedAt);
  player.lastAdvanceMs = elapsed;

  if (player.completedLevels >= room.race.levelIds.length) {
    player.finishMs = elapsed;
    player.finishRank = 1;
    room.race.winnerId = player.id;
    room.race.finishedAt = now;
    room.status = 'FINISHED';
    // Ensure a connected player holds host controls for rematch
    if (!room.players.some((p) => p.id === room.hostId && p.connected)) {
      const nextHost = room.players.find((p) => p.connected);
      if (nextHost) room.hostId = nextHost.id;
    }
    return { ok: true, advanced: true, finishedRace: true, player };
  }

  return { ok: true, advanced: true, finishedRace: false, player };
}

export function returnToLobby(room, playerId) {
  if (!room || (room.status !== 'FINISHED' && room.status !== 'RACING')) {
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

  if (room.status === 'LOBBY') {
    room.players.splice(idx, 1);
    if (room.hostId === playerId) {
      room.hostId = room.players[0]?.id ?? '';
      if (room.players[0]) room.players[0].ready = true;
    }
    return { changed: true };
  }

  const player = room.players[idx];
  player.connected = false;
  if (explicitLeave) player.reconnectToken = '';

  if (room.hostId === playerId && (room.status === 'FINISHED' || explicitLeave)) {
    const nextHost = room.players.find((p) => p.connected);
    if (nextHost) room.hostId = nextHost.id;
  }
  return { changed: true };
}
