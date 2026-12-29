# Mero Share Integrated Stock Tracker (v4.0)

<p align="center">
  <img src="assets/icon-128.png" width="128" height="128" alt="Mero Share Tracker Logo">
</p>

<p align="center">
  <strong>Privacy-first portfolio analytics, NEPSE tax/fee engine, family BOID consolidation, and live alerts for Mero Share Nepal</strong><br>
  Built with TypeScript + Preact + Vite for <strong>Chrome MV3</strong>, <strong>Edge</strong>, and <strong>Firefox MV3</strong>.
</p>

---

## ✨ What's Included in v4.0

### 📊 Portfolio Intelligence & Extension UX
- **Unified Live-LTP Analytics** — Every KPI card, chart, weight, and export calculates from a single live-enriched source of truth.
- **Today's Portfolio P/L & Live Toolbar Badge** — Track real-time daily gains/losses (Rs. and %) right on the dashboard, toolbar popup, and browser icon badge.
- **Standalone Offline Dashboard & Side Panel / Sidebar** — Analyze your portfolio, run simulators, and inspect family holdings anytime—even when Mero Share is logged out or offline.
- **Family Consolidated View (Multi-BOID)** — Manage multiple family Mero Share accounts with custom labels, blended weighted WACC, per-account breakdown, and background alerts/snapshots across all accounts.
- **Portfolio Equity Curve** — Interactive 7D / 1M / 3M / 6M / 1Y / ALL chart tracking Portfolio Value vs. Invested Capital, Max Drawdown, and optional NEPSE Index overlay.
- **Nepali (Lakh/Crore) & International Numbering** — Switch seamlessly between `Rs. 12,34,567` (Lakhs/Crores) and `Rs. 1,234,567`.

### 🧮 NEPSE Tax, Fee & Planning Engine
- **Exit Planner (3.75% / 5% / 10% CGT)** — Exact SEBON brokerage slabs (`0.36%` down to `0.24%`, min Rs. 10), SEBON fee (`0.015%`), DP fee (`Rs. 25`), and exact CGT tier selection.
- **Lot-Level CGT & LTCG Countdown** — Track purchase dates to separate Short-Term (`5%`) vs. Long-Term (`>365 days`, `3.75%`) units. Rates in force since 22 September 2026; logged sales use the rate on their own date and calculate exact rupee tax savings from holding past 365 days.
- **Net Walk-Away Value, Realized P/L & XIRR** — See true after-fee, after-tax liquidation value plus Newton-Raphson annualized XIRR.
- **True Breakeven & 20% Net Goal Solver** — Solves exact exit prices accounting for tiered fees and CGT.
- **Trade History** — Sync brings in the past buys, sales, IPOs, bonus and right shares of every stock you hold, plus IPOs you were allotted, from Mero Share's own history page, with nothing to download or upload, and with profit after fees and CGT for each sale. Mero Share records no sale prices, so enter the real ones, or click **Estimate missing prices** to use that day's closing price, marked "est.".
- **WACC Simulator, Pending Bonus Adjusted WACC & Position Sizing** — Average-down simulator, displayed Adj. WACC in holdings, and fixed-fractional risk sizing.
- **Sector Rebalancing Planner & HHI Diversification Score** — Set target sector weights and see exact buy/trim rupee deltas.

### 🔔 Corporate Actions, IPO/ASBA & Alerts
- **Smart Corporate Action Projections** — Calculates your exact expected bonus shares, net cash dividend (after 5% tax on the cash and on the bonus at par), right share cash needed, book-closure countdown, and post-adjustment theoretical price.
- **IPO / ASBA Analytics** — Syncs open issues and application report to calculate your real IPO allotment hit rate and blocked ASBA cash.
- **Multi-Alert Center & Watchlist** — Unlimited alerts per scrip (Price Above, Price Below, Daily +%/−% Move, ±10% Circuit Breaker) plus a non-owned scrip Watchlist.
- **Broker TMS Launch & Research Links** — Configure your NEPSE Broker Number (e.g., `58` → `tms58.nepsetms.com.np`) plus 1-click links to Nepsense, NEPSE Official, ShareSansar, NepseAlpha, and Chukul.

### 🔒 Privacy, Security & Portability
- **Zero-Server Architecture & Shadow DOM Isolation** — No publisher backend, zero external Google Fonts or CDN scripts, zero inline event handlers, and strict Mero Share API allowlisting.
- **AES-GCM 256-bit Encrypted Backups** — Export and restore password-encrypted JSON backups (PBKDF2 SHA-256 + AES-GCM) alongside backward-compatible legacy v3 JSON restore.
- **Fixed Host List** — Besides Mero Share, the extension can reach only ShareSansar (live prices, dividends, right shares) and two previous-close mirrors used when ShareSansar is down. They never receive your scrips, units or BOID. If you turn on price estimates for past trades, ShareSansar is asked for whole-market prices on the days you traded, so it sees those dates, and could link them to your ShareSansar account if you are signed in there.
- **Opt-In Vedic Jyotish Tab** — Optional, per-BOID Sidereal Rashi, Nakshatra, Lagna, Panchang, and Vimshottari Dasha tab (disabled by default; enable in Settings).

---

## 🛠️ Build & Development

Requires **Node.js 20+**.

```bash
npm install

# Typecheck, run Vitest suite, build Chrome + Firefox MV3, and run Mozilla web-ext lint
npm run check

# Build unpacked extensions into dist/chrome and dist/firefox
npm run build

# Package release zips for Chrome Web Store, Firefox AMO, and AMO source review into releases/
npm run package
```

### Load Unpacked Locally
- **Chrome / Edge**: Open `chrome://extensions/` (or `edge://extensions/`), enable **Developer mode**, click **Load unpacked**, and select `dist/chrome`.
- **Firefox**: Open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on...**, and select `dist/firefox/manifest.json`.

---

## 📄 Documentation & Policies
- [Privacy Policy](PRIVACY_POLICY.md)
- [Store Publishing Guide (Chrome Web Store & Firefox AMO)](CHROME_STORE_PUBLISHING.md)
- [MIT License](LICENSE)

---

## ⚖️ Legal Disclaimer
Provided "as-is" for educational and personal portfolio tracking purposes only. **Not financial advice.** Optional Vedic/astrology insights are for entertainment purposes only.
