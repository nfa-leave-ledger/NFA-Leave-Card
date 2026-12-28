import type { ComputedLeaveRow, Employee } from '../types/leave';
import {
  areCivilStatusesEquivalent,
  formatCivilStatusHistoryEntryLabel,
  getResolvedCivilStatusTimeline,
  sanitizeCivilStatusHistory,
} from './civilStatusHistory';
import { parseSignedLeaveBalance } from './leaveCalculator';
import {
  areNamesEquivalent,
  formatNameHistoryEntryLabel,
  getResolvedNameTimeline,
  sanitizeNameHistory,
} from './nameHistory';
import {
  arePositionsEquivalent,
  extractPositionHistoryYear,
  formatPositionHistoryEntryLabel,
  getResolvedPositionTimeline,
  sanitizePositionHistory,
} from './positionHistory';

export interface LeaveCardSheetData {
  sheetIndex: number;
  totalSheets: number;
  cardNumber: string;
  name: string;
  position: string;
  civilStatus: string;
  initialVlBalance: number;
  initialSlBalance: number;
  openingVlBalanceText?: string;
  openingSlBalanceText?: string;
  openingYear: string;
  rows: ComputedLeaveRow[];
  previousNames: string;
  previousPositions: string;
  previousCivilStatuses: string;
}

const MONTH_NAME_TO_NUMBER: Readonly<Record<string, number>> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

function isBroughtForwardRow(row: ComputedLeaveRow): boolean {
  if (row.rowKind === 'brought_forward') return true;
  return /^bal\.?\s*brought\s*forward\b/i.test((row.particulars ?? '').trim());
}

/**
 * Extracts { year, month } (1..12 or null) from free-text effective dates
 * such as "November 2022", "Nov 2022", "11/2022", "11/12/2022", or "2022".
 */
export function parseEffectiveYearMonth(
  effectiveDate: string,
): { year: number; month: number | null } | null {
  const trimmed = (effectiveDate ?? '').trim();
  if (!trimmed) return null;

  const yearStr = extractPositionHistoryYear(trimmed);
  if (!yearStr) return null;
  const year = Number.parseInt(yearStr, 10);
  if (!Number.isFinite(year)) return null;

  const monthWordMatch = /\b([a-zA-Z]{3,9})\b/.exec(trimmed);
  if (monthWordMatch) {
    const mapped = MONTH_NAME_TO_NUMBER[monthWordMatch[1].toLowerCase()];
    if (mapped) return { year, month: mapped };
  }

  const mmYyyyMatch = /^(\d{1,2})\s*[-/]\s*(?:(\d{1,2})\s*[-/]\s*)?(?:\d{2}|\d{4})$/.exec(trimmed);
  if (mmYyyyMatch) {
    const mm = Number.parseInt(mmYyyyMatch[1], 10);
    if (mm >= 1 && mm <= 12) return { year, month: mm };
  }

  return { year, month: null };
}

function parseRowMonth(period: string): number | null {
  const match = /^(\d{1,2})\s*[-/]/.exec((period ?? '').trim());
  if (!match) return null;
  const mm = Number.parseInt(match[1], 10);
  return mm >= 1 && mm <= 12 ? mm : null;
}

function getRowYearNumber(row: ComputedLeaveRow): number | null {
  const yearStr = extractPositionHistoryYear(row.year ?? '');
  if (!yearStr) return null;
  const num = Number.parseInt(yearStr, 10);
  return Number.isFinite(num) ? num : null;
}

function getBroughtForwardBalance(row: ComputedLeaveRow, kind: 'vl' | 'sl'): {
  numeric: number;
  literal?: string;
} {
  const rawText = (kind === 'vl' ? row.vlBalanceText : row.slBalanceText)?.trim() ?? '';
  if (rawText) {
    const parsed = parseSignedLeaveBalance(rawText);
    return {
      numeric: parsed !== null ? parsed : kind === 'vl' ? row.vlBalance : row.slBalance,
      literal: rawText,
    };
  }
  const fallback = kind === 'vl' ? row.vlBalance : row.slBalance;
  return { numeric: fallback };
}

function compareYearMonth(
  a: { year: number; month: number | null },
  b: { year: number; month: number | null },
): number {
  if (a.year !== b.year) return a.year - b.year;
  if (a.month === null || b.month === null) return 0;
  return a.month - b.month;
}

function sortTimelineChronologically<T extends { effectiveDate: string }>(
  timeline: readonly T[],
): T[] {
  if (timeline.length <= 1) return [...timeline];
  const allDated = timeline.every((entry) => parseEffectiveYearMonth(entry.effectiveDate) !== null);
  if (!allDated) return [...timeline];
  return [...timeline].sort((a, b) => {
    const pa = parseEffectiveYearMonth(a.effectiveDate)!;
    const pb = parseEffectiveYearMonth(b.effectiveDate)!;
    return compareYearMonth(pa, pb);
  });
}

function findTimelineEntryIndexForSheet(
  timeline: ReadonlyArray<{ effectiveDate: string }>,
  sheetIndex: number,
  totalSheets: number,
  sheetAnchor: { year: number; month: number | null } | null,
  options?: { alignedIndex?: number; alignedTotal?: number },
): number {
  if (timeline.length === 0) return -1;
  if (timeline.length === 1) return 0;

  // When the number of physical sheets matches the timeline entries 1-to-1,
  // direct chronological pairing handles both exact and slightly offset dates.
  if (timeline.length === totalSheets) {
    return sheetIndex;
  }

  if (sheetAnchor !== null) {
    let bestIdx = -1;
    let firstFutureIdx = -1;
    for (let i = 0; i < timeline.length; i += 1) {
      const parsed = parseEffectiveYearMonth(timeline[i].effectiveDate);
      if (!parsed) continue;
      if (compareYearMonth(parsed, sheetAnchor) <= 0) {
        bestIdx = i;
      } else if (firstFutureIdx === -1) {
        firstFutureIdx = i;
      }
    }
    if (bestIdx >= 0) return bestIdx;
    // If a future dated entry exists (e.g., Married in Nov 2022) and the sheet
    // is earlier than that date, stay on the prior entry (e.g., Single) even
    // when the prior entry has a blank effective date.
    if (firstFutureIdx > 0) return firstFutureIdx - 1;
    if (firstFutureIdx === 0) return 0;
  }

  // If this timeline lacks dates but a companion timeline (e.g., positionHistory)
  // matched the same transition count, keep the two aligned.
  if (
    options?.alignedIndex !== undefined &&
    options.alignedIndex >= 0 &&
    options.alignedTotal === timeline.length
  ) {
    return Math.min(timeline.length - 1, options.alignedIndex);
  }

  // Proportional index fallback when dates aren't available.
  const ratio = totalSheets <= 1 ? 1 : sheetIndex / (totalSheets - 1);
  return Math.min(timeline.length - 1, Math.round(ratio * (timeline.length - 1)));
}

function findTransitionSplitIndices(
  employee: Pick<
    Employee,
    'name' | 'nameHistory' | 'position' | 'positionHistory' | 'civilStatus' | 'civilStatusHistory'
  >,
  rows: ComputedLeaveRow[],
): number[] {
  const nameTimeline = getResolvedNameTimeline(
    employee.name,
    sortTimelineChronologically(sanitizeNameHistory(employee.nameHistory ?? [])),
  );
  const positionTimeline = getResolvedPositionTimeline(
    employee.position,
    sortTimelineChronologically(sanitizePositionHistory(employee.positionHistory ?? [])),
  );
  const civilStatusTimeline = getResolvedCivilStatusTimeline(
    employee.civilStatus,
    sortTimelineChronologically(sanitizeCivilStatusHistory(employee.civilStatusHistory ?? [])),
  );

  const candidateDates: string[] = [];
  for (let i = 1; i < nameTimeline.length; i += 1) {
    if (!areNamesEquivalent(nameTimeline[i - 1].name, nameTimeline[i].name)) {
      if (nameTimeline[i].effectiveDate) candidateDates.push(nameTimeline[i].effectiveDate);
    }
  }
  for (let i = 1; i < positionTimeline.length; i += 1) {
    if (!arePositionsEquivalent(positionTimeline[i - 1].position, positionTimeline[i].position)) {
      if (positionTimeline[i].effectiveDate) candidateDates.push(positionTimeline[i].effectiveDate);
    }
  }
  for (let i = 1; i < civilStatusTimeline.length; i += 1) {
    if (
      !areCivilStatusesEquivalent(
        civilStatusTimeline[i - 1].civilStatus,
        civilStatusTimeline[i].civilStatus,
      )
    ) {
      if (civilStatusTimeline[i].effectiveDate) {
        candidateDates.push(civilStatusTimeline[i].effectiveDate);
      }
    }
  }

  const splitSet = new Set<number>();
  for (const dateLabel of candidateDates) {
    const parsed = parseEffectiveYearMonth(dateLabel);
    if (!parsed) continue;
    const splitIdx = rows.findIndex((row, idx) => {
      if (idx === 0) return false;
      const rowYear = getRowYearNumber(row);
      if (rowYear === null) return false;
      if (rowYear > parsed.year) return true;
      if (rowYear === parsed.year) {
        if (parsed.month === null) return true;
        const rowMonth = parseRowMonth(row.period);
        return rowMonth !== null && rowMonth >= parsed.month;
      }
      return false;
    });
    if (splitIdx > 0) {
      splitSet.add(splitIdx);
    }
  }

  return Array.from(splitSet).sort((a, b) => a - b);
}

/**
 * Splits a leave card ledger into separate printable official NFA leave card
 * sheets whenever a new physical card begins — either at a mid-ledger
 * "BAL. BROUGHT FORWARD:" row, or (when no brought-forward divider exists) at
 * a dated Name / Position / Civil Status transition inside the ledger.
 */
export function splitIntoLeaveCardSheets(
  employee: Pick<
    Employee,
    | 'cardNumber'
    | 'name'
    | 'nameHistory'
    | 'position'
    | 'positionHistory'
    | 'civilStatus'
    | 'civilStatusHistory'
    | 'initialVlBalance'
    | 'initialSlBalance'
  >,
  rows: ComputedLeaveRow[],
): LeaveCardSheetData[] {
  const nameTimeline = getResolvedNameTimeline(
    employee.name,
    sortTimelineChronologically(sanitizeNameHistory(employee.nameHistory ?? [])),
  );
  const positionTimeline = getResolvedPositionTimeline(
    employee.position,
    sortTimelineChronologically(sanitizePositionHistory(employee.positionHistory ?? [])),
  );
  const civilStatusTimeline = getResolvedCivilStatusTimeline(
    employee.civilStatus,
    sortTimelineChronologically(sanitizeCivilStatusHistory(employee.civilStatusHistory ?? [])),
  );

  // Detect mid-ledger "BAL. BROUGHT FORWARD:" rows as explicit card breaks.
  const broughtForwardBreaks: number[] = [];
  for (let i = 1; i < rows.length; i += 1) {
    if (isBroughtForwardRow(rows[i])) {
      broughtForwardBreaks.push(i);
    }
  }

  const splitIndices =
    broughtForwardBreaks.length > 0
      ? broughtForwardBreaks
      : findTransitionSplitIndices(employee, rows);

  // Single-card fast path (no mid-ledger card break or status transition)
  if (splitIndices.length === 0) {
    const previousNames =
      nameTimeline.length > 1
        ? nameTimeline
            .slice(0, -1)
            .filter((entry) => !areNamesEquivalent(entry.name, employee.name))
            .map((entry) => formatNameHistoryEntryLabel(entry))
            .join(', ')
        : '';
    const previousPositions =
      positionTimeline.length > 1
        ? positionTimeline
            .slice(0, -1)
            .filter((entry) => !arePositionsEquivalent(entry.position, employee.position))
            .map((entry) => formatPositionHistoryEntryLabel(entry))
            .join(', ')
        : '';
    const previousCivilStatuses =
      civilStatusTimeline.length > 1
        ? civilStatusTimeline
            .slice(0, -1)
            .filter((entry) => !areCivilStatusesEquivalent(entry.civilStatus, employee.civilStatus))
            .map((entry) => formatCivilStatusHistoryEntryLabel(entry))
            .join(', ')
        : '';

    return [
      {
        sheetIndex: 0,
        totalSheets: 1,
        cardNumber: employee.cardNumber,
        name: employee.name,
        position: employee.position,
        civilStatus: employee.civilStatus,
        initialVlBalance: employee.initialVlBalance,
        initialSlBalance: employee.initialSlBalance,
        openingYear: rows.find((r) => r.year)?.year || '',
        rows,
        previousNames,
        previousPositions,
        previousCivilStatuses,
      },
    ];
  }

  const rawSegments: Array<{
    startIdx: number;
    endIdx: number;
    isBroughtForwardStart: boolean;
  }> = [];
  let cursor = 0;
  for (const splitIdx of splitIndices) {
    if (splitIdx <= cursor || splitIdx >= rows.length) continue;
    rawSegments.push({
      startIdx: cursor,
      endIdx: splitIdx,
      isBroughtForwardStart: cursor > 0 && isBroughtForwardRow(rows[cursor]),
    });
    cursor = splitIdx;
  }
  rawSegments.push({
    startIdx: cursor,
    endIdx: rows.length,
    isBroughtForwardStart: cursor > 0 && isBroughtForwardRow(rows[cursor]),
  });

  const totalSheets = rawSegments.length;

  return rawSegments.map((seg, sheetIndex) => {
    const segmentRows = rows.slice(seg.startIdx, seg.endIdx);
    let initialVlBalance = employee.initialVlBalance;
    let initialSlBalance = employee.initialSlBalance;
    let openingVlBalanceText: string | undefined;
    let openingSlBalanceText: string | undefined;
    let bodyRows = segmentRows;
    let openingYear = segmentRows.find((r) => r.year)?.year || '';

    if (sheetIndex > 0) {
      if (seg.isBroughtForwardStart && segmentRows.length > 0) {
        const bfRow = segmentRows[0];
        const vl = getBroughtForwardBalance(bfRow, 'vl');
        const sl = getBroughtForwardBalance(bfRow, 'sl');
        initialVlBalance = vl.numeric;
        initialSlBalance = sl.numeric;
        openingVlBalanceText = vl.literal;
        openingSlBalanceText = sl.literal;
        bodyRows = segmentRows.slice(1);
        openingYear = bfRow.year?.trim() || bodyRows.find((r) => r.year)?.year || '';
      } else {
        const prevRow = rows[seg.startIdx - 1];
        initialVlBalance = prevRow ? prevRow.vlBalance : 0;
        initialSlBalance = prevRow ? prevRow.slBalance : 0;
        openingYear = bodyRows.find((r) => r.year)?.year || '';
      }
    }

    const anchorYearNum = openingYear
      ? Number.parseInt(extractPositionHistoryYear(openingYear) || openingYear, 10)
      : null;
    const firstPeriodRow = bodyRows.find((r) => parseRowMonth(r.period) !== null);
    const sheetAnchor =
      anchorYearNum !== null && Number.isFinite(anchorYearNum)
        ? {
            year: anchorYearNum,
            month: firstPeriodRow ? parseRowMonth(firstPeriodRow.period) : null,
          }
        : null;

    const posIdx = findTimelineEntryIndexForSheet(
      positionTimeline,
      sheetIndex,
      totalSheets,
      sheetAnchor,
    );
    const civilIdx = findTimelineEntryIndexForSheet(
      civilStatusTimeline,
      sheetIndex,
      totalSheets,
      sheetAnchor,
      { alignedIndex: posIdx, alignedTotal: positionTimeline.length },
    );
    const nameIdx = findTimelineEntryIndexForSheet(
      nameTimeline,
      sheetIndex,
      totalSheets,
      sheetAnchor,
      {
        alignedIndex: posIdx >= 0 ? posIdx : civilIdx,
        alignedTotal: posIdx >= 0 ? positionTimeline.length : civilStatusTimeline.length,
      },
    );

    const activeNameEntry = nameIdx >= 0 ? nameTimeline[nameIdx] : undefined;
    const activePosEntry = posIdx >= 0 ? positionTimeline[posIdx] : undefined;
    const activeCivilEntry = civilIdx >= 0 ? civilStatusTimeline[civilIdx] : undefined;

    const sheetName = activeNameEntry?.name || employee.name;
    const sheetPosition = activePosEntry?.position || employee.position;
    const sheetCivilStatus = activeCivilEntry?.civilStatus || employee.civilStatus;
    const sheetCardNumber =
      activeNameEntry?.cardNumber ||
      activePosEntry?.cardNumber ||
      activeCivilEntry?.cardNumber ||
      (sheetIndex === totalSheets - 1 ? employee.cardNumber : '');

    // Show prior names/positions/statuses only on continuation sheets where they actually changed.
    const previousNames =
      nameIdx > 0
        ? nameTimeline
            .slice(0, nameIdx)
            .filter((entry) => !areNamesEquivalent(entry.name, sheetName))
            .map((entry) => formatNameHistoryEntryLabel(entry))
            .join(', ')
        : '';
    const previousPositions =
      posIdx > 0
        ? positionTimeline
            .slice(0, posIdx)
            .filter((entry) => !arePositionsEquivalent(entry.position, sheetPosition))
            .map((entry) => formatPositionHistoryEntryLabel(entry))
            .join(', ')
        : '';
    const previousCivilStatuses =
      civilIdx > 0
        ? civilStatusTimeline
            .slice(0, civilIdx)
            .filter((entry) => !areCivilStatusesEquivalent(entry.civilStatus, sheetCivilStatus))
            .map((entry) => formatCivilStatusHistoryEntryLabel(entry))
            .join(', ')
        : '';

    return {
      sheetIndex,
      totalSheets,
      cardNumber: sheetCardNumber,
      name: sheetName,
      position: sheetPosition,
      civilStatus: sheetCivilStatus,
      initialVlBalance,
      initialSlBalance,
      ...(openingVlBalanceText ? { openingVlBalanceText } : {}),
      ...(openingSlBalanceText ? { openingSlBalanceText } : {}),
      openingYear,
      rows: bodyRows,
      previousNames,
      previousPositions,
      previousCivilStatuses,
    };
  });
}
