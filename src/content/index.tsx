import { render } from 'preact';
import themeCss from '../ui/styles/theme.css?inline';
import { DashboardApp } from '../ui/components/DashboardApp';
import { isExtensionContextValid, sendRuntimeMessage } from '../shared/browser';
import { formatCurrency, formatPercent } from '../shared/format';
import { computePortfolioMetrics } from '../finance/analytics';
import { loadAccountData, loadGlobalState } from '../storage/repository';
import { detectBoidFromDomOrSession } from '../sync/domScraper';
import { isSyncOverlayLocked } from '../sync/syncEngine';

const PANEL_HOST_ID = 'ms-analytics-shadow-host';
const SUMMARY_BAR_ID = 'ms-portfolio-summary-host';

let dashboardMounted = false;
let dashboardRoot: HTMLElement | null = null;
let userDismissedDashboard = false;

function mountDashboardOverlay(): void {
  if (!isExtensionContextValid()) return;
  if (window.location.hash.includes('/login')) {
    unmountDashboardOverlay();
    return;
  }

  let host = document.getElementById(PANEL_HOST_ID);
  if (!host) {
    host = document.createElement('div');
    host.id = PANEL_HOST_ID;
    document.body.appendChild(host);
  }

  const isMobile = window.innerWidth < 1024;
  const sidebar = document.querySelector<HTMLElement>(
    '.ms-side-nav, app-sidebar, .sidebar, .left-sidebar'
  );
  const header = document.querySelector<HTMLElement>('app-header, .header, .top-nav, .navbar');
  const left = sidebar && !isMobile ? sidebar.offsetWidth : 0;
  const top = header && !isMobile ? header.offsetHeight : 0;

  host.style.cssText = `
    position: fixed !important;
    top: ${top}px !important;
    left: ${left}px !important;
    right: 0 !important;
    bottom: 0 !important;
    z-index: 99999 !important;
    overflow-y: auto !important;
    display: block !important;
  `;

  if (dashboardMounted && host.shadowRoot) return;

  const shadow = host.shadowRoot ?? host.attachShadow({ mode: 'open' });
  shadow.replaceChildren();

  const styleEl = document.createElement('style');
  styleEl.textContent = themeCss;
  shadow.appendChild(styleEl);

  const appContainer = document.createElement('div');
  shadow.appendChild(appContainer);

  render(
    <DashboardApp
      mode="injected"
      onExitInjected={() => {
        userDismissedDashboard = true;
        unmountDashboardOverlay();
        if (window.location.hash.includes('/dashboard')) {
          window.location.hash = '#/portfolio';
        }
      }}
    />,
    appContainer
  );
  dashboardRoot = appContainer;
  dashboardMounted = true;
}

function unmountDashboardOverlay(): void {
  // Must be the element the app was rendered into, or its listeners and timers keep running
  if (dashboardRoot) render(null, dashboardRoot);
  dashboardRoot = null;
  document.getElementById(PANEL_HOST_ID)?.remove();
  dashboardMounted = false;
}

/**
 * Renders a compact Shadow DOM summary bar above the native Mero Share #/portfolio table.
 */
async function renderPortfolioSummaryBar(): Promise<void> {
  if (!isExtensionContextValid()) return;
  if (!window.location.hash.includes('/portfolio')) {
    document.getElementById(SUMMARY_BAR_ID)?.remove();
    return;
  }

  const anchor = document.querySelector('.page-title-wrapper, app-portfolio h1, table');
  if (!anchor || !anchor.parentElement) return;

  const global = await loadGlobalState();
  const detectedBoid = detectBoidFromDomOrSession();
  const userKey = detectedBoid || global.activeUserKey || 'default';
  const account = await loadAccountData(userKey);
  if (account.portfolio.length === 0) return;

  const metrics = computePortfolioMetrics({
    holdings: account.portfolio,
    marketData: global.marketCache?.data ?? {},
    bonusShares: account.bonusShares,
    lots: account.lots,
    settings: global.settings,
    scripDirectory: global.scripDirectory,
  });

  let host = document.getElementById(SUMMARY_BAR_ID);
  if (!host) {
    host = document.createElement('div');
    host.id = SUMMARY_BAR_ID;
    host.style.margin = '12px 0';
    anchor.parentElement.insertBefore(host, anchor.nextSibling);
  }

  const shadow = host.shadowRoot ?? host.attachShadow({ mode: 'open' });
  shadow.replaceChildren();

  const styleEl = document.createElement('style');
  styleEl.textContent = themeCss;
  shadow.appendChild(styleEl);

  const nf = global.settings.numberFormat;
  const wrap = document.createElement('div');
  shadow.appendChild(wrap);

  render(
    <div className="ms-root" data-theme={global.settings.theme}>
      <div
        className="ms-card"
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 16,
          flexWrap: 'wrap',
          padding: '12px 18px',
        }}
      >
        <div style={{ display: 'flex', gap: 22, flexWrap: 'wrap' }} className="ms-num">
          <div>
            <div style={{ fontSize: '0.66rem', color: 'var(--text-dim)', textTransform: 'uppercase', fontWeight: 700 }}>
              Live Value
            </div>
            <div style={{ fontSize: '1.05rem', fontWeight: 800 }}>
              {formatCurrency(metrics.totalValue, nf)}
            </div>
          </div>
          <div>
            <div style={{ fontSize: '0.66rem', color: 'var(--text-dim)', textTransform: 'uppercase', fontWeight: 700 }}>
              Today's P/L
            </div>
            <div style={{ fontSize: '1.05rem', fontWeight: 800 }} className={metrics.totalDayPL >= 0 ? 'ms-pos' : 'ms-neg'}>
              {formatCurrency(metrics.totalDayPL, nf, { signed: true })} ({formatPercent(metrics.totalDayPLPct)})
            </div>
          </div>
          <div>
            <div style={{ fontSize: '0.66rem', color: 'var(--text-dim)', textTransform: 'uppercase', fontWeight: 700 }}>
              Total P/L
            </div>
            <div style={{ fontSize: '1.05rem', fontWeight: 800 }} className={metrics.totalPL >= 0 ? 'ms-pos' : 'ms-neg'}>
              {formatCurrency(metrics.totalPL, nf, { signed: true })} ({formatPercent(metrics.totalPLPct)})
            </div>
          </div>
        </div>
        <button
          type="button"
          className="ms-btn sm accent"
          onClick={() => {
            userDismissedDashboard = false;
            window.location.hash = '#/dashboard';
            mountDashboardOverlay();
          }}
        >
          Open Analytics Dashboard
        </button>
      </div>
    </div>,
    wrap
  );
}

function handleRouteChange(): void {
  // Never unmount the dashboard overlay while a silent sync is running behind it
  if (isSyncOverlayLocked()) {
    return;
  }

  const hash = window.location.hash;
  if (hash.includes('/login')) {
    userDismissedDashboard = false;
    unmountDashboardOverlay();
    document.getElementById(SUMMARY_BAR_ID)?.remove();
    return;
  }

  // Notify background if a 16-digit BOID is visible
  const boid = detectBoidFromDomOrSession();
  if (boid) {
    sendRuntimeMessage({ type: 'SET_ACTIVE_USER', userKey: boid }).catch(() => {});
  }

  if (hash.includes('/dashboard')) {
    if (!userDismissedDashboard) {
      mountDashboardOverlay();
    }
    document.getElementById(SUMMARY_BAR_ID)?.remove();
  } else {
    userDismissedDashboard = false;
    unmountDashboardOverlay();
    if (hash.includes('/portfolio')) {
      setTimeout(() => renderPortfolioSummaryBar().catch(() => {}), 500);
    } else {
      document.getElementById(SUMMARY_BAR_ID)?.remove();
    }
  }
}

// Event-driven SPA routing + debounced MutationObserver
let observerTimer: number | null = null;
const observer = new MutationObserver(() => {
  if (!isExtensionContextValid()) {
    observer.disconnect();
    return;
  }
  if (isSyncOverlayLocked()) return;
  if (observerTimer) window.clearTimeout(observerTimer);
  observerTimer = window.setTimeout(() => {
    if (isSyncOverlayLocked()) return;
    if (
      window.location.hash.includes('/dashboard') &&
      !userDismissedDashboard &&
      !document.getElementById(PANEL_HOST_ID)
    ) {
      mountDashboardOverlay();
    } else if (
      window.location.hash.includes('/portfolio') &&
      !document.getElementById(SUMMARY_BAR_ID)
    ) {
      renderPortfolioSummaryBar().catch(() => {});
    }
  }, 350);
});

window.addEventListener('hashchange', handleRouteChange);
window.addEventListener('resize', () => {
  if (dashboardMounted) mountDashboardOverlay();
});

observer.observe(document.body, { childList: true, subtree: true });
setTimeout(handleRouteChange, 400);
