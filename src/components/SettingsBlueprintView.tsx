import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Database,
  Shield,
  Save,
  RotateCcw,
  Copy,
  Check,
  KeyRound,
  Eye,
  EyeOff,
  Lock,
  RefreshCw,
  UserPlus,
  Trash2,
  ImagePlus,
  Wifi,
  WifiOff,
  HardDrive,
  Mail,
} from 'lucide-react';
import {
  AdminOperatorAccountRow,
  AdminRoleCredentialRow,
  useFest,
} from '../context/FestContext';
import {
  CREDENTIAL_ROLES,
  PASSWORD_RESET_ROLES,
  ROLE_PERMISSIONS,
  UserRole,
} from '../types/fest';
import { BDT_TIME_ZONE_LABEL, formatBdtDate } from '../utils/bdtTime';
import {
  DEFAULT_EVENT_DATE,
  DEFAULT_EVENT_LOGO,
  DEFAULT_EVENT_SUBTITLE,
  getEffectiveEventLogo,
  getEffectiveEventName,
  getEffectiveEventSubtitle,
  resizeLogoFileToDataUrl,
  validateEventLogoUrl,
} from '../utils/eventBranding';
import { isFirestoreOfflinePersistenceEnabled } from '../lib/firebase';
import { useOnlineStatus, usePwaSwStatus } from '../hooks/usePwaOffline';
import { PWAInstallButton } from './PwaControls';

const SQL_SNIPPET = `-- PostgreSQL 3NF Single-Use Token & Atomic Collection Trigger
CREATE TABLE qr_tokens (
    token_id        UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    token_number    VARCHAR(40) NOT NULL UNIQUE,
    qr_code         VARCHAR(128) NOT NULL UNIQUE,
    person_category VARCHAR(20) NOT NULL,
    status          VARCHAR(20) NOT NULL DEFAULT 'Pending'
                    CHECK (status IN ('Pending', 'Collected', 'Cancelled')),
    collected_at    TIMESTAMPTZ
);

CREATE TABLE food_collection (
    collection_id     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    token_id          UUID NOT NULL UNIQUE REFERENCES qr_tokens(token_id),
    counter_id        INTEGER NOT NULL REFERENCES counters(counter_id),
    operator_user_id  UUID NOT NULL REFERENCES users(user_id),
    verification_mode VARCHAR(30) NOT NULL,
    collected_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Concurrent Lock Verification:
-- SELECT * FROM qr_tokens WHERE qr_code = $1 FOR UPDATE;`;

export const SettingsBlueprintView: React.FC = () => {
  const {
    currentUser,
    counters,
    settings,
    updateSettings,
    resetDemoData,
    hasCredentialSession,
    isFirebaseMode,
    authStatus,
    bootstrapSuperAdmin,
    unlockCredentialSession,
    unlockWithFirebaseGoogle,
    fetchRoleCredentials,
    saveRoleCredential,
    saveRoleRecoveryEmail,
    createOperatorAccount,
    updateOperatorAccount,
    deleteOperatorAccount,
    resetAllRoleCredentials,
    authError,
  } = useFest();

  const [activeTab, setActiveTab] = useState<'config' | 'credentials' | 'rbac' | 'blueprint'>(
    'config'
  );

  const [eventName, setEventName] = useState(getEffectiveEventName(settings));
  const [eventSubtitle, setEventSubtitle] = useState(getEffectiveEventSubtitle(settings));
  const [eventDate, setEventDate] = useState(settings.eventDate || DEFAULT_EVENT_DATE);
  const [eventLogoUrl, setEventLogoUrl] = useState(getEffectiveEventLogo(settings));
  const [logoPreviewError, setLogoPreviewError] = useState(false);
  const [configError, setConfigError] = useState<string | null>(null);
  const logoInputRef = useRef<HTMLInputElement>(null);

  const [staffQuota, setStaffQuota] = useState(String(settings.staffAllocationQuota));
  const [cleanerQuota, setCleanerQuota] = useState(String(settings.cleanerAllocationQuota));
  const [strictLock, setStrictLock] = useState(settings.strictDuplicateLock);
  const [judgeAuto, setJudgeAuto] = useState(settings.allowJudgeAutoVerify);
  const [guestAuto, setGuestAuto] = useState(settings.allowGuestAutoVerify);
  const [savedNotice, setSavedNotice] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);

  const isOnline = useOnlineStatus();
  const { offlineReady, swRegistered, needRefresh, triggerSwUpdate } = usePwaSwStatus();

  useEffect(() => {
    setEventName(getEffectiveEventName(settings));
    setEventSubtitle(getEffectiveEventSubtitle(settings));
    setEventDate(settings.eventDate || DEFAULT_EVENT_DATE);
    setEventLogoUrl(getEffectiveEventLogo(settings));
    setLogoPreviewError(false);
    setStaffQuota(String(settings.staffAllocationQuota));
    setCleanerQuota(String(settings.cleanerAllocationQuota));
    setStrictLock(settings.strictDuplicateLock);
    setJudgeAuto(settings.allowJudgeAutoVerify);
    setGuestAuto(settings.allowGuestAutoVerify);
  }, [settings]);

  // Role Credentials management state (Super Admin only)
  const [credentialRows, setCredentialRows] = useState<AdminRoleCredentialRow[]>([]);
  const [extraAccounts, setExtraAccounts] = useState<AdminOperatorAccountRow[]>([]);
  const [gmailSmtpReady, setGmailSmtpReady] = useState(false);
  const [gmailSenderAddress, setGmailSenderAddress] = useState<string | undefined>(undefined);
  const [loadingCredentials, setLoadingCredentials] = useState(false);
  const [draftIds, setDraftIds] = useState<Record<string, string>>({});
  const [draftPasswords, setDraftPasswords] = useState<Record<string, string>>({});
  const [draftEmails, setDraftEmails] = useState<Record<string, string>>({});
  const [revealedRows, setRevealedRows] = useState<Record<string, boolean>>({});
  const [savingRole, setSavingRole] = useState<string | null>(null);
  const [savingEmailRole, setSavingEmailRole] = useState<string | null>(null);
  const [rowFeedback, setRowFeedback] = useState<
    Record<string, { ok: boolean; text: string }>
  >({});

  // Additional per-role account creation & edit state
  const [newAccRole, setNewAccRole] = useState<UserRole>('Event Manager');
  const [newAccName, setNewAccName] = useState('');
  const [newAccLoginId, setNewAccLoginId] = useState('');
  const [newAccEmail, setNewAccEmail] = useState('');
  const [newAccCounterId, setNewAccCounterId] = useState('');
  const [newAccPassword, setNewAccPassword] = useState('');
  const [newAccShowPw, setNewAccShowPw] = useState(false);
  const [newAccBusy, setNewAccBusy] = useState(false);
  const [newAccFeedback, setNewAccFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const [accDrafts, setAccDrafts] = useState<
    Record<
      string,
      {
        role: UserRole;
        displayName: string;
        loginId: string;
        recoveryEmail: string;
        assignedCounterId: string;
        password: string;
      }
    >
  >({});
  const [accBusyId, setAccBusyId] = useState<string | null>(null);
  const [accFeedback, setAccFeedback] = useState<Record<string, { ok: boolean; text: string }>>({});

  // Inline unlock / bootstrap state if signed in via Google without server Bearer token
  const [unlockId, setUnlockId] = useState('BAUST-SA-01');
  const [unlockPassword, setUnlockPassword] = useState('');
  const [unlockConfirm, setUnlockConfirm] = useState('');
  const [unlockShowPw, setUnlockShowPw] = useState(false);
  const [unlockBusy, setUnlockBusy] = useState(false);
  const [unlockLocalError, setUnlockLocalError] = useState<string | null>(null);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [resettingAll, setResettingAll] = useState(false);
  const [resetFeedback, setResetFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const canManageCredentials = currentUser?.role === 'Super Admin';
  const canEdit = currentUser?.role === 'Super Admin' || currentUser?.role === 'Admin';
  const canEditBranding = canEdit || currentUser?.role === 'Event Manager';
  const needsBootstrap = Boolean(authStatus?.needsBootstrap);

  const loadCredentials = useCallback(async () => {
    if (!canManageCredentials || !hasCredentialSession) return;
    setLoadingCredentials(true);
    try {
      const { credentials: list, accounts, emailConfigured, senderEmail } =
        await fetchRoleCredentials();
      setCredentialRows(list);
      setExtraAccounts(accounts);
      setGmailSmtpReady(emailConfigured);
      setGmailSenderAddress(senderEmail);
      const nextIds: Record<string, string> = {};
      const nextEmails: Record<string, string> = {};
      for (const item of list) {
        nextIds[item.role] = item.loginId;
        if (PASSWORD_RESET_ROLES.includes(item.role)) {
          nextEmails[item.role] = item.recoveryEmail || '';
        }
      }
      setDraftIds(nextIds);
      setDraftEmails(nextEmails);
      const nextDrafts: Record<
        string,
        {
          role: UserRole;
          displayName: string;
          loginId: string;
          recoveryEmail: string;
          assignedCounterId: string;
          password: string;
        }
      > = {};
      for (const acc of accounts) {
        nextDrafts[acc.accountId] = {
          role: acc.role,
          displayName: acc.displayName,
          loginId: acc.loginId,
          recoveryEmail: acc.recoveryEmail || '',
          assignedCounterId: acc.assignedCounterId || '',
          password: '',
        };
      }
      setAccDrafts(nextDrafts);
    } finally {
      setLoadingCredentials(false);
    }
  }, [canManageCredentials, hasCredentialSession, fetchRoleCredentials]);

  useEffect(() => {
    if (activeTab === 'credentials' && !canManageCredentials) {
      setActiveTab('config');
      return;
    }
    if (activeTab === 'credentials' && canManageCredentials && hasCredentialSession) {
      void loadCredentials();
    }
  }, [activeTab, canManageCredentials, hasCredentialSession, loadCredentials]);

  if (!currentUser) return null;

  const handleLogoFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setConfigError(null);
    try {
      const dataUrl = await resizeLogoFileToDataUrl(file, 256);
      setEventLogoUrl(dataUrl);
      setLogoPreviewError(false);
    } catch (err) {
      setConfigError(err instanceof Error ? err.message : 'Failed to process selected logo image.');
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setConfigError(null);

    const cleanName = eventName.trim();
    if (!cleanName) {
      setConfigError('Event Title cannot be empty.');
      return;
    }

    const logoValidation = validateEventLogoUrl(eventLogoUrl);
    if (!logoValidation.valid) {
      setConfigError(logoValidation.error || 'Invalid event logo image or URL.');
      return;
    }

    const brandingPatch = {
      eventName: cleanName.slice(0, 150),
      eventSubtitle: (eventSubtitle.trim() || DEFAULT_EVENT_SUBTITLE).slice(0, 100),
      eventDate: (eventDate.trim() || DEFAULT_EVENT_DATE).slice(0, 32),
      eventLogoUrl: eventLogoUrl.trim() || DEFAULT_EVENT_LOGO,
    };

    await updateSettings(
      canEdit
        ? {
            ...brandingPatch,
            staffAllocationQuota: Math.max(Number(staffQuota) || 0, 0),
            cleanerAllocationQuota: Math.max(Number(cleanerQuota) || 0, 0),
            strictDuplicateLock: strictLock,
            allowJudgeAutoVerify: judgeAuto,
            allowGuestAutoVerify: guestAuto,
          }
        : brandingPatch
    );
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 3000);
  };

  const handleCopySql = async () => {
    await navigator.clipboard.writeText(SQL_SNIPPET);
    setCopiedSql(true);
    setTimeout(() => setCopiedSql(false), 2000);
  };

  const handleUnlockOrBootstrap = async (e: React.FormEvent) => {
    e.preventDefault();
    setUnlockLocalError(null);

    const cleanId = unlockId.trim();
    if (cleanId.length < 3) {
      setUnlockLocalError('Super Admin ID must be at least 3 characters.');
      return;
    }
    if (!unlockPassword) {
      setUnlockLocalError('Enter password.');
      return;
    }

    if (needsBootstrap) {
      if (unlockPassword.length < 8) {
        setUnlockLocalError('Password must be at least 8 characters.');
        return;
      }
      if (unlockPassword !== unlockConfirm) {
        setUnlockLocalError('Password and confirmation do not match.');
        return;
      }
    }

    setUnlockBusy(true);
    try {
      const ok = needsBootstrap
        ? await bootstrapSuperAdmin({ loginId: cleanId, password: unlockPassword })
        : await unlockCredentialSession(cleanId, unlockPassword);
      if (ok) {
        setUnlockPassword('');
        setUnlockConfirm('');
      }
    } finally {
      setUnlockBusy(false);
    }
  };

  const handleSaveRoleRow = async (role: UserRole) => {
    const loginId = (draftIds[role] || '').trim();
    const password = draftPasswords[role] || '';
    const isResetEligible = PASSWORD_RESET_ROLES.includes(role);
    const recoveryEmail = isResetEligible ? (draftEmails[role] || '').trim() : undefined;

    if (loginId.length < 3) {
      setRowFeedback((prev) => ({
        ...prev,
        [role]: { ok: false, text: 'Login ID must be at least 3 characters.' },
      }));
      return;
    }
    if (password.length < 8) {
      setRowFeedback((prev) => ({
        ...prev,
        [role]: { ok: false, text: 'Enter a new password (min 8 characters) to update.' },
      }));
      return;
    }

    setSavingRole(role);
    setRowFeedback((prev) => {
      const next = { ...prev };
      delete next[role];
      return next;
    });

    try {
      const result = await saveRoleCredential({
        role,
        loginId,
        password,
        ...(isResetEligible ? { recoveryEmail } : {}),
      });
      if (!result.ok || !result.item) {
        setRowFeedback((prev) => ({
          ...prev,
          [role]: { ok: false, text: result.error || 'Could not update credentials.' },
        }));
        return;
      }
      const savedItem = result.item;
      setCredentialRows((prev) =>
        prev.map((row) => (row.role === role ? savedItem : row))
      );
      if (isResetEligible) {
        setDraftEmails((prev) => ({ ...prev, [role]: savedItem.recoveryEmail || '' }));
      }
      setDraftPasswords((prev) => ({ ...prev, [role]: '' }));
      setRowFeedback((prev) => ({
        ...prev,
        [role]: { ok: true, text: `Saved ID "${savedItem.loginId}" and password.` },
      }));
    } finally {
      setSavingRole(null);
    }
  };

  const handleSaveRecoveryEmail = async (role: UserRole) => {
    if (!PASSWORD_RESET_ROLES.includes(role)) return;
    const recoveryEmail = (draftEmails[role] || '').trim();

    setSavingEmailRole(role);
    setRowFeedback((prev) => {
      const next = { ...prev };
      delete next[role];
      return next;
    });

    try {
      const result = await saveRoleRecoveryEmail({ role, recoveryEmail });
      if (!result.ok || !result.item) {
        setRowFeedback((prev) => ({
          ...prev,
          [role]: { ok: false, text: result.error || 'Could not save recovery Gmail.' },
        }));
        return;
      }
      const savedItem = result.item;
      setCredentialRows((prev) =>
        prev.map((row) => (row.role === role ? savedItem : row))
      );
      setDraftEmails((prev) => ({ ...prev, [role]: savedItem.recoveryEmail || '' }));
      setRowFeedback((prev) => ({
        ...prev,
        [role]: {
          ok: true,
          text: savedItem.recoveryEmail
            ? `Recovery Gmail saved: ${savedItem.recoveryEmail}`
            : 'Recovery Gmail cleared.',
        },
      }));
    } finally {
      setSavingEmailRole(null);
    }
  };

  const rolesList: UserRole[] = CREDENTIAL_ROLES;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
          System Settings, RBAC &amp; PostgreSQL Blueprint
        </h1>
        <p className="text-sm text-slate-600 mt-0.5">
          Configure event quotas, duplicate protection rules, role ID &amp; password access, and
          inspect the PostgreSQL 3NF schema &amp; deployment blueprint.
        </p>
      </div>

      {/* Sub-navigation tabs */}
      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 rounded-md w-fit">
        <button
          type="button"
          onClick={() => setActiveTab('config')}
          className={`px-3 py-1.5 text-xs font-medium rounded cursor-pointer whitespace-nowrap shrink-0 ${
            activeTab === 'config' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
          }`}
        >
          Event Configuration
        </button>
        {canManageCredentials && (
          <button
            type="button"
            onClick={() => setActiveTab('credentials')}
            className={`px-3 py-1.5 text-xs font-medium rounded cursor-pointer whitespace-nowrap shrink-0 ${
              activeTab === 'credentials'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600'
            }`}
          >
            Role Credentials (ID &amp; Pass)
          </button>
        )}
        <button
          type="button"
          onClick={() => setActiveTab('rbac')}
          className={`px-3 py-1.5 text-xs font-medium rounded cursor-pointer whitespace-nowrap shrink-0 ${
            activeTab === 'rbac' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
          }`}
        >
          Role Access Matrix
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('blueprint')}
          className={`px-3 py-1.5 text-xs font-medium rounded cursor-pointer whitespace-nowrap shrink-0 ${
            activeTab === 'blueprint' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
          }`}
        >
          PostgreSQL &amp; Architecture
        </button>
      </div>

      {activeTab === 'config' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
          <div className="lg:col-span-2 bg-white border border-slate-200 rounded-lg p-6">
            <form onSubmit={(e) => void handleSave(e)} className="space-y-4">
              {configError && (
                <div role="alert" className="p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-800">
                  {configError}
                </div>
              )}

              {/* Event Logo Editor */}
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-md space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center gap-4">
                  <div className="w-16 h-16 rounded-md bg-white border border-slate-200 p-1 flex items-center justify-center shrink-0 overflow-hidden">
                    {!logoPreviewError && eventLogoUrl ? (
                      <img
                        src={eventLogoUrl}
                        alt="Event Logo Preview"
                        onError={() => setLogoPreviewError(true)}
                        className="w-full h-full object-contain"
                      />
                    ) : (
                      <span className="text-[11px] font-mono text-slate-400">No Logo</span>
                    )}
                  </div>
                  <div className="flex-1 min-w-0 space-y-2">
                    <p className="text-xs font-semibold text-slate-900">Event Logo</p>
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        ref={logoInputRef}
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/svg+xml"
                        onChange={(e) => void handleLogoFileChange(e)}
                        className="hidden"
                      />
                      {canEditBranding && (
                        <>
                          <button
                            type="button"
                            onClick={() => logoInputRef.current?.click()}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#0A192F] text-white text-xs font-medium rounded-md hover:bg-slate-800 cursor-pointer"
                          >
                            <ImagePlus className="w-3.5 h-3.5" />
                            Upload Logo
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEventLogoUrl(DEFAULT_EVENT_LOGO);
                              setLogoPreviewError(false);
                            }}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 border border-slate-300 bg-white text-slate-700 text-xs font-medium rounded-md hover:bg-slate-100 cursor-pointer"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            Reset Default Logo
                          </button>
                        </>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500">
                      Upload PNG/JPG/WebP/SVG or paste an image URL below. Resized automatically for offline PWA &amp; Firestore sync.
                    </p>
                  </div>
                </div>
                <div>
                  <label
                    htmlFor="set-event-logo-url"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    Logo Image URL or Data URI
                  </label>
                  <input
                    id="set-event-logo-url"
                    type="text"
                    disabled={!canEditBranding}
                    value={eventLogoUrl}
                    onChange={(e) => {
                      setEventLogoUrl(e.target.value);
                      setLogoPreviewError(false);
                    }}
                    placeholder="/assets/aistudio/image_44787da1.png or https://..."
                    className="w-full px-3 py-2 border border-slate-300 rounded-md text-xs font-mono text-slate-800 disabled:bg-slate-100"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="set-event-name"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    Event Title
                  </label>
                  <input
                    id="set-event-name"
                    type="text"
                    disabled={!canEditBranding}
                    maxLength={150}
                    value={eventName}
                    onChange={(e) => setEventName(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm disabled:bg-slate-50"
                  />
                </div>
                <div>
                  <label
                    htmlFor="set-event-subtitle"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    Event Subtitle / Tagline
                  </label>
                  <input
                    id="set-event-subtitle"
                    type="text"
                    disabled={!canEditBranding}
                    maxLength={100}
                    value={eventSubtitle}
                    onChange={(e) => setEventSubtitle(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm disabled:bg-slate-50"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="set-event-date"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    Event Date
                  </label>
                  <input
                    id="set-event-date"
                    type="date"
                    disabled={!canEditBranding}
                    value={eventDate}
                    onChange={(e) => setEventDate(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm font-mono bg-white text-slate-800 disabled:bg-slate-50"
                  />
                </div>
                <div>
                  <label
                    htmlFor="set-timezone"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    Active Time Zone
                  </label>
                  <input
                    id="set-timezone"
                    type="text"
                    disabled
                    value={BDT_TIME_ZONE_LABEL}
                    className="w-full px-3 py-2 border border-slate-200 rounded-md text-sm font-mono bg-slate-50 text-emerald-800 font-medium"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="set-staff-q"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    Independent Staff Meal Quota
                  </label>
                  <input
                    id="set-staff-q"
                    type="number"
                    disabled={!canEdit}
                    value={staffQuota}
                    onChange={(e) => setStaffQuota(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm font-mono tabular-nums disabled:bg-slate-50"
                  />
                </div>
                <div>
                  <label
                    htmlFor="set-cleaner-q"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    Independent Cleaner Meal Quota
                  </label>
                  <input
                    id="set-cleaner-q"
                    type="number"
                    disabled={!canEdit}
                    value={cleanerQuota}
                    onChange={(e) => setCleanerQuota(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm font-mono tabular-nums disabled:bg-slate-50"
                  />
                </div>
              </div>

              <div className="space-y-2.5 pt-2">
                <label className="flex items-center gap-2.5 text-sm text-slate-800">
                  <input
                    type="checkbox"
                    disabled={!canEdit}
                    checked={strictLock}
                    onChange={(e) => setStrictLock(e.target.checked)}
                    className="rounded border-slate-300 text-emerald-700"
                  />
                  Enforce Strict Single-Use Duplicate Token Lock
                </label>
                <label className="flex items-center gap-2.5 text-sm text-slate-800">
                  <input
                    type="checkbox"
                    disabled={!canEdit}
                    checked={judgeAuto}
                    onChange={(e) => setJudgeAuto(e.target.checked)}
                    className="rounded border-slate-300 text-emerald-700"
                  />
                  Allow Judge Name-Search Internal QR Auto-Verification
                </label>
                <label className="flex items-center gap-2.5 text-sm text-slate-800">
                  <input
                    type="checkbox"
                    disabled={!canEdit}
                    checked={guestAuto}
                    onChange={(e) => setGuestAuto(e.target.checked)}
                    className="rounded border-slate-300 text-emerald-700"
                  />
                  Allow VIP / Special / Chief Guest Name-Search Auto-Verification
                </label>
              </div>

              <div className="pt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  {canEditBranding && (
                    <button
                      type="submit"
                      className="inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-700 text-white text-xs font-medium rounded-md hover:bg-emerald-800 cursor-pointer whitespace-nowrap"
                    >
                      <Save className="w-3.5 h-3.5" />
                      Save Configuration
                    </button>
                  )}
                  {savedNotice && (
                    <span className="text-xs font-medium text-emerald-700">
                      Configuration saved.
                    </span>
                  )}
                </div>

                {canManageCredentials && (
                  <button
                    type="button"
                    onClick={resetDemoData}
                    className="inline-flex items-center gap-1.5 px-3 py-2 border border-slate-300 text-slate-700 text-xs font-medium rounded-md hover:bg-slate-50 cursor-pointer whitespace-nowrap"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Reset Seed Dataset
                  </button>
                )}
              </div>
            </form>
          </div>

          {/* Offline Access & PWA Capabilities Card */}
          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <div className="flex items-center gap-2">
              <HardDrive className="w-4 h-4 text-emerald-700 shrink-0" />
              <h2 className="text-sm font-bold text-slate-900">Offline Access &amp; PWA Status</h2>
            </div>

            <div className="space-y-2.5 text-xs">
              <div className="flex items-center justify-between p-2.5 bg-slate-50 border border-slate-200 rounded-md">
                <span className="text-slate-600">Network State</span>
                <span
                  className={`inline-flex items-center gap-1 font-semibold ${
                    isOnline ? 'text-emerald-700' : 'text-amber-700'
                  }`}
                >
                  {isOnline ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
                  {isOnline ? 'Online' : 'Offline Mode'}
                </span>
              </div>

              <div className="flex items-center justify-between p-2.5 bg-slate-50 border border-slate-200 rounded-md">
                <span className="text-slate-600">Service Worker Cache</span>
                <span className="font-mono font-medium text-slate-900">
                  {offlineReady || swRegistered ? 'Active' : 'Initializing'}
                </span>
              </div>

              <div className="flex items-center justify-between p-2.5 bg-slate-50 border border-slate-200 rounded-md">
                <span className="text-slate-600">Firestore IndexedDB</span>
                <span className="font-mono font-medium text-slate-900">
                  {isFirestoreOfflinePersistenceEnabled ? 'Persistent' : 'Local Fallback'}
                </span>
              </div>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed">
              QR scanning, token lookup, duplicate prevention, and event branding updates continue
              working without internet and sync automatically once connectivity returns.
            </p>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <PWAInstallButton />
              {needRefresh && (
                <button
                  type="button"
                  onClick={() => void triggerSwUpdate()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 bg-[#0A192F] text-white text-xs font-medium rounded-md hover:bg-slate-800 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Apply Cached Update
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {activeTab === 'credentials' && canManageCredentials && (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-emerald-700" />
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Role Access Control (ID &amp; Password Management)
                </h2>
                <p className="text-xs text-slate-600 mt-0.5">
                  Assign unique Operator IDs and passwords for Super Admin, Admin, and Event Manager
                  (with multiple named accounts per role).
                </p>
              </div>
            </div>
            {hasCredentialSession && (
              <div className="flex flex-wrap items-center gap-2">
                {!confirmResetOpen ? (
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmResetOpen(true);
                      setResetFeedback(null);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-red-300 bg-red-50 rounded-md text-xs font-medium text-red-800 hover:bg-red-100 cursor-pointer whitespace-nowrap"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Reset All Credentials
                  </button>
                ) : (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={resettingAll}
                      onClick={async () => {
                        setResettingAll(true);
                        try {
                          const res = await resetAllRoleCredentials();
                          if (res.ok) {
                            setConfirmResetOpen(false);
                            setDraftPasswords({});
                            setRowFeedback({});
                            setResetFeedback({
                              ok: true,
                              text: 'All role credentials cleared. Assign new IDs & passwords below or sign out for first-run setup.',
                            });
                            await loadCredentials();
                          } else {
                            setResetFeedback({
                              ok: false,
                              text: res.error || 'Failed to reset credentials.',
                            });
                          }
                        } finally {
                          setResettingAll(false);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-red-700 text-white rounded-md text-xs font-medium hover:bg-red-800 disabled:opacity-60 cursor-pointer whitespace-nowrap"
                    >
                      {resettingAll ? 'Resetting...' : 'Confirm Reset All'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmResetOpen(false)}
                      className="px-2.5 py-1.5 border border-slate-300 rounded-md text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
                    >
                      Cancel
                    </button>
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => void loadCredentials()}
                  disabled={loadingCredentials}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-300 rounded-md text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Refresh
                </button>
              </div>
            )}
          </div>

          {resetFeedback && (
            <div
              role="status"
              className={`mx-5 mt-4 p-3 rounded-md border text-xs ${
                resetFeedback.ok
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-red-50 border-red-200 text-red-800'
              }`}
            >
              {resetFeedback.text}
            </div>
          )}

          {!hasCredentialSession ? (
            <div className="p-6 max-w-lg">
              <div className="flex items-start gap-2.5 mb-4 text-xs text-slate-700 leading-relaxed">
                <Lock className="w-4 h-4 text-slate-700 shrink-0 mt-0.5" />
                <span>
                  {needsBootstrap
                    ? 'Initialize a Super Admin ID and password first to enable credential management for Admin and Event Manager accounts.'
                    : 'Verify your Super Admin ID and password — or use your signed-in Google Super Admin account — to view, reset, or rotate role credentials.'}
                </span>
              </div>

              {isFirebaseMode && (
                <div className="mb-5">
                  <button
                    type="button"
                    disabled={unlockBusy}
                    onClick={async () => {
                      setUnlockBusy(true);
                      setUnlockLocalError(null);
                      try {
                        await unlockWithFirebaseGoogle();
                      } finally {
                        setUnlockBusy(false);
                      }
                    }}
                    className="inline-flex items-center gap-2 px-4 py-2 bg-[#0A192F] text-white text-xs font-medium rounded-md hover:bg-slate-800 disabled:opacity-60 cursor-pointer whitespace-nowrap"
                  >
                    <KeyRound className="w-3.5 h-3.5 text-emerald-400" />
                    Unlock with Signed-In Google Super Admin
                  </button>
                </div>
              )}

              {(unlockLocalError || authError) && (
                <div
                  role="alert"
                  className="mb-4 p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-800"
                >
                  {unlockLocalError || authError}
                </div>
              )}

              <form onSubmit={(e) => void handleUnlockOrBootstrap(e)} className="space-y-3.5">
                <div>
                  <label
                    htmlFor="unlock-sa-id"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    Super Admin ID
                  </label>
                  <input
                    id="unlock-sa-id"
                    type="text"
                    value={unlockId}
                    onChange={(e) => {
                      setUnlockId(e.target.value);
                      setUnlockLocalError(null);
                    }}
                    className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm font-mono"
                  />
                </div>
                <div>
                  <label
                    htmlFor="unlock-sa-pw"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    {needsBootstrap ? 'New Super Admin Password (min 8 chars)' : 'Password'}
                  </label>
                  <div className="relative">
                    <input
                      id="unlock-sa-pw"
                      type={unlockShowPw ? 'text' : 'password'}
                      value={unlockPassword}
                      onChange={(e) => {
                        setUnlockPassword(e.target.value);
                        setUnlockLocalError(null);
                      }}
                      className="w-full pl-3 pr-10 py-2 border border-slate-300 rounded-md text-sm"
                    />
                    <button
                      type="button"
                      onClick={() => setUnlockShowPw((prev) => !prev)}
                      aria-label={unlockShowPw ? 'Hide password' : 'Show password'}
                      className="absolute inset-y-0 right-0 px-3 flex items-center text-slate-500 hover:text-slate-700 cursor-pointer"
                    >
                      {unlockShowPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
                {needsBootstrap && (
                  <div>
                    <label
                      htmlFor="unlock-sa-confirm"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Confirm Password
                    </label>
                    <input
                      id="unlock-sa-confirm"
                      type={unlockShowPw ? 'text' : 'password'}
                      value={unlockConfirm}
                      onChange={(e) => {
                        setUnlockConfirm(e.target.value);
                        setUnlockLocalError(null);
                      }}
                      className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm"
                    />
                  </div>
                )}
                <button
                  type="submit"
                  disabled={unlockBusy}
                  className="inline-flex items-center gap-2 px-4 py-2 bg-emerald-700 text-white text-xs font-medium rounded-md hover:bg-emerald-800 disabled:opacity-60 cursor-pointer whitespace-nowrap"
                >
                  {unlockBusy
                    ? 'Verifying...'
                    : needsBootstrap
                    ? 'Initialize Super Admin'
                    : 'Unlock Role Credentials'}
                </button>
              </form>
            </div>
          ) : loadingCredentials && credentialRows.length === 0 ? (
            <div className="p-6 text-xs text-slate-600">Loading role credential status...</div>
          ) : (
            <div className="overflow-x-auto">
              {/* Live Gmail Password Reset Delivery Banner */}
              <div
                className={`mx-5 mt-4 mb-3 p-3.5 rounded-md border text-xs flex flex-wrap items-center justify-between gap-3 ${
                  gmailSmtpReady
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : 'bg-amber-50 border-amber-200 text-amber-900'
                }`}
              >
                <div className="flex items-start gap-2.5">
                  <Mail className="w-4 h-4 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-semibold">
                      Live Gmail Forgot-Password Delivery:{' '}
                      {gmailSmtpReady ? 'Active' : 'Not Configured'}
                    </p>
                    <p className="mt-0.5 leading-relaxed">
                      {gmailSmtpReady
                        ? `Password reset links for Super Admin & Admin accounts are dispatched live via Gmail SMTP (${gmailSenderAddress || 'configured sender'}).`
                        : 'Set GMAIL_USER and GMAIL_APP_PASSWORD (16-char Gmail App Password) in your Environment Secrets to send live password reset emails.'}
                    </p>
                  </div>
                </div>
                <span className="font-mono text-[11px] font-medium px-2 py-1 rounded bg-white/80 border border-current/15 whitespace-nowrap">
                  SA &amp; Admin Only
                </span>
              </div>

              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <th className="py-3 px-4">Role &amp; Operator Profile</th>
                    <th className="py-3 px-4">Access Status</th>
                    <th className="py-3 px-4">Login ID</th>
                    <th className="py-3 px-4">Recovery Gmail (SA &amp; Admin Only)</th>
                    <th className="py-3 px-4">Set / Rotate Password</th>
                    <th className="py-3 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {credentialRows.map((row) => {
                    const isEnv = row.source === 'env';
                    const isRevealed = Boolean(revealedRows[row.role]);
                    const isResetEligible = PASSWORD_RESET_ROLES.includes(row.role);
                    const fb = rowFeedback[row.role];
                    return (
                      <tr key={row.role} className="align-top">
                        <td className="py-3 px-4">
                          <div className="font-semibold text-slate-900">{row.role}</div>
                          <div className="text-slate-500 mt-0.5">{row.displayName}</div>
                        </td>
                        <td className="py-3 px-4">
                          <div
                            className={`font-medium ${
                              row.configured ? 'text-emerald-700' : 'text-amber-700'
                            }`}
                          >
                            {isEnv
                              ? 'Active (Env Secret · Editable)'
                              : row.configured
                              ? 'Configured (Active)'
                              : 'Locked (No Password)'}
                          </div>
                          {row.updatedAt && (
                            <div className="text-slate-500 font-mono tabular-nums mt-0.5">
                              {formatBdtDate(row.updatedAt)}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4">
                          <input
                            type="text"
                            aria-label={`${row.role} Login ID`}
                            value={draftIds[row.role] ?? row.loginId}
                            onChange={(e) =>
                              setDraftIds((prev) => ({ ...prev, [row.role]: e.target.value }))
                            }
                            className="w-36 px-2.5 py-1.5 border border-slate-300 rounded text-xs font-mono text-slate-900"
                          />
                        </td>
                        <td className="py-3 px-4">
                          {isResetEligible ? (
                            <div className="flex items-center gap-1.5">
                              <input
                                type="email"
                                aria-label={`${row.role} Recovery Gmail`}
                                value={draftEmails[row.role] ?? row.recoveryEmail ?? ''}
                                onChange={(e) =>
                                  setDraftEmails((prev) => ({
                                    ...prev,
                                    [row.role]: e.target.value,
                                  }))
                                }
                                placeholder="admin@gmail.com"
                                className="w-52 px-2.5 py-1.5 border border-slate-300 rounded text-xs text-slate-900"
                              />
                              <button
                                type="button"
                                aria-label={`Save ${row.role} Recovery Gmail`}
                                disabled={savingEmailRole === row.role}
                                onClick={() => void handleSaveRecoveryEmail(row.role)}
                                className="px-2 py-1.5 border border-slate-300 bg-white text-slate-700 text-[11px] font-medium rounded hover:bg-slate-50 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                              >
                                {savingEmailRole === row.role ? 'Saving...' : 'Save Email'}
                              </button>
                            </div>
                          ) : (
                            <span className="inline-block py-1.5 text-[11px] text-slate-400">
                              Not available (SA &amp; Admin only)
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4">
                          <div className="relative w-44">
                            <input
                              type={isRevealed ? 'text' : 'password'}
                              aria-label={`${row.role} New Password`}
                              value={draftPasswords[row.role] ?? ''}
                              onChange={(e) =>
                                setDraftPasswords((prev) => ({
                                  ...prev,
                                  [row.role]: e.target.value,
                                }))
                              }
                              placeholder="Min 8 characters"
                              className="w-full pl-2.5 pr-8 py-1.5 border border-slate-300 rounded text-xs text-slate-900"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                setRevealedRows((prev) => ({
                                  ...prev,
                                  [row.role]: !prev[row.role],
                                }))
                              }
                              aria-label={isRevealed ? 'Hide password' : 'Show password'}
                              className="absolute inset-y-0 right-0 px-2 flex items-center text-slate-500 hover:text-slate-700 cursor-pointer"
                            >
                              {isRevealed ? (
                                <EyeOff className="w-3.5 h-3.5" />
                              ) : (
                                <Eye className="w-3.5 h-3.5" />
                              )}
                            </button>
                          </div>
                          {fb && (
                            <p
                              className={`mt-1 text-xs ${
                                fb.ok ? 'text-emerald-700' : 'text-red-700'
                              }`}
                            >
                              {fb.text}
                            </p>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            disabled={savingRole === row.role}
                            onClick={() => void handleSaveRoleRow(row.role)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#0A192F] text-white text-xs font-medium rounded hover:bg-slate-800 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                          >
                            <Save className="w-3.5 h-3.5" />
                            {savingRole === row.role ? 'Saving...' : 'Save ID & Pass'}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 text-xs text-slate-600">
                Passwords are stored as salted scrypt hashes on the server. Recovery Gmail reset is
                restricted exclusively to Super Admin and Admin accounts.
              </div>

              {/* Additional Per-Role Operator Accounts (Multiple Staffs, Event Managers, etc.) */}
              <div className="border-t border-slate-200 px-5 py-5 space-y-5">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                    <UserPlus className="w-4 h-4 text-emerald-700" />
                    Multiple Super Admin, Admin &amp; Event Manager Accounts
                  </h3>
                  <p className="text-xs text-slate-600 mt-0.5">
                    Add multiple operators under Super Admin, Admin, or Event Manager. Each person
                    must have a unique Operator Name and unique Login ID.
                  </p>
                </div>

                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    setNewAccFeedback(null);
                    setNewAccBusy(true);
                    try {
                      const canHaveEmail = PASSWORD_RESET_ROLES.includes(newAccRole);
                      const res = await createOperatorAccount({
                        role: newAccRole,
                        displayName: newAccName,
                        loginId: newAccLoginId,
                        password: newAccPassword,
                        ...(canHaveEmail && newAccEmail.trim()
                          ? { recoveryEmail: newAccEmail.trim() }
                          : {}),
                        assignedCounterId: newAccCounterId || undefined,
                      });
                      if (!res.ok || !res.account) {
                        setNewAccFeedback({
                          ok: false,
                          text: res.error || 'Could not create account.',
                        });
                        return;
                      }
                      const created = res.account;
                      setNewAccName('');
                      setNewAccLoginId('');
                      setNewAccEmail('');
                      setNewAccPassword('');
                      setNewAccFeedback({
                        ok: true,
                        text: `Added ${created.role} login "${created.loginId}" for ${created.displayName}.`,
                      });
                      await loadCredentials();
                    } finally {
                      setNewAccBusy(false);
                    }
                  }}
                  className="grid grid-cols-1 md:grid-cols-7 gap-3 items-end bg-slate-50 border border-slate-200 rounded-md p-4"
                >
                  <div>
                    <label htmlFor="new-acc-role" className="block text-xs font-medium text-slate-700 mb-1">
                      Role
                    </label>
                    <select
                      id="new-acc-role"
                      value={newAccRole}
                      onChange={(e) => {
                        const nextRole = e.target.value as UserRole;
                        setNewAccRole(nextRole);
                        if (!PASSWORD_RESET_ROLES.includes(nextRole)) {
                          setNewAccEmail('');
                        }
                      }}
                      className="w-full px-2.5 py-2 bg-white border border-slate-300 rounded text-xs text-slate-900"
                    >
                      {rolesList.map((r) => (
                        <option key={r} value={r}>
                          {r}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="new-acc-name" className="block text-xs font-medium text-slate-700 mb-1">
                      Full Name *
                    </label>
                    <input
                      id="new-acc-name"
                      type="text"
                      required
                      value={newAccName}
                      onChange={(e) => {
                        setNewAccName(e.target.value);
                        if (newAccFeedback) setNewAccFeedback(null);
                      }}
                      placeholder="e.g. Md. Hasan Ali"
                      className="w-full px-2.5 py-2 bg-white border border-slate-300 rounded text-xs text-slate-900"
                    />
                  </div>
                  <div>
                    <label htmlFor="new-acc-id" className="block text-xs font-medium text-slate-700 mb-1">
                      Login ID *
                    </label>
                    <input
                      id="new-acc-id"
                      type="text"
                      required
                      value={newAccLoginId}
                      onChange={(e) => {
                        setNewAccLoginId(e.target.value);
                        if (newAccFeedback) setNewAccFeedback(null);
                      }}
                      placeholder="BAUST-MGR-02"
                      className="w-full px-2.5 py-2 bg-white border border-slate-300 rounded text-xs font-mono text-slate-900"
                    />
                  </div>
                  <div>
                    <label htmlFor="new-acc-email" className="block text-xs font-medium text-slate-700 mb-1">
                      Recovery Gmail {PASSWORD_RESET_ROLES.includes(newAccRole) ? '' : '(SA/Admin)'}
                    </label>
                    <input
                      id="new-acc-email"
                      type="email"
                      disabled={!PASSWORD_RESET_ROLES.includes(newAccRole)}
                      value={newAccEmail}
                      onChange={(e) => {
                        setNewAccEmail(e.target.value);
                        if (newAccFeedback) setNewAccFeedback(null);
                      }}
                      placeholder={
                        PASSWORD_RESET_ROLES.includes(newAccRole)
                          ? 'admin@gmail.com'
                          : 'N/A (Event Manager)'
                      }
                      className="w-full px-2.5 py-2 bg-white border border-slate-300 rounded text-xs text-slate-900 disabled:bg-slate-100 disabled:text-slate-400"
                    />
                  </div>
                  <div>
                    <label htmlFor="new-acc-ctr" className="block text-xs font-medium text-slate-700 mb-1">
                      Counter
                    </label>
                    <select
                      id="new-acc-ctr"
                      value={newAccCounterId}
                      onChange={(e) => setNewAccCounterId(e.target.value)}
                      className="w-full px-2.5 py-2 bg-white border border-slate-300 rounded text-xs text-slate-900"
                    >
                      <option value="">Default Counter</option>
                      {counters.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.code} · {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="new-acc-pw" className="block text-xs font-medium text-slate-700 mb-1">
                      Password *
                    </label>
                    <div className="relative">
                      <input
                        id="new-acc-pw"
                        type={newAccShowPw ? 'text' : 'password'}
                        required
                        value={newAccPassword}
                        onChange={(e) => setNewAccPassword(e.target.value)}
                        placeholder="Min 8 chars"
                        className="w-full pl-2.5 pr-8 py-2 bg-white border border-slate-300 rounded text-xs text-slate-900"
                      />
                      <button
                        type="button"
                        onClick={() => setNewAccShowPw((p) => !p)}
                        aria-label={newAccShowPw ? 'Hide new account password' : 'Show new account password'}
                        className="absolute inset-y-0 right-0 px-2 flex items-center text-slate-500 cursor-pointer"
                      >
                        {newAccShowPw ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  </div>
                  <div>
                    <button
                      type="submit"
                      disabled={newAccBusy}
                      className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 bg-emerald-700 text-white text-xs font-medium rounded hover:bg-emerald-800 disabled:opacity-60 cursor-pointer whitespace-nowrap"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      {newAccBusy ? 'Adding...' : 'Add Account'}
                    </button>
                  </div>
                </form>

                {newAccFeedback && (
                  <p
                    role="status"
                    className={`text-xs ${newAccFeedback.ok ? 'text-emerald-700' : 'text-red-700'}`}
                  >
                    {newAccFeedback.text}
                  </p>
                )}

                {extraAccounts.length > 0 ? (
                  <div className="overflow-x-auto border border-slate-200 rounded-md">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                          <th className="py-2.5 px-3">Role</th>
                          <th className="py-2.5 px-3">Full Name</th>
                          <th className="py-2.5 px-3">Login ID</th>
                          <th className="py-2.5 px-3">Recovery Gmail</th>
                          <th className="py-2.5 px-3">Assigned Counter</th>
                          <th className="py-2.5 px-3">New Password (Optional)</th>
                          <th className="py-2.5 px-3 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {extraAccounts.map((acc) => {
                          const draft = accDrafts[acc.accountId] || {
                            role: acc.role,
                            displayName: acc.displayName,
                            loginId: acc.loginId,
                            recoveryEmail: acc.recoveryEmail || '',
                            assignedCounterId: acc.assignedCounterId || '',
                            password: '',
                          };
                          const canHaveEmail = PASSWORD_RESET_ROLES.includes(draft.role);
                          const fb = accFeedback[acc.accountId];
                          const isBusy = accBusyId === acc.accountId;
                          return (
                            <tr key={acc.accountId} className="align-top">
                              <td className="py-2.5 px-3">
                                <select
                                  aria-label={`Role for ${acc.loginId}`}
                                  value={draft.role}
                                  onChange={(e) => {
                                    const nextRole = e.target.value as UserRole;
                                    setAccDrafts((prev) => ({
                                      ...prev,
                                      [acc.accountId]: {
                                        ...draft,
                                        role: nextRole,
                                        recoveryEmail: PASSWORD_RESET_ROLES.includes(nextRole)
                                          ? draft.recoveryEmail
                                          : '',
                                      },
                                    }));
                                  }}
                                  className="px-2 py-1.5 border border-slate-300 rounded text-xs bg-white"
                                >
                                  {rolesList.map((r) => (
                                    <option key={r} value={r}>
                                      {r}
                                    </option>
                                  ))}
                                </select>
                              </td>
                              <td className="py-2.5 px-3">
                                <input
                                  type="text"
                                  aria-label={`Name for ${acc.loginId}`}
                                  value={draft.displayName}
                                  onChange={(e) =>
                                    setAccDrafts((prev) => ({
                                      ...prev,
                                      [acc.accountId]: { ...draft, displayName: e.target.value },
                                    }))
                                  }
                                  className="w-36 px-2 py-1.5 border border-slate-300 rounded text-xs"
                                />
                              </td>
                              <td className="py-2.5 px-3">
                                <input
                                  type="text"
                                  aria-label={`Login ID for ${acc.accountId}`}
                                  value={draft.loginId}
                                  onChange={(e) =>
                                    setAccDrafts((prev) => ({
                                      ...prev,
                                      [acc.accountId]: { ...draft, loginId: e.target.value },
                                    }))
                                  }
                                  className="w-32 px-2 py-1.5 border border-slate-300 rounded text-xs font-mono"
                                />
                              </td>
                              <td className="py-2.5 px-3">
                                {canHaveEmail ? (
                                  <input
                                    type="email"
                                    aria-label={`Recovery Gmail for ${acc.loginId}`}
                                    value={draft.recoveryEmail}
                                    onChange={(e) =>
                                      setAccDrafts((prev) => ({
                                        ...prev,
                                        [acc.accountId]: {
                                          ...draft,
                                          recoveryEmail: e.target.value,
                                        },
                                      }))
                                    }
                                    placeholder="admin@gmail.com"
                                    className="w-40 px-2 py-1.5 border border-slate-300 rounded text-xs"
                                  />
                                ) : (
                                  <span className="inline-block py-1.5 text-[11px] text-slate-400">
                                    N/A (Event Manager)
                                  </span>
                                )}
                              </td>
                              <td className="py-2.5 px-3">
                                <select
                                  aria-label={`Counter for ${acc.loginId}`}
                                  value={draft.assignedCounterId}
                                  onChange={(e) =>
                                    setAccDrafts((prev) => ({
                                      ...prev,
                                      [acc.accountId]: {
                                        ...draft,
                                        assignedCounterId: e.target.value,
                                      },
                                    }))
                                  }
                                  className="px-2 py-1.5 border border-slate-300 rounded text-xs bg-white"
                                >
                                  <option value="">Default Counter</option>
                                  {counters.map((c) => (
                                    <option key={c.id} value={c.id}>
                                      {c.code}
                                    </option>
                                  ))}
                                </select>
                              </td>
                              <td className="py-2.5 px-3">
                                <input
                                  type="password"
                                  aria-label={`New password for ${acc.loginId}`}
                                  value={draft.password}
                                  onChange={(e) =>
                                    setAccDrafts((prev) => ({
                                      ...prev,
                                      [acc.accountId]: { ...draft, password: e.target.value },
                                    }))
                                  }
                                  placeholder="Leave blank to keep"
                                  className="w-36 px-2 py-1.5 border border-slate-300 rounded text-xs"
                                />
                                {fb && (
                                  <p
                                    className={`mt-1 text-xs ${
                                      fb.ok ? 'text-emerald-700' : 'text-red-700'
                                    }`}
                                  >
                                    {fb.text}
                                  </p>
                                )}
                              </td>
                              <td className="py-2.5 px-3 text-right whitespace-nowrap">
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={async () => {
                                      setAccBusyId(acc.accountId);
                                      try {
                                        const res = await updateOperatorAccount({
                                          accountId: acc.accountId,
                                          role: draft.role,
                                          displayName: draft.displayName,
                                          loginId: draft.loginId,
                                          password: draft.password || undefined,
                                          ...(canHaveEmail
                                            ? { recoveryEmail: draft.recoveryEmail.trim() }
                                            : {}),
                                          assignedCounterId: draft.assignedCounterId || undefined,
                                        });
                                        if (!res.ok || !res.account) {
                                          setAccFeedback((p) => ({
                                            ...p,
                                            [acc.accountId]: {
                                              ok: false,
                                              text: res.error || 'Update failed.',
                                            },
                                          }));
                                          return;
                                        }
                                        setAccFeedback((p) => ({
                                          ...p,
                                          [acc.accountId]: { ok: true, text: 'Updated.' },
                                        }));
                                        await loadCredentials();
                                      } finally {
                                        setAccBusyId(null);
                                      }
                                    }}
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-[#0A192F] text-white text-xs font-medium rounded hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                                  >
                                    <Save className="w-3 h-3" />
                                    Update
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    aria-label={`Delete account ${acc.loginId}`}
                                    onClick={async () => {
                                      setAccBusyId(acc.accountId);
                                      try {
                                        const res = await deleteOperatorAccount(acc.accountId);
                                        if (res.ok) {
                                          await loadCredentials();
                                        }
                                      } finally {
                                        setAccBusyId(null);
                                      }
                                    }}
                                    className="inline-flex items-center gap-1 px-2 py-1.5 border border-red-200 bg-red-50 text-red-700 text-xs font-medium rounded hover:bg-red-100 disabled:opacity-50 cursor-pointer"
                                  >
                                    <Trash2 className="w-3 h-3" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="text-xs text-slate-500">
                    No additional accounts added yet. Use the form above to add multiple Super
                    Admin, Admin, or Event Manager logins.
                  </p>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {activeTab === 'rbac' && (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center gap-2">
            <Shield className="w-4 h-4 text-emerald-700" />
            <h2 className="text-base font-semibold text-slate-900">
              Role-Based Access Control (Super Admin, Admin &amp; Event Manager)
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <th className="py-3 px-4">Role</th>
                  <th className="py-3 px-4">QR Scan</th>
                  <th className="py-3 px-4">Judge/Guest Auto-Verify</th>
                  <th className="py-3 px-4">Manage Roster</th>
                  <th className="py-3 px-4">Bulk Upload</th>
                  <th className="py-3 px-4">Reports</th>
                  <th className="py-3 px-4">Audit Logs</th>
                  <th className="py-3 px-4">Settings</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {rolesList.map((role) => {
                  const p = ROLE_PERMISSIONS[role];
                  const mark = (v: boolean) => (v ? 'Allowed' : 'Restricted');
                  return (
                    <tr key={role}>
                      <td className="py-3 px-4 font-semibold text-slate-900">{role}</td>
                      <td className="py-3 px-4 font-mono">{mark(p.canScanQR)}</td>
                      <td className="py-3 px-4 font-mono">{mark(p.canAutoVerifyJudgeGuest)}</td>
                      <td className="py-3 px-4 font-mono">{mark(p.canManagePeople)}</td>
                      <td className="py-3 px-4 font-mono">{mark(p.canBulkUpload)}</td>
                      <td className="py-3 px-4 font-mono">{mark(p.canExportReports)}</td>
                      <td className="py-3 px-4 font-mono">{mark(p.canViewAuditLogs)}</td>
                      <td className="py-3 px-4 font-mono">{mark(p.canEditSettings)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeTab === 'blueprint' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Database className="w-4 h-4 text-[#0A192F]" />
                <h2 className="text-base font-semibold text-slate-900">
                  PostgreSQL 3NF DDL &amp; Locking Blueprint
                </h2>
              </div>
              <button
                type="button"
                onClick={() => void handleCopySql()}
                className="inline-flex items-center gap-1 px-2.5 py-1 border border-slate-300 rounded text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
              >
                {copiedSql ? (
                  <Check className="w-3.5 h-3.5 text-emerald-700" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                {copiedSql ? 'Copied' : 'Copy SQL'}
              </button>
            </div>
            <pre className="bg-slate-950 text-slate-100 p-4 rounded-md text-xs font-mono overflow-x-auto leading-relaxed">
              {SQL_SNIPPET}
            </pre>
            <p className="text-xs text-slate-600 leading-relaxed">
              Full normalized DDL, analytical views, triggers, stored procedures, Docker Compose,
              Nginx rate-limiting configuration, and SRS diagrams are included in{' '}
              <code className="font-mono text-slate-900">/database/</code>,{' '}
              <code className="font-mono text-slate-900">/docker/</code>, and{' '}
              <code className="font-mono text-slate-900">/docs/</code>.
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <h2 className="text-base font-semibold text-slate-900">
              System Architecture &amp; Security Controls
            </h2>
            <div className="space-y-3 text-xs text-slate-700 leading-relaxed">
              <div className="p-3 bg-slate-50 border border-slate-200 rounded">
                <p className="font-semibold text-slate-900">1. Atomic Concurrency Lock</p>
                <p className="mt-1">
                  Every QR scan executes inside a database transaction (
                  <code className="font-mono">runTransaction</code> in Firestore /{' '}
                  <code className="font-mono">SELECT ... FOR UPDATE</code> in PostgreSQL) verifying{' '}
                  <code className="font-mono">status === &apos;Pending&apos;</code> before committing{' '}
                  <code className="font-mono">Collected</code>.
                </p>
              </div>
              <div className="p-3 bg-slate-50 border border-slate-200 rounded">
                <p className="font-semibold text-slate-900">2. Hardened Security Rules</p>
                <p className="mt-1">
                  Strict schema validation, terminal state locking, PII isolation on{' '}
                  <code className="font-mono">/users</code>, and immutable append-only{' '}
                  <code className="font-mono">/auditLogs</code> and{' '}
                  <code className="font-mono">/collections</code>.
                </p>
              </div>
              <div className="p-3 bg-slate-50 border border-slate-200 rounded">
                <p className="font-semibold text-slate-900">3. Ubuntu + Docker + Nginx Stack</p>
                <p className="mt-1">
                  Nginx TLS reverse proxy with 30 req/s burst rate limiting on scan endpoints,
                  CSP/XSS headers, and hourly compressed <code className="font-mono">pg_dump</code>{' '}
                  backups.
                </p>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
