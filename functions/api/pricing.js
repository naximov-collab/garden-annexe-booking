import { json } from "../_lib/util.js";
import { getRules } from "../_lib/rules.js";

// GET /api/pricing -> the current pricing rules (public: the site needs them to show prices and quotes).
export async function onRequestGet({ env }) {
  const rules = await getRules(env);
  return json(rules, 200, { "cache-control": "public, max-age=60" });
}
