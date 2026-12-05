/* Owner dashboard: login, calendar blocking, bookings, requests, income and pricing. No dependencies (ES module). */
import { nightRate, addDays as addD } from "./pricing.js?v=1";

(() => {
  "use strict";
  const $ = (s, r = document) => r.querySelector(s);
  const DAY = 864e5;
  const iso = (d) => d.toISOString().slice(0, 10);
  const parse = (s) => new Date(s + "T00:00:00Z");
  const addDays = (s, n) => iso(new Date(parse(s).getTime() + n * DAY));
  const todayIso = (() => { const n = new Date(); return iso(new Date(Date.UTC(n.getFullYear(), n.getMonth(), n.getDate()))); })();
  const nightsOf = (a, b) => Math.round((parse(b) - parse(a)) / DAY);
  const fmt = (s) => parse(s).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  const fmtShort = (s) => parse(s).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
  const gbp = (p) => new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" }).format((p || 0) / 100);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const SRC = { direct: "Direct", airbnb: "Airbnb", booking: "Booking.com", other: "Other", owner: "Blocked" };
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  let bookings = [], feed = [], rules = null;
  let year = Number(todayIso.slice(0, 4));
  const view = parse(todayIso.slice(0, 8) + "01");
  let selStart = null, selEnd = null, editing = null;

  async function api(path, { method = "GET", body } = {}) {
    let res;
    try {
      res = await fetch(path, { method, credentials: "same-origin", headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined });
    } catch { return { ok: false, status: 0, data: { error: "Network error. Check your connection." } }; }
    let data = {};
    try { data = await res.json(); } catch { /* not JSON */ }
    return { ok: res.ok, status: res.status, data };
  }

  function show(id) {
    for (const v of ["setup-view", "login-view", "app-view"]) $("#" + v).hidden = v !== id;
    $("#boot-msg").hidden = true;
    $("#logout").hidden = id !== "app-view";
  }

  /* ---------- auth ---------- */
  async function boot() {
    const r = await api("/api/admin/login");
    if (r.status === 503) { $("#setup-msg").textContent = r.data.error || "The owner login isn't configured."; return show("setup-view"); }
    if (!r.ok) { $("#boot-msg").textContent = "Couldn't reach the server. The dashboard only works on the deployed site or under `wrangler pages dev`."; return; }
    if (!r.data.loggedIn) return show("login-view");
    show("app-view");
    await load();
  }

  $("#login-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.currentTarget, msg = $("#login-msg");
    msg.textContent = "";
    const r = await api("/api/admin/login", { method: "POST", body: { password: f.password.value } });
    if (!r.ok) { msg.textContent = r.data.error || "Login failed."; return; }
    f.reset();
    show("app-view");
    await load();
  });

  $("#logout").addEventListener("click", async () => { await api("/api/admin/login", { method: "DELETE" }); show("login-view"); });

  /* ---------- data ---------- */
  async function load() {
    const r = await api("/api/admin/bookings");
    if (r.status === 401) return show("login-view");
    if (!r.ok) { $("#feed-msg").textContent = r.data.error || "Couldn't load bookings."; return; }
    bookings = r.data.bookings || [];
    feed = r.data.feed || [];
    const pr = await api("/api/admin/pricing");
    if (pr.ok) { rules = pr.data; fillPricing(); }
    $("#feed-msg").textContent = r.data.feedError
      ? `Couldn't read the Airbnb/Booking.com calendars right now (${r.data.feedError}).`
      : feed.length || r.data.feedConnected ? "Airbnb/Booking.com calendars are synced." : "Airbnb/Booking.com calendars aren't connected yet (add ICAL_URLS). Only bookings you record here are shown.";
    buildYears();
    renderAll();
  }

  function buildYears() {
    const ys = new Set([year, Number(todayIso.slice(0, 4)), Number(todayIso.slice(0, 4)) + 1]);
    bookings.forEach((b) => ys.add(Number(b.check_in.slice(0, 4))));
    $("#year").innerHTML = [...ys].sort((a, b) => b - a).map((y) => `<option${y === year ? " selected" : ""}>${y}</option>`).join("");
  }
  $("#year").addEventListener("change", (e) => { year = Number(e.target.value); renderAll(); });
  $("#filter").addEventListener("change", renderHistory);

  const isStay = (b) => b.kind === "stay" && b.status === "confirmed";
  const net = (b) => (b.gross_pence || 0) - (b.fees_pence || 0);

  function renderAll() { renderTiles(); renderRequests(); renderCalendar(); renderMonthly(); renderHistory(); }

  /* ---------- summary tiles ---------- */
  function renderTiles() {
    const ys = String(year);
    const stays = bookings.filter((b) => isStay(b) && b.check_in.startsWith(ys));
    // Occupancy counts the nights that fall inside the year, whichever booking they belong to.
    let occNights = 0;
    for (const b of bookings.filter(isStay)) for (let d = b.check_in; d < b.check_out; d = addDays(d, 1)) if (d.startsWith(ys)) occNights++;
    const daysInYear = (Date.UTC(year + 1, 0, 1) - Date.UTC(year, 0, 1)) / DAY;
    const nights = stays.reduce((s, b) => s + nightsOf(b.check_in, b.check_out), 0);
    const gross = stays.reduce((s, b) => s + (b.gross_pence || 0), 0);
    const fees = stays.reduce((s, b) => s + (b.fees_pence || 0), 0);
    const tiles = [
      [gbp(gross - fees), `Net income ${year}`],
      [gbp(gross), "Paid by guests"],
      [gbp(fees), "Costs"],
      [stays.length, "Stays"],
      [nights, "Nights"],
      [Math.round((occNights / daysInYear) * 100) + "%", "Occupancy"],
      [nights ? gbp(gross / nights) : "–", "Avg per night"],
    ];
    $("#tiles").innerHTML = tiles.map(([v, l]) => `<div class="tile"><b>${esc(v)}</b><span>${esc(l)}</span></div>`).join("");
  }

  /* ---------- requests ---------- */
  function renderRequests() {
    const reqs = bookings.filter((b) => b.status === "request").sort((a, b) => a.check_in.localeCompare(b.check_in));
    $("#requests").hidden = !reqs.length;
    $("#request-list").innerHTML = reqs.map((b) => `
      <li>
        <div class="grow"><strong>${esc(b.guest_name || "Guest")}</strong> · ${fmtShort(b.check_in)} → ${fmt(b.check_out)} · ${nightsOf(b.check_in, b.check_out)} nights · ${esc(b.guests || "?")} guests · quoted ${gbp(b.gross_pence)}<br>
          <span class="small muted">${esc(b.email || "")}${b.phone ? " · " + esc(b.phone) : ""}${b.notes ? " · “" + esc(b.notes) + "”" : ""}</span></div>
        <button type="button" class="btn btn-sm" data-accept="${b.id}">Accept</button>
        <button type="button" class="btn btn-sm btn-ghost" data-decline="${b.id}">Decline</button>
        <button type="button" class="btn btn-sm btn-ghost" data-open="${b.id}">Open</button>
      </li>`).join("");
  }
  $("#request-list").addEventListener("click", async (e) => {
    const t = e.target.closest("button"); if (!t) return;
    const id = Number(t.dataset.accept || t.dataset.decline || t.dataset.open);
    const b = bookings.find((x) => x.id === id); if (!b) return;
    if (t.dataset.open) return openEdit(b);
    const status = t.dataset.accept ? "confirmed" : "declined";
    const r = await api(`/api/admin/bookings/${id}`, { method: "PUT", body: { ...toBody(b), status } });
    if (r.status === 409) { alert(clashText(r.data)); return; }
    if (!r.ok) { alert(r.data.error || "Couldn't update."); return; }
    if (status === "confirmed") alert("Accepted. Remember to email the guest, and block these dates on Airbnb/Booking.com if they don't sync from this site's calendar feed yet.");
    await load();
  });

  /* ---------- calendar ---------- */
  function occupant(d) {
    const c = bookings.find((b) => b.status === "confirmed" && b.check_in <= d && d < b.check_out);
    if (c) return { b: c };
    const f = feed.find((r) => r.start <= d && d < r.end);
    if (f) return { feed: f };
    const q = bookings.find((b) => b.status === "request" && b.check_in <= d && d < b.check_out);
    return q ? { b: q } : null;
  }

  function monthHTML(y, m) {
    const first = new Date(Date.UTC(y, m, 1));
    const days = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    const lead = (first.getUTCDay() + 6) % 7;
    let h = `<div class="month"><h3>${first.toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" })}</h3>`;
    h += '<div class="dow">' + ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"].map((x) => `<span>${x}</span>`).join("") + '</div><div class="days">' + "<span></span>".repeat(lead);
    for (let i = 1; i <= days; i++) {
      const d = iso(new Date(Date.UTC(y, m, i)));
      const o = occupant(d);
      const cls = ["day"];
      let title = fmt(d), data = "";
      if (d < todayIso) cls.push("past");
      if (d === todayIso) cls.push("today");
      if (o?.b) {
        if (o.b.status === "request") cls.push("st-request"); else cls.push("src-" + (o.b.kind === "block" ? "owner" : o.b.source));
        title += " · " + (o.b.kind === "block" ? "Blocked" : (o.b.guest_name || SRC[o.b.source])) + (o.b.status === "request" ? " (request)" : "");
        data = ` data-id="${o.b.id}"`;
      } else if (o?.feed) {
        cls.push("feed"); title += " · booked on Airbnb/Booking.com, click to record details";
        data = ` data-fs="${o.feed.start}" data-fe="${o.feed.end}"`;
      }
      if (d === selStart || d === selEnd) cls.push("sel");
      else if (selStart && selEnd && d > selStart && d < selEnd) cls.push("in-sel");
      const price = !o && rules && d >= todayIso ? nightRate(rules, d, { checkIn: d, today: todayIso }) : null;
      if (price) title += ` · £${price}`;
      h += `<button type="button" class="${cls.join(" ")}" data-d="${d}"${data} title="${esc(title)}"><span>${i}</span>${price ? `<span class="p">£${price}</span>` : ""}</button>`;
    }
    return h + "</div></div>";
  }

  function renderCalendar() {
    const y = view.getUTCFullYear(), m = view.getUTCMonth();
    $("#acal").innerHTML = monthHTML(y, m) + monthHTML(m === 11 ? y + 1 : y, (m + 1) % 12);
    const bar = $("#sel-bar");
    bar.hidden = !selStart;
    if (selStart) {
      $("#sel-text").textContent = selEnd ? `${fmt(selStart)} → ${fmt(selEnd)} · ${nightsOf(selStart, selEnd)} night${nightsOf(selStart, selEnd) > 1 ? "s" : ""}` : `Check-in ${fmt(selStart)}. Now click the check-out day.`;
      $("#sel-book").disabled = $("#sel-block").disabled = $("#sel-price").disabled = !selEnd;
    }
  }

  const nightsFree = (a, b) => { for (let d = a; d < b; d = addDays(d, 1)) { const o = occupant(d); if (o?.b?.status === "confirmed") return false; } return true; };

  $("#acal").addEventListener("click", (e) => {
    const t = e.target.closest("button.day"); if (!t) return;
    const d = t.dataset.d;
    if (selStart && !selEnd && d > selStart) {
      if (!nightsFree(selStart, d)) { $("#sel-text").textContent = "That range overlaps a confirmed booking or block. Pick another check-out."; return; }
      selEnd = d; return renderCalendar();
    }
    if (t.dataset.id) { selStart = selEnd = null; renderCalendar(); return openEdit(bookings.find((b) => b.id === Number(t.dataset.id))); }
    if (t.dataset.fs) { selStart = selEnd = null; renderCalendar(); return openEdit({ kind: "stay", status: "confirmed", source: "airbnb", check_in: t.dataset.fs, check_out: t.dataset.fe }); }
    selStart = d; selEnd = null; renderCalendar();
  });
  $("#a-prev").addEventListener("click", () => { view.setUTCMonth(view.getUTCMonth() - 1); renderCalendar(); });
  $("#a-next").addEventListener("click", () => { view.setUTCMonth(view.getUTCMonth() + 1); renderCalendar(); });
  $("#sel-clear").addEventListener("click", () => { selStart = selEnd = null; renderCalendar(); });
  $("#sel-price").addEventListener("click", () => {
    const row = addRow("override", { from: selStart, to: addD(selEnd, -1), rate: rules ? nightRate(rules, selStart) : "", note: "" });
    selStart = selEnd = null;
    renderCalendar();
    row.scrollIntoView({ behavior: "smooth", block: "center" });
    row.querySelector("[data-f=rate]").focus({ preventScroll: true });
    const msg = $("#pricing-msg");
    msg.className = "form-msg ok";
    msg.textContent = "Set the price for those dates, then press Save prices.";
  });

  /* ---------- pricing ---------- */
  const pf = $("#pricing-form");
  const ROWS = {
    los: { box: "#los-rows", fields: [["nights", "number", "Stays of (nights) or more", 2], ["pct", "number", "% off", 0]] },
    season: { box: "#season-rows", fields: [["name", "text", "Name"], ["from", "text", "From (MM-DD)"], ["to", "text", "To (MM-DD)"], ["pct", "number", "% change (minus = cheaper)"], ["minNights", "number", "Min nights (optional)", 1]] },
    override: { box: "#override-rows", fields: [["from", "date", "First night"], ["to", "date", "Last night"], ["rate", "number", "£ per night", 1], ["minNights", "number", "Min nights (optional)", 1], ["note", "text", "Note"]] },
  };

  function addRow(kind, v = {}) {
    const spec = ROWS[kind];
    const row = document.createElement("div");
    row.className = "price-row";
    row.dataset.kind = kind;
    for (const [f, type, label, min] of spec.fields) {
      const l = document.createElement("label");
      l.textContent = label;
      const i = document.createElement("input");
      i.dataset.f = f;
      i.type = type;
      if (min !== undefined) i.min = min;
      if (type === "number") i.step = "1";
      if (kind === "season" && (f === "from" || f === "to")) { i.placeholder = "MM-DD"; i.pattern = "\\d{2}-\\d{2}"; i.maxLength = 5; }
      i.value = v[f] ?? "";
      l.append(i);
      row.append(l);
    }
    const del = document.createElement("button");
    del.type = "button"; del.className = "icon-btn row-del"; del.setAttribute("aria-label", "Remove"); del.textContent = "×";
    row.append(del);
    $(spec.box).append(row);
    return row;
  }

  pf.addEventListener("click", (e) => {
    const add = e.target.closest("[data-add]");
    if (add) addRow(add.dataset.add).querySelector("input").focus();
    const del = e.target.closest(".row-del");
    if (del) del.parentElement.remove();
  });

  function fillPricing() {
    const f = pf.elements;
    f.baseRate.value = rules.baseRate;
    f.weekendRate.value = rules.weekendRate;
    f.cleaningFee.value = rules.cleaningFee;
    f.floorRate.value = rules.floorRate || "";
    f.minNights.value = rules.minNights;
    f.lmDays.value = rules.lastMinute?.days || "";
    f.lmPct.value = rules.lastMinute?.pct || "";
    f.gapFill.checked = !!rules.gapFill;
    for (const k of Object.keys(ROWS)) $(ROWS[k].box).innerHTML = "";
    (rules.lengthDiscounts || []).forEach((x) => addRow("los", x));
    (rules.seasons || []).forEach((x) => addRow("season", x));
    (rules.overrides || []).forEach((x) => addRow("override", x));
    $("#pricing-status").textContent = rules.placeholder
      ? "Suggested starting prices, not saved yet. The website labels them as examples until you save."
      : `Saved ${rules.updatedAt || ""} UTC`;
  }

  const rowsOf = (kind) => [...$(ROWS[kind].box).children].map((row) =>
    Object.fromEntries([...row.querySelectorAll("input")].map((i) => [i.dataset.f, i.value.trim()])));

  pf.addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = pf.elements, msg = $("#pricing-msg");
    const body = {
      baseRate: f.baseRate.value, weekendRate: f.weekendRate.value, cleaningFee: f.cleaningFee.value, floorRate: f.floorRate.value,
      minNights: f.minNights.value, gapFill: f.gapFill.checked,
      lastMinute: { days: f.lmDays.value || 0, pct: f.lmPct.value || 0 },
      lengthDiscounts: rowsOf("los").filter((x) => x.nights),
      seasons: rowsOf("season").filter((x) => x.from || x.to || x.name).map((x) => ({ ...x, minNights: x.minNights || undefined })),
      overrides: rowsOf("override").filter((x) => x.from || x.rate).map((x) => ({ ...x, minNights: x.minNights || undefined })),
    };
    const r = await api("/api/admin/pricing", { method: "PUT", body });
    if (!r.ok) { msg.className = "form-msg"; msg.textContent = r.data.error || "Couldn't save."; return; }
    rules = r.data;
    fillPricing();
    renderCalendar();
    msg.className = "form-msg ok";
    msg.textContent = "Saved. The website now uses these prices.";
  });

  $("#sel-book").addEventListener("click", () => openEdit({ kind: "stay", status: "confirmed", source: "direct", check_in: selStart, check_out: selEnd }));
  $("#sel-block").addEventListener("click", () => openEdit({ kind: "block", status: "confirmed", source: "owner", check_in: selStart, check_out: selEnd }));
  $("#add-booking").addEventListener("click", () => openEdit({ kind: "stay", status: "confirmed", source: "direct", check_in: todayIso, check_out: addDays(todayIso, 2) }));
  $("#add-block").addEventListener("click", () => openEdit({ kind: "block", status: "confirmed", source: "owner", check_in: todayIso, check_out: addDays(todayIso, 1) }));

  /* ---------- monthly income ---------- */
  function renderMonthly() {
    $("#month-year").textContent = `(${year}, by check-in month)`;
    const rows = MONTHS.map(() => ({ stays: 0, nights: 0, gross: 0, fees: 0 }));
    for (const b of bookings) {
      if (!isStay(b) || !b.check_in.startsWith(String(year))) continue;
      const r = rows[Number(b.check_in.slice(5, 7)) - 1];
      r.stays++; r.nights += nightsOf(b.check_in, b.check_out); r.gross += b.gross_pence || 0; r.fees += b.fees_pence || 0;
    }
    const tot = rows.reduce((t, r) => ({ stays: t.stays + r.stays, nights: t.nights + r.nights, gross: t.gross + r.gross, fees: t.fees + r.fees }), { stays: 0, nights: 0, gross: 0, fees: 0 });
    const tr = (label, r, tag = "td") => `<tr><${tag}>${label}</${tag}><td class="num">${r.stays || "–"}</td><td class="num">${r.nights || "–"}</td><td class="num">${r.gross ? gbp(r.gross) : "–"}</td><td class="num">${r.fees ? gbp(r.fees) : "–"}</td><td class="num">${r.gross || r.fees ? gbp(r.gross - r.fees) : "–"}</td></tr>`;
    $("#monthly").innerHTML =
      '<thead><tr><th>Month</th><th class="num">Stays</th><th class="num">Nights</th><th class="num">Paid</th><th class="num">Costs</th><th class="num">Net</th></tr></thead><tbody>' +
      rows.map((r, i) => tr(MONTHS[i], r)).join("") + "</tbody><tfoot>" + tr("Total", tot) + "</tfoot>";
  }

  /* ---------- history ---------- */
  function historyRows() {
    const f = $("#filter").value, ys = String(year);
    return bookings.filter((b) => b.check_in.startsWith(ys) && (
      f === "all" ||
      (f === "stays" && isStay(b)) ||
      (f === "request" && b.status === "request") ||
      (f === "cancelled" && (b.status === "cancelled" || b.status === "declined")) ||
      (f === "block" && b.kind === "block")
    ));
  }

  function renderHistory() {
    const rows = historyRows();
    if (!rows.length) { $("#history").innerHTML = `<tbody><tr><td class="empty">Nothing recorded for ${year} yet. Use “+ Add booking”, or click dates on the calendar.</td></tr></tbody>`; return; }
    $("#history").innerHTML =
      '<thead><tr><th>Dates</th><th class="num">Nights</th><th>Guest</th><th>Via</th><th class="num">Guests</th><th class="num">Paid</th><th class="num">Costs</th><th class="num">Net</th><th>Status</th></tr></thead><tbody>' +
      rows.map((b) => {
        const src = b.kind === "block" ? "owner" : b.source;
        return `<tr data-id="${b.id}"><td>${fmtShort(b.check_in)} → ${fmt(b.check_out)}</td><td class="num">${nightsOf(b.check_in, b.check_out)}</td>
          <td>${b.kind === "block" ? '<span class="muted">Blocked</span>' : esc(b.guest_name || "–")}</td>
          <td><span class="pill ${src}">${SRC[src]}</span></td><td class="num">${esc(b.guests ?? "–")}</td>
          <td class="num">${b.kind === "block" ? "" : gbp(b.gross_pence)}</td><td class="num">${b.kind === "block" ? "" : gbp(b.fees_pence)}</td><td class="num">${b.kind === "block" ? "" : gbp(net(b))}</td>
          <td>${b.status === "confirmed" ? "Confirmed" : `<span class="pill ${b.status}">${b.status}</span>`}</td></tr>`;
      }).join("") + "</tbody>";
  }
  $("#history").addEventListener("click", (e) => { const tr = e.target.closest("tr[data-id]"); if (tr) openEdit(bookings.find((b) => b.id === Number(tr.dataset.id))); });

  /* ---------- CSV export ---------- */
  $("#export").addEventListener("click", () => {
    const cols = ["ref", "status", "kind", "source", "guest_name", "email", "phone", "guests", "check_in", "check_out", "nights", "paid_gbp", "costs_gbp", "net_gbp", "deposit_status", "notes", "created_at"];
    const cell = (v) => { let s = String(v ?? ""); if (/^[=+\-@]/.test(s)) s = "'" + s; return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    const lines = [cols.join(",")].concat(historyRows().map((b) => [
      b.ref, b.status, b.kind, b.source, b.guest_name, b.email, b.phone, b.guests, b.check_in, b.check_out, nightsOf(b.check_in, b.check_out),
      ((b.gross_pence || 0) / 100).toFixed(2), ((b.fees_pence || 0) / 100).toFixed(2), (net(b) / 100).toFixed(2), b.deposit_status, b.notes, b.created_at,
    ].map(cell).join(",")));
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([lines.join("\r\n")], { type: "text/csv" }));
    a.download = `garden-annexe-bookings-${year}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });

  /* ---------- edit dialog ---------- */
  const dlg = $("#edit"), form = $("#edit-form");
  const toBody = (b) => ({
    kind: b.kind, status: b.status, source: b.source, guest_name: b.guest_name, email: b.email, phone: b.phone, guests: b.guests,
    check_in: b.check_in, check_out: b.check_out, gross: (b.gross_pence || 0) / 100, fees: (b.fees_pence || 0) / 100, deposit_status: b.deposit_status || "", notes: b.notes,
  });
  const clashText = (d) => (d.error || "Dates clash.") + "\n\n" + (d.clashes || []).map((c) => `• ${c.kind === "block" ? "Blocked" : c.guest_name || c.ref}: ${c.check_in} → ${c.check_out}`).join("\n");

  function openEdit(b) {
    if (!b) return;
    editing = b.id ? b : null;
    const v = toBody({ gross_pence: 0, fees_pence: 0, ...b });
    for (const [k, val] of Object.entries(v)) if (form.elements[k]) form.elements[k].value = val ?? "";
    if (!editing) { form.elements.gross.value = ""; form.elements.fees.value = ""; }
    $("#edit-title").textContent = editing ? (b.kind === "block" ? "Blocked dates" : `Booking ${b.ref}`) : (b.kind === "block" ? "Block dates" : "New booking");
    $("#edit-meta").textContent = editing ? `Created ${b.created_at} UTC · last changed ${b.updated_at} UTC` : "";
    $("#edit-msg").textContent = "";
    $("#edit-delete").hidden = !editing;
    syncKind();
    dlg.showModal();
  }
  function syncKind() { form.classList.toggle("is-block", form.elements.kind.value === "block"); }
  form.elements.kind.addEventListener("change", syncKind);
  $("#edit-cancel").addEventListener("click", () => dlg.close());

  async function save(force = false) {
    const body = Object.fromEntries(new FormData(form));
    body.force = force;
    const r = editing
      ? await api(`/api/admin/bookings/${editing.id}`, { method: "PUT", body })
      : await api("/api/admin/bookings", { method: "POST", body });
    if (r.status === 409 && confirm(clashText(r.data) + "\n\nSave anyway?")) return save(true);
    if (!r.ok) { $("#edit-msg").textContent = r.data.error || "Couldn't save."; return; }
    dlg.close();
    selStart = selEnd = null;
    await load();
  }
  form.addEventListener("submit", (e) => { e.preventDefault(); save(); });

  $("#edit-delete").addEventListener("click", async () => {
    if (!editing || !confirm("Delete this record permanently? This can't be undone. (To keep it in your history, set the status to Cancelled instead.)")) return;
    const r = await api(`/api/admin/bookings/${editing.id}`, { method: "DELETE" });
    if (!r.ok) { $("#edit-msg").textContent = r.data.error || "Couldn't delete."; return; }
    dlg.close();
    await load();
  });

  boot();
})();
