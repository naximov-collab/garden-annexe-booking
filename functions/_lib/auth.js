/* Owner login: one password (ADMIN_PASSWORD secret) and a signed, HttpOnly session cookie
   (SESSION_SECRET secret). No user accounts, nothing stored client-side but the cookie. */

const COOKIE = "ga_session";
const SESSION_DAYS = 14;
const enc = new TextEncoder();

const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

async function hmac(secret, msg) {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64url(await crypto.subtle.sign("HMAC", key, enc.encode(msg)));
}

export function safeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

export const adminConfigured = (env) => Boolean(env.ADMIN_PASSWORD && env.SESSION_SECRET && env.SESSION_SECRET.length >= 32);

/** Compare passwords via their SHA-256 digests so timing doesn't leak length or content. */
export async function passwordMatches(env, given) {
  const h = async (s) => b64url(await crypto.subtle.digest("SHA-256", enc.encode(String(s ?? ""))));
  return safeEqual(await h(given), await h(env.ADMIN_PASSWORD));
}

export async function sessionCookie(env, requestUrl) {
  const exp = Date.now() + SESSION_DAYS * 864e5;
  const token = `${exp}.${await hmac(env.SESSION_SECRET, "owner." + exp)}`;
  const secure = new URL(requestUrl).protocol === "https:" ? "; Secure" : "";
  return `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${SESSION_DAYS * 86400}${secure}`;
}

export const clearCookie = () => `${COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0`;

export async function hasSession(request, env) {
  if (!adminConfigured(env)) return false;
  const m = (request.headers.get("cookie") || "").match(new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`));
  if (!m) return false;
  const [exp, sig] = m[1].split(".");
  if (!exp || !sig || Number(exp) < Date.now()) return false;
  return safeEqual(sig, await hmac(env.SESSION_SECRET, "owner." + exp));
}

/** Blocks cross-site form posts: state-changing requests must come from this site. */
export function sameOrigin(request) {
  const origin = request.headers.get("origin");
  return !origin || origin === new URL(request.url).origin;
}
