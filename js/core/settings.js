// Ajustes: tema del gráfico y medias móviles. Colores sacados de tu TradingView.
import * as store from "./store.js";

export const DEFAULT_THEME = {
  bg: "#B0B0B0",          // fondo del gráfico
  grid: "#9C9C9C",        // cuadrícula
  text: "#131722",        // textos y escalas
  scaleBorder: "#9C9C9C",
  crosshair: "#758696",
  upBody: "#FFFFFF", upBorder: "#000000", upWick: "#000000",
  downBody: "#000000", downBorder: "#000000", downWick: "#000000",
};

export const THEME_LABELS = {
  bg: "Fondo", grid: "Cuadrícula", text: "Textos y escalas", scaleBorder: "Borde de escalas", crosshair: "Cruz",
  upBody: "Vela alcista", upBorder: "Borde alcista", upWick: "Mecha alcista",
  downBody: "Vela bajista", downBorder: "Borde bajista", downWick: "Mecha bajista",
};

export const DEFAULT_MAS = [
  { id: "sma8", type: "SMA", period: 8, color: "#64B5F6", width: 1, visible: false, builtin: true },
  { id: "sma20", type: "SMA", period: 20, color: "#2962FF", width: 1, visible: true, builtin: true },
  { id: "sma200", type: "SMA", period: 200, color: "#B22833", width: 2, visible: true, builtin: true },
];

/** Cuenta para calcular el riesgo de las posiciones. ccy: moneda en la que mides la cuenta. */
// qtyStep: paso mínimo de cantidad que te deja poner tu broker (p. ej. 0.001 en Quantfury); 0 = sin redondear
export const DEFAULT_ACCOUNT = { ccy: "USD", usd: 1000, btc: 0.02, riskMode: "usd", riskPct: 1, riskUsd: 60, qtyStep: 0, tp1Share: 50, autoBalance: true };

/** Colores rápidos para dibujos (los de tu captura + básicos). */
export const DRAW_PALETTE = ["#7E57C2", "#F48FB1", "#F23645", "#089981", "#2962FF", "#FF9800", "#000000", "#FFFFFF", "#C8E6C9", "#B2EBF2", "#FCCBCD", "#787B86"];

const KEY = "settings";
let current = null;
const listeners = new Set();

export async function loadSettings() {
  const s = await store.get(KEY, null);
  current = {
    schema: 1,
    theme: { ...DEFAULT_THEME, ...(s?.theme || {}) },
    mas: s?.mas?.length ? s.mas : structuredClone(DEFAULT_MAS),
    draw: { magnet: true, hidden: {}, hideAll: false, ...(s?.draw || {}) },
    account: { ...DEFAULT_ACCOUNT, ...(s?.account || {}) },
    book: { visible: false, ...(s?.book || {}) }, // indicador «Libro» (órdenes esperando)
    ts: s?.ts || {},          // fecha de cambio de cada sección (para fusionar entre dispositivos)
    updatedAt: s?.updatedAt || 0,
  };
  return current;
}

export const settings = () => current;

export async function saveSettings(patch) {
  const now = Date.now();
  const ts = { ...(current.ts || {}) };
  for (const k of Object.keys(patch)) ts[k] = Math.max(now, (ts[k] || 0) + 1);
  current = { ...current, ...patch, ts, updatedAt: now };
  await store.set(KEY, current);
  for (const fn of listeners) fn(current);
}

/** Sustituye los ajustes por los que llegan de la sincronización (ya guardados). */
export async function replaceSettings(v) {
  await store.set(KEY, v, { silent: true });
  await loadSettings();
  for (const fn of listeners) fn(current);
}

export function onSettings(fn) { listeners.add(fn); return () => listeners.delete(fn); }
