import { json } from "../../../_lib/util.js";
import { cleanBooking, clashes } from "../../../_lib/bookings.js";

const idOf = (params) => { const n = Number.parseInt(params.id, 10); return n > 0 ? n : null; };

// PUT /api/admin/bookings/:id -> update every field
export async function onRequestPut({ request, env, params }) {
  const id = idOf(params);
  if (!id) return json({ error: "Bad id" }, 400);
  let body;
  try { body = await request.json(); } catch { return json({ error: "Invalid JSON" }, 400); }
  const { value: v, error } = cleanBooking(body);
  if (error) return json({ error }, 400);
  if (v.status === "confirmed" && !body.force) {
    const c = await clashes(env, v.check_in, v.check_out, id);
    if (c.length) return json({ error: "These dates overlap another confirmed booking or block.", clashes: c }, 409);
  }
  const row = await env.DB.prepare(
    `UPDATE bookings SET kind = ?, status = ?, source = ?, guest_name = ?, email = ?, phone = ?, guests = ?, check_in = ?, check_out = ?,
       gross_pence = ?, fees_pence = ?, deposit_status = ?, notes = ?, updated_at = datetime('now') WHERE id = ? RETURNING *`
  ).bind(v.kind, v.status, v.source, v.guest_name, v.email, v.phone, v.guests, v.check_in, v.check_out, v.gross_pence, v.fees_pence, v.deposit_status, v.notes, id).first();
  return row ? json({ booking: row }) : json({ error: "Not found" }, 404);
}

// DELETE /api/admin/bookings/:id
export async function onRequestDelete({ env, params }) {
  const id = idOf(params);
  if (!id) return json({ error: "Bad id" }, 400);
  const r = await env.DB.prepare("DELETE FROM bookings WHERE id = ?").bind(id).run();
  return r.meta.changes ? json({ deleted: id }) : json({ error: "Not found" }, 404);
}
