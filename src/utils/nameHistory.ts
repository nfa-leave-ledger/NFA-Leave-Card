import type { NameHistoryEntry } from '../types/leave';
import { extractPositionHistoryYear } from './positionHistory';

export const MAX_NAME_HISTORY_ENTRIES = 20;

export const NAME_HISTORY_LIMITS = {
  nameMax: 160,
  effectiveDateMax: 40,
  cardNumberMax: 40,
} as const;

function cleanBoundedText(value: unknown, maxLength: number): string {
  if (typeof value !== 'string') return '';
  return value.replace(/\s+/g, ' ').trim().slice(0, maxLength);
}

/**
 * Produces a case-insensitive punctuation-normalized key for matching
 * equivalent ledger names (e.g. "HECTIN, VIVIEN R." and "Hectin, Vivien R")
 * without mutating display text.
 */
export function normalizeNameCompareKey(raw: string): string {
  return raw
    .toUpperCase()
    .replace(/[-–—./,()]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function areNamesEquivalent(a: string, b: string): boolean {
  const keyA = normalizeNameCompareKey(a);
  const keyB = normalizeNameCompareKey(b);
  return keyA !== '' && keyA === keyB;
}

export function sanitizeNameHistory(
  raw: unknown,
  options?: { uppercaseNames?: boolean },
): NameHistoryEntry[] {
  if (!Array.isArray(raw)) return [];
  const sanitized: NameHistoryEntry[] = [];

  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const record = item as Record<string, unknown>;
    const rawName = cleanBoundedText(record.name, NAME_HISTORY_LIMITS.nameMax);
    const name = options?.uppercaseNames ? rawName.toUpperCase() : rawName;
    if (!name) continue;
    const effectiveDate = cleanBoundedText(
      record.effectiveDate,
      NAME_HISTORY_LIMITS.effectiveDateMax,
    );
    const cardNumber = cleanBoundedText(
      record.cardNumber,
      NAME_HISTORY_LIMITS.cardNumberMax,
    );
    sanitized.push({
      name,
      effectiveDate,
      ...(cardNumber ? { cardNumber } : {}),
    });
    if (sanitized.length >= MAX_NAME_HISTORY_ENTRIES) break;
  }

  return sanitized;
}

/**
 * Merges two chronological name history arrays while collapsing adjacent
 * equivalent names and exact (name, year) duplicates, preserving legitimate
 * name changes (e.g. HECTIN, VIVIEN R. 2009 -> MARZO, VIVIEN H. 2016).
 */
export function mergeNameHistory(
  existing: readonly NameHistoryEntry[] | undefined,
  incoming: readonly NameHistoryEntry[] | undefined,
  options?: { uppercaseNames?: boolean },
): NameHistoryEntry[] {
  const combined = [
    ...sanitizeNameHistory(existing ?? [], options),
    ...sanitizeNameHistory(incoming ?? [], options),
  ];

  const result: NameHistoryEntry[] = [];

  for (const item of combined) {
    const itemKey = normalizeNameCompareKey(item.name);
    const itemYear = extractPositionHistoryYear(item.effectiveDate);
    const last = result[result.length - 1];

    if (last && normalizeNameCompareKey(last.name) === itemKey) {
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
          normalizeNameCompareKey(entry.name) === itemKey &&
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

  return result.length > MAX_NAME_HISTORY_ENTRIES
    ? result.slice(result.length - MAX_NAME_HISTORY_ENTRIES)
    : result;
}

export function buildSeededNameHistory(employee: {
  name: string;
  nameHistory?: readonly NameHistoryEntry[];
  entranceToDuty?: string;
  cardNumber?: string;
  entries?: ReadonlyArray<{ year: string }>;
}): NameHistoryEntry[] {
  const existing = sanitizeNameHistory(employee.nameHistory ?? [], { uppercaseNames: true });
  if (existing.length > 0) return existing;

  const name = cleanBoundedText(employee.name, NAME_HISTORY_LIMITS.nameMax).toUpperCase();
  if (!name) return [];

  const firstEntryYear = employee.entries?.find((entry) => entry.year.trim())?.year.trim() ?? '';
  const effectiveDate = cleanBoundedText(
    employee.entranceToDuty?.trim() || firstEntryYear,
    NAME_HISTORY_LIMITS.effectiveDateMax,
  );
  const cardNumber = cleanBoundedText(
    employee.cardNumber ?? '',
    NAME_HISTORY_LIMITS.cardNumberMax,
  );

  return [
    {
      name,
      effectiveDate,
      ...(cardNumber ? { cardNumber } : {}),
    },
  ];
}

export function getResolvedNameTimeline(
  currentName: string,
  history?: readonly NameHistoryEntry[],
): NameHistoryEntry[] {
  const sanitized = sanitizeNameHistory(history ?? []);
  const current = cleanBoundedText(currentName, NAME_HISTORY_LIMITS.nameMax);
  if (sanitized.length === 0) return [];

  const last = sanitized[sanitized.length - 1];
  if (current && (!last || !areNamesEquivalent(last.name, current))) {
    return [...sanitized, { name: current, effectiveDate: '' }];
  }
  return sanitized;
}

export function getPreviousNames(
  currentName: string,
  history?: readonly NameHistoryEntry[],
): NameHistoryEntry[] {
  const sanitized = sanitizeNameHistory(history ?? []);
  if (sanitized.length === 0) return [];

  const current = cleanBoundedText(currentName, NAME_HISTORY_LIMITS.nameMax);
  if (!current) return sanitized.slice(0, -1);

  const last = sanitized[sanitized.length - 1];
  if (areNamesEquivalent(last.name, current)) {
    return sanitized.slice(0, -1);
  }
  return sanitized.filter((entry) => !areNamesEquivalent(entry.name, current));
}

export function formatNameHistoryEntryLabel(
  entry: NameHistoryEntry,
  options?: { yearOnly?: boolean },
): string {
  const datePart = options?.yearOnly
    ? extractPositionHistoryYear(entry.effectiveDate) || entry.effectiveDate
    : entry.effectiveDate;
  return datePart ? `${entry.name} (${datePart})` : entry.name;
}

export function formatPreviousNamesShort(
  currentName: string,
  history?: readonly NameHistoryEntry[],
): string {
  const previous = getPreviousNames(currentName, history);
  if (previous.length === 0) return '';
  const mostRecentPrev = previous[previous.length - 1];
  const base = `Formerly ${formatNameHistoryEntryLabel(mostRecentPrev, { yearOnly: true })}`;
  if (previous.length === 1) return base;
  return `${base} (+${previous.length - 1} earlier)`;
}

export function formatPreviousNamesFull(
  currentName: string,
  history?: readonly NameHistoryEntry[],
): string {
  const previous = getPreviousNames(currentName, history);
  if (previous.length === 0) return '';
  return previous.map((entry) => formatNameHistoryEntryLabel(entry)).join(', ');
}

export interface NameTransition {
  year: string;
  fromName: string;
  toName: string;
  effectiveDate: string;
  cardNumber?: string;
}

export function getNameTransitionsByYear(
  currentName: string,
  history?: readonly NameHistoryEntry[],
): Record<string, NameTransition[]> {
  const timeline = getResolvedNameTimeline(currentName, history);
  const byYear: Record<string, NameTransition[]> = {};

  for (let i = 1; i < timeline.length; i += 1) {
    const prev = timeline[i - 1];
    const curr = timeline[i];
    if (areNamesEquivalent(prev.name, curr.name)) continue;
    const year = extractPositionHistoryYear(curr.effectiveDate);
    if (!year) continue;
    if (!byYear[year]) byYear[year] = [];
    byYear[year].push({
      year,
      fromName: prev.name,
      toName: curr.name,
      effectiveDate: curr.effectiveDate,
      ...(curr.cardNumber ? { cardNumber: curr.cardNumber } : {}),
    });
  }

  return byYear;
}

export function reconcileFormNameHistory(params: {
  currentName: string;
  originalName?: string;
  originalEntranceToDuty?: string;
  originalCardNumber?: string;
  history: readonly NameHistoryEntry[];
  preserveOriginalAsPrevious: boolean;
  newNameEffectiveDate?: string;
  currentCardNumber?: string;
}): NameHistoryEntry[] {
  const current = cleanBoundedText(params.currentName, NAME_HISTORY_LIMITS.nameMax).toUpperCase();
  const original = cleanBoundedText(
    params.originalName ?? '',
    NAME_HISTORY_LIMITS.nameMax,
  ).toUpperCase();
  const cleanedHistory = sanitizeNameHistory(params.history, { uppercaseNames: true });
  const nameChanged = Boolean(original && current && !areNamesEquivalent(original, current));

  if (cleanedHistory.length === 0) {
    if (nameChanged && params.preserveOriginalAsPrevious) {
      const prevCard = cleanBoundedText(
        params.originalCardNumber ?? '',
        NAME_HISTORY_LIMITS.cardNumberMax,
      );
      const nextCard = cleanBoundedText(
        params.currentCardNumber ?? '',
        NAME_HISTORY_LIMITS.cardNumberMax,
      );
      return sanitizeNameHistory(
        [
          {
            name: original,
            effectiveDate: cleanBoundedText(
              params.originalEntranceToDuty ?? '',
              NAME_HISTORY_LIMITS.effectiveDateMax,
            ),
            ...(prevCard ? { cardNumber: prevCard } : {}),
          },
          {
            name: current,
            effectiveDate: cleanBoundedText(
              params.newNameEffectiveDate ?? '',
              NAME_HISTORY_LIMITS.effectiveDateMax,
            ),
            ...(nextCard && nextCard !== prevCard ? { cardNumber: nextCard } : {}),
          },
        ],
        { uppercaseNames: true },
      );
    }
    return [];
  }

  const next = [...cleanedHistory];

  if (nameChanged && params.preserveOriginalAsPrevious) {
    const hasOriginal = next.some((entry) => areNamesEquivalent(entry.name, original));
    if (!hasOriginal) {
      const prevCard = cleanBoundedText(
        params.originalCardNumber ?? '',
        NAME_HISTORY_LIMITS.cardNumberMax,
      );
      next.push({
        name: original,
        effectiveDate: cleanBoundedText(
          params.originalEntranceToDuty ?? '',
          NAME_HISTORY_LIMITS.effectiveDateMax,
        ),
        ...(prevCard ? { cardNumber: prevCard } : {}),
      });
    }
  }

  if (current) {
    const last = next[next.length - 1];
    if (!last || !areNamesEquivalent(last.name, current)) {
      const nextCard = cleanBoundedText(
        params.currentCardNumber ?? '',
        NAME_HISTORY_LIMITS.cardNumberMax,
      );
      next.push({
        name: current,
        effectiveDate: cleanBoundedText(
          params.newNameEffectiveDate ?? '',
          NAME_HISTORY_LIMITS.effectiveDateMax,
        ),
        ...(nextCard && nextCard !== last?.cardNumber ? { cardNumber: nextCard } : {}),
      });
    } else if (nameChanged && params.newNameEffectiveDate?.trim() && !last.effectiveDate) {
      last.effectiveDate = cleanBoundedText(
        params.newNameEffectiveDate,
        NAME_HISTORY_LIMITS.effectiveDateMax,
      );
    }
  }

  return sanitizeNameHistory(next, { uppercaseNames: true });
}
