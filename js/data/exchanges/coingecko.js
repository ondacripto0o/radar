// CoinGecko (API pública gratuita): solo precios diarios del último año. Se usa como historia de
// respaldo cuando la fuente principal no llega tan atrás (p. ej. REDO: GeckoTerminal solo da ~6 meses).
// Las velas son de solo cierre (apertura = máximo = mínimo = cierre).
export default {
  id: "COINGECKO",
  name: "CoinGecko",
  maxLimit: 366,
  maxCandles: 366,
  native: { "1D": "daily" },

  async fetch(info, tf, { end }) {
    const r = await fetch(`https://api.coingecko.com/api/v3/coins/${encodeURIComponent(info.pair.toLowerCase())}/market_chart?vs_currency=usd&days=365&interval=daily`);
    if (r.status === 404) throw new Error("par");
    if (!r.ok) throw new Error("http " + r.status);
    const prices = (await r.json()).prices || [];
    const byDay = new Map();
    for (const [ms, price] of prices) {
      const s = Math.floor(ms / 1000);
      // el precio de las 00:00 UTC es el cierre del día anterior
      const day = Math.floor(s / 86400) * 86400 - (s % 86400 === 0 ? 86400 : 0);
      byDay.set(day, price);
    }
    return [...byDay].sort((a, b) => a[0] - b[0]).filter(([t]) => end == null || t <= end)
      .map(([t, c]) => ({ time: t, open: c, high: c, low: c, close: c, volume: 0 }));
  },
};
