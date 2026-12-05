import { json, todayUtc } from "../_lib/util.js";
import { liveAvailability } from "../_lib/availability.js";
import { dbRanges } from "../_lib/bookings.js";

/* GET /api/availability
   Live = your own bookings/blocks (D1) + Airbnb/Booking.com iCal feeds (ICAL_URLS).
   Only when neither is connected does it serve the labelled sample file.
   Only dates are returned. Guest details never leave the admin area. */
export async function onRequestGet({ env, request, waitUntil }) {
  try {
    const feeds = await liveAvailability(env, { waitUntil });
    if (env.DB || feeds) {
      const own = (await dbRanges(env, todayUtc())).map(({ start, end }) => ({ start, end }));
      const booked = [...(feeds?.booked || []), ...own].sort((a, b) => a.start.localeCompare(b.start));
      return json({ source: "live", updated: new Date().toISOString(), booked }, 200, { "cache-control": "public, max-age=120" });
    }
  } catch (err) {
    console.error("availability:", err.message);
    return json({ source: "none", booked: [], error: "Calendar temporarily unavailable" }, 503);
  }
  const sample = await env.ASSETS.fetch(new URL("/data/availability.json", request.url));
  return json(await sample.json(), 200, { "cache-control": "public, max-age=300" });
}
