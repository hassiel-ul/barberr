// Simulación en memoria de @netlify/blobs, solo para pruebas locales.
const stores = new Map();
export function getStore(opts) {
  const name = typeof opts === "string" ? opts : opts.name;
  if (!stores.has(name)) stores.set(name, new Map());
  const m = stores.get(name);
  const conv = (e, type) => (e == null ? null : type === "json" ? JSON.parse(e.v) : type === "arrayBuffer" ? Buffer.from(e.v, "base64").buffer : e.v);
  return {
    async get(k, o = {}) { return conv(m.get(k), o.type); },
    async getWithMetadata(k, o = {}) { const e = m.get(k); return e ? { data: conv(e, o.type), metadata: e.meta } : null; },
    async set(k, v, o = {}) {
      if (o.onlyIfNew && m.has(k)) return { modified: false };
      await new Promise((r) => setTimeout(r, Math.random() * 3)); // fuerza intercalado real
      if (o.onlyIfNew && m.has(k)) return { modified: false };
      m.set(k, { v: v instanceof ArrayBuffer ? Buffer.from(v).toString("base64") : String(v), meta: o.metadata });
      return { modified: true, etag: "x" };
    },
    async setJSON(k, v, o) { return this.set(k, JSON.stringify(v), o); },
    async delete(k) { m.delete(k); },
    async list(o = {}) { return { blobs: [...m.keys()].filter((k) => !o.prefix || k.startsWith(o.prefix)).sort().map((key) => ({ key })), directories: [] }; },
  };
}
