// Classic (3D Blender sprite) skin with lazy asset loading.
// Images are NOT fetched at module import time so V2 users skip ~4.3 MB of PNG downloads.
import { FIELD_W, FIELD_H, CELL, GRID_TOP } from '../../engine.js';
import { rr, drawIcon, hexLuminance } from '../icons.js';

const SPRITE_RES = 288;
const SPRITE_FRONT = { x0: 52, y0: 86, x1: 236, y1: 273 };

let assetsStarted = false;
let bgImg = null;
let shooterImg = null;
let orbImg = null;
let explosionImg = null;
const blockSprites = {};
const listeners = new Set();

function notify(key) {
  for (const fn of listeners) fn(key);
}

export const classicSkin = {
  id: 'classic',
  label: 'Classic (3D)',

  ensureAssets(onReady) {
    if (typeof onReady === 'function') listeners.add(onReady);
    if (assetsStarted) return;
    assetsStarted = true;

    bgImg = new Image();
    bgImg.onload = () => notify('bg');
    bgImg.src = 'assets/bg-nebula.png';

    for (let id = 1; id <= 100; id++) {
      if (id >= 41 && id <= 60) continue; // portals/gates: animated vector draws
      const img = new Image();
      const key = `block-${id}`;
      img.onload = () => notify(key);
      img.src = `assets/blocks/block-${String(id).padStart(3, '0')}.png`;
      blockSprites[id] = img;
    }

    shooterImg = new Image();
    shooterImg.onload = () => notify('shooter');
    shooterImg.src = 'assets/shooter.png';

    orbImg = new Image();
    orbImg.onload = () => notify('orb');
    orbImg.src = 'assets/orb-ball.png';

    explosionImg = new Image();
    explosionImg.onload = () => notify('explosion');
    explosionImg.src = 'assets/explosion.png';
  },

  spritesReadyCount() {
    return Object.values(blockSprites).filter(i => i.complete && i.naturalWidth).length;
  },

  getShooterImg() { return shooterImg; },
  getExplosionImg() { return explosionImg; },
  getOrbImg() { return orbImg; },

  isAnimatedTile(def) {
    return Boolean(def.fx.portal || def.fx.gate);
  },

  bakeTile(c, def, w, h, pad) {
    const x = pad;
    const y = pad;
    const cx = x + w / 2;
    const cy = y + h / 2;
    const spr = blockSprites[def.id];
    if (spr && spr.complete && spr.naturalWidth) {
      const sc = (w * 0.88) / (SPRITE_FRONT.x1 - SPRITE_FRONT.x0);
      const fcxS = (SPRITE_FRONT.x0 + SPRITE_FRONT.x1) / 2;
      const fcyS = (SPRITE_FRONT.y0 + SPRITE_FRONT.y1) / 2;
      c.save();
      c.shadowColor = 'rgba(0,0,0,0.45)';
      c.shadowBlur = Math.max(4, Math.round(w * 0.12));
      c.shadowOffsetY = Math.max(2, Math.round(h * 0.06));
      c.drawImage(spr, cx - fcxS * sc, cy - fcyS * sc, SPRITE_RES * sc, SPRITE_RES * sc);
      c.restore();
    } else {
      const g = c.createLinearGradient(x, y, x, y + h);
      g.addColorStop(0, def.color[0]);
      g.addColorStop(1, def.color[1]);
      const rad = Math.max(4, w * 0.14);
      rr(c, x, y, w, h, rad);
      c.fillStyle = g;
      c.fill();
      c.strokeStyle = 'rgba(255,255,255,0.5)';
      c.lineWidth = Math.max(1.5, w * 0.032);
      c.stroke();
      rr(c, x + w * 0.055, y + h * 0.055, w * 0.89, h * 0.89, Math.max(3, rad * 0.7));
      c.strokeStyle = 'rgba(255,255,255,0.20)';
      c.lineWidth = Math.max(1, w * 0.025);
      c.stroke();
      c.beginPath();
      c.arc(cx, cy, Math.min(w, h) * 0.30, 0, Math.PI * 2);
      c.fillStyle = 'rgba(255,255,255,0.16)';
      c.fill();
      c.strokeStyle = 'rgba(255,255,255,0.35)';
      c.lineWidth = Math.max(1, w * 0.025);
      c.stroke();
    }
    const lum = hexLuminance(def.color[1]);
    c.save();
    c.translate(cx, cy);
    drawIcon(c, def.icon, Math.min(w, h) * 0.34, 0, def.id, lum < 0.5);
    c.restore();
  },

  bakeBall(c, ballType, rPx, halfSize) {
    c.save();
    c.translate(halfSize, halfSize);
    c.shadowColor = ballType.color;
    c.shadowBlur = Math.max(4, rPx * 1.4);
    if (orbImg && orbImg.complete && orbImg.naturalWidth) {
      const S = rPx * 3.4;
      c.drawImage(orbImg, -S / 2, -S / 2, S, S);
    } else {
      const g = c.createRadialGradient(-rPx * 0.3, -rPx * 0.3, Math.max(1, rPx * 0.1), 0, 0, rPx + 2);
      g.addColorStop(0, '#ffffff');
      g.addColorStop(0.55, ballType.color);
      g.addColorStop(1, '#241058');
      c.fillStyle = g;
      c.beginPath();
      c.arc(0, 0, rPx, 0, Math.PI * 2);
      c.fill();
    }
    if (ballType.id && ballType.id !== 'standard') {
      c.beginPath();
      c.arc(0, 0, rPx + Math.max(1.5, rPx * 0.25), 0, Math.PI * 2);
      c.strokeStyle = ballType.color;
      c.lineWidth = Math.max(1.5, rPx * 0.25);
      c.stroke();
    }
    c.restore();
  },

  paintBackdrop(c, view, arena, opts = {}) {
    const isInvasion = opts?.theme === 'invasion';
    const bgOverride = isInvasion && opts?.bgOverride && opts.bgOverride.complete && opts.bgOverride.naturalWidth
      ? opts.bgOverride
      : null;
    const activeBg = bgOverride || (bgImg && bgImg.complete && bgImg.naturalWidth ? bgImg : null);
    c.save();
    c.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
    c.clearRect(0, 0, view.w, view.h);
    if (activeBg) {
      const s = Math.max(view.w / activeBg.naturalWidth, view.h / activeBg.naturalHeight);
      c.drawImage(
        activeBg,
        (view.w - activeBg.naturalWidth * s) / 2,
        (view.h - activeBg.naturalHeight * s) / 2,
        activeBg.naturalWidth * s,
        activeBg.naturalHeight * s,
      );
    } else {
      const g = c.createLinearGradient(0, 0, 0, view.h);
      g.addColorStop(0, isInvasion ? '#240928' : '#1b0b44');
      g.addColorStop(1, '#0b0620');
      c.fillStyle = g;
      c.fillRect(0, 0, view.w, view.h);
    }
    c.fillStyle = isInvasion ? 'rgba(12,3,22,0.45)' : 'rgba(5,2,18,0.35)';
    c.fillRect(0, 0, view.w, view.h);

    c.translate(view.ox, view.oy);
    c.scale(view.scale, view.scale);

    const pts = arena.points;
    const traceClosed = () => {
      c.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) c.lineTo(pts[i][0], pts[i][1]);
      c.closePath();
    };
    const traceOpen = () => {
      c.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) c.lineTo(pts[i][0], pts[i][1]);
    };

    // exterior armored mask + subtle diagonal hatch
    c.save();
    c.beginPath();
    c.rect(0, 0, FIELD_W, FIELD_H);
    traceClosed();
    c.fillStyle = 'rgba(14,10,38,0.88)';
    c.fill('evenodd');
    c.clip('evenodd');
    c.strokeStyle = 'rgba(92,225,255,0.08)';
    c.lineWidth = 2;
    c.beginPath();
    for (let d = -FIELD_H; d < FIELD_W + FIELD_H; d += 26) {
      c.moveTo(d, 0);
      c.lineTo(d + FIELD_H, FIELD_H);
    }
    c.stroke();
    c.restore();

    // interior fill + grid dots + drain strip
    c.save();
    c.beginPath();
    traceClosed();
    c.fillStyle = 'rgba(10,6,32,0.55)';
    c.fill();
    c.clip();
    c.fillStyle = 'rgba(160,180,255,0.13)';
    for (let cx = 1; cx < FIELD_W; cx += CELL) {
      for (let cy = GRID_TOP; cy < FIELD_H; cy += CELL) {
        c.beginPath();
        c.arc(cx, cy, 2.4, 0, Math.PI * 2);
        c.fill();
      }
    }
    const dg = c.createLinearGradient(0, FIELD_H - 26, 0, FIELD_H);
    dg.addColorStop(0, 'rgba(255,60,90,0)');
    dg.addColorStop(1, 'rgba(255,60,90,0.34)');
    c.fillStyle = dg;
    c.fillRect(arena.drainLeft, FIELD_H - 26, Math.max(0, arena.drainRight - arena.drainLeft), 26);
    c.restore();

    // glowing solid wall polyline + corner nodes (baked once on static layer)
    c.save();
    c.lineJoin = 'round';
    c.lineCap = 'round';
    c.beginPath();
    traceOpen();
    c.strokeStyle = 'rgba(92,225,255,0.42)';
    c.lineWidth = 7;
    c.shadowColor = '#5ce1ff';
    c.shadowBlur = 14;
    c.stroke();
    c.shadowBlur = 0;
    c.beginPath();
    traceOpen();
    c.strokeStyle = 'rgba(150,238,255,0.92)';
    c.lineWidth = 3;
    c.stroke();
    c.fillStyle = 'rgba(190,248,255,0.9)';
    for (let i = 1; i < pts.length - 1; i++) {
      c.beginPath();
      c.arc(pts[i][0], pts[i][1], 3.5, 0, Math.PI * 2);
      c.fill();
    }
    c.restore();
    c.restore();
  },
};
