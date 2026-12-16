# Kintriva API on Render

The root Render Blueprint defines an **isolated staging service**, not a production cutover. It does not create or connect a MongoDB database. Do not use the live database for this staging service: startup seeds and background jobs perform writes and can overlap with Azure, sending notifications or processing payments.

## Before creating the service

- Commit the intended backend changes, root lockfile, and Blueprint to a branch available to Render. Render builds a Git commit, not uncommitted local changes. Review the working tree; do not commit unrelated changes or secrets.
- Provision a separate MongoDB database and database credentials. Permit the Render service to connect according to MongoDB Atlas networking and security requirements. Enter its connection string only in Render's secret prompt, never in Git or chat.
- In Render, create a Blueprint from the repository and the intended branch. Review the service name, region, and free plan before creation. The free instance can spin down and has an ephemeral filesystem; it is for staging, not reliable scheduled jobs or durable uploads.
- The Blueprint sets the known Vercel test origin in `FRONTEND_URL` and `CORS_ORIGIN`, enables cross-site cookies, generates a new JWT secret, and derives `PUBLIC_API_URL` from Render's service URL. Change the origins if using a different staging frontend. A new JWT secret signs out existing sessions; don't change production secrets without a cutover plan.
- The Blueprint sets `DISABLE_BACKGROUND_JOBS=true`. This disables the jobs and startup maintenance in the server's listen callback, including admin bootstrap and payment reconciliation. Institution seeding still runs on startup, and HTTP requests and webhooks can still write data. This switch is not read-only mode or a substitute for an isolated staging database.
- Auto-deploy is off. Deploy manually after reviewing each commit. Render's deployment runs the code in its selected branch, which may differ from the current local working tree.

## Optional integrations

Configure staging-only credentials in Render as needed: `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM`; all five `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`, `R2_PUBLIC_BASE_URL` for durable uploads; and Google OAuth credentials and approved frontend callback URLs. Payments, AI and push notifications have additional credentials in `src/config.ts`. Avoid production payment credentials, webhooks, and real recipient data during staging.

Without fully configured R2, uploads go to local disk and may disappear on restart or deploy. Existing assets stored only on Azure also require a planned migration. Configure email before expecting verification or reset emails. Don't expose secrets in public environment variables or client-side code.

## Verify before switching the frontend

1. Check Render logs, `GET /health`, and `GET /api/auth/session`. The API must connect to the isolated database and start successfully.
2. Verify browser CORS, registration, login and cross-site cookies against a separate staging frontend built with the Render URL as `NEXT_PUBLIC_API_URL`. `NEXT_PUBLIC_*` values are embedded at build time. Test OAuth, email, uploads, group chat/WebSockets, and mobile as applicable. Cross-site cookies may still be restricted by browser privacy settings.
3. Keep the existing Vercel project pointing to Azure until the isolated environment is accepted. If a separate frontend is needed, create a Vercel preview project and set `NEXT_PUBLIC_NOINDEX=1`.
4. Production cutover requires an explicit database and asset migration or coordinated access to existing data, a single owner for scheduled jobs, payment webhook and OAuth callback changes, production secrets, monitoring, backups and a rollback plan. Don't point two active backends at the live database without first assessing their background jobs and side effects.
5. Before enabling jobs on Render, stop the old job owner and set `DISABLE_BACKGROUND_JOBS=false` on exactly one running instance. Free services can spin down and are unsuitable for reliable scheduled jobs. Review which startup maintenance and admin bootstrap will run as a result.