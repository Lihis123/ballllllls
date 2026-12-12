# BALLLLLLLS! — The 100 Blocks

Every block type in the game, generated from `src/blocks.js`. Mirrors, portals and gates (ids 31–60) are indestructible utilities: they do not need to be destroyed to win a level — every other block does.

| # | Name | Family | HP | Score | Effect |
|---|---|---|---|---|---|
| 1 | Glass Shard | Durability | 1 | 100 | Shatters at one hit. |
| 2 | Chalk Block | Durability | 1 | 100 | Crumbles, damaging neighbours on death. |
| 3 | Pine Wood | Durability | 2 | 150 | Flammable: burns extra from fire & blasts. |
| 4 | Brick | Durability | 3 | 200 | Honest brick. Three hits. |
| 5 | Stone | Durability | 4 | 250 | Four hits of stubborn rock. |
| 6 | Iron Block | Durability | 6 | 350 | Heavy iron. Six hits. |
| 7 | Steel Block | Durability | 8 | 450 | Dense steel. Eight hits. |
| 8 | Diamond | Durability | 12 | 700 | Hardest gem. Twelve hits, rich score. |
| 9 | Obsidian | Durability | 16 | 800 | Volcanic glass. Sixteen hits. |
| 10 | Boulder | Durability | 20 | 900 | Massive boulder; crumbles hard on death. |
| 11 | Firecracker | Explosive | 1 | 150 | Small blast. Chain them! |
| 12 | Pop Bomb | Explosive | 1 | 200 | Medium pocket blast. |
| 13 | TNT Barrel | Explosive | 2 | 300 | Classic barrel. Big radius. |
| 14 | Powder Keg | Explosive | 2 | 350 | Wider blast, heavier damage. |
| 15 | Cluster Bomb | Explosive | 2 | 400 | Explodes, then two delayed mini-blasts. |
| 16 | Rocket Block | Explosive | 3 | 400 | Detonation blasts its entire row. |
| 17 | Mortar Block | Explosive | 3 | 400 | Detonation blasts its entire column. |
| 18 | Nova Bomb | Explosive | 3 | 550 | Huge nova blast. Expensive to waste. |
| 19 | Earthquake | Explosive | 4 | 600 | Row AND column quake on death. |
| 20 | Singularity | Explosive | 4 | 800 | Mega blast that also births 3 balls. |
| 21 | Splitter I | Splitter | 2 | 250 | Births 1 ball flying back down. |
| 22 | Splitter II | Splitter | 2 | 300 | Births 2 balls in a fan. |
| 23 | Splitter III | Splitter | 3 | 350 | Births 3 balls in a fan. |
| 24 | Fork Block | Splitter | 2 | 350 | Births 2 balls sideways. |
| 25 | Tri-Fork | Splitter | 3 | 450 | Births 5 balls in a wide fan. |
| 26 | Swarm Pod | Splitter | 3 | 500 | Births a swarm of 8 balls. |
| 27 | Mirror Splitter | Splitter | 3 | 450 | Births 2 balls: one mirrored, one true. |
| 28 | Hail Splitter | Splitter | 2 | 400 | Births 12 balls along the same line. |
| 29 | Phoenix Pod | Splitter | 4 | 600 | Births 4 balls on death; may birth more when hit. |
| 30 | Nova Splitter | Splitter | 4 | 650 | Births 10 balls in a radial burst. |
| 31 | Mirror \\ | Reflector | ∞ (utility) | — | Indestructible 45° mirror plane. True reflection. |
| 32 | Mirror / | Reflector | ∞ (utility) | — | Indestructible 45° mirror plane. True reflection. |
| 33 | Ramp 20° | Reflector | ∞ (utility) | — | Shallow 20° ramp plane: gentle true reflection. |
| 34 | Ramp 70° | Reflector | ∞ (utility) | — | Steep 70° ramp plane: sharp true reflection. |
| 35 | Mirror 35° | Reflector | ∞ (utility) | — | 35° mirror plane: reflects at the true incidence angle. |
| 36 | Mirror 55° | Reflector | ∞ (utility) | — | 55° mirror plane: reflects at the true incidence angle. |
| 37 | Turbo Bumper | Reflector | ∞ (utility) | — | 50° bumper plane: true reflection, +35% speed, +1 damage. |
| 38 | Prism Deflector | Reflector | ∞ (utility) | — | Cycles its surface angle 15°→35°→55°→75° each hit. True reflection. |
| 39 | Randomizer | Reflector | ∞ (utility) | — | Reflects off a random surface angle (10°–80°) each hit. |
| 40 | Retroreflector | Reflector | ∞ (utility) | — | Corner-cube retroreflector: sends every ball exactly back the way it came. |
| 41 | Portal: Preserve | Portal | ∞ (utility) | — | Teleport to its pair, velocity preserved. |
| 42 | Portal: Tilt -35° | Portal | ∞ (utility) | — | Exit pair rotates velocity by -35°. |
| 43 | Portal: Tilt +35° | Portal | ∞ (utility) | — | Exit pair rotates velocity by +35°. |
| 44 | Portal: Tilt -70° | Portal | ∞ (utility) | — | Exit pair rotates velocity by -70°. |
| 45 | Portal: Tilt +70° | Portal | ∞ (utility) | — | Exit pair rotates velocity by +70°. |
| 46 | Portal: Reverse | Portal | ∞ (utility) | — | Exit pair fires balls backwards. |
| 47 | Portal: Rotate | Portal | ∞ (utility) | — | Exit pair rotates velocity 90° clockwise. |
| 48 | Portal: Mirror X | Portal | ∞ (utility) | — | Exit pair mirrors horizontal velocity. |
| 49 | Portal: Mirror Y | Portal | ∞ (utility) | — | Exit pair mirrors vertical velocity. |
| 50 | Portal: Chaos Spin | Portal | ∞ (utility) | — | Exit pair spins velocity by a random angle. |
| 51 | Duo Gate | Gate | ∞ (utility) | — | Ball passes through — and a twin joins it. |
| 52 | Tri Gate | Gate | ∞ (utility) | — | One ball in, three balls out. |
| 53 | Echo Gate | Gate | ∞ (utility) | — | Spawns a horizontally mirrored twin. |
| 54 | Cross Gate | Gate | ∞ (utility) | — | Spawns twins rotated ±35°. |
| 55 | Amplifier Gate | Gate | ∞ (utility) | — | Passing balls hit +1 harder (stacks). |
| 56 | Focus Gate | Gate | ∞ (utility) | — | Passing balls hit +2 harder (stacks). |
| 57 | Slow Gate | Gate | ∞ (utility) | — | Passing balls slow to 75% speed. |
| 58 | Turbo Gate | Gate | ∞ (utility) | — | Passing balls speed up 30%. |
| 59 | Split Gate | Gate | ∞ (utility) | — | Adds sideways twins at ±90°-ish. |
| 60 | Prism Gate | Gate | ∞ (utility) | — | Adds a twin with swapped vx/vy. |
| 61 | Ember Block | Elemental | 3 | 300 | Ignites on hit; ignites neighbours on death. |
| 62 | Frostblock | Elemental | 3 | 300 | Chills neighbours on death: they take +2 damage. |
| 63 | Storm Block | Elemental | 3 | 400 | Lightning: zaps 2 nearest blocks when hit. |
| 64 | Venom Block | Elemental | 3 | 350 | Poison stacks on hit, ticking damage. |
| 65 | Acid Block | Elemental | 3 | 350 | Melts on hit; splashes acid on death. |
| 66 | Plasma Block | Elemental | 4 | 450 | First ball through PIERCES it: damage, no bounce. |
| 67 | EMP Block | Elemental | 3 | 400 | On death, neighbouring explosives are disarmed. |
| 68 | Solar Block | Elemental | 4 | 500 | On death, scorches its whole row. |
| 69 | Blizzard Core | Elemental | 5 | 550 | On death, deep-chills everything nearby. |
| 70 | Magma Core | Elemental | 6 | 550 | Erupts every 4s, damaging neighbours. |
| 71 | Domino | Reactive | 2 | 300 | On death, slams left & right neighbours. |
| 72 | Chain Block | Reactive | 3 | 400 | On death, chain-strikes 3 nearest blocks. |
| 73 | Magnet Block | Reactive | 4 | 400 | Gently pulls nearby balls toward it (snapped angles). |
| 74 | Repulsor | Reactive | 4 | 400 | Pushes nearby balls away. |
| 75 | Honey Block | Reactive | 3 | 300 | Sticky: balls that hit it leave at 70% speed. |
| 76 | Ice Block | Reactive | 2 | 250 | Slippery: balls leave 30% faster. |
| 77 | Rubber Block | Reactive | 3 | 350 | Springy: the returning ball hits +1 harder. |
| 78 | Sponge Block | Reactive | 5 | 300 | Soaks hits: every 3rd hit only counts, others absorbed. |
| 79 | Clockwork | Reactive | 5 | 500 | Every 5s emits a shockwave pulse. |
| 80 | Cursed Block | Reactive | 3 | 600 | On death: randomly explodes, splits, or pays out big. |
| 81 | Bonus Orb | Special | 1 | 250 | Pure score. One hit, nice payout. |
| 82 | Ruby | Special | 2 | 500 | Precious ruby. |
| 83 | Star Block | Special | 2 | 450 | Bursts into 3 extra balls on death. |
| 84 | Treasure Chest | Special | 6 | 800 | Tough chest full of score. |
| 85 | Key Block | Special | 2 | 400 | Destroy it to unlock every Locked block. |
| 86 | Locked Block | Special | 5 | 400 | Invulnerable until its Key Block falls. |
| 87 | Vault | Special | 8 | 700 | Locked AND armoured. Needs the key first. |
| 88 | Crown Block | Special | 8 | 900 | Royal pain: row-blast on death, huge score. |
| 89 | Heart Block | Special | 3 | 400 | On death, +5 balls join your burst queue. |
| 90 | Phoenix Heart | Special | 4 | 650 | +8 burst balls and 2 immediate balls on death. |
| 91 | Aegis | Boss | 6 + 4 shield | 700 | Energy shield (4) guards a 6hp core. |
| 92 | Bulwark | Boss | 12 | 800 | Armoured: every hit loses 1 damage (min 1). |
| 93 | Regenerator | Boss | 10 | 800 | Regrows 1hp every 2.5s if left alone 3s. |
| 94 | Phasing Block | Boss | 8 | 800 | 3s solid, 2s ghost (invulnerable). Time it! |
| 95 | Splitter Armor | Boss | 8 | 700 | On death, shatters into 2 Glass Shards beside it. |
| 96 | Mini-Boss Core | Boss | 24 | 1500 | Pulses, explodes, and splits balls when killed. |
| 97 | Chaos Cube | Boss | 8 | 900 | Every hit triggers a random effect. |
| 98 | Rainbow Block | Boss | 9 | 900 | Cycles elements each hit: burn, venom, zap, chill. |
| 99 | Golden Idol | Boss | 10 | 2000 | Worth a fortune; row-blast on death. |
| 100 | THE CORE | Boss | 30 + 8 shield | 3000 | The final block. Shielded. Pulsing. Explosive. |
