// Tipos de dibujo, categorías (para ocultar por tipo) y estilos por defecto.

export const CATEGORIES = {
  trade: "Trades (posiciones)",
  level: "Niveles (líneas horizontales)",
  line: "Líneas, rayos y flechas",
  fib: "Fibonacci",
  shape: "Rectángulos",
  text: "Textos",
};

// points: cuántos toques hacen falta para crearlo
export const TOOLS = {
  hline:  { label: "Línea horizontal", short: "Horizontal", cat: "level", points: 1, icon: "M3 12h18", style: { color: "#7E57C2", width: 1, dash: "solid" } },
  hray:   { label: "Rayo horizontal", short: "Rayo H", cat: "level", points: 1, icon: "M5 12h16M5 9v6", style: { color: "#7E57C2", width: 1, dash: "solid" } },
  trend:  { label: "Línea de tendencia", short: "Tendencia", cat: "line", points: 2, icon: "M4 19L20 5", style: { color: "#F48FB1", width: 1, dash: "solid" } },
  ray:    { label: "Rayo", short: "Rayo", cat: "line", points: 2, icon: "M4 19L20 5M4 19l0 0", style: { color: "#F48FB1", width: 1, dash: "solid" } },
  vline:  { label: "Línea vertical", short: "Vertical", cat: "line", points: 1, icon: "M12 3v18", style: { color: "#2962FF", width: 1, dash: "solid" } },
  arrow:  { label: "Flecha", short: "Flecha", cat: "line", points: 2, icon: "M5 19L19 5M19 5h-7M19 5v7", style: { color: "#F23645", width: 2, dash: "solid" } },
  rect:   { label: "Rectángulo", short: "Rectángulo", cat: "shape", points: 2, icon: "M4 6h16v12H4z", style: { color: "#2962FF", width: 1, dash: "solid", fill: 0.15 } },
  fib:    { label: "Fibonacci de retroceso", short: "Fibonacci", cat: "fib", points: 2, icon: "M4 5h16M4 9h16M4 13h16M4 19h16", style: { color: "#787B86", width: 1, dash: "solid" } },
  long:   { label: "Posición larga", short: "Larga", cat: "trade", points: 1, icon: "M4 14h16M4 14V5h16v9M4 14v5h16v-5", style: { color: "#089981", width: 1, dash: "solid" } },
  short:  { label: "Posición corta", short: "Corta", cat: "trade", points: 1, icon: "M4 10h16M4 10V5h16v5M4 10v9h16v-9", style: { color: "#F23645", width: 1, dash: "solid" } },
  text:   { label: "Texto", short: "Texto", cat: "text", points: 1, icon: "M5 6h14M12 6v13", style: { color: "#131722", width: 1, dash: "solid", fontSize: 14 } },
};

export const TOOL_ORDER = ["hline", "hray", "trend", "ray", "vline", "arrow", "rect", "fib", "long", "short", "text"];

export const FIB_LEVELS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];
export const FIB_COLORS = ["#787B86", "#F23645", "#FF9800", "#4CAF50", "#089981", "#00BCD4", "#787B86"];

export const DASHES = { solid: [], dashed: [6, 4], dotted: [2, 3] };
export const DASH_LABELS = { solid: "Continua", dashed: "Discontinua", dotted: "Punteada" };

export const typeLabel = t => TOOLS[t]?.label ?? t;
export const catOf = d => TOOLS[d.type]?.cat ?? "line";
