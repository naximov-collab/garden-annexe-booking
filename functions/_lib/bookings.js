import { isIsoDate } from "./util.js";

export const KINDS = ["stay", "block"];
export const STATUSES = ["request", "confirmed", "cancelled", "declined"];
export const SOURCES = ["direct", "airbnb", "booking", "other", "owner"];
export const DEPOSIT = ["", "none", "saved", "held", "released", "captured"];

/** Nights that make the annexe unavailable: confirmed stays and blocks. */
export async function dbRanges(env, fromDate) {
  if (!env.DB) return [];
  const { results } = await env.DB
    .prepare("SELECT check_in AS start, check_out AS end, source, kind FROM bookings WHERE status = 'confirmed' AND check_out > ? ORDER BY check_in")
    .bind(fromDate || "0000-00-00")
    .all();
  return results;
}

export const newRef = () => "GA-" + crypto.randomUUID().slice(0, 8).toUpperCase();

const str = (v, max) => (v == null || v === "" ? null : String(v).replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max) || null);
const pence = (v) => { const n = Math.round(Number(v || 0) * 100); return Number.isFinite(n) && n >= 0 && n < 1e9 ? n : NaN; };

/** Validate and normalise an owner-submitted booking. Returns { value } or { error }. */
export function cleanBooking(b) {
  const v = {
    kind: KINDS.includes(b.kind) ? b.kind : "stay",
    status: STATUSES.includes(b.status) ? b.status : "confirmed",
    source: SOURCES.includes(b.source) ? b.source : "direct",
    guest_name: str(b.guest_name, 120),
    email: str(b.email, 200),
    phone: str(b.phone, 40),
    guests: b.guests === "" || b.guests == null ? null : Number.parseInt(b.guests, 10),
    check_in: b.check_in,
    check_out: b.check_out,
    gross_pence: pence(b.gross),
    fees_pence: pence(b.fees),
    deposit_status: DEPOSIT.includes(b.deposit_status ?? "") ? (b.deposit_status || null) : null,
    notes: str(b.notes, 2000),
  };
  if (!isIsoDate(v.check_in) || !isIsoDate(v.check_out) || v.check_out <= v.check_in) return { error: "Check-out must be after check-in." };
  if (Number.isNaN(v.gross_pence) || Number.isNaN(v.fees_pence)) return { error: "Amounts must be positive numbers." };
  if (v.guests != null && !(v.guests >= 1 && v.guests <= 20)) return { error: "Guests must be between 1 and 20." };
  if (v.kind === "block") { v.source = "owner"; v.gross_pence = 0; v.fees_pence = 0; }
  return { value: v };
}

/** Confirmed bookings/blocks that overlap the given dates (excluding one id when editing). */
export async function clashes(env, checkIn, checkOut, excludeId = 0) {
  const { results } = await env.DB
    .prepare("SELECT id, ref, kind, guest_name, check_in, check_out FROM bookings WHERE status = 'confirmed' AND id != ? AND check_in < ? AND check_out > ?")
    .bind(excludeId, checkOut, checkIn)
    .all();
  return results;
}
