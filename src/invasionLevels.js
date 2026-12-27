// BALLLLLLLS! — Invasion Mode: 50-Level Escalating Campaign (pure data/helpers, no DOM).
// Stage A: INVASION_BASE_LEVELS (50 handcrafted normal levels, IDs 201..250).
// Stage B: INVASION_LEVELS (same 50 levels layered with the 5 moving enemy types).
// Difficulty ramps across 5 chapters of 10 levels each (calibrated via tools/calibrate-invasion.mjs).
// Kept completely separate from campaign LEVELS (1..150) so existing invariants hold.

export const TOTAL_INVASION_LEVELS = 50;

export const INVASION_CHAPTERS = [
  { id: 1, name: 'Scout Sector',    range: '1-10',  from: 201, to: 210, minWinPct: 24, maxWinPct: 46, color: '#5ce1ff' },
  { id: 2, name: 'Tactical Drift',  range: '11-20', from: 211, to: 220, minWinPct: 18, maxWinPct: 34, color: '#63f5b2' },
  { id: 3, name: 'Armored Front',   range: '21-30', from: 221, to: 230, minWinPct: 14, maxWinPct: 26, color: '#ffd23f' },
  { id: 4, name: 'Rift Storm',      range: '31-40', from: 231, to: 240, minWinPct: 10, maxWinPct: 22, color: '#c77dff' },
  { id: 5, name: 'Mothership Siege',range: '41-50', from: 241, to: 250, minWinPct: 8,  maxWinPct: 18, color: '#ff5c7a' },
];

export const chapterForInvasionId = (id) =>
  INVASION_CHAPTERS.find((ch) => id >= ch.from && id <= ch.to) || INVASION_CHAPTERS[0];

const BASE_SOL = {
  201: -24, 202: -34, 203: -30, 204: -18, 205: -16, 206: -24, 207: -14, 208: 30, 209: 30, 210: 2,
  211: -22, 212: -22, 213: -26, 214: 28, 215: -26, 216: -34, 217: -26, 218: -12, 219: -24, 220: 22,
  221: -20, 222: -16, 223: -28, 224: -18, 225: 36, 226: 34, 227: 20, 228: -22, 229: -24, 230: 16,
  231: -26, 232: 30, 233: 22, 234: -20, 235: -32, 236: -20, 237: 36, 238: -28, 239: -32, 240: -16,
  241: -26, 242: -36, 243: -28, 244: -16, 245: -26, 246: 24, 247: -10, 248: -18, 249: -28, 250: -28,
};

const SOL = {
  201: -6, 202: -16, 203: 8, 204: -16, 205: -2, 206: 40, 207: -32, 208: -28, 209: 22, 210: -2,
  211: -20, 212: -8, 213: -30, 214: -36, 215: -26, 216: -34, 217: 24, 218: -20, 219: -24, 220: 28,
  221: -20, 222: -40, 223: -14, 224: 26, 225: -4, 226: -28, 227: 40, 228: -32, 229: -30, 230: -14,
  231: -26, 232: -12, 233: 26, 234: -28, 235: -38, 236: -30, 237: -28, 238: -30, 239: -26, 240: -30,
  241: -40, 242: 16, 243: -4, 244: -40, 245: 24, 246: -40, 247: -14, 248: -38, 249: -28, 250: -28,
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

// ---- STAGE A: 50 brand-new normal levels (before moving enemies) ----
// Open, varied architectural formations with clear corridors and tactical levers
// so every ball type has meaningful strengths without monolithic HP-slab blowouts.
export const INVASION_BASE_LEVELS = [
  // === Chapter 1: Scout Sector (201-210) ===
  makeBase(201, 'First Contact', 'Scout arch fortification', 'Bank wide around the brick pillars to clip the Pop Bombs.', 'gable-pinch', 6, [
    '. 4 . 4 1 4 . 4 .',
    '. 1 12 . 4 . 12 1 .',
    '. 1 . 1 . 1 . 1 .',
    '. . 1 . . . 1 . .',
  ]),
  makeBase(202, 'Orbiting Sparks', 'Twin timber bastions', 'Hit either timber bastion at an angle to ignite its TNT barrel.', 'crescent-r', 11, [
    '. 3 1 4 . 4 1 3 .',
    '. . 13 3 . 3 13 . .',
    '. 1 . 3 . 3 . 1 .',
    '. . 4 . . . 4 . .',
  ]),
  makeBase(203, 'Mitosis Lab', 'Reinforced stone chambers', 'Thread a side chamber to crack the stone divider cleanly.', 'sawtooth-l', 18, [
    '. 4 . 5 6 5 . 4 .',
    '. 1 4 . 5 . 4 1 .',
    '. . 1 . 4 . 1 . .',
    '. . 4 . . . 4 . .',
  ]),
  makeBase(204, 'Shield Wall', 'Frost-lined iron rampart', 'Crack the Frostblock first so iron takes +2 damage.', 'anvil', 9, [
    '. 4 1 . 6 . 1 4 .',
    '. 1 62 1 . 1 62 1 .',
    '. . 4 . 1 . 4 . .',
    '. . 1 . . . 1 . .',
  ]),
  makeBase(205, 'Phantom Corridor', 'Twin portals and storm arcs', 'Use the side portals to arc into the back Storm Blocks.', 'chevron-vault', 6, [
    '. 41 . 63 1 63 . 41 .',
    '. 1 31 . 4 . 32 1 .',
    '. . 4 . . . 4 . .',
    '. . 1 . . . 1 . .',
  ]),
  makeBase(206, 'Volatile Swarm', 'Brick shelf with side clusters', 'Angle past the stone cap to trip the flank Cluster Bombs.', 'cant-left', 9, [
    '. 4 . 4 1 4 . 4 .',
    '. 1 15 . 61 . 15 1 .',
    '. 4 . 1 . 1 . 4 .',
    '. . 1 . . . 1 . .',
  ]),
  makeBase(207, 'Vault Breach', 'Sealed canyon lockline', 'Clear the outer brick to expose the Key Block.', 'canyon-r', 12, [
    '. 86 1 5 . 86 . . .',
    '. 4 . 85 1 4 . . .',
    '. 1 4 . 22 1 . . .',
    '. . 1 . 4 . . . .',
  ]),
  makeBase(208, 'Prism Gauntlet', 'Diamonds behind prism screens', 'Bank off the prisms to reach the diamonds cleanly.', 'crescent-l', 25, [
    '. 8 . 4 5 4 . 8 .',
    '. 4 38 . 5 . 38 4 .',
    '. . 4 . . . 4 . .',
    '. . . . 4 . . . .',
  ]),
  makeBase(209, 'Twin Sentinels', 'Aegis towers and blizzard core', 'Break the Blizzard Core before popping the flank Aegis shields.', 'sawtooth-r', 17, [
    '. 91 . 69 1 69 . 91 .',
    '. 1 4 . 1 . 4 1 .',
    '. . 1 . 4 . 1 . .',
    '. . 1 . . . 1 . .',
  ]),
  makeBase(210, 'Mothership Core', 'Chapter 1 Boss — all 5 types', 'Crack the twin Mini-Cores framing the outer Aegis pillars.', 'tall-gable', 28, [
    '. 4 1 . 96 . 1 4 .',
    '. 1 22 . 5 . 22 1 .',
    '. 4 . 1 . 1 . 4 .',
    '. . 1 . . . 1 . .',
  ]),

  // === Chapter 2: Tactical Drift (211-220) ===
  makeBase(211, 'Ion Crosswalk', 'Dual-lane brick barricade', 'Avoid shooting dead center — bank off the roof tooth into the sides.', 'sawtooth-l', 8, [
    '. 4 5 . . . 5 4 .',
    '. 1 63 4 . 4 63 1 .',
    '. . 4 1 . 1 4 . .',
    '. . 1 . . . 1 . .',
  ]),
  makeBase(212, 'Slant Reactor', 'Skewed timber reactor', 'Angle off the cantilever wall to pierce behind the Stone divider.', 'cant-right', 9, [
    '. 3 4 . 6 . 4 3 .',
    '. 1 13 3 . 3 13 1 .',
    '. . 3 1 . 1 3 . .',
    '. . 4 . . . 4 . .',
  ]),
  makeBase(213, 'Echo Gatehouse', 'Mirrored gate chambers', 'Thread the Echo Gate tucked under the roof to double your volley.', 'diamond-skew', 8, [
    '. . 5 . 53 . 5 . .',
    '. 4 . 6 5 6 . 4 .',
    '. 4 5 . 4 . 5 4 .',
    '. . 4 . 1 . 4 . .',
  ]),
  makeBase(214, 'Drift Tunnels', 'Narrow portal funnel', 'Enter the lower portals cleanly to drop straight onto the roof gems.', 'funnel-narrow', 15, [
    '. 4 5 . 8 . 5 4 .',
    '. 41 1 4 . 4 1 41 .',
    '. . 4 1 . 1 4 . .',
    '. . 1 . . . 1 . .',
  ]),
  makeBase(215, 'Venom Canopy', 'Poisoned iron arch', 'Poison ticks keep damaging iron after your burst drains.', 'gable-pinch', 9, [
    '. 4 64 . 6 . 64 4 .',
    '. 1 4 4 . 4 4 1 .',
    '. . 1 . . . 1 . .',
    '. . 4 . . . 4 . .',
  ]),
  makeBase(216, 'Mirror Relay', 'Off-angle deflector banks', 'True reflection on the side mirrors slices the top iron row.', 'canyon-l', 15, [
    '. . 4 5 . 5 4 4 .',
    '. . 31 4 . 4 32 1 .',
    '. . . 4 11 4 . 1 .',
    '. . . 1 . 1 . . .',
  ]),
  makeBase(217, 'Chalice Watch', 'Tilt-walled frost vault', 'Focus the side frost blocks early to soften the steel core.', 'chalice-tilt', 13, [
    '. 4 62 . 6 . 62 4 .',
    '. 1 4 4 . 4 4 1 .',
    '. . 4 . . . 4 . .',
    '. . 1 . . . 1 . .',
  ]),
  makeBase(218, 'Pulse Grid', 'Clockwork shockwave lattice', 'Hold angle near the flanks so Clockwork pulses finish the center.', 'chevron-vault', 14, [
    '. 4 79 . 6 . 79 4 .',
    '. 1 4 1 . 1 4 1 .',
    '. . 1 . 71 . 1 . .',
    '. . 4 . . . 4 . .',
  ]),
  makeBase(219, 'Magnet Drift', 'Twin magnetic deflectors', 'Magnets bend your shot inward — aim wider than the preview.', 'crescent-r', 19, [
    '. 4 5 . 8 . 5 4 .',
    '. . 73 4 . 4 73 . .',
    '. 4 1 . . . 1 4 .',
    '. . 1 . . . 1 . .',
  ]),
  makeBase(220, 'Vanguard Gate', 'Chapter 2 Boss — fortified gatehouse', 'Thread the Amplifier Gate and clip the side Aegis towers.', 'sawtooth-r', 14, [
    '. 4 91 . 96 . 91 4 .',
    '. 1 55 4 . 4 55 1 .',
    '. . 4 1 . 1 4 . .',
    '. . 1 . . . 1 . .',
  ]),

  // === Chapter 3: Armored Front (221-230) ===
  makeBase(221, 'Iron Bulwark', 'Layered armor front', 'Armor shrugs off glancing taps — stack Heavy balls or chill first.', 'anvil', 20, [
    '. 4 92 . 5 . 92 4 .',
    '. 1 4 62 . 4 4 1 .',
    '. . 4 1 . 1 4 . .',
    '. . 1 . . . 1 . .',
  ]),
  makeBase(222, 'Twin Vaults', 'Double key-locked citadel', 'Break the hidden Key Block on the left wing to open both vaults.', 'canyon-r', 19, [
    '. 87 86 . 5 . 86 . .',
    '. 4 85 4 . 4 4 . .',
    '. . 1 4 . 1 . . .',
    '. . 1 . 4 . . . .',
  ]),
  makeBase(223, 'Sponge Trench', 'Absorbing sponge barrier', 'Sponge blocks soak two of every three hits — flood them with splits.', 'sawtooth-l', 25, [
    '. 4 78 . 5 . 78 4 .',
    '. 1 4 22 . 4 4 1 .',
    '. . 4 1 . 1 4 . .',
    '. . 1 . . . 1 . .',
  ]),
  makeBase(224, 'Regen Bastion', 'Self-healing steel line', 'Do not split attention — focus one Regenerator down at a time.', 'cant-left', 18, [
    '. 4 93 . 6 . 93 4 .',
    '. 1 4 4 . 4 4 1 .',
    '. . 4 1 . 1 4 . .',
    '. . 1 . . . 1 . .',
  ]),
  makeBase(225, 'Mortar Ridge', 'Reinforced column artillery', 'Clip a Mortar Block to punch straight through the steel ridge.', 'tall-gable', 18, [
    '. 4 6 . 5 . 6 4 .',
    '. 1 17 4 . 4 17 1 .',
    '. . 4 1 . 1 4 . .',
    '. . 1 . . . 1 . .',
  ]),
  makeBase(226, 'Plasma Bastion', 'Piercing plasma barrier', 'First ball phases right through Plasma — aim for the inner core.', 'crescent-l', 13, [
    '. 4 6 . 91 . 6 4 .',
    '. 1 66 4 . 4 66 1 .',
    '. . 4 1 . 1 4 . .',
    '. . 1 . . . 1 . .',
  ]),
  makeBase(227, 'Repulsor Wall', 'Repelling shield corridor', 'Repulsors kick stray balls wide — bank sharply off the side walls.', 'diamond-skew', 14, [
    '. . 6 4 . 4 6 . .',
    '. 4 74 1 . 1 74 4 .',
    '. . 4 1 . 1 4 . .',
    '. . 1 . 4 . 1 . .',
  ]),
  makeBase(228, 'Acid Trench', 'Corrosive armor wall', 'Acid melts armor cleanly after the first clean bank shot.', 'gable-pinch', 10, [
    '. 4 65 . 7 . 65 4 .',
    '. 1 4 4 . 4 4 1 .',
    '. . 4 1 . 1 4 . .',
    '. . 1 . . . 1 . .',
  ]),
  makeBase(229, 'Locked Crucible', 'Armored vault behind keys', 'Open the key line early before your volley drains on the steel.', 'funnel-narrow', 28, [
    '. 4 87 . 6 . 87 4 .',
    '. 1 86 4 85 4 86 1 .',
    '. . 4 1 . 1 4 . .',
    '. . 1 . . . 1 . .',
  ]),
  makeBase(230, 'Iron Sovereign', 'Chapter 3 Boss — armored bastion', 'Strip the dual Aegis shields and crack the Regenerator guard.', 'chevron-vault', 32, [
    '. 92 91 . 6 . 91 92 .',
    '. 1 93 4 . 4 93 1 .',
    '. . 4 1 . 1 4 . .',
    '. . 1 . . . 1 . .',
  ]),

  // === Chapter 4: Rift Storm (231-240) ===
  makeBase(231, 'Phase Maze', 'Ghostly alternating shield line', 'Time the opening so balls catch the Phase Blocks while solid.', 'chalice-tilt', 27, [
    '. 4 94 . 6 . 94 4 .',
    '. 1 4 4 . 4 4 1 .',
    '. . 4 1 . 1 4 . .',
    '. . 1 . . . 1 . .',
  ]),
  makeBase(232, 'Chaos Rift', 'Unpredictable crystal storm', 'Chaos Cube swings wildly — steer around it or overwhelm fast.', 'cant-right', 10, [
    '. 4 97 . 6 . 8 4 .',
    '. 1 4 4 . 4 4 1 .',
    '. . 4 1 . 1 4 . .',
    '. . 1 . . . 1 . .',
  ]),
  makeBase(233, 'EMP Blackout', 'Disarm traps beside steel', 'Do not trigger the EMP before your explosives detonate.', 'sawtooth-r', 11, [
    '. 4 6 . 5 . 6 4 .',
    '. 1 67 13 . 13 67 1 .',
    '. . 4 1 . 1 4 . .',
    '. . 1 . . . 1 . .',
  ]),
  makeBase(234, 'Magma Foundry', 'Pulsing volcanic fortress', 'Wait out the Magma Core pulses while chipping the outer steel.', 'canyon-l', 14, [
    '. . 4 6 70 6 4 . .',
    '. . 4 1 4 1 4 . .',
    '. . . 4 1 4 . . .',
    '. . . 1 . 1 . . .',
  ]),
  makeBase(235, 'Prism Vortex', 'Rotating prism corridor', 'Prisms cycle every hit — bank wide to reach the back Obsidian.', 'crescent-r', 25, [
    '. 4 7 . 8 . 7 4 .',
    '. 1 38 4 . 4 38 1 .',
    '. . 4 1 . 1 4 . .',
    '. . 1 . . . 1 . .',
  ]),
  makeBase(236, 'Rainbow Storm', 'Shifting elemental citadel', 'Rainbow Blocks cycle burn, venom, zap, and chill every impact.', 'anvil', 7, [
    '. 4 98 . 7 . 98 4 .',
    '. 1 63 4 . 4 63 1 .',
    '. . 4 1 . 1 4 . .',
    '. . 1 . . . 1 . .',
  ]),
  makeBase(237, 'Warp Gauntlet', 'Mirrored X-portal storm', 'Mirror-X portals flip horizontal shots across the flank armor.', 'gable-pinch', 10, [
    '. 4 7 . 8 . 7 4 .',
    '. 1 48 4 . 4 48 1 .',
    '. . 4 1 . 1 4 . .',
    '. . 1 . . . 1 . .',
  ]),
  makeBase(238, 'Honey Trap', 'Sticky speed-draining rampart', 'Honey slows shots to 70% — use Turbo Gates or Swarm to punch back.', 'sawtooth-l', 17, [
    '. 4 7 . 6 . 7 4 .',
    '. 1 75 4 . 4 75 1 .',
    '. . 4 58 . 58 4 . .',
    '. . 1 . . . 1 . .',
  ]),
  makeBase(239, 'Splitter Siege', 'Armored shatter shells', 'Splitter Armor spawns glass beside itself — clear cleanly at the end.', 'cant-left', 16, [
    '. 4 95 . 6 . 95 4 .',
    '. 1 4 4 . 4 4 1 .',
    '. . 4 1 . 1 4 . .',
    '. . 1 . . . 1 . .',
  ]),
  makeBase(240, 'Rift Overlord', 'Chapter 4 Boss — phasing core', 'Break the Phasing guard and Blizzard Core before the final rush.', 'diamond-skew', 15, [
    '. . 94 4 96 4 94 . .',
    '. 4 69 1 . 1 69 4 .',
    '. . 4 1 . 1 4 . .',
    '. . 1 . 4 . 1 . .',
  ]),

  // === Chapter 5: Mothership Siege (241-250) ===
  makeBase(241, 'Obsidian Gate', 'Dense volcanic barrier', 'Heavy balls ignore armor and crack Obsidian walls cleanly.', 'crescent-l', 19, [
    '. 4 92 . 8 . 92 4 .',
    '. 1 4 5 . 5 4 1 .',
    '. . 4 1 . 1 4 . .',
    '. . 1 . . . 1 . .',
  ]),
  makeBase(242, 'Boulder Keep', 'Twenty-HP cornerstone rampart', 'Boulders crumble hard into neighbours when shattered.', 'chevron-vault', 30, [
    '. 4 10 . 7 . 10 4 .',
    '. 1 4 4 . 4 4 1 .',
    '. . 4 1 . 1 4 . .',
    '. . 1 . . . 1 . .',
  ]),
  makeBase(243, 'Solar Spire', 'Blazing row-scorch fortress', 'Crack the Golden Idol last to sweep the weakened upper ridge.', 'tall-gable', 17, [
    '. 4 99 . 6 . 99 4 .',
    '. 1 68 4 . 4 68 1 .',
    '. . 4 1 . 1 4 . .',
    '. . 1 . . . 1 . .',
  ]),
  makeBase(244, 'Void Vault', 'Master-locked diamond vault', 'High-precision key shot required — locked steel shields the flank.', 'canyon-r', 16, [
    '. 87 86 . 6 . 87 . .',
    '. 4 85 4 . 4 4 . .',
    '. . 4 1 . 1 . . .',
    '. . 1 . 4 . . . .',
  ]),
  makeBase(245, 'Singularity Wall', 'High-mass gravity rampart', 'Bank hard past the side Aegis towers to hit the Singularity core.', 'funnel-narrow', 10, [
    '. 4 91 . 20 . 91 4 .',
    '. 1 4 5 . 5 4 1 .',
    '. . 4 1 . 1 4 . .',
    '. . 1 . . . 1 . .',
  ]),
  makeBase(246, 'Crossfire Citadel', 'Twin earthquake cross-lines', 'Earthquake blasts chew rows and columns simultaneously.', 'sawtooth-r', 10, [
    '. 4 7 . 19 . 7 4 .',
    '. 1 4 5 . 5 4 1 .',
    '. . 4 1 . 1 4 . .',
    '. . 1 . . . 1 . .',
  ]),
  makeBase(247, 'Phantom Crown', 'Regenerating royal bastion', 'Focus one side so Regenerators cannot recover between bounces.', 'chalice-tilt', 22, [
    '. 4 93 . 88 . 93 4 .',
    '. 1 4 94 . 4 4 1 .',
    '. . 4 1 . 1 4 . .',
    '. . 1 . . . 1 . .',
  ]),
  makeBase(248, 'Apex Gauntlet', 'Shielded boss flank line', 'Two Mini-Boss Cores guard the steel apex — chain your loadout.', 'anvil', 25, [
    '. 91 96 . 4 . 96 91 .',
    '. 1 4 5 . 5 4 1 .',
    '. . 4 1 . 1 4 . .',
    '. . 1 . . . 1 . .',
  ]),
  makeBase(249, 'Final Bastion', 'Before the Overlord Citadel', 'Everything you learned — armor, phase, shields, and six elite foes.', 'gable-pinch', 19, [
    '. 4 92 . 99 . 92 4 .',
    '. 1 91 4 . 4 91 1 .',
    '. . 4 1 . 1 4 . .',
    '. . 1 . . . 1 . .',
  ]),
  makeBase(250, 'Overlord Citadel', 'FINAL BOSS — THE CORE & all 5 elites', 'The ultimate Invasion siege: pierce THE CORE while clearing every elite.', 'tall-gable', 44, [
    '. 4 7 . 100 . 7 4 .',
    '. 1 4 5 99 5 4 1 .',
    '. . 4 1 . 1 4 . .',
    '. . 1 . . . 1 . .',
  ]),
];

// ---- STAGE B: Moving enemies layered onto all 50 Invasion levels ----
// Difficulty scales via squad size, enemy HP/shield/armor/speed overrides, and cross-lane overlap.
function buildEnemiesFor(id) {
  const tier = Math.floor((id - 201) / 10); // 0..4
  const idx = (id - 201) % 10;              // 0..9
  const hpBoost = Math.floor(tier * 0.75);  // 0, 0, 1, 2, 3
  const spdMul = 1 + tier * 0.09 + (idx === 9 ? 0.06 : 0);
  const shBoost = Math.floor(tier / 2);

  // Hand-crafted signature boss squads for L10 (210) and L50 (250)
  if (id === 210) {
    return [
      { type: 'aegis_beetle', x: 360, y: 500, rx: 95, ry: 30, omega: 0.9, phase: 0 },
      { type: 'phaser', x: 225, y: 575, minX: 120, maxX: 350, speed: 112, ampY: 18, freq: 2.4, dir: 1, pulsePhase: 0 },
      { type: 'splitter_slime', x: 495, y: 575, speed: 118, angle: 145, minY: 455, maxY: 695 },
      { type: 'pyro_imp', x: 235, y: 660, rx: 60, ry: 28, omega: 1.5, phase: 0.3 },
      { type: 'drifter', x: 485, y: 660, minX: 350, maxX: 600, speed: 135, dir: -1 },
    ];
  }
  if (id === 250) {
    return [
      { type: 'aegis_beetle', x: 360, y: 500, rx: 105, ry: 30, omega: 1.18, phase: 0, hp: 8, shield: 5, armor: 1 },
      { type: 'phaser', x: 215, y: 565, minX: 115, maxX: 365, speed: 145, ampY: 20, freq: 2.8, dir: 1, pulsePhase: 0, hp: 7 },
      { type: 'phaser', x: 505, y: 565, minX: 355, maxX: 605, speed: 145, ampY: 20, freq: 2.8, dir: -1, pulsePhase: 1.4, hp: 7 },
      { type: 'splitter_slime', x: 250, y: 635, speed: 152, angle: 34, minY: 455, maxY: 710, hp: 6 },
      { type: 'pyro_imp', x: 485, y: 635, rx: 64, ry: 28, omega: 1.88, phase: 0.5, hp: 6 },
      { type: 'drifter', x: 360, y: 705, minX: 155, maxX: 565, speed: 178, dir: 1, hp: 6 },
    ];
  }

  // Hand-tuned Chapter 1 showcase squads (201..209)
  const ch1 = {
    201: [
      { type: 'drifter', x: 255, y: 505, minX: 150, maxX: 365, speed: 125, dir: 1 },
      { type: 'drifter', x: 465, y: 590, minX: 355, maxX: 570, speed: 125, dir: -1 },
    ],
    202: [
      { type: 'pyro_imp', x: 235, y: 530, rx: 68, ry: 34, omega: 1.45, phase: 0 },
      { type: 'pyro_imp', x: 485, y: 530, rx: 68, ry: 34, omega: -1.45, phase: Math.PI },
    ],
    203: [
      { type: 'splitter_slime', x: 235, y: 515, speed: 115, angle: 28, minY: 450, maxY: 675 },
      { type: 'splitter_slime', x: 485, y: 545, speed: 115, angle: 152, minY: 450, maxY: 675 },
    ],
    204: [
      { type: 'aegis_beetle', x: 360, y: 505, rx: 95, ry: 30, omega: 0.9, phase: 0 },
      { type: 'drifter', x: 360, y: 610, minX: 195, maxX: 525, speed: 135, dir: -1 },
    ],
    205: [
      { type: 'phaser', x: 245, y: 520, minX: 145, maxX: 375, speed: 108, ampY: 18, freq: 2.3, dir: 1, pulsePhase: 0 },
      { type: 'phaser', x: 475, y: 595, minX: 345, maxX: 575, speed: 108, ampY: 18, freq: 2.3, dir: -1, pulsePhase: 1.2 },
    ],
    206: [
      { type: 'pyro_imp', x: 225, y: 495, rx: 62, ry: 32, omega: 1.5, phase: 0.4 },
      { type: 'pyro_imp', x: 495, y: 495, rx: 62, ry: 32, omega: -1.5, phase: 2.2 },
      { type: 'splitter_slime', x: 360, y: 565, speed: 120, angle: 35, minY: 455, maxY: 685 },
      { type: 'drifter', x: 360, y: 640, minX: 195, maxX: 525, speed: 140, dir: 1 },
    ],
    207: [
      { type: 'aegis_beetle', x: 320, y: 500, rx: 82, ry: 28, omega: 0.92, phase: 0.5 },
      { type: 'phaser', x: 330, y: 590, minX: 175, maxX: 485, speed: 112, ampY: 16, freq: 2.4, dir: -1, pulsePhase: 0 },
      { type: 'drifter', x: 330, y: 660, minX: 175, maxX: 485, speed: 130, dir: 1 },
    ],
    208: [
      { type: 'splitter_slime', x: 250, y: 530, speed: 118, angle: 32, minY: 455, maxY: 685 },
      { type: 'splitter_slime', x: 470, y: 530, speed: 118, angle: 148, minY: 455, maxY: 685 },
      { type: 'pyro_imp', x: 245, y: 610, rx: 58, ry: 28, omega: 1.45, phase: 0 },
      { type: 'pyro_imp', x: 475, y: 610, rx: 58, ry: 28, omega: -1.45, phase: Math.PI },
    ],
    209: [
      { type: 'aegis_beetle', x: 250, y: 500, rx: 72, ry: 28, omega: 0.9, phase: 0 },
      { type: 'aegis_beetle', x: 470, y: 500, rx: 72, ry: 28, omega: -0.9, phase: Math.PI },
      { type: 'phaser', x: 260, y: 595, minX: 155, maxX: 380, speed: 110, ampY: 18, freq: 2.2, dir: 1, pulsePhase: 0 },
      { type: 'phaser', x: 460, y: 650, minX: 340, maxX: 565, speed: 110, ampY: 18, freq: 2.2, dir: -1, pulsePhase: 1.0 },
    ],
  };
  if (ch1[id]) return ch1[id];

  // Safe interior corridor (canyon/funnel/overhang-safe for all 15 shapes)
  const narrow = id === 214 || id === 216 || id === 222 || id === 224 || id === 229 || id === 234 || id === 244 || id === 245;
  const cx = id === 216 || id === 234 ? 400 : (id === 222 || id === 244 ? 320 : 360);
  const leftX = narrow ? cx - 95 : cx - 125;
  const rightX = narrow ? cx + 95 : cx + 125;
  const minX = narrow ? cx - 160 : cx - 205;
  const maxX = narrow ? cx + 160 : cx + 205;
  const rxSmall = narrow ? 50 : 64;

  const roster = [
    ['drifter', 'phaser', 'aegis_beetle'],
    ['pyro_imp', 'splitter_slime', 'drifter'],
    ['aegis_beetle', 'phaser', 'splitter_slime'],
    ['pyro_imp', 'aegis_beetle', 'phaser', 'drifter'],
    ['splitter_slime', 'phaser', 'pyro_imp', 'drifter'],
    ['aegis_beetle', 'pyro_imp', 'splitter_slime', 'phaser'],
    ['drifter', 'aegis_beetle', 'phaser', 'pyro_imp', 'splitter_slime'],
    ['phaser', 'splitter_slime', 'aegis_beetle', 'pyro_imp', 'drifter'],
    ['aegis_beetle', 'phaser', 'aegis_beetle', 'pyro_imp', 'splitter_slime'],
    ['aegis_beetle', 'phaser', 'splitter_slime', 'pyro_imp', 'drifter', 'phaser'],
  ];
  const types = roster[idx];
  const out = [];
  const laneYs = [500, 565, 625, 685, 535, 655];
  for (let i = 0; i < types.length; i++) {
    const t = types[i];
    const side = i % 2 === 0 ? -1 : 1;
    const x = types.length <= 3 && i === 0 ? cx : (side < 0 ? leftX : rightX);
    const y = laneYs[i % laneYs.length];
    if (t === 'drifter') {
      out.push({
        type: 'drifter',
        x, y, minX, maxX,
        speed: Math.round(125 * spdMul),
        dir: side,
        hp: 4 + hpBoost,
      });
    } else if (t === 'aegis_beetle') {
      out.push({
        type: 'aegis_beetle',
        x: types.length === 1 ? cx : x,
        y: Math.min(y, 585),
        rx: rxSmall, ry: 24,
        omega: +(0.88 * spdMul).toFixed(2) * side,
        phase: i * 0.9,
        hp: 6 + hpBoost,
        shield: 4 + shBoost,
        armor: 1 + (tier >= 3 ? 1 : 0),
      });
    } else if (t === 'phaser') {
      out.push({
        type: 'phaser',
        x, y, minX, maxX,
        speed: Math.round(108 * spdMul),
        ampY: 16,
        freq: +(2.2 + tier * 0.15).toFixed(2),
        dir: -side,
        pulsePhase: (i * 0.9) % 2.4,
        hp: 5 + hpBoost,
      });
    } else if (t === 'splitter_slime') {
      out.push({
        type: 'splitter_slime',
        x, y: Math.min(y, 645),
        speed: Math.round(115 * spdMul),
        angle: side < 0 ? 32 : 148,
        minY: 460, maxY: 700,
        hp: 4 + hpBoost,
      });
    } else {
      out.push({
        type: 'pyro_imp',
        x, y: Math.min(y, 645),
        rx: rxSmall, ry: 24,
        omega: +(1.45 * spdMul).toFixed(2) * side,
        phase: i * 1.1,
        hp: 3 + hpBoost,
      });
    }
  }
  return out;
}

export const INVASION_ENEMY_SPAWNS = Object.fromEntries(
  INVASION_BASE_LEVELS.map((b) => [b.id, buildEnemiesFor(b.id)]),
);

// Burst budgets tuned by tools/calibrate-invasion.mjs for genuine skill-based difficulty.
const INVASION_BURST_TUNING = {
  201: 10, 202: 12, 203: 20, 204: 16, 205: 15, 206: 15, 207: 18, 208: 19, 209: 28, 210: 27,
  211: 17, 212: 11, 213: 7, 214: 18, 215: 10, 216: 17, 217: 12, 218: 16, 219: 25, 220: 13,
  221: 23, 222: 17, 223: 23, 224: 21, 225: 16, 226: 22, 227: 15, 228: 16, 229: 32, 230: 36,
  231: 28, 232: 13, 233: 18, 234: 15, 235: 26, 236: 18, 237: 15, 238: 24, 239: 28, 240: 18,
  241: 25, 242: 30, 243: 25, 244: 22, 245: 19, 246: 20, 247: 23, 248: 30, 249: 25, 250: 40,
};

export const INVASION_LEVELS = INVASION_BASE_LEVELS.map((base, idx) => {
  const chapter = chapterForInvasionId(base.id);
  const enemies = (INVASION_ENEMY_SPAWNS[base.id] || []).map((e) => ({ ...e }));
  return {
    ...base,
    demoNumber: idx + 1,
    chapter: chapter.id,
    chapterName: chapter.name,
    theme: 'invasion',
    burst: INVASION_BURST_TUNING[base.id] ?? base.burst,
    solutionAngle: SOL[base.id] ?? base.baseSolutionAngle,
    enemies,
    sub: `${chapter.name} · ${enemies.length} moving enemies`,
  };
});

export const invasionLevelById = (id) => INVASION_LEVELS.find((l) => l.id === Number(id)) || null;
export const isInvasionLevelId = (id) => INVASION_LEVELS.some((l) => l.id === Number(id));
