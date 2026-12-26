# Moving the Kintriva API to Heroku

The repo is already set up for Heroku: the root `Procfile` runs `npm run start --workspace backend`,
`heroku-postbuild` builds the backend, Node is pinned to 24, the server listens on `PORT`, trusts the
proxy for secure cookies, and keeps WebSockets alive with a ping.

## Before the switch

1. **Create the app** on a paid dyno (Eco or Basic). Free-style sleeping breaks reminders and auto-finalize.
   Run exactly **one** web dyno: the reminders and finalize timers run inside it, and two dynos would
   send everything twice.
2. **Config vars**: copy every variable from Render (Settings, Environment), especially:
   - `MONGODB_URI`, `JWT_SECRET` (the same value keeps everyone signed in), `NODE_ENV=production`
   - `FRONTEND_URL`, `CORS_ORIGIN` (the Vercel address), `BRAND_NAME=Kintriva`
   - `TRUST_PROXY=2`. The website passes API calls through Vercel, so two proxies (Vercel, then
     Heroku's router) sit in front of the server. Without it, every visitor is counted as Vercel's
     address and the rate limits start refusing everyone at once.
   - `COOKIE_DOMAIN` must be absent. `COOKIE_SAMESITE` can be removed (the default, `lax`, is now right,
     because sign-in cookies belong to the website's own address); `none` still works.
   - `PUBLIC_API_URL` = the new Heroku address (for example `https://kintriva-api.herokuapp.com`)
   - Email: `BREVO_API_KEY` and `EMAIL_FROM` (without them no verification, reset or certificate email goes out)
   - Uploads: all five `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`, `R2_PUBLIC_BASE_URL`.
     Heroku wipes the disk on every restart (at least once a day), so without R2 every uploaded logo,
     cover and certificate artwork disappears.
   - Google sign-in, payments, AI (`GEMINI_API_KEY`) as on Render.
   - Error alerts (optional): `SENTRY_DSN` from a free Sentry project. Sentry emails you the first time each error happens.
   - `DISABLE_BACKGROUND_JOBS` must be absent or `false` on Heroku.
   - Optional, smaller and faster builds: `NPM_CONFIG_WORKSPACE=backend` installs only the backend.
3. **MongoDB Atlas**: Network Access must allow Heroku. Heroku has no fixed addresses, so this means
   `0.0.0.0/0` with a strong database password.
4. **Google sign-in**: Google returns people to the website (`https://kintriva.vercel.app/oauth/google/callback`),
   which must stay listed in Google Cloud Console and in `GOOGLE_REDIRECT_URI`.
5. **Payments**: point the Flutterwave webhook to the Heroku address.

## The switch

1. Deploy, then open `https://<heroku-app>/health`. It must answer before anything else changes.
2. In Vercel, set `NEXT_PUBLIC_API_URL` to the Heroku address and redeploy the website. The address is
   built into the site, so a redeploy is required.
3. Turn off background jobs on Render (`DISABLE_BACKGROUND_JOBS=true`) or suspend the Render service,
   so only Heroku sends reminders and finalizes attendance.
4. Sign in, open an event, scan a pass, upload a picture and check it still shows after `heroku restart`.

## After the switch

- Keep Render suspended for a week as a fallback, then delete it.
- Back up the database regularly (`npm run backup --workspace backend`); a free Atlas cluster has no backups.
