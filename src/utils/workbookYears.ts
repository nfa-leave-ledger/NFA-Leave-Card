import { SEED_STATEMENT_SHEET, WORKBOOK_SHEET_IDS } from '../data/seedWorkbook';
import type { Employee } from '../types/leave';
import {
  PERFECT_ATTENDANCE_MONTHS,
  type AttendanceRow,
  type BalanceRow,
  type LeaveScheduleRow,
  type MonthKey,
  type PerfectAttendanceRow,
  type ScheduleDateField,
  type SheetMonthSnapshot,
  type SheetYearSnapshot,
  type StatementRow,
  type StatementSheet,
  type WorkbookRow,
  type WorkbookSheet,
} from '../types/workbook';
import { roundLeave } from './leaveCalculator';
import { employeeNamesMatch } from './sheetCardLinker';
import {
  STATEMENT_SEED_YEAR,
  computeEmployeeYearEndBalances,
  extractEntranceYear,
  getStatementYearFromSheet,
} from './statementYearManager';
import { DEFAULT_CONSTANT_FACTOR, createWorkbookRowId } from './workbookEngine';

export const WORKBOOK_START_YEAR = 2015;
export const LEGACY_STATEMENT_2023_ID = 'statement-leave-credits-year-2023';

export const WORKBOOK_MONTH_SHORT = [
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

export const WORKBOOK_MONTH_FULL = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

export function formatWorkbookMonthKey(month: number): string {
  return String(Math.max(1, Math.min(12, Math.floor(month)))).padStart(2, '0');
}

function isValidMonth(month: number | null | undefined): month is number {
  return typeof month === 'number' && Number.isInteger(month) && month >= 1 && month <= 12;
}

export function getWorkbookYears(currentYear = new Date().getFullYear()): number[] {
  const endYear = Math.max(2026, Math.floor(currentYear));
  const years: number[] = [];
  for (let y = WORKBOOK_START_YEAR; y <= endYear; y += 1) {
    years.push(y);
  }
  return years;
}

export function isMultiYearReportSheet(sheet: WorkbookSheet): boolean {
  return sheet.sheetType !== 'custom';
}

export function isLegacySeparateStatementDocId(sheetId: string): boolean {
  if (sheetId === WORKBOOK_SHEET_IDS.statement) return false;
  if (sheetId === LEGACY_STATEMENT_2023_ID) return true;
  return /^statement-leave-credits-\d{4}$/.test(sheetId);
}

function parseFourDigitYear(raw: string | number | undefined | null): number | null {
  if (typeof raw === 'number' && Number.isInteger(raw) && raw >= 1990 && raw <= 2200) {
    return raw;
  }
  if (typeof raw !== 'string') return null;
  const m = /\b(19\d{2}|20\d{2})\b/.exec(raw);
  if (!m) return null;
  const parsed = Number.parseInt(m[1], 10);
  return Number.isInteger(parsed) && parsed >= 1990 && parsed <= 2200 ? parsed : null;
}

/**
 * Resolves the canonical seed/base year represented by the top-level `rows`/`meta`
 * of a workbook sheet document.
 */
export function getSheetSeedYear(sheet: WorkbookSheet): number {
  if (sheet.sheetId === WORKBOOK_SHEET_IDS.statement) {
    return STATEMENT_SEED_YEAR;
  }
  if (sheet.sheetId === WORKBOOK_SHEET_IDS.annualBalances2026) {
    return 2026;
  }
  if (sheet.sheetId === WORKBOOK_SHEET_IDS.attendance) {
    return 2026;
  }
  if (sheet.sheetId === WORKBOOK_SHEET_IDS.balances) {
    return 2025;
  }
  if (sheet.sheetId === WORKBOOK_SHEET_IDS.perfectAttendance) {
    return 2025;
  }
  if (sheet.sheetId === WORKBOOK_SHEET_IDS.leaveSchedule) {
    return 2023;
  }

  switch (sheet.sheetType) {
    case 'statement': {
      const y = getStatementYearFromSheet(sheet);
      return y ?? STATEMENT_SEED_YEAR;
    }
    case 'balances':
      return (
        parseFourDigitYear(sheet.meta.year) ??
        parseFourDigitYear(sheet.meta.asOfLabel) ??
        parseFourDigitYear(sheet.subtitle) ??
        2026
      );
    case 'perfect_attendance':
      return parseFourDigitYear(sheet.meta.year) ?? parseFourDigitYear(sheet.subtitle) ?? 2025;
    case 'leave_schedule':
      return parseFourDigitYear(sheet.meta.year) ?? parseFourDigitYear(sheet.subtitle) ?? 2023;
    case 'attendance':
      return parseFourDigitYear(sheet.subtitle) ?? 2026;
    case 'custom':
    default:
      return parseFourDigitYear(sheet.subtitle) ?? Math.max(2026, new Date().getFullYear());
  }
}

function getYearlySnapshotsMap(sheet: WorkbookSheet): Record<string, SheetYearSnapshot> {
  const raw = (sheet.meta as { yearlySnapshots?: Record<string, SheetYearSnapshot> } | undefined)
    ?.yearlySnapshots;
  if (!raw || typeof raw !== 'object') return {};
  return raw;
}

function normalizeStatementBaseSheet(sheet: StatementSheet): StatementSheet {
  const normalizedTabLabel =
    sheet.sheetId === WORKBOOK_SHEET_IDS.statement && /^\d{4}$/.test(sheet.tabLabel.trim())
      ? 'Statement of Credits'
      : sheet.tabLabel;
  const normalizedSubtitle =
    sheet.sheetId === WORKBOOK_SHEET_IDS.statement &&
    sheet.subtitle.trim() === 'For the Year 2023' &&
    (sheet.meta.currentBalanceAsOf ?? '').includes('2025')
      ? `For the Year ${STATEMENT_SEED_YEAR}`
      : sheet.subtitle;

  if (
    normalizedTabLabel === sheet.tabLabel &&
    normalizedSubtitle === sheet.subtitle &&
    sheet.meta.statementYear === STATEMENT_SEED_YEAR
  ) {
    return sheet;
  }

  return {
    ...sheet,
    tabLabel: normalizedTabLabel,
    subtitle: normalizedSubtitle,
    meta: {
      ...sheet.meta,
      statementYear:
        sheet.sheetId === WORKBOOK_SHEET_IDS.statement
          ? STATEMENT_SEED_YEAR
          : sheet.meta.statementYear,
    },
  };
}

const MONTH_NAME_LOOKUP: ReadonlyArray<{ num: number; pattern: RegExp }> = WORKBOOK_MONTH_FULL.map(
  (full, idx) => ({
    num: idx + 1,
    pattern: new RegExp(`\\b(${full}|${WORKBOOK_MONTH_SHORT[idx]})\\.?\\b`, 'i'),
  }),
);

function parseMonthNumberFromText(raw: string | undefined | null): number | null {
  if (!raw || typeof raw !== 'string') return null;
  for (const item of MONTH_NAME_LOOKUP) {
    if (item.pattern.test(raw)) return item.num;
  }
  return null;
}

/**
 * Resolves the canonical seed/base month (1..12) represented by the top-level rows of
 * monthly report sheets (`attendance` April 2026 -> 4, standard `balances` October 2025 -> 10).
 * Annual sheets return `null`.
 */
export function getSheetSeedMonth(sheet: WorkbookSheet): number | null {
  if (sheet.sheetId === WORKBOOK_SHEET_IDS.attendance) return 4;
  if (sheet.sheetId === WORKBOOK_SHEET_IDS.balances) return 10;
  if (sheet.sheetType === 'attendance') {
    return parseMonthNumberFromText(sheet.subtitle);
  }
  if (sheet.sheetType === 'balances' && sheet.meta.variant !== 'annual_2026') {
    return parseMonthNumberFromText(sheet.meta.asOfLabel) ?? parseMonthNumberFromText(sheet.subtitle);
  }
  return null;
}

/**
 * Computes a year- and month-accurate report title so switching years or months never
 * displays a hardcoded seed year (such as 2023 on Leave Schedule 2026 or 2025 on
 * Perfect Attendance 2022).
 */
export function buildDynamicSheetTitle(
  sheet: WorkbookSheet,
  year: number,
  month?: number | null,
): string {
  const validMonth = isValidMonth(month) ? month : null;
  const monthUpper = validMonth ? WORKBOOK_MONTH_FULL[validMonth - 1].toUpperCase() : null;
  const baseTitle = (sheet.title ?? '').trim();

  switch (sheet.sheetType) {
    case 'leave_schedule':
      return monthUpper
        ? `TENTATIVE LEAVE SCHEDULE FOR ${monthUpper} ${year}`
        : `TENTATIVE LEAVE SCHEDULE FOR YEAR ${year}`;
    case 'perfect_attendance': {
      const prefix = /REPORT\s+FOR/i.test(baseTitle)
        ? 'PERFECT ATTENDANCE REPORT FOR'
        : 'PERFECT ATTENDANCE FOR';
      return monthUpper ? `${prefix} ${monthUpper} ${year}` : `${prefix} ${year}`;
    }
    case 'balances':
      if (sheet.meta.variant === 'annual_2026') {
        return monthUpper ? `LEAVE BALANCES ${monthUpper} ${year}` : `LEAVE BALANCES ${year}`;
      }
      if (/\b(19\d{2}|20\d{2})\b/.test(baseTitle)) {
        return baseTitle.replace(/\b(19\d{2}|20\d{2})\b/g, String(year));
      }
      return baseTitle || 'PERSONNEL LEAVE CREDIT BALANCES';
    case 'statement':
    case 'attendance':
      if (/\b(19\d{2}|20\d{2})\b/.test(baseTitle)) {
        return baseTitle.replace(/\b(19\d{2}|20\d{2})\b/g, String(year));
      }
      return baseTitle;
    case 'custom':
    default:
      return baseTitle;
  }
}

export function buildDefaultPeriodSubtitle(
  sheet: WorkbookSheet,
  year: number,
  month?: number | null,
): string {
  const validMonth = isValidMonth(month) ? month : null;
  const monthFull = validMonth ? WORKBOOK_MONTH_FULL[validMonth - 1] : null;
  const monthUpper = monthFull ? monthFull.toUpperCase() : null;

  switch (sheet.sheetType) {
    case 'statement':
      return monthFull ? `For the Month of ${monthFull} ${year}` : `For the Year ${year}`;
    case 'balances':
      if (sheet.meta.variant === 'annual_2026') {
        return monthFull ? `For the Month of ${monthFull} ${year}` : `Updated as of ${year}`;
      }
      return monthUpper ? `as of ${monthUpper} ${year}` : `as of ${year}`;
    case 'attendance':
      return monthUpper ? `For the Month of ${monthUpper} ${year}` : `For the Year ${year}`;
    case 'perfect_attendance':
      return monthFull ? `${monthFull} ${year}` : `January – December ${year}`;
    case 'leave_schedule':
      return monthFull ? `For the Month of ${monthFull} ${year}` : `For the Year ${year}`;
    case 'custom':
    default:
      return sheet.subtitle;
  }
}

function buildDefaultYearSubtitle(sheet: WorkbookSheet, year: number): string {
  return buildDefaultPeriodSubtitle(sheet, year, null);
}

function titleHasStaleSeedYear(
  title: string | undefined,
  seedYear: number,
  targetYear: number,
): boolean {
  if (!title || !title.trim()) return true;
  if (targetYear !== seedYear && new RegExp(`\\b${seedYear}\\b`).test(title)) return true;
  return false;
}

function buildDefaultYearMetaOverrides(
  sheet: WorkbookSheet,
  year: number,
): Record<string, unknown> {
  switch (sheet.sheetType) {
    case 'statement':
      return {
        salaryAsOf: `12/31/${year}`,
        currentBalanceAsOf: `12/31/${year}`,
        previousBalanceAsOf: `12/31/${year - 1}`,
        statementYear: year,
      };
    case 'balances':
      return sheet.meta.variant === 'annual_2026'
        ? { asOfLabel: String(year), year: String(year), soloParentRows: [] }
        : { asOfLabel: String(year), year: String(year) };
    case 'perfect_attendance':
    case 'leave_schedule':
      return { year: String(year) };
    case 'attendance':
      return { daysAbsent: 0, totalManpower: 0 };
    case 'custom':
    default:
      return {};
  }
}

function stripSnapshotControlKeys(meta: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(meta)) {
    if (k === 'yearlySnapshots' || k === 'monthlySnapshots' || k === 'extraPages') continue;
    out[k] = v;
  }
  return out;
}

const SCHEDULE_FL_FIELDS: readonly ScheduleDateField[] = ['fl1', 'fl2', 'fl3', 'fl4', 'fl5'];
const SCHEDULE_SPCL_FIELDS: readonly ScheduleDateField[] = ['spcl1', 'spcl2', 'spcl3'];
const ALL_SCHEDULE_FIELDS: readonly ScheduleDateField[] = [
  ...SCHEDULE_FL_FIELDS,
  ...SCHEDULE_SPCL_FIELDS,
];

function extractMonthFromFormattedDate(raw: string): number | null {
  const m = /^\s*(\d{1,2})\/(\d{1,2})\/(\d{4})\s*$/.exec(raw ?? '');
  if (!m) return null;
  // Dates in Leave Schedule are DD/MM/YYYY
  const month = Number.parseInt(m[2], 10);
  if (!Number.isInteger(month) || month < 1 || month > 12) return null;
  return month;
}

function filterScheduleRowsForMonth(
  rows: ReadonlyArray<LeaveScheduleRow>,
  month: number,
): LeaveScheduleRow[] {
  const matched: LeaveScheduleRow[] = [];
  for (const row of rows) {
    const hasMatch = ALL_SCHEDULE_FIELDS.some(
      (field) => extractMonthFromFormattedDate(row[field]) === month,
    );
    if (hasMatch) {
      matched.push({ ...row });
    }
  }
  return matched.map((row, idx) => ({ ...row, no: idx + 1 }));
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function isValidCalendarDay(year: number, month: number, day: number): boolean {
  if (!Number.isInteger(month) || month < 1 || month > 12) return false;
  if (!Number.isInteger(day) || day < 1 || day > 31) return false;
  const maxDay = new Date(year, month, 0).getDate();
  return day <= maxDay;
}

function parsePeriodToDates(period: string, targetYear: number): { month: number; day: number }[] {
  const cleaned = (period ?? '').trim();
  if (!cleaned) return [];

  // ISO format YYYY-MM-DD
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(cleaned);
  if (iso) {
    const y = Number.parseInt(iso[1], 10);
    const m = Number.parseInt(iso[2], 10);
    const d = Number.parseInt(iso[3], 10);
    if (y === targetYear && isValidCalendarDay(targetYear, m, d)) {
      return [{ month: m, day: d }];
    }
    return [];
  }

  // MM/DD or M/D with optional small range MM/DD-DD or MM/DD/YYYY
  const slash = /^(\d{1,2})\/(\d{1,2})(?:\s*[-–]\s*(\d{1,2}))?(?:\/(\d{2,4}))?$/.exec(cleaned);
  if (slash) {
    const m = Number.parseInt(slash[1], 10);
    const startDay = Number.parseInt(slash[2], 10);
    const endDay = slash[3] ? Number.parseInt(slash[3], 10) : startDay;
    if (slash[4]) {
      let y = Number.parseInt(slash[4], 10);
      if (y < 100) y += 2000;
      if (y !== targetYear) return [];
    }
    if (endDay >= startDay && endDay - startDay <= 4) {
      const out: { month: number; day: number }[] = [];
      for (let d = startDay; d <= endDay; d += 1) {
        if (isValidCalendarDay(targetYear, m, d)) {
          out.push({ month: m, day: d });
        }
      }
      return out;
    }
    return isValidCalendarDay(targetYear, m, startDay) ? [{ month: m, day: startDay }] : [];
  }

  // Month name + day (e.g. "Aug 19", "December 7, 2016", "Dec. 12-13")
  for (const item of MONTH_NAME_LOOKUP) {
    const nameMatch = new RegExp(
      `${item.pattern.source}\\s+(\\d{1,2})(?:\\s*[-–]\\s*(\\d{1,2}))?`,
      'i',
    ).exec(cleaned);
    if (!nameMatch) continue;
    const startDay = Number.parseInt(nameMatch[2], 10);
    const endDay = nameMatch[3] ? Number.parseInt(nameMatch[3], 10) : startDay;
    if (endDay >= startDay && endDay - startDay <= 4) {
      const out: { month: number; day: number }[] = [];
      for (let d = startDay; d <= endDay; d += 1) {
        if (isValidCalendarDay(targetYear, item.num, d)) {
          out.push({ month: item.num, day: d });
        }
      }
      return out;
    }
    return isValidCalendarDay(targetYear, item.num, startDay) ? [{ month: item.num, day: startDay }] : [];
  }

  return [];
}

/**
 * Extracts real Forced Leave (FL) and Special Privilege Leave (SPCL) dates from an employee's
 * leave card entries for the given year (and optional month), formatted strictly as DD/MM/YYYY.
 */
export function extractLeaveScheduleDatesForYear(
  employee: Employee,
  year: number,
  month?: number | null,
): { flDates: string[]; spclDates: string[] } {
  const validMonth = isValidMonth(month) ? month : null;
  const flItems: { key: number; formatted: string }[] = [];
  const spclItems: { key: number; formatted: string }[] = [];
  const flSeen = new Set<string>();
  const spclSeen = new Set<string>();

  const entries = Array.isArray(employee.entries) ? employee.entries : [];
  for (const entry of entries) {
    const entryYear = parseFourDigitYear(entry.year);
    if (entryYear !== year) continue;
    const particulars = (entry.particulars ?? '').trim();
    if (!particulars) continue;

    const isFl = /\b(FL|FORCED|MANDATORY)\b/i.test(particulars) || /FL\s*\/\s*VL|VL\s*\/\s*FL/i.test(particulars);
    const isSpcl = /\b(SPCL|SPL|SPECIAL(\s+PRIVILEGE)?)\b/i.test(particulars);
    if (!isFl && !isSpcl) continue;

    const parsedDates = parsePeriodToDates(entry.period, year);
    for (const d of parsedDates) {
      if (validMonth !== null && d.month !== validMonth) continue;
      const formatted = `${pad2(d.day)}/${pad2(d.month)}/${year}`;
      const sortKey = d.month * 100 + d.day;
      if (isFl && !flSeen.has(formatted)) {
        flSeen.add(formatted);
        flItems.push({ key: sortKey, formatted });
      }
      if (isSpcl && !spclSeen.has(formatted)) {
        spclSeen.add(formatted);
        spclItems.push({ key: sortKey, formatted });
      }
    }
  }

  flItems.sort((a, b) => a.key - b.key);
  spclItems.sort((a, b) => a.key - b.key);

  return {
    flDates: flItems.map((i) => i.formatted),
    spclDates: spclItems.map((i) => i.formatted),
  };
}

/**
 * Returns the saved row count for a sheet+year combination (0 if the year has not been populated yet).
 */
export function getYearRowCount(sheet: WorkbookSheet, year: number): number {
  const seedYear = getSheetSeedYear(sheet);
  if (year === seedYear) {
    return Array.isArray(sheet.rows) ? sheet.rows.length : 0;
  }
  const snap = getYearlySnapshotsMap(sheet)[String(year)];
  return snap && Array.isArray(snap.rows) ? snap.rows.length : 0;
}

/**
 * Returns the row count badge for a specific month (1..12) inside `year`.
 */
export function getMonthRowCount(sheet: WorkbookSheet, year: number, month: number): number {
  if (!isValidMonth(month)) return 0;
  const normalized =
    sheet.sheetType === 'statement' ? normalizeStatementBaseSheet(sheet) : sheet;
  const seedYear = getSheetSeedYear(normalized);
  const seedMonth = getSheetSeedMonth(normalized);
  const monthKey = formatWorkbookMonthKey(month);

  if (normalized.sheetType === 'perfect_attendance') {
    const yearView = getActiveSheetViewForYear(normalized, year, null);
    const key = PERFECT_ATTENDANCE_MONTHS[month - 1];
    return (yearView.rows as PerfectAttendanceRow[]).filter((r) => Boolean(r.months?.[key])).length;
  }

  const savedMonth = getYearlySnapshotsMap(normalized)[String(year)]?.monthlySnapshots?.[monthKey];
  if (savedMonth && Array.isArray(savedMonth.rows)) {
    return savedMonth.rows.length;
  }

  if (year === seedYear && seedMonth !== null && month === seedMonth) {
    return Array.isArray(normalized.rows) ? normalized.rows.length : 0;
  }

  if (normalized.sheetType === 'leave_schedule') {
    const yearView = getActiveSheetViewForYear(normalized, year, null);
    return filterScheduleRowsForMonth(yearView.rows as LeaveScheduleRow[], month).length;
  }

  return 0;
}

/**
 * Returns a full `WorkbookSheet` view model representing `year` (and optional `month` 1..12)
 * for rendering, editing, printing, or exporting. Never mutates `sheet`.
 */
export function getActiveSheetViewForYear(
  sheet: WorkbookSheet,
  year: number,
  month?: number | null,
): WorkbookSheet {
  const normalized =
    sheet.sheetType === 'statement' ? normalizeStatementBaseSheet(sheet) : sheet;
  if (!isMultiYearReportSheet(normalized)) {
    return normalized;
  }

  const seedYear = getSheetSeedYear(normalized);
  const seedMonth = getSheetSeedMonth(normalized);
  const validMonth = isValidMonth(month) ? month : null;
  const snapshots = getYearlySnapshotsMap(normalized);
  const existingYear = snapshots[String(year)];
  const defaultMetaOverrides = buildDefaultYearMetaOverrides(normalized, year);
  const baseMeta = stripSnapshotControlKeys(normalized.meta as unknown as Record<string, unknown>);

  // Perfect Attendance already has JAN..DEC columns on a single yearly table.
  // Selecting a month keeps the full year's rows & TOTAL intact while updating the header/title.
  const isPerfectMonthView = normalized.sheetType === 'perfect_attendance' && validMonth !== null;
  const isSeedMonthMatch =
    year === seedYear && (validMonth === null || (seedMonth !== null && validMonth === seedMonth));

  if (validMonth !== null && !isPerfectMonthView && !isSeedMonthMatch) {
    const monthKey = formatWorkbookMonthKey(validMonth);
    const savedMonth: SheetMonthSnapshot | undefined = existingYear?.monthlySnapshots?.[monthKey];
    const mergedMeta: Record<string, unknown> = {
      ...baseMeta,
      ...(year === seedYear ? {} : defaultMetaOverrides),
      ...(existingYear?.metaOverrides ? stripSnapshotControlKeys(existingYear.metaOverrides) : {}),
      ...(savedMonth?.metaOverrides ? stripSnapshotControlKeys(savedMonth.metaOverrides) : {}),
      ...(savedMonth?.extraPages ? { extraPages: savedMonth.extraPages } : {}),
    };
    delete mergedMeta.yearlySnapshots;
    delete mergedMeta.monthlySnapshots;

    const resolvedTitle =
      savedMonth?.title && !titleHasStaleSeedYear(savedMonth.title, seedYear, year)
        ? savedMonth.title
        : buildDynamicSheetTitle(normalized, year, validMonth);

    let resolvedRows: WorkbookRow[] = [];
    if (savedMonth && Array.isArray(savedMonth.rows)) {
      resolvedRows = savedMonth.rows;
    } else if (normalized.sheetType === 'leave_schedule') {
      const yearRows =
        year === seedYear
          ? (normalized.rows as LeaveScheduleRow[])
          : ((existingYear?.rows ?? []) as LeaveScheduleRow[]);
      resolvedRows = filterScheduleRowsForMonth(yearRows, validMonth);
    }

    return {
      ...normalized,
      title: resolvedTitle,
      subtitle: savedMonth
        ? savedMonth.subtitle
        : buildDefaultPeriodSubtitle(normalized, year, validMonth),
      rows: resolvedRows as never,
      meta: mergedMeta as never,
    } as WorkbookSheet;
  }

  // Full-year view (or seed month matching seed year, or Perfect Attendance with highlighted month)
  if (year === seedYear) {
    const resolvedTitle = buildDynamicSheetTitle(
      normalized,
      year,
      isPerfectMonthView ? validMonth : null,
    );
    const resolvedSubtitle = isPerfectMonthView
      ? buildDefaultPeriodSubtitle(normalized, year, validMonth)
      : normalized.subtitle.trim()
        ? normalized.subtitle
        : buildDefaultPeriodSubtitle(normalized, year, seedMonth);

    if (resolvedTitle === normalized.title && resolvedSubtitle === normalized.subtitle) {
      return normalized;
    }

    return {
      ...normalized,
      title: resolvedTitle,
      subtitle: resolvedSubtitle,
    } as WorkbookSheet;
  }

  const mergedMeta: Record<string, unknown> = {
    ...baseMeta,
    ...defaultMetaOverrides,
    ...(existingYear?.metaOverrides ? stripSnapshotControlKeys(existingYear.metaOverrides) : {}),
    ...(existingYear?.extraPages ? { extraPages: existingYear.extraPages } : {}),
  };

  delete mergedMeta.yearlySnapshots;
  delete mergedMeta.monthlySnapshots;

  const dynamicTitle = buildDynamicSheetTitle(
    normalized,
    year,
    isPerfectMonthView ? validMonth : null,
  );
  const resolvedTitle =
    !isPerfectMonthView &&
    existingYear?.title &&
    !titleHasStaleSeedYear(existingYear.title, seedYear, year)
      ? existingYear.title
      : dynamicTitle;

  const resolvedSubtitle = isPerfectMonthView
    ? buildDefaultPeriodSubtitle(normalized, year, validMonth)
    : existingYear && existingYear.subtitle.trim().length > 0
      ? existingYear.subtitle
      : buildDefaultYearSubtitle(normalized, year);

  return {
    ...normalized,
    title: resolvedTitle,
    subtitle: resolvedSubtitle,
    rows: (existingYear && Array.isArray(existingYear.rows) ? existingYear.rows : []) as never,
    meta: mergedMeta as never,
  } as WorkbookSheet;
}

/**
 * Applies an update made on the active `year` (and optional `month` 1..12) view back onto the
 * canonical parent `WorkbookSheet` document, storing non-seed years inside `meta.yearlySnapshots[year]`
 * and month-specific views inside `meta.yearlySnapshots[year].monthlySnapshots[mm]`.
 */
export function applySheetUpdateForYear(
  baseSheet: WorkbookSheet,
  year: number,
  updatedYearView: WorkbookSheet,
  month?: number | null,
): WorkbookSheet {
  const normalizedBase =
    baseSheet.sheetType === 'statement' ? normalizeStatementBaseSheet(baseSheet) : baseSheet;
  if (!isMultiYearReportSheet(normalizedBase)) {
    const viewMeta = stripSnapshotControlKeys(
      updatedYearView.meta as unknown as Record<string, unknown>,
    );
    const viewExtraPages = (updatedYearView.meta as { extraPages?: SheetYearSnapshot['extraPages'] })
      .extraPages;
    const nextMeta: Record<string, unknown> = {
      ...viewMeta,
      ...(viewExtraPages && viewExtraPages.length > 0 ? { extraPages: viewExtraPages } : {}),
    };
    return {
      ...updatedYearView,
      sheetId: normalizedBase.sheetId,
      sheetType: normalizedBase.sheetType,
      meta: nextMeta as never,
    } as WorkbookSheet;
  }

  const seedYear = getSheetSeedYear(normalizedBase);
  const seedMonth = getSheetSeedMonth(normalizedBase);
  const existingSnapshots = getYearlySnapshotsMap(normalizedBase);
  const validMonth = isValidMonth(month) ? month : null;
  const isPerfectMonthView = normalizedBase.sheetType === 'perfect_attendance' && validMonth !== null;
  const isSeedMonthMatch =
    year === seedYear && (validMonth === null || (seedMonth !== null && validMonth === seedMonth));

  // Dedicated monthly snapshot write (nested inside yearlySnapshots[year].monthlySnapshots[mm])
  if (validMonth !== null && !isPerfectMonthView && !isSeedMonthMatch) {
    const monthKey = formatWorkbookMonthKey(validMonth);
    const yearKey = String(year);
    const prevYearSnap = existingSnapshots[yearKey];
    const nextMetaOverrides = stripSnapshotControlKeys(
      updatedYearView.meta as unknown as Record<string, unknown>,
    );
    const viewExtraPages = (updatedYearView.meta as { extraPages?: SheetYearSnapshot['extraPages'] })
      .extraPages;

    const monthSnapshot: SheetMonthSnapshot = {
      month: validMonth,
      title: updatedYearView.title,
      subtitle: updatedYearView.subtitle,
      rows: updatedYearView.rows as WorkbookRow[],
      metaOverrides: nextMetaOverrides,
      ...(viewExtraPages && viewExtraPages.length > 0 ? { extraPages: viewExtraPages } : {}),
    };

    const nextMonthlySnapshots: Record<string, SheetMonthSnapshot> = {
      ...(prevYearSnap?.monthlySnapshots ?? {}),
      [monthKey]: monthSnapshot,
    };

    const nextYearSnap: SheetYearSnapshot = prevYearSnap
      ? {
          ...prevYearSnap,
          year,
          monthlySnapshots: nextMonthlySnapshots,
        }
      : {
          year,
          subtitle:
            year === seedYear
              ? normalizedBase.subtitle
              : buildDefaultYearSubtitle(normalizedBase, year),
          rows: [],
          monthlySnapshots: nextMonthlySnapshots,
        };

    return {
      ...normalizedBase,
      tabLabel: updatedYearView.tabLabel,
      officeName: updatedYearView.officeName,
      officeAddress: updatedYearView.officeAddress,
      signatories: updatedYearView.signatories,
      footerNotes: updatedYearView.footerNotes,
      meta: {
        ...(normalizedBase.meta as unknown as Record<string, unknown>),
        yearlySnapshots: {
          ...existingSnapshots,
          [yearKey]: nextYearSnap,
        },
      } as never,
    } as WorkbookSheet;
  }

  // Seed year full-year / matching seed month update (preserving all yearly & monthly snapshots)
  if (year === seedYear) {
    const viewMeta = stripSnapshotControlKeys(
      updatedYearView.meta as unknown as Record<string, unknown>,
    );
    const viewExtraPages = (updatedYearView.meta as { extraPages?: SheetYearSnapshot['extraPages'] })
      .extraPages;
    const nextMeta: Record<string, unknown> = {
      ...viewMeta,
      ...(viewExtraPages && viewExtraPages.length > 0 ? { extraPages: viewExtraPages } : {}),
      ...(Object.keys(existingSnapshots).length > 0 ? { yearlySnapshots: existingSnapshots } : {}),
    };
    return {
      ...updatedYearView,
      sheetId: normalizedBase.sheetId,
      sheetType: normalizedBase.sheetType,
      title: isPerfectMonthView ? normalizedBase.title : updatedYearView.title,
      subtitle: isPerfectMonthView ? normalizedBase.subtitle : updatedYearView.subtitle,
      meta: nextMeta as never,
    } as WorkbookSheet;
  }

  const yearKey = String(year);
  const prevYearSnap = existingSnapshots[yearKey];
  const nextMetaOverrides = stripSnapshotControlKeys(
    updatedYearView.meta as unknown as Record<string, unknown>,
  );
  const viewExtraPages = (updatedYearView.meta as { extraPages?: SheetYearSnapshot['extraPages'] })
    .extraPages;

  const snapshot: SheetYearSnapshot = {
    year,
    ...(isPerfectMonthView
      ? prevYearSnap?.title
        ? { title: prevYearSnap.title }
        : {}
      : { title: updatedYearView.title }),
    subtitle: isPerfectMonthView
      ? prevYearSnap?.subtitle ?? buildDefaultYearSubtitle(normalizedBase, year)
      : updatedYearView.subtitle,
    rows: updatedYearView.rows as WorkbookRow[],
    metaOverrides: nextMetaOverrides,
    ...(viewExtraPages && viewExtraPages.length > 0 ? { extraPages: viewExtraPages } : {}),
    ...(prevYearSnap?.monthlySnapshots && Object.keys(prevYearSnap.monthlySnapshots).length > 0
      ? { monthlySnapshots: prevYearSnap.monthlySnapshots }
      : {}),
  };

  const nextSnapshots: Record<string, SheetYearSnapshot> = {
    ...existingSnapshots,
    [yearKey]: snapshot,
  };

  return {
    ...normalizedBase,
    tabLabel: updatedYearView.tabLabel,
    officeName: updatedYearView.officeName,
    officeAddress: updatedYearView.officeAddress,
    signatories: updatedYearView.signatories,
    footerNotes: updatedYearView.footerNotes,
    meta: {
      ...(normalizedBase.meta as unknown as Record<string, unknown>),
      yearlySnapshots: nextSnapshots,
    } as never,
  } as WorkbookSheet;
}

/**
 * Folds any legacy separate Statement year documents created by earlier builds
 * (e.g. `statement-leave-credits-2022`, `statement-leave-credits-year-2023`) into the
 * single canonical Statement sheet's `meta.yearlySnapshots` so all 6 sheets live cleanly
 * inside `Sheets` with zero duplicate tabs.
 */
export function mergeLegacyStatementYearDocs(
  sheets: ReadonlyArray<WorkbookSheet>,
): WorkbookSheet[] {
  const legacyDocs = sheets.filter(
    (s): s is StatementSheet => s.sheetType === 'statement' && isLegacySeparateStatementDocId(s.sheetId),
  );
  const mainSheets = sheets
    .filter((s) => !(s.sheetType === 'statement' && isLegacySeparateStatementDocId(s.sheetId)))
    .map((s) => (s.sheetType === 'statement' ? normalizeStatementBaseSheet(s) : s));

  if (legacyDocs.length === 0) {
    return mainSheets;
  }

  let stmtIndex = mainSheets.findIndex((s) => s.sheetId === WORKBOOK_SHEET_IDS.statement);
  if (stmtIndex < 0) {
    mainSheets.push(normalizeStatementBaseSheet(structuredClone(SEED_STATEMENT_SHEET)));
    stmtIndex = mainSheets.length - 1;
  }

  let canonical = mainSheets[stmtIndex] as StatementSheet;
  const snapshots: Record<string, SheetYearSnapshot> = { ...getYearlySnapshotsMap(canonical) };

  for (const legacy of legacyDocs) {
    const yr = getStatementYearFromSheet(legacy);
    if (yr === null || yr === STATEMENT_SEED_YEAR) continue;
    const key = String(yr);
    const existing = snapshots[key];
    const legacyRowCount = Array.isArray(legacy.rows) ? legacy.rows.length : 0;
    const existingRowCount = existing && Array.isArray(existing.rows) ? existing.rows.length : 0;
    if (!existing || legacyRowCount > existingRowCount) {
      snapshots[key] = {
        year: yr,
        subtitle: legacy.subtitle || `For the Year ${yr}`,
        rows: legacy.rows,
        metaOverrides: stripSnapshotControlKeys(legacy.meta as unknown as Record<string, unknown>),
        ...(legacy.meta.extraPages && legacy.meta.extraPages.length > 0
          ? { extraPages: legacy.meta.extraPages }
          : {}),
        ...(existing?.monthlySnapshots ? { monthlySnapshots: existing.monthlySnapshots } : {}),
      };
    }
  }

  canonical = {
    ...canonical,
    meta: {
      ...canonical.meta,
      ...(Object.keys(snapshots).length > 0 ? { yearlySnapshots: snapshots } : {}),
    },
  };

  mainSheets[stmtIndex] = canonical;
  return mainSheets;
}

function createEmptyMonths(): Record<MonthKey, boolean> {
  return PERFECT_ATTENDANCE_MONTHS.reduce(
    (acc, key) => {
      acc[key] = false;
      return acc;
    },
    {} as Record<MonthKey, boolean>,
  );
}

function compareByName<T extends { id: string; name: string }>(a: T, b: T): number {
  const cmp = a.name.trim().localeCompare(b.name.trim(), undefined, { sensitivity: 'base' });
  if (cmp !== 0) return cmp;
  return a.id.localeCompare(b.id);
}

function renumberEmpNo<T extends { empNo: number }>(rows: T[]): T[] {
  return rows.map((r, i) => (r.empNo === i + 1 ? r : { ...r, empNo: i + 1 }));
}

function renumberNo<T extends { no: number }>(rows: T[]): T[] {
  return rows.map((r, i) => (r.no === i + 1 ? r : { ...r, no: i + 1 }));
}

function fillScheduleRowDates(
  row: LeaveScheduleRow,
  extracted: { flDates: string[]; spclDates: string[] },
): { row: LeaveScheduleRow; changed: boolean } {
  let changed = false;
  const next: LeaveScheduleRow = { ...row };

  const existingFl = new Set(
    SCHEDULE_FL_FIELDS.map((f) => next[f].trim()).filter((v) => v.length > 0),
  );
  const candidateFl = extracted.flDates.filter((d) => !existingFl.has(d));
  let flIdx = 0;
  for (const field of SCHEDULE_FL_FIELDS) {
    if (!next[field].trim() && flIdx < candidateFl.length) {
      next[field] = candidateFl[flIdx];
      existingFl.add(candidateFl[flIdx]);
      flIdx += 1;
      changed = true;
    }
  }

  const existingSpcl = new Set(
    SCHEDULE_SPCL_FIELDS.map((f) => next[f].trim()).filter((v) => v.length > 0),
  );
  const candidateSpcl = extracted.spclDates.filter((d) => !existingSpcl.has(d));
  let spclIdx = 0;
  for (const field of SCHEDULE_SPCL_FIELDS) {
    if (!next[field].trim() && spclIdx < candidateSpcl.length) {
      next[field] = candidateSpcl[spclIdx];
      existingSpcl.add(candidateSpcl[spclIdx]);
      spclIdx += 1;
      changed = true;
    }
  }

  return { row: next, changed };
}

function upsertEmployeeIntoYearRows(
  sheet: WorkbookSheet,
  year: number,
  rows: WorkbookRow[],
  employee: Employee,
  syncBalances: boolean,
  targetMonth?: number | null,
): { rows: WorkbookRow[]; changed: boolean; added: boolean } {
  const trimmedName = employee.name.trim();
  if (!trimmedName) return { rows, changed: false, added: false };

  const balances = computeEmployeeYearEndBalances(employee, year);

  switch (sheet.sheetType) {
    case 'statement': {
      const typed = [...(rows as StatementRow[])];
      const idx = typed.findIndex((r) => employeeNamesMatch(trimmedName, r.name));
      if (idx >= 0) {
        if (!syncBalances) return { rows, changed: false, added: false };
        const cur = typed[idx];
        const nextSlCur = balances.slCurrent !== null ? balances.slCurrent : cur.slCurrent;
        const nextVlCur = balances.vlCurrent !== null ? balances.vlCurrent : cur.vlCurrent;
        const nextSlPrev = balances.slPrevious !== null ? balances.slPrevious : cur.slPrevious;
        const nextVlPrev = balances.vlPrevious !== null ? balances.vlPrevious : cur.vlPrevious;
        if (
          nextSlCur === cur.slCurrent &&
          nextVlCur === cur.vlCurrent &&
          nextSlPrev === cur.slPrevious &&
          nextVlPrev === cur.vlPrevious
        ) {
          return { rows, changed: false, added: false };
        }
        typed[idx] = {
          ...cur,
          slCurrent: nextSlCur,
          vlCurrent: nextVlCur,
          slPrevious: nextSlPrev,
          vlPrevious: nextVlPrev,
        };
        return { rows: typed, changed: true, added: false };
      }
      if (typed.length >= 200) return { rows, changed: false, added: false };
      const newRow: StatementRow = {
        id: createWorkbookRowId(`stmt-${year}`),
        empNo: typed.length + 1,
        name: trimmedName,
        basicSalary: 0,
        slCurrent: balances.slCurrent,
        vlCurrent: balances.vlCurrent,
        slPrevious: balances.slPrevious,
        vlPrevious: balances.vlPrevious,
        constantFactor: sheet.meta.defaultConstantFactor || DEFAULT_CONSTANT_FACTOR,
      };
      return {
        rows: renumberEmpNo([...typed, newRow].sort(compareByName)),
        changed: true,
        added: true,
      };
    }

    case 'balances': {
      const typed = [...(rows as BalanceRow[])];
      const isAnnual = sheet.meta.variant === 'annual_2026';
      const idx = typed.findIndex((r) => employeeNamesMatch(trimmedName, r.name));
      if (idx >= 0) {
        if (!syncBalances || isAnnual) return { rows, changed: false, added: false };
        const cur = typed[idx];
        const nextSl = balances.slCurrent !== null ? roundLeave(balances.slCurrent) : cur.sl;
        const nextVl = balances.vlCurrent !== null ? roundLeave(balances.vlCurrent) : cur.vl;
        if (nextSl === cur.sl && nextVl === cur.vl) {
          return { rows, changed: false, added: false };
        }
        typed[idx] = { ...cur, sl: nextSl, vl: nextVl };
        return { rows: typed, changed: true, added: false };
      }
      if (typed.length >= 200) return { rows, changed: false, added: false };
      const newRow: BalanceRow = isAnnual
        ? {
            id: createWorkbookRowId(`abal-${year}`),
            empNo: typed.length + 1,
            name: trimmedName,
            sl: 0,
            vl: 0,
            remarks: '',
            novFl: '',
            novSpcl: '',
            novWl: '',
            decFl: '',
            decSpcl: '',
            decWl: '',
            availedFl: '',
            availedSpcl: '',
            availedWl: '',
            office: employee.directorateOffice || 'DDN',
          }
        : {
            id: createWorkbookRowId(`bal-${year}`),
            empNo: typed.length + 1,
            name: trimmedName,
            sl: balances.slCurrent !== null ? roundLeave(balances.slCurrent) : 0,
            vl: balances.vlCurrent !== null ? roundLeave(balances.vlCurrent) : 0,
            remarks: '',
          };
      return {
        rows: renumberEmpNo([...typed, newRow].sort(compareByName)),
        changed: true,
        added: true,
      };
    }

    case 'attendance': {
      const typed = [...(rows as AttendanceRow[])];
      const idx = typed.findIndex((r) => employeeNamesMatch(trimmedName, r.name));
      const begSl =
        balances.slPrevious !== null
          ? roundLeave(balances.slPrevious)
          : balances.slCurrent !== null
            ? roundLeave(balances.slCurrent)
            : 0;
      const begVl =
        balances.vlPrevious !== null
          ? roundLeave(balances.vlPrevious)
          : balances.vlCurrent !== null
            ? roundLeave(balances.vlCurrent)
            : 0;
      if (idx >= 0) {
        if (!syncBalances) return { rows, changed: false, added: false };
        const cur = typed[idx];
        if ((cur.begSl !== 0 || cur.begVl !== 0) || (begSl === 0 && begVl === 0)) {
          return { rows, changed: false, added: false };
        }
        typed[idx] = { ...cur, begSl, begVl };
        return { rows: typed, changed: true, added: false };
      }
      if (typed.length >= 200) return { rows, changed: false, added: false };
      const newRow: AttendanceRow = {
        id: createWorkbookRowId(`att-${year}`),
        empNo: typed.length + 1,
        name: trimmedName,
        leaves: [],
        woPay: '',
        tardies: [],
        leaveWoPay: '',
        begSl,
        begVl,
        earnedSl: 0,
        earnedVl: 0,
      };
      return {
        rows: renumberEmpNo([...typed, newRow].sort(compareByName)),
        changed: true,
        added: true,
      };
    }

    case 'perfect_attendance': {
      const typed = [...(rows as PerfectAttendanceRow[])];
      if (typed.some((r) => employeeNamesMatch(trimmedName, r.name))) {
        return { rows, changed: false, added: false };
      }
      if (typed.length >= 200) return { rows, changed: false, added: false };
      const newRow: PerfectAttendanceRow = {
        id: createWorkbookRowId(`pa-${year}`),
        no: typed.length + 1,
        name: trimmedName,
        months: createEmptyMonths(),
      };
      return {
        rows: renumberNo([...typed, newRow].sort(compareByName)),
        changed: true,
        added: true,
      };
    }

    case 'leave_schedule': {
      const typed = [...(rows as LeaveScheduleRow[])];
      const extracted = extractLeaveScheduleDatesForYear(employee, year, targetMonth);
      const idx = typed.findIndex((r) => employeeNamesMatch(trimmedName, r.name));
      if (idx >= 0) {
        if (!syncBalances) return { rows, changed: false, added: false };
        const filled = fillScheduleRowDates(typed[idx], extracted);
        if (!filled.changed) return { rows, changed: false, added: false };
        typed[idx] = filled.row;
        return { rows: typed, changed: true, added: false };
      }
      if (typed.length >= 200) return { rows, changed: false, added: false };
      const baseRow: LeaveScheduleRow = {
        id: createWorkbookRowId(`ls-${year}`),
        no: typed.length + 1,
        name: trimmedName,
        fl1: '',
        fl2: '',
        fl3: '',
        fl4: '',
        fl5: '',
        spcl1: '',
        spcl2: '',
        spcl3: '',
      };
      const filled = fillScheduleRowDates(baseRow, extracted);
      return {
        rows: renumberNo([...typed, filled.row].sort(compareByName)),
        changed: true,
        added: true,
      };
    }

    case 'custom':
    default:
      return { rows, changed: false, added: false };
  }
}

export interface UpsertSheetAllYearsResult {
  sheet: WorkbookSheet;
  modified: boolean;
  addedYears: number[];
  startYear: number;
}

/**
 * Automatically inserts (and optionally refreshes SL/VL balances and Leave Schedule FL/SPCL dates for)
 * an employee across every year from their entrance year (clamped to 2015..currentYear) through
 * `currentYear` inside a single report sheet document. Never overwrites manual entries, salaries,
 * remarks, checkboxes, scheduled dates, or fill colors.
 */
export function upsertEmployeeIntoWorkbookSheetAllYears(
  sheet: WorkbookSheet,
  employee: Employee,
  options?: {
    currentYear?: number;
    syncBalancesFromCard?: boolean;
    targetYear?: number;
    targetMonth?: number | null;
  },
): UpsertSheetAllYearsResult {
  const currentYear = Math.max(2026, options?.currentYear ?? new Date().getFullYear());
  if (!isMultiYearReportSheet(sheet) || !employee.name.trim()) {
    return { sheet, modified: false, addedYears: [], startYear: currentYear };
  }

  const rawStartYear = extractEntranceYear(employee.entranceToDuty, employee.entries, currentYear);
  const startYear = Math.min(currentYear, Math.max(WORKBOOK_START_YEAR, rawStartYear));
  const syncBalances = options?.syncBalancesFromCard ?? false;
  const seedYear = getSheetSeedYear(sheet);
  const targetMonth = isValidMonth(options?.targetMonth) ? options!.targetMonth! : null;
  const targetYear =
    typeof options?.targetYear === 'number' && Number.isInteger(options.targetYear)
      ? options.targetYear
      : null;

  let working = sheet;
  let modified = false;
  const addedYears: number[] = [];

  for (let year = startYear; year <= currentYear; year += 1) {
    const view = getActiveSheetViewForYear(working, year, null);
    const result = upsertEmployeeIntoYearRows(
      view,
      year,
      view.rows as WorkbookRow[],
      employee,
      syncBalances,
      null,
    );
    if (result.changed) {
      modified = true;
      if (result.added) addedYears.push(year);

      const updatedView: WorkbookSheet = {
        ...view,
        rows: result.rows as never,
      } as WorkbookSheet;

      if (year === seedYear && updatedView.sheetType === 'attendance') {
        working = applySheetUpdateForYear(working, year, {
          ...updatedView,
          meta: { ...updatedView.meta, totalManpower: result.rows.length },
        });
      } else {
        working = applySheetUpdateForYear(working, year, updatedView);
      }
    }

    // When syncing while a specific month tab is active, also populate that month snapshot.
    if (
      targetMonth !== null &&
      targetYear === year &&
      working.sheetType !== 'perfect_attendance'
    ) {
      const mView = getActiveSheetViewForYear(working, year, targetMonth);
      const mResult = upsertEmployeeIntoYearRows(
        mView,
        year,
        mView.rows as WorkbookRow[],
        employee,
        syncBalances,
        targetMonth,
      );
      if (mResult.changed) {
        modified = true;
        if (mResult.added && !addedYears.includes(year)) addedYears.push(year);
        working = applySheetUpdateForYear(
          working,
          year,
          { ...mView, rows: mResult.rows as never } as WorkbookSheet,
          targetMonth,
        );
      }
    }
  }

  return { sheet: working, modified, addedYears, startYear };
}

export interface SyncAllWorkbookSheetsResult {
  nextSheets: WorkbookSheet[];
  modifiedSheetIds: string[];
  totalAddedRows: number;
}

/**
 * Syncs all employees from Leave Cards into every report sheet inside `Sheets`
 * across all years from each employee's entrance year (clamped 2015..currentYear) through `currentYear`.
 */
export function syncAllEmployeesIntoAllWorkbookSheets(
  sheets: ReadonlyArray<WorkbookSheet>,
  employees: ReadonlyArray<Employee>,
  options?: {
    currentYear?: number;
    syncBalancesFromCard?: boolean;
    onlySheetId?: string;
    targetYear?: number;
    targetMonth?: number | null;
  },
): SyncAllWorkbookSheetsResult {
  const currentYear = Math.max(2026, options?.currentYear ?? new Date().getFullYear());
  const syncBalances = options?.syncBalancesFromCard ?? true;
  const modifiedSheetIds: string[] = [];
  let totalAddedRows = 0;

  const nextSheets = sheets.map((sheet) => {
    if (!isMultiYearReportSheet(sheet)) return sheet;
    if (options?.onlySheetId && sheet.sheetId !== options.onlySheetId) return sheet;

    let working = sheet;
    let sheetModified = false;

    for (const emp of employees) {
      const res = upsertEmployeeIntoWorkbookSheetAllYears(working, emp, {
        currentYear,
        syncBalancesFromCard: syncBalances,
        targetYear: options?.targetYear,
        targetMonth: options?.targetMonth,
      });
      if (res.modified) {
        working = res.sheet;
        sheetModified = true;
        totalAddedRows += res.addedYears.length;
      }
    }

    if (sheetModified) {
      modifiedSheetIds.push(sheet.sheetId);
    }
    return working;
  });

  return {
    nextSheets,
    modifiedSheetIds,
    totalAddedRows,
  };
}
