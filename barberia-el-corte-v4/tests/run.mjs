// Pruebas del backend. Ejecutar con:  npm test
process.env.ADMIN_PASSWORD = "clave-de-prueba";
const { addDays, nowDR, dow } = await import("../netlify/lib/core.mjs");
const fn = async (name) => (await import(`../netlify/functions/${name}.mjs`)).default;
const [config, avail, book, appt, login, admin, waitlist, ics] = await Promise.all(
  ["config", "availability", "book", "appointment", "admin-login", "admin", "waitlist", "ics"].map(fn));

let pass = 0, failed = 0;
const ok = (c, m) => { if (c) pass++; else { failed++; console.log("  ✗ FALLÓ:", m); } };
const call = async (h, path, body, tok) => {
  const req = new Request("http://x" + path, { method: body ? "POST" : "GET", headers: { "content-type": "application/json", ...(tok ? { authorization: "Bearer " + tok } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const r = await h(req, { ip: body?.__ip || "1.1.1.1" });
  return { status: r.status, body: r.headers.get("content-type")?.includes("json") ? await r.json() : await r.text() };
};
const B = (o) => ({ elapsed: 5000, name: "Cliente Prueba", phone: "809 555 1234", ...o });

const today = nowDR().date;
let monday = addDays(today, 2); while (dow(monday) !== 1) monday = addDays(monday, 1);
let sunday = addDays(monday, 6);

console.log("• Configuración pública");
let r = await call(config, "/api/config");
ok(r.body.services.length === 4 && r.body.barbers.length === 3, "config pública");
ok(!JSON.stringify(r.body).includes("schedule"), "no expone horarios internos");

console.log("• Disponibilidad");
r = await call(avail, `/api/availability?date=${monday}&barber=any&duration=40`);
ok(r.body.slots.length === 16 && r.body.slots.every((s) => s.free), "lunes: 16 horarios libres");
ok(!r.body.slots.some((s) => s.time === "12:30"), "no hay horario 12:30 (almuerzo)");
r = await call(avail, `/api/availability?date=${sunday}&barber=any&duration=40`);
ok(r.body.slots.length === 0, "domingo cerrado");
r = await call(avail, `/api/availability?next=1&barber=any&duration=40`);
ok(!!r.body.date && r.body.date >= today, "próximo disponible");
r = await call(avail, `/api/availability?month=${monday.slice(0, 7)}&barber=any&duration=40`);
ok(r.body.days[monday] === 16 && !(sunday in r.body.days && r.body.days[sunday] > 0), "calendario del mes con conteos");

console.log("• Reservas");
const base = { date: monday, time: "10:00", serviceIds: ["corte"], barberId: "junior" };
r = await call(book, "/api/book", B({ ...base, website: "spam" })); ok(r.status === 400, "honeypot rechaza");
r = await call(book, "/api/book", B({ ...base, elapsed: 300 })); ok(r.status === 400, "envío instantáneo rechazado");
r = await call(book, "/api/book", B({ ...base, phone: "123" })); ok(r.status === 400, "teléfono inválido");
r = await call(book, "/api/book", B({ ...base, serviceIds: ["nada"] })); ok(r.status === 400, "servicio inválido");
r = await call(book, "/api/book", B(base));
ok(r.status === 201 && r.body.appointment.phone === "18095551234", "reserva creada y teléfono normalizado");
const first = r.body.appointment;
ok(!("lockKeys" in first), "no filtra datos internos");
r = await call(book, "/api/book", B({ ...base, name: "Otro", phone: "829 111 2222" }));
ok(r.status === 409, "misma hora y barbero → 409");

console.log("• Anti doble reserva en paralelo (8 personas, misma hora)");
const par = await Promise.all(Array.from({ length: 8 }, (_, i) =>
  call(book, "/api/book", B({ date: monday, time: "11:00", serviceIds: ["barba"], barberId: "miguel", name: "Persona " + i, phone: `809 600 ${1000 + i}`, __ip: "9.9.9." + i }))));
ok(par.filter((x) => x.status === 201).length === 1, `solo 1 de 8 gana (ganaron ${par.filter((x) => x.status === 201).length})`);

console.log("• Reparto entre barberos");
const got = [];
for (let i = 0; i < 4; i++) {
  r = await call(book, "/api/book", B({ date: monday, time: "15:00", serviceIds: ["lavado"], barberId: "any", name: "Rep " + i, phone: `829 700 ${2000 + i}`, __ip: "8.8.8." + i }));
  got.push(r.status === 201 ? r.body.appointment.barberId : r.status);
}
ok(new Set(got.slice(0, 3)).size === 3 && got[3] === 409, "3 barberos distintos y la 4ª falla: " + got.join(","));

console.log("• Límite por teléfono");
for (let i = 0; i < 2; i++) await call(book, "/api/book", B({ date: monday, time: ["09:00", "09:30"][i], serviceIds: ["corte"], barberId: "andres", phone: "849 300 4000", __ip: "7.7.7." + i }));
r = await call(book, "/api/book", B({ date: monday, time: "10:30", serviceIds: ["corte"], barberId: "andres", phone: "849 300 4000", __ip: "7.7.7.9" }));
ok(r.status === 409 && /activas/.test(r.body.error), "tercera cita del mismo teléfono rechazada");

console.log("• Gestión por el cliente");
r = await call(appt, `/api/appointment?c=${first.code}&t=mal`); ok(r.status === 403, "token incorrecto");
r = await call(appt, `/api/appointment?c=${first.code}&t=${first.token}`); ok(r.status === 200 && r.body.appointment.canChange, "ver cita");
r = await call(avail, `/api/availability?date=${monday}&barber=junior&duration=40&exclude=${first.code}`);
ok(r.body.slots.find((s) => s.time === "10:00").free, "reprogramación ve su propio horario libre");
r = await call(appt, "/api/appointment", { c: first.code, t: first.token, action: "reschedule", date: monday, time: "10:30" });
ok(r.status === 200 && r.body.appointment.time === "10:30", "reprogramar a 10:30");
r = await call(avail, `/api/availability?date=${monday}&barber=junior&duration=40`);
ok(r.body.slots.find((s) => s.time === "10:00").free && !r.body.slots.find((s) => s.time === "10:30").free, "10:00 liberado y 10:30 ocupado");
r = await call(ics, `/api/ics?c=${first.code}&t=${first.token}`);
ok(typeof r.body === "string" && r.body.includes("BEGIN:VEVENT") && r.body.includes("T103000"), "archivo .ics");
r = await call(appt, "/api/appointment", { c: first.code, t: first.token, action: "cancel" });
ok(r.body.appointment.status === "cancelada", "cancelar");
r = await call(avail, `/api/availability?date=${monday}&barber=junior&duration=40`);
ok(r.body.slots.find((s) => s.time === "10:30").free, "cancelar libera el horario");

console.log("• Panel: autenticación y permisos");
r = await call(login, "/api/admin-login", { user: "admin", password: "mala" }); ok(r.status === 401, "clave incorrecta");
r = await call(login, "/api/admin-login", { user: "admin", password: "clave-de-prueba" });
const T = r.body.token; ok(r.status === 200 && T, "login admin");
r = await call(admin, "/api/admin", { action: "list" }); ok(r.status === 401, "sin token no entra");
r = await call(admin, "/api/admin", { action: "bootstrap" }, T);
ok(r.body.config.barbers.length === 3, "bootstrap");
r = await call(admin, "/api/admin", { action: "setPin", barberId: "junior", pin: "4321" }, T); ok(r.body.hasPin, "asignar PIN a barbero");
r = await call(login, "/api/admin-login", { user: "junior", password: "4321" });
const TJ = r.body.token; ok(r.status === 200 && r.body.role === "barber", "login barbero");
r = await call(admin, "/api/admin", { action: "list", from: monday, to: monday }, TJ);
ok(r.body.items.length > 0 && r.body.items.every((a) => a.barberId === "junior"), "barbero solo ve su agenda");
r = await call(admin, "/api/admin", { action: "list", from: monday, to: monday, barberId: "miguel" }, TJ);
ok(r.body.items.every((a) => a.barberId === "junior"), "barbero no puede espiar a otro");
r = await call(admin, "/api/admin", { action: "saveConfig", config: {} }, TJ); ok(r.status === 403, "barbero no edita configuración");
r = await call(admin, "/api/admin", { action: "stats", from: monday, to: monday }, TJ); ok(r.status === 200, "barbero ve sus estadísticas");

console.log("• Panel: citas manuales, estados, bloqueos");
r = await call(admin, "/api/admin", { action: "create", date: today, time: "09:00", serviceIds: ["corte", "barba"], barberId: "miguel", name: "Cliente Walk-in", phone: "809 222 3333" }, T);
ok(r.status === 201 && r.body.appointment.total === 700 && r.body.appointment.minutes === 70, "cita manual (ignora anticipación) con 2 servicios");
const walk = r.body.appointment;
r = await call(admin, "/api/admin", { action: "setStatus", code: walk.code, status: "no_llego" }, T); ok(r.body.appointment.status === "no_llego", "marcar no llegó");
r = await call(admin, "/api/admin", { action: "clients", q: "222" }, T); ok(r.body.clients[0]?.noShows === 1, "cliente acumula no-show");
r = await call(admin, "/api/admin", { action: "setStatus", code: walk.code, status: "completada" }, T);
r = await call(admin, "/api/admin", { action: "clients", q: "222" }, T); ok(r.body.clients[0].noShows === 0 && r.body.clients[0].visits === 1, "cambiar estado ajusta contadores");
r = await call(admin, "/api/admin", { action: "addBlock", date: monday, from: "14:00", to: "15:00", barberId: "andres" }, T);
const blockId = r.body.blocks[0].id;
r = await call(avail, `/api/availability?date=${monday}&barber=andres&duration=40`);
const f = Object.fromEntries(r.body.slots.map((s) => [s.time, s.free]));
ok(!f["14:00"] && !f["14:30"] && f["15:00"] !== undefined, "bloqueo por rango y barbero");
r = await call(avail, `/api/availability?date=${monday}&barber=miguel&duration=40`);
ok(r.body.slots.find((s) => s.time === "14:00").free, "el bloqueo no afecta a otros barberos");
await call(admin, "/api/admin", { action: "removeBlock", id: blockId }, T);
r = await call(admin, "/api/admin", { action: "stats", from: today, to: monday }, T);
ok(r.body.stats.ingresos === 700 && r.body.stats.total >= 5, "estadísticas");

console.log("• Configuración: bloqueo por duración, aprobación y feriados");
r = await call(admin, "/api/admin", { action: "bootstrap" }, T);
const cfg = r.body.config;
cfg.settings.blockByDuration = true; cfg.settings.bufferMinutes = 10; cfg.settings.requireApproval = true;
cfg.closedDates = [{ date: addDays(monday, 7), label: "Feriado" }];
r = await call(admin, "/api/admin", { action: "saveConfig", config: cfg }, T); ok(r.status === 200, "guardar configuración");
const tue = addDays(monday, 1);
r = await call(book, "/api/book", B({ date: tue, time: "09:00", serviceIds: ["corte", "diseno"], barberId: "junior", name: "Larga", phone: "809 444 5555", __ip: "6.6.6.1" }));
ok(r.status === 201 && r.body.appointment.status === "pendiente", "requiere aprobación → pendiente");
r = await call(avail, `/api/availability?date=${tue}&barber=junior&duration=40`);
const g = Object.fromEntries(r.body.slots.map((s) => [s.time, s.free]));
ok(!g["09:00"] && !g["09:30"] && !g["10:00"] && !g["10:30"], "90 min + 10 de margen ocupan hasta ~10:45");
ok(g["11:00"], "11:00 libre tras la cita larga");
r = await call(avail, `/api/availability?date=${addDays(monday, 7)}&barber=any&duration=40`);
ok(r.body.slots.every((s) => !s.free), "feriado cerrado");
r = await call(avail, `/api/availability?date=${tue}&barber=any&duration=240`);
ok(r.body.slots.length > 0, "servicio muy largo sigue consultable");

console.log("• Lista de espera");
r = await call(waitlist, "/api/waitlist", { name: "Espera", phone: "809 999 8888", date: tue, barberId: "any", services: "Corte" });
ok(r.status === 201, "anotarse en lista de espera");
r = await call(admin, "/api/admin", { action: "waitlist" }, T); ok(r.body.items.length === 1, "el panel la muestra");

console.log(`\n${failed ? "✗" : "✓"} ${pass} correctas, ${failed} fallidas`);
process.exit(failed ? 1 : 0);
