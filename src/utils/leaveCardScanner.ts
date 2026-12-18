import type { EmployeeSectionCode, LeaveRowKind } from '../types/leave';

export const MAX_SCANNED_ROWS_PER_PAGE = 120;
export const MAX_SCANNED_PAGES = 40;
export const MAX_SCAN_NUMERIC_VALUE = 100_000;
export const BALANCE_MATCH_TOLERANCE = 0.001;
export const SCAN_BATCH_ID_PREFIX = 'entry-scan-';

export type FullCardImportMode = 'create' | 'append' | 'replace';

export interface ScannedLeaveCardHeader {
  name: string;
  cardNumber: string;
  position: string;
  employmentStatus: string;
  civilStatus: string;
  entranceToDuty: string;
  directorateOffice: string;
  section: EmployeeSectionCode;
  initialVlBalance: number | null;
  initialSlBalance: number | null;
  hasHeader: boolean;
  hasBroughtForward: boolean;
}

export interface ScannedLeaveCardRow {
  id: string;
  pageNumber: number;
  rowKind: LeaveRowKind;
  year: string;
  period: string;
  particulars: string;
  vlEarned: number;
  vlDeduction: number;
  slEarned: number;
  slDeduction: number;
  vlEarnedText: string;
  vlDeductionText: string;
  vlBalanceText: string;
  vlWopay: string;
  vlRemarks: string;
  slEarnedText: string;
  slDeductionText: string;
  slBalanceText: string;
  slWopay: string;
  slRemarks: string;
  printedVlBalance: number | null;
  printedSlBalance: number | null;
  isNonDeductible: boolean;
  isCarriedForward: boolean;
  needsReview: boolean;
  note: string;
  included: boolean;
}

export interface ScannedLeaveCardPageResult {
  pageNumber: number;
  isContinuationPage: boolean;
  header: ScannedLeaveCardHeader;
  rows: ScannedLeaveCardRow[];
  carriedForwardVl: number | null;
  carriedForwardSl: number | null;
  lastDetectedYear: string;
  warnings: string[];
}

export type ReconciledRowStatus = 'ok' | 'mismatch' | 'cascade' | 'review' | 'info' | 'excluded';

export interface ReconciledScannedRow extends ScannedLeaveCardRow {
  computedVlBalance: number;
  computedSlBalance: number;
  vlDiff: number | null;
  slDiff: number | null;
  hasVlMismatch: boolean;
  hasSlMismatch: boolean;
  isStepVlMismatch: boolean;
  isStepSlMismatch: boolean;
  rowStatus: ReconciledRowStatus;
}

export interface ReconciliationSummary {
  rows: ReconciledScannedRow[];
  endingVl: number;
  endingSl: number;
  includedCount: number;
  excludedCount: number;
  mismatchCount: number;
  rootMismatchCount: number;
  reviewCount: number;
  infoCount: number;
  attentionCount: number;
}

export interface MergedLeaveCardScan {
  header: ScannedLeaveCardHeader;
  rows: ScannedLeaveCardRow[];
  warnings: string[];
  pageSummaries: Array<{
    pageNumber: number;
    rowCount: number;
    isContinuationPage: boolean;
    carriedForwardVl: number | null;
    carriedForwardSl: number | null;
    endingVl: number;
    endingSl: number;
  }>;
}

export interface EmployeeMatchCandidate {
  id: string;
  name: string;
  cardNumber: string;
  position?: string;
}

export interface LeaveCardScanPromptContext {
  pageNumber: number;
  previousYear?: string;
  previousVlBalance?: number | null;
  previousSlBalance?: number | null;
}

export interface LeaveCardImportValidation {
  valid: boolean;
  errors: string[];
  invalidRowIds: string[];
  includedRows: ScannedLeaveCardRow[];
}

const VALID_SECTIONS: readonly Exclude<EmployeeSectionCode, ''>[] = [
  'AGS',
  'BSM',
  'FIN',
  'FM',
  'OBM',
  'QA',
];

const NON_DEDUCTIBLE_PATTERN =
  /\b(?:SPCL|SPL|SPECIAL\s+PRIVILEGE|SOLO\s+PARENT|PARENTAL\s+LEAVE|PATERNITY|MATERNITY|WELLNESS\s+LEAVE|CALAMITY\s+LEAVE|EMERGENCY\s+LEAVE|VAWC|GYNA?ECOLOGICAL|STUDY\s+LEAVE|REHAB(?:ILITATION)?\s+LEAVE|ADOPTION\s+LEAVE|ANTI[\s-]?VAWC|MAGNA\s+CARTA)\b/i;

const BROUGHT_FORWARD_PATTERN = /\b(?:BAL\.?\s*)?BROUGHT\s+FORWARD\b/i;
const PURE_YEAR_PATTERN = /^(?:19|20)\d{2}$/;
const SCAN_BATCH_ID_REGEX = /^entry-scan-([a-zA-Z0-9_]+)-(\d{1,6})$/;
const SUFFIX_TOKENS = new Set(['jr', 'sr', 'ii', 'iii', 'iv', 'v']);

function roundLeaveLocal(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 1000) / 1000;
}

function clampLeaveNumber(value: number): number {
  if (!Number.isFinite(value) || value < 0) return 0;
  const rounded = roundLeaveLocal(value);
  return rounded > MAX_SCAN_NUMERIC_VALUE ? MAX_SCAN_NUMERIC_VALUE : rounded;
}

function cleanText(value: unknown, maxLength: number): string {
  if (typeof value !== 'string') return '';
  return value.replace(/\s+/g, ' ').trim().slice(0, maxLength);
}

function normalizeEmploymentStatusLocal(value: unknown): string {
  const cleaned = cleanText(value, 80);
  const text = cleaned.toLowerCase();
  if (!text) return '';
  if (text.includes('perm') || text.includes('regular') || text.includes('plantilla')) {
    return 'Permanent';
  }
  if (text.includes('temp')) return 'Temporary';
  if (text.includes('casual')) return 'Casual';
  if (text.includes('job order') || text === 'jo' || text.includes('contract')) {
    return 'Job Order';
  }
  return cleaned;
}

function normalizeCivilStatusLocal(value: unknown): string {
  const cleaned = cleanText(value, 60);
  const text = cleaned.toLowerCase();
  if (!text) return '';
  if (text.includes('single') || text === 's') return 'Single';
  if (text.includes('marr') || text === 'm') return 'Married';
  if (text.includes('widow') || text === 'w') return 'Widowed';
  if (text.includes('separat')) return 'Separated';
  return cleaned;
}

function normalizeSectionLocal(value: unknown): EmployeeSectionCode {
  const text = cleanText(value, 120).toUpperCase();
  if (!text) return '';
  for (const code of VALID_SECTIONS) {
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

export function isParenthesizedValue(raw: unknown): boolean {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  return /^\(\s*\d*(?:\.\d+)?\s*\)$/.test(trimmed);
}

export function parseHandwrittenLeaveNumber(raw: unknown): number | null {
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw < 0) return null;
    return clampLeaveNumber(raw);
  }
  if (typeof raw !== 'string') return null;

  const trimmed = raw.trim();
  if (!trimmed) return null;

  const lower = trimmed.toLowerCase();
  if (lower === 'null' || lower === 'n/a' || lower === 'na' || lower === 'none') {
    return null;
  }

  // Handle "- 0 -", "-0-", "— 0 —", "0", "-", "—", "nil"
  if (/^[-–—\s]*0+(?:\.0+)?[-–—\s]*$/.test(trimmed) || lower === 'nil') {
    return 0;
  }
  if (/^[-–—]+$/.test(trimmed)) {
    return 0;
  }

  // Strip surrounding parentheses, spaces, commas, and decorative dashes
  const unwrapped = trimmed
    .replace(/^\(\s*/, '')
    .replace(/\s*\)$/, '')
    .replace(/,/g, '')
    .replace(/\s+/g, '');

  // Reject explicit negative values like "-2" unless it was a zero marker above
  if (/^[-–—]\d/.test(unwrapped)) {
    return null;
  }

  // Normalize leading decimal like ".01" -> "0.01"
  const normalized = unwrapped.startsWith('.') ? `0${unwrapped}` : unwrapped;
  const match = /^(\d+(?:\.\d+)?)/.exec(normalized);
  if (!match) return null;

  const parsed = Number.parseFloat(match[1]);
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  return clampLeaveNumber(parsed);
}

export function parseSignedHandwrittenBalance(raw: unknown): number | null {
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) return null;
    const clamped = Math.max(-MAX_SCAN_NUMERIC_VALUE, Math.min(MAX_SCAN_NUMERIC_VALUE, roundLeaveLocal(raw)));
    return Object.is(clamped, -0) ? 0 : clamped;
  }
  if (typeof raw !== 'string') return null;

  const trimmed = raw.trim();
  if (!trimmed) return null;
  const lower = trimmed.toLowerCase();
  if (lower === 'null' || lower === 'n/a' || lower === 'na' || lower === 'none') {
    return null;
  }
  if (/^[-–—\s]*0+(?:\.0+)?[-–—\s]*$/.test(trimmed) || /^[-–—]+$/.test(trimmed) || lower === 'nil') {
    return 0;
  }

  let negative = false;
  let candidate = trimmed;
  const parenMatch = candidate.match(/^\(\s*([^()]+?)\s*\)$/);
  if (parenMatch) {
    negative = true;
    candidate = parenMatch[1];
  }
  candidate = candidate.replace(/,/g, '').replace(/\s+/g, '');
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(candidate)) {
    return null;
  }
  const parsed = Number(candidate);
  if (!Number.isFinite(parsed)) return null;
  const signed = negative ? -Math.abs(parsed) : parsed;
  const clamped = Math.max(-MAX_SCAN_NUMERIC_VALUE, Math.min(MAX_SCAN_NUMERIC_VALUE, roundLeaveLocal(signed)));
  return Object.is(clamped, -0) ? 0 : clamped;
}

function cleanNumericCellText(raw: unknown, maxLength: number, zeroMeansBlank: boolean): string {
  if (raw === null || raw === undefined) return '';
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) return '';
    if (zeroMeansBlank && raw === 0) return '';
    return Number(roundLeaveLocal(raw).toFixed(3)).toString().slice(0, maxLength);
  }
  if (typeof raw === 'string') {
    const trimmed = raw.replace(/\s+/g, ' ').trim();
    if (!trimmed) return '';
    return trimmed.slice(0, maxLength);
  }
  return '';
}

export function isNonDeductibleLeaveParticulars(particulars: string): boolean {
  if (!particulars.trim()) return false;
  return NON_DEDUCTIBLE_PATTERN.test(particulars);
}

export function isBalanceBroughtForwardRow(period: string, particulars: string): boolean {
  return BROUGHT_FORWARD_PATTERN.test(period) || BROUGHT_FORWARD_PATTERN.test(particulars);
}

export function extractValidYear(raw: unknown): string {
  if (typeof raw === 'number' && Number.isInteger(raw) && raw >= 1950 && raw <= 2099) {
    return String(raw);
  }
  if (typeof raw !== 'string') return '';
  const match = /\b((?:19|20)\d{2})\b/.exec(raw.trim());
  return match ? match[1] : '';
}

export function createEmptyScannedHeader(): ScannedLeaveCardHeader {
  return {
    name: '',
    cardNumber: '',
    position: '',
    employmentStatus: '',
    civilStatus: '',
    entranceToDuty: '',
    directorateOffice: '',
    section: '',
    initialVlBalance: null,
    initialSlBalance: null,
    hasHeader: false,
    hasBroughtForward: false,
  };
}

export function normalizeScannedLeaveCardPage(
  raw: Record<string, unknown>,
  context: { pageNumber: number; previousYear?: string },
): ScannedLeaveCardPageResult {
  const pageNumber = Math.max(1, Math.min(MAX_SCANNED_PAGES, Math.floor(context.pageNumber || 1)));
  const rawHeader =
    raw.header && typeof raw.header === 'object' && !Array.isArray(raw.header)
      ? (raw.header as Record<string, unknown>)
      : {};

  const section =
    normalizeSectionLocal(rawHeader.section) || normalizeSectionLocal(rawHeader.directorateOffice);
  const name = cleanText(rawHeader.name, 160);
  const cardNumber = cleanText(rawHeader.cardNumber, 40);
  const position = cleanText(rawHeader.position, 160).toUpperCase();
  const employmentStatus = normalizeEmploymentStatusLocal(rawHeader.employmentStatus);
  const civilStatus = normalizeCivilStatusLocal(rawHeader.civilStatus);
  const entranceToDuty = cleanText(rawHeader.entranceToDuty, 80);
  const directorateOffice = cleanText(rawHeader.directorateOffice, 120).toUpperCase();

  let carriedForwardVl = parseSignedHandwrittenBalance(
    raw.carriedForwardVl ?? rawHeader.initialVlBalance,
  );
  let carriedForwardSl = parseSignedHandwrittenBalance(
    raw.carriedForwardSl ?? rawHeader.initialSlBalance,
  );

  const hasHeaderFields = Boolean(
    name || position || employmentStatus || civilStatus || entranceToDuty || directorateOffice,
  );
  const explicitContinuation = raw.isContinuationPage === true;
  const isContinuationPage = explicitContinuation || (!hasHeaderFields && pageNumber > 1);

  const rawRows = Array.isArray(raw.rows) ? raw.rows : [];
  const warnings: string[] = [];
  if (rawRows.length > MAX_SCANNED_ROWS_PER_PAGE) {
    warnings.push(
      `Page ${pageNumber} contained more than ${MAX_SCANNED_ROWS_PER_PAGE} rows; extra rows were trimmed.`,
    );
  }

  let activeYear = extractValidYear(context.previousYear);
  const normalizedRows: ScannedLeaveCardRow[] = [];

  for (let i = 0; i < Math.min(rawRows.length, MAX_SCANNED_ROWS_PER_PAGE); i += 1) {
    const item = rawRows[i];
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const record = item as Record<string, unknown>;

    const rowType = cleanText(record.rowType, 30).toLowerCase();
    if (rowType === 'blank') continue;

    const rawPeriod = cleanText(record.period, 40);
    const rawParticulars = cleanText(record.particulars, 300);
    const explicitYear = extractValidYear(record.year);
    const rawYearText = cleanText(record.year, 10);
    const periodAsYear = PURE_YEAR_PATTERN.test(rawPeriod) ? rawPeriod : '';

    const vlEarnedText = cleanNumericCellText(record.vlEarned, 30, true);
    const vlDeductionText = cleanNumericCellText(record.vlDeduction, 30, true);
    const vlBalanceRaw = record.vlBalanceText !== undefined ? record.vlBalanceText : record.printedVlBalance;
    const vlBalanceText = cleanNumericCellText(vlBalanceRaw, 40, false);
    const vlWopay = cleanText(record.vlWopay, 40);
    const vlRemarks = cleanText(record.vlRemarks, 200);

    const slEarnedText = cleanNumericCellText(record.slEarned, 30, true);
    const slDeductionText = cleanNumericCellText(record.slDeduction, 30, true);
    const slBalanceRaw = record.slBalanceText !== undefined ? record.slBalanceText : record.printedSlBalance;
    const slBalanceText = cleanNumericCellText(slBalanceRaw, 40, false);
    const slWopay = cleanText(record.slWopay, 40);
    const slRemarks = cleanText(record.slRemarks, 200);

    const parsedVlEarned = parseHandwrittenLeaveNumber(record.vlEarned);
    const parsedVlDed = parseHandwrittenLeaveNumber(record.vlDeduction);
    const parsedSlEarned = parseHandwrittenLeaveNumber(record.slEarned);
    const parsedSlDed = parseHandwrittenLeaveNumber(record.slDeduction);
    const printedVlBalance = parseSignedHandwrittenBalance(vlBalanceRaw);
    const printedSlBalance = parseSignedHandwrittenBalance(slBalanceRaw);

    const hasOtherColumnContent =
      rawParticulars !== '' ||
      vlEarnedText !== '' ||
      vlDeductionText !== '' ||
      vlBalanceText !== '' ||
      vlWopay !== '' ||
      vlRemarks !== '' ||
      slEarnedText !== '' ||
      slDeductionText !== '' ||
      slBalanceText !== '' ||
      slWopay !== '' ||
      slRemarks !== '' ||
      (parsedVlEarned ?? 0) > 0 ||
      (parsedVlDed ?? 0) > 0 ||
      (parsedSlEarned ?? 0) > 0 ||
      (parsedSlDed ?? 0) > 0 ||
      printedVlBalance !== null ||
      printedSlBalance !== null;

    const isExplicitYearMarker =
      record.isYearMarker === true || rowType === 'year_marker' || rowType === 'year';

    if ((isExplicitYearMarker || periodAsYear !== '') && !hasOtherColumnContent) {
      const markerYear = explicitYear || periodAsYear;
      if (markerYear) activeYear = markerYear;
      continue;
    }

    if (explicitYear) {
      activeYear = explicitYear;
    } else if (periodAsYear) {
      activeYear = periodAsYear;
    } else {
      const periodEmbeddedYear = extractValidYear(rawPeriod);
      if (periodEmbeddedYear) {
        activeYear = periodEmbeddedYear;
      }
    }

    const isBroughtForward =
      record.isCarriedForward === true ||
      rowType === 'brought_forward' ||
      rowType === 'balance_brought_forward' ||
      isBalanceBroughtForwardRow(rawPeriod, rawParticulars);

    let rowKind: LeaveRowKind = 'entry';
    if (isBroughtForward) {
      rowKind = 'brought_forward';
      const bfVl = printedVlBalance ?? parseSignedHandwrittenBalance(record.vlEarned);
      const bfSl = printedSlBalance ?? parseSignedHandwrittenBalance(record.slEarned);
      if (bfVl !== null) carriedForwardVl = bfVl;
      if (bfSl !== null) carriedForwardSl = bfSl;
    } else if (rowType === 'subtotal' || rowType === 'total') {
      rowKind = 'subtotal';
    } else if (rowType === 'note') {
      rowKind = 'note';
    }

    if (rawPeriod === '' && !hasOtherColumnContent) {
      continue;
    }

    const period = rawPeriod.slice(0, 40);
    const particulars =
      rowKind === 'brought_forward' && !rawParticulars
        ? 'BAL. BROUGHT FORWARD:'
        : rawParticulars.slice(0, 300);

    const isNonDeductible =
      rowKind === 'entry' &&
      (record.isNonDeductible === true || isNonDeductibleLeaveParticulars(particulars));

    const vlEarned = rowKind === 'entry' ? (parsedVlEarned ?? 0) : 0;
    const slEarned = rowKind === 'entry' ? (parsedSlEarned ?? 0) : 0;
    const vlDeduction = rowKind === 'entry' && !isNonDeductible ? (parsedVlDed ?? 0) : 0;
    const slDeduction = rowKind === 'entry' && !isNonDeductible ? (parsedSlDed ?? 0) : 0;
    const needsReview = record.needsReview === true;
    const note = cleanText(record.note, 180);
    const resolvedYear = activeYear || rawYearText;

    normalizedRows.push({
      id: `scan-p${pageNumber}-r${normalizedRows.length + 1}`,
      pageNumber,
      rowKind,
      year: resolvedYear,
      period,
      particulars,
      vlEarned,
      vlDeduction,
      slEarned,
      slDeduction,
      vlEarnedText,
      vlDeductionText,
      vlBalanceText,
      vlWopay,
      vlRemarks,
      slEarnedText,
      slDeductionText,
      slBalanceText,
      slWopay,
      slRemarks,
      printedVlBalance,
      printedSlBalance,
      isNonDeductible,
      isCarriedForward: rowKind === 'brought_forward',
      needsReview,
      note,
      included: true,
    });
  }

  const hasBroughtForward = carriedForwardVl !== null || carriedForwardSl !== null;
  const safeInitialVl =
    !isContinuationPage && carriedForwardVl !== null && carriedForwardVl >= 0
      ? carriedForwardVl
      : null;
  const safeInitialSl =
    !isContinuationPage && carriedForwardSl !== null && carriedForwardSl >= 0
      ? carriedForwardSl
      : null;
  const header: ScannedLeaveCardHeader = {
    name,
    cardNumber,
    position,
    employmentStatus,
    civilStatus,
    entranceToDuty,
    directorateOffice,
    section,
    initialVlBalance: safeInitialVl,
    initialSlBalance: safeInitialSl,
    hasHeader: hasHeaderFields,
    hasBroughtForward,
  };

  if (normalizedRows.length === 0 && !hasHeaderFields && !hasBroughtForward) {
    warnings.push(`No readable leave card entries were detected on page ${pageNumber}.`);
  }

  return {
    pageNumber,
    isContinuationPage,
    header,
    rows: normalizedRows,
    carriedForwardVl,
    carriedForwardSl,
    lastDetectedYear: activeYear,
    warnings,
  };
}

function formatDiffNumber(value: number): string {
  const rounded = roundLeaveLocal(value);
  const safe = Object.is(rounded, -0) ? 0 : rounded;
  const scaled = Math.abs(safe * 100);
  const hasThousandths = Math.abs(scaled - Math.round(scaled)) > 0.0001;
  return safe.toFixed(hasThousandths ? 3 : 2);
}

export function mergeScannedLeaveCardPages(
  pages: ScannedLeaveCardPageResult[],
  fallbackYear: string,
  openingOverride?: { vl?: number | null; sl?: number | null },
): MergedLeaveCardScan {
  const sorted = [...pages].sort((a, b) => a.pageNumber - b.pageNumber);
  const mergedHeader = createEmptyScannedHeader();
  const warnings: string[] = [];

  for (const page of sorted) {
    warnings.push(...page.warnings);
    const h = page.header;
    if (!mergedHeader.name && h.name) mergedHeader.name = h.name;
    if (!mergedHeader.cardNumber && h.cardNumber) mergedHeader.cardNumber = h.cardNumber;
    if (!mergedHeader.position && h.position) mergedHeader.position = h.position;
    if (!mergedHeader.employmentStatus && h.employmentStatus) {
      mergedHeader.employmentStatus = h.employmentStatus;
    }
    if (!mergedHeader.civilStatus && h.civilStatus) mergedHeader.civilStatus = h.civilStatus;
    if (!mergedHeader.entranceToDuty && h.entranceToDuty) {
      mergedHeader.entranceToDuty = h.entranceToDuty;
    }
    if (!mergedHeader.directorateOffice && h.directorateOffice) {
      mergedHeader.directorateOffice = h.directorateOffice;
    }
    if (!mergedHeader.section && h.section) mergedHeader.section = h.section;
    if (h.hasHeader) mergedHeader.hasHeader = true;
    if (mergedHeader.initialVlBalance === null && h.initialVlBalance !== null) {
      mergedHeader.initialVlBalance = h.initialVlBalance;
      mergedHeader.hasBroughtForward = true;
    }
    if (mergedHeader.initialSlBalance === null && h.initialSlBalance !== null) {
      mergedHeader.initialSlBalance = h.initialSlBalance;
      mergedHeader.hasBroughtForward = true;
    }
  }

  // If page 1 itself was a continuation page with a non-negative brought-forward balance, keep it available as default opening
  if (sorted.length > 0) {
    if (
      mergedHeader.initialVlBalance === null &&
      sorted[0].carriedForwardVl !== null &&
      sorted[0].carriedForwardVl >= 0
    ) {
      mergedHeader.initialVlBalance = sorted[0].carriedForwardVl;
      mergedHeader.hasBroughtForward = true;
    }
    if (
      mergedHeader.initialSlBalance === null &&
      sorted[0].carriedForwardSl !== null &&
      sorted[0].carriedForwardSl >= 0
    ) {
      mergedHeader.initialSlBalance = sorted[0].carriedForwardSl;
      mergedHeader.hasBroughtForward = true;
    }
  }

  let runningYear = extractValidYear(fallbackYear);
  let runningVl = roundLeaveLocal(openingOverride?.vl ?? mergedHeader.initialVlBalance ?? 0);
  let runningSl = roundLeaveLocal(openingOverride?.sl ?? mergedHeader.initialSlBalance ?? 0);

  const mergedRows: ScannedLeaveCardRow[] = [];
  const pageSummaries: MergedLeaveCardScan['pageSummaries'] = [];

  for (let pIdx = 0; pIdx < sorted.length; pIdx += 1) {
    const page = sorted[pIdx];

    for (const row of page.rows) {
      const validRowYear = extractValidYear(row.year);
      if (validRowYear) {
        runningYear = validRowYear;
      }
      const rowYear = row.year.trim() ? row.year.trim().slice(0, 10) : runningYear;
      const cloned: ScannedLeaveCardRow = {
        ...row,
        id: `scan-p${page.pageNumber}-r${mergedRows.length + 1}`,
        year: rowYear,
      };
      if (cloned.included) {
        if (cloned.rowKind === 'brought_forward') {
          if (cloned.printedVlBalance !== null) runningVl = roundLeaveLocal(cloned.printedVlBalance);
          if (cloned.printedSlBalance !== null) runningSl = roundLeaveLocal(cloned.printedSlBalance);
        } else if (cloned.rowKind !== 'subtotal' && cloned.rowKind !== 'note') {
          runningVl = roundLeaveLocal(runningVl + cloned.vlEarned - cloned.vlDeduction);
          runningSl = roundLeaveLocal(runningSl + cloned.slEarned - cloned.slDeduction);
          if (cloned.printedVlBalance !== null) runningVl = roundLeaveLocal(cloned.printedVlBalance);
          if (cloned.printedSlBalance !== null) runningSl = roundLeaveLocal(cloned.printedSlBalance);
        }
      }
      mergedRows.push(cloned);
    }

    pageSummaries.push({
      pageNumber: page.pageNumber,
      rowCount: page.rows.length,
      isContinuationPage: page.isContinuationPage,
      carriedForwardVl: page.carriedForwardVl,
      carriedForwardSl: page.carriedForwardSl,
      endingVl: runningVl,
      endingSl: runningSl,
    });
  }

  return {
    header: mergedHeader,
    rows: mergedRows,
    warnings,
    pageSummaries,
  };
}

export function reconcileScannedLeaveRows(
  rows: ScannedLeaveCardRow[],
  openingVl: number,
  openingSl: number,
): ReconciliationSummary {
  let runningVl = roundLeaveLocal(openingVl);
  let runningSl = roundLeaveLocal(openingSl);

  let includedCount = 0;
  let excludedCount = 0;
  let mismatchCount = 0;
  let rootMismatchCount = 0;
  let reviewCount = 0;
  let infoCount = 0;

  const reconciled: ReconciledScannedRow[] = rows.map((row) => {
    if (!row.included) {
      excludedCount += 1;
      return {
        ...row,
        computedVlBalance: runningVl,
        computedSlBalance: runningSl,
        vlDiff: null,
        slDiff: null,
        hasVlMismatch: false,
        hasSlMismatch: false,
        isStepVlMismatch: false,
        isStepSlMismatch: false,
        rowStatus: 'excluded',
      };
    }

    includedCount += 1;
    const vlEarned = roundLeaveLocal(row.vlEarned);
    const vlDeduction = roundLeaveLocal(row.vlDeduction);
    const slEarned = roundLeaveLocal(row.slEarned);
    const slDeduction = roundLeaveLocal(row.slDeduction);

    let vlDiff: number | null = null;
    let slDiff: number | null = null;
    let hasVlMismatch = false;
    let hasSlMismatch = false;

    if (row.rowKind === 'brought_forward') {
      if (row.printedVlBalance !== null) runningVl = roundLeaveLocal(row.printedVlBalance);
      if (row.printedSlBalance !== null) runningSl = roundLeaveLocal(row.printedSlBalance);
      infoCount += 1;
    } else if (row.rowKind === 'subtotal' || row.rowKind === 'note') {
      infoCount += 1;
    } else {
      const expectedVl = roundLeaveLocal(runningVl + vlEarned - vlDeduction);
      const expectedSl = roundLeaveLocal(runningSl + slEarned - slDeduction);
      vlDiff =
        row.printedVlBalance !== null ? roundLeaveLocal(expectedVl - row.printedVlBalance) : null;
      slDiff =
        row.printedSlBalance !== null ? roundLeaveLocal(expectedSl - row.printedSlBalance) : null;
      hasVlMismatch = vlDiff !== null && Math.abs(vlDiff) > BALANCE_MATCH_TOLERANCE;
      hasSlMismatch = slDiff !== null && Math.abs(slDiff) > BALANCE_MATCH_TOLERANCE;
      if (hasVlMismatch || hasSlMismatch) {
        mismatchCount += 1;
        rootMismatchCount += 1;
      }
      runningVl =
        row.printedVlBalance !== null ? roundLeaveLocal(row.printedVlBalance) : expectedVl;
      runningSl =
        row.printedSlBalance !== null ? roundLeaveLocal(row.printedSlBalance) : expectedSl;
      if (row.isNonDeductible) infoCount += 1;
    }

    if (row.needsReview) reviewCount += 1;

    let rowStatus: ReconciledRowStatus = 'ok';
    if (row.needsReview) {
      rowStatus = 'review';
    } else if (row.rowKind !== 'entry' || row.isNonDeductible) {
      rowStatus = 'info';
    }

    return {
      ...row,
      vlEarned,
      vlDeduction,
      slEarned,
      slDeduction,
      computedVlBalance: runningVl,
      computedSlBalance: runningSl,
      vlDiff,
      slDiff,
      hasVlMismatch,
      hasSlMismatch,
      isStepVlMismatch: hasVlMismatch,
      isStepSlMismatch: hasSlMismatch,
      rowStatus,
    };
  });

  return {
    rows: reconciled,
    endingVl: runningVl,
    endingSl: runningSl,
    includedCount,
    excludedCount,
    mismatchCount,
    rootMismatchCount,
    reviewCount,
    infoCount,
    attentionCount: reviewCount,
  };
}

function tokenizeNameSegment(raw: string): string[] {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\./g, ' ')
    .replace(/[^a-z0-9\s'-]/g, ' ')
    .split(/\s+/)
    .map((t) => t.replace(/^['-]+|['-]+$/g, ''))
    .filter((t) => t.length > 0 && !SUFFIX_TOKENS.has(t));
}

function extractNameParts(fullName: string): {
  surname: string;
  given: string[];
  allTokens: string[];
} {
  const trimmed = fullName.trim();
  if (!trimmed) return { surname: '', given: [], allTokens: [] };

  if (trimmed.includes(',')) {
    const [rawSurname, ...rest] = trimmed.split(',');
    const surnameTokens = tokenizeNameSegment(rawSurname);
    const givenTokens = tokenizeNameSegment(rest.join(' ')).filter((t) => t.length > 1);
    return {
      surname: surnameTokens.join(' '),
      given: givenTokens,
      allTokens: [...surnameTokens, ...givenTokens],
    };
  }

  const tokens = tokenizeNameSegment(trimmed);
  if (tokens.length === 0) return { surname: '', given: [], allTokens: [] };
  if (tokens.length === 1) return { surname: tokens[0], given: [], allTokens: tokens };
  const surname = tokens[tokens.length - 1];
  const given = tokens.slice(0, -1).filter((t) => t.length > 1);
  return { surname, given, allTokens: [...tokens] };
}

function tokensOverlapCount(a: string[], b: string[]): number {
  const setB = new Set(b);
  let count = 0;
  for (const token of a) {
    if (setB.has(token)) count += 1;
  }
  return count;
}

/**
 * Finds the closest existing employee matching the scanned header name.
 * Note: Card number is only used as a tiebreaker because every employee's first NFA leave card is "1".
 */
export function findMatchingEmployeeForScan<T extends EmployeeMatchCandidate>(
  header: Pick<ScannedLeaveCardHeader, 'name' | 'cardNumber'>,
  employees: T[],
): { employee: T; confidence: 'exact' | 'possible' } | null {
  const scannedParts = extractNameParts(header.name);
  if (!scannedParts.surname && scannedParts.allTokens.length === 0) {
    return null;
  }

  const scannedCard = header.cardNumber.trim().toLowerCase();
  let best: { employee: T; score: number; confidence: 'exact' | 'possible' } | null = null;

  for (const emp of employees) {
    const empParts = extractNameParts(emp.name);
    if (!empParts.surname) continue;

    let score = 0;
    let confidence: 'exact' | 'possible' = 'possible';

    const sameSurname = scannedParts.surname !== '' && scannedParts.surname === empParts.surname;
    if (sameSurname) {
      score += 50;
      const givenOverlap = tokensOverlapCount(scannedParts.given, empParts.given);
      if (scannedParts.given.length > 0 && empParts.given.length > 0) {
        if (givenOverlap === scannedParts.given.length && givenOverlap === empParts.given.length) {
          score += 50;
          confidence = 'exact';
        } else if (givenOverlap > 0) {
          score += 30 + givenOverlap * 8;
          confidence = givenOverlap >= Math.min(scannedParts.given.length, empParts.given.length)
            ? 'exact'
            : 'possible';
        } else {
          // Same surname, completely different given names — avoid false match
          score = 0;
        }
      } else if (scannedParts.given.length === 0) {
        // Surname-only scan: possible match, needs confirmation
        score += 10;
        confidence = 'possible';
      }
    } else if (scannedParts.allTokens.length >= 2 && empParts.allTokens.length >= 2) {
      // Handle missing comma or swapped "FIRST SURNAME" vs "SURNAME, FIRST"
      const overlap = tokensOverlapCount(scannedParts.allTokens, empParts.allTokens);
      if (overlap >= 2 && overlap >= Math.min(scannedParts.allTokens.length, empParts.allTokens.length)) {
        score += 75;
        confidence = 'exact';
      } else if (overlap >= 2) {
        score += 55;
        confidence = 'possible';
      }
    }

    if (score > 0 && scannedCard && emp.cardNumber.trim().toLowerCase() === scannedCard) {
      score += 5;
    }

    if (score >= 55 && (!best || score > best.score)) {
      best = { employee: emp, score, confidence };
    }
  }

  return best ? { employee: best.employee, confidence: best.confidence } : null;
}

export function createScanBatchStamp(): string {
  const ts = Date.now().toString(36);
  const rand = Math.random().toString(36).slice(2, 6).padEnd(4, '0');
  return `${ts}${rand}`.replace(/[^a-zA-Z0-9_]/g, '');
}

export function formatScanBatchEntryId(batchStamp: string, index: number): string {
  const safeStamp = batchStamp.replace(/[^a-zA-Z0-9_]/g, '') || 'batch';
  const safeIndex = Math.max(0, Math.floor(index));
  return `${SCAN_BATCH_ID_PREFIX}${safeStamp}-${String(safeIndex).padStart(4, '0')}`.slice(0, 128);
}

export function parseScanBatchEntryId(id: string): { batchStamp: string; index: number } | null {
  const match = SCAN_BATCH_ID_REGEX.exec(id);
  if (!match) return null;
  const index = Number.parseInt(match[2], 10);
  if (!Number.isFinite(index) || index < 0) return null;
  return { batchStamp: match[1], index };
}

export function validateLeaveCardImport(params: {
  mode: FullCardImportMode;
  employeeName: string;
  targetEmployeeId: string;
  rows: ScannedLeaveCardRow[];
}): LeaveCardImportValidation {
  const errors: string[] = [];
  const invalidRowIds: string[] = [];
  const includedRows = params.rows.filter((row) => row.included);

  if (params.mode === 'create') {
    if (!params.employeeName.trim()) {
      errors.push('Employee name is required before creating a new leave card.');
    }
  } else if (!params.targetEmployeeId.trim()) {
    errors.push('Please select an existing employee card to update.');
  }

  if (includedRows.length === 0) {
    errors.push('Include at least one ledger row before saving.');
  }

  return {
    valid: errors.length === 0,
    errors,
    invalidRowIds,
    includedRows,
  };
}

export const LEAVE_CARD_SCAN_SYSTEM_INSTRUCTION =
  'You are a verbatim transcription assistant for handwritten and printed National Food Authority (NFA) Employee\'s Leave Cards (Philippines). COPY EVERYTHING written on the physical card in exact top-to-bottom order across all 12 table columns—including BAL. BROUGHT FORWARD rows, subtotals/totals, pencil notes, W/O Pay, REMARKS, and continuation lines with blank dates. Never drop rows, never rewrite or "correct" a clerk\'s written numbers, and never invent values for blank cells (return "" for every blank cell). Return JSON matching the requested schema only.';

export const LEAVE_CARD_SCAN_SCHEMA = {
  type: 'object',
  properties: {
    isContinuationPage: {
      type: 'boolean',
      description:
        'True if this is a back/continuation page starting directly at the ledger table with no employee Name/Position header block.',
    },
    header: {
      type: 'object',
      description:
        'Employee header block printed at the top of a front leave card page. Return empty strings / null for continuation pages.',
      properties: {
        name: {
          type: 'string',
          description:
            'Employee full name (prefer "SURNAME, Firstname M." matching the card, preserving Filipino diacritics like Ñ and suffixes).',
        },
        cardNumber: {
          type: 'string',
          description: 'Card number handwritten/printed near the top-right corner (e.g. "1", "2").',
        },
        position: {
          type: 'string',
          description: 'Position title (e.g. "GOA-I", "CLERK III", "AO II").',
        },
        employmentStatus: {
          type: 'string',
          description: 'Employment status (Permanent, Temporary, Casual, Job Order, or "").',
        },
        civilStatus: {
          type: 'string',
          description: 'Civil status (Single, Married, Widowed, Separated, or "").',
        },
        entranceToDuty: {
          type: 'string',
          description: 'Entrance to duty date as written (e.g. "6/16/14" or "July 20, 2015").',
        },
        directorateOffice: {
          type: 'string',
          description: 'Directorate / Office field as written (e.g. "DDN"), or "" if blank.',
        },
        section: {
          type: 'string',
          description: 'Branch section code if shown: AGS, BSM, FIN, FM, OBM, QA, or "".',
        },
      },
      required: [
        'name',
        'cardNumber',
        'position',
        'employmentStatus',
        'civilStatus',
        'entranceToDuty',
        'directorateOffice',
        'section',
      ],
    },
    carriedForwardVl: {
      type: ['number', 'null'],
      description:
        'Vacation Leave BALANCE from the "BAL. BROUGHT FORWARD" row at the top of the table. Treat "- 0 -", "-", or "0" as 0; return null if blank/absent.',
    },
    carriedForwardSl: {
      type: ['number', 'null'],
      description:
        'Sick Leave BALANCE from the "BAL. BROUGHT FORWARD" row at the top of the table. Treat "- 0 -", "-", or "0" as 0; return null if blank/absent.',
    },
    rows: {
      type: 'array',
      description:
        'EVERY filled row in exact top-to-bottom order across all 12 columns—including BAL. BROUGHT FORWARD rows, regular entries, subtotal/total lines, pencil/remark notes, and continuation lines with blank PERIOD. Only emit standalone year headings as year_marker when the other 11 columns are blank.',
      items: {
        type: 'object',
        properties: {
          rowType: {
            type: 'string',
            enum: ['entry', 'brought_forward', 'subtotal', 'note', 'year_marker'],
            description:
              '"brought_forward" for BAL. BROUGHT FORWARD, "subtotal" for column totals/subtotals, "note" for standalone remark/note lines, "year_marker" for a lone year heading with no other columns filled, otherwise "entry".',
          },
          year: {
            type: 'string',
            description:
              '4-digit active year (e.g. "2014", "2016") carried down from the latest year heading or prior page context, or "" if unknown.',
          },
          period: {
            type: 'string',
            description:
              'PERIOD column text verbatim (e.g. "06/30", "11/26-27", "12/9,10,11", "01/1-31", "1/19,25"), or "" if blank.',
          },
          particulars: {
            type: 'string',
            description:
              'PARTICULARS column text verbatim, including D-H-M duration and tardiness count (e.g. "LC/Tardi 1x", "LC/Tardi 0-0-362 4x", "FLVL 1-0-0", "SPCL 1-0-0", "Leave Monetization", "BAL. BROUGHT FORWARD:"), or "" if blank.',
          },
          vlEarned: {
            type: 'string',
            description: 'VACATION LEAVE -> EARNED text verbatim (e.g. "1.25"), or "" if blank.',
          },
          vlDeduction: {
            type: 'string',
            description:
              'VACATION LEAVE -> Absence Undertime W/Pay text verbatim (e.g. "0.01", ".01", "0.75", "2", "10", "(1)"), or "" if blank.',
          },
          vlBalanceText: {
            type: 'string',
            description:
              'VACATION LEAVE -> BALANCE text verbatim (e.g. "18.79", "5", "- 0 -", "-2.5"). Return "" whenever blank—never write "0" for a blank cell.',
          },
          vlWopay: {
            type: 'string',
            description: 'VACATION LEAVE -> Absence Undertime W/O Pay text verbatim, or "" if blank.',
          },
          vlRemarks: {
            type: 'string',
            description: 'VACATION LEAVE -> REMARKS text verbatim (including pencil notes), or "" if blank.',
          },
          slEarned: {
            type: 'string',
            description: 'SICK LEAVE -> EARNED text verbatim (e.g. "1.25"), or "" if blank.',
          },
          slDeduction: {
            type: 'string',
            description:
              'SICK LEAVE -> Absence Undertime W/Pay text verbatim (e.g. "1", "0.5", "(1)"), or "" if blank.',
          },
          slBalanceText: {
            type: 'string',
            description:
              'SICK LEAVE -> BALANCE text verbatim (e.g. "30", "17.50", "- 0 -"). Return "" whenever blank—never write "0" for a blank cell.',
          },
          slWopay: {
            type: 'string',
            description: 'SICK LEAVE -> Absence Undertime W/O Pay text verbatim, or "" if blank.',
          },
          slRemarks: {
            type: 'string',
            description: 'SICK LEAVE -> REMARKS text verbatim (including pencil notes), or "" if blank.',
          },
          isNonDeductible: {
            type: 'boolean',
            description:
              'True ONLY for Special Privilege Leave (SPCL / SPL) or other non-deductible statutory leaves (Solo Parent, Maternity, Paternity, Wellness, Calamity). False for FLVL, FL/VL, VL, SL, Leave Monetization, and LC/Tardi.',
          },
          needsReview: {
            type: 'boolean',
            description:
              'True ONLY if handwriting on this row is smudged, crossed out, or genuinely illegible—NOT because a date is blank or math disagrees.',
          },
          note: {
            type: 'string',
            description: 'Short optional note when handwriting is unclear (e.g. "smudged digit"), or "".',
          },
        },
        required: [
          'rowType',
          'year',
          'period',
          'particulars',
          'vlEarned',
          'vlDeduction',
          'vlBalanceText',
          'vlWopay',
          'vlRemarks',
          'slEarned',
          'slDeduction',
          'slBalanceText',
          'slWopay',
          'slRemarks',
          'isNonDeductible',
          'needsReview',
          'note',
        ],
      },
    },
  },
  required: ['isContinuationPage', 'header', 'carriedForwardVl', 'carriedForwardSl', 'rows'],
};

export function buildLeaveCardScanPrompt(context: LeaveCardScanPromptContext): string {
  const contextLines: string[] = [`This is page ${context.pageNumber} of an NFA Employee's Leave Card.`];
  if (context.previousYear) {
    contextLines.push(
      `The previous page ended in year ${context.previousYear}. Use ${context.previousYear} for rows at the top of this page until you see a new year heading (like 2017 or 2018) in the PERIOD column.`,
    );
  }
  if (context.previousVlBalance !== null && context.previousVlBalance !== undefined) {
    contextLines.push(
      `Reference only: the previous page ended near Vacation Leave balance ${formatDiffNumber(context.previousVlBalance)}. Always read carriedForwardVl strictly from the BAL. BROUGHT FORWARD cell written on THIS photo — never overwrite what is written on the paper.`,
    );
  }
  if (context.previousSlBalance !== null && context.previousSlBalance !== undefined) {
    contextLines.push(
      `Reference only: the previous page ended near Sick Leave balance ${formatDiffNumber(context.previousSlBalance)}. Always read carriedForwardSl strictly from the BAL. BROUGHT FORWARD cell written on THIS photo — never overwrite what is written on the paper.`,
    );
  }

  return [
    ...contextLines,
    '',
    'COPY EVERYTHING on this physical NFA Leave Card verbatim from top to bottom:',
    '1. FRONT vs CONTINUATION PAGE: Front pages have "NATIONAL FOOD AUTHORITY EMPLOYEE\'S LEAVE CARD" plus Name, Position, Employment Status, Civil Status, Entrance to Duty, Directorate/Office, and top-right Card No. Continuation pages start at the table header (set isContinuationPage = true and leave header strings "").',
    '2. INCLUDE BAL. BROUGHT FORWARD: Emit the "BAL. BROUGHT FORWARD" row inside rows[] with rowType = "brought_forward", copying its exact printed/handwritten VL and SL balance text into vlBalanceText and slBalanceText (e.g. "- 0 -", "18.79", "30"), plus any text in W/O Pay or REMARKS. Also set carriedForwardVl and carriedForwardSl numerically (treat "- 0 -" as 0; null if blank).',
    '3. INCLUDE EVERY FILLED LINE (SUBTOTALS, NOTES, BLANK DATES): Include regular entries (rowType = "entry"), column totals/subtotals including faint pencil subtotals (rowType = "subtotal"), standalone remarks/notes (rowType = "note"), and continuation lines whose PERIOD column is blank (period = ""). Only treat a line as a year heading (rowType = "year_marker") when it contains just a 4-digit year (e.g. 2015) and the other 11 columns are blank.',
    '4. ALL 12 COLUMNS VERBATIM: Copy PERIOD, PARTICULARS, VL (EARNED, W/Pay, BALANCE, W/O Pay, REMARKS), and SL (EARNED, W/Pay, BALANCE, W/O Pay, REMARKS). Return "" (empty string) for every blank cell—NEVER write "0" for a blank cell and never invent "01/01" for a blank PERIOD.',
    '5. PARTICULARS: Copy the full text written in the PARTICULARS column including D-H-M durations (e.g. "0-0-362", "1-0-0") and tardiness counts ("1x", "4x", "15x"). Do NOT copy the VL W/Pay deduction number into particulars (write "Leave Monetization", not "Leave Monetization 10"; "SPCL 1-0-0", not "SPCL 1-0-0 (1)").',
    '6. VERBATIM NUMBERS & SPCL: Copy exact digits and parentheses as written (e.g. "(1)", "18.79", "30", "17.50", "- 0 -", ".01" or "0.01", "0.417"). For SPCL / SPL rows with "(1)" in VL W/Pay, keep vlDeduction = "(1)" verbatim and set isNonDeductible = true. Do NOT recalculate or rewrite a written BALANCE even if the clerk\'s arithmetic on paper does not match.',
    '7. BLANK BALANCE CELLS: Mid-month leave rows (FLVL, VL, SL, SPCL, Leave Monetization) usually leave BALANCE blank. Return "" for vlBalanceText / slBalanceText whenever blank—never substitute "0".',
    '8. STRICT HORIZONTAL ROW ALIGNMENT: Align VL and SL strictly across the exact same ruled line. Mid-month leave rows are usually blank in SL unless a value was written on that exact line. Never pull a later month-end SL 1.25 up into a blank row above it.',
    '9. PRESERVE EXACT ORDER & COMPLETENESS: Keep rows in exact top-to-bottom order (including multiple rows with the same date) all the way down to the very last written line on the page (often 25–40 rows).',
    '10. NEEDS REVIEW: Set needsReview = true ONLY when handwriting is genuinely smudged, crossed out, or illegible—not for blank dates, subtotals, or arithmetic differences.',
  ].join('\n');
}
