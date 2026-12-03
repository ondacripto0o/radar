// Vista Trading: lista en cuadrícula, un gráfico, varios gráficos y multi-temporalidad.
import { ChartView } from "../chart/chartView.js";
import * as store from "../core/store.js";
import { settings, saveSettings } from "../core/settings.js";
import { listSymbols, allLists } from "../core/lists.js";
import { shortName, exName } from "../core/symbols.js";
import { TFS, tfLabel } from "../data/timeframes.js";
import { h, esc, fmtPrice, fmtPct, toast, uid, isNarrow } from "../core/util.js";
import { pickSymbol, pickTf, askText, menu, confirmBox } from "./pickers.js";
import { drawBar, selectionBar, bindDrawKeys } from "../draw/editor.js";

const UI_KEY = "ui.trading";
const LAYOUTS_KEY = "layouts";
const GRID_SIZES = [1, 2, 3, 4, 6, 8, 9];

let ui, layouts, root, views = [], bars = [], observer = null, keyHandler = null;

function defaults() {
  const syms = listSymbols("trading");
  const s0 = syms[0] || "COINBASE:BTCUSD";
  return {
    mode: "list",
    single: { sym: s0, tf: "4h" },
    grid: { n: 4, cells: [0, 1, 2, 3].map(i => ({ sym: syms[i] || s0, tf: "4h" })) },
    mtf: { sym: s0, tfs: ["4h", "1D", "1W"] },
    list: { listId: "trading", tf: "4h", cols: 2 },
  };
}

const saveUi = () => store.set(UI_KEY, ui);
const saveLayouts = () => store.set(LAYOUTS_KEY, layouts);

export async function mountTrading(el) {
  root = el;
  ui = { ...defaults(), ...(await store.get(UI_KEY, {})) };
  layouts = await store.get(LAYOUTS_KEY, { schema: 1, items: {} });
  keyHandler = onKey;
  document.addEventListener("keydown", keyHandler);
  bindDrawKeys();
  render();
  return () => { disposeViews(); document.removeEventListener("keydown", keyHandler); document.getElementById("hdrslot").innerHTML = ""; };
}

/** Layouts que llegan de la sincronización. */
export async function replaceLayouts(v) {
  layouts = v;
  await store.set(LAYOUTS_KEY, v, { silent: true });
}

/** Abre un símbolo en modo un gráfico (lo usarán Cartera y Watchlist). */
export async function openSymbol(sym, mode = "single") {
  ui ??= { ...defaults(), ...(await store.get(UI_KEY, {})) };
  if (mode === "mtf") ui.mtf.sym = sym; else ui.single.sym = sym;
  ui.mode = mode;
  await saveUi();
}

function disposeViews() {
  observer?.disconnect(); observer = null;
  for (const v of views) v.destroy();
  views = [];
  for (const b of bars) b._dispose?.();
  bars = [];
}

// ---------- tarjeta de gráfico ----------
function chartCard({ sym, tf, scrollPage = false, lazy = false, header = "full", onSym, onTf, extra = "" }) {
  const el = h(`<article class="card">
    <header class="ch">
      ${header === "single" ? `<button class="step" data-prev aria-label="Par anterior">‹</button>` : ""}
      <button class="symbtn" data-sym title="Cambiar símbolo"><span class="tk">${esc(shortName(sym))}</span><em class="ex">${esc(exName(sym))}</em></button>
      ${header === "single" ? `<button class="step" data-next aria-label="Par siguiente">›</button>` : ""}
      ${header === "single" ? "" : `<button class="tfbtn" data-tf title="Cambiar temporalidad">${tfLabel(tf)}</button>`}
      <span class="px"></span>
      <span class="sp"></span>
      ${extra}
    </header>
    ${header === "single" ? `<div class="tfstrip">${TFS.map(t => `<button data-tfq="${t.id}" aria-pressed="${t.id === tf}">${t.label}</button>`).join("")}</div>` : ""}
    <div class="card-chart"></div>
  </article>`);
  const px = el.querySelector(".px");
  const card = { el, view: null };
  const create = () => {
    if (card.view) return card.view;
    const v = new ChartView(el.querySelector(".card-chart"), { sym, tf, scrollPage });
    v.on("info", i => {
      if (!i) { px.innerHTML = ""; return; }
      px.innerHTML = `${fmtPrice(i.price, i.prec)} <span class="${i.change >= 0 ? "up" : "down"}">${fmtPct(i.change)}</span>`;
    });
    views.push(v);
    card.view = v;
    v.load();
    return v;
  };
  card.create = create;
  if (!lazy) create();
  el.querySelector("[data-sym]").onclick = () => onSym?.(card);
  el.querySelector("[data-tf]")?.addEventListener("click", () => onTf?.(card));
  el.querySelectorAll("[data-tfq]").forEach(b => (b.onclick = () => onTf?.(card, b.dataset.tfq)));
  if (header === "single") {
    const strip = el.querySelector(".tfstrip");
    requestAnimationFrame(() => strip.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: "nearest", inline: "center" }));
  }
  return card;
}

function syncCrosshairs(list) {
  for (const a of list) {
    a.on("crosshair", pos => {
      for (const b of list) if (b !== a && b.sym === a.sym) pos ? b.showCrosshair(pos) : b.clearCrosshair();
    });
  }
}

// ---------- barra superior ----------
function toolbar() {
  const modes = [["list", "Lista", "▦"], ["single", "1 gráfico", "▢"], ["grid", "Varios", "⊞"], ["mtf", "Multi-TF", "≡"]];
  const bar = h(`<div class="tbar">
    <div class="seg" role="tablist" aria-label="Modo">${modes.map(([id, label, icon]) =>
      `<button role="tab" data-mode="${id}" aria-selected="${ui.mode === id}" title="${label}"><span class="ico">${icon}</span><span class="lbl">${label}</span></button>`).join("")}</div>
    <div class="modectl"></div>
    <span class="sp"></span>
    <div class="mas"></div>
    <div class="tfslot"></div>
    <button class="ghost" data-layouts>Layouts</button>
  </div>`);
  bar.querySelectorAll("[data-mode]").forEach(b => (b.onclick = () => { ui.mode = b.dataset.mode; saveUi(); render(); }));
  bar.querySelector("[data-layouts]").onclick = layoutsMenu;
  renderMas(bar.querySelector(".mas"));
  const ctl = bar.querySelector(".modectl");

  if (ui.mode === "list") {
    const lists = allLists();
    const cur = lists.find(l => l.id === ui.list.listId) || lists[0];
    if (cur && cur.id !== ui.list.listId) ui.list.listId = cur.id; // el grupo se borró
    ctl.innerHTML = `<button class="ghost" data-list>${esc(cur?.name || "Trading")} ▾</button>
      <div class="seg cols">${[1, 2, 3, 4].map(c => `<button data-c="${c}" aria-pressed="${ui.list.cols === c}">${c}</button>`).join("")}</div>`;
    ctl.querySelector("[data-list]").onclick = async () => {
      const id = await menu("Ver en cuadrícula", [
        ...lists.map(l => ({ label: `${l.name} (${listSymbols(l.id).length})`, value: l.id, active: l.id === cur?.id })),
        { sep: "Opciones" }, { label: "Crear o editar listas y grupos…", value: "__manage" },
      ]);
      if (id === "__manage") { location.hash = "#/listas"; return; }
      if (id) { ui.list.listId = id; saveUi(); render(); }
    };
    // todas las temporalidades a la vista, como las pestañas del radar
    const strip = h(`<div class="tfstrip bar" aria-label="Temporalidad de toda la lista">${TFS.map(t =>
      `<button data-ltf="${t.id}" aria-pressed="${t.id === ui.list.tf}">${t.label}</button>`).join("")}</div>`);
    strip.querySelectorAll("[data-ltf]").forEach(b => (b.onclick = () => { ui.list.tf = b.dataset.ltf; saveUi(); render(); }));
    bar.appendChild(strip);
    requestAnimationFrame(() => strip.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: "nearest", inline: "center" }));
    ctl.querySelectorAll("[data-c]").forEach(b => (b.onclick = () => { ui.list.cols = +b.dataset.c; saveUi(); render(); }));
  }
  if (ui.mode === "grid") {
    ctl.innerHTML = `<div class="seg">${GRID_SIZES.map(n => `<button data-n="${n}" aria-pressed="${ui.grid.n === n}">${n}</button>`).join("")}</div>
      <button class="ghost" data-alltf title="Poner todos los gráficos en la misma temporalidad">Todos a… ▾</button>`;
    ctl.querySelectorAll("[data-n]").forEach(b => (b.onclick = () => { setGridN(+b.dataset.n); render(); }));
    ctl.querySelector("[data-alltf]").onclick = async () => {
      const cur = ui.grid.cells.slice(0, ui.grid.n).map(c => c.tf);
      const tf = await pickTf(cur.every(t => t === cur[0]) ? cur[0] : null);
      if (!tf) return;
      ui.grid.cells.forEach(c => (c.tf = tf));
      saveUi(); render();
      toast(`Todos los gráficos en ${tfLabel(tf)}`);
    };
  }
  if (ui.mode === "mtf") {
    ctl.innerHTML = `<button class="step" data-prev aria-label="Par anterior">‹</button>
      <button class="symbtn" data-sym><span class="tk">${esc(shortName(ui.mtf.sym))}</span><em class="ex">${esc(exName(ui.mtf.sym))}</em></button>
      <button class="step" data-next aria-label="Par siguiente">›</button>
      <div class="tfchips">${ui.mtf.tfs.map((tf, i) => `<span class="chip">${tfLabel(tf)}<button data-rm="${i}" aria-label="Quitar ${tfLabel(tf)}">×</button></span>`).join("")}
      <button class="chip add" data-add title="Añadir temporalidad">+ TF</button>
      <button class="ghost" data-presets>Combinaciones ▾</button></div>`;
    ctl.querySelector("[data-presets]").onclick = presetsMenu;
    ctl.querySelector("[data-sym]").onclick = async () => { const s = await pickSymbol(ui.mtf.sym); if (s) { ui.mtf.sym = s; saveUi(); render(); } };
    ctl.querySelector("[data-prev]").onclick = () => step(-1);
    ctl.querySelector("[data-next]").onclick = () => step(1);
    ctl.querySelectorAll("[data-rm]").forEach(b => (b.onclick = () => {
      if (ui.mtf.tfs.length <= 1) { toast("Deja al menos una temporalidad"); return; }
      ui.mtf.tfs.splice(+b.dataset.rm, 1); saveUi(); render();
    }));
    ctl.querySelector("[data-add]").onclick = async () => {
      const tf = await pickTf(null, { exclude: ui.mtf.tfs });
      if (tf) { ui.mtf.tfs.push(tf); ui.mtf.tfs.sort((a, b) => TFS.findIndex(t => t.id === a) - TFS.findIndex(t => t.id === b)); saveUi(); render(); }
    };
  }
  return bar;
}

const BUILTIN_PRESETS = [["4h", "1D", "1W"], ["15m", "4h", "1D", "1W"], ["1h", "4h", "1D"], ["15m", "1h", "4h"], ["1D", "1W", "1M"], ["1W", "1M", "3M", "12M"]];
const presetName = tfs => tfs.map(tfLabel).join(" · ");

async function presetsMenu() {
  const mine = ui.mtfPresets || [];
  const items = [
    ...BUILTIN_PRESETS.map(p => ({ label: presetName(p), value: { tfs: p }, active: presetName(p) === presetName(ui.mtf.tfs) })),
    ...(mine.length ? [{ sep: "Mis combinaciones" }] : []),
    ...mine.map((p, i) => ({ label: presetName(p), value: { tfs: p, mine: i }, active: presetName(p) === presetName(ui.mtf.tfs) })),
    { sep: "Opciones" },
    { label: `＋ Guardar la actual (${presetName(ui.mtf.tfs)})`, value: { save: true } },
    ...(mine.length ? [{ label: "Borrar una de mis combinaciones…", value: { del: true } }] : []),
  ];
  const r = await menu("Combinaciones de temporalidades", items);
  if (!r) return;
  if (r.tfs) { ui.mtf.tfs = [...r.tfs]; saveUi(); render(); }
  if (r.save) {
    if (mine.some(p => presetName(p) === presetName(ui.mtf.tfs)) || BUILTIN_PRESETS.some(p => presetName(p) === presetName(ui.mtf.tfs))) { toast("Esa combinación ya existe"); return; }
    ui.mtfPresets = [...mine, [...ui.mtf.tfs]]; saveUi(); toast("Combinación guardada");
  }
  if (r.del) {
    const i = await menu("¿Cuál borro?", mine.map((p, i) => ({ label: presetName(p), value: String(i), danger: true })));
    if (i != null) { ui.mtfPresets = mine.filter((_, j) => j !== +i); saveUi(); toast("Borrada"); }
  }
}

function renderMas(box) {
  box.innerHTML = "";
  for (const m of settings().mas) {
    const b = h(`<button aria-pressed="${m.visible}" title="${m.visible ? "Ocultar" : "Mostrar"} ${m.type} ${m.period}"><span class="sw" style="background:${m.color}"></span>${m.type === "EMA" ? "EMA" : "MA"} ${m.period}</button>`);
    b.onclick = async () => {
      const mas = settings().mas.map(x => (x.id === m.id ? { ...x, visible: !x.visible } : x));
      await saveSettings({ mas });
      renderMas(box);
    };
    box.appendChild(b);
  }
  // indicador «Libro»: órdenes esperando en Binance, Coinbase, OKX y Bybit
  const on = !!settings().book?.visible;
  const lb = h(`<button aria-pressed="${on}" title="${on ? "Ocultar" : "Mostrar"} el libro de órdenes (dinero esperando, sumando varios exchanges)"><span class="sw" style="background:linear-gradient(90deg,#26A69A 50%,#FF7043 50%)"></span>Libro</button>`);
  lb.onclick = async () => { await saveSettings({ book: { ...(settings().book || {}), visible: !on } }); renderMas(box); };
  box.appendChild(lb);
}

function setGridN(n) {
  // las celdas de más se conservan por si vuelves a subir el número
  const cells = ui.grid.cells;
  const syms = listSymbols("trading");
  while (cells.length < n) cells.push({ sym: syms[cells.length % Math.max(1, syms.length)] || "COINBASE:BTCUSD", tf: cells[0]?.tf || "4h" });
  ui.grid.n = n;
  saveUi();
}

const currentList = () => listSymbols(ui.list.listId);

function step(d) {
  const syms = listSymbols("trading");
  const key = ui.mode === "mtf" ? "mtf" : "single";
  const i = syms.indexOf(ui[key].sym);
  ui[key].sym = syms[(i + d + syms.length) % syms.length];
  saveUi(); render();
}

function onKey(e) {
  if (/INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || document.querySelector("dialog[open]") || e.altKey || e.ctrlKey || e.metaKey) return;
  if ((ui.mode === "single" || ui.mode === "mtf") && e.key === "ArrowLeft") step(-1);
  if ((ui.mode === "single" || ui.mode === "mtf") && e.key === "ArrowRight") step(1);
}

// ---------- modos ----------
function render() {
  disposeViews();
  root.innerHTML = "";
  // en el ordenador la barra de modos va en la cabecera de arriba (una fila menos); en el móvil, aquí
  const tb = toolbar();
  const slot = document.getElementById("hdrslot");
  slot.innerHTML = "";
  if (!isNarrow()) slot.appendChild(tb); else root.appendChild(tb);
  const work = h(`<div class="work"><div class="stagewrap"></div></div>`);
  const dbar = drawBar(), sbar = selectionBar();
  work.prepend(dbar);
  work.appendChild(sbar);
  bars.push(dbar, sbar);
  const stage = h(`<div class="stage mode-${ui.mode}"></div>`);
  work.querySelector(".stagewrap").appendChild(stage);
  root.appendChild(work);
  root.classList.toggle("fill", ui.mode !== "list");
  ({ list: renderList, single: renderSingle, grid: renderGrid, mtf: renderMtf })[ui.mode](stage);
}

function renderList(stage) {
  const syms = currentList();
  stage.style.setProperty("--cols", isNarrow() ? 1 : ui.list.cols);
  stage.style.setProperty("--card-h", ui.list.cols >= 3 ? "320px" : ui.list.cols === 1 ? "520px" : "400px");
  observer = new IntersectionObserver(es => {
    for (const e of es) if (e.isIntersecting) { observer.unobserve(e.target); e.target._card.create(); }
  }, { rootMargin: "400px 0px" });
  for (const sym of syms) {
    const card = chartCard({
      sym, tf: ui.list.tf, lazy: true, scrollPage: true,
      extra: `<button class="lnk" data-open title="Abrir a pantalla completa">⤢</button><button class="lnk" data-mtf title="Ver en varias temporalidades">Multi-TF</button>`,
      onSym: () => { ui.single = { sym, tf: ui.list.tf }; ui.mode = "single"; saveUi(); render(); },
      onTf: async () => { const tf = await pickTf(ui.list.tf); if (tf) { ui.list.tf = tf; saveUi(); render(); } },
    });
    card.el._card = card;
    card.el.querySelector("[data-open]").onclick = () => { ui.single = { sym, tf: ui.list.tf }; ui.mode = "single"; saveUi(); render(); };
    card.el.querySelector("[data-mtf]").onclick = () => { ui.mtf.sym = sym; ui.mode = "mtf"; saveUi(); render(); };
    stage.appendChild(card.el);
    observer.observe(card.el);
  }
  if (!syms.length) stage.innerHTML = '<p class="muted">Esta lista está vacía. Elige otra en el botón de la lista (arriba a la izquierda).</p>';
}

function renderSingle(stage) {
  const { sym, tf } = ui.single;
  const card = chartCard({
    sym, tf, header: "single",
    onSym: async () => { const s = await pickSymbol(ui.single.sym); if (s) { ui.single.sym = s; saveUi(); render(); } },
    onTf: async (c, tfq) => {
      const t = tfq || (await pickTf(ui.single.tf)); if (!t || t === ui.single.tf) return;
      ui.single.tf = t; saveUi();
      root.querySelectorAll("[data-tfq]").forEach(b => b.setAttribute("aria-pressed", b.dataset.tfq === t));
      c.view.setSymbol(ui.single.sym, t);
    },
  });
  card.el.querySelector("[data-prev]").onclick = () => step(-1);
  card.el.querySelector("[data-next]").onclick = () => step(1);
  // para ganar filas: temporalidades y medias van en la misma cabecera, a la derecha del par
  const strip = card.el.querySelector(".tfstrip");
  const ch = card.el.querySelector(".ch");
  ch.querySelector(".sp").replaceWith(strip);
  ch.appendChild(document.querySelector(".tbar .mas"));
  stage.appendChild(card.el);
  requestAnimationFrame(() => strip.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: "nearest", inline: "center" }));
}

function renderGrid(stage) {
  const n = ui.grid.n;
  stage.dataset.n = n;
  const list = [];
  ui.grid.cells.slice(0, n).forEach((cell, i) => {
    const card = chartCard({
      sym: cell.sym, tf: cell.tf,
      extra: `<button class="lnk" data-open title="Abrir a pantalla completa">⤢</button>`,
      onSym: async c => { const s = await pickSymbol(cell.sym); if (s) { cell.sym = s; saveUi(); updateCard(c, cell); } },
      onTf: async c => { const t = await pickTf(cell.tf); if (t) { cell.tf = t; saveUi(); updateCard(c, cell); } },
    });
    card.el.querySelector("[data-open]").onclick = () => { ui.single = { ...cell }; ui.mode = "single"; saveUi(); render(); };
    stage.appendChild(card.el);
    list.push(card.view);
  });
  syncCrosshairs(list);
}

function updateCard(card, cell) {
  card.el.querySelector("[data-sym] .tk").textContent = shortName(cell.sym);
  card.el.querySelector("[data-sym] .ex").textContent = exName(cell.sym);
  card.el.querySelector("[data-tf]").textContent = tfLabel(cell.tf);
  card.view.setSymbol(cell.sym, cell.tf);
}

function renderMtf(stage) {
  const { sym, tfs } = ui.mtf;
  stage.dataset.n = tfs.length;
  const list = [];
  tfs.forEach((tf, i) => {
    const card = chartCard({
      sym, tf,
      onSym: async () => { const s = await pickSymbol(sym); if (s) { ui.mtf.sym = s; saveUi(); render(); } },
      onTf: async () => { const t = await pickTf(tf, { exclude: tfs.filter(x => x !== tf) }); if (t) { ui.mtf.tfs[i] = t; saveUi(); render(); } },
    });
    stage.appendChild(card.el);
    list.push(card.view);
  });
  syncCrosshairs(list);
}

// ---------- layouts guardados ----------
function snapshotUi() {
  const s = structuredClone(ui);
  return { mode: s.mode, single: s.single, grid: { n: s.grid.n, cells: s.grid.cells.slice(0, s.grid.n) }, mtf: s.mtf, list: s.list };
}

const modeName = m => ({ list: "Lista", single: "1 gráfico", grid: "Varios", mtf: "Multi-TF" }[m]);

async function layoutsMenu() {
  const saved = Object.values(layouts.items).filter(l => !l.deleted).sort((a, b) => a.name.localeCompare(b.name, "es"));
  const items = saved.map(l => ({ label: `${l.name} · ${modeName(l.state.mode)}`, value: { apply: l.id } }));
  items.push({ sep: "Opciones" }, { label: "＋ Guardar el layout actual…", value: { save: true } });
  if (saved.length) items.push({ label: "Renombrar, sobrescribir o borrar…", value: { manage: true } });
  const r = await menu("Layouts", items);
  if (!r) return;
  if (r.apply) {
    const l = layouts.items[r.apply];
    ui = { ...ui, ...structuredClone(l.state) };
    if (ui.grid.cells.length < ui.grid.n) setGridN(ui.grid.n);
    saveUi(); render(); toast(`Layout «${l.name}»`);
  }
  if (r.save) {
    const name = await askText("Nombre del layout", "", { placeholder: "Ej.: BTC trío, Altcoins 4H" });
    if (!name) return;
    const id = uid("ly");
    layouts.items[id] = { id, name, state: snapshotUi(), updatedAt: Date.now(), deleted: false };
    await saveLayouts(); toast("Layout guardado");
  }
  if (r.manage) {
    const id = await menu("¿Qué layout?", saved.map(l => ({ label: l.name, value: l.id })));
    if (!id) return;
    const l = layouts.items[id];
    const act = await menu(l.name, [
      { label: "Renombrar", value: "rename" },
      { label: "Sobrescribir con el actual", value: "over" },
      { label: "Borrar", value: "del", danger: true },
    ]);
    if (act === "rename") { const n = await askText("Nuevo nombre", l.name); if (n) l.name = n; }
    if (act === "over") l.state = snapshotUi();
    if (act === "del") { if (!(await confirmBox("Borrar layout", `¿Borrar «${l.name}»?`, "Borrar"))) return; l.deleted = true; }
    if (act) { l.updatedAt = Date.now(); await saveLayouts(); toast("Hecho"); }
  }
}
