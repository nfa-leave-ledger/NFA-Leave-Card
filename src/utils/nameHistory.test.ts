import assert from 'node:assert/strict';
import test from 'node:test';
import {
  checkScannedEmployeeMatchTarget,
  mergeScannedLeaveCardPages,
  type ScannedLeaveCardPageResult,
} from './leaveCardScanner';
import {
  areNamesEquivalent,
  formatPreviousNamesFull,
  formatPreviousNamesShort,
  getNameTransitionsByYear,
  getResolvedNameTimeline,
  mergeNameHistory,
  reconcileFormNameHistory,
  sanitizeNameHistory,
} from './nameHistory';

test('areNamesEquivalent ignores case and punctuation differences', () => {
  assert.equal(areNamesEquivalent('HECTIN, VIVIEN R.', 'hectin vivien r'), true);
  assert.equal(areNamesEquivalent('HECTIN, VIVIEN R.', 'MARZO, VIVIEN H.'), false);
});

test('mergeNameHistory preserves maiden to married surname change chronologically', () => {
  const merged = mergeNameHistory(
    [{ name: 'HECTIN, VIVIEN R.', effectiveDate: '2009', cardNumber: '1' }],
    [{ name: 'MARZO, VIVIEN H.', effectiveDate: '2016', cardNumber: '2' }],
  );
  assert.deepEqual(merged, [
    { name: 'HECTIN, VIVIEN R.', effectiveDate: '2009', cardNumber: '1' },
    { name: 'MARZO, VIVIEN H.', effectiveDate: '2016', cardNumber: '2' },
  ]);
});

test('mergeNameHistory sorts reversed dated entries chronologically', () => {
  const merged = mergeNameHistory(
    [{ name: 'MARZO, VIVIEN H.', effectiveDate: '2016', cardNumber: '2' }],
    [{ name: 'HECTIN, VIVIEN R.', effectiveDate: '2009', cardNumber: '1' }],
  );
  assert.equal(merged[0].name, 'HECTIN, VIVIEN R.');
  assert.equal(merged[1].name, 'MARZO, VIVIEN H.');
});

test('formatPreviousNamesShort and Full summarize maiden name', () => {
  const history = [
    { name: 'HECTIN, VIVIEN R.', effectiveDate: '10/31/09', cardNumber: '1' },
    { name: 'MARZO, VIVIEN H.', effectiveDate: '2016', cardNumber: '2' },
  ];
  assert.equal(
    formatPreviousNamesShort('MARZO, VIVIEN H.', history),
    'Formerly HECTIN, VIVIEN R. (2009)',
  );
  assert.equal(
    formatPreviousNamesFull('MARZO, VIVIEN H.', history),
    'HECTIN, VIVIEN R. (10/31/09)',
  );
});

test('getNameTransitionsByYear emits transition for marriage year', () => {
  const transitions = getNameTransitionsByYear('MARZO, VIVIEN H.', [
    { name: 'HECTIN, VIVIEN R.', effectiveDate: '2009' },
    { name: 'MARZO, VIVIEN H.', effectiveDate: '2016' },
  ]);
  assert.equal(transitions['2016']?.length, 1);
  assert.equal(transitions['2016'][0].fromName, 'HECTIN, VIVIEN R.');
  assert.equal(transitions['2016'][0].toName, 'MARZO, VIVIEN H.');
});

test('reconcileFormNameHistory preserves former name when renamed with checkbox enabled', () => {
  const result = reconcileFormNameHistory({
    currentName: 'MARZO, VIVIEN H.',
    originalName: 'HECTIN, VIVIEN R.',
    originalEntranceToDuty: '2009',
    originalCardNumber: '1',
    history: [],
    preserveOriginalAsPrevious: true,
    newNameEffectiveDate: '2016',
    currentCardNumber: '2',
  });
  assert.deepEqual(result, [
    { name: 'HECTIN, VIVIEN R.', effectiveDate: '2009', cardNumber: '1' },
    { name: 'MARZO, VIVIEN H.', effectiveDate: '2016', cardNumber: '2' },
  ]);
});

test('sanitizeNameHistory drops blanks and getResolvedNameTimeline appends current name', () => {
  const sanitized = sanitizeNameHistory([
    { name: '  hectin, vivien r.  ', effectiveDate: '2009' },
    { name: '   ', effectiveDate: '2010' },
  ], { uppercaseNames: true });
  assert.deepEqual(sanitized, [{ name: 'HECTIN, VIVIEN R.', effectiveDate: '2009' }]);

  const timeline = getResolvedNameTimeline('MARZO, VIVIEN H.', sanitized);
  assert.equal(timeline.length, 2);
  assert.equal(timeline[1].name, 'MARZO, VIVIEN H.');
});

test('checkScannedEmployeeMatchTarget matches maiden-name card against nameHistory on locked card', () => {
  const target = {
    id: 'emp-vivien',
    name: 'MARZO, VIVIEN H.',
    nameHistory: [
      { name: 'HECTIN, VIVIEN R.', effectiveDate: '2009', cardNumber: '1' },
      { name: 'MARZO, VIVIEN H.', effectiveDate: '2016', cardNumber: '2' },
    ],
    cardNumber: '2',
  };
  const check = checkScannedEmployeeMatchTarget(
    { name: 'HECTIN, VIVIEN R.', cardNumber: '1' },
    target,
    [target, { id: 'other', name: 'AMOYAN, GLADYS O.', cardNumber: 'A-01' }],
  );
  assert.equal(check.status, 'match');
  if (check.status === 'match') {
    assert.equal(check.confidence, 'exact');
    assert.equal(check.matchedName, 'MARZO, VIVIEN H.');
  }
});

test('mergeScannedLeaveCardPages keeps maiden name in nameHistory and promotes married name', () => {
  const baseHeader = {
    cardNumber: '',
    employmentStatus: 'Permanent',
    entranceToDuty: '',
    directorateOffice: 'DDN',
    section: '' as const,
    initialVlBalance: null,
    initialSlBalance: null,
    hasHeader: true,
    hasBroughtForward: false,
  };
  const page1: ScannedLeaveCardPageResult = {
    pageNumber: 1,
    isContinuationPage: false,
    header: {
      ...baseHeader,
      name: 'HECTIN, VIVIEN R.',
      cardNumber: '1',
      position: 'Clerk II',
      civilStatus: 'Single',
      entranceToDuty: '10/31/09',
    },
    rows: [],
    carriedForwardVl: null,
    carriedForwardSl: null,
    lastDetectedYear: '2010',
    warnings: [],
  };
  const page2: ScannedLeaveCardPageResult = {
    pageNumber: 2,
    isContinuationPage: false,
    header: {
      ...baseHeader,
      name: 'MARZO, VIVIEN H.',
      cardNumber: '2',
      position: 'SGOO - WS II',
      civilStatus: 'Married',
    },
    rows: [],
    carriedForwardVl: 58.26,
    carriedForwardSl: 60,
    lastDetectedYear: '2016',
    warnings: [],
  };

  const merged = mergeScannedLeaveCardPages([page1, page2], '2016');
  assert.equal(merged.header.name, 'MARZO, VIVIEN H.');
  assert.deepEqual(merged.nameHistory, [
    { name: 'HECTIN, VIVIEN R.', effectiveDate: '10/31/09', cardNumber: '1' },
    { name: 'MARZO, VIVIEN H.', effectiveDate: '2016', cardNumber: '2' },
  ]);
});
