import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SCAN_COOLDOWN_MS,
  allocateUniqueRegistrationId,
  allocateUniqueTokenStrings,
  canAccessPage,
  computeDashboardStats,
  computeRollbackTokens,
  deduplicateCounters,
  filterTokensByQuery,
  findDuplicateCounter,
  findDuplicateCounterConflict,
  findDuplicateToken,
  generateUniqueTokenStrings,
  getScanCooldownRemainingMs,
  isAdminOrSuperAdmin,
  isSuperAdminRole,
  normalizeCounterCode,
  normalizeCounterName,
  parseAndValidateBulkRows,
  processMealVerification,
  resolveBulkCategorySpec,
  resolvePageFromPathname,
  trimAndValidateBulkSheetMatrix,
} from './foodEngine';
import { SEED_COUNTERS } from '../data/seedData';
import { Counter, FoodToken, GuestQuota, ROLE_PERMISSIONS, UserProfile } from '../types/fest';

const operator: UserProfile = {
  uid: 'op-1',
  email: 'operator@baust.edu.bd',
  displayName: 'Hasan Mahmud',
  role: 'Counter Operator',
  assignedCounterId: 'cnt-1',
  isActive: true,
  createdAt: '2027-02-10T08:00:00Z',
};

const baseCounters: Counter[] = [
  {
    id: 'cnt-1',
    name: 'Main Mess Hall A',
    code: 'CTR-A',
    location: 'BAUST Central Cafeteria',
    operatorUid: 'op-1',
    operatorName: 'Hasan Mahmud',
    allocatedMeals: 500,
    servedCount: 0,
    duplicateAttempts: 0,
    status: 'Active',
    createdAt: '2027-02-10T08:00:00Z',
  },
];

const baseTokens: FoodToken[] = [
  {
    id: 'tok-1',
    tokenNumber: 'BAUST-27-1001',
    qrCode: 'BNCF27-PAR-1001',
    registrationId: 'REG-1001',
    fullName: 'Tahmidul Islam',
    category: 'Participant',
    institution: 'BUET',
    phone: '01711000111',
    status: 'Pending',
    createdAt: '2027-02-10T08:00:00Z',
  },
  {
    id: 'tok-2',
    tokenNumber: 'BAUST-27-2001',
    registrationId: 'JDG-2001',
    fullName: 'Dr. Kamrul Hasan',
    category: 'Judge',
    designation: 'Chief Programming Judge',
    institution: 'DU CSE',
    expectedAttendance: 1,
    status: 'Pending',
    createdAt: '2027-02-10T08:00:00Z',
  },
  {
    id: 'tok-3',
    tokenNumber: 'BAUST-27-3001',
    registrationId: 'GST-3001',
    fullName: 'Tariqul Alam',
    category: 'Guest',
    subCategory: 'Chief Guest',
    designation: 'Vice Chancellor',
    institution: 'BAUST',
    expectedAttendance: 2,
    status: 'Pending',
    createdAt: '2027-02-10T08:00:00Z',
  },
];

const baseGuestQuotas: GuestQuota[] = [
  {
    id: 'gq-chief',
    guestTier: 'Chief Guest',
    minExpected: 2,
    maxExpected: 5,
    actualAttendance: 2,
    foodServed: 0,
  },
];

test('QR verification succeeds once and blocks duplicate attempt with "Food Already Collected"', () => {
  const firstAttempt = processMealVerification({
    tokens: baseTokens,
    counters: baseCounters,
    guestQuotas: baseGuestQuotas,
    codeOrTokenId: 'BNCF27-PAR-1001',
    counterId: 'cnt-1',
    operator,
    mode: 'QR_SCAN',
    nowIso: '2027-02-10T12:30:00Z',
  });

  assert.equal(firstAttempt.ok, true);
  assert.equal(firstAttempt.code, 'SUCCESS');
  assert.equal(firstAttempt.updatedTokens[0].status, 'Collected');
  assert.equal(firstAttempt.updatedCounters[0].servedCount, 1);
  assert.equal(firstAttempt.newAuditLog.eventType, 'QR_SCAN_SUCCESS');

  // Second scan of exact same QR must fail
  const duplicateAttempt = processMealVerification({
    tokens: firstAttempt.updatedTokens,
    counters: firstAttempt.updatedCounters,
    guestQuotas: firstAttempt.updatedGuestQuotas,
    codeOrTokenId: 'BNCF27-PAR-1001',
    counterId: 'cnt-1',
    operator,
    mode: 'QR_SCAN',
    nowIso: '2027-02-10T12:35:00Z',
  });

  assert.equal(duplicateAttempt.ok, false);
  assert.equal(duplicateAttempt.code, 'ALREADY_COLLECTED');
  assert.equal(duplicateAttempt.headline, 'Food Already Collected');
  assert.equal(duplicateAttempt.updatedCounters[0].duplicateAttempts, 1);
  assert.equal(duplicateAttempt.updatedCounters[0].servedCount, 1);
  assert.equal(duplicateAttempt.newAuditLog.eventType, 'DUPLICATE_ATTEMPT');
});

test('Unregistered QR returns NOT_REGISTERED and logs INVALID_QR', () => {
  const res = processMealVerification({
    tokens: baseTokens,
    counters: baseCounters,
    guestQuotas: baseGuestQuotas,
    codeOrTokenId: 'FAKE-QR-9999',
    counterId: 'cnt-1',
    operator,
    mode: 'QR_SCAN',
    nowIso: '2027-02-10T12:40:00Z',
  });

  assert.equal(res.ok, false);
  assert.equal(res.code, 'NOT_REGISTERED');
  assert.equal(res.newAuditLog.eventType, 'INVALID_QR');
});

test('Judge and Guest have no QR codes, reject QR_SCAN mode, and verify via Name Search auto-verify', () => {
  assert.equal(generateUniqueTokenStrings('Judge', 10).qrCode, undefined);
  assert.equal(generateUniqueTokenStrings('Guest', 10).qrCode, undefined);
  assert.ok(generateUniqueTokenStrings('Participant', 10).qrCode);

  const blockedQrScan = processMealVerification({
    tokens: baseTokens,
    counters: baseCounters,
    guestQuotas: baseGuestQuotas,
    codeOrTokenId: 'BAUST-27-2001',
    counterId: 'cnt-1',
    operator,
    mode: 'QR_SCAN',
    nowIso: '2027-02-10T12:55:00Z',
  });
  assert.equal(blockedQrScan.ok, false);
  assert.equal(blockedQrScan.headline, 'Name Search Verification Required');

  const judgeRes = processMealVerification({
    tokens: baseTokens,
    counters: baseCounters,
    guestQuotas: baseGuestQuotas,
    codeOrTokenId: 'tok-2',
    byTokenId: true,
    counterId: 'cnt-1',
    operator,
    mode: 'NAME_AUTO_VERIFY',
    nowIso: '2027-02-10T13:00:00Z',
  });

  assert.equal(judgeRes.ok, true);
  assert.equal(judgeRes.newAuditLog.eventType, 'JUDGE_AUTO_VERIFY');
  assert.equal(judgeRes.newCollection?.qrCode, undefined);

  const guestRes = processMealVerification({
    tokens: judgeRes.updatedTokens,
    counters: judgeRes.updatedCounters,
    guestQuotas: judgeRes.updatedGuestQuotas,
    codeOrTokenId: 'tok-3',
    byTokenId: true,
    counterId: 'cnt-1',
    operator,
    mode: 'NAME_AUTO_VERIFY',
    nowIso: '2027-02-10T13:05:00Z',
  });

  assert.equal(guestRes.ok, true);
  assert.equal(guestRes.newAuditLog.eventType, 'GUEST_AUTO_VERIFY');
  assert.equal(guestRes.updatedGuestQuotas[0].foodServed, 1);
});

test('Bulk import parser detects Registration ID and Phone duplicates, supports all 7 categories, strips QR for Judges/VIP/Special Guests, and tracks failed rows', () => {
  const rows: Array<Record<string, unknown>> = [
    { fullName: 'New Participant', registrationId: 'REG-9901', category: 'Participants', institution: 'BAUST', phone: '01700000001' },
    { fullName: 'Duplicate Reg Existing', registrationId: 'REG-1001', institution: 'BUET', phone: '01700000099' },
    { fullName: 'Duplicate Phone Existing', registrationId: 'REG-9902', institution: 'BUET', phone: '+8801711000111' },
    { fullName: 'Duplicate In Batch Phone', registrationId: 'REG-9903', institution: 'BAUST', phone: '01700000001' },
    { fullName: 'Excel Numeric Row', registrationId: 2027088, category: 'Volunteers', institution: 'KUET', phone: 1711220801, tokenNumber: 9088 },
    { fullName: 'Dr. Jury Guest', registrationId: 'JDG-9909', category: 'Judges', institution: 'BUET', qrCode: 'SHOULD-STRIP-QR', expectedAttendance: 2 },
    { fullName: 'VIP Dignitary', registrationId: 'VIP-9910', category: 'VIP Guests', institution: 'Ministry' },
    { fullName: 'Special Speaker', registrationId: 'SPC-9911', category: 'Special Guests', institution: 'IEEE' },
    { fullName: 'Crew Member', registrationId: 'STF-9912', category: 'Staff', institution: 'BAUST' },
    { fullName: 'Sanitation Lead', registrationId: 'CLN-9913', category: 'Cleaners', institution: 'BAUST' },
    { fullName: '', registrationId: 'BAD-9914', category: 'Participants' },
    { fullName: 'Bad Status', registrationId: 'BAD-9915', category: 'Participants', status: 'UnknownStatus' },
  ];

  const previews = parseAndValidateBulkRows(rows, baseTokens, 'Participants');
  assert.equal(previews[0].isValid, true);
  assert.equal(previews[0].category, 'Participant');
  assert.ok(previews[0].qrCode);

  assert.equal(previews[1].isDuplicate, true);
  assert.match(previews[1].reason || '', /Duplicate Record Found/);

  assert.equal(previews[2].isDuplicate, true);
  assert.match(previews[2].reason || '', /Duplicate Record Found: Phone Number/);

  assert.equal(previews[3].isDuplicate, true);
  assert.match(previews[3].reason || '', /Duplicate Record Found: Phone Number/);

  assert.equal(previews[4].isValid, true);
  assert.equal(previews[4].category, 'Volunteer');
  assert.equal(previews[4].registrationId, '2027088');
  assert.equal(previews[4].phone, '1711220801');
  assert.equal(previews[4].tokenNumber, '9088');
  assert.ok(previews[4].qrCode);

  assert.equal(previews[5].isValid, true);
  assert.equal(previews[5].category, 'Judge');
  assert.equal(previews[5].qrCode, undefined);
  assert.equal(previews[5].expectedAttendance, 2);

  assert.equal(previews[6].category, 'Guest');
  assert.equal(previews[6].subCategory, 'VIP Guest');
  assert.equal(previews[6].qrCode, undefined);

  assert.equal(previews[7].category, 'Guest');
  assert.equal(previews[7].subCategory, 'Special Guest');
  assert.equal(previews[7].qrCode, undefined);

  assert.equal(previews[8].category, 'Staff');
  assert.ok(previews[8].qrCode);

  assert.equal(previews[9].category, 'Cleaner');
  assert.ok(previews[9].qrCode);

  // Failed rows (missing name / invalid status) are invalid but not marked duplicate
  assert.equal(previews[10].isValid, false);
  assert.equal(previews[10].isDuplicate, false);
  assert.equal(previews[11].isValid, false);
  assert.equal(previews[11].isDuplicate, false);
});

test('computeRollbackTokens removes uncollected batch tokens while preserving collected tokens', () => {
  const tokensWithBatch: FoodToken[] = [
    ...baseTokens,
    {
      id: 'tok-b1',
      tokenNumber: 'BAUST-27-5001',
      qrCode: 'BNCF27-PAR-5001',
      registrationId: 'REG-5001',
      fullName: 'Pending Batch Token',
      category: 'Participant',
      importBatchId: 'imp-1',
      status: 'Pending',
      createdAt: '2027-02-10T09:00:00Z',
    },
    {
      id: 'tok-b2',
      tokenNumber: 'BAUST-27-5002',
      qrCode: 'BNCF27-PAR-5002',
      registrationId: 'REG-5002',
      fullName: 'Collected Batch Token',
      category: 'Participant',
      importBatchId: 'imp-1',
      status: 'Collected',
      createdAt: '2027-02-10T09:00:00Z',
    },
  ];

  const rollback = computeRollbackTokens(tokensWithBatch, 'imp-1');
  assert.deepEqual(rollback.removedTokenIds, ['tok-b1']);
  assert.equal(rollback.preservedCollectedCount, 1);
  assert.equal(rollback.remainingTokens.length, baseTokens.length + 1);
});

test('Multi-field search filters by Name, Token Number, Phone, Institution, QR Code, and Registration ID', () => {
  assert.equal(filterTokensByQuery(baseTokens, 'BUET').length, 1);
  assert.equal(filterTokensByQuery(baseTokens, '01711000111').length, 1);
  assert.equal(filterTokensByQuery(baseTokens, 'Dr. Kamrul').length, 1);
  assert.equal(filterTokensByQuery(baseTokens, 'GST-3001').length, 1);
  assert.equal(filterTokensByQuery(baseTokens, 'BAUST-27-1001').length, 1);
});

test('Dashboard stats and RBAC page access enforce strict role permissions', () => {
  const stats = computeDashboardStats(baseTokens, baseCounters, []);
  assert.equal(stats.totalRegistered, 3);
  assert.equal(stats.totalPending, 3);
  assert.equal(stats.remainingMeals, 500);

  assert.equal(canAccessPage('Super Admin', 'settings'), true);
  assert.equal(canAccessPage('Counter Operator', 'settings'), false);
  assert.equal(canAccessPage('Counter Operator', 'judges'), true);
  assert.equal(canAccessPage('Counter Operator', 'guests'), true);
  assert.equal(ROLE_PERMISSIONS['Counter Operator'].canAddJudgeGuest, true);
  assert.equal(ROLE_PERMISSIONS['Counter Operator'].canAutoVerifyJudgeGuest, true);
  assert.equal(ROLE_PERMISSIONS['Volunteer'].canAddJudgeGuest, false);
  assert.equal(ROLE_PERMISSIONS['Volunteer'].canAutoVerifyJudgeGuest, false);
  assert.equal(canAccessPage('Cleaner', 'cleaners'), true);
  assert.equal(canAccessPage('Cleaner', 'scanner'), false);
});

test('findDuplicateCounter detects duplicate Counter IDs case-insensitively and normalizes spacing', () => {
  const counters: Counter[] = [
    ...baseCounters,
    {
      ...baseCounters[0],
      id: 'cnt-7',
      name: 'Hall 7',
      code: 'CTR 07',
    },
  ];

  assert.equal(normalizeCounterCode('  ctr   07 '), 'CTR 07');
  assert.equal(normalizeCounterName('  Main   Hall A '), 'MAIN HALL A');
  assert.equal(findDuplicateCounter(counters, 'ctr-a')?.id, 'cnt-1');
  assert.equal(findDuplicateCounter(counters, 'ctr-a', 'cnt-1'), undefined);
  assert.equal(findDuplicateCounter(counters, 'ctr 07')?.id, 'cnt-7');
  assert.equal(findDuplicateCounter(counters, '  CTR   07  ')?.id, 'cnt-7');
  assert.equal(findDuplicateCounter(counters, 'CTR 08'), undefined);
  assert.equal(findDuplicateCounter(counters, '   '), undefined);

  assert.equal(
    findDuplicateCounterConflict(counters, { code: 'ctr-07', name: 'Unique Name' }),
    undefined
  );
  assert.equal(
    findDuplicateCounterConflict(counters, { code: 'ctr 07', name: 'Unique Name' })?.error,
    'Counter ID already exists'
  );
  assert.equal(
    findDuplicateCounterConflict(counters, { code: 'CTR 08', name: '  hall   7 ' })?.error,
    'Counter Name already exists'
  );
  assert.equal(
    findDuplicateCounterConflict(counters, { code: 'CTR 07', name: 'Hall 7' })?.error,
    'Counter ID and Counter Name already exist'
  );
  assert.equal(
    findDuplicateCounterConflict(counters, { code: 'CTR 07', name: 'Hall 7' }, 'cnt-7'),
    undefined
  );

  // Deduplicate counters by id, code, and name while keeping highest-activity/canonical entry
  const dirtyCounters: Counter[] = [
    { ...baseCounters[0], id: 'cnt-dup-low', code: 'CTR-A', name: 'Main Hall', servedCount: 0 },
    { ...baseCounters[0], id: 'cnt-1', code: 'ctr-a', name: '  main   hall ', servedCount: 12 },
    { ...baseCounters[0], id: 'cnt-dup-name', code: 'CTR-NEW', name: 'Main Hall', servedCount: 1 },
    { ...baseCounters[0], id: 'cnt-2', code: 'CTR-B', name: 'North Wing', servedCount: 4 },
  ];
  const deduped = deduplicateCounters(dirtyCounters);
  assert.equal(deduped.length, 2);
  assert.deepEqual(
    deduped.map((c) => c.id),
    ['cnt-1', 'cnt-2']
  );

  // Default seed counters start in Closed status
  assert.ok(SEED_COUNTERS.length > 0);
  assert.ok(SEED_COUNTERS.every((c) => c.status === 'Closed'));
});

test('findDuplicateToken and collision-safe token/registration allocators prevent duplicate IDs', () => {
  assert.equal(
    findDuplicateToken(baseTokens, { tokenNumber: ' baust-27-1001 ' })?.field,
    'Token Number'
  );
  assert.equal(
    findDuplicateToken(baseTokens, { registrationId: 'reg-1001' })?.field,
    'Registration ID'
  );
  assert.equal(
    findDuplicateToken(baseTokens, { qrCode: 'bncf27-par-1001' })?.field,
    'QR Code'
  );
  assert.equal(
    findDuplicateToken(baseTokens, { phone: '+8801711000111' })?.field,
    'Phone Number'
  );
  assert.equal(
    findDuplicateToken(baseTokens, { tokenNumber: 'BAUST-27-1001' }, 'tok-1'),
    undefined
  );

  const generated = allocateUniqueTokenStrings('Participant', baseTokens);
  assert.equal(findDuplicateToken(baseTokens, generated), undefined);
  const nextRegId = allocateUniqueRegistrationId('REG', baseTokens);
  assert.equal(findDuplicateToken(baseTokens, { registrationId: nextRegId }), undefined);
});

test('getScanCooldownRemainingMs enforces 3-second cooldown after each scan', () => {
  assert.equal(SCAN_COOLDOWN_MS, 3000);
  assert.equal(getScanCooldownRemainingMs(null, 10000), 0);
  assert.equal(getScanCooldownRemainingMs(10000, 10000), 3000);
  assert.equal(getScanCooldownRemainingMs(10000, 11800), 1200);
  assert.equal(getScanCooldownRemainingMs(10000, 13000), 0);
  assert.equal(getScanCooldownRemainingMs(10000, 15500), 0);
});

test('processMealVerification floors remaining stock at 0, auto-pauses counter, and blocks further scans', () => {
  const singleMealCounters: Counter[] = [
    {
      ...baseCounters[0],
      allocatedMeals: 1,
      servedCount: 0,
      status: 'Active',
    },
  ];
  const twoParticipants: FoodToken[] = [
    baseTokens[0],
    {
      ...baseTokens[0],
      id: 'tok-4',
      tokenNumber: 'BAUST-27-1004',
      qrCode: 'BNCF27-PAR-1004',
      registrationId: 'REG-1004',
      fullName: 'Sadia Afrin',
      phone: '01711000444',
    },
  ];

  // Serving final remaining meal auto-pauses counter at 0 stock
  const firstServe = processMealVerification({
    tokens: twoParticipants,
    counters: singleMealCounters,
    guestQuotas: baseGuestQuotas,
    codeOrTokenId: 'BNCF27-PAR-1001',
    counterId: 'cnt-1',
    operator,
    mode: 'QR_SCAN',
    nowIso: '2027-02-10T12:30:00Z',
  });

  assert.equal(firstServe.ok, true);
  assert.equal(firstServe.updatedCounters[0].servedCount, 1);
  assert.equal(firstServe.updatedCounters[0].allocatedMeals, 1);
  assert.equal(firstServe.updatedCounters[0].status, 'Paused');
  assert.match(firstServe.message, /automatically paused/i);

  // Subsequent scan at auto-paused / 0-stock counter is blocked cleanly without dropping below 0
  const blockedServe = processMealVerification({
    tokens: firstServe.updatedTokens,
    counters: firstServe.updatedCounters,
    guestQuotas: firstServe.updatedGuestQuotas,
    codeOrTokenId: 'BNCF27-PAR-1004',
    counterId: 'cnt-1',
    operator,
    mode: 'QR_SCAN',
    nowIso: '2027-02-10T12:35:00Z',
  });

  assert.equal(blockedServe.ok, false);
  assert.equal(blockedServe.code, 'COUNTER_INVALID');
  assert.equal(blockedServe.updatedCounters[0].servedCount, 1);
  assert.equal(blockedServe.updatedTokens[1].status, 'Pending');

  // Even if counter status was manually Active with 0 remaining, processMealVerification auto-pauses and blocks
  const zeroActiveCounters: Counter[] = [
    { ...singleMealCounters[0], servedCount: 1, allocatedMeals: 1, status: 'Active' },
  ];
  const defensiveBlock = processMealVerification({
    tokens: twoParticipants,
    counters: zeroActiveCounters,
    guestQuotas: baseGuestQuotas,
    codeOrTokenId: 'BNCF27-PAR-1004',
    counterId: 'cnt-1',
    operator,
    mode: 'QR_SCAN',
    nowIso: '2027-02-10T12:36:00Z',
  });
  assert.equal(defensiveBlock.ok, false);
  assert.equal(defensiveBlock.code, 'COUNTER_INVALID');
  assert.equal(defensiveBlock.updatedCounters[0].status, 'Paused');
});

test('trimAndValidateBulkSheetMatrix ignores trailing blank rows and rejects missing required headers', () => {
  const validWithTrailingBlanks = trimAndValidateBulkSheetMatrix([
    ['Registration ID', 'Full Name', 'Category', 'Phone'],
    ['REG-8801', 'Amina Khatun', 'Participants', '01788001122'],
    ['', '', '', ''],
    ['   ', null, undefined, ''],
  ]);
  assert.equal(validWithTrailingBlanks.ok, true);
  assert.equal(validWithTrailingBlanks.rows.length, 1);
  const parsed = parseAndValidateBulkRows(validWithTrailingBlanks.rows, baseTokens, 'Participants');
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].isValid, true);

  const missingHeaders = trimAndValidateBulkSheetMatrix([
    ['Email', 'Department'],
    ['test@baust.edu.bd', 'CSE'],
  ]);
  assert.equal(missingHeaders.ok, false);
  assert.match(missingHeaders.error || '', /Registration ID/);
  assert.match(missingHeaders.error || '', /Full Name/);

  const headerOnly = trimAndValidateBulkSheetMatrix([
    ['Registration ID', 'Full Name'],
    ['', ''],
  ]);
  assert.equal(headerOnly.ok, false);
  assert.match(headerOnly.error || '', /No data rows/i);
});

test('Role helpers and resolvePageFromPathname enforce Super Admin & route restrictions', () => {
  assert.equal(isSuperAdminRole('Super Admin'), true);
  assert.equal(isSuperAdminRole('Admin'), false);
  assert.equal(isSuperAdminRole('Counter Operator'), false);

  assert.equal(isAdminOrSuperAdmin('Super Admin'), true);
  assert.equal(isAdminOrSuperAdmin('Admin'), true);
  assert.equal(isAdminOrSuperAdmin('Event Manager'), false);

  assert.equal(resolvePageFromPathname('/settings'), 'settings');
  assert.equal(resolvePageFromPathname('/admin'), 'settings');
  assert.equal(resolvePageFromPathname('/qr-scanner'), 'scanner');
  assert.equal(resolvePageFromPathname('/audit-log'), 'audit-log');
  assert.equal(resolvePageFromPathname('/'), null);

  assert.equal(canAccessPage('Volunteer', 'settings'), false);
  assert.equal(canAccessPage('Volunteer', 'audit-log'), false);
  assert.equal(canAccessPage('Staff', 'bulk-upload'), false);
});

test('findDuplicateCounterConflict rejects duplicate Operator Names while ignoring Unassigned and self edits', () => {
  const dupOp = findDuplicateCounterConflict(baseCounters, {
    code: 'CTR-NEW',
    name: 'New Hall',
    operatorName: '  hasan   mahmud ',
  });
  assert.equal(dupOp?.field, 'Operator Name');
  assert.match(dupOp?.error || '', /Operator Name .* already exists/);

  assert.equal(
    findDuplicateCounterConflict(
      baseCounters,
      { code: 'CTR-A', name: 'Main Mess Hall A', operatorName: 'Hasan Mahmud' },
      'cnt-1'
    ),
    undefined
  );

  assert.equal(
    findDuplicateCounterConflict(baseCounters, {
      code: 'CTR-NEW',
      name: 'New Hall',
      operatorName: 'Unassigned',
    }),
    undefined
  );
});

test('Judge & VIP/Guest auto-approve on any counter (Closed or Paused) when stock > 0, and resolve Judge/VIP bulk aliases', () => {
  const closedCounters: Counter[] = [
    { ...baseCounters[0], status: 'Closed', allocatedMeals: 10, servedCount: 2 },
    { ...baseCounters[0], id: 'cnt-paused', code: 'CTR-P', name: 'Paused Hall', status: 'Paused', allocatedMeals: 5, servedCount: 1 },
  ];

  // QR scan stays blocked on Closed counters
  const qrOnClosed = processMealVerification({
    tokens: baseTokens,
    counters: closedCounters,
    guestQuotas: baseGuestQuotas,
    codeOrTokenId: 'BNCF27-PAR-1001',
    counterId: 'cnt-1',
    operator,
    mode: 'QR_SCAN',
    nowIso: '2027-02-10T12:30:00Z',
  });
  assert.equal(qrOnClosed.ok, false);
  assert.equal(qrOnClosed.code, 'COUNTER_INVALID');

  // Judge NAME_AUTO_VERIFY succeeds on a Closed counter and preserves Closed status while remaining > 0
  const judgeOnClosed = processMealVerification({
    tokens: baseTokens,
    counters: closedCounters,
    guestQuotas: baseGuestQuotas,
    codeOrTokenId: 'tok-2',
    byTokenId: true,
    counterId: 'cnt-1',
    operator,
    mode: 'NAME_AUTO_VERIFY',
    nowIso: '2027-02-10T12:31:00Z',
  });
  assert.equal(judgeOnClosed.ok, true);
  assert.equal(judgeOnClosed.updatedCounters[0].servedCount, 3);
  assert.equal(judgeOnClosed.updatedCounters[0].status, 'Closed');
  assert.equal(judgeOnClosed.newAuditLog.eventType, 'JUDGE_AUTO_VERIFY');

  // Guest NAME_AUTO_VERIFY succeeds on a Paused counter
  const guestOnPaused = processMealVerification({
    tokens: judgeOnClosed.updatedTokens,
    counters: judgeOnClosed.updatedCounters,
    guestQuotas: baseGuestQuotas,
    codeOrTokenId: 'tok-3',
    byTokenId: true,
    counterId: 'cnt-paused',
    operator,
    mode: 'NAME_AUTO_VERIFY',
    nowIso: '2027-02-10T12:32:00Z',
  });
  assert.equal(guestOnPaused.ok, true);
  assert.equal(guestOnPaused.updatedCounters[1].servedCount, 2);
  assert.equal(guestOnPaused.updatedCounters[1].status, 'Paused');
  assert.equal(guestOnPaused.newAuditLog.eventType, 'GUEST_AUTO_VERIFY');

  assert.deepEqual(resolveBulkCategorySpec('VIP Judge', 'Judges'), {
    category: 'Judge',
    defaultSubCategory: 'VIP Judge',
    isRecognized: true,
  });
  assert.deepEqual(resolveBulkCategorySpec('Chief Judge', 'Judges'), {
    category: 'Judge',
    defaultSubCategory: 'Chief Judge',
    isRecognized: true,
  });
  assert.deepEqual(resolveBulkCategorySpec('Judge/VIP', 'Judges'), {
    category: 'Judge',
    defaultSubCategory: 'Judge',
    isRecognized: true,
  });
});


