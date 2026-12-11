import { clientIp, fail, getConfig, hit, json, publicAppt, readBody, safeEq } from "../lib/core.mjs";
import { BookingError, cancelAppointment, mustGetAppt, rescheduleAppointment } from "../lib/booking.mjs";

export default async (req, ctx) => {
  const url = new URL(req.url);
  const body = req.method === "POST" ? await readBody(req) : {};
  const code = body.c || url.searchParams.get("c"), tok = body.t || url.searchParams.get("t");
  if (!(await hit("appt:" + clientIp(req, ctx), 60, 600))) return fail("Demasiadas consultas.", 429);
  try {
    const a = await mustGetAppt(code);
    if (!tok || !safeEq(a.token, tok)) return fail("Enlace inválido.", 403);
    const cfg = await getConfig();
    if (req.method === "POST") {
      if (!publicAppt(a, cfg).canChange)
        return fail(`Solo se puede cambiar o cancelar hasta ${cfg.settings.cancelLimitHours} horas antes. Escríbenos por WhatsApp.`, 409);
      if (body.action === "cancel") await cancelAppointment(a, "el cliente");
      else if (body.action === "reschedule") await rescheduleAppointment(cfg, a, { date: body.date, time: body.time }, { who: "el cliente" });
      else return fail("Acción inválida");
    }
    return json({ appointment: publicAppt(a, cfg), business: cfg.business });
  } catch (e) {
    if (e instanceof BookingError) return fail(e.message, e.status);
    console.error(e); return fail("Error inesperado", 500);
  }
};
export const config = { path: "/api/appointment" };
