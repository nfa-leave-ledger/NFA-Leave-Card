import type {
  AdminRecord,
  CivilStatusHistoryEntry,
  Employee,
  EmployeeSectionCode,
  LeaveEntry,
  LeaveRowKind,
  NameHistoryEntry,
  PositionHistoryEntry,
  UserAccessRole,
  UserProfile,
} from '../types/leave';
import {
  MAX_CIVIL_STATUS_HISTORY_ENTRIES,
  sanitizeCivilStatusHistory,
} from './civilStatusHistory';
import { roundLeave, sortEmployeesAlphabetically } from './leaveCalculator';
import { parseScanBatchEntryId } from './leaveCardScanner';
import {
  MAX_NAME_HISTORY_ENTRIES,
  sanitizeNameHistory,
} from './nameHistory';
import {
  MAX_POSITION_HISTORY_ENTRIES,
  sanitizePositionHistory,
} from './positionHistory';
import {
  CONTACT_NUMBER_MAX_LENGTH,
  PROFILE_PHOTO_MAX_CHARS,
  normalizeContactNumber,
  sanitizeAvatarUrl,
} from './profileHelpers';
import { normalizeSectionCode } from './sections';

export const PRIMARY_ADMIN_EMAIL = 'christiansuico678@gmail.com';
export const ID_PATTERN = /^[a-zA-Z0-9_\-]+$/;
export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const MAX_ID_LENGTH = 128;
export const MAX_NUMERIC_VALUE = 100000;

export const BLUEPRINT_LIMITS = {
  user: {
    displayNameMax: 120,
    emailMax: 254,
    photoURLMax: 500,
    customPhotoURLMax: PROFILE_PHOTO_MAX_CHARS,
    contactNumberMax: CONTACT_NUMBER_MAX_LENGTH,
  },
  admin: {
    displayNameMax: 120,
    emailMax: 254,
  },
  employee: {
    cardNumberMax: 40,
    nameMax: 160,
    nameHistoryMax: MAX_NAME_HISTORY_ENTRIES,
    emailMax: 254,
    positionMax: 160,
    positionHistoryMax: MAX_POSITION_HISTORY_ENTRIES,
    employmentStatusMax: 80,
    civilStatusMax: 60,
    civilStatusHistoryMax: MAX_CIVIL_STATUS_HISTORY_ENTRIES,
    entranceToDutyMax: 80,
    directorateOfficeMax: 120,
  },
  entry: {
    yearMin: 0,
    yearMax: 10,
    periodMin: 0,
    periodMax: 40,
    particularsMax: 300,
    wopayMax: 40,
    remarksMax: 200,
    balanceTextMax: 40,
    earnedTextMax: 30,
    deductionTextMax: 30,
  },
} as const;

export const VALID_LEAVE_ROW_KINDS: ReadonlySet<LeaveRowKind> = new Set([
  'entry',
  'brought_forward',
  'subtotal',
  'note',
]);

export interface EntryLiteralFields {
  rowKind?: LeaveRowKind;
  vlWopay?: string;
  vlRemarks?: string;
  slWopay?: string;
  slRemarks?: string;
  vlEarnedText?: string;
  slEarnedText?: string;
  vlDeductionText?: string;
  slDeductionText?: string;
  vlBalanceText?: string;
  slBalanceText?: string;
  isScannedLiteral?: boolean;
}

export interface EmployeeInputPayload {
  cardNumber: string;
  name: string;
  nameHistory?: NameHistoryEntry[];
  employeeEmail?: string;
  position: string;
  positionHistory?: PositionHistoryEntry[];
  employmentStatus: string;
  civilStatus: string;
  civilStatusHistory?: CivilStatusHistoryEntry[];
  entranceToDuty: string;
  directorateOffice: string;
  section?: EmployeeSectionCode;
  initialVlBalance: number;
  initialSlBalance: number;
}

export interface EntryInputPayload extends EntryLiteralFields {
  year: string;
  period: string;
  particulars: string;
  vl: { earned: number; deduction: number };
  sl: { earned: number; deduction: number };
}

export function normalizeEmail(email: string | null | undefined): string {
  return (email ?? '').trim().toLowerCase().slice(0, BLUEPRINT_LIMITS.user.emailMax);
}

export function maskEmailAddress(email: string | null | undefined): string {
  const normalized = normalizeEmail(email);
  if (!normalized || !normalized.includes('@')) return '';
  const [localPart, domain] = normalized.split('@');
  if (!localPart || !domain) return '';
  if (localPart.length <= 1) return `${localPart}*@${domain}`;
  if (localPart.length === 2) return `${localPart[0]}*@${domain}`;
  return `${localPart[0]}***${localPart[localPart.length - 1]}@${domain}`;
}

export function isPrimaryAdminEmail(
  email: string | null | undefined,
  activePrimaryEmail: string = PRIMARY_ADMIN_EMAIL,
): boolean {
  const normalizedTarget = normalizeEmail(email);
  const normalizedPrimary = normalizeEmail(activePrimaryEmail) || PRIMARY_ADMIN_EMAIL;
  return normalizedTarget !== '' && normalizedTarget === normalizedPrimary;
}

export function emailToAdminDocId(email: string): string {
  return normalizeEmail(email)
    .replace(/_/g, '_u_')
    .replace(/-/g, '_h_')
    .replace(/@/g, '_a_')
    .replace(/\./g, '_d_')
    .replace(/\+/g, '_p_')
    .replace(/[^a-zA-Z0-9_\-]/g, '_');
}

export function isValidEmailAddress(email: string): boolean {
  const normalized = normalizeEmail(email);
  return (
    normalized.length >= 3 &&
    normalized.length <= BLUEPRINT_LIMITS.user.emailMax &&
    EMAIL_PATTERN.test(normalized) &&
    isValidFirestoreId(emailToAdminDocId(normalized))
  );
}

export function isValidFirestoreId(id: string): boolean {
  return typeof id === 'string' && id.length >= 1 && id.length <= MAX_ID_LENGTH && ID_PATTERN.test(id);
}

export function sanitizeFirestoreId(rawId: string, fallbackPrefix = 'doc'): string {
  const cleaned = rawId.replace(/[^a-zA-Z0-9_\-]/g, '-').slice(0, MAX_ID_LENGTH);
  if (cleaned.length >= 1 && ID_PATTERN.test(cleaned)) {
    return cleaned;
  }
  const suffix = Math.random().toString(36).slice(2, 10);
  return `${fallbackPrefix}-${Date.now()}-${suffix}`.slice(0, MAX_ID_LENGTH);
}

export function clampBoundedString(value: string | null | undefined, maxLen: number): string {
  return (value ?? '').trim().slice(0, maxLen);
}

export function clampNonNegativeLeaveNumber(value: number): number {
  if (!Number.isFinite(value) || value < 0) return 0;
  const rounded = roundLeave(value);
  return rounded > MAX_NUMERIC_VALUE ? MAX_NUMERIC_VALUE : rounded;
}

export function resolveUserAccessRole(params: {
  email: string | null | undefined;
  hasAdminDoc: boolean;
  matchedEmployeesCount: number;
  activePrimaryEmail?: string;
}): UserAccessRole {
  if (isPrimaryAdminEmail(params.email, params.activePrimaryEmail) || params.hasAdminDoc) {
    return 'admin';
  }
  if (params.matchedEmployeesCount > 0) {
    return 'employee';
  }
  return 'unauthorized';
}

export function buildUserAccountFields(input: {
  uid: string;
  displayName?: string | null;
  email?: string | null;
  photoURL?: string | null;
}) {
  const email = normalizeEmail(input.email);
  const emailLocalPart = email.includes('@') ? email.split('@')[0] : '';
  const rawName = clampBoundedString(input.displayName, BLUEPRINT_LIMITS.user.displayNameMax);
  const displayName = (rawName || emailLocalPart || 'NFA User').slice(
    0,
    BLUEPRINT_LIMITS.user.displayNameMax,
  );
  const photoURL = clampBoundedString(input.photoURL, BLUEPRINT_LIMITS.user.photoURLMax);

  return {
    uid: sanitizeFirestoreId(input.uid, 'user'),
    displayName,
    email: email.length >= 3 ? email : 'user@example.com',
    photoURL,
  };
}

export function buildUserProfileUpdateFields(input: {
  displayName?: string | null;
  customPhotoURL?: string | null;
  contactNumber?: string | null;
}) {
  const safePhoto = sanitizeAvatarUrl(input.customPhotoURL).slice(
    0,
    BLUEPRINT_LIMITS.user.customPhotoURLMax,
  );
  const rawContact = normalizeContactNumber(input.contactNumber);
  const safeContact = /^[0-9+()\-\s]*$/.test(rawContact)
    ? rawContact.slice(0, BLUEPRINT_LIMITS.user.contactNumberMax)
    : '';
  const trimmedDisplayName = clampBoundedString(
    input.displayName,
    BLUEPRINT_LIMITS.user.displayNameMax,
  );

  return {
    ...(trimmedDisplayName ? { displayName: trimmedDisplayName } : {}),
    customPhotoURL: safePhoto,
    contactNumber: safeContact,
  };
}

export function mapStoredUserAccount(
  fallback: {
    uid: string;
    displayName?: string | null;
    email?: string | null;
    photoURL?: string | null;
  },
  storedData?: Record<string, unknown> | null,
): UserProfile {
  const base = buildUserAccountFields(fallback);
  const customPhotoURL = sanitizeAvatarUrl(
    typeof storedData?.customPhotoURL === 'string' ? storedData.customPhotoURL : '',
  );
  const contactNumber = normalizeContactNumber(
    typeof storedData?.contactNumber === 'string' ? storedData.contactNumber : '',
  );
  return {
    uid: base.uid,
    displayName:
      typeof storedData?.displayName === 'string' && storedData.displayName.trim()
        ? storedData.displayName.trim().slice(0, BLUEPRINT_LIMITS.user.displayNameMax)
        : base.displayName,
    email:
      typeof storedData?.email === 'string' && storedData.email.trim()
        ? normalizeEmail(storedData.email)
        : base.email,
    photoURL: base.photoURL,
    customPhotoURL,
    contactNumber: /^[0-9+()\-\s]*$/.test(contactNumber) ? contactNumber : '',
  };
}

export function buildUserProfileDirectoryFields(profile: UserProfile) {
  const email = normalizeEmail(profile.email);
  const displayName =
    clampBoundedString(profile.displayName, BLUEPRINT_LIMITS.user.displayNameMax) ||
    (email.includes('@') ? email.split('@')[0] : 'NFA User');
  const photoURL = clampBoundedString(profile.photoURL, BLUEPRINT_LIMITS.user.photoURLMax);
  const { customPhotoURL, contactNumber } = buildUserProfileUpdateFields({
    customPhotoURL: profile.customPhotoURL,
    contactNumber: profile.contactNumber,
  });

  return {
    uid: sanitizeFirestoreId(profile.uid, 'user'),
    email: email.length >= 3 ? email : 'user@example.com',
    displayName,
    photoURL,
    customPhotoURL,
    contactNumber,
  };
}

export function buildAdminCreateFields(input: {
  email: string;
  displayName?: string | null;
  addedByUid: string;
  addedByEmail: string;
}) {
  const normalizedEmail = normalizeEmail(input.email);
  return {
    email: normalizedEmail,
    displayName: clampBoundedString(input.displayName, BLUEPRINT_LIMITS.admin.displayNameMax),
    addedByUid: sanitizeFirestoreId(input.addedByUid, 'admin'),
    addedByEmail: normalizeEmail(input.addedByEmail) || PRIMARY_ADMIN_EMAIL,
  };
}

export function buildPrimaryAdminConfigFields(input: {
  email: string;
  updatedByUid: string;
  updatedByEmail: string;
}) {
  return {
    email: normalizeEmail(input.email),
    updatedByUid: sanitizeFirestoreId(input.updatedByUid, 'admin'),
    updatedByEmail: normalizeEmail(input.updatedByEmail) || PRIMARY_ADMIN_EMAIL,
  };
}

export function buildEmployeeUpdateFields(adminUid: string, data: EmployeeInputPayload) {
  const name = clampBoundedString(data.name, BLUEPRINT_LIMITS.employee.nameMax) || 'Unnamed Employee';
  const position = clampBoundedString(data.position, BLUEPRINT_LIMITS.employee.positionMax);
  const rawEmail = normalizeEmail(data.employeeEmail);
  const employeeEmail = rawEmail && EMAIL_PATTERN.test(rawEmail) ? rawEmail : '';
  const directorateOffice = clampBoundedString(
    data.directorateOffice,
    BLUEPRINT_LIMITS.employee.directorateOfficeMax,
  );
  const section = normalizeSectionCode(data.section, directorateOffice);

  const nameHistory =
    data.nameHistory !== undefined
      ? sanitizeNameHistory(data.nameHistory, { uppercaseNames: true })
      : undefined;
  const positionHistory =
    data.positionHistory !== undefined ? sanitizePositionHistory(data.positionHistory) : undefined;
  const civilStatusHistory =
    data.civilStatusHistory !== undefined
      ? sanitizeCivilStatusHistory(data.civilStatusHistory)
      : undefined;

  return {
    cardNumber: clampBoundedString(data.cardNumber, BLUEPRINT_LIMITS.employee.cardNumberMax),
    name,
    ...(nameHistory !== undefined ? { nameHistory } : {}),
    employeeEmail,
    position,
    ...(positionHistory !== undefined ? { positionHistory } : {}),
    employmentStatus: clampBoundedString(
      data.employmentStatus,
      BLUEPRINT_LIMITS.employee.employmentStatusMax,
    ),
    civilStatus: clampBoundedString(data.civilStatus, BLUEPRINT_LIMITS.employee.civilStatusMax),
    ...(civilStatusHistory !== undefined ? { civilStatusHistory } : {}),
    entranceToDuty: clampBoundedString(
      data.entranceToDuty,
      BLUEPRINT_LIMITS.employee.entranceToDutyMax,
    ),
    directorateOffice,
    section,
    initialVlBalance: clampNonNegativeLeaveNumber(data.initialVlBalance),
    initialSlBalance: clampNonNegativeLeaveNumber(data.initialSlBalance),
    updatedByUid: sanitizeFirestoreId(adminUid, 'admin'),
  };
}

export function buildEmployeeSelfEmailLinkFields(userUid: string, verifiedEmail: string) {
  const uid = sanitizeFirestoreId(userUid, 'user');
  const normalizedEmail = normalizeEmail(verifiedEmail);
  return {
    employeeEmail: normalizedEmail && EMAIL_PATTERN.test(normalizedEmail) ? normalizedEmail : '',
    employeeUid: uid,
    updatedByUid: uid,
  };
}

export function buildEmployeeCreateFields(adminUid: string, data: EmployeeInputPayload) {
  const uid = sanitizeFirestoreId(adminUid, 'admin');
  return {
    ...buildEmployeeUpdateFields(uid, data),
    createdByUid: uid,
  };
}

export function extractEntryLiteralFields(source: Record<string, unknown>): EntryLiteralFields {
  const result: EntryLiteralFields = {};
  if (typeof source.rowKind === 'string' && VALID_LEAVE_ROW_KINDS.has(source.rowKind as LeaveRowKind)) {
    result.rowKind = source.rowKind as LeaveRowKind;
  }
  const stringSpecs: Array<[Exclude<keyof EntryLiteralFields, 'rowKind' | 'isScannedLiteral'>, number]> = [
    ['vlWopay', BLUEPRINT_LIMITS.entry.wopayMax],
    ['vlRemarks', BLUEPRINT_LIMITS.entry.remarksMax],
    ['slWopay', BLUEPRINT_LIMITS.entry.wopayMax],
    ['slRemarks', BLUEPRINT_LIMITS.entry.remarksMax],
    ['vlEarnedText', BLUEPRINT_LIMITS.entry.earnedTextMax],
    ['slEarnedText', BLUEPRINT_LIMITS.entry.earnedTextMax],
    ['vlDeductionText', BLUEPRINT_LIMITS.entry.deductionTextMax],
    ['slDeductionText', BLUEPRINT_LIMITS.entry.deductionTextMax],
    ['vlBalanceText', BLUEPRINT_LIMITS.entry.balanceTextMax],
    ['slBalanceText', BLUEPRINT_LIMITS.entry.balanceTextMax],
  ];
  for (const [key, maxLen] of stringSpecs) {
    if (typeof source[key] === 'string') {
      result[key] = clampBoundedString(source[key], maxLen);
    }
  }
  if (typeof source.isScannedLiteral === 'boolean') {
    result.isScannedLiteral = source.isScannedLiteral;
  }
  return result;
}

export function buildLeaveEntryUpdateFields(adminUid: string, entry: EntryInputPayload) {
  const year = clampBoundedString(entry.year, BLUEPRINT_LIMITS.entry.yearMax);
  const period = clampBoundedString(entry.period, BLUEPRINT_LIMITS.entry.periodMax);
  const literalFields = extractEntryLiteralFields(entry as unknown as Record<string, unknown>);

  return {
    year,
    period,
    particulars: clampBoundedString(entry.particulars, BLUEPRINT_LIMITS.entry.particularsMax),
    vlEarned: clampNonNegativeLeaveNumber(entry.vl.earned),
    vlDeduction: clampNonNegativeLeaveNumber(entry.vl.deduction),
    slEarned: clampNonNegativeLeaveNumber(entry.sl.earned),
    slDeduction: clampNonNegativeLeaveNumber(entry.sl.deduction),
    ...literalFields,
    updatedByUid: sanitizeFirestoreId(adminUid, 'admin'),
  };
}

export function buildLeaveEntryCreateFields(
  adminUid: string,
  employeeId: string,
  entry: EntryInputPayload,
) {
  const uid = sanitizeFirestoreId(adminUid, 'admin');
  return {
    employeeId: sanitizeFirestoreId(employeeId, 'emp'),
    ...buildLeaveEntryUpdateFields(uid, entry),
    createdByUid: uid,
  };
}

export function toIsoString(rawTimestamp: unknown): string {
  if (typeof rawTimestamp === 'string' && rawTimestamp.trim()) {
    return rawTimestamp;
  }
  if (
    rawTimestamp &&
    typeof rawTimestamp === 'object' &&
    'toDate' in rawTimestamp &&
    typeof (rawTimestamp as { toDate: () => Date }).toDate === 'function'
  ) {
    return (rawTimestamp as { toDate: () => Date }).toDate().toISOString();
  }
  if (rawTimestamp instanceof Date) {
    return rawTimestamp.toISOString();
  }
  return new Date(0).toISOString();
}

function parsePeriodSortScore(period: string): number {
  const match = period.trim().match(/^(\d{1,2})\s*\/\s*([\d,\s-]+)/);
  if (!match) return Number.MAX_SAFE_INTEGER;
  const month = Number.parseInt(match[1], 10);
  if (!Number.isFinite(month)) return Number.MAX_SAFE_INTEGER;
  const dayMatches = match[2].match(/\d{1,2}/g) ?? [];
  const days = dayMatches
    .map((d) => Number.parseInt(d, 10))
    .filter((d) => Number.isFinite(d) && d >= 1 && d <= 31);
  if (days.length === 0) return Number.MAX_SAFE_INTEGER;
  const sortDay = Math.max(...days);
  return month * 100 + sortDay;
}

export function sortLeaveEntriesChronologically(entries: LeaveEntry[]): LeaveEntry[] {
  return [...entries].sort((a, b) => {
    const scanA = parseScanBatchEntryId(a.id);
    const scanB = parseScanBatchEntryId(b.id);
    if (scanA && scanB && scanA.batchStamp === scanB.batchStamp) {
      return scanA.index - scanB.index;
    }

    const timeA = Date.parse(a.createdAt);
    const timeB = Date.parse(b.createdAt);
    const validA = Number.isFinite(timeA) ? timeA : 0;
    const validB = Number.isFinite(timeB) ? timeB : 0;

    if (Math.abs(validA - validB) > 1000) {
      return validA - validB;
    }

    const yearA = Number.parseInt(a.year, 10);
    const yearB = Number.parseInt(b.year, 10);
    if (Number.isFinite(yearA) && Number.isFinite(yearB) && yearA !== yearB) {
      return yearA - yearB;
    }

    const periodScoreA = parsePeriodSortScore(a.period);
    const periodScoreB = parsePeriodSortScore(b.period);
    if (periodScoreA !== periodScoreB) {
      return periodScoreA - periodScoreB;
    }

    if (validA !== validB) {
      return validA - validB;
    }

    return a.id.localeCompare(b.id);
  });
}

export interface StoredEmployeeDocData {
  id: string;
  data: Record<string, unknown>;
}

export interface StoredEntryDocData {
  id: string;
  data: Record<string, unknown>;
}

export interface StoredAdminDocData {
  id: string;
  data: Record<string, unknown>;
}

export function mapStoredDocsToEmployees(
  employeeDocs: StoredEmployeeDocData[],
  entriesByEmployeeId: Record<string, StoredEntryDocData[]>,
): Employee[] {
  const mapped: Employee[] = employeeDocs.map(({ id, data }) => {
    const rawEntries = entriesByEmployeeId[id] ?? [];
    const entries: LeaveEntry[] = rawEntries.map(({ id: entryId, data: entryData }) => ({
      id: entryId,
      year: String(entryData.year ?? ''),
      period: String(entryData.period ?? ''),
      particulars: String(entryData.particulars ?? ''),
      vl: {
        earned: clampNonNegativeLeaveNumber(Number(entryData.vlEarned ?? 0)),
        deduction: clampNonNegativeLeaveNumber(Number(entryData.vlDeduction ?? 0)),
      },
      sl: {
        earned: clampNonNegativeLeaveNumber(Number(entryData.slEarned ?? 0)),
        deduction: clampNonNegativeLeaveNumber(Number(entryData.slDeduction ?? 0)),
      },
      createdAt: toIsoString(entryData.createdAt),
      ...extractEntryLiteralFields(entryData),
    }));

    const directorateOffice = String(data.directorateOffice ?? '');
    const section = normalizeSectionCode(
      typeof data.section === 'string' ? data.section : '',
      directorateOffice,
    );

    const employeeEmail = normalizeEmail(
      typeof data.employeeEmail === 'string' ? data.employeeEmail : '',
    );
    const employeeUid =
      typeof data.employeeUid === 'string' && isValidFirestoreId(data.employeeUid)
        ? data.employeeUid
        : '';

    const nameHistory = sanitizeNameHistory(data.nameHistory);
    const positionHistory = sanitizePositionHistory(data.positionHistory);
    const civilStatusHistory = sanitizeCivilStatusHistory(data.civilStatusHistory);

    return {
      id,
      cardNumber: String(data.cardNumber ?? ''),
      name: String(data.name ?? ''),
      ...(nameHistory.length > 0 ? { nameHistory } : {}),
      employeeEmail,
      employeeUid,
      hasLinkedEmail: Boolean(employeeEmail),
      maskedLinkedEmail: maskEmailAddress(employeeEmail),
      position: String(data.position ?? ''),
      ...(positionHistory.length > 0 ? { positionHistory } : {}),
      employmentStatus: String(data.employmentStatus ?? ''),
      civilStatus: String(data.civilStatus ?? ''),
      ...(civilStatusHistory.length > 0 ? { civilStatusHistory } : {}),
      entranceToDuty: String(data.entranceToDuty ?? ''),
      directorateOffice,
      section,
      initialVlBalance: clampNonNegativeLeaveNumber(Number(data.initialVlBalance ?? 0)),
      initialSlBalance: clampNonNegativeLeaveNumber(Number(data.initialSlBalance ?? 0)),
      entries: sortLeaveEntriesChronologically(entries),
      createdAt: toIsoString(data.createdAt),
    };
  });

  return sortEmployeesAlphabetically(mapped);
}

export function mapStoredDocsToAdmins(
  adminDocs: StoredAdminDocData[],
  activePrimaryEmail: string = PRIMARY_ADMIN_EMAIL,
): AdminRecord[] {
  const resolvedPrimary = normalizeEmail(activePrimaryEmail) || PRIMARY_ADMIN_EMAIL;
  const byEmail = new Map<string, AdminRecord>();

  for (const { id, data } of adminDocs) {
    const email = normalizeEmail(typeof data.email === 'string' ? data.email : '');
    if (!email) continue;
    byEmail.set(email, {
      id,
      email,
      displayName: String(data.displayName ?? ''),
      addedByUid: String(data.addedByUid ?? ''),
      addedByEmail: normalizeEmail(typeof data.addedByEmail === 'string' ? data.addedByEmail : ''),
      isPrimary: isPrimaryAdminEmail(email, resolvedPrimary),
      createdAt: toIsoString(data.createdAt),
    });
  }

  if (!byEmail.has(resolvedPrimary)) {
    byEmail.set(resolvedPrimary, {
      id: emailToAdminDocId(resolvedPrimary),
      email: resolvedPrimary,
      displayName: 'Primary Admin',
      addedByUid: 'system',
      addedByEmail: resolvedPrimary,
      isPrimary: true,
      createdAt: new Date(0).toISOString(),
    });
  }

  return Array.from(byEmail.values()).sort((a, b) => {
    if (a.isPrimary !== b.isPrimary) return a.isPrimary ? -1 : 1;
    return a.email.localeCompare(b.email);
  });
}

export const IMPORT_BATCH_CHUNK_LIMIT = 450;
export const IMPORT_BATCH_MAX_CONCURRENCY = 3;

export interface LeaveCardImportProgress {
  phase: 'loading_existing' | 'saving';
  completedOps: number;
  totalOps: number;
  completedBatches: number;
  totalBatches: number;
}

export function splitIntoBatches<T>(items: readonly T[], chunkSize: number): T[][] {
  const safeSize = Math.max(1, Math.floor(chunkSize));
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += safeSize) {
    chunks.push(items.slice(i, i + safeSize));
  }
  return chunks;
}

export async function runBoundedConcurrentTasks<T>(
  items: readonly T[],
  maxConcurrency: number,
  worker: (item: T, index: number) => Promise<void>,
): Promise<void> {
  if (items.length === 0) return;
  const limit = Math.max(1, Math.min(items.length, Math.floor(maxConcurrency)));
  let nextIndex = 0;
  let firstError: unknown = null;
  let hasError = false;

  const runWorker = async () => {
    while (!hasError) {
      const currentIndex = nextIndex;
      if (currentIndex >= items.length) return;
      nextIndex += 1;
      try {
        await worker(items[currentIndex], currentIndex);
      } catch (err) {
        if (!hasError) {
          hasError = true;
          firstError = err;
        }
        return;
      }
    }
  };

  await Promise.all(Array.from({ length: limit }, () => runWorker()));
  if (hasError) {
    throw firstError;
  }
}

