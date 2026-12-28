import { updateProfile, type User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromCache,
  getDocs,
  getDocsFromCache,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
  type DocumentReference,
  type DocumentSnapshot,
  type Query,
  type QuerySnapshot,
} from 'firebase/firestore';
import { SEED_EMPLOYEES } from '../data/seedEmployees';
import type {
  AdminRecord,
  Employee,
  LeaveEntry,
  UserAccessRole,
  UserProfile,
} from '../types/leave';
import { OperationType, db, handleFirestoreError } from './firebase';
import { matchEmployeesByName } from './employeeNameAuth';
import {
  type EmployeeInputPayload,
  type EntryInputPayload,
  type LeaveCardImportProgress,
  BLUEPRINT_LIMITS,
  IMPORT_BATCH_CHUNK_LIMIT,
  IMPORT_BATCH_MAX_CONCURRENCY,
  PRIMARY_ADMIN_EMAIL,
  buildAdminCreateFields,
  buildEmployeeCreateFields,
  buildEmployeeSelfEmailLinkFields,
  buildEmployeeUpdateFields,
  buildLeaveEntryCreateFields,
  buildLeaveEntryUpdateFields,
  buildPrimaryAdminConfigFields,
  buildUserAccountFields,
  buildUserProfileDirectoryFields,
  buildUserProfileUpdateFields,
  emailToAdminDocId,
  extractEntryLiteralFields,
  isValidEmailAddress,
  mapStoredDocsToAdmins,
  mapStoredDocsToEmployees,
  mapStoredUserAccount,
  maskEmailAddress,
  normalizeEmail,
  resolveUserAccessRole,
  runBoundedConcurrentTasks,
  sanitizeFirestoreId,
  sortLeaveEntriesChronologically,
  splitIntoBatches,
} from './firestorePayloads';
import {
  type FullCardImportMode,
  createScanBatchStamp,
  formatScanBatchEntryId,
} from './leaveCardScanner';
import {
  ROSTER_SYNC_VERSION,
  findDuplicateEmployeeGroups,
  mergeEmployeesWithRosterFallback,
  normalizeEmployeeMatchKey,
  planRosterDeduplication,
  planRosterSyncOperations,
  resolvePreservedCardNumber,
} from './rosterSync';
import {
  OFFLINE_STATE_CHANGED_EVENT,
  clearCachedAdminSession,
  formatOfflineActionError,
  incrementPendingOfflineWrites,
  isEffectiveOffline,
  isOfflineFirestoreError,
  loadCachedAdminSession,
  saveCachedAdminSession,
} from './offlineMode';
import { normalizeSectionCode } from './sections';

function createDocId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return sanitizeFirestoreId(`${prefix}-${crypto.randomUUID()}`, prefix);
  }
  return sanitizeFirestoreId(
    `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    prefix,
  );
}

export async function getDocOfflineSafe<T = DocumentData>(
  ref: DocumentReference<T>,
): Promise<DocumentSnapshot<T>> {
  if (isEffectiveOffline()) {
    return getDocFromCache(ref);
  }
  try {
    return await getDoc(ref);
  } catch (error) {
    if (isOfflineFirestoreError(error)) {
      return getDocFromCache(ref);
    }
    throw error;
  }
}

export async function getDocsOfflineSafe<T = DocumentData>(
  q: Query<T>,
): Promise<QuerySnapshot<T>> {
  if (isEffectiveOffline()) {
    return getDocsFromCache(q);
  }
  try {
    return await getDocs(q);
  } catch (error) {
    if (isOfflineFirestoreError(error)) {
      return getDocsFromCache(q);
    }
    throw error;
  }
}

export async function executeFirestoreWrite(
  writePromise: Promise<void>,
  operationType: OperationType,
  path: string,
  options?: { countAsPending?: boolean },
): Promise<void> {
  const shouldCount = options?.countAsPending !== false;
  const markQueued = () => {
    if (shouldCount) {
      incrementPendingOfflineWrites(1);
    }
    void writePromise.catch((error) => {
      console.warn(`Queued offline Firestore write (${operationType} ${path}):`, error);
    });
  };

  if (isEffectiveOffline()) {
    markQueued();
    return;
  }

  let offlineResolve: (() => void) | null = null;
  const onOffline = () => {
    if (isEffectiveOffline()) {
      offlineResolve?.();
    }
  };

  const offlinePromise = new Promise<'offline'>((resolve) => {
    offlineResolve = () => resolve('offline');
    if (typeof window !== 'undefined') {
      window.addEventListener('offline', onOffline);
      window.addEventListener(OFFLINE_STATE_CHANGED_EVENT, onOffline);
    }
  });

  try {
    const outcome = await Promise.race([
      writePromise.then(() => 'synced' as const),
      offlinePromise,
    ]);
    if (outcome === 'offline') {
      markQueued();
    }
  } catch (error) {
    handleFirestoreError(error, operationType, path);
  } finally {
    if (typeof window !== 'undefined') {
      window.removeEventListener('offline', onOffline);
      window.removeEventListener(OFFLINE_STATE_CHANGED_EVENT, onOffline);
    }
  }
}

export async function syncUserAccountOnLogin(user: User): Promise<UserProfile> {
  const userPath = `users/${user.uid}`;
  const userRef = doc(db, 'users', user.uid);

  if (isEffectiveOffline()) {
    try {
      const cachedSnap = await getDocFromCache(userRef);
      return mapStoredUserAccount(
        user,
        cachedSnap.exists() ? (cachedSnap.data() as Record<string, unknown>) : null,
      );
    } catch {
      return mapStoredUserAccount(user);
    }
  }

  let existingSnap;
  try {
    existingSnap = await getDocOfflineSafe(userRef);
  } catch (error) {
    if (isEffectiveOffline() || isOfflineFirestoreError(error)) {
      return mapStoredUserAccount(user);
    }
    handleFirestoreError(error, OperationType.GET, userPath);
  }

  const profileFields = buildUserAccountFields({
    uid: user.uid,
    displayName: user.displayName,
    email: user.email,
    photoURL: user.photoURL,
  });

  if (!existingSnap.exists()) {
    await executeFirestoreWrite(
      setDoc(userRef, {
        ...profileFields,
        createdAt: serverTimestamp(),
        lastLoginAt: serverTimestamp(),
      }),
      OperationType.CREATE,
      userPath,
      { countAsPending: false },
    );
    const createdProfile = mapStoredUserAccount(user);
    await syncUserProfileDirectoryEntry(createdProfile);
    return createdProfile;
  }

  const storedData = existingSnap.data() as Record<string, unknown>;
  const storedDisplayName =
    typeof storedData.displayName === 'string'
      ? storedData.displayName.trim().slice(0, BLUEPRINT_LIMITS.user.displayNameMax)
      : '';
  // Preserve custom display name edited via Admin Settings when non-empty
  const effectiveDisplayName = storedDisplayName || profileFields.displayName;

  await executeFirestoreWrite(
    updateDoc(userRef, {
      displayName: effectiveDisplayName,
      email: profileFields.email,
      photoURL: profileFields.photoURL,
      lastLoginAt: serverTimestamp(),
    }),
    OperationType.UPDATE,
    userPath,
    { countAsPending: false },
  );
  const resolvedProfile = mapStoredUserAccount(user, {
    ...storedData,
    displayName: effectiveDisplayName,
    email: profileFields.email,
  });
  await syncUserProfileDirectoryEntry(resolvedProfile);
  return resolvedProfile;
}

async function syncUserProfileDirectoryEntry(profile: UserProfile): Promise<void> {
  if (isEffectiveOffline()) {
    return;
  }
  const normalizedEmail = normalizeEmail(profile.email);
  if (!isValidEmailAddress(normalizedEmail)) {
    return;
  }

  const profileId = emailToAdminDocId(normalizedEmail);
  const directoryPath = `userProfiles/${profileId}`;
  const directoryRef = doc(db, 'userProfiles', profileId);
  const fields = buildUserProfileDirectoryFields(profile);

  let existingDir = null;
  try {
    existingDir = await getDocOfflineSafe(directoryRef);
  } catch {
    return;
  }

  try {
    if (!existingDir.exists()) {
      await executeFirestoreWrite(
        setDoc(directoryRef, {
          ...fields,
          updatedAt: serverTimestamp(),
        }),
        OperationType.CREATE,
        directoryPath,
        { countAsPending: false },
      );
      return;
    }

    const existingUid = existingDir.data()?.uid;
    if (typeof existingUid === 'string' && existingUid && existingUid !== fields.uid) {
      return;
    }

    await executeFirestoreWrite(
      updateDoc(directoryRef, {
        displayName: fields.displayName,
        photoURL: fields.photoURL,
        customPhotoURL: fields.customPhotoURL,
        contactNumber: fields.contactNumber,
        updatedAt: serverTimestamp(),
      }),
      OperationType.UPDATE,
      directoryPath,
      { countAsPending: false },
    );
  } catch (error) {
    // Secondary profile directory mirror should not block sign-in or profile edits
    console.warn(`Skipped syncing ${directoryPath}:`, error);
  }
}

export async function fetchLinkedUserProfileByEmail(
  employeeEmail: string | undefined,
): Promise<UserProfile | null> {
  const normalizedEmail = normalizeEmail(employeeEmail);
  if (!isValidEmailAddress(normalizedEmail)) {
    return null;
  }

  const profileId = emailToAdminDocId(normalizedEmail);
  const directoryPath = `userProfiles/${profileId}`;
  try {
    const snap = await getDocOfflineSafe(doc(db, 'userProfiles', profileId));
    if (!snap.exists()) {
      return null;
    }
    const data = snap.data() as Record<string, unknown>;
    return mapStoredUserAccount(
      {
        uid: typeof data.uid === 'string' ? data.uid : profileId,
        displayName: typeof data.displayName === 'string' ? data.displayName : normalizedEmail,
        email: normalizedEmail,
        photoURL: typeof data.photoURL === 'string' ? data.photoURL : '',
      },
      data,
    );
  } catch (error) {
    if (isEffectiveOffline() || isOfflineFirestoreError(error)) {
      return null;
    }
    const rawMessage = error instanceof Error ? error.message : String(error);
    if (rawMessage.includes('Missing or insufficient permissions')) {
      return null;
    }
    handleFirestoreError(error, OperationType.GET, directoryPath);
  }
}

export async function fetchProfilesForEmails(
  emails: string[],
): Promise<Record<string, UserProfile | null>> {
  const uniqueEmails = Array.from(
    new Set(emails.map((email) => normalizeEmail(email)).filter((email) => isValidEmailAddress(email))),
  );
  if (uniqueEmails.length === 0) return {};

  const pairs = await Promise.all(
    uniqueEmails.map(async (email) => {
      try {
        const profile = await fetchLinkedUserProfileByEmail(email);
        return [email, profile] as const;
      } catch {
        return [email, null] as const;
      }
    }),
  );

  return Object.fromEntries(pairs);
}

export async function updateUserProfileInFirestore(
  user: User,
  input: {
    displayName?: string | null;
    customPhotoURL?: string | null;
    contactNumber?: string | null;
  },
): Promise<UserProfile> {
  const userPath = `users/${user.uid}`;
  const userRef = doc(db, 'users', user.uid);
  const sanitized = buildUserProfileUpdateFields(input);

  if (
    !isEffectiveOffline() &&
    sanitized.displayName &&
    sanitized.displayName !== (user.displayName ?? '').trim()
  ) {
    try {
      await updateProfile(user, { displayName: sanitized.displayName });
    } catch {
      // Ignore Firebase Auth display name update issues offline; Firestore holds canonical profile
    }
  }

  let existingSnap = null;
  try {
    existingSnap = await getDocOfflineSafe(userRef);
  } catch (error) {
    if (!isEffectiveOffline() && !isOfflineFirestoreError(error)) {
      handleFirestoreError(error, OperationType.GET, userPath);
    }
  }

  if (!existingSnap || !existingSnap.exists()) {
    const baseFields = buildUserAccountFields({
      uid: user.uid,
      displayName: sanitized.displayName ?? user.displayName,
      email: user.email,
      photoURL: user.photoURL,
    });
    await executeFirestoreWrite(
      setDoc(userRef, {
        ...baseFields,
        customPhotoURL: sanitized.customPhotoURL,
        contactNumber: sanitized.contactNumber,
        createdAt: serverTimestamp(),
        lastLoginAt: serverTimestamp(),
      }),
      OperationType.CREATE,
      userPath,
    );
    const createdProfile = mapStoredUserAccount(user, sanitized);
    await syncUserProfileDirectoryEntry(createdProfile);
    return createdProfile;
  }

  const updatePayload: Record<string, unknown> = {
    customPhotoURL: sanitized.customPhotoURL,
    contactNumber: sanitized.contactNumber,
    updatedAt: serverTimestamp(),
  };
  if (sanitized.displayName) {
    updatePayload.displayName = sanitized.displayName;
  }

  await executeFirestoreWrite(
    updateDoc(userRef, updatePayload),
    OperationType.UPDATE,
    userPath,
  );

  const normalizedEmail = normalizeEmail(user.email);
  const updatedProfile = mapStoredUserAccount(user, {
    ...(existingSnap.data() as Record<string, unknown>),
    ...(normalizedEmail ? { email: normalizedEmail } : {}),
    ...sanitized,
  });
  await syncUserProfileDirectoryEntry(updatedProfile);

  // If this user has an /admins/{emailKey} entry and changed displayName, sync it too
  if (sanitized.displayName && isValidEmailAddress(normalizedEmail)) {
    const adminId = emailToAdminDocId(normalizedEmail);
    const adminRef = doc(db, 'admins', adminId);
    try {
      const adminSnap = await getDocOfflineSafe(adminRef);
      if (adminSnap.exists()) {
        await executeFirestoreWrite(
          updateDoc(adminRef, {
            displayName: sanitized.displayName,
            updatedAt: serverTimestamp(),
          }),
          OperationType.UPDATE,
          `admins/${adminId}`,
          { countAsPending: false },
        );
      }
    } catch {
      // Non-admin or offline; safe to skip admin label sync
    }
  }

  return updatedProfile;
}

async function fetchActivePrimaryAdminEmail(fallbackEmail?: string): Promise<string> {
  const configPath = 'appConfig/primaryAdmin';
  try {
    const configSnap = await getDocOfflineSafe(doc(db, 'appConfig', 'primaryAdmin'));
    if (configSnap.exists()) {
      const configuredEmail = normalizeEmail(
        typeof configSnap.data()?.email === 'string' ? configSnap.data().email : '',
      );
      if (configuredEmail) return configuredEmail;
    }
    return PRIMARY_ADMIN_EMAIL;
  } catch (error) {
    if (isEffectiveOffline() || isOfflineFirestoreError(error)) {
      return fallbackEmail || PRIMARY_ADMIN_EMAIL;
    }
    handleFirestoreError(error, OperationType.GET, configPath);
  }
}

async function checkIsListedAdmin(email: string, uid?: string): Promise<boolean> {
  const normalized = normalizeEmail(email);
  if (!normalized) return false;

  const adminId = emailToAdminDocId(normalized);
  const adminPath = `admins/${adminId}`;
  let hadOfflineMiss = false;

  try {
    const snap = await getDocOfflineSafe(doc(db, 'admins', adminId));
    if (snap.exists()) {
      return true;
    }
  } catch (error) {
    if (isEffectiveOffline() || isOfflineFirestoreError(error)) {
      hadOfflineMiss = true;
    } else {
      handleFirestoreError(error, OperationType.GET, adminPath);
    }
  }

  // Fallback for active Primary Admin (either bootstrapped email or configured in /appConfig/primaryAdmin)
  try {
    const configSnap = await getDocOfflineSafe(doc(db, 'appConfig', 'primaryAdmin'));
    if (configSnap.exists()) {
      const configuredEmail = normalizeEmail(
        typeof configSnap.data()?.email === 'string' ? configSnap.data().email : '',
      );
      return configuredEmail === normalized;
    }
    return normalized === PRIMARY_ADMIN_EMAIL;
  } catch (error) {
    if (isEffectiveOffline() || isOfflineFirestoreError(error)) {
      hadOfflineMiss = true;
    } else {
      // Non-admins receive PERMISSION_DENIED on /appConfig/primaryAdmin
      return false;
    }
  }

  if (hadOfflineMiss) {
    // Firestore security rules still enforce real admin authorization on every sync.
    const cachedSession = loadCachedAdminSession(uid, normalized);
    if (cachedSession?.isAdmin) {
      return true;
    }
    return normalized === PRIMARY_ADMIN_EMAIL;
  }

  return false;
}

async function fetchEntriesForEmployees(
  employeeDocs: Array<{ id: string; data: Record<string, unknown> }>,
): Promise<Employee[]> {
  const entriesEntries = await Promise.all(
    employeeDocs.map(async ({ id }) => {
      const entriesPath = `employees/${id}/entries`;
      try {
        const entriesQuery = query(collection(db, 'employees', id, 'entries'), limit(1500));
        const entriesSnap = await getDocsOfflineSafe(entriesQuery);
        return [
          id,
          entriesSnap.docs.map((entrySnap) => ({
            id: entrySnap.id,
            data: entrySnap.data() as Record<string, unknown>,
          })),
        ] as const;
      } catch (error) {
        if (isEffectiveOffline() || isOfflineFirestoreError(error)) {
          return [id, []] as const;
        }
        handleFirestoreError(error, OperationType.LIST, entriesPath);
      }
    }),
  );

  const entriesByEmployeeId = Object.fromEntries(entriesEntries);
  return mapStoredDocsToEmployees(employeeDocs, entriesByEmployeeId);
}

async function migrateLegacyUserEmployeesIfAny(adminUid: string): Promise<Employee[]> {
  const legacyPath = `users/${adminUid}/employees`;
  let legacyEmpSnap;
  try {
    const legacyQuery = query(
      collection(db, 'users', adminUid, 'employees'),
      where('ownerId', '==', adminUid),
      limit(100),
    );
    legacyEmpSnap = await getDocs(legacyQuery);
  } catch {
    return [];
  }

  if (legacyEmpSnap.empty) {
    return [];
  }

  const batch = writeBatch(db);
  for (const empDoc of legacyEmpSnap.docs) {
    const empData = empDoc.data() as Record<string, unknown>;
    const newEmpRef = doc(db, 'employees', empDoc.id);
    const empPayload = buildEmployeeCreateFields(adminUid, {
      cardNumber: String(empData.cardNumber ?? ''),
      name: String(empData.name ?? ''),
      employeeEmail: '',
      position: String(empData.position ?? ''),
      employmentStatus: String(empData.employmentStatus ?? ''),
      civilStatus: String(empData.civilStatus ?? ''),
      entranceToDuty: String(empData.entranceToDuty ?? ''),
      directorateOffice: String(empData.directorateOffice ?? ''),
      initialVlBalance: Number(empData.initialVlBalance ?? 0),
      initialSlBalance: Number(empData.initialSlBalance ?? 0),
    });

    batch.set(newEmpRef, {
      ...empPayload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    try {
      const legacyEntriesSnap = await getDocs(
        query(
          collection(db, 'users', adminUid, 'employees', empDoc.id, 'entries'),
          where('ownerId', '==', adminUid),
          limit(500),
        ),
      );
      for (const entryDoc of legacyEntriesSnap.docs) {
        const entryData = entryDoc.data() as Record<string, unknown>;
        const newEntryRef = doc(db, 'employees', empDoc.id, 'entries', entryDoc.id);
        const entryPayload = buildLeaveEntryCreateFields(adminUid, empDoc.id, {
          year: String(entryData.year ?? ''),
          period: String(entryData.period ?? ''),
          particulars: String(entryData.particulars ?? ''),
          vl: {
            earned: Number(entryData.vlEarned ?? 0),
            deduction: Number(entryData.vlDeduction ?? 0),
          },
          sl: {
            earned: Number(entryData.slEarned ?? 0),
            deduction: Number(entryData.slDeduction ?? 0),
          },
        });
        batch.set(newEntryRef, {
          ...entryPayload,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        batch.delete(entryDoc.ref);
      }
    } catch {
      // Skip legacy entry fetch errors gracefully
    }

    batch.delete(empDoc.ref);
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, legacyPath);
  }

  const empSnap = await getDocs(query(collection(db, 'employees'), limit(100)));
  const employeeDocs = empSnap.docs.map((docSnap) => ({
    id: docSnap.id,
    data: docSnap.data() as Record<string, unknown>,
  }));
  return fetchEntriesForEmployees(employeeDocs);
}

async function getRosterSyncStatusInFirestore(): Promise<{
  exists: boolean;
  upToDate: boolean;
}> {
  try {
    const snap = await getDocOfflineSafe(doc(db, 'appConfig', 'rosterSync'));
    if (!snap.exists()) {
      return { exists: false, upToDate: false };
    }
    const version = Number(snap.data()?.version ?? 0);
    return {
      exists: true,
      upToDate: Number.isFinite(version) && version >= ROSTER_SYNC_VERSION,
    };
  } catch {
    return { exists: false, upToDate: false };
  }
}

async function syncOfficialRosterIfNeeded(
  adminUid: string,
  existingEmployeeDocs: Array<{ id: string; data: Record<string, unknown> }>,
): Promise<Array<{ id: string; data: Record<string, unknown> }>> {
  if (isEffectiveOffline()) {
    return existingEmployeeDocs;
  }

  const status = await getRosterSyncStatusInFirestore();
  if (status.upToDate) {
    return existingEmployeeDocs;
  }

  const safeUid = sanitizeFirestoreId(adminUid, 'admin');

  // Step 1: Deduplicate any duplicate employee docs in Firestore (keeping the record with the most leave entries)
  const dupGroups = findDuplicateEmployeeGroups(existingEmployeeDocs, SEED_EMPLOYEES);
  let workingDocs = existingEmployeeDocs;
  if (dupGroups.length > 0) {
    const entryCountsById: Record<string, number> = {};
    const entryRefsById: Record<string, Array<ReturnType<typeof doc>>> = {};
    try {
      await Promise.all(
        dupGroups.flatMap((group) =>
          group.docs.map(async (docItem) => {
            const entriesSnap = await getDocsOfflineSafe(
              query(collection(db, 'employees', docItem.id, 'entries'), limit(1500)),
            );
            entryCountsById[docItem.id] = entriesSnap.size;
            entryRefsById[docItem.id] = entriesSnap.docs.map((d) =>
              doc(db, 'employees', docItem.id, 'entries', d.id),
            );
          }),
        ),
      );
    } catch (error) {
      console.warn('Skipped duplicate employee cleanup because entry counts could not be verified:', error);
      return existingEmployeeDocs;
    }

    const cleanupPlans = planRosterDeduplication(dupGroups, entryCountsById);
    const deletedIds = new Set<string>();

    // Delete duplicate subcollection entries first (rules verify parent doc exists during entry delete)
    for (const cleanup of cleanupPlans) {
      for (const delId of cleanup.deleteIds) {
        const refs = entryRefsById[delId] ?? [];
        for (const chunk of splitIntoBatches(refs, 400)) {
          const entryDelBatch = writeBatch(db);
          for (const ref of chunk) {
            entryDelBatch.delete(ref);
          }
          await executeFirestoreWrite(entryDelBatch.commit(), OperationType.DELETE, `employees/${delId}/entries`, {
            countAsPending: false,
          });
        }
        deletedIds.add(delId);
      }
    }

    // Apply keeper updates and remove duplicate parent employee docs
    const dupBatch = writeBatch(db);
    for (const cleanup of cleanupPlans) {
      if (cleanup.updateName || cleanup.updateCardNumber || cleanup.updateSection) {
        const keeperFields: Record<string, unknown> = {
          updatedByUid: safeUid,
          updatedAt: serverTimestamp(),
        };
        if (cleanup.updateName) keeperFields.name = cleanup.updateName;
        if (cleanup.updateCardNumber) keeperFields.cardNumber = cleanup.updateCardNumber;
        if (cleanup.updateSection) keeperFields.section = cleanup.updateSection;
        dupBatch.update(doc(db, 'employees', cleanup.keepId), keeperFields);
      }
      for (const delId of cleanup.deleteIds) {
        dupBatch.delete(doc(db, 'employees', delId));
      }
    }
    await executeFirestoreWrite(dupBatch.commit(), OperationType.WRITE, 'employees', {
      countAsPending: false,
    });

    workingDocs = existingEmployeeDocs
      .filter((d) => !deletedIds.has(d.id))
      .map((d) => {
        const match = cleanupPlans.find((c) => c.keepId === d.id);
        if (!match) return d;
        return {
          ...d,
          data: {
            ...d.data,
            ...(match.updateName ? { name: match.updateName } : {}),
            ...(match.updateCardNumber ? { cardNumber: match.updateCardNumber } : {}),
            ...(match.updateSection ? { section: match.updateSection } : {}),
          },
        };
      });
  }

  const plan = planRosterSyncOperations(workingDocs, SEED_EMPLOYEES);
  const batch = writeBatch(db);

  for (const updatePlan of plan.updates) {
    const fields: Record<string, unknown> = {
      updatedByUid: safeUid,
      updatedAt: serverTimestamp(),
    };
    if (updatePlan.section) {
      fields.section = updatePlan.section;
    }
    if (updatePlan.cardNumber) {
      fields.cardNumber = updatePlan.cardNumber;
    }
    if (updatePlan.name) {
      fields.name = updatePlan.name;
    }
    batch.update(doc(db, 'employees', updatePlan.id), fields);
  }

  for (const createPlan of plan.creates) {
    const empRef = doc(db, 'employees', createPlan.id);
    const empPayload = buildEmployeeCreateFields(adminUid, {
      cardNumber: createPlan.employee.cardNumber,
      name: createPlan.employee.name,
      employeeEmail: createPlan.employee.employeeEmail ?? '',
      position: createPlan.employee.position,
      employmentStatus: createPlan.employee.employmentStatus,
      civilStatus: createPlan.employee.civilStatus,
      entranceToDuty: createPlan.employee.entranceToDuty,
      directorateOffice: createPlan.employee.directorateOffice,
      section: createPlan.employee.section,
      initialVlBalance: createPlan.employee.initialVlBalance,
      initialSlBalance: createPlan.employee.initialSlBalance,
    });

    batch.set(empRef, {
      ...empPayload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    for (const seedEntry of createPlan.employee.entries) {
      const safeEntryId = sanitizeFirestoreId(seedEntry.id, 'entry');
      const entryRef = doc(db, 'employees', createPlan.id, 'entries', safeEntryId);
      const entryPayload = buildLeaveEntryCreateFields(adminUid, createPlan.id, {
        year: seedEntry.year,
        period: seedEntry.period,
        particulars: seedEntry.particulars,
        vl: seedEntry.vl,
        sl: seedEntry.sl,
      });
      batch.set(entryRef, {
        ...entryPayload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  }

  const rosterSyncRef = doc(db, 'appConfig', 'rosterSync');
  const syncPayload = {
    version: ROSTER_SYNC_VERSION,
    syncedCount: SEED_EMPLOYEES.length,
    updatedAt: serverTimestamp(),
  };
  if (status.exists) {
    batch.update(rosterSyncRef, syncPayload);
  } else {
    batch.set(rosterSyncRef, syncPayload);
  }

  await executeFirestoreWrite(batch.commit(), OperationType.WRITE, 'employees', {
    countAsPending: false,
  });

  try {
    const refreshedSnap = await getDocsOfflineSafe(query(collection(db, 'employees'), limit(100)));
    return refreshedSnap.docs.map((docSnap) => ({
      id: docSnap.id,
      data: docSnap.data() as Record<string, unknown>,
    }));
  } catch {
    return existingEmployeeDocs;
  }
}

export async function loadSessionAccessAndEmployees(user: User): Promise<{
  role: UserAccessRole;
  employees: Employee[];
  admins: AdminRecord[];
}> {
  const email = normalizeEmail(user.email);
  const isAdmin = await checkIsListedAdmin(email, user.uid);

  if (isAdmin) {
    let empSnap;
    try {
      empSnap = await getDocsOfflineSafe(query(collection(db, 'employees'), limit(100)));
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, 'employees');
    }

    if (empSnap.empty && !isEffectiveOffline()) {
      await migrateLegacyUserEmployeesIfAny(user.uid);
      try {
        empSnap = await getDocsOfflineSafe(query(collection(db, 'employees'), limit(100)));
      } catch (error) {
        handleFirestoreError(error, OperationType.LIST, 'employees');
      }
    }

    const initialEmployeeDocs = empSnap.docs.map((docSnap) => ({
      id: docSnap.id,
      data: docSnap.data() as Record<string, unknown>,
    }));
    const syncedEmployeeDocs = await syncOfficialRosterIfNeeded(user.uid, initialEmployeeDocs);
    const employees = await fetchEntriesForEmployees(syncedEmployeeDocs);

    const admins = await fetchAdminsList(user.uid, email);
    if (!isEffectiveOffline()) {
      saveCachedAdminSession({
        uid: user.uid,
        email,
        isAdmin: true,
        admins,
      });
    }
    return {
      role: 'admin',
      employees,
      admins,
    };
  }

  if (!isEffectiveOffline()) {
    clearCachedAdminSession();
  }

  let matchedEmpSnap;
  try {
    const selfQuery = query(
      collection(db, 'employees'),
      where('employeeEmail', '==', email),
      limit(10),
    );
    matchedEmpSnap = await getDocsOfflineSafe(selfQuery);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'employees');
  }

  const matchedDocs = matchedEmpSnap.docs.map((docSnap) => ({
    id: docSnap.id,
    data: docSnap.data() as Record<string, unknown>,
  }));

  const role = resolveUserAccessRole({
    email,
    hasAdminDoc: false,
    matchedEmployeesCount: matchedDocs.length,
  });

  if (role === 'unauthorized') {
    return {
      role: 'unauthorized',
      employees: [],
      admins: [],
    };
  }

  const employees = await fetchEntriesForEmployees(matchedDocs);
  if (!isEffectiveOffline()) {
    for (const emp of employees) {
      if (emp.employeeUid !== user.uid) {
        void linkVerifiedEmployeeEmailInFirestore(user, emp.id).catch(() => {
          // Non-blocking UID stamp
        });
      }
    }
  }
  return {
    role: 'employee',
    employees,
    admins: [],
  };
}

export async function linkVerifiedEmployeeEmailInFirestore(
  user: User,
  employeeId: string,
): Promise<{ status: 'linked' | 'conflict' | 'not-synced'; existingMaskedEmail?: string }> {
  const verifiedEmail = normalizeEmail(user.email);
  if (!user.emailVerified || !isValidEmailAddress(verifiedEmail)) {
    throw new Error('Your email address must be verified before linking it to a leave card.');
  }

  const safeId = sanitizeFirestoreId(employeeId, 'emp');
  const empPath = `employees/${safeId}`;
  const empRef = doc(db, 'employees', safeId);

  let snap;
  try {
    snap = await getDoc(empRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, empPath);
  }

  if (!snap.exists()) {
    return { status: 'not-synced' };
  }

  const data = snap.data() as Record<string, unknown>;
  const existingEmail = normalizeEmail(
    typeof data.employeeEmail === 'string' ? data.employeeEmail : '',
  );
  const existingUid = typeof data.employeeUid === 'string' ? data.employeeUid : '';

  if (existingEmail && existingEmail !== verifiedEmail && existingUid !== user.uid) {
    return {
      status: 'conflict',
      existingMaskedEmail: maskEmailAddress(existingEmail),
    };
  }

  if (existingEmail === verifiedEmail && existingUid === user.uid) {
    return { status: 'linked' };
  }

  const linkFields = buildEmployeeSelfEmailLinkFields(user.uid, verifiedEmail);
  await executeFirestoreWrite(
    updateDoc(empRef, {
      ...linkFields,
      updatedAt: serverTimestamp(),
    }),
    OperationType.UPDATE,
    empPath,
  );

  return { status: 'linked' };
}

function redactEmployeeEmailForNameSession(employee: Employee): Employee {
  const hasLinkedEmail = Boolean(employee.hasLinkedEmail || employee.employeeEmail);
  const maskedLinkedEmail =
    employee.maskedLinkedEmail || maskEmailAddress(employee.employeeEmail);
  return {
    ...employee,
    employeeEmail: '',
    employeeUid: '',
    hasLinkedEmail,
    maskedLinkedEmail,
  };
}

function applyFallbackSectionIfUnassigned(employee: Employee): Employee {
  const existingSection = normalizeSectionCode(employee.section, employee.directorateOffice);
  if (existingSection) {
    return employee;
  }
  const key = normalizeEmployeeMatchKey(employee.name);
  if (!key) {
    return employee;
  }
  const seedMatch = SEED_EMPLOYEES.find((seed) => normalizeEmployeeMatchKey(seed.name) === key);
  if (!seedMatch?.section) {
    return employee;
  }
  return {
    ...employee,
    section: seedMatch.section,
  };
}

export async function findEmployeeCandidatesByNameInFirestore(
  nameQuery: string,
): Promise<{ candidates: Employee[]; resolvedEmployees: Employee[] }> {
  let empSnap;
  let syncStatus = { exists: false, upToDate: false };
  try {
    [empSnap, syncStatus] = await Promise.all([
      getDocsOfflineSafe(query(collection(db, 'employees'), limit(100))),
      getRosterSyncStatusInFirestore(),
    ]);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'employees');
  }

  const employeeDocs = empSnap.docs.map((docSnap) => ({
    id: docSnap.id,
    data: docSnap.data() as Record<string, unknown>,
  }));

  const firestoreHeaderCards = mapStoredDocsToEmployees(employeeDocs, {}).map(
    redactEmployeeEmailForNameSession,
  );
  const headerCards = syncStatus.upToDate
    ? firestoreHeaderCards
    : mergeEmployeesWithRosterFallback(
        firestoreHeaderCards,
        SEED_EMPLOYEES.map(redactEmployeeEmailForNameSession),
      );
  const matchedHeaders = matchEmployeesByName(headerCards, nameQuery);

  if (matchedHeaders.length === 0) {
    return { candidates: [], resolvedEmployees: [] };
  }

  if (matchedHeaders.length === 1) {
    const target = matchedHeaders[0];
    const matchedDoc = employeeDocs.filter((d) => d.id === target.id);
    if (matchedDoc.length > 0) {
      const fullEmployees = (await fetchEntriesForEmployees(matchedDoc)).map((emp) => {
        const redacted = redactEmployeeEmailForNameSession(emp);
        return syncStatus.upToDate ? redacted : applyFallbackSectionIfUnassigned(redacted);
      });
      return {
        candidates: matchedHeaders,
        resolvedEmployees: fullEmployees,
      };
    }
    return {
      candidates: matchedHeaders,
      resolvedEmployees: [redactEmployeeEmailForNameSession(target)],
    };
  }

  return {
    candidates: matchedHeaders,
    resolvedEmployees: [],
  };
}

export async function loadEmployeeCardsByIdsInFirestore(
  employeeIds: string[],
  options?: { treatPermissionDeniedAsMissing?: boolean },
): Promise<Employee[]> {
  const uniqueIds = Array.from(
    new Set(employeeIds.map((id) => sanitizeFirestoreId(id, 'emp')).filter(Boolean)),
  ).slice(0, 10);

  if (uniqueIds.length === 0) return [];

  const [syncStatus, docPairs] = await Promise.all([
    getRosterSyncStatusInFirestore(),
    Promise.all(
      uniqueIds.map(async (id) => {
        const empPath = `employees/${id}`;
        try {
          const snap = await getDocOfflineSafe(doc(db, 'employees', id));
          if (!snap.exists()) return { id, docData: null as { id: string; data: Record<string, unknown> } | null };
          return {
            id,
            docData: {
              id: snap.id,
              data: snap.data() as Record<string, unknown>,
            },
          };
        } catch (error) {
          const code = (error as { code?: unknown } | null)?.code;
          if (options?.treatPermissionDeniedAsMissing && code === 'permission-denied') {
            return {
              id,
              docData: null as { id: string; data: Record<string, unknown> } | null,
            };
          }
          handleFirestoreError(error, OperationType.GET, empPath);
        }
      }),
    ),
  ]);

  const validDocs = docPairs
    .map((entry) => entry.docData)
    .filter((entry): entry is { id: string; data: Record<string, unknown> } => entry !== null);

  const loadedFromFirestore =
    validDocs.length > 0
      ? (await fetchEntriesForEmployees(validDocs)).map((emp) => {
          const redacted = redactEmployeeEmailForNameSession(emp);
          return syncStatus.upToDate ? redacted : applyFallbackSectionIfUnassigned(redacted);
        })
      : [];

  if (syncStatus.upToDate) {
    return loadedFromFirestore;
  }

  const foundFirestoreIds = new Set(loadedFromFirestore.map((emp) => emp.id));
  const fallbackCards = docPairs
    .filter((entry) => !entry.docData && !foundFirestoreIds.has(entry.id))
    .map((entry) => SEED_EMPLOYEES.find((seed) => seed.id === entry.id))
    .filter((seed): seed is Employee => Boolean(seed))
    .map(redactEmployeeEmailForNameSession);

  return [...loadedFromFirestore, ...fallbackCards];
}

export async function fetchAdminsList(
  fallbackUid?: string,
  fallbackEmail?: string,
): Promise<AdminRecord[]> {
  const cachedSession = loadCachedAdminSession(fallbackUid, fallbackEmail);
  const cachedPrimary = cachedSession?.admins.find((a) => a.isPrimary)?.email;
  try {
    const [adminsSnap, activePrimaryEmail] = await Promise.all([
      getDocsOfflineSafe(query(collection(db, 'admins'), limit(100))),
      fetchActivePrimaryAdminEmail(cachedPrimary),
    ]);
    const adminDocs = adminsSnap.docs.map((d) => ({
      id: d.id,
      data: d.data() as Record<string, unknown>,
    }));
    if (isEffectiveOffline() && adminDocs.length === 0 && cachedSession && cachedSession.admins.length > 0) {
      return cachedSession.admins;
    }
    return mapStoredDocsToAdmins(adminDocs, activePrimaryEmail);
  } catch (error) {
    if (isEffectiveOffline() || isOfflineFirestoreError(error)) {
      if (cachedSession && cachedSession.admins.length > 0) {
        return cachedSession.admins;
      }
      return mapStoredDocsToAdmins([], cachedPrimary || PRIMARY_ADMIN_EMAIL);
    }
    handleFirestoreError(error, OperationType.LIST, 'admins');
  }
}

async function executePrimaryAdminTransferBatch(
  currentUser: User,
  targetEmail: string,
  displayName: string,
): Promise<void> {
  const normalizedTarget = normalizeEmail(targetEmail);
  const currentEmail = normalizeEmail(currentUser.email);
  const targetAdminId = emailToAdminDocId(normalizedTarget);
  const currentAdminId = emailToAdminDocId(currentEmail);

  const targetAdminRef = doc(db, 'admins', targetAdminId);
  const currentAdminRef = doc(db, 'admins', currentAdminId);
  const primaryConfigRef = doc(db, 'appConfig', 'primaryAdmin');

  let targetSnap;
  let currentSnap;
  let primaryConfigSnap;
  try {
    [targetSnap, currentSnap, primaryConfigSnap] = await Promise.all([
      getDoc(targetAdminRef),
      getDoc(currentAdminRef),
      getDoc(primaryConfigRef),
    ]);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, 'appConfig/primaryAdmin');
  }

  const batch = writeBatch(db);

  if (!targetSnap.exists()) {
    const targetPayload = buildAdminCreateFields({
      email: normalizedTarget,
      displayName,
      addedByUid: currentUser.uid,
      addedByEmail: currentEmail,
    });
    batch.set(targetAdminRef, {
      ...targetPayload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  // Keep the outgoing Primary Admin as a regular co-admin so they aren't unexpectedly locked out
  if (!currentSnap.exists() && currentAdminId !== targetAdminId) {
    const currentPayload = buildAdminCreateFields({
      email: currentEmail,
      displayName: currentUser.displayName ?? 'Previous Primary Admin',
      addedByUid: currentUser.uid,
      addedByEmail: currentEmail,
    });
    batch.set(currentAdminRef, {
      ...currentPayload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  const configPayload = buildPrimaryAdminConfigFields({
    email: normalizedTarget,
    updatedByUid: currentUser.uid,
    updatedByEmail: currentEmail,
  });

  if (!primaryConfigSnap.exists()) {
    batch.set(primaryConfigRef, {
      ...configPayload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } else {
    batch.update(primaryConfigRef, {
      ...configPayload,
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'appConfig/primaryAdmin');
  }
}

export async function addAdminInFirestore(
  currentUser: User,
  targetEmail: string,
  displayName = '',
  makePrimary = false,
): Promise<AdminRecord[]> {
  if (isEffectiveOffline()) {
    throw new Error(formatOfflineActionError('Managing administrator access requires a live connection.'));
  }
  const normalized = normalizeEmail(targetEmail);
  if (!isValidEmailAddress(normalized)) {
    throw new Error('Please enter a valid email address.');
  }

  const activePrimaryEmail = await fetchActivePrimaryAdminEmail();
  const currentUserEmail = normalizeEmail(currentUser.email);

  if (normalized === activePrimaryEmail) {
    throw new Error('This email is already the primary administrator.');
  }

  if (makePrimary) {
    if (currentUserEmail !== activePrimaryEmail) {
      throw new Error('Only the current Primary Admin can appoint a new Primary Admin.');
    }
    await executePrimaryAdminTransferBatch(currentUser, normalized, displayName);
    return fetchAdminsList();
  }

  const adminId = emailToAdminDocId(normalized);
  const adminPath = `admins/${adminId}`;
  const adminRef = doc(db, 'admins', adminId);

  let existingSnap;
  try {
    existingSnap = await getDoc(adminRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, adminPath);
  }

  if (existingSnap.exists()) {
    throw new Error('This email address already has administrator access.');
  }

  const payload = buildAdminCreateFields({
    email: normalized,
    displayName,
    addedByUid: currentUser.uid,
    addedByEmail: currentUser.email ?? '',
  });

  try {
    await setDoc(adminRef, {
      ...payload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, adminPath);
  }

  return fetchAdminsList();
}

export async function transferPrimaryAdminInFirestore(
  currentUser: User,
  targetEmail: string,
  targetDisplayName = '',
): Promise<AdminRecord[]> {
  if (isEffectiveOffline()) {
    throw new Error(
      formatOfflineActionError('Transferring primary administrator access requires a live connection.'),
    );
  }
  const normalized = normalizeEmail(targetEmail);
  if (!isValidEmailAddress(normalized)) {
    throw new Error('Please enter a valid email address.');
  }

  const activePrimaryEmail = await fetchActivePrimaryAdminEmail();
  const currentUserEmail = normalizeEmail(currentUser.email);
  if (currentUserEmail !== activePrimaryEmail) {
    throw new Error('Only the current Primary Admin can transfer the Primary Admin role.');
  }
  if (normalized === activePrimaryEmail) {
    throw new Error('This email is already the primary administrator.');
  }

  await executePrimaryAdminTransferBatch(currentUser, normalized, targetDisplayName);
  return fetchAdminsList();
}

export async function removeAdminInFirestore(targetEmail: string): Promise<AdminRecord[]> {
  if (isEffectiveOffline()) {
    throw new Error(formatOfflineActionError('Removing an administrator requires a live connection.'));
  }
  const normalized = normalizeEmail(targetEmail);
  const activePrimaryEmail = await fetchActivePrimaryAdminEmail();
  if (normalized === activePrimaryEmail) {
    throw new Error('The primary administrator cannot be removed.');
  }

  const adminId = emailToAdminDocId(normalized);
  const adminPath = `admins/${adminId}`;
  try {
    await deleteDoc(doc(db, 'admins', adminId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, adminPath);
  }

  return fetchAdminsList();
}

export async function createEmployeeInFirestore(
  adminUid: string,
  data: EmployeeInputPayload,
): Promise<Employee> {
  const employeeId = createDocId('emp');
  const employeePath = `employees/${employeeId}`;
  const payload = buildEmployeeCreateFields(adminUid, data);

  await executeFirestoreWrite(
    setDoc(doc(db, 'employees', employeeId), {
      ...payload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }),
    OperationType.CREATE,
    employeePath,
  );

  return {
    id: employeeId,
    cardNumber: payload.cardNumber,
    name: payload.name,
    ...(payload.nameHistory && payload.nameHistory.length > 0
      ? { nameHistory: payload.nameHistory }
      : {}),
    employeeEmail: payload.employeeEmail,
    position: payload.position,
    ...(payload.positionHistory && payload.positionHistory.length > 0
      ? { positionHistory: payload.positionHistory }
      : {}),
    employmentStatus: payload.employmentStatus,
    civilStatus: payload.civilStatus,
    ...(payload.civilStatusHistory && payload.civilStatusHistory.length > 0
      ? { civilStatusHistory: payload.civilStatusHistory }
      : {}),
    entranceToDuty: payload.entranceToDuty,
    directorateOffice: payload.directorateOffice,
    section: payload.section,
    initialVlBalance: payload.initialVlBalance,
    initialSlBalance: payload.initialSlBalance,
    entries: [],
    createdAt: new Date().toISOString(),
  };
}

export async function updateEmployeeInFirestore(
  adminUid: string,
  employeeId: string,
  data: EmployeeInputPayload,
  options?: { clearLinkedUid?: boolean },
): Promise<Omit<EmployeeInputPayload, 'employeeEmail'> & { employeeEmail: string }> {
  const employeePath = `employees/${employeeId}`;
  const payload = buildEmployeeUpdateFields(adminUid, data);

  await executeFirestoreWrite(
    updateDoc(doc(db, 'employees', employeeId), {
      ...payload,
      ...(options?.clearLinkedUid ? { employeeUid: '' } : {}),
      updatedAt: serverTimestamp(),
    }),
    OperationType.UPDATE,
    employeePath,
  );

  return {
    cardNumber: payload.cardNumber,
    name: payload.name,
    ...(payload.nameHistory !== undefined ? { nameHistory: payload.nameHistory } : {}),
    employeeEmail: payload.employeeEmail,
    position: payload.position,
    ...(payload.positionHistory !== undefined ? { positionHistory: payload.positionHistory } : {}),
    employmentStatus: payload.employmentStatus,
    civilStatus: payload.civilStatus,
    ...(payload.civilStatusHistory !== undefined
      ? { civilStatusHistory: payload.civilStatusHistory }
      : {}),
    entranceToDuty: payload.entranceToDuty,
    directorateOffice: payload.directorateOffice,
    section: payload.section,
    initialVlBalance: payload.initialVlBalance,
    initialSlBalance: payload.initialSlBalance,
  };
}

export async function deleteEmployeeWithEntriesInFirestore(employeeId: string): Promise<void> {
  const entriesPath = `employees/${employeeId}/entries`;
  const employeePath = `employees/${employeeId}`;

  let entryRefs: Array<ReturnType<typeof doc>> = [];
  try {
    const entriesSnap = await getDocsOfflineSafe(
      query(collection(db, 'employees', employeeId, 'entries'), limit(1500)),
    );
    entryRefs = entriesSnap.docs.map((d) => d.ref);
  } catch (error) {
    if (!isEffectiveOffline() && !isOfflineFirestoreError(error)) {
      handleFirestoreError(error, OperationType.LIST, entriesPath);
    }
  }
  const BATCH_LIMIT = 450;

  for (let i = 0; i < entryRefs.length; i += BATCH_LIMIT) {
    const batch = writeBatch(db);
    const chunk = entryRefs.slice(i, i + BATCH_LIMIT);
    for (const ref of chunk) {
      batch.delete(ref);
    }
    if (i + BATCH_LIMIT >= entryRefs.length) {
      batch.delete(doc(db, 'employees', employeeId));
    }
    await executeFirestoreWrite(batch.commit(), OperationType.DELETE, employeePath);
  }

  if (entryRefs.length === 0) {
    await executeFirestoreWrite(
      deleteDoc(doc(db, 'employees', employeeId)),
      OperationType.DELETE,
      employeePath,
    );
  }
}

export async function addEntryInFirestore(
  adminUid: string,
  employeeId: string,
  entryData: EntryInputPayload,
): Promise<LeaveEntry> {
  const entryId = createDocId('entry');
  const entryPath = `employees/${employeeId}/entries/${entryId}`;
  const payload = buildLeaveEntryCreateFields(adminUid, employeeId, entryData);

  await executeFirestoreWrite(
    setDoc(doc(db, 'employees', employeeId, 'entries', entryId), {
      ...payload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }),
    OperationType.CREATE,
    entryPath,
  );

  return {
    id: entryId,
    year: payload.year,
    period: payload.period,
    particulars: payload.particulars,
    vl: { earned: payload.vlEarned, deduction: payload.vlDeduction },
    sl: { earned: payload.slEarned, deduction: payload.slDeduction },
    createdAt: new Date().toISOString(),
    ...extractEntryLiteralFields(payload as unknown as Record<string, unknown>),
  };
}

export async function updateEntryInFirestore(
  adminUid: string,
  employeeId: string,
  entryId: string,
  entryData: EntryInputPayload,
): Promise<EntryInputPayload> {
  const entryPath = `employees/${employeeId}/entries/${entryId}`;
  const payload = buildLeaveEntryUpdateFields(adminUid, entryData);

  await executeFirestoreWrite(
    updateDoc(doc(db, 'employees', employeeId, 'entries', entryId), {
      ...payload,
      updatedAt: serverTimestamp(),
    }),
    OperationType.UPDATE,
    entryPath,
  );

  return {
    year: payload.year,
    period: payload.period,
    particulars: payload.particulars,
    vl: { earned: payload.vlEarned, deduction: payload.vlDeduction },
    sl: { earned: payload.slEarned, deduction: payload.slDeduction },
    ...extractEntryLiteralFields(payload as unknown as Record<string, unknown>),
  };
}

export async function deleteEntryInFirestore(employeeId: string, entryId: string): Promise<void> {
  const entryPath = `employees/${employeeId}/entries/${entryId}`;
  await executeFirestoreWrite(
    deleteDoc(doc(db, 'employees', employeeId, 'entries', entryId)),
    OperationType.DELETE,
    entryPath,
  );
}

export async function restoreSampleEmployeesInFirestore(adminUid: string): Promise<Employee[]> {
  const stamp = Date.now().toString(36);
  const batch = writeBatch(db);
  const restoredEmployees: Employee[] = [];
  const nowIso = new Date().toISOString();

  for (const seedEmp of SEED_EMPLOYEES) {
    const newEmpId = sanitizeFirestoreId(`${seedEmp.id}-${stamp}`, 'emp');
    const empRef = doc(db, 'employees', newEmpId);
    const empPayload = buildEmployeeCreateFields(adminUid, {
      cardNumber: seedEmp.cardNumber,
      name: seedEmp.name,
      employeeEmail: '',
      position: seedEmp.position,
      employmentStatus: seedEmp.employmentStatus,
      civilStatus: seedEmp.civilStatus,
      entranceToDuty: seedEmp.entranceToDuty,
      directorateOffice: seedEmp.directorateOffice,
      section: seedEmp.section,
      initialVlBalance: seedEmp.initialVlBalance,
      initialSlBalance: seedEmp.initialSlBalance,
    });

    batch.set(empRef, {
      ...empPayload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const restoredEntries: LeaveEntry[] = [];
    for (const seedEntry of seedEmp.entries) {
      const newEntryId = sanitizeFirestoreId(`${seedEntry.id}-${stamp}`, 'entry');
      const entryRef = doc(db, 'employees', newEmpId, 'entries', newEntryId);
      const entryPayload = buildLeaveEntryCreateFields(adminUid, newEmpId, {
        year: seedEntry.year,
        period: seedEntry.period,
        particulars: seedEntry.particulars,
        vl: seedEntry.vl,
        sl: seedEntry.sl,
      });

      batch.set(entryRef, {
        ...entryPayload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      restoredEntries.push({
        id: newEntryId,
        year: entryPayload.year,
        period: entryPayload.period,
        particulars: entryPayload.particulars,
        vl: { earned: entryPayload.vlEarned, deduction: entryPayload.vlDeduction },
        sl: { earned: entryPayload.slEarned, deduction: entryPayload.slDeduction },
        createdAt: nowIso,
      });
    }

    restoredEmployees.push({
      id: newEmpId,
      cardNumber: empPayload.cardNumber,
      name: empPayload.name,
      employeeEmail: empPayload.employeeEmail,
      position: empPayload.position,
      employmentStatus: empPayload.employmentStatus,
      civilStatus: empPayload.civilStatus,
      entranceToDuty: empPayload.entranceToDuty,
      directorateOffice: empPayload.directorateOffice,
      section: empPayload.section,
      initialVlBalance: empPayload.initialVlBalance,
      initialSlBalance: empPayload.initialSlBalance,
      entries: restoredEntries,
      createdAt: nowIso,
    });
  }

  await executeFirestoreWrite(batch.commit(), OperationType.WRITE, 'employees');
  return restoredEmployees;
}

export interface ImportScannedLeaveCardParams {
  adminUid: string;
  mode: FullCardImportMode;
  existingEmployee?: Employee | null;
  headerData?: EmployeeInputPayload;
  updateExistingHeader?: boolean;
  applyPositionUpdate?: boolean;
  openingVlBalance?: number;
  openingSlBalance?: number;
  entries: EntryInputPayload[];
  onProgress?: (progress: LeaveCardImportProgress) => void;
}

export async function importScannedLeaveCardInFirestore(
  params: ImportScannedLeaveCardParams,
): Promise<{
  employee: Employee;
  importedCount: number;
  deletedCount: number;
  batchStamp: string;
}> {
  const { adminUid, mode, existingEmployee, entries } = params;
  if (entries.length === 0) {
    throw new Error('Include at least one ledger row before saving.');
  }

  const MAX_ENTRIES_PER_CARD = 1500;
  if (mode === 'create' && entries.length > MAX_ENTRIES_PER_CARD) {
    throw new Error(`A single leave card supports up to ${MAX_ENTRIES_PER_CARD} entries.`);
  }
  if (mode === 'replace' && entries.length > MAX_ENTRIES_PER_CARD) {
    throw new Error(`A single leave card supports up to ${MAX_ENTRIES_PER_CARD} entries.`);
  }
  if (mode === 'append') {
    if (!existingEmployee) {
      throw new Error('Select an existing employee card to append rows to.');
    }
    if (existingEmployee.entries.length + entries.length > MAX_ENTRIES_PER_CARD) {
      throw new Error(
        `Appending ${entries.length} rows would exceed the ${MAX_ENTRIES_PER_CARD}-entry limit per leave card.`,
      );
    }
  }
  if (mode === 'replace') {
    if (!existingEmployee) {
      throw new Error('Select an existing employee card to replace.');
    }
    if (isEffectiveOffline()) {
      throw new Error(
        formatOfflineActionError('Replacing an existing leave card requires a live connection.'),
      );
    }
  }

  const batchStamp = createScanBatchStamp();
  const nowIso = new Date().toISOString();
  const { onProgress } = params;

  type BatchOp = (batch: ReturnType<typeof writeBatch>) => void;
  const ops: BatchOp[] = [];
  let deletedCount = 0;
  let targetEmployeeId = '';
  let resultEmployeeBase: Omit<Employee, 'entries'>;

  if (mode === 'create') {
    const header = params.headerData;
    if (!header || !header.name.trim()) {
      throw new Error('Employee name is required to create a new leave card.');
    }
    targetEmployeeId = createDocId('emp');
    const empPayload = buildEmployeeCreateFields(adminUid, {
      ...header,
      initialVlBalance: params.openingVlBalance ?? header.initialVlBalance,
      initialSlBalance: params.openingSlBalance ?? header.initialSlBalance,
    });
    const empRef = doc(db, 'employees', targetEmployeeId);
    ops.push((batch) => {
      batch.set(empRef, {
        ...empPayload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
    resultEmployeeBase = {
      id: targetEmployeeId,
      cardNumber: empPayload.cardNumber,
      name: empPayload.name,
      ...(empPayload.nameHistory && empPayload.nameHistory.length > 0
        ? { nameHistory: empPayload.nameHistory }
        : {}),
      employeeEmail: empPayload.employeeEmail,
      hasLinkedEmail: Boolean(empPayload.employeeEmail),
      maskedLinkedEmail: maskEmailAddress(empPayload.employeeEmail),
      position: empPayload.position,
      ...(empPayload.positionHistory && empPayload.positionHistory.length > 0
        ? { positionHistory: empPayload.positionHistory }
        : {}),
      employmentStatus: empPayload.employmentStatus,
      civilStatus: empPayload.civilStatus,
      entranceToDuty: empPayload.entranceToDuty,
      directorateOffice: empPayload.directorateOffice,
      section: empPayload.section,
      initialVlBalance: empPayload.initialVlBalance,
      initialSlBalance: empPayload.initialSlBalance,
      createdAt: nowIso,
    };
  } else {
    const target = existingEmployee!;
    targetEmployeeId = sanitizeFirestoreId(target.id, 'emp');
    const header = params.headerData;
    const shouldUpdateHeader = Boolean(params.updateExistingHeader && header);
    const shouldUpdatePosition = Boolean(
      !shouldUpdateHeader && params.applyPositionUpdate && header,
    );

    const nextInitialVl =
      mode === 'replace' && params.openingVlBalance !== undefined
        ? params.openingVlBalance
        : target.initialVlBalance;
    const nextInitialSl =
      mode === 'replace' && params.openingSlBalance !== undefined
        ? params.openingSlBalance
        : target.initialSlBalance;

    const nextPosition =
      (shouldUpdateHeader || shouldUpdatePosition) && header?.position.trim()
        ? header.position
        : target.position;
    const nextNameHistory =
      shouldUpdateHeader && header?.nameHistory !== undefined
        ? header.nameHistory
        : target.nameHistory;
    const nextPositionHistory =
      (shouldUpdateHeader || shouldUpdatePosition) && header?.positionHistory !== undefined
        ? header.positionHistory
        : target.positionHistory;

    const mergedPayloadInput: EmployeeInputPayload = {
      cardNumber: resolvePreservedCardNumber({
        existingCardNumber: target.cardNumber,
        scannedCardNumber: shouldUpdateHeader ? header?.cardNumber : '',
        fallbackAlphaCard: target.cardNumber,
      }),
      name: shouldUpdateHeader && header?.name.trim() ? header.name : target.name,
      ...(nextNameHistory !== undefined ? { nameHistory: nextNameHistory } : {}),
      employeeEmail: target.employeeEmail ?? '',
      position: nextPosition,
      ...(nextPositionHistory !== undefined ? { positionHistory: nextPositionHistory } : {}),
      employmentStatus:
        shouldUpdateHeader && header?.employmentStatus.trim()
          ? header.employmentStatus
          : target.employmentStatus,
      civilStatus:
        shouldUpdateHeader && header?.civilStatus.trim()
          ? header.civilStatus
          : target.civilStatus,
      entranceToDuty:
        shouldUpdateHeader && header?.entranceToDuty.trim()
          ? header.entranceToDuty
          : target.entranceToDuty,
      directorateOffice:
        shouldUpdateHeader && header?.directorateOffice.trim()
          ? header.directorateOffice
          : target.directorateOffice,
      section:
        shouldUpdateHeader && header?.section ? header.section : (target.section ?? ''),
      initialVlBalance: nextInitialVl,
      initialSlBalance: nextInitialSl,
    };

    const empUpdatePayload = buildEmployeeUpdateFields(adminUid, mergedPayloadInput);
    const openingChanged =
      mode === 'replace' &&
      (empUpdatePayload.initialVlBalance !== target.initialVlBalance ||
        empUpdatePayload.initialSlBalance !== target.initialSlBalance);

    if (shouldUpdateHeader || shouldUpdatePosition || openingChanged) {
      const empRef = doc(db, 'employees', targetEmployeeId);
      ops.push((batch) => {
        batch.update(empRef, {
          ...empUpdatePayload,
          updatedAt: serverTimestamp(),
        });
      });
    }

    if (mode === 'replace') {
      onProgress?.({
        phase: 'loading_existing',
        completedOps: 0,
        totalOps: ops.length + entries.length,
        completedBatches: 0,
        totalBatches: 0,
      });
      const entriesPath = `employees/${targetEmployeeId}/entries`;
      let existingSnap;
      try {
        existingSnap = await getDocs(
          query(collection(db, 'employees', targetEmployeeId, 'entries'), limit(1500)),
        );
      } catch (error) {
        handleFirestoreError(error, OperationType.LIST, entriesPath);
      }
      deletedCount = existingSnap.docs.length;
      for (const existingDoc of existingSnap.docs) {
        ops.push((batch) => {
          batch.delete(existingDoc.ref);
        });
      }
    }

    resultEmployeeBase = {
      ...target,
      cardNumber: empUpdatePayload.cardNumber,
      name: empUpdatePayload.name,
      ...(empUpdatePayload.nameHistory !== undefined
        ? { nameHistory: empUpdatePayload.nameHistory }
        : {}),
      position: empUpdatePayload.position,
      ...(empUpdatePayload.positionHistory !== undefined
        ? { positionHistory: empUpdatePayload.positionHistory }
        : {}),
      employmentStatus: empUpdatePayload.employmentStatus,
      civilStatus: empUpdatePayload.civilStatus,
      entranceToDuty: empUpdatePayload.entranceToDuty,
      directorateOffice: empUpdatePayload.directorateOffice,
      section: empUpdatePayload.section,
      initialVlBalance: empUpdatePayload.initialVlBalance,
      initialSlBalance: empUpdatePayload.initialSlBalance,
    };
  }

  const createdEntries: LeaveEntry[] = [];
  for (let i = 0; i < entries.length; i += 1) {
    const entryId = formatScanBatchEntryId(batchStamp, i);
    const entryPayload = buildLeaveEntryCreateFields(adminUid, targetEmployeeId, entries[i]);
    const entryRef = doc(db, 'employees', targetEmployeeId, 'entries', entryId);
    ops.push((batch) => {
      batch.set(entryRef, {
        ...entryPayload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
    createdEntries.push({
      id: entryId,
      year: entryPayload.year,
      period: entryPayload.period,
      particulars: entryPayload.particulars,
      vl: { earned: entryPayload.vlEarned, deduction: entryPayload.vlDeduction },
      sl: { earned: entryPayload.slEarned, deduction: entryPayload.slDeduction },
      createdAt: nowIso,
      ...extractEntryLiteralFields(entryPayload as unknown as Record<string, unknown>),
    });
  }

  const targetPath = `employees/${targetEmployeeId}`;
  const chunks = splitIntoBatches(ops, IMPORT_BATCH_CHUNK_LIMIT);
  const totalOps = ops.length;
  const totalBatches = chunks.length;
  let completedOps = 0;
  let completedBatches = 0;

  onProgress?.({
    phase: 'saving',
    completedOps: 0,
    totalOps,
    completedBatches: 0,
    totalBatches,
  });

  const commitChunk = async (slice: BatchOp[]) => {
    const batch = writeBatch(db);
    for (const apply of slice) {
      apply(batch);
    }
    await executeFirestoreWrite(batch.commit(), OperationType.WRITE, targetPath);
    completedOps += slice.length;
    completedBatches += 1;
    onProgress?.({
      phase: 'saving',
      completedOps,
      totalOps,
      completedBatches,
      totalBatches,
    });
  };

  if (chunks.length > 0) {
    if (mode === 'create') {
      // Commit the first batch alone so the parent employee card exists before subsequent
      // batches run their exists(/employees/{employeeId}) security-rule check.
      await commitChunk(chunks[0]);
      if (chunks.length > 1) {
        await runBoundedConcurrentTasks(chunks.slice(1), IMPORT_BATCH_MAX_CONCURRENCY, commitChunk);
      }
    } else {
      await runBoundedConcurrentTasks(chunks, IMPORT_BATCH_MAX_CONCURRENCY, commitChunk);
    }
  }

  const combinedEntries =
    mode === 'append' && existingEmployee
      ? [...existingEmployee.entries, ...createdEntries]
      : createdEntries;

  return {
    employee: {
      ...resultEmployeeBase,
      entries: sortLeaveEntriesChronologically(combinedEntries),
    },
    importedCount: createdEntries.length,
    deletedCount,
    batchStamp,
  };
}
