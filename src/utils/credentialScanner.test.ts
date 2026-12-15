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
