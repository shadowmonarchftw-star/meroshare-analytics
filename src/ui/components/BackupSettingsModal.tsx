import { useState } from 'preact/hooks';
import type {
  AccountProfile,
  InvestorType,
  NumberFormatMode,
  UserSettings,
} from '../../shared/types';
import { OPTIONAL_DATA_ORIGINS } from '../../shared/constants';
import { getKathmanduDateParts } from '../../shared/marketHours';
import { requestHostPermissions } from '../../shared/browser';
import { CGT_LABELS } from '../../finance/nepseFees';
import {
  buildRedactedDiagnostics,
  exportFullBackup,
  importBackupJson,
} from '../../storage/repository';
import { Modal } from './Modal';
import { IconDownload, IconShield } from './Icons';

interface Props {
  open: boolean;
  settings: UserSettings;
  profiles: AccountProfile[];
  hasOptionalPermissions: boolean;
  onClose: () => void;
  onSaveSettings: (partial: Partial<UserSettings>) => Promise<void>;
  onRenameProfile: (userKey: string, label: string) => Promise<void>;
  onPermissionsGranted: () => void;
  onRestored: () => Promise<void>;
  onToast: (msg: string, kind: 'success' | 'error' | 'info') => void;
}

export function BackupSettingsModal({
  open,
  settings,
  profiles,
  hasOptionalPermissions,
  onClose,
  onSaveSettings,
  onRenameProfile,
  onPermissionsGranted,
  onRestored,
  onToast,
}: Props) {
  const [brokerInput, setBrokerInput] = useState(
    settings.brokerNumber ? String(settings.brokerNumber) : ''
  );
  const [holidayInput, setHolidayInput] = useState(settings.customHolidays.join(', '));
  const [backupPass, setBackupPass] = useState('');
  const [restorePass, setRestorePass] = useState('');
  const [labelDrafts, setLabelDrafts] = useState<Record<string, string>>(() =>
    Object.fromEntries(profiles.map((p) => [p.userKey, p.label]))
  );

  const handleGrantPermissions = async () => {
    const ok = await requestHostPermissions(OPTIONAL_DATA_ORIGINS);
    if (ok) {
      onToast('Live market & ShareSansar permissions granted!', 'success');
      onPermissionsGranted();
    } else {
      onToast('Permission request was dismissed.', 'info');
    }
  };

  const handleExport = async (encrypted: boolean) => {
    try {
      const env = await exportFullBackup(encrypted ? backupPass : undefined);
      const blob = new Blob([JSON.stringify(env, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const date = getKathmanduDateParts().dateStr;
      a.download = encrypted
        ? `MS_Encrypted_Backup_${date}.json`
        : `MS_Backup_v2_${date}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 500);
      onToast(
        encrypted ? 'AES-GCM encrypted backup exported!' : 'Plaintext backup exported!',
        'success'
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Export failed.', 'error');
    }
  };

  const handleImportFile = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json';
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        const json = JSON.parse(text);
        const res = await importBackupJson(json, restorePass);
        onToast(
          `Restored ${res.importedAccounts} account(s)${res.encrypted ? ' (decrypted)' : ''}!`,
          'success'
        );
        await onRestored();
      } catch (err) {
        onToast(err instanceof Error ? err.message : 'Restore failed.', 'error');
      }
    };
    input.click();
  };

  const handleCopyDiagnostics = async () => {
    const diag = await buildRedactedDiagnostics();
    await navigator.clipboard.writeText(JSON.stringify(diag, null, 2));
    onToast('Redacted zero-PII diagnostics copied to clipboard!', 'info');
  };

  return (
    <Modal
      open={open}
      wide
      title="Settings, Permissions & Encrypted Backup"
      subtitle="All data stays strictly local in your browser."
      onClose={onClose}
    >
      {/* Optional Host Permissions */}
      <div
        className={`ms-banner ${hasOptionalPermissions ? 'info' : 'warn'}`}
        style={{ marginBottom: 16 }}
      >
        <div>
          <strong>Live Market LTP & ShareSansar Corporate Actions</strong>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-dim)', marginTop: 2 }}>
            {hasOptionalPermissions
              ? 'On. Prices, dividends and right shares come from ShareSansar.'
              : 'Site access is off. Allow it once to get live prices and dividend alerts.'}
          </div>
        </div>
        {!hasOptionalPermissions && (
          <button type="button" className="ms-btn sm primary" onClick={handleGrantPermissions}>
            <IconShield size={14} /> Enable Live Feeds
          </button>
        )}
      </div>

      {/* Core Preferences */}
      <div className="ms-form-row">
        <div className="ms-field">
          <label>Numbering Format</label>
          <select
            className="ms-select"
            value={settings.numberFormat}
            onChange={(e) =>
              onSaveSettings({
                numberFormat: (e.target as HTMLSelectElement).value as NumberFormatMode,
              })
            }
          >
            <option value="nepali">Nepali / South Asian (12,34,567 • Lakh/Cr)</option>
            <option value="international">International (1,234,567 • K/M)</option>
          </select>
        </div>

        <div className="ms-field">
          <label>Default CGT Tax Tier</label>
          <select
            className="ms-select"
            value={settings.defaultInvestorType}
            onChange={(e) =>
              onSaveSettings({
                defaultInvestorType: (e.target as HTMLSelectElement).value as InvestorType,
              })
            }
          >
            {(Object.keys(CGT_LABELS) as InvestorType[]).map((k) => (
              <option key={k} value={k}>
                {CGT_LABELS[k]}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="ms-form-row">
        <div className="ms-field">
          <label>Your NEPSE Broker # (for 1-Click TMS)</label>
          <div style={{ display: 'flex', gap: 6 }}>
            <input
              type="number"
              min="1"
              max="200"
              placeholder="e.g. 58"
              className="ms-input ms-num"
              style={{ flex: 1 }}
              value={brokerInput}
              onInput={(e) => setBrokerInput((e.target as HTMLInputElement).value)}
            />
            <button
              type="button"
              className="ms-btn accent"
              onClick={() => {
                const n = parseInt(brokerInput, 10);
                onSaveSettings({ brokerNumber: Number.isInteger(n) && n >= 1 && n <= 200 ? n : null });
                onToast('Broker TMS number saved.', 'success');
              }}
            >
              Save
            </button>
          </div>
        </div>

        <div className="ms-field">
          <label>Single-Stock Concentration Alert (%)</label>
          <input
            type="number"
            min="5"
            max="100"
            className="ms-input ms-num"
            value={settings.concentrationThresholdPct}
            onChange={(e) =>
              onSaveSettings({
                concentrationThresholdPct: Math.max(
                  5,
                  Math.min(100, parseFloat((e.target as HTMLInputElement).value) || 15)
                ),
              })
            }
          />
        </div>
      </div>

      <div className="ms-field">
        <label>NEPSE Holidays (YYYY-MM-DD, separated by commas)</label>
        <div style={{ display: 'flex', gap: 6 }}>
          <input
            className="ms-input ms-num"
            style={{ flex: 1 }}
            placeholder="e.g. 2027-01-11, 2027-02-19"
            value={holidayInput}
            onInput={(e) => setHolidayInput((e.target as HTMLInputElement).value)}
          />
          <button
            type="button"
            className="ms-btn accent"
            onClick={() => {
              const entries = holidayInput.split(/[\s,]+/).filter(Boolean);
              const invalid = entries.filter(
                (d) => !/^\d{4}-\d{2}-\d{2}$/.test(d) || Number.isNaN(Date.parse(d))
              );
              if (invalid.length > 0) {
                onToast(`Not a valid date: ${invalid.join(', ')}`, 'error');
                return;
              }
              onSaveSettings({ customHolidays: [...new Set(entries)].sort() });
              onToast('Holidays saved.', 'success');
            }}
          >
            Save
          </button>
        </div>
      </div>

      {/* Feature Toggles */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: '1fr 1fr',
          gap: 10,
          marginBottom: 18,
          padding: 12,
          background: 'var(--surface-2)',
          borderRadius: 12,
          fontSize: '0.8rem',
        }}
      >
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
          <input
            type="checkbox"
            checked={settings.notifyPriceAlerts}
            onChange={(e) =>
              onSaveSettings({ notifyPriceAlerts: (e.target as HTMLInputElement).checked })
            }
          />
          Desktop Price Alerts
        </label>
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
          <input
            type="checkbox"
            checked={settings.notifyCorporateActions}
            onChange={(e) =>
              onSaveSettings({ notifyCorporateActions: (e.target as HTMLInputElement).checked })
            }
          />
          Corporate Action Alerts
        </label>
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
          <input
            type="checkbox"
            checked={settings.enableBadgeTicker}
            onChange={(e) =>
              onSaveSettings({ enableBadgeTicker: (e.target as HTMLInputElement).checked })
            }
          />
          Toolbar Icon Day % Badge
        </label>
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
          <input
            type="checkbox"
            checked={settings.enableVedicTab}
            onChange={(e) =>
              onSaveSettings({ enableVedicTab: (e.target as HTMLInputElement).checked })
            }
          />
          Enable Vedic Jyotish Tab (Opt-In)
        </label>
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
          <input
            type="checkbox"
            checked={settings.estimatePrices}
            onChange={(e) =>
              onSaveSettings({ estimatePrices: (e.target as HTMLInputElement).checked })
            }
          />
          Estimate Past Trade Prices (ShareSansar sees trade dates)
        </label>
      </div>

      {/* Family Account Labels */}
      {profiles.length > 0 && (
        <div style={{ marginBottom: 18 }}>
          <div style={{ fontSize: '0.72rem', fontWeight: 700, textTransform: 'uppercase', color: 'var(--text-dim)', marginBottom: 8 }}>
            Family BOID Account Labels
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {profiles.map((p) => (
              <div key={p.userKey} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <span style={{ fontSize: '0.74rem', fontFamily: 'var(--mono)', color: 'var(--text-dim)', width: 145 }}>
                  {p.userKey === 'default' ? 'default' : `${p.userKey.slice(0, 6)}••••${p.userKey.slice(-4)}`}
                </span>
                <input
                  className="ms-input"
                  style={{ flex: 1, height: 32 }}
                  value={labelDrafts[p.userKey] ?? p.label}
                  onInput={(e) =>
                    setLabelDrafts({
                      ...labelDrafts,
                      [p.userKey]: (e.target as HTMLInputElement).value,
                    })
                  }
                />
                <button
                  type="button"
                  className="ms-btn sm"
                  onClick={async () => {
                    await onRenameProfile(p.userKey, labelDrafts[p.userKey] || p.label);
                    onToast('Account label updated.', 'success');
                  }}
                >
                  Rename
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Encrypted & Plaintext Backup / Restore */}
      <div style={{ padding: 14, background: 'var(--surface-2)', borderRadius: 12, marginBottom: 14 }}>
        <div style={{ fontSize: '0.74rem', fontWeight: 700, textTransform: 'uppercase', color: 'var(--text-dim)', marginBottom: 10 }}>
          Backup & Restore (AES-GCM 256-bit Encryption Supported)
        </div>
        <div className="ms-form-row">
          <div className="ms-field" style={{ marginBottom: 8 }}>
            <label>Encrypt Backup Passphrase (min 6 chars)</label>
            <input
              type="password"
              className="ms-input"
              placeholder="Passphrase for encrypted JSON"
              value={backupPass}
              onInput={(e) => setBackupPass((e.target as HTMLInputElement).value)}
            />
          </div>
          <div className="ms-field" style={{ marginBottom: 8 }}>
            <label>Decrypt Passphrase (if restoring encrypted)</label>
            <input
              type="password"
              className="ms-input"
              placeholder="Leave empty for plaintext/v3 JSON"
              value={restorePass}
              onInput={(e) => setRestorePass((e.target as HTMLInputElement).value)}
            />
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="ms-btn sm primary" onClick={() => handleExport(true)}>
            <IconShield size={14} /> Export Encrypted (.json)
          </button>
          <button type="button" className="ms-btn sm" onClick={() => handleExport(false)}>
            <IconDownload size={14} /> Export Plaintext (.json)
          </button>
          <button type="button" className="ms-btn sm accent" onClick={handleImportFile}>
            Restore Backup (.json)
          </button>
        </div>
      </div>

      {/* Zero-PII Diagnostics */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
        <span style={{ fontSize: '0.75rem', color: 'var(--text-dim)' }}>
          Need to report a Mero Share layout change? Copy redacted logs (zero BOIDs or holdings).
        </span>
        <button type="button" className="ms-btn sm" onClick={handleCopyDiagnostics}>
          Copy Redacted Debug Info
        </button>
      </div>
    </Modal>
  );
}
