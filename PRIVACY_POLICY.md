# Privacy Policy

**Mero Share Integrated Stock Tracker (v4.0)**  
*Last Updated: December 26, 2026*

---

## 🛡️ Privacy-First, Zero-Server Guarantee

Mero Share Integrated Stock Tracker ("the Extension") operates with a **Zero-Server, Local-First** architecture. Your portfolio, WACC, BOIDs, alerts, notes, and optional birth details stay **strictly on your device**.

## 1. Data Storage & Encryption
- **Extension Local Storage Only**: All account profiles, portfolio holdings, lots, transaction history, alerts, watchlists, notes, net worth history, and optional Vedic birth profiles are stored exclusively in browser extension storage (`storage.local`). We do **not** use `storage.sync` and we do **not** store personal profile details in Mero Share's page `localStorage`.
- **Encrypted Backups**: You can export all local data as either plaintext JSON or a **PBKDF2 + AES-GCM 256-bit password-encrypted JSON** file. Passphrases are never stored or transmitted.
- **No Credentials Handled**: The Extension never asks for, reads, or stores your Mero Share password or CRN/PIN. It reuses your active browser session token while you are logged in to Mero Share.

## 2. Network Requests Transparency
The Extension does **not** load remote fonts, remote icon packs, tracking pixels, ads, or analytics SDKs. Network requests are strictly limited to:

1. **Mero Share Official Backend** (`https://webbackend.cdsc.com.np/api/*`): Used during Sync to read your portfolio, purchase source/WACC, transaction history, and ASBA/IPO reports using your active Mero Share session. The background proxy strictly enforces both the sender origin (`meroshare.cdsc.com.np`) and the `webbackend.cdsc.com.np/api/` URL allowlist.
2. **Public Previous-Close Mirrors** (`fix-previous-ltp.vercel.app`, `fixes-5elg.onrender.com`): Public read-only JSON feeds of previous closing prices, contacted only when ShareSansar's price page is unavailable. No portfolio holdings or BOIDs are sent to these hosts.
3. **Public ShareSansar Pages** (`www.sharesansar.com`): Public read-only live price, dividend and right-share tables. The full public tables are downloaded, so the request does not reveal which scrips you hold. Only if you click **Estimate missing prices** (or turn it on in Settings), the Extension also asks for the whole-market table of the days on which you traded. That form only works with ShareSansar's cookies, so ShareSansar sees those dates and, if you are signed in to ShareSansar in the same browser, could link them to your ShareSansar account. It never receives your scrips, units, prices or Mero Share account. You can turn this off in Settings at any time.
4. **User-Initiated External Links** (`nepsense.com`, `nepalstock.com.np`, `sharesansar.com`, `nepsealpha.com`, `chukul.com`, and your configured `tmsXX.nepsetms.com.np` broker portal): Only opened in a new tab when you explicitly click them.

## 3. Permissions Explained

| Permission | Purpose |
| :--- | :--- |
| `storage` | Store portfolio metrics, multi-BOID profiles, alerts, notes, and history locally |
| `alarms` | Market-hours-aware background price/alert checks and daily net-worth snapshots |
| `notifications` | Local desktop notifications for price targets, ±10% circuits, and corporate actions |
| `sidePanel` (Chrome) / `sidebar_action` (Firefox) | Optional side-panel view of your offline dashboard |
| `host_permissions` for `meroshare.cdsc.com.np`, `webbackend.cdsc.com.np` | Inject the Shadow DOM analytics dashboard and sync Mero Share data |
| `host_permissions` for `www.sharesansar.com` and the previous-close mirrors | Download public prices and corporate action tables. Granted at install |

## 4. Data Control & Deletion
- Uninstall the extension to delete all locally stored extension data immediately.
- Use **Copy Redacted Debug Info** in Settings if reporting an issue—it strips all BOIDs, holdings, notes, and balances.

## 5. Open Source Verification
Source code is publicly auditable at: https://github.com/shadowmonarchftw-star/meroshare-analytics
