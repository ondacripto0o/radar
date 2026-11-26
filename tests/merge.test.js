// Pruebas de la fusión entre dispositivos. Ejecutar:  node --test tests/
import { test } from "node:test";
import assert from "node:assert/strict";
import { mergeDrawingDocs, mergeLists, mergeItems, mergeSettings, restoreValue, sameData, newer } from "../js/sync/merge.js";

const dr = (id, over = {}) => ({ id, type: "hline", points: [{ t: 1, p: 100 }], style: { color: "#7E57C2", width: 1, dash: "solid" }, createdAt: 1, updatedAt: 10, rev: 1, device: "pc-a", deleted: false, ...over });
const doc = (...ds) => ({ schema: 1, symbol: "BINANCE:ETHUSDT", drawings: Object.fromEntries(ds.map(d => [d.id, d])) });

test("editar el mismo dibujo en los dos: gana la edición más reciente", () => {
  const pc = doc(dr("a", { points: [{ t: 1, p: 110 }], updatedAt: 20, rev: 2, device: "pc-a" }));
  const movil = doc(dr("a", { points: [{ t: 1, p: 120 }], updatedAt: 30, rev: 2, device: "movil-b" }));
  assert.equal(mergeDrawingDocs(pc, movil).drawings.a.points[0].p, 120);
  assert.equal(mergeDrawingDocs(movil, pc).drawings.a.points[0].p, 120);
});

test("borrar en uno y editar después en el otro: gana la edición (no se pierde)", () => {
  const borrado = doc(dr("a", { deleted: true, deletedAt: 20, updatedAt: 20, rev: 2 }));
  const editado = doc(dr("a", { style: { color: "#F23645", width: 2, dash: "solid" }, updatedAt: 25, rev: 2, device: "movil-b" }));
  const m = mergeDrawingDocs(borrado, editado).drawings.a;
  assert.equal(m.deleted, false);
  assert.equal(m.style.color, "#F23645");
});

test("editar y luego borrar en el otro: gana el borrado (queda en la papelera)", () => {
  const editado = doc(dr("a", { updatedAt: 20, rev: 2 }));
  const borrado = doc(dr("a", { deleted: true, deletedAt: 30, updatedAt: 30, rev: 3, device: "movil-b" }));
  const m = mergeDrawingDocs(editado, borrado).drawings.a;
  assert.equal(m.deleted, true);
  assert.equal(m.points[0].p, 100, "el contenido sigue ahí para poder recuperarlo");
});

test("trabajar sin conexión en los dos: se conservan los dibujos nuevos de ambos", () => {
  const base = dr("a");
  const pc = doc(base, dr("b", { updatedAt: 40 }));
  const movil = doc(base, dr("c", { updatedAt: 41, device: "movil-b" }), dr("d", { updatedAt: 42, device: "movil-b" }));
  assert.deepEqual(Object.keys(mergeDrawingDocs(pc, movil).drawings).sort(), ["a", "b", "c", "d"]);
});

test("sin conexión: edito offline y el otro borra otra cosa → ambos cambios se aplican", () => {
  const remoto = doc(dr("a"), dr("b", { deleted: true, updatedAt: 50, rev: 2, device: "movil-b" }));
  const local = doc(dr("a", { points: [{ t: 1, p: 99 }], updatedAt: 45, rev: 2 }), dr("b"));
  const m = mergeDrawingDocs(local, remoto).drawings;
  assert.equal(m.a.points[0].p, 99);
  assert.equal(m.b.deleted, true);
});

test("la fusión es conmutativa, idempotente y asociativa", () => {
  const x = doc(dr("a", { updatedAt: 20, device: "pc-a" }), dr("b"));
  const y = doc(dr("a", { updatedAt: 20, device: "movil-b", points: [{ t: 1, p: 7 }] }), dr("c"));
  const z = doc(dr("b", { deleted: true, updatedAt: 60 }));
  assert.ok(sameData(mergeDrawingDocs(x, y), mergeDrawingDocs(y, x)), "conmutativa (con empate de fecha)");
  assert.ok(sameData(mergeDrawingDocs(x, x), x), "idempotente");
  assert.ok(sameData(mergeDrawingDocs(mergeDrawingDocs(x, y), z), mergeDrawingDocs(x, mergeDrawingDocs(y, z))), "asociativa");
});

test("borrado definitivo (purged) no resucita aunque el otro tenga la versión vieja", () => {
  const viejo = doc(dr("a", { updatedAt: 10 }));
  const purgado = doc({ id: "a", type: "hline", deleted: true, purged: true, updatedAt: 70, rev: 5, device: "pc-a" });
  const m = mergeDrawingDocs(viejo, purgado).drawings.a;
  assert.equal(m.purged, true);
  assert.equal(m.points, undefined);
});

test("listas: añadir en uno y quitar otro par en el otro", () => {
  const it = (pos, u, del = false) => ({ pos, updatedAt: u, deleted: del });
  const A = { schema: 1, lists: { trading: { id: "trading", name: "Trading", updatedAt: 5, items: { "BINANCE:ETHUSDT": it(1, 1), "BINANCE:SOLUSDT": it(2, 20) } } } };
  const B = { schema: 1, lists: { trading: { id: "trading", name: "Mi Trading", updatedAt: 9, items: { "BINANCE:ETHUSDT": it(1, 25, true) } } } };
  const m = mergeLists(A, B).lists.trading;
  assert.equal(m.name, "Mi Trading");
  assert.equal(m.items["BINANCE:ETHUSDT"].deleted, true);
  assert.equal(m.items["BINANCE:SOLUSDT"].deleted, false);
});

test("check-ins y layouts: se juntan los de los dos dispositivos", () => {
  const A = { schema: 1, items: { x: { id: "x", updatedAt: 1 } } };
  const B = { schema: 1, items: { y: { id: "y", updatedAt: 2 } } };
  assert.deepEqual(Object.keys(mergeItems(A, B).items).sort(), ["x", "y"]);
});

test("ajustes: cada sección gana por su propia fecha", () => {
  const A = { theme: { bg: "#111" }, account: { usd: 1000 }, ts: { theme: 50, account: 10 }, updatedAt: 50 };
  const B = { theme: { bg: "#222" }, account: { usd: 1170 }, ts: { theme: 20, account: 60 }, updatedAt: 60 };
  const m = mergeSettings(A, B);
  assert.equal(m.theme.bg, "#111");
  assert.equal(m.account.usd, 1170);
});

test("restaurar una versión: lo restaurado gana a lo actual al fusionar en otro dispositivo", () => {
  const actual = doc(dr("a", { points: [{ t: 1, p: 500 }], updatedAt: 100, rev: 4 }), dr("nuevo", { updatedAt: 90 }));
  const version = doc(dr("a", { points: [{ t: 1, p: 100 }], updatedAt: 10, rev: 1 }));
  const r = restoreValue("dr:BINANCE:ETHUSDT", actual, version, 200, "pc-a");
  assert.equal(r.drawings.a.points[0].p, 100);
  assert.equal(r.drawings.nuevo.deleted, true, "lo que no existía en esa versión va a la papelera");
  const otroDispositivo = mergeDrawingDocs(actual, r);
  assert.equal(otroDispositivo.drawings.a.points[0].p, 100);
  assert.equal(otroDispositivo.drawings.nuevo.deleted, true);
});

test("desempate: misma fecha → mayor rev gana", () => {
  assert.ok(newer({ updatedAt: 5, rev: 1 }, { updatedAt: 5, rev: 2 }));
  assert.ok(!newer({ updatedAt: 5, rev: 3 }, { updatedAt: 5, rev: 2 }));
});
