// Listas y grupos: crear, renombrar, reordenar, borrar y mover pares entre listas.
import { allLists, listSymbols, getList, onLists, createList, renameList, deleteList, moveList, addSymbol, removeSymbol, moveSymbol, copySymbol, transferSymbol, setListKind, BUILTIN, KIND_LABEL } from "../core/lists.js";
import { shortName, exName } from "../core/symbols.js";
import * as store from "../core/store.js";
import { h, esc, toast } from "../core/util.js";
import { pickSymbol, askText, menu, confirmBox } from "./pickers.js";

export async function mountListas(el) {
  const open = new Set(await store.get("ui.listas.open", ["trading"]));
  let alive = true;

  const render = () => {
    const ls = allLists();
    el.innerHTML = "";
    const page = h(`<div class="page">
      <section class="panel">
        <div class="perfhead"><h2>Listas y grupos</h2><span class="sp"></span><button class="primary" data-new>＋ Nuevo grupo</button></div>
        <p class="muted small">Trading, Cartera y Watchlist vienen de serie. Tus grupos se ven como cuadrícula de gráficos en Trading (botón de la lista) o como tabla de rendimiento.</p>
      </section>
      ${ls.map((l, i) => {
        const syms = listSymbols(l.id);
        return `<section class="panel lgroup" data-l="${l.id}">
          <header>
            <div class="ord"><button class="lnk" data-lup ${i ? "" : "disabled"} aria-label="Subir lista">▲</button><button class="lnk" data-ldown ${i < ls.length - 1 ? "" : "disabled"} aria-label="Bajar lista">▼</button></div>
            <button class="lname" data-toggle aria-expanded="${open.has(l.id)}"><b>${esc(l.name)}</b><small>${KIND_LABEL[l.kind] || ""} · ${syms.length} par(es)</small></button>
            <button class="lnk" data-lmenu aria-label="Opciones de ${esc(l.name)}">⋯</button>
          </header>
          ${open.has(l.id) ? `<div class="litems">
            ${syms.map((s, j) => `<div class="litem" data-s="${esc(s)}">
              <span class="lsym"><b>${esc(shortName(s))}</b><small>${esc(exName(s))}</small></span>
              <button class="lnk" data-up ${j ? "" : "disabled"} aria-label="Subir">▲</button>
              <button class="lnk" data-down ${j < syms.length - 1 ? "" : "disabled"} aria-label="Bajar">▼</button>
              <button class="lnk" data-move>Mover…</button>
              <button class="lnk danger" data-rm aria-label="Quitar">✕</button>
            </div>`).join("") || '<p class="muted small">Vacía.</p>'}
            <div class="row" style="justify-content:flex-start"><button class="ghost" data-addsym>＋ Añadir par</button></div>
          </div>` : ""}
        </section>`;
      }).join("")}
    </div>`);
    el.appendChild(page);

    page.querySelector("[data-new]").onclick = async () => {
      const name = await askText("Nombre del grupo", "", { placeholder: "Ej.: Layer 1, Memes, Gaming" });
      if (!name) return;
      const kind = await menu("¿Cómo lo quieres ver?", [{ label: "Gráficos (como Trading)", value: "charts" }, { label: "Tabla de rendimiento (como Cartera)", value: "performance" }]);
      const id = await createList(name, kind || "charts");
      open.add(id); store.set("ui.listas.open", [...open]);
      toast("Grupo creado");
    };

    page.querySelectorAll(".lgroup").forEach(sec => {
      const id = sec.dataset.l, l = getList(id);
      sec.querySelector("[data-toggle]").onclick = () => { open.has(id) ? open.delete(id) : open.add(id); store.set("ui.listas.open", [...open]); render(); };
      sec.querySelector("[data-lup]").onclick = () => moveList(id, -1);
      sec.querySelector("[data-ldown]").onclick = () => moveList(id, 1);
      sec.querySelector("[data-lmenu]").onclick = async () => {
        const r = await menu(l.name, [
          { label: "Ver en cuadrícula de gráficos", value: "grid" },
          ...(id === "cartera" || id === "watchlist" ? [{ label: "Abrir la tabla", value: "table" }] : l.kind === "performance" ? [{ label: "Abrir la tabla", value: "table" }] : []),
          { label: "Renombrar", value: "rename" },
          ...(l.kind !== "watch" && !BUILTIN.includes(id) ? [{ label: l.kind === "charts" ? "Ver como tabla de rendimiento" : "Ver como gráficos", value: "kind" }] : []),
          ...(!BUILTIN.includes(id) ? [{ label: "Borrar grupo", value: "del", danger: true }] : []),
        ]);
        if (r === "grid") {
          const t = await store.get("ui.trading", {});
          await store.set("ui.trading", { ...t, mode: "list", list: { ...(t.list || { tf: "4h", cols: 2 }), listId: id } });
          location.hash = "#/trading";
        }
        if (r === "table") location.hash = id === "cartera" || id === "watchlist" ? `#/${id}` : `#/grupo/${id}`;
        if (r === "rename") { const n = await askText("Nuevo nombre", l.name); if (n) await renameList(id, n); }
        if (r === "kind") await setListKind(id, l.kind === "charts" ? "performance" : "charts");
        if (r === "del" && (await confirmBox("Borrar grupo", `¿Borrar «${l.name}»? Los pares no se borran de las otras listas.`, "Borrar"))) await deleteList(id);
      };
      sec.querySelector("[data-addsym]")?.addEventListener("click", async () => {
        const s = await pickSymbol(null);
        if (s) toast((await addSymbol(id, s)) ? `Añadido ${shortName(s)}` : "Ya estaba en la lista");
      });
      sec.querySelectorAll(".litem").forEach(row => {
        const s = row.dataset.s;
        row.querySelector("[data-up]").onclick = () => moveSymbol(id, s, -1);
        row.querySelector("[data-down]").onclick = () => moveSymbol(id, s, 1);
        row.querySelector("[data-rm]").onclick = () => removeSymbol(id, s);
        row.querySelector("[data-move]").onclick = async () => {
          const others = allLists().filter(x => x.id !== id);
          const r = await menu(shortName(s), [
            ...others.map(o => ({ label: `Mover a ${o.name}`, value: "mv:" + o.id })),
            { sep: "Dejarlo también aquí" },
            ...others.map(o => ({ label: `Copiar a ${o.name}`, value: "cp:" + o.id })),
          ]);
          if (!r) return;
          const to = r.slice(3);
          if (r.startsWith("mv:")) { await transferSymbol(s, id, to); toast(`Movido a ${getList(to).name}`); }
          else toast((await copySymbol(s, to)) ? `Copiado a ${getList(to).name}` : "Ya estaba en esa lista");
        };
      });
    });
  };

  const off = onLists(() => alive && render());
  render();
  return () => { alive = false; off(); };
}
