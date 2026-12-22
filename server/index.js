// Cloudflare Worker + SQLite Durable Object backend for BALLLLLLLS! 1-4P Race.
import { DurableObject } from 'cloudflare:workers';
import { generateRoomCode, normalizeRoomCode } from '../src/net/protocol.js';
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

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
  });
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
