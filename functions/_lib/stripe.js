/* Minimal Stripe client over fetch (no SDK, keeps the Worker tiny).
   Nothing here runs until STRIPE_SECRET_KEY is set AND config.json enables payments/deposit.

   Security-deposit model (Stripe card holds expire after about 7 days, so we can't hold at booking):
     1. At booking:      /api/deposit/setup   -> Stripe Checkout in "setup" mode saves the guest's card.
     2. ~1 day before:   /api/deposit/hold    -> owner places a manual-capture hold (not a charge).
     3. After checkout:  /api/deposit/release -> cancel the hold (guest is never charged), or
                         /api/deposit/capture -> take some or all of it if there is damage. */

import { cfg } from "./util.js";

const API = "https://api.stripe.com/v1/";

export const paymentsEnabled = (env) => Boolean(env.STRIPE_SECRET_KEY && cfg.payments?.enabled);
export const depositEnabled = (env) => Boolean(env.STRIPE_SECRET_KEY && cfg.deposit?.enabled);

/** Flatten { a: { b: 1 }, c: [x] } into Stripe's form encoding: a[b]=1&c[0]=x */
function form(obj, prefix = "", out = new URLSearchParams()) {
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null) continue;
    const key = prefix ? `${prefix}[${k}]` : k;
    if (typeof v === "object") form(v, key, out);
    else out.append(key, String(v));
  }
  return out;
}

export async function stripe(env, path, params, { method = "POST", idempotencyKey } = {}) {
  const headers = { authorization: `Bearer ${env.STRIPE_SECRET_KEY}`, "stripe-version": "2024-06-20" };
  if (method === "POST") headers["content-type"] = "application/x-www-form-urlencoded";
  if (idempotencyKey) headers["idempotency-key"] = idempotencyKey;
  const url = API + path + (method === "GET" && params ? "?" + form(params) : "");
  const res = await fetch(url, { method, headers, body: method === "POST" && params ? form(params) : undefined });
  const data = await res.json();
  if (!res.ok) throw Object.assign(new Error(data?.error?.message || `Stripe ${res.status}`), { status: res.status, stripe: data?.error });
  return data;
}

/** Verify a Stripe webhook signature (v1, HMAC-SHA256) with Web Crypto. */
export async function verifyWebhook(rawBody, header, secret, toleranceSec = 300) {
  if (!header || !secret) return false;
  const parts = Object.fromEntries(header.split(",").map((p) => p.split("=")));
  const t = Number(parts.t);
  if (!t || Math.abs(Date.now() / 1000 - t) > toleranceSec) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${t}.${rawBody}`));
  const hex = [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
  const candidates = header.split(",").filter((p) => p.startsWith("v1=")).map((p) => p.slice(3));
  return candidates.some((c) => c.length === hex.length && [...c].reduce((d, ch, i) => d | (ch.charCodeAt(0) ^ hex.charCodeAt(i)), 0) === 0);
}

export const pence = (pounds) => Math.round(Number(pounds) * 100);
