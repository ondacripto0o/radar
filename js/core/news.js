// Noticias de la cartera. Las genera la GitHub Action en tu repo privado (news.json);
// la app las lee con tu token y guarda una copia para verlas sin conexión.
// Lo leído se guarda en "newsread" y se sincroniza entre dispositivos.
import * as store from "./store.js";
import { github } from "../sync/sync.js";

const CACHE = "news.cache", READ = "newsread";
const REFRESH_MS = 10 * 60e3;
let news = null;     // { schema, updatedAt, items, sha, fetchedAt }
let read = null;     // { schema, items: { id: { read, updatedAt } } }
export const newsState = { status: "idle", message: "" }; // idle | loading | ok | no-github | no-file | error
const listeners = new Set();
export function onNews(fn) { listeners.add(fn); return () => listeners.delete(fn); }
const emit = () => { for (const fn of listeners) fn(); };

async function ensure() {
  news ??= await store.get(CACHE, null);
  read ??= await store.get(READ, null) || { schema: 1, items: {} };
}

export async function replaceNewsRead(v) {
  read = v;
  await store.set(READ, v, { silent: true });
  emit();
}

export function newsItems() { return news?.items || []; }
export const newsUpdatedAt = () => news?.updatedAt || null;
export const isRead = id => !!read?.items[id]?.read;

/** Baja news.json del repo si ha cambiado. */
export async function loadNews({ force = false } = {}) {
  await ensure();
  const gh = github();
  if (!gh) { Object.assign(newsState, { status: "no-github", message: "" }); emit(); return; }
  if (!force && news?.fetchedAt && Date.now() - news.fetchedAt < REFRESH_MS) { newsState.status = "ok"; emit(); return; }
  Object.assign(newsState, { status: "loading", message: "" }); emit();
  try {
    const tree = await gh.tree();
    const sha = tree["news.json"];
    if (!sha) { Object.assign(newsState, { status: "no-file" }); emit(); return; }
    if (sha !== news?.sha) {
      const j = await gh.blobJson(sha);
      news = { ...j, sha, fetchedAt: Date.now() };
    } else news.fetchedAt = Date.now();
    await store.set(CACHE, news, { silent: true });
    Object.assign(newsState, { status: "ok", message: "" });
  } catch (e) {
    Object.assign(newsState, { status: "error", message: e.message });
  }
  emit();
}

export async function markRead(ids, value = true) {
  await ensure();
  const now = Date.now();
  for (const id of [].concat(ids)) {
    const prev = read.items[id];
    if (!!prev?.read === value) continue;
    read.items[id] = { read: value, updatedAt: Math.max(now, (prev?.updatedAt || 0) + 1) };
  }
  await store.set(READ, read); // se sincroniza
  emit();
}

/** Monedas con alguna noticia importante sin leer: Map moneda → nº. */
export function importantUnreadByCoin() {
  const m = new Map();
  for (const it of newsItems()) if (it.important && !isRead(it.id)) for (const c of it.coins) m.set(c, (m.get(c) || 0) + 1);
  return m;
}

export const unreadImportantCount = () => newsItems().filter(i => i.important && !isRead(i.id)).length;

/**
 * Instala (o actualiza) la GitHub Action de noticias en tu repo privado, copiando los archivos
 * que vienen con la app. El token necesita además el permiso "Workflows: Read and write".
 */
export async function installNewsAction() {
  const gh = github();
  if (!gh) throw new Error("Conecta GitHub primero");
  const files = [
    ["scripts/news.mjs", "data-repo/scripts/news.mjs"],
    [".github/workflows/news.yml", "data-repo/.github/workflows/news.yml"],
  ];
  const tree = await gh.tree();
  for (const [path, local] of files) {
    const r = await fetch(local, { cache: "no-cache" });
    if (!r.ok) throw new Error(`No encuentro ${local} en la app`);
    try {
      await gh.putText(path, await r.text(), tree[path] || null, "noticias: instalar la Action desde Radar");
    } catch (e) {
      if (path.startsWith(".github/") && (e.status === 403 || e.status === 404))
        throw new Error("El token no tiene el permiso «Workflows: Read and write». Añádelo al token en GitHub (o crea uno nuevo) y vuelve a pulsar el botón.");
      throw e;
    }
  }
}

export async function initNews() {
  await ensure();
  emit();
  loadNews();
  setInterval(() => { if (document.visibilityState === "visible") loadNews(); }, 30 * 60e3);
}
