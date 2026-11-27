// Selectores en hoja inferior (móvil) o diálogo (escritorio): símbolo, temporalidad y texto.
import { h, esc } from "../core/util.js";
import { TFS } from "../data/timeframes.js";
import { allLists, listSymbols } from "../core/lists.js";
import { normalizeSym, shortName, exName } from "../core/symbols.js";

export function sheet(inner, cls = "") {
  const dlg = h(`<dialog class="sheet ${cls}">${inner}</dialog>`);
  document.body.appendChild(dlg);
  dlg.addEventListener("close", () => setTimeout(() => dlg.remove(), 50));
  // Tocar FUERA de la ventana la cierra. Ojo: un clic en el margen interior, o seleccionar texto de una
  // casilla arrastrando el ratón, también llega como clic "en el diálogo"; por eso se mira que el toque
  // empiece y acabe fuera del recuadro de la ventana.
  const outside = e => { const r = dlg.getBoundingClientRect(); return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom; };
  let downOutside = false;
  dlg.addEventListener("pointerdown", e => { downOutside = e.target === dlg && outside(e); });
  dlg.addEventListener("click", e => { if (e.target === dlg && downOutside && outside(e)) dlg.close(); downOutside = false; });
  dlg.showModal();
  return dlg;
}

export function pickTf(current, { exclude = [] } = {}) {
  return new Promise(resolve => {
    const dlg = sheet(`<h2>Temporalidad</h2><div class="tfgrid">${TFS.map(t =>
      `<button data-tf="${t.id}" aria-pressed="${t.id === current}" ${exclude.includes(t.id) ? "disabled" : ""}>${t.label}</button>`).join("")}</div>`);
    let val = null;
    dlg.querySelectorAll("[data-tf]").forEach(b => (b.onclick = () => { val = b.dataset.tf; dlg.close(); }));
    dlg.addEventListener("close", () => resolve(val));
  });
}

export function pickSymbol(current) {
  return new Promise(resolve => {
    const lists = allLists();
    const dlg = sheet(`<h2>Símbolo</h2>
      <input type="search" class="inp" placeholder="Buscar o escribir: ETHUSDT, COINBASE:ETHUSD, GATE:BRETTUSDT" autocomplete="off" spellcheck="false" aria-label="Buscar símbolo">
      <div class="symlist"></div>
      <p class="muted small">Sin prefijo se usa Binance. Prefijos: COINBASE:, GATE:, GECKO:nombre@red:pool</p>`, "tall");
    const input = dlg.querySelector("input"), box = dlg.querySelector(".symlist");
    let val = null;
    const render = () => {
      const q = input.value.trim().toUpperCase();
      let html = "";
      if (q) {
        const typed = normalizeSym(input.value);
        html += `<button class="symrow typed" data-s="${esc(typed)}"><b>Abrir ${esc(typed)}</b></button>`;
      }
      for (const l of lists) {
        const syms = listSymbols(l.id).filter(s => !q || s.toUpperCase().includes(q) || shortName(s).toUpperCase().includes(q));
        if (!syms.length) continue;
        html += `<div class="symgroup">${esc(l.name)}</div>` + syms.map(s =>
          `<button class="symrow" data-s="${esc(s)}" aria-pressed="${s === current}"><b>${esc(shortName(s))}</b><span>${esc(exName(s))}</span></button>`).join("");
      }
      box.innerHTML = html || '<p class="muted">Nada coincide.</p>';
      box.querySelectorAll("[data-s]").forEach(b => (b.onclick = () => { val = b.dataset.s; dlg.close(); }));
    };
    input.oninput = render;
    input.onkeydown = e => { if (e.key === "Enter" && input.value.trim()) { val = normalizeSym(input.value); dlg.close(); } };
    render();
    if (!matchMedia("(pointer:coarse)").matches) input.focus();
    dlg.addEventListener("close", () => resolve(val));
  });
}

export function askText(title, value = "", { placeholder = "", ok = "Guardar", allowEmpty = false } = {}) {
  return new Promise(resolve => {
    const dlg = sheet(`<h2>${esc(title)}</h2><form method="dialog"><input class="inp" value="${esc(value)}" placeholder="${esc(placeholder)}" maxlength="120" ${allowEmpty ? "" : "required"}>
      <div class="row"><button type="button" class="ghost" data-x>Cancelar</button><button class="primary">${esc(ok)}</button></div></form>`);
    const input = dlg.querySelector("input");
    let val = null;
    dlg.querySelector("[data-x]").onclick = () => dlg.close();
    dlg.querySelector("form").onsubmit = () => { val = allowEmpty ? input.value.trim() : input.value.trim() || null; };
    input.focus(); input.select();
    dlg.addEventListener("close", () => resolve(val));
  });
}

export function confirmBox(title, text, ok = "Aceptar") {
  return new Promise(resolve => {
    const dlg = sheet(`<h2>${esc(title)}</h2><p>${esc(text)}</p><div class="row"><button class="ghost" data-x>Cancelar</button><button class="primary" data-ok>${esc(ok)}</button></div>`);
    let val = false;
    dlg.querySelector("[data-x]").onclick = () => dlg.close();
    dlg.querySelector("[data-ok]").onclick = () => { val = true; dlg.close(); };
    dlg.addEventListener("close", () => resolve(val));
  });
}

/** Menú simple: items = [{label, value, danger}] */
export function menu(title, items) {
  return new Promise(resolve => {
    const dlg = sheet(`<h2>${esc(title)}</h2><div class="menu">${items.map((it, i) =>
      it.sep ? `<div class="symgroup">${esc(it.sep)}</div>` : `<button data-i="${i}" class="${it.danger ? "danger" : ""}" ${it.active ? 'aria-pressed="true"' : ""}>${esc(it.label)}</button>`).join("")}</div>`);
    let val = null;
    dlg.querySelectorAll("[data-i]").forEach(b => (b.onclick = () => { val = items[+b.dataset.i].value; dlg.close(); }));
    dlg.addEventListener("close", () => resolve(val));
  });
}
