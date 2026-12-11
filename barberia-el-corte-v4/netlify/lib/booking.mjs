// Operaciones sobre citas, usadas tanto por la web pública como por el panel.
import {
  ACTIVE, absMin, acquire, clean, daySlots, delApptKey, getAppt, isDate, isTime, keysFor, leastBusy, loadLocks,
  maxDate, normPhone, notify, nowDR, putAppt, release, rid, syncClient, toMin, token, fmtDateEs, fmt12,
} from "./core.mjs";

export class BookingError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

export function resolveServices(cfg, ids) {
  const list = [...new Set(Array.isArray(ids) ? ids : [ids])].filter(Boolean);
  const found = list.map((id) => cfg.services.find((s) => s.id === id && s.active !== false));
  if (!found.length || found.some((s) => !s)) throw new BookingError("Selecciona al menos un servicio válido.");
  if (found.length > 4) throw new BookingError("Máximo 4 servicios por cita.");
  return {
    services: found.map(({ id, name, price, minutes }) => ({ id, name, price, minutes })),
    minutes: found.reduce((n, s) => n + s.minutes, 0),
    total: found.reduce((n, s) => n + s.price, 0),
  };
}

export async function createAppointment(cfg, input, { manual = false } = {}) {
  const { date, time } = input;
  if (!isDate(date) || !isTime(time)) throw new BookingError("Fecha u hora inválida.");
  const today = nowDR().date;
  if (date < today) throw new BookingError("Esa fecha ya pasó.");
  if (!manual && date > maxDate(cfg)) throw new BookingError("Todavía no abrimos reservas para esa fecha.");
  const name = clean(input.name, 70), phone = normPhone(input.phone);
  if (name.length < 2) throw new BookingError("Escribe tu nombre.");
  if (!phone) throw new BookingError("Escribe un número de WhatsApp válido (ej. 809 555 1234).");
  const sv = resolveServices(cfg, input.serviceIds);
  const choice = input.barberId || "any";
  if (choice !== "any" && !cfg.barbers.some((b) => b.id === choice && b.active !== false)) throw new BookingError("Barbero no disponible.");

  const locks = await loadLocks(date + "/");
  const slot = daySlots(cfg, date, choice, sv.minutes, locks, { ignoreLead: manual }).find((s) => s.min === toMin(time));
  if (!slot || !slot.free) throw new BookingError("Ese horario ya no está disponible. Elige otro.", 409);
  const barberId = choice === "any" ? leastBusy(slot.barbers, date, locks) : choice;
  const barber = cfg.barbers.find((b) => b.id === barberId);

  const code = rid(6), keys = keysFor(cfg, date, barberId, slot.min, sv.minutes);
  if (!(await acquire(keys, code))) throw new BookingError("Ese horario acaba de ocuparse. Elige otro.", 409);

  const appt = {
    code, token: token(), date, time, barberId, barberName: barber.name,
    services: sv.services, minutes: sv.minutes, total: sv.total,
    name, phone, note: clean(input.note, 200),
    status: !manual && cfg.settings.requireApproval ? "pendiente" : "confirmada",
    depositPaid: false, source: manual ? "panel" : "web", lockKeys: keys,
    created: new Date().toISOString(), history: [{ at: new Date().toISOString(), what: manual ? "Creada desde el panel" : "Reservada por el cliente" }],
  };
  await putAppt(appt);
  await syncClient(appt);
  return appt;
}

const log = (a, what) => { (a.history ||= []).push({ at: new Date().toISOString(), what }); };

export async function cancelAppointment(appt, who = "cliente") {
  if (!ACTIVE.includes(appt.status)) throw new BookingError("Esta cita ya no está activa.");
  await release(appt.lockKeys || []);
  const prev = appt.status;
  appt.status = "cancelada";
  log(appt, `Cancelada por ${who}`);
  await putAppt(appt);
  await syncClient(appt, prev);
  await notify(`❌ Cita cancelada (${who})\n${appt.name} · ${appt.services.map((s) => s.name).join(" + ")}\n${fmtDateEs(appt.date)} ${fmt12(appt.time)} con ${appt.barberName}`);
  return appt;
}

export async function rescheduleAppointment(cfg, appt, { date, time, barberId }, { manual = false, who = "cliente" } = {}) {
  if (!ACTIVE.includes(appt.status)) throw new BookingError("Esta cita ya no se puede cambiar.");
  if (!isDate(date) || !isTime(time)) throw new BookingError("Fecha u hora inválida.");
  if (date < nowDR().date) throw new BookingError("Esa fecha ya pasó.");
  if (!manual && date > maxDate(cfg)) throw new BookingError("Todavía no abrimos reservas para esa fecha.");
  const target = barberId || appt.barberId;
  if (!cfg.barbers.some((b) => b.id === target && b.active !== false)) throw new BookingError("Barbero no disponible.");
  const own = new Set(appt.lockKeys || []);
  const locks = await loadLocks(date + "/");
  const slot = daySlots(cfg, date, target, appt.minutes, locks, { ignoreLead: manual, ownKeys: own }).find((s) => s.min === toMin(time));
  if (!slot || !slot.free) throw new BookingError("Ese horario no está disponible.", 409);
  const keys = keysFor(cfg, date, target, slot.min, appt.minutes);
  if (!(await acquire(keys, appt.code, own))) throw new BookingError("Ese horario acaba de ocuparse.", 409);
  await release([...own].filter((k) => !keys.includes(k)));
  const old = { date: appt.date, time: appt.time };
  if (old.date !== date) await delApptKey(appt);
  appt.date = date; appt.time = time; appt.barberId = target;
  appt.barberName = cfg.barbers.find((b) => b.id === target).name;
  appt.lockKeys = keys;
  log(appt, `Reprogramada por ${who}: ${old.date} ${old.time} → ${date} ${time}`);
  await putAppt(appt);
  await syncClient(appt, appt.status);
  await notify(`🔁 Cita reprogramada (${who})\n${appt.name} · ${appt.services.map((s) => s.name).join(" + ")}\nAntes: ${fmtDateEs(old.date)} ${fmt12(old.time)}\nAhora: ${fmtDateEs(date)} ${fmt12(time)} con ${appt.barberName}`);
  return appt;
}

export async function mustGetAppt(code) {
  const a = await getAppt(String(code || "").toUpperCase());
  if (!a) throw new BookingError("No encontramos esa cita.", 404);
  return a;
}
export { absMin };
