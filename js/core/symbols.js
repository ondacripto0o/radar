// Símbolos con formato EXCHANGE:PAR.
//   BINANCE:ETHUSDT · COINBASE:BTCUSD · GATE:BRETTUSDT
//   GECKO:REDO@ton:EQBCwe...  (token de DEX: nombre@red:dirección-del-pool)

const QUOTE_RE = /^(.+?)(USDT|USDC|FDUSD|USD|EUR|GBP|BTC|ETH|TRY)$/;

export const EXCHANGE_NAMES = { BINANCE: "Binance", COINBASE: "Coinbase", GATE: "Gate", GECKO: "GeckoTerminal", COINGECKO: "CoinGecko" };

/** Nombres a mostrar cuando el ticker del exchange no es el que usas tú. */
export const DISPLAY_NAMES = { "BINANCE:RONINUSDT": "RON" };

export function normalizeSym(t) {
  t = String(t ?? "").trim();
  if (!t) return "";
  if (/^gecko:/i.test(t)) {
    const rest = t.slice(6);
    const [name, loc = ""] = rest.split("@");
    return `GECKO:${name.toUpperCase().replace(/[^A-Z0-9]/g, "")}@${loc.replace(/\s/g, "")}`;
  }
  t = t.toUpperCase().replace(/[^A-Z0-9:]/g, "").replace(/^CB:/, "COINBASE:");
  if (!t.includes(":")) t = "BINANCE:" + t;
  return t;
}

export function parseSym(sym) {
  const i = sym.indexOf(":");
  const ex = sym.slice(0, i), pair = sym.slice(i + 1);
  if (ex === "GECKO") {
    const [name, loc = ""] = pair.split("@");
    const j = loc.indexOf(":");
    return { ex, pair, base: name, quote: "USD", network: loc.slice(0, j), pool: loc.slice(j + 1) };
  }
  const m = pair.match(QUOTE_RE);
  return { ex, pair, base: m ? m[1] : pair, quote: m ? m[2] : "" };
}

/** Ticker como en TradingView: GRAMUSDT, BTCUSD. Para DEX, el nombre del token. */
export function shortName(sym) {
  const { ex, pair, base } = parseSym(sym);
  return ex === "GECKO" ? base : pair;
}

export function baseName(sym) {
  return DISPLAY_NAMES[sym] || parseSym(sym).base;
}

export function exName(sym) {
  const ex = sym.slice(0, sym.indexOf(":"));
  return EXCHANGE_NAMES[ex] || ex;
}

/** Nombre de archivo seguro para un símbolo (lo usan los dibujos). */
export const fileKey = sym => sym.replace(/[^A-Za-z0-9]+/g, "_");
