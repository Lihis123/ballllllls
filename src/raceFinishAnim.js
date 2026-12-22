// Multiplayer race finish animation controller (Winner & Loser).
// Combines AssetGen-generated hero video + poster with a lightweight 2D FX
// overlay canvas and Modern Web Guidance top-layer dialog exit fallback.

const OUTCOME_MEDIA = {
  win: {
    poster: 'assets/race-win-poster.png',
    video: 'assets/race-win.mp4',
    badge: '🏆 RACE CHAMPION',
  },
  lose: {
    poster: 'assets/race-lose-poster.png',
    video: 'assets/race-lose.mp4',
    badge: '💥 OUTRACED',
  },
};

const WIN_COLORS = ['#ffd23f', '#ffe88a', '#5ce1ff', '#ff70d8', '#ffffff'];
const LOSE_SHARD_COLORS = ['#ff5c7a', '#b478ff', '#6e4499', '#ff8c42'];

let supportsDisplayTransition;
function canTransitionDisplay() {
  if (supportsDisplayTransition !== undefined) return supportsDisplayTransition;
  if (typeof window === 'undefined' || !window.CSS?.supports?.('transition-behavior', 'allow-discrete') || !document.body) {
    return false;
  }
  const probe = document.createElement('div');
  probe.style.cssText = 'transition: display 1s allow-discrete !important; display: block;';
  document.body.appendChild(probe);
  getComputedStyle(probe).display;
  probe.style.display = 'none';
  supportsDisplayTransition = getComputedStyle(probe).display === 'block';
  probe.remove();
  return supportsDisplayTransition;
}

function supportsTopLayerExit() {
  return typeof window !== 'undefined' && Boolean(window.CSS?.supports?.('overlay', 'auto')) && canTransitionDisplay();
}

function prefersReducedMotion() {
  return typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
}

const dialogState = new WeakMap();
function getState(dialog) {
  let st = dialogState.get(dialog);
  if (!st) {
    st = {
      rafId: 0,
      lastTs: 0,
      elapsed: 0,
      outcome: 'win',
      playing: false,
      userPaused: false,
      particles: [],
      rings: [],
      spawnCarry: 0,
      wired: false,
      onClosed: null,
      video: null,
      canvas: null,
      stage: null,
      badge: null,
      motionBtn: null,
      ctx: null,
      w: 0,
      h: 0,
    };
    dialogState.set(dialog, st);
  }
  st.stage = dialog.querySelector('#race-finish-stage');
  st.video = dialog.querySelector('#race-finish-video');
  st.canvas = dialog.querySelector('#race-finish-fx');
  st.badge = dialog.querySelector('#race-finish-badge');
  st.motionBtn = dialog.querySelector('#btn-race-finish-motion');
  if (st.canvas && !st.ctx) st.ctx = st.canvas.getContext('2d');
  return st;
}

function setMotionButton(st, isPlaying) {
  if (!st.motionBtn) return;
  st.motionBtn.textContent = isPlaying ? '⏸' : '▶';
  st.motionBtn.setAttribute('aria-label', isPlaying ? 'Pause animation' : 'Play animation');
}

function sizeCanvas(st) {
  if (!st.stage || !st.canvas) return false;
  const r = st.stage.getBoundingClientRect();
  if (r.width < 2 || r.height < 2) return false;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const bw = Math.max(1, Math.round(r.width * dpr));
  const bh = Math.max(1, Math.round(r.height * dpr));
  if (st.canvas.width !== bw || st.canvas.height !== bh) {
    st.canvas.width = bw;
    st.canvas.height = bh;
  }
  st.w = r.width;
  st.h = r.height;
  if (st.ctx) st.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return true;
}

function clearCanvas(st) {
  if (!st.ctx || !st.canvas) return;
  st.ctx.save();
  st.ctx.setTransform(1, 0, 0, 1, 0, 0);
  st.ctx.clearRect(0, 0, st.canvas.width, st.canvas.height);
  st.ctx.restore();
}

function seedOutcomeParticles(st) {
  st.particles = [];
  st.rings = [];
  st.spawnCarry = 0;
  st.elapsed = 0;
  const w = st.w || 480;
  const h = st.h || 270;

  if (st.outcome === 'win') {
    // Initial celebratory confetti & star burst from bottom-center and sides
    for (let i = 0; i < 55; i++) {
      const originX = i < 31 ? w * (0.38 + Math.random() * 0.24) : (i % 2 === 0 ? w * 0.1 : w * 0.9);
      const originY = i < 31 ? h * 0.92 : h * (0.55 + Math.random() * 0.3);
      const angle = i < 31
        ? -Math.PI / 2 + (Math.random() - 0.5) * 1.15
        : (originX < w / 2 ? -Math.PI * 0.35 : -Math.PI * 0.65) + (Math.random() - 0.5) * 0.65;
      const speed = 130 + Math.random() * 210;
      st.particles.push({
        kind: i % 3 === 0 ? 'spark' : 'confetti',
        x: originX,
        y: originY,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        size: i % 3 === 0 ? 2.5 + Math.random() * 2.5 : 5 + Math.random() * 5,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 10,
        life: 1.5 + Math.random() * 1.4,
        maxLife: 2.9,
        color: WIN_COLORS[i % WIN_COLORS.length],
      });
    }
    st.rings.push(
      { x: w / 2, y: h * 0.5, r: 16, maxR: w * 0.58, life: 0.95, maxLife: 0.95, color: '#ffd23f' },
      { x: w / 2, y: h * 0.5, r: 10, maxR: w * 0.42, life: 0.75, maxLife: 0.75, color: '#5ce1ff' }
    );
  } else {
    // Initial scatter of cracked crimson/violet energy shards
    for (let i = 0; i < 28; i++) {
      st.particles.push({
        kind: 'shard',
        x: w * (0.15 + Math.random() * 0.7),
        y: h * (0.08 + Math.random() * 0.55),
        vx: (Math.random() - 0.5) * 90,
        vy: -35 + Math.random() * 65,
        size: 4 + Math.random() * 6,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 5,
        life: 1.8 + Math.random() * 1.8,
        maxLife: 3.6,
        color: LOSE_SHARD_COLORS[i % LOSE_SHARD_COLORS.length],
      });
    }
  }
}

function stepAndDrawFx(st, dt) {
  if (!st.ctx || !sizeCanvas(st)) return;
  const ctx = st.ctx;
  const w = st.w;
  const h = st.h;
  st.elapsed += dt;

  ctx.clearRect(0, 0, w, h);

  if (st.outcome === 'win') {
    // Continuous gentle celebratory fountain
    st.spawnCarry += dt * 32;
    while (st.spawnCarry >= 1 && st.particles.length < 120) {
      st.spawnCarry -= 1;
      const isSpark = Math.random() < 0.35;
      const fromCenter = Math.random() < 0.65;
      const x = fromCenter ? w * (0.25 + Math.random() * 0.5) : w * (Math.random() < 0.5 ? 0.08 : 0.92);
      const y = fromCenter ? h + 8 : h * (0.45 + Math.random() * 0.35);
      st.particles.push({
        kind: isSpark ? 'spark' : 'confetti',
        x,
        y,
        vx: (Math.random() - 0.5) * (fromCenter ? 140 : 110),
        vy: -(110 + Math.random() * 145),
        size: isSpark ? 2 + Math.random() * 2.5 : 4.5 + Math.random() * 4.5,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 9,
        life: 1.8 + Math.random() * 1.2,
        maxLife: 3.0,
        color: WIN_COLORS[Math.floor(Math.random() * WIN_COLORS.length)],
      });
    }

    // Expanding golden shockwave rings
    for (let i = st.rings.length - 1; i >= 0; i--) {
      const ring = st.rings[i];
      ring.life -= dt;
      if (ring.life <= 0) {
        st.rings.splice(i, 1);
        continue;
      }
      const t = 1 - ring.life / ring.maxLife;
      const r = ring.r + (ring.maxR - ring.r) * (1 - Math.pow(1 - t, 3));
      ctx.save();
      ctx.globalAlpha = (1 - t) * 0.7;
      ctx.strokeStyle = ring.color;
      ctx.lineWidth = 3 * (1 - t) + 0.8;
      ctx.beginPath();
      ctx.arc(ring.x, ring.y, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Confetti ribbons & additive sparks
    for (let i = st.particles.length - 1; i >= 0; i--) {
      const p = st.particles[i];
      p.life -= dt;
      if (p.life <= 0 || p.y > h + 24) {
        st.particles.splice(i, 1);
        continue;
      }
      p.vy += 120 * dt;
      p.vx *= 1 - Math.min(0.4, dt * 0.35);
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.vrot * dt;
      const alpha = Math.min(1, p.life / (p.maxLife * 0.35));

      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.globalAlpha = alpha;
      if (p.kind === 'spark') {
        ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(0, 0, p.size, 0, Math.PI * 2);
        ctx.fill();
      } else {
        const flutter = Math.max(0.2, Math.abs(Math.cos(p.rot * 1.6)));
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.size * 0.5, -p.size * flutter * 0.35, p.size, p.size * 0.65 * flutter + 1);
      }
      ctx.restore();
    }
  } else {
    // Soft slow crimson radial vignette pulse (0.4 Hz, well under WCAG 2.3.1 3/s limit)
    const pulse = 0.14 + 0.08 * Math.sin(st.elapsed * Math.PI * 2 * 0.4);
    const vig = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.22, w / 2, h / 2, Math.max(w, h) * 0.68);
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, `rgba(255, 52, 92, ${pulse.toFixed(3)})`);
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, w, h);

    // Sparse dying ember motes & rising dark-violet smoke wisps
    st.spawnCarry += dt * 10;
    while (st.spawnCarry >= 1 && st.particles.length < 70) {
      st.spawnCarry -= 1;
      const isSmoke = Math.random() < 0.4;
      if (isSmoke) {
        st.particles.push({
          kind: 'smoke',
          x: w * (0.25 + Math.random() * 0.5),
          y: h * (0.65 + Math.random() * 0.3),
          vx: (Math.random() - 0.5) * 18,
          vy: -(22 + Math.random() * 24),
          size: 16 + Math.random() * 20,
          rot: 0,
          vrot: 0,
          life: 2.2 + Math.random() * 1.4,
          maxLife: 3.6,
          color: 'rgba(62, 24, 92, 0.38)',
        });
      } else {
        st.particles.push({
          kind: 'ember',
          x: Math.random() * w,
          y: -8,
          vx: (Math.random() - 0.5) * 24,
          vy: 26 + Math.random() * 38,
          size: 1.8 + Math.random() * 2.2,
          rot: 0,
          vrot: 0,
          life: 2.4 + Math.random() * 1.6,
          maxLife: 4.0,
          color: Math.random() < 0.65 ? '#ff5c7a' : '#ff9a3d',
        });
      }
    }

    for (let i = st.particles.length - 1; i >= 0; i--) {
      const p = st.particles[i];
      p.life -= dt;
      if (p.life <= 0 || p.y > h + 28 || p.y < -48) {
        st.particles.splice(i, 1);
        continue;
      }
      if (p.kind === 'shard') p.vy += 80 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.vrot * dt;
      const ratio = Math.max(0, Math.min(1, p.life / p.maxLife));

      ctx.save();
      if (p.kind === 'smoke') {
        ctx.globalAlpha = Math.sin(ratio * Math.PI) * 0.45;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (1 + (1 - ratio) * 0.6), 0, Math.PI * 2);
        ctx.fill();
      } else if (p.kind === 'shard') {
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.globalAlpha = ratio * 0.9;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.moveTo(0, -p.size);
        ctx.lineTo(p.size * 0.72, 0);
        ctx.lineTo(-p.size * 0.55, p.size * 0.85);
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.globalAlpha = ratio * 0.85;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }
}

function startFxLoop(st) {
  if (st.rafId) cancelAnimationFrame(st.rafId);
  st.playing = true;
  st.lastTs = performance.now();
  const tick = (now) => {
    if (!st.playing) {
      st.rafId = 0;
      return;
    }
    const dt = Math.min(0.05, Math.max(0.001, (now - st.lastTs) / 1000));
    st.lastTs = now;
    stepAndDrawFx(st, dt);
    st.rafId = requestAnimationFrame(tick);
  };
  st.rafId = requestAnimationFrame(tick);
}

function stopFxLoop(st) {
  st.playing = false;
  if (st.rafId) {
    cancelAnimationFrame(st.rafId);
    st.rafId = 0;
  }
}

export function stopRaceFinishAnimation(dialog) {
  if (!dialog) return;
  const st = getState(dialog);
  stopFxLoop(st);
  if (st.video) {
    try { st.video.pause(); } catch {}
  }
  clearCanvas(st);
}

export function playRaceFinishAnimation(dialog, { outcome = 'win' } = {}) {
  if (!dialog) return;
  const st = getState(dialog);
  const safeOutcome = outcome === 'lose' ? 'lose' : 'win';
  const media = OUTCOME_MEDIA[safeOutcome];

  st.outcome = safeOutcome;
  st.userPaused = false;
  dialog.dataset.outcome = safeOutcome;

  if (st.badge) st.badge.textContent = media.badge;

  if (st.video) {
    st.video.muted = true;
    st.video.loop = true;
    st.video.playsInline = true;
    st.video.poster = media.poster;
    const currentSrc = st.video.getAttribute('src') || '';
    if (currentSrc !== media.video) {
      st.video.setAttribute('src', media.video);
      try { st.video.load(); } catch {}
    }
    try { st.video.currentTime = 0; } catch {}
  }

  sizeCanvas(st);
  seedOutcomeParticles(st);

  if (prefersReducedMotion()) {
    stopFxLoop(st);
    if (st.video) {
      try { st.video.pause(); } catch {}
    }
    clearCanvas(st);
    st.userPaused = true;
    setMotionButton(st, false);
  } else {
    if (st.video) {
      const p = st.video.play();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    }
    startFxLoop(st);
    setMotionButton(st, true);
  }
}

export async function closeRaceFinishDialog(dialog) {
  if (!dialog) return;
  stopRaceFinishAnimation(dialog);
  if (!dialog.open) return;

  if (!supportsTopLayerExit()) {
    dialog.setAttribute('data-closing', '');
    const animations = dialog.getAnimations ? dialog.getAnimations({ subtree: true }) : [];
    if (animations.length > 0) {
      await Promise.race([
        Promise.allSettled(animations.map((a) => a.finished)),
        new Promise((r) => setTimeout(r, 450)),
      ]);
    }
    if (!dialog.hasAttribute('data-closing')) return;
    dialog.removeAttribute('data-closing');
  }

  if (dialog.open) dialog.close();
}

export function wireRaceFinishDialog(dialog, onClosed = null) {
  if (!dialog) return;
  const st = getState(dialog);
  st.onClosed = onClosed;
  if (st.wired) return;
  st.wired = true;

  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    closeRaceFinishDialog(dialog);
  });

  dialog.addEventListener('close', () => {
    stopRaceFinishAnimation(dialog);
    if (typeof st.onClosed === 'function') st.onClosed();
  });

  if (st.motionBtn) {
    st.motionBtn.addEventListener('click', () => {
      const s = getState(dialog);
      if (s.playing) {
        s.userPaused = true;
        stopFxLoop(s);
        if (s.video) { try { s.video.pause(); } catch {} }
        setMotionButton(s, false);
      } else {
        s.userPaused = false;
        if (s.particles.length === 0) {
          sizeCanvas(s);
          seedOutcomeParticles(s);
        }
        if (s.video) {
          const p = s.video.play();
          if (p && typeof p.catch === 'function') p.catch(() => {});
        }
        startFxLoop(s);
        setMotionButton(s, true);
      }
    });
  }
}
