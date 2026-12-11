import { getConfig, json, nowDR, publicConfig } from "../lib/core.mjs";
export default async () => json({ ...publicConfig(await getConfig()), now: nowDR() });
export const config = { path: "/api/config" };
