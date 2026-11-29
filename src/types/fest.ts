export type UserRole =
  | 'Super Admin'
  | 'Admin'
  | 'Event Manager'
  | 'Counter Operator'
  | 'Volunteer'
  | 'Staff'
  | 'Cleaner';

export type FirestoreUserRole =
  | 'super_admin'
  | 'admin'
  | 'event_manager'
  | 'counter_operator'
  | 'volunteer'
  | 'staff'
  | 'cleaner';

export const ALL_USER_ROLES: UserRole[] = [
  'Super Admin',
  'Admin',
  'Event Manager',
  'Counter Operator',
  'Volunteer',
  'Staff',
  'Cleaner',
];

const ROLE_TO_FIRESTORE: Record<UserRole, FirestoreUserRole> = {
  'Super Admin': 'super_admin',
  Admin: 'admin',
  'Event Manager': 'event_manager',
  'Counter Operator': 'counter_operator',
  Volunteer: 'volunteer',
  Staff: 'staff',
  Cleaner: 'cleaner',
};

const FIRESTORE_TO_ROLE: Record<string, UserRole> = {
  super_admin: 'Super Admin',
  'super admin': 'Super Admin',
  admin: 'Admin',
  event_manager: 'Event Manager',
  'event manager': 'Event Manager',
  counter_operator: 'Counter Operator',
  'counter operator': 'Counter Operator',
  volunteer: 'Volunteer',
  staff: 'Staff',
  cleaner: 'Cleaner',
};

export function toFirestoreRole(role: UserRole): FirestoreUserRole {
  return ROLE_TO_FIRESTORE[role];
}

export function normalizeUserRole(rawRole: unknown): UserRole | null {
  if (typeof rawRole !== 'string') return null;
  const key = rawRole.trim().toLowerCase();
  return FIRESTORE_TO_ROLE[key] ?? null;
}

export type TokenCategory =
  | 'Participant'
  | 'Judge'
  | 'Guest'
  | 'Volunteer'
  | 'Staff'
  | 'Cleaner';

export type GuestTier = 'Chief Guest' | 'VIP Guest' | 'Special Guest';

export type TokenStatus = 'Pending' | 'Collected' | 'Cancelled';

export type VerificationMode = 'QR_SCAN' | 'NAME_AUTO_VERIFY';

export type AuditEventType =
  | 'LOGIN'
  | 'LOGOUT'
  | 'QR_SCAN_SUCCESS'
  | 'DUPLICATE_ATTEMPT'
  | 'INVALID_QR'
  | 'JUDGE_AUTO_VERIFY'
  | 'GUEST_AUTO_VERIFY'
  | 'BULK_IMPORT'
  | 'BULK_ROLLBACK'
  | 'TOKEN_CREATED'
  | 'TOKEN_CANCELLED'
  | 'SETTINGS_UPDATED';

export type AuditSeverity = 'INFO' | 'SUCCESS' | 'WARNING' | 'CRITICAL';

export type NotificationCategory =
  | 'Success'
  | 'Duplicate'
  | 'Invalid QR'
  | 'Already Collected'
  | 'Not Registered';

export type AppPage =
  | 'dashboard'
  | 'scanner'
  | 'participants'
  | 'judges'
  | 'guests'
  | 'staff'
  | 'cleaners'
  | 'volunteers'
  | 'counters'
  | 'bulk-upload'
  | 'bulk-qr'
  | 'reports'
  | 'audit-log'
  | 'settings';

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  assignedCounterId?: string;
  isActive: boolean;
  inviteId?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface AuthorizedUserInvite {
  id: string;
  email: string;
  displayName: string;
  role: UserRole;
  assignedCounterId?: string;
  isActive: boolean;
  linkedUid?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface Counter {
  id: string;
  name: string;
  code: string;
  location: string;
  operatorUid?: string;
  operatorName?: string;
  allocatedMeals: number;
  servedCount: number;
  duplicateAttempts: number;
  status: 'Active' | 'Paused' | 'Closed';
  createdAt: string;
  updatedAt?: string;
}

export function requiresQrCode(category: TokenCategory): boolean {
  return category !== 'Judge' && category !== 'Guest';
}

export interface FoodToken {
  id: string;
  tokenNumber: string;
  qrCode?: string;
  registrationId: string;
  fullName: string;
  category: TokenCategory;
  subCategory?: string;
  institution?: string;
  phone?: string;
  email?: string;
  designation?: string;
  expectedAttendance?: number;
  assignedCounterId?: string;
  responsibility?: string;
  importBatchId?: string;
  status: TokenStatus;
  collectedAt?: string;
  collectedCounterId?: string;
  collectedCounterName?: string;
  collectedByUid?: string;
  collectedByName?: string;
  verificationMode?: VerificationMode;
  createdAt: string;
  updatedAt?: string;
}

export interface BulkImportBatch {
  id: string;
  fileName: string;
  sourceType: 'CSV' | 'XLSX' | 'PASTE';
  uploadedByUid: string;
  uploadedByName: string;
  totalRecords: number;
  successfulCount: number;
  failedCount: number;
  duplicateCount: number;
  status: 'Active' | 'Rolled Back';
  createdAt: string;
  rolledBackAt?: string;
  rolledBackByUid?: string;
  rolledBackByName?: string;
}

export interface FoodCollection {
  id: string;
  tokenId: string;
  tokenNumber: string;
  qrCode?: string;
  personName: string;
  category: TokenCategory;
  counterId: string;
  counterName: string;
  operatorUid: string;
  operatorName: string;
  verificationMode: VerificationMode;
  collectedAt: string;
}

export interface GuestQuota {
  id: string;
  guestTier: GuestTier;
  minExpected: number;
  maxExpected: number;
  actualAttendance: number;
  foodServed: number;
  updatedAt?: string;
}

export interface AuditLog {
  id: string;
  eventType: AuditEventType;
  severity: AuditSeverity;
  actorUid: string;
  actorName: string;
  actorRole: string;
  counterId?: string;
  counterName?: string;
  tokenNumber?: string;
  qrCode?: string;
  targetName?: string;
  details: string;
  ipAddress: string;
  createdAt: string;
}

export interface SystemSettings {
  id: string;
  eventName: string;
  eventSubtitle?: string;
  eventDate: string;
  eventLogoUrl?: string;
  strictDuplicateLock: boolean;
  allowJudgeAutoVerify: boolean;
  allowGuestAutoVerify: boolean;
  staffAllocationQuota: number;
  cleanerAllocationQuota: number;
  updatedAt?: string;
}

export interface AppNotification {
  id: string;
  category: NotificationCategory;
  title: string;
  message: string;
  timestamp: string;
  tokenNumber?: string;
  counterName?: string;
}

export interface RolePermissionSpec {
  role: UserRole;
  rank: number;
  summary: string;
  allowedPages: AppPage[];
  canScanQR: boolean;
  canAutoVerifyJudgeGuest: boolean;
  canAddJudgeGuest: boolean;
  canManagePeople: boolean;
  canBulkUpload: boolean;
  canExportReports: boolean;
  canViewAuditLogs: boolean;
  canEditSettings: boolean;
  canCancelTokens: boolean;
}

export const ROLE_PERMISSIONS: Record<UserRole, RolePermissionSpec> = {
  'Super Admin': {
    role: 'Super Admin',
    rank: 1,
    summary: 'Full command authority over all fest modules, security settings, and RBAC.',
    allowedPages: [
      'dashboard',
      'scanner',
      'participants',
      'judges',
      'guests',
      'staff',
      'cleaners',
      'volunteers',
      'counters',
      'bulk-upload',
      'bulk-qr',
      'reports',
      'audit-log',
      'settings',
    ],
    canScanQR: true,
    canAutoVerifyJudgeGuest: true,
    canAddJudgeGuest: true,
    canManagePeople: true,
    canBulkUpload: true,
    canExportReports: true,
    canViewAuditLogs: true,
    canEditSettings: true,
    canCancelTokens: true,
  },
  Admin: {
    role: 'Admin',
    rank: 2,
    summary: 'Operational administration, bulk imports, reporting, and token overrides.',
    allowedPages: [
      'dashboard',
      'scanner',
      'participants',
      'judges',
      'guests',
      'staff',
      'cleaners',
      'volunteers',
      'counters',
      'bulk-upload',
      'bulk-qr',
      'reports',
      'audit-log',
      'settings',
    ],
    canScanQR: true,
    canAutoVerifyJudgeGuest: true,
    canAddJudgeGuest: true,
    canManagePeople: true,
    canBulkUpload: true,
    canExportReports: true,
    canViewAuditLogs: true,
    canEditSettings: true,
    canCancelTokens: true,
  },
  'Event Manager': {
    role: 'Event Manager',
    rank: 3,
    summary: 'Manages participants, judges, guests, volunteers, counters, event branding, and live reports.',
    allowedPages: [
      'dashboard',
      'scanner',
      'participants',
      'judges',
      'guests',
      'staff',
      'cleaners',
      'volunteers',
      'counters',
      'bulk-qr',
      'reports',
      'audit-log',
      'settings',
    ],
    canScanQR: true,
    canAutoVerifyJudgeGuest: true,
    canAddJudgeGuest: true,
    canManagePeople: true,
    canBulkUpload: false,
    canExportReports: true,
    canViewAuditLogs: true,
    canEditSettings: true,
    canCancelTokens: false,
  },
  'Counter Operator': {
    role: 'Counter Operator',
    rank: 4,
    summary: 'High-speed QR scanning, duplicate blocking, and adding/approving Judges & Guests.',
    allowedPages: ['dashboard', 'scanner', 'judges', 'guests', 'counters'],
    canScanQR: true,
    canAutoVerifyJudgeGuest: true,
    canAddJudgeGuest: true,
    canManagePeople: false,
    canBulkUpload: false,
    canExportReports: false,
    canViewAuditLogs: false,
    canEditSettings: false,
    canCancelTokens: false,
  },
  Volunteer: {
    role: 'Volunteer',
    rank: 5,
    summary: 'Assists at assigned counters with QR scanning and participant lookup.',
    allowedPages: ['dashboard', 'scanner', 'participants', 'volunteers', 'counters'],
    canScanQR: true,
    canAutoVerifyJudgeGuest: false,
    canAddJudgeGuest: false,
    canManagePeople: false,
    canBulkUpload: false,
    canExportReports: false,
    canViewAuditLogs: false,
    canEditSettings: false,
    canCancelTokens: false,
  },
  Staff: {
    role: 'Staff',
    rank: 6,
    summary: 'Independent Staff food allocation dashboard and staff meal roster.',
    allowedPages: ['staff'],
    canScanQR: false,
    canAutoVerifyJudgeGuest: false,
    canAddJudgeGuest: false,
    canManagePeople: false,
    canBulkUpload: false,
    canExportReports: true,
    canViewAuditLogs: false,
    canEditSettings: false,
    canCancelTokens: false,
  },
  Cleaner: {
    role: 'Cleaner',
    rank: 7,
    summary: 'Independent Cleaner food allocation dashboard and sanitation crew meal roster.',
    allowedPages: ['cleaners'],
    canScanQR: false,
    canAutoVerifyJudgeGuest: false,
    canAddJudgeGuest: false,
    canManagePeople: false,
    canBulkUpload: false,
    canExportReports: true,
    canViewAuditLogs: false,
    canEditSettings: false,
    canCancelTokens: false,
  },
};
