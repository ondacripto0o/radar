// Libro de órdenes sumado de varios exchanges: el dinero que está ESPERANDO a cada precio
// (órdenes límite aún sin ejecutar). Solo la foto del momento: los exchanges no dan el historial.
import { parseSym } from "../core/symbols.js";

const RANGE = 0.12; // solo ±12 % alrededor del precio (lo demás es ruido y pesa mucho)

async function getJson(url) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), 8000);
  try {
    const r = await fetch(url, { signal: ac.signal });
    if (!r.ok) throw new Error(r.status);
    return await r.json();
  } finally { clearTimeout(t); }
}

const rows = (arr, side) => (arr || []).map(x => [+x[0], +x[1] * +x[0], side]);

/** Cada fuente: nombre, cada cuánto se refresca (s) y cómo leerla. Si el par no existe, falla y se ignora. */
const SOURCES = [
  { id: "Binance", every: 10, get: async B => { const j = await getJson(`https://api.binance.com/api/v3/depth?symbol=${B}USDT&limit=5000`); return rows(j.bids, "b").concat(rows(j.asks, "a")); } },
  { id: "Binance Futuros", every: 10, get: async B => { const j = await getJson(`https://fapi.binance.com/fapi/v1/depth?symbol=${B}USDT&limit=1000`); return rows(j.bids, "b").concat(rows(j.asks, "a")); } },
  { id: "Coinbase", every: 30, get: async B => { const j = await getJson(`https://api.exchange.coinbase.com/products/${B}-USD/book?level=2`); return rows(j.bids, "b").concat(rows(j.asks, "a")); } },
  { id: "OKX", every: 10, get: async B => { const j = await getJson(`https://www.okx.com/api/v5/market/books-full?instId=${B}-USDT&sz=5000`); const d = j.data?.[0]; if (!d) throw new Error("par"); return rows(d.bids, "b").concat(rows(d.asks, "a")); } },
  { id: "Bybit", every: 10, get: async B => { const j = await getJson(`https://api.bybit.com/v5/market/orderbook?category=spot&symbol=${B}USDT&limit=200`); if (!j.result?.b) throw new Error("par"); return rows(j.result.b, "b").concat(rows(j.result.a, "a")); } },
  { id: "Bybit Futuros", every: 10, get: async B => { const j = await getJson(`https://api.bybit.com/v5/market/orderbook?category=linear&symbol=${B}USDT&limit=500`); if (!j.result?.b) throw new Error("par"); return rows(j.result.b, "b").concat(rows(j.result.a, "a")); } },
];

/** Moneda base que usan los exchanges (BTCUSD → BTC, GRAMUSDT → GRAM). Los tokens de DEX no tienen libro. */
export function bookBase(sym) {
  const { ex, base } = parseSym(sym);
  if (ex === "GECKO" || ex === "COINGECKO") return null;
  return base.toUpperCase();
}

const books = new Map(); // base → { parts: {fuente: {at, levels}}, bad: Set, subs: Set, timer }

function combined(b) {
  const levels = [], ok = [];
  for (const [id, p] of Object.entries(b.parts)) { ok.push(id); for (const l of p.levels) levels.push(l); }
  // el precio medio: entre la mejor compra y la mejor venta de todas las fuentes
  let bid = -Infinity, ask = Infinity;
  for (const [p, , s] of levels) { if (s === "b" && p > bid) bid = p; else if (s === "a" && p < ask) ask = p; }
  const mid = isFinite(bid) && isFinite(ask) ? (bid + ask) / 2 : null;
  const inRange = mid ? levels.filter(([p]) => Math.abs(p - mid) / mid <= RANGE) : [];
  return { levels: inRange, mid, sources: ok.sort(), at: Date.now() };
}

async function tick(base) {
  const b = books.get(base);
  if (!b || !b.subs.size) return;
  const now = Date.now();
  await Promise.all(SOURCES.map(async s => {
    if (b.bad.has(s.id)) return;
    const p = b.parts[s.id];
    if (p && now - p.at < s.every * 1000 - 500) return;
    try { b.parts[s.id] = { at: now, levels: await s.get(base) }; b.fails[s.id] = 0; }
    catch (e) {
      b.fails[s.id] = (b.fails[s.id] || 0) + 1;
      // par que no existe en ese exchange (o que falla siempre): se deja de pedir
      if (!p || b.fails[s.id] >= 3) { b.bad.add(s.id); delete b.parts[s.id]; }
    }
  }));
  if (!books.has(base)) return;
  b.last = combined(b);
  for (const fn of b.subs) fn(b.last);
}

/** Recibe el libro sumado cada vez que se actualiza. Devuelve la función para dejar de escuchar. */
export function watchBook(sym, fn) {
  const base = bookBase(sym);
  if (!base) { fn(null); return () => {}; }
  let b = books.get(base);
  if (!b) {
    b = { parts: {}, bad: new Set(), fails: {}, subs: new Set(), last: null };
    books.set(base, b);
    b.timer = setInterval(() => { if (document.visibilityState === "visible") tick(base); }, 5000);
    tick(base);
  }
  b.subs.add(fn);
  if (b.last) fn(b.last);
  return () => {
    b.subs.delete(fn);
    if (!b.subs.size) { clearInterval(b.timer); books.delete(base); }
  };
}
