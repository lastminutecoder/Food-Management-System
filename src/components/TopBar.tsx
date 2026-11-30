import React, { useEffect, useState } from 'react';
import { LogOut, Menu, X, CheckCircle2, AlertTriangle, ShieldAlert, Clock } from 'lucide-react';
import { useFest } from '../context/FestContext';
import { AppPage } from '../types/fest';
import { formatBdtTime } from '../utils/bdtTime';
import { getEffectiveEventName } from '../utils/eventBranding';
import { OfflineStatusBadge, PWAInstallButton } from './PwaControls';

const AVATAR_SRC = '/src/assets/images/operator_avatar_1795094658766.jpg';

const PAGE_TITLES: Record<AppPage, string> = {
  dashboard: 'Live Command Dashboard',
  scanner: 'QR Code Verification Scanner',
  participants: 'Participant Management',
  judges: 'Judge Management (Auto-Verify)',
  guests: 'VIP, Special & Chief Guests',
  staff: 'Staff Food Wing',
  cleaners: 'Cleaners Food Wing',
  volunteers: 'Volunteers, Organizers & Committee',
  counters: 'Serving Counter Management',
  'bulk-upload': 'Bulk CSV & Excel Import',
  'bulk-qr': 'Bulk QR Generator',
  reports: 'Event Reports & Exports',
  'audit-log': 'Security Audit Log',
  settings: 'System Settings & Access Control',
};

interface TopBarProps {
  onOpenMobileMenu: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({ onOpenMobileMenu }) => {
  const {
    currentUser,
    activePage,
    counters,
    activeCounterId,
    setActiveCounterId,
    logout,
    notifications,
    dismissNotification,
    settings,
  } = useFest();
  const eventName = getEffectiveEventName(settings);
  const [avatarErr, setAvatarErr] = useState(false);
  const [bdtNow, setBdtNow] = useState(() =>
    formatBdtTime(new Date(), { includeSeconds: true })
  );

  useEffect(() => {
    const timer = window.setInterval(() => {
      setBdtNow(formatBdtTime(new Date(), { includeSeconds: true }));
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  if (!currentUser) return null;

  return (
    <>
      <header className="bg-white border-b border-slate-200 px-4 lg:px-8 py-3 flex items-center justify-between gap-4 no-print">
        {/* Zone 1: Menu toggle + Breadcrumb */}
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onOpenMobileMenu}
            aria-label="Open navigation menu"
            className="lg:hidden p-2 -ml-2 text-slate-700 hover:bg-slate-100 rounded-md"
          >
            <Menu className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <span className="hidden sm:inline truncate max-w-[220px]" title={eventName}>
                {eventName}
              </span>
              <span className="hidden sm:inline" aria-hidden="true">/</span>
              <span className="font-semibold sm:font-medium text-slate-900 truncate">
                {PAGE_TITLES[activePage]}
              </span>
            </div>
          </div>
        </div>

        {/* Zone 2: Offline Status + Live BDT Clock + Active Counter Selector */}
        <div className="hidden md:flex items-center gap-2.5 shrink-0">
          <OfflineStatusBadge />
          <PWAInstallButton compact />
          <div
            className="hidden xl:flex items-center gap-1.5 px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-md text-xs font-mono text-slate-700 tabular-nums whitespace-nowrap"
            title="Bangladesh Standard Time (Asia/Dhaka · UTC+06:00)"
          >
            <Clock className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
            <span>{bdtNow}</span>
          </div>
          <div className="flex items-center gap-2">
            <label htmlFor="active-counter-select" className="text-xs font-medium text-slate-600">
              Counter:
            </label>
            <select
              id="active-counter-select"
              value={activeCounterId}
              onChange={(e) => setActiveCounterId(e.target.value)}
              className="px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-md text-xs font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-700"
            >
              {counters.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.code} · {c.name} ({c.status})
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Zone 3: Operator Identity + Logout */}
        <div className="flex items-center gap-3 shrink-0">
          <div className="hidden sm:flex items-center gap-2.5">
            {!avatarErr ? (
              <img
                src={AVATAR_SRC}
                alt={currentUser.displayName}
                referrerPolicy="no-referrer"
                onError={() => setAvatarErr(true)}
                className="w-8 h-8 rounded-md object-cover border border-slate-200"
              />
            ) : (
              <div className="w-8 h-8 rounded-md bg-[#0A192F] text-white text-xs font-semibold flex items-center justify-center">
                {currentUser.displayName.slice(0, 2).toUpperCase()}
              </div>
            )}
            <div className="text-right">
              <p className="text-xs font-semibold text-slate-900 whitespace-nowrap">
                {currentUser.displayName}
              </p>
              <p className="text-xs text-slate-500 whitespace-nowrap">{currentUser.role}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void logout()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-300 bg-white text-slate-700 text-xs font-medium rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
      </header>

      {/* Live Toast Notification */}
      {notifications.length > 0 && (
        <div
          aria-live="polite"
          className="fixed bottom-4 right-4 left-4 sm:left-auto z-50 flex flex-col gap-2 sm:max-w-sm pointer-events-none no-print"
        >
          {notifications.slice(0, 1).map((note) => {
            const isDuplicateOrError =
              note.category === 'Already Collected' ||
              note.category === 'Duplicate' ||
              note.category === 'Invalid QR' ||
              note.category === 'Not Registered';
            return (
              <div
                key={note.id}
                className={`pointer-events-auto bg-white border rounded-lg p-3.5 shadow-sm flex items-start gap-3 ${
                  isDuplicateOrError ? 'border-red-300' : 'border-emerald-300'
                }`}
              >
                {isDuplicateOrError ? (
                  <ShieldAlert className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
                ) : note.category === 'Success' ? (
                  <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                )}
                <div className="flex-1 min-w-0">
                  <p
                    className={`text-xs font-semibold ${
                      isDuplicateOrError ? 'text-red-800' : 'text-slate-900'
                    }`}
                  >
                    {note.title}
                  </p>
                  <p className="text-xs text-slate-600 mt-0.5 leading-snug">{note.message}</p>
                </div>
                <button
                  type="button"
                  onClick={() => dismissNotification(note.id)}
                  aria-label="Dismiss notification"
                  className="text-slate-400 hover:text-slate-700 p-0.5"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
};
