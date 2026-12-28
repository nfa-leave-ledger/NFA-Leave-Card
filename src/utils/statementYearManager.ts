import {
  SEED_STATEMENT_SHEET,
  WORKBOOK_SHEET_IDS,
} from '../data/seedWorkbook';
import type { Employee } from '../types/leave';
import type { StatementRow, StatementSheet, WorkbookSheet } from '../types/workbook';
import { computeLeaveLedger, roundLeave } from './leaveCalculator';
import { employeeNamesMatch } from './sheetCardLinker';
import { DEFAULT_CONSTANT_FACTOR, createWorkbookRowId } from './workbookEngine';

export const STATEMENT_START_YEAR = 2015;
export const STATEMENT_SEED_YEAR = 2025;

/**
 * Returns the ordered list of Statement of Leave Credits years from 2015
 * through the current year (at least 2026 so current-year reports always exist).
 */
export function getStatementYears(currentYear = new Date().getFullYear()): number[] {
  const endYear = Math.max(2026, Math.floor(currentYear));
  const years: number[] = [];
  for (let y = STATEMENT_START_YEAR; y <= endYear; y += 1) {
    years.push(y);
  }
  return years;
}

/**
 * Resolves the canonical Firestore document ID for a statement year.
 * Year 2025 maps to the existing legacy seed document ID (`statement-leave-credits-2023`)
 * so any prior edits saved in Firestore are preserved seamlessly.
 */
export function getStatementSheetIdForYear(year: number): string {
  if (year === STATEMENT_SEED_YEAR) {
    return WORKBOOK_SHEET_IDS.statement;
  }
  if (year === 2023) {
    return 'statement-leave-credits-year-2023';
  }
  return `statement-leave-credits-${year}`;
}

/**
 * Checks whether a sheet ID corresponds to one of the canonical yearly
 * Statement of Leave Credits sheets (2015..currentYear).
 */
export function isStatementYearSheetId(sheetId: string): boolean {
  if (sheetId === WORKBOOK_SHEET_IDS.statement) return true;
  if (sheetId === 'statement-leave-credits-year-2023') return true;
  return /^statement-leave-credits-\d{4}$/.test(sheetId);
}

/**
 * Extracts the reporting year represented by a StatementSheet.
 */
export function getStatementYearFromSheet(sheet: StatementSheet): number | null {
  const metaYear = sheet.meta.statementYear;
  if (typeof metaYear === 'number' && Number.isInteger(metaYear) && metaYear >= 1990 && metaYear <= 2200) {
    return metaYear;
  }

  if (sheet.sheetId === WORKBOOK_SHEET_IDS.statement) {
    return STATEMENT_SEED_YEAR;
  }

  if (sheet.sheetId === 'statement-leave-credits-year-2023') {
    return 2023;
  }

  const idMatch = /statement-leave-credits-(\d{4})$/.exec(sheet.sheetId);
  if (idMatch) {
    const parsed = Number.parseInt(idMatch[1], 10);
    if (Number.isInteger(parsed)) return parsed;
  }

  const balMatch = /\b(20\d{2}|19\d{2})\b/.exec(sheet.meta.currentBalanceAsOf ?? '');
  if (balMatch) {
    return Number.parseInt(balMatch[1], 10);
  }

  const subMatch = /\b(20\d{2}|19\d{2})\b/.exec(sheet.subtitle ?? '');
  if (subMatch) {
    return Number.parseInt(subMatch[1], 10);
  }

  return null;
}

/**
 * Parses a 4-digit year from an entry's `year` field (e.g. "2023", "2023-2024", "FY 2019").
 */
export function extractEntryYear(rawYear: string | null | undefined): number | null {
  if (!rawYear) return null;
  const match = /\b(19\d{2}|20\d{2})\b/.exec(rawYear);
  if (!match) return null;
  const parsed = Number.parseInt(match[1], 10);
  return Number.isInteger(parsed) ? parsed : null;
}

/**
 * Parses the employee's entrance year from `entranceToDuty` (supporting ISO dates,
 * MM/DD/YYYY, DD/MM/YYYY, "July 20, 2015", 2-digit years like "6/16/14", or plain "2021").
 * Falls back to the earliest leave entry year, then `fallbackYear`.
 */
export function extractEntranceYear(
  entranceToDuty: string | null | undefined,
  entries: ReadonlyArray<{ year?: string }> = [],
  fallbackYear = new Date().getFullYear(),
): number {
  const raw = (entranceToDuty ?? '').trim();
  if (raw) {
    const fourDigit = /\b(19\d{2}|20\d{2})\b/.exec(raw);
    if (fourDigit) {
      const y = Number.parseInt(fourDigit[1], 10);
      if (y >= 1960 && y <= fallbackYear + 1) return y;
    }
    const twoDigitDate = /^\s*\d{1,2}[/-]\d{1,2}[/-](\d{2})\s*$/.exec(raw);
    if (twoDigitDate) {
      const yy = Number.parseInt(twoDigitDate[1], 10);
      const y = yy >= 60 ? 1900 + yy : 2000 + yy;
      if (y >= 1960 && y <= fallbackYear + 1) return y;
    }
  }

  let earliestEntryYear: number | null = null;
  for (const entry of entries) {
    const ey = extractEntryYear(entry.year);
    if (ey !== null && ey >= 1960 && ey <= fallbackYear + 1) {
      if (earliestEntryYear === null || ey < earliestEntryYear) {
        earliestEntryYear = ey;
      }
    }
  }
  if (earliestEntryYear !== null) return earliestEntryYear;

  return fallbackYear;
}

export interface EmployeeYearEndBalances {
  slCurrent: number | null;
  vlCurrent: number | null;
  slPrevious: number | null;
  vlPrevious: number | null;
  hasAnyEntryInOrBeforeYear: boolean;
}

/**
 * Computes an employee's ending SL & VL balances as of 12/31/`targetYear`
 * and 12/31/`targetYear - 1` directly from their leave card entries.
 */
export function computeEmployeeYearEndBalances(
  employee: Pick<Employee, 'initialVlBalance' | 'initialSlBalance' | 'entries' | 'entranceToDuty'>,
  targetYear: number,
): EmployeeYearEndBalances {
  const entries = employee.entries ?? [];
  const computed = computeLeaveLedger(employee.initialVlBalance, employee.initialSlBalance, entries);

  let currentEndSl: number | null = null;
  let currentEndVl: number | null = null;
  let prevEndSl: number | null = null;
  let prevEndVl: number | null = null;
  let lastSeenYear: number | null = null;

  for (const row of computed) {
    const parsedYear = extractEntryYear(row.year);
    const effectiveYear = parsedYear ?? lastSeenYear;
    if (parsedYear !== null) lastSeenYear = parsedYear;

    if (effectiveYear === null) continue;
    if (effectiveYear <= targetYear - 1) {
      prevEndSl = roundLeave(row.slBalance);
      prevEndVl = roundLeave(row.vlBalance);
    }
    if (effectiveYear <= targetYear) {
      currentEndSl = roundLeave(row.slBalance);
      currentEndVl = roundLeave(row.vlBalance);
    }
  }

  const hasAny = currentEndSl !== null || currentEndVl !== null;
  if (!hasAny) {
    const entranceYear = extractEntranceYear(employee.entranceToDuty, entries, targetYear + 1);
    if (entranceYear === targetYear && (employee.initialSlBalance > 0 || employee.initialVlBalance > 0)) {
      return {
        slCurrent: roundLeave(employee.initialSlBalance),
        vlCurrent: roundLeave(employee.initialVlBalance),
        slPrevious: null,
        vlPrevious: null,
        hasAnyEntryInOrBeforeYear: true,
      };
    }
    if (entranceYear < targetYear && (employee.initialSlBalance > 0 || employee.initialVlBalance > 0)) {
      return {
        slCurrent: roundLeave(employee.initialSlBalance),
        vlCurrent: roundLeave(employee.initialVlBalance),
        slPrevious: roundLeave(employee.initialSlBalance),
        vlPrevious: roundLeave(employee.initialVlBalance),
        hasAnyEntryInOrBeforeYear: true,
      };
    }
  }

  return {
    slCurrent: currentEndSl,
    vlCurrent: currentEndVl,
    slPrevious: prevEndSl,
    vlPrevious: prevEndVl,
    hasAnyEntryInOrBeforeYear: hasAny,
  };
}

/**
 * Formats an employee name consistently for the Statement table ("SURNAME, First M.")
 * while preserving uppercase names as entered.
 */
function formatStatementEmployeeName(rawName: string): string {
  return rawName.trim();
}

function compareStatementRowsAlphabetically(a: StatementRow, b: StatementRow): number {
  const nameCmp = a.name.trim().localeCompare(b.name.trim(), undefined, { sensitivity: 'base' });
  if (nameCmp !== 0) return nameCmp;
  return a.id.localeCompare(b.id);
}

function renumberStatementRows(rows: StatementRow[]): StatementRow[] {
  return rows.map((row, idx) => (row.empNo === idx + 1 ? row : { ...row, empNo: idx + 1 }));
}

function buildKnownSalaryLookup(sheets: ReadonlyArray<WorkbookSheet>): Map<string, { salary: number; constantFactor: number }> {
  const lookup = new Map<string, { salary: number; constantFactor: number }>();
  const statementSheets = sheets
    .filter((s): s is StatementSheet => s.sheetType === 'statement')
    .sort((a, b) => (getStatementYearFromSheet(b) ?? 0) - (getStatementYearFromSheet(a) ?? 0));

  for (const sheet of statementSheets) {
    for (const row of sheet.rows) {
      if (!row.name.trim()) continue;
      const key = row.name.trim().toLowerCase();
      if (!lookup.has(key) && row.basicSalary > 0) {
        lookup.set(key, {
          salary: row.basicSalary,
          constantFactor: row.constantFactor || DEFAULT_CONSTANT_FACTOR,
        });
      }
    }
  }
  return lookup;
}

function findSalaryForEmployee(
  employeeName: string,
  knownSalaries: Map<string, { salary: number; constantFactor: number }>,
): { salary: number; constantFactor: number } {
  const exactKey = employeeName.trim().toLowerCase();
  const exact = knownSalaries.get(exactKey);
  if (exact) return exact;
  for (const [k, v] of knownSalaries.entries()) {
    if (employeeNamesMatch(employeeName, k)) return v;
  }
  return { salary: 0, constantFactor: DEFAULT_CONSTANT_FACTOR };
}

/**
 * Builds a clean blank Statement of Leave Credits and Balances sheet for a specific year,
 * matching the official NFA template layout (`image_26a475f8.png`).
 */
export function createStatementSheetForYear(
  year: number,
  options?: {
    employees?: ReadonlyArray<Employee>;
    referenceSheets?: ReadonlyArray<WorkbookSheet>;
  },
): StatementSheet {
  if (year === STATEMENT_SEED_YEAR) {
    const seedClone = structuredClone(SEED_STATEMENT_SHEET);
    return {
      ...seedClone,
      sheetId: WORKBOOK_SHEET_IDS.statement,
      tabLabel: String(STATEMENT_SEED_YEAR),
      subtitle: `For the Year ${STATEMENT_SEED_YEAR}`,
      meta: {
        ...seedClone.meta,
        statementYear: STATEMENT_SEED_YEAR,
      },
    };
  }

  const sheetId = getStatementSheetIdForYear(year);
  const referenceSheets = options?.referenceSheets ?? [SEED_STATEMENT_SHEET];
  const knownSalaries = buildKnownSalaryLookup(referenceSheets);
  const rows: StatementRow[] = [];

  if (options?.employees && options.employees.length > 0) {
    for (const emp of options.employees) {
      const startYear = extractEntranceYear(emp.entranceToDuty, emp.entries, year + 1);
      const balances = computeEmployeeYearEndBalances(emp, year);
      // Include employees active by `year` (entrance year <= year OR leave card entries on/before year)
      if (startYear <= year || balances.hasAnyEntryInOrBeforeYear) {
        const sal = findSalaryForEmployee(emp.name, knownSalaries);
        rows.push({
          id: `stmt-${year}-${emp.id}`.slice(0, 60),
          empNo: rows.length + 1,
          name: formatStatementEmployeeName(emp.name),
          basicSalary: year >= STATEMENT_SEED_YEAR ? sal.salary : 0,
          slCurrent: balances.slCurrent,
          vlCurrent: balances.vlCurrent,
          slPrevious: balances.slPrevious,
          vlPrevious: balances.vlPrevious,
          constantFactor: sal.constantFactor,
        });
      }
    }
    rows.sort(compareStatementRowsAlphabetically);
  }

  return {
    sheetId,
    sheetType: 'statement',
    tabLabel: String(year),
    officeName: SEED_STATEMENT_SHEET.officeName,
    officeAddress: SEED_STATEMENT_SHEET.officeAddress,
    title: 'STATEMENT OF LEAVE CREDITS AND BALANCES',
    subtitle: `For the Year ${year}`,
    meta: {
      salaryAsOf: `12/31/${year}`,
      currentBalanceAsOf: `12/31/${year}`,
      previousBalanceAsOf: `12/31/${year - 1}`,
      defaultConstantFactor: DEFAULT_CONSTANT_FACTOR,
      statementYear: year,
    },
    rows: renumberStatementRows(rows),
    signatories: structuredClone(SEED_STATEMENT_SHEET.signatories),
    footerNotes: [],
  };
}

/**
 * Ensures every Statement of Leave Credits year sheet from 2015 through `currentYear`
 * is present in the returned list while keeping all existing saved sheets intact.
 */
export function ensureStatementSheetsForYears(
  existingSheets: ReadonlyArray<WorkbookSheet>,
  options?: {
    currentYear?: number;
    employees?: ReadonlyArray<Employee>;
  },
): WorkbookSheet[] {
  const currentYear = options?.currentYear ?? new Date().getFullYear();
  const years = getStatementYears(currentYear);
  const nonStatementSheets = existingSheets.filter((s) => s.sheetType !== 'statement');
  const existingStatements = existingSheets.filter((s): s is StatementSheet => s.sheetType === 'statement');

  const byYear = new Map<number, StatementSheet>();
  const extraStatements: StatementSheet[] = [];

  for (const sheet of existingStatements) {
    const yr = getStatementYearFromSheet(sheet);
    if (yr !== null && yr >= STATEMENT_START_YEAR && yr <= Math.max(2026, currentYear) && !byYear.has(yr)) {
      const normalizedSubtitle =
        sheet.sheetId === WORKBOOK_SHEET_IDS.statement &&
        sheet.subtitle.trim() === 'For the Year 2023' &&
        sheet.meta.currentBalanceAsOf.includes('2025')
          ? `For the Year ${STATEMENT_SEED_YEAR}`
          : sheet.subtitle;
      const normalizedTabLabel =
        sheet.sheetId === WORKBOOK_SHEET_IDS.statement &&
        sheet.tabLabel.trim() === 'Statement of Credits'
          ? String(STATEMENT_SEED_YEAR)
          : sheet.tabLabel;
      byYear.set(yr, {
        ...sheet,
        tabLabel: normalizedTabLabel,
        subtitle: normalizedSubtitle,
        meta: {
          ...sheet.meta,
          statementYear: yr,
        },
      });
    } else {
      extraStatements.push(sheet);
    }
  }

  const referenceSheets = [...existingStatements, SEED_STATEMENT_SHEET];
  const orderedStatements: StatementSheet[] = years.map((yr) => {
    const existing = byYear.get(yr);
    if (existing) {
      return existing;
    }
    return createStatementSheetForYear(yr, {
      employees: options?.employees,
      referenceSheets,
    });
  });

  return [...nonStatementSheets, ...orderedStatements, ...extraStatements];
}

/**
 * Extracts only Statement of Leave Credits sheets sorted chronologically (2015 -> currentYear).
 */
export function getSortedStatementSheets(
  sheets: ReadonlyArray<WorkbookSheet>,
): StatementSheet[] {
  return sheets
    .filter((s): s is StatementSheet => s.sheetType === 'statement')
    .sort((a, b) => {
      const ya = getStatementYearFromSheet(a) ?? 9999;
      const yb = getStatementYearFromSheet(b) ?? 9999;
      if (ya !== yb) return ya - yb;
      return a.tabLabel.localeCompare(b.tabLabel);
    });
}

export interface UpsertStatementResult {
  nextSheets: WorkbookSheet[];
  modifiedSheetIds: string[];
  addedYears: number[];
  startYear: number;
}

/**
 * Automatically inserts (or optionally updates SL/VL balances for) an employee across every
 * Statement of Leave Credits and Balances sheet from their entrance year through `currentYear`.
 * Never overwrites manually entered `basicSalary`, `constantFactor`, or row fill color.
 */
export function upsertEmployeeIntoStatementSheets(
  sheets: ReadonlyArray<WorkbookSheet>,
  employee: Employee,
  options?: {
    currentYear?: number;
    syncBalancesFromCard?: boolean;
    allEmployeesForInit?: ReadonlyArray<Employee>;
  },
): UpsertStatementResult {
  const currentYear = Math.max(2026, options?.currentYear ?? new Date().getFullYear());
  const syncBalances = options?.syncBalancesFromCard ?? false;
  const trimmedName = employee.name.trim();
  if (!trimmedName) {
    return {
      nextSheets: [...sheets],
      modifiedSheetIds: [],
      addedYears: [],
      startYear: currentYear,
    };
  }

  const ensured = ensureStatementSheetsForYears(sheets, {
    currentYear,
    employees: options?.allEmployeesForInit,
  });

  const rawStartYear = extractEntranceYear(employee.entranceToDuty, employee.entries, currentYear);
  const startYear = Math.min(currentYear, Math.max(STATEMENT_START_YEAR, rawStartYear));
  const modifiedSheetIds: string[] = [];
  const addedYears: number[] = [];

  const nextSheets = ensured.map((sheet) => {
    if (sheet.sheetType !== 'statement') return sheet;
    const sheetYear = getStatementYearFromSheet(sheet);
    if (sheetYear === null || sheetYear < startYear || sheetYear > currentYear) return sheet;

    const existingIdx = sheet.rows.findIndex((r) => employeeNamesMatch(trimmedName, r.name));
    const balances = computeEmployeeYearEndBalances(employee, sheetYear);

    if (existingIdx >= 0) {
      if (!syncBalances) return sheet;
      const curRow = sheet.rows[existingIdx];
      const nextSlCur = balances.slCurrent !== null ? balances.slCurrent : curRow.slCurrent;
      const nextVlCur = balances.vlCurrent !== null ? balances.vlCurrent : curRow.vlCurrent;
      const nextSlPrev = balances.slPrevious !== null ? balances.slPrevious : curRow.slPrevious;
      const nextVlPrev = balances.vlPrevious !== null ? balances.vlPrevious : curRow.vlPrevious;
      if (
        nextSlCur === curRow.slCurrent &&
        nextVlCur === curRow.vlCurrent &&
        nextSlPrev === curRow.slPrevious &&
        nextVlPrev === curRow.vlPrevious
      ) {
        return sheet;
      }
      const nextRows = sheet.rows.map((r, i) =>
        i === existingIdx
          ? {
              ...r,
              slCurrent: nextSlCur,
              vlCurrent: nextVlCur,
              slPrevious: nextSlPrev,
              vlPrevious: nextVlPrev,
            }
          : r,
      );
      modifiedSheetIds.push(sheet.sheetId);
      return { ...sheet, rows: nextRows };
    }

    if (sheet.rows.length >= 200) return sheet;

    const newRow: StatementRow = {
      id: createWorkbookRowId(`stmt-${sheetYear}`),
      empNo: sheet.rows.length + 1,
      name: formatStatementEmployeeName(trimmedName),
      basicSalary: 0,
      slCurrent: balances.slCurrent,
      vlCurrent: balances.vlCurrent,
      slPrevious: balances.slPrevious,
      vlPrevious: balances.vlPrevious,
      constantFactor: sheet.meta.defaultConstantFactor || DEFAULT_CONSTANT_FACTOR,
    };

    const sortedRows = renumberStatementRows(
      [...sheet.rows, newRow].sort(compareStatementRowsAlphabetically),
    );
    modifiedSheetIds.push(sheet.sheetId);
    addedYears.push(sheetYear);
    return { ...sheet, rows: sortedRows };
  });

  return {
    nextSheets,
    modifiedSheetIds,
    addedYears,
    startYear,
  };
}

/**
 * Syncs all employees from Leave Cards into every Statement of Leave Credits sheet
 * from each employee's entrance year through `currentYear`.
 */
export function syncAllEmployeesIntoStatementSheets(
  sheets: ReadonlyArray<WorkbookSheet>,
  employees: ReadonlyArray<Employee>,
  options?: {
    currentYear?: number;
    syncBalancesFromCard?: boolean;
  },
): {
  nextSheets: WorkbookSheet[];
  modifiedSheetIds: string[];
  totalAddedRows: number;
} {
  const currentYear = Math.max(2026, options?.currentYear ?? new Date().getFullYear());
  let working = ensureStatementSheetsForYears(sheets, {
    currentYear,
    employees,
  });
  const modifiedSet = new Set<string>();
  let totalAddedRows = 0;

  for (const emp of employees) {
    const res = upsertEmployeeIntoStatementSheets(working, emp, {
      currentYear,
      syncBalancesFromCard: options?.syncBalancesFromCard ?? true,
    });
    working = res.nextSheets;
    for (const id of res.modifiedSheetIds) modifiedSet.add(id);
    totalAddedRows += res.addedYears.length;
  }

  return {
    nextSheets: working,
    modifiedSheetIds: Array.from(modifiedSet),
    totalAddedRows,
  };
}
