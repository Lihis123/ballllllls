// Browser WebSocket + REST client for BALLLLLLLS! 1-4P Multiplayer Race.
import {
  DEFAULT_RACE_SERVER_URL,
  normalizeRoomCode,
  sanitizePlayerName,
} from './protocol.js';

const SESSION_KEY_PREFIX = 'bbb_race_session_';
const SERVER_OVERRIDE_KEY = 'bbb_race_server';

export function resolveRaceServerUrl() {
  if (typeof window === 'undefined') return DEFAULT_RACE_SERVER_URL;
  try {
    const params = new URLSearchParams(window.location.search);
    const queryOverride = params.get('server')?.trim();
    if (queryOverride) return queryOverride.replace(/\/+$/, '');
  } catch {}
  try {
    const saved = localStorage.getItem(SERVER_OVERRIDE_KEY)?.trim();
    if (saved) return saved.replace(/\/+$/, '');
  } catch {}
  return DEFAULT_RACE_SERVER_URL;
}

export function setSavedRaceServerUrl(url) {
  try {
    const clean = (url || '').trim().replace(/\/+$/, '');
    if (!clean || clean === DEFAULT_RACE_SERVER_URL) {
      localStorage.removeItem(SERVER_OVERRIDE_KEY);
    } else {
      localStorage.setItem(SERVER_OVERRIDE_KEY, clean);
    }
  } catch {}
}

function toWsUrl(httpUrl) {
  if (httpUrl.startsWith('https://')) return `wss://${httpUrl.slice('https://'.length)}`;
  if (httpUrl.startsWith('http://')) return `ws://${httpUrl.slice('http://'.length)}`;
  return httpUrl;
}

export class RaceClient {
  constructor(callbacks = {}) {
    this.callbacks = callbacks;
    this.serverUrl = resolveRaceServerUrl();
    this.ws = null;
    this.roomCode = null;
    this.playerId = null;
    this.reconnectToken = null;
    this.lastName = 'Player';
    this.rttMs = 0;
    this.clockOffsetMs = 0;
    this.connected = false;
    this.pingTimer = null;
    this.pingSentAt = 0;
    this.reconnectAttempts = 0;
    this.reconnectTimer = null;
    this.intentionalClose = false;
    this.pendingReports = [];
  }

  getServerUrl() {
    return this.serverUrl;
  }

  setServerUrl(url) {
    const clean = (url || '').trim().replace(/\/+$/, '') || DEFAULT_RACE_SERVER_URL;
    this.serverUrl = clean;
    setSavedRaceServerUrl(clean);
  }

  isConnected() {
    return this.connected && this.ws?.readyState === WebSocket.OPEN;
  }

  getServerNow() {
    return Date.now() + this.clockOffsetMs;
  }

  async createRoom(name) {
    const url = this.serverUrl || DEFAULT_RACE_SERVER_URL;
    const res = await fetch(`${url}/api/rooms`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    });
    if (!res.ok) {
      throw new Error(`Could not create room (HTTP ${res.status}).`);
    }
    const data = await res.json();
    const code = normalizeRoomCode(data?.roomCode);
    if (!code) {
      throw new Error('Server returned an invalid room code.');
    }
    await this.joinRoom(code, name);
    return code;
  }

  async joinRoom(rawCode, name) {
    const code = normalizeRoomCode(rawCode);
    if (!code) {
      throw new Error('Room code must be 4 letters or numbers.');
    }

    this.disconnect(false);
    this.intentionalClose = false;
    this.pendingReports.length = 0;
    this.roomCode = code;
    this.lastName = sanitizePlayerName(name);
    this.reconnectToken = null;

    try {
      const saved = sessionStorage.getItem(SESSION_KEY_PREFIX + code);
      if (saved) this.reconnectToken = saved;
    } catch {}

    await this.openSocket(code);
  }

  openSocket(code) {
    return new Promise((resolve, reject) => {
      const base = this.serverUrl || DEFAULT_RACE_SERVER_URL;
      const wsUrl = `${toWsUrl(base)}/api/room/${code}`;
      let settled = false;
      let ws;
      try {
        ws = new WebSocket(wsUrl);
      } catch {
        reject(new Error('Invalid server URL.'));
        return;
      }
      this.ws = ws;

      const timeout = window.setTimeout(() => {
        if (!settled) {
          settled = true;
          try { ws.close(); } catch {}
          reject(new Error('Connection timed out. Check the server URL and try again.'));
        }
      }, 10000);

      ws.addEventListener('open', () => {
        window.clearTimeout(timeout);
        this.connected = true;
        this.reconnectAttempts = 0;
        this.send({
          type: 'join',
          name: this.lastName,
          reconnectToken: this.reconnectToken || undefined,
        });
        this.startPingLoop();
        if (!settled) {
          settled = true;
          resolve();
        }
      });

      ws.addEventListener('message', (event) => {
        if (typeof event.data !== 'string') return;
        let msg;
        try {
          msg = JSON.parse(event.data);
        } catch {
          return;
        }
        this.handleMessage(msg);
      });

      ws.addEventListener('error', () => {
        if (!settled) {
          window.clearTimeout(timeout);
          settled = true;
          reject(new Error('Could not connect to race server.'));
        }
      });

      ws.addEventListener('close', () => {
        window.clearTimeout(timeout);
        this.connected = false;
        this.stopPingLoop();
        if (this.ws === ws) this.ws = null;
        if (!this.intentionalClose && this.roomCode && this.reconnectAttempts < 5) {
          const delay = Math.min(4000, 600 * Math.pow(1.6, this.reconnectAttempts));
          this.reconnectAttempts += 1;
          this.callbacks.onReconnecting?.(this.roomCode, this.reconnectAttempts);
          this.reconnectTimer = window.setTimeout(() => {
            if (!this.intentionalClose && this.roomCode) {
              this.openSocket(this.roomCode).catch(() => {});
            }
          }, delay);
        } else if (!this.intentionalClose) {
          this.callbacks.onDisconnect?.('Connection lost.');
        }
      });
    });
  }

  handleMessage(msg) {
    switch (msg.type) {
      case 'welcome':
        this.playerId = msg.playerId;
        this.reconnectToken = msg.reconnectToken;
        this.roomCode = msg.roomCode;
        try {
          sessionStorage.setItem(SESSION_KEY_PREFIX + msg.roomCode, msg.reconnectToken);
        } catch {}
        this.callbacks.onWelcome?.(msg.playerId, msg.roomCode);
        this.flushPendingReports();
        break;
      case 'room_state':
        if (msg.room && Number.isFinite(msg.room.serverNow)) {
          this.clockOffsetMs = msg.room.serverNow - Date.now();
        }
        this.callbacks.onRoomState?.(msg.room, msg.event || null);
        break;
      case 'pong':
        this.rttMs = Math.max(0, Math.round(performance.now() - this.pingSentAt));
        if (Number.isFinite(msg.serverNow)) {
          this.clockOffsetMs = msg.serverNow - Date.now();
        }
        this.callbacks.onPingUpdate?.(this.rttMs);
        break;
      case 'spectate':
        this.callbacks.onSpectate?.(msg.fromPlayerId, msg.fromName, msg.data);
        break;
      case 'error':
        this.callbacks.onError?.(msg.message || 'Server error.');
        break;
    }
  }

  startPingLoop() {
    this.stopPingLoop();
    const sendPing = () => {
      if (!this.isConnected()) return;
      this.pingSentAt = performance.now();
      this.send({ type: 'ping', t: Date.now() });
    };
    sendPing();
    this.pingTimer = window.setInterval(sendPing, 5000);
  }

  stopPingLoop() {
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  send(msg) {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  }

  sendReliable(msg) {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    } else if (this.roomCode && !this.intentionalClose) {
      this.pendingReports.push(msg);
    }
  }

  flushPendingReports() {
    if (!this.pendingReports.length || this.ws?.readyState !== WebSocket.OPEN) return;
    const queued = this.pendingReports.splice(0, this.pendingReports.length);
    for (const msg of queued) {
      this.ws.send(JSON.stringify(msg));
    }
  }

  updateLobby(patch) {
    if (patch.name !== undefined) this.lastName = sanitizePlayerName(patch.name);
    this.send({ type: 'update_lobby', ...patch });
  }

  startRace() {
    this.pendingReports.length = 0;
    this.send({ type: 'start_race' });
  }

  reportLevelCleared({ stageIndex, score, attemptsDelta }) {
    this.sendReliable({ type: 'level_cleared', stageIndex, score, attemptsDelta });
  }

  reportAttempt({ stageIndex, outcome, score, attemptsDelta }) {
    this.sendReliable({ type: 'attempt_result', stageIndex, outcome, score, attemptsDelta });
  }

  submitForgeBoard(rows) {
    this.send({ type: 'submit_forge_board', rows });
  }

  sendSpectate(data) {
    this.send({ type: 'spectate', data });
  }

  returnToLobby() {
    this.pendingReports.length = 0;
    this.send({ type: 'return_to_lobby' });
  }

  leaveRoom() {
    this.pendingReports.length = 0;
    if (this.isConnected()) {
      this.send({ type: 'leave' });
    }
    this.disconnect(true);
  }

  disconnect(clearSession = true) {
    this.intentionalClose = true;
    this.connected = false;
    this.stopPingLoop();
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      try { this.ws.close(); } catch {}
      this.ws = null;
    }
    if (clearSession) {
      this.pendingReports.length = 0;
    }
    if (clearSession && this.roomCode) {
      try {
        sessionStorage.removeItem(SESSION_KEY_PREFIX + this.roomCode);
      } catch {}
      this.roomCode = null;
      this.playerId = null;
      this.reconnectToken = null;
    }
  }
}
