import assert from 'node:assert/strict';
import test from 'node:test';
import {
  REMOTE_CREDENTIAL_KEYS,
  buildRemoteScanUrl,
  countDetectedRemoteFields,
  formatCountdown,
  generateScanSessionCredentials,
  hasMalformedRemoteScanParam,
  hashScanToken,
  isPrivatePreviewHost,
  isValidScanSessionId,
  isValidScanToken,
  isValidScanTokenHash,
  looksLikePairingQrText,
  parsePairingQrPayload,
  parseRemoteScanLink,
  sanitizeRemoteCredentials,
  toFullScannedCredentials,
} from './remoteScanSession';

test('generateScanSessionCredentials produces CSPRNG ID, token, and matching SHA-256 hash', async () => {
  const first = await generateScanSessionCredentials();
  const second = await generateScanSessionCredentials();

  assert.equal(isValidScanSessionId(first.sessionId), true);
  assert.equal(isValidScanToken(first.token), true);
  assert.equal(isValidScanTokenHash(first.tokenHash), true);
  assert.equal(first.tokenHash, await hashScanToken(first.token));
  assert.notEqual(first.sessionId, second.sessionId);
  assert.notEqual(first.token, second.token);

  assert.equal(isValidScanSessionId('scn_short'), false);
  assert.equal(isValidScanSessionId('bad_' + 'a'.repeat(40)), false);
  assert.equal(isValidScanSessionId('../escape'), false);
  assert.equal(isValidScanToken('A'.repeat(48)), false);
  assert.equal(isValidScanToken('a'.repeat(47)), false);
});

test('buildRemoteScanUrl places sessionId in query and secret token only in fragment for root and subpath hosts', () => {
  const sessionId = 'scn_' + 'a'.repeat(40);
  const token = 'b'.repeat(48);

  const ghUrl = buildRemoteScanUrl({
    origin: 'https://nfa-leave-ledger.github.io',
    pathname: '/NFA-Leave-Card/',
    sessionId,
    token,
  });
  const parsedGh = new URL(ghUrl);
  assert.equal(parsedGh.pathname, '/NFA-Leave-Card/');
  assert.equal(parsedGh.searchParams.get('scanSession'), sessionId);
  assert.equal(parsedGh.searchParams.get('scanToken'), null);
  assert.equal(parsedGh.hash, `#scanToken=${token}`);

  const extracted = parseRemoteScanLink(parsedGh.search, parsedGh.hash);
  assert.deepEqual(extracted, { sessionId, token });

  const localUrl = buildRemoteScanUrl({
    origin: 'http://localhost:3000',
    pathname: '/',
    sessionId,
    token,
  });
  assert.equal(localUrl.startsWith('http://localhost:3000/?scanSession=scn_'), true);

  // Reject plain http on non-localhost and javascript: schemes
  assert.throws(() =>
    buildRemoteScanUrl({
      origin: 'http://example.com',
      pathname: '/',
      sessionId,
      token,
    }),
  );
  assert.throws(() =>
    buildRemoteScanUrl({
      origin: 'javascript:alert(1)',
      pathname: '/',
      sessionId,
      token,
    }),
  );
});

test('parseRemoteScanLink rejects missing token, query-only token, and malformed IDs', () => {
  const sessionId = 'scn_' + '0'.repeat(40);
  const token = 'f'.repeat(48);

  assert.equal(parseRemoteScanLink('', ''), null);
  assert.equal(hasMalformedRemoteScanParam('', ''), false);
  assert.equal(parseRemoteScanLink(`?scanSession=${sessionId}`, ''), null);
  assert.equal(hasMalformedRemoteScanParam(`?scanSession=${sessionId}`, ''), true);
  // Token mistakenly placed in query string must not be accepted
  assert.equal(parseRemoteScanLink(`?scanSession=${sessionId}&scanToken=${token}`, ''), null);
  assert.equal(parseRemoteScanLink(`?scanSession=bad`, `#scanToken=${token}`), null);
  assert.equal(hasMalformedRemoteScanParam(`?scanSession=bad`, `#scanToken=${token}`), true);
  assert.deepEqual(parseRemoteScanLink(`?scanSession=${sessionId}`, `#scanToken=${token}`), {
    sessionId,
    token,
  });
  assert.equal(hasMalformedRemoteScanParam(`?scanSession=${sessionId}`, `#scanToken=${token}`), false);
});

test('sanitizeRemoteCredentials strips passwords, blocks ghost keys, and minimizes fields per target', () => {
  const raw = {
    name: 'AMOYAN, MARK RAY E.',
    cardNumber: '1',
    email: 'MARK@EXAMPLE.COM',
    password: 'SuperSecretPassword123!',
    contactNumber: '09171234567',
    position: 'Clerk III',
    employmentStatus: 'Permanent',
    civilStatus: 'Single',
    entranceToDuty: 'July 20, 2015',
    directorateOffice: 'DDN',
    section: 'BSM',
    initialVlBalance: '19.097',
    initialSlBalance: '24.417',
    isAdmin: true,
    extraShadow: 'nope',
  };

  // admin-auth: ONLY email & name; password MUST NOT appear as a key or value
  const adminSanitized = sanitizeRemoteCredentials(raw, 'admin-auth');
  assert.deepEqual(Object.keys(adminSanitized).sort(), [...REMOTE_CREDENTIAL_KEYS].sort());
  assert.equal('password' in (adminSanitized as unknown as Record<string, unknown>), false);
  assert.equal('isAdmin' in (adminSanitized as unknown as Record<string, unknown>), false);
  assert.equal(adminSanitized.email, 'mark@example.com');
  assert.equal(adminSanitized.name, 'AMOYAN, MARK RAY E.');
  assert.equal(adminSanitized.contactNumber, '');
  assert.equal(adminSanitized.position, '');
  assert.equal(countDetectedRemoteFields(adminSanitized, 'admin-auth'), 2);

  // Full conversion still keeps password strictly empty
  const fullAdmin = toFullScannedCredentials(adminSanitized);
  assert.equal(fullAdmin.password, '');

  // employee-lookup: ONLY name
  const lookupSanitized = sanitizeRemoteCredentials(raw, 'employee-lookup');
  assert.equal(lookupSanitized.name, 'AMOYAN, MARK RAY E.');
  assert.equal(lookupSanitized.email, '');
  assert.equal(lookupSanitized.position, '');
  assert.equal(countDetectedRemoteFields(lookupSanitized, 'employee-lookup'), 1);

  // profile-contact: ONLY contactNumber & email
  const contactSanitized = sanitizeRemoteCredentials(raw, 'profile-contact');
  assert.equal(contactSanitized.contactNumber, '09171234567');
  assert.equal(contactSanitized.email, 'mark@example.com');
  assert.equal(contactSanitized.name, '');
  assert.equal(countDetectedRemoteFields(contactSanitized, 'profile-contact'), 2);

  // employee-card: 11 card fields, invalid section cleared, password stripped
  const cardSanitized = sanitizeRemoteCredentials({ ...raw, section: 'INVALID', name: 'A'.repeat(300) }, 'employee-card', {
    preserveRawEdits: true,
  });
  assert.equal(cardSanitized.section, '');
  assert.equal(cardSanitized.name.length, 140);
  assert.equal(cardSanitized.contactNumber, '');
  assert.equal(countDetectedRemoteFields(cardSanitized, 'employee-card'), 10);
});

test('isPrivatePreviewHost and formatCountdown behave predictably', () => {
  assert.equal(isPrivatePreviewHost('localhost'), true);
  assert.equal(isPrivatePreviewHost('127.0.0.1'), true);
  assert.equal(isPrivatePreviewHost('ais-dev-abc123.asia-east1.run.app'), true);
  assert.equal(isPrivatePreviewHost('ais-pre-abc123.asia-east1.run.app'), true);
  assert.equal(isPrivatePreviewHost('nfa-leave-card-ph.ai.studio'), false);
  assert.equal(isPrivatePreviewHost('nfa-leave-ledger.github.io'), false);

  assert.equal(formatCountdown(300_000), '5:00');
  assert.equal(formatCountdown(61_200), '1:02');
  assert.equal(formatCountdown(500), '0:01');
  assert.equal(formatCountdown(0), '0:00');
  assert.equal(formatCountdown(-5000), '0:00');
});

test('parsePairingQrPayload accepts only allowlisted HTTPS/local hosts and valid session/token pairs', () => {
  const sessionId = 'scn_' + 'a'.repeat(40);
  const token = 'b'.repeat(48);
  const suffix = `?scanSession=${sessionId}#scanToken=${token}`;

  assert.deepEqual(
    parsePairingQrPayload(`https://nfa-leave-card-ph.ai.studio/${suffix}`),
    { sessionId, token },
  );
  assert.deepEqual(
    parsePairingQrPayload(`  https://nfa-leave-ledger.github.io/NFA-Leave-Card/${suffix}\n`),
    { sessionId, token },
  );
  assert.deepEqual(
    parsePairingQrPayload(`https://nfa-leave-card-ph-349858158413.asia-southeast1.run.app/${suffix}`),
    { sessionId, token },
  );
  assert.deepEqual(
    parsePairingQrPayload(`https://ais-dev-abc123.asia-east1.run.app/${suffix}`),
    { sessionId, token },
  );
  assert.deepEqual(
    parsePairingQrPayload(`https://ais-pre-abc123.asia-east1.run.app/${suffix}`),
    { sessionId, token },
  );
  assert.deepEqual(
    parsePairingQrPayload(`http://localhost:3000/${suffix}`, 'http://localhost:3000'),
    { sessionId, token },
  );
  assert.deepEqual(
    parsePairingQrPayload(`https://custom.nfa.gov.ph/${suffix}`, 'https://custom.nfa.gov.ph'),
    { sessionId, token },
  );

  // Reject untrusted hosts, subdomain spoofs, trailing dot, userinfo, and unsafe schemes
  assert.equal(parsePairingQrPayload(`https://evil.example/${suffix}`), null);
  assert.equal(parsePairingQrPayload(`https://nfa-leave-card-ph.ai.studio.evil.example/${suffix}`), null);
  assert.equal(parsePairingQrPayload(`https://nfa-leave-card-ph.ai.studio./${suffix}`), null);
  assert.equal(parsePairingQrPayload(`https://user:pass@nfa-leave-card-ph.ai.studio/${suffix}`), null);
  assert.equal(parsePairingQrPayload(`http://nfa-leave-card-ph.ai.studio/${suffix}`), null);
  assert.equal(parsePairingQrPayload(`http://evil.example/${suffix}`, 'http://evil.example'), null);
  assert.equal(parsePairingQrPayload(`http://localhost:3000/${suffix}`), null);
  assert.equal(parsePairingQrPayload(`javascript:alert(1)`), null);
  assert.equal(parsePairingQrPayload(`data:text/html,<script>alert(1)</script>`), null);
  assert.equal(parsePairingQrPayload(`https://nfa-leave-card-ph.ai.studio/?scanSession=${sessionId}&scanToken=${token}`), null);
  assert.equal(parsePairingQrPayload(`https://nfa-leave-card-ph.ai.studio/?scanSession=bad#scanToken=${token}`), null);
  assert.equal(parsePairingQrPayload('plain text qr'), null);
  assert.equal(parsePairingQrPayload(`https://nfa-leave-card-ph.ai.studio/${suffix}&pad=${'x'.repeat(2100)}`), null);
  assert.equal(parsePairingQrPayload(null), null);

  assert.equal(looksLikePairingQrText(`https://evil.example/${suffix}`), true);
  assert.equal(looksLikePairingQrText('https://example.com/menu'), false);
});
