// Capa de dibujos de un gráfico: un "primitive" de Lightweight Charts que pinta todos los
// dibujos del símbolo + la interacción (crear, seleccionar, arrastrar, menú).
// Los dibujos se guardan en tiempo/precio; aquí se convierten a píxeles en cada repintado.
import * as D from "./drawings.js";
import { TOOLS, catOf } from "./model.js";
import { drawState, onDrawState, setTool, select, isSelected, emitDrawState } from "./state.js";
import { drawOne, drawHandles, handlePoints, applyHandle, hitBody } from "./render.js";
import { positionStats, btcUsd } from "./position.js";
import { settings, onSettings } from "../core/settings.js";
import { approxSec } from "../data/timeframes.js";
import { fmtPrice } from "../core/util.js";

const scratch = document.createElement("canvas").getContext("2d");
const isTouchEv = e => e.pointerType === "touch" || e.pointerType === "pen";

let menuOpener = null;
let textAsker = null;
/** El editor registra aquí cómo abrir el menú de un dibujo y cómo pedir texto (evita imports circulares). */
export function setLayerHooks({ openMenu, askText }) { menuOpener = openMenu; textAsker = askText; }

class Primitive {
  constructor(layer) {
    this.layer = layer;
    this.view = { renderer: () => ({ draw: target => layer.draw(target) }), zOrder: () => "top" };
  }
  attached({ requestUpdate }) { this.requestUpdate = requestUpdate; }
  detached() { this.requestUpdate = null; }
  updateAllViews() {}
  paneViews() { return [this.view]; }
  priceAxisViews() { return this.layer.axisViews(); }
}

export class DrawingLayer {
  constructor(view) {
    this.view = view;
    this.draft = null;     // copia temporal mientras se crea o arrastra
    this.creating = null;
    this.grab = null;
    this.prim = new Primitive(this);
    view.series.attachPrimitive(this.prim);
    this.offs = [
      D.onChange(sym => { if (sym === this.sym) this.update(); }),
      onDrawState(() => { this.syncMode(); this.update(); }),
      onSettings(() => this.update()),
    ];
    this.bind();
    this.syncMode();
  }

  get sym() { return this.view.sym; }
  get chart() { return this.view.chart; }
  get series() { return this.view.series; }
  update() { this.prim.requestUpdate?.(); }

  async reload() {
    this.cancel();
    await D.loadDoc(this.sym);
    this.update();
  }

  syncMode() {
    const drawing = !!drawState.tool;
    this.view.root.classList.toggle("drawing", drawing);
    this.view.root.style.touchAction = drawing ? "none" : "";
    if (!drawing && this.creating) this.cancel();
  }

  cancel() {
    this.creating = null; this.grab = null; this.draft = null;
    clearTimeout(this.lpTimer);
    this.update();
  }

  // ---------- conversiones tiempo ↔ índice lógico ----------
  barSec() { return approxSec(this.view.tf); }

  tToL(t) {
    const d = this.view.data, n = d.length;
    if (!n) return null;
    if (t <= d[0].time) return (t - d[0].time) / this.barSec();
    // un punto puesto en una temporalidad menor (p. ej. 15m) cae DENTRO de una vela de esta: se pinta
    // sobre esa vela, como TradingView (si no, en 1D una entrada de las 16:30 sale desplazada a la derecha)
    if (t >= d[n - 1].time) {
      const k = (t - d[n - 1].time) / this.barSec();
      return n - 1 + (k < 1 ? 0 : k);
    }
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (d[m].time <= t) lo = m; else hi = m; }
    return d[hi].time <= t ? hi : lo;
  }

  lToT(l) {
    const d = this.view.data, n = d.length;
    if (l <= 0) return Math.round(d[0].time + l * this.barSec());
    if (l >= n - 1) return Math.round(d[n - 1].time + (l - (n - 1)) * this.barSec());
    const i = Math.floor(l), f = l - i;
    return Math.round(d[i].time + f * (d[i + 1].time - d[i].time));
  }

  paneH() {
    try { return this.chart.paneSize(0).height; } catch { return this.view.host.clientHeight - this.chart.timeScale().height(); }
  }

  geom() {
    const ts = this.chart.timeScale();
    // la librería solo convierte bien índices ENTEROS: un punto "entre velas" (p. ej. una hora de 1h
    // vista en 4h, o el final de un trade en el futuro) se interpola entre las dos velas vecinas
    const xOf = t => {
      const l = this.tToL(t);
      if (l == null || !isFinite(l)) return -9999;
      const i = Math.floor(l), f = l - i;
      const a = ts.logicalToCoordinate(i);
      if (a == null) return -9999;
      if (!f) return a;
      const b = ts.logicalToCoordinate(i + 1);
      return b == null ? a : a + (b - a) * f;
    };
    return {
      w: ts.width(), h: this.paneH(),
      x: xOf,
      y: p => this.series.priceToCoordinate(p) ?? -9999,
      fmt: p => fmtPrice(p, this.view.prec),
    };
  }

  // ---------- qué se ve ----------
  items() {
    const cfg = settings().draw;
    let list = cfg.hideAll ? [] : D.liveDrawings(this.sym).filter(d =>
      !d.hidden && !cfg.hidden[catOf(d)] && (!d.tfs || d.tfs.includes(this.view.tf)));
    if (this.draft) {
      list = list.filter(d => d.id !== this.draft.id);
      list.push(this.draft);
    } else if (drawState.selected?.sym === this.sym && !list.some(d => d.id === drawState.selected.id)) {
      const sel = D.getDrawing(this.sym, drawState.selected.id);
      if (sel && !sel.deleted) list.push(sel); // lo seleccionado se ve aunque su tipo esté oculto
    }
    return list;
  }

  stats(d) {
    if (d.type !== "long" && d.type !== "short") return null;
    return positionStats(d, d.trade?.account || settings().account, btcUsd());
  }

  draw(target) {
    if (!this.view.data.length) return;
    const G = this.geom();
    const touch = matchMedia("(pointer:coarse)").matches;
    target.useMediaCoordinateSpace(({ context: ctx }) => {
      ctx.save();
      ctx.beginPath(); ctx.rect(0, 0, G.w, G.h); ctx.clip();
      for (const d of this.items()) {
        const sel = this.draft?.id === d.id || isSelected(this.sym, d.id);
        drawOne(ctx, d, G, { selected: sel, stats: this.stats(d) });
        if (sel && !this.creating) drawHandles(ctx, d, G, touch);
      }
      ctx.restore();
    });
  }

  axisViews() {
    if (!this.view.data.length) return [];
    const out = [];
    const mk = (p, bg) => {
      const y = this.series.priceToCoordinate(p);
      if (y == null) return;
      const light = parseInt(bg.slice(1), 16) > 0xAAAAAA;
      out.push({ coordinate: () => y, text: () => fmtPrice(p, this.view.prec), textColor: () => (light ? "#131722" : "#FFFFFF"), backColor: () => bg, visible: () => true, tickVisible: () => true });
    };
    for (const d of this.items()) {
      const sel = this.draft?.id === d.id || isSelected(this.sym, d.id);
      if (d.type === "hline" || d.type === "hray") mk(d.points[0].p, d.style.color);
      else if (sel && (d.type === "long" || d.type === "short")) { mk(d.points[1].p, "#089981"); mk(d.points[2].p, "#F23645"); mk(d.points[0].p, "#131722"); if (d.points[3]) mk(d.points[3].p, "#089981"); }
      else if (sel && d.type !== "vline") for (const p of d.points) mk(p.p, "#2962FF");
    }
    return out;
  }

  // ---------- eventos ----------
  bind() {
    const root = this.view.root;
    this.h = {
      down: e => this.onDown(e),
      move: e => this.onMove(e),
      up: e => this.onUp(e),
      ctx: e => this.onContext(e),
      block: e => {
        if (this.grab || this.creating || drawState.tool) {
          e.stopPropagation();
          if (e.cancelable && e.type.startsWith("touch")) e.preventDefault();
        }
      },
    };
    root.addEventListener("pointerdown", this.h.down, true);
    root.addEventListener("pointermove", this.h.move);
    root.addEventListener("pointerup", this.h.up);
    root.addEventListener("pointercancel", this.h.up);
    root.addEventListener("contextmenu", this.h.ctx, true);
    for (const ev of ["mousedown", "mousemove", "mouseup", "touchstart", "touchmove", "touchend"])
      root.addEventListener(ev, this.h.block, { capture: true, passive: false });
  }

  /** Posición del puntero en el panel del gráfico, en píxeles y en tiempo/precio. */
  local(e, magnet = false) {
    const r = this.view.host.getBoundingClientRect();
    const x = e.clientX - r.left, y = e.clientY - r.top;
    const ts = this.chart.timeScale();
    const inPane = x >= 0 && y >= 0 && x <= ts.width() && y <= this.paneH();
    let l = ts.coordinateToLogical(x);
    let p = this.series.coordinateToPrice(y);
    if (l == null || p == null) return { x, y, inPane: false };
    if (magnet && settings().draw.magnet) {
      const i = Math.round(l), bar = this.view.data[i];
      if (bar) {
        let best = null, bd = Infinity;
        for (const v of [bar.open, bar.high, bar.low, bar.close]) {
          const dy = Math.abs((this.series.priceToCoordinate(v) ?? 1e9) - y);
          if (dy < bd) { bd = dy; best = v; }
        }
        if (bd < 40) { l = i; p = best; }
      }
    }
    return { x, y, inPane, l, t: this.lToT(l), p };
  }

  hitAt(x, y, touch) {
    const G = this.geom();
    const tol = touch ? 14 : 6, htol = touch ? 22 : 9;
    const sel = drawState.selected?.sym === this.sym ? D.getDrawing(this.sym, drawState.selected.id) : null;
    if (sel && !sel.deleted) {
      const hs = handlePoints(sel, G);
      for (let k = hs.length - 1; k >= 0; k--) if (Math.hypot(hs[k].x - x, hs[k].y - y) <= htol) return { d: sel, handle: k };
      if (hitBody(scratch, sel, G, x, y, tol)) return { d: sel, handle: -1 };
    }
    const items = this.items();
    for (let i = items.length - 1; i >= 0; i--) if (hitBody(scratch, items[i], G, x, y, tol)) return { d: items[i], handle: -1 };
    return null;
  }

  onDown(e) {
    if (e.button === 2 || !this.view.data.length) return;
    const touch = isTouchEv(e);
    drawState.activeView = this.view;

    if (drawState.tool) {
      const pt = this.local(e, true);
      if (!pt.inPane) return;
      e.stopPropagation(); e.preventDefault();
      this.view.root.setPointerCapture?.(e.pointerId);
      this.createDown(pt, touch);
      return;
    }

    const pt = this.local(e);
    if (!pt.inPane) return;
    const hit = this.hitAt(pt.x, pt.y, touch);
    if (!hit) {
      if (drawState.selected) select(null);
      return;
    }
    e.stopPropagation(); e.preventDefault();
    this.view.root.setPointerCapture?.(e.pointerId);
    select(this.sym, hit.d.id);
    this.grab = { d: hit.d, handle: hit.handle, start: pt, moved: false, touch };
    clearTimeout(this.lpTimer);
    if (touch) this.lpTimer = setTimeout(() => {
      if (this.grab && !this.grab.moved) { const d = this.grab.d; this.cancel(); menuOpener?.(this.view, d); }
    }, 550);
  }

  onMove(e) {
    if (this.creating) {
      const pt = this.local(e, true);
      if (pt.l == null) return;
      this.creating.hover = pt;
      if (this.creating.points.length && Math.hypot(pt.x - this.creating.down.x, pt.y - this.creating.down.y) > 10) this.creating.dragged = true;
      this.preview();
      return;
    }
    if (this.grab) {
      const g = this.grab;
      const pt = this.local(e, g.handle >= 0);
      if (pt.l == null) return;
      if (!g.moved && Math.hypot(pt.x - g.start.x, pt.y - g.start.y) < (g.touch ? 8 : 3)) return;
      g.moved = true;
      clearTimeout(this.lpTimer);
      if (g.d.locked) return;
      const d = structuredClone(g.d);
      if (g.handle >= 0) applyHandle(d, g.handle, pt.t, pt.p);
      else {
        const dl = pt.l - g.start.l, dp = pt.p - g.start.p;
        d.points = d.points.map(q => ({
          t: d.type === "hline" ? q.t : this.lToT(this.tToL(q.t) + dl),
          p: d.type === "vline" ? q.p : q.p + dp,
        }));
      }
      this.draft = d;
      this.update();
      return;
    }
    // ratón sin pulsar: cursor
    if (e.pointerType === "mouse" && !e.buttons && !drawState.tool) {
      const pt = this.local(e);
      const hit = pt.inPane ? this.hitAt(pt.x, pt.y, false) : null;
      this.view.root.style.cursor = hit ? (hit.handle >= 0 ? "move" : "pointer") : "";
    }
  }

  async onUp(e) {
    if (this.creating) { this.createUp(this.local(e, true)); return; }
    if (!this.grab) return;
    clearTimeout(this.lpTimer);
    const g = this.grab;
    this.grab = null;
    if (g.moved && this.draft && !g.d.locked) {
      const d = this.draft;
      await D.put(this.sym, d);
      this.draft = null;
    } else this.draft = null;
    this.update();
  }

  onContext(e) {
    const pt = this.local(e);
    if (!pt.inPane) return;
    const hit = this.hitAt(pt.x, pt.y, false);
    if (!hit) return;
    e.preventDefault(); e.stopPropagation();
    select(this.sym, hit.d.id);
    menuOpener?.(this.view, hit.d);
  }

  // ---------- creación ----------
  createDown(pt, touch) {
    const type = drawState.tool;
    if (!this.creating) this.creating = { type, points: [], down: pt, dragged: false, touch };
    this.creating.down = pt;
    this.creating.points.push({ t: pt.t, p: pt.p });
    this.creating.hover = pt;
    this.preview();
  }

  createUp(pt) {
    const c = this.creating;
    const need = TOOLS[c.type].points;
    if (need === 2 && c.points.length === 1) {
      if (c.dragged && pt.l != null) c.points.push({ t: pt.t, p: pt.p }); // arrastrar = dos puntos
      else { this.preview(); return; } // espera el segundo toque
    }
    if (c.points.length >= need) this.finish();
  }

  /** Construye los puntos definitivos según el tipo. */
  buildPoints(type, pts) {
    if (type === "long" || type === "short") {
      const e = pts[0];
      const top = this.series.coordinateToPrice(0), bot = this.series.coordinateToPrice(this.paneH());
      const span = Math.abs(top - bot) * 0.08 || e.p * 0.02;
      const dir = type === "long" ? 1 : -1;
      const t2 = this.lToT(this.tToL(e.t) + 25);
      // TP1 a 2R y TP2 a 3R; luego los arrastras donde quieras
      return [{ t: e.t, p: e.p }, { t: t2, p: e.p + dir * span * 2 }, { t: t2, p: e.p - dir * span }, { t: t2, p: e.p + dir * span * 3 }];
    }
    return pts.map(p => ({ ...p }));
  }

  preview() {
    const c = this.creating;
    if (!c) return;
    const pts = c.points.slice();
    const need = TOOLS[c.type].points;
    if (need === 2 && pts.length === 1 && c.hover?.l != null) pts.push({ t: c.hover.t, p: c.hover.p });
    if (pts.length < need) { this.draft = null; this.update(); return; }
    this.draft = { id: "__draft", type: c.type, points: this.buildPoints(c.type, pts), style: structuredClone(TOOLS[c.type].style), text: c.type === "text" ? "Texto" : "", locked: false, hidden: false };
    this.update();
  }

  async finish() {
    const c = this.creating;
    this.creating = null;
    this.draft = null;
    let extra = {};
    if (c.type === "text") {
      const text = await textAsker?.("Texto", "");
      if (!text) { this.update(); return; }
      extra.text = text;
    }
    if (c.type === "long" || c.type === "short") extra.trade = { account: structuredClone(settings().account), status: "planned", result: null, checkinId: null };
    const d = await D.create(this.sym, c.type, this.buildPoints(c.type, c.points.slice(0, TOOLS[c.type].points)), extra);
    if (!drawState.keep) drawState.tool = null;
    drawState.selected = { sym: this.sym, id: d.id };
    emitDrawState();
  }

  destroy() {
    for (const off of this.offs) off();
    clearTimeout(this.lpTimer);
    try { this.series.detachPrimitive(this.prim); } catch { /* gráfico ya eliminado */ }
  }
}
