import { json } from "../../_lib/util.js";
import { passwordMatches, sessionCookie, clearCookie, hasSession } from "../../_lib/auth.js";

const WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILS = 5;

// GET /api/admin/login -> { loggedIn }
export async function onRequestGet({ request, env }) {
  return json({ loggedIn: await hasSession(request, env) });
}

// POST /api/admin/login { password }  (5 wrong attempts per IP locks login for 15 minutes)
export async function onRequestPost({ request, env }) {
  const ip = request.headers.get("cf-connecting-ip") || "local";
  const now = Date.now();
  if (env.DB) {
    const { n } = await env.DB.prepare("SELECT COUNT(*) AS n FROM login_attempts WHERE ip = ? AND ts > ?").bind(ip, now - WINDOW_MS).first();
    if (n >= MAX_FAILS) return json({ error: "Too many attempts. Try again in 15 minutes." }, 429);
  }
  let body = {};
  try { body = await request.json(); } catch { /* empty */ }
  if (!(await passwordMatches(env, body.password))) {
    if (env.DB) {
      await env.DB.batch([
        env.DB.prepare("INSERT INTO login_attempts (ip, ts) VALUES (?, ?)").bind(ip, now),
        env.DB.prepare("DELETE FROM login_attempts WHERE ts < ?").bind(now - 864e5),
      ]);
    }
    return json({ error: "Wrong password." }, 401);
  }
  if (env.DB) await env.DB.prepare("DELETE FROM login_attempts WHERE ip = ?").bind(ip).run();
  return json({ loggedIn: true }, 200, { "set-cookie": await sessionCookie(env, request.url) });
}

// DELETE /api/admin/login -> log out
export async function onRequestDelete() {
  return json({ loggedIn: false }, 200, { "set-cookie": clearCookie() });
}
