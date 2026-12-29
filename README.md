# Kenledger

A calm, private notebook for your money. Record expenses across multiple accounts, watch balances update, see where your money went, and print clean reports — and keep everything in your own Google Sheet.

## Features (MVP)

- Onboarding (name → starting balance → first account) or one-tap demo data
- Unlimited accounts (Cash, Bank, Savings, Credit Card, Wallet, Other) with icon + colour
- Expense / Income / Transfer — transfers never count as spending or income
- Date defaults to the device's *today*; Today / Yesterday / any past date
- 7 default categories with sub-categories; add your own
- Activity: search, filters (account, type, category, date, amount), 4 sort orders
- Edit / delete with confirmation and **Undo**
- Analytics: Week / Month / Year, previous/next period, donut, category breakdown, trend chart, metrics, factual insights, % change vs previous period
- Calendar heat-map with per-day totals and entries
- Print report dialog (range, account, category, sections) → browser print / Save as PDF
- Accounts in any currency (INR, AED, USD, EUR, GBP, SAR, …); totals and analytics in your main currency at today's rate
- Currency converter with daily mid-market rates (and past dates), plus each account's balance in other currencies
- Transfers between currencies record what was sent and what was received
- Google Sheet as the only storage, synced across all your devices
- CSV export, JSON backup + restore, clear all
- Light / Dark / System theme, with colour palettes: Kenledger, Midnight Peach, Clay & Sky, Moss & Marigold, Monochrome Lime, plus your own named palettes (Settings → Appearance). Palette choice syncs through the sheet.
- PWA: installable; shows a "New version available" popup after each deploy, plus Settings → Check for updates
- Keyboard: press `n` anywhere to add an expense; accessible dialogs with focus trap

## Architecture

**Every transaction is the source of truth.** Balances are never stored:

```
balance = startingBalance + income − expenses + transfersIn − transfersOut
```

Transfers are stored as a single transaction (`accountId` = from, `toAccountId` = to), so editing or deleting one keeps both accounts consistent.

```
src/
  types/ledger.ts          data model
  store/ledgerStore.tsx    React context: data + UI state, persisted to localStorage
  services/                calculations, storage, export, import, demo
  utils/                   currency, dates, constants
  components/              UI primitives, forms, charts, print report, layout
  pages/                   Dashboard, Accounts, AccountDetails, Transactions, Analytics, Calendar, Settings, Onboarding
```

Stack: React 19, TypeScript, Vite, Tailwind CSS v4, Recharts, Lucide, vite-plugin-pwa.

## Develop

```bash
npm install
npm run dev
npm run build     # outputs dist/ with service worker
```

## Deploy (GitHub → Netlify)

1. `git init && git add . && git commit -m "Kenledger v1" && git remote add origin git@github.com:<you>/kenledger.git && git push -u origin main`
2. Netlify → **Add new site → Import from Git** → pick the repo. `netlify.toml` already sets build `npm run build`, publish `dist`, Node 22.
3. Every push to `main` redeploys automatically.

### Updates on devices

Kenledger runs as an installable app (PWA), so a phone keeps using the copy it already downloaded until it updates. After each Netlify deploy, open devices notice the new version (on open, when the app returns to the foreground, and every 30 minutes) and show **New version available → Update**. Unsaved changes are sent to the sheet before it reloads. **Settings → App → Check for updates** checks on demand. To release a numbered version, bump `version` in `package.json`; Settings shows it with the Netlify commit.

## Data: your Google Sheet

Kenledger stores **nothing** from your ledger in the browser. Everything lives in your own Google Sheet, reached through a small Apps Script web app (`google-apps-script/Code.gs`). The browser only remembers the script URL and secret phrase.

Setup (the app walks you through this on first open):

1. Create a Google Sheet, open **Extensions → Apps Script**, paste `google-apps-script/Code.gs`, change `SECRET`.
2. **Deploy → New deployment → Web app**, Execute as **Me**, access **Anyone**. Copy the Web app URL.
3. In Kenledger, paste the URL and secret. Do the same on every device.

The script creates four tabs: **Transactions** (dated, with signed amounts, safe to sort, filter and chart), **Accounts**, **Categories** (your custom ones) and **Settings**. Don't rename tabs or headers, or edit the ID columns.

Changes show instantly and are sent to the sheet in small batches; a "Saved to sheet" badge confirms. Offline changes are held and retried, and closing the tab with unsaved changes warns you. Other devices pick up changes when you switch back to the app, every minute while it's open, or via **Settings → Refresh now**.

## Exchange rates

Daily mid-market rates come from the free [fawazahmed0/currency-api](https://github.com/fawazahmed0/exchange-api) (with [open.er-api.com](https://www.exchangerate-api.com/docs/free) as a fallback). No API key needed. Only these public rates are cached in the browser, never your ledger.

If you change `Code.gs` later, use **Deploy → Manage deployments → Edit → New version** so the URL stays the same.

