import { render } from 'preact';
import { useCallback, useEffect, useState } from 'preact/hooks';
import '../ui/styles/theme.css';
import type { AccountData, GlobalAppState, UserSettings } from '../shared/types';
import { hasHostPermissions, openExtensionPage, sendRuntimeMessage } from '../shared/browser';
import { OPTIONAL_DATA_ORIGINS } from '../shared/constants';
import { loadAllAccounts, loadGlobalState, saveSettings, upsertProfile } from '../storage/repository';
import { BackupSettingsModal } from '../ui/components/BackupSettingsModal';
import { ToastStack, type ToastItem } from '../ui/components/Toast';

function OptionsApp() {
  const [global, setGlobal] = useState<GlobalAppState | null>(null);
  const [accounts, setAccounts] = useState<AccountData[]>([]);
  const [hasPerms, setHasPerms] = useState(true);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const toast = useCallback((message: string, kind: 'success' | 'error' | 'info' = 'info') => {
    const id = Date.now() + Math.random();
    setToasts((p) => [...p, { id, message, kind }]);
    setTimeout(() => setToasts((p) => p.filter((t) => t.id !== id)), 3500);
  }, []);

  const load = useCallback(async () => {
    const [g, accs, perms] = await Promise.all([
      loadGlobalState(),
      loadAllAccounts(),
      hasHostPermissions(OPTIONAL_DATA_ORIGINS),
    ]);
    setGlobal(g);
    setAccounts(accs);
    setHasPerms(perms);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (!global) return null;

  return (
    <div className="ms-root" data-theme={global.settings.theme}>
      <div className="ms-shell" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
        <BackupSettingsModal
          open={true}
          settings={global.settings}
          profiles={accounts.map((a) => a.profile)}
          hasOptionalPermissions={hasPerms}
          onClose={() => openExtensionPage('dashboard.html')}
          onSaveSettings={async (partial: Partial<UserSettings>) => {
            await saveSettings(partial);
            await load();
            sendRuntimeMessage({ type: 'UPDATE_BADGE' }).catch(() => {});
          }}
          onRenameProfile={async (userKey, label) => {
            await upsertProfile({ userKey, label });
            await load();
          }}
          onPermissionsGranted={() => {
            setHasPerms(true);
            sendRuntimeMessage({ type: 'REFRESH_MARKET_DATA', force: true }).catch(() => {});
            sendRuntimeMessage({ type: 'REFRESH_CORPORATE_ACTIONS', force: true }).catch(() => {});
          }}
          onRestored={load}
          onToast={toast}
        />
        <ToastStack toasts={toasts} />
      </div>
    </div>
  );
}

render(<OptionsApp />, document.getElementById('app')!);
