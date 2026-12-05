import { todayUtc, addDays } from "../_lib/util.js";

/* GET /api/calendar.ics?for=airbnb|booking
   Your own confirmed bookings and blocks as an iCal feed, for Airbnb and Booking.com to import
   ("Import calendar" / "Sync calendars"). This is what prevents double bookings.
   ?for=airbnb leaves out stays you recorded as Airbnb ones (Airbnb already knows them), and likewise for booking.
   Contains dates only, no guest details. */
export async function onRequestGet({ env, request }) {
  const exclude = new URL(request.url).searchParams.get("for");
  let rows = [];
  if (env.DB) {
    const { results } = await env.DB
      .prepare("SELECT ref, check_in, check_out, source, kind FROM bookings WHERE status = 'confirmed' AND check_out > ? AND source != ? ORDER BY check_in")
      .bind(addDays(todayUtc(), -30), ["airbnb", "booking"].includes(exclude) ? exclude : "-")
      .all();
    rows = results;
  }
  const d = (s) => s.replace(/-/g, "");
  const stamp = new Date().toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";
  const lines = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Garden Annexe//Direct bookings//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    ...rows.flatMap((r) => [
      "BEGIN:VEVENT",
      `UID:${r.ref}@caterhamannexe.co.uk`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${d(r.check_in)}`,
      `DTEND;VALUE=DATE:${d(r.check_out)}`,
      `SUMMARY:${r.kind === "block" ? "Blocked" : "Reserved"}`,
      "END:VEVENT",
    ]),
    "END:VCALENDAR",
  ];
  return new Response(lines.join("\r\n") + "\r\n", {
    headers: { "content-type": "text/calendar; charset=utf-8", "cache-control": "public, max-age=300" },
  });
}
