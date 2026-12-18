import type { AdminRecord } from '../types/leave';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface CachedAdminSession {
  uid: string;
  email: string;
  isAdmin: boolean;
  admins: AdminRecord[];
  cachedAt: number;
}

export const MANUAL_OFFLINE_STORAGE_KEY = 'nfa_manual_offline_mode_v1';
export const PENDING_OFFLINE_WRITES_KEY = 'nfa_pending_offline_writes_v1';
export const CACHED_ADMIN_SESSION_KEY = 'nfa_cached_admin_session_v1';
export const OFFLINE_STATE_CHANGED_EVENT = 'nfa-offline-state-changed';

const MAX_PENDING_WRITES = 10_000;
const CACHED_ADMIN_MAX_AGE_MS = 90 * 24 * 60 * 60 * 1000; // 90 days

const listeners = new Set<() => void>();

function getDefaultStorage(): StorageLike | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // Restricted storage context (e.g. sandboxed iframe)
  }
  return null;
}

function normalizeEmailKey(email: string | null | undefined): string {
  return (email ?? '').trim().toLowerCase();
}

export function notifyOfflineStateChanged(): void {
  for (const listener of Array.from(listeners)) {
    try {
      listener();
    } catch {
      // Ignore subscriber errors so one consumer cannot break others
    }
  }
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    try {
      window.dispatchEvent(new CustomEvent(OFFLINE_STATE_CHANGED_EVENT));
    } catch {
      // Ignore event dispatch failures
    }
  }
}

export function isBrowserOnline(
  nav: { onLine?: boolean } | undefined = typeof navigator !== 'undefined' ? navigator : undefined,
): boolean {
  return nav ? nav.onLine !== false : true;
}

export function getManualOfflineMode(storage: StorageLike | null = getDefaultStorage()): boolean {
  if (!storage) return false;
  try {
    return storage.getItem(MANUAL_OFFLINE_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function setManualOfflineMode(
  enabled: boolean,
  storage: StorageLike | null = getDefaultStorage(),
): void {
  if (storage) {
    try {
      if (enabled) {
        storage.setItem(MANUAL_OFFLINE_STORAGE_KEY, '1');
      } else {
        storage.removeItem(MANUAL_OFFLINE_STORAGE_KEY);
      }
    } catch {
      // Ignore storage quota or sandbox errors
    }
  }
  notifyOfflineStateChanged();
}

export function isEffectiveOffline(options?: {
  storage?: StorageLike | null;
  navigatorLike?: { onLine?: boolean };
}): boolean {
  const browserOnline =
    options && 'navigatorLike' in options
      ? isBrowserOnline(options.navigatorLike)
      : isBrowserOnline();
  const manualOffline =
    options && 'storage' in options
      ? getManualOfflineMode(options.storage ?? null)
      : getManualOfflineMode();
  return !browserOnline || manualOffline;
}

export function getPendingOfflineWriteCount(
  storage: StorageLike | null = getDefaultStorage(),
): number {
  if (!storage) return 0;
  try {
    const raw = storage.getItem(PENDING_OFFLINE_WRITES_KEY);
    if (!raw) return 0;
    const parsed = Number.parseInt(raw, 10);
    if (!Number.isFinite(parsed) || parsed <= 0) return 0;
    return Math.min(parsed, MAX_PENDING_WRITES);
  } catch {
    return 0;
  }
}

export function incrementPendingOfflineWrites(
  delta = 1,
  storage: StorageLike | null = getDefaultStorage(),
): number {
  const safeDelta = Number.isFinite(delta) ? Math.max(0, Math.floor(delta)) : 0;
  const current = getPendingOfflineWriteCount(storage);
  if (safeDelta === 0) return current;
  const next = Math.min(current + safeDelta, MAX_PENDING_WRITES);
  if (storage) {
    try {
      storage.setItem(PENDING_OFFLINE_WRITES_KEY, String(next));
    } catch {
      // Ignore storage write errors
    }
  }
  notifyOfflineStateChanged();
  return next;
}

export function clearPendingOfflineWrites(
  storage: StorageLike | null = getDefaultStorage(),
): void {
  const hadPending = getPendingOfflineWriteCount(storage) > 0;
  if (storage) {
    try {
      storage.removeItem(PENDING_OFFLINE_WRITES_KEY);
    } catch {
      // Ignore storage errors
    }
  }
  if (hadPending) {
    notifyOfflineStateChanged();
  }
}

function sanitizeCachedAdmins(raw: unknown): AdminRecord[] {
  if (!Array.isArray(raw)) return [];
  const out: AdminRecord[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Partial<AdminRecord>;
    const email = normalizeEmailKey(rec.email);
    if (!email) continue;
    out.push({
      id: typeof rec.id === 'string' && rec.id.trim() ? rec.id.slice(0, 128) : email,
      email,
      displayName: typeof rec.displayName === 'string' ? rec.displayName.slice(0, 120) : email,
      addedByUid: typeof rec.addedByUid === 'string' ? rec.addedByUid.slice(0, 128) : '',
      addedByEmail: typeof rec.addedByEmail === 'string' ? rec.addedByEmail.slice(0, 160) : '',
      createdAt: typeof rec.createdAt === 'string' ? rec.createdAt.slice(0, 64) : '',
      isPrimary: Boolean(rec.isPrimary),
    });
    if (out.length >= 100) break;
  }
  return out;
}

export function saveCachedAdminSession(
  session: Omit<CachedAdminSession, 'cachedAt'> & { cachedAt?: number },
  storage: StorageLike | null = getDefaultStorage(),
): void {
  if (!storage) return;
  const uid = (session.uid ?? '').trim();
  const email = normalizeEmailKey(session.email);
  if (!uid || !email || !session.isAdmin) {
    clearCachedAdminSession(storage);
    return;
  }
  const payload: CachedAdminSession = {
    uid,
    email,
    isAdmin: true,
    admins: sanitizeCachedAdmins(session.admins),
    cachedAt: typeof session.cachedAt === 'number' ? session.cachedAt : Date.now(),
  };
  try {
    storage.setItem(CACHED_ADMIN_SESSION_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadCachedAdminSession(
  uid: string | null | undefined,
  email: string | null | undefined,
  storage: StorageLike | null = getDefaultStorage(),
  now = Date.now(),
): CachedAdminSession | null {
  if (!storage) return null;
  const expectedUid = (uid ?? '').trim();
  const expectedEmail = normalizeEmailKey(email);
  if (!expectedUid || !expectedEmail) return null;
  try {
    const raw = storage.getItem(CACHED_ADMIN_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedAdminSession>;
    if (
      !parsed ||
      parsed.isAdmin !== true ||
      typeof parsed.uid !== 'string' ||
      typeof parsed.email !== 'string' ||
      parsed.uid.trim() !== expectedUid ||
      normalizeEmailKey(parsed.email) !== expectedEmail
    ) {
      return null;
    }
    const cachedAt = typeof parsed.cachedAt === 'number' ? parsed.cachedAt : 0;
    if (cachedAt <= 0 || now - cachedAt > CACHED_ADMIN_MAX_AGE_MS) {
      storage.removeItem(CACHED_ADMIN_SESSION_KEY);
      return null;
    }
    return {
      uid: expectedUid,
      email: expectedEmail,
      isAdmin: true,
      admins: sanitizeCachedAdmins(parsed.admins),
      cachedAt,
    };
  } catch {
    return null;
  }
}

export function clearCachedAdminSession(storage: StorageLike | null = getDefaultStorage()): void {
  if (!storage) return;
  try {
    storage.removeItem(CACHED_ADMIN_SESSION_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function subscribeOfflineState(listener: () => void): () => void {
  listeners.add(listener);
  if (typeof window === 'undefined') {
    return () => {
      listeners.delete(listener);
    };
  }

  const handleStorage = (event: StorageEvent) => {
    if (
      event.key === null ||
      event.key === MANUAL_OFFLINE_STORAGE_KEY ||
      event.key === PENDING_OFFLINE_WRITES_KEY
    ) {
      listener();
    }
  };

  window.addEventListener('online', listener);
  window.addEventListener('offline', listener);
  window.addEventListener('storage', handleStorage);

  return () => {
    listeners.delete(listener);
    window.removeEventListener('online', listener);
    window.removeEventListener('offline', listener);
    window.removeEventListener('storage', handleStorage);
  };
}

export function isOfflineFirestoreError(error: unknown): boolean {
  if (!error) return false;
  const code =
    typeof error === 'object' && 'code' in error && typeof (error as { code?: unknown }).code === 'string'
      ? (error as { code: string }).code.toLowerCase()
      : '';
  const message = (
    error instanceof Error
      ? error.message
      : typeof error === 'string'
        ? error
        : typeof error === 'object' && 'message' in error && typeof (error as { message?: unknown }).message === 'string'
          ? (error as { message: string }).message
          : ''
  ).toLowerCase();

  if (code === 'permission-denied' || message.includes('missing or insufficient permissions')) {
    return false;
  }

  if (code === 'unavailable' || code === 'auth/network-request-failed') {
    return true;
  }

  return (
    message.includes('the client is offline') ||
    message.includes('failed to get document from cache') ||
    message.includes('failed to get document because the client is offline') ||
    message.includes('network-request-failed') ||
    message.includes('could not reach cloud firestore backend')
  );
}

export function formatOfflineActionError(
  actionDescription: string,
  options?: { isManualOffline?: boolean; isBrowserOnline?: boolean },
): string {
  const manual = options?.isManualOffline ?? getManualOfflineMode();
  const browserOnline = options?.isBrowserOnline ?? isBrowserOnline();
  if (manual && browserOnline) {
    return `${actionDescription} Switch back to Online mode and try again.`;
  }
  return `${actionDescription} Connect to the internet and try again.`;
}
