import {
  AppPage,
  AuditLog,
  Counter,
  FoodCollection,
  FoodToken,
  GuestQuota,
  NotificationCategory,
  requiresQrCode,
  ROLE_PERMISSIONS,
  TokenCategory,
  TokenStatus,
  UserProfile,
  UserRole,
  VerificationMode,
} from '../types/fest';
import { formatBdtTime, getBdtHourBucket } from './bdtTime';

export interface ScanAttemptOutcome {
  ok: boolean;
  code: 'SUCCESS' | 'ALREADY_COLLECTED' | 'NOT_REGISTERED' | 'CANCELLED' | 'COUNTER_INVALID';
  notificationCategory: NotificationCategory;
  headline: string;
  message: string;
  updatedTokens: FoodToken[];
  updatedCounters: Counter[];
  updatedGuestQuotas: GuestQuota[];
  newCollection?: FoodCollection;
  newAuditLog: AuditLog;
  matchedToken?: FoodToken;
}

export interface DashboardStats {
  totalRegistered: number;
  totalServed: number;
  totalPending: number;
  totalCancelled: number;
  remainingMeals: number;
  duplicateAttempts: number;
  categoryStats: Record<
    TokenCategory,
    { registered: number; served: number; pending: number; cancelled: number }
  >;
  hourlyTrend: Array<{ hour: string; count: number }>;
}

export type BulkUploadCategory =
  | 'Participants'
  | 'Judges'
  | 'VIP Guests'
  | 'Special Guests'
  | 'Chief Guests'
  | 'Volunteers'
  | 'Staff'
  | 'Cleaners';

export interface BulkRowPreview {
  rowIndex: number;
  fullName: string;
  registrationId: string;
  category: TokenCategory;
  subCategory: string;
  institution: string;
  phone: string;
  email: string;
  designation: string;
  status: TokenStatus;
  expectedAttendance?: number;
  tokenNumber: string;
  qrCode?: string;
  isValid: boolean;
  isDuplicate: boolean;
  reason?: string;
}

export const SCAN_COOLDOWN_MS = 3000;

export function getScanCooldownRemainingMs(
  lastScanAtMs: number | null,
  nowMs: number,
  cooldownMs: number = SCAN_COOLDOWN_MS
): number {
  if (lastScanAtMs === null || !Number.isFinite(lastScanAtMs) || !Number.isFinite(nowMs)) {
    return 0;
  }
  const elapsed = nowMs - lastScanAtMs;
  if (elapsed >= cooldownMs) return 0;
  if (elapsed < 0) return cooldownMs;
  return cooldownMs - elapsed;
}

export function isSuperAdminRole(role?: UserRole | null): boolean {
  return role === 'Super Admin';
}

export function isAdminOrSuperAdmin(role?: UserRole | null): boolean {
  return role === 'Super Admin' || role === 'Admin';
}

const PATH_TO_PAGE: Record<string, AppPage> = {
  dashboard: 'dashboard',
  scanner: 'scanner',
  'qr-scanner': 'scanner',
  participants: 'participants',
  judges: 'judges',
  guests: 'guests',
  staff: 'staff',
  cleaners: 'cleaners',
  volunteers: 'volunteers',
  counters: 'counters',
  'bulk-upload': 'bulk-upload',
  'bulk-qr': 'bulk-qr',
  reports: 'reports',
  'audit-log': 'audit-log',
  settings: 'settings',
  admin: 'settings',
};

export function resolvePageFromPathname(pathname: string): AppPage | null {
  const cleaned = pathname.trim().replace(/^\/+|\/+$/g, '').toLowerCase();
  if (!cleaned) return null;
  const firstSeg = cleaned.split('/')[0];
  return PATH_TO_PAGE[firstSeg] || null;
}

export function canAccessPage(role: UserRole, page: AppPage): boolean {
  const spec = ROLE_PERMISSIONS[role];
  return spec ? spec.allowedPages.includes(page) : false;
}

export function getDefaultPageForRole(role: UserRole): AppPage {
  return ROLE_PERMISSIONS[role].allowedPages[0] || 'dashboard';
}

export function filterTokensByQuery(tokens: FoodToken[], rawQuery: string): FoodToken[] {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return tokens;

  return tokens.filter((t) => {
    return (
      t.fullName.toLowerCase().includes(q) ||
      t.tokenNumber.toLowerCase().includes(q) ||
      (t.qrCode ? t.qrCode.toLowerCase().includes(q) : false) ||
      t.registrationId.toLowerCase().includes(q) ||
      (t.phone && t.phone.toLowerCase().includes(q)) ||
      (t.institution && t.institution.toLowerCase().includes(q)) ||
      (t.designation && t.designation.toLowerCase().includes(q))
    );
  });
}

export function findTokenByCode(tokens: FoodToken[], codeInput: string): FoodToken | undefined {
  const normalized = codeInput.trim().toUpperCase();
  if (!normalized) return undefined;
  return tokens.find(
    (t) =>
      (t.qrCode ? t.qrCode.trim().toUpperCase() === normalized : false) ||
      t.tokenNumber.trim().toUpperCase() === normalized ||
      t.registrationId.trim().toUpperCase() === normalized
  );
}

export function normalizeCounterCode(code: string): string {
  return code.trim().replace(/\s+/g, ' ').toUpperCase();
}

export function normalizeCounterName(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toUpperCase();
}

const UNASSIGNED_OPERATOR_NAMES = new Set(['', 'UNASSIGNED', 'ASSIGNED OPERATOR']);

export function normalizeCounterOperatorName(name?: string): string {
  const cleaned = (name || '').trim().replace(/\s+/g, ' ').toUpperCase();
  return UNASSIGNED_OPERATOR_NAMES.has(cleaned) ? '' : cleaned;
}

export function findDuplicateCounter(
  counters: Counter[],
  candidateCode: string,
  excludeCounterId?: string
): Counter | undefined {
  const normalized = normalizeCounterCode(candidateCode);
  if (!normalized) return undefined;
  return counters.find(
    (c) => c.id !== excludeCounterId && normalizeCounterCode(c.code) === normalized
  );
}

export interface DuplicateCounterMatch {
  field: 'Counter ID' | 'Counter Name' | 'Operator Name' | 'Counter ID & Name';
  counter: Counter;
  error: string;
}

export function findDuplicateCounterConflict(
  counters: Counter[],
  candidate: { code?: string; name?: string; operatorName?: string },
  excludeCounterId?: string
): DuplicateCounterMatch | undefined {
  const normCode = candidate.code ? normalizeCounterCode(candidate.code) : '';
  const normName = candidate.name ? normalizeCounterName(candidate.name) : '';
  const normOp = normalizeCounterOperatorName(candidate.operatorName);
  if (!normCode && !normName && !normOp) return undefined;

  let codeMatch: Counter | undefined;
  let nameMatch: Counter | undefined;
  let operatorMatch: Counter | undefined;

  for (const c of counters) {
    if (excludeCounterId && c.id === excludeCounterId) continue;
    if (normCode && normalizeCounterCode(c.code) === normCode && !codeMatch) {
      codeMatch = c;
    }
    if (normName && normalizeCounterName(c.name) === normName && !nameMatch) {
      nameMatch = c;
    }
    if (normOp && normalizeCounterOperatorName(c.operatorName) === normOp && !operatorMatch) {
      operatorMatch = c;
    }
  }

  if (codeMatch && nameMatch) {
    return {
      field: 'Counter ID & Name',
      counter: codeMatch,
      error: 'Counter ID and Counter Name already exist',
    };
  }
  if (codeMatch) {
    return {
      field: 'Counter ID',
      counter: codeMatch,
      error: 'Counter ID already exists',
    };
  }
  if (nameMatch) {
    return {
      field: 'Counter Name',
      counter: nameMatch,
      error: 'Counter Name already exists',
    };
  }
  if (operatorMatch) {
    return {
      field: 'Operator Name',
      counter: operatorMatch,
      error: `Operator Name "${candidate.operatorName?.trim()}" already exists on ${operatorMatch.code}`,
    };
  }
  return undefined;
}

export function deduplicateCounters(counters: Counter[]): Counter[] {
  const ranked = [...counters].sort((a, b) => {
    if (b.servedCount !== a.servedCount) return b.servedCount - a.servedCount;
    return (a.createdAt || '').localeCompare(b.createdAt || '');
  });

  const seenIds = new Set<string>();
  const seenCodes = new Set<string>();
  const seenNames = new Set<string>();
  const keepIds = new Set<string>();

  for (const c of ranked) {
    const idKey = (c.id || '').trim();
    const codeKey = normalizeCounterCode(c.code || '');
    const nameKey = normalizeCounterName(c.name || '');

    if (
      (idKey && seenIds.has(idKey)) ||
      (codeKey && seenCodes.has(codeKey)) ||
      (nameKey && seenNames.has(nameKey))
    ) {
      continue;
    }
    if (idKey) seenIds.add(idKey);
    if (codeKey) seenCodes.add(codeKey);
    if (nameKey) seenNames.add(nameKey);
    keepIds.add(c.id);
  }

  // Preserve original relative order for kept canonical items
  const emitted = new Set<string>();
  return counters.filter((c) => {
    if (!keepIds.has(c.id) || emitted.has(c.id)) return false;
    emitted.add(c.id);
    return true;
  });
}

export interface DuplicateTokenMatch {
  field: 'Token Number' | 'Registration ID' | 'QR Code' | 'Phone Number';
  value: string;
  token: FoodToken;
}

export function findDuplicateToken(
  tokens: FoodToken[],
  candidate: {
    tokenNumber?: string;
    registrationId?: string;
    qrCode?: string;
    phone?: string;
  },
  excludeTokenId?: string
): DuplicateTokenMatch | undefined {
  const tknUpper = (candidate.tokenNumber || '').trim().toUpperCase();
  const regUpper = (candidate.registrationId || '').trim().toUpperCase();
  const qrUpper = (candidate.qrCode || '').trim().toUpperCase();
  const normPhone = normalizePhoneForComparison(candidate.phone || '');

  for (const t of tokens) {
    if (excludeTokenId && t.id === excludeTokenId) continue;

    if (tknUpper && t.tokenNumber.trim().toUpperCase() === tknUpper) {
      return { field: 'Token Number', value: candidate.tokenNumber!.trim(), token: t };
    }
    if (regUpper && t.registrationId.trim().toUpperCase() === regUpper) {
      return { field: 'Registration ID', value: candidate.registrationId!.trim(), token: t };
    }
    if (qrUpper && t.qrCode && t.qrCode.trim().toUpperCase() === qrUpper) {
      return { field: 'QR Code', value: candidate.qrCode!.trim(), token: t };
    }
    if (normPhone && t.phone && normalizePhoneForComparison(t.phone) === normPhone) {
      return { field: 'Phone Number', value: candidate.phone!.trim(), token: t };
    }
  }
  return undefined;
}

export function processMealVerification(params: {
  tokens: FoodToken[];
  counters: Counter[];
  guestQuotas: GuestQuota[];
  codeOrTokenId: string;
  byTokenId?: boolean;
  counterId: string;
  operator: UserProfile;
  mode: VerificationMode;
  nowIso: string;
  ipAddress?: string;
}): ScanAttemptOutcome {
  const {
    tokens,
    counters,
    guestQuotas,
    codeOrTokenId,
    byTokenId = false,
    counterId,
    operator,
    mode,
    nowIso,
    ipAddress = '103.112.54.18',
  } = params;

  const counter = counters.find((c) => c.id === counterId);
  if (!counter) {
    return {
      ok: false,
      code: 'COUNTER_INVALID',
      notificationCategory: 'Not Registered',
      headline: 'Active Counter Required',
      message: 'Select an active serving counter before verifying tokens.',
      updatedTokens: tokens,
      updatedCounters: counters,
      updatedGuestQuotas: guestQuotas,
      newAuditLog: {
        id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        eventType: 'INVALID_QR',
        severity: 'WARNING',
        actorUid: operator.uid,
        actorName: operator.displayName,
        actorRole: operator.role,
        details: 'Attempted verification without a valid active counter.',
        ipAddress,
        createdAt: nowIso,
      },
    };
  }

  if (mode !== 'NAME_AUTO_VERIFY' && counter.status === 'Closed') {
    return {
      ok: false,
      code: 'COUNTER_INVALID',
      notificationCategory: 'Not Registered',
      headline: 'Counter Closed',
      message: `${counter.name} (${counter.code}) is closed. Reopen or select an Active serving counter.`,
      updatedTokens: tokens,
      updatedCounters: counters,
      updatedGuestQuotas: guestQuotas,
      newAuditLog: {
        id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        eventType: 'INVALID_QR',
        severity: 'WARNING',
        actorUid: operator.uid,
        actorName: operator.displayName,
        actorRole: operator.role,
        counterId: counter.id,
        counterName: counter.name,
        details: `Blocked meal verification at closed counter ${counter.code} (${counter.name}).`,
        ipAddress,
        createdAt: nowIso,
      },
    };
  }

  const remainingBeforeServe = Math.max(counter.allocatedMeals - counter.servedCount, 0);
  if ((mode !== 'NAME_AUTO_VERIFY' && counter.status === 'Paused') || remainingBeforeServe <= 0) {
    const autoPausedCounters =
      counter.status === 'Active' && remainingBeforeServe <= 0
        ? counters.map((c) =>
            c.id === counter.id
              ? {
                  ...c,
                  servedCount: Math.min(c.servedCount, c.allocatedMeals),
                  status: 'Paused' as const,
                  updatedAt: nowIso,
                }
              : c
          )
        : counters;

    return {
      ok: false,
      code: 'COUNTER_INVALID',
      notificationCategory: 'Not Registered',
      headline: remainingBeforeServe <= 0 ? 'Counter Out of Meal Stock' : 'Counter Paused',
      message:
        remainingBeforeServe <= 0
          ? `${counter.name} (${counter.code}) has 0 remaining meals and is paused. Increase meal allocation or select another counter.`
          : `${counter.name} (${counter.code}) is currently Paused. Resume the counter or switch counters before serving.`,
      updatedTokens: tokens,
      updatedCounters: autoPausedCounters,
      updatedGuestQuotas: guestQuotas,
      newAuditLog: {
        id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        eventType: 'INVALID_QR',
        severity: 'WARNING',
        actorUid: operator.uid,
        actorName: operator.displayName,
        actorRole: operator.role,
        counterId: counter.id,
        counterName: counter.name,
        details:
          remainingBeforeServe <= 0
            ? `Blocked meal dispatch at ${counter.code} (${counter.name}): 0 meal stock remaining (counter paused).`
            : `Blocked meal dispatch at paused counter ${counter.code} (${counter.name}).`,
        ipAddress,
        createdAt: nowIso,
      },
    };
  }

  const targetToken = byTokenId
    ? tokens.find((t) => t.id === codeOrTokenId)
    : findTokenByCode(tokens, codeOrTokenId);

  if (!targetToken) {
    return {
      ok: false,
      code: 'NOT_REGISTERED',
      notificationCategory: 'Invalid QR',
      headline: 'Invalid or Unregistered QR',
      message: `No token matching "${codeOrTokenId.trim()}" was found in the fest registry.`,
      updatedTokens: tokens,
      updatedCounters: counters,
      updatedGuestQuotas: guestQuotas,
      newAuditLog: {
        id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        eventType: 'INVALID_QR',
        severity: 'WARNING',
        actorUid: operator.uid,
        actorName: operator.displayName,
        actorRole: operator.role,
        counterId: counter.id,
        counterName: counter.name,
        qrCode: codeOrTokenId.trim(),
        details: `Unregistered QR/Token presented: ${codeOrTokenId.trim()}`,
        ipAddress,
        createdAt: nowIso,
      },
    };
  }

  if (mode === 'QR_SCAN' && !requiresQrCode(targetToken.category)) {
    return {
      ok: false,
      code: 'NOT_REGISTERED',
      notificationCategory: 'Invalid QR',
      headline: 'Name Search Verification Required',
      message: `${targetToken.fullName} (${targetToken.category}) has no QR code. Confirm identity via Name Search in the ${targetToken.category === 'Judge' ? 'Judges' : 'VIP & Guests'} module.`,
      updatedTokens: tokens,
      updatedCounters: counters,
      updatedGuestQuotas: guestQuotas,
      matchedToken: targetToken,
      newAuditLog: {
        id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        eventType: 'INVALID_QR',
        severity: 'WARNING',
        actorUid: operator.uid,
        actorName: operator.displayName,
        actorRole: operator.role,
        counterId: counter.id,
        counterName: counter.name,
        tokenNumber: targetToken.tokenNumber,
        targetName: targetToken.fullName,
        details: `Blocked QR scan attempt for non-QR category ${targetToken.category} (${targetToken.fullName}).`,
        ipAddress,
        createdAt: nowIso,
      },
    };
  }

  if (targetToken.status === 'Cancelled') {
    return {
      ok: false,
      code: 'CANCELLED',
      notificationCategory: 'Not Registered',
      headline: 'Token Cancelled',
      message: `Token ${targetToken.tokenNumber} (${targetToken.fullName}) was cancelled by administration.`,
      updatedTokens: tokens,
      updatedCounters: counters,
      updatedGuestQuotas: guestQuotas,
      matchedToken: targetToken,
      newAuditLog: {
        id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        eventType: 'INVALID_QR',
        severity: 'WARNING',
        actorUid: operator.uid,
        actorName: operator.displayName,
        actorRole: operator.role,
        counterId: counter.id,
        counterName: counter.name,
        tokenNumber: targetToken.tokenNumber,
        ...(targetToken.qrCode ? { qrCode: targetToken.qrCode } : {}),
        targetName: targetToken.fullName,
        details: `Blocked cancelled token ${targetToken.tokenNumber} for ${targetToken.fullName}`,
        ipAddress,
        createdAt: nowIso,
      },
    };
  }

  if (targetToken.status === 'Collected') {
    const updatedCounters = counters.map((c) =>
      c.id === counter.id
        ? { ...c, duplicateAttempts: c.duplicateAttempts + 1, updatedAt: nowIso }
        : c
    );

    const prevTime = targetToken.collectedAt
      ? formatBdtTime(targetToken.collectedAt, { includeSeconds: true })
      : 'Earlier';

    return {
      ok: false,
      code: 'ALREADY_COLLECTED',
      notificationCategory: 'Already Collected',
      headline: 'Food Already Collected',
      message: `Token ${targetToken.tokenNumber} (${targetToken.fullName}) was already served at ${prevTime} on ${targetToken.collectedCounterName || 'Counter'} by ${targetToken.collectedByName || 'Operator'}.`,
      updatedTokens: tokens,
      updatedCounters,
      updatedGuestQuotas: guestQuotas,
      matchedToken: targetToken,
      newAuditLog: {
        id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        eventType: 'DUPLICATE_ATTEMPT',
        severity: 'CRITICAL',
        actorUid: operator.uid,
        actorName: operator.displayName,
        actorRole: operator.role,
        counterId: counter.id,
        counterName: counter.name,
        tokenNumber: targetToken.tokenNumber,
        ...(targetToken.qrCode ? { qrCode: targetToken.qrCode } : {}),
        targetName: targetToken.fullName,
        details: `DUPLICATE BLOCKED: ${targetToken.fullName} (${targetToken.tokenNumber}) tried collecting again at ${counter.name}. Original collection: ${targetToken.collectedCounterName || 'Unknown'} at ${prevTime}.`,
        ipAddress,
        createdAt: nowIso,
      },
    };
  }

  // Transition Pending -> Collected atomically
  const updatedToken: FoodToken = {
    ...targetToken,
    status: 'Collected',
    collectedAt: nowIso,
    collectedCounterId: counter.id,
    collectedCounterName: counter.name,
    collectedByUid: operator.uid,
    collectedByName: operator.displayName,
    verificationMode: mode,
    updatedAt: nowIso,
  };

  const nextServedCount = Math.min(counter.servedCount + 1, counter.allocatedMeals);
  const remainingAfterServe = Math.max(counter.allocatedMeals - nextServedCount, 0);
  const autoPaused = remainingAfterServe === 0;
  const nextCounterStatus = autoPaused ? ('Paused' as const) : counter.status;

  const updatedTokens = tokens.map((t) => (t.id === targetToken.id ? updatedToken : t));
  const updatedCounters = counters.map((c) =>
    c.id === counter.id
      ? {
          ...c,
          servedCount: nextServedCount,
          status: nextCounterStatus,
          updatedAt: nowIso,
        }
      : c
  );

  let updatedGuestQuotas = guestQuotas;
  if (targetToken.category === 'Guest' && targetToken.subCategory) {
    updatedGuestQuotas = guestQuotas.map((gq) =>
      gq.guestTier === targetToken.subCategory
        ? {
            ...gq,
            foodServed: gq.foodServed + 1,
            actualAttendance: Math.max(gq.actualAttendance, gq.foodServed + 1),
            updatedAt: nowIso,
          }
        : gq
    );
  }

  const collectionId = `col_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const newCollection: FoodCollection = {
    id: collectionId,
    tokenId: updatedToken.id,
    tokenNumber: updatedToken.tokenNumber,
    ...(updatedToken.qrCode ? { qrCode: updatedToken.qrCode } : {}),
    personName: updatedToken.fullName,
    category: updatedToken.category,
    counterId: counter.id,
    counterName: counter.name,
    operatorUid: operator.uid,
    operatorName: operator.displayName,
    verificationMode: mode,
    collectedAt: nowIso,
  };

  const eventType =
    mode === 'NAME_AUTO_VERIFY'
      ? targetToken.category === 'Judge'
        ? 'JUDGE_AUTO_VERIFY'
        : 'GUEST_AUTO_VERIFY'
      : 'QR_SCAN_SUCCESS';

  const autoPauseNotice = autoPaused
    ? ` ${counter.name} reached 0 remaining meals and was automatically paused.`
    : '';

  return {
    ok: true,
    code: 'SUCCESS',
    notificationCategory: 'Success',
    headline: 'Meal Verified & Dispatched',
    message: `${updatedToken.fullName} (${updatedToken.category} · ${updatedToken.tokenNumber}) served at ${counter.name}.${autoPauseNotice}`,
    updatedTokens,
    updatedCounters,
    updatedGuestQuotas,
    newCollection,
    matchedToken: updatedToken,
    newAuditLog: {
      id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      eventType,
      severity: 'SUCCESS',
      actorUid: operator.uid,
      actorName: operator.displayName,
      actorRole: operator.role,
      counterId: counter.id,
      counterName: counter.name,
      tokenNumber: updatedToken.tokenNumber,
      ...(updatedToken.qrCode ? { qrCode: updatedToken.qrCode } : {}),
      targetName: updatedToken.fullName,
      details: `${updatedToken.fullName} (${updatedToken.category}) verified via ${mode === 'NAME_AUTO_VERIFY' ? 'Name Auto-Verify' : 'QR Scan'} at ${counter.name}.${autoPauseNotice}`,
      ipAddress,
      createdAt: nowIso,
    },
  };
}

export function computeDashboardStats(
  tokens: FoodToken[],
  counters: Counter[],
  collections: FoodCollection[]
): DashboardStats {
  const categories: TokenCategory[] = [
    'Participant',
    'Judge',
    'Guest',
    'Volunteer',
    'Staff',
    'Cleaner',
  ];

  const categoryStats = {} as DashboardStats['categoryStats'];
  for (const cat of categories) {
    categoryStats[cat] = { registered: 0, served: 0, pending: 0, cancelled: 0 };
  }

  let totalServed = 0;
  let totalPending = 0;
  let totalCancelled = 0;

  for (const t of tokens) {
    const bucket = categoryStats[t.category];
    if (bucket) {
      bucket.registered += 1;
      if (t.status === 'Collected') {
        bucket.served += 1;
        totalServed += 1;
      } else if (t.status === 'Pending') {
        bucket.pending += 1;
        totalPending += 1;
      } else {
        bucket.cancelled += 1;
        totalCancelled += 1;
      }
    }
  }

  const totalAllocated = counters.reduce((sum, c) => sum + c.allocatedMeals, 0);
  const duplicateAttempts = counters.reduce((sum, c) => sum + c.duplicateAttempts, 0);
  const remainingMeals = Math.max(totalAllocated - totalServed, 0);

  const hourBuckets = new Map<string, number>();
  const defaultHours = ['09:00', '10:00', '11:00', '12:00', '13:00', '14:00', '15:00'];
  for (const h of defaultHours) hourBuckets.set(h, 0);

  for (const col of collections) {
    const hh = getBdtHourBucket(col.collectedAt);
    if (hh) {
      hourBuckets.set(hh, (hourBuckets.get(hh) || 0) + 1);
    }
  }

  const hourlyTrend = Array.from(hourBuckets.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([hour, count]) => ({ hour, count }));

  return {
    totalRegistered: tokens.length,
    totalServed,
    totalPending,
    totalCancelled,
    remainingMeals,
    duplicateAttempts,
    categoryStats,
    hourlyTrend,
  };
}

export function normalizePhoneForComparison(phone: string): string {
  const cleaned = phone.replace(/[\s\-()]/g, '').replace(/^\+?88(?=0)/, '');
  return cleaned.trim();
}

export function resolveBulkCategorySpec(
  rawCategory: string,
  defaultBulkCategory: BulkUploadCategory | TokenCategory
): { category: TokenCategory; defaultSubCategory: string; isRecognized: boolean } {
  const mapDefault = (
    def: BulkUploadCategory | TokenCategory
  ): { category: TokenCategory; defaultSubCategory: string } => {
    switch (def) {
      case 'Participants':
      case 'Participant':
        return { category: 'Participant', defaultSubCategory: 'Contestant' };
      case 'Judges':
      case 'Judge':
        return { category: 'Judge', defaultSubCategory: 'Programming Jury' };
      case 'VIP Guests':
        return { category: 'Guest', defaultSubCategory: 'VIP Guest' };
      case 'Special Guests':
        return { category: 'Guest', defaultSubCategory: 'Special Guest' };
      case 'Chief Guests':
        return { category: 'Guest', defaultSubCategory: 'Chief Guest' };
      case 'Guest':
        return { category: 'Guest', defaultSubCategory: 'VIP Guest' };
      case 'Volunteers':
      case 'Volunteer':
        return { category: 'Volunteer', defaultSubCategory: 'Floor Volunteer' };
      case 'Staff':
        return { category: 'Staff', defaultSubCategory: 'Support Staff' };
      case 'Cleaners':
      case 'Cleaner':
        return { category: 'Cleaner', defaultSubCategory: 'Sanitation Crew' };
    }
  };

  const raw = rawCategory.trim().toLowerCase();
  if (!raw) {
    return { ...mapDefault(defaultBulkCategory), isRecognized: true };
  }

  switch (raw) {
    case 'participant':
    case 'participants':
    case 'general':
    case 'general member':
    case 'general registered member':
    case 'general registered members':
      return { category: 'Participant', defaultSubCategory: 'Contestant', isRecognized: true };
    case 'judge':
    case 'judges':
    case 'jury':
    case 'panel judge':
    case 'judge/vip':
    case 'vip / judge':
      return { category: 'Judge', defaultSubCategory: 'Judge', isRecognized: true };
    case 'vip judge':
    case 'vip judges':
      return { category: 'Judge', defaultSubCategory: 'VIP Judge', isRecognized: true };
    case 'chief judge':
    case 'chief judges':
      return { category: 'Judge', defaultSubCategory: 'Chief Judge', isRecognized: true };
    case 'vip guest':
    case 'vip guests':
    case 'vip':
      return { category: 'Guest', defaultSubCategory: 'VIP Guest', isRecognized: true };
    case 'special guest':
    case 'special guests':
      return { category: 'Guest', defaultSubCategory: 'Special Guest', isRecognized: true };
    case 'chief guest':
    case 'chief guests':
      return { category: 'Guest', defaultSubCategory: 'Chief Guest', isRecognized: true };
    case 'guest':
    case 'guests':
      return { category: 'Guest', defaultSubCategory: 'VIP Guest', isRecognized: true };
    case 'volunteer':
    case 'volunteers':
      return { category: 'Volunteer', defaultSubCategory: 'Floor Volunteer', isRecognized: true };
    case 'staff':
      return { category: 'Staff', defaultSubCategory: 'Support Staff', isRecognized: true };
    case 'cleaner':
    case 'cleaners':
      return { category: 'Cleaner', defaultSubCategory: 'Sanitation Crew', isRecognized: true };
    default:
      return { ...mapDefault(defaultBulkCategory), isRecognized: false };
  }
}

export interface BulkSheetParseResult {
  ok: boolean;
  error?: string;
  headers: string[];
  rows: Array<Record<string, unknown>>;
}

function isBlankMatrixRow(row: unknown): boolean {
  if (!Array.isArray(row)) return true;
  return row.every((cell) => String(cell ?? '').trim() === '');
}

function isBlankRecordRow(row: Record<string, unknown>): boolean {
  return Object.values(row).every((val) => String(val ?? '').trim() === '');
}

const FULL_NAME_HEADER_ALIASES = new Set(['full name', 'fullname', 'name', 'attendee name']);
const REG_ID_HEADER_ALIASES = new Set([
  'registration id',
  'registrationid',
  'reg id',
  'regid',
  'registration_id',
  'id',
]);

export function trimAndValidateBulkSheetMatrix(matrix: unknown[][]): BulkSheetParseResult {
  const nonBlankRows = matrix.filter((row) => !isBlankMatrixRow(row));
  if (nonBlankRows.length === 0) {
    return {
      ok: false,
      error:
        'CSV/Excel sheet is empty. Include a header row with "Registration ID" and "Full Name" plus at least one data row.',
      headers: [],
      rows: [],
    };
  }

  const rawHeaderRow = nonBlankRows[0];
  const headers = rawHeaderRow.map((cell) => String(cell ?? '').trim());
  const normalizedHeaders = headers.map((h) => h.toLowerCase());

  const hasFullNameHeader = normalizedHeaders.some((h) => FULL_NAME_HEADER_ALIASES.has(h));
  const hasRegIdHeader = normalizedHeaders.some((h) => REG_ID_HEADER_ALIASES.has(h));

  const missingHeaders: string[] = [];
  if (!hasRegIdHeader) missingHeaders.push('Registration ID');
  if (!hasFullNameHeader) missingHeaders.push('Full Name');

  if (missingHeaders.length > 0) {
    return {
      ok: false,
      error: `Missing required CSV header${missingHeaders.length > 1 ? 's' : ''}: ${missingHeaders
        .map((h) => `"${h}"`)
        .join(', ')}. Required headers: Registration ID, Full Name.`,
      headers,
      rows: [],
    };
  }

  const dataRows = nonBlankRows.slice(1);
  if (dataRows.length === 0) {
    return {
      ok: false,
      error:
        'No data rows found below the CSV header row. Add at least one attendee record before importing.',
      headers,
      rows: [],
    };
  }

  const mappedRows: Array<Record<string, unknown>> = [];
  for (const row of dataRows) {
    const obj: Record<string, unknown> = {};
    for (let colIdx = 0; colIdx < headers.length; colIdx += 1) {
      const key = headers[colIdx];
      if (!key) continue;
      obj[key] = colIdx < row.length ? row[colIdx] : '';
    }
    if (!isBlankRecordRow(obj)) {
      mappedRows.push(obj);
    }
  }

  if (mappedRows.length === 0) {
    return {
      ok: false,
      error: 'All rows below the header row are blank. Add at least one attendee record.',
      headers,
      rows: [],
    };
  }

  return {
    ok: true,
    headers,
    rows: mappedRows,
  };
}

export function parseAndValidateBulkRows(
  rawRows: Array<Record<string, unknown>>,
  existingTokens: FoodToken[],
  defaultCategory: BulkUploadCategory | TokenCategory
): BulkRowPreview[] {
  const nonEmptyRows = rawRows.filter((row) => !isBlankRecordRow(row));

  const existingRegIds = new Set(existingTokens.map((t) => t.registrationId.trim().toUpperCase()));
  const existingQrs = new Set(
    existingTokens
      .filter((t) => Boolean(t.qrCode))
      .map((t) => t.qrCode!.trim().toUpperCase())
  );
  const existingTokenNums = new Set(existingTokens.map((t) => t.tokenNumber.trim().toUpperCase()));
  const existingPhones = new Set(
    existingTokens
      .map((t) => normalizePhoneForComparison(t.phone || ''))
      .filter((p) => p.length > 0)
  );

  const batchRegIds = new Set<string>();
  const batchPhones = new Set<string>();
  const batchTokenNums = new Set<string>();
  const batchQrs = new Set<string>();

  const str = (v: unknown): string => (v == null ? '' : String(v)).trim();
  const pick = (row: Record<string, unknown>, ...keys: string[]): string => {
    for (const k of keys) {
      const val = str(row[k]);
      if (val) return val;
    }
    const rowEntries = Object.entries(row);
    for (const k of keys) {
      const target = k.toLowerCase();
      const matched = rowEntries.find(([col]) => col.trim().toLowerCase() === target);
      if (matched) {
        const val = str(matched[1]);
        if (val) return val;
      }
    }
    return '';
  };

  let nextTokenSeq = existingTokens.length + 101;
  const allocateTokenNumber = (): string => {
    let candidate = `BAUST-27-${String(nextTokenSeq).padStart(4, '0')}`;
    while (
      existingTokenNums.has(candidate.toUpperCase()) ||
      batchTokenNums.has(candidate.toUpperCase())
    ) {
      nextTokenSeq += 1;
      candidate = `BAUST-27-${String(nextTokenSeq).padStart(4, '0')}`;
    }
    nextTokenSeq += 1;
    return candidate;
  };

  let nextRegSeq = existingTokens.length + 101;
  const allocateFallbackRegId = (): string => {
    let candidate = `REG-27-${String(nextRegSeq)}`;
    while (
      existingRegIds.has(candidate.toUpperCase()) ||
      batchRegIds.has(candidate.toUpperCase())
    ) {
      nextRegSeq += 1;
      candidate = `REG-27-${String(nextRegSeq)}`;
    }
    nextRegSeq += 1;
    return candidate;
  };

  const allocateQrCode = (category: TokenCategory, seqHint: number): string => {
    const prefix = category.slice(0, 3).toUpperCase();
    let suffix = seqHint;
    let randSeg = Math.random().toString(36).slice(2, 6).toUpperCase();
    let candidate = `BNCF27-${prefix}-${String(suffix).padStart(4, '0')}-${randSeg}`;
    while (existingQrs.has(candidate.toUpperCase()) || batchQrs.has(candidate.toUpperCase())) {
      suffix += 1;
      randSeg = Math.random().toString(36).slice(2, 6).toUpperCase();
      candidate = `BNCF27-${prefix}-${String(suffix).padStart(4, '0')}-${randSeg}`;
    }
    return candidate;
  };

  return nonEmptyRows.map((row, idx) => {
    const seq = existingTokens.length + idx + 101;
    const fullName = pick(row, 'Full Name', 'fullName', 'name', 'Name', 'Attendee Name');
    const registrationId =
      pick(row, 'Registration ID', 'registrationId', 'regId', 'Reg ID', 'registration_id', 'id') ||
      allocateFallbackRegId();

    const rawCat = pick(row, 'Category', 'category');
    const catSpec = resolveBulkCategorySpec(rawCat, defaultCategory);
    const category = catSpec.category;

    const subCategory =
      pick(row, 'SubCategory', 'subCategory', 'Sub Category', 'tier', 'Guest Tier') ||
      catSpec.defaultSubCategory;
    const institution =
      pick(row, 'Institution', 'institution', 'Organization', 'organization') || 'BAUST';
    const phone = pick(row, 'Phone', 'phone', 'Mobile', 'mobile');
    const email = pick(row, 'Email', 'email');
    const designation = pick(row, 'Designation', 'designation');
    const rawExp = Number(pick(row, 'Expected Attendance', 'expectedAttendance'));
    const expectedAttendance = !requiresQrCode(category)
      ? Number.isFinite(rawExp) && rawExp >= 1
        ? Math.floor(rawExp)
        : 1
      : undefined;

    const rawStatus = pick(row, 'Status', 'status');
    const statusLower = rawStatus.toLowerCase();
    let status: TokenStatus = 'Pending';
    let isStatusValid = true;
    if (statusLower) {
      if (statusLower === 'pending') status = 'Pending';
      else if (statusLower === 'collected') status = 'Collected';
      else if (statusLower === 'cancelled') status = 'Cancelled';
      else isStatusValid = false;
    }

    const providedTokenNumber = pick(row, 'Token Number', 'tokenNumber');
    const tokenNumber = providedTokenNumber || allocateTokenNumber();

    // QR Generation Rule:
    // Generate QR ONLY for QR-enabled categories (Participants, Volunteers, Staff, Cleaners).
    // NEVER generate QR for Judges, VIP Guests, Special Guests, or Chief Guests.
    const providedQr = pick(row, 'QR Code', 'qrCode');
    const qrCode = requiresQrCode(category)
      ? providedQr || allocateQrCode(category, seq)
      : undefined;

    if (!fullName) {
      return {
        rowIndex: idx + 1,
        fullName: '(Missing Name)',
        registrationId,
        category,
        subCategory,
        institution,
        phone,
        email,
        designation,
        status,
        ...(expectedAttendance !== undefined ? { expectedAttendance } : {}),
        tokenNumber,
        ...(qrCode ? { qrCode } : {}),
        isValid: false,
        isDuplicate: false,
        reason: 'Missing Full Name',
      };
    }

    if (!catSpec.isRecognized) {
      return {
        rowIndex: idx + 1,
        fullName,
        registrationId,
        category,
        subCategory,
        institution,
        phone,
        email,
        designation,
        status,
        ...(expectedAttendance !== undefined ? { expectedAttendance } : {}),
        tokenNumber,
        ...(qrCode ? { qrCode } : {}),
        isValid: false,
        isDuplicate: false,
        reason: `Unsupported Category (${rawCat})`,
      };
    }

    if (!isStatusValid) {
      return {
        rowIndex: idx + 1,
        fullName,
        registrationId,
        category,
        subCategory,
        institution,
        phone,
        email,
        designation,
        status,
        ...(expectedAttendance !== undefined ? { expectedAttendance } : {}),
        tokenNumber,
        ...(qrCode ? { qrCode } : {}),
        isValid: false,
        isDuplicate: false,
        reason: `Invalid Status (${rawStatus})`,
      };
    }

    let isDuplicate = false;
    let reason: string | undefined;

    const regUpper = registrationId.toUpperCase();
    const normPhone = normalizePhoneForComparison(phone);
    const qrUpper = qrCode ? qrCode.toUpperCase() : '';
    const tknUpper = tokenNumber.toUpperCase();

    if (existingRegIds.has(regUpper) || batchRegIds.has(regUpper)) {
      isDuplicate = true;
      reason = `Duplicate Record Found: Registration ID (${registrationId})`;
    } else if (normPhone && (existingPhones.has(normPhone) || batchPhones.has(normPhone))) {
      isDuplicate = true;
      reason = `Duplicate Record Found: Phone Number (${phone})`;
    } else if (qrUpper && (existingQrs.has(qrUpper) || batchQrs.has(qrUpper))) {
      isDuplicate = true;
      reason = `Duplicate Record Found: QR Code (${qrCode})`;
    } else if (existingTokenNums.has(tknUpper) || batchTokenNums.has(tknUpper)) {
      isDuplicate = true;
      reason = `Duplicate Record Found: Token Number (${tokenNumber})`;
    }

    batchRegIds.add(regUpper);
    if (normPhone) batchPhones.add(normPhone);
    batchTokenNums.add(tknUpper);
    if (qrUpper) batchQrs.add(qrUpper);

    return {
      rowIndex: idx + 1,
      fullName,
      registrationId,
      category,
      subCategory,
      institution,
      phone,
      email,
      designation,
      status,
      ...(expectedAttendance !== undefined ? { expectedAttendance } : {}),
      tokenNumber,
      ...(qrCode ? { qrCode } : {}),
      isValid: !isDuplicate,
      isDuplicate,
      reason,
    };
  });
}

export function computeRollbackTokens(
  tokens: FoodToken[],
  batchId: string
): {
  remainingTokens: FoodToken[];
  removedTokenIds: string[];
  preservedCollectedCount: number;
} {
  const removedTokenIds: string[] = [];
  let preservedCollectedCount = 0;
  const remainingTokens: FoodToken[] = [];

  for (const t of tokens) {
    if (t.importBatchId === batchId) {
      if (t.status === 'Collected') {
        preservedCollectedCount += 1;
        remainingTokens.push(t);
      } else {
        removedTokenIds.push(t.id);
      }
    } else {
      remainingTokens.push(t);
    }
  }

  return { remainingTokens, removedTokenIds, preservedCollectedCount };
}

export function allocateUniqueTokenStrings(
  category: TokenCategory,
  existingTokens: FoodToken[]
): { tokenNumber: string; qrCode?: string } {
  const existingTokenNums = new Set(
    existingTokens.map((t) => t.tokenNumber.trim().toUpperCase())
  );
  const existingQrs = new Set(
    existingTokens
      .filter((t) => Boolean(t.qrCode))
      .map((t) => t.qrCode!.trim().toUpperCase())
  );

  let maxSuffix = existingTokens.length + 100;
  for (const t of existingTokens) {
    const m = t.tokenNumber.match(/(\d+)$/);
    if (m) {
      const parsed = Number(m[1]);
      if (Number.isFinite(parsed) && parsed > maxSuffix) {
        maxSuffix = parsed;
      }
    }
  }

  let seq = maxSuffix + 1;
  let tokenNumber = `BAUST-27-${String(seq).padStart(4, '0')}`;
  while (existingTokenNums.has(tokenNumber.toUpperCase())) {
    seq += 1;
    tokenNumber = `BAUST-27-${String(seq).padStart(4, '0')}`;
  }

  if (!requiresQrCode(category)) {
    return { tokenNumber };
  }

  const prefix = category.slice(0, 3).toUpperCase();
  const makeRand = () =>
    typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.randomUUID === 'function'
      ? globalThis.crypto.randomUUID().slice(0, 8).toUpperCase()
      : Math.random().toString(36).slice(2, 10).toUpperCase();

  let qrCode = `BNCF27-${prefix}-${seq}-${makeRand()}`;
  while (existingQrs.has(qrCode.toUpperCase())) {
    qrCode = `BNCF27-${prefix}-${seq}-${makeRand()}`;
  }
  return { tokenNumber, qrCode };
}

export function allocateUniqueRegistrationId(
  prefix: string,
  existingTokens: FoodToken[]
): string {
  const cleanPrefix = prefix.trim().toUpperCase() || 'REG';
  const existingRegIds = new Set(
    existingTokens.map((t) => t.registrationId.trim().toUpperCase())
  );
  let maxSuffix = existingTokens.length + 10;
  for (const t of existingTokens) {
    const m = t.registrationId.match(/(\d+)$/);
    if (m) {
      const parsed = Number(m[1]);
      if (Number.isFinite(parsed) && parsed > maxSuffix) {
        maxSuffix = parsed;
      }
    }
  }
  let seq = maxSuffix + 1;
  let candidate = `${cleanPrefix}-27-${String(seq).padStart(3, '0')}`;
  while (existingRegIds.has(candidate.toUpperCase())) {
    seq += 1;
    candidate = `${cleanPrefix}-27-${String(seq).padStart(3, '0')}`;
  }
  return candidate;
}

export function generateUniqueTokenStrings(
  category: TokenCategory,
  existingCount: number
): { tokenNumber: string; qrCode?: string } {
  const num = existingCount + Math.floor(100 + Math.random() * 899);
  const prefix = category.slice(0, 3).toUpperCase();
  const tokenNumber = `BAUST-27-${num}`;
  if (!requiresQrCode(category)) {
    return { tokenNumber };
  }
  const uuidSeg =
    typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.randomUUID === 'function'
      ? globalThis.crypto.randomUUID().slice(0, 8).toUpperCase()
      : Math.random().toString(36).slice(2, 10).toUpperCase();
  return {
    tokenNumber,
    qrCode: `BNCF27-${prefix}-${num}-${uuidSeg}`,
  };
}
