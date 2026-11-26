// Gestionar dibujos: todos tus dibujos por símbolo, búsqueda, acciones en bloque y papelera.
import * as D from "../draw/drawings.js";
import { typeLabel, CATEGORIES, catOf } from "../draw/model.js";
import { shortName, exName, normalizeSym } from "../core/symbols.js";
import { h, esc, toast, fmtPrice } from "../core/util.js";
import { confirmBox, sheet } from "./pickers.js";
import { openSymbol } from "./trading.js";
import { select } from "../draw/state.js";

const fmtDate = ts => (ts ? new Date(ts).toLocaleString("es-ES", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "—");

function describe(d) {
  const p = d.points?.[0]?.p;
  if (d.type === "long" || d.type === "short") return `entrada ${fmtPrice(d.points[0].p)} · stop ${fmtPrice(d.points[2].p)} · objetivo ${fmtPrice(d.points[1].p)}`;
  if (d.type === "text") return `«${d.text}»`;
  if (d.type === "vline") return new Date(d.points[0].t * 1000).toLocaleDateString("es-ES");
  return p != null ? fmtPrice(p) + (d.text ? ` · ${d.text}` : "") : "";
}

/** "SANDUSDT 0.592 0.243 0.108" (una línea por símbolo) → líneas horizontales lilas. */
export function parseLevels(text) {
  const out = [];
  for (const raw of text.split("\n")) {
    const line = raw.replace(/#.*/, "").trim();
    if (!line) continue;
    const [symTok, ...rest] = line.split(/[\s;|]+/).filter(Boolean);
    const sym = normalizeSym(symTok.replace(/:$/, ""));
    // "0,592" → 0.592 (coma decimal); "74,000" → 74000 (coma de miles)
    const num = x => parseFloat(/^0,\d+$/.test(x) ? x.replace(",", ".") : x.replace(/,/g, ""));
    const prices = rest.map(num).filter(v => isFinite(v) && v > 0);
    if (sym && prices.length) out.push({ sym, prices });
  }
  return out;
}

function importLevels() {
  return new Promise(resolve => {
    const dlg = sheet(`<h2>Importar niveles</h2>
      <p>Una línea por símbolo: el par y después sus precios. Se crean como líneas horizontales lilas finas. Los que ya tengas (±0,2 %) no se repiten.</p>
      <textarea class="inp" rows="8" spellcheck="false" placeholder="SANDUSDT 0.592 0.243 0.108 0.0345
COINBASE:BTCUSD 74000 64700
ETHUSDT 2450 1800"></textarea>
      <p class="small">Sin prefijo se usa Binance. También vale COINBASE:, GATE:… Decimales con punto (0,592 también vale).</p>
      <div class="row"><button class="ghost left" data-x>Cancelar</button><button class="primary" data-ok>Importar</button></div>`, "tall");
    let done = false;
    dlg.querySelector("[data-x]").onclick = () => dlg.close();
    dlg.querySelector("[data-ok]").onclick = async () => {
      const rows = parseLevels(dlg.querySelector("textarea").value);
      if (!rows.length) { toast("No encuentro niveles. Formato: SANDUSDT 0.592 0.243"); return; }
      let n = 0, skipped = 0;
      for (const { sym, prices } of rows) {
        await D.loadDoc(sym);
        const have = D.liveDrawings(sym).filter(d => d.type === "hline").map(d => d.points[0].p);
        for (const p of prices) {
          if (have.some(x => Math.abs(x - p) / p < 0.002)) { skipped++; continue; }
          await D.create(sym, "hline", [{ t: Math.floor(Date.now() / 1000), p }]);
          have.push(p); n++;
        }
      }
      done = true;
      toast(`${n} nivel(es) creados${skipped ? ` · ${skipped} ya existían` : ""}`);
      dlg.close();
    };
    dlg.addEventListener("close", () => resolve(done));
  });
}

export async function mountDibujos(el) {
  let tab = "live", q = "", cat = "";
  const chosen = new Set(); // "sym|id"

  const render = async () => {
    const docs = await D.allDocs();
    const rows = [];
    for (const doc of docs) for (const d of Object.values(doc.drawings)) {
      if (d.purged) continue;
      if (tab === "live" ? d.deleted : !d.deleted) continue;
      if (cat && catOf(d) !== cat) continue;
      const hay = `${doc.symbol} ${shortName(doc.symbol)} ${typeLabel(d.type)} ${d.text || ""}`.toLowerCase();
      if (q && !hay.includes(q.toLowerCase())) continue;
      rows.push({ sym: doc.symbol, d });
    }
    rows.sort((a, b) => a.sym.localeCompare(b.sym) || (tab === "trash" ? (b.d.deletedAt || 0) - (a.d.deletedAt || 0) : b.d.createdAt - a.d.createdAt));
    for (const k of [...chosen]) if (!rows.some(r => `${r.sym}|${r.d.id}` === k)) chosen.delete(k);

    const groups = new Map();
    for (const r of rows) { if (!groups.has(r.sym)) groups.set(r.sym, []); groups.get(r.sym).push(r.d); }
    const total = rows.length;

    el.innerHTML = "";
    const page = h(`<div class="page">
      <section class="panel">
        <div class="row" style="margin:0 0 6px;justify-content:space-between;align-items:center"><h2 style="margin:0">Gestionar dibujos</h2><button class="ghost" data-import>Importar niveles</button></div>
        <div class="seg" role="tablist">${[["live", "Dibujos"], ["trash", "Papelera"]].map(([k, l]) => `<button role="tab" data-tab="${k}" aria-selected="${tab === k}">${l}</button>`).join("")}</div>
        <div class="mgbar">
          <input class="inp" type="search" placeholder="Buscar símbolo, tipo o texto" value="${esc(q)}" aria-label="Buscar dibujos">
          <select class="inp" data-cat aria-label="Tipo"><option value="">Todos los tipos</option>${Object.entries(CATEGORIES).map(([k, v]) => `<option value="${k}" ${cat === k ? "selected" : ""}>${v}</option>`).join("")}</select>
        </div>
        <div class="mgactions">
          <label class="switch inline"><input type="checkbox" data-all ${total && chosen.size === total ? "checked" : ""}><span>Seleccionar todo (${total})</span></label>
          <span class="sp"></span>
          ${tab === "live" ? `
            <button class="ghost" data-bulk="show" ${chosen.size ? "" : "disabled"}>Mostrar</button>
            <button class="ghost" data-bulk="hide" ${chosen.size ? "" : "disabled"}>Ocultar</button>
            <button class="ghost danger" data-bulk="del" ${chosen.size ? "" : "disabled"}>A la papelera (${chosen.size})</button>` : `
            <button class="ghost" data-bulk="restore" ${chosen.size ? "" : "disabled"}>Recuperar (${chosen.size})</button>
            <button class="ghost danger" data-bulk="purge" ${chosen.size ? "" : "disabled"}>Borrar definitivamente</button>`}
        </div>
        ${tab === "trash" ? '<p class="muted small">Lo que está en la papelera no se ve en los gráficos. «Borrar definitivamente» no se puede deshacer.</p>' : ""}
      </section>
      ${total ? [...groups].map(([sym, list]) => `<section class="panel mggroup">
        <header><b>${esc(shortName(sym))}</b> <em class="ex">${esc(exName(sym))}</em> <span class="muted small">${list.length}</span>
          <span class="sp"></span>${tab === "live" ? `<button class="lnk" data-go="${esc(sym)}">Abrir gráfico</button>` : ""}</header>
        ${list.map(d => `<label class="mgrow ${d.hidden ? "is-hidden" : ""}">
          <input type="checkbox" data-k="${esc(sym)}|${d.id}" ${chosen.has(`${sym}|${d.id}`) ? "checked" : ""}>
          <span class="sw" style="background:${d.style?.color || "#888"}"></span>
          <span class="mgmain"><b>${esc(typeLabel(d.type))}</b>${d.hidden ? ' <em class="tag">oculto</em>' : ""}${d.locked ? ' <em class="tag">bloqueado</em>' : ""}${d.tfs ? ` <em class="tag">${d.tfs.length} TF</em>` : ""}
            <small>${esc(describe(d))}</small>
            <small class="muted">Creado ${fmtDate(d.createdAt)}${d.deleted ? ` · borrado ${fmtDate(d.deletedAt)}` : ""}</small></span>
          ${tab === "live" ? `<button class="lnk" data-see="${esc(sym)}|${d.id}">Ver</button>` : ""}
        </label>`).join("")}
      </section>`).join("") : `<p class="muted">${tab === "live" ? "No hay dibujos que coincidan." : "La papelera está vacía."}</p>`}
    </div>`);
    el.appendChild(page);

    page.querySelectorAll("[data-tab]").forEach(b => (b.onclick = () => { tab = b.dataset.tab; chosen.clear(); render(); }));
    const search = page.querySelector("input[type=search]");
    search.oninput = () => { q = search.value; clearTimeout(search.t); search.t = setTimeout(async () => { await render(); const s = el.querySelector("input[type=search]"); s.focus(); s.setSelectionRange(s.value.length, s.value.length); }, 250); };
    page.querySelector("[data-cat]").onchange = e => { cat = e.target.value; render(); };
    page.querySelector("[data-all]").onchange = e => { chosen.clear(); if (e.target.checked) rows.forEach(r => chosen.add(`${r.sym}|${r.d.id}`)); render(); };
    page.querySelectorAll("[data-k]").forEach(i => (i.onchange = () => { i.checked ? chosen.add(i.dataset.k) : chosen.delete(i.dataset.k); render(); }));
    page.querySelectorAll("[data-go]").forEach(b => (b.onclick = async e => { e.preventDefault(); await openSymbol(b.dataset.go); location.hash = "#/trading"; }));
    page.querySelectorAll("[data-see]").forEach(b => (b.onclick = async e => {
      e.preventDefault();
      const [sym, id] = b.dataset.see.split("|");
      const d = D.getDrawing(sym, id);
      if (d?.hidden) await D.update(sym, id, { hidden: false });
      await openSymbol(sym);
      select(sym, id);
      location.hash = "#/trading";
    }));
    page.querySelectorAll("[data-bulk]").forEach(b => (b.onclick = () => bulk(b.dataset.bulk)));
    page.querySelector("[data-import]").onclick = async () => { if (await importLevels()) render(); };
  };

  const bySym = () => {
    const m = new Map();
    for (const k of chosen) { const [s, id] = k.split("|"); if (!m.has(s)) m.set(s, []); m.get(s).push(id); }
    return m;
  };

  const bulk = async act => {
    const n = chosen.size;
    if (!n) return;
    if (act === "purge" && !(await confirmBox("Borrar definitivamente", `Se borrarán ${n} dibujo(s) para siempre. No se puede deshacer.`, "Borrar para siempre"))) return;
    if (act === "del" && !(await confirmBox("Papelera", `¿Mandar ${n} dibujo(s) a la papelera? Podrás recuperarlos.`, "A la papelera"))) return;
    for (const [sym, ids] of bySym()) {
      if (act === "del") await D.remove(sym, ids);
      if (act === "restore") await D.restore(sym, ids);
      if (act === "purge") await D.purge(sym, ids);
      if (act === "hide" || act === "show") for (const id of ids) await D.update(sym, id, { hidden: act === "hide" });
    }
    chosen.clear();
    toast({ del: "En la papelera", restore: "Recuperados", purge: "Borrados para siempre", hide: "Ocultos", show: "Visibles" }[act]);
    render();
  };

  await render();
  return () => {};
}
