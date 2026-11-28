import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
  testFirestoreConnection,
} from '../lib/firebase';
import {
  SEED_AUDIT_LOGS,
  SEED_COLLECTIONS,
  SEED_COUNTERS,
  SEED_GUEST_QUOTAS,
  SEED_SETTINGS,
  SEED_TOKENS,
} from '../data/seedData';
import {
  AppNotification,
  AppPage,
  AuditLog,
  BulkImportBatch,
  Counter,
  FoodCollection,
  FoodToken,
  GuestQuota,
  requiresQrCode,
  ROLE_PERMISSIONS,
  SystemSettings,
  TokenCategory,
  TokenStatus,
  UserProfile,
  UserRole,
  VerificationMode,
} from '../types/fest';
import {
  BulkRowPreview,
  canAccessPage,
  computeDashboardStats,
  computeRollbackTokens,
  DashboardStats,
  deduplicateCounters,
  findDuplicateCounterConflict,
  findDuplicateToken,
  getDefaultPageForRole,
  isAdminOrSuperAdmin,
  normalizeCounterCode,
  normalizeCounterName,
  normalizePhoneForComparison,
  processMealVerification,
  resolvePageFromPathname,
  ScanAttemptOutcome,
} from '../utils/foodEngine';
import {
  getEffectiveEventName,
  loadBrandingCache,
  loadCachedAuthStatus,
  loadCachedOperatorSession,
  saveBrandingCache,
  saveCachedAuthStatus,
  saveCachedOperatorSession,
  syncDocumentBranding,
} from '../utils/eventBranding';

const STORAGE_KEY = 'baust_cse_fest_2027_state_v3';

const MILITARY_RANK_PREFIX_RE =
  /^(?:Maj\.?\s*Gen\.?|Brig\.?\s*Gen\.?|Lt\.?\s*Gen\.?|Lt\.?\s*Col\.?|Maj\.?|Capt\.?|Sgt\.?|Col\.?|Lt\.?|Gen\.?|Cadet)\s+/i;

function cleanMilitaryRankText(value?: string): string | undefined {
  if (!value) return value;
  let next = value.trim();
  if (next === 'Cadet Dining Counter B') return 'North Plaza Dining Counter B';
  if (next === 'VIP & Officers Mess C') return 'VIP & Guest Lounge C';
  if (next === 'BAUST Officers Lounge') return 'BAUST VIP Guest Lounge';
  if (next === 'Honorable Chief Guest & Commandant') return 'Honorable Chief Guest';
  if (next === 'Bangladesh Army') return 'BAUST Guest Patron';
  while (MILITARY_RANK_PREFIX_RE.test(next)) {
    next = next.replace(MILITARY_RANK_PREFIX_RE, '').trim();
  }
  return next;
}

interface PersistedDemoState {
  tokens: FoodToken[];
  counters: Counter[];
  collections: FoodCollection[];
  guestQuotas: GuestQuota[];
  auditLogs: AuditLog[];
  importBatches?: BulkImportBatch[];
  settings: SystemSettings;
}

export interface AuthRoleStatus {
  role: UserRole;
  configured: boolean;
  source: 'env' | 'claimed' | 'unset';
}

export interface AuthBootstrapStatus {
  needsBootstrap: boolean;
  roles: AuthRoleStatus[];
  emailConfigured?: boolean;
}

export interface AdminRoleCredentialRow {
  role: UserRole;
  displayName: string;
  loginId: string;
  recoveryEmail?: string;
  configured: boolean;
  source: 'env' | 'claimed' | 'unset';
  updatedAt?: string;
}

export interface AdminOperatorAccountRow {
  accountId: string;
  role: UserRole;
  displayName: string;
  loginId: string;
  recoveryEmail?: string;
  assignedCounterId?: string;
  createdAt: string;
  updatedAt: string;
}

interface FestContextValue {
  currentUser: UserProfile | null;
  authLoading: boolean;
  isFirebaseMode: boolean;
  hasCredentialSession: boolean;
  authStatus: AuthBootstrapStatus | null;
  refreshAuthStatus: () => Promise<void>;
  pendingResetToken: string | null;
  clearPendingResetToken: () => void;
  activePage: AppPage;
  setActivePage: (page: AppPage) => void;
  activeCounterId: string;
  setActiveCounterId: (id: string) => void;
  tokens: FoodToken[];
  counters: Counter[];
  collections: FoodCollection[];
  guestQuotas: GuestQuota[];
  auditLogs: AuditLog[];
  importBatches: BulkImportBatch[];
  settings: SystemSettings;
  stats: DashboardStats;
  notifications: AppNotification[];
  dismissNotification: (id: string) => void;
  loginWithGoogle: () => Promise<void>;
  loginWithCredentials: (role: UserRole, loginId: string, password: string) => Promise<boolean>;
  bootstrapSuperAdmin: (params: {
    loginId: string;
    password: string;
    additionalRoles?: Array<{ role: UserRole; loginId: string; password: string }>;
  }) => Promise<boolean>;
  unlockCredentialSession: (loginId: string, password: string) => Promise<boolean>;
  unlockWithFirebaseGoogle: () => Promise<boolean>;
  fetchRoleCredentials: () => Promise<{
    credentials: AdminRoleCredentialRow[];
    accounts: AdminOperatorAccountRow[];
    emailConfigured: boolean;
    senderEmail?: string;
  }>;
  saveRoleCredential: (params: {
    role: UserRole;
    loginId: string;
    password: string;
    recoveryEmail?: string;
  }) => Promise<{ ok: boolean; error?: string; item?: AdminRoleCredentialRow }>;
  saveRoleRecoveryEmail: (params: {
    role: UserRole;
    recoveryEmail: string;
  }) => Promise<{ ok: boolean; error?: string; item?: AdminRoleCredentialRow }>;
  createOperatorAccount: (params: {
    role: UserRole;
    displayName: string;
    loginId: string;
    password: string;
    recoveryEmail?: string;
    assignedCounterId?: string;
  }) => Promise<{ ok: boolean; error?: string; account?: AdminOperatorAccountRow }>;
  updateOperatorAccount: (params: {
    accountId: string;
    role: UserRole;
    displayName: string;
    loginId: string;
    password?: string;
    recoveryEmail?: string;
    assignedCounterId?: string;
  }) => Promise<{ ok: boolean; error?: string; account?: AdminOperatorAccountRow }>;
  deleteOperatorAccount: (accountId: string) => Promise<{ ok: boolean; error?: string }>;
  requestAdminPasswordReset: (params: {
    role: UserRole;
    loginId?: string;
    email: string;
  }) => Promise<{ ok: boolean; message?: string; error?: string }>;
  verifyPasswordResetToken: (token: string) => Promise<{
    ok: boolean;
    role?: 'Super Admin' | 'Admin';
    displayName?: string;
    loginId?: string;
    expiresAt?: string;
    error?: string;
  }>;
  completePasswordReset: (params: {
    token: string;
    newPassword: string;
  }) => Promise<{
    ok: boolean;
    role?: 'Super Admin' | 'Admin';
    loginId?: string;
    displayName?: string;
    error?: string;
  }>;
  resetAllRoleCredentials: () => Promise<{ ok: boolean; error?: string }>;
  logout: () => Promise<void>;
  verifyAndCollect: (params: {
    codeOrTokenId: string;
    byTokenId?: boolean;
    mode: VerificationMode;
    counterId?: string;
    overrideToken?: FoodToken;
  }) => Promise<ScanAttemptOutcome>;
  addToken: (
    input: Omit<FoodToken, 'id' | 'createdAt' | 'status'>
  ) => Promise<{ ok: boolean; error?: string; token?: FoodToken }>;
  updateTokenDetails: (tokenId: string, patch: Partial<FoodToken>) => Promise<void>;
  updateTokenStatus: (tokenId: string, status: TokenStatus) => Promise<void>;
  bulkImportTokens: (
    rows: BulkRowPreview[],
    meta?: { fileName?: string; sourceType?: 'CSV' | 'XLSX' | 'PASTE' }
  ) => Promise<{
    batch: BulkImportBatch;
    totalRecords: number;
    imported: number;
    failed: number;
    duplicate: number;
  }>;
  rollbackImportBatch: (
    batchId: string
  ) => Promise<{ removedCount: number; preservedCollectedCount: number }>;
  addCounter: (input: {
    name: string;
    code: string;
    location: string;
    operatorName: string;
    allocatedMeals: number;
  }) => Promise<{ ok: boolean; error?: string }>;
  updateCounter: (
    counterId: string,
    patch: Partial<Counter>
  ) => Promise<{ ok: boolean; error?: string }>;
  deleteCounter: (counterId: string) => Promise<{ ok: boolean; error?: string }>;
  updateGuestQuota: (quotaId: string, patch: Partial<GuestQuota>) => Promise<void>;
  updateSettings: (patch: Partial<SystemSettings>) => Promise<void>;
  resetDemoData: () => void;
  authError: string | null;
}

const FestContext = createContext<FestContextValue | undefined>(undefined);

function loadInitialDemoState(): PersistedDemoState {
  const cachedBranding = loadBrandingCache();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as PersistedDemoState;
      if (parsed && Array.isArray(parsed.tokens) && Array.isArray(parsed.counters)) {
        return {
          ...parsed,
          counters: deduplicateCounters(parsed.counters),
          settings: {
            ...SEED_SETTINGS,
            ...parsed.settings,
            ...(cachedBranding || {}),
          },
        };
      }
    }
  } catch {
    // Fallback to clean seed
  }
  return {
    tokens: SEED_TOKENS,
    counters: SEED_COUNTERS,
    collections: SEED_COLLECTIONS,
    guestQuotas: SEED_GUEST_QUOTAS,
    auditLogs: SEED_AUDIT_LOGS,
    importBatches: [],
    settings: {
      ...SEED_SETTINGS,
      ...(cachedBranding || {}),
    },
  };
}

export const FestProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const initialDemo = useMemo(() => loadInitialDemoState(), []);
  const initialSession = useMemo(() => loadCachedOperatorSession(), []);

  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [sessionToken, setSessionToken] = useState<string | null>(null);
  const [currentUser, setCurrentUser] = useState<UserProfile | null>(
    () => initialSession?.user || null
  );
  const [authStatus, setAuthStatus] = useState<AuthBootstrapStatus | null>(() =>
    loadCachedAuthStatus<AuthBootstrapStatus>()
  );
  const [pendingResetToken, setPendingResetToken] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    const token = new URLSearchParams(window.location.search).get('resetToken')?.trim() || '';
    return token.length > 0 ? token : null;
  });
  const [authLoading, setAuthLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    if (url.searchParams.has('resetToken')) {
      url.searchParams.delete('resetToken');
      const nextUrl = `${url.pathname}${url.search}${url.hash}`;
      window.history.replaceState(null, '', nextUrl || '/');
    }
  }, []);

  const clearPendingResetToken = useCallback(() => {
    setPendingResetToken(null);
  }, []);

  const [tokens, setTokens] = useState<FoodToken[]>(initialDemo.tokens);
  const tokensRef = useRef<FoodToken[]>(tokens);
  tokensRef.current = tokens;
  const [counters, setCounters] = useState<Counter[]>(initialDemo.counters);
  const countersRef = useRef<Counter[]>(counters);
  countersRef.current = counters;
  const [collections, setCollections] = useState<FoodCollection[]>(initialDemo.collections);
  const [guestQuotas, setGuestQuotas] = useState<GuestQuota[]>(initialDemo.guestQuotas);
  const guestQuotasRef = useRef<GuestQuota[]>(guestQuotas);
  guestQuotasRef.current = guestQuotas;
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>(initialDemo.auditLogs);
  const [importBatches, setImportBatches] = useState<BulkImportBatch[]>(
    initialDemo.importBatches || []
  );
  const [settings, setSettings] = useState<SystemSettings>(initialDemo.settings);

  const [activePage, setActivePageState] = useState<AppPage>(() =>
    initialSession?.user ? getDefaultPageForRole(initialSession.user.role) : 'dashboard'
  );
  const [activeCounterId, setActiveCounterId] = useState<string>(
    initialSession?.activeCounterId || initialDemo.counters[0]?.id || 'cnt-main-a'
  );
  const [notifications, setNotifications] = useState<AppNotification[]>([]);

  const isFirebaseMode = Boolean(firebaseUser);

  const pushNotification = useCallback((note: Omit<AppNotification, 'id' | 'timestamp'>) => {
    const id = `note_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const entry: AppNotification = {
      ...note,
      id,
      timestamp: new Date().toISOString(),
    };
    setNotifications([entry]);
    setTimeout(() => {
      setNotifications((prev) => prev.filter((n) => n.id !== id));
    }, 3800);
  }, []);

  const dismissNotification = useCallback((id: string) => {
    setNotifications((prev) => prev.filter((n) => n.id !== id));
  }, []);

  // Sync browser title, favicon, and local branding cache on any settings update
  useEffect(() => {
    saveBrandingCache(settings);
    syncDocumentBranding(settings);
  }, [settings]);

  // Persist operational state in localStorage for instant offline continuity
  useEffect(() => {
    const payload: PersistedDemoState = {
      tokens,
      counters,
      collections,
      guestQuotas,
      auditLogs,
      importBatches,
      settings,
    };
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      try {
        localStorage.setItem(
          STORAGE_KEY,
          JSON.stringify({
            ...payload,
            auditLogs: auditLogs.slice(0, 50),
            collections: collections.slice(0, 100),
            importBatches: importBatches.slice(0, 10),
          })
        );
      } catch {
        // Ignore persistent storage quota exhaustion
      }
    }
  }, [tokens, counters, collections, guestQuotas, auditLogs, importBatches, settings]);

  // Initial Firestore connectivity validation
  useEffect(() => {
    void testFirestoreConnection();
  }, []);

  // Seed Firestore if empty, and clean any legacy military ranks from existing Firestore docs
  const ensureFirestoreSeeded = useCallback(async (profile: UserProfile) => {
    if (profile.role !== 'Super Admin' && profile.role !== 'Admin') return;
    try {
      const existingCounters = await getDocs(collection(db, 'counters'));
      if (existingCounters.empty) {
        const batch = writeBatch(db);
        for (const c of SEED_COUNTERS) {
          batch.set(doc(db, 'counters', c.id), c);
        }
        for (const gq of SEED_GUEST_QUOTAS) {
          batch.set(doc(db, 'guestQuotas', gq.id), gq);
        }
        batch.set(doc(db, 'settings', SEED_SETTINGS.id), SEED_SETTINGS);
        for (const t of SEED_TOKENS) {
          batch.set(doc(db, 'tokens', t.id), t);
        }
        for (const col of SEED_COLLECTIONS) {
          batch.set(doc(db, 'collections', col.id), col);
        }
        for (const log of SEED_AUDIT_LOGS) {
          batch.set(doc(db, 'auditLogs', log.id), { ...log, actorUid: profile.uid });
        }
        await batch.commit();
        return;
      }

      const nowIso = new Date().toISOString();
      const updates: Array<{ col: 'counters' | 'tokens'; id: string; patch: Record<string, string> }> = [];

      for (const cSnap of existingCounters.docs) {
        const c = cSnap.data() as Counter;
        const cleanName = cleanMilitaryRankText(c.name) || c.name;
        const cleanLocation = cleanMilitaryRankText(c.location) || c.location;
        const cleanOperator = cleanMilitaryRankText(c.operatorName);
        if (
          cleanName !== c.name ||
          cleanLocation !== c.location ||
          cleanOperator !== c.operatorName
        ) {
          const patch: Record<string, string> = {
            name: cleanName,
            location: cleanLocation,
            updatedAt: nowIso,
          };
          if (cleanOperator !== undefined) {
            patch.operatorName = cleanOperator;
          }
          updates.push({ col: 'counters', id: cSnap.id, patch });
        }
      }

      const existingTokens = await getDocs(collection(db, 'tokens'));
      for (const tSnap of existingTokens.docs) {
        const t = tSnap.data() as FoodToken;
        const cleanFullName = cleanMilitaryRankText(t.fullName) || t.fullName;
        const cleanDesignation = cleanMilitaryRankText(t.designation);
        const cleanInstitution = cleanMilitaryRankText(t.institution);
        const cleanCounterName = cleanMilitaryRankText(t.collectedCounterName);
        const cleanCollector = cleanMilitaryRankText(t.collectedByName);

        if (
          cleanFullName !== t.fullName ||
          cleanDesignation !== t.designation ||
          cleanInstitution !== t.institution ||
          cleanCounterName !== t.collectedCounterName ||
          cleanCollector !== t.collectedByName
        ) {
          const patch: Record<string, string> = {
            fullName: cleanFullName,
            updatedAt: nowIso,
          };
          if (cleanDesignation !== undefined) patch.designation = cleanDesignation;
          if (cleanInstitution !== undefined) patch.institution = cleanInstitution;
          if (cleanCounterName !== undefined) patch.collectedCounterName = cleanCounterName;
          if (cleanCollector !== undefined) patch.collectedByName = cleanCollector;
          updates.push({ col: 'tokens', id: tSnap.id, patch });
        }
      }

      for (let i = 0; i < updates.length; i += 400) {
        const wb = writeBatch(db);
        for (const item of updates.slice(i, i + 400)) {
          wb.update(doc(db, item.col, item.id), item.patch);
        }
        await wb.commit();
      }
    } catch (err) {
      console.error('Firestore initial seed or cleanup skipped/failed:', err);
    }
  }, []);

  // Firebase Auth State Observer
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (user) {
        try {
          const userRef = doc(db, 'users', user.uid);
          const snap = await getDoc(userRef);
          const nowIso = new Date().toISOString();
          const isSuperAdmin = user.email === '0802510405101022@baust.edu.bd';
          let profile: UserProfile;

          if (snap.exists()) {
            profile = snap.data() as UserProfile;
          } else {
            profile = {
              uid: user.uid,
              email: user.email || 'operator@baust.edu.bd',
              displayName: user.displayName || 'Fest Operator',
              role: isSuperAdmin ? 'Super Admin' : 'Counter Operator',
              assignedCounterId: 'cnt-main-a',
              isActive: true,
              createdAt: nowIso,
            };
            await setDoc(userRef, profile);
          }

          setCurrentUser(profile);
          setActivePageState(getDefaultPageForRole(profile.role));
          const isOnlineNow = typeof navigator === 'undefined' || navigator.onLine;
          if (isOnlineNow) {
            await ensureFirestoreSeeded(profile);
          }

          if (profile.role === 'Super Admin' && isOnlineNow) {
            try {
              const idToken = await user.getIdToken();
              const unlockRes = await fetch('/api/auth/firebase-unlock', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ idToken }),
              });
              if (unlockRes.ok) {
                const unlockData = (await unlockRes.json()) as { token?: string };
                if (unlockData.token) setSessionToken(unlockData.token);
              }
            } catch {
              // Non-blocking; can retry in Settings -> Role Credentials
            }
          }

          const loginLogId = `log_${Date.now()}`;
          const loginLogOp = setDoc(doc(db, 'auditLogs', loginLogId), {
            id: loginLogId,
            eventType: 'LOGIN',
            severity: 'INFO',
            actorUid: profile.uid,
            actorName: profile.displayName,
            actorRole: profile.role,
            details: `Authenticated session started via Google Sign-In (${profile.email}).`,
            ipAddress: '103.112.54.10',
            createdAt: nowIso,
          });
          if (isOnlineNow) {
            await loginLogOp;
          } else {
            void loginLogOp.catch(() => {});
          }
        } catch (err) {
          handleFirestoreError(err, OperationType.GET, `users/${user.uid}`);
        }
      }
      setAuthLoading(false);
    });
    return () => unsubscribe();
  }, [ensureFirestoreSeeded]);

  // Real-time Firestore Listeners when authenticated via Firebase
  useEffect(() => {
    if (!firebaseUser || !currentUser) return;

    const unsubs: Array<() => void> = [];

    unsubs.push(
      onSnapshot(
        collection(db, 'tokens'),
        (snap) => {
          setTokens(snap.docs.map((d) => d.data() as FoodToken));
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'tokens')
      )
    );

    unsubs.push(
      onSnapshot(
        collection(db, 'counters'),
        (snap) => {
          const list = deduplicateCounters(snap.docs.map((d) => d.data() as Counter));
          countersRef.current = list;
          setCounters(list);
          if (list.length > 0) {
            setActiveCounterId((prev) =>
              list.some((c) => c.id === prev) ? prev : list[0].id
            );
          }
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'counters')
      )
    );

    unsubs.push(
      onSnapshot(
        collection(db, 'collections'),
        (snap) => {
          setCollections(snap.docs.map((d) => d.data() as FoodCollection));
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'collections')
      )
    );

    unsubs.push(
      onSnapshot(
        collection(db, 'guestQuotas'),
        (snap) => {
          setGuestQuotas(snap.docs.map((d) => d.data() as GuestQuota));
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'guestQuotas')
      )
    );

    unsubs.push(
      onSnapshot(
        doc(db, 'settings', 'global'),
        (snap) => {
          if (snap.exists()) setSettings(snap.data() as SystemSettings);
        },
        (err) => handleFirestoreError(err, OperationType.GET, 'settings/global')
      )
    );

    if (['Super Admin', 'Admin', 'Event Manager'].includes(currentUser.role)) {
      unsubs.push(
        onSnapshot(
          query(collection(db, 'auditLogs'), orderBy('createdAt', 'desc')),
          (snap) => {
            setAuditLogs(snap.docs.map((d) => d.data() as AuditLog));
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'auditLogs')
        )
      );
      unsubs.push(
        onSnapshot(
          query(collection(db, 'importBatches'), orderBy('createdAt', 'desc')),
          (snap) => {
            setImportBatches(snap.docs.map((d) => d.data() as BulkImportBatch));
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'importBatches')
        )
      );
    }

    return () => {
      for (const unsub of unsubs) unsub();
    };
  }, [firebaseUser, currentUser]);

  const setActivePage = useCallback(
    (page: AppPage) => {
      if (!currentUser) return;
      if (canAccessPage(currentUser.role, page)) {
        setActivePageState(page);
      } else {
        setActivePageState(getDefaultPageForRole(currentUser.role));
        pushNotification({
          category: 'Not Registered',
          title: 'Access Restricted',
          message: `${currentUser.role} role cannot access the "${page}" route.`,
        });
      }
    },
    [currentUser, pushNotification]
  );

  // Enforce route path RBAC if user loads or navigates to a direct URL path (e.g. /settings, /admin)
  useEffect(() => {
    if (!currentUser || typeof window === 'undefined') return;
    const enforcePathRoute = () => {
      const requested = resolvePageFromPathname(window.location.pathname);
      if (!requested) return;
      if (canAccessPage(currentUser.role, requested)) {
        setActivePageState(requested);
      } else {
        setActivePageState(getDefaultPageForRole(currentUser.role));
        window.history.replaceState(null, '', '/');
        pushNotification({
          category: 'Not Registered',
          title: 'Route Access Denied',
          message: `Non-authorized role (${currentUser.role}) redirected away from restricted route.`,
        });
      }
    };
    enforcePathRoute();
    window.addEventListener('popstate', enforcePathRoute);
    return () => window.removeEventListener('popstate', enforcePathRoute);
  }, [currentUser, pushNotification]);

  const refreshAuthStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/auth/status');
      if (res.ok) {
        const data = (await res.json()) as AuthBootstrapStatus;
        setAuthStatus(data);
        saveCachedAuthStatus(data);
      }
    } catch {
      const cached = loadCachedAuthStatus<AuthBootstrapStatus>();
      if (cached) setAuthStatus(cached);
    }
  }, []);

  useEffect(() => {
    void refreshAuthStatus();
  }, [refreshAuthStatus]);

  const loginWithGoogle = useCallback(async () => {
    setAuthError(null);
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setAuthError('Google Sign-In requires an internet connection. Offline mode resumes active signed-in sessions.');
      return;
    }
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google Sign-In failed.';
      setAuthError(msg);
    }
  }, []);

  const applyAuthenticatedProfile = useCallback(
    (profile: UserProfile, token: string, details: string) => {
      const nowIso = new Date().toISOString();
      const targetCounter = profile.assignedCounterId || activeCounterId;
      setSessionToken(token);
      setCurrentUser(profile);
      setActivePageState(getDefaultPageForRole(profile.role));
      if (profile.assignedCounterId) {
        setActiveCounterId(profile.assignedCounterId);
      }
      saveCachedOperatorSession({
        user: profile,
        activeCounterId: targetCounter,
        savedAt: nowIso,
      });
      const logEntry: AuditLog = {
        id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        eventType: 'LOGIN',
        severity: 'INFO',
        actorUid: profile.uid,
        actorName: profile.displayName,
        actorRole: profile.role,
        details,
        ipAddress: '103.112.54.18',
        createdAt: nowIso,
      };
      setAuditLogs((prev) => [logEntry, ...prev]);
      pushNotification({
        category: 'Success',
        title: `Signed in as ${profile.role}`,
        message: `Authenticated profile: ${profile.displayName}`,
      });
    },
    [pushNotification, activeCounterId]
  );

  const loginWithCredentials = useCallback(
    async (role: UserRole, loginId: string, password: string): Promise<boolean> => {
      setAuthError(null);
      try {
        const res = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ role, loginId, password }),
        });
        const data = (await res.json()) as {
          token?: string;
          user?: UserProfile;
          error?: string;
        };
        if (!res.ok || !data.token || !data.user) {
          setAuthError(data.error || 'Authentication failed.');
          return false;
        }
        applyAuthenticatedProfile(
          data.user,
          data.token,
          `Operator verified ID & password for ${data.user.role} workspace.`
        );
        return true;
      } catch {
        setAuthError('Unable to reach authentication server.');
        return false;
      }
    },
    [applyAuthenticatedProfile]
  );

  const bootstrapSuperAdmin = useCallback(
    async (params: {
      loginId: string;
      password: string;
      additionalRoles?: Array<{ role: UserRole; loginId: string; password: string }>;
    }): Promise<boolean> => {
      setAuthError(null);
      try {
        const res = await fetch('/api/auth/bootstrap', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(params),
        });
        const data = (await res.json()) as {
          token?: string;
          user?: UserProfile;
          error?: string;
        };
        if (!res.ok || !data.token || !data.user) {
          setAuthError(data.error || 'Failed to initialize Super Admin credentials.');
          return false;
        }
        await refreshAuthStatus();
        applyAuthenticatedProfile(
          data.user,
          data.token,
          'Initial Super Admin credentials claimed and authenticated.'
        );
        return true;
      } catch {
        setAuthError('Unable to reach authentication server.');
        return false;
      }
    },
    [applyAuthenticatedProfile, refreshAuthStatus]
  );

  const unlockCredentialSession = useCallback(
    async (loginId: string, password: string): Promise<boolean> => {
      setAuthError(null);
      if (!currentUser || currentUser.role !== 'Super Admin') {
        setAuthError('Super Admin clearance required.');
        return false;
      }
      try {
        const res = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ role: 'Super Admin', loginId, password }),
        });
        const data = (await res.json()) as { token?: string; error?: string };
        if (!res.ok || !data.token) {
          setAuthError(data.error || 'Invalid Super Admin ID or password.');
          return false;
        }
        setSessionToken(data.token);
        return true;
      } catch {
        setAuthError('Unable to verify Super Admin credentials.');
        return false;
      }
    },
    [currentUser]
  );

  const unlockWithFirebaseGoogle = useCallback(async (): Promise<boolean> => {
    setAuthError(null);
    if (!currentUser || currentUser.role !== 'Super Admin') {
      setAuthError('Super Admin clearance required.');
      return false;
    }
    if (!firebaseUser) {
      setAuthError('Google Sign-In session is required.');
      return false;
    }
    try {
      const idToken = await firebaseUser.getIdToken(true);
      const res = await fetch('/api/auth/firebase-unlock', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      });
      const data = (await res.json()) as { token?: string; error?: string };
      if (!res.ok || !data.token) {
        setAuthError(data.error || 'Could not verify Google Super Admin session.');
        return false;
      }
      setSessionToken(data.token);
      return true;
    } catch {
      setAuthError('Unable to reach authentication server.');
      return false;
    }
  }, [currentUser, firebaseUser]);

  const fetchRoleCredentials = useCallback(async (): Promise<{
    credentials: AdminRoleCredentialRow[];
    accounts: AdminOperatorAccountRow[];
    emailConfigured: boolean;
    senderEmail?: string;
  }> => {
    if (!currentUser || currentUser.role !== 'Super Admin' || !sessionToken) {
      return { credentials: [], accounts: [], emailConfigured: false };
    }
    const res = await fetch('/api/auth/credentials', {
      headers: { Authorization: `Bearer ${sessionToken}` },
    });
    if (!res.ok) {
      if (res.status === 401) setSessionToken(null);
      return { credentials: [], accounts: [], emailConfigured: false };
    }
    const data = (await res.json()) as {
      credentials?: AdminRoleCredentialRow[];
      accounts?: AdminOperatorAccountRow[];
      emailConfigured?: boolean;
      senderEmail?: string;
    };
    return {
      credentials: data.credentials || [],
      accounts: data.accounts || [],
      emailConfigured: Boolean(data.emailConfigured),
      senderEmail: data.senderEmail,
    };
  }, [currentUser, sessionToken]);

  const saveRoleCredential = useCallback(
    async (params: {
      role: UserRole;
      loginId: string;
      password: string;
      recoveryEmail?: string;
    }): Promise<{ ok: boolean; error?: string; item?: AdminRoleCredentialRow }> => {
      if (!currentUser || currentUser.role !== 'Super Admin' || !sessionToken) {
        return { ok: false, error: 'Super Admin session verification required.' };
      }
      try {
        const res = await fetch('/api/auth/credentials', {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${sessionToken}`,
          },
          body: JSON.stringify(params),
        });
        const data = (await res.json()) as {
          credential?: AdminRoleCredentialRow;
          error?: string;
        };
        if (!res.ok || !data.credential) {
          return { ok: false, error: data.error || 'Failed to update role credential.' };
        }
        await refreshAuthStatus();
        return { ok: true, item: data.credential };
      } catch {
        return { ok: false, error: 'Unable to reach authentication server.' };
      }
    },
    [currentUser, sessionToken, refreshAuthStatus]
  );

  const saveRoleRecoveryEmail = useCallback(
    async (params: {
      role: UserRole;
      recoveryEmail: string;
    }): Promise<{ ok: boolean; error?: string; item?: AdminRoleCredentialRow }> => {
      if (!currentUser || currentUser.role !== 'Super Admin' || !sessionToken) {
        return { ok: false, error: 'Super Admin session verification required.' };
      }
      try {
        const res = await fetch('/api/auth/credentials/recovery-email', {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${sessionToken}`,
          },
          body: JSON.stringify(params),
        });
        const data = (await res.json()) as {
          credential?: AdminRoleCredentialRow;
          error?: string;
        };
        if (!res.ok || !data.credential) {
          return { ok: false, error: data.error || 'Failed to save recovery Gmail.' };
        }
        return { ok: true, item: data.credential };
      } catch {
        return { ok: false, error: 'Unable to reach authentication server.' };
      }
    },
    [currentUser, sessionToken]
  );

  const createOperatorAccount = useCallback(
    async (params: {
      role: UserRole;
      displayName: string;
      loginId: string;
      password: string;
      recoveryEmail?: string;
      assignedCounterId?: string;
    }): Promise<{ ok: boolean; error?: string; account?: AdminOperatorAccountRow }> => {
      if (!currentUser || currentUser.role !== 'Super Admin' || !sessionToken) {
        return { ok: false, error: 'Super Admin session verification required.' };
      }
      try {
        const res = await fetch('/api/auth/accounts', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${sessionToken}`,
          },
          body: JSON.stringify(params),
        });
        const data = (await res.json()) as {
          account?: AdminOperatorAccountRow;
          error?: string;
        };
        if (!res.ok || !data.account) {
          return { ok: false, error: data.error || 'Failed to create account.' };
        }
        await refreshAuthStatus();
        return { ok: true, account: data.account };
      } catch {
        return { ok: false, error: 'Unable to reach authentication server.' };
      }
    },
    [currentUser, sessionToken, refreshAuthStatus]
  );

  const updateOperatorAccount = useCallback(
    async (params: {
      accountId: string;
      role: UserRole;
      displayName: string;
      loginId: string;
      password?: string;
      recoveryEmail?: string;
      assignedCounterId?: string;
    }): Promise<{ ok: boolean; error?: string; account?: AdminOperatorAccountRow }> => {
      if (!currentUser || currentUser.role !== 'Super Admin' || !sessionToken) {
        return { ok: false, error: 'Super Admin session verification required.' };
      }
      try {
        const res = await fetch(`/api/auth/accounts/${encodeURIComponent(params.accountId)}`, {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${sessionToken}`,
          },
          body: JSON.stringify(params),
        });
        const data = (await res.json()) as {
          account?: AdminOperatorAccountRow;
          error?: string;
        };
        if (!res.ok || !data.account) {
          return { ok: false, error: data.error || 'Failed to update account.' };
        }
        await refreshAuthStatus();
        return { ok: true, account: data.account };
      } catch {
        return { ok: false, error: 'Unable to reach authentication server.' };
      }
    },
    [currentUser, sessionToken, refreshAuthStatus]
  );

  const deleteOperatorAccount = useCallback(
    async (accountId: string): Promise<{ ok: boolean; error?: string }> => {
      if (!currentUser || currentUser.role !== 'Super Admin' || !sessionToken) {
        return { ok: false, error: 'Super Admin session verification required.' };
      }
      try {
        const res = await fetch(`/api/auth/accounts/${encodeURIComponent(accountId)}`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${sessionToken}` },
        });
        const data = (await res.json()) as { ok?: boolean; error?: string };
        if (!res.ok || !data.ok) {
          return { ok: false, error: data.error || 'Failed to delete account.' };
        }
        await refreshAuthStatus();
        return { ok: true };
      } catch {
        return { ok: false, error: 'Unable to reach authentication server.' };
      }
    },
    [currentUser, sessionToken, refreshAuthStatus]
  );

  const requestAdminPasswordReset = useCallback(
    async (params: {
      role: UserRole;
      loginId?: string;
      email: string;
    }): Promise<{ ok: boolean; message?: string; error?: string }> => {
      try {
        const res = await fetch('/api/auth/forgot-password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(params),
        });
        const data = (await res.json()) as { ok?: boolean; message?: string; error?: string };
        if (!res.ok || !data.ok) {
          return { ok: false, error: data.error || 'Could not send password reset email.' };
        }
        return {
          ok: true,
          message:
            data.message ||
            'If the entered Gmail matches a registered Super Admin or Admin recovery email, a reset link has been sent.',
        };
      } catch {
        return { ok: false, error: 'Unable to reach authentication server.' };
      }
    },
    []
  );

  const verifyPasswordResetToken = useCallback(async (token: string) => {
    try {
      const res = await fetch(`/api/auth/reset-password/verify?token=${encodeURIComponent(token)}`);
      const data = (await res.json()) as {
        ok?: boolean;
        role?: 'Super Admin' | 'Admin';
        displayName?: string;
        loginId?: string;
        expiresAt?: string;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        return { ok: false, error: data.error || 'Invalid or expired reset link.' };
      }
      return {
        ok: true,
        role: data.role,
        displayName: data.displayName,
        loginId: data.loginId,
        expiresAt: data.expiresAt,
      };
    } catch {
      return { ok: false, error: 'Unable to verify reset link.' };
    }
  }, []);

  const completePasswordReset = useCallback(
    async (params: { token: string; newPassword: string }) => {
      try {
        const res = await fetch('/api/auth/reset-password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(params),
        });
        const data = (await res.json()) as {
          ok?: boolean;
          role?: 'Super Admin' | 'Admin';
          loginId?: string;
          displayName?: string;
          error?: string;
        };
        if (!res.ok || !data.ok) {
          return { ok: false, error: data.error || 'Failed to reset password.' };
        }
        await refreshAuthStatus();
        return {
          ok: true,
          role: data.role,
          loginId: data.loginId,
          displayName: data.displayName,
        };
      } catch {
        return { ok: false, error: 'Unable to reach authentication server.' };
      }
    },
    [refreshAuthStatus]
  );

  const resetAllRoleCredentials = useCallback(async (): Promise<{
    ok: boolean;
    error?: string;
  }> => {
    if (!currentUser || currentUser.role !== 'Super Admin' || !sessionToken) {
      return { ok: false, error: 'Super Admin verification required.' };
    }
    try {
      const res = await fetch('/api/auth/reset', {
        method: 'POST',
        headers: { Authorization: `Bearer ${sessionToken}` },
      });
      const data = (await res.json()) as {
        ok?: boolean;
        status?: AuthBootstrapStatus;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        return { ok: false, error: data.error || 'Failed to reset role credentials.' };
      }
      if (data.status) {
        setAuthStatus(data.status);
      } else {
        await refreshAuthStatus();
      }
      pushNotification({
        category: 'Success',
        title: 'All Role Credentials Reset',
        message: 'Previous passwords cleared. Set new IDs & passwords below or on sign-in.',
      });
      return { ok: true };
    } catch {
      return { ok: false, error: 'Unable to reach authentication server.' };
    }
  }, [currentUser, sessionToken, refreshAuthStatus, pushNotification]);

  const logout = useCallback(async () => {
    saveCachedOperatorSession(null);
    if (sessionToken) {
      try {
        await fetch('/api/auth/logout', {
          method: 'POST',
          headers: { Authorization: `Bearer ${sessionToken}` },
        });
      } catch {
        // Non-blocking on sign-out
      }
    }
    if (currentUser) {
      const nowIso = new Date().toISOString();
      const logoutLog: AuditLog = {
        id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        eventType: 'LOGOUT',
        severity: 'INFO',
        actorUid: currentUser.uid,
        actorName: currentUser.displayName,
        actorRole: currentUser.role,
        details: `${currentUser.displayName} (${currentUser.role}) logged out.`,
        ipAddress: '103.112.54.18',
        createdAt: nowIso,
      };
      if (isFirebaseMode) {
        const isOnlineNow = typeof navigator === 'undefined' || navigator.onLine;
        const logOp = setDoc(doc(db, 'auditLogs', logoutLog.id), logoutLog);
        if (isOnlineNow) {
          try {
            await logOp;
          } catch {
            // Non-blocking on sign-out
          }
        } else {
          void logOp.catch(() => {});
        }
        await signOut(auth);
      } else {
        setAuditLogs((prev) => [logoutLog, ...prev]);
      }
    }
    setSessionToken(null);
    setCurrentUser(null);
    setAuthError(null);
  }, [currentUser, isFirebaseMode, sessionToken]);

  const verifyAndCollect = useCallback(
    async ({
      codeOrTokenId,
      byTokenId = false,
      mode,
      counterId,
      overrideToken,
    }: {
      codeOrTokenId: string;
      byTokenId?: boolean;
      mode: VerificationMode;
      counterId?: string;
      overrideToken?: FoodToken;
    }): Promise<ScanAttemptOutcome> => {
      if (!currentUser) {
        throw new Error('Authentication required before verifying meals.');
      }

      const currentTokensBase = tokensRef.current;
      const effectiveTokens =
        overrideToken && !currentTokensBase.some((t) => t.id === overrideToken.id)
          ? [overrideToken, ...currentTokensBase]
          : currentTokensBase;
      const currentCounters = countersRef.current;
      const currentGuestQuotas = guestQuotasRef.current;

      const perms = ROLE_PERMISSIONS[currentUser.role];
      const targetCounterId = counterId || activeCounterId;
      const nowIso = new Date().toISOString();

      const hasActionPermission =
        mode === 'QR_SCAN' ? perms.canScanQR : perms.canAutoVerifyJudgeGuest;
      if (!hasActionPermission) {
        const deniedOutcome: ScanAttemptOutcome = {
          ok: false,
          code: 'COUNTER_INVALID',
          notificationCategory: 'Not Registered',
          headline: 'Permission Denied',
          message: `Role "${currentUser.role}" is not permitted to perform ${
            mode === 'QR_SCAN' ? 'QR meal scans' : 'name-search auto-verification'
          }.`,
          updatedTokens: effectiveTokens,
          updatedCounters: currentCounters,
          updatedGuestQuotas: currentGuestQuotas,
          newAuditLog: {
            id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            eventType: 'INVALID_QR',
            severity: 'WARNING',
            actorUid: currentUser.uid,
            actorName: currentUser.displayName,
            actorRole: currentUser.role,
            details: `Blocked unauthorized ${mode} attempt by ${currentUser.role}.`,
            ipAddress: '103.112.54.18',
            createdAt: nowIso,
          },
        };
        pushNotification({
          category: 'Not Registered',
          title: deniedOutcome.headline,
          message: deniedOutcome.message,
        });
        return deniedOutcome;
      }

      const outcome = processMealVerification({
        tokens: effectiveTokens,
        counters: currentCounters,
        guestQuotas: currentGuestQuotas,
        codeOrTokenId,
        byTokenId,
        counterId: targetCounterId,
        operator: currentUser,
        mode,
        nowIso,
      });

      const isOnlineNow = typeof navigator === 'undefined' || navigator.onLine;

      if (isFirebaseMode && isOnlineNow) {
        if (outcome.ok && outcome.matchedToken && outcome.newCollection) {
          const tokenRef = doc(db, 'tokens', outcome.matchedToken.id);
          const counterRef = doc(db, 'counters', targetCounterId);
          const colRef = doc(db, 'collections', outcome.newCollection.id);
          const logRef = doc(db, 'auditLogs', outcome.newAuditLog.id);

          try {
            await runTransaction(db, async (tx) => {
              const tSnap = await tx.get(tokenRef);
              if (!tSnap.exists()) throw new Error('Token missing in Firestore');
              const tData = tSnap.data() as FoodToken;
              if (tData.status !== 'Pending') {
                throw new Error('Food Already Collected');
              }
              const cSnap = await tx.get(counterRef);
              if (!cSnap.exists()) throw new Error('Serving counter not found');
              const cData = cSnap.data() as Counter;
              const currentServed = cData.servedCount || 0;
              const currentAlloc = Math.max(cData.allocatedMeals || 0, 0);
              if (mode !== 'NAME_AUTO_VERIFY' && cData.status !== 'Active') {
                throw new Error(`Counter ${cData.code} is ${cData.status}.`);
              }
              if (currentAlloc - currentServed <= 0) {
                throw new Error(`Counter ${cData.code} has 0 remaining meals.`);
              }
              const nextServed = Math.min(currentServed + 1, currentAlloc);
              const nextStatus = nextServed >= currentAlloc ? 'Paused' : cData.status;

              tx.update(tokenRef, {
                status: 'Collected',
                collectedAt: nowIso,
                collectedCounterId: targetCounterId,
                collectedCounterName: cData.name || 'Counter',
                collectedByUid: currentUser.uid,
                collectedByName: currentUser.displayName,
                verificationMode: mode,
                updatedAt: nowIso,
              });
              tx.update(counterRef, {
                servedCount: nextServed,
                status: nextStatus,
                updatedAt: nowIso,
              });
              if (tData.category === 'Guest' && tData.subCategory) {
                const matchingQuota = guestQuotas.find((gq) => gq.guestTier === tData.subCategory);
                if (matchingQuota) {
                  const gqRef = doc(db, 'guestQuotas', matchingQuota.id);
                  const gqSnap = await tx.get(gqRef);
                  if (gqSnap.exists()) {
                    const gqData = gqSnap.data() as GuestQuota;
                    const nextGqServed = (gqData.foodServed || 0) + 1;
                    tx.update(gqRef, {
                      foodServed: nextGqServed,
                      actualAttendance: Math.max(gqData.actualAttendance || 0, nextGqServed),
                      updatedAt: nowIso,
                    });
                  }
                }
              }
              tx.set(colRef, outcome.newCollection);
              tx.set(logRef, outcome.newAuditLog);
            });
          } catch (err) {
            handleFirestoreError(err, OperationType.WRITE, `tokens/${outcome.matchedToken.id}`);
          }
        } else {
          try {
            await setDoc(doc(db, 'auditLogs', outcome.newAuditLog.id), outcome.newAuditLog);
            if (outcome.code === 'ALREADY_COLLECTED') {
              const cSnap = await getDoc(doc(db, 'counters', targetCounterId));
              if (cSnap.exists()) {
                const cData = cSnap.data() as Counter;
                await updateDoc(doc(db, 'counters', targetCounterId), {
                  duplicateAttempts: (cData.duplicateAttempts || 0) + 1,
                  updatedAt: nowIso,
                });
              }
            } else if (outcome.code === 'COUNTER_INVALID' && outcome.updatedCounters !== counters) {
              const updatedTarget = outcome.updatedCounters.find((c) => c.id === targetCounterId);
              if (updatedTarget) {
                await updateDoc(doc(db, 'counters', targetCounterId), {
                  servedCount: updatedTarget.servedCount,
                  status: updatedTarget.status,
                  updatedAt: nowIso,
                });
              }
            }
          } catch (err) {
            handleFirestoreError(err, OperationType.WRITE, 'auditLogs');
          }
        }
      } else {
        if (outcome.updatedTokens !== effectiveTokens || overrideToken) {
          tokensRef.current = outcome.updatedTokens;
          setTokens(outcome.updatedTokens);
        }
        if (outcome.updatedCounters !== currentCounters) {
          countersRef.current = outcome.updatedCounters;
          setCounters(outcome.updatedCounters);
        }
        if (outcome.updatedGuestQuotas !== currentGuestQuotas) {
          guestQuotasRef.current = outcome.updatedGuestQuotas;
          setGuestQuotas(outcome.updatedGuestQuotas);
        }
        if (outcome.newCollection) {
          setCollections((prev) => [outcome.newCollection!, ...prev]);
        }
        setAuditLogs((prev) => [outcome.newAuditLog, ...prev]);

        if (isFirebaseMode) {
          const wb = writeBatch(db);
          if (outcome.ok && outcome.matchedToken && outcome.newCollection) {
            const targetCtr = currentCounters.find((c) => c.id === targetCounterId);
            const cName = targetCtr?.name || 'Counter';
            const cServed = targetCtr?.servedCount || 0;
            const cAlloc = Math.max(targetCtr?.allocatedMeals || 0, 0);
            const nextServed = Math.min(cServed + 1, cAlloc);
            const nextStatus = nextServed >= cAlloc ? 'Paused' : (targetCtr?.status || 'Active');
            wb.update(doc(db, 'tokens', outcome.matchedToken.id), {
              status: 'Collected',
              collectedAt: nowIso,
              collectedCounterId: targetCounterId,
              collectedCounterName: cName,
              collectedByUid: currentUser.uid,
              collectedByName: currentUser.displayName,
              verificationMode: mode,
              updatedAt: nowIso,
            });
            wb.update(doc(db, 'counters', targetCounterId), {
              servedCount: nextServed,
              status: nextStatus,
              updatedAt: nowIso,
            });
            wb.set(doc(db, 'collections', outcome.newCollection.id), outcome.newCollection);
          } else if (outcome.code === 'ALREADY_COLLECTED') {
            const cDups = currentCounters.find((c) => c.id === targetCounterId)?.duplicateAttempts || 0;
            wb.update(doc(db, 'counters', targetCounterId), {
              duplicateAttempts: cDups + 1,
              updatedAt: nowIso,
            });
          } else if (outcome.code === 'COUNTER_INVALID' && outcome.updatedCounters !== currentCounters) {
            const updatedTarget = outcome.updatedCounters.find((c) => c.id === targetCounterId);
            if (updatedTarget) {
              wb.update(doc(db, 'counters', targetCounterId), {
                servedCount: updatedTarget.servedCount,
                status: updatedTarget.status,
                updatedAt: nowIso,
              });
            }
          }
          wb.set(doc(db, 'auditLogs', outcome.newAuditLog.id), outcome.newAuditLog);
          void wb.commit().catch(() => {});
        }
      }

      pushNotification({
        category: outcome.notificationCategory,
        title: outcome.headline,
        message: outcome.message,
        tokenNumber: outcome.matchedToken?.tokenNumber,
        counterName: currentCounters.find((c) => c.id === targetCounterId)?.name,
      });

      return outcome;
    },
    [
      currentUser,
      activeCounterId,
      guestQuotas,
      isFirebaseMode,
      pushNotification,
    ]
  );

  const addToken = useCallback(
    async (
      input: Omit<FoodToken, 'id' | 'createdAt' | 'status'>
    ): Promise<{ ok: boolean; error?: string; token?: FoodToken }> => {
      if (!currentUser) {
        return { ok: false, error: 'Authentication required.' };
      }
      const perms = ROLE_PERMISSIONS[currentUser.role];
      const canCreate =
        perms.canManagePeople ||
        (perms.canAddJudgeGuest && (input.category === 'Judge' || input.category === 'Guest'));
      if (!canCreate) {
        const msg = `${currentUser.role} role is not permitted to create ${input.category} tokens.`;
        pushNotification({ category: 'Not Registered', title: 'Permission Denied', message: msg });
        return { ok: false, error: msg };
      }

      const nowIso = new Date().toISOString();
      const cleanInput = Object.fromEntries(
        Object.entries(input)
          .filter(([, val]) => val !== undefined && val !== '')
          .map(([k, val]) => [k, typeof val === 'string' ? val.trim() : val])
      ) as Omit<FoodToken, 'id' | 'createdAt' | 'status'>;

      if (!requiresQrCode(cleanInput.category)) {
        delete cleanInput.qrCode;
      }

      if (!cleanInput.fullName || !cleanInput.registrationId || !cleanInput.tokenNumber) {
        return { ok: false, error: 'Full Name, Registration ID, and Token Number are required.' };
      }
      if (requiresQrCode(cleanInput.category) && !cleanInput.qrCode) {
        return { ok: false, error: 'QR Code is required for this token category.' };
      }

      const dupMatch = findDuplicateToken(tokens, {
        tokenNumber: cleanInput.tokenNumber,
        registrationId: cleanInput.registrationId,
        qrCode: cleanInput.qrCode,
        phone: cleanInput.phone,
      });
      if (dupMatch) {
        const msg = `Duplicate ${dupMatch.field}: "${dupMatch.value}" is already registered (${dupMatch.token.fullName}).`;
        pushNotification({ category: 'Duplicate', title: 'Duplicate Record Blocked', message: msg });
        return { ok: false, error: msg };
      }

      const newToken: FoodToken = {
        ...cleanInput,
        id: `tok_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        status: 'Pending',
        createdAt: nowIso,
      };
      const logEntry: AuditLog = {
        id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        eventType: 'TOKEN_CREATED',
        severity: 'INFO',
        actorUid: currentUser.uid,
        actorName: currentUser.displayName,
        actorRole: currentUser.role,
        tokenNumber: newToken.tokenNumber,
        ...(newToken.qrCode ? { qrCode: newToken.qrCode } : {}),
        targetName: newToken.fullName,
        details: `Issued ${newToken.category} registration ${newToken.tokenNumber} to ${newToken.fullName}.`,
        ipAddress: '103.112.54.10',
        createdAt: nowIso,
      };

      const isOnlineNow = typeof navigator === 'undefined' || navigator.onLine;
      if (isFirebaseMode) {
        const batch = writeBatch(db);
        batch.set(doc(db, 'tokens', newToken.id), newToken);
        batch.set(doc(db, 'auditLogs', logEntry.id), logEntry);
        if (isOnlineNow) {
          try {
            await batch.commit();
          } catch (err) {
            handleFirestoreError(err, OperationType.WRITE, `tokens/${newToken.id}`);
          }
        } else {
          tokensRef.current = [newToken, ...tokensRef.current];
          setTokens((prev) => [newToken, ...prev]);
          setAuditLogs((prev) => [logEntry, ...prev]);
          void batch.commit().catch(() => {});
        }
      } else {
        tokensRef.current = [newToken, ...tokensRef.current];
        setTokens((prev) => [newToken, ...prev]);
        setAuditLogs((prev) => [logEntry, ...prev]);
      }

      pushNotification({
        category: 'Success',
        title: 'Token Issued',
        message: `${newToken.fullName} registered (${newToken.tokenNumber}).`,
        tokenNumber: newToken.tokenNumber,
      });
      return { ok: true, token: newToken };
    },
    [currentUser, tokens, isFirebaseMode, pushNotification]
  );

  const updateTokenDetails = useCallback(
    async (tokenId: string, patch: Partial<FoodToken>) => {
      if (!currentUser || !ROLE_PERMISSIONS[currentUser.role].canManagePeople) {
        throw new Error('Insufficient permissions to modify token details.');
      }

      const sanitizedPatch: Partial<FoodToken> = { ...patch };
      if (!isAdminOrSuperAdmin(currentUser.role)) {
        delete sanitizedPatch.subCategory;
      }
      if (!ROLE_PERMISSIONS[currentUser.role].canCancelTokens) {
        delete sanitizedPatch.status;
      }

      const dupMatch = findDuplicateToken(
        tokens,
        {
          tokenNumber: sanitizedPatch.tokenNumber,
          registrationId: sanitizedPatch.registrationId,
          qrCode: sanitizedPatch.qrCode,
          phone: sanitizedPatch.phone,
        },
        tokenId
      );
      if (dupMatch) {
        throw new Error(
          `Duplicate ${dupMatch.field}: "${dupMatch.value}" already belongs to ${dupMatch.token.fullName}.`
        );
      }

      const nowIso = new Date().toISOString();
      const isOnlineNow = typeof navigator === 'undefined' || navigator.onLine;
      if (isFirebaseMode) {
        const op = updateDoc(doc(db, 'tokens', tokenId), {
          ...sanitizedPatch,
          updatedAt: nowIso,
        });
        if (isOnlineNow) {
          try {
            await op;
          } catch (err) {
            handleFirestoreError(err, OperationType.UPDATE, `tokens/${tokenId}`);
          }
        } else {
          setTokens((prev) =>
            prev.map((t) =>
              t.id === tokenId ? { ...t, ...sanitizedPatch, updatedAt: nowIso } : t
            )
          );
          void op.catch(() => {});
        }
      } else {
        setTokens((prev) =>
          prev.map((t) =>
            t.id === tokenId ? { ...t, ...sanitizedPatch, updatedAt: nowIso } : t
          )
        );
      }
    },
    [currentUser, tokens, isFirebaseMode]
  );

  const updateTokenStatus = useCallback(
    async (tokenId: string, status: TokenStatus) => {
      if (!currentUser || !ROLE_PERMISSIONS[currentUser.role].canCancelTokens) {
        pushNotification({
          category: 'Not Registered',
          title: 'Permission Denied',
          message: 'Only Admin or Super Admin can change token status.',
        });
        return;
      }
      const nowIso = new Date().toISOString();
      const target = tokens.find((t) => t.id === tokenId);
      const logEntry: AuditLog = {
        id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        eventType: status === 'Cancelled' ? 'TOKEN_CANCELLED' : 'TOKEN_CREATED',
        severity: status === 'Cancelled' ? 'WARNING' : 'INFO',
        actorUid: currentUser.uid,
        actorName: currentUser.displayName,
        actorRole: currentUser.role,
        tokenNumber: target?.tokenNumber,
        targetName: target?.fullName,
        details: `Token ${target?.tokenNumber || tokenId} status changed to ${status}.`,
        ipAddress: '103.112.54.10',
        createdAt: nowIso,
      };

      const isOnlineNow = typeof navigator === 'undefined' || navigator.onLine;
      if (isFirebaseMode) {
        const wb = writeBatch(db);
        wb.update(doc(db, 'tokens', tokenId), { status, updatedAt: nowIso });
        wb.set(doc(db, 'auditLogs', logEntry.id), logEntry);
        if (isOnlineNow) {
          try {
            await wb.commit();
          } catch (err) {
            handleFirestoreError(err, OperationType.UPDATE, `tokens/${tokenId}`);
          }
        } else {
          setTokens((prev) =>
            prev.map((t) => (t.id === tokenId ? { ...t, status, updatedAt: nowIso } : t))
          );
          setAuditLogs((prev) => [logEntry, ...prev]);
          void wb.commit().catch(() => {});
        }
      } else {
        setTokens((prev) =>
          prev.map((t) => (t.id === tokenId ? { ...t, status, updatedAt: nowIso } : t))
        );
        setAuditLogs((prev) => [logEntry, ...prev]);
      }
    },
    [currentUser, tokens, isFirebaseMode, pushNotification]
  );

  const bulkImportTokens = useCallback(
    async (
      rows: BulkRowPreview[],
      meta?: { fileName?: string; sourceType?: 'CSV' | 'XLSX' | 'PASTE' }
    ): Promise<{
      batch: BulkImportBatch;
      totalRecords: number;
      imported: number;
      failed: number;
      duplicate: number;
    }> => {
      const nowIso = new Date().toISOString();
      const batchId = `imp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const failedCount = rows.filter((r) => !r.isValid && !r.isDuplicate).length;
      const previewDupCount = rows.filter((r) => r.isDuplicate).length;

      if (!currentUser || !ROLE_PERMISSIONS[currentUser.role].canBulkUpload) {
        const deniedBatch: BulkImportBatch = {
          id: batchId,
          fileName: (meta?.fileName || 'manual_csv_import.csv').slice(0, 200),
          sourceType: meta?.sourceType || 'CSV',
          uploadedByUid: currentUser?.uid || 'unauthorized',
          uploadedByName: currentUser?.displayName || 'Unauthorized',
          totalRecords: rows.length,
          successfulCount: 0,
          failedCount,
          duplicateCount: previewDupCount,
          status: 'Rolled Back',
          createdAt: nowIso,
        };
        pushNotification({
          category: 'Not Registered',
          title: 'Permission Denied',
          message: 'Only Admin or Super Admin can perform bulk imports.',
        });
        return {
          batch: deniedBatch,
          totalRecords: rows.length,
          imported: 0,
          failed: failedCount,
          duplicate: previewDupCount,
        };
      }

      // Live uniqueness re-check against current tokens + intra-batch before insert
      const liveTokenNums = new Set(tokens.map((t) => t.tokenNumber.trim().toUpperCase()));
      const liveRegIds = new Set(tokens.map((t) => t.registrationId.trim().toUpperCase()));
      const liveQrs = new Set(
        tokens.filter((t) => Boolean(t.qrCode)).map((t) => t.qrCode!.trim().toUpperCase())
      );
      const livePhones = new Set(
        tokens
          .map((t) => normalizePhoneForComparison(t.phone || ''))
          .filter((p) => p.length > 0)
      );

      const acceptedRows: BulkRowPreview[] = [];
      let extraDuplicateCount = 0;

      for (const r of rows) {
        if (!r.isValid || r.isDuplicate) continue;
        const tknU = r.tokenNumber.trim().toUpperCase();
        const regU = r.registrationId.trim().toUpperCase();
        const qrU = r.qrCode ? r.qrCode.trim().toUpperCase() : '';
        const phoneN = normalizePhoneForComparison(r.phone || '');

        if (
          liveTokenNums.has(tknU) ||
          liveRegIds.has(regU) ||
          (qrU && liveQrs.has(qrU)) ||
          (phoneN && livePhones.has(phoneN))
        ) {
          extraDuplicateCount += 1;
          continue;
        }
        liveTokenNums.add(tknU);
        liveRegIds.add(regU);
        if (qrU) liveQrs.add(qrU);
        if (phoneN) livePhones.add(phoneN);
        acceptedRows.push(r);
      }

      const duplicateCount = previewDupCount + extraDuplicateCount;

      const batchRecord: BulkImportBatch = {
        id: batchId,
        fileName: (meta?.fileName || 'manual_csv_import.csv').slice(0, 200),
        sourceType: meta?.sourceType || 'CSV',
        uploadedByUid: currentUser.uid,
        uploadedByName: currentUser.displayName,
        totalRecords: rows.length,
        successfulCount: acceptedRows.length,
        failedCount,
        duplicateCount,
        status: 'Active',
        createdAt: nowIso,
      };

      const createdTokens: FoodToken[] = acceptedRows.map((r, i) => ({
        id: `tok_bulk_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 6)}`,
        tokenNumber: r.tokenNumber.trim(),
        ...(r.qrCode && requiresQrCode(r.category) ? { qrCode: r.qrCode.trim() } : {}),
        registrationId: r.registrationId.trim(),
        fullName: r.fullName.trim(),
        category: r.category,
        subCategory: r.subCategory,
        institution: r.institution,
        ...(r.phone ? { phone: r.phone.trim() } : {}),
        ...(r.email ? { email: r.email.trim() } : {}),
        ...(r.designation ? { designation: r.designation.trim() } : {}),
        ...(r.expectedAttendance !== undefined ? { expectedAttendance: r.expectedAttendance } : {}),
        importBatchId: batchId,
        status: r.status || 'Pending',
        createdAt: nowIso,
      }));

      const logEntry: AuditLog = {
        id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        eventType: 'BULK_IMPORT',
        severity: 'INFO',
        actorUid: currentUser.uid,
        actorName: currentUser.displayName,
        actorRole: currentUser.role,
        details: `Bulk import (${batchRecord.fileName}): ${createdTokens.length} inserted, ${duplicateCount} duplicate, ${failedCount} failed out of ${rows.length} rows.`,
        ipAddress: '103.112.54.10',
        createdAt: nowIso,
      };

      const isOnlineNow = typeof navigator === 'undefined' || navigator.onLine;
      if (isFirebaseMode) {
        const CHUNK_SIZE = 400;
        if (isOnlineNow) {
          try {
            for (let i = 0; i < createdTokens.length; i += CHUNK_SIZE) {
              const chunk = createdTokens.slice(i, i + CHUNK_SIZE);
              const wb = writeBatch(db);
              for (const t of chunk) {
                wb.set(doc(db, 'tokens', t.id), t);
              }
              await wb.commit();
            }
            const metaBatch = writeBatch(db);
            metaBatch.set(doc(db, 'importBatches', batchRecord.id), batchRecord);
            metaBatch.set(doc(db, 'auditLogs', logEntry.id), logEntry);
            await metaBatch.commit();
          } catch (err) {
            handleFirestoreError(err, OperationType.WRITE, 'tokens/bulk');
          }
        } else {
          setTokens((prev) => [...createdTokens, ...prev]);
          setImportBatches((prev) => [batchRecord, ...prev]);
          setAuditLogs((prev) => [logEntry, ...prev]);
          for (let i = 0; i < createdTokens.length; i += CHUNK_SIZE) {
            const chunk = createdTokens.slice(i, i + CHUNK_SIZE);
            const wb = writeBatch(db);
            for (const t of chunk) {
              wb.set(doc(db, 'tokens', t.id), t);
            }
            void wb.commit().catch(() => {});
          }
          const metaBatch = writeBatch(db);
          metaBatch.set(doc(db, 'importBatches', batchRecord.id), batchRecord);
          metaBatch.set(doc(db, 'auditLogs', logEntry.id), logEntry);
          void metaBatch.commit().catch(() => {});
        }
      } else {
        setTokens((prev) => [...createdTokens, ...prev]);
        setImportBatches((prev) => [batchRecord, ...prev]);
        setAuditLogs((prev) => [logEntry, ...prev]);
      }

      pushNotification({
        category: duplicateCount > 0 && createdTokens.length === 0 ? 'Duplicate' : 'Success',
        title: 'Bulk Import Complete',
        message: `${createdTokens.length} imported · ${duplicateCount} duplicates · ${failedCount} failed.`,
      });

      return {
        batch: batchRecord,
        totalRecords: rows.length,
        imported: createdTokens.length,
        failed: failedCount,
        duplicate: duplicateCount,
      };
    },
    [currentUser, tokens, isFirebaseMode, pushNotification]
  );

  const rollbackImportBatch = useCallback(
    async (
      batchId: string
    ): Promise<{ removedCount: number; preservedCollectedCount: number }> => {
      if (!currentUser || !ROLE_PERMISSIONS[currentUser.role].canBulkUpload) {
        pushNotification({
          category: 'Not Registered',
          title: 'Permission Denied',
          message: 'Only Admin or Super Admin can rollback import batches.',
        });
        return { removedCount: 0, preservedCollectedCount: 0 };
      }
      const targetBatch = importBatches.find((b) => b.id === batchId);
      if (!targetBatch || targetBatch.status === 'Rolled Back') {
        return { removedCount: 0, preservedCollectedCount: 0 };
      }

      const nowIso = new Date().toISOString();
      const { remainingTokens, removedTokenIds, preservedCollectedCount } = computeRollbackTokens(
        tokens,
        batchId
      );

      const logEntry: AuditLog = {
        id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        eventType: 'BULK_ROLLBACK',
        severity: 'WARNING',
        actorUid: currentUser.uid,
        actorName: currentUser.displayName,
        actorRole: currentUser.role,
        details: `Rolled back bulk upload ${targetBatch.fileName} (${batchId}): removed ${removedTokenIds.length} uncollected tokens${preservedCollectedCount > 0 ? `, preserved ${preservedCollectedCount} already collected` : ''}.`,
        ipAddress: '103.112.54.10',
        createdAt: nowIso,
      };

      const isOnlineNow = typeof navigator === 'undefined' || navigator.onLine;
      if (isFirebaseMode) {
        const CHUNK_SIZE = 400;
        const batchMetaPatch = {
          status: 'Rolled Back' as const,
          rolledBackAt: nowIso,
          rolledBackByUid: currentUser.uid,
          rolledBackByName: currentUser.displayName,
        };
        if (isOnlineNow) {
          try {
            for (let i = 0; i < removedTokenIds.length; i += CHUNK_SIZE) {
              const chunk = removedTokenIds.slice(i, i + CHUNK_SIZE);
              const wb = writeBatch(db);
              for (const tid of chunk) {
                wb.delete(doc(db, 'tokens', tid));
              }
              await wb.commit();
            }
            const metaBatch = writeBatch(db);
            metaBatch.update(doc(db, 'importBatches', batchId), batchMetaPatch);
            metaBatch.set(doc(db, 'auditLogs', logEntry.id), logEntry);
            await metaBatch.commit();
          } catch (err) {
            handleFirestoreError(err, OperationType.DELETE, `importBatches/${batchId}`);
          }
        } else {
          setTokens(remainingTokens);
          setImportBatches((prev) =>
            prev.map((b) => (b.id === batchId ? { ...b, ...batchMetaPatch } : b))
          );
          setAuditLogs((prev) => [logEntry, ...prev]);
          for (let i = 0; i < removedTokenIds.length; i += CHUNK_SIZE) {
            const chunk = removedTokenIds.slice(i, i + CHUNK_SIZE);
            const wb = writeBatch(db);
            for (const tid of chunk) {
              wb.delete(doc(db, 'tokens', tid));
            }
            void wb.commit().catch(() => {});
          }
          const metaBatch = writeBatch(db);
          metaBatch.update(doc(db, 'importBatches', batchId), batchMetaPatch);
          metaBatch.set(doc(db, 'auditLogs', logEntry.id), logEntry);
          void metaBatch.commit().catch(() => {});
        }
      } else {
        setTokens(remainingTokens);
        setImportBatches((prev) =>
          prev.map((b) =>
            b.id === batchId
              ? {
                  ...b,
                  status: 'Rolled Back',
                  rolledBackAt: nowIso,
                  rolledBackByUid: currentUser.uid,
                  rolledBackByName: currentUser.displayName,
                }
              : b
          )
        );
        setAuditLogs((prev) => [logEntry, ...prev]);
      }

      pushNotification({
        category: 'Success',
        title: 'Bulk Upload Rolled Back',
        message: `Removed ${removedTokenIds.length} tokens from "${targetBatch.fileName}".`,
      });

      return { removedCount: removedTokenIds.length, preservedCollectedCount };
    },
    [currentUser, importBatches, tokens, isFirebaseMode, pushNotification]
  );

  const addCounter = useCallback(
    async (input: {
      name: string;
      code: string;
      location: string;
      operatorName: string;
      allocatedMeals: number;
    }): Promise<{ ok: boolean; error?: string }> => {
      if (!currentUser || !ROLE_PERMISSIONS[currentUser.role].canManagePeople) {
        return { ok: false, error: 'Management clearance required to provision counters.' };
      }
      const cleanCode = normalizeCounterCode(input.code).slice(0, 32);
      const cleanName = input.name.trim().replace(/\s+/g, ' ').slice(0, 100);
      const cleanOperator = input.operatorName.trim().replace(/\s+/g, ' ').slice(0, 120);
      if (!cleanCode || !cleanName) {
        return { ok: false, error: 'Counter ID and Counter Name are required.' };
      }
      const conflict = findDuplicateCounterConflict(countersRef.current, {
        code: cleanCode,
        name: cleanName,
        operatorName: cleanOperator,
      });
      if (conflict) {
        return { ok: false, error: conflict.error };
      }

      const allocatedMeals = Math.max(Math.floor(Number(input.allocatedMeals) || 0), 0);
      const nowIso = new Date().toISOString();
      const newCounter: Counter = {
        id: `cnt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name: cleanName,
        code: cleanCode,
        location: (input.location.trim() || 'BAUST Campus').slice(0, 150),
        operatorName: cleanOperator || 'Unassigned',
        allocatedMeals,
        servedCount: 0,
        duplicateAttempts: 0,
        status: 'Closed',
        createdAt: nowIso,
      };
      countersRef.current = deduplicateCounters([...countersRef.current, newCounter]);

      const isOnlineNow = typeof navigator === 'undefined' || navigator.onLine;
      if (isFirebaseMode) {
        const op = setDoc(doc(db, 'counters', newCounter.id), newCounter);
        if (isOnlineNow) {
          try {
            await op;
          } catch (err) {
            handleFirestoreError(err, OperationType.CREATE, `counters/${newCounter.id}`);
          }
        } else {
          setCounters((prev) => deduplicateCounters([...prev, newCounter]));
          void op.catch(() => {});
        }
      } else {
        setCounters((prev) => deduplicateCounters([...prev, newCounter]));
      }
      pushNotification({
        category: 'Success',
        title: 'Counter Added (Closed)',
        message: `${newCounter.code} (${newCounter.name}) created as Closed. Start it when serving begins.`,
        counterName: newCounter.name,
      });
      return { ok: true };
    },
    [currentUser, isFirebaseMode, pushNotification]
  );

  const updateCounter = useCallback(
    async (
      counterId: string,
      patch: Partial<Counter>
    ): Promise<{ ok: boolean; error?: string }> => {
      if (!currentUser || !ROLE_PERMISSIONS[currentUser.role].canManagePeople) {
        return { ok: false, error: 'Management clearance required to update counters.' };
      }
      const existing = countersRef.current.find((c) => c.id === counterId);
      if (!existing) {
        return { ok: false, error: 'Counter not found.' };
      }

      const nextPatch: Partial<Counter> = { ...patch };
      if (typeof nextPatch.code === 'string') {
        const cleanCode = normalizeCounterCode(nextPatch.code).slice(0, 32);
        if (!cleanCode) {
          return { ok: false, error: 'Counter ID cannot be empty.' };
        }
        nextPatch.code = cleanCode;
      }
      if (typeof nextPatch.name === 'string') {
        const cleanName = nextPatch.name.trim().replace(/\s+/g, ' ').slice(0, 100);
        if (!cleanName) {
          return { ok: false, error: 'Counter Name cannot be empty.' };
        }
        nextPatch.name = cleanName;
      }

      if (typeof nextPatch.operatorName === 'string') {
        nextPatch.operatorName =
          nextPatch.operatorName.trim().replace(/\s+/g, ' ').slice(0, 120) || 'Unassigned';
      }

      if (
        nextPatch.code !== undefined ||
        nextPatch.name !== undefined ||
        nextPatch.operatorName !== undefined
      ) {
        const conflict = findDuplicateCounterConflict(
          countersRef.current,
          {
            code: nextPatch.code,
            name: nextPatch.name,
            operatorName: nextPatch.operatorName,
          },
          counterId
        );
        if (conflict) {
          return { ok: false, error: conflict.error };
        }
      }

      if (nextPatch.allocatedMeals !== undefined) {
        nextPatch.allocatedMeals = Math.max(Math.floor(Number(nextPatch.allocatedMeals) || 0), 0);
      }

      const nextAllocated = nextPatch.allocatedMeals ?? existing.allocatedMeals;
      const nextRemaining = Math.max(nextAllocated - existing.servedCount, 0);

      if (nextRemaining <= 0) {
        if (nextPatch.status === 'Active') {
          return {
            ok: false,
            error:
              'Cannot activate a counter with 0 remaining meals. Increase meal allocation first.',
          };
        }
        nextPatch.status = nextPatch.status === 'Closed' ? 'Closed' : 'Paused';
      }

      const nowIso = new Date().toISOString();
      const applyLocal = (prev: Counter[]) =>
        deduplicateCounters(
          prev.map((c) => (c.id === counterId ? { ...c, ...nextPatch, updatedAt: nowIso } : c))
        );
      countersRef.current = applyLocal(countersRef.current);

      const isOnlineNow = typeof navigator === 'undefined' || navigator.onLine;
      if (isFirebaseMode) {
        const op = updateDoc(doc(db, 'counters', counterId), {
          ...nextPatch,
          updatedAt: nowIso,
        });
        if (isOnlineNow) {
          try {
            await op;
          } catch (err) {
            handleFirestoreError(err, OperationType.UPDATE, `counters/${counterId}`);
          }
        } else {
          setCounters(applyLocal);
          void op.catch(() => {});
        }
      } else {
        setCounters(applyLocal);
      }
      return { ok: true };
    },
    [currentUser, isFirebaseMode]
  );

  const deleteCounter = useCallback(
    async (counterId: string): Promise<{ ok: boolean; error?: string }> => {
      if (!currentUser || currentUser.role !== 'Super Admin') {
        return { ok: false, error: 'Super Admin clearance required to delete counters.' };
      }
      const target = countersRef.current.find((c) => c.id === counterId);
      if (!target) {
        return { ok: false, error: 'Counter not found.' };
      }
      const targetCodeKey = normalizeCounterCode(target.code);
      const targetNameKey = normalizeCounterName(target.name);
      const remaining = countersRef.current.filter(
        (c) =>
          c.id !== counterId &&
          normalizeCounterCode(c.code) !== targetCodeKey &&
          normalizeCounterName(c.name) !== targetNameKey
      );
      countersRef.current = remaining;
      if (activeCounterId === counterId) {
        setActiveCounterId(remaining[0]?.id || '');
      }

      const isOnlineNow = typeof navigator === 'undefined' || navigator.onLine;
      if (isFirebaseMode) {
        if (isOnlineNow) {
          try {
            const snap = await getDocs(collection(db, 'counters'));
            const wb = writeBatch(db);
            let deleteCount = 0;
            for (const d of snap.docs) {
              const data = d.data() as Counter;
              if (
                d.id === counterId ||
                normalizeCounterCode(data.code || '') === targetCodeKey
              ) {
                wb.delete(d.ref);
                deleteCount += 1;
              }
            }
            if (deleteCount === 0) {
              await deleteDoc(doc(db, 'counters', counterId));
            } else {
              await wb.commit();
            }
          } catch (err) {
            handleFirestoreError(err, OperationType.DELETE, `counters/${counterId}`);
          }
        } else {
          setCounters(remaining);
          void deleteDoc(doc(db, 'counters', counterId)).catch(() => {});
        }
      } else {
        setCounters(remaining);
      }

      pushNotification({
        category: 'Success',
        title: 'Counter Removed',
        message: `Removed ${target.code} (${target.name}).`,
      });
      return { ok: true };
    },
    [currentUser, activeCounterId, isFirebaseMode, pushNotification]
  );

  const updateGuestQuota = useCallback(
    async (quotaId: string, patch: Partial<GuestQuota>) => {
      if (!currentUser || !ROLE_PERMISSIONS[currentUser.role].canManagePeople) return;
      const sanitizedPatch: Partial<GuestQuota> = { ...patch };
      if (sanitizedPatch.actualAttendance !== undefined) {
        sanitizedPatch.actualAttendance = Math.max(
          Math.floor(Number(sanitizedPatch.actualAttendance) || 0),
          0
        );
      }
      const nowIso = new Date().toISOString();
      const isOnlineNow = typeof navigator === 'undefined' || navigator.onLine;
      if (isFirebaseMode) {
        const op = updateDoc(doc(db, 'guestQuotas', quotaId), {
          ...sanitizedPatch,
          updatedAt: nowIso,
        });
        if (isOnlineNow) {
          try {
            await op;
          } catch (err) {
            handleFirestoreError(err, OperationType.UPDATE, `guestQuotas/${quotaId}`);
          }
        } else {
          setGuestQuotas((prev) =>
            prev.map((gq) =>
              gq.id === quotaId ? { ...gq, ...sanitizedPatch, updatedAt: nowIso } : gq
            )
          );
          void op.catch(() => {});
        }
      } else {
        setGuestQuotas((prev) =>
          prev.map((gq) =>
            gq.id === quotaId ? { ...gq, ...sanitizedPatch, updatedAt: nowIso } : gq
          )
        );
      }
    },
    [currentUser, isFirebaseMode]
  );

  const updateSettings = useCallback(
    async (patch: Partial<SystemSettings>) => {
      if (!currentUser || !ROLE_PERMISSIONS[currentUser.role].canEditSettings) {
        pushNotification({
          category: 'Not Registered',
          title: 'Permission Denied',
          message: 'Your role does not allow updating system settings.',
        });
        return;
      }
      const nowIso = new Date().toISOString();
      const isBrandingOnlyRole = !isAdminOrSuperAdmin(currentUser.role);
      const effectivePatch: Partial<SystemSettings> = isBrandingOnlyRole
        ? {
            ...(patch.eventName !== undefined ? { eventName: patch.eventName } : {}),
            ...(patch.eventSubtitle !== undefined ? { eventSubtitle: patch.eventSubtitle } : {}),
            ...(patch.eventDate !== undefined ? { eventDate: patch.eventDate } : {}),
            ...(patch.eventLogoUrl !== undefined ? { eventLogoUrl: patch.eventLogoUrl } : {}),
          }
        : patch;

      const next: SystemSettings = { ...settings, ...effectivePatch, updatedAt: nowIso };
      const logEntry: AuditLog = {
        id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        eventType: 'SETTINGS_UPDATED',
        severity: 'INFO',
        actorUid: currentUser.uid,
        actorName: currentUser.displayName,
        actorRole: currentUser.role,
        details: `Event configuration updated (${getEffectiveEventName(next)}).`,
        ipAddress: '103.112.54.10',
        createdAt: nowIso,
      };

      setSettings(next);
      saveBrandingCache(next);
      syncDocumentBranding(next);

      const isOnlineNow = typeof navigator === 'undefined' || navigator.onLine;
      if (isFirebaseMode) {
        const writeSettingsOp = isBrandingOnlyRole
          ? updateDoc(doc(db, 'settings', 'global'), {
              eventName: next.eventName,
              eventSubtitle: next.eventSubtitle || 'Food Management System',
              eventDate: next.eventDate,
              eventLogoUrl: next.eventLogoUrl || '',
              updatedAt: nowIso,
            })
          : setDoc(doc(db, 'settings', 'global'), next);
        const writeLogOp = setDoc(doc(db, 'auditLogs', logEntry.id), logEntry);

        if (!isOnlineNow) {
          void writeSettingsOp.catch(() => {});
          void writeLogOp.catch(() => {});
        } else {
          try {
            await writeSettingsOp;
            await writeLogOp;
          } catch (err) {
            handleFirestoreError(err, OperationType.UPDATE, 'settings/global');
          }
        }
      } else {
        setAuditLogs((prev) => [logEntry, ...prev]);
      }

      pushNotification({
        category: 'Success',
        title: 'Event Settings Saved',
        message: `${getEffectiveEventName(next)} branding and settings updated.`,
      });
    },
    [currentUser, settings, isFirebaseMode, pushNotification]
  );

  const resetDemoData = useCallback(() => {
    if (!currentUser || currentUser.role !== 'Super Admin') {
      pushNotification({
        category: 'Not Registered',
        title: 'Permission Denied',
        message: 'Only Super Admin can restore the seed dataset.',
      });
      return;
    }
    localStorage.removeItem(STORAGE_KEY);
    localStorage.removeItem('baust_cse_fest_2027_state_v2');
    setTokens(SEED_TOKENS);
    setCounters(SEED_COUNTERS);
    setCollections(SEED_COLLECTIONS);
    setGuestQuotas(SEED_GUEST_QUOTAS);
    setAuditLogs(SEED_AUDIT_LOGS);
    setImportBatches([]);
    setSettings(SEED_SETTINGS);
    saveBrandingCache(SEED_SETTINGS);
    syncDocumentBranding(SEED_SETTINGS);
    if (isFirebaseMode) {
      void ensureFirestoreSeeded(currentUser);
    }
    pushNotification({
      category: 'Success',
      title: 'Seed Data Restored',
      message: 'Restored rank-free BAUST National CSE Fest 2027 dataset.',
    });
  }, [isFirebaseMode, currentUser, ensureFirestoreSeeded, pushNotification]);

  const stats = useMemo(
    () => computeDashboardStats(tokens, counters, collections),
    [tokens, counters, collections]
  );

  const value: FestContextValue = {
    currentUser,
    authLoading,
    isFirebaseMode,
    hasCredentialSession: Boolean(sessionToken),
    authStatus,
    refreshAuthStatus,
    pendingResetToken,
    clearPendingResetToken,
    activePage,
    setActivePage,
    activeCounterId,
    setActiveCounterId,
    tokens,
    counters,
    collections,
    guestQuotas,
    auditLogs,
    importBatches,
    settings,
    stats,
    notifications,
    dismissNotification,
    loginWithGoogle,
    loginWithCredentials,
    bootstrapSuperAdmin,
    unlockCredentialSession,
    unlockWithFirebaseGoogle,
    fetchRoleCredentials,
    saveRoleCredential,
    saveRoleRecoveryEmail,
    createOperatorAccount,
    updateOperatorAccount,
    deleteOperatorAccount,
    requestAdminPasswordReset,
    verifyPasswordResetToken,
    completePasswordReset,
    resetAllRoleCredentials,
    logout,
    verifyAndCollect,
    addToken,
    updateTokenDetails,
    updateTokenStatus,
    bulkImportTokens,
    rollbackImportBatch,
    addCounter,
    updateCounter,
    deleteCounter,
    updateGuestQuota,
    updateSettings,
    resetDemoData,
    authError,
  };

  return <FestContext.Provider value={value}>{children}</FestContext.Provider>;
};

export function useFest() {
  const ctx = useContext(FestContext);
  if (!ctx) throw new Error('useFest must be used within FestProvider');
  return ctx;
}
