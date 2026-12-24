# Launch Chronicle

About 20 to 30 minutes. You need GitHub, Neon (database) and Render (web app) accounts.

## 1. Put the code on GitHub

Unzip, create an empty **private** repository named `chronicle` on github.com, then in the unzipped folder:

```bash
git init -b main
git add .
git commit -m "Chronicle"
git remote add origin https://github.com/YOUR-NAME/chronicle.git
git push -u origin main
```

## 2. Create the database (neon.com)

New project, region **US East**. Copy the connection string (it starts with `postgresql://`).
Keep it secret.

## 3. Deploy (render.com)

**New > Blueprint**, pick the repository, and fill in:

| Setting | Value |
| --- | --- |
| `DATABASE_URL` | the Neon connection string |
| `SIGNUP_CODE` | a word only your testers get; leave empty to let anyone sign up |
| `CONTACT_EMAIL` | an address you are happy to show publicly on the privacy page |
| `TMDB_API_KEY` | optional, from themoviedb.org/settings/api, for films and TV |

The first build takes several minutes. Tables are created automatically.

## 4. Check it on your phone

- [ ] Create your account with the invite code
- [ ] Log a book from search, then something by hand
- [ ] Write a reflection
- [ ] Add to Home Screen (iPhone: Share; Android: Install app)
- [ ] Airplane mode: log something, reconnect, see it sync
- [ ] Settings > Export JSON
- [ ] Read the privacy page and make sure it is true for you

## Know before you share it

- **Free Render sleeps** after 15 idle minutes, so the next visit takes about a minute. Render says
  free instances are not for production; change `plan` to `starter` (paid) for real users.
- **Free Neon** holds 1 GB and keeps only a few hours of restore history. Download a backup weekly:
  `pg_dump -Fc "$DATABASE_URL" > chronicle.dump`
- **Forgot-password is hidden** until email is set up (`RESEND_API_KEY` plus `SMTP_FROM` on a domain
  you have verified with Resend). Until then, make a link yourself from your computer, in `backend/`:
  `DATABASE_URL="..." APP_URL="https://your-app.onrender.com" python -m app.admin reset-link them@example.com`
  Confirm who is asking before you send it.
- **Push reminders** stay off; they need VAPID keys and a second, always-running process.
- You can read what users write if you open the database. Don't, and say so if asked.
- To undo a bad release, use **Rollback** in Render.
