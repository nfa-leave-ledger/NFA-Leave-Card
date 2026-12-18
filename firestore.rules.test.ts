import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const RULES_TEXT = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');

interface AuthContext {
  uid: string;
  email: string;
  emailVerified: boolean;
}

const REQUEST_TIME = 'SERVER_TIMESTAMP';
const PRIMARY_ADMIN = 'christiansuico678@gmail.com';
const ID_REGEX = /^[a-zA-Z0-9_\-]+$/;
const EMAIL_REGEX = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

function emailKey(email: string): string {
  return email
    .toLowerCase()
    .replace(/_/g, '_u_')
    .replace(/-/g, '_h_')
    .replace(/@/g, '_a_')
    .replace(/\./g, '_d_')
    .replace(/\+/g, '_p_')
    .replace(/[^a-zA-Z0-9_\-]/g, '_');
}

function isValidId(id: unknown): id is string {
  return typeof id === 'string' && id.length >= 1 && id.length <= 128 && ID_REGEX.test(id);
}

function isBoundedString(val: unknown, minLen: number, maxLen: number): val is string {
  return typeof val === 'string' && val.length >= minLen && val.length <= maxLen;
}

function isNonNegativeNumber(val: unknown): val is number {
  return typeof val === 'number' && Number.isFinite(val) && val >= 0 && val <= 100000;
}

function currentPrimaryEmail(primaryAdminDoc?: { email: string } | null): string {
  return primaryAdminDoc?.email ?? PRIMARY_ADMIN;
}

function isPrimaryAdmin(
  auth: AuthContext | null,
  primaryAdminDoc?: { email: string } | null,
): boolean {
  if (!auth || !auth.emailVerified || auth.email.length < 3) return false;
  return auth.email.toLowerCase() === currentPrimaryEmail(primaryAdminDoc);
}

function isAdmin(
  auth: AuthContext | null,
  adminsDb: Record<string, { email: string }>,
  primaryAdminDoc?: { email: string } | null,
): boolean {
  if (!auth || !auth.emailVerified || auth.email.length < 3) return false;
  const lower = auth.email.toLowerCase();
  if (lower === currentPrimaryEmail(primaryAdminDoc)) return true;
  const key = emailKey(lower);
  return isValidId(key) && Boolean(adminsDb[key]) && adminsDb[key].email === lower;
}

function evaluateUserRead(
  auth: AuthContext | null,
  op: 'get' | 'list',
  pathUserId?: string,
): 'ALLOW' | 'PERMISSION_DENIED' {
  if (op === 'list') return 'PERMISSION_DENIED';
  if (!auth || !auth.emailVerified || !pathUserId || auth.uid !== pathUserId || !isValidId(pathUserId)) {
    return 'PERMISSION_DENIED';
  }
  return 'ALLOW';
}

const PHOTO_DATA_REGEX = /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/;
const HTTPS_URL_REGEX = /^https:\/\/[^\s]+$/;
const CONTACT_REGEX = /^[0-9+()\-\s]*$/;

function isSafeProfilePhotoUrl(val: unknown): boolean {
  return (
    typeof val === 'string' &&
    val.length <= 70000 &&
    (val === '' || PHOTO_DATA_REGEX.test(val) || HTTPS_URL_REGEX.test(val))
  );
}

function evaluateUserProfileUpdate(
  auth: AuthContext | null,
  pathUserId: string,
  existingDoc: Record<string, unknown>,
  nextDoc: Record<string, unknown>,
): 'ALLOW' | 'PERMISSION_DENIED' {
  if (!auth || !auth.emailVerified || auth.uid !== pathUserId || !isValidId(pathUserId)) {
    return 'PERMISSION_DENIED';
  }
  const allowedKeys = [
    'uid',
    'displayName',
    'email',
    'photoURL',
    'customPhotoURL',
    'contactNumber',
    'createdAt',
    'lastLoginAt',
    'updatedAt',
  ];
  const requiredKeys = ['uid', 'displayName', 'email', 'createdAt', 'lastLoginAt'];
  const keys = Object.keys(nextDoc);
  if (!requiredKeys.every((k) => k in nextDoc) || !keys.every((k) => allowedKeys.includes(k))) {
    return 'PERMISSION_DENIED';
  }
  if (
    nextDoc.uid !== pathUserId ||
    nextDoc.uid !== auth.uid ||
    nextDoc.uid !== existingDoc.uid ||
    nextDoc.createdAt !== existingDoc.createdAt ||
    !isBoundedString(nextDoc.displayName, 1, 120) ||
    !isBoundedString(nextDoc.email, 3, 254) ||
    ('customPhotoURL' in nextDoc && !isSafeProfilePhotoUrl(nextDoc.customPhotoURL)) ||
    ('contactNumber' in nextDoc &&
      (!isBoundedString(nextDoc.contactNumber, 0, 30) || !CONTACT_REGEX.test(nextDoc.contactNumber)))
  ) {
    return 'PERMISSION_DENIED';
  }

  const changedKeys = new Set<string>();
  for (const k of new Set([...Object.keys(existingDoc), ...keys])) {
    if (existingDoc[k] !== nextDoc[k]) {
      changedKeys.add(k);
    }
  }

  const allowedProfileChangeKeys = new Set([
    'displayName',
    'customPhotoURL',
    'contactNumber',
    'updatedAt',
  ]);
  if (
    nextDoc.lastLoginAt === existingDoc.lastLoginAt &&
    nextDoc.updatedAt === REQUEST_TIME &&
    Array.from(changedKeys).every((k) => allowedProfileChangeKeys.has(k))
  ) {
    return 'ALLOW';
  }

  return 'PERMISSION_DENIED';
}

function evaluateUserProfileDirectoryRead(
  auth: AuthContext | null,
  op: 'get' | 'list',
  adminsDb: Record<string, { email: string }>,
  profileId?: string,
): 'ALLOW' | 'PERMISSION_DENIED' {
  if (op === 'list' || !profileId || !isValidId(profileId)) return 'PERMISSION_DENIED';
  if (isAdmin(auth, adminsDb)) return 'ALLOW';
  if (auth && auth.emailVerified && emailKey(auth.email) === profileId) {
    return 'ALLOW';
  }
  return 'PERMISSION_DENIED';
}

function evaluateUserProfileDirectoryWrite(
  auth: AuthContext | null,
  profileId: string,
  data: Record<string, unknown>,
): 'ALLOW' | 'PERMISSION_DENIED' {
  if (!auth || !auth.emailVerified || !isValidId(profileId) || emailKey(auth.email) !== profileId) {
    return 'PERMISSION_DENIED';
  }
  const required = ['uid', 'email', 'displayName', 'photoURL', 'customPhotoURL', 'contactNumber', 'updatedAt'];
  const keys = Object.keys(data);
  if (!required.every((k) => k in data) || !keys.every((k) => required.includes(k))) {
    return 'PERMISSION_DENIED';
  }
  if (
    !isValidId(data.uid) ||
    data.uid !== auth.uid ||
    !isBoundedString(data.email, 3, 254) ||
    data.email !== auth.email.toLowerCase() ||
    !isBoundedString(data.displayName, 1, 120) ||
    !isBoundedString(data.photoURL, 0, 500) ||
    !isSafeProfilePhotoUrl(data.customPhotoURL) ||
    !isBoundedString(data.contactNumber, 0, 30) ||
    !CONTACT_REGEX.test(data.contactNumber) ||
    data.updatedAt !== REQUEST_TIME
  ) {
    return 'PERMISSION_DENIED';
  }
  return 'ALLOW';
}

function evaluateAdminWrite(
  auth: AuthContext | null,
  op: 'create' | 'delete',
  adminId: string,
  adminsDb: Record<string, { email: string }>,
  data?: Record<string, unknown>,
  existingData?: { email: string },
  primaryAdminDoc?: { email: string } | null,
): 'ALLOW' | 'PERMISSION_DENIED' {
  if (!isAdmin(auth, adminsDb, primaryAdminDoc) || !isValidId(adminId)) return 'PERMISSION_DENIED';
  if (op === 'delete') {
    if (!existingData || existingData.email === currentPrimaryEmail(primaryAdminDoc)) {
      return 'PERMISSION_DENIED';
    }
    return 'ALLOW';
  }
  if (!data || !auth) return 'PERMISSION_DENIED';
  const required = ['email', 'displayName', 'addedByUid', 'addedByEmail', 'createdAt', 'updatedAt'];
  const keys = Object.keys(data);
  if (!required.every((k) => k in data) || !keys.every((k) => required.includes(k))) {
    return 'PERMISSION_DENIED';
  }
  if (
    !isBoundedString(data.email, 3, 254) ||
    data.email !== data.email.toLowerCase() ||
    emailKey(data.email) !== adminId ||
    !isBoundedString(data.displayName, 0, 120) ||
    data.addedByUid !== auth.uid ||
    data.createdAt !== REQUEST_TIME ||
    data.updatedAt !== REQUEST_TIME
  ) {
    return 'PERMISSION_DENIED';
  }
  return 'ALLOW';
}

function evaluatePrimaryAdminConfigOp(
  auth: AuthContext | null,
  op: 'get' | 'list' | 'create' | 'update' | 'delete',
  configId: string,
  adminsDbAfter: Record<string, { email: string }>,
  primaryAdminDoc: { email: string; createdAt: string } | null,
  data?: Record<string, unknown>,
): 'ALLOW' | 'PERMISSION_DENIED' {
  if (op === 'list' || op === 'delete') return 'PERMISSION_DENIED';
  if (configId !== 'primaryAdmin' || !isValidId(configId)) return 'PERMISSION_DENIED';
  if (op === 'get') {
    return isAdmin(auth, adminsDbAfter, primaryAdminDoc) ? 'ALLOW' : 'PERMISSION_DENIED';
  }
  if (!isPrimaryAdmin(auth, primaryAdminDoc) || !auth || !data) return 'PERMISSION_DENIED';
  const required = ['email', 'updatedByUid', 'updatedByEmail', 'createdAt', 'updatedAt'];
  const keys = Object.keys(data);
  if (!required.every((k) => k in data) || !keys.every((k) => required.includes(k))) {
    return 'PERMISSION_DENIED';
  }
  if (
    !isBoundedString(data.email, 3, 254) ||
    data.email !== data.email.toLowerCase() ||
    !EMAIL_REGEX.test(data.email) ||
    !isValidId(emailKey(data.email)) ||
    data.updatedByUid !== auth.uid ||
    !isBoundedString(data.updatedByEmail, 3, 254) ||
    data.updatedByEmail !== data.updatedByEmail.toLowerCase() ||
    !adminsDbAfter[emailKey(data.email)]
  ) {
    return 'PERMISSION_DENIED';
  }
  if (op === 'create') {
    return data.createdAt === REQUEST_TIME && data.updatedAt === REQUEST_TIME
      ? 'ALLOW'
      : 'PERMISSION_DENIED';
  }
  if (!primaryAdminDoc) return 'PERMISSION_DENIED';
  return data.createdAt === primaryAdminDoc.createdAt && data.updatedAt === REQUEST_TIME
    ? 'ALLOW'
    : 'PERMISSION_DENIED';
}

function evaluateRosterSyncConfigOp(
  auth: AuthContext | null,
  op: 'get' | 'list' | 'create' | 'update' | 'delete',
  configId: string,
  adminsDb: Record<string, { email: string }>,
  data?: Record<string, unknown>,
): 'ALLOW' | 'PERMISSION_DENIED' {
  if (op === 'list' || op === 'delete') return 'PERMISSION_DENIED';
  if (configId !== 'rosterSync' || !isValidId(configId)) return 'PERMISSION_DENIED';
  if (op === 'get') return 'ALLOW';
  if (!isAdmin(auth, adminsDb) || !data) return 'PERMISSION_DENIED';
  const required = ['version', 'syncedCount', 'updatedAt'];
  const keys = Object.keys(data);
  if (!required.every((k) => k in data) || !keys.every((k) => required.includes(k))) {
    return 'PERMISSION_DENIED';
  }
  if (
    typeof data.version !== 'number' ||
    !Number.isInteger(data.version) ||
    data.version < 1 ||
    data.version > 100 ||
    typeof data.syncedCount !== 'number' ||
    !Number.isInteger(data.syncedCount) ||
    data.syncedCount < 0 ||
    data.syncedCount > 500 ||
    data.updatedAt !== REQUEST_TIME
  ) {
    return 'PERMISSION_DENIED';
  }
  return 'ALLOW';
}

function evaluateEmployeeRead(
  auth: AuthContext | null,
  op: 'get' | 'list',
  adminsDb: Record<string, { email: string }>,
  employeeId: string,
  existingData: { employeeEmail: string; name?: string },
  queryLimit?: number | null,
): 'ALLOW' | 'PERMISSION_DENIED' {
  if (op === 'get' && !isValidId(employeeId)) return 'PERMISSION_DENIED';
  if (isAdmin(auth, adminsDb)) return 'ALLOW';
  const hasValidName = isBoundedString(existingData.name ?? '', 1, 160);
  if (op === 'get') {
    return hasValidName ? 'ALLOW' : 'PERMISSION_DENIED';
  }
  return typeof queryLimit === 'number' &&
    Number.isInteger(queryLimit) &&
    queryLimit > 0 &&
    queryLimit <= 100
    ? 'ALLOW'
    : 'PERMISSION_DENIED';
}

function evaluateEmployeeWrite(
  auth: AuthContext | null,
  op: 'create' | 'update' | 'delete',
  adminsDb: Record<string, { email: string }>,
  employeeId: string,
  data?: Record<string, unknown>,
  existingData?: Record<string, unknown>,
): 'ALLOW' | 'PERMISSION_DENIED' {
  if (!isValidId(employeeId) || !auth || !auth.emailVerified) return 'PERMISSION_DENIED';
  const admin = isAdmin(auth, adminsDb);
  if (op === 'delete' || op === 'create') {
    if (!admin) return 'PERMISSION_DENIED';
  }
  if (op === 'delete') return 'ALLOW';
  if (!data) return 'PERMISSION_DENIED';

  const required = [
    'cardNumber',
    'name',
    'employeeEmail',
    'position',
    'employmentStatus',
    'civilStatus',
    'entranceToDuty',
    'directorateOffice',
    'initialVlBalance',
    'initialSlBalance',
    'createdByUid',
    'updatedByUid',
    'createdAt',
    'updatedAt',
  ];
  const allowed = [...required, 'section', 'employeeUid', 'positionHistory'];
  const validSections = new Set(['', 'AGS', 'BSM', 'FIN', 'FM', 'OBM', 'QA']);
  const keys = Object.keys(data);
  if (!required.every((k) => k in data) || !keys.every((k) => allowed.includes(k))) {
    return 'PERMISSION_DENIED';
  }
  const isValidPositionHistory = (val: unknown): boolean => {
    if (!Array.isArray(val) || val.length > 20) return false;
    return val.every((entry) => {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return false;
      const rec = entry as Record<string, unknown>;
      const entryKeys = Object.keys(rec);
      if (
        !('position' in rec) ||
        !('effectiveDate' in rec) ||
        !entryKeys.every((k) => k === 'position' || k === 'effectiveDate' || k === 'cardNumber')
      ) {
        return false;
      }
      return (
        isBoundedString(rec.position, 1, 160) &&
        isBoundedString(rec.effectiveDate, 0, 40) &&
        (!('cardNumber' in rec) || isBoundedString(rec.cardNumber, 0, 40))
      );
    });
  };
  if (
    !isBoundedString(data.cardNumber, 0, 40) ||
    !isBoundedString(data.name, 1, 160) ||
    !isBoundedString(data.employeeEmail, 0, 254) ||
    data.employeeEmail !== data.employeeEmail.toLowerCase() ||
    (data.employeeEmail !== '' && (data.employeeEmail.length < 3 || !EMAIL_REGEX.test(data.employeeEmail))) ||
    ('employeeUid' in data && data.employeeUid !== '' && !isValidId(data.employeeUid)) ||
    !isBoundedString(data.position, 0, 160) ||
    ('positionHistory' in data && !isValidPositionHistory(data.positionHistory)) ||
    !isBoundedString(data.employmentStatus, 0, 80) ||
    !isBoundedString(data.civilStatus, 0, 60) ||
    !isBoundedString(data.entranceToDuty, 0, 80) ||
    !isBoundedString(data.directorateOffice, 0, 120) ||
    ('section' in data && (typeof data.section !== 'string' || !validSections.has(data.section))) ||
    !isNonNegativeNumber(data.initialVlBalance) ||
    !isNonNegativeNumber(data.initialSlBalance) ||
    !isValidId(data.createdByUid) ||
    data.updatedByUid !== auth.uid
  ) {
    return 'PERMISSION_DENIED';
  }

  if (op === 'create') {
    return data.createdByUid === auth.uid &&
      data.createdAt === REQUEST_TIME &&
      data.updatedAt === REQUEST_TIME
      ? 'ALLOW'
      : 'PERMISSION_DENIED';
  }

  if (!existingData) return 'PERMISSION_DENIED';
  if (
    data.createdByUid !== existingData.createdByUid ||
    data.createdAt !== existingData.createdAt ||
    data.updatedAt !== REQUEST_TIME
  ) {
    return 'PERMISSION_DENIED';
  }

  const changedKeys = new Set<string>();
  for (const k of new Set([...Object.keys(existingData), ...keys])) {
    if (existingData[k] !== data[k]) {
      changedKeys.add(k);
    }
  }

  if (admin) {
    return 'ALLOW';
  }

  const employeeAllowedChangedKeys = new Set([
    'employeeEmail',
    'employeeUid',
    'updatedByUid',
    'updatedAt',
  ]);
  const onlyAllowedEmailKeys = Array.from(changedKeys).every((k) =>
    employeeAllowedChangedKeys.has(k),
  );
  if (!onlyAllowedEmailKeys) {
    return 'PERMISSION_DENIED';
  }
  if (data.employeeEmail !== auth.email.toLowerCase() || data.employeeUid !== auth.uid) {
    return 'PERMISSION_DENIED';
  }
  const existingEmail = String(existingData.employeeEmail ?? '');
  const existingUid = String(existingData.employeeUid ?? '');
  const canClaimOrUpdate =
    (existingEmail === '' && (existingUid === '' || existingUid === auth.uid)) ||
    existingEmail === auth.email.toLowerCase() ||
    existingUid === auth.uid;

  return canClaimOrUpdate ? 'ALLOW' : 'PERMISSION_DENIED';
}

function evaluateLeaveEntryCreate(
  auth: AuthContext | null,
  adminsDb: Record<string, { email: string }>,
  pathEmployeeId: string,
  entryId: string,
  data: Record<string, unknown>,
  parentExists: boolean,
): 'ALLOW' | 'PERMISSION_DENIED' {
  if (!isAdmin(auth, adminsDb) || !isValidId(pathEmployeeId) || !isValidId(entryId) || !auth) {
    return 'PERMISSION_DENIED';
  }
  const required = [
    'employeeId',
    'year',
    'period',
    'particulars',
    'vlEarned',
    'vlDeduction',
    'slEarned',
    'slDeduction',
    'createdByUid',
    'updatedByUid',
    'createdAt',
    'updatedAt',
  ];
  const optionalLiteral = [
    'rowKind',
    'vlWopay',
    'vlRemarks',
    'slWopay',
    'slRemarks',
    'vlEarnedText',
    'slEarnedText',
    'vlDeductionText',
    'slDeductionText',
    'vlBalanceText',
    'slBalanceText',
    'isScannedLiteral',
  ];
  const allowed = [...required, ...optionalLiteral];
  const validRowKinds = new Set(['entry', 'brought_forward', 'subtotal', 'note']);
  const keys = Object.keys(data);
  if (!required.every((k) => k in data) || !keys.every((k) => allowed.includes(k))) {
    return 'PERMISSION_DENIED';
  }
  if (
    data.employeeId !== pathEmployeeId ||
    !isBoundedString(data.year, 0, 10) ||
    !isBoundedString(data.period, 0, 40) ||
    !isBoundedString(data.particulars, 0, 300) ||
    !isNonNegativeNumber(data.vlEarned) ||
    !isNonNegativeNumber(data.vlDeduction) ||
    !isNonNegativeNumber(data.slEarned) ||
    !isNonNegativeNumber(data.slDeduction) ||
    ('rowKind' in data && (typeof data.rowKind !== 'string' || !validRowKinds.has(data.rowKind))) ||
    ('vlWopay' in data && !isBoundedString(data.vlWopay, 0, 40)) ||
    ('vlRemarks' in data && !isBoundedString(data.vlRemarks, 0, 200)) ||
    ('slWopay' in data && !isBoundedString(data.slWopay, 0, 40)) ||
    ('slRemarks' in data && !isBoundedString(data.slRemarks, 0, 200)) ||
    ('vlEarnedText' in data && !isBoundedString(data.vlEarnedText, 0, 30)) ||
    ('slEarnedText' in data && !isBoundedString(data.slEarnedText, 0, 30)) ||
    ('vlDeductionText' in data && !isBoundedString(data.vlDeductionText, 0, 30)) ||
    ('slDeductionText' in data && !isBoundedString(data.slDeductionText, 0, 30)) ||
    ('vlBalanceText' in data && !isBoundedString(data.vlBalanceText, 0, 40)) ||
    ('slBalanceText' in data && !isBoundedString(data.slBalanceText, 0, 40)) ||
    ('isScannedLiteral' in data && typeof data.isScannedLiteral !== 'boolean') ||
    data.createdByUid !== auth.uid ||
    data.updatedByUid !== auth.uid ||
    data.createdAt !== REQUEST_TIME ||
    data.updatedAt !== REQUEST_TIME ||
    !parentExists
  ) {
    return 'PERMISSION_DENIED';
  }
  return 'ALLOW';
}

function evaluateLeaveEntryList(
  auth: AuthContext | null,
  adminsDb: Record<string, { email: string }>,
  parentExists: boolean,
  queryLimit?: number | null,
): 'ALLOW' | 'PERMISSION_DENIED' {
  if (isAdmin(auth, adminsDb)) return 'ALLOW';
  return parentExists &&
    typeof queryLimit === 'number' &&
    Number.isInteger(queryLimit) &&
    queryLimit > 0 &&
    queryLimit <= 1500
    ? 'ALLOW'
    : 'PERMISSION_DENIED';
}

test('firestore.rules file contains all RBAC and Eight Pillars primitives', () => {
  assert.match(RULES_TEXT, /match \/\{document=\*\*\} \{\s*allow read, write: if false;/);
  assert.match(RULES_TEXT, /isPrimaryAdmin/);
  assert.match(RULES_TEXT, /isCurrentPrimaryEmail/);
  assert.match(RULES_TEXT, /isListedAdmin/);
  assert.match(RULES_TEXT, /christiansuico678@gmail\.com/);
  assert.match(RULES_TEXT, /isValidAdminRecord/);
  assert.match(RULES_TEXT, /isValidPrimaryAdminConfig/);
  assert.match(RULES_TEXT, /isValidRosterSyncConfig/);
  assert.match(RULES_TEXT, /isValidEmployeeSection/);
  assert.match(RULES_TEXT, /isValidEmployeeCard/);
  assert.match(RULES_TEXT, /isValidLeaveEntryRecord/);
  assert.match(RULES_TEXT, /isSafeProfilePhotoUrl/);
  assert.match(RULES_TEXT, /isValidUserProfileSummary/);
  assert.match(RULES_TEXT, /affectedKeys\(\)\.hasOnly/);
});

test('Dirty Dozen 1-5: Auth, PII isolation, admin privilege escalation, primary admin protection', () => {
  const primaryAuth: AuthContext = { uid: 'uid-primary', email: PRIMARY_ADMIN, emailVerified: true };
  const coAdminAuth: AuthContext = { uid: 'uid-co', email: 'coadmin@gmail.com', emailVerified: true };
  const empAuth: AuthContext = { uid: 'uid-emp', email: 'juan@gmail.com', emailVerified: true };
  const adminsDb = {
    [emailKey('coadmin@gmail.com')]: { email: 'coadmin@gmail.com' },
  };

  // 1. Unauthenticated PII/admin read denied; bounded read-only employee card lookup allowed
  assert.equal(evaluateUserRead(null, 'get', 'uid-primary'), 'PERMISSION_DENIED');
  assert.equal(evaluateEmployeeRead(null, 'get', adminsDb, 'emp-1', { employeeEmail: '', name: 'AMOYAN, MARK RAY E.' }), 'ALLOW');
  assert.equal(evaluateEmployeeRead(null, 'list', adminsDb, 'emp-1', { employeeEmail: '', name: 'AMOYAN, MARK RAY E.' }, 100), 'ALLOW');
  assert.equal(evaluateEmployeeRead(null, 'list', adminsDb, 'emp-1', { employeeEmail: '', name: 'AMOYAN, MARK RAY E.' }, null), 'PERMISSION_DENIED');
  assert.equal(evaluateEmployeeRead(null, 'list', adminsDb, 'emp-1', { employeeEmail: '', name: 'AMOYAN, MARK RAY E.' }, 250), 'PERMISSION_DENIED');

  // 2. Cross-user PII read
  assert.equal(evaluateUserRead(empAuth, 'get', 'uid-primary'), 'PERMISSION_DENIED');

  // 3. Blanket list on /users
  assert.equal(evaluateUserRead(primaryAuth, 'list'), 'PERMISSION_DENIED');

  // 4. Non-admin self-promotion on /admins
  assert.equal(
    evaluateAdminWrite(empAuth, 'create', emailKey('juan@gmail.com'), adminsDb, {
      email: 'juan@gmail.com',
      displayName: 'Juan',
      addedByUid: empAuth.uid,
      addedByEmail: empAuth.email,
      createdAt: REQUEST_TIME,
      updatedAt: REQUEST_TIME,
    }),
    'PERMISSION_DENIED',
  );

  // 5. Primary admin removal blocked even for co-admin
  assert.equal(
    evaluateAdminWrite(coAdminAuth, 'delete', emailKey(PRIMARY_ADMIN), adminsDb, undefined, {
      email: PRIMARY_ADMIN,
    }),
    'PERMISSION_DENIED',
  );

  // Positive: primary admin can add and remove co-admin
  assert.equal(
    evaluateAdminWrite(primaryAuth, 'create', emailKey('newadmin@gmail.com'), adminsDb, {
      email: 'newadmin@gmail.com',
      displayName: 'New Admin',
      addedByUid: primaryAuth.uid,
      addedByEmail: primaryAuth.email,
      createdAt: REQUEST_TIME,
      updatedAt: REQUEST_TIME,
    }),
    'ALLOW',
  );
  assert.equal(
    evaluateAdminWrite(primaryAuth, 'delete', emailKey('coadmin@gmail.com'), adminsDb, undefined, {
      email: 'coadmin@gmail.com',
    }),
    'ALLOW',
  );

  // Co-admin or non-admin cannot hijack Primary Admin or delete /appConfig/primaryAdmin
  assert.equal(
    evaluatePrimaryAdminConfigOp(coAdminAuth, 'create', 'primaryAdmin', adminsDb, null, {
      email: coAdminAuth.email,
      updatedByUid: coAdminAuth.uid,
      updatedByEmail: coAdminAuth.email,
      createdAt: REQUEST_TIME,
      updatedAt: REQUEST_TIME,
    }),
    'PERMISSION_DENIED',
  );
  assert.equal(
    evaluatePrimaryAdminConfigOp(empAuth, 'get', 'primaryAdmin', adminsDb, null),
    'PERMISSION_DENIED',
  );
  assert.equal(
    evaluatePrimaryAdminConfigOp(primaryAuth, 'delete', 'primaryAdmin', adminsDb, {
      email: 'coadmin@gmail.com',
      createdAt: '2026-01-01',
    }),
    'PERMISSION_DENIED',
  );
  // Target must exist in /admins (existsAfter)
  assert.equal(
    evaluatePrimaryAdminConfigOp(primaryAuth, 'create', 'primaryAdmin', adminsDb, null, {
      email: 'unlisted@gmail.com',
      updatedByUid: primaryAuth.uid,
      updatedByEmail: primaryAuth.email,
      createdAt: REQUEST_TIME,
      updatedAt: REQUEST_TIME,
    }),
    'PERMISSION_DENIED',
  );

  // Primary admin transfers Primary Admin to co-admin atomically
  assert.equal(
    evaluatePrimaryAdminConfigOp(primaryAuth, 'create', 'primaryAdmin', adminsDb, null, {
      email: 'coadmin@gmail.com',
      updatedByUid: primaryAuth.uid,
      updatedByEmail: primaryAuth.email,
      createdAt: REQUEST_TIME,
      updatedAt: REQUEST_TIME,
    }),
    'ALLOW',
  );

  // After transfer: new primary cannot be deleted, old primary can be deleted and can no longer transfer
  const transferredDoc = { email: 'coadmin@gmail.com', createdAt: '2026-01-01' };
  const adminsAfterTransfer = {
    ...adminsDb,
    [emailKey(PRIMARY_ADMIN)]: { email: PRIMARY_ADMIN },
  };
  assert.equal(
    evaluateAdminWrite(
      primaryAuth,
      'delete',
      emailKey('coadmin@gmail.com'),
      adminsAfterTransfer,
      undefined,
      { email: 'coadmin@gmail.com' },
      transferredDoc,
    ),
    'PERMISSION_DENIED',
  );
  assert.equal(
    evaluateAdminWrite(
      coAdminAuth,
      'delete',
      emailKey(PRIMARY_ADMIN),
      adminsAfterTransfer,
      undefined,
      { email: PRIMARY_ADMIN },
      transferredDoc,
    ),
    'ALLOW',
  );
  assert.equal(
    evaluatePrimaryAdminConfigOp(
      primaryAuth,
      'update',
      'primaryAdmin',
      adminsAfterTransfer,
      transferredDoc,
      {
        email: PRIMARY_ADMIN,
        updatedByUid: primaryAuth.uid,
        updatedByEmail: primaryAuth.email,
        createdAt: '2026-01-01',
        updatedAt: REQUEST_TIME,
      },
    ),
    'PERMISSION_DENIED',
  );
});

test('Dirty Dozen 6-12: Read-only self-view isolation, mutation blocking, ghost keys, timestamps, IDs', () => {
  const coAdminAuth: AuthContext = { uid: 'uid-co', email: 'coadmin@gmail.com', emailVerified: true };
  const juanAuth: AuthContext = { uid: 'uid-juan', email: 'juan@gmail.com', emailVerified: true };
  const anaAuth: AuthContext = { uid: 'uid-ana', email: 'ana@gmail.com', emailVerified: true };
  const adminsDb = {
    [emailKey('coadmin@gmail.com')]: { email: 'coadmin@gmail.com' },
  };

  const validEmployee = {
    cardNumber: '1',
    name: 'DELA CRUZ, JUAN',
    employeeEmail: 'juan@gmail.com',
    position: 'CLERK III',
    employmentStatus: 'Permanent',
    civilStatus: 'Single',
    entranceToDuty: '2025-01-01',
    directorateOffice: 'NCR',
    initialVlBalance: 5,
    initialSlBalance: 5,
    createdByUid: 'uid-co',
    updatedByUid: 'uid-co',
    createdAt: REQUEST_TIME,
    updatedAt: REQUEST_TIME,
  };

  // 6. Read-only lookup requires bounded query and valid IDs; unauthenticated/employee writes remain denied
  assert.equal(evaluateEmployeeRead(anaAuth, 'get', adminsDb, '../bad', { employeeEmail: 'juan@gmail.com', name: 'DELA CRUZ, JUAN' }), 'PERMISSION_DENIED');
  assert.equal(evaluateEmployeeRead(anaAuth, 'get', adminsDb, 'emp-2', { employeeEmail: '', name: '' }), 'PERMISSION_DENIED');
  assert.equal(evaluateEmployeeRead(anaAuth, 'list', adminsDb, 'emp-2', { employeeEmail: '', name: '' }, 500), 'PERMISSION_DENIED');
  assert.equal(evaluateEmployeeRead(juanAuth, 'get', adminsDb, 'emp-1', { employeeEmail: 'juan@gmail.com', name: 'DELA CRUZ, JUAN' }), 'ALLOW');
  assert.equal(
    evaluateEmployeeWrite(null, 'update', adminsDb, 'emp-1', { ...validEmployee, initialVlBalance: 999 }, validEmployee),
    'PERMISSION_DENIED',
  );

  // 7 & 8. Read-only employee Juan cannot update own card or create leave entry
  assert.equal(
    evaluateEmployeeWrite(juanAuth, 'update', adminsDb, 'emp-1', { ...validEmployee, initialVlBalance: 999, updatedByUid: juanAuth.uid }, validEmployee),
    'PERMISSION_DENIED',
  );
  assert.equal(
    evaluateLeaveEntryCreate(
      juanAuth,
      adminsDb,
      'emp-1',
      'entry-1',
      {
        employeeId: 'emp-1',
        year: '2026',
        period: '01/31',
        particulars: 'VL',
        vlEarned: 100,
        vlDeduction: 0,
        slEarned: 0,
        slDeduction: 0,
        createdByUid: juanAuth.uid,
        updatedByUid: juanAuth.uid,
        createdAt: REQUEST_TIME,
        updatedAt: REQUEST_TIME,
      },
      true,
    ),
    'PERMISSION_DENIED',
  );

  // 9. Ghost key injection by admin
  assert.equal(
    evaluateEmployeeWrite(coAdminAuth, 'create', adminsDb, 'emp-1', { ...validEmployee, isSuperAdmin: true }),
    'PERMISSION_DENIED',
  );

  // 10. Forged timestamp / createdByUid spoofing
  assert.equal(
    evaluateEmployeeWrite(coAdminAuth, 'create', adminsDb, 'emp-1', { ...validEmployee, createdAt: '2020-01-01' }),
    'PERMISSION_DENIED',
  );
  assert.equal(
    evaluateEmployeeWrite(coAdminAuth, 'create', adminsDb, 'emp-1', { ...validEmployee, createdByUid: 'someone-else' }),
    'PERMISSION_DENIED',
  );

  // 11. ID poisoning & value poisoning
  assert.equal(evaluateEmployeeWrite(coAdminAuth, 'create', adminsDb, '../bad', validEmployee), 'PERMISSION_DENIED');
  assert.equal(
    evaluateEmployeeWrite(coAdminAuth, 'update', adminsDb, 'emp-1', { ...validEmployee, initialVlBalance: -5 }, validEmployee),
    'PERMISSION_DENIED',
  );

  // 12. Orphaned / cross-employee LeaveEntryRecord
  assert.equal(
    evaluateLeaveEntryCreate(
      coAdminAuth,
      adminsDb,
      'empA',
      'entry-1',
      {
        employeeId: 'empB',
        year: '2026',
        period: '01/31',
        particulars: 'SL',
        vlEarned: 0,
        vlDeduction: 0,
        slEarned: 0,
        slDeduction: 1,
        createdByUid: coAdminAuth.uid,
        updatedByUid: coAdminAuth.uid,
        createdAt: REQUEST_TIME,
        updatedAt: REQUEST_TIME,
      },
      true,
    ),
    'PERMISSION_DENIED',
  );

  // Positive control: co-admin creates employee with valid section and entry
  assert.equal(
    evaluateEmployeeWrite(coAdminAuth, 'create', adminsDb, 'emp-1', { ...validEmployee, section: 'BSM' }),
    'ALLOW',
  );
  // Blocked: invalid section code outside ['','AGS','BSM','FIN','FM','OBM','QA']
  assert.equal(
    evaluateEmployeeWrite(coAdminAuth, 'create', adminsDb, 'emp-1', { ...validEmployee, section: 'OTHER' }),
    'PERMISSION_DENIED',
  );
  assert.equal(
    evaluateLeaveEntryCreate(
      coAdminAuth,
      adminsDb,
      'emp-1',
      'entry-1',
      {
        employeeId: 'emp-1',
        year: '2026',
        period: '01/31',
        particulars: 'SL',
        vlEarned: 0,
        vlDeduction: 0,
        slEarned: 0,
        slDeduction: 1,
        createdByUid: coAdminAuth.uid,
        updatedByUid: coAdminAuth.uid,
        createdAt: REQUEST_TIME,
        updatedAt: REQUEST_TIME,
      },
      true,
    ),
    'ALLOW',
  );
});

test('Literal scanned LeaveEntryRecord fields, blank position/year/period, and 1500 entry list cap', () => {
  assert.match(RULES_TEXT, /isBoundedString\(data\.position, 0, 160\)/);
  assert.match(RULES_TEXT, /isBoundedString\(data\.year, 0, 10\)/);
  assert.match(RULES_TEXT, /isBoundedString\(data\.period, 0, 40\)/);
  assert.match(RULES_TEXT, /isBoundedString\(data\.particulars, 0, 300\)/);
  assert.match(RULES_TEXT, /request\.query\.limit <= 1500/);
  assert.match(RULES_TEXT, /'rowKind'/);
  assert.match(RULES_TEXT, /'isScannedLiteral'/);
  assert.match(RULES_TEXT, /'vlWopay'/);
  assert.match(RULES_TEXT, /'vlRemarks'/);

  const coAdminAuth: AuthContext = { uid: 'uid-co', email: 'coadmin@gmail.com', emailVerified: true };
  const adminsDb = { [emailKey('coadmin@gmail.com')]: { email: 'coadmin@gmail.com' } };

  // Blank position permitted on admin card creation
  assert.equal(
    evaluateEmployeeWrite(coAdminAuth, 'create', adminsDb, 'emp-blank-pos', {
      cardNumber: '1',
      name: 'POLICIOS, Eden Charity',
      employeeEmail: '',
      position: '',
      employmentStatus: 'Permanent',
      civilStatus: 'Single',
      entranceToDuty: '6/16/14',
      directorateOffice: '',
      initialVlBalance: 0,
      initialSlBalance: 0,
      createdByUid: coAdminAuth.uid,
      updatedByUid: coAdminAuth.uid,
      createdAt: REQUEST_TIME,
      updatedAt: REQUEST_TIME,
    }),
    'ALLOW',
  );

  // positionHistory rules and bounds
  assert.match(RULES_TEXT, /isValidPositionHistoryEntry/);
  assert.match(RULES_TEXT, /isValidPositionHistoryList/);
  assert.match(RULES_TEXT, /'positionHistory'/);

  const baseEmp = {
    cardNumber: '5',
    name: 'POLICIOS, EDEN CHARITY M.',
    employeeEmail: 'policios@gmail.com',
    employeeUid: 'uid-policios',
    position: 'STATISTICIAN II',
    employmentStatus: 'Permanent',
    civilStatus: 'Single',
    entranceToDuty: '6/16/14',
    directorateOffice: 'DDN',
    initialVlBalance: 0,
    initialSlBalance: 0,
    createdByUid: coAdminAuth.uid,
    updatedByUid: coAdminAuth.uid,
    createdAt: REQUEST_TIME,
    updatedAt: REQUEST_TIME,
  };
  const validHistory = [
    { position: 'GOA - 1', effectiveDate: '6/16/14', cardNumber: '1' },
    { position: 'STATISTICIAN II', effectiveDate: '2023' },
  ];
  assert.equal(
    evaluateEmployeeWrite(coAdminAuth, 'create', adminsDb, 'emp-hist', {
      ...baseEmp,
      positionHistory: validHistory,
    }),
    'ALLOW',
  );
  assert.equal(
    evaluateEmployeeWrite(coAdminAuth, 'create', adminsDb, 'emp-hist-empty', {
      ...baseEmp,
      positionHistory: [],
    }),
    'ALLOW',
  );
  // > 20 entries denied
  assert.equal(
    evaluateEmployeeWrite(coAdminAuth, 'create', adminsDb, 'emp-hist-21', {
      ...baseEmp,
      positionHistory: Array.from({ length: 21 }, (_, i) => ({
        position: `ROLE ${i}`,
        effectiveDate: '2023',
      })),
    }),
    'PERMISSION_DENIED',
  );
  // Ghost key inside entry, empty position, oversized field, non-list denied
  assert.equal(
    evaluateEmployeeWrite(coAdminAuth, 'create', adminsDb, 'emp-hist-ghost', {
      ...baseEmp,
      positionHistory: [{ position: 'GOA - 1', effectiveDate: '2014', salary: 99999 }],
    }),
    'PERMISSION_DENIED',
  );
  assert.equal(
    evaluateEmployeeWrite(coAdminAuth, 'create', adminsDb, 'emp-hist-blank', {
      ...baseEmp,
      positionHistory: [{ position: '', effectiveDate: '2014' }],
    }),
    'PERMISSION_DENIED',
  );
  assert.equal(
    evaluateEmployeeWrite(coAdminAuth, 'create', adminsDb, 'emp-hist-long', {
      ...baseEmp,
      positionHistory: [{ position: 'GOA - 1', effectiveDate: '2'.repeat(41) }],
    }),
    'PERMISSION_DENIED',
  );
  assert.equal(
    evaluateEmployeeWrite(coAdminAuth, 'create', adminsDb, 'emp-hist-str', {
      ...baseEmp,
      positionHistory: '[]',
    }),
    'PERMISSION_DENIED',
  );
  // Read-only employee cannot tamper with positionHistory
  const empAuth: AuthContext = {
    uid: 'uid-policios',
    email: 'policios@gmail.com',
    emailVerified: true,
  };
  assert.equal(
    evaluateEmployeeWrite(
      empAuth,
      'update',
      adminsDb,
      'emp-hist',
      {
        ...baseEmp,
        positionHistory: [{ position: 'DIRECTOR', effectiveDate: '2026' }],
        updatedByUid: empAuth.uid,
        updatedAt: REQUEST_TIME,
      },
      { ...baseEmp, positionHistory: validHistory },
    ),
    'PERMISSION_DENIED',
  );

  const baseLiteralEntry = {
    employeeId: 'emp-1',
    year: '',
    period: '',
    particulars: 'BAL. BROUGHT FORWARD',
    vlEarned: 0,
    vlDeduction: 0,
    slEarned: 0,
    slDeduction: 0,
    rowKind: 'brought_forward',
    vlWopay: '0.5',
    vlRemarks: 'pencil note',
    slWopay: '',
    slRemarks: 'verified',
    vlEarnedText: '',
    slEarnedText: '',
    vlDeductionText: '(1)',
    slDeductionText: '',
    vlBalanceText: '- 0 -',
    slBalanceText: '30',
    isScannedLiteral: true,
    createdByUid: coAdminAuth.uid,
    updatedByUid: coAdminAuth.uid,
    createdAt: REQUEST_TIME,
    updatedAt: REQUEST_TIME,
  };

  assert.equal(evaluateLeaveEntryCreate(coAdminAuth, adminsDb, 'emp-1', 'e-1', baseLiteralEntry, true), 'ALLOW');
  assert.equal(
    evaluateLeaveEntryCreate(coAdminAuth, adminsDb, 'emp-1', 'e-2', { ...baseLiteralEntry, particulars: 'x'.repeat(300) }, true),
    'ALLOW',
  );

  // Reject ghost key, invalid rowKind, oversized vlRemarks, non-bool isScannedLiteral, oversized period/year
  assert.equal(
    evaluateLeaveEntryCreate(coAdminAuth, adminsDb, 'emp-1', 'e-bad1', { ...baseLiteralEntry, ghostKey: 'nope' }, true),
    'PERMISSION_DENIED',
  );
  assert.equal(
    evaluateLeaveEntryCreate(coAdminAuth, adminsDb, 'emp-1', 'e-bad2', { ...baseLiteralEntry, rowKind: 'header' }, true),
    'PERMISSION_DENIED',
  );
  assert.equal(
    evaluateLeaveEntryCreate(coAdminAuth, adminsDb, 'emp-1', 'e-bad3', { ...baseLiteralEntry, vlRemarks: 'r'.repeat(201) }, true),
    'PERMISSION_DENIED',
  );
  assert.equal(
    evaluateLeaveEntryCreate(coAdminAuth, adminsDb, 'emp-1', 'e-bad4', { ...baseLiteralEntry, isScannedLiteral: 'true' }, true),
    'PERMISSION_DENIED',
  );
  assert.equal(
    evaluateLeaveEntryCreate(coAdminAuth, adminsDb, 'emp-1', 'e-bad5', { ...baseLiteralEntry, period: 'p'.repeat(41) }, true),
    'PERMISSION_DENIED',
  );
  assert.equal(
    evaluateLeaveEntryCreate(coAdminAuth, adminsDb, 'emp-1', 'e-bad6', { ...baseLiteralEntry, year: '2'.repeat(11) }, true),
    'PERMISSION_DENIED',
  );

  // Entries list limit bumped to 1500
  assert.equal(evaluateLeaveEntryList(null, adminsDb, true, 1500), 'ALLOW');
  assert.equal(evaluateLeaveEntryList(null, adminsDb, true, 1501), 'PERMISSION_DENIED');
  assert.equal(evaluateLeaveEntryList(null, adminsDb, true, null), 'PERMISSION_DENIED');
  assert.equal(evaluateLeaveEntryList(null, adminsDb, false, 100), 'PERMISSION_DENIED');
});

test('Self-service profile edits: admins and read-only employees can update own displayName, photo, and contact safely', () => {
  const empAuth: AuthContext = { uid: 'uid-emp-1', email: 'juan@gmail.com', emailVerified: true };
  const otherAuth: AuthContext = { uid: 'uid-other', email: 'ana@gmail.com', emailVerified: true };
  const unverifiedAuth: AuthContext = { uid: 'uid-emp-1', email: 'juan@gmail.com', emailVerified: false };

  const existingUserDoc = {
    uid: 'uid-emp-1',
    displayName: 'Juan Dela Cruz',
    email: 'juan@gmail.com',
    photoURL: '',
    createdAt: '2026-01-01T00:00:00Z',
    lastLoginAt: '2026-12-08T00:00:00Z',
  };

  // Positive: verified owner updates displayName, customPhotoURL & contactNumber with server timestamp
  assert.equal(
    evaluateUserProfileUpdate(empAuth, 'uid-emp-1', existingUserDoc, {
      ...existingUserDoc,
      displayName: 'Juan M. Dela Cruz',
      customPhotoURL: 'data:image/jpeg;base64,AAAA',
      contactNumber: '+63 917 123 4567',
      updatedAt: REQUEST_TIME,
    }),
    'ALLOW',
  );

  // Blocked: empty displayName
  assert.equal(
    evaluateUserProfileUpdate(empAuth, 'uid-emp-1', existingUserDoc, {
      ...existingUserDoc,
      displayName: '',
      updatedAt: REQUEST_TIME,
    }),
    'PERMISSION_DENIED',
  );

  // Blocked: cross-user update
  assert.equal(
    evaluateUserProfileUpdate(otherAuth, 'uid-emp-1', existingUserDoc, {
      ...existingUserDoc,
      contactNumber: '09171234567',
      updatedAt: REQUEST_TIME,
    }),
    'PERMISSION_DENIED',
  );

  // Blocked: unverified email
  assert.equal(
    evaluateUserProfileUpdate(unverifiedAuth, 'uid-emp-1', existingUserDoc, {
      ...existingUserDoc,
      contactNumber: '09171234567',
      updatedAt: REQUEST_TIME,
    }),
    'PERMISSION_DENIED',
  );

  // Blocked: unsafe SVG / javascript URL
  assert.equal(
    evaluateUserProfileUpdate(empAuth, 'uid-emp-1', existingUserDoc, {
      ...existingUserDoc,
      customPhotoURL: 'data:image/svg+xml;base64,PHN2Zz4=',
      updatedAt: REQUEST_TIME,
    }),
    'PERMISSION_DENIED',
  );
  assert.equal(
    evaluateUserProfileUpdate(empAuth, 'uid-emp-1', existingUserDoc, {
      ...existingUserDoc,
      customPhotoURL: 'javascript:alert(1)',
      updatedAt: REQUEST_TIME,
    }),
    'PERMISSION_DENIED',
  );

  // Blocked: invalid contact chars or oversized phone
  assert.equal(
    evaluateUserProfileUpdate(empAuth, 'uid-emp-1', existingUserDoc, {
      ...existingUserDoc,
      contactNumber: '<script>123</script>',
      updatedAt: REQUEST_TIME,
    }),
    'PERMISSION_DENIED',
  );

  // Blocked: ghost role field or forged timestamp
  assert.equal(
    evaluateUserProfileUpdate(empAuth, 'uid-emp-1', existingUserDoc, {
      ...existingUserDoc,
      role: 'admin',
      updatedAt: REQUEST_TIME,
    }),
    'PERMISSION_DENIED',
  );
  assert.equal(
    evaluateUserProfileUpdate(empAuth, 'uid-emp-1', existingUserDoc, {
      ...existingUserDoc,
      contactNumber: '09171234567',
      updatedAt: '2026-12-08T00:00:00Z',
    }),
    'PERMISSION_DENIED',
  );
});

test('/userProfiles directory allows owner sync and admin lookup while isolating other employees', () => {
  const adminAuth: AuthContext = { uid: 'uid-admin', email: 'coadmin@gmail.com', emailVerified: true };
  const juanAuth: AuthContext = { uid: 'uid-juan', email: 'juan@gmail.com', emailVerified: true };
  const anaAuth: AuthContext = { uid: 'uid-ana', email: 'ana@gmail.com', emailVerified: true };
  const adminsDb = {
    [emailKey('coadmin@gmail.com')]: { email: 'coadmin@gmail.com' },
  };
  const juanKey = emailKey('juan@gmail.com');

  // Reads: admin and Juan can get; Ana, unauth, and list queries are denied
  assert.equal(evaluateUserProfileDirectoryRead(adminAuth, 'get', adminsDb, juanKey), 'ALLOW');
  assert.equal(evaluateUserProfileDirectoryRead(juanAuth, 'get', adminsDb, juanKey), 'ALLOW');
  assert.equal(evaluateUserProfileDirectoryRead(anaAuth, 'get', adminsDb, juanKey), 'PERMISSION_DENIED');
  assert.equal(evaluateUserProfileDirectoryRead(null, 'get', adminsDb, juanKey), 'PERMISSION_DENIED');
  assert.equal(evaluateUserProfileDirectoryRead(adminAuth, 'list', adminsDb), 'PERMISSION_DENIED');

  // Writes: Juan can sync his own summary; Admin or Ana cannot overwrite Juan's directory entry
  const validSummary = {
    uid: 'uid-juan',
    email: 'juan@gmail.com',
    displayName: 'Juan Dela Cruz',
    photoURL: '',
    customPhotoURL: 'data:image/jpeg;base64,AAAA',
    contactNumber: '+63 917 555 1234',
    updatedAt: REQUEST_TIME,
  };
  assert.equal(evaluateUserProfileDirectoryWrite(juanAuth, juanKey, validSummary), 'ALLOW');
  assert.equal(evaluateUserProfileDirectoryWrite(adminAuth, juanKey, validSummary), 'PERMISSION_DENIED');
  assert.equal(evaluateUserProfileDirectoryWrite(anaAuth, juanKey, validSummary), 'PERMISSION_DENIED');
});

test('Read-only employee can link or update only their own verified email while card fields stay immutable', () => {
  const amoyanAuth: AuthContext = { uid: 'uid-amoyan', email: 'amoyan@gmail.com', emailVerified: true };
  const amoyanNewEmailAuth: AuthContext = {
    uid: 'uid-amoyan',
    email: 'mark.amoyan@gmail.com',
    emailVerified: true,
  };
  const unverifiedAuth: AuthContext = {
    uid: 'uid-amoyan',
    email: 'amoyan@gmail.com',
    emailVerified: false,
  };
  const strangerAuth: AuthContext = { uid: 'uid-stranger', email: 'stranger@gmail.com', emailVerified: true };
  const adminsDb = {
    [emailKey('coadmin@gmail.com')]: { email: 'coadmin@gmail.com' },
  };

  const unclaimedCard = {
    cardNumber: '1',
    name: 'AMOYAN, MARK RAY E.',
    employeeEmail: '',
    position: 'CLERK III',
    employmentStatus: 'Permanent',
    civilStatus: 'Single',
    entranceToDuty: 'July 20, 2015',
    directorateOffice: 'DDN',
    initialVlBalance: 19.097,
    initialSlBalance: 24.417,
    createdByUid: 'uid-co',
    updatedByUid: 'uid-co',
    createdAt: '2026-01-01',
    updatedAt: '2026-01-01',
  };

  // Unverified email cannot link card
  assert.equal(
    evaluateEmployeeWrite(
      unverifiedAuth,
      'update',
      adminsDb,
      'emp-1',
      {
        ...unclaimedCard,
        employeeEmail: 'amoyan@gmail.com',
        employeeUid: unverifiedAuth.uid,
        updatedByUid: unverifiedAuth.uid,
        updatedAt: REQUEST_TIME,
      },
      unclaimedCard,
    ),
    'PERMISSION_DENIED',
  );

  // Verified employee links their own email to unclaimed card
  assert.equal(
    evaluateEmployeeWrite(
      amoyanAuth,
      'update',
      adminsDb,
      'emp-1',
      {
        ...unclaimedCard,
        employeeEmail: 'amoyan@gmail.com',
        employeeUid: amoyanAuth.uid,
        updatedByUid: amoyanAuth.uid,
        updatedAt: REQUEST_TIME,
      },
      unclaimedCard,
    ),
    'ALLOW',
  );

  const claimedCard = {
    ...unclaimedCard,
    employeeEmail: 'amoyan@gmail.com',
    employeeUid: 'uid-amoyan',
    updatedByUid: 'uid-amoyan',
  };

  // Same employee (same UID) can update to a newly verified email
  assert.equal(
    evaluateEmployeeWrite(
      amoyanNewEmailAuth,
      'update',
      adminsDb,
      'emp-1',
      {
        ...claimedCard,
        employeeEmail: 'mark.amoyan@gmail.com',
        employeeUid: amoyanNewEmailAuth.uid,
        updatedByUid: amoyanNewEmailAuth.uid,
        updatedAt: REQUEST_TIME,
      },
      claimedCard,
    ),
    'ALLOW',
  );

  // Same employee CANNOT alter position, name, or initial balances while updating email
  assert.equal(
    evaluateEmployeeWrite(
      amoyanAuth,
      'update',
      adminsDb,
      'emp-1',
      {
        ...claimedCard,
        initialVlBalance: 99,
        updatedByUid: amoyanAuth.uid,
        updatedAt: REQUEST_TIME,
      },
      claimedCard,
    ),
    'PERMISSION_DENIED',
  );

  // Stranger cannot claim or overwrite an already claimed card
  assert.equal(
    evaluateEmployeeWrite(
      strangerAuth,
      'update',
      adminsDb,
      'emp-1',
      {
        ...claimedCard,
        employeeEmail: 'stranger@gmail.com',
        employeeUid: strangerAuth.uid,
        updatedByUid: strangerAuth.uid,
        updatedAt: REQUEST_TIME,
      },
      claimedCard,
    ),
    'PERMISSION_DENIED',
  );
});

test('/appConfig/rosterSync allows public get for fallback checks and enforces admin-only validated writes', () => {
  const coAdminAuth: AuthContext = { uid: 'uid-co', email: 'coadmin@gmail.com', emailVerified: true };
  const empAuth: AuthContext = { uid: 'uid-emp', email: 'juan@gmail.com', emailVerified: true };
  const adminsDb = {
    [emailKey('coadmin@gmail.com')]: { email: 'coadmin@gmail.com' },
  };

  assert.equal(evaluateRosterSyncConfigOp(null, 'get', 'rosterSync', adminsDb), 'ALLOW');
  assert.equal(evaluateRosterSyncConfigOp(null, 'list', 'rosterSync', adminsDb), 'PERMISSION_DENIED');
  assert.equal(evaluateRosterSyncConfigOp(coAdminAuth, 'delete', 'rosterSync', adminsDb), 'PERMISSION_DENIED');

  const validSync = {
    version: 1,
    syncedCount: 36,
    updatedAt: REQUEST_TIME,
  };
  assert.equal(evaluateRosterSyncConfigOp(coAdminAuth, 'create', 'rosterSync', adminsDb, validSync), 'ALLOW');
  assert.equal(evaluateRosterSyncConfigOp(coAdminAuth, 'update', 'rosterSync', adminsDb, validSync), 'ALLOW');
  assert.equal(evaluateRosterSyncConfigOp(empAuth, 'create', 'rosterSync', adminsDb, validSync), 'PERMISSION_DENIED');
  assert.equal(evaluateRosterSyncConfigOp(null, 'create', 'rosterSync', adminsDb, validSync), 'PERMISSION_DENIED');
  assert.equal(
    evaluateRosterSyncConfigOp(coAdminAuth, 'create', 'rosterSync', adminsDb, {
      ...validSync,
      extraField: 'bad',
    }),
    'PERMISSION_DENIED',
  );
  assert.equal(
    evaluateRosterSyncConfigOp(coAdminAuth, 'create', 'rosterSync', adminsDb, {
      version: 0,
      syncedCount: 36,
      updatedAt: REQUEST_TIME,
    }),
    'PERMISSION_DENIED',
  );
  assert.equal(
    evaluateRosterSyncConfigOp(coAdminAuth, 'create', 'rosterSync', adminsDb, {
      version: 1,
      syncedCount: 36,
      updatedAt: '2026-12-14T00:00:00Z',
    }),
    'PERMISSION_DENIED',
  );
});

const WORKBOOK_KEYS = [
  'sheetId',
  'sheetType',
  'tabLabel',
  'title',
  'subtitle',
  'officeName',
  'officeAddress',
  'rows',
  'meta',
  'signatories',
  'footerNotes',
  'createdByUid',
  'updatedByUid',
  'createdAt',
  'updatedAt',
];

const WORKBOOK_TYPES = new Set([
  'attendance',
  'balances',
  'statement',
  'perfect_attendance',
  'leave_schedule',
  'custom',
]);

function isValidWorkbookSheetPayload(
  auth: AuthContext,
  data: Record<string, unknown>,
  sheetId: string,
): boolean {
  const keys = Object.keys(data);
  if (!WORKBOOK_KEYS.every((k) => keys.includes(k))) return false;
  if (!keys.every((k) => WORKBOOK_KEYS.includes(k))) return false;
  if (data.sheetId !== sheetId) return false;
  if (typeof data.sheetType !== 'string' || !WORKBOOK_TYPES.has(data.sheetType)) return false;
  if (!isBoundedString(data.tabLabel, 1, 60)) return false;
  if (!isBoundedString(data.title, 1, 200)) return false;
  if (!isBoundedString(data.subtitle, 0, 200)) return false;
  if (!isBoundedString(data.officeName, 0, 160)) return false;
  if (!isBoundedString(data.officeAddress, 0, 200)) return false;
  if (!Array.isArray(data.rows) || data.rows.length > 200) return false;
  if (data.rows.length > 0 && (typeof data.rows[0] !== 'object' || data.rows[0] === null || Array.isArray(data.rows[0]))) return false;
  if (typeof data.meta !== 'object' || data.meta === null || Array.isArray(data.meta)) return false;
  if (Object.keys(data.meta as Record<string, unknown>).length > 30) return false;
  if (data.sheetType === 'custom') {
    const cols = (data.meta as Record<string, unknown>).columns;
    if (
      !Array.isArray(cols) ||
      cols.length < 1 ||
      cols.length > 20 ||
      typeof cols[0] !== 'object' ||
      cols[0] === null ||
      Array.isArray(cols[0])
    ) {
      return false;
    }
  }
  if (!Array.isArray(data.signatories) || data.signatories.length > 6) return false;
  if (!Array.isArray(data.footerNotes) || data.footerNotes.length > 20) return false;
  if (!isValidId(data.createdByUid)) return false;
  if (data.updatedByUid !== auth.uid) return false;
  return Boolean(data.createdAt) && Boolean(data.updatedAt);
}

function evaluateWorkbookOp(
  auth: AuthContext | null,
  op: 'get' | 'list' | 'create' | 'update' | 'delete',
  sheetId: string,
  adminsDb: Record<string, { email: string }>,
  incomingData?: Record<string, unknown>,
  existingData?: Record<string, unknown>,
  queryLimit?: number,
): 'ALLOW' | 'PERMISSION_DENIED' {
  if (op === 'list') {
    return isAdmin(auth, adminsDb) && typeof queryLimit === 'number' && queryLimit > 0 && queryLimit <= 50
      ? 'ALLOW'
      : 'PERMISSION_DENIED';
  }
  if (!isValidId(sheetId)) return 'PERMISSION_DENIED';
  if (op === 'get' || op === 'delete') {
    return isAdmin(auth, adminsDb) ? 'ALLOW' : 'PERMISSION_DENIED';
  }
  if (!auth || !auth.emailVerified || !incomingData) return 'PERMISSION_DENIED';
  if (!isValidWorkbookSheetPayload(auth, incomingData, sheetId)) return 'PERMISSION_DENIED';
  if (!isAdmin(auth, adminsDb)) return 'PERMISSION_DENIED';
  if (op === 'create') {
    return incomingData.createdByUid === auth.uid &&
      incomingData.createdAt === REQUEST_TIME &&
      incomingData.updatedAt === REQUEST_TIME
      ? 'ALLOW'
      : 'PERMISSION_DENIED';
  }
  if (!existingData) return 'PERMISSION_DENIED';
  if (
    incomingData.sheetId !== existingData.sheetId ||
    incomingData.sheetType !== existingData.sheetType ||
    incomingData.createdByUid !== existingData.createdByUid ||
    incomingData.createdAt !== existingData.createdAt ||
    incomingData.updatedAt !== REQUEST_TIME
  ) {
    return 'PERMISSION_DENIED';
  }
  return 'ALLOW';
}

test('/workbookSheets enforces strict admin-only confidentiality and blueprint validation', () => {
  assert.match(RULES_TEXT, /match \/workbookSheets\/\{sheetId\}/);
  assert.match(RULES_TEXT, /function isValidWorkbookSheet\(data, sheetId\)/);

  const primaryAuth: AuthContext = { uid: 'uid-prim', email: PRIMARY_ADMIN, emailVerified: true };
  const unverifiedAdmin: AuthContext = { uid: 'uid-prim', email: PRIMARY_ADMIN, emailVerified: false };
  const empAuth: AuthContext = { uid: 'uid-emp', email: 'juan@gmail.com', emailVerified: true };
  const adminsDb: Record<string, { email: string }> = {};
  const validSheet = {
    sheetId: 'statement-leave-credits-2023',
    sheetType: 'statement',
    tabLabel: 'Statement of Credits',
    title: 'STATEMENT OF LEAVE CREDITS AND BALANCES',
    subtitle: 'For the Year 2023',
    officeName: 'Davao Norte Provincial Office',
    officeAddress: 'Brgy. Magdum, Tagum City',
    rows: [{ id: 'stmt-1', empNo: 1, name: 'AMOYAN, Gladys O.', basicSalary: 27000 }],
    meta: { defaultConstantFactor: 0.0481927 },
    signatories: [{ role: 'Prepared by:', name: 'GLADYS O. AMOYAN', title: 'AO II' }],
    footerNotes: [],
    createdByUid: 'uid-prim',
    updatedByUid: 'uid-prim',
    createdAt: REQUEST_TIME,
    updatedAt: REQUEST_TIME,
  };

  // Confidential reads denied to unauth, unverified spoof, and read-only employee
  assert.equal(evaluateWorkbookOp(null, 'get', validSheet.sheetId, adminsDb), 'PERMISSION_DENIED');
  assert.equal(evaluateWorkbookOp(unverifiedAdmin, 'get', validSheet.sheetId, adminsDb), 'PERMISSION_DENIED');
  assert.equal(evaluateWorkbookOp(empAuth, 'get', validSheet.sheetId, adminsDb), 'PERMISSION_DENIED');
  assert.equal(evaluateWorkbookOp(empAuth, 'list', validSheet.sheetId, adminsDb, undefined, undefined, 20), 'PERMISSION_DENIED');

  // Admin reads/lists require bounded limit
  assert.equal(evaluateWorkbookOp(primaryAuth, 'get', validSheet.sheetId, adminsDb), 'ALLOW');
  assert.equal(evaluateWorkbookOp(primaryAuth, 'list', validSheet.sheetId, adminsDb, undefined, undefined, 20), 'ALLOW');
  assert.equal(evaluateWorkbookOp(primaryAuth, 'list', validSheet.sheetId, adminsDb, undefined, undefined, 100), 'PERMISSION_DENIED');

  // Create/update validation
  assert.equal(evaluateWorkbookOp(primaryAuth, 'create', validSheet.sheetId, adminsDb, validSheet), 'ALLOW');
  assert.equal(evaluateWorkbookOp(empAuth, 'create', validSheet.sheetId, adminsDb, { ...validSheet, createdByUid: empAuth.uid, updatedByUid: empAuth.uid }), 'PERMISSION_DENIED');
  assert.equal(evaluateWorkbookOp(primaryAuth, 'create', '../bad', adminsDb, validSheet), 'PERMISSION_DENIED');
  assert.equal(evaluateWorkbookOp(primaryAuth, 'create', validSheet.sheetId, adminsDb, { ...validSheet, isPublic: true }), 'PERMISSION_DENIED');
  assert.equal(evaluateWorkbookOp(primaryAuth, 'create', validSheet.sheetId, adminsDb, { ...validSheet, rows: new Array(201).fill({ id: 'x' }) }), 'PERMISSION_DENIED');
  assert.equal(
    evaluateWorkbookOp(primaryAuth, 'update', validSheet.sheetId, adminsDb, { ...validSheet, sheetType: 'balances', updatedAt: REQUEST_TIME }, validSheet),
    'PERMISSION_DENIED',
  );
  assert.equal(
    evaluateWorkbookOp(primaryAuth, 'update', validSheet.sheetId, adminsDb, { ...validSheet, subtitle: 'Updated', updatedAt: REQUEST_TIME }, validSheet),
    'ALLOW',
  );

  // Custom sheet type: requires 1..20 column maps and strictly admin-only access
  const validCustomSheet = {
    ...validSheet,
    sheetId: 'custom-sheet-1',
    sheetType: 'custom',
    tabLabel: 'Sheet 6',
    meta: { columns: [{ key: 'col_a', label: 'Column A', kind: 'text' }] },
    rows: [{ id: 'cust-1', no: 1, cells: { col_a: 'Hello' } }],
  };
  assert.equal(evaluateWorkbookOp(primaryAuth, 'create', validCustomSheet.sheetId, adminsDb, validCustomSheet), 'ALLOW');
  assert.equal(evaluateWorkbookOp(empAuth, 'create', validCustomSheet.sheetId, adminsDb, { ...validCustomSheet, createdByUid: empAuth.uid, updatedByUid: empAuth.uid }), 'PERMISSION_DENIED');
  assert.equal(evaluateWorkbookOp(primaryAuth, 'create', validCustomSheet.sheetId, adminsDb, { ...validCustomSheet, meta: {} }), 'PERMISSION_DENIED');
  assert.equal(evaluateWorkbookOp(primaryAuth, 'create', validCustomSheet.sheetId, adminsDb, { ...validCustomSheet, meta: { columns: [] } }), 'PERMISSION_DENIED');
  assert.equal(
    evaluateWorkbookOp(primaryAuth, 'create', validCustomSheet.sheetId, adminsDb, {
      ...validCustomSheet,
      meta: { columns: new Array(21).fill({ key: 'c', label: 'C', kind: 'text' }) },
    }),
    'PERMISSION_DENIED',
  );
  assert.equal(
    evaluateWorkbookOp(primaryAuth, 'create', 'bad-type', adminsDb, { ...validCustomSheet, sheetId: 'bad-type', sheetType: 'unknown' }),
    'PERMISSION_DENIED',
  );
  assert.equal(evaluateWorkbookOp(empAuth, 'delete', validCustomSheet.sheetId, adminsDb), 'PERMISSION_DENIED');
  assert.equal(evaluateWorkbookOp(primaryAuth, 'delete', validCustomSheet.sheetId, adminsDb), 'ALLOW');
});

const SCAN_SESSION_ID_REGEX = /^scn_[a-f0-9]{40}$/;
const SCAN_TOKEN_REGEX = /^[a-f0-9]{48}$/;
const SCAN_TOKEN_HASH_REGEX = /^[a-f0-9]{64}$/;
const SCAN_TARGETS = new Set(['employee-lookup', 'admin-auth', 'employee-card', 'profile-contact']);
const SCAN_SECTIONS = new Set(['', 'AGS', 'BSM', 'FIN', 'FM', 'OBM', 'QA']);
const SCAN_CREDENTIAL_LIMITS: Record<string, number> = {
  name: 140,
  cardNumber: 40,
  email: 160,
  contactNumber: 40,
  position: 140,
  employmentStatus: 40,
  civilStatus: 40,
  entranceToDuty: 60,
  directorateOffice: 120,
  section: 10,
  initialVlBalance: 20,
  initialSlBalance: 20,
};

function isValidScanSessionIdRule(id: unknown): id is string {
  return isValidId(id) && id.length === 44 && SCAN_SESSION_ID_REGEX.test(id);
}

function isValidScanCredentialsRule(creds: unknown): boolean {
  if (typeof creds !== 'object' || creds === null || Array.isArray(creds)) return false;
  const map = creds as Record<string, unknown>;
  const expected = Object.keys(SCAN_CREDENTIAL_LIMITS);
  const actual = Object.keys(map);
  if (!expected.every((k) => k in map) || !actual.every((k) => k in SCAN_CREDENTIAL_LIMITS)) {
    return false;
  }
  for (const key of expected) {
    const val = map[key];
    if (key === 'section') {
      if (typeof val !== 'string' || !SCAN_SECTIONS.has(val)) return false;
    } else if (!isBoundedString(val, 0, SCAN_CREDENTIAL_LIMITS[key])) {
      return false;
    }
  }
  return true;
}

function isValidScanSessionRule(data: Record<string, unknown>, sessionId: string): boolean {
  const required = ['sessionId', 'tokenHash', 'target', 'status', 'createdAt', 'updatedAt'];
  const allowed = [...required, 'submittedToken', 'credentials', 'detectedCount'];
  const keys = Object.keys(data);
  if (!required.every((k) => k in data) || !keys.every((k) => allowed.includes(k))) return false;
  if (!isValidScanSessionIdRule(data.sessionId) || data.sessionId !== sessionId) return false;
  if (typeof data.tokenHash !== 'string' || !SCAN_TOKEN_HASH_REGEX.test(data.tokenHash)) return false;
  if (typeof data.target !== 'string' || !SCAN_TARGETS.has(data.target)) return false;
  if (!data.createdAt || !data.updatedAt) return false;
  if (data.status === 'pending') {
    return !('submittedToken' in data) && !('credentials' in data) && !('detectedCount' in data);
  }
  if (data.status === 'completed') {
    return (
      typeof data.submittedToken === 'string' &&
      SCAN_TOKEN_REGEX.test(data.submittedToken) &&
      isValidScanCredentialsRule(data.credentials) &&
      typeof data.detectedCount === 'number' &&
      Number.isInteger(data.detectedCount) &&
      data.detectedCount >= 1 &&
      data.detectedCount <= 12
    );
  }
  return false;
}

async function sha256LowerHex(input: string): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function evaluateScanSessionOp(params: {
  auth: AuthContext | null;
  op: 'get' | 'list' | 'create' | 'update' | 'delete';
  sessionId: string;
  nowMs?: number;
  incomingData?: Record<string, unknown>;
  existingData?: Record<string, unknown> | null;
}): Promise<'ALLOW' | 'PERMISSION_DENIED'> {
  const { auth, op, sessionId, nowMs = 1_000_000, incomingData, existingData } = params;
  const adminsDb: Record<string, { email: string }> = {};
  if (op === 'list') return 'PERMISSION_DENIED';
  if (!isValidScanSessionIdRule(sessionId)) return 'PERMISSION_DENIED';
  if (op === 'get') {
    if (!existingData) return 'ALLOW';
    const createdMs = Number(existingData.createdAt ?? 0);
    return nowMs <= createdMs + 10 * 60 * 1000 || isAdmin(auth, adminsDb)
      ? 'ALLOW'
      : 'PERMISSION_DENIED';
  }
  if (op === 'delete') {
    if (!existingData) return 'ALLOW';
    return existingData.status === 'pending' ||
      existingData.status === 'completed' ||
      isAdmin(auth, adminsDb)
      ? 'ALLOW'
      : 'PERMISSION_DENIED';
  }
  if (!incomingData || !isValidScanSessionRule(incomingData, sessionId)) return 'PERMISSION_DENIED';
  if (op === 'create') {
    return incomingData.status === 'pending' &&
      incomingData.createdAt === nowMs &&
      incomingData.updatedAt === nowMs
      ? 'ALLOW'
      : 'PERMISSION_DENIED';
  }
  if (!existingData) return 'PERMISSION_DENIED';
  if (
    incomingData.sessionId !== existingData.sessionId ||
    incomingData.tokenHash !== existingData.tokenHash ||
    incomingData.target !== existingData.target ||
    incomingData.createdAt !== existingData.createdAt ||
    incomingData.updatedAt !== nowMs
  ) {
    return 'PERMISSION_DENIED';
  }
  if (existingData.status !== 'pending' || incomingData.status !== 'completed') {
    return 'PERMISSION_DENIED';
  }
  const createdMs = Number(existingData.createdAt ?? 0);
  if (nowMs > createdMs + 5 * 60 * 1000) return 'PERMISSION_DENIED';
  const expectedHash = await sha256LowerHex(String(incomingData.submittedToken));
  if (expectedHash !== existingData.tokenHash) return 'PERMISSION_DENIED';
  return 'ALLOW';
}

test('/scanSessions enforces capability ID, SHA-256 token proof, TTL, terminal locking, and blocks passwords', async () => {
  assert.match(RULES_TEXT, /match \/scanSessions\/\{sessionId\}/);
  assert.match(RULES_TEXT, /function isValidScanSessionId\(sessionId\)/);
  assert.match(RULES_TEXT, /function isValidScanCredentialsMap\(creds\)/);
  assert.match(RULES_TEXT, /function isValidScanSession\(data, sessionId\)/);
  assert.match(RULES_TEXT, /hashing\.sha256\(incoming\(\)\.submittedToken\.toUtf8\(\)\)\.toHexString\(\)\.lower\(\) == existing\(\)\.tokenHash/);

  const primaryAuth: AuthContext = { uid: 'uid-prim', email: PRIMARY_ADMIN, emailVerified: true };
  const sessionId = 'scn_' + '1'.repeat(40);
  const token = 'a'.repeat(48);
  const wrongToken = 'b'.repeat(48);
  const tokenHash = await sha256LowerHex(token);
  const createdAt = 1_700_000_000_000;

  const validPending = {
    sessionId,
    tokenHash,
    target: 'employee-lookup',
    status: 'pending',
    createdAt,
    updatedAt: createdAt,
  };
  const validCredentials = {
    name: 'AMOYAN, MARK RAY E.',
    cardNumber: '',
    email: '',
    contactNumber: '',
    position: '',
    employmentStatus: '',
    civilStatus: '',
    entranceToDuty: '',
    directorateOffice: '',
    section: '',
    initialVlBalance: '',
    initialSlBalance: '',
  };
  const validCompleted = {
    ...validPending,
    status: 'completed',
    submittedToken: token,
    credentials: validCredentials,
    detectedCount: 1,
    updatedAt: createdAt + 30_000,
  };

  // List strictly denied (even for primary admin)
  assert.equal(await evaluateScanSessionOp({ auth: primaryAuth, op: 'list', sessionId }), 'PERMISSION_DENIED');
  assert.equal(await evaluateScanSessionOp({ auth: null, op: 'list', sessionId }), 'PERMISSION_DENIED');

  // Create checks
  assert.equal(
    await evaluateScanSessionOp({ auth: null, op: 'create', sessionId, nowMs: createdAt, incomingData: validPending }),
    'ALLOW',
  );
  assert.equal(
    await evaluateScanSessionOp({ auth: null, op: 'create', sessionId: 'scn_short', nowMs: createdAt, incomingData: { ...validPending, sessionId: 'scn_short' } }),
    'PERMISSION_DENIED',
  );
  assert.equal(
    await evaluateScanSessionOp({ auth: null, op: 'create', sessionId, nowMs: createdAt, incomingData: { ...validPending, createdAt: createdAt - 1000 } }),
    'PERMISSION_DENIED',
  );
  assert.equal(
    await evaluateScanSessionOp({ auth: null, op: 'create', sessionId, nowMs: createdAt + 30_000, incomingData: validCompleted }),
    'PERMISSION_DENIED',
  );
  assert.equal(
    await evaluateScanSessionOp({ auth: null, op: 'create', sessionId, nowMs: createdAt, incomingData: { ...validPending, isAdmin: true } }),
    'PERMISSION_DENIED',
  );

  // Get within 10m vs expired
  assert.equal(
    await evaluateScanSessionOp({ auth: null, op: 'get', sessionId, nowMs: createdAt + 60_000, existingData: validPending }),
    'ALLOW',
  );
  assert.equal(
    await evaluateScanSessionOp({ auth: null, op: 'get', sessionId, nowMs: createdAt + 11 * 60_000, existingData: validPending }),
    'PERMISSION_DENIED',
  );
  assert.equal(
    await evaluateScanSessionOp({ auth: null, op: 'get', sessionId, nowMs: createdAt + 11 * 60_000, existingData: null }),
    'ALLOW',
  );

  // Update: valid one-time transition
  assert.equal(
    await evaluateScanSessionOp({
      auth: null,
      op: 'update',
      sessionId,
      nowMs: createdAt + 30_000,
      existingData: validPending,
      incomingData: validCompleted,
    }),
    'ALLOW',
  );
  // Wrong token denied
  assert.equal(
    await evaluateScanSessionOp({
      auth: null,
      op: 'update',
      sessionId,
      nowMs: createdAt + 30_000,
      existingData: validPending,
      incomingData: { ...validCompleted, submittedToken: wrongToken },
    }),
    'PERMISSION_DENIED',
  );
  // Expired (> 5m) denied
  assert.equal(
    await evaluateScanSessionOp({
      auth: null,
      op: 'update',
      sessionId,
      nowMs: createdAt + 5 * 60_000 + 1,
      existingData: validPending,
      incomingData: { ...validCompleted, updatedAt: createdAt + 5 * 60_000 + 1 },
    }),
    'PERMISSION_DENIED',
  );
  // Replay / re-update after terminal completed denied
  assert.equal(
    await evaluateScanSessionOp({
      auth: null,
      op: 'update',
      sessionId,
      nowMs: createdAt + 40_000,
      existingData: validCompleted,
      incomingData: { ...validCompleted, updatedAt: createdAt + 40_000 },
    }),
    'PERMISSION_DENIED',
  );
  // Password key injection denied
  assert.equal(
    await evaluateScanSessionOp({
      auth: null,
      op: 'update',
      sessionId,
      nowMs: createdAt + 30_000,
      existingData: validPending,
      incomingData: {
        ...validCompleted,
        credentials: { ...validCredentials, password: 'secret' },
      },
    }),
    'PERMISSION_DENIED',
  );
  // Immutable target / tokenHash mutation denied
  assert.equal(
    await evaluateScanSessionOp({
      auth: null,
      op: 'update',
      sessionId,
      nowMs: createdAt + 30_000,
      existingData: validPending,
      incomingData: { ...validCompleted, target: 'admin-auth' },
    }),
    'PERMISSION_DENIED',
  );
  // Oversized name or invalid section denied
  assert.equal(
    await evaluateScanSessionOp({
      auth: null,
      op: 'update',
      sessionId,
      nowMs: createdAt + 30_000,
      existingData: validPending,
      incomingData: {
        ...validCompleted,
        credentials: { ...validCredentials, name: 'X'.repeat(141) },
      },
    }),
    'PERMISSION_DENIED',
  );
  assert.equal(
    await evaluateScanSessionOp({
      auth: null,
      op: 'update',
      sessionId,
      nowMs: createdAt + 30_000,
      existingData: validPending,
      incomingData: {
        ...validCompleted,
        credentials: { ...validCredentials, section: 'HACK' },
      },
    }),
    'PERMISSION_DENIED',
  );

  // Delete cleanup allowed for valid session ID
  assert.equal(
    await evaluateScanSessionOp({ auth: null, op: 'delete', sessionId, existingData: validCompleted }),
    'ALLOW',
  );
  assert.equal(
    await evaluateScanSessionOp({ auth: null, op: 'delete', sessionId: '../bad', existingData: validCompleted }),
    'PERMISSION_DENIED',
  );
});



