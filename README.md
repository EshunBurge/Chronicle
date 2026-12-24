# Chronicle

*A life, in everything you've experienced.*

**GitHub Pages + Supabase setup: see [SUPABASE.md](SUPABASE.md).** The instructions below are for the server version on the earlier commit.

A private media journal and installable PWA for books, films, television, albums, podcasts,
games, documentaries and your own categories.

## Quick start with Docker

```bash
cp .env.example .env          # set POSTGRES_PASSWORD
docker compose up --build
```

Open http://localhost:8000. Migrations run on start.

## Local development

Needs Python 3.12+, Node 22+ and PostgreSQL 16.

```bash
createuser chronicle --pwprompt          # password: chronicle
createdb -O chronicle chronicle
createdb -O chronicle chronicle_test     # used by tests, which wipe it

cd backend
python -m venv .venv && source .venv/bin/activate
pip install -r requirements-dev.txt
cp ../.env.example .env
alembic upgrade head
uvicorn app.main:app --reload            # API on :8000, docs at /api/docs

cd ../frontend                           # second terminal
npm install
npm run dev                              # http://localhost:5173
```

The service worker (offline use, install, notifications) only runs in the production build:
`npm run build`, then open the backend at http://localhost:8000.

## Tests

```bash
cd backend && pytest                     # API, auth, permissions, statistics, jobs
cd frontend && npm test                  # offline queue, components, logging workflow
cd frontend && npm run build && cd .. && \
  python e2e/run.py                      # browser run; needs `pip install playwright && playwright install chromium`
```

## Configuration

All settings are environment variables; see `.env.example`.

| Feature | Needs | Without it |
| --- | --- | --- |
| Book search (Open Library), albums (MusicBrainz), podcasts (Apple) | nothing | n/a |
| Films, TV, documentaries | `TMDB_API_KEY` | add by hand; the app says why |
| Games | `IGDB_CLIENT_ID`, `IGDB_CLIENT_SECRET` | add by hand |
| Password reset email | `RESEND_API_KEY` or `SMTP_*` | the link is hidden; reset with `python -m app.admin reset-link EMAIL` |
| Push reminders | `VAPID_*` and the jobs process | switches are hidden |

Follow each source's terms. TMDB requires its attribution notice and logo in a public
deployment (the notice is shown; add the logo from their brand page). TMDB and IGDB restrict
commercial use.

## Design decisions

- **Work and experience are separate.** `media_items` is the thing; `media_experiences` is each
  time you spent with it. Rewatching adds a row.
- **Media is per account,** so one person's entries or edits can never appear in another's library.
- **Ratings** are stored out of 10 and shown as 5 stars, 10 points or not at all.
- Some suggested tables are folded into others: favorite and rating are columns on an
  experience, metadata is a JSON column on the media item, calendar events are derived, and the
  sync queue lives in the browser.
- **Sessions** are random tokens in HttpOnly cookies, stored hashed. `/api/auth/refresh` rotates them.

## Offline and sync

The app shell is precached. Data you have viewed is kept in IndexedDB and cleared on sign-out.
Writes made offline queue on the device and send on reconnect (with Background Sync as a nudge
where the browser supports it). Creates use client ids so retries do not duplicate. Edits carry
a version; if the record changed elsewhere, Settings shows both and you choose, or keep both.

Offline limits: pages you never opened are unavailable, search needs a connection, images are
only as cached as the browser keeps them, and queued new items appear in lists after syncing.

## Privacy and security

Argon2 password hashing; per-request ownership checks; rich text sanitized on the server; a
custom header plus Origin check against CSRF; a content security policy; rate limits on auth
and search; no request bodies in logs. Nothing is public unless the profile is switched on, and
then only collections and reviews marked public. Reflections and the journal are never public.
Users can export JSON or CSV and permanently delete their account.

Writing is **not** end-to-end or field-level encrypted: whoever runs the server or holds a
database backup can read it. Use disk encryption and protect backups.

This has had automated tests but no independent security review.

## Deployment

For the quickest hosted launch, follow [LAUNCH.md](LAUNCH.md). To run it on your own server:

1. Put a TLS reverse proxy (Caddy, nginx, a platform load balancer) in front of port 8000.
   It must pass the original `Host` header.
2. Set `ENVIRONMENT=production`, `APP_URL` and `ALLOWED_ORIGINS` to your HTTPS address.
3. Set `FORWARDED_ALLOW_IPS` to the proxy's address so rate limits see real client IPs.
4. `docker compose up -d --build`

### Backups

```bash
docker compose exec -T db pg_dump -U chronicle -Fc chronicle > chronicle-$(date +%F).dump
# uploaded images are in the database dump (unless you set IMAGE_STORAGE=disk)
# restore
docker compose exec -T db pg_restore -U chronicle -d chronicle --clean < chronicle-DATE.dump
```

Schedule these with cron and test a restore now and then.

## Layout

```
backend/app/       models, schemas, routers, providers, jobs
backend/alembic/   migrations
backend/tests/
frontend/src/      pages, components, lib (api, offline queue, cache), sw.ts
e2e/run.py
```
