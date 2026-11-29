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
  RefreshCw,
  UserPlus,
  Trash2,
  ImagePlus,
  Wifi,
  WifiOff,
  HardDrive,
  Mail,
} from 'lucide-react';
import { useFest } from '../context/FestContext';
import {
  ALL_USER_ROLES,
  AuthorizedUserInvite,
  ROLE_PERMISSIONS,
  UserProfile,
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
    fetchStaffDirectory,
    registerStaffUser,
    updateStaffUser,
    removeStaffUser,
    sendPasswordReset,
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

  // Authorized Staff & Role Access Directory (Super Admin only)
  const [directoryUsers, setDirectoryUsers] = useState<UserProfile[]>([]);
  const [directoryInvites, setDirectoryInvites] = useState<AuthorizedUserInvite[]>([]);
  const [loadingDirectory, setLoadingDirectory] = useState(false);
  const [directoryError, setDirectoryError] = useState<string | null>(null);

  const [newUserRole, setNewUserRole] = useState<UserRole>('Counter Operator');
  const [newUserName, setNewUserName] = useState('');
  const [newUserEmail, setNewUserEmail] = useState('');
  const [newUserCounterId, setNewUserCounterId] = useState('');
  const [newUserPassword, setNewUserPassword] = useState('');
  const [newUserShowPw, setNewUserShowPw] = useState(false);
  const [newUserBusy, setNewUserBusy] = useState(false);
  const [newUserFeedback, setNewUserFeedback] = useState<{ ok: boolean; text: string } | null>(
    null
  );

  const [userDrafts, setUserDrafts] = useState<
    Record<
      string,
      {
        displayName: string;
        role: UserRole;
        assignedCounterId: string;
        isActive: boolean;
      }
    >
  >({});
  const [inviteDrafts, setInviteDrafts] = useState<
    Record<
      string,
      {
        displayName: string;
        role: UserRole;
        assignedCounterId: string;
        isActive: boolean;
      }
    >
  >({});
  const [rowBusyKey, setRowBusyKey] = useState<string | null>(null);
  const [rowFeedback, setRowFeedback] = useState<
    Record<string, { ok: boolean; text: string }>
  >({});

  const canManageCredentials = currentUser?.role === 'Super Admin';
  const canEdit = currentUser?.role === 'Super Admin' || currentUser?.role === 'Admin';
  const canEditBranding = canEdit || currentUser?.role === 'Event Manager';

  const loadDirectory = useCallback(async () => {
    if (!canManageCredentials) return;
    setLoadingDirectory(true);
    setDirectoryError(null);
    try {
      const res = await fetchStaffDirectory();
      if (res.error) {
        setDirectoryError(res.error);
      }
      setDirectoryUsers(res.users);
      setDirectoryInvites(res.invites);

      const nextUserDrafts: Record<
        string,
        { displayName: string; role: UserRole; assignedCounterId: string; isActive: boolean }
      > = {};
      for (const u of res.users) {
        nextUserDrafts[u.uid] = {
          displayName: u.displayName,
          role: u.role,
          assignedCounterId: u.assignedCounterId || '',
          isActive: u.isActive,
        };
      }
      setUserDrafts(nextUserDrafts);

      const nextInviteDrafts: Record<
        string,
        { displayName: string; role: UserRole; assignedCounterId: string; isActive: boolean }
      > = {};
      for (const inv of res.invites) {
        nextInviteDrafts[inv.id] = {
          displayName: inv.displayName,
          role: inv.role,
          assignedCounterId: inv.assignedCounterId || '',
          isActive: inv.isActive,
        };
      }
      setInviteDrafts(nextInviteDrafts);
    } finally {
      setLoadingDirectory(false);
    }
  }, [canManageCredentials, fetchStaffDirectory]);

  useEffect(() => {
    if (activeTab === 'credentials' && !canManageCredentials) {
      setActiveTab('config');
      return;
    }
    if (activeTab === 'credentials' && canManageCredentials) {
      void loadDirectory();
    }
  }, [activeTab, canManageCredentials, loadDirectory]);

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

  const rolesList: UserRole[] = ALL_USER_ROLES;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
          System Settings, RBAC &amp; PostgreSQL Blueprint
        </h1>
        <p className="text-sm text-slate-600 mt-0.5">
          Configure event quotas, duplicate protection rules, authorized Firebase user roles, and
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
            User &amp; Role Access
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
                  Authorized Staff &amp; Role Management (Firestore RBAC)
                </h2>
                <p className="text-xs text-slate-600 mt-0.5">
                  Register authorized staff accounts with Email &amp; Password or authorize Google
                  Sign-In emails. Only accounts explicitly listed here can access the system.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void loadDirectory()}
              disabled={loadingDirectory}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-300 rounded-md text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Refresh Directory
            </button>
          </div>

          <div className="p-5 space-y-6">
            {directoryError && (
              <div
                role="alert"
                className="p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-800"
              >
                {directoryError}
              </div>
            )}

            {/* Register Staff / Operator Account Form */}
            <div className="space-y-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                  <UserPlus className="w-4 h-4 text-emerald-700" />
                  Register Authorized User
                </h3>
                <p className="text-xs text-slate-600 mt-0.5">
                  Provide an initial password (&ge; 6 characters) to create a Firebase Email/Password
                  login immediately, or leave Password blank to authorize the user for Google
                  Sign-In.
                </p>
              </div>

              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  setNewUserFeedback(null);
                  setNewUserBusy(true);
                  try {
                    const res = await registerStaffUser({
                      role: newUserRole,
                      displayName: newUserName,
                      email: newUserEmail,
                      password: newUserPassword || undefined,
                      assignedCounterId: newUserCounterId || undefined,
                    });
                    if (!res.ok) {
                      setNewUserFeedback({
                        ok: false,
                        text: res.error || 'Could not register user.',
                      });
                      return;
                    }
                    const modeLabel = newUserPassword
                      ? 'Email/Password account created'
                      : 'Google Sign-In allowlist added';
                    setNewUserFeedback({
                      ok: true,
                      text: `${modeLabel} for ${newUserEmail.trim().toLowerCase()} (${newUserRole}).`,
                    });
                    setNewUserName('');
                    setNewUserEmail('');
                    setNewUserPassword('');
                    setNewUserCounterId('');
                    await loadDirectory();
                  } finally {
                    setNewUserBusy(false);
                  }
                }}
                className="grid grid-cols-1 md:grid-cols-6 gap-3 items-end bg-slate-50 border border-slate-200 rounded-md p-4"
              >
                <div>
                  <label htmlFor="new-user-role" className="block text-xs font-medium text-slate-700 mb-1">
                    Assigned Role *
                  </label>
                  <select
                    id="new-user-role"
                    value={newUserRole}
                    onChange={(e) => setNewUserRole(e.target.value as UserRole)}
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
                  <label htmlFor="new-user-name" className="block text-xs font-medium text-slate-700 mb-1">
                    Full Name *
                  </label>
                  <input
                    id="new-user-name"
                    type="text"
                    required
                    value={newUserName}
                    onChange={(e) => {
                      setNewUserName(e.target.value);
                      if (newUserFeedback) setNewUserFeedback(null);
                    }}
                    placeholder="e.g. Md. Hasan Ali"
                    className="w-full px-2.5 py-2 bg-white border border-slate-300 rounded text-xs text-slate-900"
                  />
                </div>
                <div>
                  <label htmlFor="new-user-email" className="block text-xs font-medium text-slate-700 mb-1">
                    Email Address *
                  </label>
                  <input
                    id="new-user-email"
                    type="email"
                    required
                    value={newUserEmail}
                    onChange={(e) => {
                      setNewUserEmail(e.target.value);
                      if (newUserFeedback) setNewUserFeedback(null);
                    }}
                    placeholder="staff@institution.edu"
                    className="w-full px-2.5 py-2 bg-white border border-slate-300 rounded text-xs text-slate-900"
                  />
                </div>
                <div>
                  <label htmlFor="new-user-ctr" className="block text-xs font-medium text-slate-700 mb-1">
                    Assigned Counter
                  </label>
                  <select
                    id="new-user-ctr"
                    value={newUserCounterId}
                    onChange={(e) => setNewUserCounterId(e.target.value)}
                    className="w-full px-2.5 py-2 bg-white border border-slate-300 rounded text-xs text-slate-900"
                  >
                    <option value="">Any / Unassigned</option>
                    {counters.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.code} · {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="new-user-pw" className="block text-xs font-medium text-slate-700 mb-1">
                    Password (Optional)
                  </label>
                  <div className="relative">
                    <input
                      id="new-user-pw"
                      type={newUserShowPw ? 'text' : 'password'}
                      value={newUserPassword}
                      onChange={(e) => setNewUserPassword(e.target.value)}
                      placeholder="Blank = Google Sign-In"
                      className="w-full pl-2.5 pr-8 py-2 bg-white border border-slate-300 rounded text-xs text-slate-900"
                    />
                    <button
                      type="button"
                      onClick={() => setNewUserShowPw((p) => !p)}
                      aria-label={newUserShowPw ? 'Hide password' : 'Show password'}
                      className="absolute inset-y-0 right-0 px-2 flex items-center text-slate-500 cursor-pointer"
                    >
                      {newUserShowPw ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>
                <div>
                  <button
                    type="submit"
                    disabled={newUserBusy}
                    className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 bg-emerald-700 text-white text-xs font-medium rounded hover:bg-emerald-800 disabled:opacity-60 cursor-pointer whitespace-nowrap"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    {newUserBusy ? 'Registering...' : 'Register User'}
                  </button>
                </div>
              </form>

              {newUserFeedback && (
                <p
                  role="status"
                  className={`text-xs ${newUserFeedback.ok ? 'text-emerald-700' : 'text-red-700'}`}
                >
                  {newUserFeedback.text}
                </p>
              )}
            </div>

            {/* Active Users Table */}
            <div className="space-y-2.5">
              <h3 className="text-sm font-semibold text-slate-900">
                Registered Users ({directoryUsers.length})
              </h3>
              {loadingDirectory && directoryUsers.length === 0 ? (
                <p className="text-xs text-slate-500">Loading registered Firestore users...</p>
              ) : (
                <div className="overflow-x-auto border border-slate-200 rounded-md">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                        <th className="py-2.5 px-3">Email</th>
                        <th className="py-2.5 px-3">Full Name</th>
                        <th className="py-2.5 px-3">Role</th>
                        <th className="py-2.5 px-3">Counter</th>
                        <th className="py-2.5 px-3">Status</th>
                        <th className="py-2.5 px-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {directoryUsers.map((u) => {
                        const isSelf = u.uid === currentUser.uid;
                        const draft = userDrafts[u.uid] || {
                          displayName: u.displayName,
                          role: u.role,
                          assignedCounterId: u.assignedCounterId || '',
                          isActive: u.isActive,
                        };
                        const fb = rowFeedback[u.uid];
                        const isBusy = rowBusyKey === u.uid;
                        return (
                          <tr key={u.uid} className="align-top">
                            <td className="py-2.5 px-3">
                              <div className="font-medium text-slate-900">{u.email}</div>
                              {u.createdAt && (
                                <div className="text-[11px] text-slate-500 font-mono mt-0.5">
                                  Added {formatBdtDate(u.createdAt)}
                                </div>
                              )}
                              {isSelf && (
                                <span className="inline-block mt-1 px-1.5 py-0.5 bg-emerald-50 border border-emerald-200 rounded text-[10px] font-semibold text-emerald-800">
                                  Current Session
                                </span>
                              )}
                            </td>
                            <td className="py-2.5 px-3">
                              <input
                                type="text"
                                aria-label={`Name for ${u.email}`}
                                value={draft.displayName}
                                onChange={(e) =>
                                  setUserDrafts((prev) => ({
                                    ...prev,
                                    [u.uid]: { ...draft, displayName: e.target.value },
                                  }))
                                }
                                className="w-40 px-2 py-1.5 border border-slate-300 rounded text-xs"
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
                            <td className="py-2.5 px-3">
                              <select
                                aria-label={`Role for ${u.email}`}
                                disabled={isSelf}
                                value={draft.role}
                                onChange={(e) =>
                                  setUserDrafts((prev) => ({
                                    ...prev,
                                    [u.uid]: { ...draft, role: e.target.value as UserRole },
                                  }))
                                }
                                className="px-2 py-1.5 border border-slate-300 rounded text-xs bg-white disabled:bg-slate-100"
                              >
                                {rolesList.map((r) => (
                                  <option key={r} value={r}>
                                    {r}
                                  </option>
                                ))}
                              </select>
                            </td>
                            <td className="py-2.5 px-3">
                              <select
                                aria-label={`Counter for ${u.email}`}
                                value={draft.assignedCounterId}
                                onChange={(e) =>
                                  setUserDrafts((prev) => ({
                                    ...prev,
                                    [u.uid]: { ...draft, assignedCounterId: e.target.value },
                                  }))
                                }
                                className="px-2 py-1.5 border border-slate-300 rounded text-xs bg-white"
                              >
                                <option value="">Any</option>
                                {counters.map((c) => (
                                  <option key={c.id} value={c.id}>
                                    {c.code}
                                  </option>
                                ))}
                              </select>
                            </td>
                            <td className="py-2.5 px-3">
                              <label className="inline-flex items-center gap-1.5 py-1.5 cursor-pointer">
                                <input
                                  type="checkbox"
                                  disabled={isSelf}
                                  checked={draft.isActive}
                                  onChange={(e) =>
                                    setUserDrafts((prev) => ({
                                      ...prev,
                                      [u.uid]: { ...draft, isActive: e.target.checked },
                                    }))
                                  }
                                  className="rounded border-slate-300 text-emerald-700"
                                />
                                <span
                                  className={
                                    draft.isActive ? 'text-emerald-700 font-medium' : 'text-red-700'
                                  }
                                >
                                  {draft.isActive ? 'Active' : 'Suspended'}
                                </span>
                              </label>
                            </td>
                            <td className="py-2.5 px-3 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={async () => {
                                    setRowBusyKey(u.uid);
                                    try {
                                      const res = await updateStaffUser({
                                        targetUid: u.uid,
                                        inviteId: u.inviteId,
                                        email: u.email,
                                        displayName: draft.displayName,
                                        role: draft.role,
                                        assignedCounterId: draft.assignedCounterId || undefined,
                                        isActive: draft.isActive,
                                      });
                                      setRowFeedback((p) => ({
                                        ...p,
                                        [u.uid]: res.ok
                                          ? { ok: true, text: 'Access updated.' }
                                          : { ok: false, text: res.error || 'Update failed.' },
                                      }));
                                      if (res.ok) await loadDirectory();
                                    } finally {
                                      setRowBusyKey(null);
                                    }
                                  }}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-[#0A192F] text-white text-xs font-medium rounded hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                                >
                                  <Save className="w-3 h-3" />
                                  Save
                                </button>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  title="Send Firebase password reset email"
                                  onClick={async () => {
                                    setRowBusyKey(u.uid);
                                    try {
                                      const res = await sendPasswordReset(u.email);
                                      setRowFeedback((p) => ({
                                        ...p,
                                        [u.uid]: res.ok
                                          ? { ok: true, text: 'Firebase reset email sent.' }
                                          : { ok: false, text: res.error || 'Reset failed.' },
                                      }));
                                    } finally {
                                      setRowBusyKey(null);
                                    }
                                  }}
                                  className="inline-flex items-center gap-1 px-2 py-1.5 border border-slate-300 bg-white text-slate-700 text-xs font-medium rounded hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
                                >
                                  <Mail className="w-3 h-3" />
                                  Reset PW
                                </button>
                                {!isSelf && (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    aria-label={`Remove ${u.email}`}
                                    onClick={async () => {
                                      setRowBusyKey(u.uid);
                                      try {
                                        const res = await removeStaffUser({
                                          targetUid: u.uid,
                                          inviteId: u.inviteId,
                                          email: u.email,
                                        });
                                        if (res.ok) await loadDirectory();
                                      } finally {
                                        setRowBusyKey(null);
                                      }
                                    }}
                                    className="inline-flex items-center gap-1 px-2 py-1.5 border border-red-200 bg-red-50 text-red-700 text-xs font-medium rounded hover:bg-red-100 disabled:opacity-50 cursor-pointer"
                                  >
                                    <Trash2 className="w-3 h-3" />
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Pending Google Sign-In Allowlist */}
            {directoryInvites.filter((inv) => !inv.linkedUid).length > 0 && (
              <div className="space-y-2.5 pt-2 border-t border-slate-200">
                <h3 className="text-sm font-semibold text-slate-900">
                  Pending Google Sign-In Allowlist (
                  {directoryInvites.filter((inv) => !inv.linkedUid).length})
                </h3>
                <p className="text-xs text-slate-600">
                  These authorized emails will automatically receive their assigned role on their
                  first Google Sign-In.
                </p>
                <div className="overflow-x-auto border border-slate-200 rounded-md">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                        <th className="py-2.5 px-3">Authorized Email</th>
                        <th className="py-2.5 px-3">Full Name</th>
                        <th className="py-2.5 px-3">Role</th>
                        <th className="py-2.5 px-3">Counter</th>
                        <th className="py-2.5 px-3">Status</th>
                        <th className="py-2.5 px-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {directoryInvites
                        .filter((inv) => !inv.linkedUid)
                        .map((inv) => {
                          const draft = inviteDrafts[inv.id] || {
                            displayName: inv.displayName,
                            role: inv.role,
                            assignedCounterId: inv.assignedCounterId || '',
                            isActive: inv.isActive,
                          };
                          const fb = rowFeedback[inv.id];
                          const isBusy = rowBusyKey === inv.id;
                          return (
                            <tr key={inv.id} className="align-top">
                              <td className="py-2.5 px-3 font-medium text-slate-900">
                                {inv.email}
                              </td>
                              <td className="py-2.5 px-3">
                                <input
                                  type="text"
                                  aria-label={`Name for ${inv.email}`}
                                  value={draft.displayName}
                                  onChange={(e) =>
                                    setInviteDrafts((prev) => ({
                                      ...prev,
                                      [inv.id]: { ...draft, displayName: e.target.value },
                                    }))
                                  }
                                  className="w-40 px-2 py-1.5 border border-slate-300 rounded text-xs"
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
                              <td className="py-2.5 px-3">
                                <select
                                  aria-label={`Role for ${inv.email}`}
                                  value={draft.role}
                                  onChange={(e) =>
                                    setInviteDrafts((prev) => ({
                                      ...prev,
                                      [inv.id]: { ...draft, role: e.target.value as UserRole },
                                    }))
                                  }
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
                                <select
                                  aria-label={`Counter for ${inv.email}`}
                                  value={draft.assignedCounterId}
                                  onChange={(e) =>
                                    setInviteDrafts((prev) => ({
                                      ...prev,
                                      [inv.id]: { ...draft, assignedCounterId: e.target.value },
                                    }))
                                  }
                                  className="px-2 py-1.5 border border-slate-300 rounded text-xs bg-white"
                                >
                                  <option value="">Any</option>
                                  {counters.map((c) => (
                                    <option key={c.id} value={c.id}>
                                      {c.code}
                                    </option>
                                  ))}
                                </select>
                              </td>
                              <td className="py-2.5 px-3">
                                <label className="inline-flex items-center gap-1.5 py-1.5 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={draft.isActive}
                                    onChange={(e) =>
                                      setInviteDrafts((prev) => ({
                                        ...prev,
                                        [inv.id]: { ...draft, isActive: e.target.checked },
                                      }))
                                    }
                                    className="rounded border-slate-300 text-emerald-700"
                                  />
                                  <span
                                    className={
                                      draft.isActive
                                        ? 'text-emerald-700 font-medium'
                                        : 'text-red-700'
                                    }
                                  >
                                    {draft.isActive ? 'Active' : 'Suspended'}
                                  </span>
                                </label>
                              </td>
                              <td className="py-2.5 px-3 text-right whitespace-nowrap">
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={async () => {
                                      setRowBusyKey(inv.id);
                                      try {
                                        const res = await updateStaffUser({
                                          inviteId: inv.id,
                                          email: inv.email,
                                          displayName: draft.displayName,
                                          role: draft.role,
                                          assignedCounterId: draft.assignedCounterId || undefined,
                                          isActive: draft.isActive,
                                        });
                                        setRowFeedback((p) => ({
                                          ...p,
                                          [inv.id]: res.ok
                                            ? { ok: true, text: 'Allowlist updated.' }
                                            : { ok: false, text: res.error || 'Update failed.' },
                                        }));
                                        if (res.ok) await loadDirectory();
                                      } finally {
                                        setRowBusyKey(null);
                                      }
                                    }}
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-[#0A192F] text-white text-xs font-medium rounded hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                                  >
                                    <Save className="w-3 h-3" />
                                    Save
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    aria-label={`Remove invite ${inv.email}`}
                                    onClick={async () => {
                                      setRowBusyKey(inv.id);
                                      try {
                                        const res = await removeStaffUser({
                                          inviteId: inv.id,
                                          email: inv.email,
                                        });
                                        if (res.ok) await loadDirectory();
                                      } finally {
                                        setRowBusyKey(null);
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
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === 'rbac' && (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center gap-2">
            <Shield className="w-4 h-4 text-emerald-700" />
            <h2 className="text-base font-semibold text-slate-900">
              Role-Based Access Control Matrix (All 7 Operational Roles)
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
