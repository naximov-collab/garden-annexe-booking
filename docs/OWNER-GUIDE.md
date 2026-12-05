# The Garden Annexe: direct booking website

A lightweight, SEO-friendly site for taking direct bookings for The Garden Annexe, Caterham. It is hosted on **Cloudflare Pages (free tier)**.

- Static HTML, CSS and vanilla JS. No framework and no build step. The first screen is about 60 KB on a phone and 120 KB on desktop, and all images are AVIF/WebP with responsive sizes.
- An availability calendar with same-day turnover, a minimum stay, and live prices from `config.json`.
- A request-to-book form. **It is off until you switch it on**, and until then it never pretends a booking went through.
- Stripe security-deposit and payment code is **written but inert**. Nothing connects to Stripe until you add keys.

## Preview locally

```powershell
wrangler pages dev public
```

Then open http://localhost:8788.

## Look and branding

- **Design: "Blush".** Pink and teal taken from the bedroom and the shower-room tiles, with a centred title above a framed, rounded photo. All colours are tokens at the top of `public/css/site.css`.
- **Sign:** an owl with a rose (`public/img/sign.svg`), used in the header of every page.
- **Favicon:** the owl on its own (`public/favicon.svg`).

## Layout

```
public/                 ← everything served as static files
  index.html            home: gallery, calendar, booking request, FAQ, JSON-LD (VacationRental)
  config.json           ⚠ prices, deposit, times, contact. Edit this, not the code
  data/availability.json  SAMPLE booked dates, used until the real calendar is connected
  terms/ privacy/       DRAFT legal pages with [TODO]s
  deposit/              landing page after Stripe Checkout
  admin/                owner dashboard (login, calendar, bookings, income)
  css/site.css, js/site.js, img/* (photos + sign.svg), favicon.svg, _headers, robots.txt, sitemap.xml
functions/              Cloudflare Pages Functions (the /api/* endpoints)
  api/availability.js   live calendar from your Airbnb + Booking.com iCal links (cached 15 min)
  api/booking-request.js  validates, re-checks dates, emails you the request
  api/deposit/[action].js Stripe deposit: setup / hold / release / capture (inert)
  api/checkout.js       Stripe payment link for an accepted stay (inert)
  api/stripe-webhook.js signature-verified webhook receiver (inert)
  api/calendar.ics.js   your bookings + blocks as an iCal feed for Airbnb/Booking.com
  api/admin/*           owner dashboard API (login, bookings), behind the session cookie
migrations/             D1 database schema
redirect-worker/        301s www/.com/.uk to caterhamannexe.co.uk
```

`Photos/` and the guest-guide PDF are **git-ignored on purpose**. The PDF contains the lockbox code, Wi-Fi password and full address. The web-sized photos in `public/img/` were made from the originals.

## Owner dashboard (`/admin/`)

Log in at **https://caterhamannexe.co.uk/admin/** with your owner password. From there you can:
- **Block dates.** Click a date on the calendar, then the check-out day, then choose **Block**. Blocked dates disappear from the public calendar straight away.
- **Record bookings** from any channel (direct, Airbnb, Booking.com, other) with guest details, the amount paid, costs (platform fees, cleaning) and deposit status. Dates that come from your Airbnb/Booking.com calendar feeds have a red outline. Click one to record who stayed and what they paid.
- **Handle booking requests** from the website: Accept, Decline or Open.
- **Set prices:** weekday and weekend rates, cleaning fee, a price floor, minimum stay, last-minute and longer-stay discounts, yearly seasons, and fixed prices for specific dates (select dates on the calendar and press **Set price**). The website, quotes and server all use the same engine (`public/js/pricing.js`), and the server re-prices every request, so the browser can never set its own price.
- **See booking history and income:** stays, nights, occupancy, average per night, paid, costs and net for any year, a month-by-month table, and **Export CSV** for your accounts.

Data lives in the free Cloudflare D1 database `annexe` (5 GB free). The login is a single password (secret `ADMIN_PASSWORD`) with a signed, HttpOnly session cookie (secret `SESSION_SECRET`). Five wrong attempts lock login for 15 minutes.

To set or change your password (Wrangler asks you to type it, so it never appears on screen):

```powershell
wrangler pages secret put ADMIN_PASSWORD --project-name garden-annexe
```

### Stopping double bookings
Give Airbnb and Booking.com this site's calendar feed so they block the dates you take directly or block here:
- Airbnb → Calendar → Availability → Connect calendars → Import: `https://caterhamannexe.co.uk/api/calendar.ics?for=airbnb`
- Booking.com → Rates & availability → Sync calendars → Import: `https://caterhamannexe.co.uk/api/calendar.ics?for=booking`

Then add their export links as the `ICAL_URLS` secret, so this site and the dashboard see their bookings.

### Domains
`caterhamannexe.co.uk` is the main address (Pages custom domain). `www.`, `caterhamannexe.com` and `caterhamannexe.uk` are sent to it with a 301 redirect by the tiny Worker in `redirect-worker/` (deploy it with `cd redirect-worker; wrangler deploy`).

## Before launch: placeholders to replace

All of these are in `public/config.json` unless noted otherwise:
- `nightlyRate`, `weekendNightlyRate`, `cleaningFee`. Then set `placeholderPrices` to `false` to remove the "Example prices" tag.
- `deposit.amount`, `minNights`, `checkInTime`, `checkOutTime`. The check-in and check-out times also appear in the JSON-LD in `index.html` and in `terms/`.
- `contact.email` and `contact.whatsapp`. Use your own details, not the agency's. The contact links stay hidden while these are blank.
- Every `[TODO]` in `terms/` and `privacy/`, especially the cancellation policy.
- Location: the site deliberately shows only **"Caterham Valley, Surrey"**. The house number and lockbox details are sent after booking.

## Deploy to Cloudflare Pages

Either connect this GitHub repo in **Workers & Pages → Create → Pages → Connect to Git** (framework: *None*, build command: *empty*, output directory: `public`), or deploy from your machine:

```powershell
wrangler pages deploy
```

Every push to `main` then redeploys automatically.

## Switching features on (in order)

1. **Live calendar.** In Airbnb and Booking.com, copy each listing's *export calendar* (.ics) link. Add them as a secret named `ICAL_URLS`, comma-separated. The calendar then shows real availability.
2. **Booking request emails.** Set `NOTIFY_TO` (your inbox) and `NOTIFY_FROM` (an address on your domain), then choose a sender:
   - **Resend.** This is a separate third-party account, not part of Cloudflare, but its free plan is enough. Verify your domain with Resend and add the secret `RESEND_API_KEY`. It works on Pages without any binding.
   - **Cloudflare Email Routing `send_email` binding.** This is Cloudflare-native, but Pages support for it is uncertain: local `wrangler pages dev` silently ignored the binding. If you try it, uncomment the `[[send_email]]` block in `wrangler.toml`.

   Then set `BOOKINGS_LIVE = "true"`.
   - **Avoiding double bookings:** when you accept a direct booking, block those dates on Airbnb and Booking.com. Later the site can publish its own .ics feed for them to import, which needs a free D1 database to store confirmed bookings.
   - If spam becomes a problem, add Cloudflare Turnstile, which is free.
3. **Stripe (test mode first).** Add the secrets `STRIPE_SECRET_KEY` (sk_test_…), `STRIPE_WEBHOOK_SECRET` and `ADMIN_TOKEN` (32+ random characters). Then set `deposit.enabled` and/or `payments.enabled` to `true` in `config.json`.

### How the security deposit works

Stripe card holds expire after about **7 days** (check Stripe's current docs), so the deposit can't be held from the moment of booking. Instead:

1. **At booking:** you call `POST /api/deposit/setup`, which returns a Stripe Checkout link. Send it to the guest. It **saves their card** and charges nothing.
2. **About a day before check-in:** `POST /api/deposit/hold` (owner only) places a hold for `deposit.amount`.
3. **After check-out:** `POST /api/deposit/release` cancels the hold, so the guest pays nothing. If there is damage, `POST /api/deposit/capture` with an amount takes up to the held sum.

All deposit and checkout calls are owner-only and need the header `Authorization: Bearer <ADMIN_TOKEN>`. You can also do steps 2 and 3 by hand in the Stripe dashboard.

## Cloudflare free-tier fit

Limits as of late 2026. Check Cloudflare's pricing page for current numbers.

| Resource | Free allowance | This site |
|---|---|---|
| Static requests (pages, images, CSS) | Unlimited | All page views |
| Functions requests (`/api/*`) | 100,000 a day | About 1 per visit, and iCal fetches are cached 15 min |
| Functions CPU | 10 ms per request | Simple JSON and fetch calls, well under |
| File size / file count | 25 MiB / 20,000 files | Largest image about 280 KB, about 90 files |
| Builds | 500 a month | No build step |
| Email Routing, Turnstile, D1 (later) | Free | Free |
| Resend (optional, for request emails) | 3,000 emails a month | A handful a week |

No paid add-ons are used.
