import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CACHED_ADMIN_SESSION_KEY,
  PENDING_OFFLINE_WRITES_KEY,
  type StorageLike,
  clearCachedAdminSession,
  clearPendingOfflineWrites,
  formatOfflineActionError,
  getManualOfflineMode,
  getPendingOfflineWriteCount,
  incrementPendingOfflineWrites,
  isBrowserOnline,
  isEffectiveOffline,
  isOfflineFirestoreError,
  loadCachedAdminSession,
  saveCachedAdminSession,
  setManualOfflineMode,
  subscribeOfflineState,
} from './offlineMode';

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (key) => (map.has(key) ? (map.get(key) ?? null) : null),
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

test('manual offline mode persists, notifies subscribers, and combines with navigator.onLine', () => {
  const storage = createMemoryStorage();
  let notifications = 0;
  const unsubscribe = subscribeOfflineState(() => {
    notifications += 1;
  });

  try {
    assert.equal(getManualOfflineMode(storage), false);
    assert.equal(isBrowserOnline({ onLine: true }), true);
    assert.equal(isBrowserOnline({ onLine: false }), false);
    assert.equal(isEffectiveOffline({ storage, navigatorLike: { onLine: true } }), false);
    assert.equal(isEffectiveOffline({ storage, navigatorLike: { onLine: false } }), true);

    setManualOfflineMode(true, storage);
    assert.equal(getManualOfflineMode(storage), true);
    assert.equal(isEffectiveOffline({ storage, navigatorLike: { onLine: true } }), true);
    assert.equal(notifications, 1);

    setManualOfflineMode(false, storage);
    assert.equal(getManualOfflineMode(storage), false);
    assert.equal(isEffectiveOffline({ storage, navigatorLike: { onLine: true } }), false);
    assert.equal(notifications, 2);
  } finally {
    unsubscribe();
  }
});

test('pending offline write counter increments, handles corrupt values, and clears cleanly', () => {
  const storage = createMemoryStorage();
  assert.equal(getPendingOfflineWriteCount(storage), 0);

  storage.setItem(PENDING_OFFLINE_WRITES_KEY, 'not-a-number');
  assert.equal(getPendingOfflineWriteCount(storage), 0);

  storage.setItem(PENDING_OFFLINE_WRITES_KEY, '-5');
  assert.equal(getPendingOfflineWriteCount(storage), 0);

  assert.equal(incrementPendingOfflineWrites(1, storage), 1);
  assert.equal(incrementPendingOfflineWrites(3, storage), 4);
  assert.equal(incrementPendingOfflineWrites(0, storage), 4);
  assert.equal(incrementPendingOfflineWrites(-2, storage), 4);
  assert.equal(getPendingOfflineWriteCount(storage), 4);

  clearPendingOfflineWrites(storage);
  assert.equal(getPendingOfflineWriteCount(storage), 0);
});

test('cached admin session matches uid and normalized email only and rejects expired/corrupt data', () => {
  const storage = createMemoryStorage();
  const now = 1_700_000_000_000;

  saveCachedAdminSession(
    {
      uid: 'uid-admin-1',
      email: 'Admin@Example.com ',
      isAdmin: true,
      admins: [
        {
          id: 'admin-example-com',
          email: 'ADMIN@example.com',
          displayName: 'Primary Admin',
          addedByUid: 'uid-admin-1',
          addedByEmail: '',
          createdAt: '',
          isPrimary: true,
        },
      ],
      cachedAt: now,
    },
    storage,
  );

  const loaded = loadCachedAdminSession('uid-admin-1', 'admin@example.com', storage, now + 1000);
  assert.ok(loaded);
  assert.equal(loaded.isAdmin, true);
  assert.equal(loaded.admins.length, 1);
  assert.equal(loaded.admins[0].email, 'admin@example.com');

  assert.equal(loadCachedAdminSession('uid-other', 'admin@example.com', storage, now + 1000), null);
  assert.equal(loadCachedAdminSession('uid-admin-1', 'other@example.com', storage, now + 1000), null);

  // Expired (> 90 days)
  const afterExpiry = now + 91 * 24 * 60 * 60 * 1000;
  assert.equal(loadCachedAdminSession('uid-admin-1', 'admin@example.com', storage, afterExpiry), null);

  // Corrupt JSON
  storage.setItem(CACHED_ADMIN_SESSION_KEY, '{bad-json');
  assert.equal(loadCachedAdminSession('uid-admin-1', 'admin@example.com', storage, now), null);

  // Non-admin clears existing cache
  saveCachedAdminSession(
    { uid: 'uid-admin-1', email: 'admin@example.com', isAdmin: true, admins: [], cachedAt: now },
    storage,
  );
  saveCachedAdminSession(
    { uid: 'uid-admin-1', email: 'admin@example.com', isAdmin: false, admins: [], cachedAt: now },
    storage,
  );
  assert.equal(loadCachedAdminSession('uid-admin-1', 'admin@example.com', storage, now), null);

  clearCachedAdminSession(storage);
});

test('isOfflineFirestoreError detects offline/unavailable errors and excludes permission errors', () => {
  assert.equal(isOfflineFirestoreError({ code: 'unavailable', message: 'client offline' }), true);
  assert.equal(
    isOfflineFirestoreError(new Error('Failed to get document because the client is offline.')),
    true,
  );
  assert.equal(isOfflineFirestoreError(new Error('Failed to get document from cache.')), true);
  assert.equal(isOfflineFirestoreError({ code: 'auth/network-request-failed' }), true);
  assert.equal(
    isOfflineFirestoreError({ code: 'permission-denied', message: 'Missing or insufficient permissions.' }),
    false,
  );
  assert.equal(isOfflineFirestoreError(new Error('Invalid argument')), false);
  assert.equal(isOfflineFirestoreError(null), false);
});

test('formatOfflineActionError distinguishes manual offline mode from missing internet', () => {
  assert.equal(
    formatOfflineActionError('Scanning requires a live connection.', {
      isManualOffline: true,
      isBrowserOnline: true,
    }),
    'Scanning requires a live connection. Switch back to Online mode and try again.',
  );
  assert.equal(
    formatOfflineActionError('Scanning requires a live connection.', {
      isManualOffline: false,
      isBrowserOnline: false,
    }),
    'Scanning requires a live connection. Connect to the internet and try again.',
  );
});
