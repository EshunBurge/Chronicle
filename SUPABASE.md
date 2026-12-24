# Run Chronicle on GitHub Pages + Supabase

## 1. Supabase
1. Create a free project at supabase.com.
2. **SQL Editor**: paste all of `supabase/schema.sql` and press Run.
3. **Authentication > URL Configuration**: set Site URL to `https://eshunburge.github.io/Chronicle/`
   and add `https://eshunburge.github.io/Chronicle/**` under Redirect URLs.
4. **Authentication > Sign In / Providers > Email**: set the minimum password length to 10.
5. Copy the Project URL and the **publishable** (or `anon`) key. Never use the `service_role` or secret key.

## 2. GitHub (this repository)
1. **Settings > Secrets and variables > Actions > Variables**: add `SUPABASE_URL` and `SUPABASE_ANON_KEY`
   (and optionally `CONTACT_EMAIL`, shown publicly on the privacy page).
2. **Settings > Pages > Source**: choose **GitHub Actions**.
3. **Actions > Publish to GitHub Pages > Run workflow**.

## What is different from the server version
- Search covers books, albums and podcasts. Films, TV and games are added by hand (their search needs a secret key).
- Discover shows books only.
- No push notifications and no invite code. To stop new sign-ups, turn off "Allow new users to sign up" in Supabase.
- "Delete my data" removes everything in Chronicle. The login itself stays; remove it under Authentication > Users.
- The old `backend/` folder is no longer used by this site. It is kept for the Render route.

## Test the privacy rules
`supabase/test/run.sh` (needs PostgreSQL and PostgREST).
