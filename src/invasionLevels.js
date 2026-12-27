// BALLLLLLLS! — Invasion Mode: 50-Level Escalating Campaign (pure data/helpers, no DOM).
// Stage A: INVASION_BASE_LEVELS (50 handcrafted normal levels, IDs 201..250).
// Stage B: INVASION_LEVELS (same 50 levels layered with the 5 moving enemy types).
// Difficulty ramps across 5 chapters of 10 levels each (calibrated via tools/calibrate-invasion.mjs).
// Kept completely separate from campaign LEVELS (1..150) so existing invariants hold.

export const TOTAL_INVASION_LEVELS = 50;

export const INVASION_CHAPTERS = [
  { id: 1, name: 'Scout Sector',    range: '1-10',  from: 201, to: 210, minWinPct: 24, maxWinPct: 48, color: '#5ce1ff' },
  { id: 2, name: 'Tactical Drift',  range: '11-20', from: 211, to: 220, minWinPct: 18, maxWinPct: 36, color: '#63f5b2' },
  { id: 3, name: 'Armored Front',   range: '21-30', from: 221, to: 230, minWinPct: 14, maxWinPct: 28, color: '#ffd23f' },
  { id: 4, name: 'Rift Storm',      range: '31-40', from: 231, to: 240, minWinPct: 10, maxWinPct: 22, color: '#c77dff' },
  { id: 5, name: 'Mothership Siege',range: '41-50', from: 241, to: 250, minWinPct: 6,  maxWinPct: 18, color: '#ff5c7a' },
];

export const chapterForInvasionId = (id) =>
  INVASION_CHAPTERS.find((ch) => id >= ch.from && id <= ch.to) || INVASION_CHAPTERS[0];

const BASE_SOL = {
  201: -24, 202: -32, 203: -22, 204: -22, 205: 16, 206: -18, 207: -38, 208: -40, 209: 22, 210: 0,
  211: -26, 212: -28, 213: -28, 214: 24, 215: -24, 216: -26, 217: -28, 218: -34, 219: -28, 220: 24,
  221: -20, 222: 36, 223: -28, 224: 28, 225: -28, 226: 30, 227: -14, 228: -28, 229: 0, 230: -38,
  231: 36, 232: -28, 233: 28, 234: -20, 235: -34, 236: -24, 237: -30, 238: -26, 239: 46, 240: -26,
  241: 32, 242: 36, 243: -28, 244: -42, 245: 30, 246: 26, 247: -30, 248: -28, 249: -26, 250: -28,
};

const SOL = {
  201: 38, 202: -26, 203: -18, 204: -18, 205: 12, 206: 36, 207: -44, 208: -36, 209: 22, 210: 0,
  211: -28, 212: -24, 213: -30, 214: 24, 215: -26, 216: -28, 217: -44, 218: -38, 219: -14, 220: 32,
  221: -22, 222: -44, 223: -28, 224: 34, 225: -28, 226: -40, 227: -18, 228: -32, 229: -10, 230: -42,
  231: -46, 232: 6, 233: 22, 234: -20, 235: -32, 236: 20, 237: -28, 238: -28, 239: 42, 240: -28,
  241: 32, 242: 36, 243: -26, 244: -46, 245: -24, 246: 32, 247: -28, 248: -32, 249: -32, 250: -32,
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
export const INVASION_BASE_LEVELS = [
  // === Chapter 1: Scout Sector (201-210) ===
  makeBase(201, 'First Contact', 'Scout arch fortification', 'Bank wide around the brick pillars to clip the Pop Bombs.', 'gable-pinch', 14, [
    '. 4 4 5 4 5 4 4 .',
    '. 4 12 4 1 4 12 4 .',
    '. 1 4 1 5 1 4 1 .',
    '. . 4 . . . 4 . .',
  ]),
  makeBase(202, 'Orbiting Sparks', 'Twin timber bastions', 'Hit either timber bastion at an angle to ignite its TNT barrel.', 'crescent-r', 21, [
    '. 5 3 4 6 4 3 5 .',
    '. 3 13 3 4 3 13 3 .',
    '. 4 3 4 . 4 3 4 .',
    '. . 4 . . . 4 . .',
  ]),
  makeBase(203, 'Mitosis Lab', 'Reinforced stone chambers', 'Thread a Duo Gate sideways to chew through both stone walls.', 'sawtooth-l', 4, [
    '. 5 4 5 6 5 4 5 .',
    '. 4 5 4 6 4 5 4 .',
    '. 1 51 4 5 4 51 1 .',
    '. . 4 . . . 4 . .',
  ]),
  makeBase(204, 'Shield Wall', 'Frost-lined iron rampart', 'Crack the Frostblock first so iron takes +2 damage.', 'anvil', 25, [
    '. 6 6 5 6 5 6 6 .',
    '. 4 62 4 5 4 62 4 .',
    '. 4 4 4 55 4 4 4 .',
    '. . 5 . . . 5 . .',
  ]),
  makeBase(205, 'Phantom Corridor', 'Twin portals and storm arcs', 'Use the side portals to arc into the back Storm Blocks.', 'chevron-vault', 19, [
    '. 41 5 63 5 63 5 41 .',
    '. 4 31 4 6 4 32 4 .',
    '. 4 4 4 . 4 4 4 .',
    '. . 5 . . . 5 . .',
  ]),
  makeBase(206, 'Volatile Swarm', 'Brick shelf with side clusters', 'Angle past the stone cap to trip the flank Cluster Bombs.', 'cant-left', 18, [
    '. 5 6 4 5 4 6 5 .',
    '. 4 15 61 5 61 15 4 .',
    '. 4 4 4 4 4 4 4 .',
    '. . 1 . . . 1 . .',
  ]),
  makeBase(207, 'Vault Breach', 'Sealed canyon lockline', 'Clear the outer brick to expose the Key Block.', 'canyon-r', 26, [
    '. 86 5 86 5 86 86 . .',
    '. 4 5 85 5 4 4 . .',
    '. 4 4 22 4 4 . . .',
    '. . 5 . 4 5 . . .',
  ]),
  makeBase(208, 'Prism Gauntlet', 'Diamonds behind prism screens', 'Cross Gates split shots across both prism-shielded diamonds.', 'crescent-l', 10, [
    '. 8 5 70 5 70 5 8 .',
    '. 4 38 4 54 4 38 4 .',
    '. 4 5 4 4 4 5 4 .',
    '. . . . 4 . . . .',
  ]),
  makeBase(209, 'Twin Sentinels', 'Aegis towers and blizzard core', 'Break the Blizzard Core before popping the flank Aegis shields.', 'sawtooth-r', 15, [
    '. 91 6 69 5 69 6 91 .',
    '. 5 4 18 4 18 4 5 .',
    '. 4 4 5 4 5 4 4 .',
    '. . 1 . . . 1 . .',
  ]),
  makeBase(210, 'Mothership Core', 'Chapter 1 Boss — all 5 types', 'Feed the side Splitters into the Core while clearing the patrol.', 'tall-gable', 5, [
    '. 6 88 6 96 6 88 6 .',
    '. 5 22 5 6 5 22 5 .',
    '. 4 4 4 52 4 4 4 .',
    '. . 5 . . . 5 . .',
  ]),

  // === Chapter 2: Tactical Drift (211-220) ===
  makeBase(211, 'Ion Crosswalk', 'Dual-lane brick barricade', 'Avoid shooting dead center — bank off the roof tooth into the sides.', 'sawtooth-l', 26, [
    '. 6 5 4 7 4 5 6 .',
    '. 4 63 5 6 5 63 4 .',
    '. 5 4 5 4 5 4 5 .',
    '. . 4 1 . 1 4 . .',
  ]),
  makeBase(212, 'Slant Reactor', 'Skewed timber reactor', 'Angle off the cantilever wall to pierce behind the Stone divider.', 'cant-right', 26, [
    '. 5 7 3 6 3 7 5 .',
    '. 3 13 6 5 6 13 3 .',
    '. 4 3 5 4 5 3 4 .',
    '. . 5 . . . 5 . .',
  ]),
  makeBase(213, 'Echo Gatehouse', 'Mirrored gate chambers', 'Thread either Echo Gate to bounce duplicates across the iron ceiling.', 'diamond-skew', 7, [
    '. . 6 6 7 6 6 . .',
    '. 5 4 53 6 53 4 5 .',
    '. 4 5 4 5 4 5 4 .',
    '. . 4 . 4 . 4 . .',
  ]),
  makeBase(214, 'Drift Tunnels', 'Narrow portal funnel', 'Enter the lower portals cleanly to drop straight onto the roof gems.', 'funnel-narrow', 31, [
    '. 6 4 8 6 8 4 6 .',
    '. 41 5 4 6 4 5 41 .',
    '. 5 4 5 4 5 4 5 .',
    '. . 4 1 . 1 4 . .',
  ]),
  makeBase(215, 'Venom Canopy', 'Poisoned iron arch', 'Poison ticks keep damaging iron after your burst drains.', 'gable-pinch', 23, [
    '. 6 64 7 6 7 64 6 .',
    '. 5 4 6 65 6 4 5 .',
    '. 4 5 4 5 4 5 4 .',
    '. . 4 . . . 4 . .',
  ]),
  makeBase(216, 'Mirror Relay', 'Off-angle deflector banks', 'True reflection on the side mirrors slices the top iron row.', 'canyon-l', 34, [
    '. . 6 7 6 7 6 6 .',
    '. . 31 5 6 5 32 4 .',
    '. . 4 5 11 5 4 4 .',
    '. . . 4 5 4 4 . .',
  ]),
  makeBase(217, 'Chalice Watch', 'Tilt-walled frost vault', 'Focus the side frost blocks early to soften the steel core.', 'chalice-tilt', 32, [
    '. 7 6 62 7 62 6 7 .',
    '. 5 6 4 5 4 6 5 .',
    '. 4 4 5 4 5 4 4 .',
    '. . 4 . . . 4 . .',
  ]),
  makeBase(218, 'Pulse Grid', 'Clockwork shockwave lattice', 'Hold angle near the flanks so Clockwork pulses finish the center.', 'chevron-vault', 31, [
    '. 6 79 6 7 6 79 6 .',
    '. 5 4 5 6 5 4 5 .',
    '. 4 5 4 71 4 5 4 .',
    '. . 1 . . . 1 . .',
  ]),
  makeBase(219, 'Magnet Drift', 'Twin magnetic deflectors', 'Magnets bend your shot inward — aim wider than the preview.', 'crescent-r', 42, [
    '. 7 6 5 8 5 6 7 .',
    '. 5 73 4 6 4 73 5 .',
    '. 4 5 4 5 4 5 4 .',
    '. . 4 . . . 4 . .',
  ]),
  makeBase(220, 'Vanguard Gate', 'Chapter 2 Boss — fortified gatehouse', 'Pierce through the Amplifier Gate and clip the side Aegis towers.', 'sawtooth-r', 26, [
    '. 91 7 6 96 6 7 91 .',
    '. 6 5 55 6 55 5 6 .',
    '. 5 4 5 4 5 4 5 .',
    '. . 4 . . . 4 . .',
  ]),

  // === Chapter 3: Armored Front (221-230) ===
  makeBase(221, 'Iron Bulwark', 'Layered armor front', 'Armor shrugs off glancing taps — stack Heavy balls or chill first.', 'anvil', 34, [
    '. 92 7 6 7 6 7 92 .',
    '. 6 5 6 62 6 5 6 .',
    '. 5 4 5 5 5 4 5 .',
    '. . 5 . . . 5 . .',
  ]),
  makeBase(222, 'Twin Vaults', 'Double key-locked citadel', 'Break the hidden Key Block on the left wing to open both vaults.', 'canyon-r', 32, [
    '. 87 6 86 7 86 87 . .',
    '. 6 85 5 6 5 4 . .',
    '. 5 4 5 5 4 5 . .',
    '. . 5 . 4 . . . .',
  ]),
  makeBase(223, 'Sponge Trench', 'Absorbing sponge barrier', 'Sponge blocks soak two of every three hits — flood them with splits.', 'sawtooth-l', 50, [
    '. 7 78 7 8 7 78 7 .',
    '. 6 5 6 22 6 5 6 .',
    '. 5 4 5 4 5 4 5 .',
    '. . 4 . . . 4 . .',
  ]),
  makeBase(224, 'Regen Bastion', 'Self-healing steel line', 'Do not split attention — focus one Regenerator down at a time.', 'cant-left', 42, [
    '. 7 93 7 8 7 93 7 .',
    '. 6 5 6 6 6 5 6 .',
    '. 5 4 5 4 5 4 5 .',
    '. . 4 . . . 4 . .',
  ]),
  makeBase(225, 'Mortar Ridge', 'Reinforced column artillery', 'Clip a Mortar Block to punch straight through the steel ridge.', 'tall-gable', 62, [
    '. 8 6 7 8 7 6 8 .',
    '. 6 17 6 7 6 17 6 .',
    '. 5 5 4 5 4 5 5 .',
    '. . 5 . . . 5 . .',
  ]),
  makeBase(226, 'Plasma Bastion', 'Piercing plasma barrier', 'First ball phases right through Plasma — aim for the inner core.', 'crescent-l', 33, [
    '. 8 6 7 91 7 6 8 .',
    '. 6 66 5 6 5 66 6 .',
    '. 5 4 5 4 5 4 5 .',
    '. . 5 . . . 5 . .',
  ]),
  makeBase(227, 'Repulsor Wall', 'Repelling shield corridor', 'Repulsors kick stray balls wide — bank sharply off the side walls.', 'diamond-skew', 39, [
    '. . 7 8 7 8 7 . .',
    '. 6 74 5 7 5 74 6 .',
    '. 5 4 6 5 6 4 5 .',
    '. . 5 . 4 . 5 . .',
  ]),
  makeBase(228, 'Acid Trench', 'Corrosive armor wall', 'Acid melts armor cleanly after the first clean bank shot.', 'gable-pinch', 29, [
    '. 7 65 8 7 8 65 7 .',
    '. 6 5 7 6 7 5 6 .',
    '. 5 4 5 4 5 4 5 .',
    '. . 4 . . . 4 . .',
  ]),
  makeBase(229, 'Locked Crucible', 'Armored vault behind keys', 'Open the key line early before your volley drains on the steel.', 'funnel-narrow', 57, [
    '. 87 7 8 87 8 7 87 .',
    '. 6 86 5 85 5 86 6 .',
    '. 5 4 6 4 6 4 5 .',
    '. . 4 . . . 4 . .',
  ]),
  makeBase(230, 'Iron Sovereign', 'Chapter 3 Boss — armored bastion', 'Strip the dual Aegis shields and crack the Regenerator guard.', 'chevron-vault', 53, [
    '. 92 91 7 96 7 91 92 .',
    '. 7 6 93 6 93 6 7 .',
    '. 5 5 4 5 4 5 5 .',
    '. . 4 . . . 4 . .',
  ]),

  // === Chapter 4: Rift Storm (231-240) ===
  makeBase(231, 'Phase Maze', 'Ghostly alternating shield line', 'Time the opening so balls catch the Phase Blocks while solid.', 'chalice-tilt', 45, [
    '. 94 7 8 94 8 7 94 .',
    '. 7 6 5 7 5 6 7 .',
    '. 5 4 6 4 6 4 5 .',
    '. . 5 . . . 5 . .',
  ]),
  makeBase(232, 'Chaos Rift', 'Unpredictable crystal storm', 'Chaos Cubes swing wildly — bring Heavy or Piercer to steady the run.', 'cant-right', 10, [
    '. 8 97 7 98 7 97 8 .',
    '. 6 5 7 6 7 5 6 .',
    '. 5 4 5 4 5 4 5 .',
    '. . 4 . . . 4 . .',
  ]),
  makeBase(233, 'EMP Blackout', 'Disarm traps beside steel', 'Do not trigger the EMP before your explosives detonate.', 'sawtooth-r', 33, [
    '. 8 6 8 7 8 6 8 .',
    '. 6 67 13 6 13 67 6 .',
    '. 5 4 6 5 6 4 5 .',
    '. . 5 . . . 5 . .',
  ]),
  makeBase(234, 'Magma Foundry', 'Pulsing volcanic fortress', 'Wait out the Magma Core pulses while chipping the outer steel.', 'canyon-l', 31, [
    '. . 8 70 8 70 8 7 .',
    '. . 7 6 7 6 7 5 .',
    '. . 5 4 6 4 5 4 .',
    '. . . 5 4 5 4 . .',
  ]),
  makeBase(235, 'Prism Vortex', 'Rotating prism corridor', 'Prisms cycle every hit — bank wide to reach the back Obsidian.', 'crescent-r', 63, [
    '. 9 7 8 9 8 7 9 .',
    '. 6 38 6 7 6 38 6 .',
    '. 5 4 5 4 5 4 5 .',
    '. . 5 . . . 5 . .',
  ]),
  makeBase(236, 'Rainbow Storm', 'Shifting elemental citadel', 'Rainbow Blocks cycle burn, venom, zap, and chill every impact.', 'anvil', 28, [
    '. 8 98 7 8 7 98 8 .',
    '. 7 63 6 7 6 63 7 .',
    '. 5 4 5 4 5 4 5 .',
    '. . 5 . . . 5 . .',
  ]),
  makeBase(237, 'Warp Gauntlet', 'Mirrored X-portal storm', 'Mirror-X portals flip horizontal shots across the flank armor.', 'gable-pinch', 27, [
    '. 8 48 7 9 7 48 8 .',
    '. 7 6 7 6 7 6 7 .',
    '. 5 4 5 5 5 4 5 .',
    '. . 5 . . . 5 . .',
  ]),
  makeBase(238, 'Honey Trap', 'Sticky speed-draining rampart', 'Honey slows shots to 70% — use Turbo Gates or Swarm to punch back.', 'sawtooth-l', 38, [
    '. 8 7 8 9 8 7 8 .',
    '. 6 75 6 7 6 75 6 .',
    '. 5 4 58 5 58 4 5 .',
    '. . 5 . . . 5 . .',
  ]),
  makeBase(239, 'Splitter Siege', 'Armored shatter shells', 'Splitter Armor spawns glass beside itself — clear cleanly at the end.', 'cant-left', 53, [
    '. 9 95 8 95 8 95 9 .',
    '. 7 6 7 6 7 6 7 .',
    '. 5 4 5 4 5 4 5 .',
    '. . 5 . . . 5 . .',
  ]),
  makeBase(240, 'Rift Overlord', 'Chapter 4 Boss — phasing core', 'Break the Phasing guard and Blizzard Core before the final rush.', 'diamond-skew', 33, [
    '. . 94 9 96 9 94 . .',
    '. 7 69 7 91 7 69 7 .',
    '. 6 5 6 5 6 5 6 .',
    '. . 5 . 4 . 5 . .',
  ]),

  // === Chapter 5: Mothership Siege (241-250) ===
  makeBase(241, 'Obsidian Gate', 'Dense volcanic barrier', 'Heavy balls ignore armor and crack Obsidian walls cleanly.', 'crescent-l', 56, [
    '. 9 8 9 92 9 8 9 .',
    '. 7 6 7 8 7 6 7 .',
    '. 6 5 6 5 6 5 6 .',
    '. . 5 . . . 5 . .',
  ]),
  makeBase(242, 'Boulder Keep', 'Twenty-HP cornerstone rampart', 'Boulders crumble hard into neighbours when shattered.', 'chevron-vault', 60, [
    '. 8 10 8 9 8 10 8 .',
    '. 7 6 7 8 7 6 7 .',
    '. 6 5 5 6 5 5 6 .',
    '. . 5 . . . 5 . .',
  ]),
  makeBase(243, 'Solar Spire', 'Blazing row-scorch fortress', 'Crack the Golden Idol last to sweep the weakened upper ridge.', 'tall-gable', 52, [
    '. 9 99 8 9 8 99 9 .',
    '. 7 68 7 8 7 68 7 .',
    '. 6 5 6 5 6 5 6 .',
    '. . 5 . . . 5 . .',
  ]),
  makeBase(244, 'Void Vault', 'Master-locked diamond vault', 'High-precision key shot required — locked steel shields the flank.', 'canyon-r', 46, [
    '. 87 9 86 9 87 86 . .',
    '. 7 8 85 8 7 6 . .',
    '. 6 5 6 6 5 5 . .',
    '. . 5 . 4 . . . .',
  ]),
  makeBase(245, 'Singularity Wall', 'High-mass gravity rampart', 'Bank hard past the side Aegis towers to hit the Singularity core.', 'funnel-narrow', 65, [
    '. 91 9 8 20 8 9 91 .',
    '. 7 6 7 8 7 6 7 .',
    '. 6 5 6 5 6 5 6 .',
    '. . 5 . . . 5 . .',
  ]),
  makeBase(246, 'Crossfire Citadel', 'Twin earthquake cross-lines', 'Earthquake blasts chew rows and columns simultaneously.', 'sawtooth-r', 33, [
    '. 9 8 19 9 19 8 9 .',
    '. 7 6 7 8 7 6 7 .',
    '. 6 5 6 5 6 5 6 .',
    '. . 5 . . . 5 . .',
  ]),
  makeBase(247, 'Phantom Crown', 'Regenerating royal bastion', 'Focus one side so Regenerators cannot recover between bounces.', 'chalice-tilt', 51, [
    '. 93 88 9 94 9 88 93 .',
    '. 7 7 8 7 8 7 7 .',
    '. 6 5 6 5 6 5 6 .',
    '. . 5 . . . 5 . .',
  ]),
  makeBase(248, 'Apex Gauntlet', 'Shielded boss flank line', 'Two Mini-Boss Cores guard the steel apex — chain your loadout.', 'anvil', 33, [
    '. 91 96 8 9 8 96 91 .',
    '. 8 7 7 8 7 7 8 .',
    '. 6 5 6 5 6 5 6 .',
    '. . 5 . . . 5 . .',
  ]),
  makeBase(249, 'Final Bastion', 'Before the Overlord Citadel', 'Everything you learned — armor, phase, shields, and six elite foes.', 'gable-pinch', 38, [
    '. 9 92 94 99 94 92 9 .',
    '. 8 7 91 8 91 7 8 .',
    '. 6 5 6 5 6 5 6 .',
    '. . 5 . . . 5 . .',
  ]),
  makeBase(250, 'Overlord Citadel', 'FINAL BOSS — THE CORE & all 5 elites', 'The ultimate Invasion siege: pierce THE CORE while clearing every elite.', 'tall-gable', 62, [
    '. 92 91 9 100 9 91 92 .',
    '. 8 94 8 99 8 94 8 .',
    '. 6 5 7 6 7 5 6 .',
    '. . 5 . 4 . 5 . .',
  ]),
];

// ---- STAGE B: Moving enemies layered onto all 50 Invasion levels ----
// Difficulty scales via squad size, enemy HP/shield/armor/speed overrides, and cross-lane overlap.
function buildEnemiesFor(id) {
  const tier = Math.floor((id - 201) / 10); // 0..4
  const idx = (id - 201) % 10;              // 0..9
  const hpBoost = tier;
  const spdMul = 1 + tier * 0.08 + (idx === 9 ? 0.05 : 0);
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
      { type: 'aegis_beetle', x: 360, y: 500, rx: 105, ry: 30, omega: 1.15, phase: 0, hp: 10, shield: 6, armor: 2 },
      { type: 'phaser', x: 215, y: 565, minX: 115, maxX: 365, speed: 142, ampY: 20, freq: 2.8, dir: 1, pulsePhase: 0, hp: 9 },
      { type: 'phaser', x: 505, y: 565, minX: 355, maxX: 605, speed: 142, ampY: 20, freq: 2.8, dir: -1, pulsePhase: 1.4, hp: 9 },
      { type: 'splitter_slime', x: 250, y: 635, speed: 150, angle: 34, minY: 455, maxY: 710, hp: 8 },
      { type: 'pyro_imp', x: 485, y: 635, rx: 64, ry: 28, omega: 1.85, phase: 0.5, hp: 7 },
      { type: 'drifter', x: 360, y: 705, minX: 155, maxX: 565, speed: 175, dir: 1, hp: 8 },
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
  201: 15, 202: 20, 203: 2, 204: 21, 205: 22, 206: 17, 207: 25, 208: 7, 209: 31, 210: 4,
  211: 33, 212: 21, 213: 6, 214: 39, 215: 23, 216: 35, 217: 29, 218: 33, 219: 42, 220: 27,
  221: 38, 222: 32, 223: 49, 224: 45, 225: 53, 226: 35, 227: 39, 228: 35, 229: 79, 230: 54,
  231: 51, 232: 7, 233: 43, 234: 33, 235: 73, 236: 29, 237: 32, 238: 51, 239: 51, 240: 32,
  241: 58, 242: 60, 243: 61, 244: 45, 245: 71, 246: 36, 247: 53, 248: 42, 249: 43, 250: 61,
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
