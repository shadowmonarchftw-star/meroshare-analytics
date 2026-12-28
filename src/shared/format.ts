import type { NumberFormatMode } from './types';

/**
 * Formats numbers in Nepali/South Asian (12,34,567) or International (1,234,567) style.
 */
export function formatNumber(
  value: number,
  mode: NumberFormatMode = 'nepali',
  decimals = 0
): string {
  if (!Number.isFinite(value)) return '0';
  const locale = mode === 'nepali' ? 'en-IN' : 'en-US';
  return value.toLocaleString(locale, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export function formatCurrency(
  value: number,
  mode: NumberFormatMode = 'nepali',
  options?: { decimals?: number; signed?: boolean; compact?: boolean; hidden?: boolean }
): string {
  const { decimals = 0, signed = false, compact = false, hidden = false } = options ?? {};
  if (hidden) return 'Rs. •••••';
  if (!Number.isFinite(value)) return 'Rs. 0';

  const sign = value < 0 ? '-' : signed && value > 0 ? '+' : '';
  const abs = Math.abs(value);

  if (compact) {
    if (mode === 'nepali') {
      if (abs >= 1e7) return `${sign}Rs. ${(abs / 1e7).toFixed(2)} Cr`;
      if (abs >= 1e5) return `${sign}Rs. ${(abs / 1e5).toFixed(2)} L`;
      if (abs >= 1e3) return `${sign}Rs. ${(abs / 1e3).toFixed(1)}K`;
    } else {
      if (abs >= 1e6) return `${sign}Rs. ${(abs / 1e6).toFixed(2)}M`;
      if (abs >= 1e3) return `${sign}Rs. ${(abs / 1e3).toFixed(1)}K`;
    }
  }

  return `${sign}Rs. ${formatNumber(abs, mode, decimals)}`;
}

export function formatPercent(
  value: number,
  options?: { decimals?: number; signed?: boolean; hidden?: boolean }
): string {
  const { decimals = 2, signed = true, hidden = false } = options ?? {};
  if (hidden) return '••%';
  if (!Number.isFinite(value)) return '0.00%';
  const sign = signed && value > 0 ? '+' : '';
  return `${sign}${value.toFixed(decimals)}%`;
}

export function maskText(text: string, hidden: boolean): string {
  return hidden ? '••••' : text;
}

/**
 * Sanitizes CSV cells against spreadsheet formula injection (=, +, -, @, tab, CR)
 * and properly quotes commas/newlines/quotes.
 */
export function sanitizeCsvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  let str = String(value);
  // Plain numbers are safe; quoting -2500 would turn every loss into text in the spreadsheet
  if (/^-?\d+(\.\d+)?$/.test(str)) return str;
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    str = `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function formatRelativeTime(isoDate: string | null | undefined): string {
  if (!isoDate) return 'Never';
  const ts = new Date(isoDate).getTime();
  if (Number.isNaN(ts)) return 'Unknown';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return `${Math.floor(diffSec / 86400)}d ago`;
}

export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
