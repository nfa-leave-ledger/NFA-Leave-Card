import type { Employee, EmployeeSectionCode } from '../types/leave';
import { sortEmployeesAlphabetically } from './leaveCalculator';
import { isValidFirestoreId, sanitizeFirestoreId } from './firestorePayloads';
import { normalizeSectionCode } from './sections';

export const ROSTER_SYNC_VERSION = 4;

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

/**
 * Returns true when a card number already uses an alphanumeric system code (e.g. "A-24").
 */
export function isAlphaCardNumber(value: string | null | undefined): boolean {
  const trimmed = (value ?? '').trim();
  return /[A-Za-z]/.test(trimmed) && /\d/.test(trimmed);
}

/**
 * Protects assigned alphanumeric card numbers (e.g. "A-24") from being overwritten by
 * physical paper sheet numbers ("1", "3", "5") during scanning or appending.
 * - Existing alpha card numbers are always preserved.
 * - New cards default to `fallbackAlphaCard` when scanned value is blank or purely numeric.
 */
export function resolvePreservedCardNumber(params: {
  existingCardNumber?: string | null;
  scannedCardNumber?: string | null;
  fallbackAlphaCard?: string | null;
}): string {
  const existing = (params.existingCardNumber ?? '').trim();
  const scanned = (params.scannedCardNumber ?? '').trim();
  const fallback = (params.fallbackAlphaCard ?? '').trim();

  if (existing && isAlphaCardNumber(existing)) {
    return existing;
  }
  if (scanned && isAlphaCardNumber(scanned)) {
    return scanned;
  }
  if (fallback) {
    return fallback;
  }
  return existing || scanned;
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
  name?: string;
}

export interface PlannedRosterCreate {
  id: string;
  employee: Employee;
}

export interface DuplicateEmployeeGroup {
  matchKey: string;
  canonicalName?: string;
  canonicalCardNumber?: string;
  canonicalSection?: Exclude<EmployeeSectionCode, ''>;
  docs: ExistingEmployeeRecordRef[];
}

export interface PlannedDuplicateCleanup {
  keepId: string;
  deleteIds: string[];
  updateName?: string;
  updateCardNumber?: string;
  updateSection?: Exclude<EmployeeSectionCode, ''>;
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

/**
 * Extracts a surname + initial fingerprint (e.g. "TORTOGO|O|L") so abbreviated
 * names like "TORTOGO, O. L." match "TORTOGO, ORLEN L." cleanly.
 */
function buildInitialsSignature(name: string | null | undefined): string {
  const raw = (name ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .trim();
  if (!raw.includes(',')) return '';
  const [surnamePart, restPart] = raw.split(',', 2);
  const surname = surnamePart.replace(/[^A-Z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
  const tokens = restPart
    .replace(/[.,]/g, ' ')
    .split(/\s+/)
    .map((t) => t.trim())
    .filter(Boolean);
  if (!surname || tokens.length === 0) return '';
  const firstInitial = tokens[0][0] ?? '';
  const middleInitial = tokens.length > 1 ? (tokens[tokens.length - 1][0] ?? '') : '';
  return `${surname}|${firstInitial}|${middleInitial}`;
}

function isMatchingRosterDoc(
  docItem: ExistingEmployeeRecordRef,
  rosterEmp: Employee,
): boolean {
  const docName = typeof docItem.data.name === 'string' ? docItem.data.name : '';
  const docKey = normalizeEmployeeMatchKey(docName);
  const rosterKey = normalizeEmployeeMatchKey(rosterEmp.name);
  if (docKey && rosterKey && docKey === rosterKey) return true;

  // Match abbreviated forms like "TORTOGO, O. L." to roster "TORTOGO, ORLEN L."
  const docSig = buildInitialsSignature(docName);
  const rosterSig = buildInitialsSignature(rosterEmp.name);
  if (
    docSig &&
    rosterSig &&
    docSig === rosterSig &&
    (docItem.id === rosterEmp.id || docItem.id.startsWith(`${rosterEmp.id}-`))
  ) {
    return true;
  }

  return false;
}

export function findDuplicateEmployeeGroups(
  existingDocs: ExistingEmployeeRecordRef[],
  rosterEmployees: Employee[],
): DuplicateEmployeeGroup[] {
  const assigned = new Set<string>();
  const groups: DuplicateEmployeeGroup[] = [];

  // First group by official roster entries (catches both exact matches and abbreviated initials like "TORTOGO, O. L.")
  for (const rosterEmp of rosterEmployees) {
    const matched = existingDocs.filter(
      (docItem) => !assigned.has(docItem.id) && isMatchingRosterDoc(docItem, rosterEmp),
    );
    if (matched.length > 1) {
      for (const m of matched) assigned.add(m.id);
      const targetSection = normalizeSectionCode(rosterEmp.section);
      groups.push({
        matchKey: normalizeEmployeeMatchKey(rosterEmp.name),
        canonicalName: rosterEmp.name,
        canonicalCardNumber: rosterEmp.cardNumber.trim(),
        ...(targetSection ? { canonicalSection: targetSection } : {}),
        docs: matched,
      });
    }
  }

  // Next group any remaining non-roster duplicates by exact normalized name
  const remainingByKey = new Map<string, ExistingEmployeeRecordRef[]>();
  for (const docItem of existingDocs) {
    if (assigned.has(docItem.id)) continue;
    const key = normalizeEmployeeMatchKey(
      typeof docItem.data.name === 'string' ? docItem.data.name : '',
    );
    if (!key) continue;
    const list = remainingByKey.get(key) ?? [];
    list.push(docItem);
    remainingByKey.set(key, list);
  }
  for (const [matchKey, docs] of remainingByKey.entries()) {
    if (docs.length > 1) {
      groups.push({ matchKey, docs });
    }
  }

  return groups;
}

function getMetadataRichnessScore(data: Record<string, unknown>, rosterName?: string): number {
  let score = 0;
  const pos = String(data.position ?? '').trim().toLowerCase();
  if (pos && pos !== 'staff') score += 4;
  if (String(data.civilStatus ?? '').trim()) score += 2;
  if (String(data.entranceToDuty ?? '').trim()) score += 2;
  if (String(data.employeeEmail ?? '').trim()) score += 2;
  if (rosterName && normalizeEmployeeMatchKey(String(data.name ?? '')) === normalizeEmployeeMatchKey(rosterName)) {
    score += 1;
  }
  return score;
}

export function planRosterDeduplication(
  groups: DuplicateEmployeeGroup[],
  entryCountsById: Record<string, number>,
): PlannedDuplicateCleanup[] {
  const plans: PlannedDuplicateCleanup[] = [];

  for (const group of groups) {
    if (group.docs.length < 2) continue;

    const ranked = [...group.docs].sort((a, b) => {
      const countA = entryCountsById[a.id] ?? 0;
      const countB = entryCountsById[b.id] ?? 0;
      if (countA !== countB) return countB - countA;

      const richA = getMetadataRichnessScore(a.data, group.canonicalName);
      const richB = getMetadataRichnessScore(b.data, group.canonicalName);
      if (richA !== richB) return richB - richA;

      return a.id.localeCompare(b.id);
    });

    const keeper = ranked[0];
    const deleteIds = ranked.slice(1).map((d) => d.id);

    const existingName = String(keeper.data.name ?? '').trim();
    const existingCard = String(keeper.data.cardNumber ?? '').trim();
    const existingSection = normalizeSectionCode(
      typeof keeper.data.section === 'string' ? keeper.data.section : '',
      typeof keeper.data.directorateOffice === 'string' ? keeper.data.directorateOffice : '',
    );

    const updateName =
      group.canonicalName &&
      normalizeEmployeeMatchKey(existingName) !== normalizeEmployeeMatchKey(group.canonicalName)
        ? group.canonicalName
        : undefined;
    const updateCardNumber =
      group.canonicalCardNumber && existingCard !== group.canonicalCardNumber
        ? group.canonicalCardNumber
        : undefined;
    const updateSection =
      group.canonicalSection && !existingSection ? group.canonicalSection : undefined;

    plans.push({
      keepId: keeper.id,
      deleteIds,
      ...(updateName ? { updateName } : {}),
      ...(updateCardNumber ? { updateCardNumber } : {}),
      ...(updateSection ? { updateSection } : {}),
    });
  }

  return plans;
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
  const usedIds = new Set<string>();
  const usedCardNumbers = new Set<string>();

  for (const docItem of existingDocs) {
    usedIds.add(docItem.id);
    const cardNo = String(docItem.data.cardNumber ?? '').trim();
    if (cardNo) {
      usedCardNumbers.add(cardNo);
    }
  }

  const matchedExistingByRosterId = new Map<string, ExistingEmployeeRecordRef>();
  for (const rosterEmp of rosterEmployees) {
    const existing = existingDocs.find((docItem) => isMatchingRosterDoc(docItem, rosterEmp));
    if (!existing) continue;
    matchedExistingByRosterId.set(rosterEmp.id, existing);
    const existingCardNumber = String(existing.data.cardNumber ?? '').trim();
    const targetCardNumber = rosterEmp.cardNumber.trim();
    if (shouldUpgradeCardNumber(existingCardNumber, targetCardNumber)) {
      usedCardNumbers.add(targetCardNumber);
    }
  }

  const updates: PlannedRosterSectionUpdate[] = [];
  const creates: PlannedRosterCreate[] = [];

  for (const rosterEmp of rosterEmployees) {
    const targetSection = normalizeSectionCode(rosterEmp.section);
    const targetCardNumber = rosterEmp.cardNumber.trim();
    const existing = matchedExistingByRosterId.get(rosterEmp.id);

    if (existing) {
      const existingSection = normalizeSectionCode(
        typeof existing.data.section === 'string' ? existing.data.section : '',
        typeof existing.data.directorateOffice === 'string' ? existing.data.directorateOffice : '',
      );
      const existingCardNumber = String(existing.data.cardNumber ?? '').trim();
      const existingName = String(existing.data.name ?? '').trim();
      const nextSection = !existingSection && targetSection ? targetSection : undefined;
      const nextCardNumber = shouldUpgradeCardNumber(existingCardNumber, targetCardNumber)
        ? targetCardNumber
        : undefined;
      const nextName =
        normalizeEmployeeMatchKey(existingName) !== normalizeEmployeeMatchKey(rosterEmp.name)
          ? rosterEmp.name
          : undefined;

      if (nextSection || nextCardNumber || nextName) {
        if (nextCardNumber) {
          usedCardNumbers.add(nextCardNumber);
        }
        updates.push({
          id: existing.id,
          data: existing.data,
          ...(nextSection ? { section: nextSection } : {}),
          ...(nextCardNumber ? { cardNumber: nextCardNumber } : {}),
          ...(nextName ? { name: nextName } : {}),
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
  const findRosterMatch = (emp: Employee): Employee | undefined =>
    rosterEmployees.find((rosterEmp) =>
      isMatchingRosterDoc(
        { id: emp.id, data: emp as unknown as Record<string, unknown> },
        rosterEmp,
      ),
    );

  // Deduplicate live docs by canonical roster key (or normalized name) keeping the richest record
  const dedupedLive = new Map<string, { emp: Employee; rosterMatch?: Employee }>();
  for (const emp of firestoreEmployees) {
    const rosterMatch = findRosterMatch(emp);
    const key = normalizeEmployeeMatchKey(rosterMatch ? rosterMatch.name : emp.name);
    const bucketKey = key || emp.id;
    const prev = dedupedLive.get(bucketKey);
    if (!prev) {
      dedupedLive.set(bucketKey, { emp, rosterMatch });
      continue;
    }
    const prevEntries = prev.emp.entries.length;
    const nextEntries = emp.entries.length;
    if (
      nextEntries > prevEntries ||
      (nextEntries === prevEntries &&
        getMetadataRichnessScore(emp as unknown as Record<string, unknown>, rosterMatch?.name) >
          getMetadataRichnessScore(prev.emp as unknown as Record<string, unknown>, rosterMatch?.name))
    ) {
      dedupedLive.set(bucketKey, { emp, rosterMatch: rosterMatch ?? prev.rosterMatch });
    }
  }

  const seenKeys = new Set<string>();
  const usedCardNumbers = new Set<string>();
  const merged: Employee[] = Array.from(dedupedLive.values()).map(({ emp, rosterMatch }) => {
    const canonicalName = rosterMatch?.name ?? emp.name;
    const key = normalizeEmployeeMatchKey(canonicalName);
    if (key) seenKeys.add(key);

    const existingSection = normalizeSectionCode(emp.section, emp.directorateOffice);
    const targetSection = rosterMatch ? normalizeSectionCode(rosterMatch.section) : '';
    const nextSection = !existingSection && targetSection ? targetSection : emp.section;
    const nextCardNumber =
      rosterMatch && shouldUpgradeCardNumber(emp.cardNumber, rosterMatch.cardNumber)
        ? rosterMatch.cardNumber.trim()
        : emp.cardNumber.trim();
    const nextName =
      rosterMatch && normalizeEmployeeMatchKey(emp.name) !== normalizeEmployeeMatchKey(rosterMatch.name)
        ? rosterMatch.name
        : emp.name;

    if (nextCardNumber) usedCardNumbers.add(nextCardNumber);

    if (nextSection !== emp.section || nextCardNumber !== emp.cardNumber || nextName !== emp.name) {
      return {
        ...emp,
        ...(nextName !== emp.name ? { name: nextName } : {}),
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
