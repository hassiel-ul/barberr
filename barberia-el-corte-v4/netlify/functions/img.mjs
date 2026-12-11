import { db, fail } from "../lib/core.mjs";

export default async (req) => {
  const id = new URL(req.url).searchParams.get("id") || "";
  if (!/^[A-Za-z0-9]{8,24}$/.test(id)) return fail("No encontrada", 404);
  const r = await db.images().getWithMetadata(id, { type: "arrayBuffer" });
  if (!r) return fail("No encontrada", 404);
  return new Response(r.data, { headers: { "content-type": r.metadata?.type || "image/jpeg", "cache-control": "public, max-age=31536000, immutable", "x-content-type-options": "nosniff" } });
};
export const config = { path: "/api/img" };
