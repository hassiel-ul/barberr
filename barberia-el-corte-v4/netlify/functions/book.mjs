import { activeCount, clientIp, clean, fail, fmt12, fmtDateEs, getConfig, hit, json, notify, readBody } from "../lib/core.mjs";
import { BookingError, createAppointment } from "../lib/booking.mjs";
import { normPhone } from "../lib/core.mjs";

export default async (req, ctx) => {
  if (req.method !== "POST") return fail("Método no permitido", 405);
  const b = await readBody(req);
  // Anti-spam: campo trampa, tiempo mínimo de llenado y límite por IP
  if (b.website) return fail("No se pudo completar la reserva.");
  if (!(Number(b.elapsed) >= 2500)) return fail("Intenta de nuevo.");
  if (!(await hit("book:" + clientIp(req, ctx), 10, 3600))) return fail("Demasiados intentos. Intenta más tarde.", 429);
  const cfg = await getConfig();
  try {
    const phone = normPhone(b.phone);
    if (phone && (await activeCount(phone)) >= cfg.settings.maxActivePerPhone)
      return fail(`Ya tienes ${cfg.settings.maxActivePerPhone} citas activas. Cancela o espera a que pase una para reservar otra.`, 409);
    const a = await createAppointment(cfg, b);
    await notify(`📅 Nueva reserva${a.status === "pendiente" ? " (por aprobar)" : ""}\n${a.name} · ${a.phone}\n${a.services.map((s) => s.name).join(" + ")} (RD$${a.total})\n${fmtDateEs(a.date)} ${fmt12(a.time)} con ${a.barberName}${a.note ? "\nNota: " + clean(a.note, 120) : ""}`);
    const { lockKeys, history, ...pub } = a;
    return json({ appointment: pub }, 201);
  } catch (e) {
    if (e instanceof BookingError) return fail(e.message, e.status);
    console.error(e);
    return fail("No pudimos guardar tu reserva. Intenta de nuevo.", 500);
  }
};
export const config = { path: "/api/book" };
