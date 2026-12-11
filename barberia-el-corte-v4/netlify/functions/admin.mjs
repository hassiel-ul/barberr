import {
  ACTIVE, DEFAULT_CONFIG, STATUSES, absMin, clean, db, fail, getAppt, getClient, getConfig, hashPin, isDate, isTime,
  json, listAppts, loadLocks, daySlots, nowDR, putAppt, readBody, readSession, release, rid, saveClient, saveConfig,
  syncClient, toMin, normPhone,
} from "../lib/core.mjs";
import { BookingError, cancelAppointment, createAppointment, mustGetAppt, rescheduleAppointment, resolveServices } from "../lib/booking.mjs";

const slug = (s) => clean(s, 30).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const num = (v, min, max, d) => { const n = Number(v); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : d; };
const url = (s) => { s = String(s || "").trim(); return /^https:\/\/[^\s<>"']+$/.test(s) ? s.slice(0, 300) : ""; };
const img = (s) => { s = String(s || "").trim(); return /^\/api\/img\?id=[A-Za-z0-9]{8,24}$/.test(s) || /^https:\/\/[^\s<>"']+$/.test(s) ? s.slice(0, 400) : ""; };
const strip = ({ token, lockKeys, ...a }) => a;

function cleanSchedule(sc = {}) {
  const out = {};
  for (let d = 0; d < 7; d++) {
    const w = sc[d];
    if (!w || !isTime(w.open) || !isTime(w.close) || toMin(w.open) >= toMin(w.close)) { out[d] = null; continue; }
    out[d] = { open: w.open, close: w.close, breaks: (w.breaks || []).filter((b) => isTime(b.from) && isTime(b.to) && toMin(b.from) < toMin(b.to)).slice(0, 3).map(({ from, to }) => ({ from, to })) };
  }
  return out;
}

function sanitizeConfig(inp, cur) {
  const D = DEFAULT_CONFIG, b = inp.business || {}, s = inp.settings || {};
  const out = { blocks: cur.blocks };
  out.business = {
    name: clean(b.name, 60) || D.business.name, address: clean(b.address, 140), phone: clean(b.phone, 30),
    whatsapp: normPhone(b.whatsapp) || String(b.whatsapp || "").replace(/\D/g, "").slice(0, 15) || D.business.whatsapp,
    instagram: url(b.instagram), mapUrl: url(b.mapUrl), hoursText: clean(b.hoursText, 120), depositNote: clean(b.depositNote, 300),
  };
  out.settings = {
    interval: [15, 30, 45, 60].includes(Number(s.interval)) ? Number(s.interval) : 30,
    minLeadMinutes: num(s.minLeadMinutes, 0, 1440, 45), maxDaysAhead: num(s.maxDaysAhead, 1, 180, 30),
    blockByDuration: !!s.blockByDuration, bufferMinutes: num(s.bufferMinutes, 0, 60, 0),
    requireApproval: !!s.requireApproval, maxActivePerPhone: num(s.maxActivePerPhone, 1, 10, 2),
    cancelLimitHours: num(s.cancelLimitHours, 0, 72, 2),
  };
  out.closedDates = (inp.closedDates || []).filter((d) => isDate(d.date)).slice(0, 80).map((d) => ({ date: d.date, label: clean(d.label, 40) }));
  const seen = new Set();
  out.services = (inp.services || []).slice(0, 30).map((x) => {
    let id = /^[a-z0-9-]{1,40}$/.test(x.id || "") ? x.id : slug(x.name) || "srv";
    while (seen.has(id)) id += "-" + rid(2).toLowerCase();
    seen.add(id);
    return { id, name: clean(x.name, 55) || "Servicio", description: clean(x.description, 100), price: num(x.price, 0, 1e6, 0), minutes: Math.round(num(x.minutes, 5, 480, 30) / 5) * 5, image: img(x.image), active: x.active !== false };
  });
  const bseen = new Set(), keep = new Set();
  out.barbers = (inp.barbers || []).slice(0, 20).map((x) => {
    let id = /^[a-z0-9-]{1,40}$/.test(x.id || "") ? x.id : slug(x.name) || "barbero";
    while (bseen.has(id)) id += "-" + rid(2).toLowerCase();
    bseen.add(id); keep.add(id);
    return {
      id, name: clean(x.name, 40) || "Barbero", detail: clean(x.detail, 80), photo: img(x.photo), active: x.active !== false,
      schedule: cleanSchedule(x.schedule),
      daysOff: (x.daysOff || []).filter((o) => isDate(o.from)).slice(0, 60).map((o) => ({ from: o.from, to: isDate(o.to) && o.to >= o.from ? o.to : o.from, label: clean(o.label, 40) })),
    };
  });
  // Un barbero nunca se borra (sus citas dependen de él): si falta, queda inactivo.
  for (const old of cur.barbers) if (!keep.has(old.id)) out.barbers.push({ ...old, active: false });
  return out;
}

export default async (req) => {
  if (req.method !== "POST") return fail("Método no permitido", 405);
  const ses = readSession(req);
  if (!ses) return fail("Tu sesión terminó. Entra de nuevo.", 401);
  const admin = ses.role === "admin";
  const b = await readBody(req);
  const cfg = await getConfig();
  const own = (id) => (admin ? id : ses.barberId);
  const onlyAdmin = () => { if (!admin) throw new BookingError("Solo el administrador puede hacer esto.", 403); };
  const ownsAppt = (a) => { if (!admin && a.barberId !== ses.barberId) throw new BookingError("Esta cita es de otro barbero.", 403); };

  try {
    switch (b.action) {
      case "bootstrap": {
        const authKeys = new Set((await db.config().list({ prefix: "auth:" })).blobs.map((x) => x.key.slice(5)));
        const full = { ...cfg, barbers: cfg.barbers.map((x) => ({ ...x, hasPin: authKeys.has(x.id) })) };
        return json({ role: ses.role, barberId: ses.barberId || null, config: full, now: nowDR(), alerts: { telegram: !!process.env.TELEGRAM_BOT_TOKEN } });
      }
      case "list": {
        const from = isDate(b.from) ? b.from : undefined, to = isDate(b.to) ? b.to : undefined;
        let items = await listAppts({ from, to, barberId: admin ? b.barberId || undefined : ses.barberId, status: b.status || undefined, q: b.q });
        if (b.order === "desc") items.reverse();
        items = items.slice(0, 400);
        const phones = [...new Set(items.map((a) => a.phone))].slice(0, 80);
        const cl = Object.fromEntries(await Promise.all(phones.map(async (p) => [p, await getClient(p)])));
        return json({ items: items.map((a) => ({ ...strip(a), client: cl[a.phone] ? { visits: cl[a.phone].visits, noShows: cl[a.phone].noShows, notes: cl[a.phone].notes } : null })), now: nowDR() });
      }
      case "slots": {
        if (!isDate(b.date)) return fail("Fecha inválida");
        const locks = await loadLocks(b.date + "/");
        const sv = b.serviceIds?.length ? resolveServices(cfg, b.serviceIds).minutes : 30;
        return json({ slots: daySlots(cfg, b.date, own(b.barberId || "any"), sv, locks, { ignoreLead: true }).map((s) => ({ time: s.time, free: s.free, barbers: s.barbers })) });
      }
      case "create": {
        const a = await createAppointment(cfg, { ...b, barberId: own(b.barberId || "any") }, { manual: true });
        if (b.status === "pendiente") { a.status = "pendiente"; await putAppt(a); }
        return json({ appointment: strip(a) }, 201);
      }
      case "setStatus": {
        if (!STATUSES.includes(b.status)) return fail("Estado inválido");
        const a = await mustGetAppt(b.code); ownsAppt(a);
        if (b.status === "cancelada") { await cancelAppointment(a, admin ? "el negocio" : a.barberName); return json({ appointment: strip(a) }); }
        if (a.status === "cancelada") return fail("Esa cita está cancelada. Crea una nueva.", 409);
        const prev = a.status; a.status = b.status;
        (a.history ||= []).push({ at: new Date().toISOString(), what: `Estado: ${prev} → ${b.status}` });
        await putAppt(a); await syncClient(a, prev);
        return json({ appointment: strip(a) });
      }
      case "update": {
        const a = await mustGetAppt(b.code); ownsAppt(a);
        if (typeof b.depositPaid === "boolean") a.depositPaid = b.depositPaid;
        if (typeof b.note === "string") a.note = clean(b.note, 200);
        await putAppt(a);
        return json({ appointment: strip(a) });
      }
      case "reschedule": {
        const a = await mustGetAppt(b.code); ownsAppt(a);
        await rescheduleAppointment(cfg, a, { date: b.date, time: b.time, barberId: own(b.barberId || a.barberId) }, { manual: true, who: "el negocio" });
        return json({ appointment: strip(a) });
      }
      case "addBlock": {
        if (!isDate(b.date)) return fail("Fecha inválida");
        if (b.from && (!isTime(b.from) || !isTime(b.to) || toMin(b.from) >= toMin(b.to))) return fail("Rango de horas inválido");
        const id = admin ? clean(b.barberId, 40) : ses.barberId;
        if (id && !cfg.barbers.some((x) => x.id === id)) return fail("Barbero inválido");
        cfg.blocks.push({ id: rid(6), date: b.date, from: b.from || "", to: b.from ? b.to : "", barberId: id || "", label: clean(b.label, 40) });
        await saveConfig(cfg);
        return json({ blocks: cfg.blocks });
      }
      case "removeBlock": {
        const x = cfg.blocks.find((k) => k.id === b.id);
        if (x && !admin && x.barberId !== ses.barberId) return fail("No puedes quitar ese bloqueo.", 403);
        cfg.blocks = cfg.blocks.filter((k) => k.id !== b.id);
        await saveConfig(cfg);
        return json({ blocks: cfg.blocks });
      }
      case "saveConfig": {
        onlyAdmin();
        const next = sanitizeConfig(b.config || {}, cfg);
        await saveConfig(next);
        const authKeys = new Set((await db.config().list({ prefix: "auth:" })).blobs.map((x) => x.key.slice(5)));
        return json({ config: { ...next, barbers: next.barbers.map((x) => ({ ...x, hasPin: authKeys.has(x.id) })) } });
      }
      case "setPin": {
        onlyAdmin();
        if (!cfg.barbers.some((x) => x.id === b.barberId)) return fail("Barbero inválido");
        if (!b.pin) { await db.config().delete("auth:" + b.barberId); return json({ ok: true, hasPin: false }); }
        if (!/^\d{4,10}$/.test(String(b.pin))) return fail("El PIN debe tener de 4 a 10 números.");
        await db.config().setJSON("auth:" + b.barberId, hashPin(b.pin));
        return json({ ok: true, hasPin: true });
      }
      case "stats": {
        if (!isDate(b.from) || !isDate(b.to)) return fail("Rango inválido");
        const items = await listAppts({ from: b.from, to: b.to, barberId: admin ? b.barberId || undefined : ses.barberId });
        const sum = { total: items.length, activas: 0, completadas: 0, noLlego: 0, canceladas: 0, ingresos: 0, esperado: 0, byService: {}, byBarber: {}, byDay: {} };
        for (const a of items) {
          if (a.status === "cancelada") { sum.canceladas++; continue; }
          if (a.status === "no_llego") { sum.noLlego++; continue; }
          if (a.status === "completada") { sum.completadas++; sum.ingresos += a.total; } else sum.esperado += a.total;
          if (ACTIVE.includes(a.status)) sum.activas++;
          for (const s of a.services) { const e = (sum.byService[s.name] ||= { n: 0, total: 0 }); e.n++; e.total += s.price; }
          const bb = (sum.byBarber[a.barberName] ||= { n: 0, total: 0 }); bb.n++; bb.total += a.total;
          const dd = (sum.byDay[a.date] ||= { n: 0, total: 0 }); dd.n++; dd.total += a.total;
        }
        return json({ stats: sum });
      }
      case "clients": {
        const { blobs } = await db.meta().list({ prefix: "client:" });
        const all = (await Promise.all(blobs.slice(0, 600).map((x) => db.meta().get(x.key, { type: "json" })))).filter(Boolean);
        const q = clean(b.q, 40).toLowerCase(), qd = q.replace(/\D/g, "");
        const rows = all.filter((c) => !q || c.name.toLowerCase().includes(q) || (qd && c.phone.includes(qd)))
          .sort((x, y) => y.visits - x.visits).slice(0, 200).map(({ upcoming, ...c }) => ({ ...c, upcoming: upcoming.length }));
        return json({ clients: rows });
      }
      case "clientNote": {
        const phone = normPhone(b.phone); if (!phone) return fail("Teléfono inválido");
        const c = await getClient(phone); c.notes = clean(b.note, 300); await saveClient(c);
        return json({ ok: true });
      }
      case "waitlist": {
        onlyAdmin();
        const { blobs } = await db.meta().list({ prefix: "wait:" });
        const items = (await Promise.all(blobs.map((x) => db.meta().get(x.key, { type: "json" })))).filter(Boolean)
          .filter((w) => w.date >= nowDR().date).sort((x, y) => x.date.localeCompare(y.date));
        return json({ items });
      }
      case "waitlistRemove": {
        onlyAdmin(); await db.meta().delete("wait:" + String(b.id || "").replace(/[^A-Za-z0-9]/g, ""));
        return json({ ok: true });
      }
      case "upload": {
        onlyAdmin();
        const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(b.dataUrl || "");
        if (!m) return fail("Formato de imagen no válido (usa JPG, PNG o WebP).");
        const buf = Buffer.from(m[2], "base64");
        if (buf.length > 1_500_000) return fail("La imagen pesa más de 1.5 MB.");
        const id = rid(12);
        await db.images().set(id, buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), { metadata: { type: m[1] } });
        return json({ url: "/api/img?id=" + id });
      }
      default: return fail("Acción desconocida");
    }
  } catch (e) {
    if (e instanceof BookingError) return fail(e.message, e.status);
    console.error(e); return fail("Error inesperado en el servidor.", 500);
  }
};
export const config = { path: "/api/admin" };
