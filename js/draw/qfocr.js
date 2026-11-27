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

/** Importe leído → no puede superar el tamaño total (repara "1,2502" de "1,250 2at"). */
export function fixAmount(raw, notional) {
  let s = String(raw).replace(/[^\d.,]/g, "");
  let v = toNum(s);
  if (notional) while (v != null && v > notional * 1.02 && s.length > 1) { s = s.slice(0, -1); v = toNum(s); }
  return v;
}

/** Saca los datos de la orden del texto leído. Función pura (se prueba con Node). */
export function parseQuantfury(text) {
  const t = text.replace(/[|‘’`]/g, " ").replace(/[ \t]+/g, " ");
  const lines = t.split(/\n+/).map(l => l.trim()).filter(Boolean);
  const out = { side: null, notional: null, entry: null, sell: null, buy: null, stop: null, targets: [] };

  const sideM = t.match(new RegExp(`\\b(SHORT|LONG)\\b[^\\d\\n]{0,4}${NUM}`, "i"));
  if (sideM) { out.side = sideM[1].toLowerCase(); out.notional = toNum(sideM[2]); }
  else {
    // "SHORT" en una línea y "1,250 (9,834.77…)" en la siguiente
    const si = lines.findIndex(l => /\b(SHORT|LONG)\b/i.test(l));
    if (si >= 0) {
      out.side = /\bSHORT\b/i.test(lines[si]) ? "short" : "long";
      const m = (lines[si + 1] || "").match(/^[^\d]{0,3}(\d[\d,]*(?:\.\d+)?)/);
      if (m) out.notional = toNum(m[1]);
    }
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
  const orders = [];
  const ORD = /(\d[\d,.]*)\s*(?:a\s*[t1l]|[23]a?t|a(?=0)|3(?=0\.))\s*(\d[\d,.]*)/gi;
  for (const m of t.matchAll(ORD)) {
    const price = fixPrice(m[2], ref);
    const usd = fixAmount(m[1], out.notional);
    if (usd && price) orders.push({ usd, price });
  }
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
  const orange = i => px[i] > 200 && px[i + 1] > 90 && px[i + 1] < 175 && px[i + 2] < 110;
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
  const steps = [2, 3];
  const parses = [], raws = [];
  for (const [i, scale] of steps.entries()) {
    const r = await T.recognize(await prepare(blob, { scale }), "eng", {
      logger: m => { if (m.status === "recognizing text") onProgress?.((i + m.progress) / (steps.length + 1)); },
    });
    raws.push(r.data.text);
    parses.push(parseQuantfury(r.data.text));
  }
  // se queda con lo mejor de cada lectura
  const pick = k => parses.map(p => p[k]).find(v => v != null) ?? null;
  const out = { side: pick("side"), notional: pick("notional"), entry: pick("entry"), sell: pick("sell"), buy: pick("buy") };
  const score = p => (p.stop != null ? 2 : 0) + p.targets.length;
  const best = [...parses].sort((a, b) => score(b) - score(a))[0];
  if (out.entry != null && best.entry == null && raws.length) {
    const re = parseQuantfury(raws[parses.indexOf(best)] + `\n${out.entry}\nPrice Sold`);
    Object.assign(best, { stop: re.stop, targets: re.targets });
  }
  out.stop = best.stop ?? parses.map(p => p.stop).find(v => v != null) ?? null;
  // objetivos: se juntan los de todas las lecturas (una puede haberse saltado alguno)
  const all = [];
  for (const p of [best, ...parses]) for (const tg of p.targets)
    if (!all.some(x => Math.abs(x.price - tg.price) / tg.price < 0.002)) all.push(tg);
  const ref = out.entry;
  out.targets = ref != null ? all.sort((a, b) => Math.abs(a.price - ref) - Math.abs(b.price - ref)) : all;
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
