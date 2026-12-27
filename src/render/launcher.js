// BALLLLLLLS! — Option #5: Singularity Sling bottom-docked animated launcher.
// Pure Canvas 2D renderer + pure queue layout helper (unit-testable in Node).
// Coordinates are local to (SHOOTER.x, SHOOTER.y) = (360, 932), where the bottom
// edge of the playfield sits at y = +68 (FIELD_H - SHOOTER.y).

import { BALL_MAP } from '../balls.js';
import { rr } from './icons.js';

const DOCK_BOTTOM_Y = 68;
const DOCK_LANES_X = [56, 76, 96, 116];
const DOCK_LANE_STEP = 20;
const _queueBadgeW = new Map();
export { DOCK_BOTTOM_Y };

const ballDisplayRadius = (typeId) => {
  switch (typeId) {
    case 'swarm': return 5.6;
    case 'heavy': return 9.2;
    case 'explosive': return 7.8;
    default: return 7.2;
  }
};

// Pure layout helper mapping sim.spawnQueue to the chambered ball + up to 8
// upcoming balls seated along two symmetric bottom-dock magnetic rails.
// dockSlide ∈ [0, 1] eases each ball smoothly inward from its prior lane.
export function computeLauncherQueue(spawnQueue, dockSlide = 0) {
  const q = Array.isArray(spawnQueue) ? spawnQueue : [];
  if (!q.length) return { chambered: null, dockSlots: [] };

  const slide = Math.max(0, Math.min(1, Number(dockSlide) || 0));
  const ease = slide * slide; // smooth inward settle toward 0
  const chambered = q[0];
  const dockSlots = [];
  const limit = Math.min(q.length - 1, 8);

  for (let i = 0; i < limit; i++) {
    const typeId = q[i + 1];
    const side = i % 2 === 0 ? -1 : 1; // alternate left / right rails
    const lane = Math.floor(i / 2);    // 0..3 (inner -> outer)
    const baseAbsX = DOCK_LANES_X[lane];
    const x = side * (baseAbsX + ease * DOCK_LANE_STEP);
    const baseY = 50 + lane * 1.0;
    const y = baseY + ease * 1.1;
    dockSlots.push({
      typeId,
      side,
      lane,
      index: i + 1,
      x,
      y,
      r: ballDisplayRadius(typeId),
    });
  }
  return { chambered, dockSlots };
}

function drawRailBall(c, typeId, x, y, r, skin, renderCache, pxScale) {
  const bt = BALL_MAP[typeId] || BALL_MAP.standard;
  if (renderCache && skin) {
    const spr = renderCache.ballSprite(skin, bt, r * pxScale);
    const halfLog = spr.halfSize / pxScale;
    c.drawImage(spr.canvas, x - halfLog, y - halfLog, halfLog * 2, halfLog * 2);
  } else {
    const g = c.createRadialGradient(x - r * 0.25, y - r * 0.25, 1, x, y, r);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.55, bt.color);
    g.addColorStop(1, '#1a0c38');
    c.fillStyle = g;
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.fill();
  }
}

function tracePlasmaArc(c, x1, y1, x2, y2, amp, seed) {
  const segs = 6;
  c.beginPath();
  c.moveTo(x1, y1);
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  for (let i = 1; i < segs; i++) {
    const u = i / segs;
    const h = Math.sin(seed * 12.9898 + i * 78.233) * 43758.5453;
    const jitter = (h - Math.floor(h)) * 2 - 1;
    const envelope = Math.sin(u * Math.PI);
    const px = x1 + dx * u + nx * jitter * amp * envelope;
    const py = y1 + dy * u + ny * jitter * amp * envelope;
    c.lineTo(px, py);
  }
  c.lineTo(x2, y2);
}

function drawStaticPincerArm(c, side) {
  // Main curved metallic claw silhouette
  c.beginPath();
  c.moveTo(side * -3, 10);
  c.quadraticCurveTo(side * 16, 4, side * 20, -14);
  c.quadraticCurveTo(side * 21, -34, side * 4, -50);
  c.lineTo(side * -5, -49);
  c.quadraticCurveTo(side * 7, -33, side * 7, -14);
  c.quadraticCurveTo(side * 5, -1, side * -6, 6);
  c.closePath();

  const armG = c.createLinearGradient(side * -6, 0, side * 20, -28);
  armG.addColorStop(0, '#1e2038');
  armG.addColorStop(0.5, '#59618a');
  armG.addColorStop(1, '#252946');
  c.fillStyle = armG;
  c.fill();
  c.strokeStyle = 'rgba(205, 224, 255, 0.72)';
  c.lineWidth = 1.6;
  c.stroke();

  // Neon violet armored inlay stripe along outer curve
  c.beginPath();
  c.moveTo(side * 10, -2);
  c.quadraticCurveTo(side * 16, -15, side * 11, -34);
  c.strokeStyle = '#926dff';
  c.lineWidth = 3.2;
  c.lineCap = 'round';
  c.stroke();

  // Specular outer edge highlight
  c.beginPath();
  c.moveTo(side * 15, -6);
  c.quadraticCurveTo(side * 20, -22, side * 7, -45);
  c.strokeStyle = 'rgba(220, 240, 255, 0.45)';
  c.lineWidth = 1.2;
  c.stroke();

  // Shoulder hinge pin
  c.beginPath();
  c.arc(0, 0, 5.2, 0, Math.PI * 2);
  c.fillStyle = '#33395c';
  c.fill();
  c.strokeStyle = '#d4b15c';
  c.lineWidth = 1.5;
  c.stroke();

  // Elbow armor plate & cyan rivet
  c.beginPath();
  c.arc(side * 14, -18, 3.6, 0, Math.PI * 2);
  c.fillStyle = '#202440';
  c.fill();
  c.strokeStyle = 'rgba(130, 230, 255, 0.8)';
  c.lineWidth = 1.2;
  c.stroke();
}

function drawStaticYoke(c) {
  c.beginPath();
  c.moveTo(-22, 6);
  c.quadraticCurveTo(-18, 20, 0, 20);
  c.quadraticCurveTo(18, 20, 22, 6);
  c.lineTo(14, -1);
  c.quadraticCurveTo(0, 8, -14, -1);
  c.closePath();
  const yokeG = c.createLinearGradient(0, -2, 0, 20);
  yokeG.addColorStop(0, '#444a72');
  yokeG.addColorStop(1, '#1a1d35');
  c.fillStyle = yokeG;
  c.fill();
  c.strokeStyle = 'rgba(180, 198, 255, 0.5)';
  c.lineWidth = 1.4;
  c.stroke();
}

function drawPincerArm(c, side, flex, glowColor, lowQuality, renderCache, pxScale) {
  c.save();
  // Pivot at shoulder socket (±20, +6); positive flex flares tip outward.
  c.translate(side * 20, 6);
  c.rotate(side * flex);

  if (renderCache && typeof renderCache.launcherPartCanvas === 'function') {
    const x0 = side < 0 ? -24 : -10;
    const part = renderCache.launcherPartCanvas(
      side < 0 ? 'arm-l' : 'arm-r',
      x0, -54, 34, 68, pxScale,
      (gc) => drawStaticPincerArm(gc, side),
    );
    c.drawImage(part.canvas, part.x0, part.y0, part.w, part.h);
  } else {
    drawStaticPincerArm(c, side);
  }

  // Emitter clamp tip at inward face near (side * -1, -48)
  if (!lowQuality) {
    c.save();
    c.globalAlpha = 0.34;
    c.beginPath();
    c.arc(side * -1, -48, 9.5, 0, Math.PI * 2);
    c.fillStyle = glowColor;
    c.fill();
    c.restore();
  }
  c.beginPath();
  c.arc(side * -1, -48, 4.4, 0, Math.PI * 2);
  c.fillStyle = glowColor;
  c.fill();

  c.beginPath();
  c.arc(side * -1, -48, 2.2, 0, Math.PI * 2);
  c.fillStyle = '#ffffff';
  c.fill();

  c.restore();
}

function drawStaticDockGeometry(c) {
  // Beveled wing trays flush to bottom edge (x: -128..+128, y: 44..68)
  c.beginPath();
  c.moveTo(-128, DOCK_BOTTOM_Y);
  c.lineTo(-118, 45);
  c.lineTo(-56, 44);
  c.lineTo(-46, 36);
  c.lineTo(46, 36);
  c.lineTo(56, 44);
  c.lineTo(118, 45);
  c.lineTo(128, DOCK_BOTTOM_Y);
  c.closePath();

  const plinthG = c.createLinearGradient(0, 36, 0, DOCK_BOTTOM_Y);
  plinthG.addColorStop(0, '#3a3f66');
  plinthG.addColorStop(0.45, '#1e213b');
  plinthG.addColorStop(1, '#0e0f21');
  c.fillStyle = plinthG;
  c.fill();
  c.strokeStyle = 'rgba(195, 215, 255, 0.5)';
  c.lineWidth = 1.6;
  c.stroke();

  // Gold accent bevel plates (matching #5 concept base trim)
  c.strokeStyle = 'rgba(232, 188, 92, 0.85)';
  c.lineWidth = 2;
  c.beginPath();
  c.moveTo(-122, DOCK_BOTTOM_Y - 2);
  c.lineTo(-114, 48);
  c.lineTo(-58, 47);
  c.moveTo(122, DOCK_BOTTOM_Y - 2);
  c.lineTo(114, 48);
  c.lineTo(58, 47);
  c.stroke();

  // Left & right recessed magnetic feed troughs
  for (const side of [-1, 1]) {
    const tx = side < 0 ? -122 : 48;
    rr(c, tx, 45, 74, 15, 6);
    c.fillStyle = 'rgba(7, 5, 20, 0.82)';
    c.fill();
    c.strokeStyle = 'rgba(92, 225, 255, 0.22)';
    c.lineWidth = 1;
    c.stroke();
  }

  // Central dock pedestal seam & gold trim collar
  rr(c, -40, 36, 80, 32, 6);
  const pedG = c.createLinearGradient(-40, 0, 40, 0);
  pedG.addColorStop(0, '#1a1d36');
  pedG.addColorStop(0.5, '#434973');
  pedG.addColorStop(1, '#1a1d36');
  c.fillStyle = pedG;
  c.fill();
  c.strokeStyle = 'rgba(232, 188, 92, 0.75)';
  c.lineWidth = 1.6;
  c.stroke();

  // Machined swivel neck rising from dock pedestal (y = 38) to hub (y = 0)
  const neckG = c.createLinearGradient(-15, 0, 15, 0);
  neckG.addColorStop(0, '#181a30');
  neckG.addColorStop(0.5, '#525882');
  neckG.addColorStop(1, '#181a30');
  rr(c, -13, 14, 26, 26, 5);
  c.fillStyle = neckG;
  c.fill();
  c.strokeStyle = 'rgba(200, 218, 255, 0.45)';
  c.lineWidth = 1.4;
  c.stroke();

  // Fixed circular turret bearing collar centered at (0, 0)
  c.beginPath();
  c.arc(0, 0, 25, 0, Math.PI * 2);
  const collarG = c.createRadialGradient(-6, -6, 4, 0, 0, 26);
  collarG.addColorStop(0, '#4e557d');
  collarG.addColorStop(0.7, '#222642');
  collarG.addColorStop(1, '#111226');
  c.fillStyle = collarG;
  c.fill();
  c.strokeStyle = 'rgba(218, 232, 255, 0.55)';
  c.lineWidth = 1.6;
  c.stroke();

  // Bearing notches (8 machined ticks)
  c.strokeStyle = 'rgba(232, 188, 92, 0.6)';
  c.lineWidth = 2;
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    c.beginPath();
    c.moveTo(Math.cos(a) * 20, Math.sin(a) * 20);
    c.lineTo(Math.cos(a) * 24, Math.sin(a) * 24);
    c.stroke();
  }
}

export function drawSingularityLauncher(c, state = {}) {
  const {
    angleRad = 0,
    recoilPx = 0,
    launchPulse = 0,
    aimCharge = 0,
    dockSlide = 0,
    aiming = true,
    firing = false,
    t = 0,
    spawnQueue = null,
    lastBallColor = '#5ce1ff',
    skin = null,
    renderCache = null,
    pxScale = 1,
    qualityTier = 0,
  } = state;

  const lowQuality = qualityTier >= 2;
  const { chambered, dockSlots } = computeLauncherQueue(spawnQueue, dockSlide);
  const hasBall = chambered != null;
  const chamberDef = hasBall ? (BALL_MAP[chambered] || BALL_MAP.standard) : null;
  const energyColor = hasBall ? chamberDef.color : (firing ? lastBallColor : '#6d4aff');
  const arcColor = launchPulse > 0.15 ? lastBallColor : '#5ce1ff';
  const pulse = Math.max(0, Math.min(1, launchPulse));
  const charge = Math.max(0, Math.min(1, aimCharge));
  const activePower = hasBall ? (aiming ? 1 : firing ? 1.15 : 0.7) : (firing ? 0.55 : 0.28);

  // ================= 1. FIXED BOTTOM ANCHOR DOCK =================
  // Soft seam under-glow along the bottom edge (y = +68)
  if (!lowQuality) {
    if (renderCache && typeof renderCache.dotSprite === 'function') {
      const spr = renderCache.dotSprite('#5ce1ff');
      c.save();
      c.globalAlpha = 0.22 + 0.16 * pulse;
      c.drawImage(spr, -140, DOCK_BOTTOM_Y - 26, 280, 52);
      c.restore();
    } else {
      const seamG = c.createRadialGradient(0, DOCK_BOTTOM_Y, 12, 0, DOCK_BOTTOM_Y, 140);
      seamG.addColorStop(0, `rgba(92, 225, 255, ${(0.18 + 0.14 * pulse).toFixed(3)})`);
      seamG.addColorStop(0.55, 'rgba(116, 76, 255, 0.11)');
      seamG.addColorStop(1, 'rgba(116, 76, 255, 0)');
      c.fillStyle = seamG;
      c.beginPath();
      c.ellipse(0, DOCK_BOTTOM_Y, 140, 26, 0, Math.PI, 0, false);
      c.fill();
    }
  }

  // Cached static dock plinth + pedestal + swivel neck + bearing collar
  if (renderCache && typeof renderCache.launcherDockCanvas === 'function') {
    const dock = renderCache.launcherDockCanvas(pxScale, drawStaticDockGeometry);
    c.drawImage(dock.canvas, dock.x0, dock.y0, dock.w, dock.h);
  } else {
    drawStaticDockGeometry(c);
  }

  // Faint magnetic conduit glow lines feeding innermost queued balls to center
  c.strokeStyle = `rgba(92, 225, 255, ${(0.28 + 0.35 * pulse).toFixed(3)})`;
  c.lineWidth = 2;
  c.beginPath();
  c.moveTo(-48, 52);
  c.lineTo(-18, 44);
  c.moveTo(48, 52);
  c.lineTo(18, 44);
  c.stroke();

  // Vertical power-flow slot on pedestal
  const slotG = c.createLinearGradient(0, 40, 0, DOCK_BOTTOM_Y - 2);
  slotG.addColorStop(0, energyColor);
  slotG.addColorStop(1, 'rgba(109, 74, 255, 0.3)');
  rr(c, -4, 41, 8, 22, 4);
  c.fillStyle = slotG;
  c.fill();

  // Draw correct upcoming ball sprites along the left/right magnetic rails
  for (const slot of dockSlots) {
    const bob = aiming ? Math.sin(t * 3.1 + slot.index * 0.9) * 1.4 : 0;
    const by = slot.y + bob;
    c.save();
    if (!lowQuality && slot.lane === 0) {
      c.globalAlpha = 0.25;
      c.fillStyle = (BALL_MAP[slot.typeId] || BALL_MAP.standard).color;
      c.beginPath();
      c.arc(slot.x, by, slot.r + 3.2, 0, Math.PI * 2);
      c.fill();
      c.globalAlpha = 1;
    }
    drawRailBall(c, slot.typeId, slot.x, by, slot.r, skin, renderCache, pxScale);
    c.restore();
  }

  // Queue count badge on pedestal when more than 9 balls remain
  const totalQ = Array.isArray(spawnQueue) ? spawnQueue.length : 0;
  if (totalQ > 9) {
    const txt = `+${totalQ - 9}`;
    c.font = '800 10px system-ui, sans-serif';
    let tw = _queueBadgeW.get(txt);
    if (tw === undefined) {
      tw = Math.ceil(c.measureText(txt).width + 10);
      if (_queueBadgeW.size > 64) _queueBadgeW.clear();
      _queueBadgeW.set(txt, tw);
    }
    rr(c, -tw / 2, 43, tw, 15, 7.5);
    c.fillStyle = 'rgba(8, 5, 24, 0.9)';
    c.fill();
    c.strokeStyle = 'rgba(92, 225, 255, 0.65)';
    c.lineWidth = 1;
    c.stroke();
    c.fillStyle = '#e8f8ff';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(txt, 0, 50.5);
    c.textBaseline = 'alphabetic';
  }

  // Inner violet power ring reacting to aim & launch
  const ringAlpha = Math.min(1, 0.45 + 0.25 * Math.sin(t * 3.4) + 0.35 * charge + 0.45 * pulse);
  c.beginPath();
  c.arc(0, 0, 19.5, 0, Math.PI * 2);
  c.strokeStyle = `rgba(148, 108, 255, ${ringAlpha.toFixed(3)})`;
  c.lineWidth = 2.6;
  c.stroke();

  // ================= 2. ROTATING SINGULARITY SLING HEAD =================
  c.save();
  c.rotate(angleRad);
  c.translate(0, recoilPx * 0.55);

  // Rear swivel yoke connecting shoulders (stays strictly within y <= +20)
  if (renderCache && typeof renderCache.launcherPartCanvas === 'function') {
    const yoke = renderCache.launcherPartCanvas('yoke', -26, -6, 52, 30, pxScale, drawStaticYoke);
    c.drawImage(yoke.canvas, yoke.x0, yoke.y0, yoke.w, yoke.h);
  } else {
    drawStaticYoke(c);
  }

  // Twin articulated pincer arms (subtle breath + aim tension + recoil flare)
  const flex = (hasBall ? Math.sin(t * 2.4) * 0.018 : 0) - 0.04 * charge + 0.11 * pulse;
  drawPincerArm(c, -1, flex, arcColor, lowQuality, renderCache, pxScale);
  drawPincerArm(c, 1, flex, arcColor, lowQuality, renderCache, pxScale);

  // ---- Swirling Miniature Black Hole Core (centered at 0, -6) ----
  const coreY = -6;
  const spinRate = 1.8 + charge * 2.6 + (firing ? 2.2 : 0) + pulse * 4;
  const eventR = (12.2 + 0.5 * Math.sin(t * 5) - 2.2 * pulse) * (hasBall ? 1 : 0.85);

  // Outer gravitational aura tinted by the chambered ball
  if (!lowQuality) {
    if (renderCache && typeof renderCache.dotSprite === 'function') {
      const auraSpr = renderCache.dotSprite(energyColor);
      c.save();
      c.globalAlpha = Math.min(0.65, 0.36 * activePower);
      c.drawImage(auraSpr, -34, coreY - 34, 68, 68);
      c.restore();
    } else {
      const auraG = c.createRadialGradient(0, coreY, 4, 0, coreY, 34);
      auraG.addColorStop(0, `${energyColor}66`);
      auraG.addColorStop(0.45, `rgba(128, 72, 255, ${(0.28 * activePower).toFixed(3)})`);
      auraG.addColorStop(1, 'rgba(128, 72, 255, 0)');
      c.fillStyle = auraG;
      c.beginPath();
      c.arc(0, coreY, 34, 0, Math.PI * 2);
      c.fill();
    }
  }

  // Counter-rotating tilted accretion ellipses
  c.save();
  c.translate(0, coreY);

  c.save();
  c.rotate(t * spinRate * 0.45);
  c.strokeStyle = 'rgba(168, 120, 255, 0.82)';
  c.lineWidth = 2.6;
  c.beginPath();
  c.ellipse(0, 0, 20, 9.5, 0, 0, Math.PI * 2);
  c.stroke();
  c.restore();

  c.save();
  c.rotate(-t * spinRate * 0.7 + 0.9);
  c.strokeStyle = energyColor;
  c.globalAlpha = 0.75;
  c.lineWidth = 2;
  c.beginPath();
  c.ellipse(0, 0, 17.5, 7.5, 0, 0, Math.PI * 2);
  c.stroke();
  c.restore();

  // Deep obsidian event horizon sphere
  c.beginPath();
  c.arc(0, 0, Math.max(6, eventR), 0, Math.PI * 2);
  c.fillStyle = '#070314';
  c.fill();
  c.strokeStyle = hasBall ? '#dce8ff' : 'rgba(160, 130, 255, 0.45)';
  c.lineWidth = 1.6;
  c.stroke();

  // Actual chambered next ball nested inside the singularity
  if (hasBall) {
    const slideScale = 1 - 0.35 * Math.max(0, Math.min(1, dockSlide));
    const br = ballDisplayRadius(chambered) * 1.15 * slideScale;
    if (chamberDef.explodeOnHit && !lowQuality) {
      c.beginPath();
      c.arc(0, 0, br + 4.5 + Math.sin(t * 10) * 1.8, 0, Math.PI * 2);
      c.strokeStyle = 'rgba(255, 56, 96, 0.8)';
      c.lineWidth = 1.8;
      c.stroke();
    }
    drawRailBall(c, chambered, 0, 0, br, skin, renderCache, pxScale);
  }
  c.restore();

  // ---- Crackling Plasma Arcs bridging the pincer tips ----
  if (hasBall || firing || pulse > 0.05) {
    const tipSpread = 19 + Math.sin(flex) * 48;
    const tipY = -42 + Math.abs(flex) * 12;
    const seed = Math.floor(t * 24);
    const arcAlpha = Math.min(1, (hasBall ? 0.88 : 0.4) + pulse * 0.4);
    const amp = 6 + charge * 4 + pulse * 9;

    c.save();
    c.lineCap = 'round';
    c.lineJoin = 'round';
    tracePlasmaArc(c, -tipSpread, tipY, tipSpread, tipY, amp, seed);
    if (!lowQuality) {
      c.globalAlpha = arcAlpha * 0.28;
      c.strokeStyle = arcColor;
      c.lineWidth = 8 + pulse * 3;
      c.stroke();
      c.globalAlpha = arcAlpha * 0.85;
      c.strokeStyle = arcColor;
      c.lineWidth = 3.6 + pulse * 1.6;
      c.stroke();
    }
    c.globalAlpha = arcAlpha;
    c.strokeStyle = '#ecfdff';
    c.lineWidth = 1.6 + pulse * 0.9;
    c.stroke();

    // Secondary dramatic twin arc on launch pulse or active aim turn
    if (!lowQuality && (pulse > 0.1 || charge > 0.25)) {
      c.globalAlpha = Math.min(0.85, Math.max(pulse, charge * 0.7));
      c.strokeStyle = energyColor;
      c.lineWidth = 1.8;
      tracePlasmaArc(c, -tipSpread, tipY + 1, tipSpread, tipY + 1, amp * 1.35, seed + 17);
      c.stroke();
    }
    c.restore();
  }

  c.restore();
}
