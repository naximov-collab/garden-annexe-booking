# The Garden Annexe: direct-booking site with an owner dashboard

**Live at [caterhamannexe.co.uk](https://caterhamannexe.co.uk).**

Ivan built this direct-booking site with Grok Build / Grok Bot agents and Claude. **It went from first commit to live in a day** (20 November 2026); the pricing engine shipped on 24 November.

A garden annexe is let as a short stay through Airbnb and Booking.com. Ivan built a direct-booking site so guests can book without platform fees, and so pricing, blocking and income can be run from one dashboard instead of three extranets.

<p align="center">
  <img src="docs/screenshots/home-desktop.png" width="70%" alt="caterhamannexe.co.uk, desktop" />
  <img src="docs/screenshots/home-phone.png" width="22%" alt="caterhamannexe.co.uk, phone" />
</p>

## What it does
- **Fast public site.** It is static HTML, CSS and vanilla JS, with no framework and no build step. The first screen is about 60 KB on a phone, and images are AVIF/WebP. Search engines see VacationRental JSON-LD.
- **Live availability.** The site merges the Airbnb and Booking.com iCal feeds (cached for 15 minutes) with the host's own blocks. It also publishes its own `.ics` feed back to the platforms, so no dates are double-booked.
- **One pricing engine for browser and server** (`public/js/pricing.js`).
  - It covers weekday and weekend rates, seasons, fixed prices for set dates, minimum stays, and last-minute and longer-stay discounts.
  - The server re-prices every request, so the browser can never set its own price.
- **Owner dashboard (`/admin/`).**
  - Login: a signed HttpOnly session, and five failed attempts lock it for 15 minutes.
  - Calendar blocking and bookings from every channel, with fees and costs.
  - Booking requests: accept or decline.
  - Occupancy and income by month, with CSV export for the accounts.
- **Payments ready but switched off.** Stripe deposit holds, checkout and a signature-verified webhook are written but stay inert until keys are added. The site never pretends a booking went through.
- **Redirect Worker** sends the www, .com and .uk variants to the main domain with a 301.

## Architecture

```mermaid
flowchart LR
  G[Guest browser] --> P[Cloudflare Pages<br/>static site]
  G -->|/api/*| F[Pages Functions]
  F --> D1[(D1<br/>bookings, blocks, prices)]
  F --> IC[Airbnb + Booking.com<br/>iCal feeds]
  F --> ICS["calendar.ics feed<br/>back to platforms"]
  O[Owner] -->|session cookie| ADM["/admin dashboard"] --> F
  F -. "inert until keys" .-> S[Stripe]
  R[redirect Worker] --> P
```

**Stack:** HTML, CSS, vanilla JavaScript, Cloudflare Pages and Pages Functions, D1 (SQL migrations in `migrations/`), Wrangler.

## How it was built
- **8 commits between 20 and 24 November 2026.** Claude is credited as co-author on all 8. I directed the build and made the design, pricing and content decisions; an AI coding agent did the implementation.
- It is small on purpose: about 1,400 lines of JS across the site, the API and the dashboard. There are no automated tests yet; that is the next step.
- `docs/OWNER-GUIDE.md` is the running guide: how to preview, set secrets, use the dashboard and deploy.

## Running it locally
```bash
npx wrangler pages dev public     # http://localhost:8788
```

## Privacy
- The domain list and the database ID are removed.
- Secrets (the admin password, the session secret, Stripe keys and the iCal URLs) are Wrangler secrets and were never committed.
- The guest guide, with access codes and the full address, is git-ignored and was never in the repo.
