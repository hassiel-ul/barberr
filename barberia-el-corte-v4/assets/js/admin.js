// Panel del equipo: agenda, reservas, horarios, servicios, equipo, clientes, avisos, reportes y ajustes.
(() => {
  const { esc, money, fmtDate, fmtShort, fmt12, addDays, dow, safeImg, wa, store, api } = EC;
  const $ = (id) => document.getElementById(id);
  const A = { token: sessionStorage.getItem("ec_tok") || "", role: "", barberId: "", cfg: null, now: null, tab: "agenda", date: "", cache: new Map(), known: null, newCodes: new Set(), unseen: 0, sound: store.get("ec_sound", true), filters: { range: "upcoming", status: "", barber: "", q: "" }, repRange: "month" };
  const ST = { pendiente: "Pendiente", confirmada: "Confirmada", completada: "Completada", no_llego: "No llegó", cancelada: "Cancelada" };
  const TABS = [["agenda", "Agenda", ["admin", "barber"]], ["reservas", "Reservas", ["admin", "barber"]], ["horarios", "Horarios y bloqueos", ["admin", "barber"]], ["servicios", "Servicios", ["admin"]], ["equipo", "Equipo", ["admin"]], ["clientes", "Clientes", ["admin"]], ["avisos", "Avisos", ["admin"]], ["reportes", "Reportes", ["admin", "barber"]], ["ajustes", "Ajustes", ["admin"]]];
  const isAdmin = () => A.role === "admin";
  const DAYS = [[1, "Lunes"], [2, "Martes"], [3, "Miércoles"], [4, "Jueves"], [5, "Viernes"], [6, "Sábado"], [0, "Domingo"]];

  /* ───────── Base ───────── */
  const call = async (action, data = {}) => {
    try { return await api("/api/admin", { action, ...data }, A.token); }
    catch (e) { if (e.status === 401) showLogin(e.message); throw e; }
  };
  let toastT;
  function toast(msg, kind = "") { const t = $("toast"); t.textContent = msg; t.className = "adm-toast " + kind; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => (t.hidden = true), kind === "new" ? 6000 : 3500); }
  const fail = (e) => toast(e.message || "Error", "err");
  const dlg = $("dlg");
  dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(); });
  function dialog(html, ready) { dlg.innerHTML = `<div class="dlg-in">${html}</div>`; if (!dlg.open) dlg.showModal(); dlg.querySelectorAll("[data-close]").forEach((b) => (b.onclick = () => dlg.close())); ready?.(dlg); }
  const barbers = (all = false) => A.cfg.barbers.filter((b) => all || b.active !== false);
  const bName = (id) => A.cfg.barbers.find((b) => b.id === id)?.name || "—";
  const optBarbers = (sel, any = true) => (any ? `<option value="any">Cualquiera disponible</option>` : "") + barbers().map((b) => `<option value="${esc(b.id)}" ${sel === b.id ? "selected" : ""}>${esc(b.name)}</option>`).join("");
  const cleanCfg = () => { const c = structuredClone(A.cfg); c.barbers.forEach((b) => delete b.hasPin); return c; };
  async function saveCfg(mut, msg = "Guardado") {
    const c = cleanCfg(); mut(c);
    try { const r = await call("saveConfig", { config: c }); A.cfg = r.config; toast(msg); return true; } catch (e) { fail(e); return false; }
  }

  /* ───────── Sesión ───────── */
  async function showLogin(msg = "") {
    sessionStorage.removeItem("ec_tok"); A.token = ""; clearInterval(A.poll);
    $("app").hidden = true; $("login").hidden = false; $("loginErr").textContent = msg;
    try { const cfg = await api("/api/config"); $("loginUser").innerHTML = '<option value="admin">Administrador</option>' + cfg.barbers.map((b) => `<option value="${esc(b.id)}">${esc(b.name)} (barbero)</option>`).join(""); } catch { /* sin red */ }
  }
  $("loginForm").addEventListener("submit", async (e) => {
    e.preventDefault(); $("loginErr").textContent = ""; $("loginBtn").disabled = true;
    try {
      const r = await api("/api/admin-login", { user: $("loginUser").value, password: $("loginPass").value });
      A.token = r.token; sessionStorage.setItem("ec_tok", r.token); $("loginPass").value = ""; await start();
    } catch (err) { $("loginErr").textContent = err.message; } finally { $("loginBtn").disabled = false; }
  });
  $("btnLogout").onclick = () => showLogin("");
  $("btnSound").onclick = async () => {
    A.sound = !A.sound; store.set("ec_sound", A.sound); $("btnSound").classList.toggle("off", !A.sound);
    if (A.sound && "Notification" in window && Notification.permission === "default") Notification.requestPermission();
    toast(A.sound ? "Avisos activados (sonido y notificación)" : "Avisos silenciados");
  };

  async function start() {
    const r = await call("bootstrap");
    A.role = r.role; A.alerts = r.alerts || {}; A.barberId = r.barberId; A.cfg = r.config; A.now = r.now; A.date = A.date || r.now.date;
    $("whoami").textContent = isAdmin() ? "ADMINISTRADOR" : "BARBERO · " + bName(A.barberId).toUpperCase();
    $("btnSound").classList.toggle("off", !A.sound);
    $("login").hidden = true; $("app").hidden = false;
    if (!TABS.find((t) => t[0] === A.tab && t[2].includes(A.role))) A.tab = "agenda";
    A.known = null; await poll(true);
    clearInterval(A.poll); A.poll = setInterval(poll, 30000);
    renderTabs(); render();
  }
  function renderTabs() {
    $("tabs").innerHTML = TABS.filter((t) => t[2].includes(A.role)).map(([id, label]) => `<button class="adm-tab ${A.tab === id ? "on" : ""}" data-tab="${id}">${label}${id === "reservas" && A.unseen ? `<span class="badge">${A.unseen}</span>` : ""}</button>`).join("");
    $("tabs").querySelectorAll("[data-tab]").forEach((b) => (b.onclick = () => { A.tab = b.dataset.tab; if (A.tab === "reservas") A.unseen = 0; renderTabs(); render(); }));
  }

  /* ───────── Avisos de nuevas reservas (consulta cada 30 s) ───────── */
  function beep() { try { const c = new (window.AudioContext || window.webkitAudioContext)(), o = c.createOscillator(), g = c.createGain(); o.connect(g); g.connect(c.destination); o.frequency.value = 880; g.gain.setValueAtTime(.15, c.currentTime); g.gain.exponentialRampToValueAtTime(.001, c.currentTime + .5); o.start(); o.stop(c.currentTime + .5); } catch { /* sin audio */ } }
  async function poll(first = false) {
    try {
      const r = await call("list", { from: A.now.date, to: addDays(A.now.date, 60) });
      A.now = r.now;
      const fresh = r.items.filter((a) => a.source === "web" && ["pendiente", "confirmada"].includes(a.status));
      if (A.known) {
        const nu = fresh.filter((a) => !A.known.has(a.code));
        if (nu.length) {
          nu.forEach((a) => A.newCodes.add(a.code)); A.unseen += nu.length;
          const a = nu[0], text = `Nueva reserva: ${a.name} · ${fmtShort(a.date)} ${fmt12(a.time)}${nu.length > 1 ? ` (+${nu.length - 1} más)` : ""}`;
          toast("🔔 " + text, "new"); if (A.sound) { beep(); if ("Notification" in window && Notification.permission === "granted" && document.hidden) new Notification("Barbería El Corte", { body: text }); }
          renderTabs(); if (["agenda", "reservas"].includes(A.tab)) render();
        }
      }
      A.known = new Set(fresh.map((a) => a.code));
    } catch { /* se reintenta en el próximo ciclo */ }
  }

  /* ───────── Tarjeta de cita ───────── */
  const wText = (a) => a.status === "pendiente"
    ? `Hola ${a.name}, te escribimos de ${A.cfg.business.name}. Tu cita de ${a.services.map((s) => s.name).join(" + ")} el ${fmtDate(a.date)} a las ${fmt12(a.time)} con ${a.barberName} quedó confirmada. ¡Te esperamos!`
    : `Hola ${a.name}, te recordamos tu cita en ${A.cfg.business.name}: ${a.services.map((s) => s.name).join(" + ")}, ${fmtDate(a.date)} a las ${fmt12(a.time)} con ${a.barberName}. ¿Nos confirmas que vienes? Si necesitas cambiarla, avísanos.`;
  function apptCard(a, { date = false, barber = false } = {}) {
    A.cache.set(a.code, a);
    const live = a.status === "pendiente" || a.status === "confirmada", c = a.client;
    return `<article class="appt s-${a.status} ${A.newCodes.has(a.code) ? "is-new" : ""}" data-code="${a.code}">
      <div class="appt-top"><span class="appt-time">${date ? esc(fmtShort(a.date)) + " · " : ""}${fmt12(a.time)}</span><span class="pill ${a.status}">${ST[a.status]}</span></div>
      <div class="appt-name">${esc(a.name)}${c?.noShows ? `<span class="tag red">⚠ ${c.noShows} no llegó</span>` : ""}${c?.visits >= 5 ? '<span class="tag">★ frecuente</span>' : ""}${a.depositPaid ? '<span class="tag">seña ✓</span>' : ""}</div>
      <div class="appt-meta">${a.services.map((s) => esc(s.name)).join(" + ")} · ${money(a.total)}${barber ? " · " + esc(a.barberName) : ""}<br>${esc(a.phone)} · #${a.code}</div>
      ${a.note ? `<div class="appt-note">💬 ${esc(a.note)}</div>` : ""}${c?.notes ? `<div class="appt-note">📝 ${esc(c.notes)}</div>` : ""}
      <div class="appt-actions">
        ${a.status === "pendiente" ? '<button class="adm-btn sm gold" data-act="confirm">Confirmar</button>' : ""}
        ${live ? '<button class="adm-btn sm dark" data-act="done">Completada</button>' : ""}
        <a class="adm-btn sm" target="_blank" rel="noopener" href="${esc(wa(a.phone, wText(a)))}">WhatsApp</a>
        ${live ? '<button class="adm-btn sm" data-act="move">Mover</button><button class="adm-btn sm" data-act="noshow">No llegó</button><button class="adm-btn sm danger" data-act="cancel">Cancelar</button>' : ""}
        <button class="adm-btn sm" data-act="detail">Detalle</button></div></article>`;
  }
  async function onAct(act, code) {
    const a = A.cache.get(code); if (!a) return;
    try {
      if (act === "confirm") await call("setStatus", { code, status: "confirmada" });
      else if (act === "done") await call("setStatus", { code, status: "completada" });
      else if (act === "noshow") { if (!confirm(`¿Marcar que ${a.name} no llegó?`)) return; await call("setStatus", { code, status: "no_llego" }); }
      else if (act === "cancel") { if (!confirm(`¿Cancelar la cita de ${a.name}? El horario quedará libre.`)) return; await call("setStatus", { code, status: "cancelada" }); }
      else if (act === "move") return moveDialog(a);
      else if (act === "detail") return detailDialog(a);
      toast("Listo"); A.newCodes.delete(code); render();
    } catch (e) { fail(e); }
  }
  document.addEventListener("click", (e) => { const b = e.target.closest("[data-act]"); if (b) { const card = b.closest("[data-code]"); if (card) onAct(b.dataset.act, card.dataset.code); } });

  function detailDialog(a) {
    dialog(`<h3>${esc(a.name)} <span class="pill ${a.status}">${ST[a.status]}</span></h3>
      <p class="adm-hint">#${a.code} · ${esc(fmtDate(a.date))} · ${fmt12(a.time)} · ${esc(a.barberName)}<br>${a.services.map((s) => `${esc(s.name)} (${money(s.price)})`).join(", ")} · ${a.minutes} min · <b>${money(a.total)}</b><br>Origen: ${a.source === "web" ? "web" : "panel"}</p>
      <label>Nota de la cita<textarea id="dNote" maxlength="200">${esc(a.note || "")}</textarea></label>
      <label>Nota permanente del cliente (le gusta, alergias…)<textarea id="dCNote" maxlength="300">${esc(a.client?.notes || "")}</textarea></label>
      <label style="flex-direction:row;align-items:center;gap:8px"><input type="checkbox" id="dPaid" ${a.depositPaid ? "checked" : ""}> Seña / depósito recibido</label>
      <div><b style="font-size:12px">Historial</b><ul class="hist">${(a.history || []).map((h) => `<li>${esc(new Date(h.at).toLocaleString("es-DO"))} — ${esc(h.what)}</li>`).join("")}</ul></div>
      <div class="dlg-actions"><button class="adm-btn" data-close>Cerrar</button><button class="adm-btn dark" id="dSave">Guardar</button></div>`, (d) => {
      d.querySelector("#dSave").onclick = async () => {
        try { await call("update", { code: a.code, note: d.querySelector("#dNote").value, depositPaid: d.querySelector("#dPaid").checked }); await call("clientNote", { phone: a.phone, note: d.querySelector("#dCNote").value }); dlg.close(); toast("Guardado"); render(); } catch (e) { fail(e); }
      };
    });
  }

  /* ───────── Selector de horario (Nueva cita / Mover) ───────── */
  function slotPicker(d, { getParams, onPick }) {
    const box = d.querySelector("#slots"); let seq = 0;
    const load = async () => {
      const p = getParams(); if (!p.date) { box.innerHTML = '<p class="adm-hint">Elige una fecha.</p>'; return; }
      const id = ++seq; box.innerHTML = '<p class="adm-hint">Buscando…</p>';
      try {
        const r = await call("slots", p); if (id !== seq) return;
        box.innerHTML = r.slots.length ? `<div class="slot-grid">${r.slots.map((s) => `<button type="button" class="slot" data-t="${s.time}" ${s.free ? "" : "disabled"}>${fmt12(s.time)}</button>`).join("")}</div>` : '<p class="adm-hint">Ese día no hay atención para ese barbero.</p>';
        box.querySelectorAll("[data-t]").forEach((b) => (b.onclick = () => { box.querySelectorAll(".slot").forEach((x) => x.classList.toggle("on", x === b)); onPick(b.dataset.t); }));
      } catch (e) { box.innerHTML = `<p class="adm-error">${esc(e.message)}</p>`; }
    };
    onPick(""); load(); return load;
  }
  function newDialog(pre = {}) {
    dialog(`<h3>Nueva cita</h3>
      <label>Fecha<input type="date" id="nDate" value="${pre.date || A.date}" min="${A.now.date}"></label>
      <div><b style="font-size:12px">Servicios</b><div class="checks" id="nSvc" style="margin-top:6px">${A.cfg.services.filter((s) => s.active !== false).map((s) => `<label><input type="checkbox" value="${esc(s.id)}"> ${esc(s.name)} · ${money(s.price)}</label>`).join("")}</div></div>
      ${isAdmin() ? `<label>Barbero<select id="nBarber">${optBarbers(pre.barberId || "any")}</select></label>` : ""}
      <div><b style="font-size:12px">Hora</b><div id="slots"></div></div>
      <label>Nombre<input id="nName" maxlength="70" placeholder="Nombre del cliente"></label>
      <label>WhatsApp<input id="nPhone" type="tel" placeholder="809 000 0000"></label>
      <label>Nota (opcional)<input id="nNote" maxlength="200"></label><p class="adm-error" id="nErr"></p>
      <div class="dlg-actions"><button class="adm-btn" data-close>Cancelar</button><button class="adm-btn dark" id="nSave" disabled>Crear cita</button></div>`, (d) => {
      let time = "";
      const ids = () => [...d.querySelectorAll("#nSvc input:checked")].map((i) => i.value);
      const reload = slotPicker(d, { getParams: () => ({ date: d.querySelector("#nDate").value, barberId: d.querySelector("#nBarber")?.value || "any", serviceIds: ids() }), onPick: (t) => { time = t; d.querySelector("#nSave").disabled = !t; } });
      ["#nDate", "#nBarber", "#nSvc"].forEach((s) => d.querySelector(s)?.addEventListener("change", reload));
      d.querySelector("#nSave").onclick = async () => {
        if (!ids().length) { d.querySelector("#nErr").textContent = "Elige al menos un servicio."; return; }
        try { await call("create", { date: d.querySelector("#nDate").value, time, serviceIds: ids(), barberId: d.querySelector("#nBarber")?.value || "any", name: d.querySelector("#nName").value, phone: d.querySelector("#nPhone").value, note: d.querySelector("#nNote").value }); dlg.close(); toast("Cita creada"); A.date = d.querySelector("#nDate").value; render(); }
        catch (e) { d.querySelector("#nErr").textContent = e.message; }
      };
    });
  }
  function moveDialog(a) {
    dialog(`<h3>Mover cita de ${esc(a.name)}</h3><p class="adm-hint">Actual: ${esc(fmtDate(a.date))} · ${fmt12(a.time)} · ${esc(a.barberName)}</p>
      <label>Nueva fecha<input type="date" id="mDate" value="${a.date}" min="${A.now.date}"></label>
      ${isAdmin() ? `<label>Barbero<select id="mBarber">${optBarbers(a.barberId, false)}</select></label>` : ""}
      <div id="slots"></div><p class="adm-error" id="mErr"></p>
      <div class="dlg-actions"><button class="adm-btn" data-close>Cerrar</button><button class="adm-btn dark" id="mSave" disabled>Mover</button></div>`, (d) => {
      let time = "";
      const reload = slotPicker(d, { getParams: () => ({ date: d.querySelector("#mDate").value, barberId: d.querySelector("#mBarber")?.value || a.barberId, serviceIds: a.services.map((s) => s.id) }), onPick: (t) => { time = t; d.querySelector("#mSave").disabled = !t; } });
      ["#mDate", "#mBarber"].forEach((s) => d.querySelector(s)?.addEventListener("change", reload));
      d.querySelector("#mSave").onclick = async () => {
        try { await call("reschedule", { code: a.code, date: d.querySelector("#mDate").value, time, barberId: d.querySelector("#mBarber")?.value || a.barberId }); dlg.close(); toast("Cita movida. Avisa al cliente por WhatsApp."); render(); } catch (e) { d.querySelector("#mErr").textContent = e.message; }
      };
    });
  }

  /* ───────── Agenda del día ───────── */
  const dayInfo = (b, date) => {
    const c = A.cfg.closedDates.find((d) => d.date === date); if (c) return `Cerrado: ${c.label || "feriado"}`;
    const o = (b.daysOff || []).find((x) => date >= x.from && date <= (x.to || x.from)); if (o) return `Libre: ${o.label || "días libres"}`;
    const w = b.schedule?.[dow(date)]; return w ? `${fmt12(w.open)} – ${fmt12(w.close)}` : "No trabaja este día";
  };
  async function viewAgenda(el) {
    const date = A.date, r = await call("list", { from: date, to: date });
    A.now = r.now; const items = r.items;
    const cols = isAdmin() ? barbers() : barbers().filter((b) => b.id === A.barberId);
    const live = items.filter((a) => ["pendiente", "confirmada", "completada"].includes(a.status));
    el.innerHTML = `<div class="adm-head"><h2>Agenda</h2><div class="adm-bar"><button class="adm-btn" id="dPrev">‹</button><input type="date" id="dPick" value="${date}"><button class="adm-btn" id="dNext">›</button><button class="adm-btn" id="dToday">Hoy</button><button class="adm-btn gold" id="dNew">+ Nueva cita</button></div></div>
      <p class="adm-hint" style="text-transform:capitalize;font-size:14px;color:#201e1a"><b>${esc(fmtDate(date, { weekday: "long", day: "numeric", month: "long", year: "numeric" }))}</b></p>
      <div class="adm-chips"><span class="chip"><b>${live.length}</b> citas</span><span class="chip"><b>${items.filter((a) => a.status === "pendiente").length}</b> por confirmar</span><span class="chip"><b>${money(live.reduce((n, a) => n + a.total, 0))}</b> del día</span></div>
      <div class="adm-cols">${cols.map((b) => {
        const mine = items.filter((a) => a.barberId === b.id), blocks = A.cfg.blocks.filter((k) => k.date === date && (!k.barberId || k.barberId === b.id));
        return `<section><div class="col-head"><h3>${esc(b.name)}</h3><span>${esc(dayInfo(b, date))}</span></div>
          ${blocks.map((k) => `<div class="col-note">⛔ Bloqueado ${k.from ? fmt12(k.from) + " – " + fmt12(k.to) : "todo el día"}${k.label ? " · " + esc(k.label) : ""}</div>`).join("")}
          ${mine.length ? mine.map((a) => apptCard(a)).join("") : '<div class="col-empty">Sin citas</div>'}</section>`;
      }).join("")}</div>`;
    const go = (d) => { A.date = d; render(); };
    $("dPrev").onclick = () => go(addDays(date, -1)); $("dNext").onclick = () => go(addDays(date, 1));
    $("dToday").onclick = () => go(A.now.date); $("dPick").onchange = (e) => e.target.value && go(e.target.value);
    $("dNew").onclick = () => newDialog({ date });
  }

  /* ───────── Reservas (lista con filtros) ───────── */
  const rangeOf = (k) => { const t = A.now.date; return { today: { from: t, to: t }, upcoming: { from: t, to: addDays(t, 120) }, past: { from: addDays(t, -90), to: addDays(t, -1), order: "desc" }, all: { order: "desc" } }[k]; };
  async function viewReservas(el) {
    const f = A.filters, r = await call("list", { ...rangeOf(f.range), status: f.status, barberId: f.barber, q: f.q });
    el.innerHTML = `<div class="adm-head"><h2>Reservas</h2><div class="adm-bar"><button class="adm-btn gold" id="rNew">+ Nueva cita</button><button class="adm-btn" id="rCsv">Exportar CSV</button></div></div>
      <div class="adm-bar" style="margin-bottom:12px"><select id="fRange">${[["today", "Hoy"], ["upcoming", "Próximas"], ["past", "Historial (90 días)"], ["all", "Todas"]].map(([v, l]) => `<option value="${v}" ${f.range === v ? "selected" : ""}>${l}</option>`).join("")}</select>
        <select id="fStatus"><option value="">Todos los estados</option>${Object.entries(ST).map(([v, l]) => `<option value="${v}" ${f.status === v ? "selected" : ""}>${l}</option>`).join("")}</select>
        ${isAdmin() ? `<select id="fBarber"><option value="">Todos los barberos</option>${optBarbers(f.barber, false)}</select>` : ""}
        <input id="fQ" type="search" placeholder="Buscar nombre, teléfono o código" value="${esc(f.q)}"></div>
      <p class="adm-hint">${r.items.length} reserva(s)${r.items.length >= 400 ? " (mostrando las primeras 400)" : ""}.</p>
      <div class="adm-cols">${r.items.map((a) => apptCard(a, { date: true, barber: true })).join("") || '<div class="col-empty">No hay reservas con esos filtros.</div>'}</div>`;
    const bind = (id, key, ev = "change") => $(id)?.addEventListener(ev, (e) => { f[key] = e.target.value; render(); });
    bind("fRange", "range"); bind("fStatus", "status"); bind("fBarber", "barber");
    let t; $("fQ").addEventListener("input", (e) => { clearTimeout(t); t = setTimeout(() => { f.q = e.target.value; render().then(() => { const q = $("fQ"); q.focus(); q.setSelectionRange(q.value.length, q.value.length); }); }, 450); });
    $("rNew").onclick = () => newDialog({});
    $("rCsv").onclick = () => csv(r.items);
  }
  function csv(items) {
    const h = ["Código", "Fecha", "Hora", "Barbero", "Cliente", "Teléfono", "Servicios", "Total", "Estado", "Nota"];
    const cell = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const rows = items.map((a) => [a.code, a.date, a.time, a.barberName, a.name, a.phone, a.services.map((s) => s.name).join(" + "), a.total, ST[a.status], a.note]);
    const blob = new Blob(["\ufeff" + [h, ...rows].map((r) => r.map(cell).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `reservas-${A.now.date}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  /* ───────── Horarios, días libres, feriados y bloqueos ───────── */
  const defSchedule = () => structuredClone(A.cfg.barbers[0]?.schedule || Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((d) => [d, d === 0 ? null : { open: "09:00", close: "17:30", breaks: [{ from: "12:30", to: "13:00" }] }])));
  function scheduleCard(b) {
    return `<div class="adm-card" data-barber="${esc(b.id)}"><div class="row-between"><h3>${esc(b.name)}${b.active === false ? ' <span class="tag">inactivo</span>' : ""}</h3><button class="adm-btn sm dark" data-save-sched>Guardar horario</button></div>
      <p class="adm-hint">Marca los días que trabaja, su hora de entrada y salida, y el almuerzo (déjalo vacío si no hay).</p>
      ${DAYS.map(([d, label]) => { const w = b.schedule?.[d], br = w?.breaks?.[0]; return `<div class="srow" data-d="${d}"><label class="sday"><input type="checkbox" class="on" ${w ? "checked" : ""}> ${label}</label>
        <span><input type="time" step="900" class="o" value="${w?.open || "09:00"}"> a <input type="time" step="900" class="c" value="${w?.close || "17:30"}"></span>
        <span class="muted">Almuerzo <input type="time" step="900" class="bf" value="${br?.from || ""}"> a <input type="time" step="900" class="bt" value="${br?.to || ""}"></span></div>`; }).join("")}
      <h4 style="margin:16px 0 6px;font-size:16px">Días libres / vacaciones</h4>
      ${(b.daysOff || []).map((o, i) => `<div class="list-item"><span>${esc(fmtShort(o.from))}${o.to && o.to !== o.from ? " → " + esc(fmtShort(o.to)) : ""}${o.label ? " · " + esc(o.label) : ""}</span><button class="adm-btn sm danger" data-rm-off="${i}">Quitar</button></div>`).join("") || '<p class="adm-hint">Sin días libres programados.</p>'}
      <div class="adm-bar" style="margin-top:8px"><input type="date" class="of" min="${A.now.date}"><input type="date" class="ot" min="${A.now.date}"><input class="ol" placeholder="Motivo (opcional)" maxlength="40"><button class="adm-btn sm" data-add-off>Añadir</button></div></div>`;
  }
  async function viewHorarios(el) {
    const blocks = A.cfg.blocks.filter((k) => k.date >= A.now.date && (isAdmin() || k.barberId === A.barberId)).sort((a, b) => (a.date + a.from).localeCompare(b.date + b.from));
    el.innerHTML = `<div class="adm-head"><h2>Horarios y bloqueos</h2></div>
      <div class="adm-card"><h3>Bloquear tiempo</h3><p class="adm-hint">Para un día completo deja las horas vacías. Los bloqueos no cancelan citas ya hechas.</p>
        <div class="adm-grid2"><label>Fecha<input type="date" id="bDate" min="${A.now.date}"></label>${isAdmin() ? `<label>Barbero<select id="bBarber"><option value="">Todo el equipo</option>${optBarbers("", false)}</select></label>` : ""}
        <label>Desde (opcional)<input type="time" step="900" id="bFrom"></label><label>Hasta<input type="time" step="900" id="bTo"></label><label>Motivo (opcional)<input id="bLabel" maxlength="40" placeholder="Ej. trámite"></label></div>
        <button class="adm-btn dark" id="bAdd" style="margin-top:10px">Bloquear</button>
        <div style="margin-top:12px">${blocks.map((k) => `<div class="list-item"><span><b>${esc(fmtShort(k.date))}</b> · ${k.from ? fmt12(k.from) + " – " + fmt12(k.to) : "Todo el día"} · ${k.barberId ? esc(bName(k.barberId)) : "Todo el equipo"}${k.label ? " · " + esc(k.label) : ""}</span><button class="adm-btn sm danger" data-rm-block="${k.id}">Quitar</button></div>`).join("") || '<p class="adm-hint">No hay bloqueos activos.</p>'}</div></div>
      ${isAdmin() ? `<div class="adm-card"><h3>Feriados y cierres del negocio</h3><p class="adm-hint">Ese día nadie recibe reservas.</p>
        ${A.cfg.closedDates.filter((d) => d.date >= A.now.date).sort((a, b) => a.date.localeCompare(b.date)).map((d) => `<div class="list-item"><span>${esc(fmtDate(d.date))}${d.label ? " · " + esc(d.label) : ""}</span><button class="adm-btn sm danger" data-rm-closed="${d.date}">Quitar</button></div>`).join("") || '<p class="adm-hint">Ninguno.</p>'}
        <div class="adm-bar" style="margin-top:8px"><input type="date" id="cDate" min="${A.now.date}"><input id="cLabel" placeholder="Motivo (ej. Navidad)" maxlength="40"><button class="adm-btn sm dark" id="cAdd">Añadir cierre</button></div></div>
        ${barbers(true).map(scheduleCard).join("")}` : ""}`;
    $("bAdd").onclick = async () => {
      const date = $("bDate").value, from = $("bFrom").value, to = $("bTo").value;
      if (!date) return toast("Elige una fecha", "err"); if ((from || to) && !(from && to)) return toast("Pon hora de inicio y fin, o déjalas vacías", "err");
      try { const r = await call("addBlock", { date, from, to, barberId: $("bBarber")?.value || "", label: $("bLabel").value }); A.cfg.blocks = r.blocks; toast("Bloqueado"); render(); } catch (e) { fail(e); }
    };
    el.querySelectorAll("[data-rm-block]").forEach((b) => (b.onclick = async () => { try { const r = await call("removeBlock", { id: b.dataset.rmBlock }); A.cfg.blocks = r.blocks; render(); } catch (e) { fail(e); } }));
    if (!isAdmin()) return;
    $("cAdd").onclick = async () => { const d = $("cDate").value; if (!d) return toast("Elige una fecha", "err"); if (await saveCfg((c) => c.closedDates.push({ date: d, label: $("cLabel").value }), "Cierre añadido")) render(); };
    el.querySelectorAll("[data-rm-closed]").forEach((b) => (b.onclick = async () => { if (await saveCfg((c) => (c.closedDates = c.closedDates.filter((d) => d.date !== b.dataset.rmClosed)), "Quitado")) render(); }));
    el.querySelectorAll("[data-barber]").forEach((card) => {
      const id = card.dataset.barber;
      card.querySelector("[data-save-sched]").onclick = async () => {
        const sch = {};
        card.querySelectorAll(".srow").forEach((r) => {
          const on = r.querySelector(".on").checked, o = r.querySelector(".o").value, c = r.querySelector(".c").value, bf = r.querySelector(".bf").value, bt = r.querySelector(".bt").value;
          sch[r.dataset.d] = on && o && c ? { open: o, close: c, breaks: bf && bt ? [{ from: bf, to: bt }] : [] } : null;
        });
        for (const [d, w] of Object.entries(sch)) if (w && w.open >= w.close) return toast("En un día la entrada debe ser antes de la salida", "err");
        await saveCfg((c) => (c.barbers.find((b) => b.id === id).schedule = sch), "Horario guardado");
      };
      card.querySelector("[data-add-off]").onclick = async () => {
        const f = card.querySelector(".of").value, t = card.querySelector(".ot").value; if (!f) return toast("Elige la fecha de inicio", "err");
        if (await saveCfg((c) => c.barbers.find((b) => b.id === id).daysOff.push({ from: f, to: t || f, label: card.querySelector(".ol").value }), "Días libres añadidos")) render();
      };
      card.querySelectorAll("[data-rm-off]").forEach((b) => (b.onclick = async () => { if (await saveCfg((c) => c.barbers.find((x) => x.id === id).daysOff.splice(+b.dataset.rmOff, 1), "Quitado")) render(); }));
    });
  }

  /* ───────── Imágenes ───────── */
  async function pickImage(file) {
    const bmp = await createImageBitmap(file), s = Math.min(1, 900 / Math.max(bmp.width, bmp.height));
    const cv = document.createElement("canvas"); cv.width = Math.round(bmp.width * s); cv.height = Math.round(bmp.height * s);
    cv.getContext("2d").drawImage(bmp, 0, 0, cv.width, cv.height);
    return (await call("upload", { dataUrl: cv.toDataURL("image/jpeg", 0.82) })).url;
  }
  const imgField = (id, value) => `<label>Fotografía<input id="${id}Url" placeholder="https://… (o sube una foto)" value="${esc(value || "")}"></label><label>Subir desde el dispositivo<input type="file" id="${id}File" accept="image/*"></label><div id="${id}Prev">${safeImg(value) ? `<img src="${esc(value)}" alt="" style="width:100%;max-height:150px;object-fit:cover;border-radius:6px">` : ""}</div>`;
  const bindImg = (d, id) => d.querySelector("#" + id + "File").addEventListener("change", async (e) => {
    const f = e.target.files[0]; if (!f) return; toast("Subiendo foto…");
    try { const u = await pickImage(f); d.querySelector("#" + id + "Url").value = u; d.querySelector("#" + id + "Prev").innerHTML = `<img src="${u}" alt="" style="width:100%;max-height:150px;object-fit:cover;border-radius:6px">`; toast("Foto lista"); } catch (err) { fail(err); }
  });

  /* ───────── Servicios ───────── */
  function viewServicios(el) {
    el.innerHTML = `<div class="adm-head"><h2>Servicios</h2><button class="adm-btn gold" id="sNew">+ Añadir servicio</button></div>
      <p class="adm-hint">Los cambios se ven de inmediato en la página pública. Las citas ya hechas conservan el precio con el que se reservaron.</p>
      ${A.cfg.services.map((s, i) => `<div class="adm-card"><div class="svc-row">${safeImg(s.image) ? `<img src="${esc(s.image)}" alt="">` : '<div class="ph"></div>'}<div class="grow"><b>${esc(s.name)}</b> ${s.active === false ? '<span class="tag">oculto</span>' : ""}<small>${esc(s.description)}</small><small>${money(s.price)} · ${s.minutes} min</small></div>
        <div class="adm-bar"><button class="adm-btn sm" data-edit="${i}">Editar</button><button class="adm-btn sm" data-hide="${i}">${s.active === false ? "Mostrar" : "Ocultar"}</button><button class="adm-btn sm danger" data-del="${i}">Eliminar</button></div></div></div>`).join("") || '<div class="col-empty">Aún no hay servicios.</div>'}`;
    $("sNew").onclick = () => svcDialog(-1);
    el.querySelectorAll("[data-edit]").forEach((b) => (b.onclick = () => svcDialog(+b.dataset.edit)));
    el.querySelectorAll("[data-hide]").forEach((b) => (b.onclick = async () => { if (await saveCfg((c) => (c.services[+b.dataset.hide].active = c.services[+b.dataset.hide].active === false), "Actualizado")) render(); }));
    el.querySelectorAll("[data-del]").forEach((b) => (b.onclick = async () => { const s = A.cfg.services[+b.dataset.del]; if (confirm(`¿Eliminar "${s.name}"? Las citas anteriores se conservan.`) && (await saveCfg((c) => c.services.splice(+b.dataset.del, 1), "Eliminado"))) render(); }));
  }
  function svcDialog(i) {
    const s = A.cfg.services[i] || { name: "", description: "", price: 0, minutes: 30, image: "", active: true };
    dialog(`<h3>${i < 0 ? "Nuevo servicio" : "Editar servicio"}</h3>
      <label>Nombre<input id="vName" maxlength="55" value="${esc(s.name)}"></label><label>Descripción corta<input id="vDesc" maxlength="100" value="${esc(s.description)}"></label>
      <div class="adm-grid2"><label>Precio (RD$)<input id="vPrice" type="number" min="0" value="${s.price}"></label><label>Duración (minutos)<input id="vMin" type="number" min="5" step="5" value="${s.minutes}"></label></div>
      ${imgField("v", s.image)}<p class="adm-error" id="vErr"></p>
      <div class="dlg-actions"><button class="adm-btn" data-close>Cancelar</button><button class="adm-btn dark" id="vSave">Guardar</button></div>`, (d) => {
      bindImg(d, "v");
      d.querySelector("#vSave").onclick = async () => {
        const name = d.querySelector("#vName").value.trim(); if (!name) { d.querySelector("#vErr").textContent = "Escribe el nombre."; return; }
        const item = { ...s, name, description: d.querySelector("#vDesc").value, price: +d.querySelector("#vPrice").value, minutes: +d.querySelector("#vMin").value, image: d.querySelector("#vUrl").value.trim() };
        if (await saveCfg((c) => { if (i < 0) { delete item.id; c.services.push(item); } else c.services[i] = item; }, "Servicio guardado")) { dlg.close(); render(); }
      };
    });
  }

  /* ───────── Equipo ───────── */
  function viewEquipo(el) {
    el.innerHTML = `<div class="adm-head"><h2>Equipo</h2><button class="adm-btn gold" id="eNew">+ Añadir barbero</button></div>
      <p class="adm-hint">Cada barbero puede entrar al panel con su PIN y ver solo su agenda. Los barberos no se eliminan (sus citas dependen de ellos): se desactivan.</p>
      ${A.cfg.barbers.map((b, i) => `<div class="adm-card"><div class="svc-row">${safeImg(b.photo) ? `<img src="${esc(b.photo)}" alt="">` : `<div class="ph" style="display:grid;place-items:center;font:24px 'Playfair Display'">${esc(b.name[0])}</div>`}<div class="grow"><b>${esc(b.name)}</b> ${b.active === false ? '<span class="tag">inactivo</span>' : ""}<small>${esc(b.detail)}</small><small>${b.hasPin ? "🔑 Tiene PIN de acceso" : "Sin acceso al panel"}</small></div><button class="adm-btn sm" data-ed="${i}">Editar</button></div></div>`).join("")}`;
    $("eNew").onclick = () => barberDialog(-1);
    el.querySelectorAll("[data-ed]").forEach((b) => (b.onclick = () => barberDialog(+b.dataset.ed)));
  }
  function barberDialog(i) {
    const b = A.cfg.barbers[i] || { name: "", detail: "", photo: "", active: true };
    dialog(`<h3>${i < 0 ? "Nuevo barbero" : "Editar barbero"}</h3>
      <label>Nombre<input id="bgName" maxlength="40" value="${esc(b.name)}"></label><label>Especialidad<input id="bgDet" maxlength="80" value="${esc(b.detail)}"></label>
      ${imgField("bg", b.photo)}
      <label style="flex-direction:row;align-items:center;gap:8px"><input type="checkbox" id="bgAct" ${b.active !== false ? "checked" : ""}> Activo (recibe reservas)</label>
      ${i >= 0 ? `<div class="adm-card" style="margin:0"><b>PIN de acceso al panel</b><p class="adm-hint">${b.hasPin ? "Ya tiene PIN. Escribe uno nuevo para cambiarlo." : "Asigna un PIN de 4 a 10 números."}</p><div class="adm-bar"><input id="bgPin" inputmode="numeric" maxlength="10" placeholder="PIN" style="min-width:120px"><button class="adm-btn sm dark" id="bgPinSave">Guardar PIN</button>${b.hasPin ? '<button class="adm-btn sm danger" id="bgPinDel">Quitar acceso</button>' : ""}</div></div>` : '<p class="adm-hint">Guarda al barbero primero y luego podrás asignarle un PIN.</p>'}
      <p class="adm-error" id="bgErr"></p><div class="dlg-actions"><button class="adm-btn" data-close>Cerrar</button><button class="adm-btn dark" id="bgSave">Guardar</button></div>`, (d) => {
      bindImg(d, "bg");
      d.querySelector("#bgSave").onclick = async () => {
        const name = d.querySelector("#bgName").value.trim(); if (!name) { d.querySelector("#bgErr").textContent = "Escribe el nombre."; return; }
        const patch = { name, detail: d.querySelector("#bgDet").value, photo: d.querySelector("#bgUrl").value.trim(), active: d.querySelector("#bgAct").checked };
        if (await saveCfg((c) => { if (i < 0) c.barbers.push({ ...patch, schedule: defSchedule(), daysOff: [] }); else Object.assign(c.barbers[i], patch); }, "Barbero guardado")) { dlg.close(); render(); }
      };
      const setPin = async (pin) => { try { const r = await call("setPin", { barberId: b.id, pin }); A.cfg.barbers[i].hasPin = r.hasPin; toast(r.hasPin ? "PIN guardado" : "Acceso quitado"); dlg.close(); render(); } catch (e) { d.querySelector("#bgErr").textContent = e.message; } };
      d.querySelector("#bgPinSave")?.addEventListener("click", () => setPin(d.querySelector("#bgPin").value));
      d.querySelector("#bgPinDel")?.addEventListener("click", () => confirm("¿Quitar el acceso de este barbero al panel?") && setPin(""));
    });
  }

  /* ───────── Clientes ───────── */
  async function viewClientes(el) {
    el.innerHTML = `<div class="adm-head"><h2>Clientes</h2><input id="cQ" type="search" placeholder="Buscar nombre o teléfono" style="max-width:260px"></div><div id="cList"><p class="adm-hint">Cargando…</p></div>`;
    const load = async () => {
      try {
        const r = await call("clients", { q: $("cQ").value });
        $("cList").innerHTML = r.clients.length ? `<div class="adm-card" style="padding:6px 12px;overflow-x:auto"><table class="adm-table"><thead><tr><th>Cliente</th><th class="num">Visitas</th><th class="num">No llegó</th><th>Nota</th><th></th></tr></thead><tbody>${r.clients.map((c) => `<tr><td><b>${esc(c.name || "—")}</b><br><span class="muted">${esc(c.phone)}</span></td><td class="num">${c.visits}</td><td class="num">${c.noShows ? `<span class="tag red">${c.noShows}</span>` : 0}</td><td>${esc(c.notes || "")}</td><td class="right"><button class="adm-btn sm" data-note="${esc(c.phone)}" data-cur="${esc(c.notes || "")}">Nota</button> <a class="adm-btn sm" target="_blank" rel="noopener" href="${esc(wa(c.phone, "Hola " + (c.name || "") + ", te escribimos de " + A.cfg.business.name + "."))}">WhatsApp</a></td></tr>`).join("")}</tbody></table></div>` : '<div class="col-empty">Todavía no hay clientes.</div>';
        $("cList").querySelectorAll("[data-note]").forEach((b) => (b.onclick = async () => { const v = prompt("Nota del cliente (preferencias, alergias…):", b.dataset.cur); if (v === null) return; try { await call("clientNote", { phone: b.dataset.note, note: v }); load(); } catch (e) { fail(e); } }));
      } catch (e) { fail(e); }
    };
    let t; $("cQ").addEventListener("input", () => { clearTimeout(t); t = setTimeout(load, 350); }); load();
  }

  /* ───────── Avisos: recordatorios y lista de espera ───────── */
  async function viewAvisos(el) {
    const day = A.remDate || addDays(A.now.date, 1), [r, w] = await Promise.all([call("list", { from: day, to: day }), call("waitlist")]);
    const sent = store.get("ec_rem", {}), live = r.items.filter((a) => ["pendiente", "confirmada"].includes(a.status));
    el.innerHTML = `<div class="adm-head"><h2>Avisos</h2></div>
      <div class="adm-card"><div class="row-between"><h3>Recordatorios</h3><input type="date" id="remDate" value="${day}" style="width:auto"></div>
        <p class="adm-hint">Toca WhatsApp para enviar el recordatorio ya escrito. ${A.alerts?.telegram ? "" : "Los recordatorios automáticos requieren WhatsApp Business API (de pago); este método es gratis y toma un toque por cliente."}</p>
        ${live.map((a) => `<div class="list-item"><span><b>${fmt12(a.time)}</b> · ${esc(a.name)} · ${esc(a.barberName)}<br><span class="muted">${a.services.map((s) => esc(s.name)).join(" + ")}</span></span><a class="adm-btn sm ${sent[a.code] ? "" : "gold"}" data-rem="${a.code}" target="_blank" rel="noopener" href="${esc(wa(a.phone, wText({ ...a, status: "confirmada" })))}">${sent[a.code] ? "Enviado ✓" : "WhatsApp"}</a></div>`).join("") || '<div class="col-empty">No hay citas activas ese día.</div>'}</div>
      <div class="adm-card"><h3>Lista de espera</h3><p class="adm-hint">Personas que pidieron aviso si se libera una hora.</p>
        ${w.items.map((x) => `<div class="list-item"><span><b>${esc(x.name)}</b> · ${esc(fmtShort(x.date))}<br><span class="muted">${esc(x.phone)} · ${x.barberId === "any" ? "cualquier barbero" : esc(bName(x.barberId))}${x.services ? " · " + esc(x.services) : ""}</span></span><span class="adm-bar"><a class="adm-btn sm gold" target="_blank" rel="noopener" href="${esc(wa(x.phone, `Hola ${x.name}, se liberó un espacio en ${A.cfg.business.name} para el ${fmtDate(x.date)}. ¿Lo quieres? Reserva aquí: ${location.origin}/#reservar`))}">Avisar</a><button class="adm-btn sm danger" data-wrm="${esc(x.id)}">Quitar</button></span></div>`).join("") || '<div class="col-empty">Nadie en espera.</div>'}</div>`;
    $("remDate").onchange = (e) => { A.remDate = e.target.value; render(); };
    el.querySelectorAll("[data-rem]").forEach((b) => b.addEventListener("click", () => { const s = store.get("ec_rem", {}); s[b.dataset.rem] = 1; store.set("ec_rem", s); setTimeout(render, 300); }));
    el.querySelectorAll("[data-wrm]").forEach((b) => (b.onclick = async () => { try { await call("waitlistRemove", { id: b.dataset.wrm }); render(); } catch (e) { fail(e); } }));
  }

  /* ───────── Reportes ───────── */
  function presetRange(k) {
    const t = A.now.date, d = new Date(t + "T12:00:00Z"), mondayOff = (d.getUTCDay() + 6) % 7, ym = t.slice(0, 7);
    if (k === "today") return [t, t];
    if (k === "week") return [addDays(t, -mondayOff), addDays(t, 6 - mondayOff)];
    if (k === "month") return [ym + "-01", new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5), 0)).toISOString().slice(0, 10)];
    if (k === "lastmonth") { const p = new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5) - 2, 1)); return [p.toISOString().slice(0, 10), new Date(Date.UTC(p.getUTCFullYear(), p.getUTCMonth() + 1, 0)).toISOString().slice(0, 10)]; }
    return [addDays(t, -29), t];
  }
  async function viewReportes(el) {
    const [from, to] = presetRange(A.repRange), r = await call("stats", { from, to, barberId: A.repBarber || "" }), s = r.stats;
    const days = []; for (let d = from; d <= to && days.length < 62; d = addDays(d, 1)) days.push(d);
    const max = Math.max(1, ...days.map((d) => s.byDay[d]?.total || 0));
    const rows = (o) => Object.entries(o).sort((a, b) => b[1].total - a[1].total).map(([k, v]) => `<tr><td>${esc(k)}</td><td class="num">${v.n}</td><td class="num">${money(v.total)}</td></tr>`).join("") || '<tr><td colspan="3" class="muted">Sin datos</td></tr>';
    el.innerHTML = `<div class="adm-head"><h2>Reportes</h2><div class="adm-bar"><select id="rpRange">${[["today", "Hoy"], ["week", "Esta semana"], ["month", "Este mes"], ["lastmonth", "Mes pasado"], ["30", "Últimos 30 días"]].map(([v, l]) => `<option value="${v}" ${A.repRange === v ? "selected" : ""}>${l}</option>`).join("")}</select>${isAdmin() ? `<select id="rpBarber"><option value="">Todo el equipo</option>${optBarbers(A.repBarber || "", false)}</select>` : ""}</div></div>
      <p class="adm-hint">${esc(fmtShort(from))} → ${esc(fmtShort(to))}</p>
      <div class="stat-grid"><div class="stat"><b>${money(s.ingresos)}</b><span>Ingresos (completadas)</span></div><div class="stat"><b>${money(s.esperado)}</b><span>Por cobrar (agendadas)</span></div><div class="stat"><b>${s.completadas}</b><span>Citas completadas</span></div><div class="stat"><b>${s.activas}</b><span>Citas por atender</span></div><div class="stat"><b>${s.noLlego}</b><span>No llegaron</span></div><div class="stat"><b>${s.canceladas}</b><span>Canceladas</span></div></div>
      <div class="adm-card"><h3>Ingresos por día</h3><div class="bars">${days.map((d) => `<i style="height:${Math.max(2, ((s.byDay[d]?.total || 0) / max) * 100)}%" data-t="${esc(fmtShort(d))}: ${money(s.byDay[d]?.total || 0)}"></i>`).join("")}</div></div>
      <div class="adm-grid2"><div class="adm-card"><h3>Por servicio</h3><table class="adm-table"><thead><tr><th>Servicio</th><th class="num">Citas</th><th class="num">Monto</th></tr></thead><tbody>${rows(s.byService)}</tbody></table></div>
      <div class="adm-card"><h3>Por barbero</h3><table class="adm-table"><thead><tr><th>Barbero</th><th class="num">Citas</th><th class="num">Monto</th></tr></thead><tbody>${rows(s.byBarber)}</tbody></table></div></div>`;
    $("rpRange").onchange = (e) => { A.repRange = e.target.value; render(); };
    $("rpBarber")?.addEventListener("change", (e) => { A.repBarber = e.target.value; render(); });
  }

  /* ───────── Ajustes ───────── */
  function viewAjustes(el) {
    const bz = A.cfg.business, st = A.cfg.settings, url = location.origin + "/";
    el.innerHTML = `<div class="adm-head"><h2>Ajustes</h2></div>
      <div class="adm-card"><h3>Datos del negocio</h3><div class="adm-grid2">
        <label>Nombre<input id="zName" maxlength="60" value="${esc(bz.name)}"></label><label>WhatsApp del negocio<input id="zWa" placeholder="18095551234" value="${esc(bz.whatsapp)}"></label>
        <label>Teléfono visible<input id="zPhone" maxlength="30" value="${esc(bz.phone)}"></label><label>Horario (texto)<input id="zHours" maxlength="120" value="${esc(bz.hoursText)}"></label>
        <label>Dirección<input id="zAddr" maxlength="140" value="${esc(bz.address)}"></label><label>Enlace de Google Maps (opcional)<input id="zMap" placeholder="https://maps.app.goo.gl/…" value="${esc(bz.mapUrl)}"></label>
        <label>Instagram (enlace)<input id="zIg" placeholder="https://instagram.com/…" value="${esc(bz.instagram)}"></label><label>Mensaje de seña o pago (opcional)<input id="zDep" maxlength="300" placeholder="Ej. Para apartar, transfiere RD$200 a la cuenta…" value="${esc(bz.depositNote)}"></label></div></div>
      <div class="adm-card"><h3>Reglas de las reservas</h3><div class="adm-grid2">
        <label>Intervalo entre horarios<select id="zInt">${[15, 30, 45, 60].map((n) => `<option value="${n}" ${st.interval === n ? "selected" : ""}>${n} minutos</option>`).join("")}</select></label>
        <label>Anticipación mínima (min)<input id="zLead" type="number" min="0" max="1440" value="${st.minLeadMinutes}"></label>
        <label>Se puede reservar hasta (días)<input id="zMax" type="number" min="1" max="180" value="${st.maxDaysAhead}"></label>
        <label>Máx. citas activas por teléfono<input id="zPh" type="number" min="1" max="10" value="${st.maxActivePerPhone}"></label>
        <label>Cambiar/cancelar hasta (horas antes)<input id="zCan" type="number" min="0" max="72" value="${st.cancelLimitHours}"></label>
        <label>Margen entre clientes (min)<input id="zBuf" type="number" min="0" max="60" value="${st.bufferMinutes}"></label></div>
        <div class="checks" style="margin-top:12px"><label><input type="checkbox" id="zDur" ${st.blockByDuration ? "checked" : ""}> Bloquear el tiempo según la duración del servicio</label><label><input type="checkbox" id="zApp" ${st.requireApproval ? "checked" : ""}> Las reservas nuevas quedan pendientes hasta que las confirme el negocio</label></div>
        <p class="adm-hint">Si no bloqueas por duración, cada cita ocupa un solo horario (un intervalo). Al cambiar el intervalo o la duración, las citas ya existentes no se mueven.</p>
        <button class="adm-btn dark" id="zSave">Guardar ajustes</button></div>
      <div class="adm-card"><h3>Seguridad y avisos</h3><p class="adm-hint">• La <b>contraseña del administrador</b> se define en Netlify (<code>ADMIN_PASSWORD</code>) y no se puede ver ni cambiar desde aquí.<br>• Los PIN de los barberos se asignan en la sección Equipo.<br>• Avisos al celular del dueño: ${A.alerts?.telegram ? "<b>Telegram activo ✓</b>" : "no configurados (opcional: agrega <code>TELEGRAM_BOT_TOKEN</code> y <code>TELEGRAM_CHAT_ID</code> en Netlify)."}</p></div>
      <div class="adm-card"><h3>Código QR de reservas</h3><div class="adm-bar"><div class="qr-print" id="qrP"></div><div><p class="adm-hint">${esc(url)}<br>Imprímelo y pégalo en el local.</p><button class="adm-btn" id="qrPrint">Imprimir</button></div></div></div>
      <div class="adm-card"><h3>Respaldo</h3><button class="adm-btn" id="zExport">Descargar todas las reservas (CSV)</button></div>`;
    try { const q = qrcode(0, "M"); q.addData(url); q.make(); $("qrP").innerHTML = q.createSvgTag({ cellSize: 4, margin: 2, scalable: true }); } catch { /* sin QR */ }
    $("qrPrint").onclick = () => window.print();
    $("zExport").onclick = async () => { try { csv((await call("list", { order: "desc" })).items); } catch (e) { fail(e); } };
    $("zSave").onclick = () => saveCfg((c) => {
      Object.assign(c.business, { name: $("zName").value, whatsapp: $("zWa").value, phone: $("zPhone").value, hoursText: $("zHours").value, address: $("zAddr").value, mapUrl: $("zMap").value, instagram: $("zIg").value, depositNote: $("zDep").value });
      Object.assign(c.settings, { interval: +$("zInt").value, minLeadMinutes: +$("zLead").value, maxDaysAhead: +$("zMax").value, maxActivePerPhone: +$("zPh").value, cancelLimitHours: +$("zCan").value, bufferMinutes: +$("zBuf").value, blockByDuration: $("zDur").checked, requireApproval: $("zApp").checked });
    }, "Ajustes guardados");
  }

  /* ───────── Enrutador ───────── */
  const VIEWS = { agenda: viewAgenda, reservas: viewReservas, horarios: viewHorarios, servicios: viewServicios, equipo: viewEquipo, clientes: viewClientes, avisos: viewAvisos, reportes: viewReportes, ajustes: viewAjustes };
  async function render() {
    const el = $("view"), y = window.scrollY;
    try { await VIEWS[A.tab](el); } catch (e) { if (e.status !== 401) { el.innerHTML = `<div class="adm-card"><p class="adm-error">${esc(e.message)}</p><button class="adm-btn" id="retry" type="button">Reintentar</button></div>`; $("retry").onclick = () => render(); } }
    window.scrollTo(0, y);
  }
  if (A.token) start().catch(() => showLogin("")); else showLogin("");
})();
