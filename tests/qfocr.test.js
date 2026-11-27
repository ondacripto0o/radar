// Lectura de capturas de Quantfury: el texto de abajo es lo que devolvió el lector con capturas reales
// (con sus errores típicos: puntos decimales perdidos, "at" leído como "2at"/"a0", símbolos raros).
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseQuantfury, fixPrice, fixAmount } from "../js/draw/qfocr.js";

test("BTC: repara decimales perdidos y separa stop y objetivos", () => {
  const raw = `SHORT $1,250 (80.02044250) (1 » owe 13.226
61,147.12 oo |
Average Price Sold 71807.99
$1250at6470000 * $1099at5650000 x A
Approx loss -5 72.64 Approx profit
$151at5500000 x [13.22`;
  const r = parseQuantfury(raw);
  assert.equal(r.side, "short");
  assert.equal(r.notional, 1250);
  assert.equal(r.entry, 61147.12);
  assert.equal(r.stop, 64700);
  assert.deepEqual(r.targets, [{ usd: 1099, price: 56500 }, { usd: 151, price: 55000 }]);
});

test("XLM: tamaño en la línea siguiente y 'at' pegado al precio", () => {
  const raw = `SHORT i Pa R 0.1700
1,250 (© 9,834.77576711) Se
0.1271 A 0.1650
Price Sold Vo NU
©1,250at0.1321 Xx ©1114 30.1200 X
@136a01170 x © 44.079`;
  const r = parseQuantfury(raw);
  assert.equal(r.notional, 1250);
  assert.equal(r.entry, 0.1271);
  assert.equal(r.stop, 0.1321);
  assert.deepEqual(r.targets.map(t => t.price), [0.12, 0.117]);
  assert.deepEqual(r.targets.map(t => t.usd), [1114, 136]);
});

test("el símbolo ♦ leído como 7 no estropea el tamaño ni los importes", () => {
  const raw = `SHORT
7 1,250 (7 9,834.77576711)
0.1271
Price Sold
71,250 at 0.1321 x 71,114 at 0.1200 x
7136 at 0.1170`;
  const r = parseQuantfury(raw);
  assert.equal(r.notional, 1250);
  assert.equal(r.stop, 0.1321);
  assert.deepEqual(r.targets, [{ usd: 1114, price: 0.12 }, { usd: 136, price: 0.117 }]);
});

test("captura real (botones verdes): ♦ leído como 9 en el tamaño y '3t' en vez de 'at'", () => {
  const raw = `SHORT 7 = 0.1700
91,250 (©9,834.77576711) =
0.1271
Price Sold Vo xl AN
©1,2503t0.1321 XX $91,114 3t0.1200 X AhAaH
@136at01170 x a`;
  const r = parseQuantfury(raw);
  assert.equal(r.notional, 1250);
  assert.equal(r.entry, 0.1271);
  assert.equal(r.stop, 0.1321);
  assert.deepEqual(r.targets, [{ usd: 1114, price: 0.12 }, { usd: 136, price: 0.117 }]);
});

test("reparaciones sueltas", () => {
  assert.equal(fixPrice("6470000", 61147.12), 64700);
  assert.equal(fixPrice("01200", 0.1271), 0.12);
  assert.equal(fixAmount("1,2502", 1250), 1250);
});
