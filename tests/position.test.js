// Cálculo de la posición igual que Quantfury, comprobado con dos órdenes reales (27 nov 2026).
import { test } from "node:test";
import assert from "node:assert/strict";
import { positionStats } from "../js/draw/position.js";

const acc = { ccy: "USD", usd: 1000, riskMode: "usd", riskUsd: 60, tp1Share: 50 };
const near = (a, b, tol = 0.011) => assert.ok(Math.abs(a - b) <= tol, `${a} ≠ ${b}`);

test("short XLM: 1,250 $ a 0.1271, stop 0.1321, TP1 1,114 $ a 0.1200, TP2 136 $ a 0.1170, spread 0.0001", () => {
  const d = { type: "short", points: [{ t: 1, p: 0.1271 }, { t: 2, p: 0.12 }, { t: 2, p: 0.1321 }, { t: 2, p: 0.117 }], trade: { notional: 1250, tp1Usd: 1114, spread: 0.0001 } };
  const s = positionStats(d, acc, 60000);
  near(s.qty, 9834.77576711, 1e-6);   // Quantfury: 9,834.77576711 XLM
  near(s.riskUsd, 49.67);              // Approx loss 49.67
  near(s.reward1Usd, 61.79);           // Approx profit 61.79
  near(s.reward2Usd, 10.75);           // Approx profit 10.75
  near(s.tp1Usd, 1114, 1e-6);
  near(s.tp2Usd, 136, 1e-6);
});

test("short BTC: 1,250 $ a 61,147.12, stop 64,700, TP1 1,099 $ a 56,500, TP2 151 $ a 55,000, spread 0.01", () => {
  const d = { type: "short", points: [{ t: 1, p: 61147.12 }, { t: 2, p: 56500 }, { t: 2, p: 64700 }, { t: 2, p: 55000 }], trade: { notional: 1250, tp1Usd: 1099, spread: 0.01 } };
  const s = positionStats(d, acc, 60000);
  near(s.qty, 0.0204425, 1e-7);        // Quantfury: ₿0.02044250
  near(s.riskUsd, 72.64);              // Approx loss 72.64
  near(s.reward1Usd, 83.51, 0.015);    // Approx profit 83.51 (Quantfury redondea su precio medio)
  near(s.reward2Usd, 15.18);           // Approx profit 15.18
});

test("tamaño sugerido: la pérdida con medio spread es justo el riesgo planeado", () => {
  const d = { type: "long", points: [{ t: 1, p: 100 }, { t: 2, p: 110 }, { t: 2, p: 95 }], trade: { spread: 0.02 } };
  const s = positionStats(d, acc, 60000);
  near(s.riskUsd, 60, 1e-9);
  near(s.suggestedUsd, s.positionUsd, 1e-9);
});
