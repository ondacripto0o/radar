// Gate.io (API pública, permite peticiones desde el navegador). Para BRETT y BERT.
export default {
  id: "GATE",
  name: "Gate",
  maxLimit: 1000,
  maxCandles: 3000,
  native: { "1m": "1m", "5m": "5m", "15m": "15m", "30m": "30m", "1h": "1h", "4h": "4h", "1D": "1d" },

  async fetch(info, tf, { limit, end }) {
    const pair = `${info.base}_${info.quote}`;
    const r = await fetch(`https://api.gateio.ws/api/v4/spot/candlesticks?currency_pair=${pair}&interval=${this.native[tf]}&limit=${limit}` + (end ? `&to=${end}` : ""));
    if (r.status === 400 || r.status === 404) throw new Error("par");
    if (!r.ok) throw new Error("http " + r.status);
    const d = await r.json();
    // [time, volumen en USDT, close, high, low, open, volumen base, cerrada]
    return d.map(k => ({ time: +k[0], open: +k[5], high: +k[3], low: +k[4], close: +k[2], volume: +k[6] }));
  },
};
