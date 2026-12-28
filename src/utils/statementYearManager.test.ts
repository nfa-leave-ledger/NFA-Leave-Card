import assert from 'node:assert/strict';
import test from 'node:test';
import {
  SEED_STATEMENT_SHEET,
  WORKBOOK_SHEET_IDS,
  createDefaultWorkbookSheets,
} from '../data/seedWorkbook';
import type { Employee } from '../types/leave';
import type { StatementSheet } from '../types/workbook';
import {
  STATEMENT_SEED_YEAR,
  STATEMENT_START_YEAR,
  computeEmployeeYearEndBalances,
  ensureStatementSheetsForYears,
  extractEntranceYear,
  getSortedStatementSheets,
  getStatementSheetIdForYear,
  getStatementYearFromSheet,
  getStatementYears,
  syncAllEmployeesIntoStatementSheets,
  upsertEmployeeIntoStatementSheets,
} from './statementYearManager';
import { computeStatementTotals } from './workbookEngine';

function makeTestEmployee(overrides: Partial<Employee> & { id: string; name: string }): Employee {
  return {
    cardNumber: 'A-099',
    position: 'Administrative Officer I',
    employmentStatus: 'Permanent',
    civilStatus: 'Single',
    entranceToDuty: '2022-05-01',
    directorateOffice: 'AGS',
    section: 'AGS',
    initialVlBalance: 0,
    initialSlBalance: 0,
    entries: [],
    createdAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

test('getStatementYears generates every year from 2015 up to current year', () => {
  const years = getStatementYears(2026);
  assert.equal(years[0], STATEMENT_START_YEAR);
  assert.equal(years[years.length - 1], 2026);
  assert.equal(years.length, 12);

  assert.equal(getStatementSheetIdForYear(STATEMENT_SEED_YEAR), WORKBOOK_SHEET_IDS.statement);
  assert.equal(getStatementSheetIdForYear(2015), 'statement-leave-credits-2015');
  assert.equal(getStatementSheetIdForYear(2026), 'statement-leave-credits-2026');
});

test('extractEntranceYear handles ISO, US/PH slash dates, text dates, 2-digit years, and entry fallback', () => {
  assert.equal(extractEntranceYear('2019-07-01', [], 2026), 2019);
  assert.equal(extractEntranceYear('July 20, 2015', [], 2026), 2015);
  assert.equal(extractEntranceYear('6/16/14', [], 2026), 2014);
  assert.equal(extractEntranceYear('03/21/2018', [], 2026), 2018);
  assert.equal(extractEntranceYear('', [{ year: '2021' }, { year: '2023' }], 2026), 2021);
  assert.equal(extractEntranceYear('', [], 2026), 2026);
});

test('ensureStatementSheetsForYears creates 2015..2026 while preserving existing 2025 seed sheet checksum', () => {
  const defaults = createDefaultWorkbookSheets();
  const ensured = ensureStatementSheetsForYears(defaults, { currentYear: 2026 });
  const statements = getSortedStatementSheets(ensured);

  assert.equal(statements.length, 12);
  assert.equal(new Set(statements.map((s) => s.sheetId)).size, 12);
  assert.notEqual(getStatementSheetIdForYear(2023), getStatementSheetIdForYear(2025));
  assert.deepEqual(
    statements.map((s) => getStatementYearFromSheet(s)),
    [2015, 2016, 2017, 2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025, 2026],
  );

  const stmt2025 = statements.find((s) => getStatementYearFromSheet(s) === 2025)!;
  assert.equal(stmt2025.sheetId, SEED_STATEMENT_SHEET.sheetId);
  assert.equal(stmt2025.rows.length, 36);
  const totals = computeStatementTotals(stmt2025.rows);
  assert.equal(totals.totalSalary, 1285608);

  // Non-statement sheets are preserved untouched
  const nonStatements = ensured.filter((s) => s.sheetType !== 'statement');
  assert.equal(nonStatements.length, 5);
});

test('computeEmployeeYearEndBalances computes accurate year-end SL/VL balances across years', () => {
  const emp = makeTestEmployee({
    id: 'emp-bal',
    name: 'DELA CRUZ, JUAN A.',
    entranceToDuty: '2023-01-01',
    initialVlBalance: 10,
    initialSlBalance: 20,
    entries: [
      {
        id: 'e1',
        year: '2023',
        period: '01/1-31',
        particulars: '',
        vl: { earned: 1.25, deduction: 0 },
        sl: { earned: 1.25, deduction: 0 },
        createdAt: '2023-01-31T00:00:00.000Z',
      },
      {
        id: 'e2',
        year: '2024',
        period: '01/1-31',
        particulars: '',
        vl: { earned: 1.25, deduction: 0.5 },
        sl: { earned: 1.25, deduction: 0 },
        createdAt: '2024-01-31T00:00:00.000Z',
      },
    ],
  });

  const b2023 = computeEmployeeYearEndBalances(emp, 2023);
  assert.equal(b2023.vlCurrent, 11.25);
  assert.equal(b2023.slCurrent, 21.25);
  assert.equal(b2023.vlPrevious, null);
  assert.equal(b2023.slPrevious, null);

  const b2024 = computeEmployeeYearEndBalances(emp, 2024);
  assert.equal(b2024.vlCurrent, 12);
  assert.equal(b2024.slCurrent, 22.5);
  assert.equal(b2024.vlPrevious, 11.25);
  assert.equal(b2024.slPrevious, 21.25);
});

test('upsertEmployeeIntoStatementSheets auto-inserts new employee from entrance year through current year without overwriting existing salaries', () => {
  const baseSheets = ensureStatementSheetsForYears(createDefaultWorkbookSheets(), { currentYear: 2026 });
  const newEmp = makeTestEmployee({
    id: 'emp-new-2023',
    name: 'BAUTISTA, MARIA C.',
    entranceToDuty: 'March 10, 2023',
    initialVlBalance: 5,
    initialSlBalance: 7.5,
  });

  const result = upsertEmployeeIntoStatementSheets(baseSheets, newEmp, { currentYear: 2026 });
  assert.equal(result.startYear, 2023);
  assert.deepEqual(result.addedYears, [2023, 2024, 2025, 2026]);

  const stmt2022 = result.nextSheets.find((s) => s.sheetId === getStatementSheetIdForYear(2022)) as StatementSheet;
  const stmt2023 = result.nextSheets.find((s) => s.sheetId === getStatementSheetIdForYear(2023)) as StatementSheet;
  const stmt2025 = result.nextSheets.find((s) => s.sheetId === getStatementSheetIdForYear(2025)) as StatementSheet;
  const stmt2026 = result.nextSheets.find((s) => s.sheetId === getStatementSheetIdForYear(2026)) as StatementSheet;

  assert.equal(stmt2022.rows.some((r) => r.name === 'BAUTISTA, MARIA C.'), false);
  assert.equal(stmt2023.rows.some((r) => r.name === 'BAUTISTA, MARIA C.'), true);
  assert.equal(stmt2025.rows.some((r) => r.name === 'BAUTISTA, MARIA C.'), true);
  assert.equal(stmt2026.rows.some((r) => r.name === 'BAUTISTA, MARIA C.'), true);

  // Inserted in alphabetical surname order with renumbered empNo
  const idx2025 = stmt2025.rows.findIndex((r) => r.name === 'BAUTISTA, MARIA C.');
  assert.ok(idx2025 > 0);
  assert.equal(stmt2025.rows[idx2025].empNo, idx2025 + 1);
  assert.equal(stmt2025.rows[idx2025 - 1].name.startsWith('BARAN'), true);
  assert.equal(stmt2025.rows[idx2025 + 1].name.startsWith('CALIAO'), true);

  // Manually edited salary is preserved on repeat upsert
  const edited2025: StatementSheet = {
    ...stmt2025,
    rows: stmt2025.rows.map((r) =>
      r.name === 'BAUTISTA, MARIA C.' ? { ...r, basicSalary: 32500 } : r,
    ),
  };
  const withEdited = result.nextSheets.map((s) =>
    s.sheetId === edited2025.sheetId ? edited2025 : s,
  );
  const rerun = upsertEmployeeIntoStatementSheets(withEdited, newEmp, {
    currentYear: 2026,
    syncBalancesFromCard: true,
  });
  const check2025 = rerun.nextSheets.find((s) => s.sheetId === edited2025.sheetId) as StatementSheet;
  const mariaRow = check2025.rows.find((r) => r.name === 'BAUTISTA, MARIA C.')!;
  assert.equal(mariaRow.basicSalary, 32500);
});

test('syncAllEmployeesIntoStatementSheets adds missing employees across years without duplicating existing ones', () => {
  const baseSheets = ensureStatementSheetsForYears(createDefaultWorkbookSheets(), { currentYear: 2026 });
  const existingName = SEED_STATEMENT_SHEET.rows[0].name; // AMOYAN, Gladys O.
  const emps = [
    makeTestEmployee({ id: 'e-gladys', name: existingName, entranceToDuty: '2025-01-01' }),
    makeTestEmployee({ id: 'e-zulu', name: 'ZULUETA, PAOLO R.', entranceToDuty: '2024-06-01' }),
  ];

  const synced = syncAllEmployeesIntoStatementSheets(baseSheets, emps, { currentYear: 2026 });
  const stmt2025 = synced.nextSheets.find((s) => s.sheetId === getStatementSheetIdForYear(2025)) as StatementSheet;
  assert.equal(stmt2025.rows.filter((r) => r.name.toLowerCase().includes('amoyan, gladys')).length, 1);
  assert.equal(stmt2025.rows.filter((r) => r.name === 'ZULUETA, PAOLO R.').length, 1);
  assert.equal(synced.totalAddedRows, 4); // Gladys (2026) + Zulueta (2024, 2025, 2026)
});
