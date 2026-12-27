import fs from 'node:fs';
import path from 'node:path';

export const CORE_HOST_PERMISSIONS = [
  'https://meroshare.cdsc.com.np/*',
  'https://webbackend.cdsc.com.np/*',
];

export const OPTIONAL_HOST_PERMISSIONS = [
  'https://fix-previous-ltp.vercel.app/*',
  'https://fixes.netlify.app/*',
  'https://fixes-5elg.onrender.com/*',
  'https://www.sharesansar.com/*',
];

export function createManifest(target, version) {
  const isFirefox = target === 'firefox';

  const base = {
    manifest_version: 3,
    name: 'Mero Share Integrated Stock Tracker',
    short_name: 'MS Tracker',
    version,
    description:
      'Privacy-first portfolio analytics, NEPSE tax/fee calculators, family BOID consolidation, IPO/ASBA tracking, and alerts for Mero Share Nepal.',
    author: 'shadowmonarchftw-star',
    homepage_url: 'https://github.com/shadowmonarchftw-star/meroshare-analytics',
    icons: {
      16: 'assets/icon-16.png',
      48: 'assets/icon-48.png',
      128: 'assets/icon-128.png',
    },
    action: {
      default_title: 'Mero Share Analytics',
      default_popup: 'popup.html',
      default_icon: {
        16: 'assets/icon-16.png',
        48: 'assets/icon-48.png',
        128: 'assets/icon-128.png',
      },
    },
    options_ui: {
      page: 'options.html',
      open_in_tab: true,
    },
    permissions: isFirefox
      ? ['storage', 'alarms', 'notifications']
      : ['storage', 'alarms', 'notifications', 'sidePanel'],
    host_permissions: CORE_HOST_PERMISSIONS,
    optional_host_permissions: OPTIONAL_HOST_PERMISSIONS,
    background: isFirefox
      ? {
          scripts: ['background.js'],
        }
      : {
          service_worker: 'background.js',
        },
    content_scripts: [
      {
        matches: ['https://meroshare.cdsc.com.np/*'],
        js: ['content_script.js'],
        run_at: 'document_end',
      },
    ],
    content_security_policy: {
      extension_pages: "script-src 'self'; object-src 'self'",
    },
  };

  if (isFirefox) {
    base.browser_specific_settings = {
      gecko: {
        id: 'meroshare-tracker@shadowmonarchftw-star',
        strict_min_version: '128.0',
        data_collection_permissions: {
          required: ['none'],
        },
      },
    };
    base.sidebar_action = {
      default_title: 'Mero Share Analytics',
      default_panel: 'dashboard.html',
      default_icon: {
        16: 'assets/icon-16.png',
        48: 'assets/icon-48.png',
        128: 'assets/icon-128.png',
      },
    };
  } else {
    base.side_panel = {
      default_path: 'dashboard.html',
    };
  }

  return base;
}

export function readPackageVersion(rootDir) {
  const pkgPath = path.join(rootDir, 'package.json');
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  return pkg.version;
}
