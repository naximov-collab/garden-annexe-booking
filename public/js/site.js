/* The Garden Annexe: availability calendar, quote, booking request, gallery.
   No dependencies (ES module). Dates are "YYYY-MM-DD" strings in UTC so time zones can't shift them.
   Prices come from /api/pricing and are calculated by pricing.js, the same code the server uses. */
import { defaultRules, nightRate, minNightsOn, minNightsFor, quote as priceQuote } from "./pricing.js?v=1";

(() => {
  "use strict";
  const $ = (s, r = document) => r.querySelector(s);
  const DAY = 864e5;
  const iso = (d) => d.toISOString().slice(0, 10);
  const parse = (s) => new Date(s + "T00:00:00Z");
  const addDays = (s, n) => iso(new Date(parse(s).getTime() + n * DAY));
  const todayIso = (() => { const n = new Date(); return iso(new Date(Date.UTC(n.getFullYear(), n.getMonth(), n.getDate()))); })();
  const fmtLong = (s) => parse(s).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

  let cfg = { currency: "GBP", maxGuests: 4, bookingWindowMonths: 12, deposit: {} };
  let rules = defaultRules({});
  const booked = new Set();             // every booked NIGHT, as YYYY-MM-DD
  let checkIn = null, checkOut = null;
  let view = new Date(parse(todayIso)); view.setUTCDate(1);
  let maxDate = addDays(todayIso, 365);

  const money = (n) => new Intl.NumberFormat("en-GB", { style: "currency", currency: cfg.currency, maximumFractionDigits: 0 }).format(n);

  /* ---------- gallery lightbox ---------- */
  const lb = $("#lightbox");
  if (lb && lb.showModal) {
    $("#gallery")?.addEventListener("click", (e) => {
      const a = e.target.closest("a.g"); if (!a) return;
      e.preventDefault();
      const img = lb.querySelector("img");
      img.src = a.href; img.alt = a.querySelector("img").alt;
      lb.showModal();
    });
    lb.addEventListener("click", (e) => { if (e.target === lb) lb.close(); });
  }

  /* ---------- config + availability ---------- */
  async function getJSON(url) { const r = await fetch(url, { headers: { accept: "application/json" } }); if (!r.ok) throw Object.assign(new Error(r.status), { status: r.status }); return r.json(); }

  async function init() {
    try { cfg = { ...cfg, ...(await getJSON("/config.json")) }; } catch { /* keep defaults */ }
    maxDate = addDays(todayIso, Math.round((cfg.bookingWindowMonths || 12) * 30.4));
    try { rules = await getJSON("/api/pricing"); } catch { rules = defaultRules(cfg); }
    applyConfig();
    const note = $("#price-note");
    if (note) note.textContent = "Prices are per night" + (rules.cleaningFee ? `. A one-off ${money(rules.cleaningFee)} cleaning fee is included in your total` : "") + ((rules.lengthDiscounts || []).length ? ". Longer stays are discounted automatically." : ".");

    let data;
    try { data = await getJSON("/api/availability"); }
    catch (err) {
      // Sample dates only when the API doesn't exist (plain static preview), never when a live feed fails.
      const apiMissing = err.status === 404 || err.status === 405 || !err.status;
      data = { booked: [], source: "none" };
      if (apiMissing) { try { data = await getJSON("/data/availability.json"); } catch { /* keep "none" */ } }
    }
    for (const b of data.booked || []) for (let d = b.start; d < b.end; d = addDays(d, 1)) booked.add(d);

    const src = $("#cal-source");
    if (data.source === "sample") src.innerHTML = '<span class="tag">Sample data</span> The live calendar isn\'t connected yet, so these booked dates are examples.';
    else if (data.source === "none") src.textContent = "Availability couldn't be loaded. Pick dates and we'll confirm by email.";
    else src.textContent = "Live availability" + (data.updated ? ", updated " + new Date(data.updated).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" }) : "") + ".";
    render();
  }

  function applyConfig() {
    const fill = { checkInTime: cfg.checkInTime, checkOutTime: cfg.checkOutTime, depositAmount: cfg.deposit?.amount ? money(cfg.deposit.amount) : null };
    document.querySelectorAll("[data-cfg]").forEach((el) => { const v = fill[el.dataset.cfg]; if (v) el.textContent = v; });
    const g = $("#guests");
    if (g) g.innerHTML = Array.from({ length: cfg.maxGuests }, (_, i) => `<option value="${i + 1}"${i === 1 ? " selected" : ""}>${i + 1} guest${i ? "s" : ""}</option>`).join("");
    const c = cfg.contact || {};
    // Contact links stay hidden until real details are added to config.json.
    document.querySelectorAll("[data-contact]").forEach((a) => {
      if (a.dataset.contact === "email" && c.email) { a.href = "mailto:" + c.email; a.hidden = false; }
      if (a.dataset.contact === "whatsapp" && c.whatsapp) { a.href = "https://wa.me/" + c.whatsapp; a.rel = "noopener"; a.hidden = false; }
    });
    const line = $("#contact-line");
    if (line && (c.email || c.whatsapp)) line.hidden = false;
  }

  /* ---------- calendar ---------- */
  const isFreeNight = (d) => !booked.has(d) && d >= todayIso && d < maxDate;
  function rangeFree(a, b) { for (let d = a; d < b; d = addDays(d, 1)) if (!isFreeNight(d)) return false; return true; }
  const nightsBetween = (a, b) => Math.round((parse(b) - parse(a)) / DAY);

  function dayState(d) {
    const s = { cls: [], disabled: false, label: fmtLong(d) };
    if (d < todayIso) { s.cls.push("past"); s.disabled = true; return s; }
    if (d === todayIso) s.cls.push("today");
    const free = isFreeNight(d);
    const choosingOut = checkIn && !checkOut;
    if (!free) {
      // A booked (or out-of-window) night can still be the check-out day for the night before it (same-day turnover).
      const canCheckOut = choosingOut && d > checkIn && rangeFree(checkIn, d);
      if (canCheckOut) { s.cls.push("checkout-only"); s.label += ", check-out only"; }
      else { s.cls.push(booked.has(d) ? "booked" : "past"); s.disabled = true; s.label += booked.has(d) ? ", booked" : ", not yet open for booking"; }
    }
    if (checkIn && d === checkIn) s.cls.push("sel-start");
    if (checkOut && d === checkOut) s.cls.push("sel-end");
    if (checkIn && checkOut && d > checkIn && d < checkOut) s.cls.push("in-range");
    return s;
  }

  function monthHTML(y, m) {
    const first = new Date(Date.UTC(y, m, 1));
    const days = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    const lead = (first.getUTCDay() + 6) % 7; // Monday first
    let html = `<div class="month"><h3>${first.toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" })}</h3>`;
    html += '<div class="dow" aria-hidden="true">' + ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"].map((x) => `<span>${x}</span>`).join("") + "</div>";
    html += '<div class="days">' + "<span></span>".repeat(lead);
    for (let i = 1; i <= days; i++) {
      const d = iso(new Date(Date.UTC(y, m, i)));
      const s = dayState(d);
      const pressed = s.cls.includes("sel-start") || s.cls.includes("sel-end");
      const price = !s.disabled && !s.cls.includes("checkout-only") ? nightRate(rules, d, { checkIn: d, today: todayIso }) : null;
      const label = s.label + (price ? `, ${money(price)} a night` : "");
      html += `<button type="button" class="day ${s.cls.join(" ")}" data-d="${d}" aria-label="${label}" aria-pressed="${pressed}"${s.disabled ? " disabled" : ""}><span>${i}</span>${price ? `<span class="p">${money(price)}</span>` : ""}</button>`;
    }
    return html + "</div></div>";
  }

  function render() {
    const y = view.getUTCFullYear(), m = view.getUTCMonth();
    $("#calendar").innerHTML = monthHTML(y, m) + monthHTML(m === 11 ? y + 1 : y, (m + 1) % 12);
    $("#cal-prev").disabled = iso(view) <= todayIso.slice(0, 8) + "01";
    $("#cal-next").disabled = iso(new Date(Date.UTC(y, m + 2, 1))) > maxDate;
    $("#cal-hint").textContent = !checkIn ? "Choose your check-in date" : !checkOut ? `Now choose check-out (min ${minNightsOn(rules, checkIn)} nights)` : `${nightsBetween(checkIn, checkOut)} night stay selected`;
    updateQuote();
  }

  function setHint(msg) { $("#cal-hint").textContent = msg; }

  $("#calendar").addEventListener("click", (e) => {
    const b = e.target.closest("button.day"); if (!b || b.disabled) return;
    const d = b.dataset.d;
    if (checkIn && !checkOut && d > checkIn) {
      if (!rangeFree(checkIn, d)) { if (isFreeNight(d)) { checkIn = d; } render(); setHint("Those dates include booked nights. Pick a new check-out."); return; }
      const n = nightsBetween(checkIn, d);
      const min = minNightsFor(rules, checkIn, d, (x) => booked.has(x));
      if (n < min) { render(); setHint(`Minimum stay from this date is ${min} nights.`); return; }
      checkOut = d;
    } else if (isFreeNight(d)) { checkIn = d; checkOut = null; }
    render();
    // On phones the quote and form sit below the calendar, so bring them into view (no auto-focus: it would pop the keyboard).
    if (checkOut && window.matchMedia("(max-width: 979px)").matches) $(".quote-card").scrollIntoView({ behavior: "smooth", block: "start" });
  });
  $("#cal-prev").addEventListener("click", () => { view.setUTCMonth(view.getUTCMonth() - 1); render(); });
  $("#cal-next").addEventListener("click", () => { view.setUTCMonth(view.getUTCMonth() + 1); render(); });

  /* ---------- quote ---------- */
  function updateQuote() {
    $("#q-in").textContent = checkIn ? fmtLong(checkIn) : "Select a date";
    $("#q-out").textContent = checkOut ? fmtLong(checkOut) : "Select a date";
    const box = $("#q-price"), form = $("#request-form");
    if (checkIn && checkOut) {
      const p = priceQuote(rules, checkIn, checkOut, todayIso);
      box.innerHTML =
        (rules.placeholder ? '<p><span class="tag">Example prices</span></p>' : "") +
        `<div class="q-row"><span>${p.nights} night${p.nights > 1 ? "s" : ""}</span><span>${money(p.accommodation)}</span></div>` +
        (p.discount ? `<div class="q-row"><span>${p.discountLabel}</span><span>−${money(p.discount)}</span></div>` : "") +
        (p.cleaning ? `<div class="q-row"><span>Cleaning</span><span>${money(p.cleaning)}</span></div>` : "") +
        `<div class="q-row q-total"><span>Total</span><span>${money(p.total)}</span></div>`;
      box.hidden = false; form.hidden = false;
    } else { box.hidden = true; form.hidden = true; }
    const dep = cfg.deposit?.amount;
    $("#q-deposit").textContent = dep ? `Plus a refundable ${money(dep)} security deposit, held on your card before arrival and released after check-out. It isn't charged unless there's damage.` : "";
  }

  /* ---------- booking request ---------- */
  $("#request-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.currentTarget, out = $("#req-result");
    if (!f.reportValidity()) return;
    const body = Object.fromEntries(new FormData(f));
    body.checkIn = checkIn; body.checkOut = checkOut; body.terms = !!body.terms;
    const btn = f.querySelector("button[type=submit]"); btn.disabled = true;
    let res, data = {};
    try { res = await fetch("/api/booking-request", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }); data = await res.json().catch(() => ({})); }
    catch { /* offline or static preview */ }
    btn.disabled = false; out.hidden = false;
    if (res?.ok && data.status === "received") {
      out.className = "req-result";
      out.textContent = `Thank you, ${body.name.split(" ")[0]}. Your request for ${fmtLong(checkIn)} to ${fmtLong(checkOut)} has been sent. We'll email you to confirm. Nothing has been charged.`;
      f.hidden = true;
    } else if (res?.status === 409) {
      out.className = "req-result warn"; out.textContent = data.error || "Sorry, those dates have just been booked. Please choose others.";
    } else if (res?.status === 400) {
      out.className = "req-result warn"; out.textContent = data.error || "Please check the form and try again.";
    } else {
      // Not live yet (or offline): never pretend it worked. Offer an email instead, if one is configured.
      const email = cfg.contact?.email || "";
      out.className = "req-result warn";
      out.innerHTML = "<strong>Online requests aren't switched on yet.</strong> Nothing was sent.";
      if (email) {
        const subject = encodeURIComponent(`Booking request ${checkIn} to ${checkOut}`);
        const text = encodeURIComponent(`Hello,\n\nI'd like to book ${fmtLong(checkIn)} to ${fmtLong(checkOut)} for ${body.guests} guest(s).\n\nName: ${body.name}\nPhone: ${body.phone || "-"}\n\n${body.message || ""}`);
        const a = document.createElement("a");
        a.href = `mailto:${email}?subject=${subject}&body=${text}`; a.textContent = "Email your request instead";
        out.append(" ", a, ".");
      }
    }
  });

  init();
})();
