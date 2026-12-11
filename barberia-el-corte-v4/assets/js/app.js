// Web pública: catálogo y reserva por pasos. Toda la disponibilidad viene del servidor.
(() => {
  const { esc, money, fmtDate, fmtShort, fmt12, addDays, dow, safeImg, wa, store, api } = EC;
  const $ = (id) => document.getElementById(id);
  const STEPS = ["Servicio", "Barbero", "Fecha y hora", "Tus datos", "Confirmar"];
  const S = { cfg: null, now: null, step: 1, sel: [], barber: "any", month: "", days: {}, date: "", time: "", slots: null,
    name: "", phone: "", note: "", busy: false, t0: Date.now(), waitOpen: false, reqId: 0 };

  /* ───────── Utilidades ───────── */
  const svcs = () => S.cfg.services.filter((s) => S.sel.includes(s.id));
  const dur = () => svcs().reduce((n, s) => n + s.minutes, 0) || 30;
  const total = () => svcs().reduce((n, s) => n + s.price, 0);
  const barberName = (id) => (id === "any" ? "Primero disponible" : S.cfg.barbers.find((b) => b.id === id)?.name || "");
  const phoneOk = (raw) => { const d = String(raw).replace(/\D/g, ""); return (d.length === 10 && /^(809|829|849)/.test(d)) || (d.length === 11 && /^1(809|829|849)/.test(d)) || (d.length >= 11 && d.length <= 15 && !/^[01]/.test(d)); };
  const dayLabel = (date) => (date === S.now?.date ? "hoy" : date === addDays(S.now?.date || date, 1) ? "mañana" : fmtShort(date));
  const monthAdd = (ym, n) => { const [y, m] = ym.split("-").map(Number); const d = new Date(Date.UTC(y, m - 1 + n, 1)); return d.toISOString().slice(0, 7); };
  const say = (msg, good = false) => { const el = $("bookingMessage"); el.textContent = msg || ""; el.classList.toggle("good", good); };
  const q = (p) => new URLSearchParams(p).toString();
  const avatar = (b) => (safeImg(b.photo) ? `<img class="avatar-img" src="${esc(safeImg(b.photo))}" alt="" loading="lazy">` : `<div class="avatar">${esc(b.name[0])}</div>`);

  /* ───────── Contenido estático desde el servidor ───────── */
  function renderStatic() {
    const { business: bz, services, barbers } = S.cfg;
    const nm = bz.name.replace(/^Barber[ií]a\s+/i, "").toUpperCase();
    $("brandName").textContent = nm; $("footName").textContent = nm;
    document.title = `${bz.name} | Reserva tu cita`;
    $("serviceGrid").innerHTML = services.map((s) => `
      <article class="service-card"><div class="service-photo" style="${safeImg(s.image) ? `background-image:url('${esc(safeImg(s.image))}')` : ""}"></div>
      <div class="service-info"><h3>${esc(s.name)}</h3><p>${esc(s.description)}</p>
      <div class="service-bottom"><span class="price">${money(s.price)}</span><span class="duration">${s.minutes} min</span></div>
      <button class="service-book" data-pick="${esc(s.id)}" type="button">Reservar →</button></div></article>`).join("") || '<p class="hint">Pronto publicaremos nuestros servicios.</p>';
    $("barberGrid").innerHTML = barbers.map((b) => `<article class="barber-card">${avatar(b)}<div><h3>${esc(b.name)}</h3><p>${esc(b.detail)}</p></div></article>`).join("");
    const c = [];
    const maps = bz.mapUrl || (bz.address ? "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(bz.address) : "");
    if (bz.address) c.push(`<div class="contact-card"><b>Dirección</b><p>${esc(bz.address)}</p>${maps ? `<a href="${esc(maps)}" target="_blank" rel="noopener">Cómo llegar →</a>` : ""}</div>`);
    if (bz.hoursText) c.push(`<div class="contact-card"><b>Horario</b><p>${esc(bz.hoursText)}</p></div>`);
    if (bz.whatsapp) c.push(`<div class="contact-card"><b>WhatsApp</b><p>${esc(bz.phone || "Escríbenos")}</p><a href="${esc(wa(bz.whatsapp, "Hola, quisiera información."))}" target="_blank" rel="noopener">Abrir chat →</a></div>`);
    if (bz.instagram) c.push(`<div class="contact-card"><b>Instagram</b><p>Mira nuestros trabajos</p><a href="${esc(bz.instagram)}" target="_blank" rel="noopener">Ver perfil →</a></div>`);
    $("contactGrid").innerHTML = c.join("");
    $("ldjson").textContent = JSON.stringify({ "@context": "https://schema.org", "@type": "HairSalon", name: bz.name, url: location.origin, telephone: bz.phone || undefined, address: bz.address || undefined, sameAs: bz.instagram ? [bz.instagram] : undefined });
    try { // QR real de esta página
      const code = qrcode(0, "M"); code.addData(location.origin + "/"); code.make();
      $("qrBox").innerHTML = code.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
    } catch { $("qrBox").hidden = true; }
  }

  /* ───────── Asistente ───────── */
  function renderStepper() {
    $("stepper").innerHTML = STEPS.map((t, i) => `<li class="${i + 1 === S.step ? "on" : i + 1 < S.step ? "done" : ""}" ${i + 1 === S.step ? 'aria-current="step"' : ""}><i>${i + 1 < S.step ? "✓" : i + 1}</i><span>${t}</span></li>`).join("");
  }
  const canNext = () => ({ 1: S.sel.length > 0, 2: true, 3: !!(S.date && S.time), 4: S.name.trim().length >= 2 && phoneOk(S.phone), 5: true }[S.step]);
  function renderBar() {
    const parts = [];
    if (S.sel.length) parts.push(`<b>${svcs().map((s) => esc(s.name)).join(" + ")}</b> · ${money(total())}`);
    if (S.step > 2) parts.push(esc(barberName(S.barber)));
    if (S.time) parts.push(`${esc(dayLabel(S.date))} · ${fmt12(S.time)}`);
    $("wbSum").innerHTML = parts.join("<br>") || "Elige un servicio para empezar";
    $("btnBack").hidden = S.step === 1;
    const next = $("btnNext");
    next.disabled = !canNext() || S.busy;
    next.textContent = S.busy ? "Reservando…" : S.step === 5 ? "Confirmar reserva" : "Continuar";
  }
  function go(n, scroll = true) {
    S.step = n; say("");
    renderStepper(); renderBody(); renderBar();
    if (scroll) $("bookingCard").scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function renderBody() {
    const el = $("stepBody");
    if (S.step === 1) {
      const last = store.get("ec_last", null);
      const canRepeat = last && last.serviceIds?.every((id) => S.cfg.services.some((s) => s.id === id));
      el.innerHTML = `<h3>¿Qué te vas a hacer?</h3><p class="hint">Puedes elegir más de un servicio.</p>
        ${canRepeat ? '<button class="repeat-btn" id="btnRepeat" type="button">↻ Repetir mi última cita</button>' : ""}
        <div class="pick-grid">${S.cfg.services.map((s) => `<button type="button" class="pick-card ${S.sel.includes(s.id) ? "on" : ""}" data-svc="${esc(s.id)}" aria-pressed="${S.sel.includes(s.id)}">
          <span class="chk" aria-hidden="true">✓</span><b>${esc(s.name)}</b><small>${esc(s.description)}</small><em>${money(s.price)} · ${s.minutes} min</em></button>`).join("")}</div>`;
      el.querySelectorAll("[data-svc]").forEach((b) => b.onclick = () => toggleService(b.dataset.svc));
      $("btnRepeat")?.addEventListener("click", () => { S.sel = last.serviceIds; if (S.cfg.barbers.some((b) => b.id === last.barberId)) S.barber = last.barberId; resetSlots(); go(3); });
    } else if (S.step === 2) {
      el.innerHTML = `<h3>¿Con quién?</h3><p class="hint">Si no tienes preferencia, te asignamos al barbero con más espacio.</p>
        <div class="pick-grid barbers"><button type="button" class="pick-card ${S.barber === "any" ? "on" : ""}" data-b="any" aria-pressed="${S.barber === "any"}"><span class="chk" aria-hidden="true">✓</span><div class="avatar any">★</div><b>Primero disponible</b><small>Más horarios para elegir</small></button>
        ${S.cfg.barbers.map((b) => `<button type="button" class="pick-card ${S.barber === b.id ? "on" : ""}" data-b="${esc(b.id)}" aria-pressed="${S.barber === b.id}"><span class="chk" aria-hidden="true">✓</span>${avatar(b)}<b>${esc(b.name)}</b><small>${esc(b.detail)}</small></button>`).join("")}</div>`;
      el.querySelectorAll("[data-b]").forEach((b) => b.onclick = () => { if (S.barber !== b.dataset.b) { S.barber = b.dataset.b; resetSlots(); } renderBody(); renderBar(); });
    } else if (S.step === 3) {
      el.innerHTML = `<h3>Elige día y hora</h3>
        <div class="next-box"><button class="button button-gold" id="btnSoon" type="button">⚡ Próximo disponible</button><span class="hint" id="soonInfo"></span></div>
        <div class="calendar-area"><div class="calendar-top"><div><h3 id="monthLabel" class="month-label"></h3></div><div class="calendar-arrows"><button id="prevMonth" type="button" aria-label="Mes anterior">‹</button><button id="nextMonth" type="button" aria-label="Mes siguiente">›</button></div></div>
        <div class="calendar-legend"><span><i class="dot available"></i> Disponible (número = horarios libres)</span><span><i class="dot full"></i> Sin horarios</span></div>
        <div class="calendar-grid" id="calendarGrid"></div></div>
        <div class="times-area"><div class="times-heading"><h3>Horarios</h3><span id="selectedDateLabel"></span></div><div id="timeGrid"></div></div>`;
      $("btnSoon").onclick = findSoon;
      $("prevMonth").onclick = () => { S.month = monthAdd(S.month, -1); loadMonth(); };
      $("nextMonth").onclick = () => { S.month = monthAdd(S.month, 1); loadMonth(); };
      if (!S.month) S.month = (S.date || S.now.date).slice(0, 7);
      drawCalendar(); drawTimes(); loadMonth();
      if (S.date && !S.slots) loadDay();
    } else if (S.step === 4) {
      el.innerHTML = `<h3>Tus datos</h3><p class="hint">Solo los usamos para coordinar tu cita.</p>
        <div class="form-grid"><label class="full">Nombre<input id="fName" autocomplete="name" maxlength="70" placeholder="Nombre y apellido" value="${esc(S.name)}"></label>
        <label class="full">WhatsApp<input id="fPhone" type="tel" inputmode="tel" autocomplete="tel" maxlength="20" placeholder="809 000 0000" value="${esc(S.phone)}"></label>
        <label class="full">Nota para el barbero (opcional)<textarea id="fNote" maxlength="200" rows="2" placeholder="Ej. degradado bajo, llevo foto de referencia">${esc(S.note)}</textarea></label>
        <input class="hp" id="fWeb" name="website" tabindex="-1" autocomplete="off" aria-hidden="true"></div><p class="hint" id="phoneHint"></p>`;
      const upd = () => { S.name = $("fName").value; S.phone = $("fPhone").value; S.note = $("fNote").value; renderBar(); };
      ["fName", "fPhone", "fNote"].forEach((id) => $(id).addEventListener("input", upd));
      $("fPhone").addEventListener("blur", () => { $("phoneHint").textContent = S.phone && !phoneOk(S.phone) ? "Revisa el número: ej. 809 555 1234" : ""; });
    } else {
      const cfg = S.cfg, bz = cfg.business;
      el.innerHTML = `<h3>Revisa y confirma</h3>
        <dl class="summary"><div><dt>Servicio</dt><dd>${svcs().map((s) => esc(s.name)).join(" + ")}</dd></div>
        <div><dt>Barbero</dt><dd>${esc(barberName(S.barber))}</dd></div>
        <div><dt>Cuándo</dt><dd>${esc(fmtDate(S.date))} · ${fmt12(S.time)}</dd></div>
        <div><dt>A nombre de</dt><dd>${esc(S.name)} · ${esc(S.phone)}</dd></div>
        ${S.note ? `<div><dt>Nota</dt><dd>${esc(S.note)}</dd></div>` : ""}
        <div class="sum-total"><dt>Total a pagar en el local</dt><dd>${money(total())}</dd></div></dl>
        ${cfg.settings.requireApproval ? '<p class="notice">La barbería confirmará tu cita y te avisará por WhatsApp.</p>' : ""}
        ${bz.depositNote ? `<p class="notice">${esc(bz.depositNote)}</p>` : ""}
        <p class="fine-print left">Podrás cambiar o cancelar tu cita desde un enlace hasta ${cfg.settings.cancelLimitHours} h antes.</p>`;
    }
  }

  function toggleService(id) {
    S.sel = S.sel.includes(id) ? S.sel.filter((x) => x !== id) : [...S.sel, id];
    if (S.cfg.settings.blockByDuration) resetSlots();
    renderBody(); renderBar();
  }
  const resetSlots = () => { S.days = {}; S.date = ""; S.time = ""; S.slots = null; S.waitOpen = false; };

  /* ───────── Calendario y horarios ───────── */
  async function loadMonth() {
    const id = ++S.reqId;
    drawCalendar(true);
    try {
      const r = await api("/api/availability?" + q({ month: S.month, barber: S.barber, duration: dur() }));
      if (id !== S.reqId) return;
      S.days = r.days; S.now = r.now;
    } catch (e) { S.days = {}; say(e.message); }
    drawCalendar();
  }
  function drawCalendar(loading = false) {
    if (S.step !== 3) return;
    $("monthLabel").textContent = new Intl.DateTimeFormat("es-DO", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(S.month + "-01T12:00:00Z"));
    $("prevMonth").disabled = S.month <= S.now.date.slice(0, 7);
    $("nextMonth").disabled = S.month >= addDays(S.now.date, S.cfg.settings.maxDaysAhead).slice(0, 7);
    const names = ["L", "M", "M", "J", "V", "S", "D"];
    let html = names.map((n) => `<div class="calendar-day-name">${n}</div>`).join("");
    const offset = (dow(S.month + "-01") + 6) % 7, days = new Date(Date.UTC(+S.month.slice(0, 4), +S.month.slice(5), 0)).getUTCDate();
    html += '<div></div>'.repeat(offset);
    for (let d = 1; d <= days; d++) {
      const date = `${S.month}-${String(d).padStart(2, "0")}`, n = S.days[date] || 0;
      html += `<button type="button" class="calendar-day ${S.date === date ? "selected" : ""} ${n > 0 && n <= 3 ? "few" : ""} ${loading ? "loading" : ""}" data-date="${date}" ${n > 0 ? "" : "disabled"} aria-label="${esc(fmtDate(date))}: ${n > 0 ? n + " horarios libres" : "sin horarios"}">${d}<small>${n > 0 ? n : ""}</small></button>`;
    }
    $("calendarGrid").innerHTML = html;
    $("calendarGrid").querySelectorAll("[data-date]").forEach((b) => b.onclick = () => selectDate(b.dataset.date));
  }
  async function selectDate(date, keepTime = "") {
    S.date = date; S.time = keepTime; S.slots = null; S.waitOpen = false;
    drawCalendar(); drawTimes(); renderBar();
    await loadDay();
    if (!keepTime) $("timeGrid")?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }
  async function loadDay() {
    const date = S.date;
    try {
      const r = await api("/api/availability?" + q({ date, barber: S.barber, duration: dur() }));
      if (date !== S.date) return;
      S.slots = r.slots; S.now = r.now;
      if (S.time && !S.slots.find((s) => s.time === S.time && s.free)) { S.time = ""; say("Esa hora acaba de ocuparse. Elige otra."); }
    } catch (e) { S.slots = []; say(e.message); }
    drawTimes(); renderBar();
  }
  function drawTimes() {
    if (S.step !== 3) return;
    $("selectedDateLabel").textContent = S.date ? fmtDate(S.date) : "";
    const grid = $("timeGrid");
    if (!S.date) { grid.innerHTML = '<p class="hint">Elige un día en el calendario.</p>'; return; }
    if (!S.slots) { grid.innerHTML = '<p class="hint">Buscando horarios…</p>'; return; }
    const free = S.slots.filter((s) => s.free);
    const groups = [["Mañana", (t) => t < "12:00"], ["Tarde", (t) => t >= "12:00" && t < "18:00"], ["Noche", (t) => t >= "18:00"]];
    grid.innerHTML = groups.map(([label, test]) => {
      const list = S.slots.filter((s) => test(s.time));
      return list.length ? `<div class="time-group"><span>${label}</span><div class="time-grid">${list.map((s) => `<button type="button" class="time-slot ${S.time === s.time ? "selected" : ""}" data-time="${s.time}" ${s.free ? "" : "disabled"} ${s.free ? "" : 'aria-label="' + fmt12(s.time) + ', no disponible"'}>${fmt12(s.time)}</button>`).join("")}</div></div>` : "";
    }).join("") || '<p class="hint">Ese día no hay atención.</p>';
    if (!free.length) grid.innerHTML += waitHtml();
    grid.querySelectorAll("[data-time]").forEach((b) => b.onclick = () => { S.time = b.dataset.time; say(""); drawTimes(); renderBar(); });
    bindWait();
  }
  const waitHtml = () => `<div class="waitlist"><p><b>Este día está lleno.</b> Déjanos tu número y te avisamos si se libera una hora.</p>
    ${S.waitOpen ? `<div class="form-grid"><input id="wName" placeholder="Tu nombre" maxlength="70" value="${esc(S.name)}"><input id="wPhone" type="tel" placeholder="809 000 0000" maxlength="20" value="${esc(S.phone)}"><input class="hp" id="wWeb" tabindex="-1" autocomplete="off" aria-hidden="true"></div><button class="button button-dark" id="wSend" type="button">Avisarme</button>` : '<button class="button button-outline" id="wOpen" type="button">Avísame si se libera</button>'}</div>`;
  function bindWait() {
    $("wOpen")?.addEventListener("click", () => { S.waitOpen = true; drawTimes(); });
    $("wSend")?.addEventListener("click", async () => {
      S.name = $("wName").value; S.phone = $("wPhone").value;
      if (S.name.trim().length < 2 || !phoneOk(S.phone)) { say("Escribe tu nombre y un WhatsApp válido."); return; }
      try {
        await api("/api/waitlist", { name: S.name, phone: S.phone, date: S.date, barberId: S.barber, services: svcs().map((s) => s.name).join(" + "), website: $("wWeb").value });
        S.waitOpen = false; say("Listo, te avisaremos por WhatsApp si se libera una hora.", true);
        $("timeGrid").querySelector(".waitlist").innerHTML = "<p><b>✓ Anotado.</b> Te escribiremos si se libera un espacio.</p>";
      } catch (e) { say(e.message); }
    });
  }
  async function findSoon() {
    const btn = $("btnSoon"); btn.disabled = true; $("soonInfo").textContent = "Buscando…";
    try {
      const r = await api("/api/availability?" + q({ next: 1, barber: S.barber, duration: dur() }));
      S.now = r.now;
      if (!r.date) { $("soonInfo").textContent = `No hay horarios libres en los próximos ${S.cfg.settings.maxDaysAhead} días.`; return; }
      $("soonInfo").textContent = `${dayLabel(r.date)} · ${fmt12(r.time)}`;
      S.month = r.date.slice(0, 7); loadMonth();
      S.date = r.date; S.time = r.time; S.slots = null; drawTimes(); renderBar();
      await loadDay(); S.time = S.slots?.find((s) => s.time === r.time && s.free) ? r.time : ""; drawTimes(); renderBar();
      $("timeGrid").scrollIntoView({ behavior: "smooth", block: "nearest" });
    } catch (e) { $("soonInfo").textContent = e.message; } finally { btn.disabled = false; }
  }

  /* ───────── Reservar ───────── */
  async function submit() {
    S.busy = true; renderBar(); say("");
    try {
      const { appointment: a } = await api("/api/book", {
        date: S.date, time: S.time, serviceIds: S.sel, barberId: S.barber, name: S.name, phone: S.phone, note: S.note,
        elapsed: Date.now() - S.t0, website: "",
      });
      store.set("ec_client", { name: S.name, phone: S.phone });
      store.set("ec_last", { serviceIds: S.sel, barberId: S.barber });
      store.set("ec_mine", [{ code: a.code, token: a.token, date: a.date, time: a.time }, ...store.get("ec_mine", [])].slice(0, 10));
      showConfirmation(a);
    } catch (e) {
      say(e.message);
      if (e.status === 409) { S.time = ""; S.slots = null; go(3, false); loadDay(); }
    } finally { S.busy = false; renderBar(); }
  }
  function showConfirmation(a) {
    const bz = S.cfg.business, link = `${location.origin}/cita.html?c=${a.code}&t=${a.token}`;
    const text = `Hola, soy ${a.name}. Reservé ${a.services.map((s) => s.name).join(" + ")} el ${fmtDate(a.date)} a las ${fmt12(a.time)} con ${a.barberName}. Código ${a.code}.`;
    $("bookingCard").hidden = true;
    const c = $("confirmCard"); c.hidden = false;
    c.innerHTML = `<div class="ok-mark" aria-hidden="true">✓</div><h3>${a.status === "pendiente" ? "Solicitud enviada" : "¡Tu cita está confirmada!"}</h3>
      ${a.status === "pendiente" ? '<p class="notice">La barbería la revisará y te confirmará por WhatsApp.</p>' : ""}
      <div class="code-box"><span>Código de reserva</span><b>${esc(a.code)}</b></div>
      <dl class="summary"><div><dt>Cuándo</dt><dd>${esc(fmtDate(a.date))} · ${fmt12(a.time)}</dd></div><div><dt>Barbero</dt><dd>${esc(a.barberName)}</dd></div>
      <div><dt>Servicio</dt><dd>${a.services.map((s) => esc(s.name)).join(" + ")}</dd></div><div class="sum-total"><dt>Total en el local</dt><dd>${money(a.total)}</dd></div></dl>
      ${bz.address ? `<p class="hint">📍 ${esc(bz.address)}</p>` : ""}
      ${bz.depositNote ? `<p class="notice">${esc(bz.depositNote)}</p>` : ""}
      <div class="confirm-actions"><a class="button button-gold" href="/api/ics?c=${a.code}&t=${a.token}">Añadir a mi calendario</a>
      <a class="button button-dark" target="_blank" rel="noopener" href="${esc(wa(bz.whatsapp, text))}">Enviar por WhatsApp</a>
      <button class="button button-outline" id="copyLink" type="button">Copiar enlace para cambiar o cancelar</button>
      <button class="button button-outline" id="again" type="button">Hacer otra reserva</button></div>
      <p class="fine-print">Guarda tu código o el enlace: lo necesitas para cambiar o cancelar tu cita.</p>`;
    $("copyLink").onclick = async (e) => { try { await navigator.clipboard.writeText(link); e.target.textContent = "✓ Enlace copiado"; } catch { prompt("Copia este enlace:", link); } };
    $("again").onclick = () => { c.hidden = true; $("bookingCard").hidden = false; S.sel = []; resetSlots(); S.note = ""; S.t0 = Date.now(); go(1); renderMine(); };
    c.scrollIntoView({ behavior: "smooth", block: "start" });
    renderMine();
  }

  async function renderMine() {
    const box = $("myAppts"), mine = store.get("ec_mine", []).filter((m) => m.date >= (S.now?.date || "")).slice(0, 3);
    if (!mine.length) { box.innerHTML = ""; return; }
    const rows = await Promise.all(mine.map(async (m) => {
      try { const { appointment: a } = await api(`/api/appointment?c=${m.code}&t=${m.token}`); return a.status === "pendiente" || a.status === "confirmada" ? `<a class="mine-row" href="/cita.html?c=${m.code}&t=${m.token}"><b>${esc(fmtShort(a.date))} · ${fmt12(a.time)}</b><span>${a.services.map((s) => esc(s.name)).join(" + ")} · ${esc(a.barberName)}</span><em>Gestionar →</em></a>` : ""; }
      catch (e) { if (e.status === 404 || e.status === 403) store.set("ec_mine", store.get("ec_mine", []).filter((x) => x.code !== m.code)); return ""; }
    }));
    box.innerHTML = rows.join("") ? `<h4>Mis próximas citas</h4>${rows.join("")}` : "";
  }

  /* ───────── Arranque ───────── */
  async function init() {
    $("year").textContent = new Date().getFullYear();
    $("menuToggle").onclick = () => { const o = $("mainNav").classList.toggle("open"); $("menuToggle").setAttribute("aria-expanded", String(o)); };
    document.querySelectorAll(".main-nav a").forEach((a) => a.addEventListener("click", () => { $("mainNav").classList.remove("open"); $("menuToggle").setAttribute("aria-expanded", "false"); }));
    try { const { now, ...cfg } = await api("/api/config"); S.cfg = cfg; S.now = now; }
    catch (e) { $("stepBody").innerHTML = `<p class="form-message">${esc(e.message)}</p><button class="button button-dark" id="retry" type="button">Reintentar</button>`; $("retry").onclick = () => location.reload(); $("wizardBar").hidden = true; return; }
    const c = store.get("ec_client", null); if (c) { S.name = c.name || ""; S.phone = c.phone || ""; }
    renderStatic();
    $("serviceGrid").addEventListener("click", (e) => {
      const b = e.target.closest("[data-pick]"); if (!b) return;
      S.sel = [b.dataset.pick]; resetSlots(); $("confirmCard").hidden = true; $("bookingCard").hidden = false; go(2);
    });
    $("btnBack").onclick = () => go(S.step - 1, false);
    $("btnNext").onclick = () => { if (!canNext() || S.busy) return; S.step === 5 ? submit() : go(S.step + 1, false); };
    go(1, false); renderMine();
    // Mantiene los horarios al día mientras la persona decide
    setInterval(() => { if (S.step === 3 && !document.hidden) { loadMonth(); if (S.date) loadDay(); } }, 30000);
  }
  init();
})();
