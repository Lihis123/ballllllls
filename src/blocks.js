// BALLLLLLLS! — catalogue of 100 distinct blocks.
// Every entry has a unique name, stats and mechanical effect parameters.
// The engine (src/engine.js) interprets `fx`; the renderer draws `icon`.
// `utility: true` blocks (mirrors, portals, gates) cannot be destroyed and
// do not count toward "destroy ALL blocks" — only destructible blocks must fall.

const B = (id, name, family, icon, color, hp, score, fx, desc, extra = {}) =>
  ({ id, name, family, icon, color, hp, score, fx: fx || {}, desc, ...extra });

export const BLOCKS = [
  // ---- A: DURABILITY (1-10) -------------------------------------------------
  B(1,  'Glass Shard',   'Durability', 'shard',   ['#bfefff', '#3d8fd1'], 1,  100, { crumble: { dmg: 0 } }, 'Shatters at one hit.'),
  B(2,  'Chalk Block',   'Durability', 'grid',    ['#f5f5e8', '#b8b39a'], 1,  100, { crumble: { dmg: 1 } }, 'Crumbles, damaging neighbours on death.'),
  B(3,  'Pine Wood',     'Durability', 'wood',    ['#e8b06a', '#9a5b24'], 2,  150, { flammable: true }, 'Flammable: burns extra from fire & blasts.'),
  B(4,  'Brick',         'Durability', 'brick',   ['#ff9a7a', '#c84b2e'], 3,  200, {}, 'Honest brick. Three hits.'),
  B(5,  'Stone',         'Durability', 'stone',   ['#cfd6dd', '#75808c'], 4,  250, {}, 'Four hits of stubborn rock.'),
  B(6,  'Iron Block',    'Durability', 'iron',    ['#c9d4e8', '#6f7f9c'], 6,  350, {}, 'Heavy iron. Six hits.'),
  B(7,  'Steel Block',   'Durability', 'steel',   ['#e6f0ff', '#8aa3c8'], 8,  450, { armor: 0 }, 'Dense steel. Eight hits.'),
  B(8,  'Diamond',       'Durability', 'diamond', ['#aef7ff', '#1f9db8'], 12, 700, {}, 'Hardest gem. Twelve hits, rich score.'),
  B(9,  'Obsidian',      'Durability', 'obsidian',['#9d8cff', '#40307a'], 16, 800, {}, 'Volcanic glass. Sixteen hits.'),
  B(10, 'Boulder',       'Durability', 'stone',   ['#b8a88f', '#6b5a40'], 20, 900, { crumble: { dmg: 2 } }, 'Massive boulder; crumbles hard on death.'),

  // ---- B: EXPLOSIVES (11-20) ------------------------------------------------
  B(11, 'Firecracker',   'Explosive', 'bomb', ['#ffd166', '#e07b24'], 1, 150, { explode: { r: 90,  dmg: 2, mode: 'radius' } }, 'Small blast. Chain them!'),
  B(12, 'Pop Bomb',      'Explosive', 'bomb', ['#ffb37a', '#e05a1e'], 1, 200, { explode: { r: 120, dmg: 3, mode: 'radius' } }, 'Medium pocket blast.'),
  B(13, 'TNT Barrel',    'Explosive', 'tnt',  ['#ff8a6a', '#c22e18'], 2, 300, { explode: { r: 155, dmg: 4, mode: 'radius' } }, 'Classic barrel. Big radius.'),
  B(14, 'Powder Keg',    'Explosive', 'tnt',  ['#ffc46a', '#a85e10'], 2, 350, { explode: { r: 185, dmg: 5, mode: 'radius' } }, 'Wider blast, heavier damage.'),
  B(15, 'Cluster Bomb',  'Explosive', 'cluster',['#ff9db0','#c2183f'], 2, 400, { explode: { r: 130, dmg: 3, mode: 'radius', secondaries: [{ delay: 0.35, r: 95, dmg: 2 }, { delay: 0.7, r: 95, dmg: 2 }] } }, 'Explodes, then two delayed mini-blasts.'),
  B(16, 'Rocket Block',  'Explosive', 'rocket',['#ff7a5c', '#a81e30'], 3, 400, { explode: { r: 0, dmg: 4, mode: 'row' } }, 'Detonation blasts its entire row.'),
  B(17, 'Mortar Block',  'Explosive', 'mortar',['#ffb37a', '#8a4b16'], 3, 400, { explode: { r: 0, dmg: 4, mode: 'col' } }, 'Detonation blasts its entire column.'),
  B(18, 'Nova Bomb',     'Explosive', 'nova', ['#ffe29a', '#e08a10'], 3, 550, { explode: { r: 210, dmg: 5, mode: 'radius' } }, 'Huge nova blast. Expensive to waste.'),
  B(19, 'Earthquake',    'Explosive', 'quake',['#d9a05b', '#7a4b16'], 4, 600, { explode: { r: 0, dmg: 4, mode: 'cross' } }, 'Row AND column quake on death.'),
  B(20, 'Singularity',   'Explosive', 'singularity',['#c9a8ff','#5b218f'],4, 800,{ explode: { r: 230, dmg: 4, mode: 'radius' }, spawnBallsOnDeath: { n: 3, pattern: 'fan' } }, 'Mega blast that also births 3 balls.'),

  // ---- C: SPLITTERS — make more balls (21-30) -------------------------------
  B(21, 'Splitter I',    'Splitter', 'split', ['#8affc1', '#1e9e57'], 2, 250, { spawnBallsOnDeath: { n: 1, pattern: 'reverse' } }, 'Births 1 ball flying back down.'),
  B(22, 'Splitter II',   'Splitter', 'split', ['#8affc1', '#1e9e57'], 2, 300, { spawnBallsOnDeath: { n: 2, pattern: 'fan' } }, 'Births 2 balls in a fan.'),
  B(23, 'Splitter III',  'Splitter', 'split', ['#6affd8', '#12966e'], 3, 350, { spawnBallsOnDeath: { n: 3, pattern: 'fan' } }, 'Births 3 balls in a fan.'),
  B(24, 'Fork Block',    'Splitter', 'fork',  ['#a8ffb0', '#2e8f3a'], 2, 350, { spawnBallsOnDeath: { n: 2, pattern: 'perpendicular' } }, 'Births 2 balls sideways.'),
  B(25, 'Tri-Fork',      'Splitter', 'fork',  ['#a8ffb0', '#1d7a4f'], 3, 450, { spawnBallsOnDeath: { n: 5, pattern: 'fan' } }, 'Births 5 balls in a wide fan.'),
  B(26, 'Swarm Pod',     'Splitter', 'swarm', ['#c8ff8a', '#5a9e12'], 3, 500, { spawnBallsOnDeath: { n: 8, pattern: 'fan' } }, 'Births a swarm of 8 balls.'),
  B(27, 'Mirror Splitter','Splitter','split', ['#8ae8ff', '#1477a8'], 3, 450, { spawnBallsOnDeath: { n: 2, pattern: 'mirror' } }, 'Births 2 balls: one mirrored, one true.'),
  B(28, 'Hail Splitter', 'Splitter', 'hail',  ['#b0ffe8', '#0e8f76'], 2, 400, { spawnBallsOnDeath: { n: 12, pattern: 'same' } }, 'Births 12 balls along the same line.'),
  B(29, 'Phoenix Pod',   'Splitter', 'phoenix',['#ffb37a', '#d13f12'], 4, 600, { spawnBallsOnDeath: { n: 4, pattern: 'radial' }, spawnBallsOnHit: { n: 1, pattern: 'fan', chance: 0.5 } }, 'Births 4 balls on death; may birth more when hit.'),
  B(30, 'Nova Splitter', 'Splitter', 'nova',  ['#ffe29a', '#c26a10'], 4, 650, { spawnBallsOnDeath: { n: 10, pattern: 'radial' } }, 'Births 10 balls in a radial burst.'),

  // ---- D: REFLECTORS (31-40, indestructible) --------------------------------
  // Planar reflectors: ball reflects across the surface plane at the true
  // incidence angle (angle-in = angle-out), exactly like a physical mirror.
  // `plane.deg` = surface line angle from horizontal (degrees).
  B(31, 'Mirror \\',     'Reflector','mirror-bslash',['#d8ecff','#7fa8d8'], 999, 0, { plane: { deg: 45 } }, 'Indestructible 45° mirror plane. True reflection.', { utility: true }),
  B(32, 'Mirror /',      'Reflector','mirror-slash', ['#d8ecff','#7fa8d8'], 999, 0, { plane: { deg: -45 } }, 'Indestructible 45° mirror plane. True reflection.', { utility: true }),
  B(33, 'Ramp 20°',      'Reflector','ramp-a',  ['#ffd8a8','#c27a1e'], 999, 0, { plane: { deg: 20 } }, 'Shallow 20° ramp plane: gentle true reflection.', { utility: true }),
  B(34, 'Ramp 70°',      'Reflector','ramp-b',  ['#ffd8a8','#c27a1e'], 999, 0, { plane: { deg: 70 } }, 'Steep 70° ramp plane: sharp true reflection.', { utility: true }),
  B(35, 'Mirror 35°',    'Reflector','ramp-c',  ['#ffd8a8','#c27a1e'], 999, 0, { plane: { deg: 35 } }, '35° mirror plane: reflects at the true incidence angle.', { utility: true }),
  B(36, 'Mirror 55°',    'Reflector','ramp-d',  ['#ffd8a8','#c27a1e'], 999, 0, { plane: { deg: 55 } }, '55° mirror plane: reflects at the true incidence angle.', { utility: true }),
  B(37, 'Turbo Bumper',  'Reflector','bumper',  ['#ff9db0', '#c2183f'], 999, 0, { plane: { deg: 50, speedMul: 1.35, dmgBonus: 1 } }, '50° bumper plane: true reflection, +35% speed, +1 damage.', { utility: true }),
  B(38, 'Prism Deflector','Reflector','prism', ['#f0b8ff', '#8a2be2'], 999, 0, { cyclePlane: { angles: [15, 35, 55, 75] } }, 'Cycles its surface angle 15°→35°→55°→75° each hit. True reflection.', { utility: true }),
  B(39, 'Randomizer',    'Reflector','dice',    ['#b8ffd8', '#128a5e'], 999, 0, { randomPlane: true }, 'Reflects off a random surface angle (10°–80°) each hit.', { utility: true }),
  B(40, 'Retroreflector','Reflector','reverse', ['#ffb8b8', '#a81e1e'], 999, 0, { retroreflect: true }, 'Corner-cube retroreflector: sends every ball exactly back the way it came.', { utility: true }),

  // ---- E: PORTALS (41-50, indestructible, placed in pairs) ------------------
  B(41, 'Portal: Preserve', 'Portal', 'portal', ['#a8c8ff', '#2b4bd8'], 999, 0, { portal: { mode: 'preserve' } }, 'Teleport to its pair, velocity preserved.', { utility: true }),
  B(42, 'Portal: Tilt -35°', 'Portal', 'portal', ['#a8c8ff', '#2b4bd8'], 999, 0, { portal: { mode: 'rotate-35' } }, 'Exit pair rotates velocity by -35°.', { utility: true }),
  B(43, 'Portal: Tilt +35°', 'Portal', 'portal', ['#c8a8ff', '#6a2bd8'], 999, 0, { portal: { mode: 'rotate35' } }, 'Exit pair rotates velocity by +35°.', { utility: true }),
  B(44, 'Portal: Tilt -70°', 'Portal', 'portal', ['#a8e8ff', '#1e7ab8'], 999, 0, { portal: { mode: 'rotate-70' } }, 'Exit pair rotates velocity by -70°.', { utility: true }),
  B(45, 'Portal: Tilt +70°', 'Portal', 'portal', ['#a8e8ff', '#1e7ab8'], 999, 0, { portal: { mode: 'rotate70' } }, 'Exit pair rotates velocity by +70°.', { utility: true }),
  B(46, 'Portal: Reverse','Portal','portal', ['#ffb8c8', '#b81e4f'], 999, 0, { portal: { mode: 'reverse' } }, 'Exit pair fires balls backwards.', { utility: true }),
  B(47, 'Portal: Rotate','Portal', 'portal', ['#d8a8ff', '#7a1eb8'], 999, 0, { portal: { mode: 'rotate90' } }, 'Exit pair rotates velocity 90° clockwise.', { utility: true }),
  B(48, 'Portal: Mirror X','Portal','portal',['#a8ffd8', '#12966e'], 999, 0, { portal: { mode: 'mirrorX' } }, 'Exit pair mirrors horizontal velocity.', { utility: true }),
  B(49, 'Portal: Mirror Y','Portal','portal',['#a8ffd8', '#12966e'], 999, 0, { portal: { mode: 'mirrorY' } }, 'Exit pair mirrors vertical velocity.', { utility: true }),
  B(50, 'Portal: Chaos Spin', 'Portal', 'portal', ['#ffe8a8', '#b88a12'], 999, 0, { portal: { mode: 'chaos' } }, 'Exit pair spins velocity by a random angle.', { utility: true }),

  // ---- F: GATES (51-60, indestructible pass-through) ------------------------
  B(51, 'Duo Gate',      'Gate', 'gate', ['#8affd8', '#0e9e6e'], 999, 0, { gate: { mode: 'clone', count: 2 } }, 'Ball passes through — and a twin joins it.', { utility: true }),
  B(52, 'Tri Gate',      'Gate', 'gate', ['#8affd8', '#0e9e6e'], 999, 0, { gate: { mode: 'clone', count: 3 } }, 'One ball in, three balls out.', { utility: true }),
  B(53, 'Echo Gate',     'Gate', 'gate', ['#a8e8ff', '#1477a8'], 999, 0, { gate: { mode: 'mirror' } }, 'Spawns a horizontally mirrored twin.', { utility: true }),
  B(54, 'Cross Gate',    'Gate', 'gate', ['#a8ffb0', '#1d9e4f'], 999, 0, { gate: { mode: 'rotate', spread: 35 } }, 'Spawns twins rotated ±35°.', { utility: true }),
  B(55, 'Amplifier Gate','Gate', 'gate', ['#ffb37a', '#c26a10'], 999, 0, { gate: { mode: 'amplify', dmgBonus: 1 } }, 'Passing balls hit +1 harder (stacks).', { utility: true }),
  B(56, 'Focus Gate',    'Gate', 'gate', ['#ffd166', '#c2540e'], 999, 0, { gate: { mode: 'amplify', dmgBonus: 2 } }, 'Passing balls hit +2 harder (stacks).', { utility: true }),
  B(57, 'Slow Gate',     'Gate', 'ice',  ['#b8e8ff', '#3a7ab8'], 999, 0, { gate: { mode: 'slow', factor: 0.75 } }, 'Passing balls slow to 75% speed.', { utility: true }),
  B(58, 'Turbo Gate',    'Gate', 'rocket',['#ffb8b8', '#c2183f'], 999, 0, { gate: { mode: 'turbo', factor: 1.3 } }, 'Passing balls speed up 30%.', { utility: true }),
  B(59, 'Split Gate',    'Gate', 'split',['#c8ff8a', '#5a9e12'], 999, 0, { gate: { mode: 'perpendicular' } }, 'Adds sideways twins at ±90°-ish.', { utility: true }),
  B(60, 'Prism Gate',    'Gate', 'prism',['#f0b8ff', '#8a2be2'], 999, 0, { gate: { mode: 'prism' } }, 'Adds a twin with swapped vx/vy.', { utility: true }),

  // ---- G: ELEMENTAL (61-70) -------------------------------------------------
  B(61, 'Ember Block',   'Elemental','flame', ['#ffb37a', '#d1490e'], 3, 300, { igniteOnHit: { dur: 3, dps: 1 }, explode: null, igniteNeighboursOnDeath: { dur: 3, dps: 1 } }, 'Ignites on hit; ignites neighbours on death.'),
  B(62, 'Frostblock',    'Elemental','snow',  ['#c8efff', '#3a9ad8'], 3, 300, { chillNeighboursOnDeath: { dur: 4, bonus: 2 } }, 'Chills neighbours on death: they take +2 damage.'),
  B(63, 'Storm Block',   'Elemental','bolt',  ['#ffe88a', '#c29a10'], 3, 400, { chainZapOnHit: { dmg: 2, targets: 2, radius: 190 } }, 'Lightning: zaps 2 nearest blocks when hit.'),
  B(64, 'Venom Block',   'Elemental','venom', ['#b8ff8a', '#4f9e12'], 3, 350, { poisonOnHit: { dur: 4, dps: 1, stacks: 2 } }, 'Poison stacks on hit, ticking damage.'),
  B(65, 'Acid Block',    'Elemental','acid',  ['#c8ff6a', '#6e9e0e'], 3, 350, { acidOnHit: { dur: 3, dps: 2 }, acidSplashOnDeath: { dmg: 1, radius: 110 } }, 'Melts on hit; splashes acid on death.'),
  B(66, 'Plasma Block',  'Elemental','plasma',['#f0a8ff', '#a81eb8'], 4, 450, { pierce: true }, 'First ball through PIERCES it: damage, no bounce.'),
  B(67, 'EMP Block',     'Elemental','emp',   ['#a8c8ff', '#2b4bd8'], 3, 400, { empOnDeath: true }, 'On death, neighbouring explosives are disarmed.'),
  B(68, 'Solar Block',   'Elemental','sun',   ['#fff0a8', '#d88a10'], 4, 500, { solarOnDeath: { dmg: 3 } }, 'On death, scorches its whole row.'),
  B(69, 'Blizzard Core', 'Elemental','snow',  ['#e8f8ff', '#6ab8e8'], 5, 550, { chillRadiusOnDeath: { radius: 200, dur: 5, bonus: 2 } }, 'On death, deep-chills everything nearby.'),
  B(70, 'Magma Core',    'Elemental','flame', ['#ff9a5c', '#b81e08'], 6, 550, { timedPulse: { every: 4, radius: 120, dmg: 2, mode: 'radius' }, flammable: false }, 'Erupts every 4s, damaging neighbours.'),

  // ---- H: REACTIVE / FIELD (71-80) ------------------------------------------
  B(71, 'Domino',        'Reactive', 'domino',['#ffd8a8', '#b8681e'], 2, 300, { dominoOnDeath: { dmg: 3 } }, 'On death, slams left & right neighbours.'),
  B(72, 'Chain Block',   'Reactive', 'chain', ['#a8ffd8', '#0e8f5e'], 3, 400, { chainNearestOnDeath: { dmg: 2, targets: 3, radius: 210 } }, 'On death, chain-strikes 3 nearest blocks.'),
  B(73, 'Magnet Block',  'Reactive', 'magnet',['#ffb8d8', '#a81e6e'], 4, 400, { magnet: { mode: 'attract', radius: 135, strength: 0.9 } }, 'Gently pulls nearby balls toward it (snapped angles).'),
  B(74, 'Repulsor',      'Reactive', 'magnet',['#b8d8ff', '#1e5ea8'], 4, 400, { magnet: { mode: 'repel', radius: 135, strength: 0.9 } }, 'Pushes nearby balls away.'),
  B(75, 'Honey Block',   'Reactive', 'honey', ['#ffe08a', '#c29a10'], 3, 300, { onHitSpeed: { factor: 0.7 } }, 'Sticky: balls that hit it leave at 70% speed.'),
  B(76, 'Ice Block',     'Reactive', 'ice',   ['#d8f4ff', '#5ab8d8'], 2, 250, { onHitSpeed: { factor: 1.3 } }, 'Slippery: balls leave 30% faster.'),
  B(77, 'Rubber Block',  'Reactive', 'bumper',['#ff9db0', '#c2183f'], 3, 350, { onHitReturnBonus: 1 }, 'Springy: the returning ball hits +1 harder.'),
  B(78, 'Sponge Block',  'Reactive', 'sponge',['#ffe8b8', '#c29a4f'], 5, 300, { sponge: true }, 'Soaks hits: every 3rd hit only counts, others absorbed.'),
  B(79, 'Clockwork',     'Reactive', 'clock', ['#d8c8ff', '#5b3ab8'], 5, 500, { timedPulse: { every: 5, radius: 150, dmg: 2, mode: 'radius' } }, 'Every 5s emits a shockwave pulse.'),
  B(80, 'Cursed Block',  'Reactive', 'skull', ['#c8c8d8', '#3a3a4f'], 3, 600, { chaosOnDeath: true }, 'On death: randomly explodes, splits, or pays out big.'),

  // ---- I: SPECIAL (81-90) ---------------------------------------------------
  B(81, 'Bonus Orb',     'Special', 'orb',    ['#ffe88a', '#d8a810'], 1, 250, {}, 'Pure score. One hit, nice payout.'),
  B(82, 'Ruby',          'Special', 'gem',    ['#ff8ab0', '#c2184f'], 2, 500, {}, 'Precious ruby.'),
  B(83, 'Star Block',    'Special', 'star',   ['#fff0a8', '#e0a810'], 2, 450, { spawnBallsOnDeath: { n: 3, pattern: 'fan' } }, 'Bursts into 3 extra balls on death.'),
  B(84, 'Treasure Chest','Special', 'chest',  ['#e8b06a', '#8a5a16'], 6, 800, {}, 'Tough chest full of score.'),
  B(85, 'Key Block',     'Special', 'key',    ['#ffe88a', '#c29a10'], 2, 400, { key: true }, 'Destroy it to unlock every Locked block.'),
  B(86, 'Locked Block',  'Special', 'lock',   ['#c8ccd4', '#5a606c'], 5, 400, { locked: true }, 'Invulnerable until its Key Block falls.'),
  B(87, 'Vault',         'Special', 'lock',   ['#ffd8a8', '#8a5a16'], 8, 700, { locked: true, armor: 1 }, 'Locked AND armoured. Needs the key first.'),
  B(88, 'Crown Block',   'Special', 'crown',  ['#fff0a8', '#c29a10'], 8, 900, { solarOnDeath: { dmg: 3 } }, 'Royal pain: row-blast on death, huge score.'),
  B(89, 'Heart Block',   'Special', 'heart',  ['#ff9db0', '#d81e4f'], 3, 400, { addBallsOnDeath: 5 }, 'On death, +5 balls join your burst queue.'),
  B(90, 'Phoenix Heart', 'Special', 'phoenix',['#ffb37a', '#d13f12'], 4, 650, { addBallsOnDeath: 8, spawnBallsOnDeath: { n: 2, pattern: 'fan' } }, '+8 burst balls and 2 immediate balls on death.'),

  // ---- J: BOSS / WILD (91-100) ----------------------------------------------
  B(91, 'Aegis',         'Boss', 'shield', ['#a8c8ff', '#2b4bd8'], 6, 700, { shield: 4 }, 'Energy shield (4) guards a 6hp core.'),
  B(92, 'Bulwark',       'Boss', 'shield', ['#c8ccd4', '#5a606c'], 12, 800, { armor: 1 }, 'Armoured: every hit loses 1 damage (min 1).'),
  B(93, 'Regenerator',   'Boss', 'regen',  ['#8affc1', '#12966e'], 10, 800, { regen: { rate: 1, every: 2.5, delay: 3 } }, 'Regrows 1hp every 2.5s if left alone 3s.'),
  B(94, 'Phasing Block', 'Boss', 'ghost',  ['#d8b8ff', '#7a2bd8'], 8, 800, { phasing: { onSec: 3, offSec: 2 } }, '3s solid, 2s ghost (invulnerable). Time it!'),
  B(95, 'Splitter Armor','Boss', 'split',  ['#b8ffd8', '#1d9e4f'], 8, 700, { spawnBlocksOnDeath: { count: 2, gid: 1 } }, 'On death, shatters into 2 Glass Shards beside it.'),
  B(96, 'Mini-Boss Core','Boss', 'core',   ['#ff8a6a', '#b81e2b'], 24, 1500, { timedPulse: { every: 6, radius: 140, dmg: 2, mode: 'radius' }, explode: { r: 170, dmg: 4, mode: 'radius' }, spawnBallsOnDeath: { n: 4, pattern: 'fan' } }, 'Pulses, explodes, and splits balls when killed.'),
  B(97, 'Chaos Cube',    'Boss', 'dice',   ['#f0b8ff', '#8a2be2'], 8, 900, { chaosOnHit: true }, 'Every hit triggers a random effect.'),
  B(98, 'Rainbow Block', 'Boss', 'prism',  ['#ffb8d8', '#8a2bd8'], 9, 900, { rainbowOnHit: true }, 'Cycles elements each hit: burn, venom, zap, chill.'),
  B(99, 'Golden Idol',   'Boss', 'gem',    ['#ffe88a', '#c29a10'], 10, 2000, { solarOnDeath: { dmg: 2 } }, 'Worth a fortune; row-blast on death.'),
  B(100,'THE CORE',      'Boss', 'core',   ['#ff6a8a', '#6a0e2b'], 30, 3000, { shield: 8, timedPulse: { every: 7, radius: 150, dmg: 3, mode: 'radius' }, explode: { r: 200, dmg: 5, mode: 'radius' }, spawnBallsOnDeath: { n: 6, pattern: 'radial' } }, 'The final block. Shielded. Pulsing. Explosive.'),
];

export const BLOCK_MAP = Object.fromEntries(BLOCKS.map(b => [b.id, b]));
export const FAMILIES = [...new Set(BLOCKS.map(b => b.family))];
