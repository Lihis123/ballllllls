// Fixed-capacity typed-array particle pool (DOM-free core, zero per-frame allocations).

export const MAX_PARTICLES = 600;

export function trailEmitChance(ballCount, particleScale = 1) {
  if (particleScale <= 0) return 0;
  return Math.min(0.65, 18 / Math.max(1, ballCount)) * particleScale;
}

export class ParticlePool {
  constructor(capacity = MAX_PARTICLES) {
    this.capacity = capacity;
    this.x = new Float32Array(capacity);
    this.y = new Float32Array(capacity);
    this.vx = new Float32Array(capacity);
    this.vy = new Float32Array(capacity);
    this.life = new Float32Array(capacity);
    this.maxLife = new Float32Array(capacity);
    this.size = new Float32Array(capacity);
    this.colorIdx = new Uint16Array(capacity);
    this.colors = [];
    this.colorMap = new Map();
    this.count = 0;
    this.writeCursor = 0;
  }

  _internColor(color) {
    const key = color || '#ffffff';
    let idx = this.colorMap.get(key);
    if (idx !== undefined) return idx;
    if (this.colors.length >= 256) return 0;
    idx = this.colors.length;
    this.colors.push(key);
    this.colorMap.set(key, idx);
    return idx;
  }

  spawn(x, y, vx, vy, life, size, color) {
    if (life <= 0) return;
    let i;
    if (this.count < this.capacity) {
      i = this.count++;
    } else {
      i = this.writeCursor;
      this.writeCursor = (this.writeCursor + 1) % this.capacity;
    }
    this.x[i] = x;
    this.y[i] = y;
    this.vx[i] = vx;
    this.vy[i] = vy;
    this.life[i] = life;
    this.maxLife[i] = life;
    this.size[i] = size;
    this.colorIdx[i] = this._internColor(color);
  }

  burst(x, y, color, n = 12, speed = 260, life = 0.55, size = 4, scale = 1) {
    const total = Math.round(n * scale);
    if (total <= 0) return;
    for (let i = 0; i < total; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = speed * (0.3 + Math.random() * 0.7);
      const pLife = life * (0.5 + Math.random() * 0.8);
      this.spawn(
        x, y,
        Math.cos(a) * sp, Math.sin(a) * sp,
        pLife,
        size * (0.5 + Math.random()),
        color,
      );
    }
  }

  update(dt) {
    const drag = Math.pow(0.985, dt * 60);
    let i = 0;
    while (i < this.count) {
      const nextLife = this.life[i] - dt;
      if (nextLife <= 0) {
        const last = --this.count;
        if (i < last) {
          this.x[i] = this.x[last];
          this.y[i] = this.y[last];
          this.vx[i] = this.vx[last];
          this.vy[i] = this.vy[last];
          this.life[i] = this.life[last];
          this.maxLife[i] = this.maxLife[last];
          this.size[i] = this.size[last];
          this.colorIdx[i] = this.colorIdx[last];
        }
        continue;
      }
      this.life[i] = nextLife;
      this.x[i] += this.vx[i] * dt;
      this.y[i] += this.vy[i] * dt;
      this.vy[i] += 320 * dt;
      this.vx[i] *= drag;
      i++;
    }
  }

  clear() {
    this.count = 0;
    this.writeCursor = 0;
  }

  draw(ctx, getDotSprite) {
    if (this.count === 0) return;
    const prevAlpha = ctx.globalAlpha;
    for (let i = 0; i < this.count; i++) {
      const ml = this.maxLife[i];
      const a = ml > 0 ? this.life[i] / ml : 0;
      if (a <= 0.01) continue;
      const color = this.colors[this.colorIdx[i]] || '#ffffff';
      const spr = getDotSprite(color);
      const d = this.size[i] * 2.4;
      ctx.globalAlpha = a > 1 ? 1 : a;
      ctx.drawImage(spr, this.x[i] - d / 2, this.y[i] - d / 2, d, d);
    }
    ctx.globalAlpha = prevAlpha;
  }
}
