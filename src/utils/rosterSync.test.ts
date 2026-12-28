import assert from 'node:assert/strict';
import test from 'node:test';
import { SEED_EMPLOYEES } from '../data/seedEmployees';
import {
  ROSTER_SYNC_VERSION,
  findDuplicateEmployeeGroups,
  formatAlphaCardNumber,
  getNextAlphaCardNumber,
  mergeEmployeesWithRosterFallback,
  normalizeEmployeeMatchKey,
  planRosterDeduplication,
  planRosterSyncOperations,
  resolvePreservedCardNumber,
} from './rosterSync';

test('normalizeEmployeeMatchKey normalizes spaces, punctuation, case, and diacritics', () => {
  assert.equal(normalizeEmployeeMatchKey('PALMARES,  MONALIZA GRACE E.'), 'PALMARES MONALIZA GRACE E');
  assert.equal(normalizeEmployeeMatchKey('LOGROÑO, MA. LOIDA FE B.'), 'LOGRONO MA LOIDA FE B');
  assert.equal(normalizeEmployeeMatchKey('logrono, ma loida fe b'), 'LOGRONO MA LOIDA FE B');
});

test('SEED_EMPLOYEES assigns alphanumeric A-01..A-36 card numbers in alphabetical order', () => {
  assert.equal(ROSTER_SYNC_VERSION, 4);
  assert.equal(SEED_EMPLOYEES.length, 36);
  assert.equal(SEED_EMPLOYEES[0].name, 'AMOYAN, GLADYS O.');
  assert.equal(SEED_EMPLOYEES[0].cardNumber, 'A-01');
  assert.equal(SEED_EMPLOYEES[1].name, 'AMOYAN, MARK RAY E.');
  assert.equal(SEED_EMPLOYEES[1].cardNumber, 'A-02');
  assert.equal(SEED_EMPLOYEES[35].name, 'TORTOGO, ORLEN L.');
  assert.equal(SEED_EMPLOYEES[35].cardNumber, 'A-36');

  for (let i = 0; i < SEED_EMPLOYEES.length; i += 1) {
    assert.equal(SEED_EMPLOYEES[i].cardNumber, formatAlphaCardNumber(i + 1));
    if (i > 0) {
      assert.ok(SEED_EMPLOYEES[i - 1].cardNumber < SEED_EMPLOYEES[i].cardNumber);
      assert.ok(
        SEED_EMPLOYEES[i - 1].name.localeCompare(SEED_EMPLOYEES[i].name, 'en', {
          sensitivity: 'base',
        }) < 0,
      );
    }
  }
});

test('getNextAlphaCardNumber advances past highest A-XX or numeric card number', () => {
  assert.equal(getNextAlphaCardNumber([]), 'A-01');
  assert.equal(getNextAlphaCardNumber(SEED_EMPLOYEES), 'A-37');
  assert.equal(
    getNextAlphaCardNumber([{ cardNumber: 'A-05' }, { cardNumber: '12' }, { cardNumber: 'A-09' }]),
    'A-13',
  );
  assert.equal(getNextAlphaCardNumber([{ cardNumber: 'CUSTOM' }]), 'A-01');
});

test('resolvePreservedCardNumber prevents scanned sheet numbers from overwriting A-XX card numbers', () => {
  // Existing A-XX card is ALWAYS protected even when scanning physical sheet "1" / "3" / "5"
  assert.equal(
    resolvePreservedCardNumber({
      existingCardNumber: 'A-24',
      scannedCardNumber: '1',
      fallbackAlphaCard: 'A-37',
    }),
    'A-24',
  );
  assert.equal(
    resolvePreservedCardNumber({
      existingCardNumber: 'A-28',
      scannedCardNumber: '',
      fallbackAlphaCard: 'A-37',
    }),
    'A-28',
  );
  // Creating a new employee with a bare numeric sheet number assigns the next A-XX card number
  assert.equal(
    resolvePreservedCardNumber({
      existingCardNumber: '',
      scannedCardNumber: '1',
      fallbackAlphaCard: 'A-37',
    }),
    'A-37',
  );
  // Explicit alphanumeric scanned card is kept for new or legacy numeric records
  assert.equal(
    resolvePreservedCardNumber({
      existingCardNumber: '3',
      scannedCardNumber: 'A-28',
      fallbackAlphaCard: 'A-37',
    }),
    'A-28',
  );
  // Legacy numeric record with no alpha scan falls back to canonical alpha card
  assert.equal(
    resolvePreservedCardNumber({
      existingCardNumber: '5',
      scannedCardNumber: '5',
      fallbackAlphaCard: 'A-31',
    }),
    'A-31',
  );
});

test('planRosterSyncOperations preserves existing employees, upgrades numeric card numbers and abbreviated names, and skips collisions', () => {
  const existingDocs = [
    {
      id: 'emp-amoyan-mark-ray',
      data: {
        cardNumber: '1',
        name: 'AMOYAN, MARK RAY E.',
        directorateOffice: 'DDN',
        section: '',
      },
    },
    {
      id: 'emp-ags-tortogo-orlen-l',
      data: {
        cardNumber: '5',
        name: 'TORTOGO, O. L.',
        directorateOffice: 'DDN',
        section: 'AGS',
      },
    },
    {
      id: 'emp-suico-custom',
      data: {
        cardNumber: 'A-03',
        name: 'SUICO, GARY CHRISTIAN M.',
        directorateOffice: 'DDN',
        section: '',
      },
    },
  ];

  const plan = planRosterSyncOperations(existingDocs, SEED_EMPLOYEES);

  assert.equal(plan.updates.length, 2);
  const amoyanUpdate = plan.updates.find((u) => u.id === 'emp-amoyan-mark-ray');
  assert.equal(amoyanUpdate?.section, 'FM');
  assert.equal(amoyanUpdate?.cardNumber, 'A-02');

  const tortogoUpdate = plan.updates.find((u) => u.id === 'emp-ags-tortogo-orlen-l');
  assert.equal(tortogoUpdate?.name, 'TORTOGO, ORLEN L.');
  assert.equal(tortogoUpdate?.cardNumber, 'A-36');

  // 36 total roster minus 2 matched existing records (AMOYAN, TORTOGO) = 34 creates
  assert.equal(plan.creates.length, 34);

  const createdCardNumbers = new Set(plan.creates.map((c) => c.employee.cardNumber));
  assert.equal(createdCardNumbers.has('A-02'), false);
  assert.equal(createdCardNumbers.has('A-03'), false);
  assert.equal(createdCardNumbers.has('A-36'), false);
  assert.equal(createdCardNumbers.size, 34);
});

test('findDuplicateEmployeeGroups and planRosterDeduplication keep highest-entry records for AMOYAN and TORTOGO', () => {
  const existingDocs = [
    {
      id: 'emp-amoyan-mark-ray-mxcqcmd3',
      data: {
        cardNumber: 'A-02',
        name: 'AMOYAN, MARK RAY E.',
        position: 'ENGINEER II',
        civilStatus: 'Married',
        section: 'FM',
      },
    },
    {
      id: 'emp-d61db0d6-8ed4-411f-a0d4-9a27e08067f8',
      data: {
        cardNumber: '5',
        name: 'AMOYAN, MARK RAY E.',
        position: 'ENGINEER II',
        civilStatus: 'Married',
        entranceToDuty: 'July 10, 2015',
        section: 'FM',
      },
    },
    {
      id: 'emp-ags-tortogo-orlen-l',
      data: {
        cardNumber: '1',
        name: 'TORTOGO, O. L.',
        position: 'TD II',
        civilStatus: 'Single',
        entranceToDuty: '03-21-16',
        section: 'AGS',
      },
    },
    {
      id: 'emp-ags-tortogo-orlen-l-2',
      data: {
        cardNumber: 'A-36',
        name: 'TORTOGO, ORLEN L.',
        position: 'Staff',
        civilStatus: '',
        section: 'AGS',
      },
    },
    {
      id: 'emp-ags-amoyan-gladys-o',
      data: {
        cardNumber: 'A-01',
        name: 'AMOYAN, GLADYS O.',
        position: 'Staff',
        section: 'AGS',
      },
    },
  ];

  const groups = findDuplicateEmployeeGroups(existingDocs, SEED_EMPLOYEES);
  assert.equal(groups.length, 2);

  const plans = planRosterDeduplication(groups, {
    'emp-amoyan-mark-ray-mxcqcmd3': 249,
    'emp-d61db0d6-8ed4-411f-a0d4-9a27e08067f8': 251,
    'emp-ags-tortogo-orlen-l': 209,
    'emp-ags-tortogo-orlen-l-2': 0,
  });

  assert.equal(plans.length, 2);

  const amoyanPlan = plans.find((p) => p.keepId === 'emp-d61db0d6-8ed4-411f-a0d4-9a27e08067f8');
  assert.ok(amoyanPlan);
  assert.deepEqual(amoyanPlan.deleteIds, ['emp-amoyan-mark-ray-mxcqcmd3']);
  assert.equal(amoyanPlan.updateCardNumber, 'A-02');
  assert.equal(amoyanPlan.updateName, undefined);

  const tortogoPlan = plans.find((p) => p.keepId === 'emp-ags-tortogo-orlen-l');
  assert.ok(tortogoPlan);
  assert.deepEqual(tortogoPlan.deleteIds, ['emp-ags-tortogo-orlen-l-2']);
  assert.equal(tortogoPlan.updateName, 'TORTOGO, ORLEN L.');
  assert.equal(tortogoPlan.updateCardNumber, 'A-36');
});

test('mergeEmployeesWithRosterFallback deduplicates live exact and abbreviated duplicates keeping higher entry counts', () => {
  const amoyanBase = SEED_EMPLOYEES.find((e) => e.name === 'AMOYAN, MARK RAY E.')!;
  const tortogoBase = SEED_EMPLOYEES.find((e) => e.name === 'TORTOGO, ORLEN L.')!;

  const makeEntries = (count: number) =>
    Array.from({ length: count }, (_, i) => ({
      id: `e-${i}`,
      year: '2026',
      period: '01/01',
      particulars: 'Earned',
      vl: { earned: 1.25, deduction: 0 },
      sl: { earned: 1.25, deduction: 0 },
      createdAt: '2026-01-01T00:00:00.000Z',
    }));

  const liveDocs = [
    {
      ...amoyanBase,
      id: 'emp-amoyan-mark-ray-mxcqcmd3',
      cardNumber: 'A-02',
      entries: makeEntries(249),
    },
    {
      ...amoyanBase,
      id: 'emp-d61db0d6-8ed4-411f-a0d4-9a27e08067f8',
      cardNumber: '5',
      section: '' as const,
      entries: makeEntries(251),
    },
    {
      ...tortogoBase,
      id: 'emp-ags-tortogo-orlen-l',
      name: 'TORTOGO, O. L.',
      cardNumber: '1',
      position: 'TD II',
      entries: makeEntries(209),
    },
    {
      ...tortogoBase,
      id: 'emp-ags-tortogo-orlen-l-2',
      name: 'TORTOGO, ORLEN L.',
      cardNumber: 'A-36',
      position: 'Staff',
      entries: [],
    },
  ];

  const merged = mergeEmployeesWithRosterFallback(liveDocs, SEED_EMPLOYEES);
  assert.equal(merged.length, 36);

  const amoyan = merged.find((e) => e.name === 'AMOYAN, MARK RAY E.');
  assert.equal(amoyan?.id, 'emp-d61db0d6-8ed4-411f-a0d4-9a27e08067f8');
  assert.equal(amoyan?.entries.length, 251);
  assert.equal(amoyan?.section, 'FM');
  assert.equal(amoyan?.cardNumber, 'A-02');

  const tortogo = merged.find((e) => e.name === 'TORTOGO, ORLEN L.');
  assert.equal(tortogo?.id, 'emp-ags-tortogo-orlen-l');
  assert.equal(tortogo?.entries.length, 209);
  assert.equal(tortogo?.cardNumber, 'A-36');
  assert.equal(tortogo?.position, 'TD II');
});
