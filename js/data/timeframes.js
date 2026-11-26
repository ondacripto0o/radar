// Temporalidades. Minutos en minúscula (m), meses en mayúscula (M), como en TradingView.

export const TFS = [
  { id: "1m", label: "1m", sec: 60 },
  { id: "3m", label: "3m", sec: 180 },
  { id: "5m", label: "5m", sec: 300 },
  { id: "15m", label: "15m", sec: 900 },
  { id: "30m", label: "30m", sec: 1800 },
  { id: "1h", label: "1h", sec: 3600 },
  { id: "2h", label: "2h", sec: 7200 },
  { id: "4h", label: "4h", sec: 14400 },
  { id: "1D", label: "1D", sec: 86400 },
  { id: "1W", label: "1W", sec: 604800, week: true },
  { id: "1M", label: "1M", months: 1 },
  { id: "2M", label: "2M", months: 2 },
  { id: "3M", label: "3M", months: 3 },
  { id: "6M", label: "6M", months: 6 },
  { id: "12M", label: "1A", months: 12 },
];

export const TF = Object.fromEntries(TFS.map(t => [t.id, t]));
export const tfLabel = id => TF[id]?.label ?? id;
export const isIntraday = id => !!TF[id]?.sec && TF[id].sec < 86400;

/** Duración aproximada en segundos (para calcular cuántas velas base hacen falta). */
export const approxSec = id => TF[id].sec ?? TF[id].months * 30.44 * 86400;

const WEEK0 = 4 * 86400; // 5 ene 1970 fue lunes: las semanas empiezan en lunes (UTC)

/** Inicio (UTC, segundos) de la vela de temporalidad `id` que contiene `t`. */
export function bucketStart(id, t) {
  const d = TF[id];
  if (d.months) {
    const dt = new Date(t * 1000);
    const m = dt.getUTCFullYear() * 12 + dt.getUTCMonth();
    const b = m - (m % d.months);
    return Date.UTC(Math.floor(b / 12), b % 12, 1) / 1000;
  }
  if (d.week) return Math.floor((t - WEEK0) / 604800) * 604800 + WEEK0;
  return Math.floor(t / d.sec) * d.sec;
}

/** Inicio de la vela siguiente. */
export function nextBucket(id, start) {
  const d = TF[id];
  if (d.months) {
    const dt = new Date(start * 1000);
    return Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth() + d.months, 1) / 1000;
  }
  return start + d.sec;
}
