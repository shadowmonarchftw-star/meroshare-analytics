export interface MarketStatus {
  isOpen: boolean;
  session: 'PRE_OPEN' | 'CONTINUOUS' | 'CLOSED_WEEKEND' | 'CLOSED_HOLIDAY' | 'CLOSED_AFTER_HOURS';
  label: string;
  countdownLabel: string;
  kathmanduTimeStr: string;
  kathmanduDateStr: string; // YYYY-MM-DD
}

export function getKathmanduDateParts(now = new Date()): {
  year: number;
  month: number;
  day: number;
  dayOfWeek: number; // 0=Sun ... 6=Sat
  hours: number;
  minutes: number;
  dateStr: string;
  timeStr: string;
} {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kathmandu',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(now);

  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  const year = parseInt(get('year'), 10);
  const month = parseInt(get('month'), 10);
  const day = parseInt(get('day'), 10);
  const hours = parseInt(get('hour'), 10) % 24;
  const minutes = parseInt(get('minute'), 10);

  const weekdayMap: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };
  const dayOfWeek = weekdayMap[get('weekday')] ?? 0;

  const pad = (n: number) => String(n).padStart(2, '0');
  return {
    year,
    month,
    day,
    dayOfWeek,
    hours,
    minutes,
    dateStr: `${year}-${pad(month)}-${pad(day)}`,
    timeStr: `${pad(hours)}:${pad(minutes)} NST`,
  };
}

function formatDurationMinutes(totalMins: number): string {
  const m = Math.max(1, Math.round(totalMins));
  const h = Math.floor(m / 60);
  const rem = m % 60;
  if (h <= 0) return `${rem}m`;
  if (rem === 0) return `${h}h`;
  return `${h}h ${rem}m`;
}

/**
 * NEPSE trading schedule (Asia/Kathmandu):
 * - Trading Days: Sunday (0) through Thursday (4); Closed Friday (5) & Saturday (6)
 * - Pre-open: 10:30 - 10:45 NST
 * - Continuous trading: 11:00 - 15:00 NST
 */
export function getNepseMarketStatus(now = new Date(), customHolidays: string[] = []): MarketStatus {
  const kt = getKathmanduDateParts(now);
  const totalMin = kt.hours * 60 + kt.minutes;
  const hhmm = kt.hours * 100 + kt.minutes;

  if (kt.dayOfWeek === 5 || kt.dayOfWeek === 6) {
    return {
      isOpen: false,
      session: 'CLOSED_WEEKEND',
      label: 'NEPSE Closed',
      countdownLabel: 'Opens Sun 11:00 NST',
      kathmanduTimeStr: kt.timeStr,
      kathmanduDateStr: kt.dateStr,
    };
  }

  if (customHolidays.includes(kt.dateStr)) {
    return {
      isOpen: false,
      session: 'CLOSED_HOLIDAY',
      label: 'NEPSE Holiday',
      countdownLabel: 'Public Holiday',
      kathmanduTimeStr: kt.timeStr,
      kathmanduDateStr: kt.dateStr,
    };
  }

  if (hhmm >= 1030 && hhmm <= 1045) {
    return {
      isOpen: true,
      session: 'PRE_OPEN',
      label: 'Pre-Open',
      countdownLabel: `Continuous in ${formatDurationMinutes(11 * 60 - totalMin)}`,
      kathmanduTimeStr: kt.timeStr,
      kathmanduDateStr: kt.dateStr,
    };
  }

  if (hhmm >= 1100 && hhmm <= 1500) {
    return {
      isOpen: true,
      session: 'CONTINUOUS',
      label: 'NEPSE Live',
      countdownLabel: `Closes in ${formatDurationMinutes(15 * 60 - totalMin)}`,
      kathmanduTimeStr: kt.timeStr,
      kathmanduDateStr: kt.dateStr,
    };
  }

  const countdownLabel =
    totalMin < 11 * 60
      ? `Opens in ${formatDurationMinutes(11 * 60 - totalMin)}`
      : kt.dayOfWeek === 4
      ? 'Opens Sun 11:00 NST'
      : 'Opens tomorrow 11:00 NST';

  return {
    isOpen: false,
    session: 'CLOSED_AFTER_HOURS',
    label: 'NEPSE Closed',
    countdownLabel,
    kathmanduTimeStr: kt.timeStr,
    kathmanduDateStr: kt.dateStr,
  };
}

export function getRecommendedLtpTtlMs(now = new Date(), customHolidays: string[] = []): number {
  const status = getNepseMarketStatus(now, customHolidays);
  if (status.isOpen) return 2 * 60 * 1000;
  const kt = getKathmanduDateParts(now);
  const hhmm = kt.hours * 100 + kt.minutes;
  if (kt.dayOfWeek <= 4 && hhmm > 1500 && hhmm <= 1525 && !customHolidays.includes(kt.dateStr)) {
    return 5 * 60 * 1000;
  }
  return 3 * 60 * 60 * 1000;
}
