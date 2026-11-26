// Registro de exchanges. Para añadir uno nuevo: crea un archivo con la misma forma
// (id, maxLimit, maxCandles, native, fetch) e impórtalo aquí.
import binance from "./binance.js";
import coinbase from "./coinbase.js";
import gate from "./gate.js";
import gecko from "./geckoterminal.js";
import coingecko from "./coingecko.js";

export const EXCHANGES = Object.fromEntries([binance, coinbase, gate, gecko, coingecko].map(e => [e.id, e]));

export function adapterFor(ex) {
  const a = EXCHANGES[ex];
  if (!a) throw new Error("exchange");
  return a;
}
