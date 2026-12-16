# Flowly — Test Report (report Section 7)

Run with `npm test` (from the project root). Jest 30 + Supertest 7 against a real PostgreSQL 18 test database (`flowly_test`), which is migrated and wiped before each run.

**Result: 139 / 139 passed** · 11 suites
**Coverage:** statements 88.2 % · lines 90.0 % · functions 87.6 % · branches 68.2 %

Browser checks (headless Chrome via Puppeteer):

| ID | Check | Result |
|---|---|---|
| B01 | Landing, register, login and all 7 app screens at **360 px**, **768 px**, **1280 px** | ✅ no horizontal overflow, no console errors |
| B02 | Dark → light theme switch (dashboard + charts repaint) | ✅ |
| B03 | Quick-add bottom sheet with numeric keypad on mobile, centred dialog on desktop | ✅ |
| B04 | Demo login ("Enter demo" auto-fills and signs in) | ✅ |
| B05 | Home "Recent" redesign at 360/768/1280, dark + light: day groups, pills, colours, hover, ArrowDown/Enter, swipe-left Edit/Delete with confirmation, vertical scroll unaffected, reduced motion (29 checks) | ✅ |
| B06 | Reports at 360/768/1280, dark + light: 4 sections, 8 KPIs, insights, 7 charts rendered, sr-only tables, presets (this/last month, 3 months, year), custom range validation, empty month, category drill-down, sticky tabs, print/PDF, Home → Reports → Home → Reports re-render (26 checks) | ✅ |
| B07 | Spending calendar day detail at 360/768/1280, dark + light: days are buttons (future disabled, one tab stop, aria-label), ←/↑ keys, Enter opens, selected state, focus returns on close, ranking + tags + bars, ‹ › browsing synced with the calendar, edit and delete from the view refresh it and the calendar, empty day + prefilled Add expense, Home → Reports still works, bottom sheet on phones, reduced motion (17 checks) | ✅ |

## Defect log (found during testing and fixed)

| # | Defect | Found by | Fix |
|---|---|---|---|
| D1 | Local PostgreSQL cluster used the Windows locale (WIN1251), so emoji categories failed to insert | Running the migration | Dev DB is now initialised with `--encoding=UTF8 --locale=C` (`scripts/dev-db.mjs`) |
| D2 | Spec's `ON DELETE RESTRICT` on `transactions.category_id` would block **deleting a user** (RESTRICT is checked immediately, during the cascade) | Schema review | `ON DELETE NO ACTION`: same protection (409 CATEGORY_IN_USE, T33), checked at statement end, so account deletion works (T17) |
| D3 | An invalid amount returned two overlapping messages | Manual API test | Merged into one Zod refinement |
| D4 | Helmet merged browser-page CSP defaults into the JSON API | Header review | `useDefaults:false`, API CSP is `default-src 'none'; frame-ancestors 'none'` (T42) |
| D5 | Landing page scrolled sideways (decorative blob 100 px off-screen) | B01 at 768/1280 px | Blobs moved into an `overflow:hidden` layer |
| D6 | Login page always probed `/auth/refresh` → 401 in the console for new visitors | B01 console capture | Non-secret "has session" hint in localStorage; probe only when set |
| D7 | Sidebar footer squeezed user name to "D…", amounts wrapped on goal/report cards, demo buttons wrapped | Screenshots | Footer restacked; fluid `clamp()` sizes + `nowrap` |
| D8 | Huge focus outline around the amount input in the add sheet | Screenshot | Custom focus style (thicker violet underline) for that input only |
| D9 | Leftover Postgres process from a killed dev run blocked restart ("shared memory block still in use") | Dev workflow | `dev-db.mjs` clears a stale `postmaster.pid`; documented the process cleanup |
| D10 | `PORT=0` in `.env.test` was rejected by env validation | First test run | Test port set to 4001 |
| D11 | **Charts after navigation:** page renders were not cancellable — a render finishing after the user left created Chart.js instances on detached canvases (6 live instances for 2 canvases) and overwrote the active page's cleanup; charts were created in `requestAnimationFrame` without checking the canvas is attached/sized, and `Chart.defaults.animation` was replaced wholesale | Stress test: fast navigation + slow API | Router sequence token discards stale renders and runs their cleanup; charts created only on attached, non-zero-size canvases (ResizeObserver wait), previous instance on the canvas destroyed first; data re-fetched on every visit |
| D12 | **Daily series:** `generate_series(date, date, interval)` resolves to `timestamptz`, so day buckets depended on the DB session time zone; month switching had a response race (older month could overwrite the newer one) | SQL review, T56 | Plain `date + n` arithmetic; per-load sequence guard on Reports/Budgets; empty-month and no-activity empty states |
| D13 | Mobile bottom sheets could not scroll when taller than the screen (fixed-position dialog) | Task 1 screenshots at 360 px | Sheet body is the scroll container (flex column, header/footer stay visible) |
| D14 | A literal "null" appeared in footer-less modals and in the debt detail (`append()/replaceChildren()` stringify `null`) | Screenshots | Optional children filtered before insertion |
| D15 | Insight amounts showed fractions of a so‘m ("157 294,12") | Screenshot | Whole so‘m for UZS, cents for USD/EUR; safe limit rounds down |
| D16 | Spec asked for one "Debt / Loan" category, but a transaction's type must match its category's type | Design | Two system rows (income + expense) named "Debt / Loan", protected from edit/delete/manual use |
| D17 | **Category chips could not be scrolled on desktop** (hidden scrollbar, no wheel/drag/keys, no hint that more exist) | Bug report | Reusable `chip-scroller` (CSS + `chipScroller.js`): edge fades, snap, wheel→horizontal, mouse drag, arrow keys, selected chip centred |
| D18 | First chip snapped to 6 px (left fade shown at the start) | Browser test | `scroll-padding-inline` equal to the padding |
| D19 | Tapping a partly visible chip did not select it — the row re-centred on focus between pointerdown and click | Touch test at 360 px | Re-centre on keyboard focus (:focus-visible) only |
| D20 | Router moved focus to the page heading even when the page had focused a deep-linked goal | Goals-card test | Only focus the heading if focus is not already inside the page |
| D21 | An open sheet/modal stayed open after navigation (its backdrop blocked the next page, e.g. browser Back) | Goals-card regression | Router closes open modals on every navigation |
| D22 | Confirmation dialogs were stacked on top of an open modal (Bootstrap focus traps fight) | Code review | `confirmFromModal()` closes the sheet, confirms, then reopens it |
| D23 | Completed goals hid “Add money” and buried “Withdraw” in a menu | Bug report | Both buttons on every goal; withdrawals reopen a completed goal |
| D24 | 99 999 / 100 000 displayed as “100 %” although the goal was not reached | T85 | Percent rounds down below the target |
| D25 | Rate-limit test depended on the developer’s local `.env` | T50 after raising the dev login limit | Limits pinned in `.env.test` |
| D26 | Recent rows on a 312 px card cut off the method pill (amount column took width on both lines) | Screenshot at 1280 px | Two-line layout: title + amount, pills + time |
| D27 | A literal "null" above the Reports Overview when the period had data (optional banner) | Screenshot | Optional children filtered before `replaceChildren` |
| D28 | Category table on 360 px hid the “vs prev” column behind a horizontal scroll | Screenshot | Share and emoji hidden on phones (share stays in the donut tooltip) |
| D29 | Average per transaction showed tiyin ("62 916,67 so‘m") | Screenshot | Averages ≥ 100 shown in whole units |
| D30 | Day view: % vs average was computed from the already-rounded average (2610.5 instead of 2610.8) | T109 | % uses the exact average |
| D31 | Deleting from the edit sheet hides it before the DELETE finishes, so the reopened day view could show the deleted row | Code review | Day view reloads on every tx:changed while open |
| D32 | On phones the "Biggest expense" tag pushed the payment pill out of the row | Screenshot at 360 px | Tag moved onto the bar line |

## Test cases

| ID | Area | Test case (input → expected) | Result |
|---|---|---|---|
| T01 | Auth | register → 201, HttpOnly refresh cookie, 14 default + 4 system categories, bcrypt hash stored | ✅ Pass |
| T02 | Auth | duplicate email (any case) → 409 EMAIL_EXISTS | ✅ Pass |
| T03 | Auth | invalid email → 400 with field-level details | ✅ Pass |
| T04 | Auth | weak password (no digit) → 400 | ✅ Pass |
| T05 | Auth | login with correct password → 200 + access token + cookie | ✅ Pass |
| T06 | Auth | wrong password and unknown email give the SAME 401 (no account enumeration) | ✅ Pass |
| T07 | Auth | protected route without token → 401 TOKEN_MISSING | ✅ Pass |
| T08 | Auth | tampered JWT (changed sub) → 401 TOKEN_INVALID | ✅ Pass |
| T09 | Auth | expired JWT → 401 TOKEN_EXPIRED | ✅ Pass |
| T10 | Auth | unsigned "alg: none" token is rejected | ✅ Pass |
| T11 | Auth | refresh rotates the token; replaying the old one revokes ALL sessions | ✅ Pass |
| T12 | Auth | logout → 204, then refresh with the same cookie → 401 | ✅ Pass |
| T13 | Auth | refresh from a disallowed Origin → 403 (CSRF defence) | ✅ Pass |
| T14 | Auth | refresh without cookie → 401 REFRESH_MISSING | ✅ Pass |
| T15 | Auth | change password: wrong current → 400; success → 204 and old password stops working | ✅ Pass |
| T16 | Auth | PATCH /me updates name and currency; invalid currency → 400 | ✅ Pass |
| T17 | Auth | delete account → 204 and all data is gone (cascade) | ✅ Pass |
| T18 | Auth | shared demo account cannot change password or be deleted (403) | ✅ Pass |
| T19 | Transactions CRUD + validation | create → 201 with Location header and exact amount | ✅ Pass |
| T20 | Transactions CRUD + validation | negative amount → 400 VALIDATION_ERROR | ✅ Pass |
| T21 | Transactions CRUD + validation | three decimal places → 400 VALIDATION_ERROR | ✅ Pass |
| T22 | Transactions CRUD + validation | zero amount → 400 VALIDATION_ERROR | ✅ Pass |
| T23 | Transactions CRUD + validation | note longer than 200 chars → 400 VALIDATION_ERROR | ✅ Pass |
| T24 | Transactions CRUD + validation | impossible date 2026-02-30 → 400 VALIDATION_ERROR | ✅ Pass |
| T25 | Transactions CRUD + validation | date more than a year ahead → 400 VALIDATION_ERROR | ✅ Pass |
| T26 | Transactions CRUD + validation | invalid payment method → 400 VALIDATION_ERROR | ✅ Pass |
| T27 | Transactions CRUD + validation | invalid type → 400 VALIDATION_ERROR | ✅ Pass |
| T28 | Transactions CRUD + validation | expense with an income category → 400 CATEGORY_TYPE_MISMATCH | ✅ Pass |
| T29 | Transactions CRUD + validation | list: pagination, type filter, search, date range, sort | ✅ Pass |
| T30 | Transactions CRUD + validation | limit is capped at 100 and sort must be on the allow-list | ✅ Pass |
| T31 | Transactions CRUD + validation | read one, update (PUT), delete → then 404 | ✅ Pass |
| T32 | Transactions CRUD + validation | receipt: real PNG upload 204 + download; script disguised as .png rejected 400 | ✅ Pass |
| T33 | Categories, budgets, goals | categories: create 201, duplicate 409, bad colour 400, update 200, delete in-use 409, delete unused 204 | ✅ Pass |
| T34 | Categories, budgets, goals | budget upsert: 201 then 200; spent / percent / warning status computed | ✅ Pass |
| T35 | Categories, budgets, goals | budget validation: bad month 400, income category 400 | ✅ Pass |
| T36 | Categories, budgets, goals | goals: create, contribute to 100% (justReached), over-withdraw 400, delete | ✅ Pass |
| T37 | Reports + recurring | summary totals, daily series and CSV export (formula injection neutralised) | ✅ Pass |
| T38 | Reports + recurring | recurring rule back-fills past occurrences exactly once (idempotent) | ✅ Pass |
| T39 | Reports + recurring | dashboard returns balance, streak and 6-month trend | ✅ Pass |
| T40 | Security | SQL injection in search (' OR 1=1 --, DROP TABLE) is treated as plain text | ✅ Pass |
| T41 | Security | SQL injection in path parameter → 400; LIKE wildcards are matched literally | ✅ Pass |
| T42 | Security | XSS payload in note is stored/returned as inert JSON text; API sends a strict CSP | ✅ Pass |
| T43 | Security | IDOR: Bob cannot read / update / delete / fetch receipt of Alice’s transaction (404) | ✅ Pass |
| T44 | Security | IDOR: Bob cannot use Alice’s category, goal or budget (404) | ✅ Pass |
| T45 | Security | a userId sent in the body is ignored — ownership comes from the verified token | ✅ Pass |
| T46 | Security | CORS: allowed origin preflight → 204 + ACAO + credentials; disallowed origin → no ACAO | ✅ Pass |
| T47 | Security | body larger than 10 kB → 413; malformed JSON → 400 | ✅ Pass |
| T48 | Security | security headers present, X-Powered-By hidden, unknown route → JSON 404 | ✅ Pass |
| T49 | Security | health check reports DB up | ✅ Pass |
| T50 | rateLimit.test.js | 11th login attempt within 15 min → 429 RATE_LIMITED with RateLimit headers | ✅ Pass |
| T51 | Reports daily series (Income vs expenses by day) | returns one entry per day, in order, with no gaps (31-day month) | ✅ Pass |
| T52 | Reports daily series (Income vs expenses by day) | amounts land on the correct day (first, middle, last), same-day rows are summed, other months excluded | ✅ Pass |
| T53 | Reports daily series (Income vs expenses by day) | daily series adds up to the monthly totals | ✅ Pass |
| T54 | Reports daily series (Income vs expenses by day) | empty month → complete zero series (frontend shows the empty state) | ✅ Pass |
| T55 | Reports daily series (Income vs expenses by day) | month lengths: Feb 2027 → 28 days, Feb 2028 (leap) → 29, Apr → 30, Dec → 31 (year rollover) | ✅ Pass |
| T56 | Reports daily series (Income vs expenses by day) | series is identical whatever the DB session time zone is | ✅ Pass |
| T57 | Reports daily series (Income vs expenses by day) | invalid month → 400; missing month → 400 | ✅ Pass |
| T58 | Dashboard detail views (Task 1) | budget detail mid-month: totals, avg daily, safe daily limit, forecast, sorted categories | ✅ Pass |
| T59 | Dashboard detail views (Task 1) | budget detail for a finished month: no days left, forecast = actual, no safe limit | ✅ Pass |
| T60 | Dashboard detail views (Task 1) | budget detail for a month without budgets → zeros (UI shows empty state) | ✅ Pass |
| T61 | Dashboard detail views (Task 1) | summary categories include last month and % change | ✅ Pass |
| T62 | Dashboard detail views (Task 1) | category detail: that month only, totals, change and latest transactions | ✅ Pass |
| T63 | Dashboard detail views (Task 1) | category detail: another user’s category → 404; bad/missing month → 400 | ✅ Pass |
| T64 | Debts — CRUD and balance effect | lend 300 000 → 201, open, EXPENSE "Debt / Loan" transaction with Debt badge, balance −300 000 | ✅ Pass |
| T65 | Debts — CRUD and balance effect | borrow 400 000 → INCOME transaction, balance +400 000 (lent 300k + borrowed 400k = +100k) | ✅ Pass |
| T66 | Debts — CRUD and balance effect | "Also record in my balance" OFF → debt saved, no transaction, balance unchanged | ✅ Pass |
| T67 | Debts — CRUD and balance effect | partial payment on a lent debt → INCOME tx, paid/remaining updated, still open | ✅ Pass |
| T68 | Debts — CRUD and balance effect | full payment → auto-settled; any further payment → 400 DEBT_SETTLED | ✅ Pass |
| T69 | Debts — CRUD and balance effect | overpayment → 400 OVERPAYMENT and nothing changes | ✅ Pass |
| T70 | Debts — CRUD and balance effect | deleting a payment → paid recalculated, status back to open, its transaction removed | ✅ Pass |
| T71 | Debts — CRUD and balance effect | repaying a borrowed debt → EXPENSE tx; settled when fully repaid | ✅ Pass |
| T72 | Debts — CRUD and balance effect | edit debt: amount/date update the linked tx; amount < paid → 400; balance toggle off removes tx; direction locked after payments | ✅ Pass |
| T73 | Debts — CRUD and balance effect | deleting a debt removes its payments and ALL linked transactions; balance back to baseline | ✅ Pass |
| T74 | Debts — CRUD and balance effect | list filters + summary (I owe, owed to me, net) | ✅ Pass |
| T75 | Debts — security, analytics exclusion, validation | another user’s debt → 404 for read, edit, delete, payments; payment of another debt → 404 | ✅ Pass |
| T76 | Debts — security, analytics exclusion, validation | debt transactions are excluded from income/expense totals, spending by category, daily series, trend and budgets | ✅ Pass |
| T77 | Debts — security, analytics exclusion, validation | linked transactions and the system category are protected | ✅ Pass |
| T78a | Debts — security, analytics exclusion, validation | missing person name → 400 VALIDATION_ERROR | ✅ Pass |
| T78b | Debts — security, analytics exclusion, validation | negative amount → 400 VALIDATION_ERROR | ✅ Pass |
| T78c | Debts — security, analytics exclusion, validation | three decimals → 400 VALIDATION_ERROR | ✅ Pass |
| T78d | Debts — security, analytics exclusion, validation | due date before date given → 400 VALIDATION_ERROR | ✅ Pass |
| T78e | Debts — security, analytics exclusion, validation | invalid direction → 400 VALIDATION_ERROR | ✅ Pass |
| T78f | Debts — security, analytics exclusion, validation | note over 200 chars → 400 VALIDATION_ERROR | ✅ Pass |
| T79 | Debts — security, analytics exclusion, validation | payment validation: zero / 3-decimal amount → 400; date before the debt → 400; unauthenticated → 401 | ✅ Pass |
| T80 | Goal contributions | deposit (balance checkbox OFF by default) → saved up, history entry, NO transaction, balance unchanged | ✅ Pass |
| T81 | Goal contributions | deposit with "record in my balance" ON → EXPENSE tx in system "Savings" category, balance down | ✅ Pass |
| T82 | Goal contributions | withdraw → saved down; with balance ON → INCOME tx, balance up | ✅ Pass |
| T83 | Goal contributions | over-withdraw → 400 INSUFFICIENT_SAVED with a clear message; nothing changes | ✅ Pass |
| T84 | Goal contributions | deposit over target is allowed → reached, percent capped at 100, overTarget reported, justReached once | ✅ Pass |
| T85 | Goal contributions | a completed goal becomes active again when a withdrawal takes it below target | ✅ Pass |
| T86 | Goal contributions | another user’s goal → 404 everywhere (list/add/delete contribution, get, edit, delete) | ✅ Pass |
| T87 | Goal contributions | deleting a contribution recalculates saved_amount and removes its transaction; reopens a completed goal | ✅ Pass |
| T88 | Goal contributions | a deposit that was already withdrawn cannot be deleted (400); delete the withdrawal first | ✅ Pass |
| T89 | Goal contributions | savings transactions are excluded from totals, spending by category, daily series and budgets | ✅ Pass |
| T90 | Goal contributions | savings-linked transactions are protected; "Savings" category is system-only | ✅ Pass |
| T91 | Goal contributions | GET /goals returns saved, target, percent, remaining, deadline; deleting a goal removes contributions and their transactions | ✅ Pass |
| T92a | Goal contributions | zero amount → 400 VALIDATION_ERROR | ✅ Pass |
| T92b | Goal contributions | three decimals → 400 VALIDATION_ERROR | ✅ Pass |
| T92c | Goal contributions | invalid type → 400 VALIDATION_ERROR | ✅ Pass |
| T92d | Goal contributions | date far in the future → 400 VALIDATION_ERROR | ✅ Pass |
| T92e | Goal contributions | non-boolean recordInBalance → 400 VALIDATION_ERROR | ✅ Pass |
| T93 | Goal contributions | legacy PATCH /contribute is recorded in the history and keeps saved_amount consistent | ✅ Pass |
| T94 | Reports overview | June: income 2000, expenses 520, net 1480, 5 tx, savings rate 74 %, avg daily 17.33, 27 no-spend days, biggest = Taxi 300 (debt + savings transfers excluded) | ✅ Pass |
| T95 | Reports overview | previous period = May (whole month); change income +100 %, expenses +246.7 %, net +630, biggest +200 % | ✅ Pass |
| T96 | Reports overview | previous period for a 10-day range, a 3-month range, a year and February | ✅ Pass |
| T97 | Reports overview | 30 daily rows, empty days = 0, same-day rows summed, transfer day = 0; cumulative this/previous period | ✅ Pass |
| T98 | Reports overview | category stats: total, count, avg, share, previous, change, 6-month sparkline; no system categories | ✅ Pass |
| T99 | Reports overview | budget vs actual: Food 200 of 250 = 80 % → warning | ✅ Pass |
| T100 | Reports overview | weekday totals (Friday 500, 4 Fridays), weeks 1–5, payment methods split, notes grouped case-insensitively, top 5 expenses | ✅ Pass |
| T101 | Reports overview | income sources + 6-month trend, 12-month trend with net, 3–5 rule-based insights with exact sentences | ✅ Pass |
| T102 | Reports overview | empty month → zeros, 28 filled days, no categories, change null, no error | ✅ Pass |
| T103 | Reports overview | range containing only debt + savings transfers → all analytics 0, but both still listed in transactions | ✅ Pass |
| T104 | Reports overview | from > to, > 24 months, 2026-02-30, "2026-06", missing to → 400 VALIDATION_ERROR; exactly 24 months → 200 | ✅ Pass |
| T105 | Reports overview | another user’s 999 999 expense and note never appear; their own call sees only theirs; no token → 401 | ✅ Pass |
| T106 | Reports overview | CSV export of 5–12 June has only those 3 rows; from without to → 400; month export still works | ✅ Pass |
| T107 | Day detail | 4 expenses on 10 June → Dinner 300 (#1, 40 %), Taxi 300 (#2, 40 %), Lunch 100 (#3, 13.3 %), Fun 50 (#4, 6.7 %); total 750, income 2000; categories Food 53.3 / Transport 40 / Fun 6.7 | ✅ Pass |
| T108 | Day detail | equal amounts → stable order, newer first (Dinner logged after Taxi), same on repeated calls | ✅ Pass |
| T109 | Day detail | June average 27.67 per day → day is +2610.8 % above average | ✅ Pass |
| T110 | Day detail | one expense → rank 1, 100 % | ✅ Pass |
| T111 | Day detail | day with no data → zeros, empty lists, −100 % vs average (200, not an error) | ✅ Pass |
| T112 | Day detail | day after tomorrow → 400 FUTURE_DATE; a fake future "today" cannot unlock it; tomorrow allowed for zones ahead of UTC | ✅ Pass |
| T113 | Day detail | 2026-02-30, 2026-6-1, "today", missing date, unknown / injected time zone → 400 VALIDATION_ERROR | ✅ Pass |
| T114 | Day detail | debt 500 + savings 200 on the same day: not in total/ranking/categories; listed in systemTransactions with kind, goal and person | ✅ Pass |
| T115 | Day detail | another user's 999 999 "SECRET" never returned; their call sees only theirs; no token → 401 | ✅ Pass |
| T116 | Day detail | time zone boundary: entry logged 00:30 on 11 June in Tashkent (19:30 UTC on 10 June) stays on 11 June with time 00:30; 23:59 entry stays on 10 June; UTC view shows no misleading time | ✅ Pass |
| U01 | U: dates | monthRange handles December → January | ✅ Pass |
| U02 | U: dates | addMonthsClamped keeps month-end anchoring (Jan 31 → Feb 28 → Mar 31) | ✅ Pass |
| U03 | U: dates | weekly recurrence adds 7 days per run | ✅ Pass |
| U04 | U: dates | streak counts back from today, or from yesterday if nothing today | ✅ Pass |
| U05 | U: dates | shiftMonth and date validation | ✅ Pass |
| U06 | U: money | budget percentage and status thresholds (80% amber, 100% red) | ✅ Pass |
| U07 | U: money | round2 avoids float drift (0.1 + 0.2) | ✅ Pass |
| U08 | U: money | money schema: accepts 45000.5, rejects negative, zero, 3 decimals, text | ✅ Pass |
| U09 | U: money | password policy: 8+ chars with a letter and a number | ✅ Pass |
| U10 | U: csv, durations, files, tokens | CSV escapes quotes/commas and neutralises formula injection | ✅ Pass |
| U11 | U: csv, durations, files, tokens | parseDuration | ✅ Pass |
| U12 | U: csv, durations, files, tokens | image sniffing uses magic bytes, not the file name | ✅ Pass |
| U13 | U: csv, durations, files, tokens | JWT helper signs/verifies and rejects tampering | ✅ Pass |
| U14 | U: csv, durations, files, tokens | refresh tokens are random and stored as 64-char hashes | ✅ Pass |
