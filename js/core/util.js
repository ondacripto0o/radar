// Utilidades pequeñas compartidas por toda la app.

export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];

export const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

/** Crea un elemento a partir de HTML (un solo nodo raíz). */
export function h(html) {
  const t = document.createElement("template");
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
}

export function precisionFor(p) {
  p = Math.abs(p);
  return p >= 1000 ? 2 : p >= 10 ? 3 : p >= 1 ? 4 : p >= 0.01 ? 5 : p >= 0.0001 ? 7 : 9;
}

export function fmtPrice(p, prec) {
  if (p == null || !isFinite(p)) return "—";
  prec ??= precisionFor(p);
  return Number(p).toLocaleString("en-US", { minimumFractionDigits: prec, maximumFractionDigits: prec });
}

export function fmtPct(x, digits = 2) {
  if (x == null || !isFinite(x)) return "—";
  return (x >= 0 ? "+" : "") + x.toFixed(digits) + "%";
}

export function uid(prefix = "id") {
  return prefix + "_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

export function debounce(fn, ms) {
  let t;
  const d = (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
  d.flush = (...a) => { clearTimeout(t); fn(...a); };
  return d;
}

export function toast(msg, ms = 2200) {
  let el = document.getElementById("toast");
  if (!el) { el = h('<div id="toast" class="toast" role="status" hidden></div>'); document.body.appendChild(el); }
  el.textContent = msg; el.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => (el.hidden = true), ms);
}

export const isTouch = () => matchMedia("(pointer:coarse)").matches;
export const isNarrow = () => matchMedia("(max-width:760px)").matches;
