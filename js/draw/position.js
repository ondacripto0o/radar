// Cálculos de la posición larga/corta: R:R, %, cantidad y lo que arriesgas o ganas en USD y BTC.
import { getCandles } from "../data/candles.js";

let btc = { price: null, at: 0 };

/** Precio de BTC en USD (para pasar importes a BTC). Se actualiza en segundo plano. */
export function btcUsd() {
  if (Date.now() - btc.at > 60000) {
    btc.at = Date.now();
    getCandles("BINANCE:BTCUSDT", "1D", { bars: 2, maxAge: 60000 })
      .then(d => { btc.price = d[d.length - 1].close; })
      .catch(() => { btc.at = 0; });
  }
  return btc.price;
}

const roundStep = (v, step, mode = "round") => {
  if (!step) return v;
  const n = Math[mode](v / step + 1e-9) * step;
  return +n.toFixed(Math.max(0, -Math.floor(Math.log10(step)) + 2));
};

/**
 * points: [entrada {t,p}, TP1 {t2,p}, stop {t2,p}, TP2 {t2,p} (opcional)]
 * account: { ccy, usd, btc, riskMode: "usd"|"pct", riskUsd, riskPct, qtyStep, tp1Share }
 * d.trade.qty: cantidad que pusiste de verdad (opcional; si no, se calcula y se redondea al paso)
 */
export function positionStats(d, account, btcPrice) {
  const [e, tg, st, tg2] = d.points;
  const entry = e.p, target = tg.p, stop = st.p, target2 = tg2?.p ?? null;
  const long = d.type === "long";
  const dir = long ? 1 : -1;
  const riskUnit = Math.abs(entry - stop);
  const okTarget = p => (long ? p > entry : p < entry);
  const valid = riskUnit > 0 && okTarget(target) && (target2 == null || okTarget(target2)) && (long ? stop < entry : stop > entry);
  const rr = riskUnit > 0 ? Math.abs(target - entry) / riskUnit : 0;
  const rr2 = target2 != null && riskUnit > 0 ? Math.abs(target2 - entry) / riskUnit : null;
  const targetPct = ((target - entry) / entry) * 100;
  const target2Pct = target2 != null ? ((target2 - entry) / entry) * 100 : null;
  const stopPct = ((stop - entry) / entry) * 100;

  const acc = account || {};
  const bp = btcPrice || null;
  const toBtc = v => (v != null && bp ? v / bp : null);
  const accountUsd = acc.ccy === "BTC" ? (bp ? acc.btc * bp : null) : acc.usd;
  const plannedRisk = acc.riskMode === "pct" ? (accountUsd != null ? (accountUsd * acc.riskPct) / 100 : null) : acc.riskUsd;
  const step = +acc.qtyStep || 0;
  const qtyExact = plannedRisk != null && riskUnit > 0 ? plannedRisk / riskUnit : null;
  const qtyDown = qtyExact != null ? roundStep(qtyExact, step, "floor") : null;
  const qtyUp = qtyExact != null ? roundStep(qtyExact, step, "ceil") : null;
  const manual = +d.trade?.qty || 0;
  const qty = manual || (qtyExact != null ? roundStep(qtyExact, step, "round") : null);

  // reparto: tp1Share % se cierra en TP1 y el resto en TP2
  const share = target2 != null ? Math.min(100, Math.max(0, acc.tp1Share ?? 50)) / 100 : 1;
  const gainUnit = share * dir * (target - entry) + (target2 != null ? (1 - share) * dir * (target2 - entry) : 0);
  const riskUsd = qty != null ? qty * riskUnit : null;
  const rewardUsd = qty != null ? qty * gainUnit : null;
  const reward1Usd = qty != null ? qty * share * Math.abs(target - entry) : null;
  const reward2Usd = qty != null && target2 != null ? qty * (1 - share) * Math.abs(target2 - entry) : null;
  const positionUsd = qty != null ? qty * entry : null;
  return {
    long, entry, target, target2, stop, valid, rr, rr2, rrAvg: riskUnit > 0 ? gainUnit / riskUnit : 0,
    targetPct, target2Pct, stopPct, share,
    accountUsd, accountBtc: acc.ccy === "BTC" ? acc.btc : toBtc(accountUsd),
    plannedRisk, qtyExact, qtyDown, qtyUp, step, manual: !!manual,
    riskDown: qtyDown != null ? qtyDown * riskUnit : null, riskUp: qtyUp != null ? qtyUp * riskUnit : null,
    riskUsd, rewardUsd, reward1Usd, reward2Usd, riskBtc: toBtc(riskUsd), rewardBtc: toBtc(rewardUsd),
    riskPctAccount: riskUsd != null && accountUsd ? (riskUsd / accountUsd) * 100 : null,
    qty, positionUsd, positionBtc: toBtc(positionUsd),
    leverage: positionUsd != null && accountUsd ? positionUsd / accountUsd : null,
  };
}

export const fmtUsd = v => (v == null || !isFinite(v) ? "—" : (v < 0 ? "-$" : "$") + Math.abs(v).toLocaleString("en-US", { maximumFractionDigits: Math.abs(v) >= 100 ? 0 : 2 }));
export const fmtBtc = v => (v == null || !isFinite(v) ? "—" : "₿" + v.toFixed(Math.abs(v) >= 1 ? 4 : 6));
export const fmtQty = v => (v == null || !isFinite(v) ? "—" : v >= 100 ? v.toLocaleString("en-US", { maximumFractionDigits: 0 }) : v >= 1 ? v.toFixed(3) : v.toPrecision(3));
