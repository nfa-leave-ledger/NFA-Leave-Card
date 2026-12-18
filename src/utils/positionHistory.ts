import type { PositionHistoryEntry } from '../types/leave';

export const MAX_POSITION_HISTORY_ENTRIES = 20;

export const POSITION_HISTORY_LIMITS = {
  positionMax: 160,
  effectiveDateMax: 40,
  cardNumberMax: 40,
} as const;

const TRAILING_ROMAN_TO_ARABIC: Readonly<Record<string, string>> = {
  I: '1',
  II: '2',
  III: '3',
  IV: '4',
  V: '5',
  VI: '6',
  VII: '7',
  VIII: '8',
  IX: '9',
  X: '10',
};

function cleanBoundedText(value: unknown, maxLength: number): string {
  if (typeof value !== 'string') return '';
  return value.replace(/\s+/g, ' ').trim().slice(0, maxLength);
}

/**
 * Produces a comparison key for matching equivalent NFA job titles across
 * physical cards (e.g. "GOA - 1", "GOA-1", and "GOA-I"; "Statistician II" and
 * "STATISTICIAN 2") without mutating the original displayed title.
 */
export function normalizePositionCompareKey(raw: string): string {
  const cleaned = raw
    .toUpperCase()
    .replace(/[-–—./,()]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '';

  const tokens = cleaned.split(' ').filter(Boolean);
  if (tokens.length >= 2) {
    const last = tokens[tokens.length - 1];
    const mapped = TRAILING_ROMAN_TO_ARABIC[last];
    if (mapped) {
      tokens[tokens.length - 1] = mapped;
    }
  }
  return tokens.join(' ');
}

export function arePositionsEquivalent(a: string, b: string): boolean {
  const keyA = normalizePositionCompareKey(a);
  const keyB = normalizePositionCompareKey(b);
  return keyA !== '' && keyA === keyB;
}

export function sanitizePositionHistory(
  raw: unknown,
  options?: { uppercasePositions?: boolean },
): PositionHistoryEntry[] {
  if (!Array.isArray(raw)) return [];
  const uppercase = Boolean(options?.uppercasePositions);
  const sanitized: PositionHistoryEntry[] = [];

  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const record = item as Record<string, unknown>;
    const rawPos = cleanBoundedText(record.position, POSITION_HISTORY_LIMITS.positionMax);
    if (!rawPos) continue;
    const position = uppercase ? rawPos.toUpperCase() : rawPos;
    const effectiveDate = cleanBoundedText(
      record.effectiveDate,
      POSITION_HISTORY_LIMITS.effectiveDateMax,
    );
    const cardNumber = cleanBoundedText(record.cardNumber, POSITION_HISTORY_LIMITS.cardNumberMax);
    sanitized.push({
      position,
      effectiveDate,
      ...(cardNumber ? { cardNumber } : {}),
    });
    if (sanitized.length >= MAX_POSITION_HISTORY_ENTRIES) break;
  }

  return sanitized;
}

export function extractPositionHistoryYear(effectiveDate: string): string {
  const trimmed = (effectiveDate ?? '').trim();
  if (!trimmed) return '';

  const fourDigit = /(?:^|\D)((?:19|20)\d{2})(?:\D|$)/.exec(trimmed);
  if (fourDigit) return fourDigit[1];

  const slashOrDashFull = /^\d{1,2}\s*[-/]\s*\d{1,2}\s*[-/]\s*(\d{2})$/.exec(trimmed);
  if (slashOrDashFull) {
    const yy = Number.parseInt(slashOrDashFull[1], 10);
    return yy <= 49 ? `20${slashOrDashFull[1]}` : `19${slashOrDashFull[1]}`;
  }

  const slashOrDashMonth = /^\d{1,2}\s*[-/]\s*(\d{2})$/.exec(trimmed);
  if (slashOrDashMonth) {
    const yy = Number.parseInt(slashOrDashMonth[1], 10);
    return yy <= 49 ? `20${slashOrDashMonth[1]}` : `19${slashOrDashMonth[1]}`;
  }

  return '';
}

/**
 * Merges two chronological position history arrays while collapsing adjacent
 * equivalent titles and exact (title, year) duplicates, keeping non-adjacent
 * returns (e.g. A 2014 -> B 2020 -> A 2023) intact.
 */
export function mergePositionHistory(
  existing: readonly PositionHistoryEntry[] | undefined,
  incoming: readonly PositionHistoryEntry[] | undefined,
  options?: { uppercasePositions?: boolean },
): PositionHistoryEntry[] {
  const combined = [
    ...sanitizePositionHistory(existing ?? [], options),
    ...sanitizePositionHistory(incoming ?? [], options),
  ];

  const result: PositionHistoryEntry[] = [];

  for (const item of combined) {
    const itemKey = normalizePositionCompareKey(item.position);
    const itemYear = extractPositionHistoryYear(item.effectiveDate);
    const last = result[result.length - 1];

    if (last && normalizePositionCompareKey(last.position) === itemKey) {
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
          normalizePositionCompareKey(entry.position) === itemKey &&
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
    result.length > 1 && result.every((entry) => extractPositionHistoryYear(entry.effectiveDate) !== '');
  if (allHaveYears) {
    result.sort(
      (a, b) =>
        Number.parseInt(extractPositionHistoryYear(a.effectiveDate), 10) -
        Number.parseInt(extractPositionHistoryYear(b.effectiveDate), 10),
    );
  }

  return result.length > MAX_POSITION_HISTORY_ENTRIES
    ? result.slice(result.length - MAX_POSITION_HISTORY_ENTRIES)
    : result;
}

export function buildSeededPositionHistory(employee: {
  position: string;
  positionHistory?: readonly PositionHistoryEntry[];
  entranceToDuty?: string;
  cardNumber?: string;
  entries?: ReadonlyArray<{ year: string }>;
}): PositionHistoryEntry[] {
  const existing = sanitizePositionHistory(employee.positionHistory ?? []);
  if (existing.length > 0) return existing;

  const pos = cleanBoundedText(employee.position, POSITION_HISTORY_LIMITS.positionMax);
  if (!pos) return [];

  const firstEntryYear = employee.entries?.find((entry) => entry.year.trim())?.year.trim() ?? '';
  const effectiveDate = cleanBoundedText(
    employee.entranceToDuty?.trim() || firstEntryYear,
    POSITION_HISTORY_LIMITS.effectiveDateMax,
  );
  const cardNumber = cleanBoundedText(employee.cardNumber ?? '', POSITION_HISTORY_LIMITS.cardNumberMax);

  return [
    {
      position: pos,
      effectiveDate,
      ...(cardNumber ? { cardNumber } : {}),
    },
  ];
}

export function getResolvedPositionTimeline(
  currentPosition: string,
  history?: readonly PositionHistoryEntry[],
): PositionHistoryEntry[] {
  const sanitized = sanitizePositionHistory(history ?? []);
  const current = cleanBoundedText(currentPosition, POSITION_HISTORY_LIMITS.positionMax);
  if (sanitized.length === 0) return [];

  const last = sanitized[sanitized.length - 1];
  if (current && (!last || !arePositionsEquivalent(last.position, current))) {
    return [...sanitized, { position: current, effectiveDate: '' }];
  }
  return sanitized;
}

export function getPreviousPositions(
  currentPosition: string,
  history?: readonly PositionHistoryEntry[],
): PositionHistoryEntry[] {
  const sanitized = sanitizePositionHistory(history ?? []);
  if (sanitized.length === 0) return [];

  const current = cleanBoundedText(currentPosition, POSITION_HISTORY_LIMITS.positionMax);
  if (!current) return sanitized.slice(0, -1);

  const last = sanitized[sanitized.length - 1];
  if (arePositionsEquivalent(last.position, current)) {
    return sanitized.slice(0, -1);
  }
  return sanitized.filter((entry) => !arePositionsEquivalent(entry.position, current));
}

export function formatPositionHistoryEntryLabel(
  entry: PositionHistoryEntry,
  options?: { yearOnly?: boolean },
): string {
  const datePart = options?.yearOnly
    ? extractPositionHistoryYear(entry.effectiveDate) || entry.effectiveDate
    : entry.effectiveDate;
  return datePart ? `${entry.position} (${datePart})` : entry.position;
}

export function formatPreviousPositionsShort(
  currentPosition: string,
  history?: readonly PositionHistoryEntry[],
): string {
  const previous = getPreviousPositions(currentPosition, history);
  if (previous.length === 0) return '';
  const mostRecentPrev = previous[previous.length - 1];
  const base = `Formerly ${formatPositionHistoryEntryLabel(mostRecentPrev, { yearOnly: true })}`;
  if (previous.length === 1) return base;
  return `${base} (+${previous.length - 1} earlier)`;
}

export function formatPreviousPositionsFull(
  currentPosition: string,
  history?: readonly PositionHistoryEntry[],
): string {
  const previous = getPreviousPositions(currentPosition, history);
  if (previous.length === 0) return '';
  return previous.map((entry) => formatPositionHistoryEntryLabel(entry)).join(', ');
}

export interface PositionTransition {
  year: string;
  fromPosition: string;
  toPosition: string;
  effectiveDate: string;
  cardNumber?: string;
}

export function getPositionTransitionsByYear(
  currentPosition: string,
  history?: readonly PositionHistoryEntry[],
): Record<string, PositionTransition[]> {
  const timeline = getResolvedPositionTimeline(currentPosition, history);
  const byYear: Record<string, PositionTransition[]> = {};

  for (let i = 1; i < timeline.length; i += 1) {
    const prev = timeline[i - 1];
    const curr = timeline[i];
    if (arePositionsEquivalent(prev.position, curr.position)) continue;
    const year = extractPositionHistoryYear(curr.effectiveDate);
    if (!year) continue;
    if (!byYear[year]) byYear[year] = [];
    byYear[year].push({
      year,
      fromPosition: prev.position,
      toPosition: curr.position,
      effectiveDate: curr.effectiveDate,
      ...(curr.cardNumber ? { cardNumber: curr.cardNumber } : {}),
    });
  }

  return byYear;
}

function tokenizeName(raw: string): string[] {
  return raw
    .toUpperCase()
    .replace(/[,./()]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);
}

/**
 * Prefers a later scanned name when it represents the same person with added
 * detail such as a middle initial (e.g. "POLICIOS, Eden Charity" ->
 * "Policios, Eden Charity M.").
 */
export function pickFullerMatchingName(existingName: string, candidateName: string): string {
  const existing = existingName.trim();
  const candidate = candidateName.trim();
  if (!existing) return candidate;
  if (!candidate) return existing;

  const existingTokens = tokenizeName(existing);
  const candidateTokens = tokenizeName(candidate);
  if (existingTokens.length < 2 || candidateTokens.length <= existingTokens.length) {
    return existing;
  }

  if (existingTokens[0] !== candidateTokens[0]) {
    return existing;
  }

  const candidateSet = new Set(candidateTokens);
  const allExistingCovered = existingTokens
    .filter((token) => token.length >= 2)
    .every((token) => candidateSet.has(token));

  return allExistingCovered ? candidate : existing;
}

export function reconcileFormPositionHistory(params: {
  currentPosition: string;
  originalPosition?: string;
  originalEntranceToDuty?: string;
  originalCardNumber?: string;
  history: readonly PositionHistoryEntry[];
  preserveOriginalAsPrevious: boolean;
  newPositionEffectiveDate?: string;
  currentCardNumber?: string;
}): PositionHistoryEntry[] {
  const current = cleanBoundedText(params.currentPosition, POSITION_HISTORY_LIMITS.positionMax).toUpperCase();
  const original = cleanBoundedText(
    params.originalPosition ?? '',
    POSITION_HISTORY_LIMITS.positionMax,
  ).toUpperCase();
  const cleanedHistory = sanitizePositionHistory(params.history, { uppercasePositions: true });
  const positionChanged = Boolean(original && current && !arePositionsEquivalent(original, current));

  if (cleanedHistory.length === 0) {
    if (positionChanged && params.preserveOriginalAsPrevious) {
      const prevCard = cleanBoundedText(
        params.originalCardNumber ?? '',
        POSITION_HISTORY_LIMITS.cardNumberMax,
      );
      const nextCard = cleanBoundedText(
        params.currentCardNumber ?? '',
        POSITION_HISTORY_LIMITS.cardNumberMax,
      );
      return sanitizePositionHistory(
        [
          {
            position: original,
            effectiveDate: cleanBoundedText(
              params.originalEntranceToDuty ?? '',
              POSITION_HISTORY_LIMITS.effectiveDateMax,
            ),
            ...(prevCard ? { cardNumber: prevCard } : {}),
          },
          {
            position: current,
            effectiveDate: cleanBoundedText(
              params.newPositionEffectiveDate ?? '',
              POSITION_HISTORY_LIMITS.effectiveDateMax,
            ),
            ...(nextCard && nextCard !== prevCard ? { cardNumber: nextCard } : {}),
          },
        ],
        { uppercasePositions: true },
      );
    }
    return [];
  }

  let next = [...cleanedHistory];

  if (positionChanged && params.preserveOriginalAsPrevious) {
    const hasOriginal = next.some((entry) => arePositionsEquivalent(entry.position, original));
    if (!hasOriginal) {
      const prevCard = cleanBoundedText(
        params.originalCardNumber ?? '',
        POSITION_HISTORY_LIMITS.cardNumberMax,
      );
      next.push({
        position: original,
        effectiveDate: cleanBoundedText(
          params.originalEntranceToDuty ?? '',
          POSITION_HISTORY_LIMITS.effectiveDateMax,
        ),
        ...(prevCard ? { cardNumber: prevCard } : {}),
      });
    }
  }

  if (current) {
    const last = next[next.length - 1];
    if (!last || !arePositionsEquivalent(last.position, current)) {
      const nextCard = cleanBoundedText(
        params.currentCardNumber ?? '',
        POSITION_HISTORY_LIMITS.cardNumberMax,
      );
      next.push({
        position: current,
        effectiveDate: cleanBoundedText(
          params.newPositionEffectiveDate ?? '',
          POSITION_HISTORY_LIMITS.effectiveDateMax,
        ),
        ...(nextCard && nextCard !== last?.cardNumber ? { cardNumber: nextCard } : {}),
      });
    } else if (positionChanged && params.newPositionEffectiveDate?.trim() && !last.effectiveDate) {
      last.effectiveDate = cleanBoundedText(
        params.newPositionEffectiveDate,
        POSITION_HISTORY_LIMITS.effectiveDateMax,
      );
    }
  }

  return sanitizePositionHistory(next, { uppercasePositions: true });
}
