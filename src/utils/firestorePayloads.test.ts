import assert from 'node:assert/strict';
import test from 'node:test';
import {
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
  isPrimaryAdminEmail,
  isValidEmailAddress,
  isValidFirestoreId,
  mapStoredDocsToAdmins,
  mapStoredDocsToEmployees,
  mapStoredUserAccount,
  resolveUserAccessRole,
  runBoundedConcurrentTasks,
  sanitizeFirestoreId,
  sortLeaveEntriesChronologically,
  splitIntoBatches,
} from './firestorePayloads';

test('emailToAdminDocId produces deterministic Firestore-safe IDs without collisions', () => {
  const id1 = emailToAdminDocId('  Christian.Suico+1_test-a@GMAIL.com ');
  const id2 = emailToAdminDocId('christian.suico+1_test-a@gmail.com');
  const idDot = emailToAdminDocId('a.b@gmail.com');
  const idUnderscore = emailToAdminDocId('a_b@gmail.com');

  assert.equal(id1, id2);
  assert.equal(isValidFirestoreId(id1), true);
  assert.notEqual(idDot, idUnderscore);
  assert.equal(isPrimaryAdminEmail('  CHRISTIANSUICO678@GMAIL.COM '), true);
  assert.equal(isPrimaryAdminEmail('other@gmail.com'), false);
  assert.equal(isValidEmailAddress('hr.admin@gmail.com'), true);
  assert.equal(isValidEmailAddress('not-an-email'), false);
});

test('resolveUserAccessRole assigns admin, read-only employee, or unauthorized correctly', () => {
  assert.equal(
    resolveUserAccessRole({
      email: PRIMARY_ADMIN_EMAIL,
      hasAdminDoc: false,
      matchedEmployeesCount: 0,
    }),
    'admin',
  );
  assert.equal(
    resolveUserAccessRole({
      email: 'coadmin@gmail.com',
      hasAdminDoc: true,
      matchedEmployeesCount: 0,
    }),
    'admin',
  );
  assert.equal(
    resolveUserAccessRole({
      email: 'juan@gmail.com',
      hasAdminDoc: false,
      matchedEmployeesCount: 1,
    }),
    'employee',
  );
  assert.equal(
    resolveUserAccessRole({
      email: 'stranger@gmail.com',
      hasAdminDoc: false,
      matchedEmployeesCount: 0,
    }),
    'unauthorized',
  );
});

test('buildAdminCreateFields normalizes email and preserves admin audit info', () => {
  const fields = buildAdminCreateFields({
    email: '  CoAdmin@Gmail.com ',
    displayName: '  HR Officer  ',
    addedByUid: 'uid-primary',
    addedByEmail: 'ChristianSuico678@gmail.com',
  });

  assert.equal(fields.email, 'coadmin@gmail.com');
  assert.equal(fields.displayName, 'HR Officer');
  assert.equal(fields.addedByUid, 'uid-primary');
  assert.equal(fields.addedByEmail, PRIMARY_ADMIN_EMAIL);
});

test('mapStoredDocsToAdmins always includes primary admin first and marks isPrimary', () => {
  const admins = mapStoredDocsToAdmins([
    {
      id: emailToAdminDocId('b@gmail.com'),
      data: {
        email: 'b@gmail.com',
        displayName: 'B Admin',
        addedByUid: 'u1',
        addedByEmail: PRIMARY_ADMIN_EMAIL,
        createdAt: '2026-12-06T00:00:00.000Z',
      },
    },
    {
      id: emailToAdminDocId('a@gmail.com'),
      data: {
        email: 'a@gmail.com',
        displayName: 'A Admin',
        addedByUid: 'u1',
        addedByEmail: PRIMARY_ADMIN_EMAIL,
        createdAt: '2026-12-06T00:00:00.000Z',
      },
    },
  ]);

  assert.equal(admins.length, 3);
  assert.equal(admins[0].email, PRIMARY_ADMIN_EMAIL);
  assert.equal(admins[0].isPrimary, true);
  assert.equal(admins[1].email, 'a@gmail.com');
  assert.equal(admins[1].isPrimary, false);
});

test('mapStoredDocsToAdmins and resolveUserAccessRole respect transferred activePrimaryEmail', () => {
  const configFields = buildPrimaryAdminConfigFields({
    email: '  NewPrimary@NFA.gov.ph ',
    updatedByUid: 'uid-old',
    updatedByEmail: 'ChristianSuico678@gmail.com',
  });
  assert.equal(configFields.email, 'newprimary@nfa.gov.ph');
  assert.equal(configFields.updatedByEmail, PRIMARY_ADMIN_EMAIL);

  const admins = mapStoredDocsToAdmins(
    [
      {
        id: emailToAdminDocId(PRIMARY_ADMIN_EMAIL),
        data: {
          email: PRIMARY_ADMIN_EMAIL,
          displayName: 'Previous Primary',
          addedByUid: 'u1',
          addedByEmail: PRIMARY_ADMIN_EMAIL,
          createdAt: '2026-12-06T00:00:00.000Z',
        },
      },
      {
        id: emailToAdminDocId('newprimary@nfa.gov.ph'),
        data: {
          email: 'newprimary@nfa.gov.ph',
          displayName: 'NFA Chief',
          addedByUid: 'u1',
          addedByEmail: PRIMARY_ADMIN_EMAIL,
          createdAt: '2026-12-06T00:00:00.000Z',
        },
      },
    ],
    'newprimary@nfa.gov.ph',
  );

  assert.equal(admins.length, 2);
  assert.equal(admins[0].email, 'newprimary@nfa.gov.ph');
  assert.equal(admins[0].isPrimary, true);
  assert.equal(admins[1].email, PRIMARY_ADMIN_EMAIL);
  assert.equal(admins[1].isPrimary, false);

  assert.equal(
    resolveUserAccessRole({
      email: PRIMARY_ADMIN_EMAIL,
      hasAdminDoc: false,
      matchedEmployeesCount: 0,
      activePrimaryEmail: 'newprimary@nfa.gov.ph',
    }),
    'unauthorized',
  );
  assert.equal(
    resolveUserAccessRole({
      email: 'newprimary@nfa.gov.ph',
      hasAdminDoc: false,
      matchedEmployeesCount: 0,
      activePrimaryEmail: 'newprimary@nfa.gov.ph',
    }),
    'admin',
  );
});

test('buildUserAccountFields provides valid defaults when displayName/photoURL are missing', () => {
  const fields = buildUserAccountFields({
    uid: 'user_123-abc',
    displayName: '',
    email: 'juan.delacruz@gmail.com',
    photoURL: null,
  });

  assert.equal(fields.uid, 'user_123-abc');
  assert.equal(fields.displayName, 'juan.delacruz');
  assert.equal(fields.email, 'juan.delacruz@gmail.com');
  assert.equal(fields.photoURL, '');
  assert.equal(isValidFirestoreId(fields.uid), true);
});

test('buildUserProfileUpdateFields and mapStoredUserAccount sanitize customPhotoURL and contactNumber', () => {
  const sanitized = buildUserProfileUpdateFields({
    customPhotoURL: 'data:image/svg+xml;base64,PHN2Zz4=',
    contactNumber: '  +63   917 555-1234  ',
  });
  assert.equal(sanitized.customPhotoURL, '');
  assert.equal(sanitized.contactNumber, '+63 917 555-1234');

  const valid = buildUserProfileUpdateFields({
    customPhotoURL: 'data:image/jpeg;base64,ABC123==',
    contactNumber: '09171234567',
  });
  assert.equal(valid.customPhotoURL, 'data:image/jpeg;base64,ABC123==');
  assert.equal(valid.contactNumber, '09171234567');

  const mapped = mapStoredUserAccount(
    {
      uid: 'u1',
      displayName: 'Maria',
      email: 'maria@nfa.gov.ph',
      photoURL: 'https://lh3.googleusercontent.com/a/photo',
    },
    {
      customPhotoURL: 'data:image/png;base64,iVBORw0KGgo=',
      contactNumber: '+63 917 555 1234',
    },
  );
  assert.equal(mapped.customPhotoURL, 'data:image/png;base64,iVBORw0KGgo=');
  assert.equal(mapped.contactNumber, '+63 917 555 1234');
  assert.equal(mapped.photoURL, 'https://lh3.googleusercontent.com/a/photo');

  const dirFields = buildUserProfileDirectoryFields(mapped);
  assert.equal(dirFields.uid, 'u1');
  assert.equal(dirFields.email, 'maria@nfa.gov.ph');
  assert.equal(dirFields.displayName, 'Maria');
  assert.equal(dirFields.customPhotoURL, 'data:image/png;base64,iVBORw0KGgo=');
  assert.equal(dirFields.contactNumber, '+63 917 555 1234');
});

test('buildEmployeeCreateFields clamps overly long strings, normalizes employeeEmail and section, and protects createdByUid', () => {
  const fields = buildEmployeeCreateFields('admin-1', {
    cardNumber: '1'.repeat(100),
    name: 'A'.repeat(250),
    employeeEmail: '  Juan.DelaCruz@Gmail.com ',
    position: 'P'.repeat(250),
    employmentStatus: 'Permanent',
    civilStatus: 'Single',
    entranceToDuty: 'Jan 1, 2025',
    directorateOffice: 'NCR',
    section: 'BSM',
    initialVlBalance: -5,
    initialSlBalance: 9999999,
  });

  assert.equal(fields.createdByUid, 'admin-1');
  assert.equal(fields.updatedByUid, 'admin-1');
  assert.equal(fields.employeeEmail, 'juan.delacruz@gmail.com');
  assert.equal(fields.section, 'BSM');
  assert.equal(fields.cardNumber.length, BLUEPRINT_LIMITS.employee.cardNumberMax);
  assert.equal(fields.name.length, BLUEPRINT_LIMITS.employee.nameMax);
  assert.equal(fields.position.length, BLUEPRINT_LIMITS.employee.positionMax);
  assert.equal(fields.initialVlBalance, 0);
  assert.equal(fields.initialSlBalance, 100000);
});

test('buildEmployeeUpdateFields omits createdByUid so creator audit remains immutable', () => {
  const fields = buildEmployeeUpdateFields('admin-2', {
    cardNumber: '12',
    name: 'REYES, ANA M.',
    employeeEmail: 'ana@gmail.com',
    position: 'CLERK II',
    employmentStatus: 'Permanent',
    civilStatus: 'Single',
    entranceToDuty: '2024-01-01',
    directorateOffice: 'DDN / QA',
    initialVlBalance: 10,
    initialSlBalance: 10,
  });

  assert.equal('createdByUid' in fields, false);
  assert.equal(fields.updatedByUid, 'admin-2');
  assert.equal(fields.employeeEmail, 'ana@gmail.com');
  assert.equal(fields.section, 'QA');
});

test('buildLeaveEntryCreateFields and UpdateFields obey blueprint bounds', () => {
  const createFields = buildLeaveEntryCreateFields('admin-1', 'emp-1', {
    year: '2026',
    period: '05/31',
    particulars: 'Vacation Leave (VL) '.repeat(20),
    vl: { earned: 1.25, deduction: -1 },
    sl: { earned: 1.25, deduction: 0.5 },
  });

  assert.equal(createFields.createdByUid, 'admin-1');
  assert.equal(createFields.employeeId, 'emp-1');
  assert.equal(createFields.particulars.length, BLUEPRINT_LIMITS.entry.particularsMax);
  assert.equal(createFields.vlDeduction, 0);

  const updateFields = buildLeaveEntryUpdateFields('admin-2', {
    year: '2026',
    period: '06/30',
    particulars: 'Sick Leave (SL)',
    vl: { earned: 1.25, deduction: 0 },
    sl: { earned: 1.25, deduction: 1 },
  });

  assert.equal('createdByUid' in updateFields, false);
  assert.equal('employeeId' in updateFields, false);
  assert.equal(updateFields.updatedByUid, 'admin-2');
});

test('sortLeaveEntriesChronologically preserves MM/DD order for batch-seeded entries', () => {
  const sameTime = '2026-12-06T12:00:00.000Z';
  const sorted = sortLeaveEntriesChronologically([
    {
      id: 'e3',
      year: '2016',
      period: '12/12',
      particulars: 'FL/VL',
      vl: { earned: 0, deduction: 1 },
      sl: { earned: 0, deduction: 0 },
      createdAt: sameTime,
    },
    {
      id: 'e1',
      year: '2016',
      period: '12/7',
      particulars: 'FL/VL',
      vl: { earned: 0, deduction: 1 },
      sl: { earned: 0, deduction: 0 },
      createdAt: sameTime,
    },
    {
      id: 'e0',
      year: '2015',
      period: '07/30',
      particulars: 'Initial',
      vl: { earned: 0.417, deduction: 0 },
      sl: { earned: 0.417, deduction: 0 },
      createdAt: sameTime,
    },
  ]);

  assert.deepEqual(
    sorted.map((e) => e.id),
    ['e0', 'e1', 'e3'],
  );
});

test('sortLeaveEntriesChronologically preserves exact card order for same scan batch and handles date ranges', () => {
  const sameTime = '2026-12-16T12:00:00.000Z';
  const scanSorted = sortLeaveEntriesChronologically([
    {
      id: 'entry-scan-abc123-0002',
      year: '2017',
      period: '01/1-31',
      particulars: 'LC/Tardi 0-0-362 4x',
      vl: { earned: 1.25, deduction: 0.75 },
      sl: { earned: 1.25, deduction: 0 },
      createdAt: sameTime,
    },
    {
      id: 'entry-scan-abc123-0000',
      year: '2016',
      period: '9/30',
      particulars: 'Leave Monetization',
      vl: { earned: 0, deduction: 10 },
      sl: { earned: 0, deduction: 0 },
      createdAt: sameTime,
    },
    {
      id: 'entry-scan-abc123-0001',
      year: '2016',
      period: '9/30',
      particulars: 'LC/Tardi 7x',
      vl: { earned: 1.25, deduction: 0.14 },
      sl: { earned: 1.25, deduction: 0 },
      createdAt: sameTime,
    },
    {
      id: 'entry-scan-abc123-0003',
      year: '2017',
      period: '01/15',
      particulars: 'Late-posted row',
      vl: { earned: 0, deduction: 1 },
      sl: { earned: 0, deduction: 0 },
      createdAt: '2026-12-16T12:00:03.000Z',
    },
  ]);

  assert.deepEqual(
    scanSorted.map((e) => e.id),
    [
      'entry-scan-abc123-0000',
      'entry-scan-abc123-0001',
      'entry-scan-abc123-0002',
      'entry-scan-abc123-0003',
    ],
  );

  const rangeSorted = sortLeaveEntriesChronologically([
    {
      id: 'r2',
      year: '2017',
      period: '01/1-31',
      particulars: 'LC/Tardi',
      vl: { earned: 1.25, deduction: 0.75 },
      sl: { earned: 1.25, deduction: 0 },
      createdAt: sameTime,
    },
    {
      id: 'r1',
      year: '2017',
      period: '01/26',
      particulars: 'SPCL',
      vl: { earned: 0, deduction: 0 },
      sl: { earned: 0, deduction: 0 },
      createdAt: sameTime,
    },
  ]);
  assert.deepEqual(
    rangeSorted.map((e) => e.id),
    ['r1', 'r2'],
  );
});

test('mapStoredDocsToEmployees sorts employees alphabetically and converts timestamps', () => {
  const employees = mapStoredDocsToEmployees(
    [
      {
        id: 'emp-2',
        data: {
          cardNumber: '2',
          name: 'ZAPATA, LUIS',
          employeeEmail: 'luis@gmail.com',
          position: 'AIDE',
          employmentStatus: 'Casual',
          civilStatus: 'Single',
          entranceToDuty: '2025',
          directorateOffice: 'NCR',
          initialVlBalance: 2,
          initialSlBalance: 3,
          createdAt: { toDate: () => new Date('2026-01-01T00:00:00.000Z') },
        },
      },
      {
        id: 'emp-1',
        data: {
          cardNumber: '1',
          name: 'ALVAREZ, MARIA',
          employeeEmail: '',
          position: 'CLERK',
          employmentStatus: 'Permanent',
          civilStatus: 'Married',
          entranceToDuty: '2024',
          directorateOffice: 'HRMD',
          initialVlBalance: 5,
          initialSlBalance: 5,
          createdAt: '2026-01-01T00:00:00.000Z',
        },
      },
    ],
    {
      'emp-1': [
        {
          id: 'entry-1',
          data: {
            year: '2026',
            period: '01/31',
            particulars: 'VL',
            vlEarned: 1.25,
            vlDeduction: 0,
            slEarned: 1.25,
            slDeduction: 0,
            createdAt: { toDate: () => new Date('2026-01-31T00:00:00.000Z') },
          },
        },
      ],
    },
  );

  assert.equal(employees.length, 2);
  assert.equal(employees[0].name, 'ALVAREZ, MARIA');
  assert.equal(employees[0].employeeEmail, '');
  assert.equal(employees[0].hasLinkedEmail, false);
  assert.equal(employees[0].maskedLinkedEmail, '');
  assert.equal(employees[0].entries[0].vl.earned, 1.25);
  assert.equal(employees[1].name, 'ZAPATA, LUIS');
  assert.equal(employees[1].employeeEmail, 'luis@gmail.com');
  assert.equal(employees[1].hasLinkedEmail, true);
  assert.equal(employees[1].maskedLinkedEmail, 'l***s@gmail.com');
  assert.equal(sanitizeFirestoreId('../bad/id!'), '---bad-id-');

  const linkFields = buildEmployeeSelfEmailLinkFields('uid-emp-1', '  Amoyan.Mark@Gmail.com ');
  assert.deepEqual(linkFields, {
    employeeEmail: 'amoyan.mark@gmail.com',
    employeeUid: 'uid-emp-1',
    updatedByUid: 'uid-emp-1',
  });
});

test('blank position/year/period stay blank and all 12 literal entry fields round-trip and clamp', () => {
  const empFields = buildEmployeeUpdateFields('admin-1', {
    cardNumber: '',
    name: 'DELA CRUZ, JUAN',
    employeeEmail: '',
    position: '   ',
    employmentStatus: 'Co-Terminus',
    civilStatus: '',
    entranceToDuty: '',
    directorateOffice: '',
    initialVlBalance: 0,
    initialSlBalance: 0,
  });
  assert.equal(empFields.position, '');
  assert.equal(empFields.employmentStatus, 'Co-Terminus');

  const createEntry = buildLeaveEntryCreateFields('admin-1', 'emp-1', {
    year: '',
    period: '  ',
    particulars: 'SPCL',
    vl: { earned: 0, deduction: 0 },
    sl: { earned: 0, deduction: 0 },
    rowKind: 'brought_forward',
    vlWopay: 'W'.repeat(60),
    vlRemarks: 'R'.repeat(250),
    slWopay: '0.5',
    slRemarks: 'Med cert',
    vlEarnedText: 'E'.repeat(50),
    slEarnedText: '1.25',
    vlDeductionText: '(1)',
    slDeductionText: '0',
    vlBalanceText: '- 0 -',
    slBalanceText: 'B'.repeat(60),
    isScannedLiteral: true,
  });
  assert.equal(createEntry.year, '');
  assert.equal(createEntry.period, '');
  assert.equal(createEntry.rowKind, 'brought_forward');
  assert.equal(createEntry.vlWopay?.length, BLUEPRINT_LIMITS.entry.wopayMax);
  assert.equal(createEntry.vlRemarks?.length, BLUEPRINT_LIMITS.entry.remarksMax);
  assert.equal(createEntry.vlEarnedText?.length, BLUEPRINT_LIMITS.entry.earnedTextMax);
  assert.equal(createEntry.slBalanceText?.length, BLUEPRINT_LIMITS.entry.balanceTextMax);
  assert.equal(createEntry.vlDeductionText, '(1)');
  assert.equal(createEntry.vlBalanceText, '- 0 -');
  assert.equal(createEntry.isScannedLiteral, true);

  const mapped = mapStoredDocsToEmployees(
    [
      {
        id: 'emp-1',
        data: { ...empFields, createdAt: '2026-01-01T00:00:00.000Z' },
      },
    ],
    {
      'emp-1': [
        {
          id: 'entry-scan-abc-0000',
          data: { ...createEntry, createdAt: '2026-01-01T00:00:00.000Z' },
        },
      ],
    },
  );
  const restored = mapped[0].entries[0];
  assert.equal(mapped[0].position, '');
  assert.equal(restored.year, '');
  assert.equal(restored.period, '');
  assert.equal(restored.rowKind, 'brought_forward');
  assert.equal(restored.vlDeductionText, '(1)');
  assert.equal(restored.vlBalanceText, '- 0 -');
  assert.equal(restored.slWopay, '0.5');
  assert.equal(restored.slRemarks, 'Med cert');
  assert.equal(restored.slEarnedText, '1.25');
  assert.equal(restored.slDeductionText, '0');
  assert.equal(restored.isScannedLiteral, true);
});

test('splitIntoBatches keeps Firestore write chunks within 500-op ceiling and preserves order', () => {
  assert.ok(IMPORT_BATCH_CHUNK_LIMIT > 0 && IMPORT_BATCH_CHUNK_LIMIT <= 500);
  assert.ok(IMPORT_BATCH_MAX_CONCURRENCY >= 1 && IMPORT_BATCH_MAX_CONCURRENCY <= 5);
  assert.deepEqual(splitIntoBatches([], 450), []);
  assert.deepEqual(splitIntoBatches([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
  assert.deepEqual(splitIntoBatches([1, 2, 3], 0), [[1], [2], [3]]);
});

test('runBoundedConcurrentTasks caps parallelism and stops launching new tasks on error', async () => {
  await runBoundedConcurrentTasks([], 3, async () => {
    assert.fail('should not run');
  });

  let active = 0;
  let peak = 0;
  const seen: number[] = [];
  await runBoundedConcurrentTasks([0, 1, 2, 3, 4, 5], 2, async (item) => {
    active += 1;
    peak = Math.max(peak, active);
    await new Promise((resolve) => setTimeout(resolve, 10));
    seen.push(item);
    active -= 1;
  });
  assert.equal(peak, 2);
  assert.deepEqual(seen.sort((a, b) => a - b), [0, 1, 2, 3, 4, 5]);

  const started: number[] = [];
  await assert.rejects(
    () =>
      runBoundedConcurrentTasks([0, 1, 2, 3, 4], 1, async (item) => {
        started.push(item);
        if (item === 1) throw new Error('boom');
      }),
    /boom/,
  );
  assert.deepEqual(started, [0, 1]);
});


