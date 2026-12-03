// Dibujo en el canvas, asas (handles) y detección de toque de cada tipo.
// G = geometría del gráfico: G.x(t), G.y(p), G.w, G.h, G.fmt(p)
import { DASHES, FIB_LEVELS, FIB_COLORS } from "./model.js";
import { fmtPct } from "../core/util.js";
import { fmtUsd } from "./position.js";

const alpha = (hex, a) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
};

/** Puntos de las asas para arrastrar. */
export function handlePoints(d, G) {
  const P = d.points;
  switch (d.type) {
    case "hline": return [{ x: G.w / 2, y: G.y(P[0].p) }];
    case "vline": return [{ x: G.x(P[0].t), y: G.h / 2 }];
    case "hray": case "text": return [{ x: G.x(P[0].t), y: G.y(P[0].p) }];
    case "rect": {
      const x0 = G.x(P[0].t), x1 = G.x(P[1].t), y0 = G.y(P[0].p), y1 = G.y(P[1].p);
      return [{ x: x0, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }, { x: x1, y: y0 }];
    }
    case "long": case "short": {
      const x0 = G.x(P[0].t), x1 = G.x(P[1].t);
      const hs = [{ x: x0, y: G.y(P[0].p) }, { x: x1, y: G.y(P[1].p) }, { x: x1, y: G.y(P[2].p) }, { x: x1, y: G.y(P[0].p) }];
      if (P[3]) hs.push({ x: x1, y: G.y(P[3].p) });
      return hs;
    }
    default: return P.map(p => ({ x: G.x(p.t), y: G.y(p.p) }));
  }
}

/** Aplica el arrastre de un asa k al punto (t, p). Modifica d. */
export function applyHandle(d, k, t, p) {
  const P = d.points;
  switch (d.type) {
    case "hline": P[0].p = p; break;
    case "vline": P[0].t = t; break;
    case "rect":
      if (k === 0) P[0] = { t, p };
      else if (k === 1) P[1] = { t, p };
      else if (k === 2) { P[0].t = t; P[1].p = p; }
      else { P[1].t = t; P[0].p = p; }
      break;
    case "long": case "short":
      if (k === 0) { P[0] = { t: Math.min(t, P[1].t - 1), p }; }
      else {
        const t2 = Math.max(t, P[0].t + 1);
        for (const q of P.slice(1)) q.t = t2;
        if (k === 1) P[1].p = p;
        if (k === 2) P[2].p = p;
        if (k === 4 && P[3]) P[3].p = p;
      }
      break;
    default: P[k] = { t, p };
  }
}

function lineTo(ctx, x0, y0, x1, y1) { ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke(); }

/** Extiende el segmento (x0,y0)→(x1,y1) hasta el borde del panel. */
function extend(x0, y0, x1, y1, W, H) {
  const dx = x1 - x0, dy = y1 - y0;
  if (!dx && !dy) return [x1, y1];
  let tmax = Infinity;
  if (dx > 0) tmax = Math.min(tmax, (W - x0) / dx); else if (dx < 0) tmax = Math.min(tmax, -x0 / dx);
  if (dy > 0) tmax = Math.min(tmax, (H - y0) / dy); else if (dy < 0) tmax = Math.min(tmax, -y0 / dy);
  if (!isFinite(tmax)) tmax = 1;
  return [x0 + dx * Math.max(tmax, 1), y0 + dy * Math.max(tmax, 1)];
}

function label(ctx, text, x, y, bg, fg = "#fff", align = "center") {
  ctx.font = "600 11px Archivo, system-ui, sans-serif";
  const w = ctx.measureText(text).width + 12, h = 18;
  const left = align === "center" ? x - w / 2 : align === "right" ? x - w : x;
  ctx.fillStyle = bg;
  ctx.beginPath(); ctx.roundRect(left, y - h / 2, w, h, 4); ctx.fill();
  ctx.fillStyle = fg; ctx.textBaseline = "middle"; ctx.textAlign = "left";
  ctx.fillText(text, left + 6, y + 0.5);
}

export function textBox(ctx, d) {
  const fs = d.style.fontSize || 14;
  ctx.font = `500 ${fs}px Archivo, system-ui, sans-serif`;
  const lines = String(d.text || "Texto").split("\n");
  const w = Math.max(...lines.map(l => ctx.measureText(l).width));
  return { w, h: lines.length * fs * 1.25, lines, fs };
}

export function drawOne(ctx, d, G, { selected, stats }) {
  const s = d.style;
  ctx.save();
  ctx.strokeStyle = s.color;
  ctx.lineWidth = s.width;
  ctx.setLineDash(DASHES[s.dash] || []);
  const P = d.points;
  switch (d.type) {
    case "hline": { const y = G.y(P[0].p); lineTo(ctx, 0, y, G.w, y); if (d.text) { ctx.fillStyle = s.color; ctx.font = "500 11px Archivo, sans-serif"; ctx.textBaseline = "bottom"; ctx.fillText(d.text, 6, y - 3); } break; }
    case "hray": { const x = G.x(P[0].t), y = G.y(P[0].p); lineTo(ctx, x, y, G.w, y); if (d.text) { ctx.fillStyle = s.color; ctx.font = "500 11px Archivo, sans-serif"; ctx.textBaseline = "bottom"; ctx.fillText(d.text, x + 4, y - 3); } break; }
    case "vline": { const x = G.x(P[0].t); lineTo(ctx, x, 0, x, G.h); break; }
    case "trend": lineTo(ctx, G.x(P[0].t), G.y(P[0].p), G.x(P[1].t), G.y(P[1].p)); break;
    case "ray": { const x0 = G.x(P[0].t), y0 = G.y(P[0].p); const [x1, y1] = extend(x0, y0, G.x(P[1].t), G.y(P[1].p), G.w, G.h); lineTo(ctx, x0, y0, x1, y1); break; }
    case "arrow": {
      const x0 = G.x(P[0].t), y0 = G.y(P[0].p), x1 = G.x(P[1].t), y1 = G.y(P[1].p);
      lineTo(ctx, x0, y0, x1, y1);
      const a = Math.atan2(y1 - y0, x1 - x0), L = 8 + s.width * 3;
      ctx.setLineDash([]);
      ctx.fillStyle = s.color;
      ctx.beginPath(); ctx.moveTo(x1, y1);
      ctx.lineTo(x1 - L * Math.cos(a - 0.45), y1 - L * Math.sin(a - 0.45));
      ctx.lineTo(x1 - L * Math.cos(a + 0.45), y1 - L * Math.sin(a + 0.45));
      ctx.closePath(); ctx.fill();
      break;
    }
    case "rect": {
      const x0 = G.x(P[0].t), y0 = G.y(P[0].p), x1 = G.x(P[1].t), y1 = G.y(P[1].p);
      ctx.fillStyle = alpha(s.color, s.fill ?? 0.15);
      ctx.fillRect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0));
      ctx.strokeRect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0));
      break;
    }
    case "fib": {
      const x0 = G.x(P[0].t), x1 = G.x(P[1].t), xl = Math.min(x0, x1), xr = Math.max(x0, x1);
      const p0 = P[0].p, p1 = P[1].p;
      let prevY = null;
      FIB_LEVELS.forEach((lv, i) => {
        const price = p1 + (p0 - p1) * lv, y = G.y(price);
        const c = FIB_COLORS[i];
        if (prevY != null) { ctx.fillStyle = alpha(c, 0.1); ctx.fillRect(xl, Math.min(prevY, y), xr - xl, Math.abs(y - prevY)); }
        ctx.strokeStyle = c; lineTo(ctx, xl, y, xr, y);
        ctx.fillStyle = c; ctx.font = "500 11px Archivo, sans-serif"; ctx.textBaseline = "bottom"; ctx.textAlign = "right";
        ctx.fillText(`${lv} (${G.fmt(price)})`, xl - 4, y + 5);
        prevY = y;
      });
      ctx.setLineDash([4, 4]); ctx.strokeStyle = alpha("#787B86", 0.8);
      lineTo(ctx, x0, G.y(p0), x1, G.y(p1));
      break;
    }
    case "long": case "short": drawPosition(ctx, d, G, stats, selected); break;
    case "text": {
      const x = G.x(P[0].t), y = G.y(P[0].p);
      const { lines, fs } = textBox(ctx, d);
      ctx.fillStyle = s.color; ctx.textBaseline = "top"; ctx.textAlign = "left";
      lines.forEach((l, i) => ctx.fillText(l, x, y + i * fs * 1.25));
      break;
    }
  }
  ctx.restore();
}

export const POS_FILL = 0.07; // relleno muy suave de las zonas

function drawPosition(ctx, d, G, st, selected) {
  const P = d.points;
  const x0 = G.x(P[0].t), x1 = G.x(P[1].t), w = Math.max(1, x1 - x0);
  const ye = G.y(P[0].p), yt = G.y(P[1].p), ys = G.y(P[2].p), yt2 = P[3] ? G.y(P[3].p) : null;
  const yFar = yt2 == null ? yt : (Math.abs(yt2 - ye) > Math.abs(yt - ye) ? yt2 : yt);
  const green = "#089981", red = "#F23645";
  const fill = selected ? POS_FILL * 2 : POS_FILL;
  ctx.setLineDash([]);
  ctx.fillStyle = alpha(green, fill); ctx.fillRect(x0, Math.min(ye, yFar), w, Math.abs(yFar - ye));
  ctx.fillStyle = alpha(red, fill); ctx.fillRect(x0, Math.min(ye, ys), w, Math.abs(ys - ye));
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = green; lineTo(ctx, x0, yt, x1, yt);
  if (yt2 != null) lineTo(ctx, x0, yt2, x1, yt2);
  ctx.strokeStyle = red; lineTo(ctx, x0, ys, x1, ys);
  ctx.lineWidth = 1; ctx.setLineDash([4, 3]); ctx.strokeStyle = "#131722"; lineTo(ctx, x0, ye, x1, ye); ctx.setLineDash([]);

  if (st) {
    const cx = x0 + w / 2;
    const out = st.long ? -1 : 1; // hacia fuera de la caja (arriba en largas)
    const tp1Txt = `${yt2 != null ? "TP1" : "Objetivo"} ${G.fmt(st.target)} (${fmtPct(st.targetPct)}) · R ${st.rr.toFixed(2)} · ${fmtUsd(st.reward1Usd)}`;
    if (yt2 != null) {
      const tp1Out = Math.abs(yt - ye) > Math.abs(yt2 - ye);
      label(ctx, tp1Txt, cx, yt + (tp1Out ? out : -out) * 11, green);
      label(ctx, `TP2 ${G.fmt(st.target2)} (${fmtPct(st.target2Pct)}) · R ${st.rr2.toFixed(2)} · ${fmtUsd(st.reward2Usd)}`, cx, yt2 + (tp1Out ? -out : out) * 11, green);
    } else label(ctx, tp1Txt, cx, yt + out * 11, green);
    label(ctx, `SL ${G.fmt(st.stop)} (${fmtPct(st.stopPct)}) · ${fmtUsd(st.riskUsd != null ? -st.riskUsd : null)}`, cx, ys - out * 11, red);
    if (selected || !st.valid) {
      const txt = `${st.long ? "Larga" : "Corta"} · ${fmtUsd(st.positionUsd)} (${st.qty != null ? +st.qty.toPrecision(4) : "—"} u.)` + (st.valid ? "" : " · revisa niveles");
      label(ctx, txt, cx, ye - out * 11, st.valid ? "#131722" : "#B71C1C");
    }
    const res = d.trade?.result;
    if (res || d.trade?.checkinId) {
      const t = res ? ({ win: "✓ Ganado", loss: "✗ Perdido", be: "= BE" })[res] + (d.trade.pnl != null ? ` ${fmtUsd(d.trade.pnl)}` : "") : "✓ check-in";
      label(ctx, t, x0, ye + out * 11, res === "loss" ? red : res === "win" ? green : "#2962FF", "#fff", "right");
    }
  }
  // nota del trade, como el texto que pones en TradingView
  const note = d.trade?.note;
  if (note) {
    ctx.fillStyle = "#4A5B6E";
    ctx.font = "500 12px Archivo, system-ui, sans-serif";
    ctx.textAlign = "left"; ctx.textBaseline = "top";
    const yb = Math.max(ye, ys, yt, yt2 ?? -Infinity) + 18;
    String(note).split("\n").forEach((l, i) => ctx.fillText(l, x0, yb + i * 15));
  }
}

export function drawHandles(ctx, d, G, touch) {
  const r = touch ? 7 : 5;
  ctx.save();
  ctx.setLineDash([]);
  for (const h of handlePoints(d, G)) {
    ctx.beginPath(); ctx.arc(h.x, h.y, r, 0, Math.PI * 2);
    ctx.fillStyle = "#fff"; ctx.fill();
    ctx.lineWidth = 2; ctx.strokeStyle = d.locked ? "#787B86" : "#2962FF"; ctx.stroke();
  }
  ctx.restore();
}

// ---- detección de toque ----
function distSeg(px, py, x0, y0, x1, y1) {
  const dx = x1 - x0, dy = y1 - y0, L = dx * dx + dy * dy;
  let t = L ? ((px - x0) * dx + (py - y0) * dy) / L : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (x0 + t * dx), py - (y0 + t * dy));
}

export function hitBody(ctx, d, G, x, y, tol) {
  const P = d.points;
  switch (d.type) {
    case "hline": return Math.abs(y - G.y(P[0].p)) <= tol;
    case "hray": return x >= G.x(P[0].t) - tol && Math.abs(y - G.y(P[0].p)) <= tol;
    case "vline": return Math.abs(x - G.x(P[0].t)) <= tol;
    case "trend": case "arrow": return distSeg(x, y, G.x(P[0].t), G.y(P[0].p), G.x(P[1].t), G.y(P[1].p)) <= tol;
    case "ray": { const x0 = G.x(P[0].t), y0 = G.y(P[0].p); const [x1, y1] = extend(x0, y0, G.x(P[1].t), G.y(P[1].p), G.w, G.h); return distSeg(x, y, x0, y0, x1, y1) <= tol; }
    case "rect": case "fib": {
      const xs = [G.x(P[0].t), G.x(P[1].t)], ys = [G.y(P[0].p), G.y(P[1].p)];
      return x >= Math.min(...xs) - tol && x <= Math.max(...xs) + tol && y >= Math.min(...ys) - tol && y <= Math.max(...ys) + tol;
    }
    case "long": case "short": {
      const ys = P.slice(1).map(q => G.y(q.p));
      return x >= G.x(P[0].t) - tol && x <= G.x(P[1].t) + tol && y >= Math.min(...ys) - tol && y <= Math.max(...ys) + tol;
    }
    case "text": {
      const { w, h } = textBox(ctx, d), x0 = G.x(P[0].t), y0 = G.y(P[0].p);
      return x >= x0 - tol && x <= x0 + w + tol && y >= y0 - tol && y <= y0 + h + tol;
    }
  }
  return false;
}
