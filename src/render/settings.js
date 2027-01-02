// Pure render settings validation and adaptive quality governor (DOM-free).

export const GRAPHICS_DEFAULTS = Object.freeze({
  graphicsSet: 'v2',      // 'classic' | 'v2'
  quality: 'auto',        // 'auto' | 'high' | 'low'
  particles: 'normal',    // 'normal' | 'reduced' | 'off'
  screenshake: true,
  showFps: false,
});

const VALID_SETS = new Set(['classic', 'v2']);
const VALID_QUALITIES = new Set(['auto', 'high', 'low']);
const VALID_PARTICLES = new Set(['normal', 'reduced', 'off']);

export const GRAPHICS_DEFAULT_VERSION = 2;

export function sanitizeGraphicsSettings(raw = {}) {
  const src = raw && typeof raw === 'object' ? raw : {};
  return {
    graphicsSet: VALID_SETS.has(src.graphicsSet) ? src.graphicsSet : GRAPHICS_DEFAULTS.graphicsSet,
    quality: VALID_QUALITIES.has(src.quality) ? src.quality : GRAPHICS_DEFAULTS.quality,
    particles: VALID_PARTICLES.has(src.particles) ? src.particles : GRAPHICS_DEFAULTS.particles,
    screenshake: typeof src.screenshake === 'boolean' ? src.screenshake : GRAPHICS_DEFAULTS.screenshake,
    showFps: typeof src.showFps === 'boolean' ? src.showFps : GRAPHICS_DEFAULTS.showFps,
  };
}

// One-time migration moving returning players who inherited the legacy 'classic'
// default in localStorage onto V2 while preserving any explicit post-migration choice.
export function migrateSavedGraphicsSettings(raw = {}) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const settings = sanitizeGraphicsSettings(src);
  const savedVer = Number(src.graphicsSetVersion) || 0;
  if (savedVer < GRAPHICS_DEFAULT_VERSION) {
    settings.graphicsSet = GRAPHICS_DEFAULTS.graphicsSet;
    settings.graphicsSetVersion = GRAPHICS_DEFAULT_VERSION;
    return { settings, migrated: true };
  }
  settings.graphicsSetVersion = savedVer;
  return { settings, migrated: false };
}

export function particleDensityScale(particlesMode) {
  if (particlesMode === 'off') return 0;
  if (particlesMode === 'reduced') return 0.4;
  return 1;
}

// Resolve independent SFX & music flags with backwards-compatible migration from
// legacy single boolean `sound`.
export function resolveAudioSettings(raw = {}) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const legacySound = typeof src.sound === 'boolean' ? src.sound : true;
  const sfx = typeof src.sfx === 'boolean' ? src.sfx : legacySound;
  const music = typeof src.music === 'boolean' ? src.music : legacySound;
  return { sfx, music, sound: sfx || music };
}

const PROFILES = Object.freeze([
  Object.freeze({ tier: 0, dprCap: 2, particleScale: 1, twinkleStars: true, sheenEnabled: true, ribbonsEnabled: true }),
  Object.freeze({ tier: 1, dprCap: 1.5, particleScale: 0.55, twinkleStars: true, sheenEnabled: true, ribbonsEnabled: true }),
  Object.freeze({ tier: 2, dprCap: 1.25, particleScale: 0.25, twinkleStars: false, sheenEnabled: false, ribbonsEnabled: false }),
]);

export class QualityGovernor {
  constructor({ mode = 'auto' } = {}) {
    this.mode = VALID_QUALITIES.has(mode) ? mode : 'auto';
    this.emaMs = 16.6;
    this.tier = 0;
    this.slowFrames = 0;
    this.fastFrames = 0;
    this.cooldown = 0;
  }

  setMode(mode) {
    this.mode = VALID_QUALITIES.has(mode) ? mode : 'auto';
    this.slowFrames = 0;
    this.fastFrames = 0;
    this.cooldown = 0;
    if (this.mode === 'high') this.tier = 0;
    else if (this.mode === 'low') this.tier = 2;
  }

  recordFrame(frameMs) {
    const clamped = Math.max(0, Math.min(Number(frameMs) || 0, 100));
    this.emaMs = this.emaMs * 0.9 + clamped * 0.1;
    if (this.mode !== 'auto') return this.tier;
    if (this.cooldown > 0) {
      this.cooldown--;
      return this.tier;
    }
    if (this.emaMs > 20) {
      this.slowFrames++;
      this.fastFrames = 0;
      if (this.slowFrames > 45 && this.tier < 2) {
        this.tier++;
        this.slowFrames = 0;
        this.cooldown = 60;
      }
    } else if (this.emaMs < 13) {
      this.fastFrames++;
      this.slowFrames = 0;
      if (this.fastFrames > 180 && this.tier > 0) {
        this.tier--;
        this.fastFrames = 0;
        this.cooldown = 90;
      }
    } else {
      this.slowFrames = Math.max(0, this.slowFrames - 1);
      this.fastFrames = Math.max(0, this.fastFrames - 1);
    }
    return this.tier;
  }

  getProfile() {
    if (this.mode === 'high') return PROFILES[0];
    if (this.mode === 'low') return PROFILES[2];
    return PROFILES[this.tier] || PROFILES[0];
  }
}
