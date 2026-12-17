import type { EmployeeSectionCode } from '../types/leave';
import {
  isValidScanTargetMode,
  normalizeScannedCredentials,
  type ScanTargetMode,
  type ScannedCredentialFields,
} from './credentialScanner';

export const SCAN_SESSION_TTL_MS = 5 * 60 * 1000;
export const SCAN_SESSION_ID_PREFIX = 'scn_';
export const SCAN_SESSION_ID_HEX_LENGTH = 40; // 160 bits of entropy
export const SCAN_SESSION_TOKEN_HEX_LENGTH = 48; // 192 bits of entropy

export const SCAN_SESSION_QUERY_PARAM = 'scanSession';
export const SCAN_SESSION_HASH_PARAM = 'scanToken';

export const SCAN_SESSION_ID_REGEX = /^scn_[a-f0-9]{40}$/;
export const SCAN_SESSION_TOKEN_REGEX = /^[a-f0-9]{48}$/;
export const SCAN_SESSION_TOKEN_HASH_REGEX = /^[a-f0-9]{64}$/;

export const REMOTE_CREDENTIAL_KEYS = [
  'name',
  'cardNumber',
  'email',
  'contactNumber',
  'position',
  'employmentStatus',
  'civilStatus',
  'entranceToDuty',
  'directorateOffice',
  'section',
  'initialVlBalance',
  'initialSlBalance',
] as const;

export type RemoteCredentialKey = (typeof REMOTE_CREDENTIAL_KEYS)[number];

/**
 * Subset of ScannedCredentialFields permitted inside /scanSessions/{sessionId}.
 * Intentionally excludes `password` so secrets are never relayed through Firestore.
 */
export interface RemoteScannedCredentials {
  name: string;
  cardNumber: string;
  email: string;
  contactNumber: string;
  position: string;
  employmentStatus: string;
  civilStatus: string;
  entranceToDuty: string;
  directorateOffice: string;
  section: EmployeeSectionCode;
  initialVlBalance: string;
  initialSlBalance: string;
}

export type RemoteScanSessionStatus = 'pending' | 'completed';

export interface GeneratedScanSessionCredentials {
  sessionId: string;
  token: string;
  tokenHash: string;
}

export interface ParsedRemoteScanLink {
  sessionId: string;
  token: string;
}

export const REMOTE_CREDENTIAL_MAX_LENGTHS: Record<RemoteCredentialKey, number> = {
  name: 140,
  cardNumber: 40,
  email: 160,
  contactNumber: 40,
  position: 140,
  employmentStatus: 40,
  civilStatus: 40,
  entranceToDuty: 60,
  directorateOffice: 120,
  section: 10,
  initialVlBalance: 20,
  initialSlBalance: 20,
};

const VALID_SECTIONS = new Set<EmployeeSectionCode>(['', 'AGS', 'BSM', 'FIN', 'FM', 'OBM', 'QA']);

const ALLOWED_KEYS_BY_TARGET: Record<ScanTargetMode, readonly RemoteCredentialKey[]> = {
  'employee-lookup': ['name'],
  'admin-auth': ['email', 'name'],
  'profile-contact': ['contactNumber', 'email'],
  'employee-card': [
    'name',
    'cardNumber',
    'email',
    'position',
    'employmentStatus',
    'civilStatus',
    'entranceToDuty',
    'directorateOffice',
    'section',
    'initialVlBalance',
    'initialSlBalance',
  ],
};

export function getAllowedRemoteKeysForTarget(target: ScanTargetMode): readonly RemoteCredentialKey[] {
  return ALLOWED_KEYS_BY_TARGET[target];
}

export function isValidScanSessionId(value: unknown): value is string {
  return typeof value === 'string' && SCAN_SESSION_ID_REGEX.test(value);
}

export function isValidScanToken(value: unknown): value is string {
  return typeof value === 'string' && SCAN_SESSION_TOKEN_REGEX.test(value);
}

export function isValidScanTokenHash(value: unknown): value is string {
  return typeof value === 'string' && SCAN_SESSION_TOKEN_HASH_REGEX.test(value);
}

function bytesToLowerHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

function randomLowerHex(byteLength: number): string {
  const cryptoObj = globalThis.crypto;
  if (!cryptoObj || typeof cryptoObj.getRandomValues !== 'function') {
    throw new Error('This browser cannot generate a secure pairing code.');
  }
  const bytes = new Uint8Array(byteLength);
  cryptoObj.getRandomValues(bytes);
  return bytesToLowerHex(bytes);
}

export async function hashScanToken(token: string): Promise<string> {
  const cryptoObj = globalThis.crypto;
  if (!cryptoObj?.subtle || typeof cryptoObj.subtle.digest !== 'function') {
    throw new Error(
      'Secure QR pairing requires HTTPS (or localhost). Open this app over its secure link and try again.',
    );
  }
  const encoded = new TextEncoder().encode(token);
  const digest = await cryptoObj.subtle.digest('SHA-256', encoded);
  return bytesToLowerHex(new Uint8Array(digest));
}

export async function generateScanSessionCredentials(): Promise<GeneratedScanSessionCredentials> {
  const sessionId = `${SCAN_SESSION_ID_PREFIX}${randomLowerHex(SCAN_SESSION_ID_HEX_LENGTH / 2)}`;
  const token = randomLowerHex(SCAN_SESSION_TOKEN_HEX_LENGTH / 2);
  const tokenHash = await hashScanToken(token);
  return { sessionId, token, tokenHash };
}

/**
 * Builds the QR scan URL using the active app origin + pathname (works on both
 * root-hosted domains like nfa-leave-card-ph.ai.studio and subpath hosts like
 * nfa-leave-ledger.github.io/NFA-Leave-Card/).
 * The secret token lives in the URL fragment (#) so browsers never send it in
 * HTTP requests, server logs, or Referer headers.
 */
export function buildRemoteScanUrl(params: {
  origin: string;
  pathname: string;
  sessionId: string;
  token: string;
}): string {
  const parsed = new URL(params.origin);
  const isHttps = parsed.protocol === 'https:';
  const isLocalHttp =
    parsed.protocol === 'http:' &&
    (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1');
  if (!isHttps && !isLocalHttp) {
    throw new Error('QR pairing requires an HTTPS or localhost app URL.');
  }
  if (!isValidScanSessionId(params.sessionId) || !isValidScanToken(params.token)) {
    throw new Error('Invalid scan session credentials.');
  }

  const cleanPathname = params.pathname.startsWith('/') ? params.pathname : `/${params.pathname}`;
  const query = new URLSearchParams({ [SCAN_SESSION_QUERY_PARAM]: params.sessionId }).toString();
  const fragment = new URLSearchParams({ [SCAN_SESSION_HASH_PARAM]: params.token }).toString();
  return `${parsed.origin}${cleanPathname}?${query}#${fragment}`;
}

export function parseRemoteScanLink(search: string, hash: string): ParsedRemoteScanLink | null {
  try {
    const queryParams = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
    const rawSessionId = (queryParams.get(SCAN_SESSION_QUERY_PARAM) ?? '').trim();
    if (!isValidScanSessionId(rawSessionId)) {
      return null;
    }

    const hashBody = hash.startsWith('#') ? hash.slice(1) : hash;
    const hashParams = new URLSearchParams(hashBody);
    const rawToken = (hashParams.get(SCAN_SESSION_HASH_PARAM) ?? '').trim();
    if (!isValidScanToken(rawToken)) {
      return null;
    }

    return {
      sessionId: rawSessionId,
      token: rawToken,
    };
  } catch {
    return null;
  }
}

export function hasMalformedRemoteScanParam(search: string, hash: string): boolean {
  try {
    const queryParams = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
    const hasSessionParam = queryParams.has(SCAN_SESSION_QUERY_PARAM);
    if (!hasSessionParam) return false;
    return parseRemoteScanLink(search, hash) === null;
  } catch {
    return false;
  }
}

export function isPrivatePreviewHost(hostname: string): boolean {
  const lower = hostname.trim().toLowerCase();
  if (!lower) return false;
  return (
    lower === 'localhost' ||
    lower === '127.0.0.1' ||
    lower === '0.0.0.0' ||
    /^ais-(?:dev|pre)-/.test(lower)
  );
}

export const OPEN_REMOTE_SCAN_EVENT = 'nfa-open-remote-scan';
const MAX_PAIRING_QR_LENGTH = 2048;

const TRUSTED_PAIRING_EXACT_HOSTS = new Set([
  'nfa-leave-card-ph.ai.studio',
  'nfa-leave-ledger.github.io',
]);

const TRUSTED_PAIRING_HOST_PATTERNS = [
  /^nfa-leave-card-ph-[a-z0-9-]+\.asia-southeast1\.run\.app$/,
  /^ais-(?:dev|pre|mob)-[a-z0-9-]+\.[a-z0-9-]+\.run\.app$/,
];

function isLocalHostname(hostname: string): boolean {
  return hostname === 'localhost' || hostname === '127.0.0.1';
}

function isAllowedPairingHost(hostname: string, currentOrigin?: string): boolean {
  const lower = hostname.trim().toLowerCase();
  if (!lower || lower.endsWith('.')) return false;
  if (TRUSTED_PAIRING_EXACT_HOSTS.has(lower)) return true;
  if (TRUSTED_PAIRING_HOST_PATTERNS.some((pattern) => pattern.test(lower))) return true;

  if (currentOrigin) {
    try {
      const originUrl = new URL(currentOrigin);
      const originHost = originUrl.hostname.trim().toLowerCase();
      const originSchemeOk =
        originUrl.protocol === 'https:' ||
        (originUrl.protocol === 'http:' && isLocalHostname(originHost));
      if (originSchemeOk && originHost && !originHost.endsWith('.') && lower === originHost) {
        return true;
      }
    } catch {
      // Ignore invalid currentOrigin
    }
  }
  return false;
}

/**
 * Strictly validates that raw QR text is an HTTPS (or localhost HTTP) URL
 * belonging to an allowlisted host for this app, with no embedded credentials.
 * Callers must extract only bounded IDs/tokens and never navigate to the URL.
 */
export function parseTrustedAppQrUrl(
  rawText: unknown,
  currentOrigin?: string,
): URL | null {
  if (typeof rawText !== 'string') return null;
  const trimmed = rawText.trim();
  if (!trimmed || trimmed.length > MAX_PAIRING_QR_LENGTH) return null;

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsedUrl.username || parsedUrl.password) return null;

  const hostname = parsedUrl.hostname.trim().toLowerCase();
  const isHttps = parsedUrl.protocol === 'https:';
  const isLocalHttp = parsedUrl.protocol === 'http:' && isLocalHostname(hostname);
  if (!isHttps && !isLocalHttp) return null;
  if (!isAllowedPairingHost(hostname, currentOrigin)) return null;

  return parsedUrl;
}

/**
 * Parses and strictly validates raw text decoded from a QR code.
 * Never navigates to or returns the raw URL — only returns the verified
 * `{ sessionId, token }` pair when the scheme, host, and credential lengths
 * match this app's pairing contract.
 */
export function parsePairingQrPayload(
  rawText: unknown,
  currentOrigin?: string,
): ParsedRemoteScanLink | null {
  const parsedUrl = parseTrustedAppQrUrl(rawText, currentOrigin);
  if (!parsedUrl) return null;

  return parseRemoteScanLink(parsedUrl.search, parsedUrl.hash);
}

/**
 * Returns true when an unrecognized QR code appears to be a pairing-style link
 * (e.g. from an untrusted host or truncated token) so we never forward it to OCR.
 */
export function looksLikePairingQrText(rawText: string): boolean {
  const lower = rawText.toLowerCase();
  return lower.includes('scansession=') || lower.includes('scantoken=');
}

export function dispatchOpenRemoteScan(link: ParsedRemoteScanLink): void {
  if (typeof window === 'undefined') return;
  if (!isValidScanSessionId(link.sessionId) || !isValidScanToken(link.token)) return;
  window.dispatchEvent(
    new CustomEvent<ParsedRemoteScanLink>(OPEN_REMOTE_SCAN_EVENT, {
      detail: { sessionId: link.sessionId, token: link.token },
    }),
  );
}

export function createEmptyRemoteCredentials(): RemoteScannedCredentials {
  return {
    name: '',
    cardNumber: '',
    email: '',
    contactNumber: '',
    position: '',
    employmentStatus: '',
    civilStatus: '',
    entranceToDuty: '',
    directorateOffice: '',
    section: '',
    initialVlBalance: '',
    initialSlBalance: '',
  };
}

function clampString(value: unknown, maxLength: number): string {
  if (typeof value !== 'string') return '';
  return value.replace(/\s+/g, ' ').trim().slice(0, maxLength);
}

/**
 * Produces the exact 12-key map accepted by /scanSessions/{sessionId} rules.
 * Strips `password` unconditionally and clears any fields outside the active
 * `target` scope to minimize personal data passed through the relay.
 */
export function sanitizeRemoteCredentials(
  input: Partial<Record<string, unknown>>,
  target: ScanTargetMode,
  options?: { preserveRawEdits?: boolean },
): RemoteScannedCredentials {
  const safeTarget: ScanTargetMode = isValidScanTargetMode(target) ? target : 'employee-card';
  const normalized = options?.preserveRawEdits
    ? {
        name: clampString(input.name, REMOTE_CREDENTIAL_MAX_LENGTHS.name),
        cardNumber: clampString(input.cardNumber, REMOTE_CREDENTIAL_MAX_LENGTHS.cardNumber),
        email: clampString(input.email, REMOTE_CREDENTIAL_MAX_LENGTHS.email).toLowerCase(),
        contactNumber: clampString(input.contactNumber, REMOTE_CREDENTIAL_MAX_LENGTHS.contactNumber),
        position: clampString(input.position, REMOTE_CREDENTIAL_MAX_LENGTHS.position).toUpperCase(),
        employmentStatus: clampString(
          input.employmentStatus,
          REMOTE_CREDENTIAL_MAX_LENGTHS.employmentStatus,
        ),
        civilStatus: clampString(input.civilStatus, REMOTE_CREDENTIAL_MAX_LENGTHS.civilStatus),
        entranceToDuty: clampString(
          input.entranceToDuty,
          REMOTE_CREDENTIAL_MAX_LENGTHS.entranceToDuty,
        ),
        directorateOffice: clampString(
          input.directorateOffice,
          REMOTE_CREDENTIAL_MAX_LENGTHS.directorateOffice,
        ).toUpperCase(),
        section: VALID_SECTIONS.has(input.section as EmployeeSectionCode)
          ? (input.section as EmployeeSectionCode)
          : ('' as EmployeeSectionCode),
        initialVlBalance: clampString(
          input.initialVlBalance,
          REMOTE_CREDENTIAL_MAX_LENGTHS.initialVlBalance,
        ),
        initialSlBalance: clampString(
          input.initialSlBalance,
          REMOTE_CREDENTIAL_MAX_LENGTHS.initialSlBalance,
        ),
      }
    : normalizeScannedCredentials(input as Record<string, unknown>, safeTarget);

  const allowedSet = new Set<RemoteCredentialKey>(ALLOWED_KEYS_BY_TARGET[safeTarget]);
  const sanitized = createEmptyRemoteCredentials();

  for (const key of REMOTE_CREDENTIAL_KEYS) {
    if (!allowedSet.has(key)) continue;
    if (key === 'section') {
      const candidate = normalized.section;
      sanitized.section = VALID_SECTIONS.has(candidate) ? candidate : '';
    } else {
      sanitized[key] = clampString(normalized[key], REMOTE_CREDENTIAL_MAX_LENGTHS[key]);
    }
  }

  return sanitized;
}

export function countDetectedRemoteFields(
  credentials: RemoteScannedCredentials,
  target: ScanTargetMode,
): number {
  const allowed = ALLOWED_KEYS_BY_TARGET[target];
  let count = 0;
  for (const key of allowed) {
    if (credentials[key].trim().length > 0) {
      count += 1;
    }
  }
  return count;
}

export function toFullScannedCredentials(
  remote: RemoteScannedCredentials,
): ScannedCredentialFields {
  return {
    name: remote.name,
    cardNumber: remote.cardNumber,
    email: remote.email,
    password: '',
    contactNumber: remote.contactNumber,
    position: remote.position,
    employmentStatus: remote.employmentStatus,
    civilStatus: remote.civilStatus,
    entranceToDuty: remote.entranceToDuty,
    directorateOffice: remote.directorateOffice,
    section: remote.section,
    initialVlBalance: remote.initialVlBalance,
    initialSlBalance: remote.initialSlBalance,
  };
}

export function formatCountdown(remainingMs: number): string {
  const totalSeconds = Math.max(0, Math.ceil(remainingMs / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

export function getRemoteScanTargetMeta(target: ScanTargetMode): {
  label: string;
  description: string;
} {
  switch (target) {
    case 'employee-lookup':
      return {
        label: 'Employee Sign-In',
        description: 'Take a photo of your ID or leave card to open your record on the computer.',
      };
    case 'admin-auth':
      return {
        label: 'Admin Sign-In',
        description: 'Take a photo of your ID or email details. Passwords are never sent.',
      };
    case 'profile-contact':
      return {
        label: 'Contact Details',
        description: 'Take a photo showing your contact number or email to fill in your profile.',
      };
    case 'employee-card':
    default:
      return {
        label: 'Employee Leave Card',
        description: 'Take a clear photo of the card header to fill in the employee details on the computer.',
      };
  }
}
