// Medias móviles sobre el cierre.

export function sma(data, n) {
  const out = [];
  let s = 0;
  for (let i = 0; i < data.length; i++) {
    s += data[i].close;
    if (i >= n) s -= data[i - n].close;
    if (i >= n - 1) out.push({ time: data[i].time, value: s / n });
  }
  return out;
}

export function ema(data, n) {
  const out = [];
  if (data.length < n) return out;
  const k = 2 / (n + 1);
  let e = 0;
  for (let i = 0; i < n; i++) e += data[i].close;
  e /= n;
  out.push({ time: data[n - 1].time, value: e });
  for (let i = n; i < data.length; i++) {
    e = data[i].close * k + e * (1 - k);
    out.push({ time: data[i].time, value: e });
  }
  return out;
}

export const maSeries = (type, data, n) => (type === "EMA" ? ema(data, n) : sma(data, n));
