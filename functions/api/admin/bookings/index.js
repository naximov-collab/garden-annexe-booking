import { json } from "../../../_lib/util.js";
import { cleanBooking, clashes, newRef } from "../../../_lib/bookings.js";
import { liveAvailability } from "../../../_lib/availability.js";

// GET /api/admin/bookings -> { bookings: [...all, newest first], feed: [...ranges from Airbnb/Booking.com iCal] }
export async function onRequestGet({ env, waitUntil }) {
  const { results } = await env.DB.prepare("SELECT * FROM bookings ORDER BY check_in DESC").all();
  let feed = [], feedError = null;
  try { feed = (await liveAvailability(env, { waitUntil }))?.booked || []; } catch (e) { feedError = e.message; }
  return json({ bookings: results, feed, feedError });
}

// POST /api/admin/bookings -> create a stay or block
export async function onRequestPost({ request, env }) {
  let body;
  try { body = await request.json(); } catch { return json({ error: "Invalid JSON" }, 400); }
  const { value: v, error } = cleanBooking(body);
  if (error) return json({ error }, 400);
  if (v.status === "confirmed" && !body.force) {
    const c = await clashes(env, v.check_in, v.check_out);
    if (c.length) return json({ error: "These dates overlap another confirmed booking or block.", clashes: c }, 409);
  }
  const ref = newRef();
  const row = await env.DB.prepare(
    `INSERT INTO bookings (ref, kind, status, source, guest_name, email, phone, guests, check_in, check_out, gross_pence, fees_pence, deposit_status, notes)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *`
  ).bind(ref, v.kind, v.status, v.source, v.guest_name, v.email, v.phone, v.guests, v.check_in, v.check_out, v.gross_pence, v.fees_pence, v.deposit_status, v.notes).first();
  return json({ booking: row }, 201);
}
