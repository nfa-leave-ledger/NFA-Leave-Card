import type { Employee } from '../types/leave';
import { doesEmployeeNameMatchQuery, parseStoredEmployeeName } from './employeeNameAuth';
import { parseTrustedAppQrUrl } from './remoteScanSession';

export const EMPLOYEE_QR_QUERY_PARAM = 'employeeCard';
export const OPEN_EMPLOYEE_QR_EVENT = 'nfa-open-employee-qr';
export const EMPLOYEE_QR_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

export function isValidEmployeeQrId(value: unknown): value is string {
  return typeof value === 'string' && EMPLOYEE_QR_ID_REGEX.test(value);
}

/**
 * Builds a direct link that opens a single employee's leave card using only
 * the opaque Firestore document ID (no name, email, or personal info in the URL).
 */
export function buildEmployeeQrUrl(params: {
  origin: string;
  pathname: string;
  employeeId: string;
}): string {
  const parsed = new URL(params.origin);
  const isHttps = parsed.protocol === 'https:';
  const isLocalHttp =
    parsed.protocol === 'http:' &&
    (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1');
  if (!isHttps && !isLocalHttp) {
    throw new Error('Employee QR codes require an HTTPS or localhost app URL.');
  }
  const cleanId = params.employeeId.trim();
  if (!isValidEmployeeQrId(cleanId)) {
    throw new Error('Invalid employee record identifier.');
  }
  const cleanPathname = params.pathname.startsWith('/') ? params.pathname : `/${params.pathname}`;
  const query = new URLSearchParams({ [EMPLOYEE_QR_QUERY_PARAM]: cleanId }).toString();
  return `${parsed.origin}${cleanPathname}?${query}`;
}

export function parseEmployeeQrLink(search: string, hash = ''): string | null {
  try {
    const queryParams = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
    const fromQuery = (queryParams.get(EMPLOYEE_QR_QUERY_PARAM) ?? '').trim();
    if (isValidEmployeeQrId(fromQuery)) {
      return fromQuery;
    }

    if (hash) {
      const hashBody = hash.startsWith('#') ? hash.slice(1) : hash;
      const hashParams = new URLSearchParams(hashBody);
      const fromHash = (hashParams.get(EMPLOYEE_QR_QUERY_PARAM) ?? '').trim();
      if (isValidEmployeeQrId(fromHash)) {
        return fromHash;
      }
    }
    return null;
  } catch {
    return null;
  }
}

export function hasMalformedEmployeeQrParam(search: string, hash = ''): boolean {
  try {
    const queryParams = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
    const hashParams = new URLSearchParams(hash.startsWith('#') ? hash.slice(1) : hash);
    if (!queryParams.has(EMPLOYEE_QR_QUERY_PARAM) && !hashParams.has(EMPLOYEE_QR_QUERY_PARAM)) {
      return false;
    }
    return parseEmployeeQrLink(search, hash) === null;
  } catch {
    return false;
  }
}

/**
 * Strictly validates raw decoded QR text and returns only the bounded employee ID
 * when the URL scheme and host match this app's trusted allowlist.
 */
export function parseEmployeeQrPayload(rawText: unknown, currentOrigin?: string): string | null {
  const parsedUrl = parseTrustedAppQrUrl(rawText, currentOrigin);
  if (!parsedUrl) return null;
  return parseEmployeeQrLink(parsedUrl.search, parsedUrl.hash);
}

export function looksLikeEmployeeQrText(rawText: string): boolean {
  return rawText.toLowerCase().includes(`${EMPLOYEE_QR_QUERY_PARAM.toLowerCase()}=`);
}

export function dispatchOpenEmployeeQr(employeeId: string): void {
  if (typeof window === 'undefined') return;
  const cleanId = employeeId.trim();
  if (!isValidEmployeeQrId(cleanId)) return;
  window.dispatchEvent(
    new CustomEvent<{ employeeId: string }>(OPEN_EMPLOYEE_QR_EVENT, {
      detail: { employeeId: cleanId },
    }),
  );
}

export function buildEmployeeQrFilename(employeeName: string, cardNumber?: string): string {
  const slug = employeeName
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  const cardSlug = (cardNumber ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 20);
  const base = slug || 'employee';
  return cardSlug ? `nfa-qr-${base}-card-${cardSlug}.png` : `nfa-qr-${base}.png`;
}

function normalizeSearchText(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Filters an admin-visible employee roster for the QR generator, ranking exact
 * surname/full-name matches first, then surname prefix, then substring / card #.
 */
export function filterEmployeesForQrGenerator<
  T extends Pick<Employee, 'id' | 'name' | 'cardNumber' | 'position' | 'section'>,
>(employees: T[], rawQuery: string): T[] {
  const sorted = [...employees].sort((a, b) => a.name.localeCompare(b.name));
  const trimmed = rawQuery.trim();
  if (!trimmed) return sorted;

  const normalizedQuery = normalizeSearchText(trimmed);
  if (!normalizedQuery) return [];
  const queryTokens = normalizedQuery.split(' ').filter(Boolean);

  const exact: T[] = [];
  const surnamePrefix: T[] = [];
  const partial: T[] = [];

  for (const emp of sorted) {
    if (doesEmployeeNameMatchQuery(emp.name, trimmed)) {
      exact.push(emp);
      continue;
    }
    const parsed = parseStoredEmployeeName(emp.name);
    const surnameJoined = parsed.surnameTokens.join(' ');
    if (surnameJoined.startsWith(normalizedQuery)) {
      surnamePrefix.push(emp);
      continue;
    }
    const haystack = normalizeSearchText(
      `${emp.name} ${emp.cardNumber ?? ''} ${emp.position ?? ''} ${emp.section ?? ''}`,
    );
    if (queryTokens.every((token) => haystack.includes(token))) {
      partial.push(emp);
    }
  }

  return [...exact, ...surnamePrefix, ...partial];
}
