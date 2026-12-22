// Pure zero-dependency ISO/IEC 18004 QR Code generator (Byte mode, EC Level M, Versions 1-10).
// Works identically in browsers, service workers, and Node.js.

// Each entry: { align: number[], groups: [blockCount, dataCodewords, ecCodewords][] }
const VERSION_SPECS = [
  null,
  { align: [], groups: [[1, 16, 10]] },
  { align: [6, 18], groups: [[1, 28, 16]] },
  { align: [6, 22], groups: [[1, 44, 26]] },
  { align: [6, 26], groups: [[2, 32, 18]] },
  { align: [6, 30], groups: [[2, 43, 24]] },
  { align: [6, 34], groups: [[4, 27, 16]] },
  { align: [6, 22, 38], groups: [[4, 31, 18]] },
  { align: [6, 24, 42], groups: [[2, 38, 22], [2, 39, 22]] },
  { align: [6, 26, 46], groups: [[3, 36, 22], [2, 37, 22]] },
  { align: [6, 28, 50], groups: [[4, 43, 26], [1, 44, 26]] },
];

// GF(256) exp/log tables with primitive polynomial 0x11d
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
{
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
}

function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function polyMul(a, b) {
  const res = new Uint8Array(a.length + b.length - 1);
  for (let i = 0; i < a.length; i++) {
    for (let j = 0; j < b.length; j++) {
      res[i + j] ^= gfMul(a[i], b[j]);
    }
  }
  return res;
}

function rsGeneratorPoly(degree) {
  let g = new Uint8Array([1]);
  for (let i = 0; i < degree; i++) {
    g = polyMul(g, new Uint8Array([1, GF_EXP[i]]));
  }
  return g;
}

function rsComputeEc(data, ecLen) {
  const gen = rsGeneratorPoly(ecLen);
  const msg = new Uint8Array(data.length + ecLen);
  msg.set(data, 0);
  for (let i = 0; i < data.length; i++) {
    const coef = msg[i];
    if (coef !== 0) {
      for (let j = 1; j < gen.length; j++) {
        msg[i + j] ^= gfMul(gen[j], coef);
      }
    }
  }
  return msg.slice(data.length);
}

function pickVersion(byteLen) {
  for (let v = 1; v <= 10; v++) {
    const totalData = VERSION_SPECS[v].groups.reduce((s, [c, d]) => s + c * d, 0);
    const countBits = v <= 9 ? 8 : 16;
    const headerBits = 4 + countBits;
    const capacityBytes = Math.floor((totalData * 8 - headerBits) / 8);
    if (byteLen <= capacityBytes) return v;
  }
  throw new Error(`QR payload too long (${byteLen} bytes; max 213 bytes).`);
}

function buildCodewords(bytes, version) {
  const spec = VERSION_SPECS[version];
  const totalData = spec.groups.reduce((s, [c, d]) => s + c * d, 0);
  const bits = [];
  const pushBits = (val, len) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1);
  };

  // Byte mode (0100) + length count
  pushBits(0b0100, 4);
  pushBits(bytes.length, version <= 9 ? 8 : 16);
  for (let i = 0; i < bytes.length; i++) pushBits(bytes[i], 8);

  // Terminator (up to 4 zero bits)
  const maxBits = totalData * 8;
  const term = Math.min(4, maxBits - bits.length);
  for (let i = 0; i < term; i++) bits.push(0);

  // Pad to byte boundary
  while (bits.length % 8 !== 0) bits.push(0);

  // Convert to bytes and add 0xEC / 0x11 padding
  const data = new Uint8Array(totalData);
  const filled = bits.length / 8;
  for (let i = 0; i < filled; i++) {
    let b = 0;
    for (let k = 0; k < 8; k++) b = (b << 1) | bits[i * 8 + k];
    data[i] = b;
  }
  for (let i = filled, p = 0; i < totalData; i++, p++) {
    data[i] = p % 2 === 0 ? 0xec : 0x11;
  }

  // Split into blocks & compute EC per block
  const blocks = [];
  const ecBlocks = [];
  let offset = 0;
  let maxDataLen = 0;
  let ecLen = 0;
  for (const [count, dLen, eLen] of spec.groups) {
    ecLen = eLen;
    if (dLen > maxDataLen) maxDataLen = dLen;
    for (let i = 0; i < count; i++) {
      const slice = data.slice(offset, offset + dLen);
      offset += dLen;
      blocks.push(slice);
      ecBlocks.push(rsComputeEc(slice, eLen));
    }
  }

  // Interleave data codewords, then EC codewords
  const out = [];
  for (let i = 0; i < maxDataLen; i++) {
    for (const blk of blocks) {
      if (i < blk.length) out.push(blk[i]);
    }
  }
  for (let i = 0; i < ecLen; i++) {
    for (const ec of ecBlocks) {
      if (i < ec.length) out.push(ec[i]);
    }
  }
  return out;
}

function makeGrid(size) {
  return Array.from({ length: size }, () => new Uint8Array(size));
}

function drawFinder(modules, isFunc, r, c, size) {
  for (let dy = -1; dy <= 7; dy++) {
    for (let dx = -1; dx <= 7; dx++) {
      const y = r + dy;
      const x = c + dx;
      if (y < 0 || y >= size || x < 0 || x >= size) continue;
      const inOuter = dy >= 0 && dy <= 6 && dx >= 0 && dx <= 6;
      const onRing = inOuter && (dy === 0 || dy === 6 || dx === 0 || dx === 6);
      const inCore = dy >= 2 && dy <= 4 && dx >= 2 && dx <= 4;
      modules[y][x] = onRing || inCore ? 1 : 0;
      isFunc[y][x] = 1;
    }
  }
}

function drawAlignment(modules, isFunc, cr, cc) {
  for (let dy = -2; dy <= 2; dy++) {
    for (let dx = -2; dx <= 2; dx++) {
      const d = Math.max(Math.abs(dx), Math.abs(dy));
      modules[cr + dy][cc + dx] = d !== 1 ? 1 : 0;
      isFunc[cr + dy][cc + dx] = 1;
    }
  }
}

function bchEncode(val, poly, deg) {
  let rem = val << deg;
  for (let i = 18; i >= deg; i--) {
    if ((rem >>> i) & 1) rem ^= poly << (i - deg);
  }
  return (val << deg) | rem;
}

function writeFormatInfo(modules, size, mask) {
  // Error Correction Level M = 0b00
  const data = (0b00 << 3) | mask;
  const bits = bchEncode(data, 0x537, 10) ^ 0x5412;
  const bit = (i) => (bits >>> i) & 1;

  // Around top-left finder
  for (let i = 0; i <= 5; i++) modules[i][8] = bit(i);
  modules[7][8] = bit(6);
  modules[8][8] = bit(7);
  modules[8][7] = bit(8);
  for (let i = 9; i <= 14; i++) modules[8][14 - i] = bit(i);

  // Split around top-right and bottom-left finders
  for (let i = 0; i <= 7; i++) modules[8][size - 1 - i] = bit(i);
  for (let i = 8; i <= 14; i++) modules[size - 15 + i][8] = bit(i);
}

function writeVersionInfo(modules, isFunc, version, size) {
  if (version < 7) return;
  const bits = bchEncode(version, 0x1f25, 12);
  for (let i = 0; i < 18; i++) {
    const b = (bits >>> i) & 1;
    const a = size - 11 + (i % 3);
    const c = Math.floor(i / 3);
    modules[c][a] = b;
    isFunc[c][a] = 1;
    modules[a][c] = b;
    isFunc[a][c] = 1;
  }
}

function maskCond(mask, r, c) {
  switch (mask) {
    case 0: return (r + c) % 2 === 0;
    case 1: return r % 2 === 0;
    case 2: return c % 3 === 0;
    case 3: return (r + c) % 3 === 0;
    case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    case 7: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
    default: return false;
  }
}

function computePenalty(modules, size) {
  let score = 0;

  // Rule 1: Runs of >= 5 same-color modules
  for (let r = 0; r < size; r++) {
    let run = 1;
    for (let c = 1; c < size; c++) {
      if (modules[r][c] === modules[r][c - 1]) run++;
      else {
        if (run >= 5) score += 3 + (run - 5);
        run = 1;
      }
    }
    if (run >= 5) score += 3 + (run - 5);
  }
  for (let c = 0; c < size; c++) {
    let run = 1;
    for (let r = 1; r < size; r++) {
      if (modules[r][c] === modules[r - 1][c]) run++;
      else {
        if (run >= 5) score += 3 + (run - 5);
        run = 1;
      }
    }
    if (run >= 5) score += 3 + (run - 5);
  }

  // Rule 2: 2x2 solid blocks
  for (let r = 0; r < size - 1; r++) {
    for (let c = 0; c < size - 1; c++) {
      const v = modules[r][c];
      if (v === modules[r][c + 1] && v === modules[r + 1][c] && v === modules[r + 1][c + 1]) {
        score += 3;
      }
    }
  }

  // Rule 3: Finder-like 1:1:3:1:1 patterns
  const p1 = [1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0];
  const p2 = [0, 0, 0, 0, 1, 0, 1, 1, 1, 0, 1];
  const matchAt = (get, start) => {
    let m1 = true;
    let m2 = true;
    for (let k = 0; k < 11; k++) {
      const v = get(start + k);
      if (v !== p1[k]) m1 = false;
      if (v !== p2[k]) m2 = false;
    }
    return m1 || m2;
  };
  for (let r = 0; r < size; r++) {
    for (let c = 0; c <= size - 11; c++) {
      if (matchAt((i) => modules[r][i], c)) score += 40;
    }
  }
  for (let c = 0; c < size; c++) {
    for (let r = 0; r <= size - 11; r++) {
      if (matchAt((i) => modules[i][c], r)) score += 40;
    }
  }

  // Rule 4: Dark ratio deviation from 50%
  let dark = 0;
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) dark += modules[r][c];
  }
  const pct = (dark * 100) / (size * size);
  score += Math.floor(Math.abs(pct - 50) / 5) * 10;
  return score;
}

export function generateQrMatrix(text) {
  const bytes = new TextEncoder().encode(String(text ?? ''));
  const version = pickVersion(bytes.length);
  const size = 17 + version * 4;
  const modules = makeGrid(size);
  const isFunc = makeGrid(size);

  // Finder patterns + separators
  drawFinder(modules, isFunc, 0, 0, size);
  drawFinder(modules, isFunc, 0, size - 7, size);
  drawFinder(modules, isFunc, size - 7, 0, size);

  // Timing patterns
  for (let i = 8; i < size - 8; i++) {
    const bit = i % 2 === 0 ? 1 : 0;
    modules[6][i] = bit;
    isFunc[6][i] = 1;
    modules[i][6] = bit;
    isFunc[i][6] = 1;
  }

  // Alignment patterns (skip only the 3 corners overlapping finder patterns)
  const align = VERSION_SPECS[version].align;
  const lastAlign = align.length - 1;
  for (let i = 0; i < align.length; i++) {
    for (let j = 0; j < align.length; j++) {
      if ((i === 0 && j === 0) || (i === 0 && j === lastAlign) || (i === lastAlign && j === 0)) continue;
      drawAlignment(modules, isFunc, align[i], align[j]);
    }
  }

  // Dark module
  modules[4 * version + 9][8] = 1;
  isFunc[4 * version + 9][8] = 1;

  // Reserve format info areas
  for (let i = 0; i <= 8; i++) {
    isFunc[8][i] = 1;
    isFunc[i][8] = 1;
  }
  for (let i = 0; i < 8; i++) {
    isFunc[8][size - 1 - i] = 1;
  }
  for (let i = 0; i < 7; i++) {
    isFunc[size - 1 - i][8] = 1;
  }

  // Version info (V7+)
  writeVersionInfo(modules, isFunc, version, size);

  // Place data + EC bits in zigzag columns
  const codewords = buildCodewords(bytes, version);
  let bitIdx = 0;
  const totalBits = codewords.length * 8;
  let upward = true;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) {
      const r = upward ? size - 1 - vert : vert;
      for (let j = 0; j < 2; j++) {
        const c = right - j;
        if (isFunc[r][c]) continue;
        let bit = 0;
        if (bitIdx < totalBits) {
          bit = (codewords[bitIdx >>> 3] >>> (7 - (bitIdx & 7))) & 1;
          bitIdx++;
        }
        modules[r][c] = bit;
      }
    }
    upward = !upward;
  }

  // Choose best mask (lowest penalty)
  let bestMask = 0;
  let bestScore = Infinity;
  let bestModules = null;
  for (let mask = 0; mask < 8; mask++) {
    const candidate = modules.map((row) => row.slice());
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (!isFunc[r][c] && maskCond(mask, r, c)) candidate[r][c] ^= 1;
      }
    }
    writeFormatInfo(candidate, size, mask);
    const sc = computePenalty(candidate, size);
    if (sc < bestScore) {
      bestScore = sc;
      bestMask = mask;
      bestModules = candidate;
    }
  }

  return {
    version,
    size,
    mask: bestMask,
    modules: bestModules.map((row) => Array.from(row, (v) => v === 1)),
  };
}

function escapeAttr(s) {
  return String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function renderQrSvg(text, { border = 4, label } = {}) {
  const { size, modules } = generateQrMatrix(text);
  const b = Math.max(0, Math.floor(Number(border) || 0));
  const full = size + b * 2;
  const parts = [];
  for (let y = 0; y < size; y++) {
    const row = modules[y];
    let x = 0;
    while (x < size) {
      if (row[x]) {
        const start = x;
        while (x < size && row[x]) x++;
        parts.push(`M${start + b},${y + b}h${x - start}v1h-${x - start}z`);
      } else {
        x++;
      }
    }
  }
  const aria = escapeAttr(label || `QR code for ${text}`);
  return `<svg role="img" aria-label="${aria}" viewBox="0 0 ${full} ${full}" shape-rendering="crispEdges"><rect width="${full}" height="${full}" fill="#ffffff"/><path fill="#000000" d="${parts.join('')}"/></svg>`;
}
