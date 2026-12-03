// Service worker: guarda la app en el móvil para que abra sin conexión.
// Con conexión siempre intenta la versión más nueva (así ves los cambios al publicar);
// sin conexión usa la copia guardada. Los precios y GitHub no pasan por aquí.
const VERSION = "radar-v16";
const SHELL = [
  "./", "index.html", "manifest.webmanifest", "css/app.css",
  "icons/icon-192.png", "icons/icon-512.png", "icons/maskable-512.png", "icons/apple-touch-icon.png", "icons/favicon-64.png",
  "vendor/lightweight-charts.mjs",
  "js/main.js",
  "js/chart/chartView.js", "js/chart/book.js", "js/data/orderbook.js", "js/chart/indicators.js",
  "js/core/checkinForm.js", "js/core/checkins.js", "js/core/lists.js", "js/core/news.js", "js/core/settings.js", "js/core/store.js", "js/core/symbols.js", "js/core/util.js",
  "js/data/candles.js", "js/data/timeframes.js",
  "js/data/exchanges/binance.js", "js/data/exchanges/coinbase.js", "js/data/exchanges/coingecko.js", "js/data/exchanges/gate.js", "js/data/exchanges/geckoterminal.js", "js/data/exchanges/index.js",
  "js/draw/drawings.js", "js/draw/editor.js", "js/draw/qfocr.js", "js/draw/layer.js", "js/draw/model.js", "js/draw/position.js", "js/draw/render.js", "js/draw/state.js",
  "js/sync/backup.js", "js/sync/github.js", "js/sync/merge.js", "js/sync/sync.js",
  "js/views/ajustes.js", "js/views/checkin.js", "js/views/dibujos.js", "js/views/listas.js", "js/views/noticias.js", "js/views/perf.js", "js/views/pickers.js", "js/views/trading.js",
  "data-repo/scripts/news.mjs", "data-repo/workflows/news.yml",
];

self.addEventListener("install", e => {
  // uno a uno: si falta algún archivo, el resto se guarda igual
  e.waitUntil(caches.open(VERSION)
    .then(c => Promise.all(SHELL.map(u => c.add(u).catch(() => console.warn("SW: no se pudo guardar", u)))))
    .then(() => self.skipWaiting()));
});

self.addEventListener("activate", e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== VERSION && k.startsWith("radar-")) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  // fuentes de Google: primero la copia guardada
  if (url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com") {
    e.respondWith(caches.open(VERSION + "-fonts").then(async c => {
      const hit = await c.match(req);
      if (hit) return hit;
      const r = await fetch(req);
      if (r.ok || r.type === "opaque") c.put(req, r.clone());
      return r;
    }));
    return;
  }
  if (url.origin !== self.location.origin) return; // exchanges y GitHub: directo a la red

  // la app: primero la red (versión nueva), si no hay conexión la copia guardada
  e.respondWith((async () => {
    const cache = await caches.open(VERSION);
    try {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), 4000);
      const r = await fetch(req, { signal: ctl.signal, cache: "no-cache" });
      clearTimeout(t);
      if (r.ok) cache.put(req, r.clone());
      return r;
    } catch {
      const hit = await cache.match(req, { ignoreSearch: true }) || (req.mode === "navigate" ? await cache.match("index.html") : null);
      return hit || new Response("Sin conexión", { status: 503 });
    }
  })());
});
