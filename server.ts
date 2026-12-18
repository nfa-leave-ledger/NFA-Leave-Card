import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import express, { type NextFunction, type Request, type Response } from 'express';
import path from 'node:path';
import { GoogleGenAI } from '@google/genai';
import {
  countDetectedCredentialFields,
  isValidScanTargetMode,
  normalizeScannedCredentials,
  parseImageDataUrl,
  type ScanTargetMode,
} from './src/utils/credentialScanner.ts';
import {
  LEAVE_CARD_SCAN_SCHEMA,
  LEAVE_CARD_SCAN_SYSTEM_INSTRUCTION,
  MAX_SCANNED_PAGES,
  MAX_SCAN_NUMERIC_VALUE,
  applyQualityFlagsToScannedPage,
  assessScannedLeaveCardQuality,
  buildLeaveCardRepairPrompt,
  buildLeaveCardScanPrompt,
  extractValidYear,
  normalizeScannedLeaveCardPage,
  realignShiftedLeaveCardPage,
  type LeaveCardScanPromptContext,
} from './src/utils/leaveCardScanner.ts';

function resolveServerPort(): number {
  const portFlagIndex = process.argv.indexOf('--port');
  if (portFlagIndex !== -1 && process.argv[portFlagIndex + 1]) {
    const cliPort = Number.parseInt(process.argv[portFlagIndex + 1], 10);
    if (Number.isFinite(cliPort) && cliPort > 0) return cliPort;
  }
  const envPort = Number.parseInt(process.env.PORT ?? '3000', 10);
  return Number.isFinite(envPort) && envPort > 0 ? envPort : 3000;
}

const PORT = resolveServerPort();
const ROOT_DIR = import.meta.dirname;
const GEMINI_PRIMARY_SCAN_MODEL = 'gemini-3.5-flash-lite';
const GEMINI_FALLBACK_SCAN_MODEL = 'gemini-4-hydrogen';
const GEMINI_FULL_CARD_PRIMARY_MODEL = 'gemini-3.5-flash-lite';
const GEMINI_FULL_CARD_FALLBACK_MODEL = 'gemini-4-hydrogen';
const DEFAULT_ALLOWED_SCAN_ORIGINS = ['https://nfa-leave-ledger.github.io'];
const DEFAULT_PRIMARY_ADMIN_EMAIL = 'christiansuico678@gmail.com';
const GOOGLE_SECURETOKEN_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';
const SCAN_RATE_WINDOW_MS = 5 * 60 * 1000;
const SCAN_RATE_MAX_REQUESTS = 20;
const FULL_CARD_RATE_WINDOW_MS = 10 * 60 * 1000;
const FULL_CARD_RATE_MAX_REQUESTS = 80;
const SCAN_RATE_MAX_TRACKED_IPS = 5_000;
const ADMIN_CACHE_TTL_MS = 60 * 1000;
const ADMIN_CACHE_MAX_ENTRIES = 500;

interface FirebaseRuntimeConfig {
  projectId: string;
  firestoreDatabaseId: string;
}

function loadFirebaseRuntimeConfig(): FirebaseRuntimeConfig {
  try {
    const raw = fs.readFileSync(path.resolve(ROOT_DIR, 'firebase-applet-config.json'), 'utf8');
    const parsed = JSON.parse(raw) as Partial<FirebaseRuntimeConfig>;
    return {
      projectId: typeof parsed.projectId === 'string' ? parsed.projectId.trim() : '',
      firestoreDatabaseId:
        typeof parsed.firestoreDatabaseId === 'string' && parsed.firestoreDatabaseId.trim()
          ? parsed.firestoreDatabaseId.trim()
          : '(default)',
    };
  } catch {
    return { projectId: '', firestoreDatabaseId: '(default)' };
  }
}

const FIREBASE_CONFIG = loadFirebaseRuntimeConfig();

const DEV_VITE_CLIENT_SHIM = `import "/node_modules/vite/dist/client/env.mjs";

const sheetsMap = new Map();
const linkSheetsMap = new Map();
if ("document" in globalThis) {
  document.querySelectorAll("style[data-vite-dev-id]").forEach((el) => {
    sheetsMap.set(el.getAttribute("data-vite-dev-id"), el);
  });
  document.querySelectorAll('link[rel="stylesheet"][data-vite-dev-id]').forEach((el) => {
    linkSheetsMap.set(el.getAttribute("data-vite-dev-id"), el);
  });
}

let lastInsertedStyle;
function updateStyle(id, content) {
  if (linkSheetsMap.has(id)) return;
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement("style");
    style.setAttribute("type", "text/css");
    style.setAttribute("data-vite-dev-id", id);
    style.textContent = content;
    if (!lastInsertedStyle) {
      document.head.appendChild(style);
      setTimeout(() => {
        lastInsertedStyle = undefined;
      }, 0);
    } else {
      lastInsertedStyle.insertAdjacentElement("afterend", style);
    }
    lastInsertedStyle = style;
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
  sheetsMap.set(id, style);
}

function removeStyle(id) {
  if (linkSheetsMap.has(id)) {
    document
      .querySelectorAll(\`link[rel="stylesheet"][data-vite-dev-id="\${CSS.escape(id)}"]\`)
      .forEach((el) => el.remove());
    linkSheetsMap.delete(id);
  }
  const style = sheetsMap.get(id);
  if (style && style.parentNode) {
    style.parentNode.removeChild(style);
    sheetsMap.delete(id);
  }
}

function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}

function injectQuery(url, queryToInject) {
  if (url[0] !== "." && url[0] !== "/") return url;
  const pathname = url.replace(/[?#].*$/, "");
  const { search, hash } = new URL(url, "http://vite.dev");
  return \`\${pathname}?\${queryToInject}\${search ? "&" + search.slice(1) : ""}\${hash || ""}\`;
}

const { HTMLElement = class {} } = globalThis;
class ErrorOverlay extends HTMLElement {
  close() {
    this.parentNode?.removeChild(this);
  }
}

export { ErrorOverlay, createHotContext, injectQuery, removeStyle, updateStyle };
`;

const DEV_SW_CLEANUP_SHIM = `self.addEventListener('install', () => {
  self.skipWaiting();
});
self.addEventListener('activate', (event) => {
  event.waitUntil(
    self.registration
      .unregister()
      .then(() => self.clients.matchAll({ type: 'window' }))
      .then((clients) => {
        clients.forEach((client) => {
          if ('navigate' in client) {
            void client.navigate(client.url);
          }
        });
      }),
  );
});
`;

const SCAN_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    name: {
      type: 'string',
      description:
        'Full name clearly visible on the ID, leave card, or credential sheet. When both surname and given name appear, prefer "SURNAME, FIRSTNAME M." format preserving diacritics like Ñ and suffixes like JR.',
    },
    cardNumber: {
      type: 'string',
      description: 'Leave card number (often printed or written near the top-right corner) or employee ID card number if present.',
    },
    email: {
      type: 'string',
      description: 'Email address if clearly printed or written in the image.',
    },
    password: {
      type: 'string',
      description:
        'Account password ONLY if explicitly written/printed on a login credential slip or screenshot in admin-auth mode; otherwise empty string.',
    },
    contactNumber: {
      type: 'string',
      description: 'Phone or mobile number if clearly shown in the image.',
    },
    position: {
      type: 'string',
      description: 'Job title or position (for example, CLERK III, ADMINISTRATIVE OFFICER II).',
    },
    employmentStatus: {
      type: 'string',
      description: 'One of Permanent, Temporary, Casual, Job Order, or empty string if absent.',
    },
    civilStatus: {
      type: 'string',
      description: 'One of Single, Married, Widowed, Separated, or empty string if absent.',
    },
    entranceToDuty: {
      type: 'string',
      description: 'Entrance to duty / appointment date string if shown in the image (for example, July 20, 2015).',
    },
    directorateOffice: {
      type: 'string',
      description: 'Directorate, branch, or office code/name (for example, DDN).',
    },
    section: {
      type: 'string',
      description:
        'Branch section code if visible or clearly stated: AGS, BSM, FIN, FM, OBM, QA, or empty string.',
    },
    initialVlBalance: {
      type: 'string',
      description: 'Opening Vacation Leave balance number (e.g. BAL. BROUGHT FORWARD) as a string, or empty string.',
    },
    initialSlBalance: {
      type: 'string',
      description: 'Opening Sick Leave balance number (e.g. BAL. BROUGHT FORWARD) as a string, or empty string.',
    },
  },
};

function buildScanPrompt(target: ScanTargetMode): string {
  const focusNote =
    target === 'employee-lookup'
      ? 'Focus on accurately reading the employee full name or surname from the ID card, appointment document, or leave card.'
      : target === 'admin-auth'
        ? 'Extract administrator login or registration details visible in the image (email, display name, and password only if explicitly shown on a credential note or slip).'
        : target === 'profile-contact'
          ? 'Focus on extracting the person email address and contact/mobile number visible in the image.'
          : 'Extract all National Food Authority (NFA) employee leave card or ID credentials visible in the image. On a physical NFA Employee\'s Leave Card, Card No. is near the top-right; row 1 has Name, Employment Status, and Entrance to Duty; row 2 has Position, Civil Status, and Directorate/Office; the first ledger row "BAL. BROUGHT FORWARD" holds opening VL and SL balances if filled. Also include email and section (AGS/BSM/FIN/FM/OBM/QA) if visible.';

  return [
    'You are reading an uploaded or camera-captured photo of employee credentials, an ID card, a physical (possibly handwritten) NFA leave card, or a login credential document.',
    focusNote,
    'Rules:',
    '1. Extract ONLY text that is actually visible and legible in the image. Inspect handwritten header lines carefully before deciding.',
    '2. Return an empty string "" for any field that is not present or cannot be read reliably. Never invent values.',
    '3. Keep spelling exact, including Filipino diacritics (Ñ/ñ) and suffixes (JR., SR., II, III).',
    '4. For password, always return "" unless target mode explicitly requests login credentials AND a password is clearly written in the image.',
  ].join('\n');
}

function getGeminiClient(timeoutMs = 24_000): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw Object.assign(new Error('Gemini API key is not configured on the server.'), {
      statusCode: 503,
    });
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      timeout: timeoutMs,
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function extractErrorDetails(err: unknown): { status: number; message: string } {
  const rawMessage = err instanceof Error ? err.message : String(err);
  const lower = rawMessage.toLowerCase();
  const explicitStatus =
    typeof err === 'object' &&
    err !== null &&
    'statusCode' in err &&
    typeof (err as { statusCode?: unknown }).statusCode === 'number'
      ? (err as { statusCode: number }).statusCode
      : 0;

  if (explicitStatus === 503 && rawMessage.includes('API key is not configured')) {
    return { status: 503, message: rawMessage };
  }
  if (rawMessage.includes('API_KEY_INVALID') || rawMessage.includes('PERMISSION_DENIED') || rawMessage.includes('403')) {
    return {
      status: 403,
      message: 'Gemini API access was denied. Check your API key in Settings > Secrets.',
    };
  }
  if (rawMessage.includes('RESOURCE_EXHAUSTED') || rawMessage.includes('429')) {
    return {
      status: 429,
      message: 'Scanning is temporarily busy. Please wait a moment and try again.',
    };
  }
  if (
    explicitStatus === 503 ||
    rawMessage.includes('503') ||
    rawMessage.includes('UNAVAILABLE') ||
    lower.includes('high demand') ||
    lower.includes('overloaded')
  ) {
    return {
      status: 503,
      message:
        'The scanning service is temporarily experiencing high demand. Please wait a few seconds and tap Retry Scan.',
    };
  }
  if (
    rawMessage.includes('DEADLINE_EXCEEDED') ||
    rawMessage.includes('504') ||
    lower.includes('timeout') ||
    lower.includes('aborted')
  ) {
    return {
      status: 504,
      message: 'Scanning took too long on that photo. Please try again with a closer, clearer shot.',
    };
  }
  return {
    status: 502,
    message: 'Unable to scan the image right now. Please try again with a clearer photo.',
  };
}

function stripJsonCodeFences(raw: string): string {
  const trimmed = raw.trim();
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  return fenced ? fenced[1].trim() : trimmed;
}

function readNumericErrorStatus(err: unknown): number {
  if (!err || typeof err !== 'object') return 0;
  const rec = err as { status?: unknown; statusCode?: unknown; cause?: unknown };
  if (typeof rec.statusCode === 'number') return rec.statusCode;
  if (typeof rec.status === 'number') return rec.status;
  if (rec.cause && rec.cause !== err) return readNumericErrorStatus(rec.cause);
  return 0;
}

function isTransientScanError(err: unknown): boolean {
  const status = readNumericErrorStatus(err);
  if (status === 429 || status === 500 || status === 502 || status === 503 || status === 504) {
    return true;
  }
  const msg = err instanceof Error ? err.message : String(err);
  const lower = msg.toLowerCase();
  return (
    msg.includes('429') ||
    msg.includes('500') ||
    msg.includes('502') ||
    msg.includes('503') ||
    msg.includes('504') ||
    msg.includes('UNAVAILABLE') ||
    msg.includes('DEADLINE_EXCEEDED') ||
    lower.includes('high demand') ||
    lower.includes('overloaded') ||
    lower.includes('fetch failed') ||
    lower.includes('timeout') ||
    lower.includes('aborted')
  );
}

function withHardTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Scan attempt timeout after ${timeoutMs}ms (DEADLINE_EXCEEDED).`));
    }, timeoutMs);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

function normalizeOrigin(raw: string, allowLoopbackHttp: boolean): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    const isHttps = parsed.protocol === 'https:';
    const isLocalHttp =
      allowLoopbackHttp &&
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1');
    if (!isHttps && !isLocalHttp) return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

function buildAllowedScanOrigins(): Set<string> {
  const isProd = process.env.NODE_ENV === 'production';
  const allowLoopbackHttp = !isProd;
  const configured = (process.env.ALLOWED_SCAN_ORIGINS ?? '')
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
  const candidates = [
    ...DEFAULT_ALLOWED_SCAN_ORIGINS,
    ...configured,
    ...(process.env.APP_URL ? [process.env.APP_URL] : []),
  ];
  const allowed = new Set<string>();
  for (const candidate of candidates) {
    const origin = normalizeOrigin(candidate, allowLoopbackHttp);
    if (origin) allowed.add(origin);
  }
  return allowed;
}

function isSameHostOrigin(origin: string, req: Request): boolean {
  const forwardedHost = req.header('x-forwarded-host')?.split(',')[0]?.trim();
  const host = forwardedHost || req.header('host')?.trim();
  if (!host) return false;
  try {
    const parsed = new URL(origin);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    if (req.protocol === 'https' && parsed.protocol !== 'https:') return false;
    return parsed.host.toLowerCase() === host.toLowerCase();
  } catch {
    return false;
  }
}

function createScanRateLimiter(
  maxRequests = SCAN_RATE_MAX_REQUESTS,
  windowMs = SCAN_RATE_WINDOW_MS,
) {
  const buckets = new Map<string, { count: number; resetAt: number }>();
  return function checkRateLimit(ip: string): { allowed: boolean; retryAfterSec: number } {
    const now = Date.now();
    if (buckets.size >= SCAN_RATE_MAX_TRACKED_IPS) {
      for (const [key, entry] of buckets) {
        if (entry.resetAt <= now) buckets.delete(key);
      }
      if (buckets.size >= SCAN_RATE_MAX_TRACKED_IPS) {
        const oldestKey = buckets.keys().next().value;
        if (oldestKey !== undefined) buckets.delete(oldestKey);
      }
    }
    const existing = buckets.get(ip);
    if (!existing || existing.resetAt <= now) {
      buckets.set(ip, { count: 1, resetAt: now + windowMs });
      return { allowed: true, retryAfterSec: 0 };
    }
    if (existing.count >= maxRequests) {
      return {
        allowed: false,
        retryAfterSec: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
      };
    }
    existing.count += 1;
    return { allowed: true, retryAfterSec: 0 };
  };
}

let cachedSecureTokenCerts: { certs: Record<string, string>; expiresAt: number; fetchedAt: number } | null = null;
const verifiedAdminCache = new Map<string, { isAdmin: boolean; expiresAt: number }>();

function decodeBase64UrlJson(segment: string): Record<string, unknown> | null {
  try {
    const json = Buffer.from(segment, 'base64url').toString('utf8');
    const parsed = JSON.parse(json);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

async function fetchGoogleSecureTokenCerts(forceRefresh = false): Promise<Record<string, string>> {
  const now = Date.now();
  if (
    !forceRefresh &&
    cachedSecureTokenCerts &&
    cachedSecureTokenCerts.expiresAt > now
  ) {
    return cachedSecureTokenCerts.certs;
  }
  if (
    forceRefresh &&
    cachedSecureTokenCerts &&
    now - cachedSecureTokenCerts.fetchedAt < 10_000
  ) {
    return cachedSecureTokenCerts.certs;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8_000);
  try {
    const response = await fetch(GOOGLE_SECURETOKEN_CERTS_URL, {
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(`Cert fetch failed with HTTP ${response.status}`);
    }
    const certs = (await response.json()) as Record<string, unknown>;
    const validCerts: Record<string, string> = {};
    for (const [kid, pem] of Object.entries(certs)) {
      if (typeof pem === 'string' && pem.includes('BEGIN CERTIFICATE')) {
        validCerts[kid] = pem;
      }
    }
    const cacheControl = response.headers.get('cache-control') ?? '';
    const maxAgeMatch = /max-age=(\d+)/i.exec(cacheControl);
    const maxAgeSec = maxAgeMatch ? Math.min(86_400, Math.max(60, Number.parseInt(maxAgeMatch[1], 10))) : 3_600;
    cachedSecureTokenCerts = {
      certs: validCerts,
      expiresAt: now + maxAgeSec * 1000,
      fetchedAt: now,
    };
    return validCerts;
  } finally {
    clearTimeout(timer);
  }
}

function emailToAdminDocKey(email: string): string {
  return email
    .trim()
    .toLowerCase()
    .replace(/_/g, '_u_')
    .replace(/-/g, '_h_')
    .replace(/@/g, '_a_')
    .replace(/\./g, '_d_')
    .replace(/\+/g, '_p_')
    .replace(/[^a-zA-Z0-9_\-]/g, '_');
}

async function fetchFirestoreDocWithCallerToken(
  documentPath: string,
  idToken: string,
): Promise<{ status: number; fields?: Record<string, { stringValue?: string }> }> {
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(FIREBASE_CONFIG.projectId)}/databases/${encodeURIComponent(FIREBASE_CONFIG.firestoreDatabaseId)}/documents/${documentPath}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8_000);
  try {
    const response = await fetch(url, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${idToken}`,
        Accept: 'application/json',
      },
      signal: controller.signal,
    });
    if (response.status === 200) {
      const body = (await response.json().catch(() => ({}))) as {
        fields?: Record<string, { stringValue?: string }>;
      };
      return { status: 200, fields: body.fields };
    }
    return { status: response.status };
  } finally {
    clearTimeout(timer);
  }
}

async function checkCallerIsFirestoreAdmin(
  uid: string,
  email: string,
  idToken: string,
): Promise<boolean> {
  const cacheKey = `${uid}:${email}`;
  const now = Date.now();
  const cached = verifiedAdminCache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    return cached.isAdmin;
  }
  if (verifiedAdminCache.size >= ADMIN_CACHE_MAX_ENTRIES) {
    for (const [k, v] of verifiedAdminCache) {
      if (v.expiresAt <= now) verifiedAdminCache.delete(k);
    }
    if (verifiedAdminCache.size >= ADMIN_CACHE_MAX_ENTRIES) {
      const oldestKey = verifiedAdminCache.keys().next().value;
      if (oldestKey !== undefined) verifiedAdminCache.delete(oldestKey);
    }
  }

  const adminDocId = emailToAdminDocKey(email);
  if (/^[a-zA-Z0-9_\-]{1,128}$/.test(adminDocId)) {
    const adminRes = await fetchFirestoreDocWithCallerToken(
      `admins/${encodeURIComponent(adminDocId)}`,
      idToken,
    );
    if (adminRes.status === 200) {
      const storedEmail = adminRes.fields?.email?.stringValue?.trim().toLowerCase() ?? '';
      if (storedEmail === email) {
        verifiedAdminCache.set(cacheKey, { isAdmin: true, expiresAt: now + ADMIN_CACHE_TTL_MS });
        return true;
      }
    } else if (adminRes.status >= 500) {
      throw Object.assign(new Error('Could not verify administrator access right now.'), {
        statusCode: 503,
      });
    }
  }

  const primaryRes = await fetchFirestoreDocWithCallerToken('appConfig/primaryAdmin', idToken);
  if (primaryRes.status === 200) {
    const configuredPrimary = primaryRes.fields?.email?.stringValue?.trim().toLowerCase() ?? '';
    const isAdmin = configuredPrimary === email;
    verifiedAdminCache.set(cacheKey, { isAdmin, expiresAt: now + ADMIN_CACHE_TTL_MS });
    return isAdmin;
  }
  if (primaryRes.status === 404) {
    // Only the bootstrapped primary admin can read appConfig/primaryAdmin before it is created
    const isAdmin = email === DEFAULT_PRIMARY_ADMIN_EMAIL;
    verifiedAdminCache.set(cacheKey, { isAdmin, expiresAt: now + ADMIN_CACHE_TTL_MS });
    return isAdmin;
  }
  if (primaryRes.status === 401 || primaryRes.status === 403) {
    verifiedAdminCache.set(cacheKey, { isAdmin: false, expiresAt: now + ADMIN_CACHE_TTL_MS });
    return false;
  }
  throw Object.assign(new Error('Could not verify administrator access right now.'), {
    statusCode: 503,
  });
}

async function verifyFirebaseAdminRequest(
  authHeader: string | undefined,
): Promise<{ ok: true; uid: string; email: string } | { ok: false; status: number; error: string }> {
  if (!FIREBASE_CONFIG.projectId) {
    return {
      ok: false,
      status: 503,
      error: 'Authentication configuration is missing on the server.',
    };
  }
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return {
      ok: false,
      status: 401,
      error: 'Please sign in as an administrator to scan full leave cards.',
    };
  }
  const token = authHeader.slice('Bearer '.length).trim();
  const parts = token.split('.');
  if (parts.length !== 3 || parts.some((p) => p.length === 0)) {
    return {
      ok: false,
      status: 401,
      error: 'Your administrator session token is invalid. Please sign in again.',
    };
  }

  const [headerB64, payloadB64, signatureB64] = parts;
  const header = decodeBase64UrlJson(headerB64);
  const payload = decodeBase64UrlJson(payloadB64);
  if (!header || !payload) {
    return {
      ok: false,
      status: 401,
      error: 'Your administrator session token could not be verified. Please sign in again.',
    };
  }

  const alg = header.alg;
  const kid = typeof header.kid === 'string' ? header.kid.trim() : '';
  if (alg !== 'RS256' || !kid) {
    return {
      ok: false,
      status: 401,
      error: 'Your administrator session token is invalid. Please sign in again.',
    };
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const expectedIss = `https://securetoken.google.com/${FIREBASE_CONFIG.projectId}`;
  const exp = typeof payload.exp === 'number' ? payload.exp : 0;
  const iat = typeof payload.iat === 'number' ? payload.iat : Number.MAX_SAFE_INTEGER;
  const sub = typeof payload.sub === 'string' ? payload.sub.trim() : '';
  const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '';
  const emailVerified = payload.email_verified === true;

  if (
    payload.aud !== FIREBASE_CONFIG.projectId ||
    payload.iss !== expectedIss ||
    !sub ||
    sub.length > 128 ||
    exp <= nowSec ||
    iat > nowSec + 300 ||
    !email ||
    !emailVerified
  ) {
    return {
      ok: false,
      status: 401,
      error: 'Your verified administrator session has expired. Please refresh and sign in again.',
    };
  }

  let certPem: string | undefined;
  try {
    let certs = await fetchGoogleSecureTokenCerts(false);
    certPem = certs[kid];
    if (!certPem) {
      certs = await fetchGoogleSecureTokenCerts(true);
      certPem = certs[kid];
    }
  } catch {
    return {
      ok: false,
      status: 503,
      error: 'Unable to verify your sign-in session right now. Please try again in a moment.',
    };
  }

  if (!certPem) {
    return {
      ok: false,
      status: 401,
      error: 'Your administrator session token is no longer valid. Please sign in again.',
    };
  }

  try {
    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${headerB64}.${payloadB64}`);
    verifier.end();
    const signature = Buffer.from(signatureB64, 'base64url');
    if (!verifier.verify(certPem, signature)) {
      return {
        ok: false,
        status: 401,
        error: 'Your administrator session token signature is invalid. Please sign in again.',
      };
    }
  } catch {
    return {
      ok: false,
      status: 401,
      error: 'Could not verify your administrator session. Please sign in again.',
    };
  }

  try {
    const isAdmin = await checkCallerIsFirestoreAdmin(sub, email, token);
    if (!isAdmin) {
      return {
        ok: false,
        status: 403,
        error: 'Administrator access is required to scan full employee leave cards.',
      };
    }
    return { ok: true, uid: sub, email };
  } catch {
    return {
      ok: false,
      status: 503,
      error: 'Could not confirm your administrator role right now. Please try again.',
    };
  }
}

async function generateCredentialScan(
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp',
  base64Data: string,
  target: ScanTargetMode,
): Promise<string> {
  const attempts: {
    model: string;
    thinkingLevel: 'low' | 'minimal';
    timeoutMs: number;
  }[] = [
    { model: GEMINI_PRIMARY_SCAN_MODEL, thinkingLevel: 'low', timeoutMs: 16_000 },
    { model: GEMINI_PRIMARY_SCAN_MODEL, thinkingLevel: 'minimal', timeoutMs: 14_000 },
    { model: GEMINI_FALLBACK_SCAN_MODEL, thinkingLevel: 'low', timeoutMs: 20_000 },
  ];

  let lastError: unknown;
  for (let i = 0; i < attempts.length; i += 1) {
    const plan = attempts[i];
    try {
      const ai = getGeminiClient(plan.timeoutMs);
      const interaction = await withHardTimeout(
        ai.interactions.create({
          model: plan.model,
          store: false,
          system_instruction:
            'Extract structured employee and login credentials from images accurately without fabricating missing fields. Return JSON matching the requested schema only.',
          input: [
            {
              type: 'image',
              mime_type: mimeType,
              data: base64Data,
            },
            {
              type: 'text',
              text: buildScanPrompt(target),
            },
          ],
          generation_config: {
            thinking_level: plan.thinkingLevel,
          },
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: SCAN_RESPONSE_SCHEMA,
          },
        }),
        plan.timeoutMs,
      );
      return interaction.output_text ?? '{}';
    } catch (err) {
      lastError = err;
      const isLast = i === attempts.length - 1;
      if (!isTransientScanError(err) || isLast) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, 350));
    }
  }
  throw lastError;
}

type LeaveCardScanAttempt = {
  model: string;
  thinkingLevel: 'high' | 'medium' | 'low';
  resolution?: 'high';
  timeoutMs: number;
  backoffMs: number;
};

async function generateLeaveCardScan(
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp',
  base64Data: string,
  context: LeaveCardScanPromptContext,
  options?: { promptOverride?: string; mode?: 'initial' | 'repair' },
): Promise<string> {
  const attempts: LeaveCardScanAttempt[] =
    options?.mode === 'repair'
      ? [
          {
            model: GEMINI_FULL_CARD_PRIMARY_MODEL,
            thinkingLevel: 'medium',
            resolution: 'high',
            timeoutMs: 50_000,
            backoffMs: 0,
          },
        ]
      : [
          {
            model: GEMINI_FULL_CARD_PRIMARY_MODEL,
            thinkingLevel: 'low',
            resolution: 'high',
            timeoutMs: 45_000,
            backoffMs: 900,
          },
          {
            model: GEMINI_FULL_CARD_PRIMARY_MODEL,
            thinkingLevel: 'medium',
            resolution: 'high',
            timeoutMs: 55_000,
            backoffMs: 1_800,
          },
          {
            model: GEMINI_FULL_CARD_PRIMARY_MODEL,
            thinkingLevel: 'low',
            timeoutMs: 40_000,
            backoffMs: 1_200,
          },
          {
            model: GEMINI_FULL_CARD_FALLBACK_MODEL,
            thinkingLevel: 'low',
            resolution: 'high',
            timeoutMs: 45_000,
            backoffMs: 0,
          },
        ];

  let lastError: unknown;
  const prompt = options?.promptOverride ?? buildLeaveCardScanPrompt(context);
  for (let i = 0; i < attempts.length; i += 1) {
    const plan = attempts[i];
    try {
      const ai = getGeminiClient(plan.timeoutMs);
      const imageBlock = {
        type: 'image' as const,
        mime_type: mimeType,
        data: base64Data,
        ...(plan.resolution ? { resolution: plan.resolution } : {}),
      };
      const interaction = await withHardTimeout(
        ai.interactions.create({
          model: plan.model,
          store: false,
          system_instruction: LEAVE_CARD_SCAN_SYSTEM_INSTRUCTION,
          input: [
            imageBlock,
            {
              type: 'text',
              text: prompt,
            },
          ],
          generation_config: {
            thinking_level: plan.thinkingLevel,
          },
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: LEAVE_CARD_SCAN_SCHEMA,
          },
        }),
        plan.timeoutMs,
      );
      return interaction.output_text ?? '{}';
    } catch (err) {
      lastError = err;
      const isLast = i === attempts.length - 1;
      if (!isTransientScanError(err) || isLast) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, plan.backoffMs || 800));
    }
  }
  throw lastError;
}

function parseOptionalBalanceInput(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const num = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw) : Number.NaN;
  if (!Number.isFinite(num) || num < -MAX_SCAN_NUMERIC_VALUE || num > MAX_SCAN_NUMERIC_VALUE) return null;
  return Math.round(num * 1000) / 1000;
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);

  const allowedScanOrigins = buildAllowedScanOrigins();
  const checkScanRateLimit = createScanRateLimiter(SCAN_RATE_MAX_REQUESTS, SCAN_RATE_WINDOW_MS);
  const checkFullCardScanRateLimit = createScanRateLimiter(
    FULL_CARD_RATE_MAX_REQUESTS,
    FULL_CARD_RATE_WINDOW_MS,
  );

  app.use(['/api/scan-credentials', '/api/scan-leave-card'], (req: Request, res: Response, next: NextFunction) => {
    const origin = req.header('origin');
    if (origin) {
      res.set('Vary', 'Origin');
      const isAllowed = isSameHostOrigin(origin, req) || allowedScanOrigins.has(origin);
      if (!isAllowed) {
        res.status(403).json({ error: 'This site origin is not allowed to call the scan endpoint.' });
        return;
      }
      res.set('Access-Control-Allow-Origin', origin);
      res.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
      res.set('Access-Control-Allow-Headers', 'Content-Type, Accept, Authorization');
      res.set('Access-Control-Max-Age', '600');
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.use(express.json({ limit: '10mb' }));

  app.post('/api/scan-credentials', async (req: Request, res: Response) => {
    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    const rateCheck = checkScanRateLimit(clientIp);
    if (!rateCheck.allowed) {
      res.set('Retry-After', String(rateCheck.retryAfterSec));
      res.status(429).json({
        error: 'Too many scan requests from this connection. Please wait a few minutes and try again.',
      });
      return;
    }
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const target: ScanTargetMode = isValidScanTargetMode(body.target)
        ? body.target
        : 'employee-card';
      const parsedImage = parseImageDataUrl(
        body.imageDataUrl ?? body.imageBase64,
        body.mimeType,
      );

      if (!parsedImage) {
        res.status(400).json({
          error: 'Please capture or upload a valid JPEG, PNG, or WebP image (max 6 MB).',
        });
        return;
      }

      const rawOutput = await generateCredentialScan(
        parsedImage.mimeType,
        parsedImage.base64Data,
        target,
      );

      const rawText = stripJsonCodeFences(rawOutput || '{}');
      let parsedJson: Record<string, unknown> = {};
      try {
        const candidate = JSON.parse(rawText);
        if (candidate && typeof candidate === 'object' && !Array.isArray(candidate)) {
          parsedJson = candidate as Record<string, unknown>;
        }
      } catch {
        res.status(502).json({
          error: 'Could not read structured credentials from that image. Please try a clearer photo.',
        });
        return;
      }

      const credentials = normalizeScannedCredentials(parsedJson, target);
      const detectedCount = countDetectedCredentialFields(credentials, target);

      res.json({
        credentials,
        detectedCount,
      });
    } catch (err) {
      const { status, message } = extractErrorDetails(err);
      console.error('[api/scan-credentials] error:', err instanceof Error ? err.message : String(err));
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/scan-leave-card', async (req: Request, res: Response) => {
    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    const rateCheck = checkFullCardScanRateLimit(clientIp);
    if (!rateCheck.allowed) {
      res.set('Retry-After', String(rateCheck.retryAfterSec));
      res.status(429).json({
        error: 'Too many leave card scans from this connection. Please wait a few minutes and try again.',
      });
      return;
    }

    const authCheck = await verifyFirebaseAdminRequest(req.header('authorization'));
    if (!authCheck.ok) {
      res.status(authCheck.status).json({ error: authCheck.error });
      return;
    }

    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const parsedImage = parseImageDataUrl(
        body.imageDataUrl ?? body.imageBase64,
        body.mimeType,
      );
      if (!parsedImage) {
        res.status(400).json({
          error: 'Please capture or upload a valid JPEG, PNG, or WebP photo (max 6 MB).',
        });
        return;
      }

      const rawPageNum = typeof body.pageNumber === 'number' ? body.pageNumber : Number(body.pageNumber ?? 1);
      const pageNumber = Number.isFinite(rawPageNum)
        ? Math.max(1, Math.min(MAX_SCANNED_PAGES, Math.floor(rawPageNum)))
        : 1;
      const previousYear = extractValidYear(body.previousYear) || undefined;
      // Validate optional balance fields for backwards compatibility, but omit them from
      // the OCR prompt so a misread value on an earlier page cannot bias this page's balances.
      parseOptionalBalanceInput(body.previousVlBalance);
      parseOptionalBalanceInput(body.previousSlBalance);

      const promptContext: LeaveCardScanPromptContext = {
        pageNumber,
        previousYear,
      };

      const parseObjectJson = (raw: string): Record<string, unknown> | null => {
        try {
          const candidate = JSON.parse(stripJsonCodeFences(raw || '{}'));
          if (candidate && typeof candidate === 'object' && !Array.isArray(candidate)) {
            return candidate as Record<string, unknown>;
          }
          return null;
        } catch {
          return null;
        }
      };

      const rawOutput = await generateLeaveCardScan(
        parsedImage.mimeType,
        parsedImage.base64Data,
        promptContext,
        { mode: 'initial' },
      );

      const parsedJson = parseObjectJson(rawOutput);
      if (!parsedJson) {
        res.status(502).json({
          error: 'Could not read structured ledger rows from that page. Please try a sharper, flatter photo.',
        });
        return;
      }

      let rawRowCount = Array.isArray(parsedJson.rows) ? parsedJson.rows.length : 0;
      const initialNormalized = normalizeScannedLeaveCardPage(parsedJson, {
        pageNumber,
        previousYear,
      });
      let winningPage = realignShiftedLeaveCardPage(initialNormalized);
      let winningQuality = assessScannedLeaveCardQuality(winningPage);

      if (winningQuality.score > 0 && winningPage.rows.length > 0) {
        try {
          const repairPrompt = buildLeaveCardRepairPrompt(promptContext, winningPage, winningQuality);
          const repairedRaw = await generateLeaveCardScan(
            parsedImage.mimeType,
            parsedImage.base64Data,
            promptContext,
            { promptOverride: repairPrompt, mode: 'repair' },
          );
          const repairedJson = parseObjectJson(repairedRaw);
          if (repairedJson) {
            const repairedPage = realignShiftedLeaveCardPage(
              normalizeScannedLeaveCardPage(repairedJson, {
                pageNumber,
                previousYear,
              }),
            );
            const repairedQuality = assessScannedLeaveCardQuality(repairedPage);
            const orphanRowCount = new Set(
              winningQuality.issues
                .filter((i) => i.code === 'orphan_sl_row' || i.code === 'orphan_vl_row')
                .map((i) => i.rowIndex),
            ).size;
            const minSafeRows = Math.max(
              1,
              Math.floor(Math.max(1, winningPage.rows.length - orphanRowCount) * 0.75),
            );
            if (
              repairedPage.rows.length >= minSafeRows &&
              repairedQuality.score < winningQuality.score
            ) {
              winningPage = repairedPage;
              winningQuality = repairedQuality;
              rawRowCount = Array.isArray(repairedJson.rows) ? repairedJson.rows.length : rawRowCount;
            }
          }
        } catch (repairErr) {
          console.warn(
            '[api/scan-leave-card] alignment repair skipped:',
            repairErr instanceof Error ? repairErr.message : String(repairErr),
          );
        }
      }

      const page = applyQualityFlagsToScannedPage(winningPage, winningQuality);

      res.json({
        page,
        rawRowCount,
      });
    } catch (err) {
      const { status, message } = extractErrorDetails(err);
      console.error('[api/scan-leave-card] error:', err instanceof Error ? err.message : String(err));
      res.status(status).json({ error: message });
    }
  });

  app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) {
      next(err);
      return;
    }
    const status =
      typeof err === 'object' && err !== null && 'status' in err && typeof err.status === 'number'
        ? err.status
        : 400;
    const type =
      typeof err === 'object' && err !== null && 'type' in err && typeof err.type === 'string'
        ? err.type
        : '';
    if (type === 'entity.too.large' || status === 413) {
      res.status(413).json({ error: 'Uploaded image is too large. Please choose a smaller photo.' });
      return;
    }
    if (type === 'entity.parse.failed' || status === 400) {
      res.status(400).json({ error: 'Invalid request payload. Please try again.' });
      return;
    }
    console.error('[server] unhandled error:', err);
    res.status(500).json({ error: 'An unexpected server error occurred. Please try again.' });
  });

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(ROOT_DIR, 'dist');
    app.use(express.static(distDir));
    app.all('/api/*', (_req, res) => {
      res.status(404).json({ error: 'API endpoint not found.' });
    });
    app.get('/assets/*', (_req, res) => {
      res.status(404).type('text/plain').send('Asset not found.');
    });
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    app.get('/@vite/client', (_req, res) => {
      res.set('Cache-Control', 'no-store').type('application/javascript').send(DEV_VITE_CLIENT_SHIM);
    });
    app.get(['/dev-sw.js', '/sw.js'], (_req, res) => {
      res.set('Cache-Control', 'no-store').type('application/javascript').send(DEV_SW_CLEANUP_SHIM);
    });
    app.get('/manifest.webmanifest', (_req, res) => {
      res
        .set('Cache-Control', 'no-store')
        .type('application/manifest+json')
        .json({
          id: './',
          name: 'NFA Leave Card',
          short_name: 'NFA Leave',
          description:
            'Digital employee leave card ledger system with automatic Vacation Leave and Sick Leave balance calculation.',
          theme_color: '#1E3A5F',
          background_color: '#F4F6F9',
          display: 'standalone',
          start_url: './',
          scope: './',
          icons: [
            { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
            { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
            { src: 'pwa-maskable-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          ],
        });
    });
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
        watch: null,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    const mode = process.env.NODE_ENV === 'production' ? 'production' : 'development';
    console.log(`NFA Leave Card server running on http://0.0.0.0:${PORT} (${mode})`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
