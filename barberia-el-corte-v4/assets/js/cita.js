// Página personal de la cita: ver, reprogramar o cancelar con el enlace único.
(() => {
  const { esc, money, fmtDate, fmt12, wa, api } = EC;
  const box = document.getElementById("cita");
  const p = new URLSearchParams(location.search), code = p.get("c"), tok = p.get("t");
  let A, BZ, CFG, NOW;
  const msg = (t, good) => { const m = document.getElementById("msg"); if (m) { m.textContent = t || ""; m.classList.toggle("good", !!good); } };
  const label = { pendiente: "Pendiente de confirmar", confirmada: "Confirmada", completada: "Completada", no_llego: "No asistió", cancelada: "Cancelada" };

  function view() {
    const active = A.status === "pendiente" || A.status === "confirmada";
    const text = `Hola, soy ${A.name}. Consulta sobre mi cita (código ${A.code}) del ${fmtDate(A.date)} a las ${fmt12(A.time)}.`;
    box.innerHTML = `<span class="eyebrow dark">MI CITA</span><h2 class="manage-title">${active ? "Tu cita" : "Cita " + (label[A.status] || "").toLowerCase()}</h2>
      <span class="status-pill s-${esc(A.status)}">${esc(label[A.status] || A.status)}</span>
      <dl class="summary"><div><dt>Cuándo</dt><dd>${esc(fmtDate(A.date))} · ${fmt12(A.time)}</dd></div><div><dt>Barbero</dt><dd>${esc(A.barberName)}</dd></div>
      <div><dt>Servicio</dt><dd>${A.services.map((s) => esc(s.name)).join(" + ")}</dd></div><div><dt>A nombre de</dt><dd>${esc(A.name)}</dd></div>
      <div class="sum-total"><dt>Total en el local</dt><dd>${money(A.total)}</dd></div></dl>
      ${BZ.address ? `<p class="hint">📍 ${esc(BZ.address)}</p>` : ""}
      <p class="form-message" id="msg" role="status"></p>
      <div class="confirm-actions" id="actions">
        ${active ? `<a class="button button-gold" href="/api/ics?c=${esc(code)}&t=${esc(tok)}">Añadir a mi calendario</a>` : ""}
        ${active && A.canChange ? '<button class="button button-dark" id="bResched" type="button">Cambiar fecha u hora</button><button class="button button-outline danger" id="bCancel" type="button">Cancelar mi cita</button>' : ""}
        ${active && !A.canChange ? `<p class="notice">Ya falta poco: solo se puede cambiar o cancelar hasta ${A.cancelLimitHours} h antes. Escríbenos por WhatsApp.</p>` : ""}
        <a class="button button-outline" target="_blank" rel="noopener" href="${esc(wa(BZ.whatsapp, text))}">Escribir por WhatsApp</a>
        <a class="button button-outline" href="/#reservar">Hacer una nueva reserva</a></div><div id="panel"></div>`;
    document.getElementById("bCancel")?.addEventListener("click", askCancel);
    document.getElementById("bResched")?.addEventListener("click", openResched);
  }

  function askCancel() {
    document.getElementById("panel").innerHTML = `<div class="notice"><b>¿Seguro que quieres cancelar?</b><br>Tu horario quedará libre para otra persona.<div class="confirm-actions row"><button class="button button-dark" id="yes" type="button">Sí, cancelar</button><button class="button button-outline" id="no" type="button">No, mantener</button></div></div>`;
    document.getElementById("no").onclick = () => (document.getElementById("panel").innerHTML = "");
    document.getElementById("yes").onclick = async () => {
      try { const r = await api("/api/appointment", { c: code, t: tok, action: "cancel" }); A = r.appointment; view(); msg("Tu cita fue cancelada.", true); }
      catch (e) { msg(e.message); }
    };
  }

  function openResched() {
    const min = NOW.date, max = EC.addDays(NOW.date, CFG.settings.maxDaysAhead);
    document.getElementById("panel").innerHTML = `<div class="resched"><h3>Elige la nueva fecha</h3>
      <label class="rd">Fecha<input type="date" id="rDate" min="${min}" max="${max}"></label><div id="rSlots"></div>
      <div class="confirm-actions row"><button class="button button-dark" id="rGo" type="button" disabled>Confirmar cambio</button><button class="button button-outline" id="rNo" type="button">Cerrar</button></div></div>`;
    let pick = "";
    const go = document.getElementById("rGo");
    document.getElementById("rNo").onclick = () => (document.getElementById("panel").innerHTML = "");
    document.getElementById("rDate").onchange = async (e) => {
      pick = ""; go.disabled = true; const slots = document.getElementById("rSlots"); slots.innerHTML = '<p class="hint">Buscando horarios…</p>';
      try {
        const r = await api(`/api/availability?date=${e.target.value}&barber=${A.barberId}&duration=${A.minutes}&exclude=${A.code}`);
        const free = r.slots.filter((s) => s.free);
        slots.innerHTML = free.length ? `<div class="time-grid">${r.slots.map((s) => `<button type="button" class="time-slot" data-t="${s.time}" ${s.free ? "" : "disabled"}>${fmt12(s.time)}</button>`).join("")}</div>` : `<p class="hint">No hay horarios ese día con ${esc(A.barberName)}. Prueba otra fecha.</p>`;
        slots.querySelectorAll("[data-t]").forEach((b) => b.onclick = () => { pick = b.dataset.t; slots.querySelectorAll(".time-slot").forEach((x) => x.classList.toggle("selected", x === b)); go.disabled = false; });
      } catch (err) { slots.innerHTML = `<p class="form-message">${esc(err.message)}</p>`; }
    };
    go.onclick = async () => {
      go.disabled = true;
      try { const r = await api("/api/appointment", { c: code, t: tok, action: "reschedule", date: document.getElementById("rDate").value, time: pick }); A = r.appointment; view(); msg("¡Listo! Tu cita fue cambiada.", true); }
      catch (err) { msg(err.message); go.disabled = false; }
    };
  }

  (async () => {
    if (!code || !tok) { box.innerHTML = '<p class="form-message">Este enlace está incompleto. Usa el enlace que recibiste al reservar.</p>'; return; }
    try {
      const [a, c] = await Promise.all([api(`/api/appointment?c=${encodeURIComponent(code)}&t=${encodeURIComponent(tok)}`), api("/api/config")]);
      A = a.appointment; BZ = a.business; CFG = c; NOW = c.now; view();
    } catch (e) { box.innerHTML = `<p class="form-message">${esc(e.message)}</p><a class="button button-dark" href="/">Ir al inicio</a>`; }
  })();
})();
