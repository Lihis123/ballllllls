# Workspace Rules — BALLLLLLLS!

## Always Push & Update After Changes

Whenever completing any code, UI, or asset change in this repository, **always** finish the task by testing, updating deployment artifacts, committing, and pushing:

1. **Bump `VERSION` in `sw.js`** whenever any web app shell file changes so PWA/browser caches update cleanly.
2. **Run `npm test`** and confirm 0 failures.
3. **Run `npm run build:web`** to refresh `www/`.
4. **Commit and push** all intended changes on `main` (`git push origin main`), which triggers GitHub Pages deployment via `.github/workflows/deploy.yml`.
5. **Deploy the Cloudflare Worker (`npm run deploy:server`)** whenever `server/` or any module imported by `server/index.js` (`src/net/protocol.js`, `src/net/roomLogic.js`, `src/net/leaderboardLogic.js`, `src/modes.js`, `src/balls.js`, `src/engine.js`, `src/levels.js`, `src/blocks.js`, `src/shapes.js`) changes.
6. **Verify the GitHub Pages workflow succeeds** (`gh run list` / `gh run watch`) and report the commit hash and deploy status in the final reply.

## UI Preferences

- Do **not** re-add an aim degree readout (`#aim-readout`) to `#controls` (deliberately removed in commit `bc6d26c`).
