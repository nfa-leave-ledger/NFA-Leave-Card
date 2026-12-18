import assert from 'node:assert/strict';
import test from 'node:test';
import type { ComputedLeaveRow, Employee } from '../types/leave';
import { buildLeaveCardCsv, buildLeaveCardHtml } from './exportLeaveCard';
import {
  buildEmployeeCreateFields,
  buildEmployeeUpdateFields,
  mapStoredDocsToEmployees,
} from './firestorePayloads';
import {
  buildLeaveCardScanPrompt,
  mergeScannedLeaveCardPages,
  normalizeScannedLeaveCardPage,
} from './leaveCardScanner';
import {
  MAX_POSITION_HISTORY_ENTRIES,
  POSITION_HISTORY_LIMITS,
  arePositionsEquivalent,
  buildSeededPositionHistory,
  extractPositionHistoryYear,
  formatPreviousPositionsFull,
  formatPreviousPositionsShort,
  getPositionTransitionsByYear,
  getPreviousPositions,
  mergePositionHistory,
  normalizePositionCompareKey,
  pickFullerMatchingName,
  reconcileFormPositionHistory,
  sanitizePositionHistory,
} from './positionHistory';

test('normalizePositionCompareKey matches spacing, hyphen, and trailing Roman numeral variants', () => {
  assert.equal(normalizePositionCompareKey('GOA - 1'), 'GOA 1');
  assert.equal(normalizePositionCompareKey('goa-i'), 'GOA 1');
  assert.equal(normalizePositionCompareKey('GOA-I'), 'GOA 1');
  assert.equal(arePositionsEquivalent('GOA - 1', 'GOA-I'), true);
  assert.equal(arePositionsEquivalent('Statistician 2', 'STATISTICIAN II'), true);
  assert.equal(arePositionsEquivalent('GOA - 1', 'STATISTICIAN II'), false);
  assert.equal(arePositionsEquivalent('', ''), false);
});

test('extractPositionHistoryYear parses 4-digit years and 2-digit slash/dash dates', () => {
  assert.equal(extractPositionHistoryYear('2023'), '2023');
  assert.equal(extractPositionHistoryYear('12/2022'), '2022');
  assert.equal(extractPositionHistoryYear('July 20, 2015'), '2015');
  assert.equal(extractPositionHistoryYear('6/16/14'), '2014');
  assert.equal(extractPositionHistoryYear('08/19/98'), '1998');
  assert.equal(extractPositionHistoryYear('12/22'), '2022');
  assert.equal(extractPositionHistoryYear('unknown'), '');
});

test('mergePositionHistory deduplicates adjacent/same-year roles, preserves returns, sorts dated entries, and clamps to 20', () => {
  // Equivalent consecutive titles collapse without losing earliest metadata
  const mergedDup = mergePositionHistory(
    [{ position: 'GOA - 1', effectiveDate: '6/16/14', cardNumber: '1' }],
    [{ position: 'GOA-I', effectiveDate: '2018', cardNumber: '2' }],
  );
  assert.deepEqual(mergedDup, [{ position: 'GOA - 1', effectiveDate: '6/16/14', cardNumber: '1' }]);

  // Out-of-order dated cards sort chronologically
  const sorted = mergePositionHistory(
    [{ position: 'STATISTICIAN II', effectiveDate: '2023', cardNumber: '5' }],
    [{ position: 'GOA - 1', effectiveDate: '6/16/14', cardNumber: '1' }],
  );
  assert.deepEqual(sorted, [
    { position: 'GOA - 1', effectiveDate: '6/16/14', cardNumber: '1' },
    { position: 'STATISTICIAN II', effectiveDate: '2023', cardNumber: '5' },
  ]);

  // Returning to a prior title in a different year is preserved
  const returned = mergePositionHistory(
    [
      { position: 'GOA - 1', effectiveDate: '2014' },
      { position: 'AO I', effectiveDate: '2019' },
    ],
    [{ position: 'GOA - 1', effectiveDate: '2023' }],
  );
  assert.equal(returned.length, 3);

  // Re-scanning an already-recorded (title, year) does not duplicate
  const rescanDup = mergePositionHistory(returned, [{ position: 'GOA-1', effectiveDate: '2014' }]);
  assert.equal(rescanDup.length, 3);

  // Clamping to MAX_POSITION_HISTORY_ENTRIES keeps the latest 20
  const many = Array.from({ length: 25 }, (_, i) => ({
    position: `ROLE ${i + 1}`,
    effectiveDate: String(2000 + i),
  }));
  const clamped = mergePositionHistory(many.slice(0, 15), many.slice(15));
  assert.equal(clamped.length, MAX_POSITION_HISTORY_ENTRIES);
  assert.equal(clamped[0].position, 'ROLE 6');
  assert.equal(clamped[19].position, 'ROLE 25');
});

test('pickFullerMatchingName upgrades to a later name with added middle initial but ignores mismatched surnames', () => {
  assert.equal(
    pickFullerMatchingName('POLICIOS, Eden Charity', 'Policios, Eden Charity M.'),
    'Policios, Eden Charity M.',
  );
  assert.equal(
    pickFullerMatchingName('Policios, Eden Charity M.', 'POLICIOS, Eden Charity'),
    'Policios, Eden Charity M.',
  );
  assert.equal(
    pickFullerMatchingName('POLICIOS, Eden Charity', 'REYES, Ana Maria L.'),
    'POLICIOS, Eden Charity',
  );
});

test('previous position formatters and year transition map produce clean summaries', () => {
  const history = [
    { position: 'GOA - 1', effectiveDate: '6/16/14', cardNumber: '1' },
    { position: 'STATISTICIAN II', effectiveDate: '2023', cardNumber: '5' },
  ];
  assert.deepEqual(getPreviousPositions('STATISTICIAN II', history), [history[0]]);
  assert.equal(formatPreviousPositionsShort('STATISTICIAN II', history), 'Formerly GOA - 1 (2014)');
  assert.equal(formatPreviousPositionsFull('STATISTICIAN II', history), 'GOA - 1 (6/16/14)');
  assert.equal(formatPreviousPositionsShort('GOA - 1', [history[0]]), '');

  const three = [
    { position: 'CLERK I', effectiveDate: '2012' },
    { position: 'GOA - 1', effectiveDate: '2014' },
    { position: 'STATISTICIAN II', effectiveDate: '2023' },
  ];
  assert.equal(
    formatPreviousPositionsShort('STATISTICIAN II', three),
    'Formerly GOA - 1 (2014) (+1 earlier)',
  );

  const transitions = getPositionTransitionsByYear('STATISTICIAN II', history);
  assert.deepEqual(transitions, {
    '2023': [
      {
        year: '2023',
        fromPosition: 'GOA - 1',
        toPosition: 'STATISTICIAN II',
        effectiveDate: '2023',
        cardNumber: '5',
      },
    ],
  });
});

test('reconcileFormPositionHistory preserves prior title when editing position and respects opt-out', () => {
  const kept = reconcileFormPositionHistory({
    currentPosition: 'Statistician II',
    originalPosition: 'GOA - 1',
    originalEntranceToDuty: '6/16/14',
    originalCardNumber: '1',
    history: [],
    preserveOriginalAsPrevious: true,
    newPositionEffectiveDate: '2023',
    currentCardNumber: '5',
  });
  assert.deepEqual(kept, [
    { position: 'GOA - 1', effectiveDate: '6/16/14', cardNumber: '1' },
    { position: 'STATISTICIAN II', effectiveDate: '2023', cardNumber: '5' },
  ]);

  const typoFix = reconcileFormPositionHistory({
    currentPosition: 'GOA - I',
    originalPosition: 'GOA - 1',
    history: [],
    preserveOriginalAsPrevious: true,
  });
  assert.deepEqual(typoFix, []);

  const optedOut = reconcileFormPositionHistory({
    currentPosition: 'STATISTICIAN II',
    originalPosition: 'GOA - 1',
    history: [],
    preserveOriginalAsPrevious: false,
  });
  assert.deepEqual(optedOut, []);
});

test('buildSeededPositionHistory uses existing history or seeds from current position', () => {
  const seeded = buildSeededPositionHistory({
    position: 'GOA - 1',
    entranceToDuty: '',
    cardNumber: '1',
    entries: [{ year: '2014' }],
  });
  assert.deepEqual(seeded, [{ position: 'GOA - 1', effectiveDate: '2014', cardNumber: '1' }]);
});

test('mergeScannedLeaveCardPages tracks Policios promotion from Card 1 (GOA - 1) to Card 5 (Statistician II)', () => {
  const card1 = normalizeScannedLeaveCardPage(
    {
      isContinuationPage: false,
      header: {
        name: 'POLICIOS, Eden Charity',
        cardNumber: '1',
        position: 'GOA - 1',
        employmentStatus: 'Permanent',
        civilStatus: 'Single',
        entranceToDuty: '6/16/14',
        directorateOffice: '',
        section: '',
      },
      carriedForwardVl: 0,
      carriedForwardSl: 0,
      rows: [
        {
          rowType: 'brought_forward',
          year: '2014',
          period: '2014',
          particulars: 'BAL. BROUGHT FORWARD:',
          vlBalanceText: '- 0 -',
          slBalanceText: '- 0 -',
        },
        {
          rowType: 'entry',
          year: '2014',
          period: '06/30',
          particulars: 'LC/tardi 1x',
          vlEarned: '1.25',
          vlDeduction: '.01',
          vlBalanceText: '1.24',
          slEarned: '1.25',
          slBalanceText: '1.25',
        },
      ],
    },
    { pageNumber: 1 },
  );

  const card1Back = normalizeScannedLeaveCardPage(
    {
      isContinuationPage: true,
      header: {},
      carriedForwardVl: null,
      carriedForwardSl: null,
      rows: [
        {
          rowType: 'entry',
          year: '2016',
          period: '06/30',
          particulars: 'LC',
          vlEarned: '1.25',
          vlBalanceText: '20.04',
          slEarned: '1.25',
          slBalanceText: '31.25',
        },
      ],
    },
    { pageNumber: 2, previousYear: '2016' },
  );

  // Even if model mistakenly tags a later card front isContinuationPage: true, header fields promote it to front page
  const card5Front = normalizeScannedLeaveCardPage(
    {
      isContinuationPage: true,
      header: {
        name: 'Policios, Eden Charity M.',
        cardNumber: '5',
        position: 'Statistician II',
        employmentStatus: 'Permanent',
        civilStatus: 'Single',
        entranceToDuty: '',
        directorateOffice: '',
        section: '',
      },
      carriedForwardVl: 16.7,
      carriedForwardSl: 56.375,
      rows: [
        {
          rowType: 'brought_forward',
          year: '2022',
          period: '12/2022',
          particulars: 'BAL. BROUGHT FORWARD:',
          vlBalanceText: '16.70',
          slBalanceText: '56.375',
        },
        { rowType: 'year_marker', period: '2023' },
        {
          rowType: 'entry',
          year: '2023',
          period: '01/13',
          particulars: 'CTO',
          vlDeduction: '(1)',
          isNonDeductible: true,
        },
      ],
    },
    { pageNumber: 3, previousYear: '2022' },
  );

  assert.equal(card5Front.isContinuationPage, false);

  const merged = mergeScannedLeaveCardPages([card1, card1Back, card5Front], '');
  assert.equal(merged.header.name, 'Policios, Eden Charity M.');
  assert.equal(merged.header.position, 'STATISTICIAN II');
  assert.equal(merged.header.cardNumber, '5');
  assert.equal(merged.header.entranceToDuty, '6/16/14');
  assert.equal(merged.header.initialVlBalance, 0);
  assert.equal(merged.header.initialSlBalance, 0);
  assert.deepEqual(merged.positionHistory, [
    { position: 'GOA - 1', effectiveDate: '6/16/14', cardNumber: '1' },
    { position: 'STATISTICIAN II', effectiveDate: '2023', cardNumber: '5' },
  ]);

  const prompt = buildLeaveCardScanPrompt({ pageNumber: 5, previousYear: '2022' });
  assert.match(prompt, /including page 2 or later/i);
  assert.match(prompt, /isContinuationPage=false/i);
});

test('firestorePayloads sanitize, clamp, omit when undefined, and round-trip positionHistory', () => {
  const withoutHistory = buildEmployeeUpdateFields('admin-1', {
    cardNumber: '1',
    name: 'TEST, USER',
    position: 'CLERK I',
    employmentStatus: 'Permanent',
    civilStatus: 'Single',
    entranceToDuty: '',
    directorateOffice: '',
    initialVlBalance: 0,
    initialSlBalance: 0,
  });
  assert.equal('positionHistory' in withoutHistory, false);

  const oversized = Array.from({ length: 25 }, (_, i) => ({
    position: `${'P'.repeat(200)}-${i}`,
    effectiveDate: '2'.repeat(80),
    cardNumber: '9'.repeat(80),
  }));
  const created = buildEmployeeCreateFields('admin-1', {
    cardNumber: '5',
    name: 'POLICIOS, EDEN CHARITY M.',
    position: 'STATISTICIAN II',
    positionHistory: [{ position: '   ', effectiveDate: '2014' }, ...oversized],
    employmentStatus: 'Permanent',
    civilStatus: 'Single',
    entranceToDuty: '6/16/14',
    directorateOffice: '',
    initialVlBalance: 0,
    initialSlBalance: 0,
  });
  assert.ok(Array.isArray(created.positionHistory));
  assert.equal(created.positionHistory.length, MAX_POSITION_HISTORY_ENTRIES);
  assert.equal(created.positionHistory[0].position.length, POSITION_HISTORY_LIMITS.positionMax);
  assert.equal(
    created.positionHistory[0].effectiveDate.length,
    POSITION_HISTORY_LIMITS.effectiveDateMax,
  );
  assert.equal(
    created.positionHistory[0].cardNumber?.length,
    POSITION_HISTORY_LIMITS.cardNumberMax,
  );

  const mapped = mapStoredDocsToEmployees(
    [
      {
        id: 'emp-1',
        data: {
          cardNumber: '5',
          name: 'POLICIOS, EDEN CHARITY M.',
          position: 'STATISTICIAN II',
          positionHistory: [
            { position: 'GOA - 1', effectiveDate: '6/16/14', cardNumber: '1', ghost: 'drop' },
            { position: 'STATISTICIAN II', effectiveDate: '2023' },
          ],
          employmentStatus: 'Permanent',
          civilStatus: 'Single',
          entranceToDuty: '6/16/14',
          directorateOffice: '',
          initialVlBalance: 0,
          initialSlBalance: 0,
          createdAt: '2026-01-01T00:00:00Z',
        },
      },
    ],
    {},
  );
  assert.deepEqual(mapped[0].positionHistory, [
    { position: 'GOA - 1', effectiveDate: '6/16/14', cardNumber: '1' },
    { position: 'STATISTICIAN II', effectiveDate: '2023' },
  ]);

  assert.deepEqual(sanitizePositionHistory('not-an-array'), []);
});

test('CSV and HTML exports include Previous Position(s) only when prior positions exist and escape HTML', () => {
  const baseEmployee: Employee = {
    id: 'emp-1',
    cardNumber: '5',
    name: 'POLICIOS, EDEN CHARITY M.',
    position: 'STATISTICIAN II',
    employmentStatus: 'Permanent',
    civilStatus: 'Single',
    entranceToDuty: '6/16/14',
    directorateOffice: 'DDN',
    initialVlBalance: 0,
    initialSlBalance: 0,
    entries: [],
    createdAt: '2026-01-01T00:00:00Z',
  };
  const rows: ComputedLeaveRow[] = [];

  assert.equal(buildLeaveCardCsv(baseEmployee, rows).includes('Previous Position(s)'), false);
  assert.equal(buildLeaveCardHtml(baseEmployee, rows).includes('Previous Position(s)'), false);

  const withHistory: Employee = {
    ...baseEmployee,
    positionHistory: [
      { position: 'GOA - 1 <script>', effectiveDate: '6/16/14', cardNumber: '1' },
      { position: 'STATISTICIAN II', effectiveDate: '2023', cardNumber: '5' },
    ],
  };
  const csv = buildLeaveCardCsv(withHistory, rows);
  const html = buildLeaveCardHtml(withHistory, rows);
  assert.match(csv, /Previous Position\(s\),GOA - 1 <script> \(6\/16\/14\)/);
  assert.match(html, /Previous Position\(s\): GOA - 1 &lt;script&gt; \(6\/16\/14\)/);
  assert.equal(html.includes('Calendar Year'), false);
});
