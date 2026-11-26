// Historial de check-ins previos al trade. Mismo patrón que el resto (updatedAt/deleted) para sincronizar.
import * as store from "./store.js";

const KEY = "checkins";
let data = null;

export async function loadCheckins() {
  data ??= await store.get(KEY, null) || { schema: 1, items: {} };
  return data;
}

export async function replaceCheckins(v) {
  data = v;
  await store.set(KEY, v, { silent: true });
}

export async function listCheckins() {
  await loadCheckins();
  return Object.values(data.items).filter(c => !c.deleted).sort((a, b) => b.tradeAt - a.tradeAt);
}

export async function getCheckin(id) { await loadCheckins(); return data.items[id] || null; }

export async function saveCheckin(rec) {
  await loadCheckins();
  const prev = data.items[rec.id];
  data.items[rec.id] = { ...rec, updatedAt: Math.max(Date.now(), (prev?.updatedAt || 0) + 1), deleted: false };
  await store.set(KEY, data);
  return data.items[rec.id];
}

export async function deleteCheckin(id) {
  await loadCheckins();
  const c = data.items[id];
  if (!c) return;
  data.items[id] = { ...c, deleted: true, updatedAt: Math.max(Date.now(), c.updatedAt + 1) };
  await store.set(KEY, data);
}
