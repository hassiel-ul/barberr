// Utilidades compartidas por la web pública, la página de la cita y el panel.
window.EC = (() => {
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const money = (n) => "RD$" + Number(n || 0).toLocaleString("es-DO");
  const dateObj = (s) => new Date(s + "T12:00:00Z");
  const fmtDate = (s, o = { weekday: "long", day: "numeric", month: "long" }) =>
    new Intl.DateTimeFormat("es-DO", { ...o, timeZone: "UTC" }).format(dateObj(s));
  const fmtShort = (s) => fmtDate(s, { weekday: "short", day: "numeric", month: "short" });
  const fmt12 = (t) => { const [h, m] = t.split(":").map(Number); return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "a. m." : "p. m."}`; };
  const addDays = (s, n) => new Date(dateObj(s).getTime() + n * 864e5).toISOString().slice(0, 10);
  const dow = (s) => dateObj(s).getUTCDay();
  const safeImg = (u) => (/^(https:\/\/|\/api\/img\?id=)/.test(u || "") ? u : "");
  const wa = (phone, text) => `https://wa.me/${String(phone).replace(/\D/g, "")}?text=${encodeURIComponent(text)}`;
  const store = {
    get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* modo privado o lleno: no es crítico */ } },
  };
  async function api(path, body, token) {
    const opt = { method: body ? "POST" : "GET", headers: {} };
    if (body) { opt.headers["content-type"] = "application/json"; opt.body = JSON.stringify(body); }
    if (token) opt.headers.authorization = "Bearer " + token;
    let res;
    try { res = await fetch(path, opt); } catch { throw Object.assign(new Error("Sin conexión. Revisa tu internet e intenta de nuevo."), { status: 0 }); }
    const ct = res.headers.get("content-type") || "";
    const data = ct.includes("json") ? await res.json() : {};
    if (!res.ok) throw Object.assign(new Error(data.error || "Algo salió mal."), { status: res.status });
    return data;
  }
  return { esc, money, fmtDate, fmtShort, fmt12, addDays, dow, safeImg, wa, store, api };
})();
