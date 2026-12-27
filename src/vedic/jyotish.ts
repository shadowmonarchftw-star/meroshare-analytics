import type { Holding, VedicProfile } from '../shared/types';

export interface CityCoords {
  name: string;
  offset: number;
  lon: number;
  lat: number;
}

export const NEPAL_CITIES: CityCoords[] = [
  { name: 'Kathmandu', offset: 5.75, lon: 85.32, lat: 27.71 },
  { name: 'Lalitpur', offset: 5.75, lon: 85.31, lat: 27.66 },
  { name: 'Bhaktapur', offset: 5.75, lon: 85.42, lat: 27.67 },
  { name: 'Pokhara', offset: 5.75, lon: 83.98, lat: 28.21 },
  { name: 'Bharatpur', offset: 5.75, lon: 84.43, lat: 27.68 },
  { name: 'Biratnagar', offset: 5.75, lon: 87.27, lat: 26.45 },
  { name: 'Birgunj', offset: 5.75, lon: 84.87, lat: 27.01 },
  { name: 'Janakpur', offset: 5.75, lon: 85.92, lat: 26.72 },
  { name: 'Butwal', offset: 5.75, lon: 83.44, lat: 27.70 },
  { name: 'Dharan', offset: 5.75, lon: 87.28, lat: 26.81 },
  { name: 'Dhangadhi', offset: 5.75, lon: 80.60, lat: 28.68 },
  { name: 'Nepalgunj', offset: 5.75, lon: 81.61, lat: 28.05 },
  { name: 'Hetauda', offset: 5.75, lon: 85.03, lat: 27.41 },
  { name: 'Itahari', offset: 5.75, lon: 87.28, lat: 26.66 },
  { name: 'Bhairahawa', offset: 5.75, lon: 83.45, lat: 27.50 },
  { name: 'Birtamod', offset: 5.75, lon: 87.98, lat: 26.63 },
  { name: 'Damak', offset: 5.75, lon: 87.68, lat: 26.66 },
  { name: 'Ghorahi', offset: 5.75, lon: 82.48, lat: 28.03 },
  { name: 'Tulsipur', offset: 5.75, lon: 82.30, lat: 28.13 },
  { name: 'Kalaiya', offset: 5.75, lon: 84.91, lat: 27.03 },
  { name: 'Jaleshwar', offset: 5.75, lon: 85.80, lat: 26.65 },
  { name: 'Lahan', offset: 5.75, lon: 86.48, lat: 26.71 },
  { name: 'Rajbiraj', offset: 5.75, lon: 86.75, lat: 26.53 },
  { name: 'Mahendranagar', offset: 5.75, lon: 80.18, lat: 28.91 },
  { name: 'Gulariya', offset: 5.75, lon: 81.33, lat: 28.23 },
];

export interface VedicRashiInfo {
  rashi: string;
  english: string;
  symbol: string;
  lord: string;
  element: string;
  guna: 'Sattva' | 'Rajas' | 'Tamas';
  gemstone: string;
  mantra: string;
}

export const VEDIC_RASHIS: VedicRashiInfo[] = [
  { rashi: 'Mesha', english: 'Aries', symbol: '♈', lord: 'Mangal (Mars)', element: 'Agni', guna: 'Rajas', gemstone: 'Red Coral', mantra: 'Om Kram Kreem Kroum Sah Bhaumaya Namah' },
  { rashi: 'Vrishabha', english: 'Taurus', symbol: '♉', lord: 'Shukra (Venus)', element: 'Prithvi', guna: 'Rajas', gemstone: 'Diamond', mantra: 'Om Dram Dreem Droum Sah Shukraya Namah' },
  { rashi: 'Mithuna', english: 'Gemini', symbol: '♊', lord: 'Budha (Mercury)', element: 'Vayu', guna: 'Rajas', gemstone: 'Emerald', mantra: 'Om Bram Breem Broum Sah Budhaya Namah' },
  { rashi: 'Karka', english: 'Cancer', symbol: '♋', lord: 'Chandra (Moon)', element: 'Jala', guna: 'Sattva', gemstone: 'Pearl', mantra: 'Om Shram Shreem Shroum Sah Chandraya Namah' },
  { rashi: 'Simha', english: 'Leo', symbol: '♌', lord: 'Surya (Sun)', element: 'Agni', guna: 'Sattva', gemstone: 'Ruby', mantra: 'Om Hram Hreem Hroum Sah Suryaya Namah' },
  { rashi: 'Kanya', english: 'Virgo', symbol: '♍', lord: 'Budha (Mercury)', element: 'Prithvi', guna: 'Sattva', gemstone: 'Emerald', mantra: 'Om Bram Breem Broum Sah Budhaya Namah' },
  { rashi: 'Tula', english: 'Libra', symbol: '♎', lord: 'Shukra (Venus)', element: 'Vayu', guna: 'Tamas', gemstone: 'Diamond', mantra: 'Om Dram Dreem Droum Sah Shukraya Namah' },
  { rashi: 'Vrishchika', english: 'Scorpio', symbol: '♏', lord: 'Mangal (Mars)', element: 'Jala', guna: 'Tamas', gemstone: 'Red Coral', mantra: 'Om Kram Kreem Kroum Sah Bhaumaya Namah' },
  { rashi: 'Dhanu', english: 'Sagittarius', symbol: '♐', lord: 'Guru (Jupiter)', element: 'Agni', guna: 'Tamas', gemstone: 'Yellow Sapphire', mantra: 'Om Gram Greem Groum Sah Gurave Namah' },
  { rashi: 'Makara', english: 'Capricorn', symbol: '♑', lord: 'Shani (Saturn)', element: 'Prithvi', guna: 'Tamas', gemstone: 'Blue Sapphire', mantra: 'Om Pram Preem Proum Sah Shanaischaraya Namah' },
  { rashi: 'Kumbha', english: 'Aquarius', symbol: '♒', lord: 'Shani (Saturn)', element: 'Vayu', guna: 'Tamas', gemstone: 'Blue Sapphire', mantra: 'Om Pram Preem Proum Sah Shanaischaraya Namah' },
  { rashi: 'Meena', english: 'Pisces', symbol: '♓', lord: 'Guru (Jupiter)', element: 'Jala', guna: 'Sattva', gemstone: 'Yellow Sapphire', mantra: 'Om Gram Greem Groum Sah Gurave Namah' },
];

export const NAKSHATRAS = [
  { name: 'Ashwini', deity: 'Ashwini Kumaras', lord: 'Ketu', nature: 'Swift & Healing' },
  { name: 'Bharani', deity: 'Yama', lord: 'Shukra', nature: 'Fierce & Creative' },
  { name: 'Krittika', deity: 'Agni', lord: 'Surya', nature: 'Sharp & Purifying' },
  { name: 'Rohini', deity: 'Brahma', lord: 'Chandra', nature: 'Growth & Prosperity' },
  { name: 'Mrigashira', deity: 'Soma', lord: 'Mangal', nature: 'Searching & Gentle' },
  { name: 'Ardra', deity: 'Rudra', lord: 'Rahu', nature: 'Transformative' },
  { name: 'Punarvasu', deity: 'Aditi', lord: 'Guru', nature: 'Renewal & Restoration' },
  { name: 'Pushya', deity: 'Brihaspati', lord: 'Shani', nature: 'Most Auspicious' },
  { name: 'Ashlesha', deity: 'Nagas', lord: 'Budha', nature: 'Sharp & Insightful' },
  { name: 'Magha', deity: 'Pitris', lord: 'Ketu', nature: 'Royal & Authoritative' },
  { name: 'Purva Phalguni', deity: 'Bhaga', lord: 'Shukra', nature: 'Creative & Enjoyment' },
  { name: 'Uttara Phalguni', deity: 'Aryaman', lord: 'Surya', nature: 'Contracts & Stability' },
  { name: 'Hasta', deity: 'Savitar', lord: 'Chandra', nature: 'Skill & Dexterity' },
  { name: 'Chitra', deity: 'Vishwakarma', lord: 'Mangal', nature: 'Brilliance & Craft' },
  { name: 'Swati', deity: 'Vayu', lord: 'Rahu', nature: 'Independent & Flexible' },
  { name: 'Vishakha', deity: 'Indra-Agni', lord: 'Guru', nature: 'Determined & Focused' },
  { name: 'Anuradha', deity: 'Mitra', lord: 'Shani', nature: 'Devoted & Balanced' },
  { name: 'Jyeshtha', deity: 'Indra', lord: 'Budha', nature: 'Protective & Strategic' },
  { name: 'Mula', deity: 'Nirriti', lord: 'Ketu', nature: 'Investigative & Rooted' },
  { name: 'Purva Ashadha', deity: 'Apas', lord: 'Shukra', nature: 'Invincible & Decisive' },
  { name: 'Uttara Ashadha', deity: 'Vishve Devas', lord: 'Surya', nature: 'Enduring Victory' },
  { name: 'Shravana', deity: 'Vishnu', lord: 'Chandra', nature: 'Learning & Connection' },
  { name: 'Dhanishtha', deity: 'Vasus', lord: 'Mangal', nature: 'Wealth & Rhythm' },
  { name: 'Shatabhisha', deity: 'Varuna', lord: 'Rahu', nature: 'Analytical & Healing' },
  { name: 'Purva Bhadrapada', deity: 'Aja Ekapada', lord: 'Guru', nature: 'Transformative Fire' },
  { name: 'Uttara Bhadrapada', deity: 'Ahir Budhnya', lord: 'Shani', nature: 'Deep Wisdom' },
  { name: 'Revati', deity: 'Pushan', lord: 'Budha', nature: 'Nourishing Wealth' },
] as const;

const DASHA_PLANETS = [
  { name: 'Ketu', years: 7, theme: 'Detachment & Strategy' },
  { name: 'Shukra', years: 20, theme: 'Prosperity & Value' },
  { name: 'Surya', years: 6, theme: 'Authority & Recognition' },
  { name: 'Chandra', years: 10, theme: 'Intuition & Liquidity' },
  { name: 'Mangal', years: 7, theme: 'Bold Action & Energy' },
  { name: 'Rahu', years: 18, theme: 'Ambition & Growth' },
  { name: 'Guru', years: 16, theme: 'Wisdom & Expansion' },
  { name: 'Shani', years: 19, theme: 'Discipline & Compounding' },
  { name: 'Budha', years: 17, theme: 'Analysis & Commerce' },
] as const;

export function getJulianDay(y: number, m: number, d: number): number {
  let year = y;
  let month = m;
  if (month <= 2) {
    year -= 1;
    month += 12;
  }
  const A = Math.floor(year / 100);
  const B = 2 - A + Math.floor(A / 4);
  return Math.floor(365.25 * (year + 4716)) + Math.floor(30.6001 * (month + 1)) + d + B - 1524.5;
}

function normalizeDeg(deg: number): number {
  const m = deg % 360;
  return m < 0 ? m + 360 : m;
}

function parseUtcFromBirth(dob: string, birthTime: string, location?: string): {
  utc: Date;
  city: CityCoords;
} | null {
  const dateMatch = dob.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!dateMatch) return null;
  const parts = birthTime.split(':').map((p) => parseInt(p, 10));
  if (parts.length < 2 || parts.some((n) => Number.isNaN(n))) return null;
  const [hour, min, sec = 0] = parts;
  const city = NEPAL_CITIES.find((c) => c.name === location) ?? NEPAL_CITIES[0];

  const utc = new Date(
    Date.UTC(
      parseInt(dateMatch[1], 10),
      parseInt(dateMatch[2], 10) - 1,
      parseInt(dateMatch[3], 10),
      hour,
      min,
      sec
    )
  );
  utc.setMinutes(utc.getMinutes() - city.offset * 60);
  return { utc, city };
}

export function calculateSiderealMoon(dob: string, birthTime: string, location?: string) {
  const parsed = parseUtcFromBirth(dob, birthTime, location);
  if (!parsed) return null;
  const { utc } = parsed;
  const Y = utc.getUTCFullYear();
  const M = utc.getUTCMonth() + 1;
  const D =
    utc.getUTCDate() +
    (utc.getUTCHours() + utc.getUTCMinutes() / 60 + utc.getUTCSeconds() / 3600) / 24;

  const jd = getJulianDay(Y, M, D);
  const d = jd - 2451545.0;

  const Lprime = normalizeDeg(218.316 + 13.176396 * d);
  const Mprime = normalizeDeg(134.963 + 13.064993 * d) * (Math.PI / 180);
  const Dmean = normalizeDeg(297.85 + 12.190749 * d) * (Math.PI / 180);
  const Msun = normalizeDeg(357.52 + 0.9856 * d) * (Math.PI / 180);

  let lambda =
    Lprime +
    6.289 * Math.sin(Mprime) +
    1.274 * Math.sin(2 * Dmean - Mprime) +
    0.658 * Math.sin(2 * Dmean) -
    0.186 * Math.sin(Msun);

  const ayanamsa = 23.85 + (Y - 2000) * (50.3 / 3600);
  const siderealLon = normalizeDeg(lambda - ayanamsa);

  const rashiIndex = Math.floor(siderealLon / 30);
  const nakIndex = Math.floor(siderealLon / (360 / 27));
  const pada = Math.floor((siderealLon % (360 / 27)) / (360 / 108)) + 1;

  return {
    rashi: VEDIC_RASHIS[rashiIndex],
    nakshatra: NAKSHATRAS[nakIndex],
    pada,
    longitude: siderealLon,
  };
}

export function calculateSiderealLagna(dob: string, birthTime: string, location?: string) {
  const parsed = parseUtcFromBirth(dob, birthTime, location);
  if (!parsed) return null;
  const { utc, city } = parsed;
  const Y = utc.getUTCFullYear();
  const M = utc.getUTCMonth() + 1;
  const D = utc.getUTCDate();
  const H = utc.getUTCHours() + utc.getUTCMinutes() / 60 + utc.getUTCSeconds() / 3600;

  const jdMid = getJulianDay(Y, M, D);
  const T = (jdMid - 2451545.0) / 36525.0;

  const gmst0 = 100.46061837 + 36000.770053608 * T + 0.000387933 * T * T - (T * T * T) / 38710000;
  const gmst = normalizeDeg(gmst0 + 1.00273790935 * H * 15);
  const lmstRad = normalizeDeg(gmst + city.lon) * (Math.PI / 180);
  const epsRad = (23.4392911 - (46.815 * T) / 3600) * (Math.PI / 180);
  const latRad = city.lat * (Math.PI / 180);

  const num = Math.cos(lmstRad);
  const den = -Math.sin(lmstRad) * Math.cos(epsRad) - Math.tan(latRad) * Math.sin(epsRad);
  const ascSayana = normalizeDeg(Math.atan2(num, den) * (180 / Math.PI));
  const ayanamsa = 23.85 + (Y - 2000) * (50.3 / 3600);
  const siderealLon = normalizeDeg(ascSayana - ayanamsa);
  const rashiIndex = Math.floor(siderealLon / 30);

  return {
    rashi: VEDIC_RASHIS[rashiIndex],
    longitude: siderealLon,
  };
}

export function calculateTithi(now = new Date()) {
  const Y = now.getUTCFullYear();
  const M = now.getUTCMonth() + 1;
  const D =
    now.getUTCDate() +
    (now.getUTCHours() + now.getUTCMinutes() / 60 + now.getUTCSeconds() / 3600) / 24;
  const d = getJulianDay(Y, M, D) - 2451545.0;

  const lonMoon =
    normalizeDeg(218.316 + 13.176396 * d) +
    6.289 * Math.sin(normalizeDeg(134.963 + 13.064993 * d) * (Math.PI / 180));
  const lonSun =
    normalizeDeg(280.466 + 0.985647 * d) +
    1.915 * Math.sin(normalizeDeg(357.529 + 0.9856 * d) * (Math.PI / 180));

  const diff = normalizeDeg(lonMoon - lonSun);
  const idx = Math.floor(diff / 12) % 30;
  const names = [
    'Pratipada', 'Dwitiya', 'Tritiya', 'Chaturthi', 'Panchami',
    'Shashthi', 'Saptami', 'Ashtami', 'Navami', 'Dashami',
    'Ekadashi', 'Dwadashi', 'Trayodashi', 'Chaturdashi', 'Purnima',
    'Pratipada', 'Dwitiya', 'Tritiya', 'Chaturthi', 'Panchami',
    'Shashthi', 'Saptami', 'Ashtami', 'Navami', 'Dashami',
    'Ekadashi', 'Dwadashi', 'Trayodashi', 'Chaturdashi', 'Amavasya',
  ];
  return {
    name: names[idx],
    paksha: idx < 15 ? 'Shukla Paksha' : 'Krishna Paksha',
  };
}

export function calculateVara(now = new Date()) {
  const varas = [
    { name: 'Ravivara', english: 'Sunday', lord: 'Surya (Sun)' },
    { name: 'Somavara', english: 'Monday', lord: 'Chandra (Moon)' },
    { name: 'Mangalavara', english: 'Tuesday', lord: 'Mangal (Mars)' },
    { name: 'Budhavara', english: 'Wednesday', lord: 'Budha (Mercury)' },
    { name: 'Guruvara', english: 'Thursday', lord: 'Guru (Jupiter)' },
    { name: 'Shukravara', english: 'Friday', lord: 'Shukra (Venus)' },
    { name: 'Shanivara', english: 'Saturday', lord: 'Shani (Saturn)' },
  ];
  return varas[now.getDay()];
}

export function calculateVimshottariDasha(moonLongitude: number, dob: string, now = new Date()) {
  const birth = new Date(`${dob}T00:00:00Z`);
  if (Number.isNaN(birth.getTime()) || !Number.isFinite(moonLongitude)) return null;

  const nakDuration = 360 / 27;
  const nakIndex = Math.floor(normalizeDeg(moonLongitude) / nakDuration);
  const inNak = normalizeDeg(moonLongitude) % nakDuration;
  const remainingFraction = (nakDuration - inNak) / nakDuration;
  const startIdx = nakIndex % 9;

  const timeline: Array<{ planet: string; end: Date; theme: string; isCurrent: boolean }> = [];
  let cursorMs = birth.getTime();

  for (let i = 0; i < 9; i++) {
    const p = DASHA_PLANETS[(startIdx + i) % 9];
    const durationDays = p.years * 365.25 * (i === 0 ? remainingFraction : 1);
    cursorMs += durationDays * 86_400_000;
    timeline.push({
      planet: p.name,
      end: new Date(cursorMs),
      theme: p.theme,
      isCurrent: false,
    });
  }

  const current = timeline.find((t) => t.end > now) ?? timeline[timeline.length - 1];
  current.isCurrent = true;
  return { current, timeline };
}

export function buildVedicSummary(profile: VedicProfile, holdings: Holding[], now = new Date()) {
  const tithi = calculateTithi(now);
  const vara = calculateVara(now);

  if (!profile.dob) {
    return { configured: false as const, tithi, vara };
  }

  const calculatedMoon =
    profile.birthTime ? calculateSiderealMoon(profile.dob, profile.birthTime, profile.birthLocation) : null;
  const calculatedLagna =
    profile.birthTime ? calculateSiderealLagna(profile.dob, profile.birthTime, profile.birthLocation) : null;

  const rashi =
    (profile.manualRashi && VEDIC_RASHIS.find((r) => r.rashi === profile.manualRashi)) ||
    calculatedMoon?.rashi ||
    null;

  const nakshatraObj =
    (profile.manualNakshatra && NAKSHATRAS.find((n) => n.name === profile.manualNakshatra)) ||
    calculatedMoon?.nakshatra ||
    null;

  const lagna =
    (profile.manualLagna && VEDIC_RASHIS.find((r) => r.rashi === profile.manualLagna)) ||
    calculatedLagna?.rashi ||
    null;

  const moonLon =
    calculatedMoon?.longitude ??
    (nakshatraObj ? NAKSHATRAS.findIndex((n) => n.name === nakshatraObj.name) * (360 / 27) : null);

  const dasha = moonLon !== null ? calculateVimshottariDasha(moonLon, profile.dob, now) : null;

  // Daily deterministic lucky scrip from portfolio
  const todayStr = now.toISOString().slice(0, 10);
  const seed = `${profile.dob}_${todayStr}`;
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = seed.charCodeAt(i) + ((hash << 5) - hash);
  }
  const luckyStock = holdings.length > 0 ? holdings[Math.abs(hash) % holdings.length] : null;

  return {
    configured: true as const,
    tithi,
    vara,
    rashi,
    nakshatra: nakshatraObj,
    pada: profile.manualPada ?? calculatedMoon?.pada ?? 1,
    lagna,
    dasha,
    luckyStock,
  };
}
