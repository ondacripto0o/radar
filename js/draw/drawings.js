// Dibujos por símbolo, guardados al instante en IndexedDB (un documento por símbolo).
// Cada dibujo: id, type, points [{t (UTC s), p (precio)}], style, text, locked, hidden,
// tfs (null = todas), createdAt, updatedAt, rev, device, deleted (+ deletedAt), purged.
// Nunca se borra un registro: borrar deja una marca (tombstone) para poder sincronizar.
import * as store from "../core/store.js";
import { uid } from "../core/util.js";
import { TOOLS } from "./model.js";

const PREFIX = "dr:";
const docs = new Map();
const loading = new Map();
const listeners = new Set();
const histListeners = new Set();
let deviceId = null;
const undoStack = [], redoStack = [];

export async function getDeviceId() {
  if (deviceId) return deviceId;
  deviceId = await store.get("deviceId", null);
  if (!deviceId) {
    const mobile = matchMedia("(pointer:coarse)").matches ? "movil" : "pc";
    deviceId = `${mobile}-${Math.random().toString(36).slice(2, 6)}`;
    await store.set("deviceId", deviceId);
  }
  return deviceId;
}

export function onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }
export function onHistory(fn) { histListeners.add(fn); return () => histListeners.delete(fn); }
const emit = sym => { for (const fn of listeners) fn(sym); };
const emitHist = () => { for (const fn of histListeners) fn(); };

export async function loadDoc(sym) {
  if (docs.has(sym)) return docs.get(sym);
  if (loading.has(sym)) return loading.get(sym);
  const p = (async () => {
    await getDeviceId();
    const d = (await store.get(PREFIX + sym, null)) || { schema: 1, symbol: sym, drawings: {} };
    docs.set(sym, d);
    loading.delete(sym);
    return d;
  })();
  loading.set(sym, p);
  return p;
}

/** Sustituye el documento de un símbolo con lo que llega de la sincronización. */
export async function replaceDoc(sym, doc) {
  docs.set(sym, doc);
  await store.set(PREFIX + sym, doc, { silent: true });
  emit(sym);
}

/** Dibujos vivos (no borrados) de un símbolo ya cargado. */
export function liveDrawings(sym) {
  const d = docs.get(sym);
  return d ? Object.values(d.drawings).filter(x => !x.deleted) : [];
}

export function getDrawing(sym, id) { return docs.get(sym)?.drawings[id] ?? null; }

async function persist(sym) { await store.set(PREFIX + sym, docs.get(sym)); }

function stamped(prev, next) {
  next.updatedAt = Math.max(Date.now(), (prev?.updatedAt || 0) + 1);
  next.rev = (prev?.rev || 0) + 1;
  next.device = deviceId;
  return next;
}

function record(op) {
  undoStack.push(op);
  if (undoStack.length > 300) undoStack.shift();
  redoStack.length = 0;
  emitHist();
}

/** Guarda (crea o actualiza) un dibujo. */
export async function put(sym, d, { history = true } = {}) {
  const doc = await loadDoc(sym);
  const prev = doc.drawings[d.id] ? structuredClone(doc.drawings[d.id]) : null;
  const next = stamped(prev, structuredClone(d));
  doc.drawings[d.id] = next;
  if (history) record({ sym, before: prev, after: structuredClone(next) });
  await persist(sym);
  emit(sym);
  return next;
}

export async function create(sym, type, points, extra = {}) {
  await getDeviceId();
  const now = Date.now();
  const d = {
    id: uid("d"), type, points, style: structuredClone(TOOLS[type].style), text: "",
    locked: false, hidden: false, tfs: null, createdAt: now, updatedAt: 0, rev: 0, device: deviceId, deleted: false, ...extra,
  };
  return put(sym, d);
}

export async function update(sym, id, patch) {
  const cur = getDrawing(sym, id);
  if (!cur) return null;
  return put(sym, { ...structuredClone(cur), ...patch });
}

/** Manda a la papelera (se puede recuperar). */
export async function remove(sym, ids) {
  for (const id of [].concat(ids)) {
    const cur = getDrawing(sym, id);
    if (cur && !cur.deleted) await put(sym, { ...structuredClone(cur), deleted: true, deletedAt: Date.now() });
  }
}

export async function restore(sym, ids) {
  for (const id of [].concat(ids)) {
    const cur = getDrawing(sym, id);
    if (cur && cur.deleted && !cur.purged) {
      const { deletedAt, ...rest } = structuredClone(cur);
      await put(sym, { ...rest, deleted: false });
    }
  }
}

/** Borrado definitivo: el contenido desaparece, queda solo la marca para que no "resucite" al sincronizar. */
export async function purge(sym, ids) {
  const doc = await loadDoc(sym);
  for (const id of [].concat(ids)) {
    const cur = doc.drawings[id];
    if (!cur) continue;
    const next = stamped(cur, { id, type: cur.type, deleted: true, purged: true, createdAt: cur.createdAt, deletedAt: cur.deletedAt || Date.now() });
    doc.drawings[id] = next;
  }
  // lo purgado ya no se puede deshacer
  for (const s of [undoStack, redoStack]) for (let i = s.length - 1; i >= 0; i--) if (s[i].sym === sym && [].concat(ids).includes((s[i].after || s[i].before)?.id)) s.splice(i, 1);
  await persist(sym);
  emit(sym);
  emitHist();
}

export async function duplicate(sym, id, shift) {
  const cur = getDrawing(sym, id);
  if (!cur) return null;
  const { id: _, createdAt, updatedAt, rev, ...rest } = structuredClone(cur);
  return create(sym, cur.type, shift(rest.points), { ...rest, locked: false });
}

// ---- deshacer / rehacer ----
export const canUndo = () => undoStack.length > 0;
export const canRedo = () => redoStack.length > 0;

async function applyState(sym, id, state) {
  const doc = await loadDoc(sym);
  const cur = doc.drawings[id];
  // deshacer una creación: desaparece sin pasar por la papelera
  const next = state ? structuredClone(state) : { id, type: cur?.type, deleted: true, purged: true, createdAt: cur?.createdAt, deletedAt: Date.now() };
  doc.drawings[id] = stamped(cur, next);
  await persist(sym);
  emit(sym);
}

export async function undo() {
  const op = undoStack.pop();
  if (!op) return null;
  await applyState(op.sym, (op.after || op.before).id, op.before);
  redoStack.push(op);
  emitHist();
  return op.sym;
}

export async function redo() {
  const op = redoStack.pop();
  if (!op) return null;
  await applyState(op.sym, (op.after || op.before).id, op.after);
  undoStack.push(op);
  emitHist();
  return op.sym;
}

// ---- para el panel de gestión ----
export async function allSymbols() {
  const ks = await store.keys(PREFIX);
  return ks.map(k => k.slice(PREFIX.length));
}

export async function allDocs() {
  const syms = await allSymbols();
  return Promise.all(syms.map(loadDoc));
}
