/* Pricing engine, shared by the public site, the owner dashboard and the server Functions,
   so a quote is calculated identically everywhere. Dates are "YYYY-MM-DD" strings (UTC).

   Rules:
   {
     baseRate, weekendRate,            £ per night (Sun–Thu / Fri–Sat nights)
     cleaningFee, minNights, floorRate,
     seasons:   [{ name, from: "MM-DD", to: "MM-DD", pct, minNights? }]   first match wins; may wrap the new year
     overrides: [{ from: "YYYY-MM-DD", to: "YYYY-MM-DD", rate, minNights?, note? }]   nights from..to inclusive; fixed price
     lengthDiscounts: [{ nights, pct }]  biggest qualifying discount applies to the accommodation total
     lastMinute: { days, pct }           off nights in stays starting within `days` of today (not overrides)
     gapFill: true                       allow shorter stays that exactly fill a gap between bookings
   } */

const DAY = 864e5;
const parse = (s) => Date.parse(s + "T00:00:00Z");
const iso = (t) => new Date(t).toISOString().slice(0, 10);
export const addDays = (s, n) => iso(parse(s) + n * DAY);
export const nightsBetween = (a, b) => Math.round((parse(b) - parse(a)) / DAY);

export function defaultRules(cfg = {}) {
  return {
    placeholder: true,
    currency: cfg.currency || "GBP",
    baseRate: cfg.nightlyRate ?? 92,
    weekendRate: cfg.weekendNightlyRate ?? 115,
    cleaningFee: cfg.cleaningFee ?? 35,
    minNights: cfg.minNights ?? 2,
    floorRate: 65,
    seasons: [
      { name: "Christmas & New Year", from: "12-20", to: "01-02", pct: 20, minNights: 3 },
      { name: "Quiet winter", from: "01-03", to: "02-28", pct: -10 },
      { name: "Summer", from: "06-01", to: "09-15", pct: 15 },
      { name: "November", from: "11-01", to: "11-30", pct: -10 },
    ],
    overrides: [],
    lengthDiscounts: [{ nights: 7, pct: 10 }, { nights: 28, pct: 25 }],
    lastMinute: { days: 5, pct: 10 },
    gapFill: true,
  };
}

function inSeason(s, d) {
  const md = d.slice(5);
  return s.from <= s.to ? md >= s.from && md <= s.to : md >= s.from || md <= s.to;
}
const overrideFor = (r, d) => (r.overrides || []).find((o) => o.from <= d && d <= o.to);
const seasonFor = (r, d) => (r.seasons || []).find((s) => inSeason(s, d));

/** Price of the single night starting on `d`. `checkIn` and `today` drive the last-minute discount. */
export function nightRate(r, d, { checkIn = d, today } = {}) {
  const o = overrideFor(r, d);
  if (o) return Math.round(o.rate);
  const dow = new Date(parse(d)).getUTCDay();
  let rate = dow === 5 || dow === 6 ? r.weekendRate || r.baseRate : r.baseRate;
  const s = seasonFor(r, d);
  if (s) rate *= 1 + s.pct / 100;
  if (today && r.lastMinute?.days > 0 && nightsBetween(today, checkIn) < r.lastMinute.days) rate *= 1 - (r.lastMinute.pct || 0) / 100;
  return Math.max(Math.round(rate), Math.round(r.floorRate || 0));
}

/** Minimum stay for a check-in date (strictest of default, season and override for that night). */
export function minNightsOn(r, d) {
  const o = overrideFor(r, d), s = seasonFor(r, d);
  return Math.max(1, o?.minNights || s?.minNights || r.minNights || 1);
}

/** Minimum stay for a specific stay, relaxed when it exactly fills a gap between two bookings. */
export function minNightsFor(r, checkIn, checkOut, isBooked) {
  const min = minNightsOn(r, checkIn);
  if (r.gapFill && isBooked && isBooked(addDays(checkIn, -1)) && isBooked(checkOut)) return 1;
  return min;
}

export function quote(r, checkIn, checkOut, today) {
  const nights = [];
  for (let d = checkIn; d < checkOut; d = addDays(d, 1)) nights.push(nightRate(r, d, { checkIn, today }));
  const accommodation = nights.reduce((a, b) => a + b, 0);
  const ld = (r.lengthDiscounts || []).filter((x) => nights.length >= x.nights).sort((a, b) => b.pct - a.pct)[0];
  const discount = ld ? Math.round((accommodation * ld.pct) / 100) : 0;
  const cleaning = Math.round(r.cleaningFee || 0);
  return {
    nights: nights.length,
    rates: nights,
    accommodation,
    discount,
    discountLabel: ld ? `${ld.pct}% off ${ld.nights}+ nights` : "",
    cleaning,
    total: accommodation - discount + cleaning,
    currency: r.currency || "GBP",
  };
}

/** Validate rules sent by the owner dashboard. Returns { value } or { error }. */
export function cleanRules(x) {
  const num = (v, lo, hi) => { const n = Number(v); return Number.isFinite(n) && n >= lo && n <= hi ? Math.round(n * 100) / 100 : NaN; };
  const MD = /^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, YMD = /^\d{4}-\d{2}-\d{2}$/;
  const txt = (v, n) => String(v ?? "").replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, n);
  const r = {
    placeholder: false,
    currency: "GBP",
    baseRate: num(x.baseRate, 1, 5000),
    weekendRate: num(x.weekendRate || x.baseRate, 1, 5000),
    cleaningFee: num(x.cleaningFee || 0, 0, 1000),
    minNights: num(x.minNights || 1, 1, 60),
    floorRate: num(x.floorRate || 0, 0, 5000),
    seasons: (x.seasons || []).slice(0, 20).map((s) => ({ name: txt(s.name, 40), from: s.from, to: s.to, pct: num(s.pct, -90, 300), ...(s.minNights ? { minNights: num(s.minNights, 1, 60) } : {}) })),
    overrides: (x.overrides || []).slice(0, 300).map((o) => ({ from: o.from, to: o.to, rate: num(o.rate, 1, 5000), ...(o.minNights ? { minNights: num(o.minNights, 1, 60) } : {}), note: txt(o.note, 60) })),
    lengthDiscounts: (x.lengthDiscounts || []).slice(0, 5).filter((l) => l.nights).map((l) => ({ nights: num(l.nights, 2, 365), pct: num(l.pct, 0, 90) })),
    lastMinute: { days: num(x.lastMinute?.days || 0, 0, 60), pct: num(x.lastMinute?.pct || 0, 0, 90) },
    gapFill: Boolean(x.gapFill),
  };
  const bad = [r.baseRate, r.weekendRate, r.cleaningFee, r.minNights, r.floorRate, r.lastMinute.days, r.lastMinute.pct].some(Number.isNaN);
  if (bad) return { error: "Check the prices: they must be numbers in a sensible range." };
  for (const s of r.seasons) if (!MD.test(s.from) || !MD.test(s.to) || Number.isNaN(s.pct) || Number.isNaN(s.minNights)) return { error: `Season "${s.name || "?"}": dates must be MM-DD and the % a number.` };
  for (const o of r.overrides) if (!YMD.test(o.from) || !YMD.test(o.to) || o.to < o.from || Number.isNaN(o.rate) || Number.isNaN(o.minNights)) return { error: `Date price ${o.from || "?"}: check the dates and the price.` };
  for (const l of r.lengthDiscounts) if (Number.isNaN(l.nights) || Number.isNaN(l.pct)) return { error: "Longer-stay discounts must be numbers." };
  r.overrides.sort((a, b) => a.from.localeCompare(b.from));
  return { value: r };
}
