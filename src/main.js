// BALLLLLLLS! — browser renderer, input, audio, UI.
// Engine (engine.js) is pure logic; everything here is presentation only.
import { BLOCKS, BLOCK_MAP, FAMILIES } from './blocks.js';
import { LEVELS, levelById, generateEndless } from './levels.js';
import {
  createSimulation, launch, stepSimulation, previewTrajectory, remainingDestructible, remainingTargets,
  FIELD_W, FIELD_H, CELL, GRID_TOP, BALL_R, SHOOTER, clamp, MAX_AIM_DEG,
} from './engine.js';
import { BALL_TYPES, BALL_MAP, sanitizeAllocation, allocationCost, fillStandard, presetAllocation, PRESETS } from './balls.js';
import {
  SCORE_RUSH_CLEAR_BONUS, GAUNTLET_LIVES, GAUNTLET_DEFAULT_BUDGET_PCT,
  targetLevelFor, gauntletLevelFor, dailySeed, endlessSeedFor, buildSoloStages, scoreForStage,
  FORGE_COLS, FORGE_ROWS, FORGE_HP_BUDGET, FORGE_MAX_ATTEMPTS, FORGE_PALETTE, FORGE_OBJECTIVES,
  emptyForgeRows, validateForgeBoard, forgeRowsToLevel,
} from './modes.js';
import { RaceClient, resolveRaceServerUrl } from './net/client.js';
import {
  BOARD_META,
  boardBaseId,
  dailyBoardKey,
  formatDailyBoardDate,
  formatLeaderboardMetric,
} from './net/leaderboardLogic.js';
import {
  fetchLeaderboard,
  flushPendingSubmissions,
  renameLeaderboardPlayer,
  submitLeaderboardScore,
} from './net/leaderboardClient.js';
import {
  DEFAULT_RACE_SERVER_URL, PUBLIC_GAME_URL, GAME_MODES, GAME_MODE_LABELS, formatRaceTime, formatRaceTimePrecise,
  normalizeRoomCode, sanitizePlayerName, sortModeStandings, sortRaceStandings,
} from './net/protocol.js';
import { renderQrSvg } from './qr.js';
import { playRaceFinishAnimation, closeRaceFinishDialog, wireRaceFinishDialog } from './raceFinishAnim.js';

const $ = id => document.getElementById(id);
const canvas = $('game'), ctx = canvas.getContext('2d');

// ---------------- storage ----------------
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};
const progress = Object.assign({ unlocked: 1, stars: {}, scores: {} }, store.get('bbb_progress', {}));
const settings = Object.assign({ sound: true, speedIdx: 0, loadout: null, playerName: '' }, store.get('bbb_settings', {}));
// Player's saved ball mix (allocation counts). Empty = all-Standard burst.
let uiAllocation = sanitizeAllocation(settings.loadout);
const SPEEDS = [1, 2, 4];
function saveProgress() { store.set('bbb_progress', progress); }
function saveSettings() { store.set('bbb_settings', settings); }

// ---------------- audio (synthesized, no assets) ----------------
const AudioSys = {
  ctx: null, master: null, lastHit: 0,
  ensure() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain(); this.master.gain.value = 0.5;
      this.master.connect(this.ctx.destination);
      SampleBank.init();
    } catch {}
  },
  tone(freq, dur = 0.12, type = 'sine', vol = 0.3, slideTo = null, delay = 0) {
    if (!settings.sound || !this.ctx) return;
    const t = this.ctx.currentTime + delay;
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(slideTo, 1), t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(this.master); o.start(t); o.stop(t + dur + 0.02);
  },
  noise(dur = 0.4, vol = 0.5, freq = 800, delay = 0) {
    if (!settings.sound || !this.ctx) return;
    const t = this.ctx.currentTime + delay;
    const len = Math.floor(this.ctx.sampleRate * dur);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = this.ctx.createBufferSource(); src.buffer = buf;
    const f = this.ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = freq;
    const g = this.ctx.createGain(); g.gain.value = vol;
    src.connect(f).connect(g).connect(this.master); src.start(t);
  },
  hit(combo = 1) {
    const now = performance.now(); if (now - this.lastHit < 35) return; this.lastHit = now;
    if (SampleBank.play('hit', 0.4, 0.9 + Math.min(combo, 12) * 0.04)) return;
    this.tone(320 + Math.min(combo, 12) * 45, 0.06, 'square', 0.10);
  },
  death(combo = 1) { this.tone(520 + Math.min(combo, 12) * 40, 0.12, 'triangle', 0.22, 980); },
  explosion(big = false) { if (SampleBank.play('explosion', big ? 0.9 : 0.7, big ? 0.82 : 1)) return; this.noise(big ? 0.7 : 0.4, big ? 0.7 : 0.45, big ? 500 : 900); this.tone(90, 0.35, 'sine', 0.5, 40); },
  launchSnd() { if (SampleBank.play('launch', 0.65)) return; this.noise(0.25, 0.25, 2400); this.tone(220, 0.3, 'sawtooth', 0.12, 660); },
  portalSnd() { if (SampleBank.play('portal', 0.55)) return; this.tone(880, 0.25, 'sine', 0.2, 1760); },
  splitSnd() { this.tone(660, 0.1, 'triangle', 0.18); this.tone(990, 0.12, 'triangle', 0.16, null, 0.05); },
  gateSnd() { this.tone(740, 0.09, 'sine', 0.14); },
  unlockSnd() { [660, 880, 1320].forEach((f, i) => this.tone(f, 0.16, 'triangle', 0.2, null, i * 0.07)); },
  winSnd() { if (SampleBank.play('win', 0.7)) return; [523, 659, 784, 1046, 1318].forEach((f, i) => this.tone(f, 0.3, 'triangle', 0.25, null, i * 0.11)); },
  raceWinSnd() { if (SampleBank.play('raceWin', 0.8)) return; this.winSnd(); },
  raceLoseSnd() { if (SampleBank.play('raceLose', 0.75)) return; [392, 349, 311, 261].forEach((f, i) => this.tone(f, 0.32, 'sawtooth', 0.16, f * 0.88, i * 0.17)); },
  failSnd() { [392, 330, 262, 196].forEach((f, i) => this.tone(f, 0.35, 'sawtooth', 0.14, null, i * 0.16)); },
  clang() { this.tone(180, 0.08, 'square', 0.12); },
};

// Generated audio samples (AssetGen factory) with synthesized fallbacks above.
const SFX_URLS = {
  explosion: 'assets/audio/explosion.mp3',
  launch: 'assets/audio/launch.mp3',
  portal: 'assets/audio/portal.mp3',
  hit: 'assets/audio/hit.mp3',
  win: 'assets/audio/win.mp3',
  raceWin: 'assets/audio/race-win.mp3',
  raceLose: 'assets/audio/race-lose.mp3',
};
const SampleBank = {
  buffers: {}, musicBuffer: null, musicSrc: null, initStarted: false,
  async load(url) {
    try {
      const r = await fetch(url);
      if (!r.ok) return null;
      return await AudioSys.ctx.decodeAudioData(await r.arrayBuffer());
    } catch { return null; }
  },
  async init() {
    if (this.initStarted || !AudioSys.ctx) return;
    this.initStarted = true;
    for (const [k, u] of Object.entries(SFX_URLS)) this.buffers[k] = await this.load(u);
    this.musicBuffer = await this.load('assets/audio/music.mp3');
    if (settings.sound) this.startMusic();
  },
  play(key, vol = 0.5, rate = 1) {
    if (!settings.sound || !AudioSys.ctx) return false;
    const b = this.buffers[key];
    if (!b) return false;
    try {
      const src = AudioSys.ctx.createBufferSource();
      src.buffer = b; src.playbackRate.value = rate;
      const g = AudioSys.ctx.createGain(); g.gain.value = vol;
      src.connect(g).connect(AudioSys.master); src.start();
      return true;
    } catch { return false; }
  },
  startMusic() {
    if (!this.musicBuffer || this.musicSrc || !settings.sound || !AudioSys.ctx) return;
    try {
      const src = AudioSys.ctx.createBufferSource();
      src.buffer = this.musicBuffer; src.loop = true;
      const g = AudioSys.ctx.createGain(); g.gain.value = 0.3;
      src.connect(g).connect(AudioSys.master); src.start();
      this.musicSrc = { src, g };
    } catch {}
  },
  stopMusic() {
    if (this.musicSrc) { try { this.musicSrc.src.stop(); } catch {} this.musicSrc = null; }
  },
};

// ---------------- canvas / view ----------------
let view = { scale: 1, ox: 0, oy: 0, w: 0, h: 0, bw: 0, bh: 0 };
function resize() {
  const r = canvas.parentElement.getBoundingClientRect();
  if (r.width < 1 || r.height < 1) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const bw = Math.max(1, Math.round(r.width * dpr));
  const bh = Math.max(1, Math.round(r.height * dpr));
  if (bw !== view.bw || bh !== view.bh || dpr !== view.dpr) {
    canvas.width = bw; canvas.height = bh;
    view.bw = bw; view.bh = bh;
  }
  view.w = r.width; view.h = r.height; view.dpr = dpr;
  // Uniform scale, centred on both axes: the field always keeps its true
  // FIELD_W×FIELD_H aspect (symmetric letterbox), never a non-uniform stretch.
  view.scale = Math.min(r.width / FIELD_W, r.height / FIELD_H);
  view.ox = (r.width - FIELD_W * view.scale) / 2;
  view.oy = (r.height - FIELD_H * view.scale) / 2;
}
window.addEventListener('resize', resize);
// #stage also changes size whenever HUD/loadout/controls/race-bar toggle —
// without this the backing store keeps the (taller, menu-state) size and the
// field gets squashed into the smaller in-game stage.
if ('ResizeObserver' in window) new ResizeObserver(resize).observe(canvas.parentElement);
const toLogical = (clientX, clientY) => {
  const r = canvas.getBoundingClientRect();
  return { x: (clientX - r.left - view.ox) / view.scale, y: (clientY - r.top - view.oy) / view.scale };
};

const bgImg = new Image();
bgImg.src = 'assets/bg-nebula.png';

// Blender-rendered tile sprites (tools/blender_blocks.py): beveled slabs with
// lit top faces. FRONT_RECT = front-face bounds in the 288px sprite, so the
// sprite maps exactly onto the logical tile rect (icon/badges overlay here).
const SPRITE_RES = 288;
const SPRITE_FRONT = { x0: 52, y0: 86, x1: 236, y1: 273 };
const blockSprites = {};
for (let id = 1; id <= 100; id++) {
  if (id >= 41 && id <= 60) continue; // portals/gates: animated vector draws
  const img = new Image();
  img.src = `assets/blocks/block-${String(id).padStart(3, '0')}.png`;
  blockSprites[id] = img;
}
// Blender-rendered shooter turret (tools/blender_shooter.py), points up-screen.
const shooterImg = new Image();
shooterImg.src = 'assets/shooter.png';
// AssetGen-generated sprites: fiery orb projectile + cartoon explosion flash.
const orbImg = new Image(); orbImg.src = 'assets/orb-ball.png';
const explosionImg = new Image(); explosionImg.src = 'assets/explosion.png';
let flashes = []; // {x,y,life,maxLife,rot,size} explosion sprite flashes
const SHOOTER_PIVOT = { x: 256, y: 268 };
const SHOOTER_RES = 512;
const stars = Array.from({ length: 110 }, () => ({
  x: Math.random() * FIELD_W, y: Math.random() * FIELD_H,
  r: Math.random() * 1.8 + 0.4, p: Math.random() * Math.PI * 2,
}));

// ---------------- effects ----------------
let particles = [], rings = [], floaters = [], zapLines = [];
let shake = 0, recoil = 0;
function burstFx(x, y, color, n = 12, speed = 260, life = 0.55, size = 4) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, sp = speed * (0.3 + Math.random() * 0.7);
    particles.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: life * (0.5 + Math.random() * 0.8), maxLife: life, color, size: size * (0.5 + Math.random()) });
  }
  if (particles.length > 900) particles.splice(0, particles.length - 900);
}
function ringFx(x, y, r, color, life = 0.45) { rings.push({ x, y, r, life, maxLife: life, color }); }
function floatFx(x, y, text, color = '#ffd23f', size = 22) { floaters.push({ x, y, text, color, size, life: 1.15 }); }
function sparks(x, y, color = '#ffffff', n = 4) { burstFx(x, y, color, n, 160, 0.28, 2.6); }

function processEvents(evs) {
  let hits = 0;
  for (const e of evs) {
    switch (e.kind) {
      case 'hit': sparks(e.x, e.y); if (++hits <= 3) AudioSys.hit(); break;
      case 'blastHit': sparks(e.x, e.y, '#ffb37a', 5); break;
      case 'death': {
        const def = BLOCK_MAP[e.gid];
        burstFx(e.x, e.y, def ? def.color[0] : '#fff', 16, 300, 0.6, 4.5);
        burstFx(e.x, e.y, '#ffffff', 6, 180, 0.35, 3);
        floatFx(e.x, e.y - 14, `+${e.score}`, e.combo > 2 ? '#ffd23f' : '#e8f8ff', e.combo > 4 ? 28 : 20);
        if (e.combo > 1) floatFx(e.x, e.y - 44, `COMBO ×${e.combo}`, '#ffd23f', 17);
        AudioSys.death(e.combo);
        break;
      }
      case 'explode':
        flashes.push({ x: e.x, y: e.y, life: 0.38, maxLife: 0.38, rot: Math.random() * Math.PI * 2, size: (e.r || 120) * 1.7 });
        if (flashes.length > 24) flashes.splice(0, flashes.length - 24);
        ringFx(e.x, e.y, e.r, '#ffb52e', 0.5); ringFx(e.x, e.y, e.r * 0.6, '#ff6a3d', 0.4);
        burstFx(e.x, e.y, '#ff9a3d', 24, 420, 0.6, 5); burstFx(e.x, e.y, '#ffe29a', 12, 260, 0.45, 4);
        shake = Math.min(14, shake + 7); AudioSys.explosion(e.r > 180);
        break;
      case 'pulse': ringFx(e.x, e.y, e.r, '#b478ff', 0.5); AudioSys.tone(140, 0.2, 'sine', 0.2, 60); break;
      case 'split':
        ringFx(e.x, e.y, 52, '#8affc1', 0.35); burstFx(e.x, e.y, '#8affc1', 8, 200, 0.4, 3.5); AudioSys.splitSnd(); break;
      case 'spawn':
        recoil = 5;
        if (Math.random() < 0.6) burstFx(e.x, e.y, (BALL_MAP[e.typeId] || BALL_MAP.standard).color, 2, 120, 0.22, 2.6); // muzzle flash
        break;
      case 'ballExplode':
        floatFx(e.x, e.y - 26, 'BOOM', '#ff8ab0', 18); break;
      case 'ballFade': burstFx(e.x, e.y, '#9fb4d8', 7, 90, 0.4, 3); break; // capped-out ball poofs out
      case 'unstick': burstFx(e.x, e.y, '#5ce1ff', 5, 150, 0.3, 2.8); break; // anti-trap tilt sparkle
      case 'portal':
        burstFx(e.x, e.y, '#8ab8ff', 10, 200, 0.4, 3.5); burstFx(e.x2, e.y2, '#8ab8ff', 10, 200, 0.4, 3.5);
        AudioSys.portalSnd(); break;
      case 'gate': burstFx(e.x, e.y, '#8affd8', 7, 170, 0.35, 3); AudioSys.gateSnd(); break;
      case 'unlock':
        ringFx(e.x, e.y, 130, '#ffd23f', 0.7); burstFx(e.x, e.y, '#ffd23f', 22, 320, 0.7, 4);
        floatFx(e.x, e.y - 30, 'UNLOCKED!', '#ffd23f', 26); AudioSys.unlockSnd(); break;
      case 'addBalls': floatFx(e.x, e.y - 20, `+${e.n} BALLS`, '#8affc1', 22); AudioSys.splitSnd(); break;
      case 'bonusScore': floatFx(e.x, e.y - 20, `+${e.n}`, '#ffd23f', 24); break;
      case 'zap': zapLines.push({ x1: e.x, y1: e.y, x2: e.x2, y2: e.y2, life: 0.18 }); AudioSys.tone(1200, 0.08, 'sawtooth', 0.1, 300); break;
      case 'shieldHit': sparks(e.x, e.y, '#8ab8ff', 4); AudioSys.tone(900, 0.07, 'sine', 0.12); break;
      case 'absorb': sparks(e.x, e.y, '#ffe8b8', 3); break;
      case 'clang': sparks(e.x, e.y, '#cfd6dd', 3); AudioSys.clang(); break;
      case 'phased': sparks(e.x, e.y, '#d8b8ff', 3); break;
      case 'emp': burstFx(e.x, e.y, '#8ab8ff', 12, 240, 0.5, 4); floatFx(e.x, e.y - 18, 'DISARMED', '#8ab8ff', 16); break;
      case 'spawnBlock': burstFx(e.x, e.y, '#ffffff', 10, 180, 0.4, 3.5); break;
      case 'rainbow': floatFx(e.x, e.y - 24, e.mode.toUpperCase(), '#f0b8ff', 16); break;
      case 'regen': burstFx(e.x, e.y, '#8affc1', 3, 80, 0.5, 3); break;
      case 'bounce': break;
      case 'deflectHit': sparks(e.x, e.y, '#ffd8a8', 3); break;
      case 'launch': AudioSys.launchSnd(); break;
    }
  }
}

// ---------------- game state ----------------
let sim = null, currentLevel = null, mode = 'campaign', endlessDepth = 1, bankedScore = 0;
let aimAngle = 0, paused = false, resultShown = false, resultTimer = -1;
let screen = 'menu'; // 'menu' | 'game'
let raceRoom = null, raceStageIndex = 0, raceStageAttempts = 0, raceActiveStartedAt = null;
let racePulseIds = new Map(); // playerId -> expireMs
let lastLiveMsg = '';
// New game modes (solo sessions + client mirrors of multiplayer mode state).
let soloSession = null, modeNextAction = null, mpModeState = null;
// Spectating: after elimination, watch another player's live board. Streamers
// broadcast attempt/aim/launch; spectators re-simulate deterministically.
let spectating = false, spectateTargetId = null, spectateTargetName = '', savedView = null;
let spectateInternalAim = false, spectateDoneTold = false;
let spectateTargetSpeed = 1, simAccum = 0;
const spectateContexts = new Map(); // playerId -> {attempt, aimAngle, launched, launchAngle, launchAt, speed, name}
let lastSpectateAimSentAt = 0;
let provingForge = false;
let forgeRows = emptyForgeRows(), forgeSelected = 1, forgeProven = false, forgeProveAttempts = 0;
let forgeObjectiveIdx = 0, forgeWaiting = false, forgeIsMultiplayer = false, forgeFlash = '';
let forgeBestScore = store.get('bbb_forge_best', 0) || 0;

function activeGameMode() {
  if (mode === 'race') return raceRoom?.config?.gameMode || raceRoom?.race?.gameMode || 'race';
  return mode;
}
function raceStageTotal() {
  const race = raceRoom?.race;
  if (!race) return 0;
  if (race.gameMode === 'forge-duel') {
    if (Number.isFinite(race.stageCount)) return race.stageCount;
    const n = (race.playerIds || []).length;
    return n <= 1 ? n : n - 1;
  }
  if (race.gameMode === 'endless-duel') return 0;
  return (race.levelIds || []).length;
}
function lockedAllocationFor(level) {
  if (activeGameMode() !== 'gauntlet' || !level) return null;
  // Free loadout choice unless the host (MP) / player (solo) opted into locking.
  const lockOn = mode === 'race'
    ? Boolean(raceRoom?.config?.lockLoadout)
    : Boolean(soloSession?.lockLoadout);
  if (!lockOn) return null;
  const preset = mode === 'race'
    ? (raceRoom?.config?.loadoutPreset || 'standard')
    : (soloSession?.loadoutPreset || 'standard');
  return presetAllocation(preset, level.burst);
}
function isLocalPlayerSpectatorEligible() {
  if (mode !== 'race' || raceRoom?.status !== 'RACING' || !raceRoom?.race) return false;
  const me = raceRoom.players.find(p => p.id === raceClient.playerId);
  const gm = activeGameMode();
  const total = raceStageTotal();
  if (me?.eliminated) return true;
  if (total > 0 && (me?.completedLevels || 0) >= total) return true;
  if (gm === 'gauntlet' && (mpModeState?.lives ?? GAUNTLET_LIVES) <= 0) return true;
  if (gm === 'endless-duel' && resultShown && sim?.result === 'lose') return true;
  if (gm === 'score-rush' && resultShown && total > 0 && raceStageIndex + 1 >= total) return true;
  return false;
}
function isWatchablePlayer(p) {
  if (!isLocalPlayerSpectatorEligible()) return false;
  if (!p || p.id === raceClient.playerId || !p.connected || p.eliminated) return false;
  if (p.finishRank !== null && p.finishRank !== undefined) return false;
  const total = raceStageTotal();
  if (total > 0 && (p.completedLevels || 0) >= total) return false;
  return true;
}
function getWatchablePlayers() {
  return sortModeStandings(raceRoom?.players || [], activeGameMode()).filter(isWatchablePlayer);
}
function streamSpectateAttempt(level) {
  if (spectating || mode !== 'race' || !raceRoom?.race || raceRoom.status !== 'RACING' || !level || !sim) return;
  const gm = activeGameMode();
  const data = {
    kind: 'attempt',
    gameMode: gm,
    loadoutQueue: [...sim.spawnQueue],
    aimAngle,
    speed: SPEEDS[settings.speedIdx],
  };
  if (gm === 'endless-duel') { data.endlessSeed = level._seed; data.depth = raceStageIndex + 1; }
  else if (gm === 'forge-duel') { data.forgeRows = level.rows.map(r => [...r]); data.stageIndex = raceStageIndex; }
  else data.levelId = level.id;
  lastSpectateAimSentAt = 0;
  raceClient.sendSpectate(data);
}
function streamSpectateAim(angle) {
  if (spectating || mode !== 'race' || !raceRoom?.race || raceRoom.status !== 'RACING') return;
  const now = performance.now();
  if (now - lastSpectateAimSentAt < 80) return;
  lastSpectateAimSentAt = now;
  raceClient.sendSpectate({ kind: 'aim', angle });
}
function streamSpectateLaunch(angle) {
  if (spectating || mode !== 'race' || !raceRoom?.race || raceRoom.status !== 'RACING') return;
  raceClient.sendSpectate({ kind: 'launch', angle, speed: SPEEDS[settings.speedIdx] });
}
function streamSpectateSpeed(speed) {
  if (spectating || mode !== 'race' || !raceRoom?.race || raceRoom.status !== 'RACING') return;
  raceClient.sendSpectate({ kind: 'speed', speed });
}

function levelFromSpectateAttempt(attempt) {
  const gm = attempt.gameMode;
  if (gm === 'endless-duel' && attempt.endlessSeed != null) {
    const lvl = generateEndless(attempt.endlessSeed);
    lvl._endless = true; lvl._seed = attempt.endlessSeed;
    lvl.name = `Endless Duel · Depth ${attempt.depth || '?'}`;
    return lvl;
  }
  if (gm === 'forge-duel' && attempt.forgeRows) {
    return forgeRowsToLevel(attempt.forgeRows, {
      id: 9100 + (Number(attempt.stageIndex) || 0),
      name: `Forge — ${spectateTargetName || 'Rival'}`,
      burst: attempt.forgeBurst,
    });
  }
  const base = levelById(attempt.levelId) || LEVELS[0];
  if (gm === 'target-hunt') return targetLevelFor(base);
  if (gm === 'gauntlet') return gauntletLevelFor(base, raceRoom?.config?.budgetPct);
  return base;
}

function applySpectateAim(angle) {
  spectateInternalAim = true;
  setAim(angle);
  spectateInternalAim = false;
}

function buildSpectatorSim(ctx) {
  const attempt = ctx.attempt;
  const level = levelFromSpectateAttempt(attempt);
  if (!level) return false;
  currentLevel = level;
  sim = createSimulation(level, { seed: 1, loadout: attempt.loadoutQueue });
  simAccum = 0;
  spectateTargetSpeed = ctx.speed || 1;
  aimAngle = ctx.launched ? (ctx.launchAngle || 0) : (ctx.aimAngle || 0);
  particles = []; rings = []; floaters = []; zapLines = []; flashes = []; shake = 0;
  levelStartAt = performance.now();
  spectateDoneTold = false;
  if (ctx.launched) {
    launch(sim, ctx.launchAngle ?? 0);
    // Fast-forward deterministically to "now" (fixed steps, capped).
    const elapsed = Math.max(0, (performance.now() - (ctx.launchAt || performance.now())) / 1000);
    let steps = Math.min(4800, Math.floor(elapsed * 60 * spectateTargetSpeed));
    while (steps-- > 0 && sim.phase !== 'done') stepSimulation(sim, 1 / 60);
    sim.events.length = 0; // skip the fx backlog from fast-forwarding
  }
  applySpectateAim(aimAngle);
  refreshLoadoutUI();
  $('hud-name').textContent = `👁 ${spectateTargetName || 'Player'} — ${level.name}`;
  $('hud-sub').textContent = `${level.sub || ''} · Live spectator view`;
  $('hud-blocks-label').textContent = level.targetGids ? 'TARGETS' : 'BLOCKS';
  updateSpectateBanner();
  return true;
}

function updateSpectateBanner() {
  const banner = $('spectate-banner');
  if (!spectating) { banner.classList.add('hidden'); return; }
  banner.classList.remove('hidden');
  const target = raceRoom?.players?.find(p => p.id === spectateTargetId);
  const targetOut = !target || !target.connected || target.eliminated;
  const ctx = spectateContexts.get(spectateTargetId);
  const state = !ctx?.attempt
    ? (targetOut ? `${spectateTargetName} is out — click another player` : `Waiting for ${spectateTargetName}'s live board…`)
    : targetOut && sim?.phase === 'done'
      ? `${spectateTargetName} is out — click another player`
      : sim?.phase === 'done'
        ? `${spectateTargetName}: ${sim.result === 'win' ? 'clear!' : 'burst spent'} — waiting for next board…`
        : sim?.phase === 'firing'
          ? `${spectateTargetName}: firing…`
          : `${spectateTargetName}: aiming…`;
  $('spectate-label').textContent = `👁 SPECTATING · ${state}`;
}

function enterSpectate(playerId, name = '') {
  const ctx = spectateContexts.get(playerId);
  if (!spectating) {
    savedView = { sim, currentLevel, aimAngle, mode, resultShown };
  }
  spectating = true;
  spectateTargetId = playerId;
  spectateTargetName = name || ctx?.name || 'Player';
  if (ctx) ctx.name = spectateTargetName;
  screen = 'game';
  paused = false;
  resultTimer = -1;
  hideScreens();
  showGameUI(true);
  if (ctx?.attempt) {
    buildSpectatorSim(ctx);
  } else {
    updateSpectateBanner();
  }
  updateRaceBar();
}

function exitSpectate() {
  if (!spectating) return;
  spectating = false;
  spectateTargetId = null;
  spectateTargetName = '';
  spectateTargetSpeed = 1;
  simAccum = 0;
  $('spectate-banner').classList.add('hidden');
  if (savedView) {
    sim = savedView.sim;
    currentLevel = savedView.currentLevel;
    mode = savedView.mode;
    aimAngle = savedView.aimAngle;
    resultShown = Boolean(savedView.resultShown);
  }
  savedView = null;
  spectateInternalAim = true;
  syncAimUI();
  spectateInternalAim = false;
  refreshLoadoutUI();
  screen = 'game';
  showGameUI(true);
  if (sim?.phase === 'done' && resultShown) openScreen('screen-result');
  else hideScreens();
  if (currentLevel) {
    $('hud-name').textContent = mode === 'race'
      ? `${GAME_MODE_LABELS[activeGameMode()] || 'Race'} · Stage ${raceStageIndex + 1}/${raceStageTotal() || '?'} · Lv ${currentLevel.id} ${currentLevel.name}`
      : `Level ${currentLevel.id} — ${currentLevel.name}`;
    $('hud-sub').textContent = (currentLevel.sub || '') + modeHudSuffix();
  }
  updateRaceBar();
}

function handleSpectateMessage(fromPlayerId, fromName, data) {
  if (!data || fromPlayerId === raceClient.playerId) return;
  let ctx = spectateContexts.get(fromPlayerId);
  if (!ctx) {
    ctx = { attempt: null, aimAngle: 0, launched: false, launchAngle: 0, launchAt: 0, speed: 1, name: fromName };
    spectateContexts.set(fromPlayerId, ctx);
  }
  if (fromName) ctx.name = fromName;
  if (data.kind === 'attempt') {
    ctx.attempt = data;
    ctx.aimAngle = data.aimAngle || 0;
    ctx.launched = false;
    ctx.launchAngle = 0;
    ctx.launchAt = 0;
    ctx.speed = data.speed || 1;
    if (spectating && spectateTargetId === fromPlayerId) {
      spectateTargetName = fromName || spectateTargetName;
      buildSpectatorSim(ctx);
    }
  } else if (data.kind === 'aim') {
    ctx.aimAngle = data.angle;
    if (spectating && spectateTargetId === fromPlayerId && sim?.phase === 'aim') applySpectateAim(data.angle);
  } else if (data.kind === 'launch') {
    const elapsedMs = Math.max(0, Number(data.elapsedMs) || 0);
    ctx.launched = true;
    ctx.launchAngle = data.angle;
    ctx.aimAngle = data.angle;
    ctx.speed = data.speed || ctx.speed || 1;
    ctx.launchAt = performance.now() - elapsedMs;
    if (spectating && spectateTargetId === fromPlayerId) {
      if (sim?.phase === 'aim') {
        spectateTargetSpeed = ctx.speed;
        simAccum = 0;
        applySpectateAim(data.angle);
        launch(sim, data.angle);
        if (elapsedMs > 0) {
          let steps = Math.min(4800, Math.floor((elapsedMs / 1000) * 60 * spectateTargetSpeed));
          while (steps-- > 0 && sim.phase !== 'done') stepSimulation(sim, 1 / 60);
          sim.events.length = 0;
        }
        updateSpectateBanner();
      } else if (ctx.attempt) {
        buildSpectatorSim(ctx);
      }
    }
  } else if (data.kind === 'speed') {
    ctx.speed = data.speed || 1;
    if (spectating && spectateTargetId === fromPlayerId) {
      spectateTargetSpeed = ctx.speed;
    }
  }
}

function modeHudSuffix() {
  const gm = activeGameMode();
  if (gm === 'gauntlet') {
    const lives = mode === 'race' ? (mpModeState?.lives ?? 3) : (soloSession?.lives ?? GAUNTLET_LIVES);
    return ` · ♥ ${lives} ${lives === 1 ? 'life' : 'lives'}`;
  }
  if (gm === 'score-rush') {
    const total = mode === 'race' ? (mpModeState?.score ?? 0) : (soloSession?.score ?? 0);
    const idx = mode === 'race' ? raceStageIndex : (soloSession?.stageIndex ?? 0);
    const n = mode === 'race' ? raceStageTotal() : (soloSession?.levelIds?.length || 0);
    return ` · Board ${idx + 1}/${n} · Total ${total.toLocaleString()}`;
  }
  if (gm === 'endless-duel') {
    const depth = mode === 'race' ? raceStageIndex + 1 : (soloSession?.depth ?? 1);
    return ` · Depth ${depth}`;
  }
  if (gm === 'forge-duel') return provingForge ? ' · Prove your board!' : '';
  return '';
}

let levelStartAt = 0;
function resetSim(level, announce = false) {
  sim = createSimulation(level, { seed: 1, allocation: lockedAllocationFor(level) || uiAllocation });
  aimAngle = 0; resultShown = false; resultTimer = -1; paused = false; simAccum = 0;
  particles = []; rings = []; floaters = []; zapLines = []; flashes = []; shake = 0;
  levelStartAt = performance.now();
  if (announce) {
    floatFx(FIELD_W / 2, 402, (level.name || '').toUpperCase(), '#ffffff', 30);
    floatFx(FIELD_W / 2, 442, `ONE BURST · ${sim.pending} BALLS · ${sim.burstCost}/${sim.burstBudget} PTS`, '#5ce1ff', 17);
  }
  syncAimUI();
  refreshLoadoutUI();
  streamSpectateAttempt(level);
}
function startLevel(level, m = 'campaign') {
  currentLevel = level; mode = m;
  modeNextAction = null;
  if (m === 'endless' && !level._endless) { endlessDepth = 1; bankedScore = 0; }
  resetSim(level, true);
  screen = 'game';
  showGameUI(true);
  hideScreens();
  const gm = activeGameMode();
  $('hud-blocks-label').textContent = level.targetGids ? 'TARGETS' : 'BLOCKS';
  if (m === 'race' && raceRoom?.race) {
    const total = raceStageTotal();
    const stageTxt = gm === 'endless-duel'
      ? `Depth ${raceStageIndex + 1}`
      : `Stage ${raceStageIndex + 1}/${total || '?'}`;
    $('hud-name').textContent = `${GAME_MODE_LABELS[gm] || 'Race'} · ${stageTxt} · Lv ${level.id} ${level.name}`;
    $('race-bar').classList.remove('hidden');
    updateRaceBar();
  } else {
    const label = GAME_MODE_LABELS[gm];
    $('hud-name').textContent = m === 'endless'
      ? `Endless · Depth ${endlessDepth}`
      : label && gm !== 'race'
        ? `${label} — ${level.name}`
        : `Level ${level.id} — ${level.name}`;
    $('race-bar').classList.add('hidden');
  }
  $('hud-sub').textContent = (level.sub || '') + modeHudSuffix();
}
function showGameUI(on) {
  $('hud').classList.toggle('hidden', !on);
  $('controls').classList.toggle('hidden', !on || spectating);
  $('loadout').classList.toggle('hidden', !on || spectating);
  $('race-bar').classList.toggle('hidden', !(on && mode === 'race' && raceRoom));
  if (!on || spectating) $('aim-banner').classList.add('hidden');
  resize(); // stage size just changed — refit the field in the same frame
}
function hideScreens() {
  for (const id of ['screen-menu', 'screen-modes', 'screen-forge', 'screen-levels', 'screen-how', 'screen-blocks', 'screen-pause', 'screen-result'])
    $(id).classList.add('hidden');
}
function openScreen(id) {
  hideScreens();
  if (id) $(id).classList.remove('hidden');
}

// ---------------- aiming / input ----------------
function setAim(deg) {
  if (spectating && !spectateInternalAim) return;
  aimAngle = clamp(deg, -MAX_AIM_DEG, MAX_AIM_DEG);
  if (sim && sim.phase === 'firing') return;
  $('aim-slider').value = aimAngle;
  $('aim-readout').textContent = `${Math.round(aimAngle)}°`;
  if (!spectateInternalAim) streamSpectateAim(aimAngle);
}
function syncAimUI() { setAim(aimAngle); }

// ---------------- burst loadout (ball mix picker) ----------------
let loadoutBuilt = false;
function currentBudget() { return sim ? sim.burstBudget : (currentLevel ? currentLevel.burst : 0); }
function effectiveAllocation() {
  const clean = sanitizeAllocation(uiAllocation);
  return allocationCost(clean) > 0 ? clean : { standard: currentBudget() };
}
function applyAllocation(alloc) {
  if (spectating) return;
  if (!currentLevel || (sim && sim.phase === 'firing')) return;
  if (lockedAllocationFor(currentLevel)) return; // Gauntlet locks the loadout
  uiAllocation = sanitizeAllocation(alloc);
  settings.loadout = uiAllocation; saveSettings();
  const a = aimAngle;
  resetSim(currentLevel);
  setAim(a);
}
function adjustBall(id, dir) {
  if (!sim || sim.phase !== 'aim') return;
  const def = BALL_MAP[id];
  const alloc = effectiveAllocation();
  if (dir > 0 && allocationCost(alloc) + def.cost > currentBudget()) return;
  alloc[id] = Math.max(0, (alloc[id] || 0) + dir);
  if (!alloc[id]) delete alloc[id];
  applyAllocation(alloc);
}
function refreshLoadoutUI() {
  if (!loadoutBuilt || !sim) return;
  const counts = sim.loadout.counts;
  const locked = spectating || !!lockedAllocationFor(currentLevel);
  const canSpend = allocationCost(effectiveAllocation());
  $('loadout-rows').innerHTML = BALL_TYPES.map(def => {
    const n = counts[def.id] || 0;
    const canPlus = !locked && sim.phase === 'aim' && canSpend + def.cost <= sim.burstBudget;
    return `<div class="ball-row">`
      + `<span class="ball-dot" style="background:${def.color};color:${def.color}"></span>`
      + `<div class="ball-meta"><div class="ball-name">${def.name} <span class="ball-cost">×${def.cost}pt</span></div>`
      + `<div class="ball-desc">${def.desc}</div></div>`
      + `<div class="stepper"><button class="step-btn" data-ball="${def.id}" data-dir="-1" ${locked || n <= 0 ? 'disabled' : ''} aria-label="Fewer ${def.name}">−</button>`
      + `<span class="ball-count">${n}</span>`
      + `<button class="step-btn" data-ball="${def.id}" data-dir="1" ${canPlus ? '' : 'disabled'} aria-label="More ${def.name}">+</button></div></div>`;
  }).join('');
}
function buildLoadoutUI() {
  if (loadoutBuilt) return;
  const presets = $('loadout-presets');
  for (const p of PRESETS) {
    const btn = document.createElement('button');
    btn.className = 'preset-btn'; btn.textContent = p.label;
    btn.addEventListener('click', () => { AudioSys.ensure(); applyAllocation(presetAllocation(p.id, currentBudget())); });
    presets.appendChild(btn);
  }
  const fill = document.createElement('button');
  fill.className = 'preset-btn'; fill.textContent = 'Fill Standard';
  fill.addEventListener('click', () => { AudioSys.ensure(); applyAllocation(fillStandard(effectiveAllocation(), currentBudget())); });
  presets.appendChild(fill);
  $('loadout-rows').addEventListener('click', e => {
    const b = e.target.closest('[data-ball]');
    if (b) { AudioSys.ensure(); adjustBall(b.dataset.ball, +b.dataset.dir); }
  });
  $('btn-loadout-collapse').addEventListener('click', e => {
    const body = $('loadout-body');
    body.classList.toggle('hidden');
    e.currentTarget.textContent = body.classList.contains('hidden') ? '▸' : '▾';
  });
  // Collapsed by default so the field keeps its full height; the header
  // (budget summary + toggle) stays visible during the aim phase.
  $('loadout-body').classList.add('hidden');
  $('btn-loadout-collapse').textContent = '▸';
  loadoutBuilt = true;
  refreshLoadoutUI();
}
let dragging = false;
canvas.addEventListener('pointerdown', e => {
  AudioSys.ensure();
  if (screen !== 'game' || !sim || sim.phase !== 'aim' || paused) return;
  dragging = true; canvas.setPointerCapture(e.pointerId);
  aimFromPointer(e);
});
canvas.addEventListener('pointermove', e => { if (dragging) aimFromPointer(e); });
canvas.addEventListener('pointerup', () => { dragging = false; });
canvas.addEventListener('pointercancel', () => { dragging = false; });
canvas.addEventListener('contextmenu', e => e.preventDefault());
function aimFromPointer(e) {
  const p = toLogical(e.clientX, e.clientY);
  // Dead-zone around the turret: pointer positions very close to the shooter
  // swing the raw angle wildly, so ignore them (keep the previous aim).
  if (Math.hypot(p.x - SHOOTER.x, p.y - SHOOTER.y) < 70) return;
  setAim((Math.atan2(p.x - SHOOTER.x, -(p.y - SHOOTER.y)) * 180) / Math.PI);
}
$('aim-slider').addEventListener('input', e => setAim(+e.target.value));
$('aim-left').addEventListener('click', () => setAim(aimAngle - 2));
$('aim-right').addEventListener('click', () => setAim(aimAngle + 2));
function launchSim() {
  AudioSys.ensure();
  if (spectating) return;
  if (!sim || sim.phase !== 'aim' || paused) return;
  simAccum = 0;
  launch(sim, aimAngle);
  streamSpectateLaunch(aimAngle);
  $('aim-banner').classList.add('hidden');
  $('btn-launch').disabled = true;
}
$('btn-launch').addEventListener('click', launchSim);
function retryCurrentLevel() {
  if (spectating) return;
  if (!currentLevel) return;
  if (mode === 'race' && activeGameMode() === 'race' && sim && (sim.phase === 'firing' || sim.phase === 'done')) {
    raceStageAttempts += 1; // legacy race counting; new modes count at result time
  }
  resetSim(currentLevel, true);
}
$('btn-retry').addEventListener('click', retryCurrentLevel);
window.addEventListener('keydown', e => {
  const tag = document.activeElement?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
  if ($('dialog-race-lobby').open || $('dialog-race-finish').open || $('dialog-qr').open || $('dialog-leaderboard')?.open) return;
  if (screen === 'forge') return;
  if (!$('screen-result').classList.contains('hidden')) {
    if (e.code === 'Space' || e.code === 'Enter') {
      e.preventDefault();
      if (!$('btn-next').classList.contains('hidden')) $('btn-next').click();
      else if (!$('btn-result-retry').classList.contains('hidden')) $('btn-result-retry').click();
    }
    return;
  }
  if (e.code === 'Space') { e.preventDefault(); if (screen === 'game') launchSim(); }
  else if (e.code === 'ArrowLeft') { e.preventDefault(); setAim(aimAngle - (e.shiftKey ? 5 : 1)); }
  else if (e.code === 'ArrowRight') { e.preventDefault(); setAim(aimAngle + (e.shiftKey ? 5 : 1)); }
  else if (e.code === 'KeyR' && screen === 'game') retryCurrentLevel();
  else if (e.code === 'Escape') {
    if (spectating) { exitSpectate(); return; }
    if (!$('screen-pause').classList.contains('hidden')) resumeGame();
    else if (screen === 'game') pauseGame();
    else openScreen(null);
  }
});

// ---------------- screens & flow ----------------
function refreshMenuProgress() {
  const cleared = Object.keys(progress.stars).length;
  $('menu-progress').textContent = cleared
    ? `Progress: ${cleared}/${LEVELS.length} levels cleared · Next up: Level ${Math.min(progress.unlocked, LEVELS.length)}`
    : `${LEVELS.length} levels · 100 block types · 1 burst each`;
  $('btn-sound').textContent = settings.sound ? '♪' : '✕';
  $('btn-sound').classList.toggle('off', !settings.sound);
  $('btn-speed').textContent = `${SPEEDS[settings.speedIdx]}×`;
}
function leaveToMenuOrEditor() {
  if (provingForge) openForgeEditor();
  else if (mode === 'race') leaveRaceToMenu();
  else gotoMenu();
}
function gotoMenu() {
  provingForge = false;
  screen = 'menu'; paused = false;
  showGameUI(false); openScreen('screen-menu');
  resetSim(LEVELS[Math.min(progress.unlocked - 1, LEVELS.length - 1)] || LEVELS[0]);
  refreshMenuProgress();
}
$('btn-play').addEventListener('click', () => {
  AudioSys.ensure();
  const lvl = levelById(Math.min(progress.unlocked, LEVELS.length)) || LEVELS[0];
  startLevel(lvl);
});
$('btn-levels').addEventListener('click', () => { buildLevelGrid(); openScreen('screen-levels'); });
$('btn-endless').addEventListener('click', () => {
  AudioSys.ensure();
  const seed = (Date.now() % 100000) + 1;
  const lvl = generateEndless(seed); lvl._endless = true; lvl._seed = seed;
  startLevel(lvl, 'endless');
});
$('btn-modes').addEventListener('click', () => { AudioSys.ensure(); openScreen('screen-modes'); });
$('btn-leaderboard').addEventListener('click', () => { AudioSys.ensure(); openLeaderboard(); });
document.querySelectorAll('.solo-mode-btn').forEach(b => {
  b.addEventListener('click', () => startSoloMode(b.dataset.mode));
});
$('btn-how').addEventListener('click', () => openScreen('screen-how'));
$('btn-blocks').addEventListener('click', () => { buildEncyclopedia(); openScreen('screen-blocks'); });
document.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => {
  if (screen === 'game') openScreen(null); else gotoMenu();
}));
$('btn-back').addEventListener('click', leaveToMenuOrEditor);
$('btn-pause').addEventListener('click', pauseGame);
$('btn-resume').addEventListener('click', resumeGame);
$('btn-restart').addEventListener('click', () => { hideScreens(); paused = false; retryCurrentLevel(); });
$('btn-quit').addEventListener('click', leaveToMenuOrEditor);
$('btn-sound').addEventListener('click', () => {
  settings.sound = !settings.sound; saveSettings(); refreshMenuProgress();
  if (settings.sound) { AudioSys.ensure(); SampleBank.startMusic(); AudioSys.tone(880, 0.1, 'triangle', 0.2); }
  else SampleBank.stopMusic();
});
$('btn-speed').addEventListener('click', () => {
  if (spectating) return;
  settings.speedIdx = (settings.speedIdx + 1) % SPEEDS.length; saveSettings(); refreshMenuProgress();
  streamSpectateSpeed(SPEEDS[settings.speedIdx]);
  AudioSys.ensure(); AudioSys.tone(700, 0.07, 'square', 0.15);
});
$('btn-spectate-exit').addEventListener('click', exitSpectate);
$('btn-result-spectate').addEventListener('click', () => {
  const watchable = getWatchablePlayers();
  if (!watchable.length) return;
  AudioSys.ensure();
  enterSpectate(watchable[0].id, watchable[0].name);
});
function pauseGame() {
  if (screen !== 'game' || !sim || sim.phase === 'done') return;
  paused = mode !== 'race';
  const pausePanel = $('screen-pause');
  pausePanel.querySelector('.logo').textContent = provingForge ? 'PROVING BOARD' : mode === 'race' ? 'RACE MENU (CLOCK LIVE)' : 'PAUSED';
  $('btn-quit').textContent = provingForge ? 'BACK TO FORGE' : mode === 'race' ? 'LEAVE RACE ROOM' : 'QUIT TO MENU';
  openScreen('screen-pause');
}
function resumeGame() { paused = false; hideScreens(); }
document.addEventListener('visibilitychange', () => {
  if (mode !== 'race' && document.hidden && screen === 'game' && sim && sim.phase === 'firing') pauseGame();
});

let endlessNextAction = null; // set by showResult() in endless mode; consumed here exactly once
$('btn-next').addEventListener('click', () => {
  hideScreens();
  if (modeNextAction) { const f = modeNextAction; modeNextAction = null; f(); return; }
  if (mode === 'race' && raceRoom?.race) {
    const nextIdx = raceStageIndex + 1;
    if (nextIdx < raceRoom.race.levelIds.length) {
      raceStageIndex = nextIdx;
      raceStageAttempts = 0;
      const lvl = levelById(raceRoom.race.levelIds[raceStageIndex]);
      if (lvl) startLevel(lvl, 'race');
    }
    return;
  }
  if (endlessNextAction) { const f = endlessNextAction; endlessNextAction = null; f(); return; }
  if (mode === 'endless') return; // safety: endless always sets endlessNextAction
  const next = levelById(Math.min(currentLevel.id + 1, LEVELS.length));
  if (next) startLevel(next);
});
$('btn-result-retry').addEventListener('click', () => { hideScreens(); retryCurrentLevel(); });
$('btn-result-menu').addEventListener('click', leaveToMenuOrEditor);

function computeStars() {
  if (!sim || sim.result !== 'win') return 0;
  const frac = currentLevel ? sim.pending / Math.max(1, currentLevel.burst) : 0;
  return frac >= 0.3 ? 3 : sim.pending > 0 ? 2 : 1;
}

// ---------------- new game modes: stage loading ----------------
function stageLevelForMultiplayer(idx) {
  const race = raceRoom?.race;
  if (!race) return null;
  const gm = race.gameMode || 'race';
  if (gm === 'endless-duel') {
    const seed = endlessSeedFor(race.resolvedSeed, idx);
    const lvl = generateEndless(seed);
    lvl._endless = true; lvl._seed = seed;
    lvl.name = `Endless Duel · Depth ${idx + 1}`;
    return lvl;
  }
  if (gm === 'forge-duel') {
    const boards = race.forgeBoards || [];
    const ids = race.playerIds || raceRoom.players.map(p => p.id);
    const myIdx = ids.indexOf(raceClient.playerId);
    const ownerIdx = myIdx >= 0 && ids.length ? (myIdx + 1 + idx) % ids.length : 0;
    const board = boards[ownerIdx] || boards[0];
    if (!board) return null;
    return forgeRowsToLevel(board.rows, {
      id: 9100 + idx,
      name: `Forge — ${board.ownerName || 'Rival'}`,
      sub: `Built by ${board.ownerName || 'a rival'} · break it within ${FORGE_MAX_ATTEMPTS} bursts`,
      burst: board.burst,
    });
  }
  const base = levelById(race.levelIds[idx]) || LEVELS[0];
  if (gm === 'target-hunt') return targetLevelFor(base);
  if (gm === 'gauntlet') return gauntletLevelFor(base, raceRoom.config?.budgetPct);
  return base;
}

function startMultiplayerStage(idx) {
  raceStageIndex = idx;
  raceStageAttempts = 0;
  const lvl = stageLevelForMultiplayer(idx);
  if (lvl) startLevel(lvl, 'race');
}

function loadSoloStage() {
  const s = soloSession;
  if (!s) return;
  let lvl;
  if (s.gameMode === 'endless-duel') {
    const seed = endlessSeedFor(s.seed, s.depth - 1);
    lvl = generateEndless(seed);
    lvl._endless = true; lvl._seed = seed;
  } else {
    const base = levelById(s.levelIds[s.stageIndex]) || LEVELS[0];
    lvl = s.gameMode === 'target-hunt' ? targetLevelFor(base)
      : s.gameMode === 'gauntlet' ? gauntletLevelFor(base, s.budgetPct)
      : base;
  }
  startLevel(lvl, s.gameMode);
}

function startSoloMode(gm) {
  AudioSys.ensure();
  if (gm === 'forge-duel') { startSoloForge(); return; }
  const seed = (Date.now() % 100000) + 1;
  soloSession = {
    gameMode: gm, stageIndex: 0, levelIds: [], score: 0, clears: 0,
    lives: GAUNTLET_LIVES, budgetPct: GAUNTLET_DEFAULT_BUDGET_PCT, loadoutPreset: 'standard',
    lockLoadout: gm === 'gauntlet' ? Boolean(document.getElementById('solo-gauntlet-lock')?.checked) : false,
    seed: gm === 'endless-duel' ? dailySeed() : seed, depth: 1,
  };
  if (gm === 'score-rush') soloSession.levelIds = buildSoloStages(gm, { levelCount: 5, seed });
  if (gm === 'gauntlet') soloSession.levelIds = buildSoloStages(gm, { levelCount: 10, startLevel: Math.min(progress.unlocked, 91) });
  if (gm === 'target-hunt') soloSession.levelIds = buildSoloStages(gm, { levelCount: 5, seed });
  loadSoloStage();
}

// ---------------- new game modes: result handling ----------------
function showModeResult(gm, win) {
  resultShown = true;
  resetResultLeaderboardUI();
  const isMP = mode === 'race';
  const title = $('result-title'), starsEl = $('result-stars');
  title.classList.toggle('fail', !win);
  modeNextAction = null;
  const rem = remainingDestructible(sim);
  const stageScore = scoreForStage(sim.score, win, gm);

  // Forge "prove" attempts happen before any stage exists — never report them.
  const isProving = gm === 'forge-duel' && provingForge;
  if (!isProving) {
    if (isMP) {
      raceStageAttempts += 1;
      raceClient.reportAttempt({
        stageIndex: raceStageIndex,
        outcome: win ? 'cleared' : 'failed',
        score: stageScore,
        attemptsDelta: 1,
      });
      if (mpModeState) mpModeState.score += stageScore;
    } else if (soloSession) {
      soloSession.score += stageScore;
      if (win) soloSession.clears += 1;
    }
  }

  const btnNext = $('btn-next'), btnRetry = $('btn-result-retry');
  btnNext.classList.add('hidden'); btnRetry.classList.add('hidden');
  $('btn-result-spectate').classList.add('hidden');
  $('btn-result-menu').textContent = isProving ? 'FORGE EDITOR' : isMP ? 'LEAVE ROOM' : 'MENU';

  const totalMP = raceStageTotal();
  const finalMP = gm !== 'endless-duel' && isMP && raceStageIndex + 1 >= totalMP;
  const runningTotal = isMP ? (mpModeState?.score ?? 0) : (soloSession?.score ?? 0);
  const goNextMP = () => startMultiplayerStage(raceStageIndex + 1);
  const goNextSolo = () => { soloSession.stageIndex += 1; loadSoloStage(); };
  const showNext = (label, action) => {
    btnNext.textContent = label;
    btnNext.classList.remove('hidden');
    modeNextAction = action;
  };
  const advanceNext = (label) => { if (isMP) { if (!finalMP) showNext(label, goNextMP); } else showNext(label, goNextSolo); };

  if (isProving) {
    if (win) {
      forgeProven = true;
      title.textContent = 'BOARD PROVEN!';
      starsEl.innerHTML = '★';
      $('result-text').textContent = 'Your own burst flattened it — so it is fairly beatable. Back to the Forge to submit it.';
      showNext('BACK TO FORGE ›', () => openForgeEditor());
      AudioSys.winSnd();
      burstFx(FIELD_W / 2, 300, '#ffd23f', 36, 360, 0.9, 5);
    } else {
      forgeProveAttempts += 1;
      title.textContent = 'NOT YET…';
      starsEl.innerHTML = '<span class="dim-star">✕</span>';
      $('result-text').textContent = `${rem} block${rem === 1 ? '' : 's'} survived your proof burst. Tweak the aim — or the board — and test again.`;
      btnRetry.textContent = 'TEST AGAIN';
      btnRetry.classList.remove('hidden');
      AudioSys.failSnd();
    }
    $('result-score').textContent = `${sim.score.toLocaleString()} pts`;
    openScreen('screen-result');
    if (win) $('btn-next').focus(); else $('btn-result-retry').focus();
    return;
  }

  if (gm === 'score-rush') {
    const idx = isMP ? raceStageIndex : soloSession.stageIndex;
    const total = isMP ? totalMP : soloSession.levelIds.length;
    const isFinal = finalMP || (!isMP && idx + 1 >= total);
    title.textContent = isFinal ? 'SCORE RUSH COMPLETE!' : win ? 'BOARD CLEAR!' : 'BOARD SCORED';
    starsEl.innerHTML = win ? '★'.repeat(Math.max(1, computeStars())) : '<span class="dim-star">✕</span>';
    $('result-text').textContent = (win
      ? `+${stageScore.toLocaleString()} pts including the ${SCORE_RUSH_CLEAR_BONUS.toLocaleString()} clear bonus.`
      : `${rem} block${rem === 1 ? '' : 's'} survived, but partial destruction still counts: +${stageScore.toLocaleString()} pts.`)
      + ` Running total ${runningTotal.toLocaleString()} · Board ${idx + 1}/${total}.`
      + (isFinal ? (isMP ? ' Waiting for final standings…' : ' Run complete — start a new one from the modes menu!') : '');
    if (!isFinal) advanceNext('NEXT BOARD ›');
    if (!isMP && isFinal && soloSession) {
      submitOnlineScore('score-rush', { score: soloSession.score, clears: soloSession.clears });
    }
    if (win) AudioSys.winSnd(); else AudioSys.failSnd();
  } else if (gm === 'gauntlet') {
    let livesNow = isMP ? (mpModeState?.lives ?? GAUNTLET_LIVES) : soloSession.lives;
    if (!win) {
      livesNow = Math.max(0, livesNow - 1);
      if (isMP && mpModeState) mpModeState.lives = livesNow; else soloSession.lives = livesNow;
    }
    const idx = isMP ? raceStageIndex : soloSession.stageIndex;
    const total = isMP ? totalMP : soloSession.levelIds.length;
    const isFinal = finalMP || (!isMP && idx + 1 >= total);
    if (win) {
      title.textContent = isFinal ? 'GAUNTLET COMPLETE!' : 'BOARD CLEAR!';
      starsEl.innerHTML = '★'.repeat(Math.max(1, computeStars()));
      $('result-text').textContent = `Cleared with ♥ ${livesNow} ${livesNow === 1 ? 'life' : 'lives'} left · +${stageScore.toLocaleString()} pts. Board ${idx + 1}/${total}.`
        + (isFinal ? (isMP ? ' Waiting for final standings…' : ' Ladder complete — on to the modes menu!') : '');
      if (!isFinal) advanceNext('NEXT BOARD ›');
      if (!isMP && isFinal && soloSession) {
        submitOnlineScore('gauntlet', { clears: soloSession.clears, score: soloSession.score });
      }
      AudioSys.winSnd();
    } else {
      title.textContent = livesNow > 0 ? 'BURST SPENT…' : 'ELIMINATED';
      starsEl.innerHTML = '<span class="dim-star">✕</span>';
      $('result-text').textContent = livesNow > 0
        ? `${rem} block${rem === 1 ? '' : 's'} survived. That cost a heart — ♥ ${livesNow} left. Same board, try again.`
        : `Out of hearts on board ${idx + 1}/${total}. ${isMP ? 'Click any surviving player above or press Spectate to watch live.' : 'The Gauntlet run is over — back to the modes menu!'}`;
      if (livesNow > 0) {
        btnRetry.textContent = `TRY AGAIN (♥ ${livesNow})`;
        btnRetry.classList.remove('hidden');
      } else if (!isMP && soloSession && (soloSession.clears > 0 || soloSession.score > 0)) {
        submitOnlineScore('gauntlet', { clears: soloSession.clears, score: soloSession.score });
      }
      AudioSys.failSnd();
    }
  } else if (gm === 'target-hunt') {
    const isFinal = finalMP || (!isMP && soloSession.stageIndex + 1 >= soloSession.levelIds.length);
    if (win) {
      title.textContent = isFinal ? 'ALL TARGETS DOWN!' : 'TARGET DESTROYED!';
      starsEl.innerHTML = '★'.repeat(Math.max(1, computeStars()));
      $('result-text').textContent = `Target down in ${isMP ? raceStageAttempts : 1} burst${isMP && raceStageAttempts === 1 ? '' : 's'} · +${sim.score.toLocaleString()} pts.` + (isFinal ? (isMP ? ' Waiting for final standings…' : '') : ' Next target awaited.');
      if (!isFinal) advanceNext('NEXT TARGET ›');
      if (!isMP && isFinal && soloSession) {
        submitOnlineScore('target-hunt', { clears: soloSession.clears, score: soloSession.score });
      }
      AudioSys.winSnd();
    } else {
      const left = remainingTargets(sim);
      title.textContent = 'TARGET SURVIVED…';
      starsEl.innerHTML = '<span class="dim-star">✕</span>';
      $('result-text').textContent = `${left} target block${left === 1 ? '' : 's'} still standing. Everything else is optional — hit the target, ignore the rest.`;
      btnRetry.textContent = 'TRY AGAIN';
      btnRetry.classList.remove('hidden');
      AudioSys.failSnd();
    }
  } else if (gm === 'endless-duel') {
    const depthNow = isMP ? raceStageIndex + 1 : soloSession.depth;
    if (win) {
      title.textContent = `DEPTH ${depthNow} CLEAR!`;
      starsEl.innerHTML = '★';
      $('result-text').textContent = `The blocks fall. Dive deeper? Total score ${runningTotal.toLocaleString()}.`;
      if (isMP) showNext('NEXT DEPTH ›', goNextMP);
      else {
        showNext('NEXT DEPTH ›', () => { soloSession.depth += 1; loadSoloStage(); });
        submitOnlineScore(dailyBoardKey(), { depth: soloSession.clears, score: soloSession.score });
      }
      AudioSys.winSnd();
      burstFx(FIELD_W / 2, 300, '#ffd23f', 36, 360, 0.9, 5);
    } else {
      title.textContent = 'BURST SPENT…';
      starsEl.innerHTML = '<span class="dim-star">✕</span>';
      $('result-text').textContent = isMP
        ? `Eliminated at depth ${depthNow}. Click any surviving player above or press Spectate to watch live.`
        : `Endless Duel run over at depth ${depthNow}. Total score ${runningTotal.toLocaleString()} — the daily seed resets tomorrow.`;
      AudioSys.failSnd();
    }
  } else if (gm === 'forge-duel') {
    // Multiplayer breaker phase (solo forge resolves in the editor).
    if (win) {
      const isFinal = finalMP;
      title.textContent = isFinal ? 'ALL BOARDS BROKEN!' : 'BOARD BROKEN!';
      starsEl.innerHTML = '★'.repeat(Math.max(1, computeStars()));
      $('result-text').textContent = `Broken in ${raceStageAttempts} burst${raceStageAttempts === 1 ? '' : 's'} · +${sim.score.toLocaleString()} pts (plus a speed bonus).` + (isFinal ? ' Waiting for final standings…' : '');
      if (!isFinal) showNext('NEXT BOARD ›', goNextMP);
      AudioSys.winSnd();
    } else if (raceStageAttempts < FORGE_MAX_ATTEMPTS) {
      title.textContent = 'BOARD HOLDS…';
      starsEl.innerHTML = '<span class="dim-star">✕</span>';
      $('result-text').textContent = `${rem} block${rem === 1 ? '' : 's'} survived (${raceStageAttempts}/${FORGE_MAX_ATTEMPTS} bursts used).`;
      btnRetry.textContent = `TRY AGAIN (${raceStageAttempts}/${FORGE_MAX_ATTEMPTS})`;
      btnRetry.classList.remove('hidden');
      AudioSys.failSnd();
    } else {
      const isFinal = finalMP;
      title.textContent = 'BOARD DEFENDED!';
      starsEl.innerHTML = '<span class="dim-star">✕</span>';
      $('result-text').textContent = `Three bursts spent — the builder pockets the defense bonus.` + (isFinal ? ' Waiting for final standings…' : '');
      if (!isFinal) showNext('NEXT BOARD ›', goNextMP);
      AudioSys.failSnd();
    }
  }

  $('result-score').textContent = `${stageScore.toLocaleString()} pts` + (sim.bestCombo > 1 ? ` · best combo ×${sim.bestCombo}` : '');
  openScreen('screen-result');
  if (isMP) updateRaceBar();
  if (!$('btn-result-spectate').classList.contains('hidden')) $('btn-result-spectate').focus();
  else if (!btnNext.classList.contains('hidden')) btnNext.focus();
  else if (!btnRetry.classList.contains('hidden')) btnRetry.focus();
  refreshMenuProgress();
}
function showResult() {
  resultShown = true;
  resetResultLeaderboardUI();
  $('btn-result-spectate').classList.add('hidden');
  const win = sim.result === 'win';
  const title = $('result-title'), starsEl = $('result-stars');
  title.classList.toggle('fail', !win);
  const gm = activeGameMode();
  if (gm !== 'race' && gm !== 'campaign' && gm !== 'endless') {
    showModeResult(gm, win);
    return;
  }
  if (mode === 'race' && raceRoom?.race) {
    endlessNextAction = null;
    const total = raceRoom.race.levelIds.length;
    $('btn-result-menu').textContent = 'LEAVE RACE';
    if (win) {
      raceClient.reportLevelCleared({
        stageIndex: raceStageIndex,
        score: sim.score,
        attemptsDelta: raceStageAttempts + 1,
      });
      const isFinal = raceStageIndex + 1 >= total;
      title.textContent = isFinal ? 'FINISHING RACE…' : `STAGE ${raceStageIndex + 1}/${total} CLEAR!`;
      starsEl.innerHTML = '★'.repeat(Math.max(1, computeStars()));
      $('result-text').textContent = isFinal
        ? 'You cleared the final level! Waiting for final race confirmation…'
        : `Cleared Lv ${currentLevel.id} in ${raceStageAttempts + 1} burst${raceStageAttempts ? 's' : ''}. Push on!`;
      $('btn-result-retry').classList.add('hidden');
      $('btn-next').textContent = 'NEXT STAGE ›';
      $('btn-next').classList.toggle('hidden', isFinal);
      AudioSys.winSnd();
      burstFx(FIELD_W / 2, 300, '#ffd23f', 36, 360, 0.9, 5);
      openScreen('screen-result');
      if (!isFinal) $('btn-next').focus();
    } else {
      raceStageAttempts += 1;
      const rem = remainingDestructible(sim);
      title.textContent = 'BURST SPENT…';
      starsEl.innerHTML = '<span class="dim-star">✕</span>';
      $('result-text').textContent = `${rem} block${rem === 1 ? '' : 's'} survived. Retry fast — the race clock is running!`;
      $('btn-next').classList.add('hidden');
      $('btn-result-retry').classList.remove('hidden');
      $('btn-result-retry').textContent = 'TRY AGAIN';
      AudioSys.failSnd();
      openScreen('screen-result');
      $('btn-result-retry').focus();
    }
    $('result-score').textContent = `${sim.score.toLocaleString()} pts`;
    return;
  }
  $('btn-result-menu').textContent = 'MENU';
  if (mode === 'endless') {
    bankedScore = win ? bankedScore + sim.score : bankedScore;
    title.textContent = win ? `DEPTH ${endlessDepth} CLEAR!` : 'BURST SPENT…';
    starsEl.innerHTML = win ? '★'.repeat(1) : '<span class="dim-star">✕</span>';
    $('result-text').textContent = win
      ? `The blocks fall. Dive deeper? Total score ${bankedScore.toLocaleString()}.`
      : `Endless run over at depth ${endlessDepth}. Total score ${bankedScore.toLocaleString()} — start a new run from the menu.`;
    $('result-score').textContent = `+${sim.score.toLocaleString()}`;
    $('btn-next').textContent = win ? 'NEXT DEPTH ›' : 'NEW RUN ↻';
    endlessNextAction = () => {
      if (win) { endlessDepth++; const seed = (currentLevel._seed || 1) + 1; const lvl = generateEndless(seed); lvl._endless = true; lvl._seed = seed; startLevel(lvl, 'endless'); }
      else { const seed = (Date.now() % 100000) + 1; const lvl = generateEndless(seed); lvl._endless = true; lvl._seed = seed; endlessDepth = 1; bankedScore = 0; startLevel(lvl, 'endless'); }
    };
    $('btn-result-retry').classList.add('hidden');
    if (win) {
      submitOnlineScore('endless', { depth: endlessDepth, score: bankedScore });
      AudioSys.winSnd();
    } else {
      AudioSys.failSnd();
    }
    openScreen('screen-result'); return;
  }
  $('btn-result-retry').classList.remove('hidden');
  endlessNextAction = null;
  if (win) {
    const stars = computeStars();
    progress.stars[currentLevel.id] = Math.max(progress.stars[currentLevel.id] || 0, stars);
    progress.scores[currentLevel.id] = Math.max(progress.scores[currentLevel.id] || 0, sim.score);
    progress.unlocked = Math.max(progress.unlocked, Math.min(LEVELS.length, currentLevel.id + 1));
    saveProgress();
    const campaignTotals = getCampaignTotals();
    if (campaignTotals.score > 0) {
      submitOnlineScore('campaign', campaignTotals);
    }
    title.textContent = currentLevel.id === LEVELS.length ? 'YOU BEAT THE GAME!' : 'LEVEL CLEAR!';
    starsEl.innerHTML = [1, 2, 3].map(i => i <= stars ? '★' : '<span class="dim-star">★</span>').join('');
    $('result-text').textContent = stars === 3
      ? 'Flawless burst — balls to spare. Beautifully aimed.'
      : 'Every block destroyed in a single burst. The pattern held.';
    $('btn-next').textContent = currentLevel.id >= LEVELS.length ? 'PLAY AGAIN' : 'NEXT LEVEL ›';
    $('btn-next').classList.toggle('hidden', currentLevel.id >= LEVELS.length);
    AudioSys.winSnd();
    // confetti
    burstFx(FIELD_W / 2, 300, '#ffd23f', 40, 380, 1.0, 5);
    burstFx(FIELD_W / 2, 300, '#5ce1ff', 30, 320, 1.0, 5);
  } else {
    const rem = remainingDestructible(sim);
    title.textContent = 'BURST SPENT…';
    starsEl.innerHTML = '<span class="dim-star">✕</span>';
    $('result-text').textContent = `${rem} block${rem === 1 ? '' : 's'} survived the burst. ` +
      (currentLevel.hint || 'Aim for splitters and explosives to chain reactions.');
    $('btn-next').classList.add('hidden');
    AudioSys.failSnd();
  }
  $('result-score').textContent = `${sim.score.toLocaleString()} pts` + (sim.bestCombo > 1 ? ` · best combo ×${sim.bestCombo}` : '');
  openScreen('screen-result');
  refreshMenuProgress();
}

// ---------------- level select ----------------
function buildLevelGrid() {
  const grid = $('level-grid'); grid.innerHTML = '';
  for (const l of LEVELS) {
    const locked = l.id > progress.unlocked;
    const btn = document.createElement('button');
    btn.className = 'level-btn' + (locked ? ' locked' : '');
    const stars = progress.stars[l.id] || 0;
    btn.innerHTML = locked
      ? `<span class="lvl-lock">🔒</span><span class="lvl-num">${l.id}</span><span class="lvl-name">Locked</span>`
      : `<span class="lvl-num">${l.id}</span><span class="lvl-name">${l.name}</span><span class="lvl-stars">${'★'.repeat(stars)}${'<span style="opacity:.3">★</span>'.repeat(3 - stars)}</span>`;
    if (!locked) btn.addEventListener('click', () => { AudioSys.ensure(); startLevel(l); });
    grid.appendChild(btn);
  }
}
// (lock glyph replaced below at runtime build — keep DOM text-only safe)

// ---------------- block icons (procedural vector art) ----------------
function rr(c, x, y, w, h, r) {
  c.beginPath();
  c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r); c.arcTo(x, y + w, x + w, y, r); c.closePath();
}
function poly(c, pts) { c.beginPath(); c.moveTo(pts[0][0], pts[0][1]); for (let i = 1; i < pts.length; i++) c.lineTo(pts[i][0], pts[i][1]); c.closePath(); }
function star5(c, rOuter, rInner) {
  c.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? rInner : rOuter, a = -Math.PI / 2 + (i * Math.PI) / 5;
    const x = Math.cos(a) * r, y = Math.sin(a) * r;
    i ? c.lineTo(x, y) : c.moveTo(x, y);
  }
  c.closePath();
}
// Icon painter: thin halo pass under a crisp ink pass (light ink on dark
// tiles, dark ink on light tiles) — no blobby double-stroke.
function drawIcon(c, icon, s, time = 0, seed = 0, lightInk = false) {
  const halo = lightInk ? 'rgba(16,6,36,0.55)' : 'rgba(255,255,255,0.85)';
  const ink = lightInk ? 'rgba(255,255,255,0.95)' : 'rgba(26,12,48,0.82)';
  const P = (fn, fill = false) => {
    for (const [style, lw] of [[halo, s * 0.23], [ink, s * 0.15]]) {
      c.strokeStyle = style; c.fillStyle = style; c.lineWidth = lw; c.lineJoin = 'round'; c.lineCap = 'round';
      c.beginPath(); fn(); c.stroke();
      if (fill) c.fill();
    }
  };
  const line = (x1, y1, x2, y2) => P(() => { c.moveTo(x1 * s, y1 * s); c.lineTo(x2 * s, y2 * s); });
  const circle = (r, fill = false) => P(() => c.arc(0, 0, r * s, 0, Math.PI * 2), fill);
  const arrow = (deg, len = 0.62) => {
    const a = (deg * Math.PI) / 180, dx = Math.sin(a), dy = -Math.cos(a);
    P(() => {
      c.moveTo(-dx * len * 0.5 * s, -dy * len * 0.5 * s); c.lineTo(dx * len * 0.5 * s, dy * len * 0.5 * s);
      const px = -dy, py = dx;
      c.moveTo(dx * len * 0.5 * s, dy * len * 0.5 * s);
      c.lineTo((dx * len * 0.5 - px * 0.22) * s, (dy * len * 0.5 - py * 0.22) * s);
      c.moveTo(dx * len * 0.5 * s, dy * len * 0.5 * s);
      c.lineTo((dx * len * 0.5 + px * 0.22) * s, (dy * len * 0.5 + py * 0.22) * s);
    });
  };
  switch (icon) {
    case 'shard': P(() => { poly(c, [[-0.5, 0.35], [-0.1, -0.55], [0.3, 0.2], [0.55, -0.3], [0.5, 0.45]].map(p => [p[0] * s, p[1] * s])); }, true); break;
    case 'grid': [-0.26, 0.26].forEach(x => [-0.26, 0.26].forEach(y => P(() => rr(c, (x - 0.2) * s, (y - 0.2) * s, 0.4 * s, 0.4 * s, 0.08 * s)))); break;
    case 'wood': P(() => rr(c, -0.55 * s, -0.4 * s, 1.1 * s, 0.8 * s, 0.12 * s)); line(-0.55, -0.05, 0.55, -0.05); line(-0.2, -0.4, -0.15, -0.05); line(0.25, -0.05, 0.2, -0.4); break;
    case 'brick': P(() => rr(c, -0.55 * s, -0.42 * s, 1.1 * s, 0.84 * s, 0.08 * s)); line(-0.55, 0, 0.55, 0); line(-0.18, -0.42, -0.18, 0); line(0.18, 0, 0.18, 0.42); break;
    case 'stone': case 'obsidian': case 'titan':
      P(() => { poly(c, [[-0.55, 0.3], [-0.35, -0.4], [0.25, -0.5], [0.55, 0.05], [0.35, 0.45]].map(p => [p[0] * s, p[1] * s])); });
      line(-0.35, -0.4, -0.05, 0.05); line(-0.05, 0.05, 0.35, 0.45); line(-0.05, 0.05, 0.55, 0.05); break;
    case 'iron': case 'steel': P(() => rr(c, -0.5 * s, -0.5 * s, s, s, 0.14 * s)); line(-0.5, -0.16, 0.5, -0.16); line(-0.5, 0.18, 0.5, 0.18); circle(0.13); break;
    case 'diamond': case 'gem':
      P(() => { poly(c, [[-0.55, -0.15], [-0.2, -0.5], [0.2, -0.5], [0.55, -0.15], [0, 0.55]].map(p => [p[0] * s, p[1] * s])); }, true);
      line(-0.55, -0.15, 0.55, -0.15); line(-0.2, -0.5, 0, -0.15); line(0.2, -0.5, 0, -0.15); line(0, -0.15, 0, 0.55); break;
    case 'bomb': circle(0.42); P(() => { c.moveTo(0.1 * s, -0.42 * s); c.quadraticCurveTo(0.3 * s, -0.62 * s, 0.48 * s, -0.55 * s); }); line(0.55, -0.62, 0.68, -0.5); line(0.62, -0.7, 0.68, -0.5); break;
    case 'tnt': P(() => rr(c, -0.45 * s, -0.5 * s, 0.9 * s, s, 0.08 * s), true); P(() => rr(c, -0.45 * s, -0.5 * s, 0.9 * s, s, 0.08 * s)); line(-0.45, -0.18, 0.45, -0.18); line(-0.45, 0.18, 0.45, 0.18); break;
    case 'cluster': circle(0.34); circle(0.13); [[-0.55, -0.4], [0.55, -0.35], [-0.5, 0.45], [0.52, 0.42]].forEach(([x, y]) => P(() => { c.arc(x * s, y * s, 0.14 * s, 0, Math.PI * 2); }, true)); break;
    case 'rocket': P(() => { c.moveTo(0, -0.6 * s); c.quadraticCurveTo(0.32 * s, -0.2 * s, 0.26 * s, 0.35 * s); c.lineTo(-0.26 * s, 0.35 * s); c.quadraticCurveTo(-0.32 * s, -0.2 * s, 0, -0.6 * s); }); line(-0.26, 0.35, -0.5, 0.6); line(0.26, 0.35, 0.5, 0.6); circle(0.13); break;
    case 'mortar': P(() => rr(c, -0.18 * s, -0.55 * s, 0.36 * s, 0.75 * s, 0.06 * s)); line(-0.45, 0.2, 0.45, 0.2); line(-0.45, 0.45, 0.45, 0.45); break;
    case 'nova': P(() => star5(c, 0.62 * s, 0.3 * s), true); break;
    case 'quake': P(() => { c.moveTo(-0.6 * s, -0.3 * s); c.lineTo(-0.25 * s, 0.05 * s); c.lineTo(-0.05 * s, -0.15 * s); c.lineTo(0.15 * s, 0.2 * s); c.lineTo(0.35 * s, -0.1 * s); c.lineTo(0.6 * s, 0.25 * s); }); break;
    case 'singularity': circle(0.3, true); P(() => c.arc(0, 0, 0.52 * s, time * 2, time * 2 + 4.2)); break;
    case 'split': circle(0.15, true); arrow(-40, 0.55); arrow(0, 0.6); arrow(40, 0.55); break;
    case 'fork': circle(0.14, true); arrow(-75, 0.55); arrow(75, 0.55); break;
    case 'swarm': circle(0.16, true); for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; P(() => { c.arc(Math.cos(a) * 0.42 * s, Math.sin(a) * 0.42 * s, 0.09 * s, 0, Math.PI * 2); }, true); } break;
    case 'hail': for (let r = 0; r < 3; r++) for (let col = 0; col < 3; col++) P(() => { c.arc((col - 1) * 0.34 * s, (r - 1) * 0.34 * s, 0.11 * s, 0, Math.PI * 2); }, true); break;
    case 'phoenix': P(() => { c.moveTo(-0.5 * s, 0.3 * s); c.quadraticCurveTo(-0.1 * s, -0.55 * s, 0.35 * s, -0.3 * s); c.quadraticCurveTo(0.05 * s, 0.05 * s, 0.5 * s, 0.35 * s); c.quadraticCurveTo(0.1 * s, 0.5 * s, -0.5 * s, 0.3 * s); }); break;
    case 'mirror-bslash': line(-0.55, -0.55, 0.55, 0.55); line(-0.55, 0.1, -0.15, -0.3); line(0.15, 0.3, 0.55, -0.05); break;
    case 'mirror-slash': line(-0.55, 0.55, 0.55, -0.55); line(-0.3, -0.15, 0.1, 0.55); line(-0.05, -0.55, 0.3, -0.15); break;
    case 'ramp-a': case 'ramp-b': case 'ramp-c': case 'ramp-d': {
      // surface plane at the block's true reflection angle + hatch ticks + incoming/outgoing arrows
      const deg = { 'ramp-a': 20, 'ramp-b': 70, 'ramp-c': 35, 'ramp-d': 55 }[icon];
      const th = (deg * Math.PI) / 180, dx = Math.cos(th), dy = Math.sin(th), nx = -Math.sin(th), ny = Math.cos(th);
      line(-dx * 0.55, -dy * 0.55, dx * 0.55, dy * 0.55);
      for (const off of [-0.34, 0, 0.34]) line(dx * off + nx * 0.16, dy * off + ny * 0.16, dx * off - nx * 0.05, dy * off - ny * 0.05);
      break;
    }
    case 'bumper': circle(0.5); circle(0.3); circle(0.11, true); break;
    case 'prism': P(() => { poly(c, [[0, -0.55 * s], [0.55 * s, 0.45 * s], [-0.55 * s, 0.45 * s]]); }); line(-0.3, -0.1, 0.3, 0.15); break;
    case 'dice': P(() => rr(c, -0.45 * s, -0.45 * s, 0.9 * s, 0.9 * s, 0.14 * s)); [[-0.22, -0.22], [0.22, 0.22], [0, 0], [-0.22, 0.22], [0.22, -0.22]].forEach(([x, y]) => P(() => { c.arc(x * s, y * s, 0.09 * s, 0, Math.PI * 2); }, true)); break;
    case 'reverse': P(() => { c.arc(0, 0, 0.38 * s, Math.PI * 0.15, Math.PI * 1.7); }); arrow(90, 0.3); break;
    case 'portal': P(() => { c.ellipse(0, 0, 0.34 * s, 0.55 * s, 0, 0, Math.PI * 2); }); P(() => c.arc(0, 0, 0.3 * s, time * 2 + seed, time * 2 + seed + 3.6)); P(() => c.arc(0, 0, 0.16 * s, -time * 3, -time * 3 + 3)); break;
    case 'gate': P(() => { c.moveTo(-0.35 * s, -0.42 * s); c.lineTo(0.08 * s, 0); c.lineTo(-0.35 * s, 0.42 * s); }); P(() => { c.moveTo(0.12 * s, -0.42 * s); c.lineTo(0.55 * s, 0); c.lineTo(0.12 * s, 0.42 * s); }); break;
    case 'ice': for (let i = 0; i < 3; i++) { const a = (i * Math.PI) / 3; line(-Math.cos(a) * 0.55, -Math.sin(a) * 0.55, Math.cos(a) * 0.55, Math.sin(a) * 0.55); } break;
    case 'snow': for (let i = 0; i < 3; i++) { const a = (i * Math.PI) / 3 + 0.4; line(-Math.cos(a) * 0.55, -Math.sin(a) * 0.55, Math.cos(a) * 0.55, Math.sin(a) * 0.55); const ex = Math.cos(a) * 0.4, ey = Math.sin(a) * 0.4; line(ex, ey, ex + 0.16 * Math.cos(a + 0.7), ey + 0.16 * Math.sin(a + 0.7)); line(ex, ey, ex + 0.16 * Math.cos(a - 0.7), ey + 0.16 * Math.sin(a - 0.7)); } break;
    case 'flame': P(() => { c.moveTo(0, -0.58 * s); c.quadraticCurveTo(0.45 * s, -0.05 * s, 0.32 * s, 0.32 * s); c.quadraticCurveTo(0.2 * s, 0.55 * s, -0.05 * s, 0.5 * s); c.quadraticCurveTo(-0.42 * s, 0.42 * s, -0.28 * s, 0.02 * s); c.quadraticCurveTo(-0.15 * s, -0.2 * s, 0, -0.58 * s); }, true); break;
    case 'bolt': P(() => { poly(c, [[0.12, -0.6], [-0.3, 0.12], [-0.02, 0.12], [-0.12, 0.6], [0.32, -0.12], [0.04, -0.12]].map(p => [p[0] * s, p[1] * s])); }, true); break;
    case 'venom': case 'acid': P(() => { c.moveTo(0, -0.58 * s); c.quadraticCurveTo(0.42 * s, 0.05 * s, 0.3 * s, 0.38 * s); c.quadraticCurveTo(0.14 * s, 0.58 * s, 0, 0.58 * s); c.quadraticCurveTo(-0.3 * s, 0.45 * s, -0.2 * s, 0.1 * s); c.quadraticCurveTo(-0.12 * s, -0.12 * s, 0, -0.58 * s); }); circle(0.1); break;
    case 'plasma': circle(0.2, true); P(() => { c.ellipse(0, 0, 0.55 * s, 0.22 * s, 0.5, 0, Math.PI * 2); }); break;
    case 'emp': circle(0.12, true); [0.3, 0.48].forEach(r => P(() => c.arc(0, 0.1 * s, r * s, Math.PI * 1.15, Math.PI * 1.85))); break;
    case 'sun': circle(0.3); for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; line(Math.cos(a) * 0.42, Math.sin(a) * 0.42, Math.cos(a) * 0.6, Math.sin(a) * 0.6); } break;
    case 'domino': P(() => rr(c, -0.3 * s, -0.55 * s, 0.42 * s, 1.05 * s, 0.06 * s)); arrow(55, 0.4); break;
    case 'chain': P(() => { c.ellipse(-0.2 * s, 0, 0.32 * s, 0.2 * s, 0.6, 0, Math.PI * 2); }); P(() => { c.ellipse(0.2 * s, 0, 0.32 * s, 0.2 * s, 0.6, 0, Math.PI * 2); }); break;
    case 'magnet': P(() => { c.beginPath(); c.arc(0, -0.08 * s, 0.38 * s, Math.PI, 0, false); c.lineTo(0.38 * s, 0.45 * s); c.moveTo(-0.38 * s, 0.08 * s); c.lineTo(-0.38 * s, 0.45 * s); }); line(-0.38, 0.2, -0.38, 0.2); break;
    case 'honey': P(() => { for (let i = 0; i < 6; i++) { const a = Math.PI / 3 * i + 0.5; const x = Math.cos(a) * 0.5 * s, y = Math.sin(a) * 0.5 * s; i ? c.lineTo(x, y) : c.moveTo(x, y); } c.closePath(); }); circle(0.16); break;
    case 'sponge': P(() => rr(c, -0.52 * s, -0.42 * s, 1.04 * s, 0.84 * s, 0.22 * s)); [[-0.25, -0.15], [0.2, 0.1], [0.05, -0.25], [-0.1, 0.22]].forEach(([x, y]) => P(() => { c.arc(x * s, y * s, 0.1 * s, 0, Math.PI * 2); })); break;
    case 'clock': circle(0.52); line(0, 0, 0, -0.34); line(0, 0, 0.26, 0.14); break;
    case 'skull': circle(0.42); P(() => rr(c, -0.24 * s, 0.18 * s, 0.48 * s, 0.34 * s, 0.06 * s)); [[-0.18, -0.05], [0.18, -0.05]].forEach(([x, y]) => P(() => { c.arc(x * s, y * s, 0.11 * s, 0, Math.PI * 2); }, true)); break;
    case 'orb': circle(0.48); circle(0.28); break;
    case 'star': P(() => star5(c, 0.58 * s, 0.26 * s), true); break;
    case 'chest': P(() => rr(c, -0.52 * s, -0.05 * s, 1.04 * s, 0.5 * s, 0.08 * s)); P(() => { c.arc(0, -0.05 * s, 0.52 * s, Math.PI, 0); }); circle(0.12, true); break;
    case 'key': circle(0.24); line(0.2, 0.18, 0.5, 0.48); line(0.34, 0.32, 0.52, 0.3); line(0.44, 0.42, 0.62, 0.4); break;
    case 'lock': P(() => rr(c, -0.4 * s, -0.05 * s, 0.8 * s, 0.6 * s, 0.1 * s), true); P(() => { c.arc(0, -0.05 * s, 0.28 * s, Math.PI, 0); }); circle(0.12, true); break;
    case 'crown': P(() => { poly(c, [[-0.55, 0.35], [-0.55, -0.25], [-0.25, 0.05], [0, -0.4], [0.25, 0.05], [0.55, -0.25], [0.55, 0.35]].map(p => [p[0] * s, p[1] * s])); }, true); line(-0.55, 0.35, 0.55, 0.35); break;
    case 'heart':
      P(() => { c.moveTo(0, 0.5 * s); c.bezierCurveTo(-0.65 * s, 0.05 * s, -0.4 * s, -0.5 * s, 0, -0.2 * s); c.bezierCurveTo(0.4 * s, -0.5 * s, 0.65 * s, 0.05 * s, 0, 0.5 * s); }, true); break;
    case 'shield': P(() => { c.moveTo(0, -0.58 * s); c.lineTo(0.48 * s, -0.38 * s); c.lineTo(0.48 * s, 0.08 * s); c.quadraticCurveTo(0.48 * s, 0.42 * s, 0, 0.6 * s); c.quadraticCurveTo(-0.48 * s, 0.42 * s, -0.48 * s, 0.08 * s); c.lineTo(-0.48 * s, -0.38 * s); c.closePath(); }); break;
    case 'regen': circle(0.5); line(0, -0.3, 0, 0.3); line(-0.3, 0, 0.3, 0); break;
    case 'ghost': P(() => { c.moveTo(-0.42 * s, 0.5 * s); c.lineTo(-0.42 * s, -0.05 * s); c.quadraticCurveTo(-0.42 * s, -0.5 * s, 0, -0.5 * s); c.quadraticCurveTo(0.42 * s, -0.5 * s, 0.42 * s, -0.05 * s); c.lineTo(0.42 * s, 0.5 * s); c.lineTo(0.2 * s, 0.32 * s); c.lineTo(0, 0.5 * s); c.lineTo(-0.2 * s, 0.32 * s); c.closePath(); }); [[-0.15, -0.1], [0.15, -0.1]].forEach(([x, y]) => P(() => { c.arc(x * s, y * s, 0.07 * s, 0, Math.PI * 2); }, true)); break;
    case 'core': P(() => { for (let i = 0; i < 6; i++) { const a = Math.PI / 3 * i + 0.5; const x = Math.cos(a) * 0.55 * s, y = Math.sin(a) * 0.55 * s; i ? c.lineTo(x, y) : c.moveTo(x, y); } c.closePath(); }); circle(0.22, true); break;
    default: circle(0.4);
  }
}

// ---------------- block rendering ----------------
function drawBlockShape(c, def, x, y, w, h, o = {}) {
  const { time = 0, hp = def.hp, maxHp = def.hp, shield = 0, flash = 0, lockedActive = false, phased = false, burn = false, poison = false, chill = false, disabled = false, seed = 0 } = o;
  const fx = def.fx;
  c.save();
  if (phased) c.globalAlpha = 0.32;
  const cx = x + w / 2, cy = y + h / 2;
  if (fx.gate) {
    c.globalAlpha *= 0.9;
    const g = c.createLinearGradient(x, y, x + w, y + h);
    g.addColorStop(0, def.color[0] + '55'); g.addColorStop(1, def.color[1] + '44');
    rr(c, x, y, w, h, 12); c.fillStyle = g; c.fill();
    c.setLineDash([8, 6]); c.lineDashOffset = -time * 30;
    c.strokeStyle = def.color[0]; c.lineWidth = 3; c.stroke(); c.setLineDash([]);
  } else if (fx.portal) {
    const g = c.createRadialGradient(cx, cy, 4, cx, cy, w * 0.7);
    g.addColorStop(0, '#05020f'); g.addColorStop(0.75, def.color[1]); g.addColorStop(1, def.color[0]);
    rr(c, x, y, w, h, 14); c.fillStyle = g; c.fill();
    c.strokeStyle = 'rgba(255,255,255,0.5)'; c.lineWidth = 2.5; c.stroke();
  } else {
    const spr = blockSprites[def.id];
    if (spr && spr.complete && spr.naturalWidth) {
      // Blender sprite: map front face onto tile (88% centered, so the lit top
      // strip sits in the 8px gap instead of covering the tile above).
      const sc = (w * 0.88) / (SPRITE_FRONT.x1 - SPRITE_FRONT.x0);
      const fcxS = (SPRITE_FRONT.x0 + SPRITE_FRONT.x1) / 2, fcyS = (SPRITE_FRONT.y0 + SPRITE_FRONT.y1) / 2;
      c.save();
      if (o.shadow !== false) {
        c.shadowColor = 'rgba(0,0,0,0.45)'; c.shadowBlur = 9; c.shadowOffsetY = 5;
      }
      c.drawImage(spr, cx - fcxS * sc, cy - fcyS * sc, SPRITE_RES * sc, SPRITE_RES * sc);
      c.restore();
      if (burn) { rr(c, x, y, w, h, 10); c.strokeStyle = '#ffb52e'; c.lineWidth = 4; c.stroke(); }
      if (chill) { rr(c, x + 2, y + 2, w - 4, h - 4, 9); c.strokeStyle = '#a8ecff'; c.lineWidth = 3; c.stroke(); }
    } else {
      // Vector fallback (before sprite loads / if asset missing)
      const g = c.createLinearGradient(x, y, x, y + h);
      g.addColorStop(0, def.color[0]); g.addColorStop(1, def.color[1]);
      rr(c, x, y, w, h, 10); c.fillStyle = g; c.fill();
      c.strokeStyle = burn ? '#ffb52e' : 'rgba(255,255,255,0.5)'; c.lineWidth = burn ? 4 : 2.5; c.stroke();
      rr(c, x + 4, y + 4, w - 8, h - 8, 7);
      c.strokeStyle = 'rgba(255,255,255,0.20)'; c.lineWidth = 2; c.stroke();
      if (chill) { rr(c, x + 2, y + 2, w - 4, h - 4, 9); c.strokeStyle = '#a8ecff'; c.lineWidth = 3; c.stroke(); }
      c.beginPath(); c.arc(cx, cy, Math.min(w, h) * 0.30, 0, Math.PI * 2);
      c.fillStyle = 'rgba(255,255,255,0.16)'; c.fill();
      c.strokeStyle = 'rgba(255,255,255,0.35)'; c.lineWidth = 2; c.stroke();
    }
  }
  // icon (ink chosen by tile luminance so it reads on light and dark blocks)
  const lum = (() => {
    const hex = def.color[1].replace('#', '');
    const r = parseInt(hex.slice(0, 2), 16), gg = parseInt(hex.slice(2, 4), 16), b = parseInt(hex.slice(4, 6), 16);
    return (0.299 * r + 0.587 * gg + 0.114 * b) / 255;
  })();
  c.save(); c.translate(cx, cy);
  drawIcon(c, def.icon, Math.min(w, h) * 0.34, time, seed, lum < 0.5);
  c.restore();
  if (disabled) {
    c.globalAlpha *= 0.75;
    rr(c, x, y, w, h, 12); c.fillStyle = 'rgba(90,90,110,0.45)'; c.fill();
    c.strokeStyle = '#8ab8ff'; c.lineWidth = 4;
    c.beginPath(); c.moveTo(x + 10, y + h - 10); c.lineTo(x + w - 10, y + 10); c.stroke();
    c.fillStyle = '#dfeaff'; c.font = `800 ${Math.round(h * 0.2)}px system-ui`; c.textAlign = 'center';
    c.fillText('EMP', cx, y + h - 8);
  }
  if (flash > 0) { rr(c, x, y, w, h, 12); c.fillStyle = `rgba(255,255,255,${clamp(flash, 0, 0.12) / 0.12 * 0.75})`; c.fill(); }
  // damage cracks (deterministic per block): appear below 65% HP, worsen below 35%
  if (!def.utility && maxHp > 1 && hp > 0 && hp / maxHp < 0.65) {
    const ratio = hp / maxHp;
    let sRand = (seed * 2654435761 + def.id * 97) >>> 0;
    const rnd = () => { sRand = (sRand * 1664525 + 1013904223) >>> 0; return sRand / 4294967296; };
    const nCracks = ratio < 0.35 ? 3 : 2;
    c.save();
    rr(c, x, y, w, h, 12); c.clip();
    c.strokeStyle = `rgba(18,8,32,${0.35 + (0.65 - ratio) * 0.7})`; c.lineWidth = 2.2; c.lineCap = 'round';
    for (let ci = 0; ci < nCracks; ci++) {
      let px = x + w * (0.25 + rnd() * 0.5), py = y + h * (0.2 + rnd() * 0.3);
      c.beginPath(); c.moveTo(px, py);
      const segs = 3 + Math.floor(rnd() * 2);
      for (let si = 0; si < segs; si++) {
        px += (rnd() - 0.5) * w * 0.4; py += (rnd() - 0.2) * h * 0.34;
        c.lineTo(clamp(px, x + 4, x + w - 4), clamp(py, y + 4, y + h - 4));
      }
      c.stroke();
    }
    c.restore();
  }
  if (poison) {
    c.fillStyle = 'rgba(140,255,90,0.85)';
    [[0.25, 0.78], [0.5, 0.85], [0.75, 0.78]].forEach(([px, py]) => { c.beginPath(); c.arc(x + w * px, y + h * py, 4, 0, Math.PI * 2); c.fill(); });
  }
  if (lockedActive) {
    rr(c, x, y, w, h, 12); c.fillStyle = 'rgba(30,28,40,0.38)'; c.fill();
    c.save(); c.translate(x + w - 16, y + 16); c.scale(0.45, 0.45);
    c.strokeStyle = '#fff'; c.lineWidth = 5; rr(c, -16, -2, 32, 28, 6); c.stroke();
    c.beginPath(); c.arc(0, -2, 11, Math.PI, 0); c.stroke(); c.restore();
  }
  // hp badge — bottom-center (symmetric; pulses on hit flash)
  if (!def.utility && maxHp > 1) {
    const txt = `${Math.max(0, Math.ceil(hp))}`;
    const pulse = 1 + clamp(flash, 0, 0.12) * 1.6;
    c.font = `800 ${Math.round(h * 0.23 * pulse)}px system-ui`;
    const tw = c.measureText(txt).width + 14;
    rr(c, cx - tw / 2, y + h - h * 0.32 - 4, tw, h * 0.32, 8); c.fillStyle = 'rgba(8,4,24,0.62)'; c.fill();
    c.fillStyle = '#fff'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(txt, cx, y + h - h * 0.16 - 4);
    c.textBaseline = 'alphabetic';
  }
  if (shield > 0) {
    c.font = `800 ${Math.round(h * 0.21)}px system-ui`;
    const txt = `S${shield}`;
    const tw = c.measureText(txt).width + 14;
    rr(c, cx - tw / 2, y + 4, tw, h * 0.3, 8); c.fillStyle = 'rgba(30,80,220,0.78)'; c.fill();
    c.strokeStyle = '#a8c8ff'; c.lineWidth = 2; c.stroke();
    c.fillStyle = '#fff'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(txt, cx, y + 4 + h * 0.16);
    c.textBaseline = 'alphabetic';
  }
  c.restore();
}
function isPhasedOff(b, time) {
  if (!b.def.fx.phasing) return false;
  const cyc = b.def.fx.phasing.onSec + b.def.fx.phasing.offSec;
  return ((time + b.pulsePhase) % cyc) >= b.def.fx.phasing.onSec;
}

// ---------------- main render ----------------
function render(nowMs) {
  const t = nowMs / 1000;
  ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
  ctx.clearRect(0, 0, view.w, view.h);
  // background (generated nebula art), cover-fit
  if (bgImg.complete && bgImg.naturalWidth) {
    const s = Math.max(view.w / bgImg.naturalWidth, view.h / bgImg.naturalHeight);
    ctx.drawImage(bgImg, (view.w - bgImg.naturalWidth * s) / 2, (view.h - bgImg.naturalHeight * s) / 2, bgImg.naturalWidth * s, bgImg.naturalHeight * s);
  } else {
    const g = ctx.createLinearGradient(0, 0, 0, view.h);
    g.addColorStop(0, '#1b0b44'); g.addColorStop(1, '#0b0620'); ctx.fillStyle = g; ctx.fillRect(0, 0, view.w, view.h);
  }
  ctx.fillStyle = 'rgba(5,2,18,0.35)'; ctx.fillRect(0, 0, view.w, view.h);

  ctx.save();
  ctx.translate(view.ox, view.oy);
  ctx.scale(view.scale, view.scale);
  if (shake > 0.2) { ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake); shake *= 0.88; }

  // field frame
  rr(ctx, 3, 3, FIELD_W - 6, FIELD_H - 6, 16);
  ctx.fillStyle = 'rgba(10,6,32,0.55)'; ctx.fill();
  ctx.strokeStyle = 'rgba(120,220,255,0.75)'; ctx.lineWidth = 3; ctx.stroke();
  // grid dots
  ctx.fillStyle = 'rgba(160,180,255,0.13)';
  for (let cx = 1; cx < FIELD_W; cx += CELL) for (let cy = GRID_TOP; cy < FIELD_H; cy += CELL) {
    ctx.beginPath(); ctx.arc(cx, cy, 2.4, 0, Math.PI * 2); ctx.fill();
  }
  // drain strip at bottom
  const dg = ctx.createLinearGradient(0, FIELD_H - 26, 0, FIELD_H);
  dg.addColorStop(0, 'rgba(255,60,90,0)'); dg.addColorStop(1, 'rgba(255,60,90,0.30)');
  ctx.fillStyle = dg; ctx.fillRect(4, FIELD_H - 26, FIELD_W - 8, 22);

  // twinkling stars inside field (slow parallax drift, bigger stars faster)
  for (const st of stars) {
    ctx.globalAlpha = 0.35 + 0.35 * Math.sin(t * 1.7 + st.p);
    const sx = (st.x + t * st.r * 5) % FIELD_W;
    ctx.fillStyle = '#cfe8ff'; ctx.beginPath(); ctx.arc(sx, st.y, st.r, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;

  if (!sim) { ctx.restore(); return; }

  // aim preview (damage-accurate first-ball path + first-hit intel)
  if (sim.phase === 'aim' && screen === 'game' && !paused) {
    const info = {};
    const pts = previewTrajectory(sim.blocks, aimAngle, 7, info, { ballType: sim.spawnQueue && sim.spawnQueue[0] });
    if (pts.length > 1) {
      ctx.save();
      ctx.setLineDash([12, 10]); ctx.lineDashOffset = -t * 60;
      ctx.strokeStyle = 'rgba(140,240,255,0.95)'; ctx.lineWidth = 3.5; ctx.lineCap = 'round';
      ctx.shadowColor = '#5ce1ff'; ctx.shadowBlur = 10;
      ctx.beginPath(); ctx.moveTo(pts[0].x, pts[0].y);
      for (const p of pts.slice(1)) ctx.lineTo(p.x, p.y);
      ctx.stroke(); ctx.setLineDash([]);
      for (const p of pts.slice(1, -1)) { ctx.beginPath(); ctx.arc(p.x, p.y, 6, 0, Math.PI * 2); ctx.strokeStyle = 'rgba(255,210,63,0.9)'; ctx.lineWidth = 3; ctx.stroke(); }
      ctx.shadowBlur = 0;
      // chevrons along the path showing direction of travel
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      let acc = 0, nextChev = 40;
      for (let i = 1; i < pts.length; i++) {
        const ax = pts[i - 1].x, ay = pts[i - 1].y, bx = pts[i].x, by = pts[i].y;
        const segLen = Math.hypot(bx - ax, by - ay);
        if (segLen < 1) continue;
        const ux = (bx - ax) / segLen, uy = (by - ay) / segLen;
        while (nextChev <= acc + segLen) {
          const d = nextChev - acc;
          const px = ax + ux * d, py = ay + uy * d;
          const ang = Math.atan2(uy, ux);
          ctx.save(); ctx.translate(px, py); ctx.rotate(ang);
          ctx.beginPath(); ctx.moveTo(7, 0); ctx.lineTo(-5, -6); ctx.lineTo(-5, 6); ctx.closePath(); ctx.fill();
          ctx.restore();
          nextChev += 56;
        }
        acc += segLen;
      }
      // first-hit reticle + intel chip
      if (info.firstHit && info.firstHitPoint) {
        const fp = info.firstHitPoint, fh = info.firstHit;
        const pr = 13 + Math.sin(t * 6) * 2.5;
        ctx.strokeStyle = '#ffd23f'; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(fp.x, fp.y, pr, 0, Math.PI * 2); ctx.stroke();
        ctx.beginPath(); ctx.arc(fp.x, fp.y, pr + 7, t * 2, t * 2 + 1.9); ctx.stroke();
        const label = `${fh.def.name}${fh.def.utility ? '' : ` · HP ${Math.max(0, Math.ceil(fh.hp))}${fh.shield ? ` +S${fh.shield}` : ''}`}`;
        ctx.font = '800 15px system-ui';
        const tw = ctx.measureText(label).width + 20;
        const chipX = clamp(fp.x - tw / 2, 8, FIELD_W - tw - 8);
        const chipY = clamp(fp.y - 52, 6, FIELD_H - 40);
        rr(ctx, chipX, chipY, tw, 30, 10);
        ctx.fillStyle = 'rgba(8,4,24,0.85)'; ctx.fill();
        ctx.strokeStyle = '#ffd23f'; ctx.lineWidth = 2; ctx.stroke();
        ctx.fillStyle = '#ffffff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(label, chipX + tw / 2, chipY + 16);
        ctx.textBaseline = 'alphabetic';
      }
      ctx.restore();
    }
  }

  // blocks (with staggered ease-out-back intro animation per level)
  const introNow = performance.now();
  for (const b of sim.blocks) {
    if (!b.alive) continue;
    const local = (introNow - levelStartAt) / 1000 - (b.row * 0.07 + b.col * 0.025);
    if (local < 0 && screen === 'game') continue;
    const k = clamp(local / 0.45, 0, 1);
    const ease = 1 + 2.7 * Math.pow(k - 1, 3) + 1.7 * Math.pow(k - 1, 2); // easeOutBack
    const sc = k >= 1 ? 1 : Math.max(0.05, ease);
    ctx.save();
    if (sc < 1) { ctx.translate(b.cx, b.cy); ctx.scale(sc, sc); ctx.translate(-b.cx, -b.cy); }
    drawBlockShape(ctx, b.def, b.x, b.y, b.w, b.h, {
      time: t, hp: b.hp, maxHp: b.maxHp, shield: b.shield, flash: b.flashT,
      lockedActive: b.locked && !sim.unlocked, phased: isPhasedOff(b, sim.time),
      burn: b.burnT > 0, poison: b.poisonT > 0 || b.acidT > 0, chill: b.chillT > 0,
      disabled: b.disabled, seed: b.uid,
    });
    ctx.restore();
  }

  // zap lines
  for (const z of zapLines) {
    ctx.save(); ctx.globalAlpha = clamp(z.life / 0.18, 0, 1);
    ctx.strokeStyle = '#ffe88a'; ctx.lineWidth = 3.5; ctx.shadowColor = '#ffd23f'; ctx.shadowBlur = 12;
    ctx.beginPath(); ctx.moveTo(z.x1, z.y1);
    const mx = (z.x1 + z.x2) / 2 + (Math.random() - 0.5) * 26, my = (z.y1 + z.y2) / 2 + (Math.random() - 0.5) * 26;
    ctx.lineTo(mx, my); ctx.lineTo(z.x2, z.y2); ctx.stroke(); ctx.restore();
  }

  // balls: AssetGen fireball sprite (slowly tumbling) with glow; gradient fallback.
  // Non-Standard types carry their type colour as glow + ring so a mixed
  // burst reads at a glance (and radius comes from the ball itself).
  for (const ball of sim.balls) {
    const bt = BALL_MAP[ball.typeId] || BALL_MAP.standard;
    const R = ball.r || BALL_R;
    ctx.save();
    ctx.shadowColor = bt.color; ctx.shadowBlur = 16;
    if (orbImg.complete && orbImg.naturalWidth) {
      const S = R * 3.4;
      ctx.translate(ball.x, ball.y);
      ctx.rotate(((ball.id * 137) % 360) * Math.PI / 180 + ball.life * 1.5);
      ctx.drawImage(orbImg, -S / 2, -S / 2, S, S);
      ctx.rotate(-(((ball.id * 137) % 360) * Math.PI / 180 + ball.life * 1.5));
      ctx.translate(-ball.x, -ball.y);
    } else {
      const g = ctx.createRadialGradient(ball.x - 3, ball.y - 3, 1, ball.x, ball.y, R + 2);
      g.addColorStop(0, '#ffffff'); g.addColorStop(0.55, bt.color); g.addColorStop(1, '#241058');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(ball.x, ball.y, R, 0, Math.PI * 2); ctx.fill();
    }
    if (ball.typeId && ball.typeId !== 'standard') {
      ctx.beginPath(); ctx.arc(ball.x, ball.y, R + 2.5, 0, Math.PI * 2);
      ctx.strokeStyle = bt.color; ctx.lineWidth = 2.5; ctx.stroke();
      if (ball.explodeOnHit && !ball.explosionUsed) { // armed explosive pulses
        ctx.beginPath(); ctx.arc(ball.x, ball.y, R + 6 + Math.sin(t * 9 + ball.id) * 2, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(255,56,96,0.65)'; ctx.lineWidth = 1.6; ctx.stroke();
      }
    }
    ctx.restore();
  }

  // explosion sprite flashes (AssetGen cartoon burst)
  if (explosionImg.complete && explosionImg.naturalWidth) {
    for (const f of flashes) {
      const k = 1 - f.life / f.maxLife;
      ctx.save();
      ctx.globalAlpha = (1 - k) * 0.95;
      ctx.translate(f.x, f.y); ctx.rotate(f.rot);
      const S = f.size * (0.55 + 0.75 * k);
      ctx.drawImage(explosionImg, -S / 2, -S / 2, S, S);
      ctx.restore();
    }
  }

  // particles / rings / floaters
  for (const p of particles) {
    ctx.globalAlpha = clamp(p.life / p.maxLife, 0, 1);
    ctx.fillStyle = p.color; ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
  for (const r of rings) {
    const k = 1 - r.life / r.maxLife;
    ctx.globalAlpha = (1 - k) * 0.9;
    ctx.strokeStyle = r.color; ctx.lineWidth = 5 * (1 - k) + 1;
    ctx.beginPath(); ctx.arc(r.x, r.y, 8 + r.r * k * 0.55, 0, Math.PI * 2); ctx.stroke();
  }
  ctx.globalAlpha = 1;
  for (const f of floaters) {
    ctx.globalAlpha = clamp(f.life / 1.15, 0, 1);
    ctx.font = `900 ${f.size}px system-ui`; ctx.textAlign = 'center';
    ctx.strokeStyle = 'rgba(10,4,24,0.8)'; ctx.lineWidth = 5; ctx.strokeText(f.text, f.x, f.y);
    ctx.fillStyle = f.color; ctx.fillText(f.text, f.x, f.y);
  }
  ctx.globalAlpha = 1;

  // shooter
  drawShooter(t);
  ctx.restore();
}

function drawShooter(t) {
  const recoilPx = recoil; recoil = Math.max(0, recoil - 0.6);
  const aiming = sim && sim.phase === 'aim';
  ctx.save();
  ctx.translate(SHOOTER.x, SHOOTER.y);
  // static ground shadow + (aim-phase) pulse ring under the unit
  const sh = ctx.createRadialGradient(0, 14, 6, 0, 14, 66);
  sh.addColorStop(0, 'rgba(0,0,0,0.55)'); sh.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = sh;
  ctx.beginPath(); ctx.ellipse(0, 14, 66, 24, 0, 0, Math.PI * 2); ctx.fill();
  if (aiming) {
    ctx.strokeStyle = `rgba(92,225,255,${0.35 + 0.25 * Math.sin(t * 3.2)})`;
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.ellipse(0, 8, 70, 25, 0, 0, Math.PI * 2); ctx.stroke();
  }
  // queued balls arc (visual only) — glowing spheres like the projectiles
  if (aiming) {
    const q = Math.min(sim.pending, 9);
    for (let i = 0; i < q; i++) {
      const a = Math.PI * (0.15 + 0.7 * (i / Math.max(1, q - 1 || 1)));
      const bx = Math.cos(a) * 88, by = 26 - Math.sin(a) * 32;
      const bt = BALL_MAP[sim.spawnQueue && sim.spawnQueue[i]] || BALL_MAP.standard;
      const g = ctx.createRadialGradient(bx - 2.5, by - 2.5, 1, bx, by, 8);
      g.addColorStop(0, '#ffffff'); g.addColorStop(0.55, bt.color); g.addColorStop(1, '#241058');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(bx, by, 7.5, 0, Math.PI * 2); ctx.fill();
    }
  }
  // turret (Blender sprite, rotated to aim; vector fallback until loaded)
  const a = (sim && sim.phase === 'firing' ? sim.aimAngle : aimAngle) * Math.PI / 180;
  ctx.rotate(a);
  ctx.translate(0, recoilPx * 0.7);
  if (shooterImg.complete && shooterImg.naturalWidth) {
    const DW = 240, sc = DW / SHOOTER_RES;
    ctx.drawImage(shooterImg, -SHOOTER_PIVOT.x * sc, -SHOOTER_PIVOT.y * sc, DW, DW);
  } else {
    const bg = ctx.createLinearGradient(-14, 10, 14, -44);
    bg.addColorStop(0, '#7a5cff'); bg.addColorStop(1, '#3d2a8f');
    rr(ctx, -15, -52, 30, 62, 12); ctx.fillStyle = bg; ctx.fill();
    ctx.strokeStyle = 'rgba(200,180,255,0.9)'; ctx.lineWidth = 2.5; ctx.stroke();
    ctx.beginPath(); ctx.arc(0, -52, 13, 0, Math.PI * 2); ctx.fillStyle = '#241058'; ctx.fill();
    ctx.strokeStyle = '#5ce1ff'; ctx.stroke();
  }
  ctx.restore();
}

// ---------------- HUD ----------------
const hudCache = {};
function setText(id, v) { if (hudCache[id] !== v) { hudCache[id] = v; $(id).textContent = v; } }
function updateHUD() {
  if (!sim) return;
  setText('hud-blocks-label', sim.targetGids ? 'TARGETS' : 'BLOCKS');
  setText('hud-blocks', String(sim.targetGids ? remainingTargets(sim) : remainingDestructible(sim)));
  const ballsLeft = sim.phase === 'aim' ? sim.pending : sim.pending + sim.balls.length;
  setText('hud-balls', String(ballsLeft));
  setText('hud-score', sim.score.toLocaleString());
  const comboEl = $('combo');
  if (sim.combo > 1 && sim.phase === 'firing') {
    comboEl.classList.remove('hidden');
    setText('combo', `COMBO ×${sim.combo}`);
  } else comboEl.classList.add('hidden');
  $('aim-banner').classList.toggle('hidden', spectating || !(screen === 'game' && sim.phase === 'aim' && !paused));
  $('btn-launch').disabled = spectating || sim.phase !== 'aim';
  $('loadout').classList.toggle('locked', spectating || sim.phase !== 'aim');
  $('loadout').classList.toggle('mode-locked', !!lockedAllocationFor(currentLevel));
  setText('loadout-budget', `${sim.burstCost} / ${sim.burstBudget} PTS · ${sim.pending} BALLS QUEUED`);
}

// ---------------- encyclopedia ----------------
let encyclopediaBuilt = false;
function buildEncyclopedia() {
  const famSel = $('illo-family');
  if (!famSel.options.length) {
    for (const f of ['All families', ...FAMILIES]) {
      const op = document.createElement('option'); op.value = f; op.textContent = f; famSel.appendChild(op);
    }
  }
  const render = () => {
    const q = ($('illo-search').value || '').toLowerCase();
    const fam = famSel.value;
    const grid = $('illo-grid'); grid.innerHTML = '';
    for (const def of BLOCKS) {
      if (fam !== 'All families' && def.family !== fam) continue;
      if (q && !(def.name.toLowerCase().includes(q) || def.desc.toLowerCase().includes(q) || def.family.toLowerCase().includes(q) || String(def.id) === q)) continue;
      const card = document.createElement('div'); card.className = 'block-card';
      const cvs = document.createElement('canvas'); cvs.width = 128; cvs.height = 128;
      const c = cvs.getContext('2d');
      drawBlockShape(c, def, 8, 8, 112, 112, { time: 0.8, hp: def.hp, maxHp: def.hp, shield: def.fx.shield || 0, seed: def.id });
      card.appendChild(cvs);
      const meta = [`#${def.id} ${def.family}`];
      if (!def.utility) meta.push(`HP ${def.hp}${def.fx.shield ? ` + shield ${def.fx.shield}` : ''} · ${def.score}pts`);
      else meta.push('Indestructible utility');
      card.insertAdjacentHTML('beforeend',
        `<div class="bc-name">${def.name}</div><div class="bc-meta">${meta.join(' · ')}</div><div class="bc-desc">${def.desc}</div>`);
      grid.appendChild(card);
    }
    if (!grid.children.length) grid.innerHTML = '<p class="panel-note">No blocks match.</p>';
  };
  $('illo-search').oninput = render;
  famSel.onchange = render;
  if (!encyclopediaBuilt) { encyclopediaBuilt = true; render(); }
  else render();
}

// ---------------- main loop ----------------
let lastMs = 0;
function frame(nowMs) {
  requestAnimationFrame(frame);
  if (!lastMs) lastMs = nowMs;
  let dt = Math.min((nowMs - lastMs) / 1000, 0.1);
  lastMs = nowMs;

  if (sim && screen === 'game' && !paused && sim.phase !== 'done') {
    if (sim.phase === 'firing') {
      const h = 1 / 60;
      const activeSpeed = spectating ? (spectateTargetSpeed || 1) : SPEEDS[settings.speedIdx];
      simAccum = Math.min(simAccum + dt * activeSpeed, h * 14);
      while (simAccum >= h && sim.phase !== 'done') {
        stepSimulation(sim, h);
        simAccum -= h;
      }
      // ball trails
      for (const b of sim.balls) {
        if (Math.random() < 0.7) particles.push({ x: b.x, y: b.y, vx: -b.vx * 0.05, vy: -b.vy * 0.05, life: 0.28, maxLife: 0.28, color: (BALL_MAP[b.typeId] || BALL_MAP.standard).color, size: 3.2 });
      }
    }
    if (sim.phase === 'done') {
      if (spectating) {
        if (!spectateDoneTold) { spectateDoneTold = true; updateSpectateBanner(); }
      } else if (!resultShown && resultTimer < 0) {
        resultTimer = (mode === 'race' && sim.result === 'win') ? 0.35 : 0.75;
      }
    }
  }
  // Also arm when the sim reached 'done' outside the stepping block above
  // (e.g. BBB.stepSeconds in automated playtests, or a tab-switch pause).
  if (sim && screen === 'game' && sim.phase === 'done') {
    if (spectating) {
      if (!spectateDoneTold) { spectateDoneTold = true; updateSpectateBanner(); }
    } else if (!resultShown && resultTimer < 0) {
      resultTimer = (mode === 'race' && sim.result === 'win') ? 0.35 : 0.75;
    }
  }
  if (!spectating && resultTimer > 0) {
    resultTimer -= dt;
    if (resultTimer <= 0) { resultTimer = -1; showResult(); }
  }

  // drain engine events into fx/audio
  if (sim && sim.events.length) processEvents(sim.events.splice(0, sim.events.length));

  // fx updates
  const fdt = dt;
  for (const p of particles) { p.x += p.vx * fdt; p.y += p.vy * fdt; p.vy += 320 * fdt; p.vx *= 0.985; p.life -= fdt; }
  particles = particles.filter(p => p.life > 0);
  for (const r of rings) r.life -= fdt;
  rings = rings.filter(r => r.life > 0);
  for (const f of floaters) { f.y -= 42 * fdt; f.life -= fdt; }
  floaters = floaters.filter(f => f.life > 0);
  for (const f of flashes) f.life -= fdt;
  flashes = flashes.filter(f => f.life > 0);
  for (const z of zapLines) z.life -= fdt;
  zapLines = zapLines.filter(z => z.life > 0);

  // burn ambience
  if (sim) for (const b of sim.blocks) {
    if (b.alive && b.burnT > 0 && Math.random() < 0.12)
      particles.push({ x: b.cx + (Math.random() - 0.5) * b.w, y: b.y + 6, vx: (Math.random() - 0.5) * 40, vy: -120 - Math.random() * 80, life: 0.45, maxLife: 0.45, color: Math.random() < 0.5 ? '#ff9a3d' : '#ffd23f', size: 3.5 });
  }

  render(nowMs);
  if (screen === 'game') updateHUD();
  if (mode === 'race' && raceRoom?.status === 'RACING') updateRaceClock();
}

// ---------------- forge editor ----------------
function startSoloForge() {
  forgeIsMultiplayer = false;
  forgeObjectiveIdx = 0;
  forgeRows = emptyForgeRows();
  forgeProven = false;
  forgeProveAttempts = 0;
  forgeWaiting = false;
  forgeFlash = '';
  soloSession = {
    gameMode: 'forge-duel', stageIndex: 0, levelIds: [], score: 0, clears: 0,
    lives: GAUNTLET_LIVES, seed: 1, depth: 1,
  };
  openForgeEditor({ multiplayer: false });
}

function openForgeEditor({ multiplayer = null } = {}) {
  if (multiplayer != null) forgeIsMultiplayer = multiplayer;
  else if (raceRoom?.status === 'FORGING') forgeIsMultiplayer = true;
  provingForge = false;
  if (forgeIsMultiplayer && raceRoom) {
    const me = raceRoom.players.find(p => p.id === raceClient.playerId);
    forgeWaiting = Boolean(me?.forgeSubmitted);
  }
  if (!soloSession || soloSession.gameMode !== 'forge-duel') {
    soloSession = { gameMode: 'forge-duel', stageIndex: 0, levelIds: [], score: 0, clears: 0, lives: GAUNTLET_LIVES, seed: 1, depth: 1 };
  }
  mode = 'forge-duel';
  screen = 'forge';
  paused = false;
  showGameUI(false);
  hideScreens();
  $('screen-forge').classList.remove('hidden');
  $('btn-forge-menu').textContent = forgeIsMultiplayer ? 'LEAVE ROOM' : '✕';
  buildForgePalette();
  refreshForgeUI();
}

function buildForgePalette() {
  const pal = $('forge-palette');
  if (pal.children.length) return;
  const mkBtn = (token, label, color) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'forge-pal-btn';
    b.dataset.forgeBlock = String(token);
    b.innerHTML = `<span class="swatch" style="background:${color}"></span>${label}`;
    pal.appendChild(b);
    return b;
  };
  mkBtn('.', 'Eraser', 'transparent');
  for (const gid of FORGE_PALETTE) {
    const def = BLOCK_MAP[gid];
    if (!def) continue;
    const cost = def.utility ? 'util' : `HP ${def.hp}${def.fx.shield ? `+S${def.fx.shield}` : ''}`;
    mkBtn(gid, `${def.name} · ${cost}`, def.color[1]);
  }
}

function currentForgeVerdict() {
  return forgeIsMultiplayer
    ? validateForgeBoard(forgeRows)
    : validateForgeBoard(forgeRows, { objectiveIndex: forgeObjectiveIdx });
}

function refreshForgeUI() {
  if (!$('screen-forge')) return;
  const v = currentForgeVerdict();
  const obj = FORGE_OBJECTIVES[forgeObjectiveIdx % FORGE_OBJECTIVES.length];
  $('forge-objective').textContent = forgeIsMultiplayer
    ? `Build a board (${FORGE_COLS}×${FORGE_ROWS}, max ${FORGE_HP_BUDGET} HP). Press TEST BOARD and beat your own board with one burst to prove it is beatable, then SUBMIT. Rival boards are swapped at race start.`
    : `Round ${forgeObjectiveIdx + 1} — ${soloSession?.clears || 0} board(s) submitted · Best score ${forgeBestScore.toLocaleString()} · Objective: ${obj.name} — ${obj.desc}`;
  $('forge-budget').textContent = v.rows
    ? `HP ${v.hpTotal}/${FORGE_HP_BUDGET} · ${v.blockCount} blocks · Breaker burst ${v.burst} pts${forgeProven ? ' · ✓ PROVEN beatable' : ''}`
    : 'Invalid board shape.';

  const statusEl = $('forge-status');
  if (forgeWaiting) statusEl.textContent = 'Submitted — waiting for the other builders…';
  else if (forgeFlash) statusEl.textContent = forgeFlash;
  else if (!v.ok) statusEl.textContent = v.errors.join(' ');
  else if (forgeProven) statusEl.textContent = '✓ Proven beatable — ready to submit!';
  else statusEl.textContent = 'Board valid. Press TEST BOARD and beat it with one burst to prove it.';

  // palette selection state
  document.querySelectorAll('.forge-pal-btn').forEach(b => {
    b.classList.toggle('selected', String(b.dataset.forgeBlock) === String(forgeSelected));
    b.disabled = forgeWaiting;
  });

  // grid
  const grid = $('forge-grid');
  grid.replaceChildren();
  forgeRows.forEach((row, r) => {
    row.forEach((tok, c) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'forge-cell' + (tok !== '.' ? ' filled' : '');
      btn.dataset.r = String(r); btn.dataset.c = String(c);
      btn.disabled = forgeWaiting;
      const def = tok !== '.' ? BLOCK_MAP[Number(tok)] : null;
      btn.setAttribute('aria-label', def ? `${def.name} at column ${c + 1}, row ${r + 1}` : `Empty cell column ${c + 1}, row ${r + 1}`);
      if (def) {
        const cvs = document.createElement('canvas');
        cvs.width = 56; cvs.height = 56;
        drawBlockShape(cvs.getContext('2d'), def, 3, 3, 50, 50, { time: 0.8, hp: def.hp, maxHp: def.hp, shield: def.fx.shield || 0, seed: def.id });
        btn.appendChild(cvs);
      } else {
        btn.textContent = '·';
      }
      grid.appendChild(btn);
    });
  });

  $('btn-forge-clear').disabled = forgeWaiting;
  $('btn-forge-test').disabled = forgeWaiting || !v.ok;
  $('btn-forge-submit').disabled = forgeWaiting || !v.ok || !forgeProven;
  $('btn-forge-submit').textContent = forgeIsMultiplayer ? 'SUBMIT BOARD ▸' : 'submit & next round ▸';
}

function placeForgeCell(r, c) {
  if (forgeWaiting) return;
  const cur = forgeRows[r][c];
  const next = String(forgeSelected);
  forgeRows[r][c] = (next !== '.' && cur === next) ? '.' : next;
  forgeProven = false;
  forgeFlash = '';
  refreshForgeUI();
}

function testForgeBoard() {
  AudioSys.ensure();
  const v = currentForgeVerdict();
  if (!v.ok) { forgeFlash = v.errors.join(' '); refreshForgeUI(); return; }
  provingForge = true;
  forgeProveAttempts = 0;
  forgeFlash = '';
  const lvl = forgeRowsToLevel(forgeRows, {
    id: 9200,
    name: 'Prove: Forge Board',
    sub: forgeIsMultiplayer ? 'Beat your own board with one burst to prove it' : `Round ${forgeObjectiveIdx + 1}: beat your own board`,
    burst: v.burst,
  });
  startLevel(lvl, 'forge-duel');
}

function submitForgeBoardSolo() {
  const v = currentForgeVerdict();
  if (!v.ok || !forgeProven) return;
  const pts = Math.max(100, 500 + v.hpTotal * 10 - forgeProveAttempts * 150);
  if (soloSession) { soloSession.score += pts; soloSession.clears += 1; }
  forgeBestScore = Math.max(forgeBestScore, soloSession?.score || 0);
  store.set('bbb_forge_best', forgeBestScore);
  if (soloSession) {
    submitOnlineScore('forge-duel', { score: soloSession.score, clears: soloSession.clears }, { showOnResult: false });
  }
  forgeFlash = `Submitted! +${pts.toLocaleString()} pts (first-try bonus included). Total ${soloSession.score.toLocaleString()}. Next objective unlocked.`;
  forgeObjectiveIdx = (forgeObjectiveIdx + 1) % FORGE_OBJECTIVES.length;
  forgeRows = emptyForgeRows();
  forgeProven = false;
  forgeProveAttempts = 0;
  refreshForgeUI();
}

function submitForgeBoard() {
  if (forgeIsMultiplayer) {
    const v = validateForgeBoard(forgeRows);
    if (!v.ok || !forgeProven) return;
    forgeWaiting = true;
    forgeFlash = 'Submitted — waiting for the other builders…';
    raceClient.submitForgeBoard(forgeRows.map(r => [...r]));
    refreshForgeUI();
  } else {
    submitForgeBoardSolo();
  }
}

// ---------------- multiplayer race (1-4P) ----------------
function announceRace(text) {
  const el = $('race-live-region');
  if (!el) return;
  let msg = text;
  if (msg === lastLiveMsg) msg += '\u00A0';
  lastLiveMsg = msg;
  el.textContent = '';
  requestAnimationFrame(() => { el.textContent = msg; });
}

function setRoomUrlParam(code) {
  if (!window.history?.replaceState) return;
  try {
    const url = new URL(window.location.href);
    if (code) url.searchParams.set('room', code);
    else url.searchParams.delete('room');
    window.history.replaceState({}, '', url.toString());
  } catch {}
}

function getInviteUrl(code) {
  const isLocal = !location.protocol.startsWith('http')
    || location.hostname === 'localhost'
    || location.hostname === '127.0.0.1';
  const base = isLocal ? PUBLIC_GAME_URL : `${window.location.origin}${window.location.pathname}`;
  return `${base}?room=${code}`;
}

let activeQrUrl = PUBLIC_GAME_URL;
let activeQrTitle = 'BALLLLLLLS!';
function openQrDialog({ url = PUBLIC_GAME_URL, title = 'Share Game QR', subtitle = 'Scan with a phone camera to open the game.', eyebrow = 'SCAN TO PLAY' } = {}) {
  activeQrUrl = url;
  activeQrTitle = title;
  $('qr-dialog-eyebrow').textContent = eyebrow;
  $('qr-dialog-heading').textContent = title;
  $('qr-dialog-sub').textContent = subtitle;
  $('qr-url-text').textContent = url;
  $('qr-svg-wrap').innerHTML = renderQrSvg(url, { label: `QR code for ${url}` });
  const dlg = $('dialog-qr');
  if (!dlg.open) dlg.showModal();
}
function closeQrDialog() {
  const dlg = $('dialog-qr');
  if (dlg.open) dlg.close();
}

function setRaceError(msg) {
  const el = $('race-error');
  if (!el) return;
  if (!msg) { el.hidden = true; el.textContent = ''; }
  else { el.hidden = false; el.textContent = msg; }
}

function openRaceLobby({ prefillCode = '', keepRoom = false } = {}) {
  AudioSys.ensure();
  setRaceError(null);
  $('race-name').value = settings.playerName || '';
  $('race-server-url').value = raceClient.getServerUrl();
  if (prefillCode) $('race-join-code').value = prefillCode.toUpperCase().slice(0, 4);
  if (!keepRoom && !raceRoom) {
    $('race-landing').hidden = false;
    $('race-room-view').hidden = true;
    $('race-room-badge').hidden = true;
  }
  const dlg = $('dialog-race-lobby');
  if (!dlg.open) dlg.showModal();
}

function closeRaceLobby() {
  const dlg = $('dialog-race-lobby');
  if (dlg.open) dlg.close();
}

let lastRaceFinishKey = null;
function closeRaceFinish() {
  lastRaceFinishKey = null;
  const dlg = $('dialog-race-finish');
  closeRaceFinishDialog(dlg);
}

function leaveRaceToMenu() {
  exitSpectate();
  spectateContexts.clear();
  raceClient.leaveRoom();
  raceRoom = null;
  provingForge = false;
  forgeWaiting = false;
  forgeIsMultiplayer = false;
  mpModeState = null;
  soloSession = null;
  raceActiveStartedAt = null;
  raceStageIndex = 0;
  raceStageAttempts = 0;
  racePulseIds.clear();
  setRoomUrlParam(null);
  closeRaceLobby();
  closeRaceFinish();
  $('btn-result-menu').textContent = 'MENU';
  mode = 'campaign';
  gotoMenu();
}

function renderRaceLobby(room) {
  const meId = raceClient.playerId;
  const isHost = Boolean(meId && room.hostId === meId);
  const me = room.players.find(p => p.id === meId);

  $('race-landing').hidden = true;
  $('race-room-view').hidden = false;
  $('race-room-badge').hidden = false;
  $('race-room-badge').textContent = `ROOM: ${room.roomCode}`;
  $('race-code-display').textContent = room.roomCode;
  $('race-invite-url').textContent = getInviteUrl(room.roomCode);

  const lvlSel = $('race-level-count');
  const modeSel = $('race-course-mode');
  const startInp = $('race-start-level');
  const seedInp = $('race-seed');
  const gmSel = $('race-game-mode');
  const budgetSel = $('race-budget-pct');
  const presetSel = $('race-loadout-preset');
  const lockChk = $('race-lock-loadout');
  const gm = room.config.gameMode || 'race';
  lvlSel.value = String(room.config.levelCount);
  modeSel.value = room.config.courseMode;
  startInp.value = String(room.config.startLevel);
  gmSel.value = gm;
  budgetSel.value = String(room.config.budgetPct ?? 75);
  presetSel.value = room.config.loadoutPreset || 'standard';
  lockChk.checked = Boolean(room.config.lockLoadout);
  if (document.activeElement !== seedInp) seedInp.value = room.config.seedRaw || '';
  lvlSel.disabled = !isHost;
  modeSel.disabled = !isHost;
  startInp.disabled = !isHost;
  seedInp.disabled = !isHost;
  gmSel.disabled = !isHost;
  budgetSel.disabled = !isHost;
  presetSel.disabled = !isHost;
  lockChk.disabled = !isHost;

  const isCampaign = room.config.courseMode === 'campaign';
  const isStageMode = gm !== 'endless-duel' && gm !== 'forge-duel';
  $('race-level-count-wrap').hidden = !isStageMode;
  $('race-course-mode-wrap').hidden = !isStageMode;
  $('race-start-level-wrap').hidden = !isStageMode || !isCampaign || gm === 'target-hunt';
  $('race-seed-wrap').hidden = !isStageMode || isCampaign;
  $('race-budget-wrap').hidden = gm !== 'gauntlet';
  $('race-loadout-wrap').hidden = gm !== 'gauntlet';
  $('race-lock-wrap').hidden = gm !== 'gauntlet';

  const list = $('race-player-list');
  list.replaceChildren();
  for (const p of room.players) {
    const li = document.createElement('li');
    li.className = 'race-player-row';
    const left = document.createElement('div');
    left.className = 'race-player-left';
    const dot = document.createElement('span');
    dot.className = 'race-player-swatch';
    dot.style.background = p.color;
    const nm = document.createElement('strong');
    nm.textContent = p.id === meId ? `${p.name} (You)` : p.name;
    left.append(dot, nm);

    const badges = document.createElement('div');
    badges.className = 'race-player-badges';
    if (p.isHost) {
      const b = document.createElement('span');
      b.className = 'race-badge is-host'; b.textContent = 'HOST';
      badges.appendChild(b);
    }
    const r = document.createElement('span');
    r.className = 'race-badge' + (!p.connected ? ' is-offline' : p.ready ? ' is-ready' : '');
    r.textContent = !p.connected ? 'OFFLINE' : p.ready ? 'READY' : 'WAIT';
    badges.appendChild(r);
    li.append(left, badges);
    list.appendChild(li);
  }

  const modeLabel = { campaign: 'Campaign sequential', escalating: 'Escalating mix', random: 'Random shuffle' }[room.config.courseMode] || 'Campaign';
  const gmLabel = GAME_MODE_LABELS[gm] || 'Race';
  const n = room.config.levelCount;
  const summaryByMode = {
    race: `First to clear ${n} level${n === 1 ? '' : 's'} wins · ${modeLabel} · Same levels for all (${room.players.length}/${room.maxPlayers}).`,
    'score-rush': `${n} board${n === 1 ? '' : 's'}, one burst each — highest total score wins · ${modeLabel} · Partial destruction counts.`,
    gauntlet: `${GAUNTLET_LIVES} lives over ${n} boards · ${room.config.budgetPct ?? 75}% burst budget · ${room.config.lockLoadout ? `${room.config.loadoutPreset || 'standard'} loadout locked` : 'free loadout choice'} · Furthest progress wins once everyone is out.`,
    'target-hunt': `Destroy the marked target on ${n} board${n === 1 ? '' : 's'} — first to clear them all wins. Everything else is optional.`,
    'endless-duel': 'Shared-seed descent — same board at every depth for everyone. One failed burst eliminates you; deepest wins.',
    'forge-duel': 'Everyone forges a board (prove it beatable first), then breaks every rival\'s board within 3 bursts each. Highest Forge score wins.',
  };
  $('race-summary-note').textContent = summaryByMode[gm] || summaryByMode.race;

  const startBtn = $('btn-race-start');
  const readyBtn = $('btn-race-ready');
  if (isHost) {
    startBtn.hidden = false;
    readyBtn.hidden = true;
    const guests = room.players.filter(p => !p.isHost && p.connected);
    const allReady = guests.every(p => p.ready);
    const onlineCount = room.players.filter(p => p.connected).length;
    startBtn.disabled = !allReady;
    const startVerb = gm === 'forge-duel' ? 'START FORGING' : `START ${gmLabel.toUpperCase()}`;
    startBtn.textContent = allReady ? `${startVerb} (${onlineCount}P)` : 'WAITING FOR READY…';
  } else {
    startBtn.hidden = true;
    readyBtn.hidden = false;
    readyBtn.textContent = me?.ready ? 'UNREADY' : 'READY';
  }

  closeRaceFinish();
  const dlg = $('dialog-race-lobby');
  if (!dlg.open) dlg.showModal();
}

function updateRaceClock() {
  if (!raceRoom?.race) return;
  const elapsed = raceRoom.status === 'FINISHED'
    ? raceRoom.elapsedMs
    : Math.max(0, raceClient.getServerNow() - raceRoom.race.startedAt);
  const ping = raceClient.rttMs > 0 ? ` · ${raceClient.rttMs}ms` : '';
  setText('race-meta', `${formatRaceTime(elapsed)} · ${raceRoom.roomCode}${ping}`);
}

function updateRaceBar() {
  if (!raceRoom?.race) return;
  const gm = raceRoom.race.gameMode || raceRoom.config?.gameMode || 'race';
  const total = raceStageTotal();
  const now = performance.now();
  const sorted = sortModeStandings(raceRoom.players, gm);
  const meId = raceClient.playerId;
  const canSpectate = isLocalPlayerSpectatorEligible();
  const watchableList = getWatchablePlayers();
  $('race-bar').classList.toggle('spectate-ready', canSpectate && watchableList.length > 0);
  const spectateBtn = $('btn-result-spectate');
  if (!$('screen-result').classList.contains('hidden') && canSpectate && watchableList.length > 0) {
    spectateBtn.textContent = watchableList.length === 1
      ? `👁 SPECTATE ${watchableList[0].name}`
      : '👁 SPECTATE SURVIVORS';
    spectateBtn.classList.remove('hidden');
  } else {
    spectateBtn.classList.add('hidden');
  }
  const container = $('race-players');
  container.replaceChildren();
  sorted.forEach((p, idx) => {
    const watchable = isWatchablePlayer(p);
    const isWatching = spectating && spectateTargetId === p.id;
    const pill = document.createElement(watchable ? 'button' : 'div');
    if (watchable) {
      pill.type = 'button';
      pill.title = `Watch ${p.name} live`;
      pill.setAttribute('aria-label', `Watch ${p.name} live`);
      pill.setAttribute('aria-pressed', String(isWatching));
      pill.addEventListener('click', () => {
        AudioSys.ensure();
        enterSpectate(p.id, p.name);
      });
    }
    const finished = p.finishRank !== null && p.finishRank !== undefined;
    const pulseUntil = racePulseIds.get(p.id) || 0;
    pill.className = 'race-player-pill'
      + (p.id === meId ? ' is-me' : '')
      + (idx === 0 && p.completedLevels > 0 ? ' is-leader' : '')
      + (finished ? ' is-finished' : '')
      + (!p.connected ? ' is-offline' : '')
      + (watchable ? ' is-watchable' : '')
      + (isWatching ? ' is-spectating' : '')
      + (pulseUntil > now ? ' pulse-advance' : '');
    const dot = document.createElement('span');
    dot.className = 'race-pill-dot'; dot.style.background = p.color;
    const nm = document.createElement('span');
    nm.className = 'race-pill-name'; nm.textContent = p.name;
    const lvl = document.createElement('span');
    lvl.className = 'race-pill-lvl';
    if (finished) lvl.textContent = `🏆 ${total || p.completedLevels}/${total || p.completedLevels}`;
    else if (gm === 'endless-duel') lvl.textContent = p.eliminated ? `💀 Depth ${p.completedLevels}` : `Depth ${p.completedLevels + 1}`;
    else if (gm === 'gauntlet') lvl.textContent = p.eliminated ? `💀 ${p.completedLevels}/${total}` : `♥${p.lives ?? 3} · Lv ${Math.min(p.completedLevels + 1, total)}/${total}`;
    else if (gm === 'score-rush') lvl.textContent = `${(p.score || 0).toLocaleString()} · ${Math.min(p.completedLevels + 1, total)}/${total}`;
    else if (gm === 'forge-duel') lvl.textContent = `Board ${Math.min(p.completedLevels + 1, total)}/${total}`;
    else lvl.textContent = `Lv ${Math.min(p.completedLevels + 1, total)}/${total}`;
    const track = document.createElement('span');
    track.className = 'race-pill-track';
    const fill = document.createElement('span');
    fill.className = 'race-pill-fill';
    const fillPct = gm === 'endless-duel'
      ? Math.min(100, Math.round((p.completedLevels / Math.max(1, p.completedLevels + 1)) * 100))
      : Math.min(100, Math.round((p.completedLevels / Math.max(1, total)) * 100));
    fill.style.width = `${fillPct}%`;
    fill.style.background = finished ? '#ffd23f' : p.color;
    track.appendChild(fill);
    if (watchable) {
      const eye = document.createElement('span');
      eye.className = 'race-pill-eye';
      eye.setAttribute('aria-hidden', 'true');
      eye.textContent = '👁';
      pill.append(dot, eye, nm, lvl, track);
    } else {
      pill.append(dot, nm, lvl, track);
    }
    container.appendChild(pill);
  });
  updateRaceClock();
}

function renderRaceFinish(room) {
  const gm = room.race?.gameMode || room.config?.gameMode || 'race';
  const sorted = sortModeStandings(room.players, gm);
  const winner = sorted[0];
  const meId = raceClient.playerId;
  const isHost = Boolean(meId && room.hostId === meId);
  const total = raceStageTotal() || room.config.levelCount;
  const iWon = winner && winner.id === meId;

  $('race-finish-heading').textContent = iWon
    ? '🏆 YOU WON!'
    : winner ? `${winner.name} WINS!` : 'RACE OVER';
  const winTime = winner?.finishMs != null ? formatRaceTimePrecise(winner.finishMs) : formatRaceTime(room.elapsedMs);
  const subByMode = {
    race: `First to clear ${total} level${total === 1 ? '' : 's'} · Winning time ${winTime}`,
    'score-rush': `Highest score over ${total} boards · Winning score ${(winner?.score || 0).toLocaleString()} pts`,
    gauntlet: `Furthest progress wins · Winner cleared ${winner?.completedLevels || 0}/${total} boards`,
    'target-hunt': `First to destroy every target · Winning time ${winTime}`,
    'endless-duel': `Deepest run: Depth ${winner?.completedLevels || 0} · Winning score ${(winner?.score || 0).toLocaleString()} pts`,
    'forge-duel': `Highest Forge score after breaking rival boards · ${(winner?.score || 0).toLocaleString()} pts`,
  };
  $('race-finish-sub').textContent = subByMode[gm] || subByMode.race;
  const modeLabelUpper = (GAME_MODE_LABELS[gm] || 'Race').toUpperCase();
  $('race-finish-eyebrow').textContent = iWon
    ? `VICTORY · ${modeLabelUpper} COMPLETE`
    : `DEFEAT · ${modeLabelUpper} COMPLETE`;

  const list = $('race-standings');
  list.replaceChildren();
  sorted.forEach((p, idx) => {
    const li = document.createElement('li');
    li.className = 'race-standing-row' + (idx === 0 ? ' is-winner' : '');
    li.style.setProperty('--row-i', String(idx));
    const rank = document.createElement('span');
    rank.className = 'race-standing-rank'; rank.textContent = `#${idx + 1}`;
    const main = document.createElement('div');
    main.className = 'race-standing-main';
    const dot = document.createElement('span');
    dot.className = 'race-player-swatch'; dot.style.background = p.color;
    const nm = document.createElement('strong');
    nm.textContent = p.id === meId ? `${p.name} (You)` : p.name;
    main.append(dot, nm);
    const stats = document.createElement('div');
    stats.className = 'race-standing-stats';
    const line1 = document.createElement('strong');
    if (gm === 'score-rush' || gm === 'forge-duel') {
      line1.textContent = `${(p.score || 0).toLocaleString()} pts`;
    } else if (gm === 'gauntlet') {
      line1.textContent = p.eliminated ? `💀 ${p.completedLevels}/${total} boards` : `♥ ${p.lives ?? 3} lives · ${p.completedLevels}/${total}`;
    } else if (gm === 'endless-duel') {
      line1.textContent = `Depth ${p.completedLevels}${p.eliminated ? ' 💀' : ''}`;
    } else {
      line1.textContent = p.finishMs != null && idx === 0
        ? `🏆 ${formatRaceTimePrecise(p.finishMs)}`
        : `${p.completedLevels}/${total} cleared`;
    }
    const line2 = document.createElement('span');
    line2.textContent = gm === 'endless-duel'
      ? `${(p.score || 0).toLocaleString()} pts · ${p.attempts || 0} burst${p.attempts === 1 ? '' : 's'}`
      : `${(p.score || 0).toLocaleString()} pts · ${p.attempts || 0} burst${p.attempts === 1 ? '' : 's'}`;
    stats.append(line1, line2);
    li.append(rank, main, stats);
    list.appendChild(li);
  });

  const rematchBtn = $('btn-race-rematch');
  rematchBtn.disabled = !isHost;
  rematchBtn.textContent = isHost ? 'BACK TO LOBBY' : 'WAITING FOR HOST…';

  hideScreens();
  closeRaceLobby();
  const dlg = $('dialog-race-finish');
  const finishKey = `${room.race?.startedAt || 0}:${winner?.id || ''}:${iWon ? 'win' : 'lose'}`;
  const isNewFinish = finishKey !== lastRaceFinishKey || !dlg.open;
  if (!dlg.open) dlg.showModal();
  if (isNewFinish) {
    lastRaceFinishKey = finishKey;
    playRaceFinishAnimation(dlg, { outcome: iWon ? 'win' : 'lose', winnerName: winner?.name });
    if (iWon) {
      AudioSys.raceWinSnd();
      burstFx(FIELD_W / 2, 300, '#ffd23f', 44, 380, 1.0, 5);
      burstFx(FIELD_W / 2, 300, '#5ce1ff', 32, 320, 1.0, 5);
    } else {
      AudioSys.raceLoseSnd();
      burstFx(FIELD_W / 2, 300, '#ff5c7a', 26, 260, 0.9, 4.5);
      burstFx(FIELD_W / 2, 300, '#b478ff', 20, 220, 0.9, 4);
    }
  }
  announceRace(winner ? `${winner.name} won the ${GAME_MODE_LABELS[gm] || 'race'}${gm === 'race' || gm === 'target-hunt' ? ` in ${winTime}` : ''}` : 'Game finished');
}

const raceClient = new RaceClient({
  onWelcome: (playerId, roomCode) => {
    setRaceError(null);
    setRoomUrlParam(roomCode);
  },
  onRoomState: (room, event) => {
    raceRoom = room;
    const inMultiplayer = mode === 'race' || mode === 'forge-duel';
    if (event?.kind === 'player_advance' && event.playerId !== raceClient.playerId && inMultiplayer) {
      racePulseIds.set(event.playerId, performance.now() + 800);
      const gmEv = room.race?.gameMode || room.config?.gameMode || 'race';
      const nextLv = event.totalLevels ? Math.min(event.completedLevels + 1, event.totalLevels) : event.completedLevels + 1;
      const label = gmEv === 'endless-duel' ? `DEPTH ${nextLv}` : `LV ${nextLv}${event.totalLevels ? `/${event.totalLevels}` : ''}`;
      floatFx(FIELD_W / 2, 165, `${event.playerName} → ${label}`, event.color || '#5ce1ff', 22);
      AudioSys.tone(660, 0.08, 'triangle', 0.12);
      announceRace(`${event.playerName} reached ${label}`);
    }
    if (event?.kind === 'player_eliminated' && event.playerId !== raceClient.playerId && inMultiplayer) {
      const gmEv = room.race?.gameMode || room.config?.gameMode || 'race';
      floatFx(FIELD_W / 2, 165, `${event.playerName} ELIMINATED`, '#ff5c7a', 22);
      announceRace(`${event.playerName} was eliminated (${GAME_MODE_LABELS[gmEv] || 'mode'})`);
    }
    if (room.status === 'LOBBY') {
      exitSpectate();
      spectateContexts.clear();
      if (inMultiplayer || $('dialog-race-finish').open) {
        raceActiveStartedAt = null;
        provingForge = false;
        mode = 'campaign';
        screen = 'menu';
        showGameUI(false);
        openScreen('screen-menu');
      }
      renderRaceLobby(room);
    } else if (room.status === 'FORGING' && room.race) {
      closeRaceLobby();
      closeRaceFinish();
      if (!provingForge) {
        const me = room.players.find(p => p.id === raceClient.playerId);
        forgeWaiting = Boolean(me?.forgeSubmitted);
        openForgeEditor({ multiplayer: true });
      }
    } else if (room.status === 'RACING' && room.race) {
      closeRaceLobby();
      closeRaceFinish();
      const me = room.players.find(p => p.id === raceClient.playerId);
      const gm = room.race.gameMode || room.config?.gameMode || 'race';
      const totalStages = raceStageTotal();
      const targetStage = gm === 'endless-duel'
        ? (me ? me.completedLevels : 0)
        : Math.min(me ? me.completedLevels : 0, Math.max(0, totalStages - 1));
      if (mode !== 'race' || raceActiveStartedAt !== room.race.startedAt) {
        exitSpectate();
        spectateContexts.clear();
        raceActiveStartedAt = room.race.startedAt;
        provingForge = false;
        forgeWaiting = false;
        mpModeState = { score: 0, lives: me?.lives ?? GAUNTLET_LIVES };
        raceStageIndex = targetStage;
        raceStageAttempts = 0;
        const lvl = stageLevelForMultiplayer(targetStage);
        if (lvl) startLevel(lvl, 'race');
        AudioSys.launchSnd();
        const startMsgs = {
          race: `Race started! First to clear ${totalStages} levels.`,
          'score-rush': `Score Rush! ${totalStages} boards, one burst each.`,
          gauntlet: `Gauntlet! ${GAUNTLET_LIVES} lives — a failed burst costs a heart.`,
          'target-hunt': `Target Hunt! Kill the marked target on ${totalStages} boards.`,
          'endless-duel': 'Endless Duel! Same board at every depth — one fail eliminates you.',
          'forge-duel': 'Forge Duel! Break the rival board in front of you.',
        };
        announceRace(startMsgs[gm] || startMsgs.race);
      } else {
        updateRaceBar();
        if (spectating) updateSpectateBanner();
      }
    } else if (room.status === 'FINISHED') {
      exitSpectate();
      spectateContexts.clear();
      resultTimer = -1;
      resultShown = true;
      provingForge = false;
      updateRaceBar();
      renderRaceFinish(room);
    }
  },
  onSpectate: (fromPlayerId, fromName, data) => handleSpectateMessage(fromPlayerId, fromName, data),
  onError: (message) => {
    if ($('dialog-race-lobby').open) setRaceError(message);
    else if (screen === 'forge') { forgeFlash = message; refreshForgeUI(); }
    else if (mode === 'race') { floatFx(FIELD_W / 2, 220, message, '#ff5c7a', 18); announceRace(message); }
  },
  onDisconnect: (reason) => {
    exitSpectate();
    spectateContexts.clear();
    setRaceError(reason || 'Connection lost.');
    if (mode === 'race' || mode === 'forge-duel') {
      openRaceLobby({ keepRoom: false });
      $('race-landing').hidden = false;
      $('race-room-view').hidden = true;
      $('race-room-badge').hidden = true;
    }
  },
  onPingUpdate: () => { if (mode === 'race') updateRaceClock(); },
});

// Wire lobby UI controls
function savePlayerName() {
  settings.playerName = sanitizePlayerName($('race-name').value, '');
  saveSettings();
}
function applyServerInput() {
  const val = $('race-server-url').value.trim();
  raceClient.setServerUrl(val || DEFAULT_RACE_SERVER_URL);
}
$('btn-multiplayer').addEventListener('click', () => openRaceLobby());
$('btn-race-close').addEventListener('click', () => {
  if (raceRoom) leaveRaceToMenu(); else closeRaceLobby();
});
$('btn-race-back').addEventListener('click', () => closeRaceLobby());
$('btn-race-server-reset').addEventListener('click', () => {
  $('race-server-url').value = DEFAULT_RACE_SERVER_URL;
  raceClient.setServerUrl(DEFAULT_RACE_SERVER_URL);
});
$('btn-race-create').addEventListener('click', async () => {
  AudioSys.ensure();
  setRaceError(null);
  savePlayerName();
  applyServerInput();
  const btn = $('btn-race-create');
  btn.disabled = true; btn.textContent = 'CREATING…';
  try {
    await raceClient.createRoom(settings.playerName || 'Player');
  } catch (err) {
    setRaceError(err?.message || 'Could not create room.');
  } finally {
    btn.disabled = false; btn.textContent = 'CREATE ROOM';
  }
});
$('btn-race-join').addEventListener('click', async () => {
  AudioSys.ensure();
  setRaceError(null);
  savePlayerName();
  applyServerInput();
  const code = normalizeRoomCode($('race-join-code').value);
  if (!code) { setRaceError('Enter a valid 4-character room code.'); $('race-join-code').focus(); return; }
  const btn = $('btn-race-join');
  btn.disabled = true; btn.textContent = 'JOINING…';
  try {
    await raceClient.joinRoom(code, settings.playerName || 'Player');
  } catch (err) {
    setRaceError(err?.message || 'Could not join room.');
  } finally {
    btn.disabled = false; btn.textContent = 'JOIN ROOM';
  }
});
$('race-game-mode').addEventListener('change', e => raceClient.updateLobby({ gameMode: e.target.value }));
$('race-budget-pct').addEventListener('change', e => raceClient.updateLobby({ budgetPct: +e.target.value }));
$('race-loadout-preset').addEventListener('change', e => raceClient.updateLobby({ loadoutPreset: e.target.value }));
$('race-lock-loadout').addEventListener('change', e => raceClient.updateLobby({ lockLoadout: e.target.checked }));
$('race-level-count').addEventListener('change', e => raceClient.updateLobby({ levelCount: +e.target.value }));
$('race-course-mode').addEventListener('change', e => raceClient.updateLobby({ courseMode: e.target.value }));
$('race-start-level').addEventListener('change', e => raceClient.updateLobby({ startLevel: +e.target.value }));
$('race-seed').addEventListener('change', e => raceClient.updateLobby({ seedRaw: e.target.value }));
$('forge-palette').addEventListener('click', e => {
  const b = e.target.closest('[data-forge-block]');
  if (!b) return;
  AudioSys.ensure();
  forgeSelected = b.dataset.forgeBlock;
  forgeFlash = '';
  refreshForgeUI();
});
$('forge-grid').addEventListener('click', e => {
  const cell = e.target.closest('.forge-cell');
  if (!cell) return;
  AudioSys.ensure();
  placeForgeCell(+cell.dataset.r, +cell.dataset.c);
});
$('btn-forge-clear').addEventListener('click', () => {
  if (forgeWaiting) return;
  forgeRows = emptyForgeRows();
  forgeProven = false;
  forgeFlash = '';
  refreshForgeUI();
});
$('btn-forge-test').addEventListener('click', testForgeBoard);
$('btn-forge-submit').addEventListener('click', submitForgeBoard);
$('btn-forge-menu').addEventListener('click', () => {
  if (forgeIsMultiplayer) leaveRaceToMenu();
  else gotoMenu();
});
$('btn-race-start').addEventListener('click', () => { AudioSys.ensure(); raceClient.startRace(); });
$('btn-race-ready').addEventListener('click', () => {
  const me = raceRoom?.players.find(p => p.id === raceClient.playerId);
  if (me) raceClient.updateLobby({ ready: !me.ready });
});
$('btn-race-leave').addEventListener('click', leaveRaceToMenu);
$('btn-race-rematch').addEventListener('click', () => raceClient.returnToLobby());
$('btn-race-finish-leave').addEventListener('click', leaveRaceToMenu);
$('btn-qr').addEventListener('click', () => {
  AudioSys.ensure();
  openQrDialog({
    url: PUBLIC_GAME_URL,
    title: 'Share Game QR',
    subtitle: 'Scan with a phone camera to open BALLLLLLLS! on any device.',
    eyebrow: 'SCAN TO PLAY',
  });
});
$('btn-race-qr').addEventListener('click', () => {
  if (!raceRoom) return;
  openQrDialog({
    url: getInviteUrl(raceRoom.roomCode),
    title: `Join Room ${raceRoom.roomCode}`,
    subtitle: 'Scan to jump straight into this multiplayer race lobby.',
    eyebrow: 'ROOM INVITE QR',
  });
});
$('btn-qr-close').addEventListener('click', closeQrDialog);
$('btn-qr-done').addEventListener('click', closeQrDialog);

// Native Web Share when supported
if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
  const shareBtn = $('btn-race-share');
  shareBtn.hidden = false;
  shareBtn.addEventListener('click', () => {
    if (!raceRoom) return;
    const url = getInviteUrl(raceRoom.roomCode);
    navigator.share({
      title: 'BALLLLLLLS! Multiplayer Race',
      text: `Race me in BALLLLLLLS! Room code: ${raceRoom.roomCode}`,
      url,
    }).catch(() => {});
  });
  const qrShareBtn = $('btn-qr-share');
  qrShareBtn.hidden = false;
  qrShareBtn.addEventListener('click', () => {
    navigator.share({
      title: activeQrTitle,
      url: activeQrUrl,
    }).catch(() => {});
  });
}

// Copy Link button (Modern Web Guidance: Invoker Commands + fallback + live status bubble)
const copyTimers = new WeakMap();
let lastCopyMsg = '';
function reportCopy(button, ok) {
  const tip = button.nextElementSibling;
  if (!tip) return;
  clearTimeout(copyTimers.get(button));
  button.removeAttribute('data-copied');
  button.removeAttribute('data-failed');
  let message = ok ? 'Copied' : 'Copy failed';
  if (message === lastCopyMsg) message += '\u00A0';
  lastCopyMsg = message;
  tip.textContent = '';
  void button.offsetWidth;
  button.setAttribute(ok ? 'data-copied' : 'data-failed', '');
  requestAnimationFrame(() => { tip.textContent = message; });
  copyTimers.set(button, setTimeout(() => {
    button.removeAttribute('data-copied');
    button.removeAttribute('data-failed');
    tip.textContent = '';
  }, 2000));
}
function legacyCopy(text) {
  const prev = document.activeElement;
  const field = Object.assign(document.createElement('textarea'), { value: text });
  field.setAttribute('readonly', '');
  field.style.cssText = 'position:fixed;inset-block-start:0;opacity:0';
  document.body.append(field);
  field.select();
  try { return document.execCommand('copy'); }
  finally { field.remove(); prev?.focus({ preventScroll: true }); }
}
async function copyFromTarget(button, target) {
  const text = target.matches('input, textarea') ? target.value : target.textContent.trim();
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    reportCopy(button, true);
  } catch {
    reportCopy(button, legacyCopy(text));
  }
}
if ('CommandEvent' in window) {
  document.addEventListener('command', event => {
    if (event.command === '--copy') copyFromTarget(event.source, event.target);
  }, true);
} else {
  document.addEventListener('click', event => {
    if (event.defaultPrevented) return;
    const button = event.target.closest('button[command="--copy"]');
    if (!button) return;
    const target = document.getElementById(button.getAttribute('commandfor'));
    if (target) copyFromTarget(button, target);
  });
}

// ---------------- global online leaderboard ----------------
let activeLbTab = 'endless';
let activeLbBoard = 'endless';
let lastResultLbBoard = 'endless';
let lbLoadSeq = 0;
let campaignAutoSynced = false;

function getCampaignTotals() {
  const score = Object.values(progress.scores || {}).reduce((acc, v) => acc + (Number(v) || 0), 0);
  const clears = Object.keys(progress.stars || {}).length;
  const stars = Object.values(progress.stars || {}).reduce((acc, v) => acc + (Number(v) || 0), 0);
  return { score, clears, stars };
}

function resetResultLeaderboardUI() {
  const statusEl = $('result-lb-status');
  const btnEl = $('btn-result-lb');
  if (statusEl) {
    statusEl.textContent = '';
    statusEl.classList.add('hidden');
  }
  if (btnEl) btnEl.classList.add('hidden');
}

function resolveLbBoardKey(tabId) {
  return tabId === 'daily' ? dailyBoardKey() : tabId;
}

async function submitOnlineScore(board, payload, { showOnResult = true } = {}) {
  lastResultLbBoard = board;
  const statusEl = $('result-lb-status');
  const btnEl = $('btn-result-lb');
  if (showOnResult && statusEl) {
    statusEl.textContent = 'Saving to global leaderboard…';
    statusEl.classList.remove('hidden');
  }
  try {
    const res = await submitLeaderboardScore({
      board,
      name: settings.playerName || 'Player',
      ...payload,
    });
    if (showOnResult && statusEl) {
      if (res?.rank) {
        statusEl.textContent = res.improved
          ? `🏆 New global best! Rank #${res.rank} of ${res.totalPlayers}`
          : `Global rank #${res.rank} of ${res.totalPlayers}`;
      } else {
        statusEl.textContent = 'Saved to global leaderboard';
      }
      statusEl.classList.remove('hidden');
    }
    if (showOnResult && btnEl) btnEl.classList.remove('hidden');
    return res;
  } catch {
    if (showOnResult && statusEl) {
      statusEl.textContent = 'Offline — score queued to sync later';
      statusEl.classList.remove('hidden');
    }
    return null;
  }
}

function syncLbTabs(tabId) {
  document.querySelectorAll('#lb-tabs .lb-tab').forEach(btn => {
    btn.setAttribute('aria-selected', btn.dataset.board === tabId ? 'true' : 'false');
  });
}

function renderLeaderboardRows(data) {
  const baseBoard = boardBaseId(data.board || activeLbBoard);
  const meBanner = $('lb-me-banner');
  const statusEl = $('lb-status');
  const listEl = $('lb-list');
  listEl.replaceChildren();

  if (data.playerEntry) {
    const m = formatLeaderboardMetric(baseBoard, data.playerEntry);
    const left = document.createElement('span');
    left.textContent = `Your rank: #${data.playerEntry.rank} of ${data.totalPlayers}`;
    const right = document.createElement('span');
    right.textContent = `${m.primary} · ${m.secondary}`;
    meBanner.replaceChildren(left, right);
    meBanner.hidden = false;
  } else {
    meBanner.hidden = true;
  }

  const entries = data.entries || [];
  if (!entries.length) {
    statusEl.classList.remove('error');
    statusEl.textContent = 'No scores posted yet — be the first on the board!';
    return;
  }

  statusEl.classList.remove('error');
  statusEl.textContent = `Top ${entries.length} of ${data.totalPlayers} player${data.totalPlayers === 1 ? '' : 's'}`;

  for (const row of entries) {
    const li = document.createElement('li');
    li.className = 'lb-row' + (row.isSelf ? ' is-self' : '');

    const rankEl = document.createElement('span');
    rankEl.className = 'lb-rank' + (row.rank <= 3 ? ` medal-${row.rank}` : '');
    rankEl.textContent = row.rank === 1 ? '🥇' : row.rank === 2 ? '🥈' : row.rank === 3 ? '🥉' : `#${row.rank}`;

    const playerEl = document.createElement('span');
    playerEl.className = 'lb-player';
    const nameSpan = document.createElement('span');
    nameSpan.textContent = row.name || 'Player';
    playerEl.appendChild(nameSpan);
    if (row.isSelf) {
      const pill = document.createElement('span');
      pill.className = 'lb-you-pill';
      pill.textContent = 'YOU';
      playerEl.appendChild(pill);
    }

    const metricsEl = document.createElement('div');
    metricsEl.className = 'lb-metrics';
    const m = formatLeaderboardMetric(baseBoard, row);
    const prim = document.createElement('div');
    prim.className = 'lb-primary';
    prim.textContent = m.primary;
    const sec = document.createElement('div');
    sec.className = 'lb-secondary';
    sec.textContent = m.secondary;
    metricsEl.append(prim, sec);

    li.append(rankEl, playerEl, metricsEl);
    listEl.appendChild(li);
  }
}

async function loadLeaderboardTab(tabId = activeLbTab) {
  activeLbTab = tabId;
  activeLbBoard = resolveLbBoardKey(tabId);
  syncLbTabs(tabId);
  const base = boardBaseId(activeLbBoard);
  const meta = BOARD_META[base] || BOARD_META.endless;
  const dailyDate = formatDailyBoardDate(activeLbBoard);
  $('lb-board-desc').textContent = dailyDate ? `${meta.desc} (${dailyDate} UTC)` : meta.desc;

  const statusEl = $('lb-status');
  const listEl = $('lb-list');
  const meBanner = $('lb-me-banner');
  statusEl.classList.remove('error');
  statusEl.textContent = 'Loading highscores…';
  meBanner.hidden = true;
  listEl.replaceChildren();

  const seq = ++lbLoadSeq;
  try {
    let data = await fetchLeaderboard(activeLbBoard, { limit: 50 });
    if (seq !== lbLoadSeq) return;

    // Auto-sync existing local campaign progress once if the player isn't on the board yet.
    if (base === 'campaign' && !data.playerEntry && !campaignAutoSynced) {
      const totals = getCampaignTotals();
      if (totals.score > 0) {
        campaignAutoSynced = true;
        try {
          await submitLeaderboardScore({
            board: 'campaign',
            name: settings.playerName || 'Player',
            ...totals,
          });
          data = await fetchLeaderboard(activeLbBoard, { limit: 50 });
          if (seq !== lbLoadSeq) return;
        } catch {
          // Non-fatal; render the fetched leaderboard as-is.
        }
      }
    }

    renderLeaderboardRows(data);
  } catch (err) {
    if (seq !== lbLoadSeq) return;
    statusEl.classList.add('error');
    statusEl.textContent = err?.message || 'Could not load global highscores.';
  }
}

function openLeaderboard(boardKey = null) {
  const dialog = $('dialog-leaderboard');
  if (!dialog) return;
  $('lb-name').value = settings.playerName || '';
  $('lb-name-status').hidden = true;
  if (boardKey) {
    activeLbTab = boardKey.startsWith('endless-duel:') ? 'daily' : boardKey;
  }
  if (!dialog.open) dialog.showModal();
  flushPendingSubmissions(settings.playerName || 'Player').catch(() => {});
  loadLeaderboardTab(activeLbTab);
}

function closeLeaderboard() {
  const dialog = $('dialog-leaderboard');
  if (dialog?.open) dialog.close();
}

$('btn-result-lb').addEventListener('click', () => {
  AudioSys.ensure();
  openLeaderboard(lastResultLbBoard);
});
$('btn-lb-close').addEventListener('click', closeLeaderboard);
$('btn-lb-refresh').addEventListener('click', () => loadLeaderboardTab(activeLbTab));
$('lb-tabs').addEventListener('click', e => {
  const tab = e.target.closest('.lb-tab');
  if (!tab) return;
  loadLeaderboardTab(tab.dataset.board);
});
$('btn-lb-save-name').addEventListener('click', async () => {
  const clean = sanitizePlayerName($('lb-name').value, '');
  settings.playerName = clean;
  saveSettings();
  if ($('race-name')) $('race-name').value = clean;
  const statusEl = $('lb-name-status');
  statusEl.textContent = 'Saving name…';
  statusEl.hidden = false;
  try {
    await renameLeaderboardPlayer(clean || 'Player');
    statusEl.textContent = `Saved as "${clean || 'Player'}"`;
    loadLeaderboardTab(activeLbTab);
  } catch (err) {
    statusEl.textContent = err?.message || 'Saved locally (offline).';
  }
});
$('dialog-leaderboard').addEventListener('click', e => {
  if (e.target === $('dialog-leaderboard')) closeLeaderboard();
});

// ---------------- boot ----------------
resize();
buildLoadoutUI();
wireRaceFinishDialog($('dialog-race-finish'));
resetSim(LEVELS[Math.min(progress.unlocked - 1, LEVELS.length - 1)] || LEVELS[0]);
currentLevel = sim.level;
refreshMenuProgress();
requestAnimationFrame(frame);

// Auto-open race lobby when loaded from a ?room=CODE invite link
const urlRoomCode = normalizeRoomCode(new URLSearchParams(window.location.search).get('room'));
if (urlRoomCode) {
  openRaceLobby({ prefillCode: urlRoomCode });
}

// debug/testing handle (stepSeconds drives the sim synchronously — used by
// automated playtests where rAF is throttled in an occluded window)
window.BBB = {
  get sim() { return sim; },
  get level() { return currentLevel; },
  get raceRoom() { return raceRoom; },
  get raceClient() { return raceClient; },
  openRaceLobby,
  openLeaderboard,
  openQrDialog,
  previewRaceFinish(outcome = 'win') {
    const win = outcome !== 'lose';
    const meId = raceClient.playerId || 'preview-me';
    const mockRoom = {
      status: 'FINISHED',
      hostId: meId,
      elapsedMs: 92400,
      config: { levelCount: 5, gameMode: 'race' },
      race: { gameMode: 'race', startedAt: Date.now(), levelIds: [1, 2, 3, 4, 5] },
      players: [
        {
          id: meId,
          name: settings.playerName || 'You',
          color: '#5ce1ff',
          completedLevels: win ? 5 : 3,
          finishRank: win ? 1 : null,
          finishMs: win ? 92400 : null,
          score: win ? 18450 : 11200,
          attempts: win ? 6 : 8,
        },
        {
          id: 'preview-rival',
          name: 'Nova',
          color: '#ff70d8',
          completedLevels: win ? 4 : 5,
          finishRank: win ? null : 1,
          finishMs: win ? null : 84200,
          score: win ? 14900 : 19600,
          attempts: win ? 7 : 5,
        },
      ],
    };
    lastRaceFinishKey = null;
    renderRaceFinish(mockRoom);
    return { outcome: win ? 'win' : 'lose' };
  },
  startLevel, launchSim, setAim, LEVELS, levelById,
  startSoloMode, openForgeEditor,
  get mode() { return mode; },
  get soloSession() { return soloSession; },
  get forgeRows() { return forgeRows; },
  get provingForge() { return provingForge; },
  setLoadout(alloc) { applyAllocation(alloc); return sim ? { pending: sim.pending, cost: sim.burstCost, budget: sim.burstBudget, counts: sim.loadout.counts } : null; },
  getLoadout() { return { allocation: { ...uiAllocation }, counts: sim ? sim.loadout.counts : null }; },
  renderNow() { render(performance.now()); return true; },
  spritesReady() { return Object.values(blockSprites).filter(i => i.complete && i.naturalWidth).length; },
  sampleBank() { return { loaded: Object.entries(SampleBank.buffers).filter(([, b]) => b).map(([k]) => k), music: !!SampleBank.musicBuffer, musicPlaying: !!SampleBank.musicSrc }; },
  stepSeconds(sec = 1) {
    const n = Math.round(sec * 60);
    for (let i = 0; i < n && sim && sim.phase !== 'done'; i++) stepSimulation(sim, 1 / 60);
    if (sim && sim.events.length) processEvents(sim.events.splice(0, sim.events.length));
    return sim ? { phase: sim.phase, result: sim.result, time: +sim.time.toFixed(2), balls: sim.balls.length, pending: sim.pending, destroyed: sim.destroyedCount, score: sim.score } : null;
  },
};
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  const hadSwController = Boolean(navigator.serviceWorker.controller);
  let swReloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hadSwController && !swReloaded && screen === 'menu' && !raceRoom) {
      swReloaded = true;
      location.reload();
    }
  });
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
