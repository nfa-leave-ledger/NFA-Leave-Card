import assert from 'node:assert/strict';
import test from 'node:test';
import type { ComputedLeaveRow, Employee } from '../types/leave';
import { buildLeaveCardHtml } from './exportLeaveCard';
import { parseEffectiveYearMonth, splitIntoLeaveCardSheets } from './leaveCardSheets';

const makeRow = (overrides: Partial<ComputedLeaveRow> & { id: string }): ComputedLeaveRow => ({
  year: '2021',
  period: '01/31',
  particulars: 'LC/Tardi 0-0-0',
  vl: { earned: 1.25, deduction: 0 },
  sl: { earned: 1.25, deduction: 0 },
  vlPreviousBalance: 0,
  vlBalance: 1.25,
  slPreviousBalance: 0,
  slBalance: 1.25,
  createdAt: '2021-01-31T00:00:00Z',
  ...overrides,
});

const amoyanBase: Pick<
  Employee,
  | 'cardNumber'
  | 'name'
  | 'position'
  | 'positionHistory'
  | 'civilStatus'
  | 'civilStatusHistory'
  | 'initialVlBalance'
  | 'initialSlBalance'
> = {
  cardNumber: '2',
  name: 'AMOYAN, MARK RAY E.',
  position: 'ENGINEER II',
  positionHistory: [
    { position: 'CLERK III', effectiveDate: '2015', cardNumber: '1' },
    { position: 'ENGINEER II', effectiveDate: 'November 2022', cardNumber: '2' },
  ],
  civilStatus: 'Married',
  civilStatusHistory: [
    { civilStatus: 'Single', effectiveDate: '2015', cardNumber: '1' },
    { civilStatus: 'Married', effectiveDate: 'November 2022', cardNumber: '2' },
  ],
  initialVlBalance: 0.417,
  initialSlBalance: 0,
};

test('parseEffectiveYearMonth extracts year and optional month from free-text dates', () => {
  assert.deepEqual(parseEffectiveYearMonth('November 2022'), { year: 2022, month: 11 });
  assert.deepEqual(parseEffectiveYearMonth('Nov 2021'), { year: 2021, month: 11 });
  assert.deepEqual(parseEffectiveYearMonth('11/2022'), { year: 2022, month: 11 });
  assert.deepEqual(parseEffectiveYearMonth('2022'), { year: 2022, month: null });
  assert.equal(parseEffectiveYearMonth('unknown'), null);
});

test('splitIntoLeaveCardSheets splits AMOYAN card at mid-ledger BAL. BROUGHT FORWARD row with separate headers', () => {
  const rows: ComputedLeaveRow[] = [
    makeRow({ id: 'r1', year: '2015', period: '08/31', vlBalance: 1.667, slBalance: 1.25 }),
    makeRow({ id: 'r2', year: '2021', period: '10/1-31', vlBalance: 32.16, slBalance: 85.17 }),
    makeRow({
      id: 'bf',
      year: '',
      period: '',
      particulars: 'BAL. BROUGHT FORWARD:',
      rowKind: 'brought_forward',
      vl: { earned: 0, deduction: 0 },
      sl: { earned: 0, deduction: 0 },
      vlBalance: 32.16,
      slBalance: 85.17,
      vlBalanceText: '32.160',
      slBalanceText: '85.170',
      isScannedLiteral: true,
    }),
    makeRow({
      id: 'r3',
      year: '2021',
      period: '11/12',
      particulars: 'FLVL 1-0-0 #4',
      vl: { earned: 0, deduction: 1 },
      sl: { earned: 0, deduction: 0 },
      vlBalance: 31.16,
      slBalance: 85.17,
    }),
    makeRow({
      id: 'r4',
      year: '2022',
      period: '01/1-31',
      vlBalance: 23.41,
      slBalance: 88.92,
    }),
  ];

  const sheets = splitIntoLeaveCardSheets(amoyanBase, rows);
  assert.equal(sheets.length, 2);

  // Sheet 1: Card 1 (CLERK III / Single)
  assert.equal(sheets[0].cardNumber, '1');
  assert.equal(sheets[0].position, 'CLERK III');
  assert.equal(sheets[0].civilStatus, 'Single');
  assert.equal(sheets[0].initialVlBalance, 0.417);
  assert.equal(sheets[0].openingYear, '2015');
  assert.equal(sheets[0].rows.length, 2);
  assert.equal(sheets[0].previousPositions, '');
  assert.equal(sheets[0].previousCivilStatuses, '');

  // Sheet 2: Card 2 (ENGINEER II / Married) carrying forward 32.160 / 85.170
  assert.equal(sheets[1].cardNumber, '2');
  assert.equal(sheets[1].position, 'ENGINEER II');
  assert.equal(sheets[1].civilStatus, 'Married');
  assert.equal(sheets[1].initialVlBalance, 32.16);
  assert.equal(sheets[1].initialSlBalance, 85.17);
  assert.equal(sheets[1].openingVlBalanceText, '32.160');
  assert.equal(sheets[1].openingSlBalanceText, '85.170');
  assert.equal(sheets[1].openingYear, '2021');
  assert.equal(sheets[1].rows.length, 2);
  assert.equal(sheets[1].rows[0].period, '11/12');
  assert.equal(sheets[1].previousPositions, 'CLERK III (2015)');
  assert.equal(sheets[1].previousCivilStatuses, 'Single (2015)');
});

test('splitIntoLeaveCardSheets splits on dated position/civil status change when no brought-forward row exists', () => {
  const rows: ComputedLeaveRow[] = [
    makeRow({ id: 'r1', year: '2021', period: '10/31', vlBalance: 32.16, slBalance: 85.17 }),
    makeRow({ id: 'r2', year: '2022', period: '10/31', vlBalance: 35.0, slBalance: 90.0 }),
    makeRow({ id: 'r3', year: '2022', period: '11/12', vlBalance: 34.0, slBalance: 90.0 }),
  ];

  const sheets = splitIntoLeaveCardSheets(amoyanBase, rows);
  assert.equal(sheets.length, 2);
  assert.equal(sheets[0].position, 'CLERK III');
  assert.equal(sheets[0].civilStatus, 'Single');
  assert.equal(sheets[0].rows.length, 2);

  assert.equal(sheets[1].position, 'ENGINEER II');
  assert.equal(sheets[1].civilStatus, 'Married');
  assert.equal(sheets[1].initialVlBalance, 35.0);
  assert.equal(sheets[1].initialSlBalance, 90.0);
  assert.equal(sheets[1].rows.length, 1);
  assert.equal(sheets[1].rows[0].period, '11/12');
});

test('splitIntoLeaveCardSheets keeps single-card employee on one sheet', () => {
  const singleEmployee = {
    cardNumber: '1',
    name: 'DELA CRUZ, JUAN',
    position: 'CLERK III',
    civilStatus: 'Single',
    initialVlBalance: 0,
    initialSlBalance: 0,
  };
  const rows = [makeRow({ id: 'r1', year: '2020', period: '01/31' })];
  const sheets = splitIntoLeaveCardSheets(singleEmployee, rows);
  assert.equal(sheets.length, 1);
  assert.equal(sheets[0].position, 'CLERK III');
  assert.equal(sheets[0].civilStatus, 'Single');
});

test('buildLeaveCardHtml emits separate leave card sheets with page break when status changes', () => {
  const emp: Employee = {
    id: 'emp-amoyan',
    employmentStatus: 'Permanent',
    entranceToDuty: '07/30/2015',
    directorateOffice: 'DDN',
    entries: [],
    createdAt: '2026-01-01T00:00:00Z',
    ...amoyanBase,
  };
  const rows: ComputedLeaveRow[] = [
    makeRow({ id: 'r1', year: '2015', period: '08/31', vlBalance: 1.667, slBalance: 1.25 }),
    makeRow({
      id: 'bf',
      year: '',
      period: '',
      particulars: 'BAL. BROUGHT FORWARD:',
      rowKind: 'brought_forward',
      vlBalance: 32.16,
      slBalance: 85.17,
      vlBalanceText: '32.160',
      slBalanceText: '85.170',
      isScannedLiteral: true,
    }),
    makeRow({ id: 'r2', year: '2021', period: '11/12', vlBalance: 31.16, slBalance: 85.17 }),
  ];

  const html = buildLeaveCardHtml(emp, rows);
  assert.match(html, /sheet-break/);
  assert.match(html, /CLERK III/);
  assert.match(html, /Single/);
  assert.match(html, /ENGINEER II/);
  assert.match(html, /Married/);
  assert.match(html, /32\.160/);
  assert.match(html, /85\.170/);
  assert.match(html, /@bottom-left \{ content: none; \}/);
});

test('splitIntoLeaveCardSheets keeps Single on all pre-transition CLERK III sheets across 5 cards', () => {
  const emp = {
    cardNumber: '5',
    name: 'AMOYAN, MARK RAY E.',
    position: 'ENGINEER II',
    positionHistory: [
      { position: 'CLERK III', effectiveDate: '2015', cardNumber: '1' },
      { position: 'ENGINEER II', effectiveDate: 'November 2022', cardNumber: '5' },
    ],
    civilStatus: 'Married',
    civilStatusHistory: [
      // Undated initial Single entry + future dated Married entry
      { civilStatus: 'Single', effectiveDate: '', cardNumber: '1' },
      { civilStatus: 'Married', effectiveDate: 'November 2022', cardNumber: '5' },
    ],
    initialVlBalance: 0.417,
    initialSlBalance: 0,
  };
  const rows: ComputedLeaveRow[] = [
    makeRow({ id: 'r1', year: '2015', period: '08/31' }),
    makeRow({ id: 'bf2', year: '2017', particulars: 'BAL. BROUGHT FORWARD:', rowKind: 'brought_forward' }),
    makeRow({ id: 'r2', year: '2017', period: '01/31' }),
    makeRow({ id: 'bf3', year: '2019', particulars: 'BAL. BROUGHT FORWARD:', rowKind: 'brought_forward' }),
    makeRow({ id: 'r3', year: '2019', period: '01/31' }),
    makeRow({ id: 'bf4', year: '2022', particulars: 'BAL. BROUGHT FORWARD:', rowKind: 'brought_forward' }),
    makeRow({ id: 'r4', year: '2022', period: '01/31' }),
    makeRow({ id: 'bf5', year: '2022', particulars: 'BAL. BROUGHT FORWARD:', rowKind: 'brought_forward' }),
    makeRow({ id: 'r5', year: '2022', period: '11/12' }),
  ];

  const sheets = splitIntoLeaveCardSheets(emp, rows);
  assert.equal(sheets.length, 5);
  // Cards 1-4 (including Jan 2022 before Nov 2022) must stay CLERK III / Single
  for (let i = 0; i < 4; i += 1) {
    assert.equal(sheets[i].position, 'CLERK III');
    assert.equal(sheets[i].civilStatus, 'Single');
  }
  // Card 5 (Nov 2022) switches to ENGINEER II / Married
  assert.equal(sheets[4].position, 'ENGINEER II');
  assert.equal(sheets[4].civilStatus, 'Married');
});

test('splitIntoLeaveCardSheets sorts reversed civilStatusHistory entries chronologically', () => {
  const emp = {
    ...amoyanBase,
    civilStatusHistory: [
      { civilStatus: 'Married', effectiveDate: 'November 2022', cardNumber: '2' },
      { civilStatus: 'Single', effectiveDate: '2015', cardNumber: '1' },
    ],
  };
  const rows: ComputedLeaveRow[] = [
    makeRow({ id: 'r1', year: '2015', period: '08/31' }),
    makeRow({ id: 'bf', particulars: 'BAL. BROUGHT FORWARD:', rowKind: 'brought_forward' }),
    makeRow({ id: 'r2', year: '2022', period: '11/12' }),
  ];
  const sheets = splitIntoLeaveCardSheets(emp, rows);
  assert.equal(sheets.length, 2);
  assert.equal(sheets[0].position, 'CLERK III');
  assert.equal(sheets[0].civilStatus, 'Single');
  assert.equal(sheets[1].position, 'ENGINEER II');
  assert.equal(sheets[1].civilStatus, 'Married');
});

test('splitIntoLeaveCardSheets and buildLeaveCardHtml print maiden name HECTIN (2010) and married name MARZO (2016)', () => {
  const vivien: Employee = {
    id: 'emp-vivien',
    cardNumber: '2',
    name: 'MARZO, VIVIEN H.',
    nameHistory: [
      { name: 'HECTIN, VIVIEN R.', effectiveDate: '2009', cardNumber: '1' },
      { name: 'MARZO, VIVIEN H.', effectiveDate: '2016', cardNumber: '2' },
    ],
    position: 'SGOO - WS II',
    positionHistory: [
      { position: 'Clerk II', effectiveDate: '2009', cardNumber: '1' },
      { position: 'SGOO - WS II', effectiveDate: '2016', cardNumber: '2' },
    ],
    employmentStatus: 'Permanent',
    civilStatus: 'Married',
    civilStatusHistory: [
      { civilStatus: 'Single', effectiveDate: '2009', cardNumber: '1' },
      { civilStatus: 'Married', effectiveDate: '2016', cardNumber: '2' },
    ],
    entranceToDuty: '10/31/09',
    directorateOffice: 'DDN',
    initialVlBalance: 0,
    initialSlBalance: 0,
    entries: [],
    createdAt: '2026-01-01T00:00:00Z',
  };

  // With explicit BAL. BROUGHT FORWARD: divider
  const rowsWithBf: ComputedLeaveRow[] = [
    makeRow({ id: 'v1', year: '2009', period: '10/31/09', particulars: 'LC / T', vlBalance: 0.96, slBalance: 0.96 }),
    makeRow({ id: 'v2', year: '2010', period: '1/31/10', particulars: 'LC', vlBalance: 4.71, slBalance: 4.71 }),
    makeRow({
      id: 'bf-2016',
      year: '2015',
      period: '',
      particulars: 'BAL. BROUGHT FORWARD:',
      rowKind: 'brought_forward',
      vl: { earned: 0, deduction: 0 },
      sl: { earned: 0, deduction: 0 },
      vlBalance: 58.26,
      slBalance: 60.0,
      vlBalanceText: '58.26',
      slBalanceText: '60.00',
      isScannedLiteral: true,
    }),
    makeRow({ id: 'v3', year: '2016', period: '1/29', particulars: 'SPCL', vlBalance: 58.51, slBalance: 60.0 }),
  ];

  const sheetsWithBf = splitIntoLeaveCardSheets(vivien, rowsWithBf);
  assert.equal(sheetsWithBf.length, 2);
  assert.equal(sheetsWithBf[0].name, 'HECTIN, VIVIEN R.');
  assert.equal(sheetsWithBf[0].position, 'Clerk II');
  assert.equal(sheetsWithBf[0].civilStatus, 'Single');
  assert.equal(sheetsWithBf[0].previousNames, '');

  assert.equal(sheetsWithBf[1].name, 'MARZO, VIVIEN H.');
  assert.equal(sheetsWithBf[1].position, 'SGOO - WS II');
  assert.equal(sheetsWithBf[1].civilStatus, 'Married');
  assert.equal(sheetsWithBf[1].openingVlBalanceText, '58.26');
  assert.equal(sheetsWithBf[1].previousNames, 'HECTIN, VIVIEN R. (2009)');

  const html = buildLeaveCardHtml(vivien, rowsWithBf);
  assert.match(html, /HECTIN, VIVIEN R\./);
  assert.match(html, /MARZO, VIVIEN H\./);
  assert.match(html, /sheet-break/);
  assert.match(html, /Former Name\(s\): HECTIN, VIVIEN R\. \(2009\)/);

  // Without explicit BAL. BROUGHT FORWARD: divider (dated transition split)
  const rowsNoBf: ComputedLeaveRow[] = [
    makeRow({ id: 'v1', year: '2010', period: '1/31/10', particulars: 'LC', vlBalance: 4.71, slBalance: 4.71 }),
    makeRow({ id: 'v2', year: '2015', period: '12/31', particulars: 'LC/Tardi', vlBalance: 58.26, slBalance: 60.0 }),
    makeRow({ id: 'v3', year: '2016', period: '1/29', particulars: 'SPCL', vlBalance: 58.51, slBalance: 60.0 }),
  ];

  const sheetsNoBf = splitIntoLeaveCardSheets(vivien, rowsNoBf);
  assert.equal(sheetsNoBf.length, 2);
  assert.equal(sheetsNoBf[0].name, 'HECTIN, VIVIEN R.');
  assert.equal(sheetsNoBf[0].rows.length, 2);
  assert.equal(sheetsNoBf[1].name, 'MARZO, VIVIEN H.');
  assert.equal(sheetsNoBf[1].initialVlBalance, 58.26);
  assert.equal(sheetsNoBf[1].rows.length, 1);
});

test('splitIntoLeaveCardSheets splits solely on dated nameHistory change when position and civil status are unchanged', () => {
  const emp = {
    cardNumber: '2',
    name: 'MARZO, VIVIEN H.',
    nameHistory: [
      { name: 'HECTIN, VIVIEN R.', effectiveDate: '2010', cardNumber: '1' },
      { name: 'MARZO, VIVIEN H.', effectiveDate: '2016', cardNumber: '2' },
    ],
    position: 'Clerk II',
    civilStatus: 'Single',
    initialVlBalance: 0,
    initialSlBalance: 0,
  };
  const rows: ComputedLeaveRow[] = [
    makeRow({ id: 'r1', year: '2010', period: '1/31/10', vlBalance: 10, slBalance: 10 }),
    makeRow({ id: 'r2', year: '2016', period: '1/31/16', vlBalance: 20, slBalance: 20 }),
  ];
  const sheets = splitIntoLeaveCardSheets(emp, rows);
  assert.equal(sheets.length, 2);
  assert.equal(sheets[0].name, 'HECTIN, VIVIEN R.');
  assert.equal(sheets[1].name, 'MARZO, VIVIEN H.');
});

