// GeckoTerminal (API pública de pools de DEX). Para tokens que solo existen en un DEX, como REDO en TON.
// Límite: unas 30 peticiones por minuto, así que se usa con moderación.
export default {
  id: "GECKO",
  name: "GeckoTerminal",
  maxLimit: 1000,
  maxCandles: 2000,
  pollEvery: 60, // segundos entre actualizaciones
  native: { "1m": ["minute", 1], "5m": ["minute", 5], "15m": ["minute", 15], "1h": ["hour", 1], "4h": ["hour", 4], "1D": ["day", 1] },

  async fetch(info, tf, { limit, end }) {
    const [unit, agg] = this.native[tf];
    const r = await fetch(`https://api.geckoterminal.com/api/v2/networks/${info.network}/pools/${info.pool}/ohlcv/${unit}?aggregate=${agg}&limit=${limit}&currency=usd` + (end ? `&before_timestamp=${end + 1}` : ""));
    if (r.status === 404) throw new Error("par");
    if (!r.ok) throw new Error("http " + r.status);
    const d = await r.json();
    const rows = d?.data?.attributes?.ohlcv_list || [];
    return rows.map(([t, o, hi, lo, c, v]) => ({ time: t, open: o, high: hi, low: lo, close: c, volume: v })).reverse();
  },
};
