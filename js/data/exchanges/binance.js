// Binance spot (API pública). data-api.binance.vision primero y api.binance.com de respaldo.
const HOSTS = ["https://data-api.binance.vision", "https://api.binance.com"];

export default {
  id: "BINANCE",
  name: "Binance",
  maxLimit: 1000,
  maxCandles: 5000,
  native: { "1m": "1m", "3m": "3m", "5m": "5m", "15m": "15m", "30m": "30m", "1h": "1h", "2h": "2h", "4h": "4h", "1D": "1d", "1W": "1w", "1M": "1M" },

  async fetch(info, tf, { limit, end }) {
    const qs = `symbol=${info.pair}&interval=${this.native[tf]}&limit=${limit}` + (end ? `&endTime=${end * 1000 + 999}` : "");
    let lastErr;
    for (const h of HOSTS) {
      try {
        const r = await fetch(`${h}/api/v3/klines?${qs}`);
        if (r.status === 400) throw new Error("par");
        if (!r.ok) throw new Error("http " + r.status);
        const d = await r.json();
        return d.map(k => ({ time: Math.floor(k[0] / 1000), open: +k[1], high: +k[2], low: +k[3], close: +k[4], volume: +k[5] }));
      } catch (e) { lastErr = e; if (e.message === "par") break; }
    }
    throw lastErr;
  },
};
