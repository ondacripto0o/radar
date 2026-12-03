// Indicador «Libro»: bandas horizontales a la derecha del gráfico con el dinero esperando a cada precio.
// Verde agua = compras esperando (debajo del precio) · salmón = ventas esperando (encima). Muy transparentes.
import { watchBook } from "../data/orderbook.js";

const BID = "38,166,154", ASK = "255,112,67";
const ROW = 3;          // alto de cada banda (px)
const MAXW = 0.24;      // la banda más grande ocupa como mucho el 24 % del ancho
const BIN = 0.0005;     // las órdenes se agrupan en tramos de 0,05 % del precio

const fmtUsd = v => (v >= 1e9 ? (v / 1e9).toFixed(1) + "B" : v >= 1e6 ? (v / 1e6).toFixed(1) + "M" : (v / 1e3).toFixed(0) + "K");

export class BookLayer {
  constructor(view) {
    this.view = view;
    this.bins = null;
    this.info = null;
    this.off = null;
    const self = this;
    this.prim = {
      attached({ requestUpdate }) { self.requestUpdate = requestUpdate; },
      detached() { self.requestUpdate = null; },
      updateAllViews() {},
      paneViews: () => [{ zOrder: () => "bottom", renderer: () => ({ draw: t => self.draw(t) }) }],
    };
    view.series.attachPrimitive(this.prim);
  }

  /** Activa o desactiva el indicador para el símbolo actual. */
  set(on) {
    const key = on ? this.view.sym : null;
    if (key === this.key) return;
    this.off?.(); this.off = null; this.bins = null; this.info = null; this.key = key;
    if (on) this.off = watchBook(this.view.sym, b => this.onBook(b));
    this.requestUpdate?.();
  }

  onBook(b) {
    if (!b || !b.mid) { this.bins = null; this.info = b ? { none: true } : { dex: true }; this.requestUpdate?.(); return; }
    // agrupa en tramos de precio (así se pinta rápido aunque haya decenas de miles de órdenes)
    const step = b.mid * BIN, m = new Map();
    for (const [p, usd, s] of b.levels) {
      const k = s + Math.round(p / step);
      const e = m.get(k);
      if (e) e.usd += usd; else m.set(k, { p: Math.round(p / step) * step, usd, s });
    }
    this.bins = [...m.values()];
    this.info = { sources: b.sources, at: b.at, mid: b.mid };
    this.requestUpdate?.();
  }

  draw(target) {
    if (!this.key || !this.info) return;
    const series = this.view.series;
    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
      const W = mediaSize.width, H = mediaSize.height;
      ctx.save();
      ctx.font = "500 10px Archivo, system-ui, sans-serif";
      ctx.textAlign = "right"; ctx.textBaseline = "bottom";
      if (!this.bins) {
        ctx.fillStyle = "rgba(19,23,34,.5)";
        ctx.fillText(this.info.dex ? "Libro: no disponible para tokens de DEX" : "Libro: sin datos para este par", W - 6, H - 4);
        ctx.restore(); return;
      }
      // suma por filas de píxeles
      const rowsB = new Map(), rowsA = new Map();
      for (const b of this.bins) {
        const y = series.priceToCoordinate(b.p);
        if (y == null || y < 0 || y > H) continue;
        const r = Math.floor(y / ROW), map = b.s === "b" ? rowsB : rowsA;
        map.set(r, (map.get(r) || 0) + b.usd);
      }
      // justo en el precio siempre hay muchísimo (es donde opera todo el mundo): esa zona no cuenta
      // para la escala, así las paredes de más lejos se ven
      const yMid = series.priceToCoordinate(this.info.mid), near = r => yMid != null && Math.abs(r * ROW + ROW / 2 - yMid) < 8;
      const vals = [...rowsB, ...rowsA].filter(([r]) => !near(r)).map(([, v]) => v).sort((a, b) => a - b);
      const max = vals.length ? vals[Math.floor(vals.length * 0.97)] || vals[vals.length - 1] : 0;
      if (max > 0) {
        const kOf = v => Math.sqrt(Math.min(1, v / max));
        const paint = (map, rgb) => {
          for (const [r, v] of map) {
            const k = kOf(v), w = Math.max(1, k * W * MAXW);
            ctx.fillStyle = `rgba(${rgb},${(0.05 + 0.22 * k).toFixed(3)})`;
            ctx.fillRect(W - w, r * ROW, w, ROW - 0.5);
          }
        };
        paint(rowsB, BID); paint(rowsA, ASK);
        // cifra en las 2 paredes más grandes de cada lado (fuera de la zona del precio)
        const tops = map => [...map].filter(([r]) => !near(r)).sort((a, b) => b[1] - a[1]).slice(0, 2);
        ctx.textBaseline = "middle";
        for (const [map, rgb] of [[rowsB, BID], [rowsA, ASK]]) {
          for (const [r, v] of tops(map)) {
            const w = kOf(v) * W * MAXW;
            ctx.fillStyle = `rgba(${rgb},.95)`;
            ctx.fillText("$" + fmtUsd(v), W - w - 4, r * ROW + ROW / 2);
          }
        }
      }
      ctx.textBaseline = "bottom";
      ctx.fillStyle = "rgba(19,23,34,.45)";
      ctx.fillText(`Libro · ${this.info.sources.length} fuentes`, W - 6, H - 4);
      ctx.restore();
    });
  }

  destroy() { this.off?.(); this.off = null; try { this.view.series.detachPrimitive(this.prim); } catch { /* ya eliminado */ } }
}
