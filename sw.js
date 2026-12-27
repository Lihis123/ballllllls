// BALLLLLLLS! service worker — offline app shell cache (bump VERSION to update).
const VERSION = 'ballllllls-v34';
const ASSETS = [
  '.', 'index.html', 'styles.css', 'manifest.webmanifest', 'icon.svg',
  'src/main.js', 'src/engine.js', 'src/blocks.js', 'src/levels.js', 'src/invasionLevels.js', 'src/enemies.js', 'src/balls.js', 'src/modes.js', 'src/shapes.js',
  'src/render/settings.js', 'src/render/particles.js', 'src/render/icons.js', 'src/render/cache.js', 'src/render/launcher.js', 'src/render/targetBeacon.js', 'src/render/enemies.js',
  'src/render/skins/classic.js', 'src/render/skins/v2.js',
  'src/qr.js', 'src/raceFinishAnim.js', 'src/net/protocol.js', 'src/net/client.js',
  'src/net/leaderboardLogic.js', 'src/net/leaderboardClient.js',
  'assets/icon-512.png',
];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
function isAppShellRequest(request, url) {
  if (request.mode === 'navigate') return true;
  const p = url.pathname;
  if (p.endsWith('/')) return true;
  return /\.(?:html|js|css|webmanifest)$/i.test(p) || !/\.[a-z0-9]+$/i.test(p.split('/').pop() || '');
}
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (url.origin !== location.origin) return;
  if (isAppShellRequest(e.request, url)) {
    // Network-first for HTML/JS/CSS so deployed updates take effect immediately.
    e.respondWith(
      fetch(e.request, { cache: 'no-cache' }).then(res => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(VERSION).then(c => c.put(e.request, copy));
        }
        return res;
      }).catch(() => caches.match(e.request, { ignoreSearch: true }))
    );
    return;
  }
  e.respondWith(
    caches.match(e.request, { ignoreSearch: true }).then(hit =>
      hit || fetch(e.request).then(res => {
        const copy = res.clone();
        if (res.ok && url.origin === location.origin)
          caches.open(VERSION).then(c => c.put(e.request, copy));
        return res;
      }).catch(() => hit)
    )
  );
});
