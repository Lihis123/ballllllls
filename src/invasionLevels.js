// BALLLLLLLS! — Invasion Mode: 10-Level Demo Set (pure data/helpers, no DOM).
// Stage A: INVASION_BASE_LEVELS (10 handcrafted normal levels, IDs 201..210).
// Stage B: INVASION_LEVELS (same 10 levels layered with the 5 moving enemy types).
// Kept completely separate from campaign LEVELS (1..150) so existing invariants hold.

const BASE_SOL = {
  201: -2,
  202: 4,
  203: 2,
  204: 2,
  205: 0,
  206: 4,
  207: -8,
  208: 2,
  209: 2,
  210: 0,
};

const SOL = {
  201: 0,
  202: 0,
  203: 0,
  204: 0,
  205: 0,
  206: 10,
  207: -4,
  208: 0,
  209: 2,
  210: 0,
};

const makeBase = (id, name, sub, hint, shape, burst, rows) => ({
  id,
  name,
  sub,
  hint,
  shape,
  burst,
  baseSolutionAngle: BASE_SOL[id] ?? 0,
  solutionAngle: BASE_SOL[id] ?? 0,
  rows: rows.map((r) => r.trim().split(/\s+/)),
});

// ---- STAGE A: 10 brand-new normal levels (before moving enemies) ----
export const INVASION_BASE_LEVELS = [
  makeBase(
    201,
    'First Contact',
    'New Invasion sector — clear the arch',
    'Pop Bombs chain through the glass arch; Splitters multiply your volley.',
    'gable-pinch',
    18,
    [
      '. . 1 1 1 1 1 . .',
      '. 4 1 12 1 12 1 4 .',
      '. . 1 22 1 22 1 . .',
      '. . . . . . . . .',
    ],
  ),
  makeBase(
    202,
    'Orbiting Sparks',
    'Twin timber flanks and barrels',
    'TNT barrels ignite the pine wood flanks when struck together.',
    'crescent-r',
    22,
    [
      '. 3 13 3 . 3 13 3 .',
      '. 4 3 4 . 4 3 4 .',
      '. . 1 1 . 1 1 . .',
      '. . . . . . . . .',
    ],
  ),
  makeBase(
    203,
    'Mitosis Lab',
    'Duo gates feed the glass chambers',
    'Thread the Duo Gates to flood both stone and glass chambers.',
    'sawtooth-l',
    20,
    [
      '. 1 5 1 23 1 5 1 .',
      '. 1 1 1 . 1 1 1 .',
      '. . 51 . . . 51 . .',
      '. . . . . . . . .',
    ],
  ),
  makeBase(
    204,
    'Shield Wall',
    'Frost, iron, and the amplifier',
    'Frost chills the iron line for +2 damage. Use the Amplifier Gate.',
    'anvil',
    24,
    [
      '. 6 62 6 25 6 62 6 .',
      '. 4 4 4 . 4 4 4 .',
      '. . . . 55 . . . .',
      '. . . . . . . . .',
    ],
  ),
  makeBase(
    205,
    'Phantom Corridor',
    'Portals and storm arcs',
    'Send balls through the twin portals to spark Storm Blocks from behind.',
    'chevron-vault',
    24,
    [
      '. 41 . 63 1 63 . 41 .',
      '. . 31 . 4 . 32 . .',
      '. 1 1 1 . 1 1 1 .',
      '. . . . . . . . .',
    ],
  ),
  makeBase(
    206,
    'Volatile Swarm',
    'Clusters, rockets, and embers',
    'A single Rocket Block sweeps the entire shelf of bricks and embers.',
    'cant-left',
    20,
    [
      '. 4 15 61 16 61 15 4 .',
      '. 4 1 4 1 4 1 4 .',
      '. . . . . . . . .',
      '. . . . . . . . .',
    ],
  ),
  makeBase(
    207,
    'Vault Breach',
    'Unlock the sealed line',
    'Crack the Key Block first so every Locked Block becomes vulnerable.',
    'canyon-r',
    26,
    [
      '. 86 86 1 86 1 86 . .',
      '. 1 22 85 22 1 . . .',
      '. . 89 1 1 89 . . .',
      '. . . . . . . . .',
    ],
  ),
  makeBase(
    208,
    'Prism Gauntlet',
    'Deflectors and molten pulses',
    'Cross Gates split shots across the diamonds while Magma pulses help.',
    'crescent-l',
    26,
    [
      '. 8 1 70 1 70 1 8 .',
      '. . 38 . 54 . 38 . .',
      '. 1 4 . . . 4 1 .',
      '. . . . . . . . .',
    ],
  ),
  makeBase(
    209,
    'Twin Sentinels',
    'Aegis shields meet deep frost',
    'Shatter the Blizzard Core to chill the Aegis blocks before the Nova pops.',
    'sawtooth-r',
    28,
    [
      '. 91 69 18 29 18 69 91 .',
      '. 4 1 4 . 4 1 4 .',
      '. . . . . . . . .',
      '. . . . . . . . .',
    ],
  ),
  makeBase(
    210,
    'Mothership Core',
    'All five alien types converge',
    'Aim through the Tri Gate into the Tri-Fork and Singularity to crack the Core.',
    'tall-gable',
    34,
    [
      '. 88 . 20 96 20 . 88 .',
      '. 1 25 1 1 1 25 1 .',
      '. . . . 52 . . . .',
      '. . . . . . . . .',
    ],
  ),
];

// ---- STAGE B: Moving enemies layered onto the 10 Invasion levels ----
// Every enemy track is validated by enemyFitsArena() and stays well above ENEMY_MAX_Y.
export const INVASION_ENEMY_SPAWNS = {
  201: [
    { type: 'drifter', x: 250, y: 500, minX: 150, maxX: 350, speed: 120, dir: 1 },
    { type: 'drifter', x: 470, y: 585, minX: 370, maxX: 570, speed: 120, dir: -1 },
  ],
  202: [
    { type: 'pyro_imp', x: 230, y: 525, rx: 68, ry: 36, omega: 1.4, phase: 0 },
    { type: 'pyro_imp', x: 490, y: 525, rx: 68, ry: 36, omega: -1.4, phase: Math.PI },
  ],
  203: [
    { type: 'splitter_slime', x: 230, y: 510, speed: 110, angle: 28, minY: 430, maxY: 670 },
    { type: 'splitter_slime', x: 490, y: 540, speed: 110, angle: 152, minY: 430, maxY: 670 },
  ],
  204: [
    { type: 'aegis_beetle', x: 360, y: 500, rx: 95, ry: 32, omega: 0.85, phase: 0 },
    { type: 'drifter', x: 360, y: 605, minX: 200, maxX: 520, speed: 130, dir: -1 },
  ],
  205: [
    { type: 'phaser', x: 245, y: 515, minX: 145, maxX: 370, speed: 100, ampY: 20, freq: 2.3, dir: 1, pulsePhase: 0 },
    { type: 'phaser', x: 475, y: 590, minX: 350, maxX: 575, speed: 100, ampY: 20, freq: 2.3, dir: -1, pulsePhase: 1.2 },
  ],
  206: [
    { type: 'pyro_imp', x: 220, y: 490, rx: 64, ry: 34, omega: 1.45, phase: 0.4 },
    { type: 'pyro_imp', x: 500, y: 490, rx: 64, ry: 34, omega: -1.45, phase: 2.2 },
    { type: 'splitter_slime', x: 360, y: 560, speed: 115, angle: 35, minY: 450, maxY: 680 },
    { type: 'drifter', x: 360, y: 635, minX: 195, maxX: 525, speed: 135, dir: 1 },
  ],
  207: [
    { type: 'aegis_beetle', x: 320, y: 495, rx: 85, ry: 30, omega: 0.9, phase: 0.5 },
    { type: 'phaser', x: 330, y: 585, minX: 175, maxX: 485, speed: 105, ampY: 18, freq: 2.4, dir: -1, pulsePhase: 0 },
    { type: 'drifter', x: 330, y: 655, minX: 175, maxX: 485, speed: 125, dir: 1 },
  ],
  208: [
    { type: 'splitter_slime', x: 250, y: 525, speed: 112, angle: 32, minY: 430, maxY: 680 },
    { type: 'splitter_slime', x: 470, y: 525, speed: 112, angle: 148, minY: 430, maxY: 680 },
    { type: 'pyro_imp', x: 245, y: 605, rx: 60, ry: 30, omega: 1.4, phase: 0 },
    { type: 'pyro_imp', x: 475, y: 605, rx: 60, ry: 30, omega: -1.4, phase: Math.PI },
  ],
  209: [
    { type: 'aegis_beetle', x: 250, y: 495, rx: 72, ry: 30, omega: 0.85, phase: 0 },
    { type: 'aegis_beetle', x: 470, y: 495, rx: 72, ry: 30, omega: -0.85, phase: Math.PI },
    { type: 'phaser', x: 260, y: 595, minX: 155, maxX: 380, speed: 105, ampY: 20, freq: 2.2, dir: 1, pulsePhase: 0 },
    { type: 'phaser', x: 460, y: 645, minX: 340, maxX: 565, speed: 105, ampY: 20, freq: 2.2, dir: -1, pulsePhase: 1.0 },
  ],
  210: [
    { type: 'aegis_beetle', x: 360, y: 495, rx: 95, ry: 30, omega: 0.85, phase: 0 },
    { type: 'phaser', x: 215, y: 565, minX: 120, maxX: 340, speed: 105, ampY: 18, freq: 2.4, dir: 1, pulsePhase: 0 },
    { type: 'splitter_slime', x: 505, y: 565, speed: 112, angle: 145, minY: 430, maxY: 690 },
    { type: 'pyro_imp', x: 235, y: 655, rx: 60, ry: 28, omega: 1.45, phase: 0.3 },
    { type: 'drifter', x: 485, y: 655, minX: 350, maxX: 600, speed: 130, dir: -1 },
  ],
};

// Burst budgets tuned for the full moving-enemy demo set (base + enemy HP/shields).
const INVASION_BURST_TUNING = {
  201: 24,
  202: 26,
  203: 28,
  204: 34,
  205: 32,
  206: 32,
  207: 38,
  208: 36,
  209: 44,
  210: 52,
};

export const INVASION_LEVELS = INVASION_BASE_LEVELS.map((base, idx) => ({
  ...base,
  demoNumber: idx + 1,
  theme: 'invasion',
  burst: INVASION_BURST_TUNING[base.id] ?? base.burst,
  solutionAngle: SOL[base.id] ?? base.baseSolutionAngle,
  enemies: (INVASION_ENEMY_SPAWNS[base.id] || []).map((e) => ({ ...e })),
  sub: `${base.sub} · ${(INVASION_ENEMY_SPAWNS[base.id] || []).length} moving enemies`,
}));

export const invasionLevelById = (id) => INVASION_LEVELS.find((l) => l.id === Number(id)) || null;
export const isInvasionLevelId = (id) => INVASION_LEVELS.some((l) => l.id === Number(id));
