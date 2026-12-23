import assert from 'node:assert/strict';
import test from 'node:test';
import { SEED_EMPLOYEES } from '../data/seedEmployees';
import {
  ROSTER_SYNC_VERSION,
  formatAlphaCardNumber,
  getNextAlphaCardNumber,
  mergeEmployeesWithRosterFallback,
  normalizeEmployeeMatchKey,
  planRosterSyncOperations,
} from './rosterSync';

test('normalizeEmployeeMatchKey normalizes spaces, punctuation, case, and diacritics', () => {
  assert.equal(normalizeEmployeeMatchKey('PALMARES,  MONALIZA GRACE E.'), 'PALMARES MONALIZA GRACE E');
  assert.equal(normalizeEmployeeMatchKey('LOGROÑO, MA. LOIDA FE B.'), 'LOGRONO MA LOIDA FE B');
  assert.equal(normalizeEmployeeMatchKey('logrono, ma loida fe b'), 'LOGRONO MA LOIDA FE B');
});

test('SEED_EMPLOYEES assigns alphanumeric A-01..A-36 card numbers in alphabetical order', () => {
  assert.equal(ROSTER_SYNC_VERSION, 2);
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

test('planRosterSyncOperations preserves existing employees, upgrades numeric card numbers to A-XX, and skips collisions', () => {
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

  assert.equal(plan.updates.length, 1);
  assert.equal(plan.updates[0].id, 'emp-amoyan-mark-ray');
  assert.equal(plan.updates[0].section, 'FM');
  assert.equal(plan.updates[0].cardNumber, 'A-02');

  // 36 total roster minus 1 existing AMOYAN, MARK RAY E. = 35 creates
  assert.equal(plan.creates.length, 35);

  const createdCardNumbers = new Set(plan.creates.map((c) => c.employee.cardNumber));
  assert.equal(createdCardNumbers.has('A-02'), false);
  assert.equal(createdCardNumbers.has('A-03'), false);
  assert.equal(createdCardNumbers.size, 35);
});

test('mergeEmployeesWithRosterFallback upgrades legacy numeric card numbers and merges missing roster members', () => {
  const liveDocs = [
    {
      ...SEED_EMPLOYEES.find((e) => e.name === 'AMOYAN, MARK RAY E.')!,
      id: 'live-amoyan',
      cardNumber: '1',
      section: '' as const,
    },
  ];

  const merged = mergeEmployeesWithRosterFallback(liveDocs, SEED_EMPLOYEES);
  assert.equal(merged.length, 36);

  const amoyan = merged.find((e) => e.name === 'AMOYAN, MARK RAY E.');
  assert.equal(amoyan?.id, 'live-amoyan');
  assert.equal(amoyan?.section, 'FM');
  assert.equal(amoyan?.cardNumber, 'A-02');
});
