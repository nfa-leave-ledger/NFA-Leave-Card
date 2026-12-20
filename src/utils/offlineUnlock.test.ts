import assert from 'node:assert/strict';
import test from 'node:test';
import type { StorageLike } from './offlineMode.ts';
import {
  OFFLINE_UNLOCK_RECORDS_KEY,
  clearAppLockState,
  getAppLockState,
  getOfflineUnlockThrottleRemainingMs,
  hasOfflineUnlockForAccount,
  maskEmailHint,
  removeOfflineUnlockForEmail,
  saveOfflineUnlockCredential,
  setAppLockState,
  validateOfflinePasscodeInput,
  verifyOfflineUnlockCredential,
} from './offlineUnlock.ts';

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

test('validateOfflinePasscodeInput enforces length and confirmation match', () => {
  assert.ok(validateOfflinePasscodeInput(''));
  assert.ok(validateOfflinePasscodeInput('   '));
  assert.ok(validateOfflinePasscodeInput('12345'));
  assert.ok(validateOfflinePasscodeInput('123456', '654321'));
  assert.equal(validateOfflinePasscodeInput('123456', '123456'), null);
  assert.equal(validateOfflinePasscodeInput('my-secret-pass', 'my-secret-pass'), null);
});

test('save and verify offline unlock credential hashes passcode without storing plaintext', async () => {
  const storage = createMemoryStorage();
  const secret = 'Nfa-2026-Pin!';
  await saveOfflineUnlockCredential(
    {
      uid: 'uid-admin-1',
      email: 'Admin@NFA.gov.ph',
      displayName: 'Primary Admin',
      passcode: secret,
    },
    storage,
    1_000,
  );

  const rawStored = storage.getItem(OFFLINE_UNLOCK_RECORDS_KEY) ?? '';
  assert.ok(rawStored.length > 0);
  assert.equal(rawStored.includes(secret), false, 'plaintext passcode must never be stored');

  assert.equal(hasOfflineUnlockForAccount('uid-admin-1', 'admin@nfa.gov.ph', storage), true);
  assert.equal(hasOfflineUnlockForAccount('uid-other', 'admin@nfa.gov.ph', storage), false);

  const ok = await verifyOfflineUnlockCredential(
    {
      email: '  ADMIN@nfa.gov.ph ',
      passcode: secret,
      expectedUid: 'uid-admin-1',
      expectedEmail: 'admin@nfa.gov.ph',
    },
    storage,
    2_000,
  );
  assert.deepEqual(ok, { ok: true });

  const mismatch = await verifyOfflineUnlockCredential(
    {
      email: 'other@nfa.gov.ph',
      passcode: secret,
      expectedUid: 'uid-admin-1',
      expectedEmail: 'admin@nfa.gov.ph',
    },
    storage,
    3_000,
  );
  assert.equal(mismatch.ok, false);
  if (!mismatch.ok) assert.equal(mismatch.reason, 'mismatch');
});

test('verifyOfflineUnlockCredential throttles after 5 consecutive wrong attempts', async () => {
  const storage = createMemoryStorage();
  await saveOfflineUnlockCredential(
    {
      uid: 'uid-1',
      email: 'admin@example.com',
      passcode: 'correct-pin',
    },
    storage,
    1_000,
  );

  for (let i = 1; i <= 4; i += 1) {
    const res = await verifyOfflineUnlockCredential(
      {
        email: 'admin@example.com',
        passcode: 'wrong-pin',
        expectedUid: 'uid-1',
        expectedEmail: 'admin@example.com',
      },
      storage,
      10_000 + i,
    );
    assert.equal(res.ok, false);
    if (!res.ok) assert.equal(res.reason, 'invalid');
  }

  const fifth = await verifyOfflineUnlockCredential(
    {
      email: 'admin@example.com',
      passcode: 'wrong-pin',
      expectedUid: 'uid-1',
      expectedEmail: 'admin@example.com',
    },
    storage,
    10_005,
  );
  assert.equal(fifth.ok, false);
  if (!fifth.ok) assert.equal(fifth.reason, 'locked');
  assert.ok(getOfflineUnlockThrottleRemainingMs('admin@example.com', storage, 15_000) > 0);

  // Even the correct passcode stays blocked during the lockout window
  const duringLockout = await verifyOfflineUnlockCredential(
    {
      email: 'admin@example.com',
      passcode: 'correct-pin',
      expectedUid: 'uid-1',
      expectedEmail: 'admin@example.com',
    },
    storage,
    20_000,
  );
  assert.equal(duringLockout.ok, false);
  if (!duringLockout.ok) assert.equal(duringLockout.reason, 'locked');

  // After the 30s lockout expires, the right passcode works again
  const afterLockout = await verifyOfflineUnlockCredential(
    {
      email: 'admin@example.com',
      passcode: 'correct-pin',
      expectedUid: 'uid-1',
      expectedEmail: 'admin@example.com',
    },
    storage,
    41_000,
  );
  assert.deepEqual(afterLockout, { ok: true });
});

test('app lock state and credential removal persist cleanly', async () => {
  const storage = createMemoryStorage();
  assert.equal(getAppLockState(storage), null);

  setAppLockState({ uid: 'uid-1', email: 'User@NFA.gov.ph', lockedAt: 1234 }, storage);
  assert.deepEqual(getAppLockState(storage), {
    locked: true,
    uid: 'uid-1',
    email: 'user@nfa.gov.ph',
    lockedAt: 1234,
  });

  clearAppLockState(storage);
  assert.equal(getAppLockState(storage), null);

  await saveOfflineUnlockCredential(
    { uid: 'uid-1', email: 'user@nfa.gov.ph', passcode: '123456' },
    storage,
  );
  assert.equal(hasOfflineUnlockForAccount('uid-1', 'user@nfa.gov.ph', storage), true);
  removeOfflineUnlockForEmail('user@nfa.gov.ph', storage);
  assert.equal(hasOfflineUnlockForAccount('uid-1', 'user@nfa.gov.ph', storage), false);

  assert.equal(maskEmailHint('christiansuico678@gmail.com'), 'ch•••@gmail.com');
});
