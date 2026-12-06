// 오프라인 실행용 서비스 워커: 게임 파일을 캐시해 두고, 네트워크가 되면 새 버전으로 갱신한다
const CACHE = 'echo-thief-v0.26';
const FILES = ['./', 'index.html', 'src/levels.js', 'src/audio.js', 'src/game.js', 'icon.svg', 'icon-180.png', 'manifest.json', 'og.png'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
// 네트워크 우선, 실패하면 캐시
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  // 네트워크가 3초 안에 답하지 않으면 캐시로 (캐시도 없으면 계속 네트워크를 기다린다)
  const net = fetch(e.request).then((r) => {
    if (r.ok && new URL(e.request.url).origin === location.origin) { const cp = r.clone(); const u = new URL(e.request.url); caches.open(CACHE).then((c) => c.put(u.origin + u.pathname, cp)); } // 쿼리마다 사본이 쌓이지 않게
    return r;
  });
  const cached = () => caches.match(e.request, { ignoreSearch: true });
  const timeout = new Promise((res) => setTimeout(res, 3000)).then(cached).then((c) => c || net);
  e.respondWith(Promise.race([net.catch(() => cached()), timeout]).then((r) => r || Response.error()));
});
