// Lee una captura de la orden de Quantfury y saca los datos del trade.
// Usa Tesseract.js (lector de texto gratuito y de código abierto) que funciona DENTRO del navegador:
// la imagen no se sube a ningún sitio. Se descarga la primera vez que lo usas (~ unos MB) y luego queda en caché.
const TESSERACT_URL = "https://cdn.jsdelivr.net/npm/tesseract.js@6.0.1/dist/tesseract.min.js";
let loading = null;

function loadTesseract() {
  if (window.Tesseract) return Promise.resolve(window.Tesseract);
  return (loading ??= new Promise((res, rej) => {
    const s = document.createElement("script");
    s.src = TESSERACT_URL;
    s.onload = () => res(window.Tesseract);
    s.onerror = () => { loading = null; rej(new Error("No se pudo cargar el lector de capturas (¿sin conexión?)")); };
    document.head.appendChild(s);
  }));
}

/** Prepara la imagen para leerla mejor: más grande, en grises y con fondo claro (Quantfury es oscuro). */
export async function prepare(blob, { scale: forceScale, threshold = false } = {}) {
  const bmp = await createImageBitmap(blob);
  const scale = forceScale || (bmp.width < 1600 ? 3 : 2);
  const c = document.createElement("canvas");
  c.width = bmp.width * scale; c.height = bmp.height * scale;
  const ctx = c.getContext("2d");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bmp, 0, 0, c.width, c.height);
  const img = ctx.getImageData(0, 0, c.width, c.height);
  const p = img.data;
  let sum = 0;
  for (let i = 0; i < p.length; i += 4) sum += 0.299 * p[i] + 0.587 * p[i + 1] + 0.114 * p[i + 2];
  const dark = sum / (p.length / 4) < 128;
  for (let i = 0; i < p.length; i += 4) {
    let g = 0.299 * p[i] + 0.587 * p[i + 1] + 0.114 * p[i + 2];
    if (dark) g = 255 - g;
    if (threshold) g = g < 150 ? Math.max(0, g * 0.6) : 255;
    p[i] = p[i + 1] = p[i + 2] = g;
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

const toNum = s => {
  if (s == null) return null;
  s = String(s).trim();
  if (/^0,\d+$/.test(s)) s = s.replace(",", ".");   // 0,1200 → 0.1200
  const v = parseFloat(s.replace(/,/g, ""));
  return isFinite(v) ? v : null;
};
const NUM = "(\\d[\\d,]*(?:\\.\\d+)?)";

/** Precio leído → el valor más parecido al de entrada (repara un punto decimal perdido: 6470000 → 64,700.00). */
export function fixPrice(raw, ref) {
  const direct = toNum(raw);
  if (ref == null) return direct;
  const ok = v => v > 0 && v > ref * 0.4 && v < ref * 2.5;
  if (direct != null && ok(direct)) return direct;
  const digits = String(raw).replace(/\D/g, "");
  let best = null;
  for (let k = 0; k <= 10; k++) {
    const v = +digits / 10 ** k;
    if (ok(v) && (best == null || Math.abs(Math.log(v / ref)) < Math.abs(Math.log(best / ref)))) best = v;
  }
  return best;
}

/** Posibles valores de un importe mal leído: tal cual, sin un 7/9 delante (♦), sin un 2/3 detrás ("2at"). */
export function amountVariants(raw) {
  const s = String(raw).replace(/[^\d.,]/g, "");
  const out = new Set([toNum(s)]);
  const lead = /^[79]\d/.test(s), trail = /[23]$/.test(s);
  if (lead) out.add(toNum(s.slice(1)));
  if (trail) out.add(toNum(s.slice(0, -1)));
  if (lead && trail) out.add(toNum(s.slice(1, -1)));
  return [...out].filter(v => v != null && v >= 5);
}

/** Importe leído → no puede superar el tamaño total (repara "1,2502" de "1,250 2at"). */
export function fixAmount(raw, notional) {
  let s = String(raw).replace(/[^\d.,]/g, "");
  let v = toNum(s);
  // el símbolo ♦ leído como "7" delante: "71,114" → "1,114"
  if (notional >= 10 && v > notional * 1.02 && /^[79]/.test(s)) { const w = toNum(s.slice(1)); if (w != null && w <= notional * 1.02) return w; }
  // solo se quita UNA cifra final 2/3 (viene de "2at"/"3t"), nunca se recorta más
  if (notional >= 10 && v > notional * 1.02 && /[23]$/.test(s)) { const w = toNum(s.slice(0, -1)); if (w <= notional * 1.02) v = w; }
  return v;
}

/** Saca los datos de la orden del texto leído. Función pura (se prueba con Node). */
export function parseQuantfury(text) {
  const t = text.replace(/[|‘’`]/g, " ").replace(/[ \t]+/g, " ");
  const lines = t.split(/\n+/).map(l => l.trim()).filter(Boolean);
  const out = { side: null, notional: null, entry: null, sell: null, buy: null, stop: null, targets: [] };

  // lado y tamaño: "SHORT $1,250 (₿0.0204…)" o "SHORT" y en la línea siguiente "♦1,250 (9,834.77…)".
  // El símbolo ♦ de USDT a veces se lee como "7" o "@": se ignoran cifras sueltas y lo que va entre paréntesis (cantidad).
  const si = lines.findIndex(l => /\b(SHORT|LONG)\b/i.test(l));
  if (si >= 0) {
    out.side = /\bSHORT\b/i.test(lines[si]) ? "short" : "long";
    const zone = (lines[si].split(/\b(?:SHORT|LONG)\b/i)[1] || "") + "\n" + (lines[si + 1] || "");
    const beforeParen = zone.split("(")[0];
    const raw = [...beforeParen.matchAll(/\d[\d,]*(?:\.\d+)?/g)].map(m => m[0]).find(s => (toNum(s) ?? 0) >= 10);
    if (raw) { out._notionalRaw = raw; out.notional = toNum(raw); }
  }

  const sell = t.match(new RegExp(`\\bSELL\\b[^\\d\\n]{0,4}${NUM}`, "i"));
  const buy = t.match(new RegExp(`\\bBUY\\b[^\\d\\n]{0,4}${NUM}`, "i"));
  out.sell = toNum(sell?.[1]); out.buy = toNum(buy?.[1]);

  // precio de entrada: el número que va justo encima de "Price Sold / Price Bought / Average Price…"
  const pi = lines.findIndex(l => /(price\s*(sold|bought)|average\s*price)/i.test(l));
  if (pi > 0) for (let k = pi - 1; k >= Math.max(0, pi - 2) && out.entry == null; k--) {
    const m = lines[k].match(/(\d[\d,]*\.\d+)/);
    if (m) out.entry = toNum(m[1]);
  }

  const ref = out.entry ?? (out.sell && out.buy ? (out.sell + out.buy) / 2 : null);

  // órdenes: "$1,250 at 64,700.00", "1,114 at 0.1200"… El lector a veces se come el punto decimal
  // (por el subrayado de puntitos) o lee "at" como "2at"/"3t"/"a0": se reparan con el precio de entrada y el tamaño.
  const raws = [];
  const ORD = /(\d[\d,.]*)\s*(?:a\s*[t1l]|[23]a?t|a(?=0)|3(?=0\.))\s*(\d[\d,.]*)/gi;
  for (const m of t.matchAll(ORD)) {
    const price = fixPrice(m[2], ref);
    const vs = amountVariants(m[1]).filter(v => v >= 10); // "+$30.24" no es una orden de $5
    if (price && vs.length) raws.push({ vs, price });
  }
  // En Quantfury el stop cubre todo el tamaño y los targets lo suman (1,114 + 136 = 1,250).
  // El ♦ se lee a veces como 7/9 delante y "at" como "2at"/"3t" detrás: se prueban las variantes de cada
  // número y se elige el tamaño con el que más cosas cuadran.
  const isStop = o => out.side && ref != null && (out.side === "short" ? o.price > ref : o.price < ref);
  const stopsR = raws.filter(isStop), tgtsR = raws.filter(o => !isStop(o));
  const near = (a, b) => Math.abs(a - b) / b < 0.02;
  const cands = new Set([...(out._notionalRaw ? amountVariants(out._notionalRaw) : []), ...raws.flatMap(o => o.vs)]);
  let best = { n: out.notional, score: -1, pickT: null };
  for (const n of cands) {
    // pesa más lo leído al lado de SHORT/LONG; luego que el stop lo confirme; luego que los targets lo sumen
    let score = out._notionalRaw && amountVariants(out._notionalRaw).includes(n) ? 3 : 0;
    if (stopsR.some(o => o.vs.some(v => near(v, n)))) score += 2;
    // targets: combinación de variantes (≤ n) que sume n (con uno solo no prueba nada)
    let pickT = tgtsR.map(o => o.vs.filter(v => v <= n * 1.02).sort((a, b) => b - a)[0] ?? o.vs[0]);
    if (tgtsR.length >= 2 && tgtsR.length <= 3) {
      const combos = tgtsR.reduce((acc, o) => acc.flatMap(c => o.vs.map(v => [...c, v])), [[]]);
      const hit = combos.find(c => near(c.reduce((s, v) => s + v, 0), n));
      if (hit) { pickT = hit; score += 2; }
    }
    if (score > best.score || (score === best.score && n < best.n)) best = { n, score, pickT };
  }
  // solo se cambia el tamaño si algo lo confirma (el stop o la suma de targets); si no, mejor vacío que inventado
  if (best.score >= 2) out.notional = best.n;
  else if (out._notionalRaw) { const vs = amountVariants(out._notionalRaw); out.notional = vs.length === 1 ? vs[0] : null; }
  else out.notional = null;
  // si hay varios "stops", primero el que cubre el tamaño
  if (out.notional) stopsR.sort((a, b) => (b.vs.some(v => near(v, out.notional)) ? 1 : 0) - (a.vs.some(v => near(v, out.notional)) ? 1 : 0));
  const orders = [
    ...stopsR.map(o => ({ usd: o.vs.find(v => near(v, out.notional)) ?? o.vs[0], price: o.price })),
    ...tgtsR.map((o, i) => ({ usd: best.pickT?.[i] ?? o.vs[0], price: o.price })),
  ];
  delete out._notionalRaw;
  if (ref != null && out.side) {
    const isStop = o => (out.side === "short" ? o.price > ref : o.price < ref);
    const stops = orders.filter(isStop);
    out.stop = stops.length ? stops[0].price : null;
    out.targets = orders.filter(o => !isStop(o)).sort((a, b) => Math.abs(a.price - ref) - Math.abs(b.price - ref));
  } else if (orders.length) {
    out.stop = orders[0].price;
    out.targets = orders.slice(1);
  }
  return out;
}

/** Busca los botones naranjas SELL / BUY de Quantfury y los recorta (texto blanco → negro sobre blanco). */
async function buttonCrops(blob) {
  const bmp = await createImageBitmap(blob);
  const W = bmp.width, H = bmp.height, cell = 6;
  const c = document.createElement("canvas"); c.width = W; c.height = H;
  const ctx = c.getContext("2d"); ctx.drawImage(bmp, 0, 0);
  const px = ctx.getImageData(0, 0, W, H).data;
  // los botones son naranjas cuando el precio baja y verde turquesa cuando sube
  const orange = i => (px[i] > 200 && px[i + 1] > 90 && px[i + 1] < 175 && px[i + 2] < 110)
    || (px[i] < 150 && px[i + 1] > 170 && px[i + 2] > 150 && px[i + 1] - px[i] > 60);
  // rejilla gruesa: celdas mayoritariamente naranjas
  const gw = Math.ceil(W / cell), gh = Math.ceil(H / cell), grid = new Uint8Array(gw * gh);
  for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) {
    let n = 0, o = 0;
    for (let y = gy * cell; y < Math.min(H, gy * cell + cell); y += 2) for (let x = gx * cell; x < Math.min(W, gx * cell + cell); x += 2) { n++; if (orange((y * W + x) * 4)) o++; }
    grid[gy * gw + gx] = o / n > 0.5 ? 1 : 0;
  }
  // componentes conectadas → rectángulos
  const seen = new Uint8Array(gw * gh), boxes = [];
  for (let s = 0; s < grid.length; s++) {
    if (!grid[s] || seen[s]) continue;
    let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1, n = 0;
    const st = [s]; seen[s] = 1;
    while (st.length) {
      const k = st.pop(), x = k % gw, y = (k / gw) | 0;
      n++; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy, nk = ny * gw + nx;
        if (nx >= 0 && ny >= 0 && nx < gw && ny < gh && grid[nk] && !seen[nk]) { seen[nk] = 1; st.push(nk); }
      }
    }
    const bw = (x1 - x0 + 1) * cell, bh = (y1 - y0 + 1) * cell;
    if (bw > 80 && bh > 25 && bw / bh > 2 && bw / bh < 10) boxes.push({ x: x0 * cell, y: y0 * cell, w: bw, h: bh });
  }
  boxes.sort((a, b) => a.y - b.y || a.x - b.x);
  return boxes.slice(0, 2).sort((a, b) => a.x - b.x).map(b => {
    const k = 3, cc = document.createElement("canvas");
    cc.width = b.w * k; cc.height = b.h * k;
    const g = cc.getContext("2d");
    g.drawImage(c, b.x, b.y, b.w, b.h, 0, 0, cc.width, cc.height);
    const im = g.getImageData(0, 0, cc.width, cc.height), p = im.data;
    for (let i = 0; i < p.length; i += 4) { const white = p[i] > 215 && p[i + 1] > 200 && p[i + 2] > 185; p[i] = p[i + 1] = p[i + 2] = white ? 0 : 255; }
    g.putImageData(im, 0, 0);
    return cc;
  });
}

/** Lee la captura (Blob/File de imagen) y devuelve los datos. onProgress(0..1) */
export async function readQuantfury(blob, onProgress) {
  const T = await loadTesseract();
  // tres lecturas distintas (tamaños y modo "texto suelto", mejor para las dos columnas Stop/Target)
  const steps = [{ scale: 2, psm: "3" }, { scale: 3, psm: "3" }, { scale: 3, psm: "11" }];
  const parses = [], raws = [];
  const worker = await T.createWorker("eng");
  try {
    for (const [i, s] of steps.entries()) {
      await worker.setParameters({ tessedit_pageseg_mode: s.psm });
      const r = await worker.recognize(await prepare(blob, { scale: s.scale }));
      onProgress?.((i + 1) / (steps.length + 1));
      raws.push(r.data.text);
      parses.push(parseQuantfury(r.data.text));
    }
  } finally { await worker.terminate(); }
  // Las lecturas "votan": gana el valor que más se repite (el ruido de una sola lectura no cuela)
  const mode = vals => {
    const c = new Map();
    for (const v of vals) if (v != null) { const k = typeof v === "number" ? +v.toPrecision(8) : v; c.set(k, (c.get(k) || 0) + 1); }
    return [...c].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  };
  const pick = k => parses.map(p => p[k]).find(v => v != null) ?? null;
  const out = { side: mode(parses.map(p => p.side)), entry: mode(parses.map(p => p.entry)), sell: pick("sell"), buy: pick("buy") };
  // las lecturas que no vieron la entrada se repasan con ella (para separar bien stop y objetivos)
  parses.forEach((p, i) => {
    if (p.entry == null && out.entry != null) parses[i] = parseQuantfury(raws[i] + `\n${out.entry}\nPrice ${out.side === "long" ? "Bought" : "Sold"}`);
  });
  out.notional = mode(parses.map(p => p.notional));
  out.stop = mode(parses.map(p => p.stop));
  const ref = out.entry;
  const profitSide = pr => ref == null || !out.side || (out.side === "short" ? pr < ref : pr > ref);
  // objetivos: se agrupan por precio (solo los del lado de beneficio) y se eligen los importes que suman el tamaño
  const byPrice = new Map();
  for (const p of parses) for (const tg of p.targets) {
    if (!profitSide(tg.price) || (out.stop != null && Math.abs(tg.price - out.stop) / out.stop < 0.002)) continue;
    const k = [...byPrice.keys()].find(x => Math.abs(x - tg.price) / tg.price < 0.002) ?? tg.price;
    if (!byPrice.has(k)) byPrice.set(k, []);
    byPrice.get(k).push(tg.usd);
  }
  const prices = [...byPrice.keys()].sort((a, b) => (ref != null ? Math.abs(a - ref) - Math.abs(b - ref) : 0)).slice(0, 3);
  const options = prices.map(pr => [...new Set(byPrice.get(pr))]);
  let chosen = options.map(o => mode(o));
  if (out.notional && prices.length) {
    const combos = options.reduce((acc, o) => acc.flatMap(c => o.map(v => [...c, v])), [[]]);
    const hit = combos.find(c => Math.abs(c.reduce((s, v) => s + v, 0) - out.notional) / out.notional < 0.02);
    if (hit) chosen = hit;
  }
  out.targets = prices.map((pr, i) => ({ usd: chosen[i], price: pr }));
  // botones naranjas SELL / BUY
  try {
    for (const crop of await buttonCrops(blob)) {
      const txt = (await T.recognize(crop, "eng")).data.text;
      const n = txt.match(/(\d[\d,]*\.?\d*)/g)?.map(x => fixPrice(x, out.entry)).find(v => v != null);
      if (n == null) continue;
      if (/BUY|REDUCE/i.test(txt) && out.buy == null) out.buy = n;
      else if (/SELL|ADD/i.test(txt) && out.sell == null) out.sell = n;
      else if (out.sell == null) out.sell = n; else if (out.buy == null) out.buy = n;
    }
  } catch { /* sin botones: se rellenan a mano */ }
  // BUY siempre es igual o un poco mayor que SELL (spread pequeño). Si no cuadra, se ha leído mal: mejor dejarlo vacío.
  if (out.sell != null && out.buy != null && (out.buy < out.sell || (out.buy - out.sell) / out.sell > 0.005)) {
    out.buy = null; out.buyDoubt = true;
  }
  onProgress?.(1);
  return { ...out, raw: raws.join("\n----\n") };
}
