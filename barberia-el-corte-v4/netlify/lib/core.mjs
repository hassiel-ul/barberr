// Núcleo compartido por todas las funciones: datos, reglas de agenda y seguridad.
import { getStore } from "@netlify/blobs";
import crypto from "node:crypto";

/* ───────────── Constantes ───────────── */
export const TZ_OFFSET_MIN = -240; // República Dominicana: UTC-4 todo el año (sin horario de verano)
export const GRAIN = 15;           // las reservas se bloquean en unidades de 15 min
export const STATUSES = ["pendiente", "confirmada", "completada", "no_llego", "cancelada"];
export const ACTIVE = ["pendiente", "confirmada"];

/* ───────────── Almacenamiento ───────────── */
const st = (name) => getStore({ name, consistency: "strong" });
export const db = {
  config: () => st("config"),   // main + auth:<barberId>
  appts: () => st("appts"),     // <fecha>/<codigo>
  codes: () => st("codes"),     // <codigo> -> fecha
  slots: () => st("slots"),     // candados: <fecha>/<barbero>/<HHMM>
  meta: () => st("meta"),       // clientes, lista de espera, límites
  images: () => st("images"),
};

/* ───────────── Utilidades ───────────── */
export const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers },
  });
export const fail = (message, status = 400, extra = {}) => json({ error: message, ...extra }, status);
export const readBody = async (req) => { try { return await req.json(); } catch { return {}; } };

export const nowDR = () => {
  const d = new Date(Date.now() + TZ_OFFSET_MIN * 60000);
  return { date: d.toISOString().slice(0, 10), minutes: d.getUTCHours() * 60 + d.getUTCMinutes() };
};
export const toMin = (t) => { const [h, m] = String(t).split(":").map(Number); return h * 60 + m; };
export const toHHMM = (m) => String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0");
export const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + "T00:00:00Z"));
export const isTime = (s) => /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
export const dow = (date) => new Date(date + "T12:00:00Z").getUTCDay();
export const addDays = (date, n) => new Date(Date.parse(date + "T12:00:00Z") + n * 86400000).toISOString().slice(0, 10);
export const absMin = (date, min) => Date.parse(date + "T00:00:00Z") / 60000 + min;
export const clean = (s, max = 80) => String(s ?? "").replace(/[\u0000-\u001f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
export const rid = (n = 8) => {
  const A = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // sin caracteres confusos (0/O, 1/I/L)
  return Array.from(crypto.randomBytes(n), (b) => A[b % A.length]).join("");
};
export const token = () => crypto.randomBytes(18).toString("base64url");

/** Teléfono dominicano (809/829/849) o internacional. Devuelve dígitos con prefijo de país, o "". */
export function normPhone(raw) {
  const d = String(raw || "").replace(/\D/g, "");
  if (d.length === 10 && /^(809|829|849)/.test(d)) return "1" + d;
  if (d.length === 11 && /^1(809|829|849)/.test(d)) return d;
  if (d.length >= 11 && d.length <= 15 && d[0] !== "0" && !d.startsWith("1")) return d;
  return "";
}

/* ───────────── Configuración por defecto ───────────── */
const weekly = (open = "09:00", close = "17:30") => {
  const day = { open, close, breaks: [{ from: "12:30", to: "13:00" }] };
  return { 0: null, 1: day, 2: day, 3: day, 4: day, 5: day, 6: day };
};
const U = (id) => `https://images.unsplash.com/photo-${id}?auto=format&fit=crop&w=700&q=80`;
export const DEFAULT_CONFIG = {
  business: {
    name: "Barbería El Corte", address: "", phone: "", whatsapp: "18090000000",
    instagram: "", mapUrl: "", hoursText: "Lunes a sábado · 9:00 a. m. – 5:30 p. m.",
    depositNote: "",
  },
  settings: {
    interval: 30, minLeadMinutes: 45, maxDaysAhead: 30, blockByDuration: false, bufferMinutes: 0,
    requireApproval: false, maxActivePerPhone: 2, cancelLimitHours: 2,
  },
  closedDates: [],
  blocks: [],
  services: [
    { id: "corte", name: "Corte clásico", description: "Corte tradicional y perfilado.", price: 400, minutes: 40, image: U("1621605815971-fbc98d665033"), active: true },
    { id: "barba", name: "Arreglo de barba", description: "Definición y cuidado de barba.", price: 300, minutes: 30, image: U("1622286342621-4bd786c2447c"), active: true },
    { id: "diseno", name: "Diseño", description: "Líneas y detalles personalizados.", price: 500, minutes: 50, image: U("1599351431202-1e0f0137899a"), active: true },
    { id: "lavado", name: "Lavado", description: "Lavado y cuidado del cabello.", price: 150, minutes: 15, image: U("1521490683712-35a6f6aee6c5"), active: true },
  ],
  barbers: [
    { id: "junior", name: "Junior", detail: "Degradados y diseños", photo: "", active: true, schedule: weekly(), daysOff: [] },
    { id: "miguel", name: "Miguel", detail: "Corte clásico y barba", photo: "", active: true, schedule: weekly(), daysOff: [] },
    { id: "andres", name: "Andrés", detail: "Estilos modernos", photo: "", active: true, schedule: weekly(), daysOff: [] },
  ],
};

export async function getConfig() {
  const c = await db.config().get("main", { type: "json" });
  if (!c) return structuredClone(DEFAULT_CONFIG);
  const d = structuredClone(DEFAULT_CONFIG);
  return { ...d, ...c, business: { ...d.business, ...c.business }, settings: { ...d.settings, ...c.settings } };
}
export const saveConfig = (c) => db.config().setJSON("main", c);

/** Vista pública: sin nada privado. */
export function publicConfig(cfg) {
  return {
    business: cfg.business,
    settings: {
      interval: cfg.settings.interval, maxDaysAhead: cfg.settings.maxDaysAhead,
      requireApproval: cfg.settings.requireApproval, cancelLimitHours: cfg.settings.cancelLimitHours,
      blockByDuration: cfg.settings.blockByDuration,
    },
    services: cfg.services.filter((s) => s.active !== false),
    barbers: cfg.barbers.filter((b) => b.active !== false).map(({ id, name, detail, photo }) => ({ id, name, detail, photo })),
  };
}

/* ───────────── Reglas de agenda ───────────── */
export const occupiedMinutes = (cfg, duration) =>
  cfg.settings.blockByDuration ? Math.max(GRAIN, duration + (cfg.settings.bufferMinutes || 0)) : cfg.settings.interval;
export const unitsFor = (cfg, duration) => Math.ceil(occupiedMinutes(cfg, duration) / GRAIN);
export const lockKey = (date, barberId, min) => `${date}/${barberId}/${toHHMM(min).replace(":", "")}`;

/** Ventana de trabajo del barbero ese día, o null si no trabaja. */
export function workWindow(cfg, barber, date) {
  if (cfg.closedDates.some((d) => d.date === date)) return null;
  if ((barber.daysOff || []).some((o) => date >= o.from && date <= (o.to || o.from))) return null;
  const w = barber.schedule?.[dow(date)];
  return w && w.open && w.close ? w : null;
}

const overlaps = (a1, a2, b1, b2) => a1 < b2 && b1 < a2;

/** Todos los inicios posibles ese día para ese barbero, indicando si están libres. */
export function barberSlots(cfg, barber, date, duration, locks, opts = {}) {
  const w = workWindow(cfg, barber, date);
  if (!w) return [];
  const { interval } = cfg.settings;
  const occ = occupiedMinutes(cfg, duration), units = Math.ceil(occ / GRAIN);
  const now = nowDR(), open = toMin(w.open), close = toMin(w.close);
  const dayBlocks = cfg.blocks.filter((b) => b.date === date && (!b.barberId || b.barberId === barber.id));
  const out = [];
  for (let s = open; s + occ <= close; s += interval) {
    if (w.breaks?.some((b) => overlaps(s, s + occ, toMin(b.from), toMin(b.to)))) continue; // almuerzo: no se muestra
    let free = true;
    if (dayBlocks.some((b) => !b.from || overlaps(s, s + occ, toMin(b.from), toMin(b.to || "23:59")))) free = false;
    if (free && !opts.ignoreLead) {
      if (date < now.date) free = false;
      else if (date === now.date && s < now.minutes + cfg.settings.minLeadMinutes) free = false;
    }
    if (free) for (let u = 0; u < units; u++) {
      const k = lockKey(date, barber.id, s + u * GRAIN);
      if (locks.has(k) && !(opts.ownKeys && opts.ownKeys.has(k))) { free = false; break; }
    }
    out.push({ min: s, free });
  }
  return out;
}

export function maxDate(cfg) { return addDays(nowDR().date, cfg.settings.maxDaysAhead); }

/** Claves de candado existentes cuyo prefijo coincide (fecha o mes). */
export async function loadLocks(prefix) {
  const { blobs } = await db.slots().list({ prefix });
  return new Set(blobs.map((b) => b.key));
}

/** Horarios de un día para uno o todos los barberos: [{time, free, barbers:[ids libres]}] */
export function daySlots(cfg, date, barberChoice, duration, locks, opts = {}) {
  const pool = cfg.barbers.filter((b) => b.active !== false && (barberChoice === "any" || b.id === barberChoice));
  const map = new Map();
  for (const b of pool) for (const s of barberSlots(cfg, b, date, duration, locks, opts)) {
    const e = map.get(s.min) || { min: s.min, time: toHHMM(s.min), free: false, barbers: [] };
    if (s.free) { e.free = true; e.barbers.push(b.id); }
    map.set(s.min, e);
  }
  return [...map.values()].sort((a, b) => a.min - b.min);
}

/** Para "cualquier barbero": el que tenga menos carga ese día. */
export function leastBusy(barberIds, date, locks) {
  const load = Object.fromEntries(barberIds.map((id) => [id, 0]));
  for (const k of locks) { const [d, b] = k.split("/"); if (d === date && b in load) load[b]++; }
  return [...barberIds].sort((a, b) => load[a] - load[b])[0];
}

/** Toma todos los candados o ninguno. onlyIfNew garantiza que dos personas no reserven lo mismo. */
export async function acquire(keys, code, ownKeys = new Set()) {
  const taken = [];
  for (const k of keys) {
    if (ownKeys.has(k)) continue;
    let r;
    try { r = await db.slots().setJSON(k, { code }, { onlyIfNew: true }); } catch { r = { modified: false }; }
    if (!r || r.modified === false) { await release(taken); return false; }
    taken.push(k);
  }
  return true;
}
export const release = (keys) => Promise.all(keys.map((k) => db.slots().delete(k).catch(() => {})));
export const keysFor = (cfg, date, barberId, startMin, duration) =>
  Array.from({ length: unitsFor(cfg, duration) }, (_, u) => lockKey(date, barberId, startMin + u * GRAIN));

/* ───────────── Citas y clientes ───────────── */
export async function getAppt(code) {
  const date = await db.codes().get(code, { type: "text" });
  if (!date) return null;
  return db.appts().get(`${date}/${code}`, { type: "json" });
}
export const putAppt = async (a) => { await db.appts().setJSON(`${a.date}/${a.code}`, a); await db.codes().set(a.code, a.date); };
export const delApptKey = (a) => db.appts().delete(`${a.date}/${a.code}`);

export async function listAppts({ from, to, barberId, status, q } = {}) {
  const same = from && from === to;
  const { blobs } = await db.appts().list(same ? { prefix: from + "/" } : {});
  const keys = blobs.map((b) => b.key).filter((k) => (!from || k.slice(0, 10) >= from) && (!to || k.slice(0, 10) <= to));
  keys.sort();
  const items = [];
  for (let i = 0; i < keys.length; i += 25) {
    const part = await Promise.all(keys.slice(i, i + 25).map((k) => db.appts().get(k, { type: "json" })));
    items.push(...part.filter(Boolean));
  }
  const needle = clean(q || "", 40).toLowerCase();
  return items
    .filter((a) => (!barberId || a.barberId === barberId) && (!status || a.status === status) &&
      (!needle || a.name.toLowerCase().includes(needle) || a.phone.includes(needle.replace(/\D/g, "") || "§") || a.code.toLowerCase() === needle))
    .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
}

export const getClient = async (phone) => (await db.meta().get("client:" + phone, { type: "json" })) ||
  { phone, name: "", notes: "", visits: 0, noShows: 0, upcoming: [] };
export const saveClient = (c) => db.meta().setJSON("client:" + c.phone, c);
export async function activeCount(phone) {
  const c = await getClient(phone), today = nowDR().date;
  return c.upcoming.filter((u) => u.date >= today).length;
}
/** Mantiene al día el historial del cliente cuando cambia una cita. */
export async function syncClient(appt, prevStatus = null) {
  const c = await getClient(appt.phone);
  c.name = appt.name || c.name;
  const today = nowDR().date;
  c.upcoming = c.upcoming.filter((u) => u.code !== appt.code && u.date >= today);
  if (ACTIVE.includes(appt.status)) c.upcoming.push({ code: appt.code, date: appt.date });
  if (prevStatus !== appt.status) {
    if (prevStatus === "completada") c.visits = Math.max(0, c.visits - 1);
    if (prevStatus === "no_llego") c.noShows = Math.max(0, c.noShows - 1);
    if (appt.status === "completada") { c.visits++; c.lastVisit = appt.date; }
    if (appt.status === "no_llego") c.noShows++;
  }
  await saveClient(c);
  return c;
}

/* ───────────── Seguridad ───────────── */
export const clientIp = (req, ctx) => ctx?.ip || req.headers.get("x-nf-client-connection-ip") || req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";

/** Contador simple por ventana de tiempo. Devuelve true si aún está dentro del límite. */
export async function hit(key, limit, windowSec) {
  const bucket = Math.floor(Date.now() / (windowSec * 1000));
  const k = `rl:${key}:${bucket}`;
  const cur = (await db.meta().get(k, { type: "json" })) || { n: 0 };
  cur.n++;
  await db.meta().setJSON(k, cur);
  return cur.n <= limit;
}

const secret = () => process.env.SESSION_SECRET || process.env.ADMIN_PASSWORD || "";
const sign = (p) => crypto.createHmac("sha256", secret()).update(p).digest("base64url");
export function makeSession(payload, hours = 12) {
  const body = Buffer.from(JSON.stringify({ ...payload, exp: Date.now() + hours * 3600000 })).toString("base64url");
  return body + "." + sign(body);
}
export function readSession(req) {
  const h = req.headers.get("authorization") || "";
  const t = h.startsWith("Bearer ") ? h.slice(7) : "";
  const [body, sig] = t.split(".");
  if (!body || !sig || !secret()) return null;
  const good = Buffer.from(sign(body)), got = Buffer.from(sig);
  if (good.length !== got.length || !crypto.timingSafeEqual(good, got)) return null;
  try { const p = JSON.parse(Buffer.from(body, "base64url").toString()); return p.exp > Date.now() ? p : null; } catch { return null; }
}
export const safeEq = (a, b) => {
  const x = crypto.createHash("sha256").update(String(a)).digest(), y = crypto.createHash("sha256").update(String(b)).digest();
  return crypto.timingSafeEqual(x, y);
};
export const hashPin = (pin, salt = crypto.randomBytes(12).toString("hex")) =>
  ({ salt, hash: crypto.scryptSync(String(pin), salt, 32).toString("hex") });
export const checkPin = (pin, rec) => !!rec && crypto.timingSafeEqual(Buffer.from(hashPin(pin, rec.salt).hash), Buffer.from(rec.hash));

/* ───────────── Avisos al dueño (opcional, Telegram) ───────────── */
export async function notify(text) {
  const t = process.env.TELEGRAM_BOT_TOKEN, c = process.env.TELEGRAM_CHAT_ID;
  if (!t || !c) return;
  try {
    await fetch(`https://api.telegram.org/bot${t}/sendMessage`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ chat_id: c, text }),
    });
  } catch { /* un aviso fallido nunca debe romper una reserva */ }
}

export const fmtDateEs = (date) =>
  new Intl.DateTimeFormat("es-DO", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(date + "T12:00:00Z"));
export const fmt12 = (hhmm) => { const [h, m] = hhmm.split(":").map(Number); return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "a. m." : "p. m."}`; };

/** Vista de una cita para el cliente (sin datos internos). */
export const publicAppt = (a, cfg) => ({
  code: a.code, date: a.date, time: a.time, status: a.status, barberId: a.barberId, barberName: a.barberName,
  services: a.services, total: a.total, minutes: a.minutes, name: a.name, note: a.note,
  canChange: ACTIVE.includes(a.status) && absMin(a.date, toMin(a.time)) - absMin(nowDR().date, nowDR().minutes) >= cfg.settings.cancelLimitHours * 60,
  cancelLimitHours: cfg.settings.cancelLimitHours,
});
