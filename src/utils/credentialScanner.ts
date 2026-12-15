import type { EmployeeSectionCode } from '../types/leave';

export type ScanTargetMode =
  | 'employee-lookup'
  | 'admin-auth'
  | 'employee-card'
  | 'profile-contact';

export interface ScannedCredentialFields {
  name: string;
  cardNumber: string;
  email: string;
  password: string;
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

export interface ParsedImageDataUrl {
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  base64Data: string;
}

const VALID_SCAN_TARGETS = new Set<ScanTargetMode>([
  'employee-lookup',
  'admin-auth',
  'employee-card',
  'profile-contact',
]);

const ALLOWED_IMAGE_MIME_TYPES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);
const MAX_BASE64_LENGTH = 8_500_000;

export function isValidScanTargetMode(value: unknown): value is ScanTargetMode {
  return typeof value === 'string' && VALID_SCAN_TARGETS.has(value as ScanTargetMode);
}

export function normalizeImageMimeType(
  rawMime: unknown,
): 'image/jpeg' | 'image/png' | 'image/webp' | null {
  if (typeof rawMime !== 'string') return null;
  const cleaned = rawMime.trim().toLowerCase();
  if (!ALLOWED_IMAGE_MIME_TYPES.has(cleaned)) return null;
  return cleaned === 'image/jpg' ? 'image/jpeg' : (cleaned as 'image/jpeg' | 'image/png' | 'image/webp');
}

export function parseImageDataUrl(
  input: unknown,
  fallbackMimeType?: unknown,
): ParsedImageDataUrl | null {
  if (typeof input !== 'string') return null;
  const trimmed = input.trim();
  if (!trimmed || trimmed.length > MAX_BASE64_LENGTH) return null;

  const dataUrlMatch = /^data:(image\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=]+)$/.exec(trimmed);
  if (dataUrlMatch) {
    const mimeType = normalizeImageMimeType(dataUrlMatch[1]);
    const base64Data = dataUrlMatch[2];
    if (!mimeType || base64Data.length < 16) return null;
    return { mimeType, base64Data };
  }

  const normalizedMime = normalizeImageMimeType(fallbackMimeType);
  if (!normalizedMime) return null;
  if (!/^[A-Za-z0-9+/=]+$/.test(trimmed) || trimmed.length < 16) return null;
  return {
    mimeType: normalizedMime,
    base64Data: trimmed,
  };
}

function cleanTextField(value: unknown, maxLength = 140): string {
  if (typeof value !== 'string') return '';
  return value.replace(/\s+/g, ' ').trim().slice(0, maxLength);
}

function cleanEmailField(value: unknown): string {
  const cleaned = cleanTextField(value, 160).toLowerCase();
  if (!cleaned) return '';
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleaned) ? cleaned : '';
}

function cleanBalanceField(value: unknown): string {
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
    return String(value);
  }
  if (typeof value !== 'string') return '';
  const match = value.replace(/,/g, '').match(/(\d+(?:\.\d{1,3})?)/);
  if (!match) return '';
  const parsed = Number.parseFloat(match[1]);
  return Number.isFinite(parsed) && parsed >= 0 ? String(parsed) : '';
}

export function normalizeEmploymentStatus(value: unknown): string {
  const text = cleanTextField(value, 60).toLowerCase();
  if (!text) return '';
  if (text.includes('perm') || text.includes('regular') || text.includes('plantilla')) {
    return 'Permanent';
  }
  if (text.includes('temp')) return 'Temporary';
  if (text.includes('casual')) return 'Casual';
  if (text.includes('job order') || text === 'jo' || text.includes('contract')) {
    return 'Job Order';
  }
  return '';
}

export function normalizeCivilStatus(value: unknown): string {
  const text = cleanTextField(value, 40).toLowerCase();
  if (!text) return '';
  if (text.includes('single') || text === 's') return 'Single';
  if (text.includes('marr') || text === 'm') return 'Married';
  if (text.includes('widow') || text === 'w') return 'Widowed';
  if (text.includes('separat')) return 'Separated';
  return '';
}

export function normalizeSectionFromText(value: unknown): EmployeeSectionCode {
  const text = cleanTextField(value, 120).toUpperCase();
  if (!text) return '';

  const exactCodes: Exclude<EmployeeSectionCode, ''>[] = ['AGS', 'BSM', 'FIN', 'FM', 'OBM', 'QA'];
  for (const code of exactCodes) {
    if (new RegExp(`(?:^|[^A-Z])${code}(?:$|[^A-Z])`).test(text)) {
      return code;
    }
  }

  if (text.includes('ADMIN') || text.includes('GENERAL SERVICES')) return 'AGS';
  if (text.includes('BUFFER STOCK')) return 'BSM';
  if (text.includes('FINANCE') || text.includes('ACCOUNTING') || text.includes('BUDGET')) {
    return 'FIN';
  }
  if (text.includes('FACILITY') || text.includes('WAREHOUSE')) return 'FM';
  if (text.includes('BRANCH MANAGER') || text.includes('OFFICE OF THE')) return 'OBM';
  if (text.includes('QUALITY ASSURANCE')) return 'QA';
  return '';
}

export function normalizeScannedCredentials(
  raw: Record<string, unknown>,
  target: ScanTargetMode,
): ScannedCredentialFields {
  const sectionHint =
    normalizeSectionFromText(raw.section) || normalizeSectionFromText(raw.directorateOffice);

  return {
    name: cleanTextField(raw.name, 140),
    cardNumber: cleanTextField(raw.cardNumber, 40),
    email: cleanEmailField(raw.email),
    password: target === 'admin-auth' ? cleanTextField(raw.password, 128) : '',
    contactNumber: cleanTextField(raw.contactNumber, 32),
    position: cleanTextField(raw.position, 120).toUpperCase(),
    employmentStatus: normalizeEmploymentStatus(raw.employmentStatus),
    civilStatus: normalizeCivilStatus(raw.civilStatus),
    entranceToDuty: cleanTextField(raw.entranceToDuty, 60),
    directorateOffice: cleanTextField(raw.directorateOffice, 100).toUpperCase(),
    section: sectionHint,
    initialVlBalance: cleanBalanceField(raw.initialVlBalance),
    initialSlBalance: cleanBalanceField(raw.initialSlBalance),
  };
}

export function countDetectedCredentialFields(
  credentials: ScannedCredentialFields,
  target: ScanTargetMode,
): number {
  if (target === 'employee-lookup') {
    return credentials.name ? 1 : 0;
  }
  if (target === 'admin-auth') {
    return [credentials.email, credentials.name, credentials.password].filter(Boolean).length;
  }
  if (target === 'profile-contact') {
    return [credentials.contactNumber, credentials.email].filter(Boolean).length;
  }
  return [
    credentials.name,
    credentials.cardNumber,
    credentials.email,
    credentials.position,
    credentials.employmentStatus,
    credentials.civilStatus,
    credentials.entranceToDuty,
    credentials.directorateOffice,
    credentials.section,
    credentials.initialVlBalance,
    credentials.initialSlBalance,
  ].filter(Boolean).length;
}
