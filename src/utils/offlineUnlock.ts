import type { StorageLike } from './offlineMode';

export interface OfflineUnlockRecord {
  uid: string;
  email: string;
  displayName: string;
  saltBase64: string;
  hashBase64: string;
  iterations: number;
  createdAt: number;
  updatedAt: number;
}

export interface OfflineLockState {
  locked: true;
  uid: string;
  email: string;
  lockedAt: number;
}

interface ThrottleEntry {
  failedAttempts: number;
  lockedUntil: number;
}

export type OfflineUnlockVerifyResult =
  | { ok: true }
  | {
      ok: false;
      reason: 'unsupported' | 'missing' | 'mismatch' | 'invalid' | 'locked';
      message: string;
      retryAfterSeconds?: number;
    };

export const OFFLINE_UNLOCK_RECORDS_KEY = 'nfa_offline_unlock_records_v1';
export const OFFLINE_APP_LOCK_KEY = 'nfa_offline_app_lock_v1';
export const OFFLINE_UNLOCK_THROTTLE_KEY = 'nfa_offline_unlock_throttle_v1';

export const OFFLINE_PASSCODE_MIN_LENGTH = 6;
export const OFFLINE_PASSCODE_MAX_LENGTH = 128;
const PBKDF2_ITERATIONS = 210_000;
const PBKDF2_KEY_BITS = 256;
const SALT_BYTES = 16;
const MAX_STORED_RECORDS = 20;
const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_DURATION_MS = 30_000;

function getDefaultStorage(): StorageLike | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // Restricted storage environment
  }
  return null;
}

function normalizeEmail(email: string | null | undefined): string {
  return (email ?? '').trim().toLowerCase();
}

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(base64: string): Uint8Array | null {
  try {
    if (typeof Buffer !== 'undefined') {
      return new Uint8Array(Buffer.from(base64, 'base64'));
    }
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length || a.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

export function isOfflineUnlockSupported(): boolean {
  return Boolean(
    typeof globalThis.crypto !== 'undefined' &&
      globalThis.crypto.subtle &&
      typeof globalThis.crypto.getRandomValues === 'function',
  );
}

async function derivePasscodeHash(
  passcode: string,
  salt: Uint8Array,
  iterations: number,
): Promise<Uint8Array> {
  const encoder = new TextEncoder();
  const keyMaterial = await globalThis.crypto.subtle.importKey(
    'raw',
    encoder.encode(passcode),
    { name: 'PBKDF2' },
    false,
    ['deriveBits'],
  );
  const derived = await globalThis.crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: salt as unknown as BufferSource,
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    PBKDF2_KEY_BITS,
  );
  return new Uint8Array(derived);
}

export function validateOfflinePasscodeInput(
  passcode: string,
  confirmPasscode?: string,
): string | null {
  if (passcode.trim().length === 0) {
    return 'Enter an offline PIN or password.';
  }
  if (passcode.length < OFFLINE_PASSCODE_MIN_LENGTH) {
    return `Offline PIN or password must be at least ${OFFLINE_PASSCODE_MIN_LENGTH} characters.`;
  }
  if (passcode.length > OFFLINE_PASSCODE_MAX_LENGTH) {
    return `Offline PIN or password must be ${OFFLINE_PASSCODE_MAX_LENGTH} characters or fewer.`;
  }
  if (confirmPasscode !== undefined && passcode !== confirmPasscode) {
    return 'Offline PIN/password and confirmation do not match.';
  }
  return null;
}

export function maskEmailHint(email: string | null | undefined): string {
  const normalized = normalizeEmail(email);
  const atIndex = normalized.indexOf('@');
  if (atIndex <= 0) return '';
  const local = normalized.slice(0, atIndex);
  const domain = normalized.slice(atIndex + 1);
  if (!domain) return '';
  const prefix = local.slice(0, Math.min(2, local.length));
  return `${prefix}•••@${domain}`;
}

function readRecordsMap(
  storage: StorageLike | null = getDefaultStorage(),
): Record<string, OfflineUnlockRecord> {
  if (!storage) return {};
  try {
    const raw = storage.getItem(OFFLINE_UNLOCK_RECORDS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const clean: Record<string, OfflineUnlockRecord> = {};
    let count = 0;
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (count >= MAX_STORED_RECORDS) break;
      if (!value || typeof value !== 'object') continue;
      const rec = value as Partial<OfflineUnlockRecord>;
      const email = normalizeEmail(rec.email || key);
      if (
        !email ||
        typeof rec.uid !== 'string' ||
        !rec.uid.trim() ||
        typeof rec.saltBase64 !== 'string' ||
        !rec.saltBase64 ||
        typeof rec.hashBase64 !== 'string' ||
        !rec.hashBase64 ||
        typeof rec.iterations !== 'number' ||
        !Number.isInteger(rec.iterations) ||
        rec.iterations < 10_000
      ) {
        continue;
      }
      clean[email] = {
        uid: rec.uid.trim(),
        email,
        displayName: typeof rec.displayName === 'string' ? rec.displayName.slice(0, 120) : email,
        saltBase64: rec.saltBase64,
        hashBase64: rec.hashBase64,
        iterations: rec.iterations,
        createdAt: typeof rec.createdAt === 'number' ? rec.createdAt : 0,
        updatedAt: typeof rec.updatedAt === 'number' ? rec.updatedAt : 0,
      };
      count += 1;
    }
    return clean;
  } catch {
    return {};
  }
}

function writeRecordsMap(
  map: Record<string, OfflineUnlockRecord>,
  storage: StorageLike | null = getDefaultStorage(),
): void {
  if (!storage) return;
  try {
    if (Object.keys(map).length === 0) {
      storage.removeItem(OFFLINE_UNLOCK_RECORDS_KEY);
    } else {
      storage.setItem(OFFLINE_UNLOCK_RECORDS_KEY, JSON.stringify(map));
    }
  } catch {
    // Ignore storage quota errors
  }
}

function readThrottleMap(
  storage: StorageLike | null = getDefaultStorage(),
): Record<string, ThrottleEntry> {
  if (!storage) return {};
  try {
    const raw = storage.getItem(OFFLINE_UNLOCK_THROTTLE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const clean: Record<string, ThrottleEntry> = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (!value || typeof value !== 'object') continue;
      const entry = value as Partial<ThrottleEntry>;
      const failedAttempts =
        typeof entry.failedAttempts === 'number' && Number.isFinite(entry.failedAttempts)
          ? Math.max(0, Math.floor(entry.failedAttempts))
          : 0;
      const lockedUntil =
        typeof entry.lockedUntil === 'number' && Number.isFinite(entry.lockedUntil)
          ? Math.max(0, entry.lockedUntil)
          : 0;
      clean[normalizeEmail(key)] = { failedAttempts, lockedUntil };
    }
    return clean;
  } catch {
    return {};
  }
}

function writeThrottleMap(
  map: Record<string, ThrottleEntry>,
  storage: StorageLike | null = getDefaultStorage(),
): void {
  if (!storage) return;
  try {
    if (Object.keys(map).length === 0) {
      storage.removeItem(OFFLINE_UNLOCK_THROTTLE_KEY);
    } else {
      storage.setItem(OFFLINE_UNLOCK_THROTTLE_KEY, JSON.stringify(map));
    }
  } catch {
    // Ignore storage errors
  }
}

export async function saveOfflineUnlockCredential(
  params: {
    uid: string;
    email: string;
    displayName?: string;
    passcode: string;
  },
  storage: StorageLike | null = getDefaultStorage(),
  now = Date.now(),
): Promise<void> {
  if (!isOfflineUnlockSupported()) {
    throw new Error('Offline unlock is not supported in this browser.');
  }
  if (!storage) {
    throw new Error('Local device storage is unavailable.');
  }
  const uid = params.uid.trim();
  const email = normalizeEmail(params.email);
  if (!uid || !email) {
    throw new Error('An authorized admin email is required to set up offline unlock.');
  }
  const validationError = validateOfflinePasscodeInput(params.passcode);
  if (validationError) {
    throw new Error(validationError);
  }

  const salt = new Uint8Array(SALT_BYTES);
  globalThis.crypto.getRandomValues(salt);
  const hash = await derivePasscodeHash(params.passcode, salt, PBKDF2_ITERATIONS);

  const map = readRecordsMap(storage);
  const existing = map[email];
  map[email] = {
    uid,
    email,
    displayName: (params.displayName ?? '').trim().slice(0, 120) || email,
    saltBase64: bytesToBase64(salt),
    hashBase64: bytesToBase64(hash),
    iterations: PBKDF2_ITERATIONS,
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  };
  writeRecordsMap(map, storage);

  // Reset throttle for this account after updating credentials
  const throttle = readThrottleMap(storage);
  if (throttle[email]) {
    delete throttle[email];
    writeThrottleMap(throttle, storage);
  }
}

export function hasOfflineUnlockForAccount(
  uid: string | null | undefined,
  email: string | null | undefined,
  storage: StorageLike | null = getDefaultStorage(),
): boolean {
  const expectedUid = (uid ?? '').trim();
  const expectedEmail = normalizeEmail(email);
  if (!expectedUid || !expectedEmail) return false;
  const rec = readRecordsMap(storage)[expectedEmail];
  return Boolean(rec && rec.uid === expectedUid);
}

export function removeOfflineUnlockForEmail(
  email: string | null | undefined,
  storage: StorageLike | null = getDefaultStorage(),
): void {
  const key = normalizeEmail(email);
  if (!key || !storage) return;
  const map = readRecordsMap(storage);
  if (map[key]) {
    delete map[key];
    writeRecordsMap(map, storage);
  }
  const throttle = readThrottleMap(storage);
  if (throttle[key]) {
    delete throttle[key];
    writeThrottleMap(throttle, storage);
  }
}

export function getOfflineUnlockThrottleRemainingMs(
  email: string | null | undefined,
  storage: StorageLike | null = getDefaultStorage(),
  now = Date.now(),
): number {
  const key = normalizeEmail(email);
  if (!key) return 0;
  const entry = readThrottleMap(storage)[key];
  if (!entry || entry.lockedUntil <= now) return 0;
  return entry.lockedUntil - now;
}

export async function verifyOfflineUnlockCredential(
  params: {
    email: string;
    passcode: string;
    expectedUid: string;
    expectedEmail: string;
  },
  storage: StorageLike | null = getDefaultStorage(),
  now = Date.now(),
): Promise<OfflineUnlockVerifyResult> {
  if (!isOfflineUnlockSupported()) {
    return {
      ok: false,
      reason: 'unsupported',
      message: 'Offline unlock is not supported in this browser.',
    };
  }

  const enteredEmail = normalizeEmail(params.email);
  const expectedEmail = normalizeEmail(params.expectedEmail);
  const expectedUid = params.expectedUid.trim();

  if (!enteredEmail || !params.passcode) {
    return {
      ok: false,
      reason: 'invalid',
      message: 'Enter your Admin Email Address and Offline PIN/password.',
    };
  }

  const throttleKey = expectedEmail || enteredEmail;
  const throttle = readThrottleMap(storage);
  const currentThrottle = throttle[throttleKey];
  if (currentThrottle && currentThrottle.lockedUntil > now) {
    const retryAfterSeconds = Math.ceil((currentThrottle.lockedUntil - now) / 1000);
    return {
      ok: false,
      reason: 'locked',
      retryAfterSeconds,
      message: `Too many wrong attempts. Try again in ${retryAfterSeconds} second${retryAfterSeconds === 1 ? '' : 's'}.`,
    };
  }

  const recordFail = (
    reason: 'mismatch' | 'invalid',
    message: string,
  ): OfflineUnlockVerifyResult => {
    const prev =
      currentThrottle && currentThrottle.lockedUntil <= now && currentThrottle.lockedUntil > 0
        ? 0
        : currentThrottle?.failedAttempts ?? 0;
    const failedAttempts = prev + 1;
    if (failedAttempts >= MAX_FAILED_ATTEMPTS) {
      throttle[throttleKey] = {
        failedAttempts: 0,
        lockedUntil: now + LOCKOUT_DURATION_MS,
      };
      writeThrottleMap(throttle, storage);
      const retryAfterSeconds = Math.ceil(LOCKOUT_DURATION_MS / 1000);
      return {
        ok: false,
        reason: 'locked',
        retryAfterSeconds,
        message: `Too many wrong attempts. Try again in ${retryAfterSeconds} seconds.`,
      };
    }
    throttle[throttleKey] = { failedAttempts, lockedUntil: 0 };
    writeThrottleMap(throttle, storage);
    return { ok: false, reason, message };
  };

  if (enteredEmail !== expectedEmail) {
    return recordFail(
      'mismatch',
      'That email address does not match the locked admin account on this device.',
    );
  }

  const rec = readRecordsMap(storage)[expectedEmail];
  if (!rec || rec.uid !== expectedUid) {
    return {
      ok: false,
      reason: 'missing',
      message:
        'Offline unlock is not set up for this account yet. Sign in online and enable it in Admin Settings.',
    };
  }

  const salt = base64ToBytes(rec.saltBase64);
  const expectedHash = base64ToBytes(rec.hashBase64);
  if (!salt || !expectedHash) {
    return {
      ok: false,
      reason: 'missing',
      message: 'Stored offline unlock data could not be read. Sign in online to reset it.',
    };
  }

  const derived = await derivePasscodeHash(params.passcode, salt, rec.iterations);
  if (!constantTimeEqual(derived, expectedHash)) {
    return recordFail('invalid', 'Incorrect email address or offline PIN/password.');
  }

  if (throttle[throttleKey]) {
    delete throttle[throttleKey];
    writeThrottleMap(throttle, storage);
  }

  return { ok: true };
}

export function getAppLockState(
  storage: StorageLike | null = getDefaultStorage(),
): OfflineLockState | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(OFFLINE_APP_LOCK_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<OfflineLockState>;
    const uid = typeof parsed?.uid === 'string' ? parsed.uid.trim() : '';
    const email = normalizeEmail(parsed?.email);
    if (parsed?.locked !== true || !uid || !email) {
      return null;
    }
    return {
      locked: true,
      uid,
      email,
      lockedAt: typeof parsed.lockedAt === 'number' ? parsed.lockedAt : 0,
    };
  } catch {
    return null;
  }
}

export function setAppLockState(
  params: { uid: string; email: string; lockedAt?: number },
  storage: StorageLike | null = getDefaultStorage(),
): OfflineLockState | null {
  const uid = params.uid.trim();
  const email = normalizeEmail(params.email);
  if (!uid || !email) return null;
  const state: OfflineLockState = {
    locked: true,
    uid,
    email,
    lockedAt: typeof params.lockedAt === 'number' ? params.lockedAt : Date.now(),
  };
  if (storage) {
    try {
      storage.setItem(OFFLINE_APP_LOCK_KEY, JSON.stringify(state));
    } catch {
      // Ignore storage errors
    }
  }
  return state;
}

export function clearAppLockState(storage: StorageLike | null = getDefaultStorage()): void {
  if (!storage) return;
  try {
    storage.removeItem(OFFLINE_APP_LOCK_KEY);
  } catch {
    // Ignore storage errors
  }
}
