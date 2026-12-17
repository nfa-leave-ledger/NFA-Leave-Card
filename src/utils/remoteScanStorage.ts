import {
  Timestamp,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
  type Unsubscribe,
} from 'firebase/firestore';
import { isValidScanTargetMode, type ScanTargetMode, type ScannedCredentialFields } from './credentialScanner';
import { OperationType, db, handleFirestoreError } from './firebase';
import {
  SCAN_SESSION_TTL_MS,
  buildRemoteScanUrl,
  countDetectedRemoteFields,
  generateScanSessionCredentials,
  isValidScanSessionId,
  isValidScanToken,
  sanitizeRemoteCredentials,
  toFullScannedCredentials,
  type RemoteScanSessionStatus,
} from './remoteScanSession';

const SCAN_SESSIONS_COLLECTION = 'scanSessions';
// Grace buffer when checking expiry against the phone's local clock; Firestore rules
// enforce the authoritative 5-minute server-clock TTL on submit.
const CLIENT_CLOCK_SKEW_BUFFER_MS = 60_000;

export interface CreatedRemoteScanSession {
  sessionId: string;
  token: string;
  url: string;
  expiresAtMs: number;
}

export interface RemoteScanSessionMeta {
  sessionId: string;
  target: ScanTargetMode;
  status: RemoteScanSessionStatus;
  createdAtMs: number | null;
}

export interface CompletedRemoteScanPayload {
  credentials: ScannedCredentialFields;
  detectedCount: number;
}

function readTimestampMs(value: unknown): number | null {
  if (value instanceof Timestamp) {
    return value.toMillis();
  }
  if (
    typeof value === 'object' &&
    value !== null &&
    'toMillis' in value &&
    typeof (value as { toMillis?: unknown }).toMillis === 'function'
  ) {
    try {
      const ms = (value as { toMillis: () => number }).toMillis();
      return Number.isFinite(ms) ? ms : null;
    } catch {
      return null;
    }
  }
  return null;
}

export async function createRemoteScanSession(
  target: ScanTargetMode,
): Promise<CreatedRemoteScanSession> {
  if (typeof window === 'undefined') {
    throw new Error('QR pairing is only available in the browser.');
  }
  if (!isValidScanTargetMode(target)) {
    throw new Error('Unsupported scan target.');
  }

  const { sessionId, token, tokenHash } = await generateScanSessionCredentials();
  const url = buildRemoteScanUrl({
    origin: window.location.origin,
    pathname: window.location.pathname,
    sessionId,
    token,
  });

  const path = `${SCAN_SESSIONS_COLLECTION}/${sessionId}`;
  try {
    await setDoc(doc(db, SCAN_SESSIONS_COLLECTION, sessionId), {
      sessionId,
      tokenHash,
      target,
      status: 'pending',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }

  return {
    sessionId,
    token,
    url,
    expiresAtMs: Date.now() + SCAN_SESSION_TTL_MS,
  };
}

export type FetchRemoteSessionResult =
  | { state: 'ready'; meta: RemoteScanSessionMeta }
  | { state: 'used' }
  | { state: 'expired' }
  | { state: 'missing' };

export async function fetchRemoteScanSession(
  sessionId: string,
): Promise<FetchRemoteSessionResult> {
  if (!isValidScanSessionId(sessionId)) {
    return { state: 'missing' };
  }

  const path = `${SCAN_SESSIONS_COLLECTION}/${sessionId}`;
  try {
    const snap = await getDoc(doc(db, SCAN_SESSIONS_COLLECTION, sessionId));
    if (!snap.exists()) {
      return { state: 'missing' };
    }
    const data = snap.data() as Record<string, unknown>;
    const target = data.target;
    const status = data.status;
    if (!isValidScanTargetMode(target) || (status !== 'pending' && status !== 'completed')) {
      return { state: 'missing' };
    }
    if (status === 'completed') {
      return { state: 'used' };
    }
    const createdAtMs = readTimestampMs(data.createdAt);
    if (
      createdAtMs !== null &&
      Date.now() - createdAtMs > SCAN_SESSION_TTL_MS + CLIENT_CLOCK_SKEW_BUFFER_MS
    ) {
      return { state: 'expired' };
    }
    return {
      state: 'ready',
      meta: {
        sessionId,
        target,
        status,
        createdAtMs,
      },
    };
  } catch (error) {
    const code = (error as { code?: string } | null)?.code ?? '';
    if (code === 'permission-denied') {
      return { state: 'expired' };
    }
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export function subscribeToRemoteScanSession(params: {
  sessionId: string;
  target: ScanTargetMode;
  onCompleted: (payload: CompletedRemoteScanPayload) => void;
  onError: (message: string) => void;
}): Unsubscribe {
  const { sessionId, target, onCompleted, onError } = params;
  const path = `${SCAN_SESSIONS_COLLECTION}/${sessionId}`;
  let delivered = false;

  return onSnapshot(
    doc(db, SCAN_SESSIONS_COLLECTION, sessionId),
    (snap) => {
      if (delivered || !snap.exists()) return;
      const data = snap.data() as Record<string, unknown>;
      if (data.status !== 'completed') return;
      const rawCreds =
        typeof data.credentials === 'object' && data.credentials !== null
          ? (data.credentials as Record<string, unknown>)
          : {};
      const sanitized = sanitizeRemoteCredentials(rawCreds, target, { preserveRawEdits: true });
      const detectedCount = countDetectedRemoteFields(sanitized, target);
      if (detectedCount <= 0) {
        return;
      }
      delivered = true;
      onCompleted({
        credentials: toFullScannedCredentials(sanitized),
        detectedCount,
      });
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch {
        // Structured error already logged by handleFirestoreError
      }
      const code = (error as { code?: string } | null)?.code ?? '';
      onError(
        code === 'permission-denied'
          ? 'This QR code has expired. Generate a new QR code to scan from your phone.'
          : 'Lost connection while waiting for your phone. Please generate a new QR code.',
      );
    },
  );
}

export async function submitRemoteScanSession(params: {
  sessionId: string;
  token: string;
  target: ScanTargetMode;
  credentials: Partial<Record<string, unknown>>;
}): Promise<number> {
  const { sessionId, token, target, credentials } = params;
  if (!isValidScanSessionId(sessionId) || !isValidScanToken(token)) {
    throw new Error('This QR scan link is invalid. Please scan a fresh QR code.');
  }
  if (!isValidScanTargetMode(target)) {
    throw new Error('Unsupported scan target.');
  }

  const sanitized = sanitizeRemoteCredentials(credentials, target, { preserveRawEdits: true });
  const detectedCount = countDetectedRemoteFields(sanitized, target);
  if (detectedCount <= 0) {
    throw new Error('Enter or scan at least one detail before sending to the computer.');
  }

  const path = `${SCAN_SESSIONS_COLLECTION}/${sessionId}`;
  try {
    await updateDoc(doc(db, SCAN_SESSIONS_COLLECTION, sessionId), {
      status: 'completed',
      submittedToken: token,
      credentials: sanitized,
      detectedCount,
      updatedAt: serverTimestamp(),
    });
    return detectedCount;
  } catch (error) {
    const code = (error as { code?: string } | null)?.code ?? '';
    if (code === 'permission-denied' || code === 'not-found') {
      throw new Error(
        'This QR code has expired or was already used. Generate a new QR code on your computer and try again.',
      );
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteRemoteScanSession(sessionId: string): Promise<void> {
  if (!isValidScanSessionId(sessionId)) return;
  try {
    await deleteDoc(doc(db, SCAN_SESSIONS_COLLECTION, sessionId));
  } catch {
    // Best-effort cleanup; expired sessions are blocked by Firestore rules automatically.
  }
}
