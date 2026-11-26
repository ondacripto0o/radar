// Coinbase Exchange (API pública). Solo tiene velas de 1m, 5m, 15m, 1h, 6h y 1D:
// el resto se construye agregando (ver candles.js).
export default {
  id: "COINBASE",
  name: "Coinbase",
  maxLimit: 300,
  maxCandles: 6000,
  gapsPossible: true, // puede devolver menos velas sin haber llegado al inicio
  native: { "1m": 60, "5m": 300, "15m": 900, "1h": 3600, "1D": 86400 },

  async fetch(info, tf, { limit, end }) {
    const gran = this.native[tf];
    const product = `${info.base}-${info.quote}`;
    end ??= Math.floor(Date.now() / 1000);
    const start = end - (limit - 1) * gran;
    const r = await fetch(`https://api.exchange.coinbase.com/products/${product}/candles?granularity=${gran}&start=${new Date(start * 1000).toISOString()}&end=${new Date(end * 1000).toISOString()}`);
    if (r.status === 404 || r.status === 400) throw new Error("par");
    if (!r.ok) throw new Error("http " + r.status);
    const d = await r.json();
    // [time, low, high, open, close, volume], de más nueva a más antigua
    return d.map(([t, low, high, open, close, volume]) => ({ time: t, open, high, low, close, volume })).reverse();
  },
};
