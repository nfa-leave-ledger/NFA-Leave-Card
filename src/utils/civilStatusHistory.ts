import type { CivilStatusHistoryEntry } from '../types/leave';
import { extractPositionHistoryYear } from './positionHistory';

export const MAX_CIVIL_STATUS_HISTORY_ENTRIES = 20;

export const CIVIL_STATUS_HISTORY_LIMITS = {
  civilStatusMax: 60,
  effectiveDateMax: 40,
  cardNumberMax: 40,
} as const;

export const COMMON_CIVIL_STATUSES = ['Single', 'Married', 'Widowed', 'Separated'] as const;

function cleanBoundedText(value: unknown, maxLength: number): string {
  if (typeof value !== 'string') return '';
  return value.replace(/\s+/g, ' ').trim().slice(0, maxLength);
}

/**
 * Produces a case-insensitive comparison key for matching equivalent civil
 * status labels (e.g. "Single" and "single") without mutating display casing.
 */
export function normalizeCivilStatusCompareKey(raw: string): string {
  return raw
    .toUpperCase()
    .replace(/[-–—./,()]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function areCivilStatusesEquivalent(a: string, b: string): boolean {
  const keyA = normalizeCivilStatusCompareKey(a);
  const keyB = normalizeCivilStatusCompareKey(b);
  return keyA !== '' && keyA === keyB;
}

export function sanitizeCivilStatusHistory(raw: unknown): CivilStatusHistoryEntry[] {
  if (!Array.isArray(raw)) return [];
  const sanitized: CivilStatusHistoryEntry[] = [];

  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const record = item as Record<string, unknown>;
    const civilStatus = cleanBoundedText(
      record.civilStatus,
      CIVIL_STATUS_HISTORY_LIMITS.civilStatusMax,
    );
    if (!civilStatus) continue;
    const effectiveDate = cleanBoundedText(
      record.effectiveDate,
      CIVIL_STATUS_HISTORY_LIMITS.effectiveDateMax,
    );
    const cardNumber = cleanBoundedText(
      record.cardNumber,
      CIVIL_STATUS_HISTORY_LIMITS.cardNumberMax,
    );
    sanitized.push({
      civilStatus,
      effectiveDate,
      ...(cardNumber ? { cardNumber } : {}),
    });
    if (sanitized.length >= MAX_CIVIL_STATUS_HISTORY_ENTRIES) break;
  }

  return sanitized;
}

/**
 * Merges two chronological civil status history arrays while collapsing
 * adjacent equivalent statuses and exact (status, year) duplicates, keeping
 * non-adjacent changes (e.g. Single 2015 -> Married 2022 -> Widowed 2030) intact.
 */
export function mergeCivilStatusHistory(
  existing: readonly CivilStatusHistoryEntry[] | undefined,
  incoming: readonly CivilStatusHistoryEntry[] | undefined,
): CivilStatusHistoryEntry[] {
  const combined = [
    ...sanitizeCivilStatusHistory(existing ?? []),
    ...sanitizeCivilStatusHistory(incoming ?? []),
  ];

  const result: CivilStatusHistoryEntry[] = [];

  for (const item of combined) {
    const itemKey = normalizeCivilStatusCompareKey(item.civilStatus);
    const itemYear = extractPositionHistoryYear(item.effectiveDate);
    const last = result[result.length - 1];

    if (last && normalizeCivilStatusCompareKey(last.civilStatus) === itemKey) {
      if (!last.effectiveDate && item.effectiveDate) {
        last.effectiveDate = item.effectiveDate;
      }
      if (!last.cardNumber && item.cardNumber) {
        last.cardNumber = item.cardNumber;
      }
      continue;
    }

    if (itemYear) {
      const existingSameYear = result.find(
        (entry) =>
          normalizeCivilStatusCompareKey(entry.civilStatus) === itemKey &&
          extractPositionHistoryYear(entry.effectiveDate) === itemYear,
      );
      if (existingSameYear) {
        if (!existingSameYear.cardNumber && item.cardNumber) {
          existingSameYear.cardNumber = item.cardNumber;
        }
        continue;
      }
    }

    result.push({ ...item });
  }

  const allHaveYears =
    result.length > 1 &&
    result.every((entry) => extractPositionHistoryYear(entry.effectiveDate) !== '');
  if (allHaveYears) {
    result.sort(
      (a, b) =>
        Number.parseInt(extractPositionHistoryYear(a.effectiveDate), 10) -
        Number.parseInt(extractPositionHistoryYear(b.effectiveDate), 10),
    );
  }

  return result.length > MAX_CIVIL_STATUS_HISTORY_ENTRIES
    ? result.slice(result.length - MAX_CIVIL_STATUS_HISTORY_ENTRIES)
    : result;
}

export function buildSeededCivilStatusHistory(employee: {
  civilStatus: string;
  civilStatusHistory?: readonly CivilStatusHistoryEntry[];
  entranceToDuty?: string;
  cardNumber?: string;
  entries?: ReadonlyArray<{ year: string }>;
}): CivilStatusHistoryEntry[] {
  const existing = sanitizeCivilStatusHistory(employee.civilStatusHistory ?? []);
  if (existing.length > 0) return existing;

  const civilStatus = cleanBoundedText(
    employee.civilStatus,
    CIVIL_STATUS_HISTORY_LIMITS.civilStatusMax,
  );
  if (!civilStatus) return [];

  const firstEntryYear = employee.entries?.find((entry) => entry.year.trim())?.year.trim() ?? '';
  const effectiveDate = cleanBoundedText(
    employee.entranceToDuty?.trim() || firstEntryYear,
    CIVIL_STATUS_HISTORY_LIMITS.effectiveDateMax,
  );
  const cardNumber = cleanBoundedText(
    employee.cardNumber ?? '',
    CIVIL_STATUS_HISTORY_LIMITS.cardNumberMax,
  );

  return [
    {
      civilStatus,
      effectiveDate,
      ...(cardNumber ? { cardNumber } : {}),
    },
  ];
}

export function getResolvedCivilStatusTimeline(
  currentCivilStatus: string,
  history?: readonly CivilStatusHistoryEntry[],
): CivilStatusHistoryEntry[] {
  const sanitized = sanitizeCivilStatusHistory(history ?? []);
  const current = cleanBoundedText(
    currentCivilStatus,
    CIVIL_STATUS_HISTORY_LIMITS.civilStatusMax,
  );
  if (sanitized.length === 0) return [];

  const last = sanitized[sanitized.length - 1];
  if (current && (!last || !areCivilStatusesEquivalent(last.civilStatus, current))) {
    return [...sanitized, { civilStatus: current, effectiveDate: '' }];
  }
  return sanitized;
}

export function getPreviousCivilStatuses(
  currentCivilStatus: string,
  history?: readonly CivilStatusHistoryEntry[],
): CivilStatusHistoryEntry[] {
  const sanitized = sanitizeCivilStatusHistory(history ?? []);
  if (sanitized.length === 0) return [];

  const current = cleanBoundedText(
    currentCivilStatus,
    CIVIL_STATUS_HISTORY_LIMITS.civilStatusMax,
  );
  if (!current) return sanitized.slice(0, -1);

  const last = sanitized[sanitized.length - 1];
  if (areCivilStatusesEquivalent(last.civilStatus, current)) {
    return sanitized.slice(0, -1);
  }
  return sanitized.filter((entry) => !areCivilStatusesEquivalent(entry.civilStatus, current));
}

export function formatCivilStatusHistoryEntryLabel(
  entry: CivilStatusHistoryEntry,
  options?: { yearOnly?: boolean },
): string {
  const datePart = options?.yearOnly
    ? extractPositionHistoryYear(entry.effectiveDate) || entry.effectiveDate
    : entry.effectiveDate;
  return datePart ? `${entry.civilStatus} (${datePart})` : entry.civilStatus;
}

export function formatPreviousCivilStatusesShort(
  currentCivilStatus: string,
  history?: readonly CivilStatusHistoryEntry[],
): string {
  const previous = getPreviousCivilStatuses(currentCivilStatus, history);
  if (previous.length === 0) return '';
  const mostRecentPrev = previous[previous.length - 1];
  const base = `Formerly ${formatCivilStatusHistoryEntryLabel(mostRecentPrev, { yearOnly: true })}`;
  if (previous.length === 1) return base;
  return `${base} (+${previous.length - 1} earlier)`;
}

export function formatPreviousCivilStatusesFull(
  currentCivilStatus: string,
  history?: readonly CivilStatusHistoryEntry[],
): string {
  const previous = getPreviousCivilStatuses(currentCivilStatus, history);
  if (previous.length === 0) return '';
  return previous.map((entry) => formatCivilStatusHistoryEntryLabel(entry)).join(', ');
}

export interface CivilStatusTransition {
  year: string;
  fromCivilStatus: string;
  toCivilStatus: string;
  effectiveDate: string;
  cardNumber?: string;
}

export function getCivilStatusTransitionsByYear(
  currentCivilStatus: string,
  history?: readonly CivilStatusHistoryEntry[],
): Record<string, CivilStatusTransition[]> {
  const timeline = getResolvedCivilStatusTimeline(currentCivilStatus, history);
  const byYear: Record<string, CivilStatusTransition[]> = {};

  for (let i = 1; i < timeline.length; i += 1) {
    const prev = timeline[i - 1];
    const curr = timeline[i];
    if (areCivilStatusesEquivalent(prev.civilStatus, curr.civilStatus)) continue;
    const year = extractPositionHistoryYear(curr.effectiveDate);
    if (!year) continue;
    if (!byYear[year]) byYear[year] = [];
    byYear[year].push({
      year,
      fromCivilStatus: prev.civilStatus,
      toCivilStatus: curr.civilStatus,
      effectiveDate: curr.effectiveDate,
      ...(curr.cardNumber ? { cardNumber: curr.cardNumber } : {}),
    });
  }

  return byYear;
}

export function reconcileFormCivilStatusHistory(params: {
  currentCivilStatus: string;
  originalCivilStatus?: string;
  originalEntranceToDuty?: string;
  originalCardNumber?: string;
  history: readonly CivilStatusHistoryEntry[];
  preserveOriginalAsPrevious: boolean;
  newCivilStatusEffectiveDate?: string;
  currentCardNumber?: string;
}): CivilStatusHistoryEntry[] {
  const current = cleanBoundedText(
    params.currentCivilStatus,
    CIVIL_STATUS_HISTORY_LIMITS.civilStatusMax,
  );
  const original = cleanBoundedText(
    params.originalCivilStatus ?? '',
    CIVIL_STATUS_HISTORY_LIMITS.civilStatusMax,
  );
  const cleanedHistory = sanitizeCivilStatusHistory(params.history);
  const statusChanged = Boolean(
    original && current && !areCivilStatusesEquivalent(original, current),
  );

  if (cleanedHistory.length === 0) {
    if (statusChanged && params.preserveOriginalAsPrevious) {
      const prevCard = cleanBoundedText(
        params.originalCardNumber ?? '',
        CIVIL_STATUS_HISTORY_LIMITS.cardNumberMax,
      );
      const nextCard = cleanBoundedText(
        params.currentCardNumber ?? '',
        CIVIL_STATUS_HISTORY_LIMITS.cardNumberMax,
      );
      return sanitizeCivilStatusHistory([
        {
          civilStatus: original,
          effectiveDate: cleanBoundedText(
            params.originalEntranceToDuty ?? '',
            CIVIL_STATUS_HISTORY_LIMITS.effectiveDateMax,
          ),
          ...(prevCard ? { cardNumber: prevCard } : {}),
        },
        {
          civilStatus: current,
          effectiveDate: cleanBoundedText(
            params.newCivilStatusEffectiveDate ?? '',
            CIVIL_STATUS_HISTORY_LIMITS.effectiveDateMax,
          ),
          ...(nextCard && nextCard !== prevCard ? { cardNumber: nextCard } : {}),
        },
      ]);
    }
    return [];
  }

  const next = [...cleanedHistory];

  if (statusChanged && params.preserveOriginalAsPrevious) {
    const hasOriginal = next.some((entry) =>
      areCivilStatusesEquivalent(entry.civilStatus, original),
    );
    if (!hasOriginal) {
      const prevCard = cleanBoundedText(
        params.originalCardNumber ?? '',
        CIVIL_STATUS_HISTORY_LIMITS.cardNumberMax,
      );
      next.push({
        civilStatus: original,
        effectiveDate: cleanBoundedText(
          params.originalEntranceToDuty ?? '',
          CIVIL_STATUS_HISTORY_LIMITS.effectiveDateMax,
        ),
        ...(prevCard ? { cardNumber: prevCard } : {}),
      });
    }
  }

  if (current) {
    const last = next[next.length - 1];
    if (!last || !areCivilStatusesEquivalent(last.civilStatus, current)) {
      const nextCard = cleanBoundedText(
        params.currentCardNumber ?? '',
        CIVIL_STATUS_HISTORY_LIMITS.cardNumberMax,
      );
      next.push({
        civilStatus: current,
        effectiveDate: cleanBoundedText(
          params.newCivilStatusEffectiveDate ?? '',
          CIVIL_STATUS_HISTORY_LIMITS.effectiveDateMax,
        ),
        ...(nextCard && nextCard !== last?.cardNumber ? { cardNumber: nextCard } : {}),
      });
    } else if (statusChanged && params.newCivilStatusEffectiveDate?.trim() && !last.effectiveDate) {
      last.effectiveDate = cleanBoundedText(
        params.newCivilStatusEffectiveDate,
        CIVIL_STATUS_HISTORY_LIMITS.effectiveDateMax,
      );
    }
  }

  return sanitizeCivilStatusHistory(next);
}
