// Almacén clave-valor en IndexedDB. Si IndexedDB no está disponible
// (modo privado de algunos navegadores), usa memoria y avisa.

const DB_NAME = "radar";
const DB_VERSION = 1;
let dbp = null;
let memory = null;

function open() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    let req;
    try { req = indexedDB.open(DB_NAME, DB_VERSION); } catch (e) { reject(e); return; }
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("kv")) db.createObjectStore("kv");
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  }).catch(e => {
    console.warn("IndexedDB no disponible, se usa memoria", e);
    memory = new Map();
    return null;
  });
  return dbp;
}

function tx(db, mode, fn) {
  return new Promise((resolve, reject) => {
    const t = db.transaction("kv", mode);
    const r = fn(t.objectStore("kv"));
    t.oncomplete = () => resolve(r?.result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}

export async function get(key, def) {
  const db = await open();
  if (!db) return memory.has(key) ? structuredClone(memory.get(key)) : def;
  const v = await tx(db, "readonly", s => s.get(key));
  return v === undefined ? def : v;
}

const setListeners = new Set();
/** Avisa de cada guardado (lo usa la sincronización para saber qué subir). */
export function onSet(fn) { setListeners.add(fn); return () => setListeners.delete(fn); }

export async function set(key, value, { silent = false } = {}) {
  const db = await open();
  if (!db) memory.set(key, structuredClone(value));
  else await tx(db, "readwrite", s => s.put(value, key));
  if (!silent) for (const fn of setListeners) fn(key);
}

export async function del(key) {
  const db = await open();
  if (!db) { memory.delete(key); return; }
  await tx(db, "readwrite", s => s.delete(key));
}

/** Claves que empiezan por `prefix`. */
export async function keys(prefix) {
  const db = await open();
  if (!db) return [...memory.keys()].filter(k => k.startsWith(prefix));
  return tx(db, "readonly", s => s.getAllKeys(IDBKeyRange.bound(prefix, prefix + "￿")));
}

export async function isPersistent() {
  await open();
  return !memory;
}
