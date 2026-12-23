import type { Employee, EmployeeSectionCode } from '../types/leave';
import { sortEmployeesAlphabetically } from './leaveCalculator';
import { isValidFirestoreId, sanitizeFirestoreId } from './firestorePayloads';
import { normalizeSectionCode } from './sections';

export const ROSTER_SYNC_VERSION = 2;

export function formatAlphaCardNumber(index: number): string {
  const safeIndex = Math.max(1, Math.floor(Number.isFinite(index) ? index : 1));
  return `A-${String(safeIndex).padStart(2, '0')}`;
}

export function getNextAlphaCardNumber(
  employees: ReadonlyArray<{ cardNumber?: string }>,
): string {
  let maxNum = 0;
  for (const emp of employees) {
    const raw = (emp.cardNumber ?? '').trim();
    const alphaMatch = /^A-(\d+)$/i.exec(raw);
    if (alphaMatch) {
      const parsed = Number.parseInt(alphaMatch[1], 10);
      if (Number.isFinite(parsed) && parsed > maxNum) {
        maxNum = parsed;
      }
      continue;
    }
    if (/^\d+$/.test(raw)) {
      const parsed = Number.parseInt(raw, 10);
      if (Number.isFinite(parsed) && parsed > maxNum) {
        maxNum = parsed;
      }
    }
  }
  return formatAlphaCardNumber(maxNum + 1);
}

function shouldUpgradeCardNumber(existingCard: string, targetCard: string): boolean {
  const trimmedTarget = targetCard.trim();
  if (!trimmedTarget) return false;
  const trimmedExisting = existingCard.trim();
  if (trimmedExisting === trimmedTarget) return false;
  // Upgrade empty or legacy purely-numeric card numbers (e.g. "1".."36") to alphanumeric "A-01".."A-36"
  return trimmedExisting === '' || /^\d+$/.test(trimmedExisting);
}

export interface ExistingEmployeeRecordRef {
  id: string;
  data: Record<string, unknown>;
}

export interface PlannedRosterSectionUpdate {
  id: string;
  data: Record<string, unknown>;
  section?: Exclude<EmployeeSectionCode, ''>;
  cardNumber?: string;
}

export interface PlannedRosterCreate {
  id: string;
  employee: Employee;
}

export interface RosterSyncPlan {
  updates: PlannedRosterSectionUpdate[];
  creates: PlannedRosterCreate[];
}

export function normalizeEmployeeMatchKey(name: string | null | undefined): string {
  return (name ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[.,]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function allocateNextCardNumber(usedCardNumbers: Set<string>, preferred: string): string {
  const trimmedPreferred = preferred.trim();
  if (trimmedPreferred && !usedCardNumbers.has(trimmedPreferred)) {
    usedCardNumbers.add(trimmedPreferred);
    return trimmedPreferred;
  }
  let candidate = 1;
  while (usedCardNumbers.has(formatAlphaCardNumber(candidate))) {
    candidate += 1;
  }
  const resolved = formatAlphaCardNumber(candidate);
  usedCardNumbers.add(resolved);
  return resolved;
}

function allocateUniqueDocId(usedIds: Set<string>, preferredId: string): string {
  const base = sanitizeFirestoreId(preferredId, 'emp');
  if (!usedIds.has(base) && isValidFirestoreId(base)) {
    usedIds.add(base);
    return base;
  }
  let suffix = 2;
  while (usedIds.has(`${base}-${suffix}`)) {
    suffix += 1;
  }
  const resolved = sanitizeFirestoreId(`${base}-${suffix}`, 'emp');
  usedIds.add(resolved);
  return resolved;
}

export function planRosterSyncOperations(
  existingDocs: ExistingEmployeeRecordRef[],
  rosterEmployees: Employee[],
): RosterSyncPlan {
  const existingByKey = new Map<string, ExistingEmployeeRecordRef>();
  const usedIds = new Set<string>();
  const usedCardNumbers = new Set<string>();

  for (const docItem of existingDocs) {
    usedIds.add(docItem.id);
    const cardNo = String(docItem.data.cardNumber ?? '').trim();
    if (cardNo) {
      usedCardNumbers.add(cardNo);
    }
    const nameKey = normalizeEmployeeMatchKey(
      typeof docItem.data.name === 'string' ? docItem.data.name : '',
    );
    if (nameKey && !existingByKey.has(nameKey)) {
      existingByKey.set(nameKey, docItem);
    }
  }

  const updates: PlannedRosterSectionUpdate[] = [];
  const creates: PlannedRosterCreate[] = [];

  for (const rosterEmp of rosterEmployees) {
    const targetSection = normalizeSectionCode(rosterEmp.section);
    const targetCardNumber = rosterEmp.cardNumber.trim();
    const matchKey = normalizeEmployeeMatchKey(rosterEmp.name);
    const existing = matchKey ? existingByKey.get(matchKey) : undefined;

    if (existing) {
      const existingSection = normalizeSectionCode(
        typeof existing.data.section === 'string' ? existing.data.section : '',
        typeof existing.data.directorateOffice === 'string' ? existing.data.directorateOffice : '',
      );
      const existingCardNumber = String(existing.data.cardNumber ?? '').trim();
      const nextSection = !existingSection && targetSection ? targetSection : undefined;
      const nextCardNumber = shouldUpgradeCardNumber(existingCardNumber, targetCardNumber)
        ? targetCardNumber
        : undefined;

      if (nextSection || nextCardNumber) {
        if (nextCardNumber) {
          usedCardNumbers.add(nextCardNumber);
        }
        updates.push({
          id: existing.id,
          data: existing.data,
          ...(nextSection ? { section: nextSection } : {}),
          ...(nextCardNumber ? { cardNumber: nextCardNumber } : {}),
        });
      }
      continue;
    }

    const allocatedId = allocateUniqueDocId(usedIds, rosterEmp.id);
    const allocatedCardNumber = allocateNextCardNumber(usedCardNumbers, targetCardNumber);
    creates.push({
      id: allocatedId,
      employee: {
        ...rosterEmp,
        id: allocatedId,
        cardNumber: allocatedCardNumber,
        section: targetSection,
      },
    });
  }

  return { updates, creates };
}

export function mergeEmployeesWithRosterFallback(
  firestoreEmployees: Employee[],
  rosterEmployees: Employee[],
): Employee[] {
  const rosterByKey = new Map<string, { section: EmployeeSectionCode; cardNumber: string }>();
  for (const rosterEmp of rosterEmployees) {
    const key = normalizeEmployeeMatchKey(rosterEmp.name);
    if (key) {
      rosterByKey.set(key, {
        section: rosterEmp.section ?? '',
        cardNumber: rosterEmp.cardNumber.trim(),
      });
    }
  }

  const seenKeys = new Set<string>();
  const usedCardNumbers = new Set<string>();
  const merged: Employee[] = firestoreEmployees.map((emp) => {
    const key = normalizeEmployeeMatchKey(emp.name);
    if (key) seenKeys.add(key);

    const existingSection = normalizeSectionCode(emp.section, emp.directorateOffice);
    const rosterMatch = key ? rosterByKey.get(key) : undefined;
    const nextSection = !existingSection && rosterMatch?.section ? rosterMatch.section : emp.section;
    const nextCardNumber =
      rosterMatch && shouldUpgradeCardNumber(emp.cardNumber, rosterMatch.cardNumber)
        ? rosterMatch.cardNumber
        : emp.cardNumber.trim();

    if (nextCardNumber) usedCardNumbers.add(nextCardNumber);

    if (nextSection !== emp.section || nextCardNumber !== emp.cardNumber) {
      return {
        ...emp,
        ...(nextSection !== emp.section ? { section: nextSection } : {}),
        ...(nextCardNumber !== emp.cardNumber ? { cardNumber: nextCardNumber } : {}),
      };
    }
    return emp;
  });

  for (const rosterEmp of rosterEmployees) {
    const key = normalizeEmployeeMatchKey(rosterEmp.name);
    if (key && seenKeys.has(key)) {
      continue;
    }
    const cardNumber = allocateNextCardNumber(usedCardNumbers, rosterEmp.cardNumber);
    merged.push({
      ...rosterEmp,
      cardNumber,
    });
  }

  return sortEmployeesAlphabetically(merged);
}
