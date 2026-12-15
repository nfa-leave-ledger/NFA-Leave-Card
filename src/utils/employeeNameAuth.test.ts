import assert from 'node:assert/strict';
import test from 'node:test';
import { SEED_EMPLOYEES } from '../data/seedEmployees';
import {
  doesEmployeeNameMatchQuery,
  matchEmployeesByName,
  parseStoredEmployeeName,
  validateEmployeeNameQuery,
} from './employeeNameAuth';

test('parseStoredEmployeeName parses NFA "SURNAME, FIRST [M.]" and uncomma names', () => {
  assert.deepEqual(parseStoredEmployeeName('AMOYAN, MARK RAY E.'), {
    surnameTokens: ['amoyan'],
    givenTokens: ['mark', 'ray'],
    middleInitial: 'e',
  });

  assert.deepEqual(parseStoredEmployeeName('SUICO, GARY CHRISTIAN M.'), {
    surnameTokens: ['suico'],
    givenTokens: ['gary', 'christian'],
    middleInitial: 'm',
  });

  assert.deepEqual(parseStoredEmployeeName('DELA CRUZ, JUAN'), {
    surnameTokens: ['dela', 'cruz'],
    givenTokens: ['juan'],
    middleInitial: null,
  });

  assert.deepEqual(parseStoredEmployeeName('Juan P. Dela Cruz'), {
    surnameTokens: ['dela', 'cruz'],
    givenTokens: ['juan'],
    middleInitial: 'p',
  });
});

test('doesEmployeeNameMatchQuery matches surname-only and full-name queries with optional middle initial', () => {
  const card = 'AMOYAN, MARK RAY E.';

  assert.equal(doesEmployeeNameMatchQuery(card, 'AMOYAN'), true);
  assert.equal(doesEmployeeNameMatchQuery(card, 'amoyan'), true);
  assert.equal(doesEmployeeNameMatchQuery(card, '  Amoyan  '), true);
  assert.equal(doesEmployeeNameMatchQuery(card, 'AMOYAN, MARK RAY'), true);
  assert.equal(doesEmployeeNameMatchQuery(card, 'AMOYAN, MARK RAY E.'), true);
  assert.equal(doesEmployeeNameMatchQuery(card, 'AMOYAN, MARK RAY E'), true);
  assert.equal(doesEmployeeNameMatchQuery(card, 'Mark Ray Amoyan'), true);
  assert.equal(doesEmployeeNameMatchQuery(card, 'Mark Ray E. Amoyan'), true);
  assert.equal(doesEmployeeNameMatchQuery(card, 'Mark Ray Enriquez Amoyan'), true);
  assert.equal(doesEmployeeNameMatchQuery(card, 'Amoyan Mark Ray'), true);
  assert.equal(doesEmployeeNameMatchQuery(card, 'Mark Amoyan'), true);

  // Conflicting middle initial or wrong/partial-only queries do not match
  assert.equal(doesEmployeeNameMatchQuery(card, 'AMOYAN, MARK RAY C.'), false);
  assert.equal(doesEmployeeNameMatchQuery(card, 'MARK'), false);
  assert.equal(doesEmployeeNameMatchQuery(card, 'AMO'), false);
  assert.equal(doesEmployeeNameMatchQuery(card, 'SUICO'), false);
});

test('doesEmployeeNameMatchQuery handles multi-word surnames and cards without middle initial', () => {
  assert.equal(doesEmployeeNameMatchQuery('DELA CRUZ, JUAN', 'DELA CRUZ'), true);
  assert.equal(doesEmployeeNameMatchQuery('DELA CRUZ, JUAN', 'Juan Dela Cruz'), true);
  assert.equal(doesEmployeeNameMatchQuery('DELA CRUZ, JUAN', 'Juan P. Dela Cruz'), true);
  assert.equal(doesEmployeeNameMatchQuery('DELA CRUZ, JUAN', 'Cruz'), false);
});

test('validateEmployeeNameQuery enforces sensible input without email or tiny fragments', () => {
  assert.ok(validateEmployeeNameQuery(''));
  assert.ok(validateEmployeeNameQuery('A'));
  assert.ok(validateEmployeeNameQuery('amoyan@gmail.com'));
  assert.equal(validateEmployeeNameQuery('AMOYAN'), null);
  assert.equal(validateEmployeeNameQuery('Mark Ray Amoyan'), null);
});

test('matchEmployeesByName returns sorted matching employees for single or shared surnames', () => {
  const employees = [
    { id: 'emp-3', name: 'SUICO, GARY CHRISTIAN M.' },
    { id: 'emp-1', name: 'AMOYAN, MARK RAY E.' },
    { id: 'emp-2', name: 'AMOYAN, ANALYN R.' },
  ];

  const bySurname = matchEmployeesByName(employees, 'AMOYAN');
  assert.deepEqual(
    bySurname.map((e) => e.id),
    ['emp-2', 'emp-1'],
  );

  const exact = matchEmployeesByName(employees, 'Mark Ray Amoyan');
  assert.deepEqual(
    exact.map((e) => e.id),
    ['emp-1'],
  );

  assert.deepEqual(matchEmployeesByName(employees, 'UNKNOWN'), []);
});

test('all 36 official section-assigned NFA employees resolve cleanly by full name, accents, and suffixes', () => {
  assert.equal(SEED_EMPLOYEES.length, 36);

  const counts = SEED_EMPLOYEES.reduce<Record<string, number>>((acc, emp) => {
    const sec = emp.section ?? '';
    acc[sec] = (acc[sec] ?? 0) + 1;
    return acc;
  }, {});
  assert.deepEqual(counts, {
    AGS: 9,
    BSM: 8,
    FIN: 5,
    FM: 7,
    OBM: 3,
    QA: 4,
  });

  // Every roster employee matches their own stored full name uniquely
  for (const emp of SEED_EMPLOYEES) {
    const matches = matchEmployeesByName(SEED_EMPLOYEES, emp.name);
    assert.equal(matches.length, 1, `Expected unique full-name match for ${emp.name}`);
    assert.equal(matches[0].id, emp.id);
  }

  // Diacritics / tilde-free typing matches LOGROÑO and NIÑA
  assert.equal(matchEmployeesByName(SEED_EMPLOYEES, 'Logrono')[0]?.name, 'LOGROÑO, MA. LOIDA FE B.');
  assert.equal(
    matchEmployeesByName(SEED_EMPLOYEES, 'Ma. Loida Fe Logrono')[0]?.name,
    'LOGROÑO, MA. LOIDA FE B.',
  );
  assert.equal(
    matchEmployeesByName(SEED_EMPLOYEES, 'Nina Joyce Miraflor')[0]?.name,
    'MIRAFLOR, NIÑA JOYCE B.',
  );

  // Suffixes with or without middle initial match Fhel Jr. Baran
  assert.equal(matchEmployeesByName(SEED_EMPLOYEES, 'Baran')[0]?.name, 'BARAN, FHEL JR. U.');
  assert.equal(matchEmployeesByName(SEED_EMPLOYEES, 'Fhel Baran')[0]?.name, 'BARAN, FHEL JR. U.');
  assert.equal(
    matchEmployeesByName(SEED_EMPLOYEES, 'Fhel Jr Baran')[0]?.name,
    'BARAN, FHEL JR. U.',
  );

  // Unique surname SANTOS resolves straight to SANTOS, MICHELLE T.
  const santosMatches = matchEmployeesByName(SEED_EMPLOYEES, 'Santos');
  assert.equal(santosMatches.length, 1);
  assert.equal(santosMatches[0]?.name, 'SANTOS, MICHELLE T.');
  assert.equal(santosMatches[0]?.section, 'QA');
});

