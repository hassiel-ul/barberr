import { addDays, fail, getConfig, safeEq, toHHMM, toMin } from "../lib/core.mjs";
import { mustGetAppt } from "../lib/booking.mjs";

const esc = (s) => String(s).replace(/([,;\\])/g, "\\$1").replace(/\n/g, "\\n");
const stamp = (date, min) => date.replaceAll("-", "") + "T" + toHHMM(min).replace(":", "") + "00";

export default async (req) => {
  const q = new URL(req.url).searchParams;
  try {
    const a = await mustGetAppt(q.get("c"));
    if (!safeEq(a.token, q.get("t") || "")) return fail("Enlace inválido.", 403);
    const cfg = await getConfig(), start = toMin(a.time), end = start + Math.max(a.minutes, cfg.settings.interval);
    const endDate = end >= 1440 ? addDays(a.date, 1) : a.date;
    const ics = [
      "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Barberia El Corte//Reservas//ES", "CALSCALE:GREGORIAN",
      "BEGIN:VTIMEZONE", "TZID:America/Santo_Domingo", "BEGIN:STANDARD", "DTSTART:19700101T000000",
      "TZOFFSETFROM:-0400", "TZOFFSETTO:-0400", "TZNAME:AST", "END:STANDARD", "END:VTIMEZONE",
      "BEGIN:VEVENT", `UID:${a.code}@barberia-el-corte`, `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, "").slice(0, 15)}Z`,
      `DTSTART;TZID=America/Santo_Domingo:${stamp(a.date, start)}`,
      `DTEND;TZID=America/Santo_Domingo:${stamp(endDate, end % 1440)}`,
      `SUMMARY:${esc(cfg.business.name + " · " + a.services.map((s) => s.name).join(" + "))}`,
      `DESCRIPTION:${esc("Barbero: " + a.barberName + "\nCódigo: " + a.code)}`,
      `LOCATION:${esc(cfg.business.address || cfg.business.name)}`,
      "BEGIN:VALARM", "TRIGGER:-PT2H", "ACTION:DISPLAY", "DESCRIPTION:Tu cita en la barbería", "END:VALARM",
      "END:VEVENT", "END:VCALENDAR",
    ].join("\r\n");
    return new Response(ics, { headers: { "content-type": "text/calendar; charset=utf-8", "content-disposition": `attachment; filename="cita-${a.code}.ics"` } });
  } catch { return fail("No encontramos esa cita.", 404); }
};
export const config = { path: "/api/ics" };
