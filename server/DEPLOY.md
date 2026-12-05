# Deploying the xauto.lk API

Frontend: Vercel (static Astro). Backend: Render (this folder). Database: MongoDB Atlas.
The browser only ever talks to the Vercel domain. `vercel.json` rewrites `/api/*` to Render, so auth cookies are first-party and need no CORS.

## 1. MongoDB Atlas
- **Network Access → Add IP → `0.0.0.0/0`**. Render's free tier has no static outbound IP.
- **Database Access:** rotate the database user's password if it has ever been pasted anywhere, then use the new one below.

## 2. Render
1. Dashboard → **New → Blueprint** → select this repo. `render.yaml` defines the `xauto-api` service.
2. Fill in the `sync: false` variables:
   | Key | Value |
   |---|---|
   | `MONGODB_URI` | your Atlas `mongodb+srv://…` string |
   | `ENCRYPTION_KEY` | **The same value as in your local `server/.env`** when both use the same database. It encrypts the AI key and every admin's 2FA secret: a different key in production means nobody can pass 2FA there. New database? `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`, and keep a copy. |
   | `ADMIN_EMAIL` | the site owner. On boot, while the database has **no admin at all**: an existing account with this email becomes the owner, otherwise one is created from `ADMIN_PASSWORD`. Once any admin exists it never runs again. |
   | `ADMIN_PASSWORD` | only needed if the owner has no account yet. Remove it after the first deploy. |
   | `SMTP_URL` | outgoing mail for invitations, password resets and owner security alerts. Gmail: create an [app password](https://myaccount.google.com/apppasswords) (needs 2-Step Verification on the Google account), then `smtps://you%40gmail.com:APPPASSWORD@smtp.gmail.com:465` (the `@` in the address is written `%40`, spaces removed from the app password). Without it, admin invites show the link for you to share yourself. |
   | `MAIL_FROM` | with Gmail, your Gmail address: `xauto.lk <you@gmail.com>`. |
3. If your Vercel domain isn't `xauto-lk.vercel.app`, update `CLIENT_ORIGINS` and `PUBLIC_SITE_URL`. `CLIENT_ORIGINS` takes a comma-separated list for custom domains.
4. Deploy, then open `https://<service>.onrender.com/api/health`. It should return `{"ok":true,"db":"up",…}`.

## 3. Vercel
- The live API is `https://xauto-api-qfci.onrender.com`. If the service is ever recreated under a different URL, edit the destination in `/vercel.json` and redeploy.
- No environment variables are needed on Vercel.

## 4. First sign-in
- Sign in at **`/admin/signin/`** with the owner account. The first time, you're sent to `/admin/security/` to set up two-step verification: scan the QR code with an authenticator app (Google Authenticator, Microsoft Authenticator, 1Password…), confirm a code, and **save the 10 recovery codes**. The console stays locked until this is done, for every admin.
- **Admin team** (`/admin/team/`): owners invite admins by email (single-use link, 48 h), promote/demote owners, reset a lost authenticator, suspend or remove admins. Every one of these asks for a fresh authenticator code and emails all owners.
- Admin sessions last 12 hours; buyer and dealer sessions 30 days.
- **Settings → AI agent:** paste an Anthropic API key (`sk-ant-…`). It's verified with Anthropic, encrypted with `ENCRYPTION_KEY`, and never shown again.
- Dealers register at `/signup/?type=dealer`, then approve them under **Approvals**.

## Local development
```bash
cd server && cp .env.example .env   # fill in values; NODE_ENV=development
npm install && npm run dev          # API on :4000
cd .. && npm run dev                # Astro on :4321; /api is proxied to :4000 (override with API_PROXY)
```

## Notes
- **Cold starts:** the free tier sleeps after ~15 minutes idle, and the first request takes 30–60 s. The site shows "The server is waking up…" instead of failing silently. A paid instance or an uptime ping removes this.
- **AI agent runs** happen in the background on the API and the browser polls for them, so Vercel's proxy timeout never cuts a run short.
