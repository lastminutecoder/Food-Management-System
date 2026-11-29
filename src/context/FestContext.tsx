import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocFromServer,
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
  createStaffAuthUser,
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
  ALL_USER_ROLES,
  AppNotification,
  AppPage,
  AuditLog,
  AuthorizedUserInvite,
  BulkImportBatch,
  Counter,
  FoodCollection,
  FoodToken,
  GuestQuota,
  normalizeUserRole,
  requiresQrCode,
  ROLE_PERMISSIONS,
  SystemSettings,
  toFirestoreRole,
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
  loadCachedOperatorSession,
  saveBrandingCache,
  saveCachedOperatorSession,
  syncDocumentBranding,
} from '../utils/eventBranding';
import {
  isValidEmail,
  mapFirebaseAuthError,
  normalizeEmail,
  sha256Hex,
  validateSuperAdminSetupForm,
} from '../utils/authUtils';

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

const ACCESS_DENIED_UNREGISTERED =
  'Access Denied: Your email is not registered in the system. Please contact the Super Admin.';

interface FestContextValue {
  currentUser: UserProfile | null;
  authLoading: boolean;
  isFirebaseMode: boolean;
  superAdminExists: boolean | null;
  superAdminCheckError: string | null;
  refreshSuperAdminStatus: () => Promise<void>;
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
  registerSuperAdmin: (params: {
    email: string;
    password: string;
    confirmPassword: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  loginWithEmailPassword: (
    email: string,
    password: string
  ) => Promise<{ ok: boolean; error?: string }>;
  loginWithGoogle: () => Promise<{ ok: boolean; error?: string }>;
  sendPasswordReset: (
    email: string
  ) => Promise<{ ok: boolean; message?: string; error?: string }>;
  fetchStaffDirectory: () => Promise<{
    users: UserProfile[];
    invites: AuthorizedUserInvite[];
    error?: string;
  }>;
  registerStaffUser: (params: {
    displayName: string;
    email: string;
    role: UserRole;
    password?: string;
    assignedCounterId?: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  updateStaffUser: (params: {
    targetUid?: string;
    inviteId?: string;
    email: string;
    displayName: string;
    role: UserRole;
    assignedCounterId?: string;
    isActive: boolean;
  }) => Promise<{ ok: boolean; error?: string }>;
  removeStaffUser: (params: {
    targetUid?: string;
    inviteId?: string;
    email: string;
  }) => Promise<{ ok: boolean; error?: string }>;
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
  clearAuthError: () => void;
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
  const [currentUser, setCurrentUser] = useState<UserProfile | null>(null);
  const [superAdminExists, setSuperAdminExists] = useState<boolean | null>(null);
  const [superAdminCheckError, setSuperAdminCheckError] = useState<string | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const creatingSuperAdminRef = useRef(false);

  const clearAuthError = useCallback(() => {
    setAuthError(null);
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

  const [activePage, setActivePageState] = useState<AppPage>('dashboard');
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

  const refreshSuperAdminStatus = useCallback(async () => {
    setSuperAdminCheckError(null);
    const configRef = doc(db, 'system_config', 'super_admin');
    try {
      const snap =
        typeof navigator === 'undefined' || navigator.onLine
          ? await getDocFromServer(configRef)
          : await getDoc(configRef);
      const data = snap.data() as { initialized?: boolean } | undefined;
      setSuperAdminExists(snap.exists() && data?.initialized === true);
    } catch (err) {
      const msg =
        err instanceof Error && err.message
          ? err.message
          : 'Unable to verify Super Admin setup status in Firestore.';
      setSuperAdminCheckError(msg);
      setSuperAdminExists((prev) => prev);
    }
  }, []);

  useEffect(() => {
    void refreshSuperAdminStatus();
  }, [refreshSuperAdminStatus]);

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
          batch.set(doc(db, 'collections', col.id), { ...col, operatorUid: profile.uid });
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

  // Strict Firebase Auth State Observer (Zero fallback or default roles)
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      if (creatingSuperAdminRef.current && user) {
        setFirebaseUser(user);
        return;
      }

      setFirebaseUser(user);
      if (!user) {
        setCurrentUser(null);
        saveCachedOperatorSession(null);
        setAuthLoading(false);
        return;
      }

      const isOnlineNow = typeof navigator === 'undefined' || navigator.onLine;
      if (!isOnlineNow) {
        const cached = loadCachedOperatorSession();
        const cachedRole = cached?.user ? normalizeUserRole(cached.user.role) : null;
        if (cached && cached.user.uid === user.uid && cached.user.isActive && cachedRole) {
          const restoredProfile: UserProfile = { ...cached.user, role: cachedRole };
          setCurrentUser(restoredProfile);
          setActivePageState(getDefaultPageForRole(restoredProfile.role));
          if (restoredProfile.assignedCounterId) {
            setActiveCounterId(restoredProfile.assignedCounterId);
          }
          setAuthLoading(false);
          return;
        }
        await signOut(auth).catch(() => {});
        setCurrentUser(null);
        saveCachedOperatorSession(null);
        setAuthError('Internet connection required to verify user registration in Firestore.');
        setAuthLoading(false);
        return;
      }

      try {
        const nowIso = new Date().toISOString();
        const userRef = doc(db, 'users', user.uid);
        const userSnap = await getDoc(userRef);

        let profile: UserProfile | null = null;

        if (userSnap.exists()) {
          const raw = userSnap.data() as Record<string, unknown>;
          const normalizedRole = normalizeUserRole(raw.role);
          const isActive = raw.isActive === true;
          if (!normalizedRole) {
            await signOut(auth).catch(() => {});
            setCurrentUser(null);
            saveCachedOperatorSession(null);
            setAuthError(ACCESS_DENIED_UNREGISTERED);
            setAuthLoading(false);
            return;
          }
          if (!isActive) {
            await signOut(auth).catch(() => {});
            setCurrentUser(null);
            saveCachedOperatorSession(null);
            setAuthError('Access Denied: Your account has been deactivated. Please contact the Super Admin.');
            setAuthLoading(false);
            return;
          }
          profile = {
            uid: String(raw.uid || user.uid),
            email: normalizeEmail(String(raw.email || user.email || '')),
            displayName: String(raw.displayName || user.displayName || user.email || 'Authorized User'),
            role: normalizedRole,
            isActive: true,
            ...(typeof raw.assignedCounterId === 'string' && raw.assignedCounterId
              ? { assignedCounterId: raw.assignedCounterId }
              : {}),
            ...(typeof raw.inviteId === 'string' && raw.inviteId
              ? { inviteId: raw.inviteId }
              : {}),
            createdAt: String(raw.createdAt || nowIso),
            ...(typeof raw.updatedAt === 'string' ? { updatedAt: raw.updatedAt } : {}),
          };
        } else if (user.email && user.emailVerified) {
          const cleanEmail = normalizeEmail(user.email);
          const emailHash = await sha256Hex(cleanEmail);
          const inviteRef = doc(db, 'authorized_users', emailHash);
          const inviteSnap = await getDoc(inviteRef);
          if (inviteSnap.exists()) {
            const inviteData = inviteSnap.data() as Record<string, unknown>;
            const inviteRole = normalizeUserRole(inviteData.role);
            if (inviteData.isActive === true && inviteRole) {
              const rawRoleString = String(inviteData.role);
              const assignedCounter =
                typeof inviteData.assignedCounterId === 'string' && inviteData.assignedCounterId
                  ? inviteData.assignedCounterId
                  : undefined;
              const displayName = String(
                inviteData.displayName || user.displayName || cleanEmail.split('@')[0]
              );
              const claimBatch = writeBatch(db);
              claimBatch.set(userRef, {
                uid: user.uid,
                email: cleanEmail,
                displayName,
                role: rawRoleString,
                ...(assignedCounter ? { assignedCounterId: assignedCounter } : {}),
                isActive: true,
                inviteId: emailHash,
                createdAt: nowIso,
                updatedAt: nowIso,
              });
              claimBatch.update(inviteRef, {
                linkedUid: user.uid,
                updatedAt: nowIso,
              });
              await claimBatch.commit();
              profile = {
                uid: user.uid,
                email: cleanEmail,
                displayName,
                role: inviteRole,
                ...(assignedCounter ? { assignedCounterId: assignedCounter } : {}),
                isActive: true,
                inviteId: emailHash,
                createdAt: nowIso,
                updatedAt: nowIso,
              };
            }
          }
        }

        if (!profile) {
          await signOut(auth).catch(() => {});
          setCurrentUser(null);
          saveCachedOperatorSession(null);
          setAuthError(ACCESS_DENIED_UNREGISTERED);
          setAuthLoading(false);
          return;
        }

        setAuthError(null);
        setCurrentUser(profile);
        setActivePageState(getDefaultPageForRole(profile.role));
        if (profile.assignedCounterId) {
          setActiveCounterId(profile.assignedCounterId);
        }
        saveCachedOperatorSession({
          user: profile,
          activeCounterId: profile.assignedCounterId || activeCounterId,
          savedAt: nowIso,
        });

        await ensureFirestoreSeeded(profile);

        const loginLogId = `log_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        await setDoc(doc(db, 'auditLogs', loginLogId), {
          id: loginLogId,
          eventType: 'LOGIN',
          severity: 'INFO',
          actorUid: profile.uid,
          actorName: profile.displayName,
          actorRole: profile.role,
          details: `Authenticated session started for ${profile.email} (${profile.role}).`,
          ipAddress: '103.112.54.10',
          createdAt: nowIso,
        }).catch(() => {});
      } catch (err) {
        await signOut(auth).catch(() => {});
        setCurrentUser(null);
        saveCachedOperatorSession(null);
        setAuthError(
          err instanceof Error && err.message
            ? err.message
            : ACCESS_DENIED_UNREGISTERED
        );
      } finally {
        setAuthLoading(false);
      }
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

  const registerSuperAdmin = useCallback(
    async (params: {
      email: string;
      password: string;
      confirmPassword: string;
    }): Promise<{ ok: boolean; error?: string }> => {
      setAuthError(null);
      const validation = validateSuperAdminSetupForm(params);
      if (!validation.valid) {
        const msg = validation.error || 'Invalid Super Admin account details.';
        setAuthError(msg);
        return { ok: false, error: msg };
      }

      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        const msg = 'An internet connection is required to create the Super Admin account.';
        setAuthError(msg);
        return { ok: false, error: msg };
      }

      const cleanEmail = normalizeEmail(params.email);
      const configRef = doc(db, 'system_config', 'super_admin');
      const existingConfig = await getDocFromServer(configRef);
      if (existingConfig.exists()) {
        setSuperAdminExists(true);
        const msg = 'A Super Admin account already exists. Please sign in.';
        setAuthError(msg);
        return { ok: false, error: msg };
      }

      creatingSuperAdminRef.current = true;
      let createdAuthUser: User | null = null;
      try {
        const cred = await createUserWithEmailAndPassword(auth, cleanEmail, params.password);
        createdAuthUser = cred.user;
        const nowIso = new Date().toISOString();
        const emailHash = await sha256Hex(cleanEmail);

        const batch = writeBatch(db);
        batch.set(configRef, {
          initialized: true,
          superAdminUid: cred.user.uid,
          createdAt: nowIso,
        });
        batch.set(doc(db, 'users', cred.user.uid), {
          uid: cred.user.uid,
          email: cleanEmail,
          displayName: 'Super Admin',
          role: 'super_admin',
          isActive: true,
          createdAt: nowIso,
          updatedAt: nowIso,
        });
        batch.set(doc(db, 'registered_emails', emailHash), {
          id: emailHash,
          active: true,
          createdAt: nowIso,
        });
        await batch.commit();

        const profile: UserProfile = {
          uid: cred.user.uid,
          email: cleanEmail,
          displayName: 'Super Admin',
          role: 'Super Admin',
          isActive: true,
          createdAt: nowIso,
          updatedAt: nowIso,
        };

        setSuperAdminExists(true);
        setFirebaseUser(cred.user);
        setCurrentUser(profile);
        setActivePageState(getDefaultPageForRole(profile.role));
        saveCachedOperatorSession({
          user: profile,
          activeCounterId,
          savedAt: nowIso,
        });

        await ensureFirestoreSeeded(profile);

        const logId = `log_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        await setDoc(doc(db, 'auditLogs', logId), {
          id: logId,
          eventType: 'LOGIN',
          severity: 'INFO',
          actorUid: profile.uid,
          actorName: profile.displayName,
          actorRole: profile.role,
          details: `Initial Super Admin account created and authenticated (${profile.email}).`,
          ipAddress: '103.112.54.10',
          createdAt: nowIso,
        }).catch(() => {});

        pushNotification({
          category: 'Success',
          title: 'Super Admin Created',
          message: `Initial setup locked to ${profile.email}.`,
        });

        return { ok: true };
      } catch (err) {
        if (createdAuthUser) {
          await createdAuthUser.delete().catch(() => signOut(auth).catch(() => {}));
        }
        await refreshSuperAdminStatus();
        const msg = mapFirebaseAuthError(err);
        setAuthError(msg);
        return { ok: false, error: msg };
      } finally {
        creatingSuperAdminRef.current = false;
        setAuthLoading(false);
      }
    },
    [activeCounterId, ensureFirestoreSeeded, pushNotification, refreshSuperAdminStatus]
  );

  const loginWithEmailPassword = useCallback(
    async (email: string, password: string): Promise<{ ok: boolean; error?: string }> => {
      setAuthError(null);
      if (!isValidEmail(email)) {
        const msg = 'Enter a valid email address.';
        setAuthError(msg);
        return { ok: false, error: msg };
      }
      if (!password) {
        const msg = 'Enter your password.';
        setAuthError(msg);
        return { ok: false, error: msg };
      }
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        const msg = 'Sign-in requires an internet connection.';
        setAuthError(msg);
        return { ok: false, error: msg };
      }
      try {
        await signInWithEmailAndPassword(auth, normalizeEmail(email), password);
        return { ok: true };
      } catch (err) {
        const msg = mapFirebaseAuthError(err);
        setAuthError(msg);
        return { ok: false, error: msg };
      }
    },
    []
  );

  const loginWithGoogle = useCallback(async (): Promise<{ ok: boolean; error?: string }> => {
    setAuthError(null);
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      const msg = 'Google Sign-In requires an internet connection.';
      setAuthError(msg);
      return { ok: false, error: msg };
    }
    try {
      await signInWithPopup(auth, googleProvider);
      return { ok: true };
    } catch (err) {
      const msg = mapFirebaseAuthError(err);
      setAuthError(msg);
      return { ok: false, error: msg };
    }
  }, []);

  const sendPasswordReset = useCallback(
    async (email: string): Promise<{ ok: boolean; message?: string; error?: string }> => {
      setAuthError(null);
      if (!isValidEmail(email)) {
        return { ok: false, error: 'Enter a valid email address.' };
      }
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        return { ok: false, error: 'Password reset requires an internet connection.' };
      }
      const cleanEmail = normalizeEmail(email);
      try {
        const emailHash = await sha256Hex(cleanEmail);
        const regRef = doc(db, 'registered_emails', emailHash);
        const regSnap = await getDocFromServer(regRef);
        const regData = regSnap.data() as { active?: boolean } | undefined;
        if (!regSnap.exists() || regData?.active === false) {
          return {
            ok: false,
            error: 'This email is not registered in the system.',
          };
        }

        await sendPasswordResetEmail(auth, cleanEmail);
        return {
          ok: true,
          message:
            'Password reset email sent! Please check your inbox and spam folder for the official Firebase password reset link.',
        };
      } catch (err) {
        return {
          ok: false,
          error: mapFirebaseAuthError(err),
        };
      }
    },
    []
  );

  const fetchStaffDirectory = useCallback(async (): Promise<{
    users: UserProfile[];
    invites: AuthorizedUserInvite[];
    error?: string;
  }> => {
    if (!currentUser || !isAdminOrSuperAdmin(currentUser.role)) {
      return { users: [], invites: [], error: 'Admin clearance required.' };
    }
    try {
      const [usersSnap, invitesSnap] = await Promise.all([
        getDocs(collection(db, 'users')),
        getDocs(collection(db, 'authorized_users')),
      ]);

      const users: UserProfile[] = [];
      for (const d of usersSnap.docs) {
        const raw = d.data() as Record<string, unknown>;
        const role = normalizeUserRole(raw.role);
        if (!role) continue;
        users.push({
          uid: String(raw.uid || d.id),
          email: normalizeEmail(String(raw.email || '')),
          displayName: String(raw.displayName || raw.email || d.id),
          role,
          isActive: raw.isActive !== false,
          ...(typeof raw.assignedCounterId === 'string' && raw.assignedCounterId
            ? { assignedCounterId: raw.assignedCounterId }
            : {}),
          ...(typeof raw.inviteId === 'string' && raw.inviteId
            ? { inviteId: raw.inviteId }
            : {}),
          createdAt: String(raw.createdAt || ''),
          ...(typeof raw.updatedAt === 'string' ? { updatedAt: raw.updatedAt } : {}),
        });
      }

      const invites: AuthorizedUserInvite[] = [];
      for (const d of invitesSnap.docs) {
        const raw = d.data() as Record<string, unknown>;
        const role = normalizeUserRole(raw.role);
        if (!role) continue;
        invites.push({
          id: String(raw.id || d.id),
          email: normalizeEmail(String(raw.email || '')),
          displayName: String(raw.displayName || raw.email || d.id),
          role,
          isActive: raw.isActive !== false,
          ...(typeof raw.assignedCounterId === 'string' && raw.assignedCounterId
            ? { assignedCounterId: raw.assignedCounterId }
            : {}),
          ...(typeof raw.linkedUid === 'string' && raw.linkedUid
            ? { linkedUid: raw.linkedUid }
            : {}),
          createdAt: String(raw.createdAt || ''),
          ...(typeof raw.updatedAt === 'string' ? { updatedAt: raw.updatedAt } : {}),
        });
      }

      users.sort((a, b) => a.displayName.localeCompare(b.displayName));
      invites.sort((a, b) => a.displayName.localeCompare(b.displayName));
      return { users, invites };
    } catch (err) {
      return {
        users: [],
        invites: [],
        error: err instanceof Error ? err.message : 'Unable to load authorized user directory.',
      };
    }
  }, [currentUser]);

  const registerStaffUser = useCallback(
    async (params: {
      displayName: string;
      email: string;
      role: UserRole;
      password?: string;
      assignedCounterId?: string;
    }): Promise<{ ok: boolean; error?: string }> => {
      if (!currentUser || currentUser.role !== 'Super Admin') {
        return { ok: false, error: 'Super Admin clearance required to register users.' };
      }
      const cleanName = params.displayName.trim().slice(0, 120);
      const cleanEmail = normalizeEmail(params.email);
      const cleanPassword = params.password || '';
      const cleanCounter = params.assignedCounterId?.trim() || '';

      if (cleanName.length < 2) {
        return { ok: false, error: 'Full Name must be at least 2 characters.' };
      }
      if (!isValidEmail(cleanEmail)) {
        return { ok: false, error: 'Enter a valid email address.' };
      }
      if (!ALL_USER_ROLES.includes(params.role)) {
        return { ok: false, error: 'Select a valid operational role.' };
      }
      if (cleanPassword.length > 0 && cleanPassword.length < 6) {
        return { ok: false, error: 'Password must be at least 6 characters.' };
      }
      if (cleanPassword.length > 128) {
        return { ok: false, error: 'Password must be 128 characters or fewer.' };
      }

      try {
        const emailHash = await sha256Hex(cleanEmail);
        const [usersSnap, inviteSnap, regSnap] = await Promise.all([
          getDocs(collection(db, 'users')),
          getDoc(doc(db, 'authorized_users', emailHash)),
          getDoc(doc(db, 'registered_emails', emailHash)),
        ]);

        const duplicateUser = usersSnap.docs.find(
          (d) => normalizeEmail(String(d.data().email || '')) === cleanEmail
        );
        if (duplicateUser) {
          return {
            ok: false,
            error: `Email ${cleanEmail} is already registered in the user directory.`,
          };
        }
        if (inviteSnap.exists() && !cleanPassword) {
          return {
            ok: false,
            error: `Email ${cleanEmail} is already in the Google Sign-In allowlist.`,
          };
        }

        const nowIso = new Date().toISOString();
        const firestoreRole = toFirestoreRole(params.role);

        if (cleanPassword.length >= 6) {
          const { uid } = await createStaffAuthUser(cleanEmail, cleanPassword);
          const wb = writeBatch(db);
          wb.set(doc(db, 'users', uid), {
            uid,
            email: cleanEmail,
            displayName: cleanName,
            role: firestoreRole,
            ...(cleanCounter ? { assignedCounterId: cleanCounter } : {}),
            isActive: true,
            createdAt: nowIso,
            updatedAt: nowIso,
          });
          if (regSnap.exists()) {
            wb.update(doc(db, 'registered_emails', emailHash), {
              active: true,
              updatedAt: nowIso,
            });
          } else {
            wb.set(doc(db, 'registered_emails', emailHash), {
              id: emailHash,
              active: true,
              createdAt: nowIso,
            });
          }
          if (inviteSnap.exists()) {
            wb.delete(doc(db, 'authorized_users', emailHash));
          }
          await wb.commit();
        } else {
          const wb = writeBatch(db);
          wb.set(doc(db, 'authorized_users', emailHash), {
            id: emailHash,
            email: cleanEmail,
            displayName: cleanName,
            role: firestoreRole,
            ...(cleanCounter ? { assignedCounterId: cleanCounter } : {}),
            isActive: true,
            createdAt: nowIso,
            updatedAt: nowIso,
          });
          if (regSnap.exists()) {
            wb.update(doc(db, 'registered_emails', emailHash), {
              active: true,
              updatedAt: nowIso,
            });
          } else {
            wb.set(doc(db, 'registered_emails', emailHash), {
              id: emailHash,
              active: true,
              createdAt: nowIso,
            });
          }
          await wb.commit();
        }

        return { ok: true };
      } catch (err) {
        return { ok: false, error: mapFirebaseAuthError(err) };
      }
    },
    [currentUser]
  );

  const updateStaffUser = useCallback(
    async (params: {
      targetUid?: string;
      inviteId?: string;
      email: string;
      displayName: string;
      role: UserRole;
      assignedCounterId?: string;
      isActive: boolean;
    }): Promise<{ ok: boolean; error?: string }> => {
      if (!currentUser || currentUser.role !== 'Super Admin') {
        return { ok: false, error: 'Super Admin clearance required.' };
      }
      const cleanName = params.displayName.trim().slice(0, 120);
      const cleanEmail = normalizeEmail(params.email);
      const cleanCounter = params.assignedCounterId?.trim() || '';

      if (cleanName.length < 2) {
        return { ok: false, error: 'Display Name must be at least 2 characters.' };
      }
      if (!ALL_USER_ROLES.includes(params.role)) {
        return { ok: false, error: 'Invalid role selected.' };
      }
      if (params.targetUid === currentUser.uid) {
        if (params.role !== 'Super Admin') {
          return { ok: false, error: 'You cannot demote your own Super Admin role.' };
        }
        if (!params.isActive) {
          return { ok: false, error: 'You cannot deactivate your own active Super Admin account.' };
        }
      }

      try {
        const nowIso = new Date().toISOString();
        const firestoreRole = toFirestoreRole(params.role);
        const emailHash = await sha256Hex(cleanEmail);
        const regRef = doc(db, 'registered_emails', emailHash);
        const regSnap = await getDoc(regRef);

        const wb = writeBatch(db);
        if (params.targetUid) {
          wb.update(doc(db, 'users', params.targetUid), {
            displayName: cleanName,
            role: firestoreRole,
            isActive: params.isActive,
            assignedCounterId: cleanCounter ? cleanCounter : deleteField(),
            updatedAt: nowIso,
          });
        }
        if (params.inviteId) {
          wb.update(doc(db, 'authorized_users', params.inviteId), {
            displayName: cleanName,
            role: firestoreRole,
            isActive: params.isActive,
            assignedCounterId: cleanCounter ? cleanCounter : deleteField(),
            updatedAt: nowIso,
          });
        }
        if (regSnap.exists()) {
          wb.update(regRef, {
            active: params.isActive,
            updatedAt: nowIso,
          });
        } else {
          wb.set(regRef, {
            id: emailHash,
            active: params.isActive,
            createdAt: nowIso,
          });
        }
        await wb.commit();
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Failed to update user access.',
        };
      }
    },
    [currentUser]
  );

  const removeStaffUser = useCallback(
    async (params: {
      targetUid?: string;
      inviteId?: string;
      email: string;
    }): Promise<{ ok: boolean; error?: string }> => {
      if (!currentUser || currentUser.role !== 'Super Admin') {
        return { ok: false, error: 'Super Admin clearance required.' };
      }
      if (params.targetUid && params.targetUid === currentUser.uid) {
        return { ok: false, error: 'You cannot remove your own Super Admin account.' };
      }
      try {
        const emailHash = await sha256Hex(normalizeEmail(params.email));
        const regRef = doc(db, 'registered_emails', emailHash);
        const regSnap = await getDoc(regRef);

        const wb = writeBatch(db);
        if (params.targetUid) {
          wb.delete(doc(db, 'users', params.targetUid));
        }
        if (params.inviteId) {
          wb.delete(doc(db, 'authorized_users', params.inviteId));
        }
        if (regSnap.exists()) {
          wb.delete(regRef);
        }
        await wb.commit();
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Failed to remove user.',
        };
      }
    },
    [currentUser]
  );

  const logout = useCallback(async () => {
    saveCachedOperatorSession(null);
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
          await logOp.catch(() => {});
        } else {
          void logOp.catch(() => {});
        }
        await signOut(auth);
      } else {
        setAuditLogs((prev) => [logoutLog, ...prev]);
      }
    } else if (firebaseUser) {
      await signOut(auth).catch(() => {});
    }
    setCurrentUser(null);
    setAuthError(null);
  }, [currentUser, firebaseUser, isFirebaseMode]);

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
    superAdminExists,
    superAdminCheckError,
    refreshSuperAdminStatus,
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
    registerSuperAdmin,
    loginWithEmailPassword,
    loginWithGoogle,
    sendPasswordReset,
    fetchStaffDirectory,
    registerStaffUser,
    updateStaffUser,
    removeStaffUser,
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
    clearAuthError,
  };

  return <FestContext.Provider value={value}>{children}</FestContext.Provider>;
};

export function useFest() {
  const ctx = useContext(FestContext);
  if (!ctx) throw new Error('useFest must be used within FestProvider');
  return ctx;
}
