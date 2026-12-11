# Backend setup

The browser calls this server at `/api`. With `DATABASE_URL` configured, the server validates mobile OTPs and passwords, owns the session cookie, and connects directly to Supabase Postgres. Supabase Auth and the Supabase Data API are not used by the new registration flow.

## Run the local test flow now

From `backend`, run `npm install` and `npm run dev` without a `DATABASE_URL`. This starts a local test API at `127.0.0.1:3001`. Both sign-up and sign-in use OTP `123456`; no SMS is sent. Test accounts, profiles, farms, and plots are saved in the ignored file `backend/.local-dev-data.json`, **not in Supabase**. This mode is unavailable through `npm start` and in production. Start the frontend separately with `npm run dev` in `frontend`.

To use Supabase instead, follow the setup below and add `backend/.env.local` with a real `DATABASE_URL`. Local test accounts are not migrated automatically.

## Supabase-backed setup

1. Apply `supabase/migrations/002_backend_auth.sql`, `003_advisor_chat.sql`, and `004_advisor_conversations.sql` in order in Supabase SQL Editor. Apply `001_rls_and_security.sql` first if the project still needs it.
2. Copy `.env.example` to `.env.local` and set `DATABASE_URL` to a **server-only** Supabase Postgres connection string. Set `OTP_PEPPER` to a unique random secret of at least 32 characters. Use a database role permitted to read and write the application tables; the existing RLS policies use `auth.uid()` and cannot authorize these custom sessions. Keep this role, URL, and pepper off the frontend.
3. Connect an SMS provider to `SMS_WEBHOOK_URL`. The endpoint must accept a JSON POST with `mobile` and `message`, and return a 2xx status only after accepting the message. Set `SMS_WEBHOOK_TOKEN` if needed. OTP requests fail closed when this is absent.
   For local testing, set `DEV_FIXED_OTP=123456` instead. Both registration and sign-in then accept `123456` without sending SMS. Registration requires a new number; sign-in requires an existing account or profile. This mode binds the API to localhost. If you open Vite from another device at `http://192.168.1.7:5173`, set `FRONTEND_ORIGIN=http://192.168.1.7:5173` in `backend/.env.local`. Remove `DEV_FIXED_OTP` before deployment.
4. Run `npm install` and `npm run dev` in `backend`, then `npm install` and `npm run dev` in `frontend`.

For the advisor, set `GEMINI_API_KEY` in `backend/.env.local` and restart the backend. `GEMINI_MODEL` defaults to `gemini-3.5-flash-lite`. The key is never sent to the browser. The Marathi question-type selector routes “किंमत माहिती” to the bundled verified cotton CSV and trained price model, with dated observations and no claim of a live rate. “इतर माहिती” goes to Gemini and allows 10 successful questions per signed-in account in a rolling hour. Failed Gemini calls release the reserved prompt. Price questions do not use this quota. The chat menu lists saved conversations for the signed-in farmer. Without the key, price questions still work but general questions cannot be answered.

For a 7-day cotton prediction, the advisor asks for the market and variety, then shows the target date, last verified input, market-specific historical pattern, validation error, and a broad historical-error band. It refuses a current forecast when that market has no verified observation from the last 30 days. The bundled dataset currently ends on 2026-10-02; add approved recent observations and run `npm.cmd run daily` in `models/cotton/daily_forecasting` to retrain, verify, and publish an updated bundle.

The server listens on port 3001 by default. Vite proxies `/api` to that port. Production hosting must route `/api` to the server under the frontend's origin, set `FRONTEND_ORIGIN` to that origin, and use HTTPS with `COOKIE_SECURE=true` (the default). Sign-up OTP and password login issue a signed HS256 JWT in a 30-day HttpOnly cookie; the frontend restores the last login through `/api/me`. Production also stores a hash of the JWT ID in `app_sessions` for logout and revocation. The JWT signing key derives from `OTP_PEPPER`, or you can set a separate `JWT_SECRET` of at least 32 characters. Keep signing secrets stable across restarts. Local development stores its signing secret in the ignored `.local-dev-data.json`. HMAC hashes of OTPs and salted scrypt password hashes remain server-only.

For the current CloudFront frontend, use the [CloudFront API routing guide](../docs/cloudfront-api.md).

**Existing accounts:** Users registered with Supabase Auth have no `app_accounts` password record. After OTP verification, the backend links a profile whose stored mobile matches exactly one existing profile and preserves its farms and plots. If multiple profiles share a mobile, it refuses the link. Existing Supabase passwords cannot be validated by this backend; those users sign in with OTP. Keep the original Auth data until the migration is reviewed.

**Scope:** The new reference-based onboarding and summary screens use this API. The older dashboard modules remain in the repository but are not routed from the new app; they still use Supabase Data API and must be ported to backend endpoints before re-enabling them.
