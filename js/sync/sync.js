// Sincronización con el repo privado de GitHub.
// 1) Todo se guarda primero en este navegador (IndexedDB). 2) Unos segundos después del último cambio,
// y al volver a la app, se baja lo nuevo del repo, se FUSIONA por id con lo local y se sube el resultado.
// Cada archivo subido es un commit: el historial de git es la copia de seguridad.
// Si algo falla, no se borra nada local: queda pendiente y se reintenta.
import * as store from "../core/store.js";
import { GitHub, GitHubError } from "./github.js";
import { mergeFor, sameData } from "./merge.js";
import { fileKey, shortName } from "../core/symbols.js";
import * as D from "../draw/drawings.js";
import { replaceSettings } from "../core/settings.js";
import { replaceLists } from "../core/lists.js";
import { replaceCheckins } from "../core/checkins.js";
import { replaceLayouts } from "../views/trading.js";
import { replaceNewsRead } from "../core/news.js";

export const SYNC_KEYS = ["settings", "lists", "layouts", "checkins", "newsread"];
export const isSyncKey = k => SYNC_KEYS.includes(k) || k.startsWith("dr:");
export const pathFor = key => (key.startsWith("dr:") ? `drawings/${fileKey(key.slice(3))}.json` : `${key}.json`);

export function keyForPath(path, value) {
  if (path.startsWith("drawings/") && path.endsWith(".json")) return value?.symbol ? "dr:" + value.symbol : null;
  const k = path.replace(/\.json$/, "");
  return SYNC_KEYS.includes(k) ? k : null;
}

const CONFIG_KEY = "sync.config", META_KEY = "sync.meta", DIRTY_KEY = "sync.dirty";
let config = null;
let meta = { shas: {}, lastSync: 0 };
let dirty = new Map();       // clave → nº de cambio (para no perder cambios hechos durante la subida)
let seq = 0;
let running = false, again = false, timer = null;
export const syncState = { status: "local", message: "", lastSync: 0, pending: 0 };
const listeners = new Set();

export function onSyncState(fn) { listeners.add(fn); fn(syncState); return () => listeners.delete(fn); }
function emit(patch = {}) {
  Object.assign(syncState, patch, { pending: dirty.size, lastSync: meta.lastSync });
  for (const fn of listeners) fn(syncState);
}

export const getConfig = () => (config ? { ...config, token: config.token ? "•••" : "" } : null);
export const isConfigured = () => !!config?.token;

async function persistDirty() { await store.set(DIRTY_KEY, [...dirty.keys()], { silent: true }); }
async function persistMeta() { await store.set(META_KEY, meta, { silent: true }); }

export function markDirty(key) {
  dirty.set(key, ++seq);
  persistDirty();
  if (!config) { emit({ status: "local" }); return; }
  emit({ status: navigator.onLine ? "pending" : "offline" });
  schedule(4000);
}

function schedule(ms) {
  clearTimeout(timer);
  timer = setTimeout(() => syncNow(), ms);
}

/** Escribe en local lo que viene fusionado del repo y refresca lo que esté en pantalla. */
export async function applyLocal(key, value) {
  if (key.startsWith("dr:")) return D.replaceDoc(key.slice(3), value);
  if (key === "settings") return replaceSettings(value);
  if (key === "lists") return replaceLists(value);
  if (key === "checkins") return replaceCheckins(value);
  if (key === "layouts") return replaceLayouts(value);
  if (key === "newsread") return replaceNewsRead(value);
}

const label = key => (key.startsWith("dr:") ? `dibujos ${shortName(key.slice(3))}` : { settings: "ajustes", lists: "listas", layouts: "layouts", checkins: "check-ins", newsread: "noticias leídas" }[key]);

export async function initSync() {
  config = await store.get(CONFIG_KEY, null);
  meta = await store.get(META_KEY, { shas: {}, lastSync: 0 });
  for (const k of await store.get(DIRTY_KEY, [])) dirty.set(k, ++seq);
  store.onSet(key => { if (isSyncKey(key)) markDirty(key); });
  addEventListener("online", () => syncNow());
  addEventListener("offline", () => emit({ status: config ? "offline" : "local" }));
  addEventListener("focus", () => syncNow());
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") syncNow(); });
  setInterval(() => { if (document.visibilityState === "visible") syncNow(); }, 5 * 60e3);
  emit({ status: config ? "ok" : "local" });
  if (config) syncNow();
}

/** Prueba la conexión y guarda la configuración. */
export async function connect({ owner, repo, token }) {
  const gh = new GitHub({ owner: owner.trim(), repo: repo.trim(), token: token.trim() });
  const info = await gh.repoInfo();
  if (!info.permissions?.push) throw new GitHubError(403, "El token no tiene permiso de escritura (Contents: Read and write)");
  const cfg = { owner: owner.trim(), repo: repo.trim(), token: token.trim(), branch: info.default_branch || "main" };
  config = cfg;
  meta = { shas: {}, lastSync: 0 }; // primera vez: se fusiona todo
  await store.set(CONFIG_KEY, cfg, { silent: true });
  await persistMeta();
  // todo lo local se sube (fusionado con lo que haya)
  for (const k of [...SYNC_KEYS, ...(await store.keys("dr:"))]) if ((await store.get(k, null)) != null) dirty.set(k, ++seq);
  await persistDirty();
  syncNow();
  return { private: info.private, branch: cfg.branch, fullName: info.full_name };
}

export async function disconnect() {
  config = null;
  await store.del(CONFIG_KEY);
  emit({ status: "local", message: "" });
}

export function github() { return config ? new GitHub(config) : null; }

export async function syncNow() {
  if (!config) { emit({ status: "local" }); return; }
  if (running) { again = true; return; }
  if (!navigator.onLine) { emit({ status: "offline" }); return; }
  running = true;
  clearTimeout(timer);
  emit({ status: "syncing", message: "" });
  const gh = new GitHub(config);
  try {
    // 1) bajar lo que cambió en el repo y fusionarlo
    let tree = await gh.tree();
    for (const [path, sha] of Object.entries(tree)) {
      if (!path.endsWith(".json") || meta.shas[path] === sha) continue;
      if (!path.startsWith("drawings/") && !SYNC_KEYS.includes(path.replace(/\.json$/, ""))) continue;
      const remote = await gh.blobJson(sha);
      const key = keyForPath(path, remote);
      if (!key) continue;
      const local = await store.get(key, null);
      const merged = mergeFor(key)(local, remote);
      if (!sameData(merged, local)) await applyLocal(key, merged);
      meta.shas[path] = sha;
      if (!sameData(merged, remote) && !dirty.has(key)) dirty.set(key, ++seq);
    }
    await persistMeta();

    // 2) subir lo pendiente
    for (const [key, n] of [...dirty]) {
      const path = pathFor(key);
      let local = await store.get(key, null);
      if (local == null) { dirty.delete(key); continue; }
      let sha = tree[path] || null;
      for (let attempt = 0; ; attempt++) {
        try {
          const newSha = await gh.putJson(path, local, sha, `radar: ${label(key)} (${await D.getDeviceId()})`);
          meta.shas[path] = newSha;
          tree[path] = newSha;
          if (dirty.get(key) === n) dirty.delete(key);
          break;
        } catch (e) {
          // otro dispositivo subió antes: volver a bajar, fusionar y reintentar
          if ((e.status === 409 || e.status === 422) && attempt < 3) {
            tree = await gh.tree();
            sha = tree[path] || null;
            if (sha) {
              const merged = mergeFor(key)(local, await gh.blobJson(sha));
              if (!sameData(merged, local)) await applyLocal(key, merged);
              local = merged;
            }
            continue;
          }
          throw e;
        }
      }
      await persistMeta();
      await persistDirty();
    }
    meta.lastSync = Date.now();
    await persistMeta();
    emit({ status: dirty.size ? "pending" : "ok", message: "" });
  } catch (e) {
    console.warn("sync", e);
    const offline = e instanceof GitHubError && e.status === 0;
    emit({ status: offline ? "offline" : "error", message: e.message || String(e) });
    schedule(offline ? 30000 : 60000);
  } finally {
    running = false;
    await persistDirty();
    if (again) { again = false; schedule(1500); }
  }
}
