// Check-in previo al trade (tu "Pre-Trade Check") y su historial.
import { CHECKIN_FORM as F } from "../core/checkinForm.js";
import { listCheckins, saveCheckin, getCheckin, deleteCheckin } from "../core/checkins.js";
import * as D from "../draw/drawings.js";
import { positionStats, btcUsd, fmtUsd } from "../draw/position.js";
import { settings } from "../core/settings.js";
import { shortName } from "../core/symbols.js";
import { h, esc, toast, uid, fmtPrice, fmtPct } from "../core/util.js";
import { sheet, confirmBox } from "./pickers.js";
import { openSymbol } from "./trading.js";

const dayStart = (ts = Date.now()) => { const d = new Date(ts); d.setHours(0, 0, 0, 0); return d.getTime(); };
const localInput = ts => { const d = new Date(ts); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
const fmtDate = ts => new Date(ts).toLocaleString("es-ES", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

async function autoAnswers(st) {
  const today = dayStart();
  const cks = (await listCheckins()).filter(c => c.tradeAt >= today && c.decision === "go");
  const n = cks.length + 1;
  let losses = 0;
  for (const doc of await D.allDocs())
    for (const d of Object.values(doc.drawings))
      if (!d.deleted && d.trade?.result === "loss" && (d.trade.closedAt || 0) >= today) losses++;
  return {
    tradeNumber: n >= 3 ? "3 o más" : String(n),
    lossesToday: losses >= 2 ? "2 o más" : String(losses),
    maxLoss: st?.riskUsd != null ? (st.riskUsd <= F.maxLossUsd ? "Sí" : "No") : undefined,
  };
}

export async function openCheckin(sym, drawingId) {
  const d = D.getDrawing(sym, drawingId);
  if (!d) return;
  const st = positionStats(d, d.trade?.account || settings().account, btcUsd());
  const prev = d.trade?.checkinId ? await getCheckin(d.trade.checkinId) : null;
  const answers = prev ? structuredClone(prev.answers) : {};
  if (!prev) Object.assign(answers, Object.fromEntries(Object.entries(await autoAnswers(st)).filter(([, v]) => v != null)));
  const auto = new Set(prev ? [] : Object.keys(answers));

  return new Promise(resolve => {
    const dlg = sheet(`<h2>${esc(F.title)}</h2><p class="lead">${esc(F.subtitle)}</p>
      <div class="ck-trade">
        <b>${esc(shortName(sym))}</b> · ${d.type === "long" ? "Larga" : "Corta"} · entrada ${fmtPrice(st.entry)} · stop ${fmtPrice(st.stop)} (${fmtPct(st.stopPct)}) · objetivo ${fmtPrice(st.target)} (${fmtPct(st.targetPct)})
        <br>R:R <b>${st.rr.toFixed(2)}</b> · arriesgas <b class="down">${fmtUsd(st.riskUsd)}</b> · ganas <b class="up">${fmtUsd(st.rewardUsd)}</b>
      </div>
      <label class="ck-q"><span class="ck-t">Fecha y hora del trade <i>*</i></span><input class="inp" type="datetime-local" data-date value="${localInput(prev?.tradeAt || Date.now())}"></label>
      <form class="ck-form">${F.questions.map(q => question(q, answers[q.id], auto.has(q.id))).join("")}</form>
      <div class="ck-stops"></div>
      <label class="ck-q" data-why hidden><span class="ck-t">¿Por qué no entro? (o qué me hizo dudar)</span><textarea class="inp" rows="3" data-whytext>${esc(prev?.comment || "")}</textarea></label>
      <label class="ck-q" data-tnote><span class="ck-t">Nota del trade <small>(se ve en el gráfico debajo de la posición)</small></span><textarea class="inp" rows="3" data-notetext placeholder="BE 4h conf above · sl evento mlpt · 1:3,5 · set up A">${esc(d.trade?.note || "")}</textarea></label>
      <div class="row"><button class="ghost left" data-x>Cancelar</button><button class="primary" data-ok>Guardar check-in</button></div>`, "tall checkin");

    const form = dlg.querySelector(".ck-form");
    const read = () => {
      for (const q of F.questions) {
        if (q.type === "single") answers[q.id] = form.querySelector(`input[name="${q.id}"]:checked`)?.value;
        if (q.type === "multi") answers[q.id] = [...form.querySelectorAll(`input[name="${q.id}"]:checked`)].map(i => i.value);
        if (q.type === "text") answers[q.id] = form.querySelector(`textarea[name="${q.id}"]`).value.trim();
      }
    };
    const stopsNow = () => F.questions.filter(q => q.stopIf?.includes(answers[q.id])).map(q => q.stop);
    const refresh = () => {
      read();
      const stops = stopsNow();
      // el aviso sale justo debajo de la pregunta que lo dispara
      for (const q of F.questions) {
        const box = form.querySelector(`[data-q="${q.id}"] .ck-stopin`);
        if (!box) continue;
        const k = q.stopIf.includes(answers[q.id]) ? q.stop : null;
        box.innerHTML = k ? `<div class="stopbox"><b>${esc(F.stops[k].title)}</b><p>${esc(F.stops[k].text).replace(/\n/g, "<br>")}</p></div>` : "";
      }
      dlg.querySelector(".ck-stops").innerHTML = stops.length ? `<div class="stopbox"><b>Resumen: ${stops.length} aviso(s) 🛑</b><p>${stops.map(k => esc(F.stops[k].title)).join("<br>")}</p></div>` : "";
      dlg.querySelector("[data-why]").hidden = !stops.length;
      dlg.querySelector("[data-ok]").textContent = stops.length ? "Guardar check-in (NO entro)" : "Guardar check-in";
      dlg.querySelector("[data-ok]").classList.toggle("stop", stops.length > 0);
    };
    form.addEventListener("change", refresh);
    refresh();
    dlg.querySelector("[data-x]").onclick = () => dlg.close();
    dlg.querySelector("[data-ok]").onclick = async () => {
      read();
      const missing = F.questions.find(q => q.required && !answers[q.id]);
      if (missing) { toast(`Falta: ${missing.title}`); form.querySelector(`[data-q="${missing.id}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" }); return; }
      const tradeAt = new Date(dlg.querySelector("[data-date]").value).getTime() || Date.now();
      const stops = stopsNow();
      const rec = await saveCheckin({
        id: prev?.id || uid("ck"), createdAt: prev?.createdAt || Date.now(), tradeAt,
        sym, drawingId, side: d.type, entry: st.entry, stop: st.stop, target: st.target, rr: st.rr,
        riskUsd: st.riskUsd, rewardUsd: st.rewardUsd, answers: structuredClone(answers),
        stops, decision: stops.length ? "no-entry" : "go",
        comment: stops.length ? dlg.querySelector("[data-whytext]").value.trim() : prev?.comment || "",
      });
      const note = dlg.querySelector("[data-notetext]").value.trim();
      await D.update(sym, drawingId, { trade: { ...(d.trade || {}), note, checkinId: rec.id, status: stops.length ? "skipped" : d.trade?.status || "planned" } });
      dlg.close();
      toast(stops.length ? "Check-in guardado: hoy no se entra 🛑" : "Check-in guardado ✓");
    };
    dlg.addEventListener("close", () => resolve());
  });
}

function question(q, val, isAuto) {
  const head = `<span class="ck-t">${esc(q.title)}${q.required ? " <i>*</i>" : ""}${isAuto ? ' <em class="auto">auto</em>' : ""}</span>${q.help ? `<small>${esc(q.help)}</small>` : ""}`;
  if (q.type === "text") return `<div class="ck-q" data-q="${q.id}">${head}<textarea class="inp" name="${q.id}" rows="3">${esc(val || "")}</textarea></div>`;
  const type = q.type === "multi" ? "checkbox" : "radio";
  const vals = [].concat(val || []);
  return `<div class="ck-q" data-q="${q.id}">${head}<div class="ck-opts">${q.options.map(o =>
    `<label class="${q.stopIf?.includes(o) ? "risk" : ""}"><input type="${type}" name="${q.id}" value="${esc(o)}" ${vals.includes(o) ? "checked" : ""}><span>${esc(o)}</span></label>`).join("")}</div>${q.stopIf ? '<div class="ck-stopin"></div>' : ""}</div>`;
}

// ---------- historial ----------
export async function mountCheckins(el) {
  let filter = "all";
  const render = async () => {
    const all = await listCheckins();
    for (const s of new Set(all.map(c => c.sym))) await D.loadDoc(s);
    const list = all.filter(c => filter === "all" || c.decision === filter);
    const go = all.filter(c => c.decision === "go").length;
    el.innerHTML = "";
    const page = h(`<div class="page">
      <section class="panel">
        <h2>Historial de check-ins</h2>
        <p class="muted">Se crean desde una posición larga/corta → «Hacer check-in».</p>
        <div class="stats">
          <div><span>Total</span><b>${all.length}</b></div>
          <div><span>Entré</span><b class="up">${go}</b></div>
          <div><span>No entré (🛑)</span><b class="down">${all.length - go}</b></div>
        </div>
        <div class="seg" style="margin-top:12px">${[["all", "Todos"], ["go", "Entré"], ["no-entry", "No entré"]].map(([k, l]) => `<button data-f="${k}" aria-pressed="${filter === k}">${l}</button>`).join("")}</div>
      </section>
      <div class="cklist">${list.length ? list.map(card).join("") : '<p class="muted">Todavía no hay check-ins.</p>'}</div>
    </div>`);
    el.appendChild(page);
    page.querySelectorAll("[data-f]").forEach(b => (b.onclick = () => { filter = b.dataset.f; render(); }));
    page.querySelectorAll("[data-open]").forEach(b => (b.onclick = async () => { await openSymbol(b.dataset.open); location.hash = "#/trading"; }));
    page.querySelectorAll("[data-savecomment]").forEach(b => (b.onclick = async () => {
      const c = all.find(x => x.id === b.dataset.savecomment);
      const text = page.querySelector(`[data-comment="${c.id}"]`).value.trim();
      await saveCheckin({ ...c, comment: text });
      const tn = page.querySelector(`[data-tnote="${c.id}"]`);
      if (tn) {
        await D.loadDoc(c.sym);
        const d = D.getDrawing(c.sym, c.drawingId);
        if (d && !d.deleted) await D.update(c.sym, c.drawingId, { trade: { ...(d.trade || {}), note: tn.value.trim() } });
      }
      toast("Guardado");
    }));
    page.querySelectorAll("[data-del]").forEach(b => (b.onclick = async () => {
      if (await confirmBox("Borrar check-in", "¿Borrar este check-in del historial?", "Borrar")) { await deleteCheckin(b.dataset.del); render(); }
    }));
  };
  await render();
  return () => {};
}

function card(c) {
  const a = c.answers || {};
  const dr = D.getDrawing(c.sym, c.drawingId);
  const trade = dr && !dr.deleted ? dr.trade : null;
  const rows = F.questions.map(q => {
    const v = [].concat(a[q.id] ?? []).filter(Boolean).join(", ");
    return v ? `<div><span>${esc(q.title)}</span><b>${esc(v)}</b></div>` : "";
  }).join("");
  return `<details class="panel ckcard">
    <summary>
      <span class="ckbadge ${c.decision === "go" ? "go" : "no"}">${c.decision === "go" ? "✓ Entré" : "🛑 No entré"}</span>
      <b>${esc(shortName(c.sym))}</b> ${c.side === "long" ? "Larga" : "Corta"} · R:R ${c.rr?.toFixed(2) ?? "—"} · ${fmtUsd(c.riskUsd)}
      <span class="muted small">${fmtDate(c.tradeAt)}</span>
    </summary>
    <div class="ckrows">
      <div><span>Entrada / stop / objetivo</span><b>${fmtPrice(c.entry)} / ${fmtPrice(c.stop)} / ${fmtPrice(c.target)}</b></div>
      ${rows}
      ${c.stops?.length ? `<div><span>Avisos</span><b class="down">${c.stops.map(k => esc(F.stops[k]?.title || k)).join(" · ")}</b></div>` : ""}
      ${trade?.result ? `<div><span>Resultado</span><b class="${trade.result === "win" ? "up" : trade.result === "loss" ? "down" : ""}">${({ win: "Ganado", loss: "Perdido", be: "Break-even" })[trade.result]}${trade.pnl != null ? " · " + fmtUsd(trade.pnl) : ""}</b></div>` : ""}
    </div>
    <label class="ck-q"><span class="ck-t">${c.decision === "go" ? "Comentario (cómo fue, qué aprendí)" : "¿Por qué no entré?"}</span><textarea class="inp" rows="3" data-comment="${c.id}">${esc(c.comment || "")}</textarea></label>
    ${trade ? `<label class="ck-q"><span class="ck-t">Nota del trade (en el gráfico)</span><textarea class="inp" rows="2" data-tnote="${c.id}">${esc(trade.note || "")}</textarea></label>` : ""}
    <div class="row"><button class="ghost" data-savecomment="${c.id}">Guardar comentario</button></div>
    <div class="row"><button class="ghost left danger" data-del="${c.id}">Borrar</button><button class="ghost" data-open="${esc(c.sym)}">Ver gráfico</button></div>
  </details>`;
}
