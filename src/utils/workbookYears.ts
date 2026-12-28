import { SEED_STATEMENT_SHEET, WORKBOOK_SHEET_IDS } from '../data/seedWorkbook';
import type { Employee } from '../types/leave';
import {
  PERFECT_ATTENDANCE_MONTHS,
  type AttendanceRow,
  type BalanceRow,
  type LeaveScheduleRow,
  type MonthKey,
  type PerfectAttendanceRow,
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

function buildDefaultYearSubtitle(sheet: WorkbookSheet, year: number): string {
  switch (sheet.sheetType) {
    case 'statement':
      return `For the Year ${year}`;
    case 'balances':
      return sheet.meta.variant === 'annual_2026'
        ? `Updated as of ${year}`
        : `as of ${year}`;
    case 'attendance':
      return `For the Year ${year}`;
    case 'perfect_attendance':
    case 'leave_schedule':
      return '';
    case 'custom':
    default:
      return sheet.subtitle;
  }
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
    if (k === 'yearlySnapshots' || k === 'extraPages') continue;
    out[k] = v;
  }
  return out;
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
 * Returns a full `WorkbookSheet` view model representing `year` for rendering, editing,
 * printing, or exporting. Never mutates `sheet`.
 */
export function getActiveSheetViewForYear(sheet: WorkbookSheet, year: number): WorkbookSheet {
  const normalized =
    sheet.sheetType === 'statement' ? normalizeStatementBaseSheet(sheet) : sheet;
  const seedYear = getSheetSeedYear(normalized);

  if (year === seedYear || !isMultiYearReportSheet(normalized)) {
    return normalized;
  }

  const snapshots = getYearlySnapshotsMap(normalized);
  const existing = snapshots[String(year)];
  const defaultMetaOverrides = buildDefaultYearMetaOverrides(normalized, year);
  const baseMeta = stripSnapshotControlKeys(normalized.meta as unknown as Record<string, unknown>);

  const mergedMeta: Record<string, unknown> = {
    ...baseMeta,
    ...defaultMetaOverrides,
    ...(existing?.metaOverrides ? stripSnapshotControlKeys(existing.metaOverrides) : {}),
    ...(existing?.extraPages ? { extraPages: existing.extraPages } : {}),
  };

  // Preserve access to the full yearlySnapshots map as undefined on view meta to avoid accidental nesting
  delete mergedMeta.yearlySnapshots;

  return {
    ...normalized,
    subtitle: existing ? existing.subtitle : buildDefaultYearSubtitle(normalized, year),
    rows: (existing && Array.isArray(existing.rows) ? existing.rows : []) as never,
    meta: mergedMeta as never,
  } as WorkbookSheet;
}

/**
 * Applies an update made on the active `year` view back onto the canonical parent `WorkbookSheet`
 * document, storing non-seed years inside `meta.yearlySnapshots[year]`.
 */
export function applySheetUpdateForYear(
  baseSheet: WorkbookSheet,
  year: number,
  updatedYearView: WorkbookSheet,
): WorkbookSheet {
  const normalizedBase =
    baseSheet.sheetType === 'statement' ? normalizeStatementBaseSheet(baseSheet) : baseSheet;
  const seedYear = getSheetSeedYear(normalizedBase);
  const existingSnapshots = getYearlySnapshotsMap(normalizedBase);

  if (year === seedYear || !isMultiYearReportSheet(normalizedBase)) {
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
      meta: nextMeta as never,
    } as WorkbookSheet;
  }

  const nextMetaOverrides = stripSnapshotControlKeys(
    updatedYearView.meta as unknown as Record<string, unknown>,
  );
  const viewExtraPages = (updatedYearView.meta as { extraPages?: SheetYearSnapshot['extraPages'] })
    .extraPages;

  const snapshot: SheetYearSnapshot = {
    year,
    subtitle: updatedYearView.subtitle,
    rows: updatedYearView.rows as WorkbookRow[],
    metaOverrides: nextMetaOverrides,
    ...(viewExtraPages && viewExtraPages.length > 0 ? { extraPages: viewExtraPages } : {}),
  };

  const nextSnapshots: Record<string, SheetYearSnapshot> = {
    ...existingSnapshots,
    [String(year)]: snapshot,
  };

  return {
    ...normalizedBase,
    tabLabel: updatedYearView.tabLabel,
    title: updatedYearView.title,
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

function upsertEmployeeIntoYearRows(
  sheet: WorkbookSheet,
  year: number,
  rows: WorkbookRow[],
  employee: Employee,
  syncBalances: boolean,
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
        // Refresh beginning balances only when currently empty/zero so manual monthly entries are preserved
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
      if (typed.some((r) => employeeNamesMatch(trimmedName, r.name))) {
        return { rows, changed: false, added: false };
      }
      if (typed.length >= 200) return { rows, changed: false, added: false };
      const newRow: LeaveScheduleRow = {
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
      return {
        rows: renumberNo([...typed, newRow].sort(compareByName)),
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
 * Automatically inserts (and optionally refreshes SL/VL balances for) an employee across every
 * year from their entrance year (clamped to 2015..currentYear) through `currentYear` inside a
 * single report sheet document. Never overwrites manual entries, salaries, remarks, checkboxes,
 * scheduled dates, or fill colors.
 */
export function upsertEmployeeIntoWorkbookSheetAllYears(
  sheet: WorkbookSheet,
  employee: Employee,
  options?: {
    currentYear?: number;
    syncBalancesFromCard?: boolean;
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

  let working = sheet;
  let modified = false;
  const addedYears: number[] = [];

  for (let year = startYear; year <= currentYear; year += 1) {
    const view = getActiveSheetViewForYear(working, year);
    const result = upsertEmployeeIntoYearRows(view, year, view.rows as WorkbookRow[], employee, syncBalances);
    if (!result.changed) continue;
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
