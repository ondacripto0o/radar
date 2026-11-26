// Ajustes: tema del gráfico, medias móviles y lista Trading.
import { settings, saveSettings, DEFAULT_THEME, THEME_LABELS, DEFAULT_MAS } from "../core/settings.js";
import { listSymbols, setListSymbols } from "../core/lists.js";
import { normalizeSym } from "../core/symbols.js";
import { h, esc, toast, uid } from "../core/util.js";
import { confirmBox } from "./pickers.js";
import { getConfig, connect, disconnect, syncNow, onSyncState } from "../sync/sync.js";
import { exportJson, readImportFile, importJson, daysSinceExport, listSnapshots, restoreSnapshot, githubVersions, restoreGithubVersion } from "../sync/backup.js";

export function mountAjustes(el) {
  el.innerHTML = "";
  const page = h(`<div class="page">
    <section class="panel">
      <h2>Colores del gráfico</h2>
      <p class="muted">Sacados de tu TradingView. Los cambios se ven al momento.</p>
      <div class="colors"></div>
      <div class="row"><button class="ghost" data-reset-theme>Restablecer mis colores de TradingView</button></div>
    </section>
    <section class="panel">
      <h2>Medias móviles</h2>
      <div class="malist"></div>
      <div class="row"><button class="ghost left" data-reset-ma>Restablecer 8 / 20 / 200</button><button class="primary" data-add-ma>＋ Añadir media</button></div>
    </section>
    <section class="panel">
      <h2>Lista Trading</h2>
      <p class="muted">Para crear grupos, reordenar o mover pares entre listas usa <a href="#/listas">Listas y grupos</a>. Aquí puedes pegar la lista Trading de golpe: un par por línea. Sin prefijo se usa Binance (ETHUSDT). Otros: COINBASE:BTCUSD, GATE:BRETTUSDT.</p>
      <textarea class="inp" rows="10" spellcheck="false" aria-label="Pares de la lista Trading"></textarea>
      <div class="row"><button class="primary" data-save-list>Guardar lista</button></div>
    </section>
    <section class="panel" id="sync"></section>
    <section class="panel" id="copias"></section>
    <section class="panel">
      <h2>Acerca de</h2>
      <p class="muted small">Gráficos hechos con <a href="https://www.tradingview.com/lightweight-charts/" target="_blank" rel="noopener">TradingView Lightweight Charts™</a> (licencia Apache 2.0) · Copyright © TradingView, Inc. · <a href="https://www.tradingview.com/" target="_blank" rel="noopener">tradingview.com</a></p>
    </section>
  </div>`);
  el.appendChild(page);
  // sincronización y copias primero: es lo más importante
  page.prepend(page.querySelector("#copias"));
  page.prepend(page.querySelector("#sync"));
  const offSync = renderSyncPanel(page.querySelector("#sync"));
  renderCopias(page.querySelector("#copias"));

  const colors = page.querySelector(".colors");
  const renderColors = () => {
    const t = settings().theme;
    colors.innerHTML = Object.keys(DEFAULT_THEME).map(k =>
      `<label class="color"><input type="color" data-k="${k}" value="${t[k]}"><span>${THEME_LABELS[k]}</span><code>${t[k]}</code></label>`).join("");
    colors.querySelectorAll("input").forEach(inp => (inp.oninput = () => {
      inp.nextElementSibling.nextElementSibling.textContent = inp.value.toUpperCase();
      saveSettings({ theme: { ...settings().theme, [inp.dataset.k]: inp.value.toUpperCase() } });
    }));
  };
  renderColors();
  page.querySelector("[data-reset-theme]").onclick = async () => { await saveSettings({ theme: { ...DEFAULT_THEME } }); renderColors(); toast("Colores restablecidos"); };

  const malist = page.querySelector(".malist");
  const renderMas = () => {
    malist.innerHTML = settings().mas.map((m, i) => `<div class="marow" data-i="${i}">
      <input type="checkbox" data-f="visible" ${m.visible ? "checked" : ""} aria-label="Visible">
      <select data-f="type" aria-label="Tipo"><option ${m.type === "SMA" ? "selected" : ""}>SMA</option><option ${m.type === "EMA" ? "selected" : ""}>EMA</option></select>
      <input type="number" data-f="period" min="1" max="1000" value="${m.period}" aria-label="Periodo">
      <input type="color" data-f="color" value="${m.color}" aria-label="Color">
      <select data-f="width" aria-label="Grosor">${[1, 2, 3, 4].map(w => `<option value="${w}" ${m.width === w ? "selected" : ""}>${w}px</option>`).join("")}</select>
      <button class="lnk" data-del aria-label="Quitar">✕</button>
    </div>`).join("");
    malist.querySelectorAll(".marow").forEach(row => {
      const i = +row.dataset.i;
      row.querySelectorAll("[data-f]").forEach(inp => (inp.onchange = () => {
        const f = inp.dataset.f;
        const v = f === "visible" ? inp.checked
          : f === "period" || f === "width" ? Math.max(1, Math.round(+inp.value) || 1)
          : f === "color" ? inp.value.toUpperCase() : inp.value;
        const mas = settings().mas.map((m, j) => (j === i ? { ...m, [f]: v } : m));
        saveSettings({ mas });
      }));
      row.querySelector("[data-del]").onclick = () => { saveSettings({ mas: settings().mas.filter((_, j) => j !== i) }).then(renderMas); };
    });
  };
  renderMas();
  page.querySelector("[data-add-ma]").onclick = async () => {
    await saveSettings({ mas: [...settings().mas, { id: uid("ma"), type: "EMA", period: 50, color: "#FF9800", width: 1, visible: true }] });
    renderMas();
  };
  page.querySelector("[data-reset-ma]").onclick = async () => {
    if (!(await confirmBox("Medias", "¿Volver a SMA 8 / 20 / 200 y quitar las demás?", "Restablecer"))) return;
    await saveSettings({ mas: structuredClone(DEFAULT_MAS) }); renderMas();
  };

  const ta = page.querySelector("textarea");
  ta.value = listSymbols("trading").join("\n");
  page.querySelector("[data-save-list]").onclick = async () => {
    const syms = [...new Set(ta.value.split(/[\s,;]+/).map(normalizeSym).filter(Boolean))];
    if (!syms.length) { toast("La lista no puede quedar vacía"); return; }
    await setListSymbols("trading", syms);
    ta.value = syms.join("\n");
    toast("Lista guardada");
  };
  return () => offSync();
}

const fmtWhen = ts => new Date(ts).toLocaleString("es-ES", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

// ---------- GitHub ----------
function renderSyncPanel(box) {
  let off = () => {};
  const draw = () => {
    off();
    const cfg = getConfig();
    if (!cfg) {
      box.innerHTML = `<h2>Copia y sincronización con GitHub</h2>
        <p class="muted">Ahora todo se guarda solo en este navegador. Conecta tu repo privado <b>radar-data</b> para tener copia (cada cambio es un commit) y ver lo mismo en el PC y en el móvil.</p>
        <details class="howto"><summary>Cómo crear el repo y el token (paso a paso)</summary>
          <ol>
            <li>En GitHub, arriba a la derecha <b>+ → New repository</b>. Nombre: <code>radar-data</code>. Marca <b>Private</b> y <b>Add a README file</b>. Pulsa <b>Create repository</b>.</li>
            <li>Ve a tu foto → <b>Settings</b> → abajo del todo <b>Developer settings</b> → <b>Personal access tokens</b> → <b>Fine-grained tokens</b> → <b>Generate new token</b>.</li>
            <li><b>Token name</b>: «Radar». <b>Expiration</b>: la más larga que te deje (apunta la fecha para renovarlo).</li>
            <li><b>Repository access</b>: <b>Only select repositories</b> → elige solo <b>radar-data</b>.</li>
            <li><b>Permissions → Repository permissions</b>: busca <b>Contents</b> y ponlo en <b>Read and write</b>; busca <b>Workflows</b> y ponlo también en <b>Read and write</b> (sirve para que Radar instale solo el robot de noticias). Metadata se pone sola en Read-only. Nada más.</li>
            <li><b>Generate token</b> y copia el código que empieza por <code>github_pat_</code>. GitHub solo lo enseña una vez.</li>
            <li>Pégalo aquí abajo. Haz lo mismo en el móvil (puedes usar el mismo token o crear otro).</li>
          </ol>
          <p class="small">El token solo sirve para ese repo y solo se guarda en este navegador. No lo pegues en ningún otro sitio.</p>
        </details>
        <div class="form2">
          <label>Tu usuario de GitHub<input class="inp" data-owner autocomplete="off" spellcheck="false" placeholder="tu-usuario"></label>
          <label>Repo<input class="inp" data-repo value="radar-data" autocomplete="off" spellcheck="false"></label>
          <label>Token<input class="inp" data-token type="password" autocomplete="off" placeholder="github_pat_…"></label>
        </div>
        <div class="row"><button class="primary" data-connect>Conectar y probar</button></div>`;
      box.querySelector("[data-connect]").onclick = async () => {
        const owner = box.querySelector("[data-owner]").value, repo = box.querySelector("[data-repo]").value, token = box.querySelector("[data-token]").value;
        if (!owner.trim() || !repo.trim() || !token.trim()) { toast("Rellena usuario, repo y token"); return; }
        const b = box.querySelector("[data-connect]"); b.disabled = true; b.textContent = "Probando…";
        try {
          const r = await connect({ owner, repo, token });
          toast(r.private ? `Conectado a ${r.fullName} ✓` : `Conectado, pero ${r.fullName} es PÚBLICO: hazlo privado en GitHub`, 6000);
          draw();
        } catch (e) { toast(`No se pudo conectar: ${e.message}`, 6000); b.disabled = false; b.textContent = "Conectar y probar"; }
      };
      return;
    }
    box.innerHTML = `<h2>Copia y sincronización con GitHub</h2>
      <p>Conectado a <b>${esc(cfg.owner)}/${esc(cfg.repo)}</b> (rama ${esc(cfg.branch)}).</p>
      <div class="syncline"></div>
      <div class="row"><button class="ghost left danger" data-disc>Desconectar este dispositivo</button><button class="ghost" data-versions>Historial de versiones</button><button class="primary" data-now>Sincronizar ahora</button></div>
      <div class="versions"></div>`;
    const line = box.querySelector(".syncline");
    off = onSyncState(s => {
      const t = { ok: "✓ Todo guardado en GitHub", pending: "Hay cambios esperando a subirse…", syncing: "Sincronizando…", offline: "Sin conexión: los cambios esperan aquí y se subirán solos", error: `⚠️ Error: ${s.message}. No se ha borrado nada; se reintentará.`, local: "" }[s.status];
      line.innerHTML = `<p class="${s.status === "error" ? "down" : "muted"}">${esc(t)}${s.pending ? ` · ${s.pending} archivo(s) pendiente(s)` : ""}${s.lastSync ? ` · última vez ${fmtWhen(s.lastSync)}` : ""}</p>`;
    });
    box.querySelector("[data-now]").onclick = () => syncNow();
    box.querySelector("[data-disc]").onclick = async () => {
      if (!(await confirmBox("Desconectar", "Se borra el token de este navegador. Tus datos siguen aquí y en GitHub.", "Desconectar"))) return;
      await disconnect(); draw();
    };
    box.querySelector("[data-versions]").onclick = () => showVersions(box.querySelector(".versions"));
  };
  draw();
  return () => off();
}

async function showVersions(box) {
  box.innerHTML = '<p class="muted">Cargando historial…</p>';
  try {
    const vs = await githubVersions();
    box.innerHTML = `<div class="symgroup">Últimas versiones (cada una es un guardado)</div>` + vs.map(v =>
      `<div class="verrow"><span><b>${fmtWhen(v.date)}</b><small>${esc(v.message.split("\n")[0])}</small></span><button class="ghost" data-sha="${v.sha}" data-date="${esc(v.date)}">Restaurar</button></div>`).join("");
    box.querySelectorAll("[data-sha]").forEach(b => (b.onclick = async () => {
      if (!(await confirmBox("Restaurar versión", `Tus datos volverán a como estaban el ${fmtWhen(b.dataset.date)}. Lo que no existía entonces irá a la papelera. Antes se guarda un snapshot, así que se puede deshacer.`, "Restaurar"))) return;
      b.disabled = true; b.textContent = "Restaurando…";
      try { const n = await restoreGithubVersion(b.dataset.sha, b.dataset.date); toast(`Versión restaurada (${n} archivo(s) cambiados)`); }
      catch (e) { toast("No se pudo restaurar: " + e.message, 6000); }
      b.disabled = false; b.textContent = "Restaurar";
    }));
  } catch (e) { box.innerHTML = `<p class="down">${esc(e.message)}</p>`; }
}

// ---------- copias locales ----------
async function renderCopias(box) {
  const days = await daysSinceExport();
  const snaps = await listSnapshots();
  box.innerHTML = `<h2>Copias de seguridad</h2>
    ${days > 7 ? `<p class="warnbox">${days === Infinity ? "Todavía no has descargado ninguna copia." : `Hace ${Math.floor(days)} días de tu última copia descargada.`} Descarga una y guárdala en tu nube o en el ordenador.</p>` : `<p class="muted">Última copia descargada hace ${Math.max(0, Math.floor(days))} día(s).</p>`}
    <div class="row" style="justify-content:flex-start"><button class="primary" data-exp>Descargar copia (JSON)</button><button class="ghost" data-imp>Importar copia…</button><input type="file" accept=".json,application/json" hidden data-file></div>
    <div class="symgroup">Snapshots automáticos en este dispositivo (últimos 20)</div>
    <p class="small muted">Se guarda uno al abrir la app, cada 30 min si hay cambios y antes de restaurar o importar.</p>
    <div class="snaps">${snaps.map(s => `<div class="verrow"><span><b>${fmtWhen(s.ts)}</b><small>${esc(s.reason)} · ${s.counts.drawings} dibujos en ${s.counts.symbols} símbolo(s) · ${s.counts.checkins} check-ins</small></span><button class="ghost" data-snap="${s.key}">Restaurar</button></div>`).join("") || '<p class="muted">Aún no hay.</p>'}</div>`;
  box.querySelector("[data-exp]").onclick = async () => { const c = await exportJson(); toast(`Copia descargada: ${c.drawings} dibujos, ${c.checkins} check-ins`); renderCopias(box); };
  const file = box.querySelector("[data-file]");
  box.querySelector("[data-imp]").onclick = () => file.click();
  file.onchange = async () => {
    const f = file.files[0]; file.value = "";
    if (!f) return;
    try {
      const j = await readImportFile(f);
      if (!(await confirmBox("Importar copia", `Copia del ${fmtWhen(j.exportedAt)} con ${j.counts?.drawings ?? "?"} dibujos. Tus datos pasarán a ser los de esa copia (lo demás, a la papelera). Antes se guarda un snapshot.`, "Importar"))) return;
      const n = await importJson(j);
      toast(`Copia importada (${n} archivo(s) cambiados)`);
      renderCopias(box);
    } catch (e) { toast(e.message, 5000); }
  };
  box.querySelectorAll("[data-snap]").forEach(b => (b.onclick = async () => {
    if (!(await confirmBox("Restaurar snapshot", "Tus datos volverán a ese momento. Lo que no existía irá a la papelera. Antes se guarda otro snapshot, así que se puede deshacer.", "Restaurar"))) return;
    const n = await restoreSnapshot(b.dataset.snap);
    toast(`Restaurado (${n} archivo(s) cambiados)`);
    renderCopias(box);
  }));
}

export function mountPlaceholder(el, title, text) {
  el.innerHTML = `<div class="page"><section class="panel"><h2>${esc(title)}</h2><p class="muted">${esc(text)}</p></section></div>`;
  return () => {};
}
