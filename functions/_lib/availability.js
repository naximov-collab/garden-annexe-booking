/* Availability = the union of every calendar you list in the ICAL_URLS secret
   (your Airbnb and Booking.com "export calendar" links, comma-separated).
   Feeds are cached at the edge for CACHE_SECONDS so the free tier is never stressed. */

const CACHE_SECONDS = 900;

/** Parse the all-day VEVENTs in an .ics file into [{ start, end }] with end = check-out date. */
export function parseIcs(text) {
  const lines = text.replace(/\r?\n[ \t]/g, "").split(/\r?\n/); // unfold folded lines
  const out = [];
  let ev = null;
  for (const line of lines) {
    if (line === "BEGIN:VEVENT") ev = {};
    else if (line === "END:VEVENT") { if (ev?.start && ev?.end && ev.end > ev.start) out.push(ev); ev = null; }
    else if (ev) {
      const m = line.match(/^(DTSTART|DTEND)[^:]*:(\d{4})(\d{2})(\d{2})/);
      if (m) ev[m[1] === "DTSTART" ? "start" : "end"] = `${m[2]}-${m[3]}-${m[4]}`;
    }
  }
  return out;
}

async function fetchFeed(url, ctx) {
  const cache = caches.default;
  const key = new Request("https://ical-cache.internal/" + encodeURIComponent(url));
  let res = await cache.match(key);
  if (!res) {
    const upstream = await fetch(url, { headers: { "user-agent": "GardenAnnexe-Calendar/1.0" } });
    if (!upstream.ok) throw new Error(`Calendar feed returned ${upstream.status}`);
    res = new Response(await upstream.text(), { headers: { "cache-control": `max-age=${CACHE_SECONDS}`, "x-fetched": new Date().toISOString() } });
    ctx?.waitUntil?.(cache.put(key, res.clone()));
  }
  return { text: await res.text(), fetched: res.headers.get("x-fetched") };
}

/** Returns { source: "ical", updated, booked } or null when no feeds are configured. */
export async function liveAvailability(env, ctx) {
  const urls = (env.ICAL_URLS || "").split(",").map((s) => s.trim()).filter(Boolean);
  if (!urls.length) return null;
  const feeds = await Promise.all(urls.map((u) => fetchFeed(u, ctx)));
  const booked = feeds.flatMap((f) => parseIcs(f.text)).sort((a, b) => a.start.localeCompare(b.start));
  const updated = feeds.map((f) => f.fetched).sort()[0];
  return { source: "ical", updated, booked };
}

/** True if every night from checkIn to the night before checkOut is free. */
export function isRangeFree(booked, checkIn, checkOut) {
  return !booked.some((b) => b.start < checkOut && b.end > checkIn);
}
