import type {
  EmployeeSectionCode,
  LeaveRowKind,
  NameHistoryEntry,
  PositionHistoryEntry,
} from '../types/leave';
import {
  areNamesEquivalent,
  mergeNameHistory,
} from './nameHistory.ts';
import {
  mergePositionHistory,
  pickFullerMatchingName,
} from './positionHistory.ts';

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
  nameHistory: NameHistoryEntry[];
  positionHistory: PositionHistoryEntry[];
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
  nameHistory?: NameHistoryEntry[];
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
  /\b(?:SPCL|SPL|SPECIAL\s+PRIVILEGE|WL|WELLNESS(?:\s+LEAVE)?|CTO|COMPENSATORY\s+TIME[\s-]?OFF|SOLO\s+PARENT|PARENTAL\s+LEAVE|PATERNITY|MATERNITY|CALAMITY\s+LEAVE|EMERGENCY\s+LEAVE|VAWC|GYNA?ECOLOGICAL|STUDY\s+LEAVE|REHAB(?:ILITATION)?\s+LEAVE|ADOPTION\s+LEAVE|ANTI[\s-]?VAWC|MAGNA\s+CARTA)\b/i;

export type ScannedLeaveCardQualityIssueCode =
  | 'multi_value_cell'
  | 'merged_period'
  | 'merged_particulars'
  | 'orphan_sl_row'
  | 'orphan_vl_row'
  | 'earned_on_midmonth_leave'
  | 'lc_missing_credits'
  | 'lc_missing_sl'
  | 'tardiness_in_remarks';

export interface ScannedLeaveCardQualityIssue {
  rowIndex: number;
  code: ScannedLeaveCardQualityIssueCode;
  weight: number;
  message: string;
}

export interface ScannedLeaveCardQualityReport {
  score: number;
  issues: ScannedLeaveCardQualityIssue[];
  flaggedRowIndices: number[];
}

const STANDALONE_MIDMONTH_LEAVE_PATTERN =
  /\b(?:FLVL|FL\/VL|SPCL|SPL|WL|CTO|LEAVE\s+MONETIZATION|SPECIAL\s+PRIVILEGE|WELLNESS)\b/i;
const ACCRUAL_ROW_PATTERN = /(?:^|[\s/,])(?:LC|TARDI|CREDIT)(?:$|[\s/,])/i;
const LC_LABEL_PATTERN = /(?:^|[\s/,])LC(?:$|[\s/,])/i;
const MERGED_PERIOD_KEYWORD_PATTERN =
  /\b(?:LC|TARDI|CTO|FLVL|SPCL|SPL|WL|MONETIZATION)\b/i;
const MERGED_PERIOD_MONTH_SLASH_PATTERN =
  /\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)\.?\s+\d{1,2}\/\d{1,2}\b/i;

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

export function formatNonDeductibleBadgeLabel(particulars: string): string {
  const upper = particulars.toUpperCase();
  if (/\b(?:WL|WELLNESS)\b/.test(upper)) return 'WL';
  if (/\bCTO\b|COMPENSATORY/.test(upper)) return 'CTO';
  if (/\b(?:SPCL|SPL)\b|SPECIAL\s+PRIVILEGE/.test(upper)) return 'SPCL';
  return 'N/D';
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
  const isContinuationPage = hasHeaderFields ? false : explicitContinuation || pageNumber > 1;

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

    const hasAnyNumericOrRemark =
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

    const hasOtherColumnContent = rawParticulars !== '' || hasAnyNumericOrRemark;
    const particularsAsYear =
      rawPeriod === '' && !hasAnyNumericOrRemark && PURE_YEAR_PATTERN.test(rawParticulars)
        ? rawParticulars
        : '';

    const isExplicitYearMarker =
      record.isYearMarker === true || rowType === 'year_marker' || rowType === 'year';

    if (
      particularsAsYear !== '' ||
      ((isExplicitYearMarker || periodAsYear !== '') && !hasOtherColumnContent)
    ) {
      const markerYear = explicitYear || periodAsYear || particularsAsYear;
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

export function deriveScannedPagePositionEntry(
  page: ScannedLeaveCardPageResult,
  isFirstFrontWithPosition: boolean,
): PositionHistoryEntry | null {
  const position = page.header.position.trim();
  if (!position) return null;

  const firstNonBfYear =
    page.rows
      .map((row) => (row.rowKind !== 'brought_forward' ? extractValidYear(row.year) : ''))
      .find(Boolean) ?? '';
  const bfRow = page.rows.find((row) => row.rowKind === 'brought_forward');
  const bfPeriodYear = bfRow
    ? extractValidYear(bfRow.period) || extractValidYear(bfRow.year)
    : '';
  const bfPeriodFallback = bfRow?.period.trim() ?? '';
  const lastDetected = extractValidYear(page.lastDetectedYear);

  const effectiveDate = isFirstFrontWithPosition
    ? page.header.entranceToDuty.trim() || firstNonBfYear || bfPeriodYear || lastDetected || ''
    : firstNonBfYear || bfPeriodFallback || bfPeriodYear || lastDetected || '';

  const cardNumber = page.header.cardNumber.trim();
  return {
    position,
    effectiveDate: effectiveDate.slice(0, 40),
    ...(cardNumber ? { cardNumber: cardNumber.slice(0, 40) } : {}),
  };
}

export function deriveScannedPageNameEntry(
  page: ScannedLeaveCardPageResult,
  isFirstFrontWithName: boolean,
): NameHistoryEntry | null {
  const name = page.header.name.trim().toUpperCase();
  if (!name) return null;

  const firstNonBfYear =
    page.rows
      .map((row) => (row.rowKind !== 'brought_forward' ? extractValidYear(row.year) : ''))
      .find(Boolean) ?? '';
  const bfRow = page.rows.find((row) => row.rowKind === 'brought_forward');
  const bfPeriodYear = bfRow
    ? extractValidYear(bfRow.period) || extractValidYear(bfRow.year)
    : '';
  const bfPeriodFallback = bfRow?.period.trim() ?? '';
  const lastDetected = extractValidYear(page.lastDetectedYear);

  const effectiveDate = isFirstFrontWithName
    ? page.header.entranceToDuty.trim() || firstNonBfYear || bfPeriodYear || lastDetected || ''
    : firstNonBfYear || bfPeriodFallback || bfPeriodYear || lastDetected || '';

  const cardNumber = page.header.cardNumber.trim();
  return {
    name: name.slice(0, 160),
    effectiveDate: effectiveDate.slice(0, 40),
    ...(cardNumber ? { cardNumber: cardNumber.slice(0, 40) } : {}),
  };
}

export function mergeScannedLeaveCardPages(
  pages: ScannedLeaveCardPageResult[],
  fallbackYear: string,
  openingOverride?: { vl?: number | null; sl?: number | null },
): MergedLeaveCardScan {
  const sorted = [...pages].sort((a, b) => a.pageNumber - b.pageNumber);
  const mergedHeader = createEmptyScannedHeader();
  const warnings: string[] = [];
  let nameHistory: NameHistoryEntry[] = [];
  let positionHistory: PositionHistoryEntry[] = [];
  let seenNameFront = false;
  let seenPositionFront = false;

  for (const page of sorted) {
    warnings.push(...page.warnings);
    const h = page.header;
    if (h.name) {
      const nameEntry = deriveScannedPageNameEntry(page, !seenNameFront);
      if (nameEntry) {
        nameHistory = mergeNameHistory(nameHistory, [nameEntry], { uppercaseNames: true });
      }
      if (!mergedHeader.name) {
        mergedHeader.name = h.name;
      } else if (!areNamesEquivalent(mergedHeader.name, h.name)) {
        const prevParts = extractNameParts(mergedHeader.name);
        const nextParts = extractNameParts(h.name);
        // If surname changed on a newer physical card (e.g. maiden -> married name),
        // promote the latest card name while keeping the former name in nameHistory.
        if (prevParts.surname && nextParts.surname && prevParts.surname !== nextParts.surname) {
          mergedHeader.name = h.name;
        } else {
          mergedHeader.name = pickFullerMatchingName(mergedHeader.name, h.name);
        }
      }
      seenNameFront = true;
    }
    if (h.cardNumber) mergedHeader.cardNumber = h.cardNumber;
    if (h.position) {
      mergedHeader.position = h.position;
      const entry = deriveScannedPagePositionEntry(page, !seenPositionFront);
      if (entry) {
        positionHistory = mergePositionHistory(positionHistory, [entry]);
      }
      seenPositionFront = true;
    }
    if (h.employmentStatus) mergedHeader.employmentStatus = h.employmentStatus;
    if (h.civilStatus) mergedHeader.civilStatus = h.civilStatus;
    if (!mergedHeader.entranceToDuty && h.entranceToDuty) {
      mergedHeader.entranceToDuty = h.entranceToDuty;
    }
    if (h.directorateOffice) mergedHeader.directorateOffice = h.directorateOffice;
    if (h.section) mergedHeader.section = h.section;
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
    nameHistory,
    positionHistory,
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
    const candidateNames = [
      emp.name,
      ...(emp.nameHistory?.map((entry) => entry.name) ?? []),
    ].filter((n) => n.trim().length > 0);

    for (const candidateName of candidateNames) {
      const empParts = extractNameParts(candidateName);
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
  }

  return best ? { employee: best.employee, confidence: best.confidence } : null;
}

export type ScannedEmployeeTargetCheck =
  | { status: 'match'; confidence: 'exact' | 'possible'; matchedName: string }
  | { status: 'unknown' }
  | { status: 'mismatch'; scannedName: string; otherMatchName?: string };

/**
 * Verifies whether a scanned leave card header belongs to the specific employee
 * whose card/ledger scanner is currently open.
 * - Blank header names (continuation/back pages) return 'unknown' so they remain reviewable.
 * - Shared surnames with different given names (e.g. AMOYAN, MARK RAY E. vs AMOYAN, GLADYS O.) return 'mismatch'.
 */
export function checkScannedEmployeeMatchTarget(
  header: Pick<ScannedLeaveCardHeader, 'name' | 'cardNumber'>,
  targetEmployee: EmployeeMatchCandidate,
  allEmployees: EmployeeMatchCandidate[] = [],
): ScannedEmployeeTargetCheck {
  const scannedName = header.name.trim();
  if (!scannedName) {
    return { status: 'unknown' };
  }

  const targetMatch = findMatchingEmployeeForScan(header, [targetEmployee]);
  const otherEmployees = allEmployees.filter((emp) => emp.id !== targetEmployee.id);
  const otherMatch =
    otherEmployees.length > 0 ? findMatchingEmployeeForScan(header, otherEmployees) : null;

  if (!targetMatch) {
    return {
      status: 'mismatch',
      scannedName,
      ...(otherMatch ? { otherMatchName: otherMatch.employee.name } : {}),
    };
  }

  // If the scanned name is an exact match for a DIFFERENT employee while only a weak match for target, block it.
  if (otherMatch && otherMatch.confidence === 'exact' && targetMatch.confidence !== 'exact') {
    return {
      status: 'mismatch',
      scannedName,
      otherMatchName: otherMatch.employee.name,
    };
  }

  // Even if both look exact (rare duplicate/similar names), check surname+given match against target.
  if (otherMatch && otherMatch.confidence === 'exact' && targetMatch.confidence === 'exact') {
    const scannedParts = extractNameParts(scannedName);
    const targetParts = extractNameParts(targetEmployee.name);
    const otherParts = extractNameParts(otherMatch.employee.name);
    const targetOverlap = tokensOverlapCount(scannedParts.given, targetParts.given);
    const otherOverlap = tokensOverlapCount(scannedParts.given, otherParts.given);
    if (otherOverlap > targetOverlap) {
      return {
        status: 'mismatch',
        scannedName,
        otherMatchName: otherMatch.employee.name,
      };
    }
  }

  return {
    status: 'match',
    confidence: otherMatch ? 'possible' : targetMatch.confidence,
    matchedName: targetEmployee.name,
  };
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
  lockedTargetEmployee?: EmployeeMatchCandidate | null;
  scannedHeaderName?: string;
  scannedCardNumber?: string;
  allEmployees?: EmployeeMatchCandidate[];
}): LeaveCardImportValidation {
  const errors: string[] = [];
  const invalidRowIds: string[] = [];
  const includedRows = params.rows.filter((row) => row.included);

  if (params.lockedTargetEmployee) {
    if (params.mode === 'create') {
      errors.push(
        `Scanning from ${params.lockedTargetEmployee.name}'s card cannot create a new employee card. Use the Dashboard scanner instead.`,
      );
    } else if (params.targetEmployeeId.trim() !== params.lockedTargetEmployee.id) {
      errors.push(
        `This scan is locked to ${params.lockedTargetEmployee.name}. Use the Dashboard scanner to update other employees.`,
      );
    }

    const headerCheck = checkScannedEmployeeMatchTarget(
      {
        name: params.scannedHeaderName ?? '',
        cardNumber: params.scannedCardNumber ?? '',
      },
      params.lockedTargetEmployee,
      params.allEmployees ?? [],
    );
    if (headerCheck.status === 'mismatch') {
      const otherNote = headerCheck.otherMatchName
        ? ` (matches ${headerCheck.otherMatchName})`
        : '';
      errors.push(
        `Wrong employee card: scanned "${headerCheck.scannedName}"${otherNote}, not ${params.lockedTargetEmployee.name}. Only ${params.lockedTargetEmployee.name}'s card can be scanned here.`,
      );
    }
  } else if (params.mode === 'create') {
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

function hasMultipleNumericValues(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (/^[-–—\s]*0+(?:\.0+)?[-–—\s]*$/.test(trimmed)) return false;
  return /\d(?:\.\d+)?\)?\s+\(?\d/.test(trimmed);
}

function hasMultipleSlashDates(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  const matches = trimmed.match(/\b\d{1,2}\/\d{1,2}(?:[-–]\d{1,2})?\b/g);
  return (matches?.length ?? 0) >= 2;
}

/**
 * Inspects a single normalized scanned page for structural OCR alignment defects
 * (merged ruled lines, two numbers smashed into one cell, orphan SL/VL rows, or
 * tilted-row vertical shifts). Does NOT flag legitimate clerk arithmetic errors
 * or blank PERIOD continuation lines.
 */
export function assessScannedLeaveCardQuality(
  page: Pick<ScannedLeaveCardPageResult, 'rows'>,
): ScannedLeaveCardQualityReport {
  const issues: ScannedLeaveCardQualityIssue[] = [];
  const flaggedSet = new Set<number>();

  const pageHasSlCredits = page.rows.some(
    (r) =>
      (r.rowKind === 'entry' || r.rowKind === 'brought_forward') &&
      ((parseHandwrittenLeaveNumber(r.slEarnedText) ?? 0) >= 1 || r.slBalanceText.trim() !== ''),
  );

  const pushIssue = (
    rowIndex: number,
    code: ScannedLeaveCardQualityIssueCode,
    weight: number,
    message: string,
  ) => {
    issues.push({ rowIndex, code, weight, message });
    flaggedSet.add(rowIndex);
  };

  for (let i = 0; i < page.rows.length; i += 1) {
    const row = page.rows[i];
    if (row.rowKind !== 'entry') continue;

    const line = i + 1;
    const period = row.period.trim();
    const particulars = row.particulars.trim();
    const vlE = row.vlEarnedText.trim();
    const vlD = row.vlDeductionText.trim();
    const vlB = row.vlBalanceText.trim();
    const vlWO = row.vlWopay.trim();
    const vlR = row.vlRemarks.trim();
    const slE = row.slEarnedText.trim();
    const slD = row.slDeductionText.trim();
    const slB = row.slBalanceText.trim();
    const slWO = row.slWopay.trim();
    const slR = row.slRemarks.trim();

    const numericCells: Array<[string, string]> = [
      ['vlEarned', vlE],
      ['vlDeduction', vlD],
      ['vlBalanceText', vlB],
      ['slEarned', slE],
      ['slDeduction', slD],
      ['slBalanceText', slB],
    ];
    for (const [label, value] of numericCells) {
      if (hasMultipleNumericValues(value)) {
        pushIssue(
          i,
          'multi_value_cell',
          5,
          `Row ${line} has two values in ${label} ("${value}") — split merged physical lines into separate rows.`,
        );
      }
    }

    if (
      hasMultipleSlashDates(period) ||
      MERGED_PERIOD_KEYWORD_PATTERN.test(period) ||
      MERGED_PERIOD_MONTH_SLASH_PATTERN.test(period)
    ) {
      pushIssue(
        i,
        'merged_period',
        4,
        `Row ${line} has merged dates or particulars text in period ("${period}") — keep each ruled line separate and keep text right of the PERIOD line in particulars.`,
      );
    }

    const dhmMatches = particulars.match(/\b\d+-\d+-\d+\b/g);
    if ((dhmMatches?.length ?? 0) >= 2) {
      pushIssue(
        i,
        'merged_particulars',
        4,
        `Row ${line} combines multiple durations in particulars ("${particulars}") — split into separate ruled rows.`,
      );
    }

    const noLeftText = !period && !particulars;
    const noVl = !vlE && !vlD && !vlB && !vlWO && !vlR;
    const noRemarks = !vlWO && !vlR && !slWO && !slR;

    if (noLeftText && noVl && (slE || slB)) {
      pushIssue(
        i,
        'orphan_sl_row',
        4,
        `Row ${line} has blank PERIOD/PARTICULARS/VL with only SL (${slE || '—'} / ${slB || '—'}) — place SL on the same ruled row as its matching VL entry.`,
      );
    } else if (noLeftText && noRemarks && (vlE || vlD || vlB)) {
      pushIssue(
        i,
        'orphan_vl_row',
        4,
        `Row ${line} has blank PERIOD/PARTICULARS with VL values (${vlE || '—'} / ${vlD || '—'} / ${vlB || '—'}) — check if the right half shifted up or down by one ruled line.`,
      );
    }

    const vlEarnedNum = parseHandwrittenLeaveNumber(vlE) ?? 0;
    const slEarnedNum = parseHandwrittenLeaveNumber(slE) ?? 0;
    const isMidMonthLeave =
      particulars !== '' &&
      STANDALONE_MIDMONTH_LEAVE_PATTERN.test(particulars) &&
      !ACCRUAL_ROW_PATTERN.test(particulars);

    if (isMidMonthLeave && (vlEarnedNum >= 1 || slEarnedNum >= 1)) {
      pushIssue(
        i,
        'earned_on_midmonth_leave',
        3,
        `Row ${line} ("${particulars}") has earned credit (${vlE || '—'} VL / ${slE || '—'} SL) — verify whether an adjacent LC row's 1.25 shifted onto this line.`,
      );
    }

    const isLcRow = particulars !== '' && LC_LABEL_PATTERN.test(particulars);
    if (isLcRow && !vlE && !vlB && !slE && !slB) {
      pushIssue(
        i,
        'lc_missing_credits',
        3,
        `Row ${line} ("${particulars}") is missing VL/SL credits and balances — check if its numbers shifted onto an adjacent row.`,
      );
    } else if (isLcRow && pageHasSlCredits && vlEarnedNum >= 1 && !slE && !slB) {
      pushIssue(
        i,
        'lc_missing_sl',
        2,
        `Row ${line} ("${particulars}") has VL ${vlE} but blank SL — check whether SL 1.25 and balance belong on this exact ruled line.`,
      );
    }

    if (/^\d{1,2}x$/i.test(vlR)) {
      pushIssue(
        i,
        'tardiness_in_remarks',
        2,
        `Row ${line} placed tardiness count "${vlR}" in vlRemarks — keep tardiness counts written at the right edge of PARTICULARS inside particulars.`,
      );
    }
  }

  const score = issues.reduce((sum, item) => sum + item.weight, 0);
  return {
    score,
    issues,
    flaggedRowIndices: Array.from(flaggedSet).sort((a, b) => a - b),
  };
}

export function applyQualityFlagsToScannedPage(
  page: ScannedLeaveCardPageResult,
  report: ScannedLeaveCardQualityReport,
): ScannedLeaveCardPageResult {
  if (report.flaggedRowIndices.length === 0) return page;
  const issueByRow = new Map<number, ScannedLeaveCardQualityIssue>();
  for (const issue of report.issues) {
    const existing = issueByRow.get(issue.rowIndex);
    if (!existing || issue.weight > existing.weight) {
      issueByRow.set(issue.rowIndex, issue);
    }
  }

  const shortNoteFor = (code: ScannedLeaveCardQualityIssueCode): string => {
    switch (code) {
      case 'multi_value_cell':
      case 'merged_period':
      case 'merged_particulars':
        return 'Possible merged row — check photo';
      case 'orphan_sl_row':
      case 'orphan_vl_row':
      case 'earned_on_midmonth_leave':
      case 'lc_missing_credits':
      case 'lc_missing_sl':
        return 'Check row alignment with photo';
      case 'tardiness_in_remarks':
        return 'Check if tardiness count belongs in Particulars';
    }
  };

  return {
    ...page,
    rows: page.rows.map((row, idx) => {
      const top = issueByRow.get(idx);
      if (!top) return row;
      return {
        ...row,
        needsReview: true,
        note: row.note || shortNoteFor(top.code),
      };
    }),
  };
}

const CTO_ROW_PATTERN = /\bCTO\b|COMPENSATORY\s+TIME/i;

function rowHasLeftText(row: ScannedLeaveCardRow): boolean {
  return Boolean(row.period.trim() || row.particulars.trim());
}

function rowHasVlValues(row: ScannedLeaveCardRow): boolean {
  return Boolean(
    row.vlEarnedText.trim() ||
      row.vlDeductionText.trim() ||
      row.vlBalanceText.trim() ||
      row.vlWopay.trim() ||
      row.vlRemarks.trim(),
  );
}

function rowHasSlValues(row: ScannedLeaveCardRow): boolean {
  return Boolean(
    row.slEarnedText.trim() ||
      row.slDeductionText.trim() ||
      row.slBalanceText.trim() ||
      row.slWopay.trim() ||
      row.slRemarks.trim(),
  );
}

function rowHasRemarksOrWopay(row: ScannedLeaveCardRow): boolean {
  return Boolean(
    row.vlWopay.trim() || row.vlRemarks.trim() || row.slWopay.trim() || row.slRemarks.trim(),
  );
}

function transferSlCells(
  target: ScannedLeaveCardRow,
  source: ScannedLeaveCardRow,
): ScannedLeaveCardRow {
  const nonDed = target.isNonDeductible || isNonDeductibleLeaveParticulars(target.particulars);
  return {
    ...target,
    slEarnedText: source.slEarnedText,
    slEarned: parseHandwrittenLeaveNumber(source.slEarnedText) ?? 0,
    slDeductionText: source.slDeductionText,
    slDeduction: nonDed ? 0 : (parseHandwrittenLeaveNumber(source.slDeductionText) ?? 0),
    slBalanceText: source.slBalanceText,
    printedSlBalance: parseSignedHandwrittenBalance(source.slBalanceText),
    slWopay: source.slWopay,
    slRemarks: source.slRemarks,
  };
}

function transferRightCells(
  target: ScannedLeaveCardRow,
  source: ScannedLeaveCardRow,
): ScannedLeaveCardRow {
  const nonDed = target.isNonDeductible || isNonDeductibleLeaveParticulars(target.particulars);
  return {
    ...transferSlCells(target, source),
    isNonDeductible: nonDed,
    vlEarnedText: source.vlEarnedText,
    vlEarned: parseHandwrittenLeaveNumber(source.vlEarnedText) ?? 0,
    vlDeductionText: source.vlDeductionText,
    vlDeduction: nonDed ? 0 : (parseHandwrittenLeaveNumber(source.vlDeductionText) ?? 0),
    vlBalanceText: source.vlBalanceText,
    printedVlBalance: parseSignedHandwrittenBalance(source.vlBalanceText),
    vlWopay: source.vlWopay,
    vlRemarks: source.vlRemarks,
  };
}

/**
 * Performs strictly lossless 1-row realignment when a tilted phone photo or split
 * scan places SL values on an orphan blank row or shifts a contiguous VL+SL run
 * by exactly 1 line between an orphan blank-left row and a blank-right row.
 * Never alters transcribed digits and only accepts moves that drop quality score
 * by at least 6 points (resolving multiple independent alignment contradictions).
 */
export function realignShiftedLeaveCardPage(
  page: ScannedLeaveCardPageResult,
): ScannedLeaveCardPageResult {
  const MIN_SCORE_DROP = 6;
  let currentRows = page.rows;
  let currentScore = assessScannedLeaveCardQuality({ rows: currentRows }).score;
  if (currentScore < MIN_SCORE_DROP || currentRows.length < 2) {
    return page;
  }

  for (let pass = 0; pass < 6; pass += 1) {
    let bestRows: ScannedLeaveCardRow[] | null = null;
    let bestScore = currentScore;

    const consider = (candidate: ScannedLeaveCardRow[]) => {
      const score = assessScannedLeaveCardQuality({ rows: candidate }).score;
      if (score <= currentScore - MIN_SCORE_DROP && score < bestScore) {
        bestScore = score;
        bestRows = candidate;
      }
    };

    for (let i = 0; i < currentRows.length; i += 1) {
      const row = currentRows[i];
      if (row.rowKind !== 'entry' || rowHasLeftText(row)) continue;

      // Case 1: Orphan SL-only row directly below or above an entry row with blank SL.
      if (!rowHasVlValues(row) && rowHasSlValues(row)) {
        for (const targetIdx of [i - 1, i + 1]) {
          if (targetIdx < 0 || targetIdx >= currentRows.length) continue;
          const target = currentRows[targetIdx];
          if (target.rowKind !== 'entry' || rowHasSlValues(target) || !rowHasLeftText(target)) {
            continue;
          }
          const next = currentRows
            .map((r, idx) => (idx === targetIdx ? transferSlCells(r, row) : r))
            .filter((_, idx) => idx !== i);
          consider(next);
        }
        continue;
      }

      // Case 2: Orphan VL/SL row caused by 1-row tilt shift (down-by-1 or up-by-1).
      if (rowHasRemarksOrWopay(row) || !(rowHasVlValues(row) || rowHasSlValues(row))) continue;

      // Down-by-1 (CCW tilt): orphan at `i`, first blank-right row at `end > i`.
      for (let end = i + 1; end < currentRows.length; end += 1) {
        const endRow = currentRows[end];
        if (endRow.rowKind !== 'entry' || !rowHasLeftText(endRow)) break;
        if (!(rowHasVlValues(endRow) || rowHasSlValues(endRow))) {
          if (!CTO_ROW_PATTERN.test(endRow.particulars)) {
            const next = currentRows.slice();
            for (let k = i + 1; k <= end; k += 1) {
              next[k] = transferRightCells(currentRows[k], currentRows[k - 1]);
            }
            next.splice(i, 1);
            consider(next);
          }
          break;
        }
      }

      // Up-by-1 (CW tilt): orphan at `i`, first blank-right row at `start < i`.
      for (let start = i - 1; start >= 0; start -= 1) {
        const startRow = currentRows[start];
        if (startRow.rowKind !== 'entry' || !rowHasLeftText(startRow)) break;
        if (!(rowHasVlValues(startRow) || rowHasSlValues(startRow))) {
          if (!CTO_ROW_PATTERN.test(startRow.particulars)) {
            const next = currentRows.slice();
            for (let k = start; k <= i - 1; k += 1) {
              next[k] = transferRightCells(currentRows[k], currentRows[k + 1]);
            }
            next.splice(i, 1);
            consider(next);
          }
          break;
        }
      }
    }

    if (!bestRows) break;
    currentRows = bestRows;
    currentScore = bestScore;
    if (currentScore < MIN_SCORE_DROP) break;
  }

  return currentRows === page.rows ? page : { ...page, rows: currentRows };
}

/**
 * Replaces only the rows belonging to `pageNumber` in-place while preserving edits
 * on all other pages and carrying the prior valid year if needed.
 */
export function replaceScannedPageRows(
  existingRows: ScannedLeaveCardRow[],
  pageNumber: number,
  replacementRows: ScannedLeaveCardRow[],
  fallbackYear: string,
  stamp: string = createScanBatchStamp(),
): ScannedLeaveCardRow[] {
  let firstIdx = -1;
  let lastIdx = -1;
  let priorYear = extractValidYear(fallbackYear);

  for (let i = 0; i < existingRows.length; i += 1) {
    const row = existingRows[i];
    if (row.pageNumber === pageNumber) {
      if (firstIdx === -1) firstIdx = i;
      lastIdx = i;
    } else if (row.pageNumber < pageNumber) {
      const yr = extractValidYear(row.year);
      if (yr) priorYear = yr;
    }
  }

  let runningYear = priorYear;
  const normalizedReplacement = replacementRows.map((row, idx) => {
    const valid = extractValidYear(row.year);
    if (valid) runningYear = valid;
    return {
      ...row,
      id: `scan-p${pageNumber}-re${stamp}-${idx + 1}`,
      pageNumber,
      year: row.year.trim() ? row.year.trim().slice(0, 10) : runningYear,
    };
  });

  if (firstIdx !== -1) {
    return [
      ...existingRows.slice(0, firstIdx),
      ...normalizedReplacement,
      ...existingRows.slice(lastIdx + 1),
    ];
  }

  const insertAt = existingRows.findIndex((row) => row.pageNumber > pageNumber);
  if (insertAt === -1) {
    return [...existingRows, ...normalizedReplacement];
  }
  return [
    ...existingRows.slice(0, insertAt),
    ...normalizedReplacement,
    ...existingRows.slice(insertAt),
  ];
}

export const LEAVE_CARD_SCAN_SYSTEM_INSTRUCTION =
  'You are a strict line-by-line transcription assistant for handwritten and printed National Food Authority (NFA) Employee\'s Leave Cards (Philippines). Every physical printed horizontal ruled line that contains any ink or pencil MUST become its own separate object in rows[]—NEVER merge two or three lines of the same month into one row, NEVER put two dates or two numbers in one cell, and NEVER move SICK LEAVE values onto a separate orphan blank row. Respect every printed vertical column line (PERIOD is strictly left of the first vertical line; PARTICULARS is strictly right of it) and trace tilted horizontal ruled lines across all 12 columns. Never drop rows, never recalculate or rewrite a clerk\'s written numbers, and omit or return "" for blank cells. Return JSON matching the requested schema only.';

export const LEAVE_CARD_SCAN_SCHEMA = {
  type: 'object',
  properties: {
    isContinuationPage: {
      type: 'boolean',
      description:
        'True ONLY if this is a back/continuation or cropped page starting directly at the ledger table with NO employee Name/Position header block. Set to false whenever a header block is printed—even on page 2 or later (e.g. the front of Card 2 or Card 5).',
    },
    header: {
      type: 'object',
      description:
        'Employee header block printed at the top of any front leave card page (including later cards like Card 2 or Card 5 that may list a promoted/changed Position, middle initial, or updated Civil Status). Return empty strings only when no header block is visible.',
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
          description: 'Position title as written on THIS card (e.g. "GOA - 1", "GOA-I", "Statistician II", "CLERK III", "AO II").',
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
        'One object per physical printed horizontal ruled line that contains any ink or pencil, in exact top-to-bottom order. Omit blank optional fields to stay concise.',
      items: {
        type: 'object',
        properties: {
          lineNumber: {
            type: 'integer',
            description:
              '1-based sequential index of this filled physical ruled line on the page (1, 2, 3, ...), strictly top-to-bottom.',
          },
          rowType: {
            type: 'string',
            enum: ['entry', 'brought_forward', 'subtotal', 'note', 'year_marker'],
            description:
              '"brought_forward" for BAL. BROUGHT FORWARD, "subtotal" for column totals/subtotals, "note" for standalone remark/note lines, "year_marker" for a lone year heading with no other columns filled, otherwise "entry".',
          },
          year: {
            type: 'string',
            description:
              '4-digit active year (e.g. "2024", "2026") carried down from the latest year heading or prior page context. Omit or "" if unknown.',
          },
          period: {
            type: 'string',
            description:
              'ONLY text written strictly LEFT of the vertical line separating PERIOD and PARTICULARS (e.g. "Apr", "Sept.", "Jan", "06/30", "11/26-27", "12/9,10,11", "01/1-31"). Omit or "" when that ruled line\'s PERIOD box is blank (continuation line of the same month). Never pull dates written inside PARTICULARS (like "4/10") into period.',
          },
          particulars: {
            type: 'string',
            description:
              'ONLY text written strictly inside the PARTICULARS column (between the first and second vertical lines), including any leading date written inside PARTICULARS (e.g. "4/10 CTO 4HRS (PM)"), D-H-M duration ("0-0-15", "1-0-0"), and tardiness count written near the right edge of PARTICULARS ("1x", "4x", "15x"). Never copy tardiness counts into vlRemarks or deduction numbers into particulars.',
          },
          vlEarned: {
            type: 'string',
            description: 'VACATION LEAVE -> EARNED text verbatim (e.g. "1.25"). Single value only; omit or "" if blank.',
          },
          vlDeduction: {
            type: 'string',
            description:
              'VACATION LEAVE -> Absence Undertime W/Pay text verbatim (e.g. "0.031", ".01", "0.75", "2", "10", "(1)"). Single value only; omit or "" if blank.',
          },
          vlBalanceText: {
            type: 'string',
            description:
              'VACATION LEAVE -> BALANCE text verbatim (e.g. "8.450", "18.79", "5", "- 0 -", "-2.5"). Single value only; omit or "" whenever blank—never write "0" or copy a balance into a blank cell.',
          },
          vlWopay: {
            type: 'string',
            description: 'VACATION LEAVE -> Absence Undertime W/O Pay text verbatim. Omit or "" if blank.',
          },
          vlRemarks: {
            type: 'string',
            description:
              'VACATION LEAVE -> REMARKS text verbatim (e.g. "WL #1", pencil notes). Do NOT place tardiness counts like "1x" or "4x" here. Omit or "" if blank.',
          },
          slEarned: {
            type: 'string',
            description:
              'SICK LEAVE -> EARNED text verbatim on THIS EXACT SAME horizontal ruled line (e.g. "1.25"). Omit or "" if blank or cropped out.',
          },
          slDeduction: {
            type: 'string',
            description:
              'SICK LEAVE -> Absence Undertime W/Pay text verbatim on this exact ruled line (e.g. "1", "0.5", "(1)"). Omit or "" if blank.',
          },
          slBalanceText: {
            type: 'string',
            description:
              'SICK LEAVE -> BALANCE text verbatim on THIS EXACT SAME horizontal ruled line (e.g. "25.00", "30", "- 0 -"). Omit or "" whenever blank or cropped out.',
          },
          slWopay: {
            type: 'string',
            description: 'SICK LEAVE -> Absence Undertime W/O Pay text verbatim. Omit or "" if blank.',
          },
          slRemarks: {
            type: 'string',
            description: 'SICK LEAVE -> REMARKS text verbatim (including pencil notes). Omit or "" if blank.',
          },
          isNonDeductible: {
            type: 'boolean',
            description:
              'True ONLY for non-deductible leave/time-off entries: SPCL / SPL (Special Privilege Leave), WL (Wellness Leave), CTO (Compensatory Time-Off), Solo Parent, Maternity, Paternity, Calamity, Study, VAWC, Magna Carta. False for VL, SL, FLVL, FL/VL, Leave Monetization, and LC/Tardi.',
          },
          needsReview: {
            type: 'boolean',
            description:
              'True ONLY if handwriting on this row is smudged, crossed out, or genuinely illegible—NOT because a date is blank or math disagrees.',
          },
          note: {
            type: 'string',
            description: 'Short optional note when handwriting is unclear (e.g. "smudged digit"). Omit or "" if clear.',
          },
        },
        required: ['lineNumber', 'rowType'],
      },
    },
  },
  required: ['isContinuationPage', 'header', 'carriedForwardVl', 'carriedForwardSl', 'rows'],
};

export function buildLeaveCardScanPrompt(context: LeaveCardScanPromptContext): string {
  const contextLines: string[] = [`This is page ${context.pageNumber} of an NFA Employee's Leave Card.`];
  if (context.previousYear) {
    contextLines.push(
      `The previous page ended in year ${context.previousYear}. Use ${context.previousYear} for rows at the top of this page until you see a new year heading (like 2024 or 2025) in the PERIOD column.`,
    );
  }
  if (context.previousVlBalance !== null && context.previousVlBalance !== undefined) {
    contextLines.push(
      `Reference only for smudged BAL. BROUGHT FORWARD digits: the previous page ended near Vacation Leave balance ${formatDiffNumber(context.previousVlBalance)}. Always read carriedForwardVl and every row balance strictly from what is inked on THIS photo.`,
    );
  }
  if (context.previousSlBalance !== null && context.previousSlBalance !== undefined) {
    contextLines.push(
      `Reference only for smudged BAL. BROUGHT FORWARD digits: the previous page ended near Sick Leave balance ${formatDiffNumber(context.previousSlBalance)}. Always read carriedForwardSl and every row balance strictly from what is inked on THIS photo.`,
    );
  }

  return [
    ...contextLines,
    '',
    'Transcribe this physical NFA Leave Card strictly ONE PRINTED RULED LINE AT A TIME from top to bottom:',
    '1. ONE PHYSICAL RULED LINE = ONE ROW OBJECT (NEVER MERGE): Every printed horizontal line with any ink or pencil gets its own object in rows[] with an incrementing lineNumber (1, 2, 3, ...). If a month spans 3 physical ruled lines (for example, April 2024), emit 3 separate objects:',
    '   - Line A: period="Apr", particulars="4/10 CTO 4HRS (PM)", isNonDeductible=true (leave numeric cells blank)',
    '   - Line B: period="", particulars="4/18 CTO 8HRS", isNonDeductible=true (leave numeric cells blank)',
    '   - Line C: period="", particulars="LC/PO 0-0-15", vlEarned="1.25", vlDeduction="0.031", vlBalanceText="8.450", slEarned="1.25", slBalanceText="25.00"',
    '   FORBIDDEN: NEVER merge them into period="Apr 4/10 4/18", NEVER combine two durations or two deductions in one cell (like "0.031 0.040" or "8.450 9.660"), and NEVER move Line C\'s SL (1.25 / 25.00) onto a separate orphan blank row.',
    '2. RESPECT VERTICAL COLUMN LINES: Put ONLY ink strictly LEFT of the first printed vertical line in period (e.g. "Apr", "Sept.", "06/30", or "" when blank). Put ALL text strictly RIGHT of that vertical line inside particulars—including dates written at the start of PARTICULARS (like "4/10"), D-H-M durations ("0-0-15"), and tardiness counts written near the right edge of PARTICULARS ("1x", "4x", "15x"). Never put tardiness counts in vlRemarks and never copy VL/SL numeric deductions into particulars.',
    '3. TRACE TILTED HORIZONTAL RULED LINES ACROSS ALL 12 COLUMNS: Phone photos are often tilted 1–5 degrees. Follow the actual printed black horizontal ruled line (diagonally if tilted) from PERIOD through PARTICULARS, VL (EARNED, W/Pay, BALANCE, W/O Pay, REMARKS), and SL (EARNED, W/Pay, BALANCE, W/O Pay, REMARKS). Do not shift the right half up or down by one row. Keep deductions like "1", "2", "(1)" on the exact line of their leave entry (never on an orphan blank-left line), keep mid-month leave SL blank unless inked on that exact line, and keep monthly LC rows paired with their 1.25 VL/SL credits and balances on the same line.',
    '4. FRONT vs CONTINUATION, SUBTOTALS & YEAR MARKERS: Any page—including page 2 or later—can be the front of a new physical card (e.g. Card 2 or Card 5) with a "NATIONAL FOOD AUTHORITY EMPLOYEE\'S LEAVE CARD" header and Name/Position lines. Whenever a header block is visible, set isContinuationPage=false and transcribe the header verbatim from THIS page (including any changed surname/married name such as maiden name to married name, any changed/promoted Position such as "Statistician II", added middle initial, or updated Civil Status). Set isContinuationPage=true and leave header strings "" ONLY on back/continuation or cropped pages with no header block. Emit BAL. BROUGHT FORWARD as rowType="brought_forward" (and set carriedForwardVl/carriedForwardSl numerically; "- 0 -" -> 0; null if absent). Emit totals/subtotals (including faint pencil) as "subtotal", standalone remarks as "note", and a lone 4-digit year heading with all other 11 columns blank as "year_marker" (carrying that year down to subsequent rows).',
    '5. VERBATIM DIGITS & BLANK CELLS: Copy exact digits, decimals, and parentheses as inked (e.g. "(1)", "0.031", ".01", "8.450", "18.79", "30", "- 0 -"). NEVER recalculate or change a clerk\'s written balance, and NEVER invent or carry down a balance into a blank mid-month cell. Omit or return "" for every blank or cropped-off column (never write "0" for blank).',
    '6. COMMON NFA / CSC ABBREVIATIONS: Read handwriting accurately using real NFA terms: "LC" (Leave Credit), "Tardi" (Tardiness), "PO" (Pass Out / Official Pass, often with 0-0-MM), "CTO" (Compensatory Time-Off — note the final O, NOT "CTD"), "WL" (Wellness Leave — distinct from "VL", often written with "(1)" in VL W/Pay and "WL #1" in remarks), "SPCL"/"SPL" (Special Privilege Leave), "FLVL"/"FL/VL" (Forced Leave), "Leave Monetization".',
    '7. COMPLETENESS & NEEDS REVIEW: Continue all the way to the very last inked line on the page (often 20–40 rows). Set needsReview=true ONLY when handwriting is genuinely smudged, crossed out, or illegible—not for blank PERIOD cells, subtotals, or arithmetic differences.',
  ].join('\n');
}

export function buildLeaveCardRepairPrompt(
  context: LeaveCardScanPromptContext,
  initialPage: Pick<ScannedLeaveCardPageResult, 'rows'>,
  report: ScannedLeaveCardQualityReport,
): string {
  const listedIssues = report.issues
    .slice(0, 12)
    .map((issue) => `- ${issue.message}`)
    .join('\n');

  const hasTiltShift = report.issues.some(
    (issue) =>
      issue.code === 'orphan_vl_row' ||
      issue.code === 'earned_on_midmonth_leave' ||
      issue.code === 'lc_missing_credits',
  );

  const lines = [
    buildLeaveCardScanPrompt(context),
    '',
    'IMPORTANT — ALIGNMENT & ROW-SPLIT RE-CHECK:',
    'A first-pass draft of this same photo had likely structural defects (merged physical lines, orphan VL/SL rows, or a 1-row vertical shift caused by photo tilt):',
    listedIssues || '- Possible row alignment defect.',
    '',
    'Re-read the photo freshly from top to bottom and verify every digit directly against the image:',
    '- Always emit BAL. BROUGHT FORWARD as lineNumber=1 with rowType="brought_forward" whenever printed at the top of the table, then continue sequentially (2, 3, 4, ...).',
    '- If the card is tilted 1–5 degrees, DO NOT read straight across at the same pixel height: count physical printed rows from the top header down the LEFT side (PERIOD + PARTICULARS), down the MIDDLE (VL), and down the RIGHT (SL), and pair row #k with row #k (including any lone year-marker row in your count).',
    '- Every month-end LC / LC/Tardi row keeps its own 1.25 VL & SL credits (and keep tardiness counts AFTER the label, e.g. "LC/Tardi 4x", not "4x LC/Tardi"); every standalone mid-month FLVL/SPCL/WL/Leave Monetization row keeps its deduction ("1", "2", "3", "10", "(1)") with BLANK VL EARNED and BLANK SL.',
    '- Split any merged physical lines into separate row objects and move any orphan SL or VL numbers back onto their true horizontal ruled line.',
  ];

  // For merged-row / orphan-SL drafts (without tilt-shift), include the compact draft so the
  // model sees exactly which cells were merged. Omit it on tilt-shift pages so the model does
  // not anchor to shifted 1.25 placements.
  if (!hasTiltShift) {
    const draftRows = initialPage.rows
      .slice(0, 60)
      .map((row, idx) => {
        const vl = `${row.vlEarnedText || ''}/${row.vlDeductionText || ''}/${row.vlBalanceText || ''}`;
        const sl = `${row.slEarnedText || ''}/${row.slDeductionText || ''}/${row.slBalanceText || ''}`;
        const extra = row.vlRemarks ? ` vlR="${row.vlRemarks}"` : '';
        return `${idx + 1}. [${row.rowKind}] y="${row.year}" p="${row.period}" part="${row.particulars}" VL(${vl}) SL(${sl})${extra}`;
      })
      .join('\n');
    lines.push('', 'First-pass draft (for spotting merged lines only):', draftRows);
  }

  return lines.join('\n');
}

