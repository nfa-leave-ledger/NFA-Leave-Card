import type { EmployeeSectionCode } from '../types/leave';

export const MAX_SCANNED_ROWS_PER_PAGE = 120;
export const MAX_SCANNED_PAGES = 20;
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
  year: string;
  period: string;
  particulars: string;
  vlEarned: number;
  vlDeduction: number;
  slEarned: number;
  slDeduction: number;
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
  const text = cleanText(value, 60).toLowerCase();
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

function normalizeCivilStatusLocal(value: unknown): string {
  const text = cleanText(value, 40).toLowerCase();
  if (!text) return '';
  if (text.includes('single') || text === 's') return 'Single';
  if (text.includes('marr') || text === 'm') return 'Married';
  if (text.includes('widow') || text === 'w') return 'Widowed';
  if (text.includes('separat')) return 'Separated';
  return '';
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

function appendReferenceCount(particulars: string, count: number): string {
  if (count <= 0) return particulars;
  const formatted = Number(count.toFixed(3)).toString();
  if (new RegExp(`\\(${formatted.replace('.', '\\.')}\\)`).test(particulars)) {
    return particulars;
  }
  const combined = particulars ? `${particulars} (${formatted})` : `SPCL (${formatted})`;
  return combined.slice(0, 200);
}

function appendNote(existing: string, addition: string): string {
  if (!addition) return existing;
  if (!existing) return addition;
  if (existing.toLowerCase().includes(addition.toLowerCase())) return existing;
  return `${existing} · ${addition}`.slice(0, 200);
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

  let carriedForwardVl = parseHandwrittenLeaveNumber(
    raw.carriedForwardVl ?? rawHeader.initialVlBalance,
  );
  let carriedForwardSl = parseHandwrittenLeaveNumber(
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
    const rawPeriod = cleanText(record.period, 30);
    const rawParticulars = cleanText(record.particulars, 200);
    const explicitYear = extractValidYear(record.year);
    const periodAsYear = PURE_YEAR_PATTERN.test(rawPeriod) ? rawPeriod : '';
    const isExplicitYearMarker =
      record.isYearMarker === true || rowType === 'year_marker' || rowType === 'year';

    if (isExplicitYearMarker || (periodAsYear && !rawParticulars)) {
      const markerYear = explicitYear || periodAsYear;
      if (markerYear) activeYear = markerYear;
      continue;
    }

    if (explicitYear) {
      activeYear = explicitYear;
    } else if (periodAsYear) {
      activeYear = periodAsYear;
    } else {
      // Check if period ends with a 4-digit year like "06/30/2014"
      const periodEmbeddedYear = extractValidYear(rawPeriod);
      if (periodEmbeddedYear) {
        activeYear = periodEmbeddedYear;
      }
    }

    const parsedVlEarned = parseHandwrittenLeaveNumber(record.vlEarned);
    const parsedVlDed = parseHandwrittenLeaveNumber(record.vlDeduction);
    const parsedSlEarned = parseHandwrittenLeaveNumber(record.slEarned);
    const parsedSlDed = parseHandwrittenLeaveNumber(record.slDeduction);
    const printedVlBalance = parseHandwrittenLeaveNumber(record.printedVlBalance);
    const printedSlBalance = parseHandwrittenLeaveNumber(record.printedSlBalance);

    const isBroughtForward =
      record.isCarriedForward === true ||
      rowType === 'brought_forward' ||
      rowType === 'balance_brought_forward' ||
      isBalanceBroughtForwardRow(rawPeriod, rawParticulars);

    if (isBroughtForward) {
      const bfVl = printedVlBalance ?? parsedVlEarned;
      const bfSl = printedSlBalance ?? parsedSlEarned;
      if (bfVl !== null) carriedForwardVl = bfVl;
      if (bfSl !== null) carriedForwardSl = bfSl;
      continue;
    }

    if (rowType === 'total' || rowType === 'subtotal' || rowType === 'blank' || rowType === 'note') {
      continue;
    }

    // Skip completely empty rows
    const hasAnyValue =
      rawPeriod !== '' ||
      rawParticulars !== '' ||
      (parsedVlEarned ?? 0) > 0 ||
      (parsedVlDed ?? 0) > 0 ||
      (parsedSlEarned ?? 0) > 0 ||
      (parsedSlDed ?? 0) > 0 ||
      printedVlBalance !== null ||
      printedSlBalance !== null;
    if (!hasAnyValue) continue;

    // Strip redundant trailing "/YYYY" from period if it matches activeYear (keeps card formatting concise)
    let period = rawPeriod;
    if (activeYear && new RegExp(`[/-]${activeYear}$`).test(period)) {
      period = period.replace(new RegExp(`[/-]${activeYear}$`), '').trim();
    }
    period = period.slice(0, 30);

    let particulars = rawParticulars;
    let vlDeduction = parsedVlDed ?? 0;
    let slDeduction = parsedSlDed ?? 0;
    const vlEarned = parsedVlEarned ?? 0;
    const slEarned = parsedSlEarned ?? 0;
    let needsReview = record.needsReview === true;
    let note = cleanText(record.note, 180);

    const vlDedParenthesized = isParenthesizedValue(record.vlDeduction);
    const slDedParenthesized = isParenthesizedValue(record.slDeduction);
    const particularsNonDeductible = isNonDeductibleLeaveParticulars(particulars);
    const isNonDeductible = record.isNonDeductible === true || particularsNonDeductible;

    if (isNonDeductible) {
      if (vlDeduction > 0) {
        particulars = appendReferenceCount(particulars, vlDeduction);
        vlDeduction = 0;
      }
      if (slDeduction > 0) {
        particulars = appendReferenceCount(particulars, slDeduction);
        slDeduction = 0;
      }
      if (!note) {
        note = 'Non-deductible leave (excluded from VL/SL balance)';
      }
      // Standard SPCL/SPL rows aren't errors unless Gemini flagged unclear digits
    } else if (vlDedParenthesized || slDedParenthesized) {
      needsReview = true;
      note = appendNote(note, 'Check parenthesized/circled figure on card');
    }

    if (!period) {
      needsReview = true;
      note = appendNote(note, 'Missing period date');
    }

    normalizedRows.push({
      id: `scan-p${pageNumber}-r${normalizedRows.length + 1}`,
      pageNumber,
      year: activeYear,
      period,
      particulars,
      vlEarned,
      vlDeduction,
      slEarned,
      slDeduction,
      printedVlBalance,
      printedSlBalance,
      isNonDeductible,
      isCarriedForward: false,
      needsReview,
      note,
      included: true,
    });
  }

  const hasBroughtForward = carriedForwardVl !== null || carriedForwardSl !== null;
  const header: ScannedLeaveCardHeader = {
    name,
    cardNumber,
    position,
    employmentStatus,
    civilStatus,
    entranceToDuty,
    directorateOffice,
    section,
    initialVlBalance: !isContinuationPage ? carriedForwardVl : null,
    initialSlBalance: !isContinuationPage ? carriedForwardSl : null,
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
  const scaled = Math.abs(rounded * 100);
  const hasThousandths = Math.abs(scaled - Math.round(scaled)) > 0.0001;
  return rounded.toFixed(hasThousandths ? 3 : 2);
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

  // If page 1 itself was a continuation page with a brought-forward balance, keep it available as default opening
  if (sorted.length > 0) {
    if (mergedHeader.initialVlBalance === null && sorted[0].carriedForwardVl !== null) {
      mergedHeader.initialVlBalance = sorted[0].carriedForwardVl;
      mergedHeader.hasBroughtForward = true;
    }
    if (mergedHeader.initialSlBalance === null && sorted[0].carriedForwardSl !== null) {
      mergedHeader.initialSlBalance = sorted[0].carriedForwardSl;
      mergedHeader.hasBroughtForward = true;
    }
  }

  let runningYear = extractValidYear(fallbackYear) || String(new Date().getFullYear());
  let runningVl = roundLeaveLocal(openingOverride?.vl ?? mergedHeader.initialVlBalance ?? 0);
  let runningSl = roundLeaveLocal(openingOverride?.sl ?? mergedHeader.initialSlBalance ?? 0);

  const mergedRows: ScannedLeaveCardRow[] = [];
  const pageSummaries: MergedLeaveCardScan['pageSummaries'] = [];

  for (let pIdx = 0; pIdx < sorted.length; pIdx += 1) {
    const page = sorted[pIdx];

    if (pIdx > 0) {
      if (page.carriedForwardVl !== null) {
        const diffVl = roundLeaveLocal(runningVl - page.carriedForwardVl);
        if (Math.abs(diffVl) > BALANCE_MATCH_TOLERANCE) {
          warnings.push(
            `Page ${page.pageNumber} brought-forward VL (${formatDiffNumber(page.carriedForwardVl)}) differs from page ${sorted[pIdx - 1].pageNumber}'s ending VL (${formatDiffNumber(runningVl)}).`,
          );
        }
      }
      if (page.carriedForwardSl !== null) {
        const diffSl = roundLeaveLocal(runningSl - page.carriedForwardSl);
        if (Math.abs(diffSl) > BALANCE_MATCH_TOLERANCE) {
          warnings.push(
            `Page ${page.pageNumber} brought-forward SL (${formatDiffNumber(page.carriedForwardSl)}) differs from page ${sorted[pIdx - 1].pageNumber}'s ending SL (${formatDiffNumber(runningSl)}).`,
          );
        }
      }
    }

    for (const row of page.rows) {
      const rowYear = extractValidYear(row.year) || runningYear;
      runningYear = rowYear;
      const cloned: ScannedLeaveCardRow = {
        ...row,
        id: `scan-p${page.pageNumber}-r${mergedRows.length + 1}`,
        year: rowYear,
      };
      if (cloned.included) {
        runningVl = roundLeaveLocal(runningVl + cloned.vlEarned - cloned.vlDeduction);
        runningSl = roundLeaveLocal(runningSl + cloned.slEarned - cloned.slDeduction);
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

  // Anchor to the last printed balance seen on the paper card so we can isolate the exact row
  // where a transcription mismatch began rather than flagging every subsequent row as a new error.
  let anchorVl = roundLeaveLocal(openingVl);
  let anchorSl = roundLeaveLocal(openingSl);

  let includedCount = 0;
  let excludedCount = 0;
  let mismatchCount = 0;
  let rootMismatchCount = 0;
  let reviewCount = 0;
  let infoCount = 0;
  let attentionCount = 0;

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

    runningVl = roundLeaveLocal(runningVl + vlEarned - vlDeduction);
    runningSl = roundLeaveLocal(runningSl + slEarned - slDeduction);
    anchorVl = roundLeaveLocal(anchorVl + vlEarned - vlDeduction);
    anchorSl = roundLeaveLocal(anchorSl + slEarned - slDeduction);

    const vlDiff =
      row.printedVlBalance !== null ? roundLeaveLocal(runningVl - row.printedVlBalance) : null;
    const slDiff =
      row.printedSlBalance !== null ? roundLeaveLocal(runningSl - row.printedSlBalance) : null;

    const hasVlMismatch = vlDiff !== null && Math.abs(vlDiff) > BALANCE_MATCH_TOLERANCE;
    const hasSlMismatch = slDiff !== null && Math.abs(slDiff) > BALANCE_MATCH_TOLERANCE;

    const stepVlDiff =
      row.printedVlBalance !== null ? roundLeaveLocal(anchorVl - row.printedVlBalance) : null;
    const stepSlDiff =
      row.printedSlBalance !== null ? roundLeaveLocal(anchorSl - row.printedSlBalance) : null;

    const isStepVlMismatch = stepVlDiff !== null && Math.abs(stepVlDiff) > BALANCE_MATCH_TOLERANCE;
    const isStepSlMismatch = stepSlDiff !== null && Math.abs(stepSlDiff) > BALANCE_MATCH_TOLERANCE;

    if (row.printedVlBalance !== null) {
      anchorVl = roundLeaveLocal(row.printedVlBalance);
    }
    if (row.printedSlBalance !== null) {
      anchorSl = roundLeaveLocal(row.printedSlBalance);
    }

    const anyMismatch = hasVlMismatch || hasSlMismatch;
    const anyStepMismatch = isStepVlMismatch || isStepSlMismatch;

    if (anyMismatch) mismatchCount += 1;
    if (anyStepMismatch) rootMismatchCount += 1;
    if (row.needsReview) reviewCount += 1;
    if (row.isNonDeductible) infoCount += 1;

    let rowStatus: ReconciledRowStatus = 'ok';
    if (anyStepMismatch) {
      rowStatus = 'mismatch';
    } else if (row.needsReview) {
      rowStatus = 'review';
    } else if (anyMismatch) {
      rowStatus = 'cascade';
    } else if (row.isNonDeductible) {
      rowStatus = 'info';
    }

    if (anyStepMismatch || row.needsReview) {
      attentionCount += 1;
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
      isStepVlMismatch,
      isStepSlMismatch,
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
    attentionCount: attentionCount === 0 && mismatchCount > 0 ? mismatchCount : attentionCount,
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

  for (const row of includedRows) {
    const year = row.year.trim();
    const period = row.period.trim();
    if (year.length < 4 || year.length > 10 || period.length < 1 || period.length > 30) {
      invalidRowIds.push(row.id);
    }
  }

  if (invalidRowIds.length > 0) {
    errors.push(
      `${invalidRowIds.length} included ${invalidRowIds.length === 1 ? 'row is' : 'rows are'} missing a valid 4-digit year or period date.`,
    );
  }

  return {
    valid: errors.length === 0,
    errors,
    invalidRowIds,
    includedRows,
  };
}

export const LEAVE_CARD_SCAN_SYSTEM_INSTRUCTION =
  'You are an expert transcription assistant for handwritten and printed National Food Authority (NFA) Employee\'s Leave Cards (Philippines). Transcribe the employee header (if present) and every handwritten ledger row accurately in top-to-bottom order without inventing missing digits. Return JSON matching the requested schema only.';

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
        'Every handwritten ledger transaction row in exact top-to-bottom order. Exclude the BAL. BROUGHT FORWARD row, standalone year-marker lines, and faint pencil subtotal rows.',
      items: {
        type: 'object',
        properties: {
          rowType: {
            type: 'string',
            enum: ['entry', 'year_marker', 'brought_forward'],
            description: 'Usually "entry". Use "year_marker" only if emitting a standalone year heading line.',
          },
          year: {
            type: 'string',
            description:
              '4-digit active year (e.g. "2014", "2016") carried down from the latest year heading line or prior page context.',
          },
          period: {
            type: 'string',
            description:
              'PERIOD column text without repeating the year (e.g. "06/30", "11/26-27", "12/9,10,11", "01/1-31", "1/19,25").',
          },
          particulars: {
            type: 'string',
            description:
              'PARTICULARS column text including any D-H-M duration and tardiness count written at the right edge of the column (e.g. "LC/Tardi 1x", "LC/Tardi 0-0-362 4x", "FLVL 1-0-0", "SPCL 1-0-0", "Leave Monetization", "FL/VL 1-0-0").',
          },
          vlEarned: {
            type: 'number',
            description: 'VACATION LEAVE -> EARNED column value (commonly 1.25). Use 0 if blank.',
          },
          vlDeduction: {
            type: 'string',
            description:
              'VACATION LEAVE -> "Absence Undertime W/Pay" value as written string (e.g. "0.01", "0.75", "2", "10", "(1)"). Normalize leading decimals like ".01" to "0.01". Use "0" or "" if blank.',
          },
          printedVlBalance: {
            type: ['number', 'null'],
            description:
              'VACATION LEAVE -> BALANCE column value written on the card. IMPORTANT: Return null (NOT 0) whenever the balance cell is left blank (common on mid-month FLVL/VL/SPCL rows).',
          },
          slEarned: {
            type: 'number',
            description: 'SICK LEAVE -> EARNED column value (commonly 1.25). Use 0 if blank.',
          },
          slDeduction: {
            type: 'string',
            description:
              'SICK LEAVE -> "Absence Undertime W/Pay" value as written string (e.g. "1", "0.5"). Use "0" or "" if blank.',
          },
          printedSlBalance: {
            type: ['number', 'null'],
            description:
              'SICK LEAVE -> BALANCE column value written on the card. Return null (NOT 0) whenever the balance cell is blank.',
          },
          isNonDeductible: {
            type: 'boolean',
            description:
              'True ONLY for Special Privilege Leave (SPCL / SPL) or other special non-deductible statutory leaves (Solo Parent, Maternity, Paternity, Wellness, Calamity) that are NOT subtracted from VL/SL balance. False for FLVL, FL/VL, VL, SL, Leave Monetization, and LC/Tardi (even if lightly circled in pencil).',
          },
          needsReview: {
            type: 'boolean',
            description:
              'True if handwriting on this row is smudged, crossed out, faint, or you are unsure of a digit.',
          },
          note: {
            type: 'string',
            description: 'Short optional note (e.g. "faint decimal", "crossed-out digit"), or "".',
          },
        },
        required: [
          'year',
          'period',
          'particulars',
          'vlEarned',
          'vlDeduction',
          'printedVlBalance',
          'slEarned',
          'slDeduction',
          'printedSlBalance',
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
    'Carefully inspect the entire table top to bottom and follow these exact NFA Leave Card rules:',
    '1. FRONT vs CONTINUATION PAGE: Front pages have "NATIONAL FOOD AUTHORITY EMPLOYEE\'S LEAVE CARD" plus Name, Position, Employment Status, Civil Status, Entrance to Duty, Directorate/Office, and a top-right Card No. Back/continuation pages start straight at the table header (set isContinuationPage = true and leave header strings empty).',
    '2. BAL. BROUGHT FORWARD: Extract its VL and SL balances into carriedForwardVl / carriedForwardSl (treat "- 0 -" as 0). Do NOT emit it as a transaction row.',
    '3. YEAR HEADINGS: Standalone highlighted/handwritten years (e.g. 2014, 2015, 2016, 2017, 2018) in the PERIOD column set the active "year" for all rows below them until the next year heading. Do NOT emit them as transaction rows.',
    '4. PARTICULARS: Include the leave label plus any D-H-M duration (e.g. "0-0-362", "1-0-0") and tardiness count ("1x", "4x", "15x") written at the right edge of the PARTICULARS column. Do NOT append the VL deduction number into particulars (write "Leave Monetization", not "Leave Monetization 10"; "FLVL", not "FLVL 2").',
    '5. DECIMALS & PRECISION: Normalize leading decimals like ".01" -> "0.01", ".75" -> "0.75", ".417" -> "0.417". Preserve up to 3 decimal places when written (e.g. 0.417, 19.097, 0.001).',
    '6. BLANK BALANCE CELLS: Mid-month leave rows (FLVL, VL, SL, SPCL, Leave Monetization) usually leave the BALANCE column blank. Return null for printedVlBalance / printedSlBalance whenever blank — never substitute 0.',
    '7. ARITHMETIC SELF-CHECK: Verify each row\'s earned and deduction digits against the running balance column on the card (nextBalance = prevBalance + earned - deduction, accumulating any prior mid-month deductions whose balance cells were blank). For example, if 11.52 -> +1.25 - 0.75 = 12.02, confirm whether a smudged digit is 0.75 rather than 0.25. If the clerk made a genuine rounding/addition slip on paper, still report the literal written printedVlBalance and set needsReview = true.',
    '8. SPCL / SPL (NON-DEDUCTIBLE): Rows labeled "SPCL" or "SPL" (Special Privilege Leave) often show "(1)" or "1" in VL Absence Undertime W/Pay, yet they are NOT subtracted from the VL balance. Set isNonDeductible = true and vlDeduction = "(1)" (or the written figure). Do NOT mark FLVL, FL/VL, VL, SL, or Leave Monetization as non-deductible — even if "1" has a light pencil circle or checkmark around it.',
    '9. IGNORE: Faint pencil column totals/subtotals written on year-divider lines or margins, checkmarks, and the empty "Absence Undertime W/O Pay" and "REMARKS" columns (unless a remark contains a relevant note).',
    '10. PRESERVE EXACT ROW ORDER: Keep rows in exact top-to-bottom order, including multiple rows sharing the same date (e.g. "9/30" Leave Monetization followed by "9/30" LC/Tardi).',
    '11. STRICT HORIZONTAL ROW ALIGNMENT (SL COLUMN): Mid-month leave rows (FLVL, FL/VL, VL, SPCL, Leave Monetization) are almost always blank in SICK LEAVE (slEarned = 0, slDeduction = "0", printedSlBalance = null) unless a Sick Leave deduction was specifically entered on that exact line. Only month-end credit rows (LC/Tardi) earn SL 1.25. Never pull a later month-end row\'s SL 1.25 up into a blank mid-month row above it.',
    '12. COMPLETE PAGE TRANSCRIPTION: Do NOT stop after the first few rows or first year. Transcribe EVERY single filled handwritten row from the top of the table all the way down to the very last written line on the page (a full NFA card page often has 25–40 rows across multiple years).',
  ].join('\n');
}
