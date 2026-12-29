# Store Publishing Guide (Chrome Web Store & Firefox AMO)

This guide keeps your **Chrome Web Store**, **Firefox Add-ons (AMO)**, and **Microsoft Edge Add-ons** listings aligned with the v4.0 codebase.

## Single Purpose Statement
Enhance Mero Share Nepal with local-first portfolio analytics, NEPSE tax/fee planning, multi-BOID family consolidation, IPO/ASBA tracking, and price/corporate-action alerts.

## Build Artifacts (`npm run package`)
Running `npm run package` (or `./package.sh`) produces three clean artifacts in `releases/`:
1. `meroshare-analytics-chrome-v4.0.0.zip` — Upload to Chrome Web Store & Edge Add-ons (`background.service_worker` + `side_panel`).
2. `meroshare-analytics-firefox-v4.0.0.zip` — Upload to Firefox Add-on Developer Hub (`background.scripts` + `sidebar_action` + `browser_specific_settings.gecko`).
3. `meroshare-analytics-source-v4.0.0.zip` — Upload as the **Source Code Archive** for Firefox AMO reviewers (contains `src/`, `scripts/`, `package.json`, `package-lock.json`, and build instructions).

## AMO Reviewer Build Instructions (Paste into AMO Submission Notes)
```text
Environment: Node.js 22.x (LTS), npm 10+
Build command:
  npm ci
  npm run build:firefox
Output directory:
  dist/firefox/
The generated files in dist/firefox/ match the uploaded XPI/ZIP bundle.
```

## Permissions Justification (CWS & AMO)
- **`storage`**: Stores synced portfolio holdings, multi-BOID profiles, tax lots, alerts, watchlists, and history strictly on-device.
- **`alarms`**: Runs market-hours-aware LTP refresh checks, price/circuit alert evaluations, and daily net-worth snapshots.
- **`notifications`**: Displays local desktop notifications when user-configured price targets or corporate actions trigger.
- **`sidePanel` (Chrome only)**: Lets users view their offline portfolio dashboard in Chrome's side panel.
- **`host_permissions` (Mero Share)**: `https://meroshare.cdsc.com.np/*` and `https://webbackend.cdsc.com.np/*`, to show the dashboard and sync the user's own data.
- **`host_permissions` (public market data)**: `https://www.sharesansar.com/*` for live prices, dividends and right shares, plus `https://fix-previous-ltp.vercel.app/*` and `https://fixes-5elg.onrender.com/*` as previous-close fallbacks. No scrips, units or account numbers are sent to them. Only if the user turns on price estimates, ShareSansar receives the dates of past trades, with its own cookies.

## Pre-Publish Checklist
- [ ] Run `npm run check` (`typecheck` + `test` + dual `build` + `web-ext lint` — zero errors).
- [ ] Load `dist/chrome` in Chrome and verify popup, side panel, standalone dashboard, Shadow DOM overlay on `#/dashboard`, and Sync.
- [ ] Load `dist/firefox` in Firefox (`about:debugging`) and verify popup, sidebar, live prices, and Sync.
- [ ] Verify Privacy Policy URL (`https://github.com/shadowmonarchftw-star/meroshare-analytics/blob/main/PRIVACY_POLICY.md`) is live and matches `PRIVACY_POLICY.md`.
- [ ] Upload `releases/meroshare-analytics-chrome-v4.0.0.zip` to CWS and `releases/meroshare-analytics-firefox-v4.0.0.zip` + `meroshare-analytics-source-v4.0.0.zip` to AMO.
