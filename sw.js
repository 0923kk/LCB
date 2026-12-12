/* 里程本离线缓存：
   - 页面（HTML）走“网络优先”：每次启动先取最新页，取不到再用离线副本 → 以后改版一次就能生效
   - 图标/manifest 走“缓存优先”：省流量、离线可开
   - 缓存名带 lichengben- 前缀：同域下还有「三合一票据整理」，清理时只删自己的前缀，
     否则两个 App 会互相把对方的离线缓存删掉
*/
var PREFIX = 'lichengben-';
var CACHE = PREFIX + 'v5';
var FILES = ['./', './index.html', './manifest.webmanifest', './icon-180.png', './icon-192.png', './icon-512.png'];

self.addEventListener('install', function (e) {
  e.waitUntil(
    caches.open(CACHE)
      .then(function (c) { return Promise.all(FILES.map(function (u) { return c.add(u).catch(function () {}) })) })
      .then(function () { return self.skipWaiting() })
      .catch(function () { return self.skipWaiting() })
  );
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys
        .filter(function (k) { return k.indexOf(PREFIX) === 0 && k !== CACHE })
        .map(function (k) { return caches.delete(k) }));
    }).then(function () { return self.clients.claim() })
  );
});

function putInCache(req, res) {
  var copy = res.clone();
  caches.open(CACHE).then(function (c) { c.put(req, copy) }).catch(function () {});
}

self.addEventListener('fetch', function (e) {
  if (e.request.method !== 'GET') return;
  var url = new URL(e.request.url);
  var isPage = e.request.mode === 'navigate' ||
    url.pathname === '/' ||
    url.pathname.indexOf('/index.html') >= 0;

  if (isPage) {
    e.respondWith(
      fetch(e.request, { cache: 'no-store' }).then(function (res) {
        if (res && res.status === 200) putInCache(e.request, res);
        return res;
      }).catch(function () {
        return caches.match(e.request).then(function (hit) {
          return hit || caches.match('./index.html') || caches.match('./');
        });
      })
    );
    return;
  }

  e.respondWith(
    caches.match(e.request).then(function (hit) {
      if (hit) return hit;
      return fetch(e.request).then(function (res) {
        if (res && res.status === 200) putInCache(e.request, res);
        return res;
      });
    }).catch(function () { return caches.match('./index.html') })
  );
});
