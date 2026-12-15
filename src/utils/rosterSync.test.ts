import assert from 'node:assert/strict';
import test from 'node:test';
import { SEED_EMPLOYEES } from '../data/seedEmployees';
import {
  mergeEmployeesWithRosterFallback,
  normalizeEmployeeMatchKey,
  planRosterSyncOperations,
} from './rosterSync';

test('normalizeEmployeeMatchKey normalizes spaces, punctuation, case, and diacritics', () => {
  assert.equal(normalizeEmployeeMatchKey('PALMARES,  MONALIZA GRACE E.'), 'PALMARES MONALIZA GRACE E');
  assert.equal(normalizeEmployeeMatchKey('LOGROÑO, MA. LOIDA FE B.'), 'LOGRONO MA LOIDA FE B');
  assert.equal(normalizeEmployeeMatchKey('logrono, ma loida fe b'), 'LOGRONO MA LOIDA FE B');
});

test('planRosterSyncOperations preserves existing employees, assigns missing section, and skips card collisions', () => {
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
        cardNumber: '3',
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

  // 36 total roster minus 1 existing AMOYAN, MARK RAY E. = 35 creates
  assert.equal(plan.creates.length, 35);

  const createdCardNumbers = new Set(plan.creates.map((c) => c.employee.cardNumber));
  assert.equal(createdCardNumbers.has('1'), false);
  assert.equal(createdCardNumbers.has('3'), false);
  assert.equal(createdCardNumbers.size, 35);
});

test('mergeEmployeesWithRosterFallback merges live Firestore records with missing roster members cleanly', () => {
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
});
