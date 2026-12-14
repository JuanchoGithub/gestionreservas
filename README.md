# GestionReservas

Deployed at **https://gestionreservas.vercel.app** (Vercel + Turso, sync triggered by GitHub Actions).

Two-way availability sync between **Airbnb** and **Booking.com**, built on private iCal exports — the only integration both platforms offer individual hosts.

It polls both feeds every 5 minutes, removes the blocks each platform mirrored from the other, publishes two clean read-only feeds back to them, and alerts you the moment a reservation lands or two bookings collide.

- **Fast polling** — 5 minutes instead of the platforms' multi-hour refresh.
- **Echo-loop proof** — mirrored blocks are detected and never re-published.
- **Checkout-day safe** — blocks use `[check-in, check-out)`; the checkout day stays bookable.
- **Instant alerts** — new reservations, double bookings, cancellations, feed failures (Telegram, plus structured logs).
- **Real dashboard** — colour-coded calendar, manual blocks, feed health, sync history, token rotation, echo review.
- **Cheap to run** — Vercel + Turso free tier, or a €4 VPS with a local SQLite file.

---

## How it works

```
Airbnb export ──┐                        ┌──► /api/ical/<token>/booking.ics ──► Booking.com
                ├─► ingest ─► normalise ─┤
Booking export ─┘   (echo filter,        └──► /api/ical/<token>/airbnb.ics  ──► Airbnb
                     conflict check)
```

1. **Ingest.** Both private `.ics` URLs are fetched with retries, a timeout, and an SSRF guard.
2. **Normalise.** Parsed into calendar dates (`YYYY-MM-DD`) with an exclusive end date. No timezone coercion of `VALUE=DATE` values — the bug that silently shifts every block by a day on a UTC server.
3. **De-duplicate.** Blocks that each platform re-exported from the other are stored as `isEcho` and excluded from everything downstream.
4. **Publish.** `/api/ical/<token>/airbnb.ics` contains **only** Booking.com reservations + host blocks; `/api/ical/<token>/booking.ics` contains **only** Airbnb reservations + host blocks. Guest names are never published.
5. **Detect & alert.** Overlaps between native bookings are persisted and alerted; dates reopen when an event disappears upstream.

### Echo loops, in plain terms

Booking.com re-exports blocks it imported from Airbnb, and vice versa. Without filtering, each service would bounce those blocks back forever. Detection is layered, most-certain first:

| Layer | Evidence | Result |
| --- | --- | --- |
| 1 | UID ends in `@<ICS_DOMAIN>` or starts with `gr-<uuid>` | certain echo |
| 2 | `DESCRIPTION` contains `gestionreservas-sync:<id>` | certain echo |
| 3 | Summary names the other platform (`Airbnb (Not available)`) **and** the exact date range exists there | echo |
| 4 | Generic `CLOSED / Not available` block that exactly mirrors an existing block seen earlier | echo |
| 5 | You mark it manually in **Mirrored blocks** | wins over every heuristic |

A manual decision (`manual-override`) is never overwritten by later syncs. Exact same dates on both platforms with neither marker nor platform name is left as a real conflict rather than hidden.

### Cancellations and outages

- A failed fetch **never** reopens dates.
- An event missing from one successful sync is counted; after `CANCEL_AFTER_MISSES` (default 2) it is cancelled and the dates reopen.
- Upstream `STATUS:CANCELLED` cancels immediately.
- A reservation that reappears is restored and counted as new.

---

## Quick start (local, zero services)

Requires Node 22+.

```bash
npm install
cp .env.example .env.local     # set ADMIN_PASSWORD, AUTH_SECRET, CRON_SECRET
npm run db:setup               # applies migrations to the embedded database
npm run dev
```

Open <http://localhost:3000> and sign in with `ADMIN_PASSWORD` (`admin` in dev if unset).

Create a property from the dashboard, paste your two private export URLs, then use the generated feed URLs.

### Try it with fake feeds

```bash
npm run feed-server            # terminal 1: fixtures on http://localhost:4010
npm run seed -- --fixtures     # stop `npm run dev` first: the embedded DB is single-process
npm run dev
```

The fixtures include a genuine Airbnb booking that Booking.com mirrors, a genuine Booking.com booking that Airbnb mirrors, and a second Booking reservation.

> The local database is a SQLite file (`local.db`), created by `npm run db:setup` and ignored by git.

---

## Configuration

All variables are optional locally; required ones fail loudly in production.

| Variable | Purpose |
| --- | --- |
| `GR_TURSO_URL` | `libsql://…` URL of the Turso database. Empty = local SQLite file. |
| `GR_TURSO_TOKEN` | Turso database token (`turso db tokens create <db>`). |
| `ALLOW_EMBEDDED_DB` | `true` allows the local SQLite file in a production build. Single VPS only. |
| `ADMIN_PASSWORD` | Dashboard password. |
| `AUTH_SECRET` | Signs session cookies. `openssl rand -base64 32`. |
| `CRON_SECRET` | Bearer token for `/api/cron/sync`. Actions or Vercel Cron send it automatically. |
| `ICS_DOMAIN` | Domain embedded in published UIDs. **Never change it after importing** or platforms see new events. |
| `APP_URL` | Public origin, used in notifications and as URL fallback. |
| `CANCEL_AFTER_MISSES` | Successful syncs without the event before cancelling (default `2`). |
| `ALERT_AFTER_FAILURES` | Consecutive failures before alerting (default `2`). |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` | Optional instant alerts. Without them, alerts go to the server log. |
| `ALLOW_PRIVATE_FEED_HOSTS` | Allow localhost/private feed URLs (auto in dev). |

---

## Deploy

### Vercel + Turso (recommended)

1. Create a database at [dashboard.turso.tech](https://dashboard.turso.tech) (or `turso db create gestionreservas`) and create a token for it (`turso db tokens create gestionreservas`). Keep the `libsql://` URL and the token.
2. Import the repo into Vercel and set the environment variables above, including `GR_TURSO_URL` and `GR_TURSO_TOKEN`.
3. Apply migrations from your machine:
   ```bash
   GR_TURSO_URL="libsql://…" GR_TURSO_TOKEN="…" npm run db:setup
   ```
4. Deploy with `vercel --prod` or the Git integration.
5. Trigger the sync every 5 minutes. Hobby accounts cannot use Vercel Cron for that interval, so this repo ships with a GitHub Actions schedule (`.github/workflows/sync.yml`). Add `APP_URL` and `CRON_SECRET` as repository secrets and enable Actions. On Pro you can instead add a `crons` entry to `vercel.json`; Vercel injects `Authorization: Bearer $CRON_SECRET` for its own crons.
6. Add a property and paste the two feed URLs into the platforms.

> GitHub throttles scheduled workflows to roughly every 5 minutes and disables them after ~60 days of repository inactivity. An external scheduler such as cron-job.org (free, 5-minute interval) can call the same endpoint.

### Single VPS (no external database)

```bash
npm ci
npm run build
ALLOW_EMBEDDED_DB=true npm run db:setup
ALLOW_EMBEDDED_DB=true npm start      # keep it alive with systemd/pm2
```

Trigger the sync over HTTP so only one process touches the database:

```bash
# systemd timer or crontab, every 5 minutes
curl -fsS -H "Authorization: Bearer $CRON_SECRET" https://your-host/api/cron/sync
```

Booking.com only imports feeds served over HTTPS with a valid certificate, so terminate TLS in front of the app (Caddy, nginx, Cloudflare Tunnel).

### Where each URL goes

| Generated feed | Paste into | Contains |
| --- | --- | --- |
| `/api/ical/<token>/airbnb.ics` | Airbnb → Calendar → Availability → Connect calendars → Import | Booking.com reservations + host blocks |
| `/api/ical/<token>/booking.ics` | Booking.com Extranet → Rates & Availability → Sync calendars → Import | Airbnb reservations + host blocks |

Never import a platform's own feed back into itself.

---

## Telegram alerts

1. Talk to [@BotFather](https://t.me/botfather) → `/newbot` → copy the token.
2. Send any message to your new bot, then open `https://api.telegram.org/bot<TOKEN>/getUpdates` and copy `chat.id`.
3. Set `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID`, redeploy.

You get alerts for: new reservations, double bookings, dates reopened by a cancellation, repeated sync failures, and recovery afterwards. Repeated identical alerts inside one run are throttled.

---

## Dashboard

- **Calendar** — month view, bars span check-in → check-out, colour-coded by source; occupancy for the month.
- **Manual blocks** — maintenance or personal stays, published to both platforms.
- **Export feeds** — copy-ready URLs and one-click token rotation (old URLs 404 immediately).
- **Upstream feeds** — edit URLs, timezone, pause syncing.
- **Sync activity** — last fetches, event counts, errors.
- **Mirrored blocks** — echo review with a host override.
- **Double bookings** — persisted conflicts with both ranges; resolved automatically once the overlap disappears.

---

## HTTP endpoints

| Endpoint | Auth | Notes |
| --- | --- | --- |
| `GET /api/ical/<token>/<airbnb\|booking>.ics` | secret URL | `text/calendar`, ETag/304, `no-store` (rotation is immediate), `noindex`. |
| `GET\|POST /api/cron/sync` | `Authorization: Bearer $CRON_SECRET` (or `?secret=`) | Returns the run summary JSON. Overlapping runs are skipped atomically. |
| `GET /api/health` | public | Database check, last run status and staleness (>30 min). |

---

## Data model

| Table | Purpose |
| --- | --- |
| `properties` | Name, timezone, the two import URLs, feed token, paused flag. |
| `events` | Canonical blocks: source (`airbnb`/`booking`/`manual`), UID, `[start_date, end_date)`, status, echo flag/reason, miss counter. |
| `sync_logs` | Per property/source audit trail: duration, events seen, new events, errors. |
| `sync_runs` | One row per cron run; a partial unique index prevents concurrent runs. |
| `conflicts` | Detected overlaps, with resolution timestamp. |

`events` has a unique index on `(property_id, source, external_uid)` and indexes on dates/status. Migrations live in `drizzle/`.

---

## Development

```bash
npm test           # unit + end-to-end sync tests (in-memory libSQL, no services)
npm run typecheck
npm run build
npm run db:generate  # after editing src/lib/db/schema.ts
npm run db:studio
```

Tests cover: date boundaries and leap years, ICS parsing (all-day, TZID, UTC, folding, escaping, DURATION, cancellations), generation round-trips, echo heuristics, the full two-feed sync, conflict detection/resolution, miss-threshold cancellations, broken upstreams, and marker-based echo suppression.

---

## Limits worth knowing

- **The platforms refresh slowly.** Our polling is 5 minutes, but Airbnb and Booking.com fetch imported calendars on their own schedule (often every 1–3 hours). That gap cannot be removed without partner API access; instant alerts let you intervene.
- **No official APIs.** This uses the private iCal exports each host can generate. It does not scrape, log in, or modify anything on the platforms. Feeds are read-only by design.
- **Single host, single instance.** One admin password, no multi-tenancy. Run one app instance per database (the sync mutex is per database, not per process).
- **Echo heuristics can be wrong.** Exact-range mirrored blocks are flagged automatically; review them in **Mirrored blocks** and override when needed.
- **UID stability.** `ICS_DOMAIN` and event IDs form the published UIDs. Do not change `ICS_DOMAIN` after importing the feeds.
- **Expiring upstream URLs.** Airbnb/Booking export links can be regenerated by the platform; update them in the property settings when they stop working (the dashboard flags repeated failures).

---

## License

Private project. Add a license before distributing.
