// Noticias de mi cartera: importantes sin leer arriba, luego por moneda.
import { newsItems, newsState, newsUpdatedAt, isRead, markRead, loadNews, onNews, installNewsAction } from "../core/news.js";
import { listSymbols } from "../core/lists.js";
import { baseName } from "../core/symbols.js";
import * as store from "../core/store.js";
import { h, esc, toast } from "../core/util.js";

const TAG_LABEL = { hack: "Hack / exploit", listing: "Listing / delisting", unlock: "Desbloqueo de tokens", rebrand: "Rebrand", etf: "ETF", "regulación": "Regulación", red: "Actualización de red", alianza: "Alianza" };

function ago(iso) {
  const s = (Date.now() - Date.parse(iso)) / 1000;
  if (s < 3600) return `hace ${Math.max(1, Math.round(s / 60))} min`;
  if (s < 86400) return `hace ${Math.round(s / 3600)} h`;
  if (s < 86400 * 7) return `hace ${Math.round(s / 86400)} d`;
  return new Date(iso).toLocaleDateString("es-ES", { day: "2-digit", month: "short" });
}

export async function mountNoticias(el, coinArg) {
  let filter = await store.get("ui.news.filter", "all"); // all | important | unread
  let coin = coinArg || null; // #/noticias/SAND abre directamente las de SAND
  let alive = true;

  const item = it => `<li class="news ${isRead(it.id) ? "read" : ""} ${it.important ? "imp" : ""}">
    <a href="${esc(it.link)}" target="_blank" rel="noopener noreferrer" data-id="${esc(it.id)}">
      <span class="ntitle">${it.important ? "⚠️ " : ""}${esc(it.title)}</span>
      <span class="nmeta">${esc(it.source)} · ${ago(it.date)} · ${it.coins.map(c => `<b>${esc(c)}</b>`).join(" ")}${it.tags?.length ? " · " + it.tags.map(t => `<em class="tag ntag">${esc(TAG_LABEL[t] || t)}</em>`).join(" ") : ""}</span>
    </a>
    <button class="lnk" data-toggle="${esc(it.id)}" title="${isRead(it.id) ? "Marcar como no leída" : "Marcar como leída"}" aria-label="${isRead(it.id) ? "Marcar como no leída" : "Marcar como leída"}">${isRead(it.id) ? "○" : "●"}</button>
  </li>`;

  const render = () => {
    const all = newsItems();
    const cartera = listSymbols("cartera").map(baseName);
    const coins = [...new Set([...cartera, ...all.flatMap(i => i.coins)])];
    const pass = it => (filter === "important" ? it.important : filter === "unread" ? !isRead(it.id) : true) && (!coin || it.coins.includes(coin));
    const list = all.filter(pass);
    const impUnread = all.filter(i => i.important && !isRead(i.id) && (!coin || i.coins.includes(coin)));
    const st = newsState.status;
    const upd = newsUpdatedAt();

    el.innerHTML = "";
    const page = h(`<div class="page">
      <section class="panel">
        <div class="perfhead"><h2>Noticias de mi cartera</h2><span class="sp"></span>
          <button class="ghost" data-reload ${st === "no-github" ? "disabled" : ""}>${st === "loading" ? "Cargando…" : "Actualizar"}</button>
          <button class="ghost" data-allread ${list.some(i => !isRead(i.id)) ? "" : "disabled"}>Marcar todo leído</button></div>
        ${st === "no-github" ? `<p class="warnbox">Las noticias se guardan en tu repo privado. Conecta GitHub en <a href="#/ajustes">Ajustes</a> para verlas.</p>` : ""}
        ${st === "no-file" ? `<div class="warnbox"><p style="margin:0 0 8px">Todavía no hay noticias en tu repo. Pulsa el botón para instalar el «robot» de noticias (una GitHub Action gratis que las busca cada 3 horas). La primera tanda tarda hasta 3 horas en llegar, o lánzala ya desde GitHub: pestaña <b>Actions</b> → <b>Noticias de mi cartera</b> → <b>Run workflow</b>.</p><button class="primary" data-install>Activar noticias</button></div>` : ""}
        ${st === "error" ? `<p class="down">No se pudieron bajar las noticias: ${esc(newsState.message)}. Se muestran las últimas guardadas.</p>` : ""}
        ${upd ? `<p class="muted small">Actualizadas por la Action ${ago(upd)} · se buscan cada 3 h en CoinDesk, Cointelegraph, Decrypt, The Block y más.</p>` : ""}
        <div class="seg" style="margin-top:8px">${[["all", "Todas"], ["important", "Importantes"], ["unread", "Sin leer"]].map(([k, l]) => `<button data-f="${k}" aria-pressed="${filter === k}">${l}</button>`).join("")}</div>
        <div class="coinchips">${[null, ...coins].map(c => {
          const n = all.filter(i => (!c || i.coins.includes(c)) && !isRead(i.id)).length;
          const dot = all.some(i => i.important && !isRead(i.id) && (!c || i.coins.includes(c)));
          return `<button data-coin="${c ?? ""}" aria-pressed="${coin === c}">${c ? esc(c) : "Todas"}${n ? ` <small>${n}</small>` : ""}${dot ? '<span class="cdot"></span>' : ""}</button>`;
        }).join("")}</div>
      </section>
      ${impUnread.length && filter !== "important" ? `<section class="panel alertbox"><h2>⚠️ Importantes sin leer (${impUnread.length})</h2><ul class="newslist">${impUnread.map(item).join("")}</ul></section>` : ""}
      ${(coin ? [coin] : coins).map(c => {
        const its = list.filter(i => i.coins.includes(c) && !(i.important && !isRead(i.id) && filter !== "important"));
        if (!its.length) return "";
        return `<section class="panel"><h2>${esc(c)} <span class="muted small">${its.length}</span></h2><ul class="newslist">${its.slice(0, 30).map(item).join("")}</ul></section>`;
      }).join("") || (all.length ? '<p class="muted">Nada con este filtro.</p>' : "")}
    </div>`);
    el.appendChild(page);

    page.querySelector("[data-reload]").onclick = () => loadNews({ force: true });
    page.querySelector("[data-install]")?.addEventListener("click", async e => {
      const b = e.currentTarget; b.disabled = true; b.textContent = "Instalando…";
      try { await installNewsAction(); toast("Noticias activadas ✓ Llegarán en unas horas (o lánzalas ya desde Actions en GitHub)", 7000); b.textContent = "Activadas ✓"; }
      catch (err) { toast(err.message, 8000); b.disabled = false; b.textContent = "Activar noticias"; }
    });
    page.querySelector("[data-allread]").onclick = async () => { await markRead(list.map(i => i.id)); toast("Marcadas como leídas"); };
    page.querySelectorAll("[data-f]").forEach(b => (b.onclick = () => { filter = b.dataset.f; store.set("ui.news.filter", filter, { silent: true }); render(); }));
    page.querySelectorAll("[data-coin]").forEach(b => (b.onclick = () => { coin = b.dataset.coin || null; render(); }));
    page.querySelectorAll("a[data-id]").forEach(a => a.addEventListener("click", () => markRead(a.dataset.id)));
    page.querySelectorAll("[data-toggle]").forEach(b => (b.onclick = () => markRead(b.dataset.toggle, !isRead(b.dataset.toggle))));
  };

  const off = onNews(() => alive && render());
  render();
  loadNews();
  return () => { alive = false; off(); };
}
