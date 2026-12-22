// Shared vector primitives and block icon painters for Classic and V2 skins.

export function rr(c, x, y, w, h, r) {
  const rad = Math.min(r, Math.max(0, w / 2), Math.max(0, h / 2));
  c.beginPath();
  c.moveTo(x + rad, y);
  c.arcTo(x + w, y, x + w, y + h, rad);
  c.arcTo(x + w, y + h, x, y + h, rad);
  c.arcTo(x, y + h, x, y, rad);
  c.arcTo(x, y, x + w, y, rad);
  c.closePath();
}

export function poly(c, pts) {
  c.beginPath();
  c.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) c.lineTo(pts[i][0], pts[i][1]);
  c.closePath();
}

export function star5(c, rOuter, rInner) {
  c.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? rInner : rOuter;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    i ? c.lineTo(x, y) : c.moveTo(x, y);
  }
  c.closePath();
}

export function hexToRgb(hex) {
  const h = (hex || '#ffffff').replace('#', '');
  const full = h.length === 3 ? h.split('').map(ch => ch + ch).join('') : h;
  return {
    r: parseInt(full.slice(0, 2), 16) || 0,
    g: parseInt(full.slice(2, 4), 16) || 0,
    b: parseInt(full.slice(4, 6), 16) || 0,
  };
}

export function hexLuminance(hex) {
  const { r, g, b } = hexToRgb(hex);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

export function shadeHex(hex, factor = 1) {
  const { r, g, b } = hexToRgb(hex);
  const clamp255 = v => Math.max(0, Math.min(255, Math.round(v)));
  if (factor >= 1) {
    const t = Math.min(1, factor - 1);
    return `rgb(${clamp255(r + (255 - r) * t)},${clamp255(g + (255 - g) * t)},${clamp255(b + (255 - b) * t)})`;
  }
  return `rgb(${clamp255(r * factor)},${clamp255(g * factor)},${clamp255(b * factor)})`;
}

function paintIconGeometry(c, icon, s, time, seed, P, line, circle, arrow) {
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

// Classic icon painter: thin halo pass under a crisp ink pass (light ink on dark tiles, dark ink on light tiles).
export function drawIcon(c, icon, s, time = 0, seed = 0, lightInk = false) {
  const halo = lightInk ? 'rgba(16,6,36,0.55)' : 'rgba(255,255,255,0.85)';
  const ink = lightInk ? 'rgba(255,255,255,0.95)' : 'rgba(26,12,48,0.82)';
  const P = (fn, fill = false) => {
    for (const [style, lw] of [[halo, s * 0.23], [ink, s * 0.15]]) {
      c.strokeStyle = style;
      c.fillStyle = style;
      c.lineWidth = lw;
      c.lineJoin = 'round';
      c.lineCap = 'round';
      c.beginPath();
      fn();
      c.stroke();
      if (fill) c.fill();
    }
  };
  const line = (x1, y1, x2, y2) => P(() => { c.moveTo(x1 * s, y1 * s); c.lineTo(x2 * s, y2 * s); });
  const circle = (r, fill = false) => P(() => c.arc(0, 0, r * s, 0, Math.PI * 2), fill);
  const arrow = (deg, len = 0.62) => {
    const a = (deg * Math.PI) / 180, dx = Math.sin(a), dy = -Math.cos(a);
    P(() => {
      c.moveTo(-dx * len * 0.5 * s, -dy * len * 0.5 * s);
      c.lineTo(dx * len * 0.5 * s, dy * len * 0.5 * s);
      const px = -dy, py = dx;
      c.moveTo(dx * len * 0.5 * s, dy * len * 0.5 * s);
      c.lineTo((dx * len * 0.5 - px * 0.22) * s, (dy * len * 0.5 - py * 0.22) * s);
      c.moveTo(dx * len * 0.5 * s, dy * len * 0.5 * s);
      c.lineTo((dx * len * 0.5 + px * 0.22) * s, (dy * len * 0.5 + py * 0.22) * s);
    });
  };
  paintIconGeometry(c, icon, s, time, seed, P, line, circle, arrow);
}

// V2 icon painter: single subtle dark recess offset + crisp pure white glyph (no blobby double halo).
export function drawIconV2(c, icon, s, time = 0, seed = 0) {
  const P = (fn, fill = false) => {
    c.lineJoin = 'round';
    c.lineCap = 'round';
    c.lineWidth = s * 0.14;
    // Recessed shadow pass
    c.save();
    c.translate(0, s * 0.08);
    c.strokeStyle = 'rgba(10, 4, 28, 0.42)';
    c.fillStyle = 'rgba(10, 4, 28, 0.42)';
    c.beginPath();
    fn();
    c.stroke();
    if (fill) c.fill();
    c.restore();
    // Crisp white glyph pass
    c.strokeStyle = 'rgba(255, 255, 255, 0.96)';
    c.fillStyle = 'rgba(255, 255, 255, 0.96)';
    c.beginPath();
    fn();
    c.stroke();
    if (fill) c.fill();
  };
  const line = (x1, y1, x2, y2) => P(() => { c.moveTo(x1 * s, y1 * s); c.lineTo(x2 * s, y2 * s); });
  const circle = (r, fill = false) => P(() => c.arc(0, 0, r * s, 0, Math.PI * 2), fill);
  const arrow = (deg, len = 0.62) => {
    const a = (deg * Math.PI) / 180, dx = Math.sin(a), dy = -Math.cos(a);
    P(() => {
      c.moveTo(-dx * len * 0.5 * s, -dy * len * 0.5 * s);
      c.lineTo(dx * len * 0.5 * s, dy * len * 0.5 * s);
      const px = -dy, py = dx;
      c.moveTo(dx * len * 0.5 * s, dy * len * 0.5 * s);
      c.lineTo((dx * len * 0.5 - px * 0.22) * s, (dy * len * 0.5 - py * 0.22) * s);
      c.moveTo(dx * len * 0.5 * s, dy * len * 0.5 * s);
      c.lineTo((dx * len * 0.5 + px * 0.22) * s, (dy * len * 0.5 + py * 0.22) * s);
    });
  };
  paintIconGeometry(c, icon, s, time, seed, P, line, circle, arrow);
}
