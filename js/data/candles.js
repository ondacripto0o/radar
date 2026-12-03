// Velas de cualquier exchange y temporalidad. Si el exchange no tiene la temporalidad,
// se piden velas más pequeñas y se agregan (como hacía el radar con Coinbase).
import { adapterFor } from "./exchanges/index.js";
import { parseSym } from "../core/symbols.js";
import { approxSec, bucketStart } from "./timeframes.js";
import * as store from "../core/store.js";

/** Velas base preferidas cuando la temporalidad no es nativa (en orden). */
const FALLBACK = {
  "1m": [], "3m": ["1m"], "5m": ["1m"], "15m": ["5m", "1m"], "30m": ["15m", "5m"], "1h": ["15m"],
  "2h": ["1h"], "4h": ["1h"], "1D": ["4h", "1h"], "1W": ["1D"],
  "1M": ["1D"], "2M": ["1M", "1D"], "3M": ["1M", "1D"], "6M": ["1M", "1D"], "12M": ["1M", "1D"],
};

/** Símbolos renombrados: se completa su historia con el ticker anterior (TON → GRAM). */
export const HISTORY_LINKS = {
  "BINANCE:GRAMUSDT": "BINANCE:TONUSDT",
  // GeckoTerminal gratis solo da ~6 meses: el resto del año (solo diario) sale de CoinGecko
  "GECKO:REDO@ton:EQBCwe_IObXA4Mt3RbcHil2s4-v4YQS3wUDt1-DvZOceeMGO": "COINGECKO:resistance-dog",
};

const cache = new Map();    // "sym|tf" → { data, base, at }
const inflight = new Map();
const stale = new Set();    // claves mostradas con datos guardados (sin conexión)
const savedAt = new Map();

/** ¿Se está mostrando una copia guardada porque no hay conexión? */
export const isStale = (sym, tf) => stale.has(sym + "|" + tf);

// Copia sin conexión: solo las 300 últimas velas de los 30 gráficos que más usas (≈1 MB en total).
const OFFLINE_MAX = 30, OFFLINE_BARS = 300;
async function saveOffline(key, r) {
  if (typeof indexedDB === "undefined") return;
  if (Date.now() - (savedAt.get(key) || 0) < 5 * 60e3) return;
  savedAt.set(key, Date.now());
  try {
    const slim = r.data.slice(-OFFLINE_BARS).map(({ time, open, high, low, close }) => ({ time, open, high, low, close }));
    await store.set("cd:" + key, { data: slim, base: r.base, at: Date.now() }, { silent: true });
    const index = await store.get("cd.index", {});
    index[key] = Date.now();
    const old = Object.entries(index).sort((a, b) => b[1] - a[1]).slice(OFFLINE_MAX);
    for (const [k] of old) { delete index[k]; await store.del("cd:" + k); }
    await store.set("cd.index", index, { silent: true });
  } catch { /* sin espacio o sin IndexedDB: no pasa nada */ }
}

export function pickBase(ad, tf) {
  if (ad.native[tf] != null) return tf;
  for (const b of FALLBACK[tf] || []) if (ad.native[b] != null) return b;
  throw new Error("tf");
}

const ratioOf = (tf, base) => (base === tf ? 1 : Math.ceil(approxSec(tf) / approxSec(base)));

/** Agrega velas (UTC, ordenadas) en velas de temporalidad tf. Función pura. */
export function aggregate(rows, tf) {
  const out = [];
  for (const r of rows) {
    const k = bucketStart(tf, r.time);
    const last = out[out.length - 1];
    if (last && last.time === k) {
      if (r.high > last.high) last.high = r.high;
      if (r.low < last.low) last.low = r.low;
      last.close = r.close;
      last.volume = (last.volume || 0) + (r.volume || 0);
    } else out.push({ time: k, open: r.open, high: r.high, low: r.low, close: r.close, volume: r.volume || 0 });
  }
  return out;
}

/** Pide `need` velas base hacia atrás desde `end` (o desde ahora), página a página. */
async function fetchSeries(ad, info, base, need, end) {
  let rows = [];
  let pages = 0;
  const maxPages = Math.ceil(ad.maxCandles / ad.maxLimit) + 2;
  while (rows.length < need && pages < maxPages) {
    const limit = Math.min(ad.maxLimit, need - rows.length);
    const chunk = await ad.fetch(info, base, { limit, end });
    pages++;
    if (!chunk.length) break;
    const first = rows[0]?.time ?? Infinity;
    rows = chunk.filter(c => c.time < first).concat(rows);
    end = chunk[0].time - 1;
    if (!ad.gapsPossible && chunk.length < limit) break; // ya no hay más historia
  }
  return rows;
}

async function load(sym, tf, bars) {
  const info = parseSym(sym);
  const ad = adapterFor(info.ex);
  const base = pickBase(ad, tf);
  const need = Math.min(bars * ratioOf(tf, base), ad.maxCandles);
  let rows = await fetchSeries(ad, info, base, need, null);

  const link = HISTORY_LINKS[sym];
  if (link && rows.length < need) {
    try {
      const li = parseSym(link), lad = adapterFor(li.ex);
      if (lad.native[base] != null) {
        const older = await fetchSeries(lad, li, base, need - rows.length, rows.length ? rows[0].time - 1 : null);
        rows = older.concat(rows);
      }
    } catch { /* si falla, se queda solo con la historia nueva */ }
  }
  if (!rows.length) throw new Error("vacio");

  let data = base === tf ? rows : aggregate(rows, tf);
  // la primera vela agregada puede estar incompleta si cortamos la descarga
  if (base !== tf && rows.length >= need && data.length > 1 && rows[0].time > data[0].time) data = data.slice(1);
  return { data, base };
}

/** Velas UTC ordenadas: [{time, open, high, low, close, volume}]. No modificar el array devuelto. */
export async function getCandles(sym, tf, { bars = 500, maxAge = 15000 } = {}) {
  const key = sym + "|" + tf;
  const c = cache.get(key);
  if (c && Date.now() - c.at < maxAge) return c.data;
  if (inflight.has(key)) return inflight.get(key);
  const p = load(sym, tf, bars)
    .then(r => { cache.set(key, { ...r, at: Date.now() }); stale.delete(key); saveOffline(key, r); return r.data; })
    .catch(async e => {
      // sin conexión: se usan las últimas velas guardadas en este dispositivo
      if (e.message === "par" || e.message === "tf" || typeof indexedDB === "undefined") throw e;
      const saved = await store.get("cd:" + key, null).catch(() => null);
      if (!saved?.data?.length) throw e;
      cache.set(key, { data: saved.data, base: saved.base, at: 0 });
      stale.add(key);
      return saved.data;
    })
    .finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}

/** Actualiza las últimas velas. Devuelve el array completo nuevo. */
export async function refreshCandles(sym, tf) {
  const key = sym + "|" + tf;
  const c = cache.get(key);
  if (!c) return getCandles(sym, tf);
  if (inflight.has(key)) return inflight.get(key);
  const info = parseSym(sym);
  const ad = adapterFor(info.ex);
  const n = c.base === tf ? 3 : 2 * ratioOf(tf, c.base) + 2;

  const reload = () => { cache.delete(key); return getCandles(sym, tf); };
  if (n > ad.maxLimit) return Date.now() - c.at < 5 * 60e3 ? c.data : reload();

  const p = (async () => {
    const rows = await ad.fetch(info, c.base, { limit: n });
    if (!rows.length) return c.data;
    let bars = c.base === tf ? rows : aggregate(rows, tf);
    if (c.base !== tf && bars.length > 1 && rows[0].time > bars[0].time) bars = bars.slice(1);
    const data = (cache.get(key) || c).data.slice(); // la versión actual (puede haber cargado historia antigua mientras tanto)
    const lastT = data[data.length - 1]?.time ?? -Infinity;
    if (bars[0].time > lastT) { inflight.delete(key); return reload(); } // hueco: la pestaña estuvo dormida
    for (const b of bars) {
      const L = data[data.length - 1];
      if (b.time > L.time) data.push(b);
      else for (let i = data.length - 1; i >= 0 && data[i].time >= b.time; i--) if (data[i].time === b.time) { data[i] = b; break; }
    }
    cache.set(key, { ...(cache.get(key) || c), data, at: Date.now() });
    return data;
  })().finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}

/** ¿Queda historia más antigua por descargar? */
export const hasOlder = (sym, tf) => { const c = cache.get(sym + "|" + tf); return !!c && !c.done && !stale.has(sym + "|" + tf); };

/**
 * Descarga ~`bars` velas más antiguas que las que ya hay (al arrastrar el gráfico hacia la izquierda).
 * Devuelve el array completo nuevo, o el mismo si ya no hay más historia.
 */
export async function loadOlder(sym, tf, bars = 500) {
  const key = sym + "|" + tf;
  const c = cache.get(key);
  if (!c || c.done || !c.data.length) return c?.data;
  if (inflight.has(key + "|old")) return inflight.get(key + "|old");
  const p = (async () => {
    const first = c.data[0].time;
    const need = Math.min(bars * ratioOf(tf, c.base), 3000);
    const fetchFrom = async s => {
      const info = parseSym(s), ad = adapterFor(info.ex);
      if (ad.native[c.base] == null) return [];
      return fetchSeries(ad, info, c.base, Math.min(need, ad.maxCandles), first - 1);
    };
    let rows = await fetchFrom(sym);
    // símbolo renombrado (TON → GRAM): lo anterior sale del ticker viejo
    if (rows.length < need && HISTORY_LINKS[sym]) {
      try {
        const end = rows.length ? rows[0].time : first;
        const li = parseSym(HISTORY_LINKS[sym]), lad = adapterFor(li.ex);
        if (lad.native[c.base] != null) rows = (await fetchSeries(lad, li, c.base, need - rows.length, end - 1)).concat(rows);
      } catch { /* se queda con lo que haya */ }
    }
    const cur = cache.get(key) || c;
    rows = rows.filter(r => r.time < first);
    if (!rows.length) { cache.set(key, { ...cur, done: true }); return cur.data; }
    let older = c.base === tf ? rows : aggregate(rows, tf);
    // la vela agregada más antigua puede estar a medias: se descarta (salvo que sea el inicio de todo)
    const full = rows.length >= need;
    if (c.base !== tf && full && older.length > 1 && rows[0].time > older[0].time) older = older.slice(1);
    older = older.filter(b => b.time < first);
    const data = older.concat(cur.data);
    cache.set(key, { ...cur, data, done: !full });
    return data;
  })().finally(() => inflight.delete(key + "|old"));
  inflight.set(key + "|old", p);
  return p;
}

export function pollSeconds(sym) {
  try { return adapterFor(parseSym(sym).ex).pollEvery || 15; } catch { return 15; }
}
