// Noticias de tu cartera. Lo ejecuta una GitHub Action gratis cada 3 horas en tu repo privado radar-data.
// Lee feeds RSS públicos, se queda con las noticias que mencionan tus monedas (por nombre completo y
// por ticker en mayúsculas, para evitar falsos positivos), marca las importantes y guarda news.json.
// Sin dependencias: Node 20+.
import { readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";

export const FEEDS = [
  ["CoinDesk", "https://www.coindesk.com/arc/outboundfeeds/rss/"],
  ["Cointelegraph", "https://cointelegraph.com/rss"],
  ["Decrypt", "https://decrypt.co/feed"],
  ["The Block", "https://www.theblock.co/rss.xml"],
  ["Bitcoin Magazine", "https://bitcoinmagazine.com/.rss/full/"],
  ["BeInCrypto", "https://beincrypto.com/feed/"],
  ["CryptoPotato", "https://cryptopotato.com/feed/"],
  ["NewsBTC", "https://www.newsbtc.com/feed/"],
  ["U.Today", "https://u.today/rss"],
];

// Nombres completos (no distinguen mayúsculas) y tickers (solo en MAYÚSCULAS, como palabra suelta o con $).
// Un ticker que también es una palabra normal (LINK, SAND, CAKE…) solo cuenta en mayúsculas.
export const COINS = {
  BTC: { names: ["Bitcoin"], tickers: ["BTC"] },
  ETH: { names: ["Ethereum", "Ether"], tickers: ["ETH"] },
  SOL: { names: ["Solana"], tickers: ["SOL"] },
  LINK: { names: ["Chainlink"], tickers: ["LINK"] },
  SAND: { names: ["The Sandbox"], tickers: ["SAND"] },
  RON: { names: ["Ronin Network", "Ronin chain", "Ronin bridge", "Ronin"], tickers: ["RON"] },
  CAKE: { names: ["PancakeSwap"], tickers: ["CAKE"] },
  AXS: { names: ["Axie Infinity", "Sky Mavis"], tickers: ["AXS"] },
  THETA: { names: ["Theta Network", "Theta Labs"], tickers: ["THETA"] },
  BRETT: { names: ["Based Brett", "Brett memecoin", "Brett token"], tickers: ["BRETT"] },
  REDO: { names: ["Resistance Dog"], tickers: ["REDO"] },
  // "BERT" a secas también es un modelo de IA de Google: solo cuenta con $ o junto a token/memecoin
  BERT: { names: ["Bertram the Pomeranian", "Bert memecoin", "$BERT", "BERT token", "BERT price", "BERT memecoin"], tickers: [] },
  GRAM: { names: ["Toncoin", "The Open Network", "TON blockchain", "TON network", "Gram token"], tickers: ["GRAM", "TON"] },
  AVAX: { names: ["Avalanche"], tickers: ["AVAX"] },
  HBAR: { names: ["Hedera"], tickers: ["HBAR"] },
  DOGE: { names: ["Dogecoin"], tickers: ["DOGE"] },
  XLM: { names: ["Stellar"], tickers: ["XLM"] },
  XRP: { names: ["Ripple"], tickers: ["XRP"] },
};

// Noticias importantes: hack/exploit, listing/delisting, desbloqueo de tokens, rebrand, ETF,
// regulación, actualización de red y alianzas grandes.
export const IMPORTANT = [
  ["hack", /\b(hack(ed|er|ers)?|exploit(ed)?|breach|drain(ed)?|stolen|theft|attack(ed)?|vulnerabilit)/i],
  ["listing", /\b(de-?list(s|ed|ing)?|list(s|ed|ing)? on|to list|will list|listing)\b/i],
  ["unlock", /\b(token unlock|unlock(s|ed|ing)?|vesting|cliff)\b/i],
  ["rebrand", /\b(rebrand(s|ed|ing)?|renam(e|es|ed|ing)|ticker change|token swap|migration)\b/i],
  ["etf", /\bETFs?\b/],
  ["regulación", /\b(SEC|CFTC|MiCA|regulat(or|ors|ion|ory)|lawsuit|sued|court|ban(s|ned)?|sanction(s|ed)?|enforcement)\b/],
  ["red", /\b(upgrade|hard ?fork|mainnet|network update|testnet launch|halving|outage|halt(s|ed)?)\b/i],
  ["alianza", /\b(partner(s|ship|ships|ed)?( with)?|alliance|collaborat(e|es|ion)|integrat(e|es|ion) with|acquir(e|es|ed|ition))\b/i],
];

const MAX_DAYS = 30, MAX_ITEMS = 400;

const decode = s => s
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
  .replace(/<[^>]+>/g, " ")
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&quot;/g, '"').replace(/&apos;|&#039;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&")
  .replace(/\s+/g, " ").trim();

const tag = (xml, name) => {
  const m = xml.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`, "i"));
  return m ? decode(m[1]) : "";
};

export function parseFeed(xml, source) {
  const out = [];
  for (const block of xml.match(/<(item|entry)[\s>][\s\S]*?<\/(item|entry)>/gi) || []) {
    const title = tag(block, "title");
    let link = tag(block, "link") || (block.match(/<link[^>]*href="([^"]+)"/i) || [])[1] || tag(block, "guid");
    const date = tag(block, "pubDate") || tag(block, "dc:date") || tag(block, "published") || tag(block, "updated");
    const desc = (tag(block, "description") || tag(block, "summary") || tag(block, "content:encoded")).slice(0, 600);
    if (!title || !link) continue;
    link = link.trim();
    const t = Date.parse(date);
    out.push({ title, link, source, date: isFinite(t) ? new Date(t).toISOString() : new Date().toISOString(), desc });
  }
  return out;
}

const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function matchCoins(text, coins) {
  const hit = [];
  for (const c of coins) {
    const def = COINS[c] || { names: [], tickers: [c] };
    const byName = def.names.some(n => new RegExp(`(^|[^A-Za-z0-9])${esc(n)}([^A-Za-z0-9]|$)`, "i").test(text));
    const byTicker = def.tickers.some(t => new RegExp(`(^|[^A-Za-z0-9$])\\$?${esc(t)}(?![A-Za-z0-9])`).test(text));
    if (byName || byTicker) hit.push(c);
  }
  return hit;
}

export function importantTags(text) {
  return IMPORTANT.filter(([, re]) => re.test(text)).map(([k]) => k);
}

/** Ticker que usa la app para un símbolo de lists.json (BINANCE:RONINUSDT → RON). */
export function coinOf(sym) {
  const [ex, pair] = [sym.slice(0, sym.indexOf(":")), sym.slice(sym.indexOf(":") + 1)];
  if (ex === "GECKO") return pair.split("@")[0];
  const base = pair.replace(/(USDT|USDC|FDUSD|USD|EUR|GBP|BTC|ETH|TRY)$/, "") || pair;
  return { RONIN: "RON", TON: "GRAM" }[base] || base;
}

async function readJson(path, def) {
  try { return JSON.parse(await readFile(path, "utf8")); } catch { return def; }
}

async function fetchText(url) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 20000);
  try {
    const r = await fetch(url, { signal: ctl.signal, headers: { "User-Agent": "Mozilla/5.0 (compatible; radar-news/1.0)", Accept: "application/rss+xml, application/xml, text/xml, */*" } });
    if (!r.ok) throw new Error("HTTP " + r.status);
    return await r.text();
  } finally { clearTimeout(t); }
}

export async function run({ dir = ".", feeds = FEEDS, now = Date.now() } = {}) {
  const lists = await readJson(`${dir}/lists.json`, null);
  const fromLists = id => Object.entries(lists?.lists?.[id]?.items || {}).filter(([, it]) => !it.deleted).map(([s]) => coinOf(s));
  let coins = [...new Set([...fromLists("cartera"), ...fromLists("watchlist")])];
  if (!coins.length) coins = ["BTC", "ETH", "SOL", "LINK", "SAND", "RON", "CAKE", "AXS", "THETA", "BRETT", "REDO", "BERT", "GRAM"];

  const prev = await readJson(`${dir}/news.json`, { schema: 1, items: [] });
  const byId = new Map(prev.items.map(i => [i.id, i]));
  const report = [];
  for (const [source, url] of feeds) {
    try {
      const items = parseFeed(await fetchText(url), source);
      let n = 0;
      for (const it of items) {
        const text = `${it.title} ${it.desc}`;
        const hit = matchCoins(text, coins);
        if (!hit.length) continue;
        const id = createHash("sha1").update(it.link).digest("hex").slice(0, 16);
        if (byId.has(id)) continue;
        // "importante" solo mira el titular: en el resumen se cuelan menciones de pasada (un ETF, la SEC…)
        const tags = importantTags(it.title);
        byId.set(id, { id, title: it.title, link: it.link, source, date: it.date, coins: hit, important: tags.length > 0, tags, found: new Date(now).toISOString() });
        n++;
      }
      report.push(`${source}: ${items.length} noticias, ${n} nuevas de tu cartera`);
    } catch (e) {
      report.push(`${source}: ERROR ${e.message}`);
    }
  }
  const cutoff = now - MAX_DAYS * 864e5;
  const items = [...byId.values()].filter(i => Date.parse(i.date) >= cutoff).sort((a, b) => b.date.localeCompare(a.date)).slice(0, MAX_ITEMS);
  const changed = items.length !== prev.items.length || items.some((x, i) => x.id !== prev.items[i]?.id);
  const out = { schema: 1, updatedAt: new Date(now).toISOString(), coins, feeds: report, items };
  await writeFile(`${dir}/news.json`, JSON.stringify(out, null, 1) + "\n");
  console.log(report.join("\n"));
  console.log(`Total: ${items.length} noticias (${items.filter(i => i.important).length} importantes). Cambios: ${changed}`);
  return out;
}

if (import.meta.url === `file://${process.argv[1]?.replace(/\\/g, "/")}` || process.argv[1]?.endsWith("news.mjs")) {
  run().catch(e => { console.error(e); process.exit(1); });
}
