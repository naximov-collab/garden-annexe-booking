import { json } from "../_lib/util.js";
import { verifyWebhook } from "../_lib/stripe.js";

/* POST /api/stripe-webhook (INERT until STRIPE_WEBHOOK_SECRET is set)
   Point a Stripe webhook here for: checkout.session.completed, payment_intent.canceled,
   payment_intent.amount_capturable_updated. For now it verifies and logs; view the logs with
   `wrangler pages deployment tail`. Add email notifications or D1 storage here later. */

export async function onRequestPost({ request, env }) {
  if (!env.STRIPE_WEBHOOK_SECRET) return json({ error: "Webhook not configured" }, 501);
  const raw = await request.text();
  if (!(await verifyWebhook(raw, request.headers.get("stripe-signature"), env.STRIPE_WEBHOOK_SECRET))) {
    return json({ error: "Bad signature" }, 400);
  }
  const event = JSON.parse(raw);
  const obj = event.data?.object || {};
  console.log("stripe event", event.type, obj.id, obj.metadata?.bookingRef || "");
  return json({ received: true });
}
