// 30 campaign levels. Rows are 9 columns; '.' = empty, number = block id.
// solutionAngle (degrees from straight-up, -78..78) is a *designer-verified*
// winning angle found by tools/solve.mjs and asserted by the test suite —
// it is never shown to the player as the answer (only a vague hint after fails).

// Verified winning angles (tools/solve.mjs sweep; asserted in tests).
const SOL = { 1: 67, 2: -55, 3: -63, 4: 45, 5: -67, 6: -61, 7: 69, 8: -69, 9: -69, 10: -69, 11: 1, 12: -69, 13: -65, 14: 71, 15: 65, 16: -67, 17: -71, 18: 69, 19: -61, 20: -69, 21: 65, 22: -39, 23: -67, 24: -55, 25: 71, 26: -73, 27: -57, 28: 31, 29: 69, 30: -47, 31: -65, 32: -39, 33: -29, 34: -67, 35: -53 };
const L = (id, name, sub, hint, burst, rows) => ({
  id, name, sub, hint, burst, solutionAngle: SOL[id] ?? 0,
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
  L(2, 'Brick Staircase', 'Angles are everything', 'Diagonal shots can ricochet along the steps.', 30, [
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
  L(3, 'TNT Lesson', 'Red barrels go boom', 'Hit the TNT twice, then let the chain work.', 9, [
    '. . . . . . . . .',
    '. 1 1 1 1 1 1 1 .',
    '. 1 . 13 . 13 . 1 .',
    '. . 4 4 4 4 4 . .',
  ]),
  L(4, 'Splitter Garden', 'Dead blocks give life', 'Splitters birth more balls when destroyed.', 8, [
    '. 1 1 1 4 1 1 1 .',
    '. 1 22 1 22 1 22 1 .',
    '. . . . . . . . .',
    '. 4 . 4 . 4 . 4 .',
  ]),
  L(5, 'Mirror Maze', 'Balls obey mirrors', 'The mirror swaps horizontal & vertical speed.', 48, [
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
  L(7, 'Gatekeeper', 'Through the gate, twice as many', 'Duo Gates clone passing balls.', 8, [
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
  L(10, 'Diamond Line', 'Twelve-hit diamonds', 'Splitter help required. Do not waste balls on clutter.', 20, [
    '. 8 . 8 . 8 . 8 .',
    '. 25 . 25 . 25 . 25 .',
    '. 1 1 1 1 1 1 1 .',
  ]),
  L(11, 'Demolition', 'Chain reactions', 'One spark should clear the shelf.', 8, [
    '. . . 18 . . . . .',
    '. 13 13 13 13 13 13 . .',
    '. 12 . 12 . 12 . 12 .',
    '. 1 1 1 1 1 1 1 .',
  ]),
  L(12, 'Row Rocket', 'Sideways thinking', 'Rocket Blocks blast whole rows.', 24, [
    '. 4 4 4 4 4 4 4 .',
    '. 16 . . 5 . . 16 .',
    '. 1 1 1 1 1 1 1 .',
    '. 4 . . . . . . 4',
  ]),
  L(13, 'Prism Panic', 'Everything lately', 'Prisms cycle their exit angle every hit.', 18, [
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
  L(15, 'Magnet Trouble', 'Fields bend fate', 'Magnets snap ball angles — plan around them.', 26, [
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
  L(17, 'Cluster Luck', 'Delayed boom', 'Cluster bombs detonate twice. Be patient.', 12, [
    '. 4 4 4 4 4 4 4 .',
    '. . 15 . . . 15 . .',
    '. 13 . . 13 . . 13 .',
    '. 1 1 . 1 1 . 1 1',
  ]),
  L(18, 'Column Mortar', 'Vertical answers', 'Mortar Blocks blast whole columns.', 22, [
    '. . . 17 . 17 . . .',
    '. 6 . 4 4 4 . 6 .',
    '. 6 . 4 . 4 . 6 .',
    '. 6 . 4 4 4 . 6 .',
    '. 1 1 1 1 1 1 1 .',
  ]),
  L(19, 'Regenerator', 'Finish it fast', 'Regenerators heal if you leave them alone.', 40, [
    '. . 93 . . . 93 . .',
    '. 6 6 6 93 6 6 6 .',
    '. . . . . . . . .',
    '. 24 . 24 . 24 . 24 .',
    '. 1 1 1 1 1 1 1 .',
  ]),
  L(20, 'Phasing', 'Now you see it…', 'Phase blocks are ghostly half the time.', 26, [
    '. 94 . 94 . 94 . 94 .',
    '. 8 . 8 . 8 . 8 .',
    '. . . 29 . 29 . . .',
    '. 4 4 4 . 4 4 4 .',
  ]),
  L(21, 'Chaos Theory', 'Random is a strategy', 'Chaos Cubes & Rainbow Blocks do anything.', 20, [
    '. 97 . 98 . 97 . 98 .',
    '. 80 . . 80 . . 80 .',
    '. 11 12 13 14 13 12 11 .',
    '. 1 1 1 1 1 1 1 .',
  ]),
  L(22, 'Aegis', 'Shields first', 'Strip the shield, then crack the core.', 24, [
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
  L(24, 'Golden Idol', 'Strike it rich', 'The Idol pays 2000 — if you can reach it.', 20, [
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
  L(26, 'Mini-Boss', 'Core #96', 'It pulses, explodes, and splits. Good luck.', 34, [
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
  L(28, 'The Armory', 'Everything you have learned', 'Keys, gates, mirrors, explosives. One burst.', 30, [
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
  L(30, 'THE CORE', 'Final burst', 'Shielded, pulsing, explosive. End it.', 40, [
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
  L(33, 'Deflector Gallery', 'Aim is negotiable here', 'Every deflector type, live.', 48, [
    '. 1 1 1 1 1 1 1 .',
    '. 39 . 22 . 22 . 40 .',
    '. 33 34 35 36 37 38 . .',
  ]),
  L(34, 'Elemental Gallery', 'Fields & reactions', 'Pierce, EMP, magnets, sponges and more.', 36, [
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
  if (hpTotal < 20) return generateEndless(seed + 1);
  return {
    id: 9000 + (seed % 1000), name: `Endless #${seed}`, sub: 'Procedural — full catalogue',
    hint: 'One burst. How deep can you go?', burst: Math.ceil(hpTotal * 0.9) + 10,
    solutionAngle: 0, rows,
  };
}
