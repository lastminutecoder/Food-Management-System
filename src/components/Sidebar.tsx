import React, { useEffect, useState } from 'react';
import {
  LayoutDashboard,
  QrCode,
  Users,
  Scale,
  Award,
  Briefcase,
  Sparkles,
  UserCheck,
  Store,
  Upload,
  FileBarChart,
  ShieldAlert,
  Settings,
  Grid2X2,
  X,
  Pencil,
} from 'lucide-react';
import { useFest } from '../context/FestContext';
import { AppPage, ROLE_PERMISSIONS } from '../types/fest';
import { canAccessPage } from '../utils/foodEngine';
import {
  getEffectiveEventLogo,
  getEffectiveEventName,
  getEffectiveEventSubtitle,
} from '../utils/eventBranding';
import { EditEventModal } from './EditEventModal';

interface NavItem {
  id: AppPage;
  label: string;
  icon: React.FC<{ className?: string }>;
  section: 'Operations' | 'Directories' | 'Administration';
}

const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Live Dashboard', icon: LayoutDashboard, section: 'Operations' },
  { id: 'scanner', label: 'QR Scanner', icon: QrCode, section: 'Operations' },
  { id: 'counters', label: 'Counters', icon: Store, section: 'Operations' },
  { id: 'participants', label: 'Participants', icon: Users, section: 'Directories' },
  { id: 'judges', label: 'Judges', icon: Scale, section: 'Directories' },
  { id: 'guests', label: 'VIP & Guests', icon: Award, section: 'Directories' },
  { id: 'volunteers', label: 'Volunteers & Comm.', icon: UserCheck, section: 'Directories' },
  { id: 'staff', label: 'Staff Wing', icon: Briefcase, section: 'Directories' },
  { id: 'cleaners', label: 'Cleaners Wing', icon: Sparkles, section: 'Directories' },
  { id: 'bulk-upload', label: 'Bulk Upload', icon: Upload, section: 'Administration' },
  { id: 'bulk-qr', label: 'Bulk QR Generator', icon: Grid2X2, section: 'Administration' },
  { id: 'reports', label: 'Reports', icon: FileBarChart, section: 'Administration' },
  { id: 'audit-log', label: 'Audit Log', icon: ShieldAlert, section: 'Administration' },
  { id: 'settings', label: 'System Settings', icon: Settings, section: 'Administration' },
];

interface SidebarProps {
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({ mobileOpen, onCloseMobile }) => {
  const { currentUser, activePage, setActivePage, settings } = useFest();
  const [crestError, setCrestError] = useState(false);
  const [editEventOpen, setEditEventOpen] = useState(false);

  const eventName = getEffectiveEventName(settings);
  const eventSubtitle = getEffectiveEventSubtitle(settings);
  const eventLogo = getEffectiveEventLogo(settings);

  useEffect(() => {
    setCrestError(false);
  }, [eventLogo]);

  if (!currentUser) return null;

  const canEditBranding = ROLE_PERMISSIONS[currentUser.role].canEditSettings;

  const visibleItems = NAV_ITEMS.filter((item) =>
    canAccessPage(currentUser.role, item.id)
  );

  const sections: Array<'Operations' | 'Directories' | 'Administration'> = [
    'Operations',
    'Directories',
    'Administration',
  ];

  const handleSelect = (page: AppPage) => {
    setActivePage(page);
    onCloseMobile();
  };

  return (
    <>
      {mobileOpen && (
        <div
          className="fixed inset-0 bg-slate-900/50 z-40 lg:hidden"
          onClick={onCloseMobile}
          aria-hidden="true"
        />
      )}
      <aside
        aria-label="Primary Navigation"
        className={`no-print fixed lg:static inset-y-0 left-0 z-50 w-[260px] shrink-0 bg-[#0A192F] text-slate-100 flex flex-col border-r border-slate-800 transition-transform duration-200 ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        {/* Brand Block */}
        <div className="px-4 py-4 border-b border-white/10 flex items-center justify-between gap-2">
          <div className="flex items-center gap-3 min-w-0">
            {!crestError ? (
              <img
                src={eventLogo}
                alt={`${eventName} Logo`}
                referrerPolicy="no-referrer"
                onError={() => setCrestError(true)}
                className="w-9 h-9 rounded bg-white p-0.5 object-contain border border-white/15 shrink-0"
              />
            ) : (
              <div className="w-9 h-9 rounded bg-emerald-800/40 border border-emerald-500/40 shrink-0" />
            )}
            <div className="min-w-0">
              <p className="text-sm font-bold text-white truncate" title={eventName}>
                {eventName}
              </p>
              <p className="text-xs font-mono text-emerald-400 truncate" title={eventSubtitle}>
                {eventSubtitle}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {canEditBranding && (
              <button
                type="button"
                onClick={() => setEditEventOpen(true)}
                aria-label="Edit event name and logo"
                title="Edit Event Name & Logo"
                className="p-1.5 text-slate-300 hover:text-white hover:bg-white/10 rounded cursor-pointer"
              >
                <Pencil className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={onCloseMobile}
              aria-label="Close navigation menu"
              className="lg:hidden p-1.5 text-slate-300 hover:text-white rounded"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Navigation Links */}
        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-6">
          {sections.map((section) => {
            const sectionItems = visibleItems.filter((i) => i.section === section);
            if (sectionItems.length === 0) return null;
            return (
              <div key={section}>
                <p className="px-3 mb-2 text-xs font-medium text-slate-400">
                  {section}
                </p>
                <div className="space-y-1">
                  {sectionItems.map((item) => {
                    const Icon = item.icon;
                    const isActive = activePage === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => handleSelect(item.id)}
                        className={`w-full flex items-center gap-3 px-3 py-2 text-sm font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          isActive
                            ? 'bg-emerald-700 text-white'
                            : 'text-slate-300 hover:bg-white/5 hover:text-white'
                        }`}
                      >
                        <Icon className="w-4 h-4 shrink-0" />
                        <span className="truncate">{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </nav>

        {/* Active Operator Summary Footer */}
        <div className="p-4 border-t border-white/10 text-xs">
          <p className="text-slate-400">Active Clearance</p>
          <p className="text-white font-semibold mt-0.5 truncate">{currentUser.role}</p>
          <p className="text-slate-400 truncate mt-0.5">{currentUser.email}</p>
        </div>
      </aside>
      <EditEventModal open={editEventOpen} onClose={() => setEditEventOpen(false)} />
    </>
  );
};
