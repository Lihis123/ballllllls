// BALLLLLLLS! — asymmetric polygonal stage shapes & circle-vs-polygon-wall physics.
// Pure, DOM-free module shared by engine.js, main.js, levels.js, tools and tests.

export const FIELD_W = 720;
export const FIELD_H = 1000;
export const COLS = 9;
export const CELL = 80;
export const GRID_TOP = 112;

export const DEFAULT_SHAPE_ID = 'rect';

// Every shape is an ordered clockwise polyline starting at [drainLeft, FIELD_H],
// going up the left wall, left-to-right across the roof, and down the right wall
// to [drainRight, FIELD_H]. In screen coords (x right, y down), the inward unit
// normal of segment A -> B is (-ty, tx).
export const SHAPES = [
  {
    id: 'rect',
    name: 'Classic Box',
    desc: 'Legacy rectangular playfield.',
    points: [
      [0, FIELD_H], [0, 0], [FIELD_W, 0], [FIELD_W, FIELD_H],
    ],
  },
  // ---- 10 Universal 9×6-safe asymmetric sculpted shapes ----
  // Roof sculpted in y ∈ [6, 108], full width across y ∈ [108, 596],
  // lower walls sculpted in y ∈ [596, 1000].
  {
    id: 'sawtooth-l',
    name: 'Sawtooth Left',
    desc: 'Asymmetric sawtooth roof with a left lower overhang spur.',
    points: [
      [105, 1000], [16, 840], [135, 665], [0, 596],
      [0, 100], [195, 8], [445, 102], [720, 14],
      [720, 605], [610, 830], [565, 1000],
    ],
  },
  {
    id: 'sawtooth-r',
    name: 'Sawtooth Right',
    desc: 'Two-peak offset roof with a steep right lower overhang.',
    points: [
      [155, 1000], [108, 825], [0, 605],
      [0, 18], [290, 104], [540, 8], [720, 98],
      [720, 596], [585, 668], [704, 845], [615, 1000],
    ],
  },
  {
    id: 'gable-pinch',
    name: 'Pinched Gable',
    desc: 'Off-center pitched gable with asymmetric lower overhang waists.',
    points: [
      [130, 1000], [24, 860], [145, 690], [0, 605],
      [0, 104], [260, 6], [720, 98],
      [720, 620], [575, 755], [692, 900], [590, 1000],
    ],
  },
  {
    id: 'chalice-tilt',
    name: 'Tilted Chalice',
    desc: 'Deep asymmetric V-funnel under a vaulted 3-facet roof.',
    points: [
      [170, 1000], [95, 835], [16, 710], [0, 600],
      [0, 92], [170, 12], [480, 10], [720, 104],
      [720, 600], [645, 760], [575, 1000],
    ],
  },
  {
    id: 'cant-left',
    name: 'Left Cantilever',
    desc: 'Steep right-leaning roof with a bold left overhang shelf.',
    points: [
      [90, 1000], [12, 830], [165, 675], [0, 600],
      [0, 108], [500, 8], [720, 68],
      [720, 600], [625, 790], [595, 1000],
    ],
  },
  {
    id: 'cant-right',
    name: 'Right Cantilever',
    desc: 'Left-leaning cantilever roof with a sharp right overhang.',
    points: [
      [145, 1000], [110, 820], [22, 700], [0, 600],
      [0, 72], [225, 8], [720, 108],
      [720, 600], [555, 670], [706, 835], [630, 1000],
    ],
  },
  {
    id: 'chevron-vault',
    name: 'Chevron Vault',
    desc: 'Asymmetric W-roof paired with double-faceted lower bank walls.',
    points: [
      [145, 1000], [42, 855], [132, 725], [0, 600],
      [0, 12], [190, 100], [395, 12], [580, 98], [720, 22],
      [720, 605], [592, 695], [682, 850], [578, 1000],
    ],
  },
  {
    id: 'anvil',
    name: 'Asymmetric Anvil',
    desc: 'Stepped neck widening at offset heights under a sloped roof.',
    points: [
      [160, 1000], [58, 865], [148, 720], [0, 630],
      [0, 102], [145, 10], [530, 96], [720, 16],
      [720, 690], [572, 760], [662, 880], [562, 1000],
    ],
  },
  {
    id: 'crescent-l',
    name: 'Crescent Left',
    desc: 'Swept lower-left arc facing a sharp right deflector tooth.',
    points: [
      [168, 1000], [112, 910], [60, 815], [22, 710], [0, 600],
      [0, 90], [210, 12], [510, 18], [720, 100],
      [720, 600], [578, 705], [692, 845], [598, 1000],
    ],
  },
  {
    id: 'crescent-r',
    name: 'Crescent Right',
    desc: 'Swept lower-right arc under a notched asymmetric roof.',
    points: [
      [122, 1000], [28, 845], [142, 705], [0, 600],
      [0, 26], [260, 8], [440, 104], [610, 12], [720, 96],
      [720, 600], [696, 712], [656, 818], [604, 912], [552, 1000],
    ],
  },
  // ---- 5 Deep-sculpted / tall asymmetric shapes ----
  {
    id: 'canyon-l',
    name: 'Left Canyon',
    desc: 'Left wall steps into empty column 0 with a wide pitched roof.',
    points: [
      [155, 1000], [50, 840], [135, 675], [70, 500], [70, 110],
      [285, 8], [560, 96], [720, 16],
      [720, 605], [585, 745], [685, 895], [590, 1000],
    ],
  },
  {
    id: 'canyon-r',
    name: 'Right Canyon',
    desc: 'Right wall steps into empty column 8 opposite a lower overhang.',
    points: [
      [130, 1000], [35, 895], [135, 745], [0, 605],
      [0, 16], [160, 96], [435, 8], [650, 110],
      [650, 500], [585, 675], [670, 840], [565, 1000],
    ],
  },
  {
    id: 'diamond-skew',
    name: 'Skewed Diamond',
    desc: 'Asymmetric chamfered upper corners cutting empty row-0 edges.',
    points: [
      [165, 1000], [65, 825], [150, 665], [0, 580],
      [0, 215], [185, 12], [470, 92], [645, 10], [720, 195],
      [720, 600], [580, 730], [665, 865], [555, 1000],
    ],
  },
  {
    id: 'funnel-narrow',
    name: 'Narrow Funnel',
    desc: 'Twin-margin asymmetric hourglass curving inside both outer columns.',
    points: [
      [168, 1000], [78, 845], [152, 680], [70, 520], [70, 108],
      [245, 8], [460, 100], [650, 16],
      [650, 440], [590, 650], [655, 830], [552, 1000],
    ],
  },
  {
    id: 'tall-gable',
    name: 'Tall Gable',
    desc: 'Full-width vaulted arena built for tall 7–9 row boards.',
    points: [
      [120, 1000], [0, 840], [0, 104],
      [240, 8], [475, 100], [720, 14],
      [720, 855], [595, 1000],
    ],
  },
];

function compileShape(def) {
  const pts = def.points.map(([x, y]) => [x, y]);
  const segments = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[i + 1];
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy) || 1;
    const tx = dx / len;
    const ty = dy / len;
    // Clockwise polyline in y-down screen coordinates -> inward normal is (-ty, tx).
    segments.push({
      x1, y1, x2, y2, dx, dy, len, tx, ty, nx: -ty, ny: tx,
      minX: Math.min(x1, x2), maxX: Math.max(x1, x2),
      minY: Math.min(y1, y2), maxY: Math.max(y1, y2),
    });
  }
  const drainLeft = pts[0][0];
  const drainRight = pts[pts.length - 1][0];
  let safeMinX = 0, safeMaxX = FIELD_W, safeMinY = 0;
  for (const s of segments) {
    if (s.maxX < FIELD_W * 0.45 && s.minY > 0) safeMinX = Math.max(safeMinX, s.maxX);
    else if (s.minX > FIELD_W * 0.55 && s.minY > 0) safeMaxX = Math.min(safeMaxX, s.minX);
    else safeMinY = Math.max(safeMinY, s.maxY);
  }
  const hasSafeBox =
    safeMaxX - safeMinX > 60 &&
    FIELD_H - safeMinY > 100 &&
    pointInArena({ points: pts }, (safeMinX + safeMaxX) / 2, (safeMinY + FIELD_H) / 2) &&
    segments.every((s) => !segmentIntersectsRect(s, safeMinX + 0.5, safeMinY + 0.5, safeMaxX - 0.5, FIELD_H - 0.5));
  return {
    id: def.id,
    name: def.name,
    desc: def.desc,
    points: pts,
    segments,
    drainLeft,
    drainRight,
    safeMinX,
    safeMaxX,
    safeMinY,
    hasSafeBox,
  };
}

export function isInsideSafeArena(arena, x, y, R = 9) {
  return Boolean(
    arena?.hasSafeBox &&
    x - R > arena.safeMinX &&
    x + R < arena.safeMaxX &&
    y - R > arena.safeMinY &&
    y <= FIELD_H,
  );
}

const COMPILED_CACHE = new Map();
export const SHAPE_MAP = Object.fromEntries(SHAPES.map(s => [s.id, s]));

export function getShape(idOrObj) {
  if (idOrObj && typeof idOrObj === 'object' && Array.isArray(idOrObj.segments)) return idOrObj;
  const id = typeof idOrObj === 'string' ? idOrObj : (idOrObj?.id || DEFAULT_SHAPE_ID);
  if (COMPILED_CACHE.has(id)) return COMPILED_CACHE.get(id);
  const def = (idOrObj && typeof idOrObj === 'object' && Array.isArray(idOrObj.points))
    ? idOrObj
    : (SHAPE_MAP[id] || SHAPE_MAP[DEFAULT_SHAPE_ID]);
  const compiled = compileShape(def);
  if (SHAPE_MAP[compiled.id]) COMPILED_CACHE.set(compiled.id, compiled);
  return compiled;
}

// Point-in-polygon ray cast with bottom drain closed from [drainRight, FIELD_H] -> [drainLeft, FIELD_H].
export function pointInArena(arena, x, y) {
  const pts = arena.points;
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i][0], yi = pts[i][1];
    const xj = pts[j][0], yj = pts[j][1];
    const intersect = ((yi > y) !== (yj > y)) &&
      (x < ((xj - xi) * (y - yi)) / (yj - yi) + xi);
    if (intersect) inside = !inside;
  }
  return inside;
}

function pointToSegmentDist(px, py, seg) {
  const vx = px - seg.x1;
  const vy = py - seg.y1;
  const proj = Math.max(0, Math.min(seg.len, vx * seg.tx + vy * seg.ty));
  const cx = seg.x1 + seg.tx * proj;
  const cy = seg.y1 + seg.ty * proj;
  return Math.hypot(px - cx, py - cy);
}

function segmentIntersectsRect(seg, x0, y0, x1, y1) {
  // Liang-Barsky clip test
  let t0 = 0, t1 = 1;
  const checks = [
    [-seg.dx, seg.x1 - x0],
    [seg.dx, x1 - seg.x1],
    [-seg.dy, seg.y1 - y0],
    [seg.dy, y1 - seg.y1],
  ];
  for (const [p, q] of checks) {
    if (Math.abs(p) < 1e-12) {
      if (q < 0) return false;
    } else {
      const r = q / p;
      if (p < 0) {
        if (r > t1) return false;
        if (r > t0) t0 = r;
      } else {
        if (r < t0) return false;
        if (r < t1) t1 = r;
      }
    }
  }
  return t0 <= t1;
}

function rectToSegmentDist(x0, y0, x1, y1, seg) {
  if (segmentIntersectsRect(seg, x0, y0, x1, y1)) return 0;
  let minD = Infinity;
  const corners = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
  for (const [cx, cy] of corners) minD = Math.min(minD, pointToSegmentDist(cx, cy, seg));
  // Endpoints to rect
  for (const [ex, ey] of [[seg.x1, seg.y1], [seg.x2, seg.y2]]) {
    const rx = Math.max(x0, Math.min(x1, ex));
    const ry = Math.max(y0, Math.min(y1, ey));
    minD = Math.min(minD, Math.hypot(ex - rx, ey - ry));
  }
  return minD;
}

function isOuterBorderSegment(seg) {
  const onLeft = Math.abs(seg.x1) < 1e-6 && Math.abs(seg.x2) < 1e-6;
  const onRight = Math.abs(seg.x1 - FIELD_W) < 1e-6 && Math.abs(seg.x2 - FIELD_W) < 1e-6;
  const onTop = Math.abs(seg.y1) < 1e-6 && Math.abs(seg.y2) < 1e-6;
  return onLeft || onRight || onTop;
}

export function shapeFitsLevel(shapeOrId, level) {
  const arena = getShape(shapeOrId);
  const rows = level?.rows || [];
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r];
    for (let c = 0; c < row.length; c++) {
      const tok = row[c];
      if (tok === '.' || tok === 0 || tok == null) continue;
      const x = c * CELL + 4;
      const y = GRID_TOP + r * CELL + 4;
      const w = CELL - 8;
      const h = CELL - 8;
      const corners = [
        [x, y], [x + w, y], [x + w, y + h], [x, y + h],
      ];
      for (const [cx, cy] of corners) {
        if (!pointInArena(arena, cx, cy)) return false;
      }
      for (const seg of arena.segments) {
        if (segmentIntersectsRect(seg, x - 2, y - 2, x + w + 2, y + h + 2)) return false;
        if (!isOuterBorderSegment(seg) && rectToSegmentDist(x, y, x + w, y + h, seg) < 6) {
          return false;
        }
      }
    }
  }
  return true;
}

// Push any spawned or teleported point inward past violated walls.
export function clampInsideArena(arena, x, y, R = 9) {
  if (isInsideSafeArena(arena, x, y, R + 0.5)) return { x, y };
  let px = Math.max(R, Math.min(FIELD_W - R, x));
  let py = Math.max(R, Math.min(FIELD_H + 40, y));
  for (let iter = 0; iter < 4; iter++) {
    let moved = false;
    for (const seg of arena.segments) {
      const vx = px - seg.x1;
      const vy = py - seg.y1;
      const proj = vx * seg.tx + vy * seg.ty;
      if (proj < -R || proj > seg.len + R) continue;
      const cl = Math.max(0, Math.min(seg.len, proj));
      const cx = seg.x1 + seg.tx * cl;
      const cy = seg.y1 + seg.ty * cl;
      const sdist = vx * seg.nx + vy * seg.ny;
      if (proj >= 0 && proj <= seg.len && sdist < R) {
        // Only push if the point is actually near this wall or outside it.
        if (sdist > -120) {
          px += seg.nx * (R - sdist);
          py += seg.ny * (R - sdist);
          moved = true;
        }
      } else if (cl === 0 || cl === seg.len) {
        const dx = px - cx, dy = py - cy;
        const d = Math.hypot(dx, dy);
        if (d > 1e-6 && d < R) {
          px = cx + (dx / d) * R;
          py = cy + (dy / d) * R;
          moved = true;
        }
      }
    }
    if (!moved) break;
  }
  // If somehow still outside (e.g. deep portal spawn behind a deep canyon wall), pull toward center.
  if (py <= FIELD_H && !pointInArena(arena, px, py)) {
    const cx = FIELD_W / 2;
    const cy = Math.max(GRID_TOP + 80, Math.min(820, py));
    for (let k = 1; k <= 20; k++) {
      const tx = px + (cx - px) * (k / 20);
      const ty = py + (cy - py) * (k / 20);
      if (pointInArena(arena, tx, ty)) {
        px = tx; py = ty;
        break;
      }
    }
  }
  px = Math.max(R, Math.min(FIELD_W - R, px));
  py = Math.max(R, Math.min(FIELD_H + 40, py));
  return { x: px, y: py };
}

// Resolve circle-vs-polygon-wall collisions for a moving ball state { x, y, vx, vy }.
// Runs up to 3 iterations to cleanly handle concave corners.
export function resolveArenaWalls(arena, state, prevX, prevY, R) {
  const pad = R + 1;
  if (
    arena.hasSafeBox &&
    state.x - pad > arena.safeMinX && state.x + pad < arena.safeMaxX &&
    state.y - pad > arena.safeMinY && state.y <= FIELD_H &&
    prevX - pad > arena.safeMinX && prevX + pad < arena.safeMaxX &&
    prevY - pad > arena.safeMinY && prevY <= FIELD_H
  ) {
    return { hit: false };
  }
  let hit = false;
  const segs = arena.segments;
  const rSq = R * R;

  for (let iter = 0; iter < 3; iter++) {
    let bestPen = 0;
    let bestNx = 0, bestNy = 0;
    let bestX = state.x, bestY = state.y;

    for (let i = 0; i < segs.length; i++) {
      const seg = segs[i];
      if (
        (state.x + pad < seg.minX && prevX + pad < seg.minX) ||
        (state.x - pad > seg.maxX && prevX - pad > seg.maxX) ||
        (state.y + pad < seg.minY && prevY + pad < seg.minY) ||
        (state.y - pad > seg.maxY && prevY - pad > seg.maxY)
      ) continue;
      const vx = state.x - seg.x1;
      const vy = state.y - seg.y1;
      const prevSd = (prevX - seg.x1) * seg.nx + (prevY - seg.y1) * seg.ny;
      const curSd = vx * seg.nx + vy * seg.ny;

      // 1. Tunneling guard: crossed segment from inward side to outward side.
      if (iter === 0 && prevSd >= -1e-4 && curSd < R) {
        const denom = prevSd - curSd;
        if (denom > 1e-6) {
          const frac = Math.max(0, Math.min(1, prevSd / denom));
          const ix = prevX + (state.x - prevX) * frac;
          const iy = prevY + (state.y - prevY) * frac;
          const uCross = (ix - seg.x1) * seg.tx + (iy - seg.y1) * seg.ty;
          if (uCross >= -R && uCross <= seg.len + R) {
            const pen = R - curSd;
            if (pen > bestPen && pen < 80) {
              bestPen = pen;
              bestNx = seg.nx;
              bestNy = seg.ny;
              bestX = state.x + seg.nx * pen;
              bestY = state.y + seg.ny * pen;
            }
            continue;
          }
        }
      }

      // 2. Circle-vs-segment overlap check.
      const proj = vx * seg.tx + vy * seg.ty;
      if (proj > 0 && proj < seg.len) {
        if (curSd >= -R && curSd < R) {
          const pen = R - curSd;
          if (pen > bestPen) {
            bestPen = pen;
            bestNx = seg.nx;
            bestNy = seg.ny;
            bestX = state.x + seg.nx * pen;
            bestY = state.y + seg.ny * pen;
          }
        }
      } else {
        // Endpoint / reflex vertex hit.
        const ex = proj <= 0 ? seg.x1 : seg.x2;
        const ey = proj <= 0 ? seg.y1 : seg.y2;
        const dx = state.x - ex;
        const dy = state.y - ey;
        const dSq = dx * dx + dy * dy;
        if (dSq < rSq && dSq > 1e-12) {
          const d = Math.sqrt(dSq);
          const pen = R - d;
          if (pen > bestPen) {
            bestPen = pen;
            bestNx = dx / d;
            bestNy = dy / d;
            bestX = ex + bestNx * R;
            bestY = ey + bestNy * R;
          }
        }
      }
    }

    if (bestPen <= 0) break;
    state.x = bestX;
    state.y = bestY;
    const vn = state.vx * bestNx + state.vy * bestNy;
    if (vn < 0) {
      state.vx -= 2 * vn * bestNx;
      state.vy -= 2 * vn * bestNy;
      hit = true;
    }
  }

  // Outer bounding box safety fallback (ball can never escape [0, FIELD_W] × [0, ∞)).
  if (state.x < R) {
    state.x = R;
    if (state.vx < 0) { state.vx = Math.abs(state.vx); hit = true; }
  } else if (state.x > FIELD_W - R) {
    state.x = FIELD_W - R;
    if (state.vx > 0) { state.vx = -Math.abs(state.vx); hit = true; }
  }
  if (state.y < R) {
    state.y = R;
    if (state.vy < 0) { state.vy = Math.abs(state.vy); hit = true; }
  }

  return { hit };
}
