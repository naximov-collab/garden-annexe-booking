import { cfg } from "./util.js";
import { defaultRules } from "../../public/js/pricing.js";

export * from "../../public/js/pricing.js";

/** Pricing rules saved from the dashboard, or the defaults until the owner saves some. */
export async function getRules(env) {
  if (env.DB) {
    try {
      const row = await env.DB.prepare("SELECT value, updated_at FROM settings WHERE key = 'pricing'").first();
      if (row) return { ...JSON.parse(row.value), updatedAt: row.updated_at };
    } catch (e) {
      console.error("getRules:", e.message); // e.g. migration not applied yet
    }
  }
  return defaultRules(cfg);
}

export async function saveRules(env, rules) {
  await env.DB.prepare(
    "INSERT INTO settings (key, value, updated_at) VALUES ('pricing', ?, datetime('now')) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at"
  ).bind(JSON.stringify(rules)).run();
}
