# Flowly 💸 — personal finance tracker

> UDE5007CM Web Development coursework · mobile-first, dark-first money tracker for students and early-career earners.

**Stack:** Node.js 20+ · Express 4 · PostgreSQL (`pg`, parameterised SQL) · Zod · JWT + rotating refresh tokens · bcrypt · Helmet · Bootstrap 5.3 · vanilla ES modules · Chart.js 4 · Jest + Supertest

```
finance-project/
├─ flowly-api/            Express REST API  (route → middleware → controller → service → repository → PostgreSQL)
│  ├─ src/                app.js, server.js, config/, db/ (pool, migrations), middleware/, routes/,
│  │                      controllers/, services/, repositories/, validators/, utils/
│  ├─ tests/              unit + Supertest integration + security tests (139)
│  ├─ scripts/            dev-db.mjs (embedded PostgreSQL 18), seed-demo.js
│  ├─ openapi.yaml        API docs (open in Swagger Editor / Postman)
│  └─ .env.example
├─ client/                Static frontend (no build step) — deploy to Vercel
│  ├─ index.html, login.html, register.html, app.html
│  ├─ css/ (tokens.css = design tokens, app.css), js/ (api, auth, state, ui, charts, validators, pages/…)
│  ├─ vendor/             self-hosted Bootstrap, Bootstrap Icons, Chart.js, confetti, fonts
│  ├─ sw.js, manifest.webmanifest   (installable PWA, offline shell)
│  └─ vercel.json         security headers (CSP, HSTS…) + caching
├─ docs/                  USER_GUIDE.md, ER_DIAGRAM.md, TEST_REPORT.md
├─ scripts/               dev.mjs (one-command dev), serve-client.mjs
└─ render.yaml            Render blueprint (API + PostgreSQL)
```

## Features

* **Auth:** register, login, logout, silent refresh, change password, delete account. bcrypt (cost 12), 15-min JWT access token in memory, 7-day HttpOnly refresh cookie with **rotation + reuse detection**.
* **Transactions:** CRUD, emoji categories, payment method, note, **receipt photo**; search, filters, sort, pagination / infinite scroll; CSV export.
* **Budgets** per category per month (green → amber 80% → red 100%), **savings goals** with deposits and withdrawals on every goal, a history, an optional balance entry (excluded from analytics) and confetti, **recurring** weekly/monthly transactions.
* **Debts:** money lent and borrowed, tracked per person until repaid. Partial payments, auto-settle, overdue badges, and an optional balance entry. Debt transactions are kept out of spending and budget analytics.
* **Dashboard** (bento grid): balance, month totals, streak 🔥, budget ring, spending donut, 6-month trend, recent, goals. The budget and spending cards open detail views (forecast, safe daily limit, month picker, per-category drill-down). **Monthly report** with charts.
* Dark/light/system theme, UZS/USD/EUR display, installable **PWA**, WCAG-AA contrast, keyboard + screen-reader friendly, `prefers-reduced-motion`.
* **Demo account** with 6 months of realistic data: `demo@flowly.app` / `Demo1234!` (one-click "Enter demo" on the login page).

## Run locally (Windows / macOS / Linux)

Requirements: **Node.js 20+** only. PostgreSQL is optional: `npm run dev` starts an embedded PostgreSQL 18 from `node_modules` on port 5433.

```bash
cd finance-project
npm run setup                         # installs API dependencies
copy flowly-api\.env.example flowly-api\.env   # macOS/Linux: cp flowly-api/.env.example flowly-api/.env
#   then put two different random secrets in JWT_ACCESS_SECRET / JWT_REFRESH_SECRET:
#   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
npm run dev                           # DB → migrations → demo data → API :4000 → web :5173
```

Open **http://localhost:5173** → *Try the demo*.

| Command (root) | What it does |
|---|---|
| `npm run dev` | Everything above in one terminal (Ctrl+C stops all) |
| `npm test` | 139 Jest/Supertest tests against the `flowly_test` database (needs the dev DB running) |
| `npm run seed:demo` | Reset the demo account to fresh sample data |
| `npm run migrate` | Apply pending SQL migrations |
| `npm --prefix flowly-api run lint` | ESLint |

Use your own PostgreSQL instead: create a UTF-8 database and set `DATABASE_URL=postgres://user:pass@localhost:5432/flowly` in `flowly-api/.env`, then run `npm run migrate`, `npm run seed:demo`, `npm run api` and `npm run client`.

## Deploy (Render + Vercel)

**1. Push to GitHub** (`.env` and `.pgdata/` are git-ignored; only `.env.example` is committed).

**2. API + database on Render**
1. Render → **New → Blueprint** → choose the repo. `render.yaml` creates `flowly-db` (PostgreSQL) and `flowly-api` (Node web service, `rootDir: flowly-api`).
2. Secrets are generated automatically. Set **`CORS_ORIGINS`** to your Vercel URL (e.g. `https://flowly.vercel.app`).
3. Each deploy runs `npm ci` and then `npm run migrate && npm run seed:demo -- --if-missing && node src/server.js`. The health check is `/api/v1/health`.
4. Note the API URL — this deployment uses `https://flowly-api-bekz.onrender.com`.

**3. Frontend on Vercel**
1. Edit `client/js/config.js` → `PROD_API_URL = 'https://<your-api>.onrender.com/api/v1'` (already set to `flowly-api-bekz`).
2. Edit `client/vercel.json` → in the CSP `connect-src`, use the same API origin.
3. Vercel → **New Project** → import the repo → **Root Directory: `client`**, Framework: *Other*, no build command. Deploy.
4. If the Vercel URL differs from `CORS_ORIGINS`, update it on Render and redeploy.

**4. Verify:** `https://<api>/api/v1/health` → `{"status":"ok","db":"up"}`. Then on the site, log in with the demo account, open DevTools → Network, and check the CORS preflight (`OPTIONS` → 204) and the `Set-Cookie: rt=…; HttpOnly; Secure; SameSite=None` header.

> Render's free tier sleeps after ~15 min idle. The first request then takes ~30–50 s. Open `/api/v1/health` a minute before a demo or viva.

## Security summary

| Threat | Control |
|---|---|
| Leaked passwords | bcrypt cost 12, per-hash salt; dummy-hash compare so unknown emails take the same time |
| Brute force | 10 auth requests / 15 min per IP (IETF `RateLimit` headers); global 100 / 15 min |
| SQL injection | Parameterised queries only, `ORDER BY` from an allow-list, LIKE wildcards escaped, Zod validation |
| XSS | Client renders user data with `textContent` only; strict CSP (`script-src 'self'` and `style-src 'self'` — no inline scripts or styles); token in memory |
| CSRF | API uses Bearer header; refresh cookie is HttpOnly + path-scoped + Origin allow-list check |
| IDOR | `user_id` comes from the verified JWT and is in every `WHERE` clause; others' records return 404 |
| Token theft | 15-min access token, refresh rotation, reuse ⇒ revoke all sessions, refresh tokens stored as HMAC hashes |
| JWT attacks | Algorithm pinned to HS256 (`alg:none` rejected), issuer + audience checked |
| Uploads | 2 MB limit, file type checked by magic bytes, stored in DB, served only to the owner with `no-store` |
| CSV injection | Text cells starting with `= + - @` are prefixed with `'` |
| Info leakage | Central error handler, no stack traces in production, `X-Powered-By` off |
| Secrets | Validated env vars at start-up, `.env` git-ignored |

## Known limitations

* **Safari / strict third-party-cookie browsers:** with the frontend on `vercel.app` and the API on `onrender.com`, the refresh cookie is a *third-party* cookie. Safari blocks it, so users stay logged in until they reload the page. Two fixes: put both on one site (`app.example.com` + `api.example.com`), or add a Vercel rewrite `/api/* → Render` to make the API same-origin (this removes the CORS demonstration, so it's documented here instead).
* Currency setting changes the display only; there is no FX conversion.
* Two tabs refreshing at the exact same moment can trigger reuse detection and sign the user out (a safe failure).
* Receipts are stored in PostgreSQL (fine at coursework scale; use object storage such as S3/R2 at larger scale).

## Docs

* API: [`flowly-api/openapi.yaml`](flowly-api/openapi.yaml) · ER diagram & normalisation: [`docs/ER_DIAGRAM.md`](docs/ER_DIAGRAM.md)
* User guide: [`docs/USER_GUIDE.md`](docs/USER_GUIDE.md) · Tests & defect log: [`docs/TEST_REPORT.md`](docs/TEST_REPORT.md)
