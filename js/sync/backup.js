// Copias de seguridad: snapshots locales automáticos (últimas 20), exportar/importar JSON,
// y restaurar cualquier versión (local, archivo o del historial de GitHub).
import * as store from "../core/store.js";
import { SYNC_KEYS, isSyncKey, applyLocal, markDirty, github, keyForPath } from "./sync.js";
import { restoreValue, sameData } from "./merge.js";
import { getDeviceId } from "../draw/drawings.js";

const SNAP_PREFIX = "snap:";
const MAX_SNAPS = 20;
const SNAP_EVERY = 30 * 60e3;
let changedSinceSnap = false;

async function syncKeys() {
  return [...SYNC_KEYS, ...(await store.keys("dr:"))];
}

/** Todos los datos sincronizables: { clave: valor } */
export async function collect() {
  const data = {};
  for (const k of await syncKeys()) {
    const v = await store.get(k, null);
    if (v != null) data[k] = v;
  }
  return data;
}

function counts(data) {
  let drawings = 0, symbols = 0;
  for (const [k, v] of Object.entries(data)) if (k.startsWith("dr:")) {
    const live = Object.values(v.drawings || {}).filter(d => !d.deleted).length;
    drawings += live; if (live) symbols++;
  }
  return { drawings, symbols, checkins: Object.values(data.checkins?.items || {}).filter(c => !c.deleted).length };
}

/** Huella rápida de los datos, para no guardar dos snapshots iguales. */
function signature(data) {
  const s = JSON.stringify(data);
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return `${s.length}:${h}`;
}

const INDEX = "snap.index"; // lista ligera (sin los datos) para mostrarla sin leer los 20 snapshots

export async function snapshot(reason) {
  const data = await collect();
  const sig = signature(data);
  let index = await store.get(INDEX, null) || [];
  changedSinceSnap = false;
  if (index[0]?.sig === sig) return; // nada ha cambiado desde el último: no ocupa espacio de más
  const ts = Date.now();
  const key = SNAP_PREFIX + String(ts).padStart(15, "0");
  await store.set(key, { ts, reason, counts: counts(data), data }, { silent: true });
  index.unshift({ key, ts, reason, counts: counts(data), sig });
  for (const old of index.slice(MAX_SNAPS)) await store.del(old.key);
  index = index.slice(0, MAX_SNAPS);
  await store.set(INDEX, index, { silent: true });
  // limpia snapshots antiguos que no estén en la lista
  for (const k of await store.keys(SNAP_PREFIX)) if (!index.some(x => x.key === k)) await store.del(k);
}

export async function listSnapshots() {
  return (await store.get(INDEX, null)) || [];
}

export async function initBackups() {
  store.onSet(k => { if (isSyncKey(k)) changedSinceSnap = true; });
  const last = (await listSnapshots())[0];
  if (!last || Date.now() - last.ts > SNAP_EVERY) await snapshot("al abrir la app");
  setInterval(() => { if (changedSinceSnap) snapshot("automático (cada 30 min)"); }, SNAP_EVERY);
}

/**
 * Pone los datos de una versión como estado actual. Lo restaurado se escribe con fecha de ahora
 * (para que gane al sincronizar) y lo que no existía en esa versión pasa a la papelera.
 * Antes se guarda un snapshot, así que restaurar también se puede deshacer.
 */
export async function restoreData(data, reason) {
  await snapshot(`antes de restaurar (${reason})`);
  const now = Date.now(), device = await getDeviceId();
  const keys = new Set([...(await syncKeys()), ...Object.keys(data).filter(isSyncKey)]);
  let changed = 0;
  for (const key of keys) {
    const cur = await store.get(key, null);
    const snap = data[key] ?? null;
    if (!snap && !key.startsWith("dr:")) continue; // sin esa sección en la versión: se deja como está
    if (!snap && !cur) continue;
    const next = restoreValue(key, cur, snap, now, device);
    if (cur && sameData(cur, next)) continue;
    await applyLocal(key, next);
    markDirty(key);
    changed++;
  }
  return changed;
}

export async function restoreSnapshot(key) {
  const s = await store.get(key);
  return restoreData(s.data, "snapshot del " + new Date(s.ts).toLocaleString("es-ES"));
}

// ---------- exportar / importar ----------
export async function exportJson() {
  const data = await collect();
  data["ui.trading"] = await store.get("ui.trading", null);
  const payload = { app: "radar", version: 1, exportedAt: new Date().toISOString(), device: await getDeviceId(), counts: counts(data), data };
  const blob = new Blob([JSON.stringify(payload, null, 1)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `radar-copia-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 3000);
  await store.set("lastExport", Date.now(), { silent: true });
  return payload.counts;
}

export async function readImportFile(file) {
  const text = await file.text();
  const j = JSON.parse(text);
  if (j?.app !== "radar" || !j.data) throw new Error("Este archivo no es una copia de Radar");
  return j;
}

export async function importJson(j) {
  const n = await restoreData(j.data, "importar archivo");
  if (j.data["ui.trading"]) await store.set("ui.trading", j.data["ui.trading"], { silent: true });
  return n;
}

export async function daysSinceExport() {
  const t = await store.get("lastExport", 0);
  return t ? (Date.now() - t) / 864e5 : Infinity;
}

// ---------- historial de GitHub ----------
export async function githubVersions() {
  const gh = github();
  if (!gh) return [];
  const cs = await gh.commits(40);
  return cs.map(c => ({ sha: c.sha, date: c.commit.author?.date || c.commit.committer?.date, message: c.commit.message }));
}

export async function restoreGithubVersion(sha, date) {
  const gh = github();
  const tree = await gh.tree(sha);
  const data = {};
  for (const [path, blob] of Object.entries(tree)) {
    if (!path.endsWith(".json")) continue;
    if (!path.startsWith("drawings/") && !SYNC_KEYS.includes(path.replace(/\.json$/, ""))) continue;
    const v = await gh.blobJson(blob);
    const key = keyForPath(path, v);
    if (key) data[key] = v;
  }
  return restoreData(data, "versión de GitHub del " + new Date(date).toLocaleString("es-ES"));
}
