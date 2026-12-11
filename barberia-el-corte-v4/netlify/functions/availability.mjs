import { addDays, daySlots, db, fail, getAppt, getConfig, isDate, json, loadLocks, maxDate, nowDR } from "../lib/core.mjs";

const num = (v) => { const n = Number(v); return Number.isFinite(n) && n >= 5 && n <= 480 ? n : 30; };

export default async (req) => {
  const q = new URL(req.url).searchParams;
  const cfg = await getConfig();
  const barber = q.get("barber") || "any", duration = num(q.get("duration"));
  if (barber !== "any" && !cfg.barbers.some((b) => b.id === barber)) return fail("Barbero inválido");
  const now = nowDR(), last = maxDate(cfg);

  // Calendario del mes: cuántos horarios libres tiene cada día
  if (q.get("month")) {
    const m = q.get("month");
    if (!/^\d{4}-\d{2}$/.test(m)) return fail("Mes inválido");
    const locks = await loadLocks(m);
    const days = {};
    for (let d = 1; d <= 31; d++) {
      const date = `${m}-${String(d).padStart(2, "0")}`;
      if (!isDate(date) || date < now.date || date > last) continue;
      days[date] = daySlots(cfg, date, barber, duration, locks).filter((s) => s.free).length;
    }
    return json({ days, now, last });
  }

  // Primer horario libre desde hoy
  if (q.get("next")) {
    const locks = new Set();
    for (const m of new Set([now.date.slice(0, 7), last.slice(0, 7)])) (await loadLocks(m)).forEach((k) => locks.add(k));
    for (let date = now.date; date <= last; date = addDays(date, 1)) {
      const s = daySlots(cfg, date, barber, duration, locks).find((x) => x.free);
      if (s) return json({ date, time: s.time, now });
    }
    return json({ date: null, now });
  }

  // Horarios de un día (la reprogramación ignora los candados de la propia cita)
  const date = q.get("date");
  if (!isDate(date)) return fail("Fecha inválida");
  let ownKeys;
  if (q.get("exclude")) { const a = await getAppt(q.get("exclude").toUpperCase()); if (a) ownKeys = new Set(a.lockKeys || []); }
  const locks = await loadLocks(date + "/");
  const inWindow = date >= now.date && date <= last;
  const slots = daySlots(cfg, date, barber, duration, locks, { ownKeys }).map((s) => ({ time: s.time, free: inWindow && s.free }));
  return json({ slots, now });
};
export const config = { path: "/api/availability" };
