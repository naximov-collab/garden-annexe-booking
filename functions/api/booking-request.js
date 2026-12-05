import { cfg, json, isIsoDate, todayUtc, addDays } from "../_lib/util.js";
import { getRules, quote as priceQuote, minNightsFor } from "../_lib/rules.js";
import { liveAvailability, isRangeFree } from "../_lib/availability.js";
import { dbRanges, newRef } from "../_lib/bookings.js";

/* POST /api/booking-request
   OFF by default: returns 503 { status: "disabled" } until BOOKINGS_LIVE = "true".
   When live it re-checks the dates against every calendar, saves the request to the owner
   dashboard (D1), and also emails it to you if an email sender is configured. */

const clean = (v, max) => String(v ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max);

export async function onRequestPost({ request, env, waitUntil }) {
  if (env.BOOKINGS_LIVE !== "true") return json({ status: "disabled" }, 503);

  let b;
  try { b = await request.json(); } catch { return json({ error: "Invalid request." }, 400); }
  if (b.company) return json({ status: "received" }); // honeypot: pretend success to bots

  const name = clean(b.name, 100), email = clean(b.email, 200), phone = clean(b.phone, 30), message = clean(b.message, 1000);
  const guests = Number.parseInt(b.guests, 10);
  const { checkIn, checkOut } = b;

  if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ error: "Please give your name and a valid email." }, 400);
  if (!isIsoDate(checkIn) || !isIsoDate(checkOut) || checkIn < todayUtc() || checkOut <= checkIn) return json({ error: "Please choose valid dates." }, 400);
  if (!(guests >= 1 && guests <= cfg.maxGuests)) return json({ error: `Up to ${cfg.maxGuests} guests.` }, 400);
  if (b.terms !== true) return json({ error: "Please accept the booking terms." }, 400);

  if (checkOut > addDays(todayUtc(), Math.round(cfg.bookingWindowMonths * 30.4) + 1)) return json({ error: "Those dates aren't open for booking yet." }, 400);

  const live = await liveAvailability(env, { waitUntil }).catch(() => null);
  const own = await dbRanges(env, todayUtc());
  const booked = [...(live?.booked || []), ...own];
  if (!isRangeFree(booked, checkIn, checkOut)) return json({ error: "Sorry, those dates have just been booked. Please choose others." }, 409);

  // Price and minimum stay always come from the saved rules, never from the browser.
  const rules = await getRules(env);
  const isBooked = (d) => booked.some((x) => x.start <= d && d < x.end);
  const minN = minNightsFor(rules, checkIn, checkOut, isBooked);
  const quote = priceQuote(rules, checkIn, checkOut, todayUtc());
  if (quote.nights < minN) return json({ error: `Minimum stay for these dates is ${minN} nights.` }, 400);

  const ref = newRef();
  // Save the request so it appears in the owner dashboard (status "request"; it doesn't block dates until confirmed).
  if (env.DB) {
    await env.DB.prepare(
      `INSERT INTO bookings (ref, kind, status, source, guest_name, email, phone, guests, check_in, check_out, gross_pence, notes)
       VALUES (?, 'stay', 'request', 'direct', ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(ref, name, email, phone || null, guests, checkIn, checkOut, Math.round(quote.total * 100), message || null).run();
  }
  const summary = [
    `Booking request ${ref}`,
    ``,
    `Dates:   ${checkIn} to ${checkOut} (${quote.nights} nights)`,
    `Guests:  ${guests}`,
    `Name:    ${name}`,
    `Email:   ${email}`,
    `Phone:   ${phone || "-"}`,
    `Quote:   ${quote.currency} ${quote.total} (accommodation ${quote.accommodation}${quote.discount ? " - " + quote.discount + " " + quote.discountLabel : ""} + cleaning ${quote.cleaning})`,
    ``,
    `Message:`,
    message || "-",
    ``,
    `Calendar check: ${live ? "dates free on synced calendars" : "no live calendar connected, check manually"}`,
  ].join("\n");

  if ((!env.RESEND_API_KEY && !env.BOOKING_EMAIL) || !env.NOTIFY_TO || !env.NOTIFY_FROM) {
    // No email set up: fine as long as the request was saved for the dashboard.
    if (env.DB) return json({ status: "received", ref, quote });
    console.error("booking-request: no database and no email sender configured");
    return json({ status: "disabled" }, 503);
  }
  const subject = `Booking request ${checkIn} to ${checkOut} (${ref})`;
  // Option A: Resend (free plan) over HTTPS. Works on Pages without any binding.
  if (env.RESEND_API_KEY) {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, "content-type": "application/json" },
      body: JSON.stringify({ from: `Garden Annexe website <${env.NOTIFY_FROM}>`, to: [env.NOTIFY_TO], reply_to: email, subject, text: summary }),
    }).catch((e) => ({ ok: false, status: 0, e }));
    if (!r.ok) { console.error("booking-request resend failed:", r.status); return json({ error: "We couldn't send your request. Please email us instead." }, 502); }
    return json({ status: "received", ref, quote });
  }
  // Option B: Cloudflare Email Routing send_email binding (if your Pages project supports it).
  try {
    const { EmailMessage } = await import("cloudflare:email");
    const raw = [
      `From: Garden Annexe website <${env.NOTIFY_FROM}>`,
      `To: <${env.NOTIFY_TO}>`,
      `Reply-To: ${name.replace(/[<>"]/g, "")} <${email}>`,
      `Subject: ${subject}`,
      `Message-ID: <${ref}.${Date.now()}@${new URL(cfg.siteUrl).hostname}>`,
      `Date: ${new Date().toUTCString()}`,
      `MIME-Version: 1.0`,
      `Content-Type: text/plain; charset=utf-8`,
      `Content-Transfer-Encoding: 8bit`,
      ``,
      summary,
    ].join("\r\n");
    await env.BOOKING_EMAIL.send(new EmailMessage(env.NOTIFY_FROM, env.NOTIFY_TO, raw));
  } catch (err) {
    console.error("booking-request email failed:", err.message);
    return json({ error: "We couldn't send your request. Please email us instead." }, 502);
  }
  return json({ status: "received", ref, quote });
}
