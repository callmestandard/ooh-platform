# OOH Platform

The operating system for outdoor advertising (billboards) in Nigeria.

- **Buyers** (agencies and brands) browse a public marketplace of billboards and send requests.
- **Media owners** list their boards for free and reply to requests.
- **Our team** (admins) checks availability with the owner, sends the buyer a quotation, and confirms the booking.

Live site: https://ooh-platform-xi.vercel.app

---

## Contents

1. [How a deal works](#how-a-deal-works)
2. [How money works](#how-money-works)
3. [Who uses it](#who-uses-it)
4. [Launch switches](#launch-switches)
5. [Where things are](#where-things-are)
6. [Running it on your computer](#running-it-on-your-computer)
7. [The database](#the-database)
8. [Testing](#testing)
9. [Deploying](#deploying)
10. [House rules](#house-rules)
11. [Things that will catch you out](#things-that-will-catch-you-out)

---

## How a deal works

```
Buyer finds a board on /marketplace
        │
        ▼
Buyer sends a request ────────────► Owner gets an email and replies with
(availability_requests)              availability and their price
        │                            (availability_responses / request_owner_prices)
        ▼
Admin builds a quotation from the request (quotations, quotation_lines)
and sends it to the buyer
        │
        ▼
Buyer accepts the quotation ──► one booking per board line is created
        │                        (bookings, with booking_financials alongside)
        ▼
Buyer pays by bank transfer, admin records the payment
        │
        ▼
Admin confirms the booking ──► owner is told, campaign goes ahead
```

The admin pages for this are **Requests** (`/dashboard/admin/requests`) and
**Quotations** (`/dashboard/admin/quotations`).

## How money works

- **Owners are never charged.** They always receive their full price.
- **Our margin is the difference** between the buyer's price and the owner's
  price, set per board line on the quotation. Board lines start at a 30%
  markup (`DEFAULT_MARKUP_PERCENT` in `src/components/quotations/AdminQuotations.tsx`);
  the admin can change it per line.
- **No percentage fee is added to invoices.**
- **Owner prices must never reach the buyer.** That is why a booking made from a
  quotation has no price on the `bookings` row (owners and buyers can both read
  it). Prices live in `booking_financials`, which only admins can read, and the
  server reads them when it builds an invoice (`src/app/api/invoice/route.ts`).
- **Payment is by bank transfer for now.** Paystack (online card payment) is
  built but switched off. See `ONLINE_PAYMENTS` below.

## Who uses it

Every account has one role (`profiles.role`). Each role has its own dashboard
under `/dashboard/<role>`.

| Role | Who | Home page (launch mode) |
|---|---|---|
| `agency` | A buyer: agency or brand | `/dashboard/agency/requests` |
| `owner` | A media owner | `/dashboard/owner/availability-requests` |
| `admin` | Our team | `/dashboard/admin/requests` |
| `client` | A brand that approves an agency's plan | `/dashboard/client` (hidden at launch) |
| `agent` | Someone reselling an owner's boards | `/dashboard/agent` (hidden at launch) |
| `marketer` | A member of an owner's sales team | `/dashboard/marketer` (hidden at launch) |

## Launch switches

The app is launching in a deliberately simple "MVP mode": a curated
marketplace where our team completes each booking by hand. Many advanced
tools are built but hidden. All the switches are in **`src/lib/mvp.ts`**,
each with a comment saying what it does:

| Switch | Now | What it does |
|---|---|---|
| `MVP_MODE` (`NEXT_PUBLIC_MVP_MODE`) | on | Hides advanced tools (MPOs, contracts, campaign planner, etc.) and limits each role to its launch pages (`RULES`). |
| `SHOW_PRICES` | off | Buyers see "Price on request" instead of board prices. |
| `SHOW_AVAILABILITY` | off | Buyers are never told a board is free; every booking is confirmed by our team. |
| `ONLINE_PAYMENTS` (`NEXT_PUBLIC_ONLINE_PAYMENTS`) | off | Paystack routes refuse to run. The payment checks must be fixed before this is switched on. |

Unverified boards are deliberately shown on the marketplace.

## Where things are

```
src/
  app/                 Pages and API routes (Next.js App Router: the folder path is the URL)
    page.tsx             Home page
    marketplace/         Public board marketplace
    boards/[id]/         A single board's public page
    dashboard/<role>/    Each role's dashboard (see "Who uses it")
    api/                 Server routes: PDFs, emails, imports, invoices, cron jobs
    p/ s/ o/ poe/ ...    Short public links (proposal, share, owner link, photo evidence)
  components/          Reusable pieces, grouped by area (quotations/, boards/, map/, ...)
    home/                The home page: the 3D drive (TheDrive, road-scene), the
                         night map of Nigeria, and the strip of real boards.
                         FullHome.tsx is the older page, shown when MVP_MODE is off
    public/RoadStrip     The animated road at the foot of public page headers
    ui/BoardPhoto        Shows a board photo resized for the screen: use it for every board photo
  lib/                 Logic shared between pages, one topic per file:
    board-carry.ts       Lets a board page open with the photo just tapped
    mvp.ts               Launch switches and which pages each role can open
    quotations*.ts       Quotation maths (prices, margins) and actions
    availability-requests.ts   Buyer requests and owner replies
    board-rates.ts       Which board prices a viewer is allowed to see
    email.ts             Every email the app sends
    supabase.ts          Database client for the browser (respects permissions)
    supabase-admin.ts    Database client for the server (bypasses permissions: server only)
    require-auth.ts      Checks who is calling an API route
    types.ts             Shared data shapes
supabase/migrations/   Every database change, numbered in order (001 to 070)
scripts/               Test, backup and data scripts (see "Testing");
                       geo/home-map.mjs redraws the home page's map of Nigeria
public/                Images, icons, and the service worker (sw.js)
supabase/legacy/       The original table setup, from before numbered migrations (see its README)
docs/                  Extra notes (ACTIVITY_HOOKS.md: what writes to the activity log)
```

The biggest pages are long (1,000 to 2,400 lines) but each starts with a short
comment saying what the page is for.

## Running it on your computer

You need Node.js 24 (the version set in `package.json`, and what Vercel uses).

1. Install packages: `npm install`
2. Copy `.env.example` to `.env.local` and fill in the values (ask the owner
   for them; never commit `.env.local`).
3. Start the app: `npm run dev`, then open http://localhost:3000

`.env.local` points at the **live** database (there is no separate test
database). Be careful: see [Testing](#testing).

Other commands:

| Command | What it does |
|---|---|
| `npm run build` | Builds the production version (catches errors the dev server misses) |
| `npm run lint` | Checks the code style (should report 0 errors) |
| `npx tsc --noEmit` | Checks the types |

## The database

Supabase (Postgres) project `hqbnmwwurbqlrfebfqfe`.

- **Every change is a numbered file** in `supabase/migrations/`. To apply one,
  paste it into the Supabase SQL editor. All files up to `070` are applied to
  the live database. A new change gets the next number.
- **Permissions are enforced in the database** with row-level security (RLS),
  not only in the app. When you add a table, add its RLS policies in the same
  file, and say in the header comment who can read or change it.
- **Write an "undo" section** at the end of a new migration where you can
  (`061_quotations.sql` is a good example). Older migrations mostly don't have one.
- **Backups:** `node scripts/backup.mjs` saves every table as JSON into
  `backups/` (never committed; it contains personal data).

## Testing

There is no staging database, so tests run against the live one. The rule:
**every test makes clearly tagged throwaway data and deletes it at the end,
even if the test fails.**

The test scripts are `scripts/verify-*.mjs`. Each one says at the top what it
checks and how to run it. Most need the app running locally:

```
npm run dev
node scripts/verify-invoice-pdf.mjs http://localhost:3000
```

Each prints a table of PASS/FAIL checks, with a last check confirming the test
data is gone. Copy an existing script when you write a new one.

Before calling a change done, also check it in the browser.

## Deploying

- **Pushing to `main` deploys to the live site** (Vercel, automatically, in
  about 2 minutes). Other branches get a preview link behind a Vercel login.
- The live site's settings (keys, switches) are in Vercel's environment
  variables, not in `.env.local`.
- Two scheduled jobs run on Vercel (`vercel.json`): a weekly reminder to owners
  (`/api/owner-reminders`, Mondays) and a daily summary email to the team
  (`/api/ops-digest`).

## House rules

- **Inline styles are deliberate.** Pages use `style={{ ... }}` rather than CSS
  files or Tailwind classes. Keep to that.
- **This is Next.js 16.** Some APIs differ from older versions. Check
  `node_modules/next/dist/docs/` before writing Next.js code (see `AGENTS.md`).
- **One feature per commit, described in plain English** (look at `git log`).
  The git history is the best record of what was built and why.
- **Comments explain why, in plain English**, especially for anything about
  money, permissions or privacy.
- **On Windows**, write commit messages to a file and use `git commit -F <file>`;
  inline messages with double quotes break in PowerShell.

## Things that will catch you out

- **Stale page in the browser during development?** An old service worker may
  be serving cached files. `public/sw.js` only caches `/_next/static/` and does
  nothing on localhost, but an older one may still be installed: unregister it
  in the browser's dev tools.
- **Owner prices and buyer prices are kept apart on purpose.** Before showing a
  price anywhere, check who can see that page. `src/lib/board-rates.ts` decides
  which rates a viewer may see.
- **`supabase-admin.ts` bypasses all permissions.** Only use it in server code
  (`src/app/api/...`), and only after checking who is calling (`requireAuth`).
- **"Price on request" is not a bug.** That is `SHOW_PRICES` being off.
