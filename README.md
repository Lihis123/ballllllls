# BALLLLLLLS! — One-Burst Block Breaker

Aim carefully. Fire **once**. Destroy them all — or fail.

Every level gives you exactly **one burst** of bouncing balls. Drag to aim (the dotted guide shows the first ball's ricochets), launch, and if a single destructible block survives when your balls drain away, the level is lost. Chain explosions, split your balls, teleport through portals, equip mirror ricochets - 100 distinct block types across 150 levels plus a procedural Endless mode.

Runs identically in the browser, as an installable PWA, as an Android APK (Capacitor), on iOS (Capacitor, macOS build host), and on PC.

## Play

| Platform | How |
|---|---|
| **PC / browser** | Play live at https://lihis123.github.io/ballllllls/ — or `npm run serve` → http://127.0.0.1:8765. Install as PWA from the browser. |
| **Global Highscores** | Click **HIGHSCORES** on the main menu to view shared global leaderboards (Endless, Daily Endless, Score Rush, Gauntlet, Target Hunt, Campaign Total, and Forge Duel), stored in the Cloudflare Worker's SQLite Durable Object (`Leaderboard`). |
| **Multiplayer Race (1–4P)** | Click **MULTIPLAYER RACE** on the main menu to create or join a 4-letter room code. Share the invite link (`?room=CODE`), pick X levels (3-150) and a level set (Campaign Sequential, Escalating Mix, or Random Shuffle), and race to finish all X levels first. Everyone plays the exact same levels and sees every player's live level progress. |
| **Android** | A ready-to-build Capacitor project lives in `android/`. `npm run cap:sync` then open in Android Studio, or build the debug APK: `cd android && gradlew assembleDebug` → `app/build/outputs/apk/debug/app-debug.apk` (verified: builds a 3.8 MB installable debug APK). For Play Store, create a release keystore and sign a release build there. |
| **iOS** | On a Mac: `npm install`, `npm run cap:sync`, `npx cap add ios`, then `npm run cap:open ios` in Xcode. (Capacitor requires macOS for the iOS platform.) |
| **GitHub Pages** | Deployed automatically from `main` via `.github/workflows/deploy.yml` (runs `npm test`, builds `www/`, publishes to Pages). |

Desktop (Electron/Tauri) also works: wrap `www/` — the game is a dependency-free static app with no build step for the web build.

## Controls

- **Drag** on the field (or slider / ← → keys) to aim · **Space** or LAUNCH BURST to fire · **R** retry · **Esc** pause · speed button cycles 1×/2×/4×.
- Touch fully supported. Fine-aim with +/− buttons.
- **Burst loadout:** each level's burst is a point budget (Standard ball = 1pt). Before firing, mix in Swarm, Heavy, Piercer, Explosive, Splitter, Frost and Ember balls from the loadout panel — your mix is saved and auto-trims to smaller budgets. Standard-only remains the default and always legal (`src/balls.js`).

## The 100 blocks

Full catalogue (generated from source): [docs/BLOCK_CATALOGUE.md](docs/BLOCK_CATALOGUE.md) — or browse the in-game **100 BLOCKS** encyclopedia. Families: Durability, Explosives, Splitters, Reflectors (mirrors/deflectors), Portals, Gates, Elemental, Reactive, Special (keys/locks/vaults), Boss. Mirrors/portals/gates are indestructible utilities; everything else must be destroyed to win.

## Levels & fairness guarantee

150 levels (35 hand-designed + 65 solver-generated in the original set, plus 50 hand-tuned chapters 101–150 built from motif templates with burst search). Every level ships with a **solver-verified winning angle**: `tools/solve.mjs`/`tools/resolve.mjs` sweep aim angles through the real engine, `tools/balance.mjs` reports winning-angle tolerance per level, and the test suite asserts a one-burst win at each level's recorded solution angle. No shipped level is impossible (within the simulation's determinism). Endless mode generates seeded levels from the full catalogue with bursts scaled to total HP.

## Development

```bash
npm run serve      # play at http://127.0.0.1:8765
npm test           # full test suite (catalogue, engine effects, solvability, soak)
npm run solve 1 35 2   # angle sweep per level (verify / re-tune balance)
npm run catalogue  # regenerate docs/BLOCK_CATALOGUE.md
npm run art        # regenerate nebula background + app icon (Python/Pillow)
npm run build:web  # build www/ for Capacitor / Pages
npm run dev:server # run Cloudflare Worker locally on port 8787
npm run deploy:server # deploy Cloudflare Worker (ballllllls-race)
```

- `src/engine.js` — deterministic pure simulation (no DOM): physics, all 100 block effects, statuses, portals/gates/mirrors, seeded RNG.
- `src/blocks.js` — the 100-block catalogue (data + effect parameters).
- `src/levels.js` - 150 levels + Endless generator.
- `src/balls.js` — the 8 burst ball types, point costs, loadout expansion/presets.
- `src/net/` — 1–4P multiplayer race protocol (`protocol.js`), pure room state machine (`roomLogic.js`), and WebSocket client (`client.js`).
- `server/index.js` — Cloudflare Worker + SQLite Durable Object (`RaceRoom`) handling rooms, live progress, reconnects, and race finish.
- `src/main.js` — canvas renderer, procedural block icons, particles, synthesized WebAudio SFX, input, screens, multiplayer lobby/HUD/podium.
- `tests/` — node:test suites: catalogue validity, every effect family, physics, determinism, random-angle soak on all levels, and one-burst solvability of every level.

### A note on graphics

Block tiles are **Blender-rendered 3D sprites**: `tools/blender_blocks.py` builds a beveled slab with a lit top face in Blender (EEVEE, transparent background), with per-family materials (chrome reflectors, emissive explosives/elementals, coated gems, matte stone/wood), renders all 80 destructible/utility tiles to `assets/blocks/` (downscaled to 288px by `tools/downscale_sprites.py`), and the game composites its vector icons/badges onto the front face in code. The shooter turret is likewise a Blender render (`tools/blender_shooter.py` → `assets/shooter.png`, rotated to the aim angle in-game). Re-render anytime with Blender installed:

```bash
node tools/catalogue.mjs   # refresh tools/blocks_export.json source data (or export blocks)
blender -b --python tools/blender_blocks.py
python tools/downscale_sprites.py
```

The nebula background and app icon are painted procedurally with Pillow (`tools/generate_art.py`); portals/gates stay animated vector draws in-game. Particles, glow, screenshake and synthesized sound are generated at runtime.

Additional assets are produced with the local **AssetGen factory** (`C:\Antigravity\ComfyUI\assetgen.cmd`, port 8190) from `assetgen-jobs.yaml` in this repo: menu key art and background, game logo (Qwen typography), app icon, fireball projectile and explosion sprites (FLUX.2 Klein), five sound effects (Stable Audio 3), a 30s menu music loop (ACE-Step), a Wan 2.2 menu background video loop, and a Hunyuan3D turret GLB (`assets/3d/turret.glb`, source asset excluded from the web bundle). Regenerate with `assetgen.cmd run .\assetgen-jobs.yaml --json`.

## Testing

`npm test` runs: catalogue integrity (100 unique blocks, valid effect keys), effect unit tests (explosions, splitters, mirrors, portals, gates, locks/keys, shields, armour, phasing, sponges, EMP, poison, splitter-armour spawning, heart ball bonuses…), determinism checks, a soak test firing random angles at every level (no crashes/NaNs/hangs), and the solvability assertion for all 150 levels. The game was also play-tested in a real browser (menu → aim → burst → win/fail flows, level select, encyclopedia).

## Repo

Plain static web app (ES modules, no framework, no build step for web). `www/` and `node_modules/` are git-ignored build outputs; `android/` is the committed Capacitor project skeleton (build outputs ignored).
