import assert from 'node:assert/strict';
import test from 'node:test';
import {
  SEED_STATEMENT_SHEET,
  WORKBOOK_SHEET_IDS,
  createDefaultWorkbookSheets,
} from '../data/seedWorkbook';
import type { Employee } from '../types/leave';
import type { BalanceSheet, StatementRow, StatementSheet } from '../types/workbook';
import { computeStatementTotals } from './workbookEngine';
import {
  applySheetUpdateForYear,
  getActiveSheetViewForYear,
  getSheetSeedYear,
  getWorkbookYears,
  getYearRowCount,
  mergeLegacyStatementYearDocs,
  syncAllEmployeesIntoAllWorkbookSheets,
  upsertEmployeeIntoWorkbookSheetAllYears,
} from './workbookYears';

function makeEmployee(overrides: Partial<Employee> = {}): Employee {
  return {
    id: 'emp-test-new',
    cardNumber: 'A-40',
    name: 'ZAPANTA, CARLOS M.',
    employeeEmail: '',
    position: 'ACCOUNTANT I',
    employmentStatus: 'Permanent',
    civilStatus: 'Single',
    entranceToDuty: 'March 10, 2023',
    directorateOffice: 'DDN',
    section: 'FIN',
    initialVlBalance: 5,
    initialSlBalance: 6,
    createdAt: '2023-03-10T00:00:00.000Z',
    entries: [
      {
        id: 'e1',
        year: '2023',
        period: 'Dec 2023',
        particulars: '',
        vl: { earned: 1.25, deduction: 0 },
        sl: { earned: 1.25, deduction: 0 },
        createdAt: '2023-12-31T00:00:00.000Z',
      },
      {
        id: 'e2',
        year: '2025',
        period: 'Dec 2025',
        particulars: '',
        vl: { earned: 1.25, deduction: 0.25 },
        sl: { earned: 1.25, deduction: 0 },
        createdAt: '2025-12-31T00:00:00.000Z',
      },
    ],
    ...overrides,
  };
}

test('getWorkbookYears returns ordered years from 2015 through currentYear', () => {
  const years = getWorkbookYears(2026);
  assert.equal(years[0], 2015);
  assert.equal(years[years.length - 1], 2026);
  assert.equal(years.length, 12);
});

test('all 6 default sheets stay intact and resolve their expected seed years', () => {
  const defaults = createDefaultWorkbookSheets();
  assert.equal(defaults.length, 6);

  const byId = new Map(defaults.map((s) => [s.sheetId, s]));
  assert.equal(getSheetSeedYear(byId.get(WORKBOOK_SHEET_IDS.attendance)!), 2026);
  assert.equal(getSheetSeedYear(byId.get(WORKBOOK_SHEET_IDS.annualBalances2026)!), 2026);
  assert.equal(getSheetSeedYear(byId.get(WORKBOOK_SHEET_IDS.balances)!), 2025);
  assert.equal(getSheetSeedYear(byId.get(WORKBOOK_SHEET_IDS.statement)!), 2025);
  assert.equal(getSheetSeedYear(byId.get(WORKBOOK_SHEET_IDS.perfectAttendance)!), 2025);
  assert.equal(getSheetSeedYear(byId.get(WORKBOOK_SHEET_IDS.leaveSchedule)!), 2023);

  // Verify Statement 2025 seed preserves exact totals and normalizes subtitle
  const stmtView = getActiveSheetViewForYear(byId.get(WORKBOOK_SHEET_IDS.statement)!, 2025) as StatementSheet;
  assert.equal(stmtView.tabLabel, 'Statement of Credits');
  assert.equal(stmtView.subtitle, 'For the Year 2025');
  const totals = computeStatementTotals(stmtView.rows);
  assert.equal(totals.totalSalary, 1285608);
  assert.equal(totals.totalAmount, 1703444.75);
});

test('applySheetUpdateForYear stores non-seed years inside meta.yearlySnapshots without nesting', () => {
  const stmt = structuredClone(SEED_STATEMENT_SHEET);
  const view2018 = getActiveSheetViewForYear(stmt, 2018) as StatementSheet;
  assert.equal(view2018.subtitle, 'For the Year 2018');
  assert.equal(view2018.meta.currentBalanceAsOf, '12/31/2018');
  assert.equal(view2018.meta.previousBalanceAsOf, '12/31/2017');
  assert.equal(view2018.rows.length, 0);

  const row: StatementRow = {
    id: 'r-2018-1',
    empNo: 1,
    name: 'DELA CRUZ, Juan A.',
    basicSalary: 25000,
    slCurrent: 12,
    vlCurrent: 10,
    slPrevious: 6,
    vlPrevious: 4,
    constantFactor: 0.0481927,
  };
  const updated = applySheetUpdateForYear(stmt, 2018, {
    ...view2018,
    rows: [row],
  }) as StatementSheet;

  assert.equal(getYearRowCount(updated, 2018), 1);
  assert.equal(getYearRowCount(updated, 2025), SEED_STATEMENT_SHEET.rows.length);
  const storedSnap = updated.meta.yearlySnapshots?.['2018'];
  assert.ok(storedSnap);
  assert.equal((storedSnap.metaOverrides as Record<string, unknown>)?.yearlySnapshots, undefined);

  // Updating seed year 2025 preserves 2018 snapshot
  const view2025 = getActiveSheetViewForYear(updated, 2025) as StatementSheet;
  const updated2 = applySheetUpdateForYear(updated, 2025, {
    ...view2025,
    subtitle: 'For the Year 2025 Updated',
  }) as StatementSheet;
  assert.equal(getYearRowCount(updated2, 2018), 1);
  assert.equal(updated2.subtitle, 'For the Year 2025 Updated');
});

test('upsertEmployeeIntoWorkbookSheetAllYears inserts employee from entrance year across ALL 6 sheet types', () => {
  const defaults = createDefaultWorkbookSheets();
  const emp = makeEmployee();

  const res = syncAllEmployeesIntoAllWorkbookSheets(defaults, [emp], {
    currentYear: 2026,
    syncBalancesFromCard: true,
  });

  assert.equal(res.modifiedSheetIds.length, 6);
  // 6 sheets * 4 years (2023, 2024, 2025, 2026) = 24 new rows
  assert.equal(res.totalAddedRows, 24);

  for (const sheet of res.nextSheets) {
    // Should NOT be in 2022
    const view2022 = getActiveSheetViewForYear(sheet, 2022);
    assert.equal(
      (view2022.rows as Array<{ name: string }>).some((r) => r.name === emp.name),
      false,
      `${sheet.sheetId} should not contain ${emp.name} in 2022`,
    );

    // Must be in 2023..2026
    for (const yr of [2023, 2024, 2025, 2026]) {
      const view = getActiveSheetViewForYear(sheet, yr);
      const found = (view.rows as Array<{ name: string }>).find((r) => r.name === emp.name);
      assert.ok(found, `${sheet.sheetId} missing ${emp.name} in ${yr}`);
    }
  }

  // Verify Statement 2025 computed balances without touching manual basicSalary of existing rows
  const stmt = res.nextSheets.find((s) => s.sheetId === WORKBOOK_SHEET_IDS.statement) as StatementSheet;
  const stmt2025 = getActiveSheetViewForYear(stmt, 2025) as StatementSheet;
  const inserted = stmt2025.rows.find((r) => r.name === emp.name)!;
  assert.equal(inserted.slCurrent, 8.5);
  assert.equal(inserted.vlCurrent, 7.25);
  assert.equal(inserted.slPrevious, 7.25);
  assert.equal(inserted.vlPrevious, 6.25);

  // Verify Balance standard sheet row inserted cleanly with manual remarks untouched
  const bal = res.nextSheets.find((s) => s.sheetId === WORKBOOK_SHEET_IDS.balances) as BalanceSheet;
  const bal2025 = getActiveSheetViewForYear(bal, 2025) as BalanceSheet;
  const balRow = bal2025.rows.find((r) => r.name === emp.name)!;
  assert.equal(balRow.sl, 8.5);
  assert.equal(balRow.vl, 7.25);
});

test('upsertEmployeeIntoWorkbookSheetAllYears never overwrites manual salary on re-sync', () => {
  const emp = makeEmployee();
  const stmt = structuredClone(SEED_STATEMENT_SHEET);
  const first = upsertEmployeeIntoWorkbookSheetAllYears(stmt, emp, {
    currentYear: 2026,
    syncBalancesFromCard: true,
  });
  const view2025 = getActiveSheetViewForYear(first.sheet, 2025) as StatementSheet;
  const editedRows = view2025.rows.map((r) =>
    r.name === emp.name ? { ...r, basicSalary: 42000 } : r,
  );
  const withSalary = applySheetUpdateForYear(first.sheet, 2025, {
    ...view2025,
    rows: editedRows,
  });

  const updatedEmp = makeEmployee({
    entries: [
      ...emp.entries,
      {
        id: 'e3',
        year: '2025',
        period: 'Dec 31 2025',
        particulars: '',
        vl: { earned: 1, deduction: 0 },
        sl: { earned: 2, deduction: 0 },
        createdAt: '2025-12-31T01:00:00.000Z',
      },
    ],
  });

  const second = upsertEmployeeIntoWorkbookSheetAllYears(withSalary, updatedEmp, {
    currentYear: 2026,
    syncBalancesFromCard: true,
  });
  const final2025 = getActiveSheetViewForYear(second.sheet, 2025) as StatementSheet;
  const row = final2025.rows.find((r) => r.name === emp.name)!;
  assert.equal(row.basicSalary, 42000);
  assert.equal(row.slCurrent, 10.5);
  assert.equal(row.vlCurrent, 8.25);
});

test('mergeLegacyStatementYearDocs folds old separate year docs into the canonical Statement sheet', () => {
  const defaults = createDefaultWorkbookSheets();
  const legacy2022: StatementSheet = {
    ...structuredClone(SEED_STATEMENT_SHEET),
    sheetId: 'statement-leave-credits-2022',
    tabLabel: '2022',
    subtitle: 'For the Year 2022',
    meta: { ...SEED_STATEMENT_SHEET.meta, statementYear: 2022 },
    rows: [
      {
        id: 'old-2022-1',
        empNo: 1,
        name: 'LEGACY, TEST A.',
        basicSalary: 30000,
        slCurrent: 10,
        vlCurrent: 12,
        slPrevious: 8,
        vlPrevious: 9,
        constantFactor: 0.0481927,
      },
    ],
  };

  const merged = mergeLegacyStatementYearDocs([...defaults, legacy2022]);
  assert.equal(merged.length, 6);
  const stmt = merged.find((s) => s.sheetId === WORKBOOK_SHEET_IDS.statement) as StatementSheet;
  assert.ok(stmt);
  const view2022 = getActiveSheetViewForYear(stmt, 2022) as StatementSheet;
  assert.equal(view2022.rows.length, 1);
  assert.equal(view2022.rows[0].name, 'LEGACY, TEST A.');
});
