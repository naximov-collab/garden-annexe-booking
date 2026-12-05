import { json } from "../../_lib/util.js";
import { adminConfigured, hasSession, sameOrigin } from "../../_lib/auth.js";

// Guards every /api/admin/* endpoint except login. Runs only on these routes, so it costs nothing on normal page views.
export async function onRequest({ request, env, next }) {
  const path = new URL(request.url).pathname;
  if (!adminConfigured(env)) return json({ error: "Owner login isn't set up yet (ADMIN_PASSWORD / SESSION_SECRET)." }, 503);
  if (request.method !== "GET" && !sameOrigin(request)) return json({ error: "Bad origin" }, 403);
  if (path === "/api/admin/login") return next();
  if (!(await hasSession(request, env))) return json({ error: "Please log in." }, 401);
  if (!env.DB) return json({ error: "Database not connected (DB binding)." }, 503);
  const res = await next();
  res.headers.set("cache-control", "no-store");
  return res;
}
