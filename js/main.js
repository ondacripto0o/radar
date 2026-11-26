// Arranque y navegación entre secciones (#/trading, #/cartera, #/noticias, #/watchlist, #/ajustes).
import { loadSettings } from "./core/settings.js";
import { loadLists } from "./core/lists.js";
import { isPersistent } from "./core/store.js";
import { $, $$, toast } from "./core/util.js";
import { mountTrading } from "./views/trading.js";
import { mountAjustes, mountPlaceholder } from "./views/ajustes.js";
import { mountCheckins } from "./views/checkin.js";
import { mountDibujos } from "./views/dibujos.js";
import { mountPerf } from "./views/perf.js";
import { mountListas } from "./views/listas.js";
import { mountNoticias } from "./views/noticias.js";
import { initNews, onNews, unreadImportantCount } from "./core/news.js";
import { getDeviceId, allSymbols } from "./draw/drawings.js";
import { initSync, onSyncState } from "./sync/sync.js";
import { initBackups, daysSinceExport } from "./sync/backup.js";

const SECTIONS = {
  trading: el => mountTrading(el),
  cartera: el => mountPerf(el, "cartera"),
  noticias: (el, coin) => mountNoticias(el, coin),
  watchlist: el => mountPerf(el, "watchlist", { emptyText: "Vacía. Pulsa «＋ Añadir» para poner aquí las monedas que tengas en la mira; luego las pasas a Trading o a Cartera con ⋯." }),
  listas: el => mountListas(el),
  grupo: (el, id) => mountPerf(el, id),
  checkins: el => mountCheckins(el),
  dibujos: el => mountDibujos(el),
  ajustes: el => mountAjustes(el),
};

let unmount = null;

async function route() {
  const [name, arg] = (location.hash.replace(/^#\/?/, "") || "trading").split("/");
  const sec = SECTIONS[name] ? name : "trading";
  $$("[data-nav]").forEach(a => a.setAttribute("aria-current", a.dataset.nav === sec ? "page" : "false"));
  unmount?.();
  const main = $("#main");
  main.className = "sec-" + sec;
  main.scrollTop = 0;
  unmount = await SECTIONS[sec](main, arg && decodeURIComponent(arg));
}

const STATUS = {
  local: ["Guardado en este dispositivo ✓", "ok", "Guardado aquí. Conecta GitHub en Ajustes para tener copia y sincronizar con el móvil."],
  ok: ["Guardado ✓", "ok", "Guardado aquí y en tu repo de GitHub"],
  pending: ["Sincronizando…", "busy", "Guardado aquí; subiendo a GitHub en unos segundos"],
  syncing: ["Sincronizando…", "busy", "Subiendo y bajando cambios de GitHub"],
  offline: ["Sin conexión · pendiente", "warn", "Guardado aquí. Se subirá a GitHub cuando vuelva la conexión"],
  error: ["Error al sincronizar", "err", "No se ha borrado nada. Toca para ver el detalle en Ajustes"],
};

function renderStatus(s) {
  const el = $("#status");
  const [text, cls, title] = STATUS[s.status] || STATUS.local;
  el.textContent = s.status === "offline" && s.pending ? `Sin conexión · ${s.pending} pendiente(s)` : text;
  el.className = "status " + cls;
  el.title = title + (s.message ? ` — ${s.message}` : "") + (s.lastSync ? ` · última sincronización ${new Date(s.lastSync).toLocaleString("es-ES")}` : "");
  if (s.status === "error" && s.message && s.message !== renderStatus.lastErr) { toast(`⚠️ GitHub: ${s.message}. Tus datos siguen guardados en este dispositivo.`, 6000); }
  renderStatus.lastErr = s.status === "error" ? s.message : null;
}

/** Instala el service worker (app instalable y sin conexión). */
function registerSW() {
  if (!("serviceWorker" in navigator)) return;
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register("sw.js").catch(e => console.warn("SW", e));
  // al publicar una versión nueva, se avisa para recargar (sin perder nada: todo está guardado)
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (hadController) toast("Hay una versión nueva de Radar. Cierra y vuelve a abrir la app para verla.", 6000);
  });
}

async function start() {
  await Promise.all([loadSettings(), loadLists(), getDeviceId()]);
  if (!(await isPersistent())) toast("Este navegador no deja guardar datos (¿modo privado?). Los cambios se perderán al cerrar.", 6000);
  onSyncState(renderStatus);
  await initSync();
  await initBackups();
  // punto rojo en "Noticias" si hay alguna importante sin leer
  onNews(() => {
    const n = unreadImportantCount();
    $$('[data-nav="noticias"]').forEach(a => { a.classList.toggle("has-alert", n > 0); a.title = n ? `${n} noticia(s) importante(s) sin leer` : ""; });
  });
  initNews();
  registerSW();
  addEventListener("hashchange", route);
  route();
  // recordatorio de copia
  const days = await daysSinceExport();
  if (days > 7 && (await allSymbols()).length) setTimeout(() => toast(days === Infinity ? "Consejo: descarga una copia de tus dibujos en Ajustes → Copias" : `Llevas ${Math.floor(days)} días sin exportar una copia (Ajustes → Copias)`, 5000), 2500);
}

start();
