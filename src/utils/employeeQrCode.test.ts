import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EMPLOYEE_QR_QUERY_PARAM,
  buildEmployeeQrFilename,
  buildEmployeeQrUrl,
  filterEmployeesForQrGenerator,
  hasMalformedEmployeeQrParam,
  isValidEmployeeQrId,
  looksLikeEmployeeQrText,
  parseEmployeeQrLink,
  parseEmployeeQrPayload,
} from './employeeQrCode';

test('isValidEmployeeQrId accepts Firestore-safe IDs and rejects invalid ones', () => {
  assert.equal(isValidEmployeeQrId('emp-1'), true);
  assert.equal(isValidEmployeeQrId('emp_abc123-XYZ_99'), true);
  assert.equal(isValidEmployeeQrId('a'.repeat(128)), true);
  assert.equal(isValidEmployeeQrId(''), false);
  assert.equal(isValidEmployeeQrId('a'.repeat(129)), false);
  assert.equal(isValidEmployeeQrId('../admins/foo'), false);
  assert.equal(isValidEmployeeQrId('emp 1'), false);
  assert.equal(isValidEmployeeQrId('emp?x=1'), false);
  assert.equal(isValidEmployeeQrId(null), false);
});

test('buildEmployeeQrUrl supports root, GitHub Pages subpath, and localhost without PII', () => {
  const prod = buildEmployeeQrUrl({
    origin: 'https://nfa-leave-card-ph.ai.studio',
    pathname: '/',
    employeeId: 'emp-1',
  });
  assert.equal(prod, `https://nfa-leave-card-ph.ai.studio/?${EMPLOYEE_QR_QUERY_PARAM}=emp-1`);

  const ghPages = buildEmployeeQrUrl({
    origin: 'https://nfa-leave-ledger.github.io',
    pathname: '/NFA-Leave-Card/',
    employeeId: 'emp-mark-ray',
  });
  assert.equal(
    ghPages,
    'https://nfa-leave-ledger.github.io/NFA-Leave-Card/?employeeCard=emp-mark-ray',
  );

  const local = buildEmployeeQrUrl({
    origin: 'http://localhost:3000',
    pathname: '/',
    employeeId: 'emp-42',
  });
  assert.equal(local, 'http://localhost:3000/?employeeCard=emp-42');

  assert.throws(() =>
    buildEmployeeQrUrl({
      origin: 'http://nfa-leave-card-ph.ai.studio',
      pathname: '/',
      employeeId: 'emp-1',
    }),
  );
  assert.throws(() =>
    buildEmployeeQrUrl({
      origin: 'https://nfa-leave-card-ph.ai.studio',
      pathname: '/',
      employeeId: '../secret',
    }),
  );
});

test('parseEmployeeQrLink parses query or hash params and flags malformed params', () => {
  assert.equal(parseEmployeeQrLink('?employeeCard=emp-7'), 'emp-7');
  assert.equal(parseEmployeeQrLink('', '#employeeCard=emp-8'), 'emp-8');
  assert.equal(parseEmployeeQrLink('?foo=bar'), null);
  assert.equal(parseEmployeeQrLink('?employeeCard=../bad'), null);
  assert.equal(hasMalformedEmployeeQrParam('?employeeCard=../bad'), true);
  assert.equal(hasMalformedEmployeeQrParam('?employeeCard='), true);
  assert.equal(hasMalformedEmployeeQrParam('?employeeCard=emp-7'), false);
  assert.equal(hasMalformedEmployeeQrParam('?scanSession=abc'), false);
});

test('parseEmployeeQrPayload enforces strict trusted host and scheme allowlist', () => {
  assert.equal(
    parseEmployeeQrPayload('https://nfa-leave-card-ph.ai.studio/?employeeCard=emp-1'),
    'emp-1',
  );
  assert.equal(
    parseEmployeeQrPayload(
      'https://nfa-leave-ledger.github.io/NFA-Leave-Card/?employeeCard=emp-2',
    ),
    'emp-2',
  );
  assert.equal(
    parseEmployeeQrPayload(
      'https://nfa-leave-card-ph-xyz.asia-southeast1.run.app/?employeeCard=emp-3',
    ),
    'emp-3',
  );
  assert.equal(
    parseEmployeeQrPayload('http://localhost:3000/?employeeCard=emp-4', 'http://localhost:3000'),
    'emp-4',
  );
  assert.equal(
    parseEmployeeQrPayload('https://custom.nfa.gov.ph/?employeeCard=emp-5', 'https://custom.nfa.gov.ph'),
    'emp-5',
  );

  // Untrusted hosts, spoofs, unsafe schemes, embedded userinfo, oversized, pairing links
  assert.equal(parseEmployeeQrPayload('https://evil.example/?employeeCard=emp-1'), null);
  assert.equal(
    parseEmployeeQrPayload('https://nfa-leave-card-ph.ai.studio.evil.example/?employeeCard=emp-1'),
    null,
  );
  assert.equal(parseEmployeeQrPayload('http://nfa-leave-card-ph.ai.studio/?employeeCard=emp-1'), null);
  assert.equal(parseEmployeeQrPayload('javascript:alert(1)?employeeCard=emp-1'), null);
  assert.equal(
    parseEmployeeQrPayload('https://user@nfa-leave-card-ph.ai.studio/?employeeCard=emp-1'),
    null,
  );
  assert.equal(
    parseEmployeeQrPayload('https://nfa-leave-card-ph.ai.studio/?employeeCard=../admins/x'),
    null,
  );
  assert.equal(
    parseEmployeeQrPayload(
      'https://nfa-leave-card-ph.ai.studio/?scanSession=scn_' + 'a'.repeat(40) + '#scanToken=' + 'b'.repeat(48),
    ),
    null,
  );
  assert.equal(looksLikeEmployeeQrText('https://evil.example/?employeeCard=emp-1'), true);
  assert.equal(looksLikeEmployeeQrText('https://example.com'), false);
});

test('buildEmployeeQrFilename creates safe lowercase filenames', () => {
  assert.equal(
    buildEmployeeQrFilename('AMOYAN, MARK RAY E.', '1'),
    'nfa-qr-amoyan-mark-ray-e-card-1.png',
  );
  assert.equal(
    buildEmployeeQrFilename('PEÑA, JOSÉ ../../', '  '),
    'nfa-qr-pena-jose.png',
  );
});

test('filterEmployeesForQrGenerator ranks exact surname matches first and supports prefixes', () => {
  const roster = [
    { id: '3', name: 'BARAN, FHEL JR. U.', cardNumber: '4', position: 'Staff', section: 'AGS' as const },
    { id: '2', name: 'AMOYAN, MARK RAY E.', cardNumber: '1', position: 'CLERK III', section: 'FIN' as const },
    { id: '1', name: 'AMOYAN, GLADYS O.', cardNumber: '3', position: 'Staff', section: 'AGS' as const },
    { id: '4', name: 'AMOYANO, TEST A.', cardNumber: '12', position: 'Staff', section: 'OBM' as const },
  ];

  const byExactSurname = filterEmployeesForQrGenerator(roster, 'AMOYAN');
  assert.deepEqual(
    byExactSurname.map((e) => e.id),
    ['1', '2', '4'],
  );

  const byPrefix = filterEmployeesForQrGenerator(roster, 'amoy');
  assert.deepEqual(
    byPrefix.map((e) => e.id),
    ['1', '2', '4'],
  );

  const byFull = filterEmployeesForQrGenerator(roster, 'Mark Ray Amoyan');
  assert.deepEqual(
    byFull.map((e) => e.id),
    ['2'],
  );

  const empty = filterEmployeesForQrGenerator(roster, '');
  assert.deepEqual(
    empty.map((e) => e.id),
    ['1', '2', '4', '3'],
  );
});
