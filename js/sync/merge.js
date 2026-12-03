// Fusión de datos entre dispositivos. Funciones puras (sin navegador) para poder probarlas con Node.
// Regla: cada registro tiene id + updatedAt (+ rev, device). Gana la versión más reciente.
// Nunca se pierde un registro: los borrados son marcas (deleted: true) que también se fusionan.

/** ¿Gana b sobre a? Desempate determinista para que los dos dispositivos lleguen al mismo resultado. */
export function newer(a, b) {
  if (!a) return true;
  if (!b) return false;
  if ((b.updatedAt || 0) !== (a.updatedAt || 0)) return (b.updatedAt || 0) > (a.updatedAt || 0);
  if ((b.rev || 0) !== (a.rev || 0)) return (b.rev || 0) > (a.rev || 0);
  if ((b.device || "") !== (a.device || "")) return (b.device || "") > (a.device || "");
  return JSON.stringify(b) > JSON.stringify(a);
}

/** Fusiona dos mapas id → registro. */
export function mergeMaps(a = {}, b = {}) {
  const out = {};
  for (const id of new Set([...Object.keys(a), ...Object.keys(b)])) out[id] = newer(a[id], b[id]) ? b[id] : a[id];
  return out;
}

/** Documento de dibujos de un símbolo: { schema, symbol, drawings: {id: d} } */
export function mergeDrawingDocs(a, b) {
  if (!a) return b;
  if (!b) return a;
  return { schema: Math.max(a.schema || 1, b.schema || 1), symbol: a.symbol || b.symbol, drawings: mergeMaps(a.drawings, b.drawings) };
}

/** Listas: los campos de cada lista por su updatedAt; los pares, uno a uno. */
export function mergeLists(a, b) {
  if (!a) return b;
  if (!b) return a;
  const lists = {};
  for (const id of new Set([...Object.keys(a.lists || {}), ...Object.keys(b.lists || {})])) {
    const la = a.lists?.[id], lb = b.lists?.[id];
    if (!la || !lb) { lists[id] = la || lb; continue; }
    const base = newer(la, lb) ? lb : la;
    lists[id] = { ...base, items: mergeMaps(la.items, lb.items) };
  }
  return { schema: 1, lists };
}

/** Colecciones simples { items: {id: x} } (layouts, check-ins). */
export function mergeItems(a, b) {
  if (!a) return b;
  if (!b) return a;
  return { ...a, ...b, items: mergeMaps(a.items, b.items) };
}

/** Ajustes: cada sección (theme, mas, draw, account) gana por su propia fecha (ts). */
export function mergeSettings(a, b) {
  if (!a) return b;
  if (!b) return a;
  const keys = new Set([...Object.keys(a.ts || {}), ...Object.keys(b.ts || {}), "theme", "mas", "draw", "account", "book"]);
  const out = { ...a, ts: { ...(a.ts || {}) } };
  for (const k of keys) {
    const ta = a.ts?.[k] || 0, tb = b.ts?.[k] || 0;
    if (tb > ta || (tb === ta && b[k] !== undefined && a[k] === undefined)) { out[k] = b[k]; out.ts[k] = tb; }
  }
  out.updatedAt = Math.max(a.updatedAt || 0, b.updatedAt || 0);
  return out;
}

export function mergeFor(key) {
  if (key.startsWith("dr:")) return mergeDrawingDocs;
  return { lists: mergeLists, layouts: mergeItems, checkins: mergeItems, newsread: mergeItems, settings: mergeSettings }[key] || null;
}

/** Igualdad estable (orden de claves indiferente). */
export function sameData(a, b) { return stable(a) === stable(b); }
function stable(v) {
  if (Array.isArray(v)) return "[" + v.map(stable).join(",") + "]";
  if (v && typeof v === "object") return "{" + Object.keys(v).sort().map(k => JSON.stringify(k) + ":" + stable(v[k])).join(",") + "}";
  return JSON.stringify(v);
}

// ---------- restaurar una versión como si fueran cambios nuevos ----------
// Restaurar no puede "ir hacia atrás" en el tiempo: el otro dispositivo pensaría que lo suyo es más nuevo.
// Así que lo restaurado se escribe con fecha de ahora, y lo que no existía en esa versión se marca como borrado.
const strip = x => { if (!x) return x; const { updatedAt, rev, device, ...r } = x; return r; };

function restoreMap(cur = {}, snap = {}, now, device) {
  const out = { ...cur };
  for (const id of new Set([...Object.keys(cur), ...Object.keys(snap)])) {
    const c = cur[id], s = snap[id];
    const target = s || (c && !c.deleted ? { ...c, deleted: true, deletedAt: now } : null);
    if (!target) continue;
    if (c && sameData(strip(c), strip(target))) continue;
    out[id] = { ...target, updatedAt: Math.max(now, (c?.updatedAt || 0) + 1), rev: Math.max(c?.rev || 0, s?.rev || 0) + 1, device };
  }
  return out;
}

export function restoreValue(key, cur, snap, now, device) {
  if (key.startsWith("dr:")) {
    const base = snap || cur;
    return { schema: 1, symbol: base.symbol, drawings: restoreMap(cur?.drawings, snap?.drawings || {}, now, device) };
  }
  if (key === "lists") {
    const lists = {};
    for (const id of new Set([...Object.keys(cur?.lists || {}), ...Object.keys(snap?.lists || {})])) {
      const c = cur?.lists?.[id], s = snap?.lists?.[id];
      const cm = c && { ...c, items: undefined }, sm = s && { ...s, items: undefined };
      const meta = restoreMap(cm ? { x: cm } : {}, sm ? { x: sm } : {}, now, device).x || cm || sm;
      lists[id] = { ...meta, items: restoreMap(c?.items, s?.items || {}, now, device) };
    }
    return { schema: 1, lists };
  }
  if (key === "layouts" || key === "checkins" || key === "newsread") return { ...(snap || cur), items: restoreMap(cur?.items, snap?.items || {}, now, device) };
  if (key === "settings") {
    const s = snap || cur;
    return { ...s, ts: Object.fromEntries(["theme", "mas", "draw", "account", "book"].map(k => [k, now])), updatedAt: now };
  }
  return snap;
}
