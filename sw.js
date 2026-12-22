// BALLLLLLLS! service worker — offline app shell cache (bump VERSION to update).
const VERSION = 'ballllllls-v16';
const ASSETS = [
  '.', 'index.html', 'styles.css', 'manifest.webmanifest', 'icon.svg',
  'src/main.js', 'src/engine.js', 'src/blocks.js', 'src/levels.js', 'src/balls.js', 'src/modes.js',
  'src/qr.js', 'src/raceFinishAnim.js', 'src/net/protocol.js', 'src/net/client.js',
  'src/net/leaderboardLogic.js', 'src/net/leaderboardClient.js',
  'assets/bg-nebula.png', 'assets/icon-512.png',
];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  if (new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(
    caches.match(e.request, { ignoreSearch: true }).then(hit =>
      hit || fetch(e.request).then(res => {
        const copy = res.clone();
        if (res.ok && new URL(e.request.url).origin === location.origin)
          caches.open(VERSION).then(c => c.put(e.request, copy));
        return res;
      }).catch(() => hit)
    )
  );
});
