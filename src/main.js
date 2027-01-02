// BALLLLLLLS! — browser renderer, input, audio, UI.
// Engine (engine.js) is pure logic; everything here is presentation only.
import { BLOCKS, BLOCK_MAP, FAMILIES } from './blocks.js';
import { LEVELS, levelById, generateEndless } from './levels.js';
import { ENEMY_TYPES, ENEMY_MAP } from './enemies.js';
import { INVASION_LEVELS, INVASION_CHAPTERS, invasionLevelById } from './invasionLevels.js';
import {
  createSimulation, launch, stepSimulation, previewTrajectory, remainingDestructible, remainingTargets, remainingEnemies,
  FIELD_W, FIELD_H, CELL, GRID_TOP, BALL_R, SHOOTER, clamp, MAX_AIM_DEG, BURST_SPREAD_DEG,
} from './engine.js';
import { getShape } from './shapes.js';
import { drawSingularityLauncher } from './render/launcher.js';
import { isTargetBlock, drawTargetUnderlay, drawTargetOverlay } from './render/targetBeacon.js';
import {
  ensureEnemyAssets, getInvasionBackdropImg, drawEnemyPaths, drawEnemies,
} from './render/enemies.js';
import { BALL_TYPES, BALL_MAP, MAX_LOADOUT_TYPES, sanitizeSelectedTypes, mixBallTypes, presetAllocation } from './balls.js';
import {
  SCORE_RUSH_CLEAR_BONUS, GAUNTLET_LIVES, GAUNTLET_DEFAULT_BUDGET_PCT,
  targetLevelFor, gauntletLevelFor, dailySeed, endlessSeedFor, buildSoloStages, scoreForStage,
  FORGE_COLS, FORGE_ROWS, FORGE_HP_BUDGET, FORGE_MAX_ATTEMPTS, FORGE_PALETTE, FORGE_OBJECTIVES,
  emptyForgeRows, validateForgeBoard, forgeRowsToLevel, resolveMidBurstRetry,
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
  DEFAULT_RACE_SERVER_URL, DEFAULT_GAME_CONFIG, PUBLIC_GAME_URL, GAME_MODES, GAME_MODE_LABELS,
  formatRaceTime, formatRaceTimePrecise, formatGameConfigSummary, isDefaultGameConfig, sanitizeGameConfig,
  normalizeRoomCode, sanitizePlayerName, sortModeStandings, sortRaceStandings,
} from './net/protocol.js';
import { renderQrSvg } from './qr.js';
import { playRaceFinishAnimation, closeRaceFinishDialog, wireRaceFinishDialog } from './raceFinishAnim.js';
import {
  GRAPHICS_DEFAULT_VERSION,
  migrateSavedGraphicsSettings,
  particleDensityScale,
  resolveAudioSettings,
  QualityGovernor,
} from './render/settings.js';
import { ParticlePool, trailEmitChance } from './render/particles.js';

const reducedMotionQuery = typeof window !== 'undefined' ? window.matchMedia?.('(prefers-reduced-motion: reduce)') : null;
const isReducedMotion = () => Boolean(reducedMotionQuery?.matches);
import { rr, drawIcon, drawIconV2, hexLuminance } from './render/icons.js';
import { RenderCache } from './render/cache.js';
import { classicSkin } from './render/skins/classic.js';
import { v2Skin } from './render/skins/v2.js';

const $ = id => document.getElementById(id);
const canvas = $('game'), ctx = canvas.getContext('2d');
const bgCanvas = $('stage-bg'), bgCtx = bgCanvas.getContext('2d');

// ---------------- storage ----------------
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};
const progress = Object.assign({ unlocked: 1, stars: {}, scores: {} }, store.get('bbb_progress', {}));
const invasionProgress = Object.assign({ stars: {}, scores: {} }, store.get('bbb_invasion_progress', {}));
function saveInvasionProgress() { store.set('bbb_invasion_progress', invasionProgress); }
const savedSettings = store.get('bbb_settings', {});
const { settings: gfxSettings, migrated: gfxMigrated } = migrateSavedGraphicsSettings(savedSettings);
const audioDefaults = resolveAudioSettings(savedSettings);
const settings = Object.assign(
  { sound: true, sfx: true, music: true, speedIdx: 0, loadout: null, playerName: '', soloGauntletLock: false, lastGameConfig: null },
  savedSettings,
  gfxSettings,
  audioDefaults,
);
let preMuteAudio = {
  sfx: settings.sfx || !settings.music,
  music: settings.music,
};
settings.lastGameConfig = sanitizeGameConfig(savedSettings.lastGameConfig);
if (gfxMigrated) store.set('bbb_settings', settings);
const fpsOverride = new URLSearchParams(location.search).get('fps') === '1';
const governor = new QualityGovernor({ mode: settings.quality });
const renderCache = new RenderCache();
const particlePool = new ParticlePool();
const ballTrails = new Map(); // ball.id -> Float32Array(8) ring of last 4 (x,y) for V2 ribbons
let bgDirty = true, lastBgKey = '', pauseFrameRendered = false, settingsReturnTo = 'menu';
let previewCache = { key: '', pts: [], info: {} };
let fpsHudLastMs = 0, fpsEmaMs = 16.6, lastRenderDurMs = 0, lastSimDurMs = 0;

function activeSkin() { return settings.graphicsSet === 'v2' ? v2Skin : classicSkin; }
function effectiveParticleScale() {
  return particleDensityScale(settings.particles) * governor.getProfile().particleScale;
}
let classicReloadTimer = 0;
function onClassicAssetLoaded() {
  if (classicReloadTimer) return;
  classicReloadTimer = setTimeout(() => {
    classicReloadTimer = 0;
    if (settings.graphicsSet === 'classic') {
      renderCache.clearTiles();
      bgDirty = true;
      pauseFrameRendered = false;
      if (!$('screen-settings')?.classList.contains('hidden')) drawSettingsPreview();
    }
  }, 60);
}
// Only fetch Classic PNGs when Classic is selected (V2 downloads zero images).
activeSkin().ensureAssets(onClassicAssetLoaded);
// Player's saved ball types (1..MAX_LOADOUT_TYPES, in mix order).
let uiSelectedTypes = sanitizeSelectedTypes(settings.loadout);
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
    if (!settings.sfx || !this.ctx) return;
    const t = this.ctx.currentTime + delay;
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(slideTo, 1), t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(this.master); o.start(t); o.stop(t + dur + 0.02);
  },
  noise(dur = 0.4, vol = 0.5, freq = 800, delay = 0) {
    if (!settings.sfx || !this.ctx) return;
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
  shatterSnd() { this.tone(1480, 0.09, 'triangle', 0.15, 2240); this.tone(1980, 0.11, 'sine', 0.12, 960, 0.03); },
  shieldBreakSnd() { this.tone(1080, 0.10, 'sawtooth', 0.13, 380); this.tone(1620, 0.12, 'triangle', 0.16, 2320, 0.03); },
  explosion(big = false) { if (SampleBank.play('explosion', big ? 0.9 : 0.7, big ? 0.82 : 1)) return; this.noise(big ? 0.7 : 0.4, big ? 0.7 : 0.45, big ? 500 : 900); this.tone(90, 0.35, 'sine', 0.5, 40); },
  launchSnd() { if (SampleBank.play('launch', 0.65)) return; this.noise(0.25, 0.25, 2400); this.tone(220, 0.3, 'sawtooth', 0.12, 660); },
  portalSnd() { if (SampleBank.play('portal', 0.55)) return; this.tone(880, 0.25, 'sine', 0.2, 1760); },
  splitSnd() { this.tone(660, 0.1, 'triangle', 0.18); this.tone(990, 0.12, 'triangle', 0.16, null, 0.05); },
  gateSnd() { this.tone(740, 0.09, 'sine', 0.14); },
  unlockSnd() { [660, 880, 1320].forEach((f, i) => this.tone(f, 0.16, 'triangle', 0.2, null, i * 0.07)); },
  winSnd() { if (SampleBank.play('win', 0.7)) return; [523, 659, 784, 1046, 1318].forEach((f, i) => this.tone(f, 0.3, 'triangle', 0.25, null, i * 0.11)); },
  raceWinSnd() { if (SampleBank.play('raceWin', 0.8)) return; this.winSnd(); },
  raceLoseSnd() { if (SampleBank.play('raceLose', 0.75)) return; [392, 349, 311, 261].forEach((f, i) => this.tone(f, 0.32, 'sawtooth', 0.16, f * 0.88, i * 0.17)); },
  enemyDeathSnd() { if (SampleBank.play('enemyDeath', 0.65)) return; this.tone(580, 0.12, 'sawtooth', 0.22, 180); this.tone(860, 0.14, 'triangle', 0.18, 1280, 0.04); },
  enemySplitSnd() { if (SampleBank.play('enemySplit', 0.65)) return; this.tone(420, 0.09, 'sine', 0.2, 820); this.tone(620, 0.11, 'sine', 0.18, 1080, 0.06); },
  enemyPhaseSnd() { if (SampleBank.play('enemyPhase', 0.45)) return; this.tone(940, 0.1, 'triangle', 0.12, 460); },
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
  enemyDeath: 'assets/audio/enemy-death.mp3',
  enemySplit: 'assets/audio/enemy-split.mp3',
  enemyPhase: 'assets/audio/enemy-phase.mp3',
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
    if (settings.music) this.startMusic();
  },
  play(key, vol = 0.5, rate = 1) {
    if (!settings.sfx || !AudioSys.ctx) return false;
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
    if (!this.musicBuffer || this.musicSrc || !settings.music || !AudioSys.ctx) return;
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
let view = { scale: 1, ox: 0, oy: 0, w: 0, h: 0, bw: 0, bh: 0, dpr: 1 };
function resize() {
  const r = canvas.parentElement.getBoundingClientRect();
  if (r.width < 1 || r.height < 1) return;
  const dpr = Math.min(window.devicePixelRatio || 1, governor.getProfile().dprCap);
  const bw = Math.max(1, Math.round(r.width * dpr));
  const bh = Math.max(1, Math.round(r.height * dpr));
  if (bw !== view.bw || bh !== view.bh || dpr !== view.dpr) {
    canvas.width = bw; canvas.height = bh;
    bgCanvas.width = bw; bgCanvas.height = bh;
    view.bw = bw; view.bh = bh;
    bgDirty = true;
    pauseFrameRendered = false;
  }
  view.w = r.width; view.h = r.height; view.dpr = dpr;
  // Uniform scale, centred on both axes: the field always keeps its true
  // FIELD_W×FIELD_H aspect (symmetric letterbox), never a non-uniform stretch.
  view.scale = Math.min(r.width / FIELD_W, r.height / FIELD_H);
  view.ox = (r.width - FIELD_W * view.scale) / 2;
  view.oy = (r.height - FIELD_H * view.scale) / 2;
}
function ensureBackdrop(arena) {
  const skin = activeSkin();
  const isInvasion = currentLevel?.theme === 'invasion' || (sim?.totalEnemies || 0) > 0;
  const bgOverride = isInvasion ? getInvasionBackdropImg() : null;
  const key = `${skin.id}:${arena?.id || 'rect'}:${view.bw}x${view.bh}:${isInvasion ? (bgOverride ? 'inv1' : 'inv0') : 'std'}`;
  if (!bgDirty && key === lastBgKey) return;
  skin.paintBackdrop(bgCtx, view, arena, { theme: isInvasion ? 'invasion' : 'default', bgOverride });
  lastBgKey = key;
  bgDirty = false;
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

let flashes = []; // {x,y,life,maxLife,rot,size} explosion sprite flashes
const SHOOTER_PIVOT = { x: 256, y: 268 };
const SHOOTER_RES = 512;
const stars = Array.from({ length: 90 }, () => ({
  x: Math.random() * FIELD_W, y: Math.random() * FIELD_H,
  r: Math.random() * 1.8 + 0.5, p: Math.random() * Math.PI * 2,
}));

// ---------------- effects ----------------
let rings = [], floaters = [], zapLines = [];
let shake = 0, recoil = 0;
let launcherPulse = 0, launcherDockSlide = 0, launcherAimCharge = 0, launcherLastColor = '#5ce1ff';
let introDone = false;
const _aliveBallIds = new Set();
const _visibleTargets = [];
const _ribbonBuckets = new Map();
const _explosiveRings = [];
function compactLifeInPlace(arr, dt, onStep) {
  let w = 0;
  for (let i = 0; i < arr.length; i++) {
    const item = arr[i];
    if (onStep) onStep(item, dt);
    item.life -= dt;
    if (item.life > 0) arr[w++] = item;
  }
  arr.length = w;
}
function burstFx(x, y, color, n = 12, speed = 260, life = 0.55, size = 4) {
  particlePool.burst(x, y, color, n, speed, life, size, effectiveParticleScale());
}
function ringFx(x, y, r, color, life = 0.45) {
  rings.push({ x, y, r, life, maxLife: life, color });
  if (rings.length > 24) rings.splice(0, rings.length - 24);
}
function floatFx(x, y, text, color = '#ffd23f', size = 22) {
  floaters.push({ x, y, text, color, size, life: 1.15 });
  if (floaters.length > 24) floaters.splice(0, floaters.length - 24);
}
function sparks(x, y, color = '#ffffff', n = 4) { burstFx(x, y, color, n, 160, 0.28, 2.6); }

function processEvents(evs) {
  let hits = 0;
  for (const e of evs) {
    switch (e.kind) {
      case 'hit': sparks(e.x, e.y); if (++hits <= 3) AudioSys.hit(sim?.combo || 1); break;
      case 'blastHit': sparks(e.x, e.y, '#ffb37a', 5); break;
      case 'shatter':
        ringFx(e.x, e.y, 74, '#a8ecff', 0.36);
        burstFx(e.x, e.y, '#a8ecff', 14, 260, 0.46, 3.8);
        burstFx(e.x, e.y, '#ffffff', 6, 180, 0.30, 2.8);
        AudioSys.shatterSnd();
        break;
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
      case 'spawn': {
        const bt = BALL_MAP[e.typeId] || BALL_MAP.standard;
        recoil = 5.5;
        launcherPulse = 1;
        launcherDockSlide = 1;
        launcherLastColor = bt.color;
        if (Math.random() < 0.7) burstFx(e.x, e.y, bt.color, 3, 140, 0.24, 2.8); // muzzle flash
        break;
      }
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
      case 'zap':
        zapLines.push({ x1: e.x, y1: e.y, x2: e.x2, y2: e.y2, life: 0.18, seed: Math.random() * 1000 });
        if (zapLines.length > 20) zapLines.splice(0, zapLines.length - 20);
        AudioSys.tone(1200, 0.08, 'sawtooth', 0.1, 300);
        break;
      case 'shieldHit':
        sparks(e.x, e.y, '#8ab8ff', 4);
        if (e.shieldLeft <= 0) {
          ringFx(e.x, e.y, 78, '#8ad8ff', 0.42);
          burstFx(e.x, e.y, '#a8e4ff', 14, 280, 0.45, 3.6);
          floatFx(e.x, e.y - 22, 'SHIELD BREAK', '#9ee2ff', 16);
          AudioSys.shieldBreakSnd();
        } else {
          AudioSys.tone(900, 0.07, 'sine', 0.12);
        }
        break;
      case 'absorb': sparks(e.x, e.y, '#ffe8b8', 3); break;
      case 'clang': sparks(e.x, e.y, '#cfd6dd', 3); AudioSys.clang(); break;
      case 'phased': sparks(e.x, e.y, '#d8b8ff', 3); break;
      case 'emp': burstFx(e.x, e.y, '#8ab8ff', 12, 240, 0.5, 4); floatFx(e.x, e.y - 18, 'DISARMED', '#8ab8ff', 16); break;
      case 'spawnBlock': burstFx(e.x, e.y, '#ffffff', 10, 180, 0.4, 3.5); break;
      case 'rainbow': floatFx(e.x, e.y - 24, e.mode.toUpperCase(), '#f0b8ff', 16); break;
      case 'regen': burstFx(e.x, e.y, '#8affc1', 3, 80, 0.5, 3); break;
      case 'enemyHit': {
        const def = ENEMY_MAP[e.typeId];
        sparks(e.x, e.y, def?.glow || '#5ce1ff', 5);
        if (++hits <= 3) AudioSys.hit(Math.max(2, sim?.combo || 2));
        break;
      }
      case 'enemyShieldHit':
        sparks(e.x, e.y, '#8ab8ff', 6);
        ringFx(e.x, e.y, 44, '#8ab8ff', 0.28);
        if (e.shieldLeft <= 0) {
          ringFx(e.x, e.y, 84, '#8ad8ff', 0.44);
          burstFx(e.x, e.y, '#a8e4ff', 16, 300, 0.48, 3.8);
          floatFx(e.x, e.y - 24, 'SHIELD BREAK', '#9ee2ff', 17);
          AudioSys.shieldBreakSnd();
        } else {
          AudioSys.tone(920, 0.08, 'sine', 0.14);
        }
        break;
      case 'enemyShieldRegen':
        ringFx(e.x, e.y, 42, '#5cb4ff', 0.4);
        break;
      case 'enemyDeath': {
        const def = ENEMY_MAP[e.typeId];
        const col = def?.glow || '#ff78b8';
        burstFx(e.x, e.y, col, 22, 340, 0.65, 4.8);
        burstFx(e.x, e.y, '#ffffff', 8, 220, 0.38, 3.2);
        ringFx(e.x, e.y, 68, col, 0.42);
        floatFx(e.x, e.y - 18, `+${e.score}`, '#ffd23f', e.combo > 3 ? 28 : 22);
        if (e.combo > 1) floatFx(e.x, e.y - 46, `COMBO ×${e.combo}`, '#ff8ec4', 17);
        shake = Math.min(10, shake + 3);
        AudioSys.enemyDeathSnd();
        break;
      }
      case 'enemyPhased':
        sparks(e.x, e.y, '#d8b8ff', 5);
        AudioSys.enemyPhaseSnd();
        break;
      case 'enemyBlink':
        zapLines.push({ x1: e.x, y1: e.y, x2: e.x2, y2: e.y2, life: 0.22, seed: Math.random() * 1000 });
        if (zapLines.length > 20) zapLines.splice(0, zapLines.length - 20);
        burstFx(e.x, e.y, '#c77dff', 8, 180, 0.35, 3);
        burstFx(e.x2, e.y2, '#c77dff', 8, 180, 0.35, 3);
        AudioSys.enemyPhaseSnd();
        break;
      case 'enemySplit':
        ringFx(e.x, e.y, 74, '#63f5b2', 0.45);
        burstFx(e.x, e.y, '#63f5b2', 20, 260, 0.55, 4);
        floatFx(e.x, e.y - 24, 'SPLIT!', '#63f5b2', 20);
        AudioSys.enemySplitSnd();
        break;
      case 'bounce': break;
      case 'wallBounce': sparks(e.x, e.y, '#8ce8ff', 3); break;
      case 'deflectHit': sparks(e.x, e.y, '#ffd8a8', 3); break;
      case 'win':
        ringFx(FIELD_W / 2, 420, 260, '#ffd23f', 0.65);
        ringFx(FIELD_W / 2, 420, 180, '#5ce1ff', 0.55);
        burstFx(FIELD_W / 2, 420, '#ffd23f', 22, 340, 0.72, 4.4);
        burstFx(FIELD_W / 2, 420, '#5ce1ff', 16, 300, 0.68, 4.0);
        break;
      case 'launch': AudioSys.launchSnd(); break;
    }
  }
}

// ---------------- game state ----------------
let sim = null, currentLevel = null, mode = 'campaign', endlessDepth = 1, bankedScore = 0;
let aimAngle = 0, paused = false, resultShown = false, resultTimer = -1;
let screen = 'menu'; // 'menu' | 'game'
let raceRoom = null, raceStageIndex = 0, raceStageAttempts = 0, raceActiveStartedAt = null;
let raceConnState = 'idle'; // 'idle' | 'connecting' | 'in-room' | 'reconnecting'
let pendingCreateConfig = null;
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
    const lvl = generateEndless(attempt.endlessSeed, attempt.depth || 1);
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
  const base = (gm === 'invasion' ? invasionLevelById(attempt.levelId) : levelById(attempt.levelId)) || LEVELS[0];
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
  particlePool.clear(); ballTrails.clear(); rings = []; floaters = []; zapLines = []; flashes = []; shake = 0;
  launcherPulse = 0; launcherDockSlide = 0; launcherAimCharge = 0; launcherLastColor = '#5ce1ff';
  previewCache.key = ''; bgDirty = true; pauseFrameRendered = false;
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
  hoveredEntity = null;
  hideFieldIntel();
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
    const idx = mode === 'race' ? raceStageIndex : (soloSession?.stageIndex ?? 0);
    const n = mode === 'race' ? raceStageTotal() : (soloSession?.levelIds?.length || 0);
    return ` · ♥ ${lives} ${lives === 1 ? 'life' : 'lives'}` + (n ? ` · Board ${idx + 1}/${n}` : '');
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
function refreshModeHud() {
  if (!currentLevel || spectating) return;
  $('hud-sub').textContent = (currentLevel.sub || '') + modeHudSuffix();
  const pill = $('hud-mode-pill');
  if (!pill) return;
  const gm = activeGameMode();
  let txt = '';
  let danger = false;
  if (gm === 'gauntlet') {
    const lives = mode === 'race' ? (mpModeState?.lives ?? 3) : (soloSession?.lives ?? GAUNTLET_LIVES);
    const idx = mode === 'race' ? raceStageIndex : (soloSession?.stageIndex ?? 0);
    const n = mode === 'race' ? raceStageTotal() : (soloSession?.levelIds?.length || 0);
    txt = n ? `♥ ${lives} · ${idx + 1}/${n}` : `♥ ${lives}`;
    danger = lives <= 1;
  } else if (gm === 'score-rush') {
    const idx = mode === 'race' ? raceStageIndex : (soloSession?.stageIndex ?? 0);
    const n = mode === 'race' ? raceStageTotal() : (soloSession?.levelIds?.length || 0);
    txt = `${idx + 1}/${n}`;
  } else if (gm === 'endless' || gm === 'endless-duel') {
    const depth = gm === 'endless'
      ? endlessDepth
      : (mode === 'race' ? raceStageIndex + 1 : (soloSession?.depth ?? 1));
    txt = `D${depth}`;
  } else if (gm === 'forge-duel' && provingForge) {
    txt = 'PROVING';
  }
  if (txt) {
    pill.textContent = txt;
    pill.classList.toggle('is-danger', danger);
    pill.classList.remove('hidden');
  } else {
    pill.classList.add('hidden');
  }
}

let levelStartAt = 0;
let lastShot = { key: '', angle: 0 };
let lastShotPreviewCache = { key: '', pts: [] };
let hoveredEntity = null;
let lastIntelKey = '';
let lastComboShown = 0;
let comboPopFlip = false;
const MAX_BURST_SPREAD_DEG = Math.max(...BURST_SPREAD_DEG.map(Math.abs));

function boardAimKey(level) {
  if (!level) return '';
  if (level._endless) return `endless:${level._seed || 0}:${level.id}`;
  if (provingForge || (level.id >= 9100 && level.id <= 9300)) {
    const sig = (level.rows || []).map(r => r.join(',')).join('|');
    return `forge:${level.id}:${sig}`;
  }
  return `${activeGameMode()}:${level.id}:${level.burst}`;
}

function hideFieldIntel() {
  lastIntelKey = '';
  const el = $('field-intel');
  if (el) el.classList.add('hidden');
}

function resetSim(level, announce = false, { preserveAim = false } = {}) {
  const locked = lockedAllocationFor(level);
  sim = createSimulation(level, {
    seed: 1,
    loadout: locked ? null : mixBallTypes(level.burst, uiSelectedTypes),
    allocation: locked || null,
  });
  const bKey = boardAimKey(level);
  if (preserveAim === 'current') {
    aimAngle = clamp(aimAngle, -MAX_AIM_DEG, MAX_AIM_DEG);
  } else if (preserveAim === 'lastShot' && lastShot.key && lastShot.key === bKey) {
    aimAngle = clamp(lastShot.angle, -MAX_AIM_DEG, MAX_AIM_DEG);
  } else {
    aimAngle = 0;
    if (lastShot.key && lastShot.key !== bKey) lastShot = { key: '', angle: 0 };
  }
  resultShown = false; resultTimer = -1; paused = false; simAccum = 0;
  hoveredEntity = null; hideFieldIntel();
  particlePool.clear(); ballTrails.clear(); rings = []; floaters = []; zapLines = []; flashes = []; shake = 0;
  launcherPulse = 0; launcherDockSlide = 0; launcherAimCharge = 0; launcherLastColor = '#5ce1ff';
  previewCache.key = ''; lastShotPreviewCache.key = ''; bgDirty = true; pauseFrameRendered = false; introDone = false;
  levelStartAt = performance.now();
  if (announce) {
    floatFx(FIELD_W / 2, 665, (level.name || '').toUpperCase(), '#ffffff', 30);
    floatFx(FIELD_W / 2, 705, `ONE BURST · ${sim.pending} BALL${sim.pending === 1 ? '' : 'S'} · ${sim.burstCost}/${sim.burstBudget} PTS`, '#5ce1ff', 17);
  } else {
    introDone = true;
  }
  syncAimUI();
  refreshLoadoutUI();
  refreshModeHud();
  streamSpectateAttempt(level);
}
function startLevel(level, m = 'campaign') {
  currentLevel = level; mode = m;
  modeNextAction = null;
  if (level?.theme === 'invasion' || (Array.isArray(level?.enemies) && level.enemies.length > 0)) {
    ensureEnemyAssets(() => { bgDirty = true; pauseFrameRendered = false; });
  }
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
    const dispNum = level.demoNumber || level.id;
    $('hud-name').textContent = m === 'endless'
      ? `Endless · Depth ${endlessDepth}`
      : m === 'invasion'
        ? `Invasion ${dispNum}/${INVASION_LEVELS.length} — ${level.name}`
        : label && gm !== 'race'
          ? `${label} — ${level.name}`
          : `Level ${level.id} — ${level.name}`;
    $('race-bar').classList.add('hidden');
  }
  $('hud-sub').textContent = (level.sub || '') + modeHudSuffix();
}
function syncFpsHudVisibility() {
  const el = $('fps-hud');
  if (!el) return;
  const show = screen === 'game' && Boolean(settings.showFps || fpsOverride);
  el.classList.toggle('hidden', !show);
  if (!show) el.textContent = '';
}
function showGameUI(on) {
  $('hud').classList.toggle('hidden', !on);
  $('bottom-dock').classList.toggle('hidden', !on);
  $('controls').classList.toggle('hidden', !on || spectating);
  $('loadout').classList.toggle('hidden', !on);
  $('race-bar').classList.toggle('hidden', !(on && mode === 'race' && raceRoom));
  if (!on || spectating) {
    $('aim-banner').classList.add('hidden');
    hideFieldIntel();
  }
  syncFpsHudVisibility();
  resize(); // stage size just changed — refit the field in the same frame
}
function syncMenuVideo() {
  const menuVideo = $('menu-video');
  const menuScreen = $('screen-menu');
  if (!menuVideo || !menuScreen) return;
  const shouldPlay = !menuScreen.classList.contains('hidden') && !document.hidden && !isReducedMotion();
  if (shouldPlay) {
    const p = menuVideo.play();
    if (p && typeof p.catch === 'function') p.catch(() => {});
  } else {
    try { menuVideo.pause(); } catch {}
  }
}
reducedMotionQuery?.addEventListener?.('change', syncMenuVideo);
const OVERLAY_SCREEN_IDS = ['screen-menu', 'screen-modes', 'screen-invasion', 'screen-forge', 'screen-levels', 'screen-how', 'screen-blocks', 'screen-pause', 'screen-settings', 'screen-result'];
function syncBackgroundInert() {
  const overlayOpen = OVERLAY_SCREEN_IDS.some(id => !$(id)?.classList.contains('hidden'));
  for (const id of ['hud', 'stage', 'bottom-dock', 'loadout', 'controls']) {
    const el = $(id);
    if (el) el.inert = overlayOpen;
  }
}
function hideScreens() {
  for (const id of OVERLAY_SCREEN_IDS) $(id).classList.add('hidden');
  syncBackgroundInert();
  syncMenuVideo();
}
function openScreen(id) {
  hideScreens();
  if (id) {
    const el = $(id);
    el.classList.remove('hidden');
    if (['screen-levels', 'screen-how', 'screen-blocks', 'screen-modes', 'screen-invasion'].includes(id) && !el.contains(document.activeElement)) {
      el.querySelector('.close-btn')?.focus();
    }
  }
  syncBackgroundInert();
  syncMenuVideo();
}

// ---------------- aiming / input ----------------
function setAim(deg) {
  if (spectating && !spectateInternalAim) return;
  const prevAim = aimAngle;
  aimAngle = clamp(deg, -MAX_AIM_DEG, MAX_AIM_DEG);
  const deltaAim = Math.abs(aimAngle - prevAim);
  if (deltaAim > 0.05) launcherAimCharge = Math.min(1, launcherAimCharge + deltaAim * 0.06 + 0.14);
  if (sim && sim.phase === 'firing') return;
  if (!spectateInternalAim) streamSpectateAim(aimAngle);
}
function syncAimUI() { setAim(aimAngle); }

// ---------------- burst loadout (max-3 type picker) ----------------
let loadoutBuilt = false;
let loadoutHoverId = null;
const loadoutCardEls = new Map();
function activeLoadoutTypes() {
  if (spectating || !!lockedAllocationFor(currentLevel)) {
    const seen = [];
    for (const id of sim?.spawnQueue || []) if (!seen.includes(id)) seen.push(id);
    return seen;
  }
  return uiSelectedTypes;
}
function updateLoadoutDesc(focusId = null) {
  const el = $('loadout-desc');
  if (!el) return;
  const selected = activeLoadoutTypes();
  const id = focusId || loadoutHoverId || selected[0] || 'standard';
  const def = BALL_MAP[id] || BALL_MAP.standard;
  el.innerHTML = `<strong style="color:${def.color}">${def.name}</strong> (${def.cost}pt) · ${def.desc}`;
}
function applySelectedTypes(types) {
  if (spectating) return;
  if (!currentLevel || (sim && sim.phase !== 'aim')) return;
  if (lockedAllocationFor(currentLevel)) return; // Gauntlet locks the loadout
  uiSelectedTypes = sanitizeSelectedTypes(types);
  settings.loadout = uiSelectedTypes; saveSettings();
  const a = aimAngle;
  resetSim(currentLevel, false, { preserveAim: 'current' });
  setAim(a);
}
function toggleBallType(id) {
  if (spectating || !sim || sim.phase !== 'aim' || lockedAllocationFor(currentLevel) || !BALL_MAP[id]) return;
  const idx = uiSelectedTypes.indexOf(id);
  if (idx >= 0) {
    if (uiSelectedTypes.length === 1) {
      if (id === 'standard') return;
      applySelectedTypes(['standard']);
    } else {
      applySelectedTypes(uiSelectedTypes.filter(x => x !== id));
    }
    return;
  }
  if (uiSelectedTypes.length >= MAX_LOADOUT_TYPES) return;
  if (BALL_MAP[id].cost > sim.burstBudget) return;
  applySelectedTypes([...uiSelectedTypes, id]);
}
function refreshLoadoutUI() {
  if (!loadoutBuilt || !sim) return;
  const locked = spectating || !!lockedAllocationFor(currentLevel);
  const selected = activeLoadoutTypes();
  const atLimit = !locked && selected.length >= MAX_LOADOUT_TYPES;
  for (const def of BALL_TYPES) {
    const btn = loadoutCardEls.get(def.id);
    if (!btn) continue;
    const order = selected.indexOf(def.id) + 1;
    const isSel = order > 0;
    const unaffordable = !isSel && def.cost > sim.burstBudget;
    const disabled = locked || (!isSel && (atLimit || unaffordable));
    btn.classList.toggle('selected', isSel);
    btn.setAttribute('aria-pressed', String(isSel));
    btn.disabled = disabled;
    let badge = btn.querySelector('.ball-order');
    if (isSel) {
      if (!badge) {
        badge = document.createElement('span');
        badge.className = 'ball-order';
        badge.setAttribute('aria-hidden', 'true');
        btn.appendChild(badge);
      }
      const txt = String(order);
      if (badge.textContent !== txt) badge.textContent = txt;
    } else if (badge) {
      badge.remove();
    }
  }
  updateLoadoutDesc();
}
function buildLoadoutUI() {
  if (loadoutBuilt) return;
  const rows = $('loadout-rows');
  rows.replaceChildren();
  loadoutCardEls.clear();
  for (const def of BALL_TYPES) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'ball-card';
    btn.dataset.ball = def.id;
    btn.title = `${def.name} (${def.cost}pt) — ${def.desc}`;
    btn.style.setProperty('--ball-color', def.color);
    btn.innerHTML = `<span class="ball-dot" style="background:${def.color};color:${def.color}"></span>`
      + `<span class="ball-name">${def.name}</span>`
      + `<span class="ball-cost">${def.cost}p</span>`;
    rows.appendChild(btn);
    loadoutCardEls.set(def.id, btn);
  }
  rows.addEventListener('click', e => {
    const b = e.target.closest('[data-ball]');
    if (b && !b.disabled) {
      AudioSys.ensure();
      loadoutHoverId = b.dataset.ball;
      toggleBallType(b.dataset.ball);
    }
  });
  rows.addEventListener('pointerover', e => {
    const b = e.target.closest('[data-ball]');
    if (b) { loadoutHoverId = b.dataset.ball; updateLoadoutDesc(loadoutHoverId); }
  });
  rows.addEventListener('pointerleave', () => { loadoutHoverId = null; updateLoadoutDesc(); });
  rows.addEventListener('focusin', e => {
    const b = e.target.closest('[data-ball]');
    if (b) { loadoutHoverId = b.dataset.ball; updateLoadoutDesc(loadoutHoverId); }
  });
  rows.addEventListener('focusout', () => { loadoutHoverId = null; updateLoadoutDesc(); });
  loadoutBuilt = true;
  refreshLoadoutUI();
}
let dragging = false;
function hitTestFieldEntity(px, py) {
  if (!sim || sim.phase !== 'aim') return null;
  if (sim.enemies && sim.enemies.length) {
    for (let i = sim.enemies.length - 1; i >= 0; i--) {
      const e = sim.enemies[i];
      if (!e.alive) continue;
      const dx = px - e.x, dy = py - e.y;
      const rrE = e.r + 5;
      if (dx * dx + dy * dy <= rrE * rrE) return { kind: 'enemy', ref: e };
    }
  }
  for (let i = sim.blocks.length - 1; i >= 0; i--) {
    const b = sim.blocks[i];
    if (!b.alive) continue;
    if (px >= b.x && px <= b.x + b.w && py >= b.y && py <= b.y + b.h) {
      return { kind: 'block', ref: b };
    }
  }
  return null;
}
canvas.addEventListener('pointerdown', e => {
  AudioSys.ensure();
  if (screen !== 'game' || !sim || sim.phase !== 'aim' || paused) return;
  dragging = true; hoveredEntity = null; canvas.setPointerCapture(e.pointerId);
  aimFromPointer(e);
});
canvas.addEventListener('pointermove', e => {
  if (dragging) { aimFromPointer(e); return; }
  if (screen === 'game' && sim && sim.phase === 'aim' && !paused && !spectating && e.pointerType !== 'touch') {
    const p = toLogical(e.clientX, e.clientY);
    hoveredEntity = hitTestFieldEntity(p.x, p.y);
  }
});
canvas.addEventListener('pointerup', () => { dragging = false; });
canvas.addEventListener('pointercancel', () => { dragging = false; });
canvas.addEventListener('pointerleave', () => { hoveredEntity = null; });
canvas.addEventListener('contextmenu', e => e.preventDefault());
function aimFromPointer(e) {
  const p = toLogical(e.clientX, e.clientY);
  // Dead-zone around the turret: pointer positions very close to the shooter
  // swing the raw angle wildly, so ignore them (keep the previous aim).
  if (Math.hypot(p.x - SHOOTER.x, p.y - SHOOTER.y) < 70) return;
  setAim((Math.atan2(p.x - SHOOTER.x, -(p.y - SHOOTER.y)) * 180) / Math.PI);
}
function launchSim() {
  AudioSys.ensure();
  if (spectating) return;
  if (!sim || sim.phase !== 'aim' || paused) return;
  lastShot = { key: boardAimKey(currentLevel), angle: aimAngle };
  hoveredEntity = null;
  hideFieldIntel();
  simAccum = 0;
  launch(sim, aimAngle);
  streamSpectateLaunch(aimAngle);
  $('aim-banner').classList.add('hidden');
  $('btn-launch').disabled = true;
}
$('btn-launch').addEventListener('click', launchSim);
function retryCurrentLevel() {
  if (spectating || !currentLevel) return;
  const gm = activeGameMode();
  const isMP = mode === 'race';
  const me = isMP ? raceRoom?.players?.find(p => p.id === raceClient.playerId) : null;
  const lives = isMP ? (mpModeState?.lives ?? GAUNTLET_LIVES) : (soloSession?.lives ?? GAUNTLET_LIVES);
  const action = resolveMidBurstRetry({
    gameMode: gm,
    phase: sim?.phase || 'aim',
    simResult: sim?.result || null,
    resultShown,
    lives,
    stageAttempts: raceStageAttempts,
    provingForge,
    eliminated: Boolean(me?.eliminated),
  });
  if (action === 'blocked') return;
  if (action === 'flush-win') {
    resultTimer = -1;
    showResult();
    return;
  }
  if (action === 'reset') {
    resetSim(currentLevel, true, { preserveAim: 'lastShot' });
    return;
  }
  if (action === 'reset-count-attempt') {
    if (gm === 'race') {
      raceStageAttempts += 1;
    } else if (gm === 'target-hunt' && isMP) {
      const stageScore = scoreForStage(sim.score, false, gm);
      raceStageAttempts += 1;
      raceClient.reportAttempt({ stageIndex: raceStageIndex, outcome: 'failed', score: stageScore, attemptsDelta: 1 });
      if (mpModeState) mpModeState.score += stageScore;
      updateRaceBar();
    } else if (gm === 'forge-duel' && provingForge) {
      forgeProveAttempts += 1;
    }
    resetSim(currentLevel, true, { preserveAim: 'lastShot' });
    return;
  }
  if (action === 'forfeit-retry') {
    const stageScore = scoreForStage(sim.score, false, gm);
    if (gm === 'gauntlet') {
      const livesLeft = Math.max(0, lives - 1);
      if (isMP) {
        raceStageAttempts += 1;
        raceClient.reportAttempt({ stageIndex: raceStageIndex, outcome: 'failed', score: stageScore, attemptsDelta: 1 });
        if (mpModeState) { mpModeState.score += stageScore; mpModeState.lives = livesLeft; }
      } else if (soloSession) {
        soloSession.score += stageScore;
        soloSession.lives = livesLeft;
      }
      resetSim(currentLevel, true, { preserveAim: 'lastShot' });
      if (isMP) updateRaceBar();
      AudioSys.failSnd();
      floatFx(FIELD_W / 2, 340, `BURST FORFEITED · ♥ ${livesLeft} LEFT`, '#ff5c7a', 20);
      return;
    }
    if (gm === 'forge-duel') {
      raceStageAttempts += 1;
      raceClient.reportAttempt({ stageIndex: raceStageIndex, outcome: 'failed', score: stageScore, attemptsDelta: 1 });
      if (mpModeState) mpModeState.score += stageScore;
      resetSim(currentLevel, true, { preserveAim: 'lastShot' });
      updateRaceBar();
      AudioSys.failSnd();
      floatFx(FIELD_W / 2, 340, `BURST FORFEITED (${raceStageAttempts}/${FORGE_MAX_ATTEMPTS})`, '#ff5c7a', 20);
      return;
    }
  }
  if (action === 'forfeit-end') {
    if (sim) {
      sim.phase = 'done';
      sim.result = 'fail';
      sim.balls.length = 0;
      if (sim.spawnQueue) sim.spawnQueue.length = 0;
    }
    resultTimer = -1;
    showResult();
  }
}
$('btn-retry').addEventListener('click', retryCurrentLevel);
function isEditableTarget(el) {
  if (!el) return false;
  if (el.isContentEditable) return true;
  const tag = el.tagName;
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag === 'INPUT') {
    const type = (el.type || 'text').toLowerCase();
    return !['range', 'checkbox', 'radio', 'button', 'submit', 'reset'].includes(type);
  }
  return false;
}
window.addEventListener('keydown', e => {
  if ($('dialog-race-lobby').open || $('dialog-race-finish').open || $('dialog-qr').open || $('dialog-leaderboard')?.open) return;
  if (e.code === 'Escape') {
    if (spectating) { e.preventDefault(); exitSpectate(); return; }
    if (!$('screen-settings').classList.contains('hidden')) { e.preventDefault(); closeSettings(); return; }
    if (!$('screen-pause').classList.contains('hidden')) { e.preventDefault(); resumeGame(); return; }
    if (screen === 'forge') {
      if (!forgeIsMultiplayer) { e.preventDefault(); gotoMenu(); }
      return;
    }
    const subOpen = ['screen-levels', 'screen-how', 'screen-blocks', 'screen-modes', 'screen-invasion']
      .some(id => !$(id).classList.contains('hidden'));
    if (subOpen) { e.preventDefault(); gotoMenu(); return; }
    if (screen === 'game' && $('screen-result').classList.contains('hidden')) { e.preventDefault(); pauseGame(); return; }
    return;
  }
  if (screen === 'forge' || isEditableTarget(document.activeElement)) return;
  if (!$('screen-result').classList.contains('hidden')) {
    if (e.code === 'Space' || e.code === 'Enter') {
      e.preventDefault();
      if (!$('btn-next').classList.contains('hidden')) $('btn-next').click();
      else if (!$('btn-result-retry').classList.contains('hidden')) $('btn-result-retry').click();
    }
    return;
  }
  if (e.code === 'Space') {
    if (screen === 'game' && document.activeElement?.tagName !== 'BUTTON') {
      e.preventDefault();
      launchSim();
    }
  } else if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') {
    if (document.activeElement?.closest?.('[role="tablist"]')) return;
    if (screen !== 'game') return;
    e.preventDefault();
    const step = e.shiftKey ? 5 : e.altKey ? 0.25 : 1;
    setAim(aimAngle + (e.code === 'ArrowRight' ? 1 : -1) * step);
  } else if (e.code === 'KeyR' && screen === 'game' && !e.ctrlKey && !e.metaKey && !e.altKey) {
    retryCurrentLevel();
  } else if (e.code === 'KeyF' && screen === 'game' && !e.ctrlKey && !e.metaKey && !e.altKey) {
    cycleGameSpeed();
  } else if (e.code === 'KeyM' && !e.ctrlKey && !e.metaKey && !e.altKey) {
    toggleMasterMute();
  } else if (!e.ctrlKey && !e.metaKey && !e.altKey && screen === 'game' && sim?.phase === 'aim' && !paused && !spectating && /^Digit[1-8]$/.test(e.code)) {
    const idx = Number(e.code.slice(5)) - 1;
    const bt = BALL_TYPES[idx];
    if (bt) {
      e.preventDefault();
      AudioSys.ensure();
      loadoutHoverId = bt.id;
      toggleBallType(bt.id);
    }
  }
});

// ---------------- screens & flow ----------------
function syncAudioState() {
  settings.sound = Boolean(settings.sfx || settings.music);
  const btnSound = $('btn-sound');
  if (btnSound) {
    btnSound.textContent = settings.sound ? '♪' : '✕';
    btnSound.classList.toggle('off', !settings.sound);
    btnSound.setAttribute('aria-label', settings.sound ? 'Mute sound' : 'Unmute sound');
  }
  const sfxEl = $('opt-sfx');
  if (sfxEl) sfxEl.checked = Boolean(settings.sfx);
  const musicEl = $('opt-music');
  if (musicEl) musicEl.checked = Boolean(settings.music);
  if (settings.music) {
    if (AudioSys.ctx) SampleBank.startMusic();
  } else {
    SampleBank.stopMusic();
  }
}
function toggleMasterMute() {
  if (settings.sfx || settings.music) {
    preMuteAudio = { sfx: settings.sfx, music: settings.music };
    settings.sfx = false;
    settings.music = false;
  } else {
    const restoreSfx = preMuteAudio.sfx || (!preMuteAudio.sfx && !preMuteAudio.music);
    settings.sfx = restoreSfx;
    settings.music = preMuteAudio.music;
  }
  settings.sound = Boolean(settings.sfx || settings.music);
  saveSettings();
  syncAudioState();
  if (settings.sound) {
    AudioSys.ensure();
    if (settings.music) SampleBank.startMusic();
    if (settings.sfx) AudioSys.tone(880, 0.1, 'triangle', 0.2);
  }
}
function cycleGameSpeed() {
  if (spectating) return;
  settings.speedIdx = (settings.speedIdx + 1) % SPEEDS.length; saveSettings(); refreshMenuProgress();
  streamSpectateSpeed(SPEEDS[settings.speedIdx]);
  AudioSys.ensure(); AudioSys.tone(700, 0.07, 'square', 0.15);
}
function refreshMenuProgress() {
  const cleared = Object.keys(progress.stars).length;
  const nextLv = Math.min(progress.unlocked, LEVELS.length);
  const invClears = Object.keys(invasionProgress.stars || {}).length;
  const btnPlay = $('btn-play');
  if (btnPlay) btnPlay.textContent = nextLv > 1 ? `▶ PLAY · LV ${nextLv}` : '▶ PLAY';
  const parts = [];
  if (cleared) parts.push(`Campaign: ${cleared}/${LEVELS.length}`);
  if (invClears) parts.push(`Invasion: ${invClears}/${INVASION_LEVELS.length}`);
  if (cleared) parts.push(`Next: Level ${nextLv}`);
  $('menu-progress').textContent = parts.length
    ? parts.join(' · ')
    : `${LEVELS.length} levels · 100 block types · 1 burst each`;
  syncAudioState();
  $('btn-speed').textContent = `${SPEEDS[settings.speedIdx]}×`;
  syncFpsHudVisibility();
}
function leaveToMenuOrEditor() {
  if (provingForge) openForgeEditor();
  else if (mode === 'race') leaveRaceToMenu();
  else gotoMenu();
}
function gotoMenu() {
  provingForge = false;
  lastShot = { key: '', angle: 0 };
  hoveredEntity = null;
  hideFieldIntel();
  screen = 'menu'; paused = false;
  showGameUI(false); openScreen('screen-menu');
  resetSim(LEVELS[Math.min(progress.unlocked - 1, LEVELS.length - 1)] || LEVELS[0]);
  refreshMenuProgress();
  syncFpsHudVisibility();
}
function leaveRoomIfIdleInLobby() {
  if (raceRoom && raceRoom.status === 'LOBBY') {
    exitSpectate();
    spectateContexts.clear();
    raceClient.leaveRoom();
    raceRoom = null;
    raceConnState = 'idle';
    pendingCreateConfig = null;
    setRoomUrlParam(null);
    closeRaceLobby();
    syncMultiplayerChrome();
  }
}
function syncSoloModeSettingsUI() {
  const el = $('solo-gauntlet-lock');
  if (el) el.checked = Boolean(settings.soloGauntletLock);
}
$('solo-gauntlet-lock')?.addEventListener('change', e => {
  settings.soloGauntletLock = e.target.checked;
  saveSettings();
});
$('btn-play').addEventListener('click', () => {
  AudioSys.ensure();
  leaveRoomIfIdleInLobby();
  const lvl = levelById(Math.min(progress.unlocked, LEVELS.length)) || LEVELS[0];
  startLevel(lvl);
});
$('btn-levels').addEventListener('click', () => { buildLevelGrid(); openScreen('screen-levels'); });
$('btn-endless').addEventListener('click', () => {
  AudioSys.ensure();
  leaveRoomIfIdleInLobby();
  const seed = (Date.now() % 100000) + 1;
  const lvl = generateEndless(seed, 1); lvl._endless = true; lvl._seed = seed;
  startLevel(lvl, 'endless');
});
$('btn-modes').addEventListener('click', () => { AudioSys.ensure(); syncSoloModeSettingsUI(); openScreen('screen-modes'); });
$('btn-invasion-hub')?.addEventListener('click', () => { AudioSys.ensure(); openInvasionHub(); });
$('btn-invasion-play-first')?.addEventListener('click', () => {
  AudioSys.ensure();
  const nextInv = INVASION_LEVELS.find(l => !invasionProgress.stars[l.id]) || INVASION_LEVELS[0];
  startInvasionLevel(nextInv.id);
});
$('btn-leaderboard').addEventListener('click', () => { AudioSys.ensure(); openLeaderboard(); });
document.querySelectorAll('.solo-mode-btn').forEach(b => {
  b.addEventListener('click', () => startSoloMode(b.dataset.mode));
});
$('btn-how').addEventListener('click', () => openScreen('screen-how'));
$('btn-blocks').addEventListener('click', () => { buildEncyclopedia(); openScreen('screen-blocks'); });
$('btn-settings').addEventListener('click', () => { AudioSys.ensure(); openSettings('menu'); });
$('btn-pause-settings').addEventListener('click', () => { AudioSys.ensure(); openSettings('pause'); });
$('btn-settings-close').addEventListener('click', closeSettings);
document.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => {
  if (screen === 'game') openScreen(null); else gotoMenu();
}));
$('btn-back').addEventListener('click', leaveToMenuOrEditor);
$('btn-pause').addEventListener('click', pauseGame);
$('btn-resume').addEventListener('click', resumeGame);
$('btn-restart').addEventListener('click', () => { hideScreens(); paused = false; retryCurrentLevel(); });
$('btn-quit').addEventListener('click', leaveToMenuOrEditor);
$('btn-sound').addEventListener('click', toggleMasterMute);

// ---------------- settings UI ----------------
function drawSettingsPreview() {
  const cvs = $('settings-preview');
  if (!cvs) return;
  const c = cvs.getContext('2d');
  c.clearRect(0, 0, cvs.width, cvs.height);
  const sampleIds = [4, 13, 22, 8]; // Brick, TNT Barrel, Splitter II, Diamond
  const size = 68;
  const gap = 16;
  const startX = Math.round((cvs.width - (sampleIds.length * size + (sampleIds.length - 1) * gap)) / 2);
  sampleIds.forEach((id, i) => {
    const def = BLOCK_MAP[id];
    if (!def) return;
    drawBlockShape(c, def, startX + i * (size + gap), Math.round((cvs.height - size) / 2), size, size, {
      time: 0.8, hp: def.hp, maxHp: def.hp, shield: 0, seed: def.id,
    });
  });
}
function syncSettingsUI() {
  document.querySelectorAll('[data-setting]').forEach(btn => {
    const k = btn.dataset.setting;
    btn.classList.toggle('active', settings[k] === btn.dataset.value);
    btn.setAttribute('aria-pressed', String(settings[k] === btn.dataset.value));
  });
  const shakeEl = $('opt-screenshake');
  if (shakeEl) shakeEl.checked = Boolean(settings.screenshake);
  syncAudioState();
  const fpsEl = $('opt-showfps');
  if (fpsEl) fpsEl.checked = Boolean(settings.showFps);
  syncFpsHudVisibility();
}
function applyGraphicsChange() {
  saveSettings();
  governor.setMode(settings.quality);
  activeSkin().ensureAssets(onClassicAssetLoaded);
  renderCache.clearTiles();
  ballTrails.clear();
  bgDirty = true;
  pauseFrameRendered = false;
  resize();
  syncSettingsUI();
  drawSettingsPreview();
  if (screen === 'game' && sim) render(performance.now());
}
function openSettings(from = 'menu') {
  settingsReturnTo = from;
  syncSettingsUI();
  drawSettingsPreview();
  openScreen('screen-settings');
  $('btn-settings-close')?.focus();
}
function closeSettings() {
  if (settingsReturnTo === 'pause' && screen === 'game') openScreen('screen-pause');
  else if (screen === 'game') openScreen(null);
  else openScreen('screen-menu');
}
document.querySelectorAll('[data-setting]').forEach(btn => {
  btn.addEventListener('click', () => {
    AudioSys.ensure();
    const key = btn.dataset.setting;
    const val = btn.dataset.value;
    settings[key] = val;
    if (key === 'graphicsSet') settings.graphicsSetVersion = GRAPHICS_DEFAULT_VERSION;
    if (key === 'particles' && val === 'off') particlePool.clear();
    applyGraphicsChange();
  });
});
$('opt-screenshake')?.addEventListener('change', e => {
  settings.screenshake = e.target.checked;
  saveSettings();
});
$('opt-sfx')?.addEventListener('change', e => {
  settings.sfx = e.target.checked;
  if (settings.sfx) preMuteAudio.sfx = true;
  saveSettings();
  syncAudioState();
  if (settings.sfx) { AudioSys.ensure(); AudioSys.tone(880, 0.08, 'triangle', 0.18); }
});
$('opt-music')?.addEventListener('change', e => {
  settings.music = e.target.checked;
  if (settings.music) preMuteAudio.music = true;
  saveSettings();
  if (settings.music) AudioSys.ensure();
  syncAudioState();
});
$('opt-showfps')?.addEventListener('change', e => {
  settings.showFps = e.target.checked;
  saveSettings();
  syncSettingsUI();
});
$('btn-speed').addEventListener('click', cycleGameSpeed);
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
  pauseFrameRendered = false;
  const pausePanel = $('screen-pause');
  pausePanel.querySelector('.logo').textContent = provingForge ? 'PROVING BOARD' : mode === 'race' ? 'RACE MENU (CLOCK LIVE)' : 'PAUSED';
  $('btn-quit').textContent = provingForge ? 'BACK TO FORGE' : mode === 'race' ? 'LEAVE RACE ROOM' : 'QUIT TO MENU';
  openScreen('screen-pause');
  $('btn-resume')?.focus();
}
function resumeGame() { paused = false; pauseFrameRendered = false; hideScreens(); }
document.addEventListener('visibilitychange', () => {
  if (mode !== 'race' && document.hidden && screen === 'game' && sim && sim.phase === 'firing') pauseGame();
  syncMenuVideo();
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
    const lvl = generateEndless(seed, idx + 1);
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
  const base = (gm === 'invasion' ? invasionLevelById(race.levelIds[idx]) : levelById(race.levelIds[idx])) || LEVELS[0];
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

function getInvasionTotals() {
  const score = Object.values(invasionProgress.scores || {}).reduce((acc, v) => acc + (Number(v) || 0), 0);
  const clears = Object.keys(invasionProgress.stars || {}).length;
  const stars = Object.values(invasionProgress.stars || {}).reduce((acc, v) => acc + (Number(v) || 0), 0);
  return { score, clears, stars };
}

let activeInvasionChapter = 'all';
function buildInvasionHub(chapter = activeInvasionChapter) {
  activeInvasionChapter = chapter;
  ensureEnemyAssets(() => { bgDirty = true; });
  const totals = getInvasionTotals();
  const totalLvls = INVASION_LEVELS.length;
  const sumEl = $('invasion-summary');
  if (sumEl) sumEl.textContent = `${totals.clears}/${totalLvls} cleared · ★ ${totals.stars}/${totalLvls * 3}`;
  const playFirstBtn = $('btn-invasion-play-first');
  if (playFirstBtn) {
    const nextInv = INVASION_LEVELS.find(l => !invasionProgress.stars[l.id]) || INVASION_LEVELS[0];
    playFirstBtn.textContent = totals.clears >= totalLvls
      ? '▶ REPLAY FROM LEVEL 1'
      : nextInv.demoNumber > 1
        ? `▶ CONTINUE LEVEL ${nextInv.demoNumber}`
        : '▶ PLAY FROM LEVEL 1';
  }

  document.querySelectorAll('#invasion-chapters .chapter-tab').forEach(btn => {
    btn.setAttribute('aria-selected', String(btn.dataset.range === activeInvasionChapter));
  });

  const grid = $('invasion-level-grid');
  if (grid) {
    grid.replaceChildren();
    for (const lvl of INVASION_LEVELS) {
      if (!chapterMatches(lvl.demoNumber, activeInvasionChapter)) continue;
      const chMeta = INVASION_CHAPTERS.find(c => c.id === lvl.chapter) || INVASION_CHAPTERS[0];
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'invasion-lvl-btn';
      btn.style.setProperty('--tier-color', chMeta.color);
      const stars = invasionProgress.stars[lvl.id] || 0;
      const icons = [...new Set((lvl.enemies || []).map(e => e.type))]
        .map(tid => `<img src="${ENEMY_MAP[tid]?.sprite || ''}" alt="${ENEMY_MAP[tid]?.name || tid}" loading="lazy">`)
        .join('');
      btn.innerHTML = `<span class="invasion-lvl-tier">T${lvl.chapter} · ${lvl.chapterName.split(' ')[0]}</span>`
        + `<span class="invasion-lvl-num">${lvl.demoNumber}</span>`
        + `<span class="invasion-lvl-name">${lvl.name}</span>`
        + `<span class="invasion-lvl-icons">${icons}</span>`
        + `<span class="invasion-lvl-stars">${'★'.repeat(stars)}${'<span style="opacity:.3">★</span>'.repeat(3 - stars)}</span>`;
      btn.addEventListener('click', () => { AudioSys.ensure(); startInvasionLevel(lvl.id); });
      grid.appendChild(btn);
    }
  }

  const codex = $('invasion-enemy-codex');
  if (codex && !codex.children.length) {
    for (const def of ENEMY_TYPES) {
      const card = document.createElement('article');
      card.className = 'enemy-card';
      const stats = [`HP ${def.hp}`];
      if (def.shield) stats.push(`Shield ${def.shield}`);
      if (def.armor) stats.push(`Armor ${def.armor}`);
      stats.push(def.motion);
      card.innerHTML = `<div class="enemy-card-head">`
        + `<img class="enemy-card-sprite" src="${def.sprite}" alt="${def.name}" loading="lazy">`
        + `<div class="enemy-card-meta"><span class="enemy-card-role">${def.role}</span><h4 class="enemy-card-name">${def.name}</h4></div>`
        + `</div>`
        + `<div class="enemy-card-stats">${stats.map(s => `<span class="enemy-stat-pill">${s}</span>`).join('')}</div>`
        + `<p>${def.desc}</p>`;
      codex.appendChild(card);
    }
  }
}

function openInvasionHub() {
  leaveRoomIfIdleInLobby();
  buildInvasionHub();
  openScreen('screen-invasion');
}

function startInvasionLevel(id) {
  AudioSys.ensure();
  leaveRoomIfIdleInLobby();
  const lvl = invasionLevelById(id) || INVASION_LEVELS[0];
  const idx = INVASION_LEVELS.findIndex(l => l.id === lvl.id);
  soloSession = {
    gameMode: 'invasion', stageIndex: Math.max(0, idx),
    levelIds: INVASION_LEVELS.map(l => l.id),
    score: 0, clears: 0, lives: GAUNTLET_LIVES, budgetPct: 100, loadoutPreset: 'standard',
    lockLoadout: false, seed: 1, depth: 1,
  };
  startLevel(lvl, 'invasion');
}

function loadSoloStage() {
  const s = soloSession;
  if (!s) return;
  let lvl;
  if (s.gameMode === 'endless-duel') {
    const seed = endlessSeedFor(s.seed, s.depth - 1);
    lvl = generateEndless(seed, s.depth);
    lvl._endless = true; lvl._seed = seed;
  } else if (s.gameMode === 'invasion') {
    lvl = invasionLevelById(s.levelIds[s.stageIndex]) || INVASION_LEVELS[0];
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
  leaveRoomIfIdleInLobby();
  if (gm === 'forge-duel') { startSoloForge(); return; }
  const seed = (Date.now() % 100000) + 1;
  soloSession = {
    gameMode: gm, stageIndex: 0, levelIds: [], score: 0, clears: 0,
    lives: GAUNTLET_LIVES, budgetPct: GAUNTLET_DEFAULT_BUDGET_PCT, loadoutPreset: 'standard',
    lockLoadout: gm === 'gauntlet' ? Boolean(settings.soloGauntletLock) : false,
    seed: gm === 'endless-duel' ? dailySeed() : seed, depth: 1,
  };
  if (gm === 'invasion') soloSession.levelIds = buildSoloStages(gm);
  if (gm === 'score-rush') soloSession.levelIds = buildSoloStages(gm, { levelCount: 5, seed });
  if (gm === 'gauntlet') soloSession.levelIds = buildSoloStages(gm, { levelCount: 10, startLevel: Math.min(progress.unlocked, Math.max(1, LEVELS.length - 9)) });
  if (gm === 'target-hunt') soloSession.levelIds = buildSoloStages(gm, { levelCount: 5, seed });
  loadSoloStage();
}

// ---------------- new game modes: result handling ----------------
function updateResultProgress(win) {
  const wrap = $('result-progress');
  const fill = $('result-progress-fill');
  const label = $('result-progress-label');
  if (!wrap || !fill || !label || !sim) return;
  const totalBlocks = sim.totalDestructible || 0;
  const totalEnemies = sim.totalEnemies || 0;
  const total = totalBlocks + totalEnemies;
  if (win || sim.targetGids || !total) {
    wrap.classList.add('hidden');
    return;
  }
  const remBlocks = remainingDestructible(sim);
  const remEnemies = remainingEnemies(sim);
  const remTotal = remBlocks + remEnemies;
  const pct = clamp(Math.round(((total - remTotal) / total) * 100), 0, 100);
  fill.style.width = `${pct}%`;
  const parts = [];
  if (remBlocks > 0 || totalEnemies === 0) parts.push(`${remBlocks} block${remBlocks === 1 ? '' : 's'}`);
  if (remEnemies > 0) parts.push(`${remEnemies} enem${remEnemies === 1 ? 'y' : 'ies'}`);
  label.textContent = `${pct}% cleared · ${parts.join(' & ')} left`;
  wrap.classList.remove('hidden');
}
function setResultScore(scoreText, bestCombo = 0) {
  const el = $('result-score');
  if (!el) return;
  const main = document.createElement('span');
  main.className = 'result-score-main';
  main.textContent = scoreText;
  if (bestCombo > 1) {
    const combo = document.createElement('span');
    combo.className = 'result-score-combo';
    combo.textContent = `Best combo ×${bestCombo}`;
    el.replaceChildren(main, combo);
  } else {
    el.replaceChildren(main);
  }
}
function showModeResult(gm, win) {
  resultShown = true;
  resetResultLeaderboardUI();
  updateResultProgress(win);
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
  $('btn-result-menu').classList.remove('hidden');
  $('btn-result-menu').textContent = isProving ? 'EDIT BOARD' : isMP ? 'LEAVE ROOM' : 'MENU';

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
      $('btn-result-menu').classList.add('hidden');
      showNext('BACK TO FORGE\u00A0›', () => openForgeEditor());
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
    setResultScore(`${sim.score.toLocaleString()} pts`);
    openScreen('screen-result');
    if (win) $('btn-next').focus(); else $('btn-result-retry').focus();
    return;
  }

  if (gm === 'invasion') {
    const idx = isMP ? raceStageIndex : (soloSession?.stageIndex ?? 0);
    const total = isMP ? totalMP : (soloSession?.levelIds?.length || INVASION_LEVELS.length);
    const isFinal = finalMP || (!isMP && idx + 1 >= total);
    const remE = remainingEnemies(sim);
    if (win) {
      const stars = computeStars();
      if (!isMP) {
        invasionProgress.stars[currentLevel.id] = Math.max(invasionProgress.stars[currentLevel.id] || 0, stars);
        invasionProgress.scores[currentLevel.id] = Math.max(invasionProgress.scores[currentLevel.id] || 0, sim.score);
        saveInvasionProgress();
        const totals = getInvasionTotals();
        if (totals.score > 0) submitOnlineScore('invasion', totals);
      }
      title.textContent = isFinal ? 'INVASION CLEARED!' : `SECTOR ${idx + 1}/${total} CLEAR!`;
      starsEl.innerHTML = [1, 2, 3].map(i => i <= stars ? '★' : '<span class="dim-star">★</span>').join('');
      $('result-text').textContent = isFinal
        ? (isMP ? 'Every sector purged! Waiting for final standings…' : `All ${total} Invasion sectors cleared! Master aim.`)
        : 'All blocks and moving enemies destroyed in one burst.';
      if (!isFinal) advanceNext('NEXT LEVEL\u00A0›');
      if (!isMP) { btnRetry.textContent = 'REPLAY LEVEL'; btnRetry.classList.remove('hidden'); }
      AudioSys.winSnd();
      burstFx(FIELD_W / 2, 300, '#ffd23f', 36, 360, 0.9, 5);
      burstFx(FIELD_W / 2, 300, '#ff78b8', 28, 300, 0.9, 4.5);
    } else {
      title.textContent = 'INVASION HOLDS…';
      starsEl.innerHTML = '<span class="dim-star">✕</span>';
      $('result-text').textContent = `${rem} block${rem === 1 ? '' : 's'} and ${remE} enem${remE === 1 ? 'y' : 'ies'} survived. ${currentLevel.hint || ''}`;
      btnRetry.textContent = 'TRY AGAIN';
      btnRetry.classList.remove('hidden');
      AudioSys.failSnd();
    }
  } else if (gm === 'score-rush') {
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
    if (!isFinal) advanceNext('NEXT BOARD\u00A0›');
    else if (!isMP) showNext('PLAY AGAIN ↻', () => startSoloMode('score-rush'));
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
        + (isFinal ? (isMP ? ' Waiting for final standings…' : ' Ladder complete!') : '');
      if (!isFinal) advanceNext('NEXT BOARD\u00A0›');
      else if (!isMP) showNext('PLAY AGAIN ↻', () => startSoloMode('gauntlet'));
      if (!isMP && isFinal && soloSession) {
        submitOnlineScore('gauntlet', { clears: soloSession.clears, score: soloSession.score });
      }
      AudioSys.winSnd();
    } else {
      title.textContent = livesNow > 0 ? 'BURST SPENT…' : 'ELIMINATED';
      starsEl.innerHTML = '<span class="dim-star">✕</span>';
      $('result-text').textContent = livesNow > 0
        ? `${rem} block${rem === 1 ? '' : 's'} survived. That cost a heart — ♥ ${livesNow} left. Same board, try again.`
        : `Out of hearts on board ${idx + 1}/${total}. ${isMP ? 'Click any surviving player above or press Spectate to watch live.' : 'The Gauntlet run is over — ready for another attempt?'}`;
      if (livesNow > 0) {
        btnRetry.textContent = `TRY AGAIN (♥ ${livesNow})`;
        btnRetry.classList.remove('hidden');
      } else {
        if (!isMP) showNext('PLAY AGAIN ↻', () => startSoloMode('gauntlet'));
        if (!isMP && soloSession && (soloSession.clears > 0 || soloSession.score > 0)) {
          submitOnlineScore('gauntlet', { clears: soloSession.clears, score: soloSession.score });
        }
      }
      AudioSys.failSnd();
    }
  } else if (gm === 'target-hunt') {
    const isFinal = finalMP || (!isMP && soloSession.stageIndex + 1 >= soloSession.levelIds.length);
    if (win) {
      const bursts = isMP ? raceStageAttempts : 1;
      title.textContent = isFinal ? 'ALL TARGETS DOWN!' : 'TARGET DESTROYED!';
      starsEl.innerHTML = '★'.repeat(Math.max(1, computeStars()));
      $('result-text').textContent = `Target down in ${bursts} burst${bursts === 1 ? '' : 's'} · +${sim.score.toLocaleString()} pts.` + (isFinal ? (isMP ? ' Waiting for final standings…' : '') : ' Next target awaits.');
      if (!isFinal) advanceNext('NEXT TARGET\u00A0›');
      else if (!isMP) showNext('PLAY AGAIN ↻', () => startSoloMode('target-hunt'));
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
      if (isMP) showNext('NEXT DEPTH\u00A0›', goNextMP);
      else {
        showNext('NEXT DEPTH\u00A0›', () => { soloSession.depth += 1; loadSoloStage(); });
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
      if (!isMP) showNext('TRY DAILY AGAIN ↻', () => startSoloMode('endless-duel'));
      AudioSys.failSnd();
    }
  } else if (gm === 'forge-duel') {
    // Multiplayer breaker phase (solo forge resolves in the editor).
    if (win) {
      const isFinal = finalMP;
      title.textContent = isFinal ? 'ALL BOARDS BROKEN!' : 'BOARD BROKEN!';
      starsEl.innerHTML = '★'.repeat(Math.max(1, computeStars()));
      $('result-text').textContent = `Broken in ${raceStageAttempts} burst${raceStageAttempts === 1 ? '' : 's'} · +${sim.score.toLocaleString()} pts (plus a speed bonus).` + (isFinal ? ' Waiting for final standings…' : '');
      if (!isFinal) showNext('NEXT BOARD\u00A0›', goNextMP);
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
      if (!isFinal) showNext('NEXT BOARD\u00A0›', goNextMP);
      AudioSys.failSnd();
    }
  }

  setResultScore(`${stageScore.toLocaleString()} pts`, sim.bestCombo);
  refreshModeHud();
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
  $('btn-result-menu').classList.remove('hidden');
  const win = sim.result === 'win';
  updateResultProgress(win);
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
      $('btn-next').textContent = 'NEXT STAGE\u00A0›';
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
    setResultScore(`${sim.score.toLocaleString()} pts`);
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
    setResultScore(`+${sim.score.toLocaleString()}`);
    $('btn-next').textContent = win ? 'NEXT DEPTH\u00A0›' : 'NEW RUN ↻';
    endlessNextAction = () => {
      if (win) { endlessDepth++; const seed = (currentLevel._seed || 1) + 1; const lvl = generateEndless(seed, endlessDepth); lvl._endless = true; lvl._seed = seed; startLevel(lvl, 'endless'); }
      else { const seed = (Date.now() % 100000) + 1; const lvl = generateEndless(seed, 1); lvl._endless = true; lvl._seed = seed; endlessDepth = 1; bankedScore = 0; startLevel(lvl, 'endless'); }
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
    if (currentLevel.id >= LEVELS.length) {
      $('btn-next').textContent = 'PLAY INVASION\u00A0›';
      $('btn-next').classList.remove('hidden');
      modeNextAction = () => openInvasionHub();
    } else {
      $('btn-next').textContent = 'NEXT LEVEL\u00A0›';
      $('btn-next').classList.remove('hidden');
    }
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
  setResultScore(`${sim.score.toLocaleString()} pts`, sim.bestCombo);
  openScreen('screen-result');
  refreshMenuProgress();
}

// ---------------- level select ----------------
let activeLevelChapter = 'all';
function chapterMatches(id, range) {
  if (range === 'all') return true;
  const [lo, hi] = range.split('-').map(Number);
  return id >= lo && id <= hi;
}
function buildLevelGrid(chapter = activeLevelChapter) {
  activeLevelChapter = chapter;
  const totalCleared = Object.keys(progress.stars).length;
  const totalStars = Object.values(progress.stars).reduce((s, v) => s + (Number(v) || 0), 0);
  const sumEl = $('level-summary');
  if (sumEl) sumEl.textContent = `${totalCleared}/${LEVELS.length} cleared · ★ ${totalStars}/${LEVELS.length * 3}`;
  document.querySelectorAll('#level-chapters .chapter-tab').forEach(btn => {
    btn.setAttribute('aria-selected', String(btn.dataset.range === activeLevelChapter));
  });
  const grid = $('level-grid');
  grid.replaceChildren();
  $('screen-levels')?.querySelector('.panel')?.scrollTo?.(0, 0);
  let currentBtn = null;
  for (const l of LEVELS) {
    if (!chapterMatches(l.id, activeLevelChapter)) continue;
    const locked = l.id > progress.unlocked;
    const isCurrent = l.id === progress.unlocked;
    const btn = document.createElement('button');
    btn.className = 'level-btn' + (locked ? ' locked' : '') + (isCurrent ? ' is-current' : '');
    const stars = progress.stars[l.id] || 0;
    btn.innerHTML = locked
      ? `<span class="lvl-lock">🔒</span><span class="lvl-num">${l.id}</span><span class="lvl-name">Locked</span>`
      : `${isCurrent ? '<span class="lvl-next-tag">NEXT</span>' : ''}<span class="lvl-num">${l.id}</span><span class="lvl-name">${l.name}</span><span class="lvl-stars">${'★'.repeat(stars)}${'<span style="opacity:.3">★</span>'.repeat(3 - stars)}</span>`;
    if (!locked) btn.addEventListener('click', () => { AudioSys.ensure(); leaveRoomIfIdleInLobby(); startLevel(l); });
    if (isCurrent) currentBtn = btn;
    grid.appendChild(btn);
  }
  if (currentBtn) {
    requestAnimationFrame(() => currentBtn.scrollIntoView({ block: 'center', behavior: 'instant' }));
  }
}
$('level-chapters')?.addEventListener('click', e => {
  const tab = e.target.closest('.chapter-tab');
  if (!tab) return;
  buildLevelGrid(tab.dataset.range);
});
$('invasion-chapters')?.addEventListener('click', e => {
  const tab = e.target.closest('.chapter-tab');
  if (!tab) return;
  buildInvasionHub(tab.dataset.range);
});
$('invasion-chapters')?.addEventListener('keydown', e => {
  const tabs = [...document.querySelectorAll('#invasion-chapters .chapter-tab')];
  const idx = tabs.indexOf(document.activeElement);
  if (idx < 0) return;
  let next = -1;
  if (e.key === 'ArrowRight') next = (idx + 1) % tabs.length;
  else if (e.key === 'ArrowLeft') next = (idx - 1 + tabs.length) % tabs.length;
  else if (e.key === 'Home') next = 0;
  else if (e.key === 'End') next = tabs.length - 1;
  if (next >= 0) {
    e.preventDefault();
    tabs[next].focus();
    buildInvasionHub(tabs[next].dataset.range);
  }
});
$('level-chapters')?.addEventListener('keydown', e => {
  const tabs = [...document.querySelectorAll('#level-chapters .chapter-tab')];
  const idx = tabs.indexOf(document.activeElement);
  if (idx < 0) return;
  let next = -1;
  if (e.key === 'ArrowRight') next = (idx + 1) % tabs.length;
  else if (e.key === 'ArrowLeft') next = (idx - 1 + tabs.length) % tabs.length;
  else if (e.key === 'Home') next = 0;
  else if (e.key === 'End') next = tabs.length - 1;
  if (next >= 0) {
    e.preventDefault();
    tabs[next].focus();
    buildLevelGrid(tabs[next].dataset.range);
  }
});
// (lock glyph replaced below at runtime build — keep DOM text-only safe)

// ---------------- block rendering (cached via active skin + RenderCache) ----------------
function drawBlockShape(c, def, x, y, w, h, o = {}) {
  const {
    time = 0, hp = def.hp, maxHp = def.hp, shield = 0, armor = 0, flash = 0,
    lockedActive = false, phased = false, phasingSoon = false, burn = false, poison = false,
    chill = false, disabled = false, seed = 0, sheenAlpha = 0,
  } = o;
  const fx = def.fx;
  const skin = activeSkin();
  const isV2 = skin.id === 'v2';
  const cx = x + w / 2, cy = y + h / 2;
  const dprScale = (o.pixelScale && o.pixelScale > 0) ? o.pixelScale : 1;
  const wPx = Math.max(16, Math.round(w * dprScale));
  const hPx = Math.max(16, Math.round(h * dprScale));
  const rad = Math.max(4, Math.round(w * (isV2 ? 0.18 : 0.14)));

  c.save();
  if (phased) c.globalAlpha = 0.32;

  if (fx.gate) {
    c.globalAlpha *= 0.9;
    const g = c.createLinearGradient(x, y, x + w, y + h);
    g.addColorStop(0, def.color[0] + '55');
    g.addColorStop(1, def.color[1] + '44');
    rr(c, x, y, w, h, rad);
    c.fillStyle = g;
    c.fill();
    c.setLineDash([8, 6]);
    c.lineDashOffset = -time * 30;
    c.strokeStyle = def.color[0];
    c.lineWidth = isV2 ? 2.5 : 3;
    c.stroke();
    c.setLineDash([]);
    c.save();
    c.translate(cx, cy);
    if (isV2) drawIconV2(c, def.icon, Math.min(w, h) * 0.33, time, seed);
    else drawIcon(c, def.icon, Math.min(w, h) * 0.34, time, seed, hexLuminance(def.color[1]) < 0.5);
    c.restore();
  } else if (fx.portal) {
    const portalSpr = renderCache.portalSwirl(def.color[0], def.color[1], Math.max(wPx, hPx));
    c.drawImage(portalSpr, x, y, w, h);
    c.save();
    c.translate(cx, cy);
    if (isV2) drawIconV2(c, def.icon, Math.min(w, h) * 0.33, time, seed);
    else drawIcon(c, def.icon, Math.min(w, h) * 0.34, time, seed, true);
    c.restore();
  } else {
    // Blit pre-baked tile (body + family material + shadow + icon) in 1 drawImage!
    const tile = renderCache.tileCanvas(skin, def, wPx, hPx);
    const padLog = tile.pad / dprScale;
    c.drawImage(tile.canvas, x - padLog, y - padLog, w + padLog * 2, h + padLog * 2);

    if (sheenAlpha > 0.01 && isV2) {
      const sh = renderCache.sheenSprite(wPx, hPx);
      c.save();
      c.globalCompositeOperation = 'lighter';
      c.globalAlpha *= sheenAlpha;
      c.drawImage(sh, x, y, w, h);
      c.restore();
    }
    if (burn) { rr(c, x, y, w, h, rad); c.strokeStyle = '#ffb52e'; c.lineWidth = Math.max(2.5, w * 0.05); c.stroke(); }
    if (chill) { rr(c, x + 2, y + 2, w - 4, h - 4, Math.max(3, rad - 1)); c.strokeStyle = '#a8ecff'; c.lineWidth = Math.max(2, w * 0.038); c.stroke(); }
  }

  if (disabled) {
    c.globalAlpha *= 0.78;
    rr(c, x, y, w, h, rad);
    c.fillStyle = 'rgba(90,90,110,0.48)';
    c.fill();
    c.strokeStyle = '#8ab8ff';
    c.lineWidth = 3.5;
    c.beginPath();
    c.moveTo(x + w * 0.14, y + h - h * 0.14);
    c.lineTo(x + w - w * 0.14, y + h * 0.14);
    c.stroke();
    c.fillStyle = '#dfeaff';
    c.font = `800 ${Math.round(h * 0.2)}px system-ui`;
    c.textAlign = 'center';
    c.fillText('EMP', cx, y + h - 8);
  }

  if (flash > 0) {
    const fl = renderCache.flashSprite(wPx, hPx);
    c.save();
    c.globalAlpha *= clamp(flash, 0, 0.12) / 0.12 * 0.72;
    c.drawImage(fl, x, y, w, h);
    c.restore();
  }

  // Cached damage cracks (3 shared stages, flipped deterministically by seed)
  if (!def.utility && maxHp > 1 && hp > 0 && hp / maxHp < 0.65) {
    const ratio = hp / maxHp;
    const stage = ratio < 0.25 ? 2 : ratio < 0.45 ? 1 : 0;
    const ck = renderCache.crackSprite(stage, wPx, hPx);
    if (seed & 1) {
      c.save();
      c.translate(cx, cy);
      c.scale(seed & 2 ? -1 : 1, seed & 4 ? -1 : 1);
      c.drawImage(ck, -w / 2, -h / 2, w, h);
      c.restore();
    } else {
      c.drawImage(ck, x, y, w, h);
    }
  }

  if (poison) {
    c.fillStyle = 'rgba(140,255,90,0.88)';
    c.fillRect(x + w * 0.22 - 3, y + h * 0.78 - 3, 6, 6);
    c.fillRect(x + w * 0.50 - 3, y + h * 0.85 - 3, 6, 6);
    c.fillRect(x + w * 0.78 - 3, y + h * 0.78 - 3, 6, 6);
  }

  if (lockedActive) {
    rr(c, x, y, w, h, rad);
    c.fillStyle = 'rgba(30,28,40,0.40)';
    c.fill();
    c.save();
    c.translate(x + w - Math.max(12, w * 0.2), y + Math.max(12, h * 0.2));
    const ls = Math.max(0.32, w / 160);
    c.scale(ls, ls);
    c.strokeStyle = '#fff';
    c.lineWidth = 5;
    rr(c, -16, -2, 32, 28, 6);
    c.stroke();
    c.beginPath();
    c.arc(0, -2, 11, Math.PI, 0);
    c.stroke();
    c.restore();
  }

  // Cached HP badge pill (zero measureText / fillText per frame!)
  if (!def.utility && maxHp > 1) {
    const badge = renderCache.hpBadge(skin.id, hp, hPx);
    const pulse = 1 + clamp(flash, 0, 0.12) * 1.4;
    const bw = (badge.w / dprScale) * pulse;
    const bh = (badge.h / dprScale) * pulse;
    c.drawImage(badge.canvas, cx - bw / 2, y + h - bh - Math.max(2, h * 0.04), bw, bh);
  }

  if (shield > 0) {
    const sb = renderCache.shieldBadge(skin.id, shield, hPx);
    const sw = sb.w / dprScale;
    const sh = sb.h / dprScale;
    c.drawImage(sb.canvas, cx - sw / 2, y + Math.max(2, h * 0.04), sw, sh);
  }

  if (!def.utility && armor > 0) {
    const ab = renderCache.armorBadge(skin.id, armor, hPx);
    const aw = ab.w / dprScale;
    const ah = ab.h / dprScale;
    c.drawImage(ab.canvas, x + Math.max(2, w * 0.04), y + Math.max(2, h * 0.04), aw, ah);
  }

  if (phasingSoon) {
    rr(c, x - 2, y - 2, w + 4, h + 4, rad + 2);
    c.setLineDash([5, 4]);
    c.strokeStyle = 'rgba(220, 150, 255, 0.88)';
    c.lineWidth = 2.4;
    c.stroke();
    c.setLineDash([]);
  }
  c.restore();
}
function isPhasedOff(b, time) {
  if (!b.def.fx.phasing) return false;
  const cyc = b.def.fx.phasing.onSec + b.def.fx.phasing.offSec;
  return ((time + b.pulsePhase) % cyc) >= b.def.fx.phasing.onSec;
}
function isPhasingSoon(b, time, phased) {
  const ph = b.def.fx.phasing;
  if (!ph) return false;
  const cyc = ph.onSec + ph.offSec;
  const pos = (((time + b.pulsePhase) % cyc) + cyc) % cyc;
  return (!phased && pos > ph.onSec - 0.45) || (phased && pos > cyc - 0.45);
}

// ---------------- main render ----------------
function render(nowMs) {
  const renderStart = performance.now();
  const t = nowMs / 1000;
  const skin = activeSkin();
  const profile = governor.getProfile();
  const arena = sim?.arena || getShape(currentLevel?.shape);
  ensureBackdrop(arena);

  ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
  ctx.clearRect(0, 0, view.w, view.h);

  ctx.save();
  ctx.translate(view.ox, view.oy);
  ctx.scale(view.scale, view.scale);
  if (shake > 0.2) {
    if (settings.screenshake) ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
    shake *= 0.88;
  }

  // Twinkling stars (skipped in Battery Saver / low quality; fillRect instead of arc)
  if (profile.twinkleStars) {
    ctx.save();
    const pts = arena.points;
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.closePath();
    ctx.clip();
    ctx.fillStyle = '#cfe8ff';
    for (const st of stars) {
      ctx.globalAlpha = 0.28 + 0.30 * Math.sin(t * 1.7 + st.p);
      const sx = (st.x + t * st.r * 5) % FIELD_W;
      const sz = st.r * 1.8;
      ctx.fillRect(sx, st.y, sz, sz);
    }
    ctx.globalAlpha = 1;
    ctx.restore();
  }

  if (!sim) { ctx.restore(); lastRenderDurMs = performance.now() - renderStart; return; }

  // aim preview (memoized — only re-simulates when angle/ballType/arena/blocks change)
  let pendingFirstHit = null;
  if (sim.phase === 'aim' && screen === 'game' && !paused) {
    // Subtle ±4.4° burst spread cone near the launcher when >1 ball is queued
    if (sim.pending > 1) {
      const aimRad = (aimAngle - 90) * (Math.PI / 180);
      const spreadRad = MAX_BURST_SPREAD_DEG * (Math.PI / 180);
      const coneR = 178;
      ctx.save();
      const arenaPts = arena.points;
      ctx.beginPath();
      ctx.moveTo(arenaPts[0][0], arenaPts[0][1]);
      for (let i = 1; i < arenaPts.length; i++) ctx.lineTo(arenaPts[i][0], arenaPts[i][1]);
      ctx.closePath();
      ctx.clip();
      if (profile.tier < 2) {
        const cg = ctx.createRadialGradient(SHOOTER.x, SHOOTER.y, 18, SHOOTER.x, SHOOTER.y, coneR);
        cg.addColorStop(0, 'rgba(92, 225, 255, 0.16)');
        cg.addColorStop(0.65, 'rgba(92, 225, 255, 0.05)');
        cg.addColorStop(1, 'rgba(92, 225, 255, 0)');
        ctx.fillStyle = cg;
        ctx.beginPath();
        ctx.moveTo(SHOOTER.x, SHOOTER.y);
        ctx.arc(SHOOTER.x, SHOOTER.y, coneR, aimRad - spreadRad, aimRad + spreadRad);
        ctx.closePath();
        ctx.fill();
      }
      ctx.strokeStyle = 'rgba(130, 232, 255, 0.24)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      for (const sgn of [-1, 1]) {
        const a = aimRad + sgn * spreadRad;
        ctx.moveTo(SHOOTER.x + Math.cos(a) * 32, SHOOTER.y + Math.sin(a) * 32);
        ctx.lineTo(SHOOTER.x + Math.cos(a) * coneR, SHOOTER.y + Math.sin(a) * coneR);
      }
      ctx.stroke();
      ctx.restore();
    }

    // Last-shot ghost reference ray on retries of the same board
    if (!spectating && lastShot.key && lastShot.key === boardAimKey(currentLevel)) {
      const aimDiff = Math.abs(aimAngle - lastShot.angle);
      if (aimDiff >= 0.4) {
        const lsKey = `${lastShot.key}:${lastShot.angle.toFixed(2)}:${sim.spawnQueue?.[0] || 'standard'}:${arena.id}`;
        if (lastShotPreviewCache.key !== lsKey) {
          lastShotPreviewCache = {
            key: lsKey,
            pts: previewTrajectory(sim.blocks, lastShot.angle, 1, null, {
              ballType: sim.spawnQueue && sim.spawnQueue[0],
              arena: sim.arena,
              unlocked: sim.unlocked,
              maxDist: 460,
            }),
          };
        }
        const lpts = lastShotPreviewCache.pts;
        if (lpts.length > 1) {
          ctx.save();
          ctx.setLineDash([6, 8]);
          ctx.lineCap = 'round';
          ctx.strokeStyle = 'rgba(255, 148, 122, 0.46)';
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          ctx.moveTo(lpts[0].x, lpts[0].y);
          for (let i = 1; i < lpts.length; i++) {
            if (lpts[i].jump) ctx.moveTo(lpts[i].x, lpts[i].y);
            else ctx.lineTo(lpts[i].x, lpts[i].y);
          }
          ctx.stroke();
          ctx.setLineDash([]);
          const dx = lpts[1].x - lpts[0].x, dy = lpts[1].y - lpts[0].y;
          const segL = Math.hypot(dx, dy);
          if (segL > 90) {
            const dTag = Math.min(165, segL * 0.65);
            const tx = lpts[0].x + (dx / segL) * dTag;
            const ty = lpts[0].y + (dy / segL) * dTag;
            rr(ctx, tx - 21, ty - 10, 42, 20, 7);
            ctx.fillStyle = 'rgba(26, 10, 26, 0.82)';
            ctx.fill();
            ctx.strokeStyle = 'rgba(255, 148, 122, 0.65)';
            ctx.lineWidth = 1.3;
            ctx.stroke();
            ctx.font = '800 10px system-ui';
            ctx.fillStyle = '#ffb8a3';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText('PREV', tx, ty + 0.5);
            ctx.textBaseline = 'alphabetic';
          }
          ctx.restore();
        }
      }
    }

    const PREVIEW_MAX_BOUNCES = 4;
    const PREVIEW_MAX_DIST = 1100;
    const FADE_START = PREVIEW_MAX_DIST * 0.28;
    const alphaAt = (d) => {
      if (d <= FADE_START) return 0.95;
      if (d >= PREVIEW_MAX_DIST) return 0;
      const u = (d - FADE_START) / (PREVIEW_MAX_DIST - FADE_START);
      return 0.95 * Math.pow(1 - u, 1.6);
    };
    const pKey = `${aimAngle.toFixed(2)}:${sim.spawnQueue?.[0] || 'standard'}:${arena.id}:${sim.destroyedCount || 0}:${sim.blocks.length}:${sim.enemiesDestroyed || 0}`;
    if (previewCache.key !== pKey) {
      const info = {};
      const pts = previewTrajectory(sim.blocks, aimAngle, PREVIEW_MAX_BOUNCES, info, {
        ballType: sim.spawnQueue && sim.spawnQueue[0],
        arena: sim.arena,
        unlocked: sim.unlocked,
        maxDist: PREVIEW_MAX_DIST,
        enemies: sim.enemies,
      });
      const dists = [0];
      const segLens = [0];
      const segUx = [0];
      const segUy = [0];
      for (let i = 1; i < pts.length; i++) {
        if (pts[i].jump) {
          dists.push(dists[i - 1]);
          segLens.push(0); segUx.push(0); segUy.push(0);
        } else {
          const dx = pts[i].x - pts[i - 1].x;
          const dy = pts[i].y - pts[i - 1].y;
          const segLen = Math.hypot(dx, dy);
          dists.push(dists[i - 1] + segLen);
          segLens.push(segLen);
          segUx.push(segLen > 1e-6 ? dx / segLen : 0);
          segUy.push(segLen > 1e-6 ? dy / segLen : 0);
        }
      }
      let tooltipLabel = '';
      let tooltipW = 0;
      if (info.firstHit) {
        const fh = info.firstHit;
        const isEnemyHit = Boolean(fh.isEnemy);
        const firstHitIsTarget = !isEnemyHit && isTargetBlock(sim.targetGids, fh);
        tooltipLabel = isEnemyHit
          ? `INTERCEPT · ${fh.name} · HP ${Math.max(0, Math.ceil(fh.hp))}${fh.shield ? ` +S${fh.shield}` : ''}`
          : `${firstHitIsTarget ? 'TARGET · ' : ''}${fh.def.name}${fh.def.utility ? '' : ` · HP ${Math.max(0, Math.ceil(fh.hp))}${fh.shield ? ` +S${fh.shield}` : ''}`}`;
        ctx.font = '800 15px system-ui';
        tooltipW = ctx.measureText(tooltipLabel).width + 20;
      }
      previewCache = { key: pKey, pts, info, dists, segLens, segUx, segUy, tooltipLabel, tooltipW };
    }
    const { pts, info, dists, segLens, segUx, segUy, tooltipLabel, tooltipW } = previewCache;
    if (pts.length > 1) {
      ctx.save();
      // Double-stroke glow (replaces expensive shadowBlur: 8)
      ctx.setLineDash([12, 10]);
      ctx.lineCap = 'round';
      for (let i = 1; i < pts.length; i++) {
        if (pts[i].jump) continue;
        const ax = pts[i - 1].x, ay = pts[i - 1].y, bx = pts[i].x, by = pts[i].y;
        const a0 = alphaAt(dists[i - 1]), a1 = alphaAt(dists[i]);
        if (a0 < 0.02 && a1 < 0.02) continue;
        ctx.lineDashOffset = dists[i - 1] - t * 60;
        const avgA = (a0 + a1) * 0.5;
        ctx.strokeStyle = `rgba(92,225,255,${(avgA * 0.28).toFixed(3)})`;
        ctx.lineWidth = 8;
        ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
        ctx.strokeStyle = `rgba(140,240,255,${avgA.toFixed(3)})`;
        ctx.lineWidth = 3.2;
        ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
      }
      ctx.setLineDash([]);

      for (let i = 1; i < pts.length - 1; i++) {
        if (pts[i].jump || pts[i + 1]?.jump) continue;
        const a = alphaAt(dists[i]);
        if (a < 0.05) continue;
        ctx.beginPath();
        ctx.arc(pts[i].x, pts[i].y, 6, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(255,210,63,${a.toFixed(3)})`;
        ctx.lineWidth = 3;
        ctx.stroke();
      }

      let nextChev = 40;
      for (let i = 1; i < pts.length; i++) {
        if (pts[i].jump) continue;
        const segLen = segLens[i];
        if (segLen < 1) continue;
        const ax = pts[i - 1].x, ay = pts[i - 1].y;
        const acc = dists[i - 1];
        const ux = segUx[i], uy = segUy[i];
        while (nextChev <= acc + segLen) {
          const a = alphaAt(nextChev);
          if (a >= 0.05) {
            const d = nextChev - acc;
            const px = ax + ux * d, py = ay + uy * d;
            const ang = Math.atan2(uy, ux);
            const sc = 0.65 + 0.35 * (a / 0.95);
            ctx.save();
            ctx.translate(px, py); ctx.rotate(ang); ctx.scale(sc, sc);
            ctx.fillStyle = `rgba(255,255,255,${a.toFixed(3)})`;
            ctx.beginPath();
            ctx.moveTo(7, 0); ctx.lineTo(-5, -6); ctx.lineTo(-5, 6); ctx.closePath();
            ctx.fill();
            ctx.restore();
          }
          nextChev += 56;
        }
      }

      if (info.firstHit && info.firstHitPoint && (info.firstHitDist == null || info.firstHitDist <= PREVIEW_MAX_DIST)) {
        const retAlpha = info.firstHitDist != null ? clamp(alphaAt(info.firstHitDist) * 1.3, 0.25, 1) : 1;
        pendingFirstHit = { fp: info.firstHitPoint, fh: info.firstHit, retAlpha, label: tooltipLabel, tw: tooltipW };
      }
      ctx.restore();
    }
  }

  // blocks (1 drawImage per cached tile + subtle V2 diagonal sheen wave)
  const introNow = performance.now();
  const pxScale = Math.max(0.5, view.scale * view.dpr);
  const sheenWave = (t * 0.65) % 4.6;
  const sheenOn = skin.id === 'v2' && profile.sheenEnabled;
  const lowQuality = profile.tier >= 2;
  const reducedMotion = isReducedMotion();
  if (!introDone && (introNow - levelStartAt) > 1400) introDone = true;
  const blockIntroScale = (b) => {
    if (introDone || screen !== 'game') return 1;
    const local = (introNow - levelStartAt) / 1000 - (b.row * 0.07 + b.col * 0.025);
    if (local < 0) return null;
    const k = clamp(local / 0.45, 0, 1);
    const ease = 1 + 2.7 * Math.pow(k - 1, 3) + 1.7 * Math.pow(k - 1, 2); // easeOutBack
    return k >= 1 ? 1 : Math.max(0.05, ease);
  };
  _visibleTargets.length = 0;
  if (sim.targetGids && sim.targetGids.length > 0) {
    for (let i = 0; i < sim.blocks.length; i++) {
      const b = sim.blocks[i];
      if (!b.alive || !isTargetBlock(sim.targetGids, b)) continue;
      const sc = blockIntroScale(b);
      if (sc === null) continue;
      _visibleTargets.push({ b, sc });
    }
    if (_visibleTargets.length > 0) {
      drawTargetUnderlay(ctx, _visibleTargets, t, renderCache, pxScale, { lowQuality, reducedMotion });
    }
  }
  for (let i = 0; i < sim.blocks.length; i++) {
    const b = sim.blocks[i];
    if (!b.alive) continue;
    const sc = blockIntroScale(b);
    if (sc === null) continue;
    let sheenAlpha = 0;
    if (sheenOn && !b.def.utility) {
      const dist = Math.abs((b.col * 0.18 + b.row * 0.28) - sheenWave);
      if (dist < 0.26) sheenAlpha = (1 - dist / 0.26) * 0.55;
    }
    const phased = isPhasedOff(b, sim.time);
    const phasingSoon = !reducedMotion && isPhasingSoon(b, sim.time, phased);
    if (sc < 1) {
      ctx.save();
      ctx.translate(b.cx, b.cy);
      ctx.scale(sc, sc);
      ctx.translate(-b.cx, -b.cy);
      drawBlockShape(ctx, b.def, b.x, b.y, b.w, b.h, {
        time: t, hp: b.hp, maxHp: b.maxHp, shield: b.shield, armor: b.armor, flash: b.flashT,
        lockedActive: b.locked && !sim.unlocked, phased, phasingSoon,
        burn: b.burnT > 0, poison: b.poisonT > 0 || b.acidT > 0, chill: b.chillT > 0,
        disabled: b.disabled, seed: b.uid, pixelScale: pxScale, sheenAlpha,
      });
      ctx.restore();
    } else {
      drawBlockShape(ctx, b.def, b.x, b.y, b.w, b.h, {
        time: t, hp: b.hp, maxHp: b.maxHp, shield: b.shield, armor: b.armor, flash: b.flashT,
        lockedActive: b.locked && !sim.unlocked, phased, phasingSoon,
        burn: b.burnT > 0, poison: b.poisonT > 0 || b.acidT > 0, chill: b.chillT > 0,
        disabled: b.disabled, seed: b.uid, pixelScale: pxScale, sheenAlpha,
      });
    }
  }
  if (_visibleTargets.length > 0) {
    drawTargetOverlay(ctx, _visibleTargets, t, { isV2: skin.id === 'v2', lowQuality, reducedMotion });
  }

  // Moving enemies (patrol tracks under enemies, sprites & badges above blocks)
  if (sim.enemies && sim.enemies.length > 0) {
    drawEnemyPaths(ctx, sim.enemies, t, { aiming: sim.phase === 'aim', reducedMotion, lowQuality });
    drawEnemies(ctx, sim.enemies, t, sim.time, renderCache, pxScale, { reducedMotion, lowQuality });
  }

  // First-hit reticle & tooltip chip drawn ABOVE blocks & enemies so it is never occluded
  if (pendingFirstHit) {
    const { fp, fh, retAlpha, label, tw } = pendingFirstHit;
    const isEnemyHit = Boolean(fh?.isEnemy);
    const firstHitIsTarget = !isEnemyHit && isTargetBlock(sim.targetGids, fh);
    ctx.save();
    ctx.globalAlpha = retAlpha;
    if (isEnemyHit && fh.interceptPoint && fh.enemy) {
      ctx.save();
      ctx.setLineDash([5, 4]);
      ctx.strokeStyle = fh.enemy.def?.glow || '#ff78b8';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(fh.interceptPoint.x, fh.interceptPoint.y, fh.enemy.r + 3, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
    const pr = 13 + Math.sin(t * 6) * 2.5;
    ctx.strokeStyle = isEnemyHit ? '#ff78b8' : (firstHitIsTarget ? '#ffe566' : '#ffd23f'); ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(fp.x, fp.y, pr, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = isEnemyHit ? '#ffd23f' : (firstHitIsTarget ? '#ff5478' : '#ffd23f');
    ctx.beginPath(); ctx.arc(fp.x, fp.y, pr + 7, t * 2, t * 2 + 1.9); ctx.stroke();
    ctx.font = '800 15px system-ui';
    const chipX = clamp(fp.x - tw / 2, 8, FIELD_W - tw - 8);
    const chipY = clamp(fp.y - 52, 6, FIELD_H - 40);
    rr(ctx, chipX, chipY, tw, 30, 10);
    ctx.fillStyle = 'rgba(8,4,24,0.88)'; ctx.fill();
    ctx.strokeStyle = isEnemyHit ? '#ff78b8' : (firstHitIsTarget ? '#ff5478' : '#ffd23f'); ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = '#ffffff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(label, chipX + tw / 2, chipY + 16);
    ctx.textBaseline = 'alphabetic';
    ctx.restore();
  }

  // zap lines (2-pass stroke, zero shadowBlur, deterministic jitter)
  const zapFrame = Math.floor(t * 24);
  for (let zi = 0; zi < zapLines.length; zi++) {
    const z = zapLines[zi];
    ctx.save();
    ctx.globalAlpha = clamp(z.life / 0.18, 0, 1);
    const h1 = Math.sin((z.seed || zi * 13.7) + zapFrame * 12.9898) * 43758.5453;
    const h2 = Math.sin((z.seed || zi * 13.7) + zapFrame * 78.233) * 43758.5453;
    const mx = (z.x1 + z.x2) / 2 + ((h1 - Math.floor(h1)) - 0.5) * 26;
    const my = (z.y1 + z.y2) / 2 + ((h2 - Math.floor(h2)) - 0.5) * 26;
    ctx.strokeStyle = 'rgba(255,210,63,0.45)'; ctx.lineWidth = 8;
    ctx.beginPath(); ctx.moveTo(z.x1, z.y1); ctx.lineTo(mx, my); ctx.lineTo(z.x2, z.y2); ctx.stroke();
    ctx.strokeStyle = '#fff5b8'; ctx.lineWidth = 2.8;
    ctx.beginPath(); ctx.moveTo(z.x1, z.y1); ctx.lineTo(mx, my); ctx.lineTo(z.x2, z.y2); ctx.stroke();
    ctx.restore();
  }

  // V2 fading ball ribbon trails (batched by ball typeId: at most 8 strokes!)
  if (skin.id === 'v2' && profile.ribbonsEnabled && sim.balls.length) {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.globalAlpha = 0.28;
    _aliveBallIds.clear();
    for (const bucket of _ribbonBuckets.values()) bucket.length = 0;
    const balls = sim.balls;
    for (let bi = 0; bi < balls.length; bi++) {
      const ball = balls[bi];
      _aliveBallIds.add(ball.id);
      const tr = ballTrails.get(ball.id);
      if (!tr || tr[0] < 0 || tr[1] < 2) continue;
      const tid = ball.typeId || 'standard';
      let bucket = _ribbonBuckets.get(tid);
      if (!bucket) { bucket = []; _ribbonBuckets.set(tid, bucket); }
      bucket.push(ball);
    }
    for (const [tid, bucket] of _ribbonBuckets) {
      if (!bucket.length) continue;
      const bt = BALL_MAP[tid] || BALL_MAP.standard;
      ctx.strokeStyle = bt.color;
      ctx.lineWidth = (bt.radius || BALL_R) * 0.9;
      ctx.beginPath();
      for (let bi = 0; bi < bucket.length; bi++) {
        const tr = ballTrails.get(bucket[bi].id);
        const head = tr[0];
        const ptsCount = tr[1];
        for (let i = 0; i < ptsCount; i++) {
          const slot = (head - i + 4) % 4;
          const px = tr[2 + slot * 2];
          const py = tr[3 + slot * 2];
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
      }
      ctx.stroke();
    }
    if (ballTrails.size > _aliveBallIds.size + 40) {
      for (const id of ballTrails.keys()) if (!_aliveBallIds.has(id)) ballTrails.delete(id);
    }
    ctx.restore();
  }

  // balls (pre-baked glow sprites — zero shadowBlur per frame!)
  _explosiveRings.length = 0;
  for (let bi = 0; bi < sim.balls.length; bi++) {
    const ball = sim.balls[bi];
    const bt = BALL_MAP[ball.typeId] || BALL_MAP.standard;
    const R = ball.r || BALL_R;
    const spr = renderCache.ballSprite(skin, bt, R * pxScale);
    const halfLog = spr.halfSize / pxScale;
    if (skin.id === 'classic') {
      ctx.save();
      ctx.translate(ball.x, ball.y);
      ctx.rotate(((ball.id * 137) % 360) * Math.PI / 180 + ball.life * 1.5);
      ctx.drawImage(spr.canvas, -halfLog, -halfLog, halfLog * 2, halfLog * 2);
      ctx.restore();
    } else {
      ctx.drawImage(spr.canvas, ball.x - halfLog, ball.y - halfLog, halfLog * 2, halfLog * 2);
    }
    if (ball.explodeOnHit && !ball.explosionUsed) _explosiveRings.push(ball);
  }
  if (_explosiveRings.length) {
    ctx.strokeStyle = 'rgba(255,56,96,0.68)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    for (let i = 0; i < _explosiveRings.length; i++) {
      const ball = _explosiveRings[i];
      const rrBall = (ball.r || BALL_R) + 6 + Math.sin(t * 9 + ball.id) * 2;
      ctx.moveTo(ball.x + rrBall, ball.y);
      ctx.arc(ball.x, ball.y, rrBall, 0, Math.PI * 2);
    }
    ctx.stroke();
  }

  // explosion flashes (Classic sprite or V2 expanding soft glow ring)
  const explosionImg = skin.getExplosionImg();
  if (flashes.length) {
    if (explosionImg && explosionImg.complete && explosionImg.naturalWidth) {
      for (const f of flashes) {
        const k = 1 - f.life / f.maxLife;
        ctx.save();
        ctx.globalAlpha = (1 - k) * 0.95;
        ctx.translate(f.x, f.y); ctx.rotate(f.rot);
        const S = f.size * (0.55 + 0.75 * k);
        ctx.drawImage(explosionImg, -S / 2, -S / 2, S, S);
        ctx.restore();
      }
    } else {
      for (const f of flashes) {
        const k = 1 - f.life / f.maxLife;
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = (1 - k) * 0.55;
        const spr = renderCache.dotSprite('#ff9a3d');
        const S = f.size * (0.45 + 0.75 * k);
        ctx.drawImage(spr, f.x - S / 2, f.y - S / 2, S, S);
        ctx.restore();
      }
    }
  }

  // pooled particles (pre-baked dot sprites, zero GC)
  particlePool.draw(ctx, color => renderCache.dotSprite(color));

  for (const r of rings) {
    const k = 1 - r.life / r.maxLife;
    ctx.globalAlpha = (1 - k) * 0.9;
    ctx.strokeStyle = r.color; ctx.lineWidth = 5 * (1 - k) + 1;
    ctx.beginPath(); ctx.arc(r.x, r.y, 8 + r.r * k * 0.55, 0, Math.PI * 2); ctx.stroke();
  }
  ctx.globalAlpha = 1;
  for (let fi = 0; fi < floaters.length; fi++) {
    const f = floaters[fi];
    ctx.globalAlpha = clamp(f.life / 1.15, 0, 1);
    const spr = renderCache.floaterSprite(f.text, f.color, f.size, pxScale);
    ctx.drawImage(spr.canvas, f.x - spr.w / 2, f.y - spr.h / 2, spr.w, spr.h);
  }
  ctx.globalAlpha = 1;

  drawShooter(t);
  ctx.restore();
  lastRenderDurMs = performance.now() - renderStart;
}

function drawShooter(t) {
  const skin = activeSkin();
  const pxScale = Math.max(0.5, view.scale * view.dpr);
  const recoilPx = recoil; recoil = Math.max(0, recoil - 0.6);
  const aiming = Boolean(sim && sim.phase === 'aim');
  const firing = Boolean(sim && sim.phase === 'firing');
  const a = (firing ? sim.aimAngle : aimAngle) * Math.PI / 180;
  ctx.save();
  ctx.translate(SHOOTER.x, SHOOTER.y);
  drawSingularityLauncher(ctx, {
    angleRad: a,
    recoilPx,
    launchPulse: launcherPulse,
    aimCharge: launcherAimCharge,
    dockSlide: launcherDockSlide,
    aiming,
    firing,
    t,
    spawnQueue: sim?.spawnQueue || null,
    lastBallColor: launcherLastColor,
    skin,
    renderCache,
    pxScale,
    qualityTier: governor.getProfile().tier,
  });
  ctx.restore();
}

// ---------------- HUD ----------------
const hudCache = {};
function setText(id, v) { if (hudCache[id] !== v) { hudCache[id] = v; $(id).textContent = v; } }
function setClass(key, el, cls, on) {
  if (!el) return;
  const val = Boolean(on);
  if (hudCache[key] !== val) { hudCache[key] = val; el.classList.toggle(cls, val); }
}
function setDisabled(key, el, on) {
  if (!el) return;
  const val = Boolean(on);
  if (hudCache[key] !== val) { hudCache[key] = val; el.disabled = val; }
}
function updateFieldIntel() {
  const el = $('field-intel');
  if (!el) return false;
  if (screen !== 'game' || !sim || sim.phase !== 'aim' || paused || spectating) {
    if (lastIntelKey) hideFieldIntel();
    return false;
  }
  let subject = null;
  if (hoveredEntity && hoveredEntity.ref?.alive) {
    subject = hoveredEntity;
  } else if (dragging && previewCache.info?.firstHit) {
    const fh = previewCache.info.firstHit;
    if (fh.isEnemy && fh.enemy?.alive) subject = { kind: 'enemy', ref: fh.enemy };
    else if (!fh.isEnemy && fh.alive) subject = { kind: 'block', ref: fh };
  }
  if (!subject) {
    if (lastIntelKey) hideFieldIntel();
    return false;
  }

  let key = '';
  let color = '#5ce1ff';
  let name = '';
  let desc = '';
  let isEnemy = false;
  let isTarget = false;
  const pills = [];

  if (subject.kind === 'enemy') {
    const e = subject.ref;
    const def = e.def || ENEMY_MAP[e.typeId];
    isEnemy = true;
    color = def?.glow || '#ff78b8';
    name = e.isMini ? `Mini ${def?.name || 'Enemy'}` : (def?.name || 'Enemy');
    desc = def?.desc || '';
    pills.push({ text: `HP ${Math.max(0, Math.ceil(e.hp))}`, cls: '' });
    if (e.shield > 0) pills.push({ text: `S${Math.ceil(e.shield)}`, cls: 'is-shield' });
    if (e.armor > 0) pills.push({ text: `A${e.armor}`, cls: 'is-armor' });
    key = `E:${e.uid}:${Math.ceil(e.hp)}:${Math.ceil(e.shield)}`;
  } else {
    const b = subject.ref;
    const def = b.def;
    isTarget = isTargetBlock(sim.targetGids, b);
    color = def?.color?.[0] || '#5ce1ff';
    name = def?.name || 'Block';
    desc = def?.desc || '';
    if (isTarget) pills.push({ text: 'TARGET', cls: 'is-target' });
    if (def?.utility) pills.push({ text: 'UTILITY', cls: '' });
    else pills.push({ text: `HP ${Math.max(0, Math.ceil(b.hp))}`, cls: '' });
    if (b.shield > 0) pills.push({ text: `S${Math.ceil(b.shield)}`, cls: 'is-shield' });
    if (b.armor > 0) pills.push({ text: `A${b.armor}`, cls: 'is-armor' });
    if (b.locked && !sim.unlocked) pills.push({ text: 'LOCKED', cls: 'is-armor' });
    key = `B:${b.uid}:${Math.ceil(b.hp)}:${Math.ceil(b.shield)}:${b.locked && !sim.unlocked ? 1 : 0}`;
  }

  if (key !== lastIntelKey) {
    lastIntelKey = key;
    el.classList.toggle('is-enemy', isEnemy);
    el.classList.toggle('is-target', isTarget);
    const dot = document.createElement('span');
    dot.className = 'intel-dot';
    dot.style.background = color;
    dot.style.color = color;
    const nm = document.createElement('span');
    nm.className = 'intel-name';
    nm.textContent = name;
    const stats = document.createElement('span');
    stats.className = 'intel-stats';
    for (const p of pills) {
      const sp = document.createElement('span');
      sp.className = 'intel-pill' + (p.cls ? ` ${p.cls}` : '');
      sp.textContent = p.text;
      stats.appendChild(sp);
    }
    const ds = document.createElement('span');
    ds.className = 'intel-desc';
    ds.textContent = desc;
    el.replaceChildren(dot, nm, stats, ds);
  }
  el.classList.remove('hidden');
  return true;
}

function updateHUD() {
  if (!sim) return;
  setText('hud-blocks-label', sim.targetGids ? 'TARGETS' : 'BLOCKS');
  const remBlocks = sim.targetGids ? remainingTargets(sim) : remainingDestructible(sim);
  setText('hud-blocks', String(remBlocks));
  const blocksStat = $('hud-blocks').parentElement;
  setClass('hud-blocks:target', blocksStat, 'is-target', Boolean(sim.targetGids));
  setClass('hud-blocks:low', blocksStat, 'is-low', sim.phase === 'firing' && remBlocks >= 1 && remBlocks <= 3);
  const enemiesStat = $('hud-enemies-stat');
  const hasEnemies = (sim.totalEnemies || 0) > 0;
  setClass('hud-enemies:hidden', enemiesStat, 'hidden', !hasEnemies);
  if (hasEnemies) setText('hud-enemies', String(remainingEnemies(sim)));
  const ballsLeft = sim.phase === 'aim' ? sim.pending : sim.pending + sim.balls.length;
  setText('hud-balls', String(ballsLeft));
  const hudScore = sim.phase === 'done' ? scoreForStage(sim.score, sim.result === 'win', activeGameMode()) : sim.score;
  setText('hud-score', hudScore.toLocaleString());
  const comboEl = $('combo');
  const showCombo = sim.combo > 1 && sim.phase === 'firing';
  setClass('combo:hidden', comboEl, 'hidden', !showCombo);
  if (showCombo) {
    setText('combo', `COMBO ×${sim.combo}`);
    setClass('combo:t2', comboEl, 'tier-2', sim.combo >= 5 && sim.combo < 10);
    setClass('combo:t3', comboEl, 'tier-3', sim.combo >= 10);
    if (sim.combo !== lastComboShown) {
      lastComboShown = sim.combo;
      comboPopFlip = !comboPopFlip;
      comboEl.classList.toggle('pop-a', comboPopFlip);
      comboEl.classList.toggle('pop-b', !comboPopFlip);
    }
  } else {
    lastComboShown = 0;
  }
  const intelShown = updateFieldIntel();
  setClass('aim-banner:hidden', $('aim-banner'), 'hidden', spectating || intelShown || !(screen === 'game' && sim.phase === 'aim' && !paused));
  setDisabled('btn-launch:disabled', $('btn-launch'), spectating || sim.phase !== 'aim');
  const modeLocked = !!lockedAllocationFor(currentLevel);
  const isLocked = spectating || modeLocked;
  setClass('loadout:locked', $('loadout'), 'locked', spectating || sim.phase !== 'aim');
  setClass('loadout:mode-locked', $('loadout'), 'mode-locked', modeLocked);
  setText(
    'loadout-budget',
    isLocked
      ? `${sim.burstCost}/${sim.burstBudget}pt · ${sim.pending} ball${sim.pending === 1 ? '' : 's'}`
      : `${uiSelectedTypes.length}/${MAX_LOADOUT_TYPES} · ${sim.burstCost}/${sim.burstBudget}pt · ${sim.pending} ball${sim.pending === 1 ? '' : 's'}`
  );
  setText(
    'loadout-hint',
    spectating
      ? 'Live spectator view'
      : modeLocked
        ? 'Preset locked for this Gauntlet'
        : 'Pick up to 3 · auto-mixes 1→2→3'
  );
}

// ---------------- encyclopedia ----------------
let encyclopediaSkinId = null;
const encyclopediaCards = [];
function buildEncyclopedia() {
  const famSel = $('illo-family');
  if (!famSel.options.length) {
    for (const f of ['All families', ...FAMILIES]) {
      const op = document.createElement('option'); op.value = f; op.textContent = f; famSel.appendChild(op);
    }
  }
  const grid = $('illo-grid');
  const skinId = activeSkin().id;
  if (encyclopediaSkinId !== skinId) {
    encyclopediaSkinId = skinId;
    grid.replaceChildren();
    encyclopediaCards.length = 0;
    for (const def of BLOCKS) {
      const card = document.createElement('div');
      card.className = 'block-card';
      const cvs = document.createElement('canvas');
      cvs.width = 128; cvs.height = 128;
      drawBlockShape(cvs.getContext('2d'), def, 8, 8, 112, 112, { time: 0.8, hp: def.hp, maxHp: def.hp, shield: def.fx.shield || 0, armor: def.fx.armor || 0, seed: def.id });
      card.appendChild(cvs);
      const meta = [`#${def.id} ${def.family}`];
      if (!def.utility) meta.push(`HP ${def.hp}${def.fx.shield ? ` + shield ${def.fx.shield}` : ''} · ${def.score}pts`);
      else meta.push('Indestructible utility');
      card.insertAdjacentHTML('beforeend',
        `<div class="bc-name">${def.name}</div><div class="bc-meta">${meta.join(' · ')}</div><div class="bc-desc">${def.desc}</div>`);
      grid.appendChild(card);
      encyclopediaCards.push({
        el: card,
        family: def.family,
        hay: `${def.id} ${def.name} ${def.family} ${def.desc}`.toLowerCase(),
      });
    }
  }
  const filter = () => {
    const q = ($('illo-search').value || '').trim().toLowerCase();
    const fam = famSel.value;
    let shown = 0;
    for (let i = 0; i < encyclopediaCards.length; i++) {
      const item = encyclopediaCards[i];
      const match = (fam === 'All families' || item.family === fam) && (!q || item.hay.includes(q));
      item.el.hidden = !match;
      if (match) shown++;
    }
    const countEl = $('illo-count');
    if (countEl) countEl.textContent = `${shown}/${BLOCKS.length} blocks`;
    const emptyEl = $('illo-empty');
    if (emptyEl) emptyEl.classList.toggle('hidden', shown > 0);
  };
  $('illo-search').oninput = filter;
  famSel.onchange = filter;
  filter();
}

// ---------------- main loop ----------------
let lastMs = 0;
function frame(nowMs) {
  requestAnimationFrame(frame);
  if (!lastMs) lastMs = nowMs;
  const rawDtMs = nowMs - lastMs;
  let dt = Math.min(rawDtMs / 1000, 0.1);
  lastMs = nowMs;

  // Idle render gating: skip rendering when game canvas is hidden behind menu/panels.
  if (screen !== 'game') {
    if (mode === 'race' && raceRoom?.status === 'RACING') updateRaceClock();
    return;
  }

  // Quality governor tracks frame time during active play.
  if (!paused && sim && sim.phase === 'firing') {
    const prevCap = governor.getProfile().dprCap;
    governor.recordFrame(rawDtMs);
    if (governor.getProfile().dprCap !== prevCap) resize();
  }

  const pScale = effectiveParticleScale();
  if (sim && !paused && sim.phase !== 'done') {
    if (sim.phase === 'firing') {
      const h = 1 / 60;
      const activeSpeed = spectating ? (spectateTargetSpeed || 1) : SPEEDS[settings.speedIdx];
      const maxSteps = activeSpeed >= 4 ? 8 : activeSpeed >= 2 ? 5 : 3;
      simAccum = Math.min(simAccum + dt * activeSpeed, h * (maxSteps + 2));
      const simStart = performance.now();
      let ranSteps = 0;
      while (simAccum >= h && sim.phase !== 'done' && ranSteps < maxSteps) {
        stepSimulation(sim, h);
        simAccum -= h;
        ranSteps++;
      }
      lastSimDurMs = performance.now() - simStart;
      // Ball trails: V2 uses ring-buffer ribbons; Classic uses scaled pooled particles.
      if (settings.graphicsSet === 'v2' && governor.getProfile().ribbonsEnabled) {
        for (const b of sim.balls) {
          let tr = ballTrails.get(b.id);
          if (!tr) { tr = new Float32Array(10); tr[0] = -1; ballTrails.set(b.id, tr); }
          const head = (tr[0] + 1) % 4;
          tr[0] = head;
          tr[1] = Math.min(4, tr[1] + 1);
          tr[2 + head * 2] = b.x;
          tr[3 + head * 2] = b.y;
        }
      } else {
        const chance = trailEmitChance(sim.balls.length, pScale);
        if (chance > 0) {
          for (const b of sim.balls) {
            if (Math.random() < chance) {
              particlePool.spawn(
                b.x, b.y, -b.vx * 0.05, -b.vy * 0.05,
                0.26, 3.0, (BALL_MAP[b.typeId] || BALL_MAP.standard).color,
              );
            }
          }
        }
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
  if (sim && sim.phase === 'done') {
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

  // fx updates (pooled zero-GC particles + in-place compaction)
  const fdt = dt;
  launcherPulse = Math.max(0, launcherPulse - fdt / 0.16);
  launcherDockSlide = Math.max(0, launcherDockSlide - fdt / 0.085);
  launcherAimCharge = Math.max(0, launcherAimCharge - fdt * 2.8);
  particlePool.update(fdt);
  compactLifeInPlace(rings, fdt);
  compactLifeInPlace(floaters, fdt, (f, d) => { f.y -= 42 * d; });
  compactLifeInPlace(flashes, fdt);
  compactLifeInPlace(zapLines, fdt);

  // burn ambience
  if (sim && pScale > 0) for (let i = 0; i < sim.blocks.length; i++) {
    const b = sim.blocks[i];
    if (b.alive && b.burnT > 0 && Math.random() < 0.12 * pScale) {
      particlePool.spawn(
        b.cx + (Math.random() - 0.5) * b.w, b.y + 6,
        (Math.random() - 0.5) * 40, -120 - Math.random() * 80,
        0.45, 3.4, Math.random() < 0.5 ? '#ff9a3d' : '#ffd23f',
      );
    }
  }
  // target beacon ambient sparkles (zero-allocation direct scan)
  if (sim && pScale > 0 && !isReducedMotion() && sim.targetGids?.length > 0) {
    let aliveCount = 0;
    for (let i = 0; i < sim.blocks.length; i++) {
      const b = sim.blocks[i];
      if (b.alive && isTargetBlock(sim.targetGids, b)) aliveCount++;
    }
    if (aliveCount > 0) {
      const spawnChance = Math.min(0.055, 0.14 / aliveCount) * pScale;
      for (let i = 0; i < sim.blocks.length; i++) {
        const b = sim.blocks[i];
        if (!b.alive || !isTargetBlock(sim.targetGids, b)) continue;
        if (Math.random() < spawnChance) {
          const edge = Math.floor(Math.random() * 4);
          const px = edge === 0 ? b.x + Math.random() * b.w
            : edge === 1 ? b.x + b.w + 3
              : edge === 2 ? b.x + Math.random() * b.w
                : b.x - 3;
          const py = edge === 0 ? b.y - 3
            : edge === 1 ? b.y + Math.random() * b.h
              : edge === 2 ? b.y + b.h + 3
                : b.y + Math.random() * b.h;
          particlePool.spawn(
            px, py,
            (Math.random() - 0.5) * 26, -24 - Math.random() * 34,
            0.55 + Math.random() * 0.25, 2.8, Math.random() < 0.65 ? '#ffe87c' : '#ff6b93',
          );
        }
      }
    }
  }

  // When paused, render once on transition and skip redundant frames until resumed/changed.
  if (paused) {
    if (!pauseFrameRendered) { render(nowMs); pauseFrameRendered = true; }
  } else {
    render(nowMs);
    pauseFrameRendered = false;
  }

  updateHUD();
  if (mode === 'race' && raceRoom?.status === 'RACING') updateRaceClock();

  // FPS / frame-time overlay (throttled to ~4Hz)
  if (rawDtMs > 0) fpsEmaMs = fpsEmaMs * 0.9 + Math.min(rawDtMs, 100) * 0.1;
  if ((settings.showFps || fpsOverride) && nowMs - fpsHudLastMs > 250) {
    fpsHudLastMs = nowMs;
    const fps = Math.round(1000 / Math.max(1, fpsEmaMs));
    const prof = governor.getProfile();
    const gLabel = settings.graphicsSet === 'v2' ? 'V2' : 'Classic';
    const qLabel = settings.quality === 'auto' ? `Auto(T${prof.tier})` : settings.quality;
    $('fps-hud').textContent = `${fps} FPS · sim ${lastSimDurMs.toFixed(1)} · ren ${lastRenderDurMs.toFixed(1)}ms · ${gLabel} · ${qLabel} · ${sim ? sim.balls.length : 0}b · ${particlePool.count}p`;
  }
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
  syncBackgroundInert();
  syncFpsHudVisibility();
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
  const clears = soloSession?.clears || 0;
  $('forge-objective').textContent = forgeIsMultiplayer
    ? `Build a board (${FORGE_COLS}×${FORGE_ROWS}, max ${FORGE_HP_BUDGET} HP). Press TEST BOARD and beat your own board with one burst to prove it is beatable, then SUBMIT. Rival boards are swapped at race start.`
    : `Round ${forgeObjectiveIdx + 1} — ${clears} board${clears === 1 ? '' : 's'} submitted · Best score ${forgeBestScore.toLocaleString()} · Objective: ${obj.name} — ${obj.desc}`;
  $('forge-budget').textContent = v.rows
    ? `HP ${v.hpTotal}/${FORGE_HP_BUDGET} · ${v.blockCount} block${v.blockCount === 1 ? '' : 's'} · Breaker burst ${v.burst} pts${forgeProven ? ' · ✓ PROVEN beatable' : ''}`
    : 'Invalid board shape.';

  const statusEl = $('forge-status');
  if (forgeWaiting) statusEl.textContent = 'Submitted — waiting for the other builders…';
  else if (forgeFlash) statusEl.textContent = forgeFlash;
  else if (!v.ok) statusEl.textContent = v.errors.join(' ');
  else if (forgeProven) statusEl.textContent = '✓ Proven beatable — ready to submit!';
  else statusEl.textContent = 'Board valid. Press TEST BOARD and beat it with one burst to prove it.';

  // palette selection state & effect description
  document.querySelectorAll('.forge-pal-btn').forEach(b => {
    b.classList.toggle('selected', String(b.dataset.forgeBlock) === String(forgeSelected));
    b.disabled = forgeWaiting;
  });
  const palDescEl = $('forge-pal-desc');
  if (palDescEl) {
    if (String(forgeSelected) === '.') {
      palDescEl.innerHTML = '<strong>Eraser</strong> · Click or drag across cells to clear them (right-click also erases anytime).';
    } else {
      const selDef = BLOCK_MAP[Number(forgeSelected)];
      if (selDef) {
        const meta = selDef.utility
          ? 'Utility'
          : `HP ${selDef.hp}${selDef.fx.shield ? ` + S${selDef.fx.shield}` : ''}${selDef.fx.armor ? ` · Armor ${selDef.fx.armor}` : ''}`;
        palDescEl.replaceChildren();
        const strong = document.createElement('strong');
        strong.textContent = `${selDef.name} (${meta})`;
        palDescEl.append(strong, ` · ${selDef.desc} Right-click any cell to erase.`);
      }
    }
  }

  // budget bar
  const fill = $('forge-budget-fill');
  if (fill && v.rows) {
    const pct = Math.min(100, Math.round((v.hpTotal / FORGE_HP_BUDGET) * 100));
    fill.style.width = `${pct}%`;
    fill.classList.toggle('is-over', v.hpTotal > FORGE_HP_BUDGET);
  }

  // grid (built once, updated in-place only when a cell's gid changes)
  const grid = $('forge-grid');
  if (grid.children.length !== FORGE_ROWS * FORGE_COLS) {
    grid.replaceChildren();
    for (let r = 0; r < FORGE_ROWS; r++) {
      for (let c = 0; c < FORGE_COLS; c++) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'forge-cell';
        btn.dataset.r = String(r);
        btn.dataset.c = String(c);
        btn.dataset.gid = '';
        grid.appendChild(btn);
      }
    }
  }
  const skinKey = `${activeSkin().id}`;
  for (let r = 0; r < FORGE_ROWS; r++) {
    for (let c = 0; c < FORGE_COLS; c++) {
      const btn = grid.children[r * FORGE_COLS + c];
      const tok = String(forgeRows[r][c]);
      const cellKey = `${tok}:${skinKey}`;
      btn.disabled = forgeWaiting;
      if (btn.dataset.gid === cellKey) continue;
      btn.dataset.gid = cellKey;
      const def = tok !== '.' ? BLOCK_MAP[Number(tok)] : null;
      btn.classList.toggle('filled', Boolean(def));
      btn.setAttribute('aria-label', def ? `${def.name} at column ${c + 1}, row ${r + 1}` : `Empty cell column ${c + 1}, row ${r + 1}`);
      btn.replaceChildren();
      if (def) {
        const cvs = document.createElement('canvas');
        cvs.width = 56; cvs.height = 56;
        drawBlockShape(cvs.getContext('2d'), def, 3, 3, 50, 50, { time: 0.8, hp: def.hp, maxHp: def.hp, shield: def.fx.shield || 0, armor: def.fx.armor || 0, seed: def.id });
        btn.appendChild(cvs);
      } else {
        btn.textContent = '·';
      }
    }
  }

  $('btn-forge-clear').disabled = forgeWaiting;
  $('btn-forge-test').disabled = forgeWaiting || !v.ok;
  $('btn-forge-submit').disabled = forgeWaiting || !v.ok || !forgeProven;
  $('btn-forge-submit').textContent = forgeIsMultiplayer ? 'SUBMIT BOARD\u00A0▸' : 'SUBMIT & NEXT ROUND\u00A0▸';
}

function placeForgeCell(r, c, forceVal = null) {
  if (forgeWaiting) return;
  const cur = forgeRows[r][c];
  const next = forceVal != null ? forceVal : String(forgeSelected);
  const val = forceVal != null ? forceVal : ((next !== '.' && cur === next) ? '.' : next);
  if (cur === val) return;
  forgeRows[r][c] = val;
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

function refreshCreateConfigPreview() {
  const summaryEl = $('race-last-setup-summary');
  const resetBtn = $('btn-race-reset-defaults');
  if (summaryEl) summaryEl.textContent = formatGameConfigSummary(settings.lastGameConfig);
  if (resetBtn) resetBtn.hidden = isDefaultGameConfig(settings.lastGameConfig);
}

function syncMultiplayerChrome() {
  const dlg = $('dialog-race-lobby');
  const state = raceConnState;
  if (dlg) dlg.dataset.roomState = state;

  const eyebrow = $('race-lobby-eyebrow');
  const heading = $('race-lobby-heading');
  const badge = $('race-room-badge');
  const badgeText = $('race-room-badge-text');
  const closeBtn = $('btn-race-close');
  const statusDot = $('race-status-dot');
  const connLabel = $('race-conn-label');
  const pingPill = $('race-ping-pill');
  const roleBadge = $('race-role-badge');

  const inRoom = Boolean(raceRoom);
  const code = raceRoom?.roomCode || raceClient.roomCode || '----';
  const meId = raceClient.playerId;
  const isHost = Boolean(inRoom && meId && raceRoom.hostId === meId);

  if (badge) {
    badge.dataset.status = state;
    const badgeDot = badge.querySelector('.status-dot');
    if (badgeDot) {
      badgeDot.className = 'status-dot'
        + (state === 'in-room' ? ' is-live' : (state === 'connecting' || state === 'reconnecting') ? ' is-warn' : '');
    }
  }

  if (state === 'in-room' && inRoom) {
    if (eyebrow) eyebrow.textContent = 'IN MULTIPLAYER ROOM · LIVE';
    if (heading) heading.textContent = `Room ${code}`;
    if (badgeText) badgeText.textContent = `In room ${code}`;
    if (closeBtn) {
      closeBtn.setAttribute('aria-label', 'Hide lobby and stay in room');
      closeBtn.title = 'Hide lobby (you stay in the room)';
    }
    if (statusDot) statusDot.className = 'status-dot is-live';
    if (connLabel) connLabel.textContent = `Connected to Room ${code}`;
    if (roleBadge) {
      roleBadge.textContent = isHost ? 'HOST' : 'GUEST';
      roleBadge.className = 'race-badge ' + (isHost ? 'is-host' : 'is-ready');
    }
  } else if (state === 'reconnecting') {
    if (eyebrow) eyebrow.textContent = 'MULTIPLAYER · RECONNECTING';
    if (heading) heading.textContent = `Room ${code}`;
    if (badgeText) badgeText.textContent = 'Reconnecting…';
    if (statusDot) statusDot.className = 'status-dot is-warn';
    if (connLabel) connLabel.textContent = `Reconnecting to Room ${code}…`;
  } else if (state === 'connecting') {
    if (eyebrow) eyebrow.textContent = 'ONLINE MULTIPLAYER · 1–4 PLAYERS';
    if (heading) heading.textContent = 'Multiplayer';
    if (badgeText) badgeText.textContent = 'Connecting…';
    if (closeBtn) {
      closeBtn.setAttribute('aria-label', 'Close multiplayer');
      closeBtn.title = 'Close multiplayer';
    }
  } else {
    if (eyebrow) eyebrow.textContent = 'ONLINE MULTIPLAYER · 1–4 PLAYERS';
    if (heading) heading.textContent = 'Multiplayer';
    if (badgeText) badgeText.textContent = 'Not in a room';
    if (closeBtn) {
      closeBtn.setAttribute('aria-label', 'Close multiplayer');
      closeBtn.title = 'Close multiplayer';
    }
    if (pingPill) pingPill.hidden = true;
  }

  if (pingPill) {
    if (inRoom && raceClient.rttMs > 0) {
      pingPill.textContent = `${raceClient.rttMs} ms`;
      pingPill.hidden = false;
    } else {
      pingPill.hidden = true;
    }
  }

  // Main menu persistent room banner & CTA badge
  const banner = $('menu-room-banner');
  const mpBadge = $('btn-mp-badge');
  if (banner) {
    if (inRoom) {
      banner.hidden = false;
      const statusLabel = state === 'reconnecting' ? 'Reconnecting…' : 'Connected';
      const gmLabel = GAME_MODE_LABELS[raceRoom.config?.gameMode || 'race'] || 'Race';
      const roleLabel = isHost ? 'Host' : 'Guest';
      $('menu-room-title').textContent = `In Room ${raceRoom.roomCode} · ${gmLabel}`;
      $('menu-room-meta').textContent = `${statusLabel} · ${roleLabel} · ${raceRoom.players.length}/${raceRoom.maxPlayers} players`;
    } else {
      banner.hidden = true;
    }
  }
  if (mpBadge) {
    if (inRoom) {
      mpBadge.textContent = `● ROOM ${raceRoom.roomCode}`;
      mpBadge.classList.add('is-live');
    } else {
      mpBadge.textContent = '1–4P · 7 MODES';
      mpBadge.classList.remove('is-live');
    }
  }
}

function openRaceLobby({ prefillCode = '', keepRoom = false } = {}) {
  AudioSys.ensure();
  setRaceError(null);
  $('race-name').value = settings.playerName || '';
  $('race-server-url').value = raceClient.getServerUrl();
  if (prefillCode) $('race-join-code').value = prefillCode.toUpperCase().slice(0, 4);
  refreshCreateConfigPreview();

  const inviteNotice = $('race-invite-notice');
  if (inviteNotice) {
    const cleanInvite = normalizeRoomCode(prefillCode);
    if (cleanInvite && !raceRoom) {
      inviteNotice.textContent = `Invite link for room ${cleanInvite} — click Join Room to enter.`;
      inviteNotice.hidden = false;
    } else {
      inviteNotice.hidden = true;
    }
  }

  if (raceRoom && (keepRoom || raceRoom.status === 'LOBBY')) {
    renderRaceLobby(raceRoom);
    return;
  }
  if (!keepRoom && !raceRoom) {
    $('race-landing').hidden = false;
    $('race-room-view').hidden = true;
    raceConnState = 'idle';
  }
  syncMultiplayerChrome();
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
  raceConnState = 'idle';
  pendingCreateConfig = null;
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
  syncMultiplayerChrome();
  gotoMenu();
}

function renderRaceLobby(room) {
  const meId = raceClient.playerId;
  const isHost = Boolean(meId && room.hostId === meId);
  const me = room.players.find(p => p.id === meId);
  if (raceConnState !== 'reconnecting') raceConnState = 'in-room';

  $('race-landing').hidden = true;
  $('race-room-view').hidden = false;
  const inviteNotice = $('race-invite-notice');
  if (inviteNotice) inviteNotice.hidden = true;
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
  const lvlStr = String(room.config.levelCount);
  if (![...lvlSel.options].some(o => o.value === lvlStr)) {
    const opt = document.createElement('option');
    opt.value = lvlStr;
    opt.textContent = `${lvlStr} level${room.config.levelCount === 1 ? '' : 's'}`;
    lvlSel.appendChild(opt);
  }
  lvlSel.value = lvlStr;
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
  const isInvasion = gm === 'invasion';
  $('race-level-count-wrap').hidden = !isStageMode;
  $('race-course-mode-wrap').hidden = !isStageMode || isInvasion;
  $('race-start-level-wrap').hidden = !isStageMode || isInvasion || !isCampaign || gm === 'target-hunt';
  $('race-seed-wrap').hidden = !isStageMode || isInvasion || isCampaign;
  $('race-budget-wrap').hidden = gm !== 'gauntlet';
  $('race-loadout-wrap').hidden = gm !== 'gauntlet';
  $('race-lock-wrap').hidden = gm !== 'gauntlet';

  const countPill = $('race-player-count');
  if (countPill) countPill.textContent = `${room.players.length}/${room.maxPlayers}`;
  const settingsRole = $('race-settings-role');
  if (settingsRole) settingsRole.textContent = isHost ? 'Saved for next game' : 'Host controls';

  const list = $('race-player-list');
  list.replaceChildren();
  for (const p of room.players) {
    const li = document.createElement('li');
    li.className = 'race-player-row' + (p.id === meId ? ' is-me' : '');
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

  const inviteHint = $('race-invite-hint');
  if (inviteHint) {
    if (room.players.length === 1) {
      inviteHint.textContent = `You can start solo now, or share code ${room.roomCode} for up to ${room.maxPlayers} players.`;
      inviteHint.hidden = false;
    } else {
      inviteHint.hidden = true;
    }
  }

  const readySummary = $('race-ready-summary');
  const modeLabel = { campaign: 'Campaign sequential', escalating: 'Escalating mix', random: 'Random shuffle' }[room.config.courseMode] || 'Campaign';
  const gmLabel = GAME_MODE_LABELS[gm] || 'Race';
  const n = room.config.levelCount;
  const summaryByMode = {
    race: `First to clear ${n} level${n === 1 ? '' : 's'} wins · ${modeLabel} · Same levels for all (${room.players.length}/${room.maxPlayers}).`,
    invasion: `First to clear ${Math.min(n, INVASION_LEVELS.length)} Invasion sectors wins · 5 moving alien enemy types across 5 difficulty tiers.`,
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
    const readyGuests = guests.filter(p => p.ready).length;
    const allReady = guests.every(p => p.ready);
    const onlineCount = room.players.filter(p => p.connected).length;
    if (readySummary) {
      readySummary.textContent = guests.length ? `${readyGuests}/${guests.length} guests ready` : 'Solo ready';
    }
    startBtn.disabled = !allReady;
    const startVerb = gm === 'forge-duel' ? 'START FORGING' : `START ${gmLabel.toUpperCase()}`;
    startBtn.textContent = allReady ? `${startVerb} (${onlineCount}P)` : 'WAITING FOR READY…';
  } else {
    startBtn.hidden = true;
    readyBtn.hidden = false;
    readyBtn.textContent = me?.ready ? 'UNREADY' : 'READY';
    if (readySummary) {
      readySummary.textContent = me?.ready ? 'Waiting for host to start' : 'Click Ready when set';
    }
  }

  syncMultiplayerChrome();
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
    invasion: `First to purge all ${total} Invasion sectors · Winning time ${winTime}`,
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
    raceConnState = 'in-room';
    if (pendingCreateConfig) {
      const cfg = pendingCreateConfig;
      pendingCreateConfig = null;
      if (!isDefaultGameConfig(cfg)) {
        raceClient.updateLobby(cfg);
      }
    }
    syncMultiplayerChrome();
  },
  onReconnecting: () => {
    raceConnState = 'reconnecting';
    syncMultiplayerChrome();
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
        mpModeState = { score: me?.score ?? 0, lives: me?.lives ?? GAUNTLET_LIVES };
        raceStageIndex = targetStage;
        raceStageAttempts = me?.attemptsOnStage ?? 0;
        const lvl = stageLevelForMultiplayer(targetStage);
        if (lvl) startLevel(lvl, 'race');
        AudioSys.launchSnd();
        const startMsgs = {
          race: `Race started! First to clear ${totalStages} levels.`,
          invasion: `Invasion started! First to purge ${totalStages} sectors.`,
          'score-rush': `Score Rush! ${totalStages} boards, one burst each.`,
          gauntlet: `Gauntlet! ${GAUNTLET_LIVES} lives — a failed burst costs a heart.`,
          'target-hunt': `Target Hunt! Kill the marked target on ${totalStages} boards.`,
          'endless-duel': 'Endless Duel! Same board at every depth — one fail eliminates you.',
          'forge-duel': 'Forge Duel! Break the rival board in front of you.',
        };
        announceRace(startMsgs[gm] || startMsgs.race);
      } else {
        if (me && mpModeState) {
          if (me.eliminated) mpModeState.lives = 0;
          else if (Number.isFinite(me.lives)) mpModeState.lives = Math.min(mpModeState.lives, me.lives);
          if (Number.isFinite(me.score)) mpModeState.score = Math.max(mpModeState.score, me.score);
        }
        updateRaceBar();
        refreshModeHud();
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
    const wasInGame = mode === 'race' || mode === 'forge-duel';
    pendingCreateConfig = null;
    raceRoom = null;
    raceActiveStartedAt = null;
    raceConnState = 'idle';
    setRoomUrlParam(null);
    $('race-landing').hidden = false;
    $('race-room-view').hidden = true;
    syncMultiplayerChrome();
    setRaceError(reason || 'Connection lost.');
    if (wasInGame) {
      provingForge = false;
      mode = 'campaign';
      gotoMenu();
      openRaceLobby({ keepRoom: false });
      setRaceError(reason || 'Connection lost.');
    }
  },
  onPingUpdate: () => {
    if (mode === 'race') updateRaceClock();
    syncMultiplayerChrome();
  },
});

// Wire lobby UI controls
function savePlayerName() {
  settings.playerName = sanitizePlayerName($('race-name').value, '');
  saveSettings();
  if ($('lb-name')) $('lb-name').value = settings.playerName;
}
function hostUpdateLobby(patch) {
  if (raceRoom && raceClient.playerId && raceRoom.hostId === raceClient.playerId) {
    settings.lastGameConfig = sanitizeGameConfig({ ...settings.lastGameConfig, ...patch });
    saveSettings();
    refreshCreateConfigPreview();
  }
  raceClient.updateLobby(patch);
}
function applyServerInput() {
  const val = $('race-server-url').value.trim();
  raceClient.setServerUrl(val || DEFAULT_RACE_SERVER_URL);
}
$('race-name').addEventListener('change', savePlayerName);
$('race-name').addEventListener('blur', savePlayerName);
$('race-join-code').addEventListener('keydown', e => {
  if (e.key === 'Enter') { e.preventDefault(); $('btn-race-join').click(); }
});
$('btn-race-reset-defaults').addEventListener('click', () => {
  settings.lastGameConfig = { ...DEFAULT_GAME_CONFIG };
  saveSettings();
  refreshCreateConfigPreview();
});
$('btn-multiplayer').addEventListener('click', () => openRaceLobby());
$('btn-menu-room-open').addEventListener('click', () => openRaceLobby({ keepRoom: true }));
$('btn-menu-room-leave').addEventListener('click', leaveRaceToMenu);
$('btn-race-close').addEventListener('click', closeRaceLobby);
$('btn-race-back').addEventListener('click', closeRaceLobby);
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
  pendingCreateConfig = sanitizeGameConfig(settings.lastGameConfig);
  raceConnState = 'connecting';
  syncMultiplayerChrome();
  try {
    await raceClient.createRoom(settings.playerName || 'Player');
  } catch (err) {
    pendingCreateConfig = null;
    raceConnState = raceRoom ? 'in-room' : 'idle';
    syncMultiplayerChrome();
    setRaceError(err?.message || 'Could not create room.');
  } finally {
    btn.disabled = false; btn.textContent = '+ CREATE ROOM';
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
  pendingCreateConfig = null;
  raceConnState = 'connecting';
  syncMultiplayerChrome();
  try {
    await raceClient.joinRoom(code, settings.playerName || 'Player');
  } catch (err) {
    raceConnState = raceRoom ? 'in-room' : 'idle';
    syncMultiplayerChrome();
    setRaceError(err?.message || 'Could not join room.');
  } finally {
    btn.disabled = false; btn.textContent = 'JOIN ROOM';
  }
});
$('race-game-mode').addEventListener('change', e => hostUpdateLobby({ gameMode: e.target.value }));
$('race-budget-pct').addEventListener('change', e => hostUpdateLobby({ budgetPct: +e.target.value }));
$('race-loadout-preset').addEventListener('change', e => hostUpdateLobby({ loadoutPreset: e.target.value }));
$('race-lock-loadout').addEventListener('change', e => hostUpdateLobby({ lockLoadout: e.target.checked }));
$('race-level-count').addEventListener('change', e => hostUpdateLobby({ levelCount: +e.target.value }));
$('race-course-mode').addEventListener('change', e => hostUpdateLobby({ courseMode: e.target.value }));
$('race-start-level').addEventListener('change', e => {
  const clamped = Math.max(1, Math.min(LEVELS.length, Math.floor(Number(e.target.value)) || 1));
  e.target.value = String(clamped);
  hostUpdateLobby({ startLevel: clamped });
});
$('race-seed').addEventListener('change', e => hostUpdateLobby({ seedRaw: e.target.value }));
$('forge-palette').addEventListener('click', e => {
  const b = e.target.closest('[data-forge-block]');
  if (!b) return;
  AudioSys.ensure();
  forgeSelected = b.dataset.forgeBlock;
  forgeFlash = '';
  refreshForgeUI();
});
let forgeDragVal = null;
const forgeGridEl = $('forge-grid');
forgeGridEl.addEventListener('pointerdown', e => {
  const cell = e.target.closest('.forge-cell');
  if (!cell || forgeWaiting) return;
  e.preventDefault();
  AudioSys.ensure();
  const r = +cell.dataset.r, c = +cell.dataset.c;
  if (e.button === 2) {
    forgeDragVal = '.';
    placeForgeCell(r, c, '.');
    return;
  }
  const sel = String(forgeSelected);
  forgeDragVal = (sel !== '.' && forgeRows[r][c] === sel) ? '.' : sel;
  placeForgeCell(r, c, forgeDragVal);
});
forgeGridEl.addEventListener('contextmenu', e => e.preventDefault());
forgeGridEl.addEventListener('pointermove', e => {
  if (forgeDragVal === null || forgeWaiting) return;
  const hit = document.elementFromPoint(e.clientX, e.clientY);
  const cell = hit?.closest?.('.forge-cell');
  if (!cell || !forgeGridEl.contains(cell)) return;
  placeForgeCell(+cell.dataset.r, +cell.dataset.c, forgeDragVal);
});
window.addEventListener('pointerup', () => { forgeDragVal = null; });
window.addEventListener('pointercancel', () => { forgeDragVal = null; });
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
let lbFetchController = null;
let resultShowSeq = 0;
let campaignAutoSynced = false;

function getCampaignTotals() {
  const score = Object.values(progress.scores || {}).reduce((acc, v) => acc + (Number(v) || 0), 0);
  const clears = Object.keys(progress.stars || {}).length;
  const stars = Object.values(progress.stars || {}).reduce((acc, v) => acc + (Number(v) || 0), 0);
  return { score, clears, stars };
}

function resetResultLeaderboardUI() {
  resultShowSeq++;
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
  const seq = resultShowSeq;
  const statusEl = $('result-lb-status');
  const btnEl = $('btn-result-lb');
  if (showOnResult) {
    if (statusEl) {
      statusEl.textContent = 'Saving to global leaderboard…';
      statusEl.classList.remove('hidden');
    }
    if (btnEl) btnEl.classList.remove('hidden');
  }
  try {
    const res = await submitLeaderboardScore({
      board,
      name: settings.playerName || 'Player',
      ...payload,
    });
    if (seq !== resultShowSeq) return res;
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
    if (seq !== resultShowSeq) return null;
    if (showOnResult && statusEl) {
      statusEl.textContent = 'Offline — score queued to sync later';
      statusEl.classList.remove('hidden');
    }
    return null;
  }
}

function syncLbTabs(tabId) {
  document.querySelectorAll('#lb-tabs .lb-tab').forEach(btn => {
    const active = btn.dataset.board === tabId;
    btn.setAttribute('aria-selected', active ? 'true' : 'false');
    if (active) btn.scrollIntoView({ block: 'nearest', inline: 'nearest' });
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

  lbFetchController?.abort();
  const controller = new AbortController();
  lbFetchController = controller;
  const seq = ++lbLoadSeq;
  try {
    let data = await fetchLeaderboard(activeLbBoard, { limit: 50, signal: controller.signal });
    if (seq !== lbLoadSeq || controller.signal.aborted) return;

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
          data = await fetchLeaderboard(activeLbBoard, { limit: 50, signal: controller.signal });
          if (seq !== lbLoadSeq || controller.signal.aborted) return;
        } catch {
          // Non-fatal; render the fetched leaderboard as-is.
        }
      }
    }

    renderLeaderboardRows(data);
  } catch (err) {
    if (err?.name === 'AbortError' || seq !== lbLoadSeq) return;
    statusEl.classList.add('error');
    statusEl.textContent = err?.message || 'Could not load global highscores.';
  } finally {
    if (lbFetchController === controller) lbFetchController = null;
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
  lbFetchController?.abort();
  lbFetchController = null;
  const dialog = $('dialog-leaderboard');
  if (dialog?.open) dialog.close();
}

$('dialog-leaderboard')?.addEventListener('close', () => {
  lbFetchController?.abort();
  lbFetchController = null;
});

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
$('lb-tabs').addEventListener('keydown', e => {
  const tabs = [...document.querySelectorAll('#lb-tabs .lb-tab')];
  const idx = tabs.indexOf(document.activeElement);
  if (idx < 0) return;
  let next = -1;
  if (e.key === 'ArrowRight') next = (idx + 1) % tabs.length;
  else if (e.key === 'ArrowLeft') next = (idx - 1 + tabs.length) % tabs.length;
  else if (e.key === 'Home') next = 0;
  else if (e.key === 'End') next = tabs.length - 1;
  if (next >= 0) {
    e.preventDefault();
    tabs[next].focus();
    loadLeaderboardTab(tabs[next].dataset.board);
  }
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
// Light-dismiss fallback for browsers without native <dialog closedby="any"> (Modern Web Guidance)
if (typeof HTMLDialogElement !== 'undefined' && !('closedBy' in HTMLDialogElement.prototype)) {
  const outsideDialog = (e, dialog) => {
    const r = dialog.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };
  for (const dialog of document.querySelectorAll('dialog[closedby="any"]')) {
    let pressedOutside = false;
    dialog.addEventListener('pointerdown', (e) => { pressedOutside = outsideDialog(e, dialog); });
    dialog.addEventListener('pointerup', (e) => { if (pressedOutside && outsideDialog(e, dialog)) dialog.close(); });
  }
}

// Accessible switch-role fallback when native <input type="checkbox" switch> is unsupported (Modern Web Guidance)
if (typeof HTMLInputElement !== 'undefined' && !('switch' in HTMLInputElement.prototype)) {
  for (const el of document.querySelectorAll('input[type="checkbox"][switch]')) {
    el.setAttribute('role', 'switch');
  }
}

// ---------------- boot ----------------
resize();
buildLoadoutUI();
wireRaceFinishDialog($('dialog-race-finish'));
syncSoloModeSettingsUI();
refreshCreateConfigPreview();
syncMultiplayerChrome();
resetSim(LEVELS[Math.min(progress.unlocked - 1, LEVELS.length - 1)] || LEVELS[0]);
currentLevel = sim.level;
refreshMenuProgress();
syncMenuVideo();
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
  previewRaceLobby({ isHost = true, players = 2 } = {}) {
    const meId = 'preview-me';
    const hostId = isHost ? meId : 'preview-host';
    raceClient.playerId = meId;
    const roster = [
      { id: meId, name: settings.playerName || 'You', color: '#5ce1ff', ready: true, connected: true, isHost },
      { id: isHost ? 'preview-rival' : 'preview-host', name: isHost ? 'Nova' : 'Captain', color: '#ffd23f', ready: !isHost, connected: true, isHost: !isHost },
      { id: 'preview-p3', name: 'Rex', color: '#ff6b9d', ready: true, connected: true, isHost: false },
      { id: 'preview-p4', name: 'Mira', color: '#63f5b2', ready: false, connected: true, isHost: false },
    ].slice(0, Math.max(1, Math.min(4, players)));
    raceRoom = {
      roomCode: 'DEMO',
      status: 'LOBBY',
      hostId,
      maxPlayers: 4,
      config: sanitizeGameConfig(settings.lastGameConfig),
      race: null,
      players: roster,
    };
    raceConnState = 'in-room';
    renderRaceLobby(raceRoom);
    return { roomCode: raceRoom.roomCode, isHost, players: roster.length };
  },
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
  INVASION_LEVELS, ENEMY_TYPES, openInvasionHub, startInvasionLevel,
  startSoloMode, openForgeEditor,
  get mode() { return mode; },
  get soloSession() { return soloSession; },
  get forgeRows() { return forgeRows; },
  get provingForge() { return provingForge; },
  setLoadout(types) { applySelectedTypes(types); return sim ? { selected: [...uiSelectedTypes], queue: [...sim.spawnQueue], pending: sim.pending, cost: sim.burstCost, budget: sim.burstBudget, counts: sim.loadout.counts } : null; },
  getLoadout() { return { selected: [...uiSelectedTypes], queue: sim ? [...sim.spawnQueue] : null, counts: sim ? sim.loadout.counts : null }; },
  renderNow() { render(performance.now()); return true; },
  spritesReady() { classicSkin.ensureAssets(onClassicAssetLoaded); return classicSkin.spritesReadyCount(); },
  setGraphics(set) {
    if (set !== 'classic' && set !== 'v2') return settings.graphicsSet;
    settings.graphicsSet = set;
    settings.graphicsSetVersion = GRAPHICS_DEFAULT_VERSION;
    applyGraphicsChange();
    return settings.graphicsSet;
  },
  perfStats() {
    return {
      graphicsSet: settings.graphicsSet,
      quality: settings.quality,
      tier: governor.getProfile().tier,
      dpr: view.dpr,
      fps: Math.round(1000 / Math.max(1, fpsEmaMs)),
      simMs: +lastSimDurMs.toFixed(2),
      renderMs: +lastRenderDurMs.toFixed(2),
      particles: particlePool.count,
      balls: sim ? sim.balls.length : 0,
      cachedTiles: renderCache.tiles.size,
      cachedBadges: renderCache.badges.size,
    };
  },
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
