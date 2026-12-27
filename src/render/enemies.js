// BALLLLLLLS! — Invasion Mode moving enemy renderer & lazy AssetGen sprite loader.
// Pure Canvas 2D functions (DOM-safe so Node unit tests import them directly).
import { ENEMY_TYPES, isEnemyPhasedOff, sampleEnemyTrack } from '../enemies.js';
import { rr } from './icons.js';

let enemyAssetsStarted = false;
const spriteImgs = new Map();
let invasionBgImg = null;
const readyListeners = new Set();

function notifyReady(key) {
  for (const fn of readyListeners) fn(key);
}

export function ensureEnemyAssets(onReady) {
  if (typeof onReady === 'function') readyListeners.add(onReady);
  if (typeof Image === 'undefined' || enemyAssetsStarted) return;
  enemyAssetsStarted = true;

  for (const def of ENEMY_TYPES) {
    const img = new Image();
    img.onload = () => notifyReady(def.id);
    img.src = def.sprite;
    spriteImgs.set(def.id, img);
    if (def.miniSprite) {
      const mImg = new Image();
      mImg.onload = () => notifyReady(`${def.id}:mini`);
      mImg.src = def.miniSprite;
      spriteImgs.set(`${def.id}:mini`, mImg);
    }
  }
  invasionBgImg = new Image();
  invasionBgImg.onload = () => notifyReady('bg-invasion');
  invasionBgImg.src = 'assets/bg-invasion.png';
}

export function getEnemySprite(typeId, isMini = false) {
  const key = isMini && spriteImgs.has(`${typeId}:mini`) ? `${typeId}:mini` : typeId;
  const img = spriteImgs.get(key);
  return img && img.complete && img.naturalWidth ? img : null;
}

export function getInvasionBackdropImg() {
  return invasionBgImg && invasionBgImg.complete && invasionBgImg.naturalWidth ? invasionBgImg : null;
}

function getStaticTrackPts(e) {
  const key = `${e.motion}:${e.startX}:${e.startY}:${e.minX}:${e.maxX}:${e.rx}:${e.ry}:${e.ampY}:${e.freq}`;
  if (e._trackKey === key && e._trackPts) return e._trackPts;
  const pts = sampleEnemyTrack(e, e.motion === 'patrol' ? 2 : 28);
  e._trackKey = key;
  e._trackPts = pts;
  return pts;
}

export function drawEnemyPaths(ctx, enemies, timeSec = 0, { aiming = true, reducedMotion = false, lowQuality = false } = {}) {
  if (!enemies || !enemies.length) return;
  if (lowQuality && !aiming) return;
  const alphaBase = aiming ? 0.56 : 0.22;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (let i = 0; i < enemies.length; i++) {
    const e = enemies[i];
    if (!e.alive) continue;
    const col = e.def?.glow || '#5ce1ff';

    if (e.motion === 'roam') {
      const vx = e.vx ?? 1;
      const vy = e.vy ?? 0.5;
      const m = Math.hypot(vx, vy) || 1;
      const ax = e.x;
      const ay = e.y;
      const bx = ax + (vx / m) * 56;
      const by = ay + (vy / m) * 56;
      const ang = Math.atan2(by - ay, bx - ax);
      ctx.save();
      ctx.globalAlpha = alphaBase;
      ctx.strokeStyle = col;
      ctx.lineWidth = aiming ? 2.4 : 1.6;
      ctx.setLineDash([5, 5]);
      if (!reducedMotion) ctx.lineDashOffset = -timeSec * 22;
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.translate(bx, by);
      ctx.rotate(ang);
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.moveTo(6, 0);
      ctx.lineTo(-4, -4.5);
      ctx.lineTo(-4, 4.5);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      continue;
    }

    const pts = getStaticTrackPts(e);
    if (pts.length < 2) continue;

    ctx.save();
    ctx.globalAlpha = alphaBase;
    ctx.strokeStyle = col;
    ctx.lineWidth = aiming ? 2.4 : 1.6;
    ctx.setLineDash([8, 8]);
    if (!reducedMotion) ctx.lineDashOffset = -timeSec * 22;
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let j = 1; j < pts.length; j++) ctx.lineTo(pts[j][0], pts[j][1]);
    ctx.stroke();
    ctx.setLineDash([]);

    // End caps
    if (e.motion === 'patrol' || e.motion === 'wave') {
      ctx.fillStyle = col;
      for (const endPt of [pts[0], pts[pts.length - 1]]) {
        ctx.beginPath();
        ctx.arc(endPt[0], endPt[1], 3.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }
  ctx.restore();
}

function drawProceduralEnemyFallback(ctx, e, r) {
  const c0 = e.def?.color?.[0] || '#5ce1ff';
  const c1 = e.def?.color?.[1] || '#2854d8';
  const g = ctx.createRadialGradient(-r * 0.25, -r * 0.28, r * 0.1, 0, 0, r);
  g.addColorStop(0, '#ffffff');
  g.addColorStop(0.35, c0);
  g.addColorStop(1, c1);
  ctx.fillStyle = g;
  ctx.beginPath();
  if (e.typeId === 'aegis_beetle') {
    for (let i = 0; i < 6; i++) {
      const a = (Math.PI / 3) * i - Math.PI / 6;
      const px = Math.cos(a) * r;
      const py = Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
  } else if (e.typeId === 'pyro_imp') {
    ctx.moveTo(0, -r * 1.15);
    ctx.lineTo(r * 0.95, 0);
    ctx.lineTo(0, r);
    ctx.lineTo(-r * 0.95, 0);
    ctx.closePath();
  } else {
    ctx.arc(0, 0, r, 0, Math.PI * 2);
  }
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.75)';
  ctx.lineWidth = 2.4;
  ctx.stroke();

  // Simple expressive eyes
  ctx.fillStyle = '#070418';
  ctx.beginPath();
  ctx.arc(-r * 0.3, -r * 0.08, Math.max(2.5, r * 0.18), 0, Math.PI * 2);
  ctx.arc(r * 0.3, -r * 0.08, Math.max(2.5, r * 0.18), 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.beginPath();
  ctx.arc(-r * 0.28, -r * 0.12, Math.max(1.2, r * 0.08), 0, Math.PI * 2);
  ctx.arc(r * 0.32, -r * 0.12, Math.max(1.2, r * 0.08), 0, Math.PI * 2);
  ctx.fill();
}

export function drawEnemies(
  ctx,
  enemies,
  timeSec,
  simTime,
  renderCache,
  pxScale = 1,
  { reducedMotion = false, lowQuality = false } = {},
) {
  if (!enemies || !enemies.length) return;
  for (let i = 0; i < enemies.length; i++) {
    const e = enemies[i];
    if (!e.alive) continue;
    const def = e.def;
    const r = e.r;
    const phased = isEnemyPhasedOff(e, simTime);
    const glowColor = def?.glow || '#5ce1ff';
    const wobble = e.wobbleT > 0 ? Math.sin(e.wobbleT * 42) * (e.wobbleT / 0.26) * 0.16 : 0;
    const jellyBreath = e.typeId === 'splitter_slime' && !reducedMotion
      ? Math.sin(timeSec * 5.2 + e.uid) * 0.06
      : 0;
    const sx = 1 + wobble + jellyBreath;
    const sy = 1 - wobble - jellyBreath;

    ctx.save();
    ctx.translate(e.x, e.y);
    if (phased) ctx.globalAlpha = 0.36;

    // 1. Pre-baked radial aura (zero shadowBlur!)
    if (!lowQuality && renderCache?.dotSprite) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha *= phased ? 0.35 : 0.65;
      const auraS = r * (e.typeId === 'pyro_imp' ? 3.5 : 3.2);
      const spr = renderCache.dotSprite(glowColor);
      ctx.drawImage(spr, -auraS / 2, -auraS / 2, auraS, auraS);
      ctx.restore();
    }

    // 2. Type-specific live rings underneath
    if (e.typeId === 'drifter') {
      if (!lowQuality) {
        const hoverPulse = reducedMotion ? 1 : 0.92 + 0.08 * Math.sin(timeSec * 7 + e.uid);
        ctx.strokeStyle = 'rgba(92,225,255,0.55)';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.ellipse(0, r * 0.62, r * 0.78 * hoverPulse, r * 0.24, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
    } else if (e.typeId === 'aegis_beetle' && e.shield > 0) {
      ctx.save();
      ctx.rotate(reducedMotion ? 0 : timeSec * 0.7);
      ctx.strokeStyle = 'rgba(130, 200, 255, 0.88)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      const sr = r + 8;
      for (let k = 0; k < 6; k++) {
        const a = (Math.PI / 3) * k;
        const px = Math.cos(a) * sr;
        const py = Math.sin(a) * sr;
        if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.stroke();
      ctx.restore();
    } else if (e.typeId === 'phaser' && def?.fx?.phasing) {
      const ph = def.fx.phasing;
      const cyc = ph.onSec + ph.offSec;
      const pos = (((simTime + (e.pulsePhase || 0)) % cyc) + cyc) % cyc;
      const aboutToToggle = (!phased && pos > ph.onSec - 0.45) || (phased && pos > cyc - 0.45);
      if (aboutToToggle && !reducedMotion) {
        ctx.strokeStyle = 'rgba(220, 150, 255, 0.85)';
        ctx.lineWidth = 2.6;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.arc(0, 0, r + 9, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    } else if (e.typeId === 'splitter_slime' && !e.isMini) {
      if (!lowQuality) {
        ctx.strokeStyle = 'rgba(99, 245, 178, 0.55)';
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 6]);
        ctx.lineDashOffset = reducedMotion ? 0 : timeSec * 16;
        ctx.beginPath();
        ctx.arc(0, 0, r + 6, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    } else if (e.typeId === 'pyro_imp') {
      if (!lowQuality || e.hp <= 1) {
        const warn = e.hp <= 1 ? (0.65 + 0.35 * Math.sin(timeSec * 18)) : 0.42;
        ctx.save();
        ctx.globalAlpha *= warn;
        ctx.strokeStyle = '#ff6e40';
        ctx.lineWidth = e.hp <= 1 ? 3.2 : 2;
        ctx.beginPath();
        ctx.arc(0, 0, r + 6 + (reducedMotion ? 0 : Math.sin(timeSec * 8) * 2), 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    }

    // 3. Sprite body (with squash/stretch + subtle banking tilt)
    ctx.save();
    const tilt = e.typeId === 'drifter' || e.typeId === 'phaser'
      ? Math.max(-0.18, Math.min(0.18, (e.vx || 0) * 0.001))
      : 0;
    ctx.rotate(tilt);
    ctx.scale(sx, sy);
    const sprite = getEnemySprite(e.typeId, e.isMini);
    if (sprite) {
      const drawSize = r * 2.55;
      const drawImg = renderCache?.enemySprite
        ? renderCache.enemySprite(e.isMini ? `${e.typeId}:mini` : e.typeId, sprite, drawSize * pxScale)
        : sprite;
      ctx.drawImage(drawImg, -drawSize / 2, -drawSize / 2, drawSize, drawSize);
    } else {
      drawProceduralEnemyFallback(ctx, e, r);
    }
    ctx.restore();

    // Hit flash ring
    if (e.flashT > 0) {
      ctx.save();
      ctx.globalAlpha = Math.min(0.85, (e.flashT / 0.14) * 0.85);
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.96, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Status rims
    if (e.burnT > 0) {
      ctx.strokeStyle = '#ff9a3d';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, r + 3, 0, Math.PI * 2);
      ctx.stroke();
    }
    if (e.chillT > 0) {
      ctx.strokeStyle = '#a8ecff';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(0, 0, r + 5, 0, Math.PI * 2);
      ctx.stroke();
    }
    if (e.poisonT > 0 || e.acidT > 0) {
      ctx.fillStyle = 'rgba(140,255,90,0.9)';
      ctx.beginPath();
      ctx.arc(-r * 0.4, r * 0.6, 3, 0, Math.PI * 2);
      ctx.arc(r * 0.35, r * 0.55, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // 4. Cached HP badge & Shield badge
    ctx.globalAlpha = phased ? 0.55 : 1;
    const badgeScalePx = Math.max(18, Math.round(r * 2.1 * pxScale));
    if (renderCache?.hpBadge) {
      const badge = renderCache.hpBadge('v2', e.hp, badgeScalePx);
      const bw = badge.w / pxScale;
      const bh = badge.h / pxScale;
      ctx.drawImage(badge.canvas, -bw / 2, r - bh * 0.35, bw, bh);
    } else {
      const txt = String(Math.max(0, Math.ceil(e.hp)));
      rr(ctx, -14, r - 6, 28, 16, 7);
      ctx.fillStyle = 'rgba(8, 4, 24, 0.8)';
      ctx.fill();
      ctx.font = '800 11px system-ui, sans-serif';
      ctx.fillStyle = '#fff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(txt, 0, r + 2);
    }
    if (e.shield > 0 && renderCache?.shieldBadge) {
      const sb = renderCache.shieldBadge('v2', e.shield, badgeScalePx);
      const sw = sb.w / pxScale;
      const sh = sb.h / pxScale;
      ctx.drawImage(sb.canvas, -sw / 2, -r - sh * 0.65, sw, sh);
    }

    ctx.restore();
  }
}
