// Tabla de rendimiento (Cartera y Watchlist): precio y % en 1D, 1S, 1M, 6M y 1A.
// Los % salen de velas diarias públicas: cierre actual frente al cierre de hace N días.
import { getCandles, refreshCandles } from "../data/candles.js";
import { listSymbols, getList, allLists, onLists, addSymbol, removeSymbol, moveSymbol, copySymbol, transferSymbol } from "../core/lists.js";
import { baseName, exName, parseSym } from "../core/symbols.js";
import * as store from "../core/store.js";
import { h, esc, fmtPrice, fmtPct, toast } from "../core/util.js";
import { pickSymbol, menu } from "./pickers.js";
import { openSymbol } from "./trading.js";
import { importantUnreadByCoin, onNews } from "../core/news.js";

export const PERIODS = [["d1", "1D", 1], ["w1", "1S", 7], ["m1", "1M", 30], ["m6", "6M", 182], ["y1", "1A", 365]];

/** % de cambio desde el cierre de hace `days` días (null si no hay tanta historia). */
export function changeSince(data, days) {
  const last = data[data.length - 1];
  const target = last.time - days * 86400;
  let lo = 0, hi = data.length - 1, i = -1;
  while (lo <= hi) { const m = (lo + hi) >> 1; if (data[m].time <= target) { i = m; lo = m + 1; } else hi = m - 1; }
  if (i < 0) return null;
  return (last.close / data[i].close - 1) * 100;
}

function stats(data) {
  const out = { price: data[data.length - 1].close };
  for (const [k, , days] of PERIODS) out[k] = changeSince(data, days);
  return out;
}

async function pool(items, n, fn) {
  const q = items.slice();
  await Promise.all(Array.from({ length: Math.min(n, q.length) }, async () => { while (q.length) await fn(q.shift()); }));
}

const SOURCE_NOTE = {
  BINANCE: "Binance", COINBASE: "Coinbase", GATE: "Gate.io (no está en Binance ni Coinbase)", GECKO: "GeckoTerminal, pool de DEX (solo existe en DEX/MEXC; para el 1A se completa con CoinGecko)",
};

export async function mountPerf(el, listId, { emptyText = "" } = {}) {
  const sortKey = `ui.sort.${listId}`;
  let sort = await store.get(sortKey, { by: "manual", dir: -1 });
  const rows = new Map(); // sym → { stats | error }
  let timer = null, alive = true;

  const load = async (syms, refresh = false) => {
    await pool(syms, 4, async sym => {
      try {
        const d = refresh ? await refreshCandles(sym, "1D") : await getCandles(sym, "1D", { bars: 400, maxAge: 60000 });
        rows.set(sym, stats(d));
      } catch (e) { rows.set(sym, { error: e.message === "par" ? "no existe" : "sin conexión" }); }
      if (alive) paintRow(sym);
    });
  };

  const sorted = syms => {
    if (sort.by === "manual") return syms;
    const v = s => { const r = rows.get(s); return sort.by === "name" ? baseName(s) : r?.[sort.by] ?? null; };
    return syms.slice().sort((a, b) => {
      const x = v(a), y = v(b);
      if (x == null && y == null) return 0;
      if (x == null) return 1;
      if (y == null) return -1;
      return (typeof x === "string" ? x.localeCompare(y) : x - y) * sort.dir;
    });
  };

  const cell = (v, k) => `<td class="num ${v == null ? "" : v >= 0 ? "up" : "down"}" data-c="${k}">${v == null ? "—" : fmtPct(v)}</td>`;

  const rowHtml = sym => {
    const r = rows.get(sym);
    const body = !r ? `<td class="num muted" colspan="${PERIODS.length + 1}">cargando…</td>`
      : r.error ? `<td class="num muted" colspan="${PERIODS.length + 1}">${esc(r.error)}</td>`
      : `<td class="num px">${fmtPrice(r.price)}</td>` + PERIODS.map(([k]) => cell(r[k], k)).join("");
    return `<tr data-sym="${esc(sym)}">
      <th scope="row" class="coin"><div class="coincell"><button class="coinbtn" data-open title="Abrir gráfico"><b>${esc(baseName(sym))}</b><small>${esc(exName(sym))}</small></button>${
        importantUnreadByCoin().has(baseName(sym)) ? `<a class="newsdot" href="#/noticias/${encodeURIComponent(baseName(sym))}" title="Noticia importante sin leer" aria-label="Noticia importante sin leer de ${esc(baseName(sym))}"></a>` : ""}</div></th>
      ${body}
      <td class="act"><button class="lnk" data-more aria-label="Opciones de ${esc(baseName(sym))}">⋯</button></td></tr>`;
  };

  const paintRow = sym => {
    const tr = el.querySelector(`tr[data-sym="${CSS.escape(sym)}"]`);
    if (!tr) return;
    tr.outerHTML = rowHtml(sym);
    bindRow(el.querySelector(`tr[data-sym="${CSS.escape(sym)}"]`));
    if (sort.by !== "manual") reorder();
  };

  const reorder = () => {
    const tbody = el.querySelector("tbody");
    if (!tbody) return;
    for (const s of sorted(listSymbols(listId))) { const tr = tbody.querySelector(`tr[data-sym="${CSS.escape(s)}"]`); if (tr) tbody.appendChild(tr); }
  };

  const bindRow = tr => {
    const sym = tr.dataset.sym;
    tr.querySelector("[data-open]").onclick = async () => { await openSymbol(sym); location.hash = "#/trading"; };
    tr.querySelector("[data-more]").onclick = () => rowMenu(sym);
  };

  const rowMenu = async sym => {
    const others = allLists().filter(l => l.id !== listId);
    const r = await menu(baseName(sym), [
      { label: "Ver gráfico", value: "open" },
      { label: "Ver en varias temporalidades", value: "mtf" },
      { sep: "Pasar a otra lista" },
      ...others.map(l => ({ label: `Mover a ${l.name}`, value: "mv:" + l.id })),
      ...others.map(l => ({ label: `Copiar también a ${l.name}`, value: "cp:" + l.id })),
      { sep: "Orden" },
      { label: "Subir", value: "up" }, { label: "Bajar", value: "down" },
      { label: "Quitar de esta lista", value: "rm", danger: true },
    ]);
    if (!r) return;
    if (r === "open" || r === "mtf") { await openSymbol(sym, r === "mtf" ? "mtf" : "single"); location.hash = "#/trading"; return; }
    if (r.startsWith("mv:")) { await transferSymbol(sym, listId, r.slice(3)); toast(`Movido a ${getList(r.slice(3)).name}`); }
    if (r.startsWith("cp:")) { toast((await copySymbol(sym, r.slice(3))) ? `Copiado a ${getList(r.slice(3)).name}` : "Ya estaba en esa lista"); }
    if (r === "up" || r === "down") { if (sort.by !== "manual") { sort = { by: "manual", dir: -1 }; store.set(sortKey, sort); } await moveSymbol(listId, sym, r === "up" ? -1 : 1); }
    if (r === "rm") { await removeSymbol(listId, sym); toast("Quitado"); }
  };

  const render = () => {
    const l = getList(listId);
    const syms = listSymbols(listId);
    const sources = [...new Set(syms.map(s => parseSym(s).ex))];
    el.innerHTML = "";
    const page = h(`<div class="page wide">
      <section class="panel">
        <div class="perfhead">
          <h2>${esc(l?.name || "")} <span class="muted small">${syms.length}</span></h2>
          <span class="sp"></span>
          <button class="ghost" data-add>＋ Añadir</button>
          <button class="ghost" data-grid ${syms.length ? "" : "disabled"}>Ver gráficos</button>
          <a class="ghost btnlike" href="#/listas">Listas y grupos</a>
        </div>
        ${syms.length ? `<div class="tablewrap"><table class="perf">
          <thead><tr>
            <th scope="col" class="coin"><button data-sort="name">Moneda${arrow("name")}</button></th>
            <th scope="col" class="num"><button data-sort="price">Precio${arrow("price")}</button></th>
            ${PERIODS.map(([k, lab]) => `<th scope="col" class="num"><button data-sort="${k}">${lab}${arrow(k)}</button></th>`).join("")}
            <th class="act"><span class="sr">Opciones</span></th>
          </tr></thead>
          <tbody>${sorted(syms).map(rowHtml).join("")}</tbody>
        </table></div>
        <p class="small muted perfnote">Toca una cabecera para ordenar (otra vez invierte, una tercera vuelve a tu orden). Toca una moneda para abrir su gráfico.
          Fuentes: ${sources.map(x => esc(SOURCE_NOTE[x] || x)).join(" · ")}. % = cierre actual frente al cierre diario de hace 1, 7, 30, 182 y 365 días.</p>`
        : `<p class="muted">${esc(emptyText || "Esta lista está vacía.")}</p>`}
      </section>
    </div>`);
    el.appendChild(page);
    page.querySelectorAll("tbody tr").forEach(bindRow);
    page.querySelectorAll("[data-sort]").forEach(b => (b.onclick = () => {
      const k = b.dataset.sort;
      sort = sort.by !== k ? { by: k, dir: k === "name" ? 1 : -1 } : sort.dir === (k === "name" ? 1 : -1) ? { by: k, dir: -sort.dir } : { by: "manual", dir: -1 };
      store.set(sortKey, sort);
      render();
    }));
    page.querySelector("[data-add]").onclick = async () => {
      const s = await pickSymbol(null);
      if (!s) return;
      toast((await addSymbol(listId, s)) ? `Añadido ${baseName(s)}` : "Ya estaba en la lista");
    };
    page.querySelector("[data-grid]").onclick = async () => {
      const t = await store.get("ui.trading", {});
      await store.set("ui.trading", { ...t, mode: "list", list: { ...(t.list || { tf: "1D", cols: 2 }), listId } });
      location.hash = "#/trading";
    };
    const missing = syms.filter(s => !rows.has(s));
    if (missing.length) load(missing);
  };

  const arrow = k => (sort.by === k ? (sort.dir > 0 ? " ▲" : " ▼") : "");

  const offNews = onNews(() => { if (alive) render(); });
  const off = () => { offLists(); offNews(); };
  const offLists = onLists(() => { if (alive) render(); });
  render();
  timer = setInterval(() => { if (document.visibilityState === "visible") load(listSymbols(listId), true); }, 60000);
  return () => { alive = false; off(); clearInterval(timer); };
}
