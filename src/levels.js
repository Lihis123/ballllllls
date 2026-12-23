// 30 campaign levels. Rows are 9 columns; '.' = empty, number = block id.
// solutionAngle (degrees from straight-up, -60..60) is a *designer-verified*
// winning angle found by tools/solve.mjs and asserted by the test suite —
// it is never shown to the player as the answer (only a vague hint after fails).

import { SHAPES, shapeFitsLevel } from './shapes.js';

// Verified winning angles (tools/solve.mjs sweep; asserted in tests).
const SOL = { 1: 24, 2: 12, 3: 22, 4: 0, 5: 32, 6: 28, 7: -20, 8: -26, 9: -20, 10: -34, 11: -28, 12: 24, 13: 34, 14: 8, 15: -30, 16: 24, 17: -34, 18: 22, 19: 40, 20: 26, 21: -30, 22: -22, 23: -8, 24: -30, 25: 30, 26: -26, 27: -32, 28: -34, 29: 30, 30: 32, 31: 8, 32: 10, 33: -6, 34: 26, 35: 28, 36: 2, 37: 24, 38: -26, 39: -14, 40: 30, 41: -30, 42: 28, 43: 30, 44: 0, 45: -22, 46: -24, 47: 22, 48: 8, 49: -24, 50: -26, 51: -8, 52: -20, 53: -22, 54: 22, 55: 10, 56: 34, 57: -34, 58: -28, 59: 30, 60: 14, 61: -14, 62: 12, 63: -24, 64: -34, 65: 20, 66: -22, 67: 22, 68: -14, 69: -28, 70: -18, 71: -42, 72: -14, 73: 10, 74: 22, 75: -24, 76: -12, 77: -30, 78: -10, 79: 10, 80: -18, 81: -22, 82: -30, 83: 28, 84: 22, 85: 10, 86: -28, 87: 32, 88: 12, 89: 34, 90: 36, 91: 24, 92: -12, 93: -38, 94: 38, 95: -16, 96: -10, 97: -40, 98: -12, 99: -40, 100: -36 };
const SHAPE = { 1: 'sawtooth-r', 2: 'tall-gable', 3: 'canyon-r', 4: 'sawtooth-l', 5: 'sawtooth-r', 6: 'crescent-l', 7: 'cant-left', 8: 'sawtooth-l', 9: 'crescent-r', 10: 'sawtooth-r', 11: 'canyon-r', 12: 'sawtooth-r', 13: 'crescent-r', 14: 'sawtooth-r', 15: 'sawtooth-l', 16: 'sawtooth-r', 17: 'gable-pinch', 18: 'sawtooth-r', 19: 'anvil', 20: 'crescent-l', 21: 'canyon-r', 22: 'gable-pinch', 23: 'funnel-narrow', 24: 'cant-right', 25: 'sawtooth-r', 26: 'sawtooth-l', 27: 'cant-right', 28: 'crescent-l', 29: 'sawtooth-r', 30: 'anvil', 31: 'crescent-r', 32: 'cant-left', 33: 'gable-pinch', 34: 'sawtooth-r', 35: 'anvil', 36: 'sawtooth-l', 37: 'sawtooth-r', 38: 'cant-left', 39: 'sawtooth-r', 40: 'anvil', 41: 'sawtooth-l', 42: 'gable-pinch', 43: 'sawtooth-r', 44: 'chevron-vault', 45: 'sawtooth-l', 46: 'cant-left', 47: 'sawtooth-r', 48: 'sawtooth-l', 49: 'gable-pinch', 50: 'crescent-r', 51: 'sawtooth-r', 52: 'anvil', 53: 'sawtooth-l', 54: 'sawtooth-r', 55: 'chevron-vault', 56: 'gable-pinch', 57: 'cant-right', 58: 'crescent-r', 59: 'anvil', 60: 'sawtooth-l', 61: 'crescent-l', 62: 'chevron-vault', 63: 'sawtooth-l', 64: 'gable-pinch', 65: 'sawtooth-r', 66: 'crescent-r', 67: 'sawtooth-r', 68: 'chevron-vault', 69: 'gable-pinch', 70: 'sawtooth-l', 71: 'chevron-vault', 72: 'sawtooth-r', 73: 'crescent-r', 74: 'sawtooth-r', 75: 'cant-right', 76: 'sawtooth-r', 77: 'sawtooth-l', 78: 'chevron-vault', 79: 'sawtooth-r', 80: 'gable-pinch', 81: 'sawtooth-l', 82: 'crescent-l', 83: 'gable-pinch', 84: 'sawtooth-r', 85: 'chevron-vault', 86: 'sawtooth-l', 87: 'gable-pinch', 88: 'sawtooth-r', 89: 'gable-pinch', 90: 'anvil', 91: 'sawtooth-r', 92: 'sawtooth-l', 93: 'crescent-l', 94: 'cant-left', 95: 'chevron-vault', 96: 'sawtooth-r', 97: 'cant-right', 98: 'chevron-vault', 99: 'tall-gable', 100: 'canyon-r' };
const L = (id, name, sub, hint, burst, rows) => ({
  id, name, sub, hint, burst, solutionAngle: SOL[id] ?? 0, shape: SHAPE[id] || 'rect',
  rows: rows.map(r => r.trim().split(/\s+/)),
});

export const LEVELS = [
  L(1, 'First Burst', 'ONE shot. Destroy them all.', 'Drag to aim. Every glass block needs one hit.', 16, [
    '. . . . . . . . .',
    '. . . . . . . . .',
    '. 1 1 1 1 1 1 1 .',
    '. . . . . . . . .',
    '. . 1 1 1 1 1 . .',
  ]),
  L(2, 'Brick Staircase', 'Angles are everything', 'Diagonal shots can ricochet along the steps.', 19, [
    '. . . . . . . . 4',
    '. . . . . . . 4 .',
    '. . . . . . 4 . .',
    '. . . . . 4 . . .',
    '. . . . 4 . . . .',
    '. . . 4 . . . . .',
    '. . 4 . . . . . .',
    '. 4 . . . . . . .',
    '1 1 1 1 . 1 1 1 1',
  ]),
  L(3, 'TNT Lesson', 'Red barrels go boom', 'Hit the TNT twice, then let the chain work.', 13, [
    '. . . . . . . . .',
    '. 1 1 1 1 1 1 1 .',
    '. 1 . 13 . 13 . 1 .',
    '. . 4 4 4 4 4 . .',
  ]),
  L(4, 'Splitter Garden', 'Dead blocks give life', 'Splitters birth more balls when destroyed.', 10, [
    '. 1 1 1 4 1 1 1 .',
    '. 1 22 1 22 1 22 1 .',
    '. . . . . . . . .',
    '. 4 . 4 . 4 . 4 .',
  ]),
  L(5, 'Mirror Maze', 'Balls obey mirrors', 'The mirror swaps horizontal & vertical speed.', 19, [
    '. . . . . . . 7 .',
    '. . . . . . . 6 .',
    '. . 31 . . . . 7 .',
    '. . . . 25 . . . .',
    '. 4 4 4 4 4 4 4 .',
    '. . . . . . . . .',
  ]),
  L(6, 'Portal Practice', 'In one hole, out the other', 'Balls entering a portal exit its twin.', 32, [
    '. 6 6 . 41 . 6 6 .',
    '. 22 . . 1 . . 22 .',
    '3 3 3 3 3 3 3 3 3',
    '. . . . 41 . . . .',
    '. 1 . 1 . 1 . 1 .',
  ]),
  L(7, 'Gatekeeper', 'Through the gate, twice as many', 'Duo Gates clone passing balls.', 6, [
    '. 1 1 1 1 1 1 1 .',
    '. 4 4 4 4 4 4 4 .',
    '. . . 51 . 51 . . .',
    '. . 1 . . . 1 . .',
  ]),
  L(8, 'Fire & Frost', 'Elemental blocks bite back', 'Ember ignites; Frost chills targets for +2 damage.', 22, [
    '. 61 . 62 . 61 . 62 .',
    '. 4 4 4 4 4 4 4 .',
    '. . . . . . . . .',
    '. 4 . 4 . 4 . 4 .',
  ]),
  L(9, 'The Vault', 'Keys open locks', 'Kill the Key Block first — Locked blocks are invulnerable.', 44, [
    '. 86 86 . 86 86 . 86 .',
    '. . . 85 . . . . .',
    '. 87 . 1 1 . 87 . .',
    '. . . . . . . . .',
    '. 4 4 . . . 4 4 .',
  ]),
  L(10, 'Diamond Line', 'Twelve-hit diamonds', 'Splitter help required. Do not waste balls on clutter.', 17, [
    '. 8 . 8 . 8 . 8 .',
    '. 25 . 25 . 25 . 25 .',
    '. 1 1 1 1 1 1 1 .',
  ]),
  L(11, 'Demolition', 'Chain reactions', 'One spark should clear the shelf.', 3, [
    '. . . 18 . . . . .',
    '. 13 13 13 13 13 13 . .',
    '. 12 . 12 . 12 . 12 .',
    '. 1 1 1 1 1 1 1 .',
  ]),
  L(12, 'Row Rocket', 'Sideways thinking', 'Rocket Blocks blast whole rows.', 30, [
    '. 4 4 4 4 4 4 4 .',
    '. 16 . . 5 . . 16 .',
    '. 1 1 1 1 1 1 1 .',
    '. 4 . . . . . . 4',
  ]),
  L(13, 'Prism Panic', 'Everything lately', 'Prisms cycle their exit angle every hit.', 7, [
    '. 8 . . . . . 8 .',
    '. . 38 . . . 38 . .',
    '. 60 . . . . . 60 .',
    '. 1 1 1 4 1 1 1 .',
    '. . . . . . . . .',
  ]),
  L(14, 'Poison Garden', 'Slow death', 'Burns & poison keep killing after your last ball drains.', 38, [
    '. 64 . 65 . 64 . 65 .',
    '. 4 4 4 . 4 4 4 .',
    '. 1 . 1 . 1 . 1 .',
  ]),
  L(15, 'Magnet Trouble', 'Fields bend fate', 'Magnets snap ball angles — plan around them.', 44, [
    '. . 8 . . . 8 . .',
    '. 73 . . . . . 73 .',
    '. . . 8 . 8 . . .',
    '. . . . . . . . .',
    '. 4 4 4 4 4 4 4 .',
  ]),
  L(16, 'Locked & Loaded', 'Open says me', 'Two keys, two vaults, one burst.', 26, [
    '. 86 . 87 . 87 . 86 .',
    '. 85 . . . . . 85 .',
    '. 4 4 4 4 4 4 4 .',
    '. . . 22 . 22 . . .',
  ]),
  L(17, 'Cluster Luck', 'Delayed boom', 'Cluster bombs detonate twice. Be patient.', 13, [
    '. 4 4 4 4 4 4 4 .',
    '. . 15 . . . 15 . .',
    '. 13 . . 13 . . 13 .',
    '. 1 1 . 1 1 . 1 1',
  ]),
  L(18, 'Column Mortar', 'Vertical answers', 'Mortar Blocks blast whole columns.', 40, [
    '. . . 17 . 17 . . .',
    '. 6 . 4 4 4 . 6 .',
    '. 6 . 4 . 4 . 6 .',
    '. 6 . 4 4 4 . 6 .',
    '. 1 1 1 1 1 1 1 .',
  ]),
  L(19, 'Regenerator', 'Finish it fast', 'Regenerators heal if you leave them alone.', 26, [
    '. . 93 . . . 93 . .',
    '. 6 6 6 93 6 6 6 .',
    '. . . . . . . . .',
    '. 24 . 24 . 24 . 24 .',
    '. 1 1 1 1 1 1 1 .',
  ]),
  L(20, 'Phasing', 'Now you see it…', 'Phase blocks are ghostly half the time.', 36, [
    '. 94 . 94 . 94 . 94 .',
    '. 8 . 8 . 8 . 8 .',
    '. . . 29 . 29 . . .',
    '. 4 4 4 . 4 4 4 .',
  ]),
  L(21, 'Chaos Theory', 'Random is a strategy', 'Chaos Cubes & Rainbow Blocks do anything.', 8, [
    '. 97 . 98 . 97 . 98 .',
    '. 80 . . 80 . . 80 .',
    '. 11 12 13 14 13 12 11 .',
    '. 1 1 1 1 1 1 1 .',
  ]),
  L(22, 'Aegis', 'Shields first', 'Strip the shield, then crack the core.', 12, [
    '. . . 91 . 91 . . .',
    '. 92 . 8 . 8 . 92 .',
    '. . . . . . . . .',
    '. 26 . 26 . 26 . 26 .',
    '. 4 4 4 4 4 4 4 .',
  ]),
  L(23, 'Crossfire Quake', 'Rows meet columns', 'Earthquake Blocks blast both ways.', 34, [
    '. . . . 19 . . . .',
    '. 6 6 6 6 6 6 6 .',
    '. . . . 19 . . . .',
    '. 1 1 1 1 1 1 1 .',
  ]),
  L(24, 'Golden Idol', 'Strike it rich', 'The Idol pays 2000 — if you can reach it.', 8, [
    '. . . . 99 . . . .',
    '. 8 8 . . . 8 8 .',
    '. 8 . . 88 . . 8 .',
    '. . . . . . . . .',
    '. 30 . 30 . 30 . 30 .',
    '. 1 1 1 1 1 1 1 .',
  ]),
  L(25, 'Splitter Armor', 'It breaks into pieces', 'Killing Splitter Armor spawns glass you must also clear.', 38, [
    '. 95 . 95 . 95 . 95 .',
    '. 6 6 6 6 6 6 6 .',
    '. . . . . . . . .',
    '. 23 . 23 . 23 . 23 .',
    '. 4 . 4 . 4 . 4 .',
  ]),
  L(26, 'Mini-Boss', 'Core #96', 'It pulses, explodes, and splits. Good luck.', 32, [
    '. . . . 96 . . . .',
    '. 8 8 8 . 8 8 8 .',
    '. 92 . . . . . 92 .',
    '. . . 30 . 30 . . .',
    '. 1 1 1 1 1 1 1 .',
  ]),
  L(27, 'Singularity', 'End of the shelf', 'A bomb that also births balls.', 22, [
    '. 20 . 20 . 20 . 20 .',
    '. 9 9 9 9 9 9 9 .',
    '. . . . . . . . .',
    '. 1 1 . 1 1 . 1 1',
  ]),
  L(28, 'The Armory', 'Everything you have learned', 'Keys, gates, mirrors, explosives. One burst.', 24, [
    '. 86 . 31 . 32 . 86 .',
    '. 85 . . 8 . . 85 .',
    '. 13 13 51 51 13 13 . .',
    '. 8 . 8 8 8 . 8 .',
    '. . . . . . . . .',
    '. 87 . 87 . 87 . . .',
  ]),
  L(29, 'Storm Shelf', 'Lightning weather', 'Storm Blocks zap their neighbours on every hit.', 42, [
    '. 63 . 63 . 63 . 63 .',
    '. 8 8 8 8 8 8 8 .',
    '. . 70 . . . 70 . .',
    '. 4 4 . 4 4 . 4 4',
    '. . . 79 . 79 . . .',
  ]),
  L(30, 'THE CORE', 'Final burst', 'Shielded, pulsing, explosive. End it.', 21, [
    '. . . . 100 . . . .',
    '. 91 . 8 . 8 . 91 .',
    '. . . . . . . . .',
    '. 30 . 30 . 30 . 30 .',
    '. 20 . 20 . 20 . 20 .',
    '. 9 9 9 9 9 9 9 .',
    '. 1 1 1 1 1 1 1 .',
  ]),
  // ---- Gallery levels: showcase the full catalogue -------------------------
  L(31, 'Portal Gallery', 'Ten ways through', 'Every portal type, live.', 52, [
    '. 1 1 1 1 1 1 1 .',
    '. 42 43 44 . 46 47 48 .',
    '. 48 47 46 . 44 43 42 .',
    '. 49 50 . 45 45 . 49 50',
    '. 51 22 1 1 1 22 51 .',
    '. 21 . 27 . 28 . 1 .',
  ]),
  L(32, 'Gate Gallery', 'Pass through, multiply', 'Every gate type, live.', 30, [
    '. 1 4 1 4 1 4 1 .',
    '. 52 53 54 55 56 57 58 .',
    '. . . 59 . 60 . . .',
    '. 22 . 24 . 22 . 24 .',
  ]),
  L(33, 'Deflector Gallery', 'Aim is negotiable here', 'Every deflector type, live.', 38, [
    '. 1 1 1 1 1 1 1 .',
    '. 39 . 22 . 22 . 40 .',
    '. 33 34 35 36 37 38 . .',
  ]),
  L(34, 'Elemental Gallery', 'Fields & reactions', 'Pierce, EMP, magnets, sponges and more.', 23, [
    '. 66 67 68 69 71 72 74 76',
    '. 75 77 78 3 3 10 2 1',
    '. 1 1 1 4 4 1 1 .',
    '. 26 . . . . . 26 .',
  ]),
  L(35, 'Special Gallery', 'The full vault', 'Orbs, hearts, chests and a boulder.', 40, [
    '. 81 82 83 84 89 90 2 10',
    '. 1 1 1 1 1 1 1 .',
    '. 21 . 27 . 28 . 1 .',
    '. . 4 . . . 4 . .',
  ]),
  L(36, 'Diagonal Ascent', 'Angles are everything', 'Diagonal shots can ricochet along the steps. Start steep, let walls help.', 29, [
    '. . . . . . . 3 .',
    '. . . . . 1 3 . .',
    '. . . . 1 4 . . .',
    '. . . . 3 . . . .',
    '. . 1 6 . . . . .',
    '1 1 1 1 1 1 4 4 .',
  ]),
  L(37, 'Rocket Rows', 'Sideways thinking', 'Rocket and Mortar blocks blast whole rows and columns. Hit them and let geometry clear the shelf.', 44, [
    '4 4 . 4 . 6 16 6 6',
    '6 . 6 4 4 . 3 3 4',
    '. . 4 . 4 1 1 17 .',
    '1 1 1 . . 1 1 1 1',
  ]),
  L(38, 'The Guardian', 'Shields first, core second', 'Strip shields and feed splitters into the boss. Finish it before it regenerates or phases.', 24, [
    '1 6 4 . 91 . 4 4 1',
    '22 26 26 26 . . 23 . 23',
    '91 . 92 . 4 8 . 8 91',
    '4 1 1 . 4 1 . . 4',
  ]),
  L(39, 'Crossfire Line', 'Sideways thinking', 'Rocket and Mortar blocks blast whole rows and columns. Hit them and let geometry clear the shelf.', 43, [
    '6 16 6 6 . . 6 6 4',
    '4 . 1 4 1 4 4 . 3',
    '. . 4 4 1 17 . 4 .',
    '1 . 1 1 1 . 1 1 1',
  ]),
  L(40, 'Powder Line', 'One spark should do it', 'Ignite the explosive row once and let the chain reaction clear the shelf.', 21, [
    '3 4 1 1 4 3 4 3 .',
    '13 12 13 . 12 . 13 . 4',
    '1 . 1 4 . 1 . 1 4',
  ]),
  L(41, 'Deep Vault', 'Keys open locks', 'Kill the Key Block first. Locked blocks are invulnerable until the key falls.', 45, [
    '. . 86 86 . 86 86 86 .',
    '. . 85 . 22 . . . .',
    '. 87 . 1 1 1 . 87 1',
    '4 . 1 4 1 4 1 . 4',
  ]),
  L(42, 'Core Chamber', 'Shields first, core second', 'Strip shields and feed splitters into the boss. Finish it before it regenerates or phases.', 11, [
    '1 4 6 . 91 . 4 3 1',
    '22 . . 23 26 26 23 22 23',
    '. . 91 91 8 . 91 . .',
    '4 1 4 4 4 4 . 4 4',
  ]),
  L(43, 'Mortar Pit', 'Sideways thinking', 'Rocket and Mortar blocks blast whole rows and columns. Hit them and let geometry clear the shelf.', 28, [
    '4 4 6 6 4 . 16 6 .',
    '. . . . 3 1 3 6 .',
    '4 . . 1 1 . . 17 .',
    '1 1 1 1 1 1 1 1 1',
  ]),
  L(44, 'Siege Line', 'Splitters feed the fight', 'Destroy splitters in the middle row to multiply your balls against the wall above.', 16, [
    '4 3 . . 4 . . 4 6',
    '23 23 . . 22 23 22 25 22',
    '4 1 . 4 1 1 . . 1',
  ]),
  L(45, 'Clone Corridor', 'Through the gate, twice as many', 'Aim through the gates so cloning twins fly up into the dense rows above.', 20, [
    '4 1 4 3 3 4 . 1 1',
    '4 6 . 4 4 6 . 6 .',
    '. . . . 58 . 58 . .',
    '. 24 . 1 24 24 1 22 .',
  ]),
  L(46, 'Aegis Prime', 'Shields first, core second', 'Strip shields and feed splitters into the boss. Finish it before it regenerates or phases.', 51, [
    '1 3 4 . 91 . 3 4 1',
    '23 22 23 . 22 . . 26 .',
    '91 92 . . . 92 . 91 92',
    '4 4 4 1 . 1 4 1 4',
  ]),
  L(47, 'Crossfire Line II', 'Sideways thinking', 'Rocket and Mortar blocks blast whole rows and columns. Hit them and let geometry clear the shelf.', 29, [
    '. 16 6 4 4 . . . 4',
    '. 3 . 4 4 1 . . 3',
    '1 . . 4 . 17 1 4 .',
    '1 1 1 1 1 1 1 1 1',
  ]),
  L(48, 'Staircase II', 'Angles are everything', 'Diagonal shots can ricochet along the steps. Start steep, let walls help.', 27, [
    '. . . . . . . 4 .',
    '. . . . . 1 4 . .',
    '. . . . 1 6 . . .',
    '. . . 1 4 . . . .',
    '. . . 6 . . . . .',
    '1 1 4 1 . 1 4 1 1',
  ]),
  L(49, 'Locked Away', 'Keys open locks', 'Kill the Key Block first. Locked blocks are invulnerable until the key falls.', 80, [
    '86 86 . 86 86 86 86 86 86',
    '. . . . . . 22 85 .',
    '1 87 1 1 . . . 87 1',
    '1 . 4 4 . 4 . 4 .',
  ]),
  L(50, 'Core Chamber II', 'Shields first, core second', 'Strip shields and feed splitters into the boss. Finish it before it regenerates or phases.', 27, [
    '1 3 3 . 91 . 4 4 1',
    '. 22 . . 22 22 . 26 22',
    '. 91 . . . 91 92 8 4',
    '4 1 4 1 . 4 4 4 4',
  ]),
  L(51, 'The Slipway', 'In one hole, out the other', 'Balls entering a portal exit its twin. Angle into the upper portal to reach the far side.', 40, [
    '6 6 4 7 41 6 4 6 4',
    '4 . 1 22 . 1 . . 22',
    '3 3 3 3 41 3 4 4 3',
    '. . 1 1 . . 1 1 .',
  ]),
  L(52, 'Boom Garden', 'One spark should do it', 'Ignite the explosive row once and let the chain reaction clear the shelf.', 30, [
    '. 6 4 4 7 1 6 6 6',
    '11 4 13 11 . . 13 12 1',
    '. . 4 . 1 1 . . 1',
  ]),
  L(53, 'Gate Barrage', 'Through the gate, twice as many', 'Aim through the gates so cloning twins fly up into the dense rows above.', 21, [
    '7 4 7 1 6 6 1 1 1',
    '. 4 . 4 . 6 6 . 6',
    '. . 55 . . . 55 . .',
    '1 24 1 . 1 24 . 22 .',
  ]),
  L(54, 'Core Chamber Redux', 'Shields first, core second', 'Strip shields and feed splitters into the boss. Finish it before it regenerates or phases.', 15, [
    '1 4 6 . 92 . 6 4 1',
    '. 22 22 . 26 . . . .',
    '. . . . 4 . . 91 4',
    '1 . 4 1 4 4 1 4 1',
  ]),
  L(55, 'Row Zero', 'Sideways thinking', 'Rocket and Mortar blocks blast whole rows and columns. Hit them and let geometry clear the shelf.', 44, [
    '6 6 16 4 . 6 6 4 6',
    '. 7 . 7 6 . 7 1 .',
    '1 . 4 4 4 17 . . 1',
    '1 1 . 1 1 1 1 1 1',
  ]),
  L(56, 'Staircase II II', 'Angles are everything', 'Diagonal shots can ricochet along the steps. Start steep, let walls help.', 38, [
    '. . . . . . . 4 .',
    '. . . . . . 7 . .',
    '. . . . 1 4 . . .',
    '. . . . 7 . . . .',
    '. . 1 6 . . . . .',
    '1 1 1 1 1 . 1 1 4',
  ]),
  L(57, 'Clone Corridor II', 'Through the gate, twice as many', 'Aim through the gates so cloning twins fly up into the dense rows above.', 5, [
    '7 1 6 7 7 6 1 6 6',
    '. . 4 . 6 6 6 4 .',
    '. . 51 . . . 51 . .',
    '1 24 1 . 1 . 22 22 .',
  ]),
  L(58, 'The Guardian II', 'Shields first, core second', 'Strip shields and feed splitters into the boss. Finish it before it regenerates or phases.', 19, [
    '. 6 6 . 91 . 6 7 1',
    '23 . 22 23 22 26 . 23 23',
    '91 . . 92 . . 91 91 .',
    '1 1 4 1 4 4 1 1 4',
  ]),
  L(59, 'Mortar Pit II', 'Sideways thinking', 'Rocket and Mortar blocks blast whole rows and columns. Hit them and let geometry clear the shelf.', 47, [
    '. 4 6 6 4 6 16 . 6',
    '. 4 . 6 . 6 . . 6',
    '1 4 . 1 1 4 1 17 4',
    '1 1 1 1 1 1 1 . 1',
  ]),
  L(60, 'Powder Line II', 'One spark should do it', 'Ignite the explosive row once and let the chain reaction clear the shelf.', 51, [
    '7 . 1 6 7 4 . 4 7',
    '11 4 13 . 4 11 13 . .',
    '3 1 1 4 1 3 3 4 3',
  ]),
  L(61, 'Clone Corridor Redux', 'Through the gate, twice as many', 'Aim through the gates so cloning twins fly up into the dense rows above.', 11, [
    '6 7 4 7 . 7 7 . 6',
    '. 6 4 6 4 . 6 4 4',
    '. . 51 . 51 . . . .',
    '24 1 24 1 24 1 . . 22',
  ]),
  L(62, 'Elemental Field', 'Fields and reactions', 'Elemental blocks keep working after your last ball drains. Ignite, poison, then let damage over time finish.', 46, [
    '61 61 61 61 63 64 61 65 .',
    '6 6 6 6 . 6 7 6 6',
    '. 1 . 1 4 1 4 4 1',
  ]),
  L(63, 'Crossfire Line Redux', 'Sideways thinking', 'Rocket and Mortar blocks blast whole rows and columns. Hit them and let geometry clear the shelf.', 59, [
    '4 16 . 6 4 4 6 6 4',
    '. 6 6 1 1 7 4 7 6',
    '1 4 1 1 4 4 . 17 4',
    '1 1 1 1 1 . 1 1 1',
  ]),
  L(64, 'Shelf Life', 'One spark should do it', 'Ignite the explosive row once and let the chain reaction clear the shelf.', 26, [
    '4 6 6 6 6 4 6 6 .',
    '13 . 13 11 1 1 13 . .',
    '4 1 . 1 3 . 4 3 .',
  ]),
  L(65, 'Locked Away II', 'Keys open locks', 'Kill the Key Block first. Locked blocks are invulnerable until the key falls.', 55, [
    '86 86 86 86 86 86 86 . 86',
    '. . . . . 85 . 22 .',
    '. 87 . . 1 . . 87 1',
    '1 . 4 4 4 4 4 . 1',
  ]),
  L(66, 'Angle Economy', 'Balls obey planes', 'Ramp planes reflect at the true incidence angle. Bounce shots off them into the top row.', 11, [
    '1 1 . 1 1 1 4 4 4',
    '23 . . . 23 22 . . 23',
    '. 35 . 31 . 33 31 . .',
  ]),
  L(67, 'Row Zero II', 'Sideways thinking', 'Rocket and Mortar blocks blast whole rows and columns. Hit them and let geometry clear the shelf.', 55, [
    '6 4 6 6 6 4 16 . 6',
    '. 8 . 7 . . . 8 1',
    '1 1 . 1 1 1 . 17 4',
    '1 1 1 1 1 1 . 1 1',
  ]),
  L(68, 'Shelf Life II', 'One spark should do it', 'Ignite the explosive row once and let the chain reaction clear the shelf.', 45, [
    '7 . 7 1 . 6 . 8 .',
    '13 4 13 13 13 1 13 . 12',
    '4 . 1 1 3 3 4 3 1',
    '82 . 1 1 1 . 82 82 .',
  ]),
  L(69, 'The Treasury', 'Keys open locks', 'Kill the Key Block first. Locked blocks are invulnerable until the key falls.', 76, [
    '86 86 86 86 86 86 86 86 86',
    '. 85 . . 22 . . . .',
    '. 87 1 1 1 1 . 87 .',
    '1 4 . 4 . 4 . 4 4',
  ]),
  L(70, 'Burning Garden', 'Fields and reactions', 'Elemental blocks keep working after your last ball drains. Ignite, poison, then let damage over time finish.', 71, [
    '. 65 65 65 64 65 . 65 63',
    '8 7 7 8 7 8 7 7 .',
    '. 4 . 1 1 4 4 1 .',
    '79 . . . . . 3 . 3',
  ]),
  L(71, 'Rocket Rows II', 'Sideways thinking', 'Rocket and Mortar blocks blast whole rows and columns. Hit them and let geometry clear the shelf.', 39, [
    '6 4 16 6 4 6 4 6 4',
    '. 7 1 6 7 . . . .',
    '. . 4 17 1 . 1 1 4',
    '. 1 1 1 1 1 . 1 1',
  ]),
  L(72, 'Rampart', 'Splitters feed the fight', 'Destroy splitters in the middle row to multiply your balls against the wall above.', 55, [
    '7 6 8 7 8 7 8 . 6',
    '23 . . 22 . 25 23 . .',
    '4 . 1 1 1 . 4 4 1',
    '. 13 1 . . . . 1 .',
  ]),
  L(73, 'The Treasury II', 'Keys open locks', 'Kill the Key Block first. Locked blocks are invulnerable until the key falls.', 51, [
    '. . 86 86 . . 86 86 86',
    '. . 22 . . . . 85 .',
    '. 1 . . . 1 1 87 1',
    '1 . . 1 4 4 . 4 .',
  ]),
  L(74, 'The Guardian Redux', 'Shields first, core second', 'Strip shields and feed splitters into the boss. Finish it before it regenerates or phases.', 48, [
    '. 8 7 . 91 . 6 7 .',
    '23 . 22 22 26 26 . . .',
    '91 . 4 92 8 . 8 91 8',
    '1 . 4 1 1 1 4 4 4',
  ]),
  L(75, 'Obsidian Row', 'Twelve-hit diamonds', 'Splitter help required. Do not waste balls on clutter — birth balls under the gems.', 14, [
    '. 8 8 . . . 8 . .',
    '23 . 23 . . . 25 . 26',
    '1 1 89 . 1 89 1 1 1',
  ]),
  L(76, 'Shelf Life Redux', 'One spark should do it', 'Ignite the explosive row once and let the chain reaction clear the shelf.', 36, [
    '1 8 6 6 6 1 . 7 .',
    '. . 13 13 . . 13 . .',
    '. 1 1 4 3 . . . 3',
    '82 . 82 . 82 1 1 . 82',
  ]),
  L(77, 'Locked Away Redux', 'Keys open locks', 'Kill the Key Block first. Locked blocks are invulnerable until the key falls.', 44, [
    '. . 86 86 . . . 86 86',
    '. . 85 . . . . 22 .',
    '. 87 . 1 1 . . 87 .',
    '4 4 4 4 4 . 4 . 4',
  ]),
  L(78, 'Elemental Field II', 'Fields and reactions', 'Elemental blocks keep working after your last ball drains. Ignite, poison, then let damage over time finish.', 73, [
    '65 . 65 62 61 . 62 65 .',
    '8 . 7 . 8 8 8 8 .',
    '. 4 1 4 1 4 4 4 4',
    '. 3 . 3 3 . 79 . 79',
  ]),
  L(79, 'Wild Shelf', 'Random is a strategy', 'Chaos blocks do anything. Cover the field and let explosions and splits chain.', 31, [
    '. 98 98 98 . 98 . 80 97',
    '. . . 11 12 . . 14 11',
    '1 4 82 82 1 . 4 82 4',
  ]),
  L(80, 'Ricochet Steps', 'Angles are everything', 'Diagonal shots can ricochet along the steps. Start steep, let walls help.', 56, [
    '. 8 1 . . . . . .',
    '. . 6 . . . . . .',
    '. . . 6 1 . . . .',
    '. . . . 8 . . . .',
    '. . . . . 7 1 . .',
    '1 1 . 1 1 1 4 1 4',
  ]),
  L(81, 'Deep Vault II', 'Keys open locks', 'Kill the Key Block first. Locked blocks are invulnerable until the key falls.', 45, [
    '. 86 . 86 86 86 86 . .',
    '. . 85 . . . . . .',
    '1 87 1 1 . 1 . 87 1',
    '. 4 . 4 4 4 . 1 4',
  ]),
  L(82, 'Angle Economy II', 'Balls obey planes', 'Ramp planes reflect at the true incidence angle. Bounce shots off them into the top row.', 18, [
    '. 4 4 1 1 4 1 4 4',
    '22 . 22 22 23 . . . 23',
    '. 32 36 34 31 38 34 . .',
  ]),
  L(83, 'Unpredictable', 'Random is a strategy', 'Chaos blocks do anything. Cover the field and let explosions and splits chain.', 14, [
    '. 97 . . 97 . . 98 97',
    '. . 14 . 12 12 . . .',
    '4 82 4 4 1 81 1 1 .',
  ]),
  L(84, 'Staircase II Redux', 'Angles are everything', 'Diagonal shots can ricochet along the steps. Start steep, let walls help.', 64, [
    '. 8 . . . . . . .',
    '. . 9 1 . . . . .',
    '. . . 9 1 . . . .',
    '. . . . 9 1 . . .',
    '. . . . . 7 1 . .',
    '1 4 1 4 4 4 1 4 4',
  ]),
  L(85, 'Crossfire Line Encore', 'Sideways thinking', 'Rocket and Mortar blocks blast whole rows and columns. Hit them and let geometry clear the shelf.', 80, [
    '4 6 16 6 4 4 6 6 6',
    '8 . 9 . 7 9 7 . 8',
    '4 . 4 1 . . . 17 4',
    '1 . 1 . . 1 1 1 1',
  ]),
  L(86, 'Aegis Prime II', 'Shields first, core second', 'Strip shields and feed splitters into the boss. Finish it before it regenerates or phases.', 40, [
    '. 7 8 . 93 . 8 8 .',
    '. . . . . 22 . 26 23',
    '8 . . 8 92 . 4 4 .',
    '4 . 1 4 1 1 1 4 4',
  ]),
  L(87, 'Entropy', 'Random is a strategy', 'Chaos blocks do anything. Cover the field and let explosions and splits chain.', 28, [
    '. . 98 98 8 7 . 9 6',
    '14 12 . 12 12 14 14 11 .',
    '4 1 4 . 1 1 . 1 .',
  ]),
  L(88, 'Ricochet Steps II', 'Angles are everything', 'Diagonal shots can ricochet along the steps. Start steep, let walls help.', 58, [
    '. . . . . . . 7 .',
    '. . . . . 1 9 . .',
    '. . . . . 8 . . .',
    '. . . 1 8 . . . .',
    '. . . 8 . . . . .',
    '1 . 4 1 4 1 4 1 1',
  ]),
  L(89, 'Mortar Pit Redux', 'Sideways thinking', 'Rocket and Mortar blocks blast whole rows and columns. Hit them and let geometry clear the shelf.', 64, [
    '. 6 . 6 6 4 . 16 .',
    '7 7 . . 8 7 7 . 8',
    '4 1 4 . 4 4 1 17 1',
    '. 1 1 1 1 1 1 1 1',
  ]),
  L(90, 'Toxic Shelf', 'Fields and reactions', 'Elemental blocks keep working after your last ball drains. Ignite, poison, then let damage over time finish.', 80, [
    '61 . 64 . 61 64 . 64 .',
    '7 8 7 7 8 8 7 7 8',
    '. 1 . . 1 4 4 4 4',
    '70 70 . . . 79 . 79 .',
  ]),
  L(91, 'Unpredictable II', 'Random is a strategy', 'Chaos blocks do anything. Cover the field and let explosions and splits chain.', 14, [
    '. . . . 98 98 8 7 .',
    '14 14 12 . 14 . 13 13 .',
    '1 81 4 81 . . 1 81 81',
  ]),
  L(92, 'Demolition Shelf', 'One spark should do it', 'Ignite the explosive row once and let the chain reaction clear the shelf.', 55, [
    '9 1 9 1 9 8 . . 7',
    '11 . 13 . 1 11 13 . 11',
    '1 3 3 3 . 1 1 4 .',
    '82 82 82 82 1 1 1 1 1',
  ]),
  L(93, 'Aegis Prime Redux', 'Shields first, core second', 'Strip shields and feed splitters into the boss. Finish it before it regenerates or phases.', 27, [
    '. 9 7 . 96 . 9 7 .',
    '23 22 . 26 . 23 . . 22',
    '8 . 92 92 . 8 4 8 .',
    '. . 1 4 4 1 1 1 1',
  ]),
  L(94, 'Boss Room', 'Shields first, core second', 'Strip shields and feed splitters into the boss. Finish it before it regenerates or phases.', 34, [
    '. 8 7 . 94 . 8 8 .',
    '23 23 22 26 . 26 22 23 23',
    '91 91 4 4 4 . . . 91',
    '. 4 1 1 4 1 1 4 1',
  ]),
  L(95, 'Unpredictable Redux', 'Random is a strategy', 'Chaos blocks do anything. Cover the field and let explosions and splits chain.', 14, [
    '97 97 . . . . . . 98',
    '. 14 . . 13 . 11 11 .',
    '81 . . 4 81 . 1 82 1',
  ]),
  L(96, 'The Long Diagonal', 'Angles are everything', 'Diagonal shots can ricochet along the steps. Start steep, let walls help.', 63, [
    '. 8 1 . . . . . .',
    '. . 7 1 . . . . .',
    '. . . 7 1 . . . .',
    '. . . . 8 . . . .',
    '. . . . . 7 1 . .',
    '. 4 4 . 1 1 4 . 4',
  ]),
  L(97, 'The Multiplier', 'Through the gate, twice as many', 'Aim through the gates so cloning twins fly up into the dense rows above.', 35, [
    '7 . 9 7 9 7 8 1 9',
    '4 4 . 6 6 6 6 4 6',
    '. . 51 . 58 . . . .',
    '1 22 22 1 . 22 1 24 1',
  ]),
  L(98, 'Aegis Prime Encore', 'Shields first, core second', 'Strip shields and feed splitters into the boss. Finish it before it regenerates or phases.', 36, [
    '1 7 7 . 94 . 8 8 .',
    '. . . . 23 23 23 . .',
    '. 4 . . . 92 . . .',
    '. 1 4 . 1 4 1 4 1',
  ]),
  L(99, 'Core Antechamber', 'Shields first, core second', 'Strip shields and feed splitters into the mini-core. Finish it before it pulses apart.', 44, [
    '. 8 8 96 8 8 . . .',
    '. 91 . . . . . 91 .',
    '. 26 . 25 . 25 . 26 .',
    '. 9 9 9 9 9 9 9 .',
    '. 1 1 1 1 1 1 1 .',
  ]),
  L(100, 'THE FINAL CORE', 'Everything you have learned', 'Shielded, pulsing, explosive. End it — again, bigger.', 20, [
    '. 91 . 8 100 8 . 91 .',
    '. 30 . 30 . 30 . 30 .',
    '. 20 . 20 . 20 . 20 .',
    '. 9 9 9 9 9 9 9 .',
    '. 1 1 1 1 1 1 1 .',
  ]),
];

export const levelById = id => LEVELS.find(l => l.id === id);

// Endless mode: seeded procedural level drawing on the FULL 100-block catalogue.
// Burst scales with total destructible HP so runs are challenging but fair.
export function generateEndless(seed) {
  let s = seed >>> 0 || 1;
  const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  const pick = arr => arr[Math.floor(rnd() * arr.length)];
  const rows = [];
  const kinds = [1, 3, 4, 6, 11, 13, 22, 23, 61, 64, 71, 81, 83, 85, 86, 91, 94, 97, 98, 99];
  const utils = [31, 32, 41, 51, 55, 58];
  let hpTotal = 0;
  const hpOf = gid => ({ 1: 1, 3: 2, 4: 3, 6: 6, 11: 1, 13: 2, 22: 2, 23: 3, 61: 3, 64: 3, 71: 2, 81: 1, 83: 2, 85: 2, 86: 5, 91: 10, 94: 8, 97: 8, 98: 9, 99: 10 }[gid] || 3);
  for (let r = 0; r < 6; r++) {
    const row = [];
    for (let c = 0; c < 9; c++) {
      if (rnd() < 0.32) { row.push('.'); continue; }
      const gid = rnd() < 0.12 ? pick(utils) : pick(kinds);
      row.push(String(gid));
      if (!utils.includes(gid)) hpTotal += hpOf(gid);
    }
    rows.push(row);
  }
  // Guarantee every Locked Block (86/87) has at least one Key Block (85).
  const hasLocked = rows.some(row => row.some(t => t === '86' || t === '87'));
  const hasKey = rows.some(row => row.some(t => t === '85'));
  if (hasLocked && !hasKey) {
    const innerEmpty = [];
    const allEmpty = [];
    for (let r = 0; r < 6; r++) {
      for (let c = 0; c < 9; c++) {
        if (rows[r][c] === '.') {
          allEmpty.push([r, c]);
          if (r >= 1 && c >= 1 && c <= 7) innerEmpty.push([r, c]);
        }
      }
    }
    const emptySlots = innerEmpty.length ? innerEmpty : allEmpty;
    if (emptySlots.length) {
      const [kr, kc] = pick(emptySlots);
      rows[kr][kc] = '85';
      hpTotal += hpOf(85);
    } else {
      const nonLocked = [];
      const locked = [];
      for (let r = 0; r < 6; r++) {
        for (let c = 0; c < 9; c++) {
          const t = rows[r][c];
          const gid = Number(t);
          if (t === '86' || t === '87') locked.push([r, c]);
          else if (!utils.includes(gid)) nonLocked.push([r, c]);
        }
      }
      const fallbacks = nonLocked.length ? nonLocked : locked;
      if (fallbacks.length) {
        const [kr, kc] = pick(fallbacks);
        hpTotal += hpOf(85) - hpOf(Number(rows[kr][kc]));
        rows[kr][kc] = '85';
      }
    }
  }
  // Prevent indestructible mirrors (31/32) from sealing off any destructible block.
  const isMirrorWall = t => t === '31' || t === '32';
  const isDestructible = t => t !== '.' && !utils.includes(Number(t));
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  for (let iter = 0; iter < 54; iter++) {
    const reached = Array.from({ length: 6 }, () => Array(9).fill(false));
    const q = [];
    for (let c = 0; c < 9; c++) {
      for (const r of [0, 5]) {
        if (!isMirrorWall(rows[r][c]) && !reached[r][c]) {
          reached[r][c] = true;
          q.push([r, c]);
        }
      }
    }
    while (q.length) {
      const [r, c] = q.shift();
      for (const [dr, dc] of dirs) {
        const nr = r + dr, nc = c + dc;
        if (nr < 0 || nr >= 6 || nc < 0 || nc >= 9 || reached[nr][nc]) continue;
        if (isMirrorWall(rows[nr][nc])) continue;
        reached[nr][nc] = true;
        q.push([nr, nc]);
      }
    }
    let seedCell = null;
    for (let r = 0; r < 6 && !seedCell; r++) {
      for (let c = 0; c < 9; c++) {
        if (isDestructible(rows[r][c]) && !reached[r][c]) { seedCell = [r, c]; break; }
      }
    }
    if (!seedCell) break;
    // Collect unreachable pocket and bordering mirror walls.
    const inPocket = Array.from({ length: 6 }, () => Array(9).fill(false));
    const pq = [seedCell];
    inPocket[seedCell[0]][seedCell[1]] = true;
    const borderMirrors = new Map();
    while (pq.length) {
      const [r, c] = pq.shift();
      for (const [dr, dc] of dirs) {
        const nr = r + dr, nc = c + dc;
        if (nr < 0 || nr >= 6 || nc < 0 || nc >= 9) continue;
        if (isMirrorWall(rows[nr][nc])) {
          const key = `${nr},${nc}`;
          if (!borderMirrors.has(key)) borderMirrors.set(key, [nr, nc]);
        } else if (!inPocket[nr][nc]) {
          inPocket[nr][nc] = true;
          pq.push([nr, nc]);
        }
      }
    }
    const candidates = [...borderMirrors.values()];
    if (!candidates.length) break;
    const preferred = candidates.filter(([mr, mc]) =>
      mr === 0 || mr === 5 || dirs.some(([dr, dc]) => {
        const nr = mr + dr, nc = mc + dc;
        return nr >= 0 && nr < 6 && nc >= 0 && nc < 9 && reached[nr][nc];
      })
    );
    const [mr, mc] = (preferred.length ? preferred : candidates)[0];
    rows[mr][mc] = '.';
  }
  if (hpTotal < 20) return generateEndless(seed + 1);
  const candidates = SHAPES.filter(sh => sh.id !== 'rect' && shapeFitsLevel(sh, { rows }));
  const shape = candidates.length ? pick(candidates).id : 'gable-pinch';
  return {
    id: 9000 + (seed % 1000), name: `Endless #${seed}`, sub: 'Procedural — full catalogue',
    hint: 'One burst. How deep can you go?', burst: Math.ceil(hpTotal * 0.9) + 10,
    solutionAngle: 0, shape, rows,
  };
}
