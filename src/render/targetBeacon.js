// Target Hunt pulsing light beacon renderer (DOM-free for Node unit tests).
// Renders a two-pass GPU-friendly glow (pre-baked radial halo underlay +
// crisp multi-pass border/ripple/lock-on bracket overlay) with zero shadowBlur.
import { rr } from './icons.js';

export function isTargetBlock(targetGids, block) {
  return Boolean(
    Array.isArray(targetGids) &&
    targetGids.length > 0 &&
    block &&
    !block.utility &&
    targetGids.includes(block.gid),
  );
}

export function computeTargetPulseState(timeSec, { reducedMotion = false } = {}) {
  const t = Number.isFinite(timeSec) ? timeSec : 0;
  if (reducedMotion) {
    return {
      breath: 0.75,
      ripple: 0,
      rippleAlpha: 0,
      rippleExpand: 0,
      auraScale: 1.85,
      auraAlpha: 0.72,
      rimAlpha: 0.9,
      sheenAlpha: 0.12,
      bracketInset: 3.0,
    };
  }
  const breath = 0.5 + 0.5 * Math.sin(t * 4.4);
  const ripple = (((t * 0.85) % 1) + 1) % 1;
  const rippleAlpha = (1 - ripple) * (1 - ripple) * 0.82;
  const rippleExpand = 2 + ripple * 16;
  const auraScale = 1.65 + breath * 0.45;
  const auraAlpha = 0.52 + breath * 0.40;
  const rimAlpha = 0.72 + breath * 0.28;
  const sheenAlpha = 0.06 + breath * 0.14;
  const bracketInset = 2.0 + (1 - breath) * 3.5;
  return {
    breath,
    ripple,
    rippleAlpha,
    rippleExpand,
    auraScale,
    auraAlpha,
    rimAlpha,
    sheenAlpha,
    bracketInset,
  };
}

export function drawTargetUnderlay(ctx, targets, timeSec, renderCache, pxScale = 1, { lowQuality = false, reducedMotion = false } = {}) {
  if (!targets || !targets.length || !renderCache) return;
  const state = computeTargetPulseState(timeSec, { reducedMotion });
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (const { b, sc = 1 } of targets) {
    const scale = Math.max(0.05, sc);
    const base = Math.max(b.w, b.h);
    const spr = renderCache.targetGlowSprite(base * 2 * (pxScale || 1));
    const S = base * state.auraScale * scale;
    ctx.globalAlpha = state.auraAlpha * Math.min(1, scale) * (lowQuality ? 0.85 : 1);
    ctx.drawImage(spr, b.cx - S / 2, b.cy - S / 2, S, S);
  }
  ctx.restore();
}

export function drawTargetOverlay(ctx, targets, timeSec, { isV2 = true, lowQuality = false, reducedMotion = false } = {}) {
  if (!targets || !targets.length) return;
  const state = computeTargetPulseState(timeSec, { reducedMotion });
  for (const { b, sc = 1 } of targets) {
    ctx.save();
    if (sc < 1) {
      ctx.translate(b.cx, b.cy);
      ctx.scale(sc, sc);
      ctx.translate(-b.cx, -b.cy);
    }
    const rad = Math.max(4, Math.round(b.w * (isV2 ? 0.18 : 0.14)));

    // Subtle breathing light wash on block face
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    rr(ctx, b.x, b.y, b.w, b.h, rad);
    ctx.fillStyle = `rgba(255, 238, 150, ${state.sheenAlpha.toFixed(3)})`;
    ctx.fill();
    ctx.restore();

    // Expanding light ripple
    if (state.rippleAlpha > 0.02) {
      const exp = state.rippleExpand;
      rr(ctx, b.x - exp, b.y - exp, b.w + exp * 2, b.h + exp * 2, rad + exp * 0.45);
      if (!lowQuality) {
        ctx.strokeStyle = `rgba(255, 84, 128, ${(state.rippleAlpha * 0.42).toFixed(3)})`;
        ctx.lineWidth = 6;
        ctx.stroke();
      }
      ctx.strokeStyle = `rgba(255, 236, 130, ${state.rippleAlpha.toFixed(3)})`;
      ctx.lineWidth = 2.2;
      ctx.stroke();
    }

    // Breathing luminous double-stroke border
    rr(ctx, b.x - 1.5, b.y - 1.5, b.w + 3, b.h + 3, rad + 1.5);
    ctx.strokeStyle = `rgba(255, 195, 55, ${(0.28 + state.breath * 0.30).toFixed(3)})`;
    ctx.lineWidth = 6.5 + state.breath * 2.5;
    ctx.stroke();
    ctx.strokeStyle = `rgba(255, 248, 196, ${state.rimAlpha.toFixed(3)})`;
    ctx.lineWidth = 2.4 + state.breath * 0.7;
    ctx.stroke();

    // Animated lock-on corner brackets
    const pad = state.bracketInset;
    const arm = Math.max(9, Math.min(b.w, b.h) * 0.21);
    const x0 = b.x - pad;
    const y0 = b.y - pad;
    const x1 = b.x + b.w + pad;
    const y1 = b.y + b.h + pad;

    ctx.beginPath();
    ctx.moveTo(x0, y0 + arm); ctx.lineTo(x0, y0); ctx.lineTo(x0 + arm, y0);
    ctx.moveTo(x1 - arm, y0); ctx.lineTo(x1, y0); ctx.lineTo(x1, y0 + arm);
    ctx.moveTo(x1, y1 - arm); ctx.lineTo(x1, y1); ctx.lineTo(x1 - arm, y1);
    ctx.moveTo(x0 + arm, y1); ctx.lineTo(x0, y1); ctx.lineTo(x0, y1 - arm);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = `rgba(255, 46, 99, ${(0.76 + 0.22 * state.breath).toFixed(3)})`;
    ctx.lineWidth = 5.2;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255, 247, 200, 0.94)';
    ctx.lineWidth = 2.4;
    ctx.stroke();

    ctx.restore();
  }
}
