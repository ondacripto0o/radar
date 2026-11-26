// Estado compartido del dibujo: herramienta activa y dibujo seleccionado.
const listeners = new Set();

export const drawState = {
  tool: null,        // null = modo navegar
  keep: false,       // seguir con la misma herramienta tras crear
  selected: null,    // { sym, id }
  activeView: null,  // último gráfico tocado
};

export function onDrawState(fn) { listeners.add(fn); return () => listeners.delete(fn); }
export function emitDrawState() { for (const fn of listeners) fn(drawState); }

export function setTool(tool) {
  drawState.tool = drawState.tool === tool ? null : tool;
  if (drawState.tool) drawState.selected = null;
  emitDrawState();
}

export function select(sym, id) {
  const same = drawState.selected?.sym === sym && drawState.selected?.id === id;
  if (same || (!sym && !drawState.selected)) return;
  drawState.selected = sym ? { sym, id } : null;
  emitDrawState();
}

export const isSelected = (sym, id) => drawState.selected?.sym === sym && drawState.selected?.id === id;
