import assert from 'node:assert/strict';
import test from 'node:test';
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
