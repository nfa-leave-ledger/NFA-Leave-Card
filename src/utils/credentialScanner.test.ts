import test from 'node:test';
import assert from 'node:assert/strict';
import {
  countDetectedCredentialFields,
  isValidScanTargetMode,
  normalizeCivilStatus,
  normalizeEmploymentStatus,
  normalizeScannedCredentials,
  normalizeSectionFromText,
  parseImageDataUrl,
} from './credentialScanner';
import { parseCredentialsFromOcrText } from './ocrCredentialParser';
import { isStaticHostWithoutApi, resolveScanEndpointUrl } from './clientCredentialScanner';

test('parseImageDataUrl accepts valid JPEG/PNG/WebP data URLs and rejects invalid payloads', () => {
  const sampleBase64 = 'a'.repeat(32);
  assert.deepEqual(parseImageDataUrl(`data:image/jpeg;base64,${sampleBase64}`), {
    mimeType: 'image/jpeg',
    base64Data: sampleBase64,
  });
  assert.deepEqual(parseImageDataUrl(`data:image/jpg;base64,${sampleBase64}`), {
    mimeType: 'image/jpeg',
    base64Data: sampleBase64,
  });
  assert.deepEqual(parseImageDataUrl(sampleBase64, 'image/png'), {
    mimeType: 'image/png',
    base64Data: sampleBase64,
  });
  assert.equal(parseImageDataUrl('data:text/plain;base64,aGVsbG8gd29ybGQ='), null);
  assert.equal(parseImageDataUrl('not-base64'), null);
});

test('status, civil status, and section normalizers map document variants cleanly', () => {
  assert.equal(normalizeEmploymentStatus('Regular Plantilla'), 'Permanent');
  assert.equal(normalizeEmploymentStatus('JO'), 'Job Order');
  assert.equal(normalizeCivilStatus('Married'), 'Married');
  assert.equal(normalizeCivilStatus('M'), 'Married');
  assert.equal(normalizeSectionFromText('Finance Section (FIN)'), 'FIN');
  assert.equal(normalizeSectionFromText('Buffer Stock Management'), 'BSM');
  assert.equal(normalizeSectionFromText('Quality Assurance'), 'QA');
});

test('normalizeScannedCredentials preserves Filipino diacritics, extracts balances, and restricts passwords to admin-auth', () => {
  const raw = {
    name: '  LOGROÑO, MA. LOIDA FE B. ',
    cardNumber: ' 24 ',
    email: ' LOIDA.LOGRONO@NFA.GOV.PH ',
    password: 'SecretPass123',
    contactNumber: ' 0917 555 0101 ',
    position: 'Administrative Officer II',
    employmentStatus: 'Permanent',
    civilStatus: 'Married',
    entranceToDuty: 'July 20, 2015',
    directorateOffice: 'ddn',
    section: 'Finance',
    initialVlBalance: '12.375 days',
    initialSlBalance: '8.500',
  };

  const cardResult = normalizeScannedCredentials(raw, 'employee-card');
  assert.equal(cardResult.name, 'LOGROÑO, MA. LOIDA FE B.');
  assert.equal(cardResult.email, 'loida.logrono@nfa.gov.ph');
  assert.equal(cardResult.password, '');
  assert.equal(cardResult.position, 'ADMINISTRATIVE OFFICER II');
  assert.equal(cardResult.directorateOffice, 'DDN');
  assert.equal(cardResult.section, 'FIN');
  assert.equal(cardResult.initialVlBalance, '12.375');
  assert.equal(cardResult.initialSlBalance, '8.5');
  assert.equal(countDetectedCredentialFields(cardResult, 'employee-card'), 11);

  const adminResult = normalizeScannedCredentials(raw, 'admin-auth');
  assert.equal(adminResult.password, 'SecretPass123');
  assert.equal(countDetectedCredentialFields(adminResult, 'admin-auth'), 3);
  assert.equal(isValidScanTargetMode('admin-auth'), true);
  assert.equal(isValidScanTargetMode('unknown'), false);
});

test('parseCredentialsFromOcrText extracts printed NFA leave card headers and contact slips cleanly', () => {
  const leaveCardText = [
    'NATIONAL FOOD AUTHORITY',
    "EMPLOYEE'S LEAVE CARD   Card No. 1",
    'Name: AMOYAN, MARK RAY E.   Employment Status: Permanent   Entrance to Duty: July 20, 2015',
    'Position: Clerk III   Civil Status: Single   Directorate/Office: DDN',
    'BAL. BROUGHT FORWARD   21.779   143.003',
  ].join('\n');

  const card = parseCredentialsFromOcrText(leaveCardText, 'employee-card');
  assert.equal(card.name, 'AMOYAN, MARK RAY E.');
  assert.equal(card.cardNumber, '1');
  assert.equal(card.position, 'CLERK III');
  assert.equal(card.employmentStatus, 'Permanent');
  assert.equal(card.civilStatus, 'Single');
  assert.equal(card.entranceToDuty, 'July 20, 2015');
  assert.equal(card.directorateOffice, 'DDN');
  assert.equal(card.initialVlBalance, '21.779');
  assert.equal(card.initialSlBalance, '143.003');
  assert.equal(card.password, '');

  const lookup = parseCredentialsFromOcrText(
    'NATIONAL FOOD AUTHORITY\nID No: 12\nGLADYS O.\nAMOYAN, GLADYS O.\nTagum City',
    'employee-lookup',
  );
  assert.equal(lookup.name, 'AMOYAN, GLADYS O.');
  assert.equal(countDetectedCredentialFields(lookup, 'employee-lookup'), 1);

  const slip = parseCredentialsFromOcrText(
    'Email: admin@nfa.gov.ph\nMobile: 0917 555 0199\nPassword: TempPass!9',
    'profile-contact',
  );
  assert.equal(slip.email, 'admin@nfa.gov.ph');
  assert.equal(slip.contactNumber, '0917 555 0199');
  assert.equal(slip.password, '');

  const adminSlip = parseCredentialsFromOcrText(
    'Email: admin@nfa.gov.ph\nPassword: TempPass!9',
    'admin-auth',
  );
  assert.equal(adminSlip.password, 'TempPass!9');

  const noise = parseCredentialsFromOcrText('### 12345 ???\nNATIONAL FOOD AUTHORITY', 'employee-lookup');
  assert.equal(noise.name, '');
  assert.equal(countDetectedCredentialFields(noise, 'employee-lookup'), 0);
});

test('resolveScanEndpointUrl validates schemes and isStaticHostWithoutApi detects GitHub Pages without API base', () => {
  assert.equal(resolveScanEndpointUrl(''), '/api/scan-credentials');
  assert.equal(
    resolveScanEndpointUrl('https://nfa-app.run.app///'),
    'https://nfa-app.run.app/api/scan-credentials',
  );
  assert.equal(
    resolveScanEndpointUrl('http://localhost:3000'),
    'http://localhost:3000/api/scan-credentials',
  );
  assert.equal(resolveScanEndpointUrl('http://insecure.example.com'), '/api/scan-credentials');
  assert.equal(resolveScanEndpointUrl('javascript:alert(1)'), '/api/scan-credentials');
  assert.equal(
    resolveScanEndpointUrl('https://nfa-leave-ledger.github.io/NFA-Leave-Card/'),
    '/api/scan-credentials',
  );
  assert.equal(
    resolveScanEndpointUrl('https://nfa-app.run.app/api/scan-credentials/'),
    'https://nfa-app.run.app/api/scan-credentials',
  );

  assert.equal(isStaticHostWithoutApi('nfa-leave-ledger.github.io', ''), true);
  assert.equal(
    isStaticHostWithoutApi(
      'nfa-leave-ledger.github.io',
      'https://nfa-leave-ledger.github.io/NFA-Leave-Card/',
    ),
    true,
  );
  assert.equal(
    isStaticHostWithoutApi('nfa-leave-ledger.github.io', 'https://nfa-app.run.app'),
    false,
  );
  assert.equal(isStaticHostWithoutApi('nfa-app.run.app', ''), false);
  assert.equal(isStaticHostWithoutApi('localhost', ''), false);
});
