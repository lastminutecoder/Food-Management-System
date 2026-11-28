import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  CREDENTIAL_ROLES,
  PASSWORD_RESET_ROLES,
  type UserProfile,
  type UserRole,
} from '../src/types/fest.ts';

export interface RoleMetadata {
  role: UserRole;
  uid: string;
  email: string;
  displayName: string;
  assignedCounterId: string;
  defaultLoginId: string;
  envIdKey: string;
  envPasswordKey: string;
  envRecoveryEmailKey?: string;
}

export const ROLE_CATALOG: RoleMetadata[] = [
  {
    role: 'Super Admin',
    uid: 'role-super-admin',
    email: '0802510405101022@baust.edu.bd',
    displayName: 'Arifur Rahman (Super Admin)',
    assignedCounterId: 'cnt-main-a',
    defaultLoginId: 'BAUST-SA-01',
    envIdKey: 'FEST_SUPER_ADMIN_ID',
    envPasswordKey: 'FEST_SUPER_ADMIN_PASSWORD',
    envRecoveryEmailKey: 'FEST_SUPER_ADMIN_RECOVERY_EMAIL',
  },
  {
    role: 'Admin',
    uid: 'role-admin',
    email: 'admin.csefest@baust.edu.bd',
    displayName: 'Prof. Dr. Nusrat Jahan (Admin)',
    assignedCounterId: 'cnt-main-a',
    defaultLoginId: 'BAUST-ADM-01',
    envIdKey: 'FEST_ADMIN_ID',
    envPasswordKey: 'FEST_ADMIN_PASSWORD',
    envRecoveryEmailKey: 'FEST_ADMIN_RECOVERY_EMAIL',
  },
  {
    role: 'Event Manager',
    uid: 'role-manager',
    email: 'manager.csefest@baust.edu.bd',
    displayName: 'Tanvir Ahmed (Event Manager)',
    assignedCounterId: 'cnt-vip-c',
    defaultLoginId: 'BAUST-MGR-01',
    envIdKey: 'FEST_MANAGER_ID',
    envPasswordKey: 'FEST_MANAGER_PASSWORD',
  },
  {
    role: 'Counter Operator',
    uid: 'role-operator',
    email: 'counter1@baust.edu.bd',
    displayName: 'Rakibul Islam (Counter Operator)',
    assignedCounterId: 'cnt-main-a',
    defaultLoginId: 'BAUST-OPR-01',
    envIdKey: 'FEST_OPERATOR_ID',
    envPasswordKey: 'FEST_OPERATOR_PASSWORD',
  },
  {
    role: 'Volunteer',
    uid: 'role-volunteer',
    email: 'volunteer.cse@baust.edu.bd',
    displayName: 'Farhan Sadik (Volunteer)',
    assignedCounterId: 'cnt-hall-b',
    defaultLoginId: 'BAUST-VOL-01',
    envIdKey: 'FEST_VOLUNTEER_ID',
    envPasswordKey: 'FEST_VOLUNTEER_PASSWORD',
  },
  {
    role: 'Staff',
    uid: 'role-staff',
    email: 'staff.mess@baust.edu.bd',
    displayName: 'Md. Shafiqul Alam (Staff Lead)',
    assignedCounterId: 'cnt-staff-e',
    defaultLoginId: 'BAUST-STF-01',
    envIdKey: 'FEST_STAFF_ID',
    envPasswordKey: 'FEST_STAFF_PASSWORD',
  },
  {
    role: 'Cleaner',
    uid: 'role-cleaner',
    email: 'sanitation@baust.edu.bd',
    displayName: 'Abdul Karim (Cleaner Supervisor)',
    assignedCounterId: 'cnt-staff-e',
    defaultLoginId: 'BAUST-CLN-01',
    envIdKey: 'FEST_CLEANER_ID',
    envPasswordKey: 'FEST_CLEANER_PASSWORD',
  },
];

export const ACTIVE_ROLE_CATALOG: RoleMetadata[] = ROLE_CATALOG.filter((m) =>
  CREDENTIAL_ROLES.includes(m.role)
);

export interface StoredRoleCredential {
  role: UserRole;
  loginId: string;
  salt: string;
  passwordHash: string;
  recoveryEmail?: string;
  updatedAt: string;
  overrideEnv?: boolean;
}

export interface StoredOperatorAccount {
  accountId: string;
  role: UserRole;
  displayName: string;
  loginId: string;
  recoveryEmail?: string;
  assignedCounterId?: string;
  salt: string;
  passwordHash: string;
  createdAt: string;
  updatedAt: string;
}

export interface StoredPasswordResetToken {
  tokenHash: string;
  role: 'Super Admin' | 'Admin';
  targetType: 'primary' | 'account';
  accountId?: string;
  loginId: string;
  displayName: string;
  email: string;
  createdAt: string;
  expiresAt: number;
  usedAt?: string;
}

interface CredentialDiskFormat {
  version: number;
  envDisabled?: boolean;
  credentials: Partial<Record<UserRole, StoredRoleCredential>>;
  accounts?: StoredOperatorAccount[];
  resetTokens?: StoredPasswordResetToken[];
  passwordResetAt?: Record<string, number>;
}

export interface PublicRoleStatus {
  role: UserRole;
  configured: boolean;
  source: 'env' | 'claimed' | 'unset';
}

export interface AdminRoleCredentialView {
  role: UserRole;
  displayName: string;
  loginId: string;
  recoveryEmail?: string;
  configured: boolean;
  source: 'env' | 'claimed' | 'unset';
  updatedAt?: string;
}

export interface AdminOperatorAccountView {
  accountId: string;
  role: UserRole;
  displayName: string;
  loginId: string;
  recoveryEmail?: string;
  assignedCounterId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface SessionClaims {
  jti: string;
  uid: string;
  role: UserRole;
  loginId: string;
  displayName?: string;
  assignedCounterId?: string;
  iat?: number;
  exp: number;
}

const VALID_LOGIN_ID_RE = /^[a-zA-Z0-9_.\-@]{3,64}$/;
const VALID_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const SESSION_TTL_MS = 8 * 60 * 60 * 1000; // 8 hours
const RESET_TOKEN_TTL_MS = 15 * 60 * 1000; // 15 minutes
const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
const RATE_LIMIT_MAX_ATTEMPTS = 5;

export function hashPasswordWithSalt(
  password: string,
  salt = crypto.randomBytes(16).toString('hex')
): { salt: string; passwordHash: string } {
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, passwordHash: derived };
}

export function verifyScryptPassword(
  password: string,
  salt: string,
  expectedHashHex: string
): boolean {
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(expectedHashHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

function timingSafeEqualText(a: string, b: string): boolean {
  const digestA = crypto.createHash('sha256').update(a).digest();
  const digestB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(digestA, digestB);
}

export function isValidLoginId(loginId: string): boolean {
  return VALID_LOGIN_ID_RE.test(loginId.trim());
}

export function isValidPasswordStrength(password: string): boolean {
  return typeof password === 'string' && password.length >= 8 && password.length <= 128;
}

export function isValidRecoveryEmail(email: string): boolean {
  const cleaned = email.trim();
  return cleaned.length <= 120 && VALID_EMAIL_RE.test(cleaned);
}

export function isPasswordResetEligibleRole(role: string): role is 'Super Admin' | 'Admin' {
  return PASSWORD_RESET_ROLES.includes(role as UserRole);
}

function sha256Hex(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex');
}

export function normalizeOperatorName(name: string): string {
  return name
    .replace(/\s*\([^)]+\)\s*$/, '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

function normalizeEnvSecretValue(raw: string | undefined): string {
  const trimmed = (raw || '').trim();
  if (!trimmed || trimmed === '""' || trimmed === "''" || /^MY_/i.test(trimmed)) {
    return '';
  }
  return trimmed;
}

const SUPER_ADMIN_GOOGLE_EMAIL = '0802510405101022@baust.edu.bd';

export function createRoleAuthStore(options?: {
  dataDir?: string;
  sessionSecret?: string;
  env?: NodeJS.ProcessEnv;
}) {
  const baseDir = path.resolve(options?.dataDir || path.resolve(process.cwd(), '.data'));
  const storePath = path.resolve(baseDir, 'role_credentials.json');
  if (!storePath.startsWith(baseDir + path.sep)) {
    throw new Error('Invalid credential store path resolution.');
  }

  const envRef = options?.env || process.env;
  const signingSecret =
    (envRef.SESSION_SECRET && envRef.SESSION_SECRET.trim()) ||
    options?.sessionSecret ||
    crypto.randomBytes(32).toString('hex');

  const revokedJtis = new Set<string>();
  const failedAttempts = new Map<string, { count: number; resetAt: number }>();

  const readStore = (): CredentialDiskFormat => {
    try {
      if (!fs.existsSync(storePath)) {
        return { version: 1, credentials: {} };
      }
      const raw = fs.readFileSync(storePath, 'utf8');
      const parsed = JSON.parse(raw) as CredentialDiskFormat;
      if (parsed && typeof parsed === 'object' && parsed.credentials) {
        return parsed;
      }
    } catch {
      // Fallback to empty store
    }
    return { version: 1, credentials: {} };
  };

  const writeStore = (data: CredentialDiskFormat): void => {
    if (!fs.existsSync(baseDir)) {
      fs.mkdirSync(baseDir, { recursive: true, mode: 0o700 });
    }
    const tempPath = path.resolve(baseDir, `role_credentials.${process.pid}.tmp`);
    if (!tempPath.startsWith(baseDir + path.sep)) {
      throw new Error('Invalid temp store path.');
    }
    fs.writeFileSync(tempPath, JSON.stringify(data, null, 2), { mode: 0o600 });
    fs.renameSync(tempPath, storePath);
  };

  const resolvePrimaryRecoveryEmail = (
    meta: RoleMetadata,
    stored?: StoredRoleCredential
  ): string | undefined => {
    if (!isPasswordResetEligibleRole(meta.role)) return undefined;
    const storedEmail = (stored?.recoveryEmail || '').trim();
    if (storedEmail && isValidRecoveryEmail(storedEmail)) return storedEmail;
    const envRecovery = meta.envRecoveryEmailKey
      ? normalizeEnvSecretValue(envRef[meta.envRecoveryEmailKey])
      : '';
    if (envRecovery && isValidRecoveryEmail(envRecovery)) return envRecovery;
    if (meta.role === 'Super Admin') {
      const gmailSender = normalizeEnvSecretValue(envRef.GMAIL_USER);
      if (gmailSender && isValidRecoveryEmail(gmailSender)) return gmailSender;
    }
    return undefined;
  };

  const resolveRoleState = (
    meta: RoleMetadata,
    disk: CredentialDiskFormat
  ): {
    source: 'env' | 'claimed' | 'unset';
    configured: boolean;
    loginId: string;
    recoveryEmail?: string;
    envPassword?: string;
    stored?: StoredRoleCredential;
  } => {
    const envPw = disk.envDisabled ? '' : normalizeEnvSecretValue(envRef[meta.envPasswordKey]);
    const envId = disk.envDisabled ? '' : normalizeEnvSecretValue(envRef[meta.envIdKey]);
    const stored = disk.credentials[meta.role];
    const recoveryEmail = resolvePrimaryRecoveryEmail(meta, stored);

    if (stored && stored.overrideEnv && stored.passwordHash && stored.salt) {
      return {
        source: 'claimed',
        configured: true,
        loginId: stored.loginId,
        recoveryEmail,
        stored,
      };
    }

    if (envPw.length > 0) {
      return {
        source: 'env',
        configured: true,
        loginId: envId || stored?.loginId || meta.defaultLoginId,
        recoveryEmail,
        envPassword: envPw,
        stored,
      };
    }

    if (stored && stored.passwordHash && stored.salt) {
      return {
        source: 'claimed',
        configured: true,
        loginId: stored.loginId,
        recoveryEmail,
        stored,
      };
    }

    return {
      source: 'unset',
      configured: false,
      loginId: envId || meta.defaultLoginId,
      recoveryEmail,
    };
  };

  const getPublicStatus = (): { needsBootstrap: boolean; roles: PublicRoleStatus[] } => {
    const disk = readStore();
    const accounts = Array.isArray(disk.accounts) ? disk.accounts : [];
    const roles: PublicRoleStatus[] = ACTIVE_ROLE_CATALOG.map((meta) => {
      const state = resolveRoleState(meta, disk);
      const hasExtraAccount = accounts.some((a) => a.role === meta.role && Boolean(a.passwordHash));
      const configured = state.configured || hasExtraAccount;
      return {
        role: meta.role,
        configured,
        source: state.configured ? state.source : hasExtraAccount ? 'claimed' : 'unset',
      };
    });
    const superAdmin = roles.find((r) => r.role === 'Super Admin');
    return {
      needsBootstrap: !superAdmin?.configured,
      roles,
    };
  };

  const buildProfileForRole = (
    meta: RoleMetadata,
    override?: { uid?: string; displayName?: string; assignedCounterId?: string; loginId?: string }
  ): UserProfile => ({
    uid: override?.uid || meta.uid,
    email: override?.loginId
      ? `${override.loginId.toLowerCase()}@baust.edu.bd`
      : meta.email,
    displayName: override?.displayName || meta.displayName,
    role: meta.role,
    assignedCounterId: override?.assignedCounterId || meta.assignedCounterId,
    isActive: true,
    createdAt: '2027-02-15T07:00:00.000Z',
  });

  const signSessionToken = (
    meta: RoleMetadata,
    loginId: string,
    override?: { uid?: string; displayName?: string; assignedCounterId?: string }
  ): {
    token: string;
    expiresAt: string;
  } => {
    const nowMs = Date.now();
    const exp = nowMs + SESSION_TTL_MS;
    const claims: SessionClaims = {
      jti: crypto.randomUUID(),
      uid: override?.uid || meta.uid,
      role: meta.role,
      loginId,
      ...(override?.displayName ? { displayName: override.displayName } : {}),
      ...(override?.assignedCounterId ? { assignedCounterId: override.assignedCounterId } : {}),
      iat: nowMs,
      exp,
    };
    const payloadB64 = Buffer.from(JSON.stringify(claims), 'utf8').toString('base64url');
    const sig = crypto
      .createHmac('sha256', signingSecret)
      .update(payloadB64)
      .digest('base64url');
    return {
      token: `${payloadB64}.${sig}`,
      expiresAt: new Date(exp).toISOString(),
    };
  };

  const verifySessionToken = (
    authHeader?: string
  ): { valid: boolean; user?: UserProfile; claims?: SessionClaims } => {
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return { valid: false };
    }
    const rawToken = authHeader.slice(7).trim();
    const dotIdx = rawToken.indexOf('.');
    if (dotIdx <= 0) return { valid: false };

    const payloadB64 = rawToken.slice(0, dotIdx);
    const sigB64 = rawToken.slice(dotIdx + 1);
    const expectedSig = crypto
      .createHmac('sha256', signingSecret)
      .update(payloadB64)
      .digest('base64url');

    if (!timingSafeEqualText(sigB64, expectedSig)) {
      return { valid: false };
    }

    try {
      const claims = JSON.parse(
        Buffer.from(payloadB64, 'base64url').toString('utf8')
      ) as SessionClaims;
      if (!claims || typeof claims.exp !== 'number' || claims.exp <= Date.now()) {
        return { valid: false };
      }
      if (!claims.jti || revokedJtis.has(claims.jti)) {
        return { valid: false };
      }
      const meta = ACTIVE_ROLE_CATALOG.find((m) => m.role === claims.role);
      if (!meta) return { valid: false };

      const disk = readStore();
      const targetKey = claims.uid === meta.uid ? `primary:${meta.role}` : claims.uid;
      const resetAt = disk.passwordResetAt?.[targetKey];
      if (typeof resetAt === 'number' && typeof claims.iat === 'number' && claims.iat < resetAt) {
        return { valid: false };
      }

      return {
        valid: true,
        user: buildProfileForRole(meta, {
          uid: claims.uid,
          displayName: claims.displayName,
          assignedCounterId: claims.assignedCounterId,
          loginId: claims.uid !== meta.uid ? claims.loginId : undefined,
        }),
        claims,
      };
    } catch {
      return { valid: false };
    }
  };

  const revokeSessionToken = (authHeader?: string): void => {
    const verified = verifySessionToken(authHeader);
    if (verified.valid && verified.claims?.jti) {
      revokedJtis.add(verified.claims.jti);
    }
  };

  const checkRateLimit = (rateKey: string): { allowed: boolean; retryAfterSec?: number } => {
    const now = Date.now();
    const entry = failedAttempts.get(rateKey);
    if (!entry || entry.resetAt <= now) {
      return { allowed: true };
    }
    if (entry.count >= RATE_LIMIT_MAX_ATTEMPTS) {
      return {
        allowed: false,
        retryAfterSec: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)),
      };
    }
    return { allowed: true };
  };

  const recordFailure = (rateKey: string): void => {
    const now = Date.now();
    const existing = failedAttempts.get(rateKey);
    if (!existing || existing.resetAt <= now) {
      failedAttempts.set(rateKey, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    } else {
      existing.count += 1;
    }
  };

  const clearFailure = (rateKey: string): void => {
    failedAttempts.delete(rateKey);
  };

  const bootstrapSuperAdmin = (params: {
    loginId: string;
    password: string;
    additionalRoles?: Array<{ role: UserRole; loginId: string; password: string }>;
  }):
    | { ok: true; token: string; expiresAt: string; user: UserProfile }
    | { ok: false; status: number; error: string } => {
    const disk = readStore();
    const superMeta = ACTIVE_ROLE_CATALOG.find((r) => r.role === 'Super Admin')!;
    const currentState = resolveRoleState(superMeta, disk);
    if (currentState.configured) {
      return {
        ok: false,
        status: 403,
        error: 'Super Admin credentials are already initialized. Sign in with your ID & password.',
      };
    }

    const cleanId = params.loginId.trim();
    if (!isValidLoginId(cleanId)) {
      return {
        ok: false,
        status: 400,
        error: 'Super Admin ID must be 3-64 characters (letters, numbers, ., _, -, @).',
      };
    }
    if (!isValidPasswordStrength(params.password)) {
      return {
        ok: false,
        status: 400,
        error: 'Password must be between 8 and 128 characters.',
      };
    }

    const nowIso = new Date().toISOString();
    const usedIds = new Set<string>([cleanId.toLowerCase()]);
    const { salt, passwordHash } = hashPasswordWithSalt(params.password);
    disk.credentials['Super Admin'] = {
      role: 'Super Admin',
      loginId: cleanId,
      salt,
      passwordHash,
      updatedAt: nowIso,
    };

    if (Array.isArray(params.additionalRoles)) {
      for (const item of params.additionalRoles) {
        const meta = ACTIVE_ROLE_CATALOG.find((m) => m.role === item.role);
        if (!meta || meta.role === 'Super Admin') continue;
        const idTrimmed = (item.loginId || '').trim();
        const pw = item.password || '';
        if (!idTrimmed && !pw) continue;
        if (!isValidLoginId(idTrimmed)) {
          return {
            ok: false,
            status: 400,
            error: `Invalid Login ID format for ${item.role}.`,
          };
        }
        if (usedIds.has(idTrimmed.toLowerCase())) {
          return {
            ok: false,
            status: 409,
            error: `Duplicate Login ID "${idTrimmed}" across roles.`,
          };
        }
        if (!isValidPasswordStrength(pw)) {
          return {
            ok: false,
            status: 400,
            error: `Password for ${item.role} must be at least 8 characters.`,
          };
        }
        usedIds.add(idTrimmed.toLowerCase());
        const hashed = hashPasswordWithSalt(pw);
        disk.credentials[meta.role] = {
          role: meta.role,
          loginId: idTrimmed,
          salt: hashed.salt,
          passwordHash: hashed.passwordHash,
          updatedAt: nowIso,
        };
      }
    }

    writeStore(disk);
    const { token, expiresAt } = signSessionToken(superMeta, cleanId);
    return {
      ok: true,
      token,
      expiresAt,
      user: buildProfileForRole(superMeta),
    };
  };

  const loginWithCredentials = (params: {
    role: string;
    loginId: string;
    password: string;
    clientIp?: string;
  }):
    | { ok: true; token: string; expiresAt: string; user: UserProfile }
    | { ok: false; status: number; error: string } => {
    const cleanRole = (params.role || '').trim();
    const cleanId = (params.loginId || '').trim();
    const rawPassword = typeof params.password === 'string' ? params.password : '';
    const ipKey = `${params.clientIp || 'local'}:${cleanRole}`;

    const rate = checkRateLimit(ipKey);
    if (!rate.allowed) {
      return {
        ok: false,
        status: 429,
        error: `Too many failed attempts. Try again in ${rate.retryAfterSec} seconds.`,
      };
    }

    const meta = ACTIVE_ROLE_CATALOG.find((m) => m.role === cleanRole);
    if (!meta) {
      recordFailure(ipKey);
      return { ok: false, status: 401, error: 'Invalid Role, Operator ID, or Password.' };
    }

    const disk = readStore();
    const state = resolveRoleState(meta, disk);
    const extraAccounts = (Array.isArray(disk.accounts) ? disk.accounts : []).filter(
      (a) => a.role === meta.role
    );

    if (!state.configured && extraAccounts.length === 0) {
      return {
        ok: false,
        status: 403,
        error: `Access locked: ${meta.role} ID & password have not been configured by Super Admin yet.`,
      };
    }

    // 1. Check primary role credential
    if (state.configured) {
      const idMatches = timingSafeEqualText(cleanId.toLowerCase(), state.loginId.toLowerCase());
      let passwordMatches = false;
      if (state.source === 'env' && state.envPassword) {
        passwordMatches = timingSafeEqualText(rawPassword, state.envPassword);
      } else if (state.stored) {
        passwordMatches = verifyScryptPassword(
          rawPassword,
          state.stored.salt,
          state.stored.passwordHash
        );
      }
      if (idMatches && passwordMatches) {
        clearFailure(ipKey);
        const { token, expiresAt } = signSessionToken(meta, state.loginId);
        return {
          ok: true,
          token,
          expiresAt,
          user: buildProfileForRole(meta),
        };
      }
    }

    // 2. Check additional operator accounts assigned to this role
    for (const acc of extraAccounts) {
      const idMatches = timingSafeEqualText(cleanId.toLowerCase(), acc.loginId.toLowerCase());
      const passwordMatches = verifyScryptPassword(rawPassword, acc.salt, acc.passwordHash);
      if (idMatches && passwordMatches) {
        clearFailure(ipKey);
        const override = {
          uid: acc.accountId,
          displayName: `${acc.displayName} (${meta.role})`,
          assignedCounterId: acc.assignedCounterId,
          loginId: acc.loginId,
        };
        const { token, expiresAt } = signSessionToken(meta, acc.loginId, override);
        return {
          ok: true,
          token,
          expiresAt,
          user: buildProfileForRole(meta, override),
        };
      }
    }

    recordFailure(ipKey);
    return { ok: false, status: 401, error: 'Invalid Role, Operator ID, or Password.' };
  };

  const listRoleCredentialsForAdmin = (): AdminRoleCredentialView[] => {
    const disk = readStore();
    return ACTIVE_ROLE_CATALOG.map((meta) => {
      const state = resolveRoleState(meta, disk);
      return {
        role: meta.role,
        displayName: meta.displayName,
        loginId: state.loginId,
        ...(isPasswordResetEligibleRole(meta.role) && state.recoveryEmail
          ? { recoveryEmail: state.recoveryEmail }
          : {}),
        configured: state.configured,
        source: state.source,
        updatedAt: state.stored?.updatedAt,
      };
    });
  };

  const listAdditionalAccounts = (): AdminOperatorAccountView[] => {
    const disk = readStore();
    const accounts = (Array.isArray(disk.accounts) ? disk.accounts : []).filter((a) =>
      CREDENTIAL_ROLES.includes(a.role)
    );
    return accounts.map((a) => ({
      accountId: a.accountId,
      role: a.role,
      displayName: a.displayName,
      loginId: a.loginId,
      ...(isPasswordResetEligibleRole(a.role) && a.recoveryEmail
        ? { recoveryEmail: a.recoveryEmail }
        : {}),
      assignedCounterId: a.assignedCounterId,
      createdAt: a.createdAt,
      updatedAt: a.updatedAt,
    }));
  };

  const isLoginIdTakenElsewhere = (
    disk: CredentialDiskFormat,
    candidateId: string,
    ignore?: { primaryRole?: UserRole; accountId?: string }
  ): string | null => {
    const targetLower = candidateId.trim().toLowerCase();
    for (const other of ACTIVE_ROLE_CATALOG) {
      if (ignore?.primaryRole && other.role === ignore.primaryRole) continue;
      const otherState = resolveRoleState(other, disk);
      if (
        otherState.configured &&
        otherState.loginId.trim().toLowerCase() === targetLower
      ) {
        return other.role;
      }
    }
    const accounts = Array.isArray(disk.accounts) ? disk.accounts : [];
    for (const acc of accounts) {
      if (!CREDENTIAL_ROLES.includes(acc.role)) continue;
      if (ignore?.accountId && acc.accountId === ignore.accountId) continue;
      if (acc.loginId.trim().toLowerCase() === targetLower) {
        return `${acc.displayName} (${acc.role})`;
      }
    }
    return null;
  };

  const isOperatorNameTakenElsewhere = (
    disk: CredentialDiskFormat,
    candidateName: string,
    ignore?: { accountId?: string }
  ): string | null => {
    const targetNorm = normalizeOperatorName(candidateName);
    if (!targetNorm) return null;
    for (const meta of ACTIVE_ROLE_CATALOG) {
      if (normalizeOperatorName(meta.displayName) === targetNorm) {
        return meta.displayName;
      }
    }
    const accounts = Array.isArray(disk.accounts) ? disk.accounts : [];
    for (const acc of accounts) {
      if (!CREDENTIAL_ROLES.includes(acc.role)) continue;
      if (ignore?.accountId && acc.accountId === ignore.accountId) continue;
      if (normalizeOperatorName(acc.displayName) === targetNorm) {
        return `${acc.displayName} (${acc.role})`;
      }
    }
    return null;
  };

  const upsertRoleCredential = (params: {
    role: string;
    loginId: string;
    password: string;
    recoveryEmail?: string;
  }):
    | { ok: true; item: AdminRoleCredentialView }
    | { ok: false; status: number; error: string } => {
    const meta = ACTIVE_ROLE_CATALOG.find((m) => m.role === params.role);
    if (!meta) {
      return {
        ok: false,
        status: 400,
        error: 'Credentials can only be managed for Super Admin, Admin, and Event Manager.',
      };
    }

    const cleanId = (params.loginId || '').trim();
    if (!isValidLoginId(cleanId)) {
      return {
        ok: false,
        status: 400,
        error: 'Operator ID must be 3-64 characters (letters, numbers, ., _, -, @).',
      };
    }

    if (!isValidPasswordStrength(params.password)) {
      return {
        ok: false,
        status: 400,
        error: 'Password must be between 8 and 128 characters.',
      };
    }

    const hasEmailParam = typeof params.recoveryEmail === 'string';
    const cleanEmail = (params.recoveryEmail || '').trim();
    if (hasEmailParam && cleanEmail && !isPasswordResetEligibleRole(meta.role)) {
      return {
        ok: false,
        status: 400,
        error: 'Recovery Gmail can only be assigned to Super Admin and Admin accounts.',
      };
    }
    if (hasEmailParam && cleanEmail && !isValidRecoveryEmail(cleanEmail)) {
      return {
        ok: false,
        status: 400,
        error: 'Enter a valid Gmail / email address for password reset recovery.',
      };
    }

    const disk = readStore();
    const envPw = disk.envDisabled ? '' : normalizeEnvSecretValue(envRef[meta.envPasswordKey]);
    const conflict = isLoginIdTakenElsewhere(disk, cleanId, { primaryRole: meta.role });
    if (conflict) {
      return {
        ok: false,
        status: 409,
        error: `Login ID "${cleanId}" is already assigned to ${conflict}. Each account must have a unique ID.`,
      };
    }

    const nowIso = new Date().toISOString();
    const { salt, passwordHash } = hashPasswordWithSalt(params.password);
    const prevStored = disk.credentials[meta.role];
    const nextRecoveryEmail = isPasswordResetEligibleRole(meta.role)
      ? hasEmailParam
        ? cleanEmail || undefined
        : prevStored?.recoveryEmail
      : undefined;

    disk.credentials[meta.role] = {
      role: meta.role,
      loginId: cleanId,
      salt,
      passwordHash,
      ...(nextRecoveryEmail ? { recoveryEmail: nextRecoveryEmail } : {}),
      updatedAt: nowIso,
      ...(envPw.length > 0 ? { overrideEnv: true } : {}),
    };
    writeStore(disk);

    const effectiveRecovery = resolvePrimaryRecoveryEmail(meta, disk.credentials[meta.role]);
    return {
      ok: true,
      item: {
        role: meta.role,
        displayName: meta.displayName,
        loginId: cleanId,
        ...(effectiveRecovery ? { recoveryEmail: effectiveRecovery } : {}),
        configured: true,
        source: 'claimed',
        updatedAt: nowIso,
      },
    };
  };

  const updatePrimaryRecoveryEmail = (params: {
    role: string;
    recoveryEmail: string;
  }):
    | { ok: true; item: AdminRoleCredentialView }
    | { ok: false; status: number; error: string } => {
    const meta = ACTIVE_ROLE_CATALOG.find((m) => m.role === params.role);
    if (!meta || !isPasswordResetEligibleRole(meta.role)) {
      return {
        ok: false,
        status: 403,
        error: 'Recovery Gmail reset is restricted to Super Admin and Admin accounts only.',
      };
    }

    const cleanEmail = (params.recoveryEmail || '').trim();
    if (cleanEmail && !isValidRecoveryEmail(cleanEmail)) {
      return {
        ok: false,
        status: 400,
        error: 'Enter a valid Gmail / email address.',
      };
    }

    const disk = readStore();
    const state = resolveRoleState(meta, disk);
    const prev = disk.credentials[meta.role];
    const nowIso = new Date().toISOString();

    disk.credentials[meta.role] = {
      role: meta.role,
      loginId: prev?.loginId || state.loginId,
      salt: prev?.salt || '',
      passwordHash: prev?.passwordHash || '',
      ...(cleanEmail ? { recoveryEmail: cleanEmail } : {}),
      updatedAt: prev?.updatedAt || nowIso,
      ...(prev?.overrideEnv ? { overrideEnv: true } : {}),
    };
    writeStore(disk);

    const nextState = resolveRoleState(meta, disk);
    return {
      ok: true,
      item: {
        role: meta.role,
        displayName: meta.displayName,
        loginId: nextState.loginId,
        ...(nextState.recoveryEmail ? { recoveryEmail: nextState.recoveryEmail } : {}),
        configured: nextState.configured,
        source: nextState.source,
        updatedAt: nextState.stored?.updatedAt,
      },
    };
  };

  const upsertAdditionalAccount = (params: {
    accountId?: string;
    role: string;
    displayName: string;
    loginId: string;
    password?: string;
    recoveryEmail?: string;
    assignedCounterId?: string;
  }):
    | { ok: true; account: AdminOperatorAccountView }
    | { ok: false; status: number; error: string } => {
    const meta = ACTIVE_ROLE_CATALOG.find((m) => m.role === params.role);
    if (!meta) {
      return {
        ok: false,
        status: 400,
        error: 'Operator accounts are restricted to Super Admin, Admin, and Event Manager.',
      };
    }

    const cleanName = (params.displayName || '').trim().replace(/\s+/g, ' ');
    if (cleanName.length < 2 || cleanName.length > 80) {
      return {
        ok: false,
        status: 400,
        error: 'Full name / label must be between 2 and 80 characters.',
      };
    }

    const cleanId = (params.loginId || '').trim();
    if (!isValidLoginId(cleanId)) {
      return {
        ok: false,
        status: 400,
        error: 'Login ID must be 3-64 characters (letters, numbers, ., _, -, @).',
      };
    }

    const hasEmailParam = typeof params.recoveryEmail === 'string';
    const cleanEmail = (params.recoveryEmail || '').trim();
    if (hasEmailParam && cleanEmail && !isPasswordResetEligibleRole(meta.role)) {
      return {
        ok: false,
        status: 400,
        error: 'Recovery Gmail can only be set for Super Admin and Admin accounts.',
      };
    }
    if (hasEmailParam && cleanEmail && !isValidRecoveryEmail(cleanEmail)) {
      return {
        ok: false,
        status: 400,
        error: 'Enter a valid Gmail / email address for password reset recovery.',
      };
    }

    const disk = readStore();
    if (!Array.isArray(disk.accounts)) disk.accounts = [];
    const existingIdx = params.accountId
      ? disk.accounts.findIndex((a) => a.accountId === params.accountId)
      : -1;

    if (params.accountId && existingIdx < 0) {
      return { ok: false, status: 404, error: 'Account not found.' };
    }

    const ignoreAccountId =
      existingIdx >= 0 ? disk.accounts[existingIdx].accountId : undefined;

    const nameConflict = isOperatorNameTakenElsewhere(disk, cleanName, {
      accountId: ignoreAccountId,
    });
    if (nameConflict) {
      return {
        ok: false,
        status: 409,
        error: `Operator name "${cleanName}" already exists (${nameConflict}). Duplicate operator names are not allowed.`,
      };
    }

    const conflict = isLoginIdTakenElsewhere(disk, cleanId, {
      accountId: ignoreAccountId,
    });
    if (conflict) {
      return {
        ok: false,
        status: 409,
        error: `Login ID "${cleanId}" is already assigned to ${conflict}.`,
      };
    }

    const rawPw = typeof params.password === 'string' ? params.password : '';
    const isCreating = existingIdx < 0;
    if ((isCreating || rawPw.length > 0) && !isValidPasswordStrength(rawPw)) {
      return {
        ok: false,
        status: 400,
        error: 'Password must be between 8 and 128 characters.',
      };
    }

    const nowIso = new Date().toISOString();
    const cleanCounter = (params.assignedCounterId || '').trim() || undefined;

    if (existingIdx >= 0) {
      const prev = disk.accounts[existingIdx];
      const cred = rawPw.length > 0 ? hashPasswordWithSalt(rawPw) : null;
      const nextRecoveryEmail = isPasswordResetEligibleRole(meta.role)
        ? hasEmailParam
          ? cleanEmail || undefined
          : prev.recoveryEmail
        : undefined;
      const updated: StoredOperatorAccount = {
        ...prev,
        role: meta.role,
        displayName: cleanName,
        loginId: cleanId,
        ...(nextRecoveryEmail ? { recoveryEmail: nextRecoveryEmail } : { recoveryEmail: undefined }),
        assignedCounterId: cleanCounter,
        salt: cred ? cred.salt : prev.salt,
        passwordHash: cred ? cred.passwordHash : prev.passwordHash,
        updatedAt: nowIso,
      };
      if (!updated.recoveryEmail) delete updated.recoveryEmail;
      disk.accounts[existingIdx] = updated;
      writeStore(disk);
      return {
        ok: true,
        account: {
          accountId: updated.accountId,
          role: updated.role,
          displayName: updated.displayName,
          loginId: updated.loginId,
          ...(updated.recoveryEmail ? { recoveryEmail: updated.recoveryEmail } : {}),
          assignedCounterId: updated.assignedCounterId,
          createdAt: updated.createdAt,
          updatedAt: updated.updatedAt,
        },
      };
    }

    const { salt, passwordHash } = hashPasswordWithSalt(rawPw);
    const created: StoredOperatorAccount = {
      accountId: `acc_${crypto.randomUUID().slice(0, 12)}`,
      role: meta.role,
      displayName: cleanName,
      loginId: cleanId,
      ...(isPasswordResetEligibleRole(meta.role) && cleanEmail
        ? { recoveryEmail: cleanEmail }
        : {}),
      assignedCounterId: cleanCounter,
      salt,
      passwordHash,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    disk.accounts.push(created);
    writeStore(disk);
    return {
      ok: true,
      account: {
        accountId: created.accountId,
        role: created.role,
        displayName: created.displayName,
        loginId: created.loginId,
        ...(created.recoveryEmail ? { recoveryEmail: created.recoveryEmail } : {}),
        assignedCounterId: created.assignedCounterId,
        createdAt: created.createdAt,
        updatedAt: created.updatedAt,
      },
    };
  };

  const deleteAdditionalAccount = (
    accountId: string
  ): { ok: true } | { ok: false; status: number; error: string } => {
    const disk = readStore();
    const accounts = Array.isArray(disk.accounts) ? disk.accounts : [];
    const next = accounts.filter((a) => a.accountId !== accountId);
    if (next.length === accounts.length) {
      return { ok: false, status: 404, error: 'Account not found.' };
    }
    disk.accounts = next;
    writeStore(disk);
    return { ok: true };
  };

  const issueSuperAdminSessionFromVerifiedGoogle = (
    email: string
  ):
    | { ok: true; token: string; expiresAt: string; user: UserProfile }
    | { ok: false; status: number; error: string } => {
    if ((email || '').trim().toLowerCase() !== SUPER_ADMIN_GOOGLE_EMAIL) {
      return {
        ok: false,
        status: 403,
        error: `Only verified Super Admin (${SUPER_ADMIN_GOOGLE_EMAIL}) can unlock role credentials.`,
      };
    }
    const superMeta = ROLE_CATALOG.find((m) => m.role === 'Super Admin')!;
    const disk = readStore();
    const state = resolveRoleState(superMeta, disk);
    const { token, expiresAt } = signSessionToken(superMeta, state.loginId);
    return {
      ok: true,
      token,
      expiresAt,
      user: buildProfileForRole(superMeta),
    };
  };

  const createPasswordResetChallenge = (params: {
    role: string;
    loginId?: string;
    email: string;
    clientIp?: string;
  }):
    | {
        ok: true;
        matched: false;
      }
    | {
        ok: true;
        matched: true;
        rawToken: string;
        toEmail: string;
        role: 'Super Admin' | 'Admin';
        displayName: string;
        loginId: string;
        expiresMinutes: number;
      }
    | { ok: false; status: number; error: string } => {
    const cleanRole = (params.role || '').trim();
    if (!isPasswordResetEligibleRole(cleanRole)) {
      return {
        ok: false,
        status: 403,
        error: 'Forgot password is only available for Super Admin and Admin accounts.',
      };
    }

    const ipKey = `${params.clientIp || 'local'}:reset:${cleanRole}`;
    const rate = checkRateLimit(ipKey);
    if (!rate.allowed) {
      return {
        ok: false,
        status: 429,
        error: `Too many password reset requests. Try again in ${rate.retryAfterSec} seconds.`,
      };
    }
    recordFailure(ipKey);

    const cleanEmail = (params.email || '').trim();
    if (!isValidRecoveryEmail(cleanEmail)) {
      return {
        ok: false,
        status: 400,
        error: 'Enter a valid Gmail / email address.',
      };
    }

    const cleanLoginId = (params.loginId || '').trim();
    const meta = ACTIVE_ROLE_CATALOG.find((m) => m.role === cleanRole);
    if (!meta) {
      return { ok: true, matched: false };
    }

    const disk = readStore();
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const emailLower = cleanEmail.toLowerCase();

    let matchedTarget:
      | {
          targetType: 'primary';
          loginId: string;
          displayName: string;
          email: string;
        }
      | {
          targetType: 'account';
          accountId: string;
          loginId: string;
          displayName: string;
          email: string;
        }
      | null = null;

    // 1. Check primary Super Admin / Admin role credential
    const state = resolveRoleState(meta, disk);
    if (
      state.configured &&
      state.recoveryEmail &&
      timingSafeEqualText(emailLower, state.recoveryEmail.toLowerCase()) &&
      (!cleanLoginId || timingSafeEqualText(cleanLoginId.toLowerCase(), state.loginId.toLowerCase()))
    ) {
      matchedTarget = {
        targetType: 'primary',
        loginId: state.loginId,
        displayName: meta.displayName,
        email: state.recoveryEmail,
      };
    }

    // 2. Check additional Super Admin / Admin operator accounts
    if (!matchedTarget) {
      const accounts = Array.isArray(disk.accounts) ? disk.accounts : [];
      for (const acc of accounts) {
        if (acc.role !== cleanRole || !acc.recoveryEmail || !acc.passwordHash) continue;
        if (
          timingSafeEqualText(emailLower, acc.recoveryEmail.toLowerCase()) &&
          (!cleanLoginId ||
            timingSafeEqualText(cleanLoginId.toLowerCase(), acc.loginId.toLowerCase()))
        ) {
          matchedTarget = {
            targetType: 'account',
            accountId: acc.accountId,
            loginId: acc.loginId,
            displayName: `${acc.displayName} (${cleanRole})`,
            email: acc.recoveryEmail,
          };
          break;
        }
      }
    }

    if (!matchedTarget) {
      return { ok: true, matched: false };
    }

    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = sha256Hex(rawToken);

    const activeTokens = (Array.isArray(disk.resetTokens) ? disk.resetTokens : []).filter(
      (t) =>
        !t.usedAt &&
        t.expiresAt > nowMs &&
        !(
          t.role === cleanRole &&
          t.targetType === matchedTarget!.targetType &&
          t.accountId === (matchedTarget!.targetType === 'account' ? matchedTarget!.accountId : undefined)
        )
    );

    activeTokens.push({
      tokenHash,
      role: cleanRole,
      targetType: matchedTarget.targetType,
      ...(matchedTarget.targetType === 'account'
        ? { accountId: matchedTarget.accountId }
        : {}),
      loginId: matchedTarget.loginId,
      displayName: matchedTarget.displayName,
      email: matchedTarget.email,
      createdAt: nowIso,
      expiresAt: nowMs + RESET_TOKEN_TTL_MS,
    });

    disk.resetTokens = activeTokens;
    writeStore(disk);

    return {
      ok: true,
      matched: true,
      rawToken,
      toEmail: matchedTarget.email,
      role: cleanRole,
      displayName: matchedTarget.displayName,
      loginId: matchedTarget.loginId,
      expiresMinutes: 15,
    };
  };

  const verifyPasswordResetToken = (
    rawToken: string
  ):
    | {
        ok: true;
        role: 'Super Admin' | 'Admin';
        displayName: string;
        loginId: string;
        expiresAt: string;
      }
    | { ok: false; status: number; error: string } => {
    const cleanToken = (rawToken || '').trim();
    if (!/^[a-f0-9]{64}$/i.test(cleanToken)) {
      return {
        ok: false,
        status: 400,
        error: 'This password reset link is invalid or malformed.',
      };
    }
    const tokenHash = sha256Hex(cleanToken);
    const disk = readStore();
    const nowMs = Date.now();
    const match = (Array.isArray(disk.resetTokens) ? disk.resetTokens : []).find(
      (t) =>
        timingSafeEqualText(t.tokenHash, tokenHash) &&
        !t.usedAt &&
        t.expiresAt > nowMs &&
        isPasswordResetEligibleRole(t.role)
    );
    if (!match) {
      return {
        ok: false,
        status: 400,
        error: 'This password reset link is invalid or has expired. Request a new link.',
      };
    }
    return {
      ok: true,
      role: match.role,
      displayName: match.displayName,
      loginId: match.loginId,
      expiresAt: new Date(match.expiresAt).toISOString(),
    };
  };

  const completePasswordReset = (params: {
    token: string;
    newPassword: string;
    clientIp?: string;
  }):
    | { ok: true; role: 'Super Admin' | 'Admin'; loginId: string; displayName: string }
    | { ok: false; status: number; error: string } => {
    const ipKey = `${params.clientIp || 'local'}:reset_complete`;
    const rate = checkRateLimit(ipKey);
    if (!rate.allowed) {
      return {
        ok: false,
        status: 429,
        error: `Too many reset attempts. Try again in ${rate.retryAfterSec} seconds.`,
      };
    }

    const cleanToken = (params.token || '').trim();
    if (!/^[a-f0-9]{64}$/i.test(cleanToken)) {
      recordFailure(ipKey);
      return {
        ok: false,
        status: 400,
        error: 'This password reset link is invalid or malformed.',
      };
    }

    if (!isValidPasswordStrength(params.newPassword)) {
      return {
        ok: false,
        status: 400,
        error: 'New password must be between 8 and 128 characters.',
      };
    }

    const tokenHash = sha256Hex(cleanToken);
    const disk = readStore();
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const tokensList = Array.isArray(disk.resetTokens) ? disk.resetTokens : [];
    const matchIdx = tokensList.findIndex(
      (t) =>
        timingSafeEqualText(t.tokenHash, tokenHash) &&
        !t.usedAt &&
        t.expiresAt > nowMs &&
        isPasswordResetEligibleRole(t.role)
    );
    if (matchIdx < 0) {
      recordFailure(ipKey);
      return {
        ok: false,
        status: 400,
        error: 'This password reset link is invalid or has expired. Request a new link.',
      };
    }

    const entry = tokensList[matchIdx];
    const { salt, passwordHash } = hashPasswordWithSalt(params.newPassword);
    let targetResetKey = '';

    if (entry.targetType === 'primary') {
      const meta = ACTIVE_ROLE_CATALOG.find((m) => m.role === entry.role);
      if (!meta) {
        return { ok: false, status: 400, error: 'Target role unavailable.' };
      }
      const envPw = disk.envDisabled ? '' : normalizeEnvSecretValue(envRef[meta.envPasswordKey]);
      const prev = disk.credentials[meta.role];
      disk.credentials[meta.role] = {
        role: meta.role,
        loginId: prev?.loginId || entry.loginId,
        salt,
        passwordHash,
        ...(prev?.recoveryEmail ? { recoveryEmail: prev.recoveryEmail } : { recoveryEmail: entry.email }),
        updatedAt: nowIso,
        ...(envPw.length > 0 || prev?.overrideEnv ? { overrideEnv: true } : {}),
      };
      targetResetKey = `primary:${meta.role}`;
    } else {
      const accounts = Array.isArray(disk.accounts) ? disk.accounts : [];
      const accIdx = accounts.findIndex((a) => a.accountId === entry.accountId);
      if (accIdx < 0 || !isPasswordResetEligibleRole(accounts[accIdx].role)) {
        return { ok: false, status: 404, error: 'Target account no longer exists.' };
      }
      accounts[accIdx] = {
        ...accounts[accIdx],
        salt,
        passwordHash,
        updatedAt: nowIso,
      };
      disk.accounts = accounts;
      targetResetKey = accounts[accIdx].accountId;
    }

    disk.resetTokens = tokensList
      .map((t, idx) => (idx === matchIdx ? { ...t, usedAt: nowIso } : t))
      .filter((t) => (t.expiresAt > nowMs && !t.usedAt) || t.tokenHash === tokenHash);

    if (!disk.passwordResetAt) disk.passwordResetAt = {};
    disk.passwordResetAt[targetResetKey] = nowMs;

    writeStore(disk);
    clearFailure(ipKey);
    clearFailure(`${params.clientIp || 'local'}:${entry.role}`);

    return {
      ok: true,
      role: entry.role,
      loginId: entry.loginId,
      displayName: entry.displayName,
    };
  };

  const resetAllCredentials = (): {
    ok: true;
    status: { needsBootstrap: boolean; roles: PublicRoleStatus[] };
  } => {
    const nextDisk: CredentialDiskFormat = {
      version: 1,
      envDisabled: true,
      credentials: {},
      accounts: [],
      resetTokens: [],
    };
    writeStore(nextDisk);
    failedAttempts.clear();
    return {
      ok: true,
      status: getPublicStatus(),
    };
  };

  return {
    getPublicStatus,
    bootstrapSuperAdmin,
    loginWithCredentials,
    verifySessionToken,
    revokeSessionToken,
    listRoleCredentialsForAdmin,
    listAdditionalAccounts,
    upsertRoleCredential,
    updatePrimaryRecoveryEmail,
    upsertAdditionalAccount,
    deleteAdditionalAccount,
    issueSuperAdminSessionFromVerifiedGoogle,
    createPasswordResetChallenge,
    verifyPasswordResetToken,
    completePasswordReset,
    resetAllCredentials,
  };
}
