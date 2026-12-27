// V2 ("Glass Candy") skin — 100% procedural, zero image downloads.
import { FIELD_W, FIELD_H, CELL, GRID_TOP } from '../../engine.js';
import { rr, drawIconV2, shadeHex } from '../icons.js';
import { drawSingularityLauncher } from '../launcher.js';

const BOKEH_ORBS = [
  { x: 0.14, y: 0.18, r: 0.24, c: 'rgba(140, 88, 255, 0.14)' },
  { x: 0.84, y: 0.14, r: 0.22, c: 'rgba(92, 225, 255, 0.12)' },
  { x: 0.22, y: 0.62, r: 0.26, c: 'rgba(255, 92, 168, 0.09)' },
  { x: 0.82, y: 0.56, r: 0.28, c: 'rgba(110, 140, 255, 0.11)' },
  { x: 0.50, y: 0.34, r: 0.32, c: 'rgba(120, 80, 255, 0.09)' },
  { x: 0.10, y: 0.88, r: 0.20, c: 'rgba(92, 225, 255, 0.09)' },
  { x: 0.90, y: 0.86, r: 0.22, c: 'rgba(255, 160, 72, 0.08)' },
  { x: 0.52, y: 0.82, r: 0.20, c: 'rgba(170, 92, 255, 0.08)' },
];

export const v2Skin = {
  id: 'v2',
  label: 'V2 (Glass Candy)',

  ensureAssets() {},
  spritesReadyCount() { return 0; },
  getShooterImg() { return null; },
  getExplosionImg() { return null; },
  getOrbImg() { return null; },

  isAnimatedTile(def) {
    return Boolean(def.fx.portal || def.fx.gate);
  },

  bakeTile(c, def, w, h, pad) {
    const x = pad;
    const y = pad;
    const cx = x + w / 2;
    const cy = y + h / 2;
    const r = Math.max(5, Math.round(w * 0.18));
    const c0 = def.color[0] || '#bfefff';
    const c1 = def.color[1] || '#3d8fd1';

    // 1. Baked soft drop shadow (outside clip)
    c.save();
    c.shadowColor = 'rgba(4, 2, 18, 0.52)';
    c.shadowBlur = Math.max(3, Math.round(w * 0.13));
    c.shadowOffsetY = Math.max(2, Math.round(h * 0.07));
    rr(c, x, y, w, h, r);
    c.fillStyle = c1;
    c.fill();
    c.restore();

    // 2. Base glass-candy body clipped to rounded slab
    c.save();
    rr(c, x, y, w, h, r);
    c.clip();

    const bodyGrad = c.createLinearGradient(x, y, x, y + h);
    bodyGrad.addColorStop(0, shadeHex(c0, 1.24));
    bodyGrad.addColorStop(0.45, c0);
    bodyGrad.addColorStop(1, shadeHex(c1, 0.88));
    c.fillStyle = bodyGrad;
    c.fillRect(x, y, w, h);

    // 3. Per-family material accents
    switch (def.family) {
      case 'Durability': {
        // Tactile bevel lip at bottom + subtle matte band
        const lipH = Math.max(3, h * 0.14);
        c.fillStyle = 'rgba(12, 6, 30, 0.22)';
        c.fillRect(x, y + h - lipH, w, lipH);
        c.fillStyle = 'rgba(255, 255, 255, 0.22)';
        c.fillRect(x, y, w, Math.max(2, h * 0.06));
        break;
      }
      case 'Explosive': {
        // Warm glowing core + corner warning ticks
        const cg = c.createRadialGradient(cx, cy, w * 0.04, cx, cy, w * 0.62);
        cg.addColorStop(0, 'rgba(255, 238, 150, 0.55)');
        cg.addColorStop(0.55, 'rgba(255, 110, 40, 0.20)');
        cg.addColorStop(1, 'rgba(180, 20, 10, 0)');
        c.fillStyle = cg;
        c.fillRect(x, y, w, h);
        c.strokeStyle = 'rgba(255, 240, 180, 0.55)';
        c.lineWidth = Math.max(1.5, w * 0.032);
        const tk = w * 0.14;
        c.beginPath();
        c.moveTo(x + tk * 0.5, y + tk); c.lineTo(x + tk, y + tk * 0.5);
        c.moveTo(x + w - tk, y + tk * 0.5); c.lineTo(x + w - tk * 0.5, y + tk);
        c.moveTo(x + tk * 0.5, y + h - tk); c.lineTo(x + tk, y + h - tk * 0.5);
        c.moveTo(x + w - tk, y + h - tk * 0.5); c.lineTo(x + w - tk * 0.5, y + h - tk);
        c.stroke();
        break;
      }
      case 'Splitter': {
        // Crystalline diagonal facet highlight
        const fg = c.createLinearGradient(x, y, x + w, y + h);
        fg.addColorStop(0, 'rgba(255, 255, 255, 0.34)');
        fg.addColorStop(0.49, 'rgba(255, 255, 255, 0.06)');
        fg.addColorStop(0.51, 'rgba(0, 40, 30, 0.10)');
        fg.addColorStop(1, 'rgba(180, 255, 230, 0.24)');
        c.fillStyle = fg;
        c.beginPath();
        c.moveTo(x, y);
        c.lineTo(x + w, y);
        c.lineTo(x, y + h);
        c.closePath();
        c.fill();
        break;
      }
      case 'Reflector': {
        // Brushed chrome diagonal sheen bands
        c.save();
        c.translate(cx, cy);
        c.rotate(-Math.PI / 4);
        c.fillStyle = 'rgba(255, 255, 255, 0.28)';
        c.fillRect(-w, -h * 0.18, w * 2, h * 0.13);
        c.fillStyle = 'rgba(255, 255, 255, 0.16)';
        c.fillRect(-w, h * 0.08, w * 2, h * 0.08);
        c.restore();
        break;
      }
      case 'Elemental': {
        // Deep inner glow behind glyph
        const eg = c.createRadialGradient(cx, cy, w * 0.05, cx, cy, w * 0.58);
        eg.addColorStop(0, 'rgba(255, 255, 255, 0.42)');
        eg.addColorStop(0.5, 'rgba(255, 255, 255, 0.08)');
        eg.addColorStop(1, 'rgba(12, 4, 30, 0.26)');
        c.fillStyle = eg;
        c.fillRect(x, y, w, h);
        break;
      }
      case 'Reactive': {
        // Faceted inner diamond shimmer
        c.strokeStyle = 'rgba(255, 255, 255, 0.24)';
        c.lineWidth = Math.max(1.5, w * 0.03);
        c.beginPath();
        c.moveTo(cx, y + h * 0.12);
        c.lineTo(x + w * 0.88, cy);
        c.lineTo(cx, y + h * 0.88);
        c.lineTo(x + w * 0.12, cy);
        c.closePath();
        c.stroke();
        break;
      }
      case 'Special': {
        // Soft inner sparkle radial gradient
        const sg = c.createRadialGradient(cx, y + h * 0.28, w * 0.04, cx, cy, w * 0.65);
        sg.addColorStop(0, 'rgba(255, 245, 190, 0.42)');
        sg.addColorStop(1, 'rgba(255, 200, 60, 0)');
        c.fillStyle = sg;
        c.fillRect(x, y, w, h);
        break;
      }
      case 'Boss': {
        // Deep armored vignette + inner energy core
        const bg = c.createRadialGradient(cx, cy, w * 0.06, cx, cy, w * 0.65);
        bg.addColorStop(0, 'rgba(255, 220, 140, 0.30)');
        bg.addColorStop(0.65, 'rgba(16, 4, 34, 0.18)');
        bg.addColorStop(1, 'rgba(8, 2, 20, 0.48)');
        c.fillStyle = bg;
        c.fillRect(x, y, w, h);
        break;
      }
      default:
        break;
    }

    // 4. Glossy glass-candy top specular highlight
    const gloss = c.createLinearGradient(x, y, x, y + h * 0.46);
    gloss.addColorStop(0, 'rgba(255, 255, 255, 0.44)');
    gloss.addColorStop(0.65, 'rgba(255, 255, 255, 0.12)');
    gloss.addColorStop(1, 'rgba(255, 255, 255, 0.02)');
    c.fillStyle = gloss;
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(x + w, y);
    c.lineTo(x + w, y + h * 0.34);
    c.quadraticCurveTo(cx, y + h * 0.50, x, y + h * 0.34);
    c.closePath();
    c.fill();

    // 5. Inner bottom depth shadow crescent
    const bot = c.createLinearGradient(x, y + h * 0.62, x, y + h);
    bot.addColorStop(0, 'rgba(10, 4, 30, 0)');
    bot.addColorStop(1, 'rgba(10, 4, 30, 0.30)');
    c.fillStyle = bot;
    c.fillRect(x, y + h * 0.62, w, h * 0.38);

    c.restore();

    // 6. Outer / inner crisp rims (outside clip so edges stay sharp)
    if (def.family === 'Special') {
      rr(c, x + 1, y + 1, w - 2, h - 2, r);
      c.strokeStyle = '#ffe07a';
      c.lineWidth = Math.max(2, w * 0.045);
      c.stroke();
    } else if (def.family === 'Boss') {
      rr(c, x, y, w, h, r);
      c.strokeStyle = 'rgba(22, 8, 42, 0.85)';
      c.lineWidth = Math.max(2.5, w * 0.055);
      c.stroke();
      rr(c, x + w * 0.04, y + h * 0.04, w * 0.92, h * 0.92, Math.max(3, r * 0.8));
      c.strokeStyle = '#ffd666';
      c.lineWidth = Math.max(1.5, w * 0.032);
      c.stroke();
      // Small crown notch accent at top-center
      const nw = w * 0.28, nh = h * 0.11;
      c.fillStyle = '#ffe07a';
      c.beginPath();
      c.moveTo(cx - nw * 0.5, y + 1);
      c.lineTo(cx - nw * 0.32, y + nh);
      c.lineTo(cx, y + 1);
      c.lineTo(cx + nw * 0.32, y + nh);
      c.lineTo(cx + nw * 0.5, y + 1);
      c.closePath();
      c.fill();
    } else if (def.family === 'Reflector') {
      rr(c, x + 0.75, y + 0.75, w - 1.5, h - 1.5, r);
      c.strokeStyle = 'rgba(235, 246, 255, 0.88)';
      c.lineWidth = Math.max(1.5, w * 0.032);
      c.stroke();
    } else {
      rr(c, x + 0.75, y + 0.75, w - 1.5, h - 1.5, r);
      c.strokeStyle = 'rgba(255, 255, 255, 0.45)';
      c.lineWidth = Math.max(1, w * 0.024);
      c.stroke();
    }

    // 7. Crisp single-pass white glyph with subtle recessed shadow
    c.save();
    c.translate(cx, cy - h * 0.02);
    drawIconV2(c, def.icon, Math.min(w, h) * 0.33, 0, def.id);
    c.restore();
  },

  bakeBall(c, ballType, rPx, halfSize) {
    const col = ballType.color || '#ffd23f';
    c.save();
    c.translate(halfSize, halfSize);

    // Pre-baked soft additive halo (zero shadowBlur at runtime)
    const haloR = rPx * 2.1;
    const hg = c.createRadialGradient(0, 0, rPx * 0.5, 0, 0, haloR);
    hg.addColorStop(0, col);
    hg.addColorStop(0.45, shadeHex(col, 0.9).replace('rgb(', 'rgba(').replace(')', ',0.38)'));
    hg.addColorStop(1, 'rgba(0,0,0,0)');
    c.globalAlpha = 0.85;
    c.fillStyle = hg;
    c.beginPath();
    c.arc(0, 0, haloR, 0, Math.PI * 2);
    c.fill();
    c.globalAlpha = 1;

    // Vivid glass sphere body
    const bg = c.createRadialGradient(-rPx * 0.32, -rPx * 0.34, rPx * 0.08, 0, 0, rPx);
    bg.addColorStop(0, '#ffffff');
    bg.addColorStop(0.32, shadeHex(col, 1.35));
    bg.addColorStop(0.75, col);
    bg.addColorStop(1, shadeHex(col, 0.42));
    c.fillStyle = bg;
    c.beginPath();
    c.arc(0, 0, rPx, 0, Math.PI * 2);
    c.fill();

    // Crisp rim highlight
    c.strokeStyle = 'rgba(255, 255, 255, 0.72)';
    c.lineWidth = Math.max(1, rPx * 0.14);
    c.stroke();

    // Specular jewel dot
    c.fillStyle = 'rgba(255, 255, 255, 0.92)';
    c.beginPath();
    c.arc(-rPx * 0.3, -rPx * 0.32, Math.max(1, rPx * 0.24), 0, Math.PI * 2);
    c.fill();

    c.restore();
  },

  paintBackdrop(c, view, arena, opts = {}) {
    const isInvasion = opts?.theme === 'invasion';
    const bgOverride = opts?.bgOverride;
    c.save();
    c.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
    c.clearRect(0, 0, view.w, view.h);

    // Rich deep cosmic twilight gradient
    const bg = c.createLinearGradient(0, 0, 0, view.h);
    if (isInvasion) {
      bg.addColorStop(0, '#240928');
      bg.addColorStop(0.55, '#130624');
      bg.addColorStop(1, '#080316');
    } else {
      bg.addColorStop(0, '#160b38');
      bg.addColorStop(0.55, '#0c0724');
      bg.addColorStop(1, '#070416');
    }
    c.fillStyle = bg;
    c.fillRect(0, 0, view.w, view.h);

    // Blend Invasion AssetGen cosmic rift backdrop when available
    if (isInvasion && bgOverride && bgOverride.complete && bgOverride.naturalWidth) {
      const s = Math.max(view.w / bgOverride.naturalWidth, view.h / bgOverride.naturalHeight);
      c.save();
      c.globalAlpha = 0.62;
      c.drawImage(
        bgOverride,
        (view.w - bgOverride.naturalWidth * s) / 2,
        (view.h - bgOverride.naturalHeight * s) / 2,
        bgOverride.naturalWidth * s,
        bgOverride.naturalHeight * s,
      );
      c.restore();
      c.fillStyle = 'rgba(10, 4, 24, 0.42)';
      c.fillRect(0, 0, view.w, view.h);
    }

    // Subtle radial spotlight behind the playfield
    const spotR = Math.max(view.w, view.h) * 0.65;
    const spot = c.createRadialGradient(view.w * 0.5, view.h * 0.36, 10, view.w * 0.5, view.h * 0.36, spotR);
    spot.addColorStop(0, 'rgba(98, 66, 210, 0.24)');
    spot.addColorStop(0.55, 'rgba(40, 20, 100, 0.08)');
    spot.addColorStop(1, 'rgba(5, 2, 18, 0.38)');
    c.fillStyle = spot;
    c.fillRect(0, 0, view.w, view.h);

    // Deterministic soft bokeh orbs
    const minDim = Math.min(view.w, view.h);
    for (const orb of BOKEH_ORBS) {
      const ox = orb.x * view.w;
      const oy = orb.y * view.h;
      const or = orb.r * minDim;
      const og = c.createRadialGradient(ox, oy, 2, ox, oy, or);
      og.addColorStop(0, orb.c);
      og.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = og;
      c.beginPath();
      c.arc(ox, oy, or, 0, Math.PI * 2);
      c.fill();
    }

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

    // Exterior frosted dark frame with ultra-fine diagonal hatch
    c.save();
    c.beginPath();
    c.rect(0, 0, FIELD_W, FIELD_H);
    traceClosed();
    c.fillStyle = 'rgba(8, 5, 24, 0.72)';
    c.fill('evenodd');
    c.clip('evenodd');
    c.strokeStyle = 'rgba(155, 130, 255, 0.06)';
    c.lineWidth = 1.5;
    c.beginPath();
    for (let d = -FIELD_H; d < FIELD_W + FIELD_H; d += 22) {
      c.moveTo(d, 0);
      c.lineTo(d + FIELD_H, FIELD_H);
    }
    c.stroke();
    c.restore();

    // Arena interior translucent glass fill + crisp grid dots + drain strip
    c.save();
    c.beginPath();
    traceClosed();
    c.fillStyle = 'rgba(14, 9, 40, 0.42)';
    c.fill();
    c.clip();

    c.fillStyle = 'rgba(195, 205, 255, 0.12)';
    for (let cx = 1; cx < FIELD_W; cx += CELL) {
      for (let cy = GRID_TOP; cy < FIELD_H; cy += CELL) {
        c.fillRect(cx - 1.5, cy - 1.5, 3, 3);
      }
    }

    const dg = c.createLinearGradient(0, FIELD_H - 30, 0, FIELD_H);
    dg.addColorStop(0, 'rgba(255, 70, 130, 0)');
    dg.addColorStop(1, 'rgba(255, 70, 130, 0.30)');
    c.fillStyle = dg;
    c.fillRect(arena.drainLeft, FIELD_H - 30, Math.max(0, arena.drainRight - arena.drainLeft), 30);
    c.restore();

    // Luminous cyan-violet arena border (baked glow on static layer)
    c.save();
    c.lineJoin = 'round';
    c.lineCap = 'round';
    const borderGrad = c.createLinearGradient(0, 0, FIELD_W, FIELD_H);
    if (isInvasion) {
      borderGrad.addColorStop(0, 'rgba(255, 106, 157, 0.94)');
      borderGrad.addColorStop(0.5, 'rgba(180, 120, 255, 0.94)');
      borderGrad.addColorStop(1, 'rgba(92, 225, 255, 0.92)');
    } else {
      borderGrad.addColorStop(0, 'rgba(110, 232, 255, 0.92)');
      borderGrad.addColorStop(0.5, 'rgba(176, 132, 255, 0.92)');
      borderGrad.addColorStop(1, 'rgba(255, 118, 198, 0.85)');
    }

    c.beginPath();
    traceOpen();
    c.strokeStyle = 'rgba(140, 190, 255, 0.32)';
    c.lineWidth = 8;
    c.shadowColor = '#7e8fff';
    c.shadowBlur = 16;
    c.stroke();
    c.shadowBlur = 0;

    c.beginPath();
    traceOpen();
    c.strokeStyle = borderGrad;
    c.lineWidth = 3;
    c.stroke();

    c.fillStyle = 'rgba(235, 245, 255, 0.9)';
    for (let i = 1; i < pts.length - 1; i++) {
      c.beginPath();
      c.arc(pts[i][0], pts[i][1], 3.2, 0, Math.PI * 2);
      c.fill();
    }
    c.restore();
    c.restore();
  },

  drawShooterV2(c, recoilPx, angleRad, aiming, t, extra = {}) {
    drawSingularityLauncher(c, {
      angleRad,
      recoilPx,
      aiming,
      t,
      ...extra,
    });
  },
};
