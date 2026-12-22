// Cloudflare Worker + SQLite Durable Object backend for BALLLLLLLS! 1-4P Race.
import { DurableObject } from 'cloudflare:workers';
import { generateRoomCode, normalizeRoomCode, sanitizePlayerName } from '../src/net/protocol.js';
import {
  LEADERBOARD_LIMIT_DEFAULT,
  LEADERBOARD_LIMIT_MAX,
  LEADERBOARD_MAX_STORED,
  boardBaseId,
  isBetterScore,
  normalizeBoardKey,
  normalizePlayerId,
  rankAheadWhereClause,
  sqlOrderByForBoard,
  validateScoreSubmission,
} from '../src/net/leaderboardLogic.js';
import {
  createInitialRoom,
  handlePlayerDisconnect,
  isRoomActiveForCollision,
  joinRoomPlayer,
  recordAttemptResult,
  returnToLobby,
  stageCountForRoom,
  startRace,
  submitForgeBoard,
  toPublicRoom,
  updateLobbyConfig,
} from '../src/net/roomLogic.js';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

function jsonResponse(body, status = 200, { noStore = false } = {}) {
  const headers = { 'Content-Type': 'application/json', ...CORS_HEADERS };
  if (noStore) headers['Cache-Control'] = 'no-store';
  return new Response(JSON.stringify(body), { status, headers });
}

function makeId(prefix) {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return `${prefix}-${hex}`;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    if (url.pathname === '/health') {
      return jsonResponse({ ok: true, service: 'ballllllls-race' });
    }

    if (url.pathname === '/api/rooms' && request.method === 'POST') {
      for (let attempt = 0; attempt < 5; attempt++) {
        const roomCode = generateRoomCode();
        const stub = env.RACE_ROOMS.get(env.RACE_ROOMS.idFromName(roomCode));
        const res = await stub.fetch(`https://room.internal/init?code=${roomCode}`, {
          method: 'POST',
        });
        if (res.ok) {
          return jsonResponse({ roomCode }, 201);
        }
        if (res.status !== 409) {
          return jsonResponse({ error: 'Could not initialize room.' }, 500);
        }
      }
      return jsonResponse({ error: 'Could not allocate room code. Try again.' }, 503);
    }

    const roomMatch = url.pathname.match(/^\/api\/room\/([A-Za-z0-9]{4})$/);
    if (roomMatch) {
      const code = normalizeRoomCode(roomMatch[1]);
      if (!code) return jsonResponse({ error: 'Invalid room code.' }, 400);
      if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
        return jsonResponse({ error: 'Expected WebSocket upgrade.' }, 426);
      }
      const stub = env.RACE_ROOMS.get(env.RACE_ROOMS.idFromName(code));
      const fwdUrl = new URL(request.url);
      fwdUrl.pathname = '/ws';
      fwdUrl.searchParams.set('code', code);
      return stub.fetch(new Request(fwdUrl.toString(), request));
    }

    if (url.pathname === '/api/leaderboard' && (request.method === 'GET' || request.method === 'POST')) {
      const stub = env.LEADERBOARDS.get(env.LEADERBOARDS.idFromName('global'));
      const fwdUrl = new URL(request.url);
      fwdUrl.hostname = 'leaderboard.internal';
      fwdUrl.protocol = 'https:';
      fwdUrl.pathname = '/scores';
      const headers = new Headers(request.headers);
      headers.set('X-Client-IP', request.headers.get('CF-Connecting-IP') || '');
      return stub.fetch(new Request(fwdUrl.toString(), {
        method: request.method,
        headers,
        body: request.method === 'POST' ? request.body : undefined,
      }));
    }

    if (url.pathname === '/api/leaderboard/rename' && request.method === 'POST') {
      const stub = env.LEADERBOARDS.get(env.LEADERBOARDS.idFromName('global'));
      const headers = new Headers(request.headers);
      headers.set('X-Client-IP', request.headers.get('CF-Connecting-IP') || '');
      return stub.fetch(new Request('https://leaderboard.internal/rename', {
        method: 'POST',
        headers,
        body: request.body,
      }));
    }

    return jsonResponse({ error: 'Not found.' }, 404);
  },
};

export class RaceRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.room = null;
  }

  async loadRoom() {
    if (!this.room) {
      const saved = await this.ctx.storage.get('room');
      this.room = saved || null;
    }
    if (this.room) {
      this.syncConnectedFlags();
    }
    return this.room;
  }

  async saveRoom() {
    if (this.room) {
      await this.ctx.storage.put('room', this.room);
    }
  }

  syncConnectedFlags(excludeWs = null) {
    if (!this.room) return new Set();
    const connectedIds = new Set();
    for (const ws of this.ctx.getWebSockets()) {
      if (excludeWs && ws === excludeWs) continue;
      const att = ws.deserializeAttachment();
      if (att && att.playerId) connectedIds.add(att.playerId);
    }
    for (const p of this.room.players) {
      p.connected = connectedIds.has(p.id);
    }
    return connectedIds;
  }

  sendToSocket(ws, msg) {
    try {
      ws.send(JSON.stringify(msg));
    } catch {
      // Ignore closed sockets
    }
  }

  broadcast(msg) {
    const raw = JSON.stringify(msg);
    for (const ws of this.ctx.getWebSockets()) {
      try {
        ws.send(raw);
      } catch {
        // Ignore stale sockets
      }
    }
  }

  async fetch(request) {
    const url = new URL(request.url);

    if (url.pathname === '/init' && request.method === 'POST') {
      const code = normalizeRoomCode(url.searchParams.get('code') || '');
      if (!code) return jsonResponse({ error: 'Invalid room code.' }, 400);
      const existing = await this.loadRoom();
      if (isRoomActiveForCollision(existing)) {
        return jsonResponse({ error: 'Room code collision.' }, 409);
      }
      this.room = createInitialRoom(code);
      await this.saveRoom();
      return jsonResponse({ ok: true, roomCode: code });
    }

    if (url.pathname === '/ws') {
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      this.ctx.acceptWebSocket(server);
      return new Response(null, { status: 101, webSocket: client });
    }

    return jsonResponse({ error: 'Not found.' }, 404);
  }

  async webSocketMessage(ws, message) {
    if (typeof message !== 'string') return;
    let parsed;
    try {
      parsed = JSON.parse(message);
    } catch {
      this.sendToSocket(ws, { type: 'error', message: 'Invalid JSON message.' });
      return;
    }

    if (parsed.type === 'ping') {
      this.sendToSocket(ws, { type: 'pong', t: parsed.t, serverNow: Date.now() });
      return;
    }

    const room = await this.loadRoom();

    if (parsed.type === 'join') {
      const res = joinRoomPlayer(room, {
        name: parsed.name,
        reconnectToken: parsed.reconnectToken,
        makeId,
      });
      if (!res.ok) {
        this.sendToSocket(ws, { type: 'error', message: res.error });
        return;
      }
      ws.serializeAttachment({
        playerId: res.player.id,
        reconnectToken: res.player.reconnectToken,
      });
      this.syncConnectedFlags();
      await this.saveRoom();

      this.sendToSocket(ws, {
        type: 'welcome',
        playerId: res.player.id,
        reconnectToken: res.player.reconnectToken,
        roomCode: room.roomCode,
      });
      this.broadcast({ type: 'room_state', room: toPublicRoom(room) });
      return;
    }

    const att = ws.deserializeAttachment();
    if (!att || !att.playerId || !room) {
      this.sendToSocket(ws, { type: 'error', message: 'Not joined to a room.' });
      return;
    }

    if (parsed.type === 'update_lobby') {
      const res = updateLobbyConfig(room, att.playerId, parsed);
      if (!res.ok) {
        this.sendToSocket(ws, { type: 'error', message: res.error });
        return;
      }
      await this.saveRoom();
      this.broadcast({ type: 'room_state', room: toPublicRoom(room) });
      return;
    }

    if (parsed.type === 'start_race') {
      const res = startRace(room, att.playerId);
      if (!res.ok) {
        this.sendToSocket(ws, { type: 'error', message: res.error });
        return;
      }
      await this.saveRoom();
      this.broadcast({
        type: 'room_state',
        room: toPublicRoom(room),
        event: { kind: 'race_started' },
      });
      return;
    }

    if (parsed.type === 'level_cleared' || parsed.type === 'attempt_result') {
      const outcome = parsed.type === 'level_cleared' ? 'cleared' : (parsed.outcome === 'failed' ? 'failed' : 'cleared');
      const res = recordAttemptResult(room, att.playerId, {
        stageIndex: parsed.stageIndex,
        outcome,
        score: parsed.score,
        attemptsDelta: parsed.attemptsDelta,
      });
      if (!res.ok) {
        this.sendToSocket(ws, { type: 'error', message: res.error });
        return;
      }
      await this.saveRoom();
      this.broadcast({
        type: 'room_state',
        room: toPublicRoom(room),
        event: {
          kind: res.finishedRace ? 'race_finished' : res.eliminated ? 'player_eliminated' : res.advanced ? 'player_advance' : 'player_failed',
          playerId: att.playerId,
          playerName: res.player.name,
          color: res.player.color,
          outcome,
          eliminated: res.eliminated,
          lives: res.player.lives,
          completedLevels: res.player.completedLevels,
          totalLevels: stageCountForRoom(room),
        },
      });
      return;
    }

    if (parsed.type === 'submit_forge_board') {
      const res = submitForgeBoard(room, att.playerId, parsed.rows);
      if (!res.ok) {
        this.sendToSocket(ws, { type: 'error', message: res.error });
        return;
      }
      await this.saveRoom();
      this.broadcast({
        type: 'room_state',
        room: toPublicRoom(room),
        event: { kind: res.started ? 'forge_complete' : 'forge_submitted', playerId: att.playerId },
      });
      return;
    }

    if (parsed.type === 'return_to_lobby') {
      const res = returnToLobby(room, att.playerId);
      if (!res.ok) {
        this.sendToSocket(ws, { type: 'error', message: res.error });
        return;
      }
      await this.saveRoom();
      this.broadcast({ type: 'room_state', room: toPublicRoom(room) });
      return;
    }

    if (parsed.type === 'leave') {
      handlePlayerDisconnect(room, att.playerId, { explicitLeave: true });
      ws.serializeAttachment(null);
      await this.saveRoom();
      this.broadcast({ type: 'room_state', room: toPublicRoom(room) });
      try {
        ws.close(1000, 'Left room');
      } catch {
        // Ignore already-closed socket
      }
    }
  }

  async webSocketClose(ws) {
    const att = ws.deserializeAttachment();
    if (!att || !att.playerId) return;
    const room = await this.loadRoom();
    if (!room) return;
    const remainingConnected = this.syncConnectedFlags(ws);
    if (remainingConnected.has(att.playerId)) return;
    handlePlayerDisconnect(room, att.playerId, { explicitLeave: false });
    await this.saveRoom();
    this.broadcast({ type: 'room_state', room: toPublicRoom(room) });
  }

  async webSocketError(ws) {
    await this.webSocketClose(ws);
  }
}

const LB_MAX_BODY_BYTES = 4096;
const LB_RATE_WINDOW_MS = 60_000;
const LB_RATE_MAX_WRITES = 15;

function toPublicEntry(row, rank, selfPlayerId) {
  return {
    rank,
    name: row.name,
    score: Number(row.score) || 0,
    depth: Number(row.depth) || 0,
    clears: Number(row.clears) || 0,
    stars: Number(row.stars) || 0,
    updatedAt: Number(row.updated_at) || 0,
    isSelf: Boolean(selfPlayerId && row.player_id === selfPlayerId),
  };
}

export class Leaderboard extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.rateHits = new Map();
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS scores (
        board TEXT NOT NULL,
        player_id TEXT NOT NULL,
        name TEXT NOT NULL,
        score INTEGER NOT NULL DEFAULT 0,
        depth INTEGER NOT NULL DEFAULT 0,
        clears INTEGER NOT NULL DEFAULT 0,
        stars INTEGER NOT NULL DEFAULT 0,
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (board, player_id)
      );
      CREATE INDEX IF NOT EXISTS idx_scores_score
        ON scores (board, score DESC, clears DESC, updated_at ASC);
      CREATE INDEX IF NOT EXISTS idx_scores_depth
        ON scores (board, depth DESC, score DESC, updated_at ASC);
      CREATE INDEX IF NOT EXISTS idx_scores_clears
        ON scores (board, clears DESC, score DESC, updated_at ASC);
    `);
  }

  checkRateLimit(key) {
    const now = Date.now();
    const cutoff = now - LB_RATE_WINDOW_MS;
    if (this.rateHits.size > 500) {
      for (const [k, hits] of this.rateHits) {
        const recent = hits.filter((t) => t > cutoff);
        if (recent.length === 0) this.rateHits.delete(k);
        else this.rateHits.set(k, recent);
      }
    }
    const list = (this.rateHits.get(key) || []).filter((t) => t > cutoff);
    if (list.length >= LB_RATE_MAX_WRITES) {
      this.rateHits.set(key, list);
      return false;
    }
    list.push(now);
    this.rateHits.set(key, list);
    return true;
  }

  async readJsonBody(request) {
    const text = await request.text();
    if (text.length > LB_MAX_BODY_BYTES) {
      return { ok: false, error: 'Request body too large.' };
    }
    try {
      return { ok: true, body: JSON.parse(text) };
    } catch {
      return { ok: false, error: 'Invalid JSON body.' };
    }
  }

  computeRank(board, baseBoard, row) {
    const ahead = rankAheadWhereClause(baseBoard, row);
    const res = this.sql.exec(
      `SELECT COUNT(*) AS cnt FROM scores WHERE board = ? AND ${ahead.sql}`,
      board,
      ...ahead.params,
    ).one();
    return (Number(res?.cnt) || 0) + 1;
  }

  countBoard(board) {
    const res = this.sql.exec(
      'SELECT COUNT(*) AS cnt FROM scores WHERE board = ?',
      board,
    ).one();
    return Number(res?.cnt) || 0;
  }

  pruneBoard(board, baseBoard) {
    const total = this.countBoard(board);
    if (total <= LEADERBOARD_MAX_STORED) return;
    const orderBy = sqlOrderByForBoard(baseBoard);
    this.sql.exec(
      `DELETE FROM scores
       WHERE board = ?
         AND player_id NOT IN (
           SELECT player_id FROM scores
           WHERE board = ?
           ORDER BY ${orderBy}
           LIMIT ?
         )`,
      board,
      board,
      LEADERBOARD_MAX_STORED,
    );
  }

  async fetch(request) {
    const url = new URL(request.url);
    const clientIp = (request.headers.get('X-Client-IP') || '').trim();

    if (url.pathname === '/scores' && request.method === 'GET') {
      const rawBoard = url.searchParams.get('board') || 'endless';
      const board = normalizeBoardKey(rawBoard);
      if (!board) {
        return jsonResponse({ error: 'Unknown leaderboard board.' }, 400, { noStore: true });
      }
      const baseBoard = boardBaseId(board);
      const rawLimit = Math.floor(Number(url.searchParams.get('limit')) || LEADERBOARD_LIMIT_DEFAULT);
      const limit = Math.max(1, Math.min(LEADERBOARD_LIMIT_MAX, rawLimit));
      const playerId = normalizePlayerId(url.searchParams.get('playerId') || '');
      const orderBy = sqlOrderByForBoard(baseBoard);

      const rows = this.sql.exec(
        `SELECT player_id, name, score, depth, clears, stars, updated_at
         FROM scores
         WHERE board = ?
         ORDER BY ${orderBy}
         LIMIT ?`,
        board,
        limit,
      ).toArray();

      const totalPlayers = this.countBoard(board);
      const entries = rows.map((row, idx) => toPublicEntry(row, idx + 1, playerId));

      let playerEntry = null;
      if (playerId) {
        const selfRow = this.sql.exec(
          `SELECT player_id, name, score, depth, clears, stars, updated_at
           FROM scores
           WHERE board = ? AND player_id = ?`,
          board,
          playerId,
        ).toArray()[0];
        if (selfRow) {
          const rank = this.computeRank(board, baseBoard, selfRow);
          playerEntry = toPublicEntry(selfRow, rank, playerId);
        }
      }

      return jsonResponse({
        ok: true,
        board,
        baseBoard,
        totalPlayers,
        entries,
        playerEntry,
      }, 200, { noStore: true });
    }

    if (url.pathname === '/scores' && request.method === 'POST') {
      const parsed = await this.readJsonBody(request);
      if (!parsed.ok) {
        return jsonResponse({ error: parsed.error }, 400, { noStore: true });
      }
      const validation = validateScoreSubmission(parsed.body, Date.now());
      if (!validation.ok) {
        return jsonResponse({ error: validation.error }, 400, { noStore: true });
      }
      const { entry } = validation;
      const rateKey = clientIp || entry.playerId;
      if (!this.checkRateLimit(rateKey)) {
        return jsonResponse({ error: 'Too many score submissions. Please wait a minute.' }, 429, { noStore: true });
      }

      const existing = this.sql.exec(
        `SELECT player_id, name, score, depth, clears, stars, updated_at
         FROM scores
         WHERE board = ? AND player_id = ?`,
        entry.board,
        entry.playerId,
      ).toArray()[0];

      let improved = false;
      if (!existing || isBetterScore(entry.baseBoard, entry, existing)) {
        this.sql.exec(
          `INSERT OR REPLACE INTO scores (board, player_id, name, score, depth, clears, stars, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          entry.board,
          entry.playerId,
          entry.name,
          entry.score,
          entry.depth,
          entry.clears,
          entry.stars,
          entry.updatedAt,
        );
        improved = true;
      } else if (existing.name !== entry.name) {
        this.sql.exec(
          'UPDATE scores SET name = ? WHERE board = ? AND player_id = ?',
          entry.name,
          entry.board,
          entry.playerId,
        );
      }

      this.pruneBoard(entry.board, entry.baseBoard);

      const savedRow = this.sql.exec(
        `SELECT player_id, name, score, depth, clears, stars, updated_at
         FROM scores
         WHERE board = ? AND player_id = ?`,
        entry.board,
        entry.playerId,
      ).toArray()[0];

      const totalPlayers = this.countBoard(entry.board);
      const rank = savedRow ? this.computeRank(entry.board, entry.baseBoard, savedRow) : null;

      return jsonResponse({
        ok: true,
        board: entry.board,
        improved,
        rank,
        totalPlayers,
        entry: savedRow ? toPublicEntry(savedRow, rank, entry.playerId) : null,
      }, 200, { noStore: true });
    }

    if (url.pathname === '/rename' && request.method === 'POST') {
      const parsed = await this.readJsonBody(request);
      if (!parsed.ok) {
        return jsonResponse({ error: parsed.error }, 400, { noStore: true });
      }
      const playerId = normalizePlayerId(parsed.body?.playerId);
      if (!playerId) {
        return jsonResponse({ error: 'Invalid player id.' }, 400, { noStore: true });
      }
      const rateKey = clientIp || playerId;
      if (!this.checkRateLimit(rateKey)) {
        return jsonResponse({ error: 'Too many requests. Please wait a minute.' }, 429, { noStore: true });
      }
      const name = sanitizePlayerName(parsed.body?.name, 'Player');
      this.sql.exec('UPDATE scores SET name = ? WHERE player_id = ?', name, playerId);
      return jsonResponse({ ok: true, name }, 200, { noStore: true });
    }

    return jsonResponse({ error: 'Not found.' }, 404, { noStore: true });
  }
}
