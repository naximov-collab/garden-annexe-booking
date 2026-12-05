import { cfg, json, isIsoDate, todayUtc, isAdmin } from "../_lib/util.js";
import { getRules, quote as priceQuote } from "../_lib/rules.js";
import { stripe, paymentsEnabled, pence } from "../_lib/stripe.js";

/* POST /api/checkout (INERT until STRIPE_SECRET_KEY is set and config.payments.enabled = true)
   Owner-only: once you have accepted a booking request, call this to get a Stripe payment link
   for the stay, priced server-side from config.json, and send it to the guest.
   Body: { bookingRef, email, checkIn, checkOut }   Header: Authorization: Bearer <ADMIN_TOKEN> */

export async function onRequestPost({ request, env }) {
  if (!paymentsEnabled(env)) return json({ error: "Online payments are not enabled yet." }, 501);
  if (!isAdmin(request, env)) return json({ error: "Unauthorised" }, 401);

  let b;
  try { b = await request.json(); } catch { return json({ error: "Invalid JSON" }, 400); }
  if (!isIsoDate(b.checkIn) || !isIsoDate(b.checkOut) || b.checkIn < todayUtc() || b.checkOut <= b.checkIn) return json({ error: "Invalid dates" }, 400);

  const q = priceQuote(await getRules(env), b.checkIn, b.checkOut, todayUtc());
  const origin = new URL(request.url).origin;
  try {
    const session = await stripe(env, "checkout/sessions", {
      mode: "payment",
      customer_email: b.email,
      line_items: [{
        quantity: 1,
        price_data: {
          currency: cfg.currency.toLowerCase(),
          unit_amount: pence(q.total),
          product_data: { name: `${cfg.name}: ${b.checkIn} to ${b.checkOut} (${q.nights} nights)` },
        },
      }],
      success_url: `${origin}/deposit/?status=paid&ref=${encodeURIComponent(b.bookingRef || "")}`,
      cancel_url: `${origin}/`,
      metadata: { bookingRef: b.bookingRef || "", checkIn: b.checkIn, checkOut: b.checkOut, purpose: "stay" },
    });
    return json({ url: session.url, quote: q });
  } catch (err) {
    console.error("checkout:", err.message);
    return json({ error: err.message }, 502);
  }
}
