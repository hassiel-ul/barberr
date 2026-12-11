import { checkPin, clientIp, db, fail, getConfig, hit, json, makeSession, readBody, safeEq } from "../lib/core.mjs";

export default async (req, ctx) => {
  if (req.method !== "POST") return fail("Método no permitido", 405);
  if (!process.env.ADMIN_PASSWORD) return fail("El administrador aún no configuró ADMIN_PASSWORD en Netlify.", 503);
  if (!(await hit("login:" + clientIp(req, ctx), 10, 900))) return fail("Demasiados intentos. Espera 15 minutos.", 429);
  const { user, password } = await readBody(req);
  const bad = () => fail("Usuario o contraseña incorrectos.", 401);
  if (!user || !password) return bad();
  if (user === "admin") {
    if (!safeEq(password, process.env.ADMIN_PASSWORD)) return bad();
    return json({ token: makeSession({ role: "admin" }), role: "admin", name: "Administrador" });
  }
  const cfg = await getConfig();
  const barber = cfg.barbers.find((b) => b.id === user && b.active !== false);
  const rec = barber && (await db.config().get("auth:" + barber.id, { type: "json" }));
  if (!rec || !checkPin(password, rec)) return bad();
  return json({ token: makeSession({ role: "barber", barberId: barber.id }, 10), role: "barber", barberId: barber.id, name: barber.name });
};
export const config = { path: "/api/admin-login" };
