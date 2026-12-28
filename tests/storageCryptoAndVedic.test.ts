import { describe, expect, it } from 'vitest';
import { decryptBackupEnvelope, encryptBackupPayload } from '../src/storage/cryptoBackup';
import { createEmptyAccountData, validateBackupEnvelope } from '../src/storage/schema';
import { DEFAULT_SETTINGS } from '../src/shared/constants';
import { formatCurrency, sanitizeCsvCell } from '../src/shared/format';
import { calculateSiderealLagna, calculateSiderealMoon, calculateVimshottariDasha } from '../src/vedic/jyotish';

describe('AES-GCM backup crypto, schema validation, formatters & Vedic engine', () => {
  it('encrypts and decrypts a backup envelope with AES-GCM and rejects wrong passphrases', async () => {
    const acc = createEmptyAccountData('1301010000001234', 'Personal');
    const payload = {
      settings: DEFAULT_SETTINGS,
      profiles: { [acc.profile.userKey]: acc.profile },
      accounts: { [acc.profile.userKey]: acc },
    };

    const envelope = await encryptBackupPayload(payload, 'secret-pass-2026', '4.0.0');
    expect(envelope.encrypted).toBe(true);
    expect(envelope.crypto?.alg).toBe('AES-GCM');
    expect(validateBackupEnvelope(envelope).valid).toBe(true);

    const decrypted = await decryptBackupEnvelope(envelope, 'secret-pass-2026');
    expect(decrypted.profiles['1301010000001234'].label).toBe('Personal');

    await expect(decryptBackupEnvelope(envelope, 'wrong-password')).rejects.toThrow();
  });

  it('accepts legacy v3 flat-key backups and rejects arbitrary invalid payloads', () => {
    const legacy = {
      '1301010000001234_portfolio': [{ symbol: 'NABIL', units: 10, ltp: 500, cost: 400 }],
      '1301010000001234_scriptNotes': { NABIL: 'Hold' },
      maliciousKey: 'ignored',
    };
    const res = validateBackupEnvelope(legacy);
    expect(res.valid).toBe(true);
    expect(res.legacyAccountMap?.['1301010000001234']).toBeDefined();

    expect(validateBackupEnvelope({ random: 123 }).valid).toBe(false);
  });

  it('formats Nepali Lakh/Crore currency and sanitizes CSV formula injection', () => {
    expect(formatCurrency(1_234_567, 'nepali')).toBe('Rs. 12,34,567');
    expect(formatCurrency(1_234_567, 'international')).toBe('Rs. 1,234,567');
    expect(formatCurrency(2_500_000, 'nepali', { compact: true })).toBe('Rs. 25.00 L');
    expect(formatCurrency(12_500_000, 'nepali', { compact: true })).toBe('Rs. 1.25 Cr');
    expect(formatCurrency(500_000, 'nepali', { hidden: true })).toBe('Rs. •••••');

    expect(sanitizeCsvCell('=CMD()')).toBe("'=CMD()");
    expect(sanitizeCsvCell('+SUM(A1)')).toBe("'+SUM(A1)");
    expect(sanitizeCsvCell('-2500')).toBe('-2500');
    expect(sanitizeCsvCell('-2+3')).toBe("'-2+3");
    expect(sanitizeCsvCell('Bank, Ltd')).toBe('"Bank, Ltd"');
  });

  it('computes deterministic Sidereal Moon, Lagna, and Vimshottari Dasha', () => {
    const moon = calculateSiderealMoon('1995-08-25', '08:15:00', 'Kathmandu');
    const lagna = calculateSiderealLagna('1995-08-25', '08:15:00', 'Kathmandu');
    expect(moon).not.toBeNull();
    expect(lagna).not.toBeNull();
    expect(moon!.pada).toBeGreaterThanOrEqual(1);
    expect(moon!.pada).toBeLessThanOrEqual(4);

    const dasha = calculateVimshottariDasha(moon!.longitude, '1995-08-25', new Date('2026-01-01T00:00:00Z'));
    expect(dasha).not.toBeNull();
    expect(dasha!.timeline).toHaveLength(9);
    expect(dasha!.current.isCurrent).toBe(true);
  });
});
