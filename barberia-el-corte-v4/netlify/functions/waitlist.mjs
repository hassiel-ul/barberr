import { clean, clientIp, db, fail, hit, isDate, json, normPhone, readBody, rid, nowDR } from "../lib/core.mjs";

export default async (req, ctx) => {
  if (req.method !== "POST") return fail("Método no permitido", 405);
  const b = await readBody(req);
  if (b.website) return fail("No se pudo completar.");
  if (!(await hit("wait:" + clientIp(req, ctx), 5, 3600))) return fail("Demasiados intentos.", 429);
  const phone = normPhone(b.phone), name = clean(b.name, 70);
  if (name.length < 2 || !phone || !isDate(b.date) || b.date < nowDR().date) return fail("Revisa tus datos.");
  const id = rid(8);
  await db.meta().setJSON("wait:" + id, {
    id, name, phone, date: b.date, barberId: clean(b.barberId, 30) || "any",
    services: clean(b.services, 120), created: new Date().toISOString(),
  });
  return json({ ok: true }, 201);
};
export const config = { path: "/api/waitlist" };
