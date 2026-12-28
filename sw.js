// 앱 전체(인식 모델 포함)를 기기에 담아 두고, 이후에는 항상 기기에서 꺼내 쓴다.
// 파일을 고치면 VERSION을 올려야 설치된 앱에 반영된다.
const VERSION = 'grim-1';
const FILES = ['./', 'index.html', 'style.css', 'app.js', 'store.js', 'engine.js', 'worker.js', 'manifest.webmanifest', 'vendor/ort.js', 'vendor/ort.wasm', 'models/subject.onnx', 'models/face.onnx',
  'fonts/gaegu-regular.woff2', 'fonts/gaegu-bold.woff2', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png'];
self.addEventListener('install', (e) => e.waitUntil(caches.open(VERSION).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('grim-') && k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(VERSION).then((c) => c.match(e.request, { ignoreSearch: true })).then((r) => r || fetch(e.request)));
});
