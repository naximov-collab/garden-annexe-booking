import { cfg, json, isAdmin } from "../../_lib/util.js";
import { stripe, depositEnabled, pence } from "../../_lib/stripe.js";

/* /api/deposit/:action (INERT until STRIPE_SECRET_KEY is set and config.deposit.enabled = true)

   setup    POST (owner)  { bookingRef, name, email }        -> { url } Stripe Checkout link to send the guest; it saves their card
   hold     POST (owner)  { customerId, bookingRef, amount? } -> manual-capture PaymentIntent (a hold, not a charge)
   release  POST (owner)  { paymentIntentId }                 -> cancels the hold; guest pays nothing
   capture  POST (owner)  { paymentIntentId, amount }         -> takes up to the held amount for damage

   Every action is owner-only and needs the header  Authorization: Bearer <ADMIN_TOKEN>
   (so strangers can't create Stripe customers). You send the guest the setup link yourself. */

export async function onRequestPost({ request, env, params }) {
  if (!depositEnabled(env)) return json({ error: "Deposits are not enabled yet." }, 501);
  if (!isAdmin(request, env)) return json({ error: "Unauthorised" }, 401);

  let body;
  try { body = await request.json(); } catch { return json({ error: "Invalid JSON" }, 400); }
  const origin = new URL(request.url).origin;

  try {
    switch (params.action) {
      case "setup": {
        const email = String(body.email || "").slice(0, 200), name = String(body.name || "").slice(0, 100);
        const ref = String(body.bookingRef || "").replace(/[^A-Z0-9-]/gi, "").slice(0, 20);
        if (!ref || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ error: "bookingRef and email required" }, 400);
        const customer = await stripe(env, "customers", { email, name, metadata: { bookingRef: ref } }, { idempotencyKey: `cust-${ref}` });
        const session = await stripe(env, "checkout/sessions", {
          mode: "setup",
          currency: cfg.currency.toLowerCase(),
          customer: customer.id,
          payment_method_types: ["card"],
          success_url: `${origin}/deposit/?status=saved&ref=${ref}`,
          cancel_url: `${origin}/deposit/?status=cancelled&ref=${ref}`,
          metadata: { bookingRef: ref, purpose: "security_deposit" },
          setup_intent_data: { metadata: { bookingRef: ref }, description: `Security deposit card for ${ref}` },
        });
        return json({ url: session.url });
      }

      case "hold": {
        const amount = pence(body.amount ?? cfg.deposit.amount);
        const pms = await stripe(env, "payment_methods", { customer: body.customerId, type: "card" }, { method: "GET" });
        const pm = pms.data?.[0];
        if (!pm) return json({ error: "No saved card for this customer" }, 404);
        const pi = await stripe(env, "payment_intents", {
          amount, currency: cfg.currency.toLowerCase(), customer: body.customerId, payment_method: pm.id,
          capture_method: "manual", off_session: true, confirm: true,
          description: `Security deposit hold ${body.bookingRef || ""}`.trim(),
          metadata: { bookingRef: body.bookingRef || "", purpose: "security_deposit" },
        }, { idempotencyKey: `hold-${body.bookingRef || body.customerId}` });
        return json({ paymentIntentId: pi.id, status: pi.status, amount: pi.amount });
      }

      case "release": {
        const pi = await stripe(env, `payment_intents/${encodeURIComponent(body.paymentIntentId)}/cancel`, {});
        return json({ status: pi.status });
      }

      case "capture": {
        const pi = await stripe(env, `payment_intents/${encodeURIComponent(body.paymentIntentId)}/capture`, { amount_to_capture: pence(body.amount) });
        return json({ status: pi.status, captured: pi.amount_received });
      }

      default:
        return json({ error: "Unknown action" }, 404);
    }
  } catch (err) {
    console.error("deposit:", params.action, err.message);
    return json({ error: err.message }, err.status && err.status < 500 ? 400 : 502);
  }
}
