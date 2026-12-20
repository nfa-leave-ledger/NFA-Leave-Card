export type PhilippineHolidayKind = 'regular' | 'special_non_working';

export interface PhilippineHoliday {
  /** ISO date string in YYYY-MM-DD format. */
  date: string;
  name: string;
  kind: PhilippineHolidayKind;
}

export interface WorkingLeaveCalculation {
  totalCalendarDays: number;
  workingDays: number;
  weekendDaysExcluded: number;
  /** Holidays falling on Monday–Friday (actually excluded from working-day count). */
  weekdayHolidaysExcluded: PhilippineHoliday[];
  /** Holidays falling on Saturday or Sunday within the selected range. */
  weekendHolidaysInRange: PhilippineHoliday[];
  /** All holidays within the selected range, ordered chronologically. */
  allHolidaysInRange: PhilippineHoliday[];
}

/**
 * Official Philippine Regular Holidays and Special (Non-Working) Days from
 * Presidential Proclamations (excluding Special Working Days such as Feb 25
 * EDSA Anniversary, which remain working days):
 * - 2024: Proc. No. 368 + Eid'l Fitr (Apr 10) & Eid'l Adha (Jun 17)
 * - 2025: Proc. No. 727 + Proc. No. 839 (Eid'l Fitr) & Proc. No. 911 (Eid'l Adha)
 * - 2026: Proc. No. 1006 + Proc. No. 1189 (Eid'l Fitr) & Proc. No. 1264 (Eid'l Adha)
 * - 2027: Proc. No. 1427 (Eid'l Fitr & Eid'l Adha are proclaimed separately)
 */
const PROCLAIMED_HOLIDAYS_BY_YEAR: Record<number, readonly PhilippineHoliday[]> = {
  2024: [
    { date: '2024-01-01', name: "New Year's Day", kind: 'regular' },
    { date: '2024-02-10', name: 'Chinese New Year', kind: 'special_non_working' },
    { date: '2024-03-28', name: 'Maundy Thursday', kind: 'regular' },
    { date: '2024-03-29', name: 'Good Friday', kind: 'regular' },
    { date: '2024-03-30', name: 'Black Saturday', kind: 'special_non_working' },
    { date: '2024-04-09', name: 'Araw ng Kagitingan', kind: 'regular' },
    { date: '2024-04-10', name: "Eid'l Fitr", kind: 'regular' },
    { date: '2024-05-01', name: 'Labor Day', kind: 'regular' },
    { date: '2024-06-12', name: 'Independence Day', kind: 'regular' },
    { date: '2024-06-17', name: "Eid'l Adha", kind: 'regular' },
    { date: '2024-08-21', name: 'Ninoy Aquino Day', kind: 'special_non_working' },
    { date: '2024-08-26', name: 'National Heroes Day', kind: 'regular' },
    { date: '2024-11-01', name: "All Saints' Day", kind: 'special_non_working' },
    { date: '2024-11-02', name: "All Souls' Day", kind: 'special_non_working' },
    { date: '2024-11-30', name: 'Bonifacio Day', kind: 'regular' },
    { date: '2024-12-08', name: 'Feast of the Immaculate Conception', kind: 'special_non_working' },
    { date: '2024-12-24', name: 'Christmas Eve', kind: 'special_non_working' },
    { date: '2024-12-25', name: 'Christmas Day', kind: 'regular' },
    { date: '2024-12-30', name: 'Rizal Day', kind: 'regular' },
    { date: '2024-12-31', name: 'Last Day of the Year', kind: 'special_non_working' },
  ],
  2025: [
    { date: '2025-01-01', name: "New Year's Day", kind: 'regular' },
    { date: '2025-01-29', name: 'Chinese New Year', kind: 'special_non_working' },
    { date: '2025-04-01', name: "Eid'l Fitr", kind: 'regular' },
    { date: '2025-04-09', name: 'Araw ng Kagitingan', kind: 'regular' },
    { date: '2025-04-17', name: 'Maundy Thursday', kind: 'regular' },
    { date: '2025-04-18', name: 'Good Friday', kind: 'regular' },
    { date: '2025-04-19', name: 'Black Saturday', kind: 'special_non_working' },
    { date: '2025-05-01', name: 'Labor Day', kind: 'regular' },
    { date: '2025-06-06', name: "Eid'l Adha", kind: 'regular' },
    { date: '2025-06-12', name: 'Independence Day', kind: 'regular' },
    { date: '2025-08-21', name: 'Ninoy Aquino Day', kind: 'special_non_working' },
    { date: '2025-08-25', name: 'National Heroes Day', kind: 'regular' },
    { date: '2025-10-31', name: "All Saints' Day Eve", kind: 'special_non_working' },
    { date: '2025-11-01', name: "All Saints' Day", kind: 'special_non_working' },
    { date: '2025-11-30', name: 'Bonifacio Day', kind: 'regular' },
    { date: '2025-12-08', name: 'Feast of the Immaculate Conception', kind: 'special_non_working' },
    { date: '2025-12-24', name: 'Christmas Eve', kind: 'special_non_working' },
    { date: '2025-12-25', name: 'Christmas Day', kind: 'regular' },
    { date: '2025-12-30', name: 'Rizal Day', kind: 'regular' },
    { date: '2025-12-31', name: 'Last Day of the Year', kind: 'special_non_working' },
  ],
  2026: [
    { date: '2026-01-01', name: "New Year's Day", kind: 'regular' },
    { date: '2026-02-17', name: 'Chinese New Year', kind: 'special_non_working' },
    { date: '2026-03-20', name: "Eid'l Fitr", kind: 'regular' },
    { date: '2026-04-02', name: 'Maundy Thursday', kind: 'regular' },
    { date: '2026-04-03', name: 'Good Friday', kind: 'regular' },
    { date: '2026-04-04', name: 'Black Saturday', kind: 'special_non_working' },
    { date: '2026-04-09', name: 'Araw ng Kagitingan', kind: 'regular' },
    { date: '2026-05-01', name: 'Labor Day', kind: 'regular' },
    { date: '2026-05-27', name: "Eid'l Adha", kind: 'regular' },
    { date: '2026-06-12', name: 'Independence Day', kind: 'regular' },
    { date: '2026-08-21', name: 'Ninoy Aquino Day', kind: 'special_non_working' },
    { date: '2026-08-31', name: 'National Heroes Day', kind: 'regular' },
    { date: '2026-11-01', name: "All Saints' Day", kind: 'special_non_working' },
    { date: '2026-11-02', name: "All Souls' Day", kind: 'special_non_working' },
    { date: '2026-11-30', name: 'Bonifacio Day', kind: 'regular' },
    { date: '2026-12-08', name: 'Feast of the Immaculate Conception', kind: 'special_non_working' },
    { date: '2026-12-24', name: 'Christmas Eve', kind: 'special_non_working' },
    { date: '2026-12-25', name: 'Christmas Day', kind: 'regular' },
    { date: '2026-12-30', name: 'Rizal Day', kind: 'regular' },
    { date: '2026-12-31', name: 'Last Day of the Year', kind: 'special_non_working' },
  ],
  2027: [
    { date: '2027-01-01', name: "New Year's Day", kind: 'regular' },
    { date: '2027-02-06', name: 'Chinese New Year', kind: 'special_non_working' },
    { date: '2027-03-25', name: 'Maundy Thursday', kind: 'regular' },
    { date: '2027-03-26', name: 'Good Friday', kind: 'regular' },
    { date: '2027-03-27', name: 'Black Saturday', kind: 'special_non_working' },
    { date: '2027-04-09', name: 'Araw ng Kagitingan', kind: 'regular' },
    { date: '2027-05-01', name: 'Labor Day', kind: 'regular' },
    { date: '2027-06-12', name: 'Independence Day', kind: 'regular' },
    { date: '2027-08-21', name: 'Ninoy Aquino Day', kind: 'special_non_working' },
    { date: '2027-08-30', name: 'National Heroes Day', kind: 'regular' },
    { date: '2027-11-01', name: "All Saints' Day", kind: 'special_non_working' },
    { date: '2027-11-02', name: "All Souls' Day", kind: 'special_non_working' },
    { date: '2027-11-30', name: 'Bonifacio Day', kind: 'regular' },
    { date: '2027-12-08', name: 'Feast of the Immaculate Conception', kind: 'special_non_working' },
    { date: '2027-12-24', name: 'Christmas Eve', kind: 'special_non_working' },
    { date: '2027-12-25', name: 'Christmas Day', kind: 'regular' },
    { date: '2027-12-30', name: 'Rizal Day', kind: 'regular' },
    { date: '2027-12-31', name: 'Last Day of the Year', kind: 'special_non_working' },
  ],
};

const SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

function parseIsoToUtcMs(isoDate: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const ms = Date.UTC(year, month - 1, day);
  const check = new Date(ms);
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }
  return ms;
}

function formatUtcDateIso(date: Date): string {
  const y = String(date.getUTCFullYear()).padStart(4, '0');
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Anonymous Gregorian algorithm for Easter Sunday (UTC). */
function getEasterSundayUtc(year: number): Date {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(Date.UTC(year, month - 1, day));
}

function getLastMondayOfAugustIso(year: number): string {
  const aug31 = new Date(Date.UTC(year, 7, 31));
  const dayOfWeek = aug31.getUTCDay();
  const offset = (dayOfWeek + 6) % 7; // 0 if Monday, 6 if Sunday
  aug31.setUTCDate(31 - offset);
  return formatUtcDateIso(aug31);
}

function computeFallbackHolidaysForYear(year: number): PhilippineHoliday[] {
  const y = String(year).padStart(4, '0');
  const easterMs = getEasterSundayUtc(year).getTime();
  const maundyThursday = formatUtcDateIso(new Date(easterMs - 3 * 86_400_000));
  const goodFriday = formatUtcDateIso(new Date(easterMs - 2 * 86_400_000));
  const blackSaturday = formatUtcDateIso(new Date(easterMs - 1 * 86_400_000));
  const nationalHeroesDay = getLastMondayOfAugustIso(year);

  const holidays: PhilippineHoliday[] = [
    { date: `${y}-01-01`, name: "New Year's Day", kind: 'regular' },
    { date: maundyThursday, name: 'Maundy Thursday', kind: 'regular' },
    { date: goodFriday, name: 'Good Friday', kind: 'regular' },
    { date: blackSaturday, name: 'Black Saturday', kind: 'special_non_working' },
    { date: `${y}-04-09`, name: 'Araw ng Kagitingan', kind: 'regular' },
    { date: `${y}-05-01`, name: 'Labor Day', kind: 'regular' },
    { date: `${y}-06-12`, name: 'Independence Day', kind: 'regular' },
    { date: `${y}-08-21`, name: 'Ninoy Aquino Day', kind: 'special_non_working' },
    { date: nationalHeroesDay, name: 'National Heroes Day', kind: 'regular' },
    { date: `${y}-11-01`, name: "All Saints' Day", kind: 'special_non_working' },
    { date: `${y}-11-02`, name: "All Souls' Day", kind: 'special_non_working' },
    { date: `${y}-11-30`, name: 'Bonifacio Day', kind: 'regular' },
    { date: `${y}-12-08`, name: 'Feast of the Immaculate Conception', kind: 'special_non_working' },
    { date: `${y}-12-24`, name: 'Christmas Eve', kind: 'special_non_working' },
    { date: `${y}-12-25`, name: 'Christmas Day', kind: 'regular' },
    { date: `${y}-12-30`, name: 'Rizal Day', kind: 'regular' },
    { date: `${y}-12-31`, name: 'Last Day of the Year', kind: 'special_non_working' },
  ];
  return holidays.sort((a, b) => a.date.localeCompare(b.date));
}

const holidayMapCache = new Map<number, Map<string, PhilippineHoliday>>();

export function getPhilippineHolidaysForYear(year: number): PhilippineHoliday[] {
  const proclaimed = PROCLAIMED_HOLIDAYS_BY_YEAR[year];
  if (proclaimed) {
    return [...proclaimed];
  }
  return computeFallbackHolidaysForYear(year);
}

/** Returns Philippine holidays falling in the given year and 0-based monthIndex. */
export function getPhilippineHolidaysForMonth(
  year: number,
  monthIndex: number,
): PhilippineHoliday[] {
  if (!Number.isInteger(year) || !Number.isInteger(monthIndex) || monthIndex < 0 || monthIndex > 11) {
    return [];
  }
  const prefix = `${String(year).padStart(4, '0')}-${String(monthIndex + 1).padStart(2, '0')}-`;
  return getPhilippineHolidaysForYear(year).filter((holiday) => holiday.date.startsWith(prefix));
}

export function formatHolidayKindLabel(kind: PhilippineHolidayKind): string {
  return kind === 'regular' ? 'Regular Holiday' : 'Special (Non-Working)';
}

function getHolidayMapForYear(year: number): Map<string, PhilippineHoliday> {
  const cached = holidayMapCache.get(year);
  if (cached) return cached;
  const map = new Map<string, PhilippineHoliday>();
  for (const holiday of getPhilippineHolidaysForYear(year)) {
    map.set(holiday.date, holiday);
  }
  holidayMapCache.set(year, map);
  return map;
}

export function isProclaimedHolidayYear(year: number): boolean {
  return Object.prototype.hasOwnProperty.call(PROCLAIMED_HOLIDAYS_BY_YEAR, year);
}

export function getPhilippineHolidayForDate(isoDate: string): PhilippineHoliday | null {
  const ms = parseIsoToUtcMs(isoDate);
  if (ms === null) return null;
  const year = new Date(ms).getUTCFullYear();
  return getHolidayMapForYear(year).get(isoDate.trim()) ?? null;
}

export function isWeekendIsoDate(isoDate: string): boolean {
  const ms = parseIsoToUtcMs(isoDate);
  if (ms === null) return false;
  const day = new Date(ms).getUTCDay();
  return day === 0 || day === 6;
}

export function formatHolidayShortDate(isoDate: string): string {
  const ms = parseIsoToUtcMs(isoDate);
  if (ms === null) return isoDate;
  const date = new Date(ms);
  const monthLabel = SHORT_MONTHS[date.getUTCMonth()] ?? '';
  return `${monthLabel} ${date.getUTCDate()}`;
}

/**
 * Counts working leave days in an inclusive ISO date range, excluding
 * weekends (Saturday & Sunday) and Philippine Regular Holidays and
 * Special (Non-Working) Days.
 */
export function calculateWorkingLeaveDays(
  startIso: string,
  endIso: string,
): WorkingLeaveCalculation {
  const startMs = parseIsoToUtcMs(startIso);
  const endMs = parseIsoToUtcMs(endIso);
  if (startMs === null || endMs === null || endMs < startMs) {
    return {
      totalCalendarDays: 0,
      workingDays: 0,
      weekendDaysExcluded: 0,
      weekdayHolidaysExcluded: [],
      weekendHolidaysInRange: [],
      allHolidaysInRange: [],
    };
  }

  let totalCalendarDays = 0;
  let workingDays = 0;
  let weekendDaysExcluded = 0;
  const weekdayHolidaysExcluded: PhilippineHoliday[] = [];
  const weekendHolidaysInRange: PhilippineHoliday[] = [];
  const allHolidaysInRange: PhilippineHoliday[] = [];

  for (let ms = startMs; ms <= endMs; ms += 86_400_000) {
    totalCalendarDays += 1;
    const current = new Date(ms);
    const iso = formatUtcDateIso(current);
    const dayOfWeek = current.getUTCDay();
    const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;
    const holiday = getHolidayMapForYear(current.getUTCFullYear()).get(iso) ?? null;

    if (holiday) {
      allHolidaysInRange.push(holiday);
    }

    if (isWeekend) {
      weekendDaysExcluded += 1;
      if (holiday) {
        weekendHolidaysInRange.push(holiday);
      }
      continue;
    }

    if (holiday) {
      weekdayHolidaysExcluded.push(holiday);
      continue;
    }

    workingDays += 1;
  }

  return {
    totalCalendarDays,
    workingDays,
    weekendDaysExcluded,
    weekdayHolidaysExcluded,
    weekendHolidaysInRange,
    allHolidaysInRange,
  };
}
