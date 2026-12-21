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
  CIVIL_STATUS_HISTORY_LIMITS,
  MAX_CIVIL_STATUS_HISTORY_ENTRIES,
  areCivilStatusesEquivalent,
  buildSeededCivilStatusHistory,
  formatPreviousCivilStatusesFull,
  formatPreviousCivilStatusesShort,
  getCivilStatusTransitionsByYear,
  getPreviousCivilStatuses,
  mergeCivilStatusHistory,
  normalizeCivilStatusCompareKey,
  reconcileFormCivilStatusHistory,
  sanitizeCivilStatusHistory,
} from './civilStatusHistory';

test('normalizeCivilStatusCompareKey and equivalence ignore case and extra whitespace', () => {
  assert.equal(normalizeCivilStatusCompareKey('Single'), 'SINGLE');
  assert.equal(normalizeCivilStatusCompareKey('  married  '), 'MARRIED');
  assert.equal(areCivilStatusesEquivalent('single', 'Single'), true);
  assert.equal(areCivilStatusesEquivalent('Single', 'Married'), false);
  assert.equal(areCivilStatusesEquivalent('', ''), false);
});

test('mergeCivilStatusHistory deduplicates adjacent/same-year statuses, sorts dated entries, and clamps to 20', () => {
  const mergedDup = mergeCivilStatusHistory(
    [{ civilStatus: 'Single', effectiveDate: '2015', cardNumber: '1' }],
    [{ civilStatus: 'single', effectiveDate: '2018', cardNumber: '2' }],
  );
  assert.deepEqual(mergedDup, [{ civilStatus: 'Single', effectiveDate: '2015', cardNumber: '1' }]);

  const sorted = mergeCivilStatusHistory(
    [{ civilStatus: 'Married', effectiveDate: 'November 2022', cardNumber: '2' }],
    [{ civilStatus: 'Single', effectiveDate: '07/30/2015', cardNumber: '1' }],
  );
  assert.deepEqual(sorted, [
    { civilStatus: 'Single', effectiveDate: '07/30/2015', cardNumber: '1' },
    { civilStatus: 'Married', effectiveDate: 'November 2022', cardNumber: '2' },
  ]);

  const many = Array.from({ length: 24 }, (_, i) => ({
    civilStatus: i % 2 === 0 ? 'Single' : 'Married',
    effectiveDate: String(2000 + i),
  }));
  const clamped = mergeCivilStatusHistory(many.slice(0, 12), many.slice(12));
  assert.equal(clamped.length, MAX_CIVIL_STATUS_HISTORY_ENTRIES);
  assert.equal(clamped[19].effectiveDate, '2023');
});

test('previous civil status formatters and year transitions handle November 2022 change', () => {
  const history = [
    { civilStatus: 'Single', effectiveDate: '2015', cardNumber: '1' },
    { civilStatus: 'Married', effectiveDate: 'November 2022', cardNumber: '2' },
  ];

  assert.deepEqual(getPreviousCivilStatuses('Married', history), [history[0]]);
  assert.equal(formatPreviousCivilStatusesShort('Married', history), 'Formerly Single (2015)');
  assert.equal(formatPreviousCivilStatusesFull('Married', history), 'Single (2015)');
  assert.equal(formatPreviousCivilStatusesShort('Single', [history[0]]), '');

  const three = [
    { civilStatus: 'Single', effectiveDate: '2015' },
    { civilStatus: 'Married', effectiveDate: 'November 2022' },
    { civilStatus: 'Widowed', effectiveDate: '2026' },
  ];
  assert.equal(
    formatPreviousCivilStatusesShort('Widowed', three),
    'Formerly Married (2022) (+1 earlier)',
  );

  const transitions = getCivilStatusTransitionsByYear('Married', history);
  assert.deepEqual(transitions, {
    '2022': [
      {
        year: '2022',
        fromCivilStatus: 'Single',
        toCivilStatus: 'Married',
        effectiveDate: 'November 2022',
        cardNumber: '2',
      },
    ],
  });
});

test('reconcileFormCivilStatusHistory preserves prior status when editing civil status and respects opt-out', () => {
  const kept = reconcileFormCivilStatusHistory({
    currentCivilStatus: 'Married',
    originalCivilStatus: 'Single',
    originalEntranceToDuty: '2015',
    originalCardNumber: '1',
    history: [],
    preserveOriginalAsPrevious: true,
    newCivilStatusEffectiveDate: 'November 2022',
    currentCardNumber: '2',
  });
  assert.deepEqual(kept, [
    { civilStatus: 'Single', effectiveDate: '2015', cardNumber: '1' },
    { civilStatus: 'Married', effectiveDate: 'November 2022', cardNumber: '2' },
  ]);

  const sameStatus = reconcileFormCivilStatusHistory({
    currentCivilStatus: 'single',
    originalCivilStatus: 'Single',
    history: [],
    preserveOriginalAsPrevious: true,
  });
  assert.deepEqual(sameStatus, []);

  const optedOut = reconcileFormCivilStatusHistory({
    currentCivilStatus: 'Married',
    originalCivilStatus: 'Single',
    history: [],
    preserveOriginalAsPrevious: false,
  });
  assert.deepEqual(optedOut, []);
});

test('buildSeededCivilStatusHistory uses existing history or seeds from employee record', () => {
  const seeded = buildSeededCivilStatusHistory({
    civilStatus: 'Single',
    entranceToDuty: '',
    cardNumber: '1',
    entries: [{ year: '2015' }],
  });
  assert.deepEqual(seeded, [{ civilStatus: 'Single', effectiveDate: '2015', cardNumber: '1' }]);
});

test('firestorePayloads sanitize, clamp, omit when undefined, and round-trip civilStatusHistory', () => {
  const withoutHistory = buildEmployeeUpdateFields('admin-1', {
    cardNumber: '1',
    name: 'AMOYAN, MARK RAY E.',
    position: 'CLERK III',
    employmentStatus: 'Permanent',
    civilStatus: 'Single',
    entranceToDuty: '2015',
    directorateOffice: '',
    initialVlBalance: 0.417,
    initialSlBalance: 0,
  });
  assert.equal('civilStatusHistory' in withoutHistory, false);

  const oversized = Array.from({ length: 25 }, (_, i) => ({
    civilStatus: `${'S'.repeat(80)}-${i}`,
    effectiveDate: '2'.repeat(80),
    cardNumber: '9'.repeat(80),
  }));
  const created = buildEmployeeCreateFields('admin-1', {
    cardNumber: '2',
    name: 'AMOYAN, MARK RAY E.',
    position: 'ENGINEER II',
    employmentStatus: 'Permanent',
    civilStatus: 'Married',
    civilStatusHistory: [{ civilStatus: '   ', effectiveDate: '2015' }, ...oversized],
    entranceToDuty: '2015',
    directorateOffice: '',
    initialVlBalance: 0.417,
    initialSlBalance: 0,
  });
  assert.ok(Array.isArray(created.civilStatusHistory));
  assert.equal(created.civilStatusHistory.length, MAX_CIVIL_STATUS_HISTORY_ENTRIES);
  assert.equal(
    created.civilStatusHistory[0].civilStatus.length,
    CIVIL_STATUS_HISTORY_LIMITS.civilStatusMax,
  );
  assert.equal(
    created.civilStatusHistory[0].effectiveDate.length,
    CIVIL_STATUS_HISTORY_LIMITS.effectiveDateMax,
  );
  assert.equal(
    created.civilStatusHistory[0].cardNumber?.length,
    CIVIL_STATUS_HISTORY_LIMITS.cardNumberMax,
  );

  const mapped = mapStoredDocsToEmployees(
    [
      {
        id: 'emp-amoyan',
        data: {
          cardNumber: '2',
          name: 'AMOYAN, MARK RAY E.',
          position: 'ENGINEER II',
          civilStatus: 'Married',
          civilStatusHistory: [
            { civilStatus: 'Single', effectiveDate: '2015', cardNumber: '1', extra: 'ignore' },
            { civilStatus: 'Married', effectiveDate: 'November 2022' },
          ],
          employmentStatus: 'Permanent',
          entranceToDuty: '2015',
          directorateOffice: '',
          initialVlBalance: 0.417,
          initialSlBalance: 0,
          createdAt: '2026-01-01T00:00:00Z',
        },
      },
    ],
    {},
  );
  assert.deepEqual(mapped[0].civilStatusHistory, [
    { civilStatus: 'Single', effectiveDate: '2015', cardNumber: '1' },
    { civilStatus: 'Married', effectiveDate: 'November 2022' },
  ]);

  assert.deepEqual(sanitizeCivilStatusHistory('bad-value'), []);
});

test('CSV and HTML exports include Previous Civil Status only when prior statuses exist and escape HTML', () => {
  const baseEmployee: Employee = {
    id: 'emp-amoyan',
    cardNumber: '2',
    name: 'AMOYAN, MARK RAY E.',
    position: 'ENGINEER II',
    employmentStatus: 'Permanent',
    civilStatus: 'Married',
    entranceToDuty: '2015',
    directorateOffice: 'DDN',
    initialVlBalance: 0.417,
    initialSlBalance: 0,
    entries: [],
    createdAt: '2026-01-01T00:00:00Z',
  };
  const rows: ComputedLeaveRow[] = [];

  assert.equal(buildLeaveCardCsv(baseEmployee, rows).includes('Previous Civil Status'), false);
  assert.equal(buildLeaveCardHtml(baseEmployee, rows).includes('Previous Civil Status'), false);

  const withHistory: Employee = {
    ...baseEmployee,
    civilStatusHistory: [
      { civilStatus: 'Single <tag>', effectiveDate: '2015', cardNumber: '1' },
      { civilStatus: 'Married', effectiveDate: 'November 2022', cardNumber: '2' },
    ],
  };
  const csv = buildLeaveCardCsv(withHistory, rows);
  const html = buildLeaveCardHtml(withHistory, rows);
  assert.match(csv, /Previous Civil Status,Single <tag> \(2015\)/);
  assert.match(html, /Previous Civil Status: Single &lt;tag&gt; \(2015\)/);
});
