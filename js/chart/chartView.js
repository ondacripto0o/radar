// Un gráfico de velas con medias móviles, leyenda tipo TradingView y cruz sincronizable.
import { createChart, CandlestickSeries, LineSeries, CrosshairMode } from "../../vendor/lightweight-charts.mjs";
import { getCandles, refreshCandles, pollSeconds, isStale, loadOlder, hasOlder } from "../data/candles.js";
import { isIntraday, tfLabel, bucketStart, nextBucket } from "../data/timeframes.js";
import { maSeries } from "./indicators.js";
import { settings, onSettings } from "../core/settings.js";
import { shortName, exName } from "../core/symbols.js";
import { esc, fmtPrice, fmtPct, precisionFor, h } from "../core/util.js";
import { DrawingLayer } from "../draw/layer.js";
import { BookLayer } from "./book.js";

const tzOff = t => -new Date(t * 1000).getTimezoneOffset() * 60;

const live = new Set();
export const liveViews = live; // para depurar desde la consola
setInterval(() => {
  if (document.visibilityState !== "visible") return;
  const now = Date.now();
  for (const v of [...live]) {
    if (!v.root.isConnected) { v.destroy(); continue; }
    if (now >= v.nextPoll) v.refresh();
  }
}, 3000);
// cuenta atrás hasta el cierre de la vela: se repinta cada segundo
setInterval(() => {
  if (document.visibilityState !== "visible") return;
  for (const v of live) v.renderCountdown();
}, 1000);

/** "45s", "12:05", "03:12:05", "2d 05h" */
export function fmtCountdown(sec) {
  sec = Math.max(0, Math.floor(sec));
  const d = Math.floor(sec / 86400), hh = Math.floor(sec % 86400 / 3600), mm = Math.floor(sec % 3600 / 60), ss = sec % 60;
  const p = n => String(n).padStart(2, "0");
  if (d) return `${d}d ${p(hh)}h`;
  if (hh) return `${p(hh)}:${p(mm)}:${p(ss)}`;
  return `${p(mm)}:${p(ss)}`;
}

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") for (const v of live) v.refresh();
});

export class ChartView {
  constructor(host, { sym, tf, scrollPage = false, legend = true }) {
    this.sym = sym;
    this.tf = tf;
    this.scrollPage = scrollPage;
    this.showLegend = legend;
    this.data = [];       // velas UTC
    this.listeners = { info: new Set(), crosshair: new Set(), loaded: new Set() };
    this.root = h(`<div class="cv"><div class="cv-chart"></div><div class="cv-legend"></div><div class="cv-msg">cargando…</div><div class="cv-cd" hidden></div></div>`);
    this.root._view = this;
    host.appendChild(this.root);
    this.host = this.root.querySelector(".cv-chart");
    this.legendEl = this.root.querySelector(".cv-legend");
    this.msgEl = this.root.querySelector(".cv-msg");
    this.cdEl = this.root.querySelector(".cv-cd");
    this.nextPoll = Infinity;
    this.ma = {};
    this.loadSeq = 0;
    this.unsub = onSettings(() => { this.applyTheme(); this.applyMAs(); this.applyBook(); });
    this.createChart();
  }

  get intraday() { return isIntraday(this.tf); }
  toChart(utc) { return this.intraday ? utc + tzOff(utc) : utc; }
  toUtc(ct) { return this.intraday ? ct - tzOff(ct) : ct; }

  chartOptions() {
    const t = settings().theme;
    return {
      autoSize: true,
      layout: { background: { type: "solid", color: t.bg }, textColor: t.text, fontFamily: "Archivo, system-ui, sans-serif", fontSize: 11, attributionLogo: false }, // la atribución a TradingView está en Ajustes → Acerca de
      grid: { vertLines: { color: t.grid }, horzLines: { color: t.grid } },
      rightPriceScale: { borderColor: t.scaleBorder, scaleMargins: { top: 0.1, bottom: 0.08 } },
      timeScale: { borderColor: t.scaleBorder, timeVisible: this.intraday, secondsVisible: false, rightOffset: 8 },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { color: t.crosshair, labelBackgroundColor: "#131722" },
        horzLine: { color: t.crosshair, labelBackgroundColor: "#131722" },
      },
      localization: { locale: "es-ES", priceFormatter: p => fmtPrice(p, this.prec ?? precisionFor(p)) },
      handleScroll: this.scrollPage ? { vertTouchDrag: false, horzTouchDrag: true, mouseWheel: false, pressedMouseMove: true } : true,
      handleScale: this.scrollPage ? { mouseWheel: false, pinch: true, axisPressedMouseMove: true } : true,
    };
  }

  candleOptions() {
    const t = settings().theme;
    return {
      upColor: t.upBody, downColor: t.downBody, borderVisible: true,
      borderUpColor: t.upBorder, borderDownColor: t.downBorder, wickUpColor: t.upWick, wickDownColor: t.downWick,
      priceLineColor: t.text, priceLineStyle: 2,
    };
  }

  createChart() {
    this.chart = createChart(this.host, this.chartOptions());
    this.series = this.chart.addSeries(CandlestickSeries, this.candleOptions());
    this.chart.subscribeCrosshairMove(p => this.onMove(p));
    this.chart.timeScale().subscribeVisibleLogicalRangeChange(r => {
      this.renderCountdown();
      if (r && r.from < 40 && this.data.length) this.more();
    });
    this.layer = new DrawingLayer(this);
    this.book = new BookLayer(this);
  }

  applyBook() { this.book?.set(!!settings().book?.visible && this.data.length > 0); }

  applyTheme() {
    this.chart.applyOptions(this.chartOptions());
    this.series.applyOptions(this.candleOptions());
    this.renderLegend();
  }

  applyMAs() {
    for (const s of Object.values(this.ma)) this.chart.removeSeries(s);
    this.ma = {};
    for (const m of settings().mas) {
      if (!m.visible) continue;
      const s = this.chart.addSeries(LineSeries, {
        color: m.color, lineWidth: m.width, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false,
      });
      s.setData(this.chartPoints(maSeries(m.type, this.data, m.period)));
      this.ma[m.id] = s;
    }
    this.renderLegend();
  }

  chartPoints(arr) { return arr.map(p => ({ ...p, time: this.toChart(p.time) })); }

  /** Espera a que el gráfico tenga tamaño (si no, el zoom inicial sale mal). */
  sized() {
    // el gráfico recibe su tamaño de forma asíncrona (autoSize); esperamos a que su escala tenga ancho
    const ok = () => this.chart && this.host.clientWidth > 0 && this.chart.timeScale().width() > 0;
    if (ok()) return Promise.resolve();
    return new Promise(res => {
      // setTimeout y no requestAnimationFrame: este último se para con la pestaña en segundo plano
      const tick = () => (!this.chart || ok() ? res() : setTimeout(tick, 30));
      setTimeout(tick, 0);
    });
  }

  setMsg(text) { this.msgEl.textContent = text || ""; this.msgEl.hidden = !text; }

  async load() {
    const seq = ++this.loadSeq;
    this.setMsg("cargando…");
    live.delete(this);
    let data;
    try { data = await getCandles(this.sym, this.tf); }
    catch (e) {
      if (seq !== this.loadSeq) return;
      this.data = []; this.series.setData([]); this.applyMAs();
      this.setMsg(e.message === "par" ? `No existe ${shortName(this.sym)} en ${exName(this.sym)}.`
        : e.message === "tf" ? `${exName(this.sym)} no tiene datos para ${tfLabel(this.tf)}.`
        : "No se pudo conectar con el exchange. Se reintentará sola.");
      if (e.message !== "par" && e.message !== "tf") { this.nextPoll = Date.now() + 20000; this.failed = true; live.add(this); }
      return;
    }
    await this.sized();
    if (seq !== this.loadSeq || !this.chart) return;
    this.failed = false;
    this.setMsg("");
    this.data = data;
    this.prec = precisionFor(data[data.length - 1].close);
    this.series.applyOptions({ priceFormat: { type: "price", precision: this.prec, minMove: Math.pow(10, -this.prec) } });
    this.series.setData(this.chartPoints(data));
    this.applyMAs();
    const n = data.length;
    if (n < 150) this.chart.timeScale().fitContent();
    else this.chart.timeScale().setVisibleLogicalRange({ from: n - 120, to: n + 8 });
    this.emitInfo();
    this.renderLegend();
    this.renderCountdown();
    this.applyBook();
    this.layer.reload();
    this.nextPoll = Date.now() + pollSeconds(this.sym) * 1000;
    live.add(this);
    for (const fn of this.listeners.loaded) fn(this);
  }

  async refresh() {
    if (this.refreshing) return;
    if (this.failed) { this.nextPoll = Infinity; return this.load(); }
    this.refreshing = true;
    this.nextPoll = Date.now() + pollSeconds(this.sym) * 1000;
    const seq = this.loadSeq;
    try {
      const old = this.data;
      const data = await refreshCandles(this.sym, this.tf);
      if (seq !== this.loadSeq || !this.chart || data === old) return;
      // primer índice que cambió
      let k = Math.min(old.length, data.length);
      if (data[0]?.time !== old[0]?.time || data.length - old.length > 3) k = -1;
      else { for (let i = Math.max(0, old.length - 4); i < old.length; i++) if (old[i] !== data[i]) { k = i; break; } }
      this.data = data;
      if (k < 0) { this.series.setData(this.chartPoints(data)); this.applyMAs(); }
      else {
        for (let i = k; i < data.length; i++) this.series.update({ ...data[i], time: this.toChart(data[i].time) });
        for (const m of settings().mas) {
          const s = this.ma[m.id]; if (!s) continue;
          const pts = maSeries(m.type, data, m.period);
          const from = pts.findIndex(p => p.time >= data[k].time);
          if (from >= 0) for (let i = from; i < pts.length; i++) s.update({ ...pts[i], time: this.toChart(pts[i].time) });
        }
      }
      this.emitInfo();
      this.renderCountdown();
      if (!this.hovering) this.renderLegend();
    } catch { /* se reintenta en el siguiente ciclo */ }
    finally { this.refreshing = false; }
  }

  /** Al llegar al borde izquierdo: descarga velas más antiguas sin mover lo que estás viendo. */
  async more() {
    if (this.loadingOlder || !hasOlder(this.sym, this.tf)) return;
    this.loadingOlder = true;
    const seq = this.loadSeq, old = this.data;
    try {
      const data = await loadOlder(this.sym, this.tf);
      if (seq !== this.loadSeq || !this.chart || !data || data.length <= old.length) return;
      const added = data.findIndex(b => b.time === old[0].time);
      if (added <= 0) return;
      const ts = this.chart.timeScale(), r = ts.getVisibleLogicalRange();
      this.data = data;
      this.series.setData(this.chartPoints(data));
      this.applyMAs();
      if (r) ts.setVisibleLogicalRange({ from: r.from + added, to: r.to + added });
      this.layer.update();
    } catch { /* se reintenta al volver a arrastrar */ }
    finally { this.loadingOlder = false; }
  }

  async setSymbol(sym, tf = this.tf) {
    const tfChanged = tf !== this.tf;
    this.sym = sym; this.tf = tf;
    if (tfChanged) this.chart.applyOptions({ timeScale: { timeVisible: this.intraday } });
    this.data = [];
    this.layer.cancel();
    this.book.set(false);
    this.series.setData([]);
    await this.load();
  }

  // ---- información y leyenda ----
  info() {
    const d = this.data, last = d[d.length - 1], prev = d[d.length - 2];
    if (!last) return null;
    const ref = prev ? prev.close : last.open;
    return { last, price: last.close, change: ((last.close - ref) / ref) * 100, prec: this.prec };
  }
  emitInfo() { const i = this.info(); for (const fn of this.listeners.info) fn(i); }
  on(ev, fn) { this.listeners[ev].add(fn); return () => this.listeners[ev].delete(fn); }

  barAtUtc(utc) {
    const d = this.data;
    let lo = 0, hi = d.length - 1, ans = -1;
    while (lo <= hi) { const mid = (lo + hi) >> 1; if (d[mid].time <= utc) { ans = mid; lo = mid + 1; } else hi = mid - 1; }
    return ans;
  }

  renderLegend(idx) {
    if (!this.showLegend) { this.legendEl.hidden = true; return; }
    const d = this.data;
    const i = idx ?? d.length - 1;
    const b = d[i];
    const t = settings().theme;
    let html = `<div class="lg-title">${esc(shortName(this.sym))} · ${tfLabel(this.tf)} · ${esc(exName(this.sym))}${isStale(this.sym, this.tf) ? ' <span class="down">· sin conexión (datos guardados)</span>' : ""}</div>`;
    if (b) {
      const ref = d[i - 1]?.close ?? b.open;
      const ch = b.close - ref, pct = (ch / ref) * 100;
      const cls = ch >= 0 ? "up" : "down";
      const f = v => fmtPrice(v, this.prec);
      html += `<div class="lg-ohlc">O<b>${f(b.open)}</b> H<b>${f(b.high)}</b> L<b>${f(b.low)}</b> C<b>${f(b.close)}</b> <span class="${cls}">${ch >= 0 ? "+" : ""}${f(ch)} (${fmtPct(pct)})</span></div>`;
      for (const m of settings().mas) {
        if (!m.visible) continue;
        const pts = maSeries(m.type, d.slice(Math.max(0, i - m.period * 4 - 1), i + 1), m.period);
        const v = pts[pts.length - 1];
        html += `<div class="lg-ma" style="color:${m.color}">${m.type} ${m.period} <b>${v && v.time === b.time ? f(v.value) : "—"}</b></div>`;
      }
    }
    this.legendEl.style.color = t.text;
    this.legendEl.innerHTML = html;
  }

  /** Tiempo que falta para que cierre la vela actual, justo debajo de la etiqueta del precio (como TradingView). */
  renderCountdown() {
    const el = this.cdEl, last = this.data[this.data.length - 1];
    if (!el || !this.chart || !last) { if (el) el.hidden = true; return; }
    const now = Date.now() / 1000;
    const end = nextBucket(this.tf, bucketStart(this.tf, now));
    const y = this.series.priceToCoordinate(last.close);
    const w = this.chart.priceScale("right").width();
    const hgt = this.host.clientHeight - this.chart.timeScale().height();
    if (y == null || !w || y < 8 || y > hgt - 26) { el.hidden = true; return; }
    el.textContent = fmtCountdown(end - now);
    el.style.cssText = `top:${Math.round(y + 9)}px;width:${w}px;background:#131722;color:#fff`;
    el.hidden = false;
  }

  // ---- cruz ----
  onMove(p) {
    if (this.syncing) return;
    const inside = p.time != null && p.point;
    this.hovering = !!inside;
    if (!inside) { this.renderLegend(); for (const fn of this.listeners.crosshair) fn(null); return; }
    const utc = this.toUtc(p.time);
    this.renderLegend(this.barAtUtc(utc));
    const price = this.series.coordinateToPrice(p.point.y);
    for (const fn of this.listeners.crosshair) fn({ utc, price });
  }

  showCrosshair(pos) {
    if (!pos) { this.clearCrosshair(); return; }
    const i = this.barAtUtc(pos.utc);
    if (i < 0 || pos.price == null) { this.clearCrosshair(); return; }
    this.syncing = true;
    try { this.chart.setCrosshairPosition(pos.price, this.toChart(this.data[i].time), this.series); }
    finally { setTimeout(() => (this.syncing = false), 0); }
    this.renderLegend(i);
  }

  clearCrosshair() {
    this.syncing = true;
    this.chart.clearCrosshairPosition();
    setTimeout(() => (this.syncing = false), 0);
    this.renderLegend();
  }

  destroy() {
    live.delete(this);
    this.loadSeq++;
    this.unsub?.();
    this.layer?.destroy();
    this.book?.destroy();
    try { this.chart?.remove(); } catch { /* ya eliminado */ }
    this.chart = null;
    this.root.remove();
  }
}
