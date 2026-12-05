import { json } from "../../_lib/util.js";
import { getRules, saveRules, cleanRules } from "../../_lib/rules.js";

// GET /api/admin/pricing -> current rules.  PUT -> validate and save.
export async function onRequestGet({ env }) {
  return json(await getRules(env));
}

export async function onRequestPut({ request, env }) {
  let body;
  try { body = await request.json(); } catch { return json({ error: "Invalid JSON" }, 400); }
  const { value, error } = cleanRules(body);
  if (error) return json({ error }, 400);
  await saveRules(env, value);
  return json(await getRules(env));
}
