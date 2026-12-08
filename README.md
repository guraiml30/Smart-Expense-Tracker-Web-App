# SpendWise: Smart Expense Tracker Web App

A full-stack expense tracker. It ingests transactions from manual entry, **bank-statement CSV** files and a **receipt-OCR stub**, and **auto-categorises** them using keyword rules, your own learned rules and a Naive Bayes model. It also tracks **budgets** with 80% alerts, books **recurring** rent, salary and subscriptions automatically, handles **multi-currency** with daily FX rates, and charts your cashflow. The frontend is a responsive, installable **PWA**.

---

## ▶ Run it (Windows)

You need **Docker Desktop**, open and showing **"Engine running"**.

1. Extract the zip, e.g. to `D:\Python\spendwise`.
2. In VS Code choose **File → Open Folder → `spendwise`**, then open **Terminal → New Terminal**.
3. Run:
   ```
   .\runall.cmd
   ```
   Or double-click **`runall.cmd`**.

`runall` builds and starts four services (db, api, worker, web), waits until they're healthy and opens **http://localhost:5173**. The first run takes about 5–10 minutes. No `.env` file is needed.

**Demo login:** `demo@spendwise.dev` / `demo1234`. The login page also has a "Try the demo account" button. The demo account comes with six months of realistic data, five budgets (one already over its limit) and six recurring rules.

**Other commands:** `.\runall.cmd status` · `.\runall.cmd logs api` · `.\runall.cmd test` · `.\runall.cmd stop` · `.\runall.cmd reset`
**Without the script:** run `docker compose up -d --build` from the `spendwise` folder. **macOS/Linux:** `./runall.sh`.

> **Ports:** web **5173**, API **4000**. Postgres is internal only, so SpendWise can run at the same time as LearnHub (3000/3001) or the Job Tracker.

---

## Architecture

```
  React 18 + Vite + Tailwind (PWA, installable, offline shell)
        │  served by nginx :5173 ── /api/* proxied (same origin → httpOnly JWT cookie)
        ▼
  Express API :4000  (TypeScript · Zod validation · Prisma · helmet · rate-limit · CORS whitelist)
  /auth /transactions /categories /budgets /recurring /reports /import /notifications /me /fx
        │                                   ▲
        ▼                                   │ shared services (services.ts)
  PostgreSQL 16  ◄──────────── worker (node-cron, separate container)
                                05:30 FX refresh (ECB feed, offline fallback)
                                06:00 recurring rules → transactions (catches up missed days)
                                06:15 budget checks → notifications (80% / exceeded)
```

```
apps/api   src/lib/*   pure, unit-tested logic: fx, categorize (rules + Naive Bayes), recurring, periods, csv, receipt
           src/routes  Express routers           src/services.ts  DB-backed services
           src/worker.ts  cron jobs              src/seed.ts      demo data
apps/web   src/pages   Dashboard, Transactions, Budgets, Recurring, Import, Reports, Settings
samples/   bank-statement-hdfc-style.csv: try it on the Import page
```

## Features

| Area | What it does |
|---|---|
| **Transactions** | Add, edit and delete, with search and filters (type, category, source, date range), sorting, pagination, bulk recategorise/delete and CSV export. Amounts are always positive, with an `EXPENSE`/`INCOME` type. |
| **Auto-categorisation** | Applied in priority order. ① Your learned rules: when you change a transaction's category, SpendWise remembers the description's most distinctive word. ② About 120 built-in merchant keywords (Swiggy, Zomato, Uber, Ola, BigBasket, Amazon, Netflix, BESCOM, Airtel…). ③ A multinomial **Naive Bayes** model trained on your own manually-categorised history, used only above 60% confidence. A ✨ marks anything that was auto-categorised, and the add form shows a live suggestion as you type. |
| **CSV import** | Upload → column mapping is guessed (separate Debit/Credit columns *or* a signed Amount, a Dr/Cr column, a currency column) → preview → import. Handles `14/03/2026`, `14-Mar-26`, `Mar 14, 2026`, `1,23,456.78`, `(250.00)` and `120 Dr`. **Re-importing the same statement skips duplicates**, while two identical coffees on the same day are both kept. |
| **Receipt OCR (stub)** | Upload a photo and the stub engine returns realistic receipt lines. A real parser then extracts merchant, date, total, currency and line items and pre-fills the form. You can also paste text from any real OCR tool. To add real OCR, swap `stubOcr()` for Tesseract, Google Vision or Textract; nothing else changes. |
| **Budgets** | Weekly or monthly, overall or per category, with a configurable alert % (default 80). Each shows % used, remaining, a daily allowance, an end-of-period **projection at the current pace**, and a burn-down chart (actual vs ideal). Notifications go out once per budget per period. |
| **Recurring** | `daily`, `weekly:MON`, `monthly:1`, `monthly:last` or `yearly:03-15`. Day 31 is clamped to the month's last day. **Missed runs are caught up** and booking is idempotent. You can pause, resume, book one now, or run everything due. |
| **Multi-currency** | Nine currencies. Every transaction stores `amount`, `currency`, the `fxRate` at booking time and `amountBase` in your base currency. Changing the base currency in Settings re-values everything. Rates refresh daily from the free ECB feed, with static fallbacks when offline. |
| **Reports** | Monthly KPIs (spend, income, net, savings rate, change vs last month), 12-month cashflow, category breakdown, a daily-spend heat calendar, income sources and top merchants. |
| **PWA** | Manifest, service worker (offline app shell), mobile bottom navigation and camera capture for receipts. |
| **Security** | bcrypt passwords, JWT in an httpOnly SameSite cookie, Zod on every input, per-user row checks on every query, helmet, rate limits (10/min on auth), a CORS whitelist and uploads kept in memory with size limits. |

## Changes from the original spec

- **Login.** The spec's login skipped Zod and returned the token for localStorage, which is open to XSS. Login now validates input, and the JWT lives in an **httpOnly cookie** behind a same-origin proxy (a Bearer header still works for API clients).
- **Currency conversion.** `convertToBase` returned 1.0 for every pair except USD→INR. It now uses proper cross-rates through USD for nine currencies, refreshed daily.
- **Sign convention.** The spec mixed conventions: the summary expected negative expenses, while the worker stored `amount × −1` but a positive `amountBase`. Amounts are now always positive with an explicit `type`.
- **CSV import.** The spec wrote files to `/tmp`, ignored debit/credit columns, couldn't parse `DD/MM/YYYY`, didn't convert currency and duplicated rows on re-import. All of these are fixed, and uploads stay in memory.
- **Monthly summary.** The spec's end-date maths (`setMonth(+1)` then `setDate(0)`) cut off the last day's transactions. It now uses half-open `[start, nextMonthStart)` windows in UTC.
- **Recurring worker.** It always advanced by one month, and a missed 06:00 run lost that occurrence. It now follows the rule's pattern, catches up and is idempotent.
- **Prisma schema.** Uniqueness constraints, indexes and cascades were added, plus `Notification`, `CategoryRule` (learned rules) and `FxRate` models, and Decimal precision for money.

## Tests

- `apps/api/test/lib.test.ts`: 14 unit tests (Node's built-in test runner via `tsx`) covering FX cross-rates, keyword, user-rule and ML categorisation, recurring dates (Feb 29, month-end, catch-up), budget burn and projection, Indian bank CSV formats and dedupe, and receipt parsing.
- `apps/api/test/api.test.ts`: Supertest HTTP checks for the auth guard, forged tokens, Zod validation errors and JSON 404s.
- `apps/web/src/lib/format.test.ts`: Vitest tests for Indian digit grouping, month maths and query strings.
- `.github/workflows/ci.yml`: type-checks, tests and builds every app, then boots the full stack.

Run the tests locally with `.\runall.cmd test`. They run inside a Node container, so Node doesn't need to be installed.
