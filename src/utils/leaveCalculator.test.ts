import test from 'node:test';
import assert from 'node:assert/strict';
import {
  STANDARD_DAILY_CREDIT,
  computeLeaveLedger,
  formatLeaveBalance,
  formatLeaveDelta,
  getLeaveRowDisplayValues,
  parseSignedLeaveBalance,
  previewNextBalance,
  sortEmployeesAlphabetically,
  summarizeLeaveBalances,
  summarizeLeaveCardTotals,
  validateEmployeeForm,
  validateEntryForm,
} from './leaveCalculator';
import type { Employee, LeaveEntry } from '../types/leave';

function makeEntry(
  id: string,
  period: string,
  vlEarned: number,
  vlDeduction: number,
  slEarned: number,
  slDeduction: number,
  year = '2015',
  particulars = 'LC/Tardi',
): LeaveEntry {
  return {
    id,
    year,
    period,
    particulars,
    vl: { earned: vlEarned, deduction: vlDeduction },
    sl: { earned: slEarned, deduction: slDeduction },
    createdAt: '2026-01-01T00:00:00.000Z',
  };
}

test('standard daily credit constant is 1.25', () => {
  assert.equal(STANDARD_DAILY_CREDIT, 1.25);
});

test('previewNextBalance automatically adds earned and subtracts deduction', () => {
  assert.equal(previewNextBalance(0, 1.25, 0), 1.25);
  assert.equal(previewNextBalance(1.667, 1.25, 0.25), 2.667);
  assert.equal(previewNextBalance(5.16, 1.25, 0.01), 6.4);
  assert.equal(previewNextBalance(0.1, 0.2, 0), 0.3);
});

test('computeLeaveLedger computes running balances across multiple rows without float drift', () => {
  const entries: LeaveEntry[] = [
    makeEntry('1', '07/30', 0.417, 0, 0.417, 0, '2015', 'Initial Prorated Credit'),
    makeEntry('2', '08/31', 1.25, 0, 1.25, 0, '2015', 'LC/Tardi'),
    makeEntry('3', '09/30', 1.25, 0.25, 1.25, 0, '2015', 'LC/Tardi'),
    makeEntry('4', '10/31', 1.25, 0, 1.25, 0, '2015', 'LC/Tardi'),
    makeEntry('5', '11/30', 1.25, 0.01, 1.25, 0, '2015', 'LC/Tardi'),
  ];

  const computed = computeLeaveLedger(0, 0, entries);

  assert.equal(computed[0].vlBalance, 0.417);
  assert.equal(computed[0].slBalance, 0.417);

  assert.equal(computed[1].vlBalance, 1.667);
  assert.equal(computed[1].slBalance, 1.667);

  assert.equal(computed[2].vlBalance, 2.667);
  assert.equal(computed[2].slBalance, 2.917);

  assert.equal(computed[3].vlBalance, 3.917);
  assert.equal(computed[3].slBalance, 4.167);

  assert.equal(computed[4].vlBalance, 5.157);
  assert.equal(computed[4].slBalance, 5.417);
});

test('computeLeaveLedger cascades updates when an earlier row changes', () => {
  const initialEntries: LeaveEntry[] = [
    makeEntry('1', '01/31', 1.25, 0, 1.25, 0, '2026'),
    makeEntry('2', '02/28', 1.25, 0.5, 1.25, 1, '2026'),
    makeEntry('3', '03/31', 1.25, 0, 1.25, 0, '2026'),
  ];

  const updatedEntries = initialEntries.map((row, idx) =>
    idx === 0 ? { ...row, vl: { earned: 1.25, deduction: 0.25 } } : row,
  );

  const computed = computeLeaveLedger(2.0, 1.0, updatedEntries);
  assert.equal(computed[0].vlBalance, 3.0);
  assert.equal(computed[1].vlBalance, 3.75);
  assert.equal(computed[2].vlBalance, 5.0);
  assert.equal(computed[2].slBalance, 3.75);
});

test('summarizeLeaveBalances returns final balances and totals', () => {
  const entries: LeaveEntry[] = [
    makeEntry('1', '01/31', 1.25, 0.25, 1.25, 0, '2026'),
    makeEntry('2', '02/28', 1.25, 0, 1.25, 1, '2026'),
  ];

  const summary = summarizeLeaveBalances(1.5, 2.0, entries);
  assert.equal(summary.vlBalance, 3.75);
  assert.equal(summary.slBalance, 3.5);
  assert.equal(summary.totalVlEarned, 2.5);
  assert.equal(summary.totalVlDeduction, 0.25);
  assert.equal(summary.totalSlEarned, 2.5);
  assert.equal(summary.totalSlDeduction, 1);
});

test('formatLeaveBalance and formatLeaveDelta format ledger numbers accurately', () => {
  assert.equal(formatLeaveBalance(0), '0.00');
  assert.equal(formatLeaveBalance(1.25), '1.25');
  assert.equal(formatLeaveBalance(19.1), '19.10');
  assert.equal(formatLeaveBalance(0.417), '0.417');
  assert.equal(formatLeaveBalance(1.667), '1.667');

  assert.equal(formatLeaveDelta(0), '');
  assert.equal(formatLeaveDelta(1.25), '1.25');
  assert.equal(formatLeaveDelta(0.25), '0.25');
  assert.equal(formatLeaveDelta(1), '1');
});

test('validation rejects empty required fields and negative numbers', () => {
  const empErrors = validateEmployeeForm({
    cardNumber: '',
    name: '   ',
    position: '',
    employmentStatus: '',
    civilStatus: '',
    entranceToDuty: '',
    directorateOffice: '',
    initialVlBalance: '-1',
    initialSlBalance: '0',
  });
  assert.ok(empErrors.name);
  assert.ok(empErrors.position);
  assert.ok(empErrors.employmentStatus);
  assert.ok(empErrors.initialVlBalance);
  assert.equal(empErrors.initialSlBalance, undefined);

  const entryErrors = validateEntryForm({
    year: '',
    period: '',
    particulars: '',
    vlEarned: '-0.5',
    vlDeduction: '0.25',
    slEarned: '1.25',
    slDeduction: '-2',
  });
  assert.ok(entryErrors.year);
  assert.ok(entryErrors.period);
  assert.ok(entryErrors.vlEarned);
  assert.ok(entryErrors.slDeduction);
  assert.equal(entryErrors.vlDeduction, undefined);
});

test('sortEmployeesAlphabetically sorts employees by name A-Z case-insensitively without mutating input', () => {
  const makeEmp = (id: string, name: string, cardNumber: string): Employee => ({
    id,
    cardNumber,
    name,
    position: 'CLERK III',
    employmentStatus: 'Permanent',
    civilStatus: 'Single',
    entranceToDuty: '2020-01-01',
    directorateOffice: 'DDN',
    initialVlBalance: 0,
    initialSlBalance: 0,
    entries: [],
    createdAt: '2026-01-01T00:00:00.000Z',
  });

  const input = [
    makeEmp('emp-1', 'SANTOS, ELENA R.', '2'),
    makeEmp('emp-2', 'corpuz, orly b. jr.', '5'),
    makeEmp('emp-3', 'AMOYAN, MARK RAY E.', '1'),
  ];

  const sorted = sortEmployeesAlphabetically(input);

  assert.deepEqual(
    sorted.map((e) => e.name),
    ['AMOYAN, MARK RAY E.', 'corpuz, orly b. jr.', 'SANTOS, ELENA R.'],
  );
  // Original array remains untouched
  assert.equal(input[0].name, 'SANTOS, ELENA R.');
});

test('parseSignedLeaveBalance parses zero markers, negatives, parentheses, commas, and blanks', () => {
  assert.equal(parseSignedLeaveBalance('- 0 -'), 0);
  assert.equal(parseSignedLeaveBalance('—'), 0);
  assert.equal(parseSignedLeaveBalance('(1.5)'), -1.5);
  assert.equal(parseSignedLeaveBalance('-2.5'), -2.5);
  assert.equal(parseSignedLeaveBalance('.75'), 0.75);
  assert.equal(parseSignedLeaveBalance('1,250.5'), 1250.5);
  assert.equal(parseSignedLeaveBalance(''), null);
  assert.equal(parseSignedLeaveBalance(undefined), null);
});

test('computeLeaveLedger anchors scanned literal and brought_forward rows and skips subtotal/note in totals', () => {
  const entries: LeaveEntry[] = [
    {
      ...makeEntry('1', '01/31', 1.25, 0, 1.25, 0, '2020', 'LC/Tardi'),
      isScannedLiteral: true,
      vlEarnedText: '1.25',
      vlBalanceText: '20.432',
      slEarnedText: '1.25',
      slBalanceText: '77.75',
    },
    {
      ...makeEntry('2', '', 0, 0, 0, 0, '2020', 'BAL. BROUGHT FORWARD:'),
      rowKind: 'brought_forward',
      isScannedLiteral: true,
      vlBalanceText: '12.014',
      slBalanceText: '63.375',
    },
    {
      ...makeEntry('3', '', 15, 2, 15, 1, '2020', 'Pencil subtotal'),
      rowKind: 'subtotal',
      isScannedLiteral: true,
      vlEarnedText: '15',
      vlBalanceText: '99.99',
    },
    {
      ...makeEntry('4', '', 0, 0, 0, 0, '', 'Clerk note'),
      rowKind: 'note',
      isScannedLiteral: true,
      vlRemarks: 'Verified',
    },
    {
      ...makeEntry('5', '02/10', 0, 0, 0, 0, '2020', 'SPCL'),
      isScannedLiteral: true,
      vlDeductionText: '(1)',
      vlWopay: '',
    },
    // Subsequent manual entry continues cleanly from anchored literal balance
    makeEntry('6', '02/28', 1.25, 0.25, 1.25, 0, '2020', 'Manual entry'),
  ];

  const computed = computeLeaveLedger(0, 0, entries);
  assert.equal(computed[0].vlBalance, 20.432);
  assert.equal(computed[1].vlBalance, 12.014);
  assert.equal(computed[1].slBalance, 63.375);
  assert.equal(computed[2].vlBalance, 12.014); // subtotal does not alter running balance
  assert.equal(computed[3].vlBalance, 12.014); // note does not alter running balance
  assert.equal(computed[4].vlBalance, 12.014); // SPCL blank balance preserves running balance
  assert.equal(computed[5].vlBalance, 13.014); // manual entry continues from 12.014
  assert.equal(computed[5].slBalance, 64.625);

  const summary = summarizeLeaveBalances(0, 0, entries);
  assert.equal(summary.vlBalance, 13.014);
  assert.equal(summary.slBalance, 64.625);
  assert.equal(summary.totalVlEarned, 2.5); // excludes subtotal's 15
  assert.equal(summary.totalVlDeduction, 0.25);

  const spclDisplay = getLeaveRowDisplayValues(computed[4]);
  assert.equal(spclDisplay.vlDeduction, '(1)');
  assert.equal(spclDisplay.vlBalance, ''); // literal blank balance stays blank

  const manualDisplay = getLeaveRowDisplayValues(computed[5]);
  assert.equal(manualDisplay.vlEarned, '1.25');
  assert.equal(manualDisplay.vlBalance, '13.014');
});

test('summarizeLeaveCardTotals sums numeric entry columns including w/o pay and skips non-entry rows', () => {
  const entries: LeaveEntry[] = [
    {
      ...makeEntry('bf', '', 0, 0, 0, 0, '2026', 'BAL. BROUGHT FORWARD:'),
      rowKind: 'brought_forward',
      isScannedLiteral: true,
      vlBalanceText: '2.0',
      slBalanceText: '5.0',
    },
    {
      ...makeEntry('e1', '01/31', 1.25, 0.352, 1.25, 0, '2026', 'LC/Tardi 0-0-169'),
      vlWopay: '0.5',
      slWopay: '1.25',
    },
    {
      ...makeEntry('sub', '', 15, 3, 15, 2, '2026', 'Subtotal'),
      rowKind: 'subtotal',
    },
    {
      ...makeEntry('note', '', 0, 0, 0, 0, '', 'Clerk note'),
      rowKind: 'note',
    },
    {
      ...makeEntry('e2', '02/28', 1.25, 0.736, 1.25, 0.5, '2026', 'LC/Tardi 0-0-353'),
      vlWopay: 'note',
      slWopay: '0.25',
    },
  ];

  const computed = computeLeaveLedger(0, 0, entries);
  const totals = summarizeLeaveCardTotals(0, 0, computed);

  assert.equal(totals.totalVlEarned, 2.5);
  assert.equal(totals.totalVlDeduction, 1.088);
  assert.equal(totals.totalVlWopay, 0.5);
  assert.equal(totals.endingVlBalance, 3.412);
  assert.equal(totals.totalSlEarned, 2.5);
  assert.equal(totals.totalSlDeduction, 0.5);
  assert.equal(totals.totalSlWopay, 1.5);
  assert.equal(totals.endingSlBalance, 7);

  const emptyTotals = summarizeLeaveCardTotals(1.5, 2.25, []);
  assert.equal(emptyTotals.totalVlEarned, 0);
  assert.equal(emptyTotals.totalVlDeduction, 0);
  assert.equal(emptyTotals.totalVlWopay, 0);
  assert.equal(emptyTotals.endingVlBalance, 1.5);
  assert.equal(emptyTotals.endingSlBalance, 2.25);
});
