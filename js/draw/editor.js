// Barra de herramientas de dibujo, barra del dibujo seleccionado, menús y atajos de teclado.
import * as D from "./drawings.js";
import { TOOLS, TOOL_ORDER, CATEGORIES, DASHES, DASH_LABELS, catOf, typeLabel } from "./model.js";
import { drawState, onDrawState, setTool, select, emitDrawState } from "./state.js";
import { setLayerHooks } from "./layer.js";
import { positionStats, btcUsd, fmtUsd, fmtBtc, fmtQty } from "./position.js";
import { settings, saveSettings, DRAW_PALETTE } from "../core/settings.js";
import { TFS } from "../data/timeframes.js";
import { h, esc, toast, fmtPrice, fmtPct } from "../core/util.js";
import { askText, menu, confirmBox, sheet } from "../views/pickers.js";
import { openCheckin } from "../views/checkin.js";
import { readQuantfury } from "./qfocr.js";

const svg = (path, extra = "") => `<svg viewBox="0 0 24 24" aria-hidden="true" ${extra}><path d="${path}"/></svg>`;
const ICONS = {
  cursor: "M5 3l6 16 2.5-6.5L20 10z",
  magnet: "M6 3v8a6 6 0 0012 0V3h-4v8a2 2 0 01-4 0V3zM6 7h4M14 7h4",
  keep: "M7 11V8a5 5 0 0110 0v3M5 11h14v10H5z",
  undo: "M9 14L4 9l5-5M4 9h10a6 6 0 010 12h-3",
  redo: "M15 14l5-5-5-5M20 9H10a6 6 0 000 12h3",
  eye: "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 100 6 3 3 0 000-6z",
  list: "M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01",
  trash: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13",
  copy: "M8 8h12v12H8zM4 16V4h12",
  lock: "M7 11V8a5 5 0 0110 0v3M5 11h14v10H5z",
  unlock: "M7 11V8a5 5 0 019.5-2M5 11h14v10H5z",
  hide: "M3 3l18 18M10.6 10.6a2 2 0 002.8 2.8M9.9 5.1A10 10 0 0112 5c6 0 10 7 10 7a17 17 0 01-3.2 3.9M6.6 6.6A17 17 0 002 12s4 7 10 7a9.7 9.7 0 005.4-1.6",
  more: "M5 12h.01M12 12h.01M19 12h.01",
  check: "M4 12l5 5L20 6",
};

// ---------- barra de herramientas ----------
export function drawBar() {
  const bar = h(`<div class="drawbar" role="toolbar" aria-label="Herramientas de dibujo">
    <button data-tool="" title="Navegar (mover y hacer zoom)" aria-label="Navegar">${svg(ICONS.cursor)}</button>
    <span class="dsep"></span>
    ${TOOL_ORDER.map(t => `<button data-tool="${t}" title="${TOOLS[t].label}" aria-label="${TOOLS[t].label}">${svg(TOOLS[t].icon)}</button>`).join("")}
    <span class="dsep"></span>
    <button data-magnet title="Imán a OHLC" aria-label="Imán a OHLC">${svg(ICONS.magnet)}</button>
    <button data-keep title="Seguir dibujando con la misma herramienta" aria-label="Seguir dibujando">${svg(ICONS.keep)}</button>
    <button data-undo title="Deshacer (Ctrl+Z)" aria-label="Deshacer">${svg(ICONS.undo)}</button>
    <button data-redo title="Rehacer (Ctrl+Y)" aria-label="Rehacer">${svg(ICONS.redo)}</button>
    <button data-eye title="Ocultar por tipo" aria-label="Ocultar dibujos por tipo">${svg(ICONS.eye)}</button>
    <a href="#/dibujos" class="btnlike" title="Gestionar dibujos y papelera" aria-label="Gestionar dibujos">${svg(ICONS.list)}</a>
  </div>`);
  const sync = () => {
    bar.querySelectorAll("[data-tool]").forEach(b => b.setAttribute("aria-pressed", (drawState.tool || "") === b.dataset.tool));
    bar.querySelector("[data-magnet]").setAttribute("aria-pressed", !!settings().draw.magnet);
    bar.querySelector("[data-keep]").setAttribute("aria-pressed", !!drawState.keep);
    bar.querySelector("[data-undo]").disabled = !D.canUndo();
    bar.querySelector("[data-redo]").disabled = !D.canRedo();
    const cfg = settings().draw;
    bar.querySelector("[data-eye]").classList.toggle("warn", cfg.hideAll || Object.values(cfg.hidden).some(Boolean));
  };
  bar.querySelectorAll("[data-tool]").forEach(b => (b.onclick = () => {
    const t = b.dataset.tool || null;
    if (!t) { drawState.tool = null; emitDrawState(); return; }
    setTool(t);
    if (drawState.tool) toast(TOOLS[t].points === 2 ? `${TOOLS[t].label}: toca dos puntos` : `${TOOLS[t].label}: toca el gráfico`);
  }));
  bar.querySelector("[data-magnet]").onclick = async () => { await saveSettings({ draw: { ...settings().draw, magnet: !settings().draw.magnet } }); toast(settings().draw.magnet ? "Imán activado" : "Imán desactivado"); sync(); };
  bar.querySelector("[data-keep]").onclick = () => { drawState.keep = !drawState.keep; toast(drawState.keep ? "Seguirás con la misma herramienta" : "Vuelve a navegar tras cada dibujo"); sync(); };
  bar.querySelector("[data-undo]").onclick = () => D.undo();
  bar.querySelector("[data-redo]").onclick = () => D.redo();
  bar.querySelector("[data-eye]").onclick = () => visibilitySheet().then(sync);
  const offs = [onDrawState(sync), D.onHistory(sync)];
  sync();
  bar._dispose = () => offs.forEach(f => f());
  return bar;
}

// ---------- ocultar por tipo ----------
export function visibilitySheet() {
  return new Promise(resolve => {
    const cfg = settings().draw;
    const anyMa = settings().mas.some(m => m.visible);
    const dlg = sheet(`<h2>Mostrar y ocultar</h2>
      <label class="switch"><input type="checkbox" data-all ${cfg.hideAll ? "" : "checked"}><span>Todos los dibujos</span></label>
      <div class="symgroup">Por tipo</div>
      ${Object.entries(CATEGORIES).map(([k, v]) => `<label class="switch"><input type="checkbox" data-cat="${k}" ${cfg.hidden[k] ? "" : "checked"}><span>${v}</span></label>`).join("")}
      <div class="symgroup">Indicadores</div>
      <label class="switch"><input type="checkbox" data-mas ${anyMa ? "checked" : ""}><span>Medias móviles</span></label>
      <div class="row"><button class="primary" data-x>Listo</button></div>`);
    const save = async () => {
      const hidden = {};
      dlg.querySelectorAll("[data-cat]").forEach(i => (hidden[i.dataset.cat] = !i.checked));
      await saveSettings({ draw: { ...settings().draw, hidden, hideAll: !dlg.querySelector("[data-all]").checked } });
    };
    dlg.querySelectorAll("[data-cat],[data-all]").forEach(i => (i.onchange = save));
    dlg.querySelector("[data-mas]").onchange = async e => {
      const on = e.target.checked;
      // al volver a mostrar, se recuperan las que estaban visibles antes
      const prev = settings().draw.masVisible || settings().mas.filter(m => m.visible).map(m => m.id);
      const mas = settings().mas.map(m => ({ ...m, visible: on ? prev.includes(m.id) || (!prev.length && m.builtin && m.period !== 8) : false }));
      await saveSettings({ mas, draw: { ...settings().draw, masVisible: on ? null : prev } });
    };
    dlg.querySelector("[data-x]").onclick = () => dlg.close();
    dlg.addEventListener("close", () => resolve());
  });
}

// ---------- barra del dibujo seleccionado ----------
export function selectionBar() {
  const bar = h(`<div class="selbar" hidden></div>`);
  const render = () => {
    const s = drawState.selected;
    const d = s && D.getDrawing(s.sym, s.id);
    // solo si ese símbolo está en pantalla
    const onScreen = s && [...document.querySelectorAll(".cv")].some(el => el._view?.sym === s.sym);
    if (!d || d.deleted || drawState.tool || !onScreen) { bar.hidden = true; return; }
    bar.hidden = false;
    const pos = d.type === "long" || d.type === "short";
    let info = "";
    if (pos) {
      const st = positionStats(d, d.trade?.account || settings().account, btcUsd());
      info = `<span class="selinfo">R <b>${st.rr.toFixed(2)}</b>${st.rr2 != null ? `/<b>${st.rr2.toFixed(2)}</b>` : ""} · riesgo <b>${fmtUsd(st.riskUsd)}</b> · tamaño <b>${fmtUsd(st.positionUsd)}</b></span>`;
    }
    const dash = d.style.dash || "solid";
    bar.innerHTML = `<span class="seltype">${esc(typeLabel(d.type))}</span>${info}
      ${pos ? "" : `<button data-a="color" title="Color" aria-label="Color"><span class="swatch" style="background:${d.style.color}"></span></button>
      <span class="selgrp" role="group" aria-label="Grosor">${[1, 2, 3, 4].map(w =>
        `<button data-w="${w}" aria-pressed="${d.style.width === w}" title="Grosor ${w}px"><span class="wline" style="height:${w}px"></span></button>`).join("")}</span>
      <span class="selgrp" role="group" aria-label="Estilo de línea">${Object.keys(DASHES).map(k =>
        `<button data-dash="${k}" aria-pressed="${dash === k}" title="${DASH_LABELS[k]}" aria-label="${DASH_LABELS[k]}">${svg("M3 12h18", `class="dash-${k}"`)}</button>`).join("")}</span>`}
      ${pos ? `<button data-a="pos" class="txt" title="Niveles, cuenta, riesgo y cantidad">Editar</button>
        <button data-a="note" class="txt" title="Nota del trade">Nota</button>
        <button data-a="checkin" class="txt accent">${d.trade?.checkinId ? "✓ Check-in" : "Hacer check-in"}</button>
        <button data-a="result" class="txt" title="Marcar ganado, perdido o BE">${({ win: "✓ Ganado", loss: "✗ Perdido", be: "= BE" })[d.trade?.result] || "Resultado"}</button>` : ""}
      ${d.type === "text" || d.type === "hline" || d.type === "hray" ? `<button data-a="text" class="txt" title="Texto">Aa</button>` : ""}
      <button data-a="lock" title="${d.locked ? "Desbloquear" : "Bloquear"}" aria-label="${d.locked ? "Desbloquear" : "Bloquear"}" aria-pressed="${d.locked}">${svg(d.locked ? ICONS.lock : ICONS.unlock)}</button>
      <button data-a="hide" title="Ocultar este dibujo" aria-label="Ocultar">${svg(ICONS.hide)}</button>
      <button data-a="dup" title="Duplicar" aria-label="Duplicar">${svg(ICONS.copy)}</button>
      <button data-a="del" title="Borrar (Supr)" aria-label="Borrar" class="danger">${svg(ICONS.trash)}</button>
      <button data-a="more" title="Más opciones" aria-label="Más opciones">${svg(ICONS.more)}</button>`;
    bar.querySelectorAll("[data-a]").forEach(b => (b.onclick = () => action(s.sym, d.id, b.dataset.a)));
    bar.querySelectorAll("[data-w]").forEach(b => (b.onclick = () => D.update(s.sym, d.id, { style: { ...d.style, width: +b.dataset.w } })));
    bar.querySelectorAll("[data-dash]").forEach(b => (b.onclick = () => D.update(s.sym, d.id, { style: { ...d.style, dash: b.dataset.dash } })));
  };
  const offs = [onDrawState(render), D.onChange(render), D.onHistory(render)];
  render();
  bar._dispose = () => offs.forEach(f => f());
  return bar;
}

const shiftFor = view => pts => pts.map(p => ({ t: p.t + (view?.data?.length ? 3 * (view.layer?.barSec() || 3600) : 3600), p: p.p }));

async function action(sym, id, a, view = drawState.activeView) {
  const d = D.getDrawing(sym, id);
  if (!d) return;
  const st = d.style;
  switch (a) {
    case "color": { const c = await pickColor(st.color); if (c) await D.update(sym, id, { style: { ...st, color: c } }); break; }
    case "width": await D.update(sym, id, { style: { ...st, width: (st.width % 4) + 1 } }); break;
    case "dash": { const k = Object.keys(DASHES); await D.update(sym, id, { style: { ...st, dash: k[(k.indexOf(st.dash) + 1) % k.length] } }); break; }
    case "lock": await D.update(sym, id, { locked: !d.locked }); toast(d.locked ? "Desbloqueado" : "Bloqueado: no se mueve por accidente"); break;
    case "hide": await D.update(sym, id, { hidden: true }); select(null); toast("Oculto. Lo vuelves a mostrar en Gestionar dibujos."); break;
    case "dup": { const n = await D.duplicate(sym, id, shiftFor(view)); select(sym, n.id); break; }
    case "del": await D.remove(sym, id); select(null); toast("Enviado a la papelera (Ctrl+Z para deshacer)"); break;
    case "text": { const t = await askText("Texto", d.text || "", { ok: "Guardar", allowEmpty: d.type !== "text" }); if (t != null) await D.update(sym, id, { text: t }); break; }
    case "tfs": await tfsSheet(sym, d); break;
    case "pos": await positionSheet(sym, id); break;
    case "checkin": await openCheckin(sym, id); break;
    case "result": await resultSheet(sym, d); break;
    case "note": {
      const t = await noteSheet(d.trade?.note || "");
      if (t != null) await D.update(sym, id, { trade: { ...(d.trade || {}), note: t } });
      break;
    }
    case "fill": { const f = await menu("Relleno", [0, 0.1, 0.15, 0.25, 0.4].map(v => ({ label: v ? `${v * 100}%` : "Sin relleno", value: String(v), active: (st.fill ?? 0.15) === v }))); if (f != null) await D.update(sym, id, { style: { ...st, fill: +f } }); break; }
    case "font": { const f = await menu("Tamaño del texto", [11, 14, 18, 24, 32].map(v => ({ label: `${v}px`, value: String(v), active: st.fontSize === v }))); if (f) await D.update(sym, id, { style: { ...st, fontSize: +f } }); break; }
    case "more": await openDrawingMenu(view, d); break;
  }
}

export async function openDrawingMenu(view, d) {
  const sym = view?.sym || drawState.selected?.sym;
  if (!sym) return;
  select(sym, d.id);
  const pos = d.type === "long" || d.type === "short";
  const items = [
    ...(pos ? [
      { label: "Niveles, cuenta, riesgo y cantidad…", value: "pos" },
      { label: d.trade?.note ? "Editar nota del trade…" : "Añadir nota del trade…", value: "note" },
      { label: d.trade?.checkinId ? "Ver o repetir el check-in" : "Hacer check-in", value: "checkin" },
      { label: `Resultado: ${({ win: "ganado", loss: "perdido", be: "break-even" })[d.trade?.result] || "sin marcar"}…`, value: "result" },
    ] : []),
    ...(d.type === "text" || d.type === "hline" || d.type === "hray" ? [{ label: d.type === "text" ? "Editar texto" : "Etiqueta…", value: "text" }] : []),
    { label: "Color…", value: "color" },
    ...(pos ? [] : [{ label: `Grosor: ${st(d).width}px`, value: "width" }, { label: `Estilo: ${DASH_LABELS[st(d).dash] || "Continua"}`, value: "dash" }]),
    ...(d.type === "rect" ? [{ label: "Relleno…", value: "fill" }] : []),
    ...(d.type === "text" ? [{ label: "Tamaño del texto…", value: "font" }] : []),
    { label: `Temporalidades: ${d.tfs ? d.tfs.map(t => TFS.find(x => x.id === t)?.label).join(", ") : "todas"}…`, value: "tfs" },
    { label: d.locked ? "Desbloquear" : "Bloquear", value: "lock" },
    { label: "Ocultar", value: "hide" },
    { label: "Duplicar", value: "dup" },
    { label: "Borrar", value: "del", danger: true },
  ];
  const a = await menu(typeLabel(d.type), items);
  if (a) await action(sym, d.id, a, view);
}
const st = d => d.style;

function pickColor(current) {
  return new Promise(resolve => {
    const dlg = sheet(`<h2>Color</h2><div class="palette">${DRAW_PALETTE.map(c =>
      `<button data-c="${c}" style="background:${c}" aria-label="${c}" aria-pressed="${c === current}"></button>`).join("")}</div>
      <label class="color"><input type="color" value="${current}"><span>Otro color</span></label>`);
    let val = null;
    dlg.querySelectorAll("[data-c]").forEach(b => (b.onclick = () => { val = b.dataset.c; dlg.close(); }));
    dlg.querySelector("input").onchange = e => { val = e.target.value.toUpperCase(); dlg.close(); };
    dlg.addEventListener("close", () => resolve(val));
  });
}

function tfsSheet(sym, d) {
  return new Promise(resolve => {
    const sel = new Set(d.tfs || TFS.map(t => t.id));
    const dlg = sheet(`<h2>Visible en</h2>
      <label class="switch"><input type="checkbox" data-all ${d.tfs ? "" : "checked"}><span>Todas las temporalidades</span></label>
      <div class="tfgrid checks">${TFS.map(t => `<label><input type="checkbox" value="${t.id}" ${sel.has(t.id) ? "checked" : ""}><span>${t.label}</span></label>`).join("")}</div>
      <div class="row"><button class="primary" data-ok>Guardar</button></div>`);
    const all = dlg.querySelector("[data-all]");
    const boxes = [...dlg.querySelectorAll(".tfgrid input")];
    all.onchange = () => boxes.forEach(b => (b.checked = all.checked));
    boxes.forEach(b => (b.onchange = () => (all.checked = boxes.every(x => x.checked))));
    dlg.querySelector("[data-ok]").onclick = async () => {
      const chosen = boxes.filter(b => b.checked).map(b => b.value);
      if (!chosen.length) { toast("Elige al menos una"); return; }
      await D.update(sym, d.id, { tfs: chosen.length === TFS.length ? null : chosen });
      dlg.close();
    };
    dlg.addEventListener("close", () => resolve());
  });
}

function noteSheet(value) {
  return new Promise(resolve => {
    const dlg = sheet(`<h2>Nota del trade</h2>
      <p>Se ve debajo de la posición, como tus textos en TradingView. Ej.: «BE 4h conf above · sl evento mlpt · 1:3,5 · set up A».</p>
      <textarea class="inp" rows="5" maxlength="600">${esc(value)}</textarea>
      <div class="row"><button class="ghost left" data-x>Cancelar</button><button class="primary" data-ok>Guardar</button></div>`);
    let val = null;
    dlg.querySelector("[data-x]").onclick = () => dlg.close();
    dlg.querySelector("[data-ok]").onclick = () => { val = dlg.querySelector("textarea").value.trim(); dlg.close(); };
    dlg.querySelector("textarea").focus();
    dlg.addEventListener("close", () => resolve(val));
  });
}

/** Marca el resultado y apunta el P&L real; si quieres, actualiza el saldo de la cuenta. */
function resultSheet(sym, d) {
  return new Promise(resolve => {
    const st = positionStats(d, d.trade?.account || settings().account, btcUsd());
    const prevRes = d.trade?.result || null;
    const prevPnl = d.trade?.pnl ?? null;
    const acc = settings().account;
    const guess = { win: st.rewardUsd, loss: st.riskUsd != null ? -st.riskUsd : null, be: 0 };
    const dlg = sheet(`<h2>Resultado del trade</h2>
      <div class="ck-opts" role="radiogroup">${[["win", "Ganado"], ["loss", "Perdido"], ["be", "Break-even"], ["none", "Sin marcar"]].map(([k, l]) =>
        `<label><input type="radio" name="res" value="${k}" ${(prevRes || "none") === k ? "checked" : ""}><span>${l}</span></label>`).join("")}</div>
      <div class="form2" style="margin-top:12px">
        <label>P&L real en $ (lo que ganaste o perdiste de verdad)<input class="inp" type="number" step="any" data-pnl value="${prevPnl ?? ""}"></label>
      </div>
      <label class="switch"><input type="checkbox" data-bal ${acc.autoBalance !== false ? "checked" : ""}><span>Sumarlo al saldo de la cuenta (ahora ${acc.ccy === "BTC" ? fmtBtc(acc.btc) : fmtUsd(acc.usd)})</span></label>
      <p class="small">Si cambias un resultado ya apuntado, solo se ajusta la diferencia.</p>
      <div class="row"><button class="ghost left" data-x>Cancelar</button><button class="primary" data-ok>Guardar</button></div>`);
    const pnlIn = dlg.querySelector("[data-pnl]");
    dlg.querySelectorAll("input[name=res]").forEach(r => (r.onchange = () => {
      const g = guess[r.value];
      if (r.value === "none") pnlIn.value = "";
      else if (pnlIn.value === "" || pnlIn.dataset.auto) { pnlIn.value = g != null ? g.toFixed(2) : ""; pnlIn.dataset.auto = "1"; }
    }));
    pnlIn.oninput = () => delete pnlIn.dataset.auto;
    dlg.querySelector("[data-x]").onclick = () => dlg.close();
    dlg.querySelector("[data-ok]").onclick = async () => {
      const r = dlg.querySelector("input[name=res]:checked")?.value || "none";
      const result = r === "none" ? null : r;
      const pnl = result && pnlIn.value !== "" ? parseFloat(pnlIn.value) : null;
      const applyBal = dlg.querySelector("[data-bal]").checked;
      // diferencia respecto a lo que ya se había sumado al saldo
      const before = d.trade?.balanceApplied || 0;
      const after = applyBal && pnl != null ? pnl : 0;
      const delta = after - before;
      await D.update(sym, d.id, { trade: { ...(d.trade || {}), result, pnl, status: result ? "closed" : "planned", closedAt: result ? d.trade?.closedAt || Date.now() : null, balanceApplied: after } });
      if (delta) {
        const a = settings().account, bp = btcUsd();
        const next = { ...a, autoBalance: applyBal, usd: +(a.usd + delta).toFixed(2) };
        if (bp) next.btc = +(a.btc + delta / bp).toFixed(8);
        await saveSettings({ account: next });
        toast(`Saldo: ${a.ccy === "BTC" ? fmtBtc(next.btc) : fmtUsd(next.usd)} (${delta > 0 ? "+" : ""}${fmtUsd(delta)})`);
      } else toast("Resultado guardado");
      dlg.close();
    };
    dlg.addEventListener("close", () => resolve());
  });
}

// ---------- hoja de la posición ----------
export function positionSheet(sym, id) {
  return new Promise(resolve => {
    const d = structuredClone(D.getDrawing(sym, id));
    const acc = { ...settings().account, ...(d.trade?.account || {}) };
    const prec = drawState.activeView?.prec;
    const hasTp2 = !!d.points[3];
    const dlg = sheet(`<h2>${d.type === "long" ? "Posición larga" : "Posición corta"}</h2>
      <div class="qfpaste" tabindex="0">
        <b>📋 Pega aquí la captura de tu orden de Quantfury (Ctrl+V)</b>
        <span class="small">y se rellena todo solo · o <button type="button" class="lnk" data-pick>elige una imagen</button><input type="file" accept="image/*" hidden data-file></span>
        <div class="qfstatus small"></div>
      </div>
      <p class="small qfhint">O cópialo a mano: <b>Price ${d.type === "long" ? "Bought" : "Sold"}</b>, el <b>tamaño en $</b>, el <b>Stop</b>, cada <b>Target</b> con su importe y los precios de los botones <b>SELL</b> y <b>BUY</b>.</p>
      <div class="form2 qf">
        <label>Entrada real <small>(Price ${d.type === "long" ? "Bought" : "Sold"})</small><input class="inp" type="number" step="any" data-p="0" value="${+d.points[0].p.toPrecision(8)}"></label>
        <label>Tamaño en $ <small>(p. ej. 1,250)</small><input class="inp" type="number" step="any" min="0" data-notional value="${d.trade?.notional || ""}" placeholder="vacío = el sugerido"></label>
        <label>Stop (SL)<input class="inp" type="number" step="any" data-p="2" value="${+d.points[2].p.toPrecision(8)}"></label>
        <div class="pair2">
          <label>SELL <small>(botón naranja)</small><input class="inp" type="number" step="any" min="0" data-sell value="${d.trade?.sellPx || ""}"></label>
          <label>BUY<input class="inp" type="number" step="any" min="0" data-buy value="${d.trade?.buyPx || ""}"></label>
        </div>
        <label>TP1 precio<input class="inp" type="number" step="any" data-p="1" value="${+d.points[1].p.toPrecision(8)}"></label>
        <label>$ en TP1 <small>(p. ej. 1,114)</small><input class="inp" type="number" step="any" min="0" data-tp1usd value="${d.trade?.tp1Usd || ""}" placeholder="vacío = usa el %"></label>
        <label>TP2 precio <small>(vacío = sin TP2)</small><input class="inp" type="number" step="any" data-tp2 value="${hasTp2 ? +d.points[3].p.toPrecision(8) : ""}"></label>
        <label>% que cierras en TP1 <small>(si no pones $)</small><input class="inp" type="number" min="0" max="100" step="5" data-k="tp1Share" value="${acc.tp1Share || 50}"></label>
      </div>
      <div class="symgroup">Cuenta</div>
      <div class="form2">
        <label>Mido la cuenta en<select class="inp" data-k="ccy"><option value="USD" ${acc.ccy === "USD" ? "selected" : ""}>USD</option><option value="BTC" ${acc.ccy === "BTC" ? "selected" : ""}>BTC</option></select></label>
        <label>Cuenta en USD<input class="inp" type="number" step="any" min="0" data-k="usd" value="${acc.usd}"></label>
        <label>Cuenta en BTC<input class="inp" type="number" step="any" min="0" data-k="btc" value="${acc.btc}"></label>
      </div>
      <div class="symgroup">Riesgo por trade</div>
      <div class="form2">
        <label>Tipo<select class="inp" data-k="riskMode"><option value="usd" ${acc.riskMode === "usd" ? "selected" : ""}>Importe fijo ($)</option><option value="pct" ${acc.riskMode === "pct" ? "selected" : ""}>% de la cuenta</option></select></label>
        <label>Riesgo en $<input class="inp" type="number" step="any" min="0" data-k="riskUsd" value="${acc.riskUsd}"></label>
        <label>Riesgo en %<input class="inp" type="number" step="any" min="0" data-k="riskPct" value="${acc.riskPct}"></label>      </div>
      <details class="howto"><summary>Cantidad en unidades (opcional)</summary>
      <div class="form2">
        <label>Paso mínimo del broker <small>(0 = sin redondear)</small><input class="inp" type="number" step="any" min="0" data-k="qtyStep" value="${acc.qtyStep || 0}"></label>
        <label>Cantidad en unidades <small>(si no usas el tamaño en $)</small><input class="inp" type="number" step="any" min="0" data-qty value="${d.trade?.qty || ""}"></label>
      </div></details>
      <div class="possum"></div>
      <label class="notefield">Nota del trade<textarea class="inp" rows="3" data-note placeholder="BE 4h conf above · sl evento mlpt · 1:3,5 · set up A">${esc(d.trade?.note || "")}</textarea></label>
      <label class="switch"><input type="checkbox" data-default><span>Usar esta cuenta y este riesgo para las próximas posiciones</span></label>
      <div class="row"><button class="ghost left" data-x>Cancelar</button><button class="ghost" data-checkin>Hacer check-in</button><button class="primary" data-ok>Guardar</button></div>`, "tall");
    const read = () => {
      dlg.querySelectorAll("[data-p]").forEach(i => { const v = parseFloat(i.value); if (isFinite(v)) d.points[+i.dataset.p].p = v; });
      const tp2 = parseFloat(dlg.querySelector("[data-tp2]").value);
      if (isFinite(tp2)) d.points[3] = { t: d.points[1].t, p: tp2 }; else d.points.length = 3;
      dlg.querySelectorAll("[data-k]").forEach(i => { acc[i.dataset.k] = i.tagName === "SELECT" ? i.value : Math.max(0, parseFloat(i.value) || 0); });
      const num = sel => parseFloat(String(dlg.querySelector(sel).value).replace(",", ".")) || null;
      const tp1Usd = num("[data-tp1usd]");
      const notional = num("[data-notional]");
      // spread = BUY − SELL (la app lo resta sola)
      const sellPx = num("[data-sell]"), buyPx = num("[data-buy]");
      const spread = sellPx && buyPx ? Math.abs(buyPx - sellPx) : d.trade?.spread || null;
      d.trade = { ...(d.trade || {}), notional, tp1Usd, sellPx, buyPx, spread, qty: num("[data-qty]"), note: dlg.querySelector("[data-note]").value.trim() };
    };
    const summary = () => {
      read();
      const s = positionStats(d, acc, btcUsd());
      const q = v => (v != null ? +v.toPrecision(6) : "—");
      const qtyHelp = s.notional
        ? `Tamaño <b>${fmtUsd(s.notional)}</b> (${q(s.qty)} unidades) → riesgo real <b>${fmtUsd(s.riskUsd)}</b>${s.plannedRisk != null ? ` · tu plan era ${fmtUsd(s.plannedRisk)}, que serían ${fmtUsd(s.suggestedUsd)}` : ""}${s.tp1Usd != null ? ` · TP1 ${fmtUsd(s.tp1Usd)} / TP2 ${fmtUsd(s.tp2Usd)}` : ""}.`
        : s.manual
        ? `Pones <b>${q(s.qty)}</b> (la exacta para ${fmtUsd(s.plannedRisk)} sería ${q(s.qtyExact)}).`
        : s.suggestedUsd != null && !s.step ? `Para arriesgar ${fmtUsd(s.plannedRisk)}: pon <b>${fmtUsd(s.suggestedUsd)}</b> en Quantfury (${q(s.qtyExact)} unidades). Cuando abras la orden, escribe arriba el tamaño real.`
        : s.step ? `Exacta ${q(s.qtyExact)} → con paso ${s.step}: <b>${q(s.qtyDown)}</b> arriesga ${fmtUsd(s.riskDown)} · <b>${q(s.qtyUp)}</b> arriesga ${fmtUsd(s.riskUp)}.`
        : `Cantidad exacta para arriesgar ${fmtUsd(s.plannedRisk)}: <b>${q(s.qtyExact)}</b>.`;
      dlg.querySelector(".possum").innerHTML = s.valid ? `
        <p class="small qtyhelp">${qtyHelp}</p>
        <div class="stats">
          <div><span>R TP1${s.rr2 != null ? " / TP2" : ""}</span><b>${s.rr.toFixed(2)}${s.rr2 != null ? " / " + s.rr2.toFixed(2) : ""}</b>${s.rr2 != null ? `<small>media ${s.rrAvg.toFixed(2)}</small>` : ""}</div>
          <div><span>TP1${s.rr2 != null ? " / TP2" : ""}</span><b class="up">${fmtPct(s.targetPct)}${s.rr2 != null ? " / " + fmtPct(s.target2Pct) : ""}</b></div>
          <div><span>Stop</span><b class="down">${fmtPct(s.stopPct)}</b></div>
          <div><span>Arriesgas</span><b class="down">${fmtUsd(s.riskUsd)}</b><small>${fmtBtc(s.riskBtc)}</small></div>
          <div><span>Ganas${s.rr2 != null ? " (TP1+TP2)" : ""}</span><b class="up">${fmtUsd(s.rewardUsd)}</b><small>${fmtBtc(s.rewardBtc)}</small></div>
          <div><span>% de la cuenta</span><b>${s.riskPctAccount != null ? s.riskPctAccount.toFixed(2) + "%" : "—"}</b></div>
          <div><span>Cantidad</span><b>${fmtQty(s.qty)}</b></div>
          <div><span>Tamaño posición</span><b>${fmtUsd(s.positionUsd)}</b><small>${fmtBtc(s.positionBtc)}</small></div>
          <div><span>Apalancamiento</span><b>${s.leverage != null ? s.leverage.toFixed(2) + "x" : "—"}</b></div>
        </div>` : `<p class="down">Revisa los niveles: en una ${s.long ? "larga" : "corta"} los TP van ${s.long ? "por encima" : "por debajo"} de la entrada y el stop ${s.long ? "por debajo" : "por encima"}.</p>`;
    };
    dlg.querySelectorAll("input,select,textarea").forEach(i => (i.oninput = summary));
    summary();

    // ---- pegar captura de Quantfury ----
    const status = dlg.querySelector(".qfstatus");
    const setVal = (sel, v) => { const i = dlg.querySelector(sel); if (i && v != null) i.value = +(+v).toPrecision(10); };
    const fromImage = async blob => {
      status.className = "qfstatus small"; status.textContent = "Leyendo la captura… (la primera vez tarda un poco más)";
      try {
        const r = await readQuantfury(blob, p => (status.textContent = `Leyendo la captura… ${Math.round(p * 100)} %`));
        const got = [];
        if (r.entry != null) { setVal('[data-p="0"]', r.entry); got.push(`entrada ${r.entry}`); }
        if (r.notional != null) { setVal("[data-notional]", r.notional); got.push(`tamaño $${r.notional}`); }
        if (r.stop != null) { setVal('[data-p="2"]', r.stop); got.push(`SL ${r.stop}`); }
        if (r.targets[0]) { setVal('[data-p="1"]', r.targets[0].price); setVal("[data-tp1usd]", r.targets[0].usd); got.push(`TP1 $${r.targets[0].usd} a ${r.targets[0].price}`); }
        if (r.targets[1]) { setVal("[data-tp2]", r.targets[1].price); got.push(`TP2 $${r.targets[1].usd} a ${r.targets[1].price}`); }
        else if (r.targets[0]) { dlg.querySelector("[data-tp2]").value = ""; dlg.querySelector("[data-tp1usd]").value = ""; }
        if (r.sell != null) { setVal("[data-sell]", r.sell); got.push(`SELL ${r.sell}`); }
        if (r.buy != null) { setVal("[data-buy]", r.buy); got.push(`BUY ${r.buy}`); }
        summary();
        let warn = r.side && r.side !== d.type ? ` ⚠️ La captura es una ${r.side === "short" ? "CORTA" : "LARGA"} y esta posición es ${d.type === "short" ? "corta" : "larga"}.` : "";
        if (r.buyDoubt) warn += " ⚠️ No he leído bien el BUY: escríbelo a mano.";
        const missing = [r.entry == null && "entrada", r.notional == null && "tamaño", r.stop == null && "stop", !r.targets.length && "objetivos", r.sell == null && "SELL", r.buy == null && "BUY"].filter(Boolean);
        if (missing.length) warn += ` ⚠️ No he podido leer: ${missing.join(", ")}. Escríbelo a mano.`;
        status.className = "qfstatus small " + (!missing.length && !warn ? "up" : "warnt");
        status.textContent = got.length ? `Leído: ${got.join(" · ")}. Revísalo y pulsa Guardar.${warn}` : "No he podido leer los datos. Prueba con una captura más grande (solo el panel de la orden) o rellénalo a mano.";
      } catch (e) {
        status.className = "qfstatus small down"; status.textContent = e.message;
      }
    };
    dlg.addEventListener("paste", e => {
      const file = [...(e.clipboardData?.items || [])].find(it => it.type.startsWith("image/"))?.getAsFile();
      if (file) { e.preventDefault(); fromImage(file); }
    });
    dlg.querySelector("[data-pick]").onclick = () => dlg.querySelector("[data-file]").click();
    dlg.querySelector("[data-file]").onchange = e => { const f = e.target.files[0]; if (f) fromImage(f); e.target.value = ""; };
    const save = async () => {
      read();
      await D.update(sym, id, { points: d.points, trade: { ...d.trade, account: { ...acc } } });
      if (dlg.querySelector("[data-default]").checked) await saveSettings({ account: { ...acc } });
    };
    dlg.querySelector("[data-x]").onclick = () => dlg.close();
    dlg.querySelector("[data-ok]").onclick = async () => { await save(); dlg.close(); toast("Posición guardada"); };
    dlg.querySelector("[data-checkin]").onclick = async () => { await save(); dlg.close(); openCheckin(sym, id); };
    dlg.addEventListener("close", () => resolve());
  });
}

// ---------- teclado ----------
let keysBound = false;
export function bindDrawKeys() {
  if (keysBound) return;
  keysBound = true;
  document.addEventListener("keydown", async e => {
    if (/INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || document.querySelector("dialog[open]")) return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === "z" && !e.shiftKey) { e.preventDefault(); D.undo(); return; }
    if (mod && (e.key.toLowerCase() === "y" || (e.key.toLowerCase() === "z" && e.shiftKey))) { e.preventDefault(); D.redo(); return; }
    if (e.key === "Escape") {
      if (drawState.tool || drawState.selected) { drawState.tool = null; drawState.selected = null; emitDrawState(); }
      return;
    }
    const s = drawState.selected;
    if (s && (e.key === "Delete" || e.key === "Backspace")) { e.preventDefault(); await D.remove(s.sym, s.id); select(null); toast("Enviado a la papelera (Ctrl+Z para deshacer)"); return; }
    if (e.altKey && e.key.toLowerCase() === "h") { e.preventDefault(); setTool("hline"); }
    if (e.altKey && e.key.toLowerCase() === "t") { e.preventDefault(); setTool("trend"); }
  });
}

setLayerHooks({ openMenu: openDrawingMenu, askText: (t, v) => askText(t, v) });
