import type { Employee, EmployeeSectionCode } from '../types/leave';
import { sortEmployeesAlphabetically } from './leaveCalculator';
import { isValidFirestoreId, sanitizeFirestoreId } from './firestorePayloads';
import { normalizeSectionCode } from './sections';

export const ROSTER_SYNC_VERSION = 1;

export interface ExistingEmployeeRecordRef {
  id: string;
  data: Record<string, unknown>;
}

export interface PlannedRosterSectionUpdate {
  id: string;
  data: Record<string, unknown>;
  section: Exclude<EmployeeSectionCode, ''>;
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
  while (usedCardNumbers.has(String(candidate))) {
    candidate += 1;
  }
  const resolved = String(candidate);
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
    const matchKey = normalizeEmployeeMatchKey(rosterEmp.name);
    const existing = matchKey ? existingByKey.get(matchKey) : undefined;

    if (existing) {
      const existingSection = normalizeSectionCode(
        typeof existing.data.section === 'string' ? existing.data.section : '',
        typeof existing.data.directorateOffice === 'string' ? existing.data.directorateOffice : '',
      );
      if (!existingSection && targetSection) {
        updates.push({
          id: existing.id,
          data: existing.data,
          section: targetSection,
        });
      }
      continue;
    }

    const allocatedId = allocateUniqueDocId(usedIds, rosterEmp.id);
    const allocatedCardNumber = allocateNextCardNumber(usedCardNumbers, rosterEmp.cardNumber);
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
  const rosterSectionByKey = new Map<string, EmployeeSectionCode>();
  for (const rosterEmp of rosterEmployees) {
    const key = normalizeEmployeeMatchKey(rosterEmp.name);
    if (key && rosterEmp.section) {
      rosterSectionByKey.set(key, rosterEmp.section);
    }
  }

  const seenKeys = new Set<string>();
  const usedCardNumbers = new Set<string>();
  const merged: Employee[] = firestoreEmployees.map((emp) => {
    const key = normalizeEmployeeMatchKey(emp.name);
    if (key) seenKeys.add(key);
    const cardNo = emp.cardNumber.trim();
    if (cardNo) usedCardNumbers.add(cardNo);

    const existingSection = normalizeSectionCode(emp.section, emp.directorateOffice);
    const rosterSection = key ? rosterSectionByKey.get(key) : undefined;
    if (!existingSection && rosterSection) {
      return {
        ...emp,
        section: rosterSection,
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
