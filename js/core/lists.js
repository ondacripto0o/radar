// Listas (Trading, Cartera, Watchlist y grupos propios).
// Cada lista y cada par llevan pos/updatedAt/deleted para poder fusionar los cambios del
// móvil y del PC sin pisarse. El orden usa "pos" con decimales: mover un par solo toca ese par.
import * as store from "./store.js";
import { uid } from "./util.js";

const KEY = "lists";
export const BUILTIN = ["trading", "cartera", "watchlist"];

const SEED = {
  trading: { name: "Trading", kind: "charts", syms: [
    "COINBASE:BTCUSD", "BINANCE:AVAXUSDT", "BINANCE:ETHUSDT", "BINANCE:HBARUSDT", "BINANCE:GRAMUSDT", "BINANCE:DOGEUSDT",
    "BINANCE:LINKUSDT", "BINANCE:SANDUSDT", "BINANCE:THETAUSDT", "BINANCE:XLMUSDT", "BINANCE:XRPUSDT"] },
  cartera: { name: "Cartera", kind: "performance", syms: [
    "BINANCE:BTCUSDT", "BINANCE:LINKUSDT", "BINANCE:SANDUSDT", "BINANCE:RONINUSDT", "BINANCE:CAKEUSDT", "BINANCE:AXSUSDT",
    "BINANCE:THETAUSDT", "GATE:BRETTUSDT", "GECKO:REDO@ton:EQBCwe_IObXA4Mt3RbcHil2s4-v4YQS3wUDt1-DvZOceeMGO", "GATE:BERTUSDT",
    "BINANCE:GRAMUSDT", "BINANCE:ETHUSDT", "BINANCE:SOLUSDT"] },
  watchlist: { name: "Watchlist", kind: "watch", syms: [] },
};

export const KIND_LABEL = { charts: "Gráficos", performance: "Rendimiento", watch: "Watchlist" };

let data = null;
const listeners = new Set();
export function onLists(fn) { listeners.add(fn); return () => listeners.delete(fn); }
const emit = () => { for (const fn of listeners) fn(); };

function seed() {
  const now = Date.now();
  const lists = {};
  let p = 1;
  for (const [id, l] of Object.entries(SEED)) {
    const items = {};
    l.syms.forEach((s, i) => (items[s] = { pos: i + 1, updatedAt: now, deleted: false }));
    lists[id] = { id, name: l.name, kind: l.kind, pos: p++, updatedAt: now, deleted: false, items };
  }
  return { schema: 1, lists };
}

export async function loadLists() {
  data = await store.get(KEY, null);
  if (!data) { data = seed(); await store.set(KEY, data); }
  return data;
}

export async function replaceLists(v) {
  data = v;
  await store.set(KEY, v, { silent: true });
  emit();
}

async function save() { await store.set(KEY, data); emit(); }
const stamp = o => { o.updatedAt = Math.max(Date.now(), (o.updatedAt || 0) + 1); return o; };

export const getList = id => (data?.lists[id] && !data.lists[id].deleted ? data.lists[id] : null);

export function listSymbols(id) {
  const l = getList(id);
  if (!l) return [];
  return Object.entries(l.items).filter(([, it]) => !it.deleted).sort((a, b) => a[1].pos - b[1].pos).map(([s]) => s);
}

export function allLists() {
  return Object.values(data.lists).filter(l => !l.deleted).sort((a, b) => a.pos - b.pos);
}

/** Listas en las que está un símbolo. */
export const listsOf = sym => allLists().filter(l => l.items[sym] && !l.items[sym].deleted);

// ---------- listas ----------
export async function createList(name, kind = "charts") {
  const id = uid("g");
  const pos = Math.max(0, ...allLists().map(l => l.pos)) + 1;
  data.lists[id] = stamp({ id, name, kind, pos, deleted: false, items: {} });
  await save();
  return id;
}

export async function renameList(id, name) { stamp(Object.assign(data.lists[id], { name })); await save(); }

export async function setListKind(id, kind) { stamp(Object.assign(data.lists[id], { kind })); await save(); }

export async function deleteList(id) {
  if (BUILTIN.includes(id)) return;
  stamp(Object.assign(data.lists[id], { deleted: true }));
  await save();
}

export async function moveList(id, dir) {
  const ls = allLists();
  const i = ls.findIndex(l => l.id === id), j = i + dir;
  if (j < 0 || j >= ls.length) return;
  const a = ls[i], b = ls[j];
  [a.pos, b.pos] = [b.pos, a.pos];
  stamp(a); stamp(b);
  await save();
}

// ---------- pares ----------
export async function addSymbol(id, sym) {
  const l = data.lists[id];
  const it = l.items[sym];
  if (it && !it.deleted) return false;
  const syms = listSymbols(id);
  const last = syms.length ? l.items[syms[syms.length - 1]].pos : 0;
  l.items[sym] = stamp({ pos: last + 1, deleted: false, updatedAt: it?.updatedAt || 0 });
  await save();
  return true;
}

export async function removeSymbol(id, sym) {
  const it = data.lists[id]?.items[sym];
  if (!it || it.deleted) return;
  stamp(Object.assign(it, { deleted: true }));
  await save();
}

/** Mueve un par a la posición `to` (índice) dentro de su lista. */
export async function moveSymbolTo(id, sym, to) {
  const l = data.lists[id];
  const syms = listSymbols(id).filter(s => s !== sym);
  to = Math.max(0, Math.min(to, syms.length));
  const before = syms[to - 1] ? l.items[syms[to - 1]].pos : null;
  const after = syms[to] ? l.items[syms[to]].pos : null;
  const pos = before != null && after != null ? (before + after) / 2 : before != null ? before + 1 : after != null ? after - 1 : 1;
  stamp(Object.assign(l.items[sym], { pos }));
  await save();
}

export async function moveSymbol(id, sym, dir) {
  const i = listSymbols(id).indexOf(sym);
  if (i < 0) return;
  await moveSymbolTo(id, sym, i + dir);
}

export async function copySymbol(sym, toId) { return addSymbol(toId, sym); }

export async function transferSymbol(sym, fromId, toId) {
  await addSymbol(toId, sym);
  await removeSymbol(fromId, sym);
}

/** Sustituye los pares de una lista conservando el historial (tombstones). */
export async function setListSymbols(id, syms) {
  const l = data.lists[id];
  const keep = new Set(syms);
  for (const [s, it] of Object.entries(l.items)) if (!keep.has(s) && !it.deleted) stamp(Object.assign(it, { deleted: true }));
  syms.forEach((s, i) => {
    const it = l.items[s];
    if (!it || it.deleted || it.pos !== i + 1) l.items[s] = stamp({ pos: i + 1, deleted: false, updatedAt: it?.updatedAt || 0 });
  });
  stamp(l);
  await save();
}
