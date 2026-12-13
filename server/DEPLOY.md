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

## 5. Claude connector
xauto.lk is a remote MCP server with its own OAuth 2.1 authorization server (PKCE S256, dynamic client registration, RFC 8707 resource binding, rotating refresh tokens).
- **Connector URL:** `https://xauto-api-qfci.onrender.com/mcp`. It goes straight to Render, not through Vercel: Claude's servers call it, not the browser. `RENDER_EXTERNAL_URL` sets the issuer automatically. Set `API_PUBLIC_URL` only if the API moves to a custom domain.
- **Add it:** in Claude, open **Settings → Connectors → Add custom connector**, name it `xauto.lk`, and paste the URL. Claude opens `/connect/` on the site, where the user signs in and picks Read or Read + act. Anyone with an xauto account can do this.
- **What Claude gets:**
  - Buyers can search, view details and enquiries, and send enquiries.
  - Approved dealers get their dealership tools, unless **Settings → AI agent → dealer access** is off.
  - Admins get the admin tools, but only with 2FA enabled and from a 2FA-verified session.
  - Every `propose_*` tool only queues an approval item: nothing changes until someone approves it in the dashboard.
- **Lifetimes:** access tokens 1 h; refresh tokens 30 days (7 days for admins). A replayed code or refresh token kills the whole connection. A password change, suspension, or losing 2FA cuts it off on the next call.
- **Revoking:** users disconnect at `/connect/`. Grants, disconnects and denials appear in the audit log as `connector.*`.
- **Cold starts break the first connection.** Claude gives discovery, registration and token calls about 10 s, but a sleeping free instance takes 30–60 s to wake. Use the Starter plan, or ping `/api/health` every 10 minutes.
- **Test:** `test/connector.mjs` covers the whole flow. Run it against a throwaway database; the commands are in its header.

## Local development
```bash
cd server && cp .env.example .env   # fill in values; NODE_ENV=development
npm install && npm run dev          # API on :4000
cd .. && npm run dev                # Astro on :4321; /api is proxied to :4000 (override with API_PROXY)
```

## Notes
- **Cold starts:** the free tier sleeps after ~15 minutes idle, and the first request takes 30–60 s. The site shows "The server is waking up…" instead of failing silently. A paid instance or an uptime ping removes this.
- **AI agent runs** happen in the background on the API and the browser polls for them, so Vercel's proxy timeout never cuts a run short.

## Seeding a dealership's inventory

`npm run seed:inventory` fills a dealership with a realistic Sri Lankan stock list — cars,
vans, motorbikes, three wheelers, buses, lorries, heavy duty, tractors, boats and bicycles —
drawn from `src/scripts/sl-catalogue.ts` (2026 Colombo price bands, in LKR).

```bash
npm run seed:inventory -- --dealer "Weligama Cars"          # by dealership name
npm run seed:inventory -- --owner someone@example.com       # by the owner's login
npm run seed:inventory -- --dealer "X" --count 60 --wipe    # replace, not add to
```

Listings are keyed by stock number (`WC-0001`…), so re-running updates in place and never
duplicates. Specs follow the same taxonomy rules the dealer form enforces, so a bicycle is
stored without a gearbox and a boat without an odometer.

### Listing photos

`npm run find:photos` searches Wikimedia Commons for a photograph of each model in the
catalogue and writes `src/scripts/photo-map.json` — four angles where it can get them
(front, profile, rear, a detail), ranked so the cover is never a shot of a steering wheel.
Commons is the source because it files photos by exact make, model and generation, everything
on it is freely licensed, and it returns the author and licence in the same response.

`node scripts/fetch-photos.mjs` (frontend repo, `npm run photos`) then downloads each photo
at 500 px into `public/photos/` and records the local path in the map. **Do not switch this
back to hotlinking** — `upload.wikimedia.org` returns 429 for most of eight parallel requests,
so a listing grid would come up full of broken images. The downloader is sequential, backs off
on 429, and skips files already on disk, so an interrupted run just needs re-running.

Those licences (mostly CC BY-SA and CC0) require the credit to appear wherever the photo does,
so the seeder stores it on the listing as `imageCredits` and the gallery renders it under the
photo on screen. It also sets `stockPhotos`, which makes the listing say the picture is of the
model rather than of that exact vehicle. **Do not strip either field.**

Models Commons has fewer than two usable photos of fall back to drawn artwork in
`public/stock/*.svg` (`node scripts/make-stock-art.mjs` — 13 silhouettes x 9 paints x 4
views). Those are referenced as site-relative paths, so the same rows work on localhost, a
preview deploy and production; pass `--site https://host` to bake in an absolute host instead.

Either way, a dealer's own photos replace them as soon as they upload any, and uploading
through the vehicle form stores the file in GridFS and drops the credit automatically.
