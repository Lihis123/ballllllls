// Shared offscreen canvas cache for tiles, badges, cracks, flash, portals, sheen, balls & particle dots.
import { rr } from './icons.js';

function makeCanvas(w, h) {
  const cvs = document.createElement('canvas');
  cvs.width = Math.max(1, Math.round(w));
  cvs.height = Math.max(1, Math.round(h));
  return cvs;
}

export class RenderCache {
  constructor() {
    this.tiles = new Map();
    this.badges = new Map();
    this.shields = new Map();
    this.armors = new Map();
    this.cracks = new Map();
    this.flashes = new Map();
    this.portals = new Map();
    this.sheens = new Map();
    this.balls = new Map();
    this.dots = new Map();
    this.targetGlows = new Map();
    this.launcherDocks = new Map();
    this.launcherParts = new Map();
    this.floaters = new Map();
    this.enemySprites = new Map();
    this._probeCtx = null;
  }

  _probe() {
    if (!this._probeCtx) this._probeCtx = makeCanvas(4, 4).getContext('2d');
    return this._probeCtx;
  }

  clearTiles() {
    this.tiles.clear();
    this.badges.clear();
    this.shields.clear();
    this.armors.clear();
    this.balls.clear();
    this.floaters.clear();
  }

  clearAll() {
    this.tiles.clear();
    this.badges.clear();
    this.shields.clear();
    this.armors.clear();
    this.cracks.clear();
    this.flashes.clear();
    this.portals.clear();
    this.sheens.clear();
    this.balls.clear();
    this.dots.clear();
    this.targetGlows.clear();
    this.launcherDocks.clear();
    this.launcherParts.clear();
    this.floaters.clear();
    this.enemySprites.clear();
  }

  tileCanvas(skin, def, wPx, hPx) {
    const w = Math.max(16, Math.round(wPx));
    const h = Math.max(16, Math.round(hPx));
    const key = `${skin.id}:${def.id}:${w}x${h}`;
    let entry = this.tiles.get(key);
    if (entry) return entry;
    const pad = Math.max(6, Math.round(Math.max(w, h) * 0.22));
    const cvs = makeCanvas(w + pad * 2, h + pad * 2);
    const c = cvs.getContext('2d');
    skin.bakeTile(c, def, w, h, pad);
    entry = { canvas: cvs, pad, w, h };
    if (this.tiles.size > 400) this.tiles.clear();
    this.tiles.set(key, entry);
    return entry;
  }

  hpBadge(skinId, hp, hPx) {
    const n = Math.max(0, Math.ceil(hp));
    const h = Math.max(16, Math.round(hPx));
    const key = `${skinId}:${n}:${h}`;
    let entry = this.badges.get(key);
    if (entry) return entry;
    const txt = String(n);
    const fontPx = Math.max(10, Math.round(h * 0.24));
    const pillH = Math.max(12, Math.round(h * 0.32));
    const probe = this._probe();
    probe.font = `800 ${fontPx}px system-ui, sans-serif`;
    const tw = Math.ceil(probe.measureText(txt).width + Math.max(10, h * 0.22));
    const pad = 2;
    const cvs = makeCanvas(tw + pad * 2, pillH + pad * 2);
    const c = cvs.getContext('2d');
    const rad = Math.max(4, Math.round(pillH * (skinId === 'v2' ? 0.48 : 0.36)));
    rr(c, pad, pad, tw, pillH, rad);
    if (skinId === 'v2') {
      c.fillStyle = 'rgba(10, 6, 28, 0.72)';
      c.fill();
      c.strokeStyle = 'rgba(255, 255, 255, 0.35)';
      c.lineWidth = Math.max(1, h * 0.018);
      c.stroke();
    } else {
      c.fillStyle = 'rgba(8, 4, 24, 0.62)';
      c.fill();
    }
    c.font = `800 ${fontPx}px system-ui, sans-serif`;
    c.fillStyle = '#ffffff';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(txt, pad + tw / 2, pad + pillH / 2 + 0.5);
    entry = { canvas: cvs, w: tw + pad * 2, h: pillH + pad * 2 };
    if (this.badges.size > 300) this.badges.clear();
    this.badges.set(key, entry);
    return entry;
  }

  shieldBadge(skinId, shield, hPx) {
    const n = Math.max(0, Math.ceil(shield));
    const h = Math.max(16, Math.round(hPx));
    const key = `S:${skinId}:${n}:${h}`;
    let entry = this.shields.get(key);
    if (entry) return entry;
    const txt = `S${n}`;
    const fontPx = Math.max(9, Math.round(h * 0.21));
    const pillH = Math.max(11, Math.round(h * 0.30));
    const probe = this._probe();
    probe.font = `800 ${fontPx}px system-ui, sans-serif`;
    const tw = Math.ceil(probe.measureText(txt).width + Math.max(10, h * 0.20));
    const pad = 2;
    const cvs = makeCanvas(tw + pad * 2, pillH + pad * 2);
    const c = cvs.getContext('2d');
    rr(c, pad, pad, tw, pillH, Math.max(4, Math.round(pillH * 0.42)));
    c.fillStyle = 'rgba(30, 80, 220, 0.82)';
    c.fill();
    c.strokeStyle = '#a8c8ff';
    c.lineWidth = Math.max(1.2, h * 0.025);
    c.stroke();
    c.font = `800 ${fontPx}px system-ui, sans-serif`;
    c.fillStyle = '#ffffff';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(txt, pad + tw / 2, pad + pillH / 2 + 0.5);
    entry = { canvas: cvs, w: tw + pad * 2, h: pillH + pad * 2 };
    if (this.shields.size > 120) this.shields.clear();
    this.shields.set(key, entry);
    return entry;
  }

  armorBadge(skinId, armor, hPx) {
    const n = Math.max(1, Math.ceil(armor));
    const h = Math.max(16, Math.round(hPx));
    const key = `A:${skinId}:${n}:${h}`;
    let entry = this.armors.get(key);
    if (entry) return entry;
    const txt = `A${n}`;
    const fontPx = Math.max(9, Math.round(h * 0.19));
    const pillH = Math.max(11, Math.round(h * 0.27));
    const probe = this._probe();
    probe.font = `800 ${fontPx}px system-ui, sans-serif`;
    const tw = Math.ceil(probe.measureText(txt).width + Math.max(8, h * 0.17));
    const pad = 2;
    const cvs = makeCanvas(tw + pad * 2, pillH + pad * 2);
    const c = cvs.getContext('2d');
    rr(c, pad, pad, tw, pillH, Math.max(4, Math.round(pillH * 0.42)));
    c.fillStyle = 'rgba(46, 54, 78, 0.90)';
    c.fill();
    c.strokeStyle = '#d7deea';
    c.lineWidth = Math.max(1.1, h * 0.022);
    c.stroke();
    c.font = `800 ${fontPx}px system-ui, sans-serif`;
    c.fillStyle = '#eef4ff';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(txt, pad + tw / 2, pad + pillH / 2 + 0.5);
    entry = { canvas: cvs, w: tw + pad * 2, h: pillH + pad * 2 };
    if (this.armors.size > 64) this.armors.clear();
    this.armors.set(key, entry);
    return entry;
  }

  crackSprite(stage, wPx, hPx) {
    const w = Math.max(24, Math.round(wPx));
    const h = Math.max(24, Math.round(hPx));
    const s = Math.max(0, Math.min(2, stage));
    const key = `${s}:${w}x${h}`;
    let cvs = this.cracks.get(key);
    if (cvs) return cvs;
    cvs = makeCanvas(w, h);
    const c = cvs.getContext('2d');
    rr(c, 0, 0, w, h, Math.max(4, Math.round(w * 0.16)));
    c.clip();
    let seed = ((s + 1) * 2654435761) >>> 0;
    const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    const nCracks = s === 2 ? 4 : s === 1 ? 3 : 2;
    const alpha = s === 2 ? 0.72 : s === 1 ? 0.54 : 0.36;
    c.strokeStyle = `rgba(18, 8, 32, ${alpha})`;
    c.lineWidth = Math.max(1.4, w * 0.028);
    c.lineCap = 'round';
    for (let ci = 0; ci < nCracks; ci++) {
      let px = w * (0.2 + rnd() * 0.6);
      let py = h * (0.15 + rnd() * 0.3);
      c.beginPath();
      c.moveTo(px, py);
      const segs = 3 + (s === 2 ? 2 : 1);
      for (let si = 0; si < segs; si++) {
        px += (rnd() - 0.5) * w * 0.42;
        py += (rnd() - 0.15) * h * 0.34;
        c.lineTo(Math.max(2, Math.min(w - 2, px)), Math.max(2, Math.min(h - 2, py)));
      }
      c.stroke();
    }
    this.cracks.set(key, cvs);
    return cvs;
  }

  flashSprite(wPx, hPx) {
    const w = Math.max(16, Math.round(wPx));
    const h = Math.max(16, Math.round(hPx));
    const key = `${w}x${h}`;
    let cvs = this.flashes.get(key);
    if (cvs) return cvs;
    cvs = makeCanvas(w, h);
    const c = cvs.getContext('2d');
    rr(c, 0, 0, w, h, Math.max(4, Math.round(w * 0.18)));
    c.fillStyle = '#ffffff';
    c.fill();
    this.flashes.set(key, cvs);
    return cvs;
  }

  portalSwirl(color0, color1, sizePx) {
    const s = Math.max(24, Math.round(sizePx));
    const key = `${color0}:${color1}:${s}`;
    let cvs = this.portals.get(key);
    if (cvs) return cvs;
    cvs = makeCanvas(s, s);
    const c = cvs.getContext('2d');
    const r = s / 2;
    const g = c.createRadialGradient(r, r, s * 0.06, r, r, s * 0.65);
    g.addColorStop(0, '#05020f');
    g.addColorStop(0.68, color1);
    g.addColorStop(1, color0);
    rr(c, 1, 1, s - 2, s - 2, Math.max(6, s * 0.22));
    c.fillStyle = g;
    c.fill();
    c.strokeStyle = 'rgba(255, 255, 255, 0.55)';
    c.lineWidth = Math.max(1.5, s * 0.036);
    c.stroke();
    this.portals.set(key, cvs);
    return cvs;
  }

  sheenSprite(wPx, hPx) {
    const w = Math.max(16, Math.round(wPx));
    const h = Math.max(16, Math.round(hPx));
    const key = `${w}x${h}`;
    let cvs = this.sheens.get(key);
    if (cvs) return cvs;
    cvs = makeCanvas(w, h);
    const c = cvs.getContext('2d');
    rr(c, 0, 0, w, h, Math.max(5, Math.round(w * 0.18)));
    c.clip();
    const g = c.createLinearGradient(0, 0, w, h);
    g.addColorStop(0.0, 'rgba(255,255,255,0)');
    g.addColorStop(0.38, 'rgba(255,255,255,0)');
    g.addColorStop(0.50, 'rgba(255,255,255,0.42)');
    g.addColorStop(0.62, 'rgba(255,255,255,0)');
    g.addColorStop(1.0, 'rgba(255,255,255,0)');
    c.fillStyle = g;
    c.fillRect(0, 0, w, h);
    this.sheens.set(key, cvs);
    return cvs;
  }

  ballSprite(skin, ballType, radiusPx) {
    const r = Math.max(4, Math.round(radiusPx));
    const key = `${skin.id}:${ballType.id}:${r}`;
    let entry = this.balls.get(key);
    if (entry) return entry;
    const halfSize = Math.ceil(r * 2.4);
    const cvs = makeCanvas(halfSize * 2, halfSize * 2);
    const c = cvs.getContext('2d');
    skin.bakeBall(c, ballType, r, halfSize);
    entry = { canvas: cvs, halfSize, r };
    if (this.balls.size > 64) this.balls.clear();
    this.balls.set(key, entry);
    return entry;
  }

  dotSprite(color) {
    const key = color || '#ffffff';
    let cvs = this.dots.get(key);
    if (cvs) return cvs;
    cvs = makeCanvas(16, 16);
    const c = cvs.getContext('2d');
    const g = c.createRadialGradient(8, 8, 1, 8, 8, 7.5);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.45, key);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = g;
    c.fillRect(0, 0, 16, 16);
    if (this.dots.size > 128) this.dots.clear();
    this.dots.set(key, cvs);
    return cvs;
  }

  targetGlowSprite(sizePx) {
    const s = Math.max(64, Math.min(256, Math.round((Number(sizePx) || 128) / 16) * 16));
    let cvs = this.targetGlows.get(s);
    if (cvs) return cvs;
    cvs = makeCanvas(s, s);
    const c = cvs.getContext('2d');
    const g = c.createRadialGradient(s / 2, s / 2, s * 0.04, s / 2, s / 2, s * 0.5);
    g.addColorStop(0.00, 'rgba(255, 252, 210, 0.95)');
    g.addColorStop(0.34, 'rgba(255, 214, 72, 0.78)');
    g.addColorStop(0.62, 'rgba(255, 78, 122, 0.34)');
    g.addColorStop(1.00, 'rgba(255, 50, 100, 0)');
    c.fillStyle = g;
    c.fillRect(0, 0, s, s);
    if (this.targetGlows.size > 16) this.targetGlows.clear();
    this.targetGlows.set(s, cvs);
    return cvs;
  }

  // Static bottom anchor dock plinth for the Singularity Sling launcher.
  // Bounds cover local x in [-136, 136], y in [-30, 72] (width 272, height 102).
  launcherDockCanvas(pxScale, bakeFn) {
    return this.launcherPartCanvas('dock', -136, -30, 272, 102, pxScale, bakeFn);
  }

  launcherPartCanvas(key, x0, y0, w, h, pxScale, bakeFn) {
    const bucket = Math.max(5, Math.min(30, Math.round((Number(pxScale) || 1) * 10)));
    const scale = bucket / 10;
    const cacheKey = `${key}:${bucket}`;
    let entry = this.launcherParts.get(cacheKey);
    if (entry) return entry;
    const cvs = makeCanvas(w * scale, h * scale);
    const c = cvs.getContext('2d');
    c.save();
    c.scale(scale, scale);
    c.translate(-x0, -y0);
    bakeFn(c);
    c.restore();
    entry = { canvas: cvs, x0, y0, w, h };
    if (this.launcherParts.size > 24) this.launcherParts.clear();
    this.launcherParts.set(cacheKey, entry);
    return entry;
  }

  floaterSprite(text, color, sizePx, pxScale = 1) {
    const scale = Math.max(0.5, Math.min(3, Math.round((Number(pxScale) || 1) * 10) / 10));
    const sz = Math.max(10, Math.round(Number(sizePx) || 20));
    const key = `${text}|${color}|${sz}|${scale}`;
    let entry = this.floaters.get(key);
    if (entry) return entry;
    const probe = this._probe();
    probe.font = `900 ${sz}px system-ui`;
    const pad = 6;
    const tw = Math.ceil(probe.measureText(text).width) + pad * 2;
    const th = Math.ceil(sz * 1.35) + pad * 2;
    const cvs = makeCanvas(tw * scale, th * scale);
    const c = cvs.getContext('2d');
    c.save();
    c.scale(scale, scale);
    c.font = `900 ${sz}px system-ui`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.lineJoin = 'round';
    c.strokeStyle = 'rgba(10,4,24,0.8)';
    c.lineWidth = 5;
    c.strokeText(text, tw / 2, th / 2);
    c.fillStyle = color;
    c.fillText(text, tw / 2, th / 2);
    c.restore();
    entry = { canvas: cvs, w: tw, h: th, scale };
    if (this.floaters.size > 96) this.floaters.clear();
    this.floaters.set(key, entry);
    return entry;
  }

  enemySprite(spriteKey, img, sizePx) {
    const bucket = Math.max(24, Math.min(256, Math.round((Number(sizePx) || 64) / 8) * 8));
    const cacheKey = `${spriteKey}:${bucket}`;
    let cvs = this.enemySprites.get(cacheKey);
    if (cvs) return cvs;
    cvs = makeCanvas(bucket, bucket);
    const c = cvs.getContext('2d');
    c.drawImage(img, 0, 0, bucket, bucket);
    if (this.enemySprites.size > 48) this.enemySprites.clear();
    this.enemySprites.set(cacheKey, cvs);
    return cvs;
  }
}
