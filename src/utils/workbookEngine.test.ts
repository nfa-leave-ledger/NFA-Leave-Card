import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_WORKBOOK_SHEET_IDS,
  SEED_ANNUAL_BALANCES_2026_SHEET,
  SEED_ATTENDANCE_SHEET,
  SEED_BALANCES_SHEET,
  SEED_LEAVE_SCHEDULE_SHEET,
  SEED_PERFECT_ATTENDANCE_SHEET,
  SEED_STATEMENT_SHEET,
  createBlankAnnualBalancesSheet,
  createBlankWorkbookSheet,
  createDefaultWorkbookSheets,
  duplicateWorkbookSheet,
} from '../data/seedWorkbook';
import type { WorkbookSheetType } from '../types/workbook';
import { buildFlatExportForSheet } from './workbookExport';
import {
  applySheetFiltersAndSort,
  buildDateFilterTree,
  computeAbsenteeismRate,
  computeAnnualBalanceRow,
  computeAttendanceRow,
  computePerfectAttendanceRecap,
  computeSoloParentRow,
  computeStatementRow,
  computeStatementTotals,
  countPerfectMonths,
  formatFixed3,
  isAnnualBalancesSheet,
  parseSheetDate,
} from './workbookEngine';

test('Attendance sheet formulas match April 2026 screenshot values for all key employees', () => {
  assert.equal(SEED_ATTENDANCE_SHEET.rows.length, 31);

  const byNo = new Map(SEED_ATTENDANCE_SHEET.rows.map((r) => [r.empNo, r]));

  const r1 = computeAttendanceRow(byNo.get(1)!);
  assert.equal(formatFixed3(r1.utilVl), '10.000');
  assert.equal(formatFixed3(r1.endSl), '147.670');
  assert.equal(formatFixed3(r1.endVl), '84.246');
  assert.deepEqual(r1.remarksLines, ['Congrats']);

  const r3 = computeAttendanceRow(byNo.get(3)!);
  assert.equal(r3.totalMinutes, 137);
  assert.equal(formatFixed3(r3.utilVl), '0.285');
  assert.equal(formatFixed3(r3.endSl), '212.000');
  assert.equal(formatFixed3(r3.endVl), '117.790');
  assert.deepEqual(r3.remarksLines, ['8x Tardi']);

  // PO (Pass-Out) deducts minutes from VL but does NOT count as Tardi
  const r7 = computeAttendanceRow(byNo.get(7)!);
  assert.equal(formatFixed3(r7.utilVl), '0.065');
  assert.deepEqual(r7.remarksLines, ['Congrats']);

  // Mixed Tardi + UT
  const r20 = computeAttendanceRow(byNo.get(20)!);
  assert.equal(formatFixed3(r20.utilVl), '2.150');
  assert.equal(formatFixed3(r20.endVl), '6.171');
  assert.deepEqual(r20.remarksLines, ['2x Tardi', '1x UT']);

  // Mixed PO + Tardi
  const r27 = computeAttendanceRow(byNo.get(27)!);
  assert.equal(formatFixed3(r27.utilVl), '0.177');
  assert.deepEqual(r27.remarksLines, ['2x Tardi']);

  // 2 SL days + 880 tardy minutes
  const r30 = computeAttendanceRow(byNo.get(30)!);
  assert.equal(r30.totalMinutes, 880);
  assert.equal(formatFixed3(r30.utilSl), '2.000');
  assert.equal(formatFixed3(r30.utilVl), '1.833');
  assert.equal(formatFixed3(r30.endSl), '4.960');
  assert.equal(formatFixed3(r30.endVl), '2.724');
  assert.deepEqual(r30.remarksLines, ['6x Tardi']);

  const rate = computeAbsenteeismRate(2, 31, 18.5);
  assert.equal(rate.ratio, 0.003);

  const attExport = buildFlatExportForSheet(SEED_ATTENDANCE_SHEET);
  const totalRows = attExport.rows.filter((r) => r[7] === 'TOTAL');
  assert.equal(totalRows.length, 15);
  assert.equal(totalRows[0][8], '137');
  assert.equal(totalRows[0][9], '0.285 d');
  assert.equal(totalRows[totalRows.length - 1][8], '880');
  assert.equal(totalRows[totalRows.length - 1][9], '1.833 d');
});

test('Statement of Leave Credits totals match Excel screenshot checksum', () => {
  assert.equal(SEED_STATEMENT_SHEET.rows.length, 36);

  const r1 = computeStatementRow(SEED_STATEMENT_SHEET.rows[0]);
  assert.equal(r1.varianceSl, 15);
  assert.equal(r1.varianceVl, 2.9);
  assert.equal(r1.total, 17.9);
  assert.equal(r1.amount, 23291.53);

  const r30 = computeStatementRow(SEED_STATEMENT_SHEET.rows[29]);
  assert.equal(r30.total, 0);
  assert.equal(r30.amount, 0);

  const totals = computeStatementTotals(SEED_STATEMENT_SHEET.rows);
  assert.equal(totals.totalSalary, 1285608);
  assert.equal(Math.abs(totals.totalAmount - 1703444.75) < 0.05, true, `Got ${totals.totalAmount}`);
});

test('Leave balances and Perfect Attendance counts + recap match screenshots', () => {
  assert.equal(SEED_BALANCES_SHEET.rows.length, 12);
  assert.equal(SEED_PERFECT_ATTENDANCE_SHEET.rows.length, 35);

  const expectedCounts = [
    12, 11, 10, 9, 9, 9, 9, 8, 7, 6, 6, 6, 5, 5, 5, 4, 4, 4, 3, 3, 3, 3, 2, 2, 2, 2, 1, 1, 1, 0, 0,
    0, 0, 0, 0,
  ];
  assert.deepEqual(
    SEED_PERFECT_ATTENDANCE_SHEET.rows.map((r) => countPerfectMonths(r)),
    expectedCounts,
  );

  const recap = computePerfectAttendanceRecap(SEED_PERFECT_ATTENDANCE_SHEET.rows);
  // Ranks 1..5 include 4 tied at 9 -> 3 + 4 + 1 = 8 rows total in recap
  assert.equal(recap[0].rank, 1);
  assert.equal(recap[0].name, 'CARCOSIA, SENEN T.');
  assert.equal(recap.filter((r) => r.rank === 4).length, 4);
});

test('Tentative Leave Schedule FL #1 date tree matches screenshot month counts and filters/sorts cleanly', () => {
  assert.equal(SEED_LEAVE_SCHEDULE_SHEET.rows.length, 35);
  const tree = buildDateFilterTree(SEED_LEAVE_SCHEDULE_SHEET.rows.map((r) => r.fl1));
  assert.equal(tree.totalCount, 35);
  assert.equal(tree.unparsed.length, 0);
  assert.equal(tree.years.length, 1);
  assert.equal(tree.years[0].year, 2023);

  const monthCounts = Object.fromEntries(tree.years[0].months.map((m) => [m.label, m.count]));
  assert.deepEqual(monthCounts, {
    January: 8,
    February: 6,
    March: 4,
    April: 4,
    May: 1,
    June: 4,
    July: 1,
    August: 4,
    October: 1,
    November: 1,
    December: 1,
  });

  const marchOnly = applySheetFiltersAndSort({
    rows: SEED_LEAVE_SCHEDULE_SHEET.rows,
    filters: { fl1: { dateRule: { operator: 'in_month', value: '3' } } },
    sort: { columnKey: 'fl1', direction: 'asc' },
    getCellValue: (r, k) => (k === 'fl1' ? r.fl1 : r.name),
    getCellColor: (r) => r.color ?? '',
    getColumnKind: (k) => (k === 'fl1' ? 'date' : 'text'),
  });
  assert.equal(marchOnly.length, 4);
  assert.equal(marchOnly[0].fl1, '08/03/2023');
  assert.equal(marchOnly[3].fl1, '27/03/2023');

  const parsed = parseSheetDate('2023-03-08');
  assert.equal(parsed?.display, '08/03/2023');
});

test('createBlankWorkbookSheet and duplicateWorkbookSheet generate valid unique IDs, labels, and deep clones', () => {
  const existing = createDefaultWorkbookSheets();
  assert.equal(DEFAULT_WORKBOOK_SHEET_IDS.size, 6);
  const idPattern = /^[a-zA-Z0-9_-]{1,128}$/;

  const allTypes: WorkbookSheetType[] = [
    'custom',
    'attendance',
    'balances',
    'statement',
    'perfect_attendance',
    'leave_schedule',
  ];
  const createdIds = new Set(existing.map((s) => s.sheetId));
  for (const sheetType of allTypes) {
    const sheet = createBlankWorkbookSheet(sheetType, { existingSheets: existing });
    assert.equal(sheet.sheetType, sheetType);
    assert.match(sheet.sheetId, idPattern);
    assert.equal(createdIds.has(sheet.sheetId), false);
    assert.equal(sheet.updatedAt, undefined);
    createdIds.add(sheet.sheetId);
    if (sheet.sheetType === 'custom') {
      assert.equal(sheet.tabLabel, 'Sheet 7');
      assert.equal(sheet.meta.columns.length, 5);
      assert.equal(sheet.rows.length, 8);
    } else {
      assert.equal(sheet.rows.length, 1);
    }
  }

  // Blank annual balances sheet uses variant annual_2026
  const blankAnnual = createBlankAnnualBalancesSheet({ existingSheets: existing });
  assert.equal(isAnnualBalancesSheet(blankAnnual), true);
  assert.equal(createdIds.has(blankAnnual.sheetId), false);

  // Duplicate label deduplication + deep clone independence
  const source = existing[1];
  assert.equal(source.sheetType, 'attendance');
  const copy1 = duplicateWorkbookSheet(source, existing);
  assert.equal(copy1.sheetType, 'attendance');
  assert.equal(copy1.tabLabel, `${source.tabLabel} (Copy)`);
  assert.notEqual(copy1.sheetId, source.sheetId);
  assert.match(copy1.sheetId, idPattern);
  assert.notEqual(copy1.rows[0].id, source.rows[0].id);
  copy1.rows[0].name = 'MODIFIED';
  assert.notEqual(source.rows[0].name, 'MODIFIED');

  const copy2 = duplicateWorkbookSheet(source, [...existing, copy1]);
  assert.equal(copy2.tabLabel, `${source.tabLabel} (Copy) (2)`);

  // Custom sheet export flattens columns properly
  const custom = createBlankWorkbookSheet('custom', {
    tabLabel: 'Branch Notes',
    existingSheets: existing,
  });
  assert.equal(custom.sheetType, 'custom');
  custom.rows[0].cells.col_a = 'Memo 1';
  const flat = buildFlatExportForSheet(custom);
  assert.deepEqual(flat.headers, ['NO', 'Column A', 'Column B', 'Column C', 'Column D', 'Column E']);
  assert.equal(flat.rows[0][1], 'Memo 1');
});

test('LEAVE BALANCES 2026 seed sheet matches all 35 rows, yellow highlight, Solo Parent, and export', () => {
  assert.equal(isAnnualBalancesSheet(SEED_ANNUAL_BALANCES_2026_SHEET), true);
  assert.equal(SEED_ANNUAL_BALANCES_2026_SHEET.rows.length, 35);

  const byName = new Map(SEED_ANNUAL_BALANCES_2026_SHEET.rows.map((r) => [r.name, r]));

  // Yellow highlight on DAWAL, CYNTHIA M. -> DEC WL
  const dawal = byName.get('DAWAL, CYNTHIA M.');
  assert.ok(dawal);
  assert.equal(dawal.decWl, '2');
  assert.equal(dawal.cellColors?.decWl, 'yellow');

  // Verify all 7 employees with remaining leave balances > 0
  const expectedNonZero: Record<string, number> = {
    'DARAY, RENIL G.': 3,
    'FUENTES, RAMONITO S.': 1,
    'GUMAPAC, CRISTOPHER R.': 1,
    'SANTOS, MICHELLE T.': 1,
    'SILAGAN, ROY A.': 1,
    'SUMALPONG, ANDRE BONN M.': 3,
    'TICON, JOMAR S.': 2,
  };
  for (const [name, total] of Object.entries(expectedNonZero)) {
    const row = byName.get(name);
    assert.ok(row, `Missing ${name}`);
    assert.equal(
      computeAnnualBalanceRow(row, SEED_ANNUAL_BALANCES_2026_SHEET.meta).totalRemaining,
      total,
      `Mismatch for ${name}`,
    );
  }

  // Everyone else has 0 remaining
  const actualNonZeroCount = SEED_ANNUAL_BALANCES_2026_SHEET.rows.filter(
    (r) => computeAnnualBalanceRow(r, SEED_ANNUAL_BALANCES_2026_SHEET.meta).totalRemaining !== 0,
  ).length;
  assert.equal(actualNonZeroCount, 7);

  // Solo parent sub-table
  const spRows = SEED_ANNUAL_BALANCES_2026_SHEET.meta.soloParentRows ?? [];
  assert.equal(spRows.length, 2);
  assert.equal(computeSoloParentRow(spRows[0], 7).remaining, 0);
  assert.equal(computeSoloParentRow(spRows[1], 7).remaining, 2);

  // Export includes all 35 rows + Solo Parent rows
  const flat = buildFlatExportForSheet(SEED_ANNUAL_BALANCES_2026_SHEET);
  assert.equal(flat.headers.length, 15);
  assert.ok(flat.rows.length >= 37);
});
