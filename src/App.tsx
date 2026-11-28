import React, { useState } from 'react';
import { FestProvider, useFest } from './context/FestContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LoginView } from './components/LoginView';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { DashboardView } from './components/DashboardView';
import { QrScannerView } from './components/QrScannerView';
import { TokenDirectoryView } from './components/TokenDirectoryView';
import { JudgeGuestView } from './components/JudgeGuestView';
import { VolunteerCounterView } from './components/VolunteerCounterView';
import { BulkUploadView } from './components/BulkUploadView';
import { BulkQrGeneratorView } from './components/BulkQrGeneratorView';
import { ReportsView } from './components/ReportsView';
import { AuditLogView } from './components/AuditLogView';
import { SettingsBlueprintView } from './components/SettingsBlueprintView';

import { OfflineIndicator } from './components/PwaControls';
import { getEffectiveEventName, loadBrandingCache } from './utils/eventBranding';
import { canAccessPage, getDefaultPageForRole } from './utils/foodEngine';

const AppShell: React.FC = () => {
  const { currentUser, authLoading, activePage, pendingResetToken } = useFest();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  if (authLoading && !currentUser && !pendingResetToken) {
    const cachedName = getEffectiveEventName(loadBrandingCache());
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="bg-white border border-slate-200 rounded-lg px-6 py-5 text-sm text-slate-700 font-medium">
          Initializing {cachedName} Command System...
        </div>
      </div>
    );
  }

  if (!currentUser || pendingResetToken) {
    return (
      <>
        <LoginView />
        <OfflineIndicator />
      </>
    );
  }

  const safePage = canAccessPage(currentUser.role, activePage)
    ? activePage
    : getDefaultPageForRole(currentUser.role);

  const renderPage = () => {
    switch (safePage) {
      case 'dashboard':
        return <DashboardView />;
      case 'scanner':
        return <QrScannerView />;
      case 'participants':
        return <TokenDirectoryView category="Participant" />;
      case 'judges':
        return <JudgeGuestView mode="Judge" />;
      case 'guests':
        return <JudgeGuestView mode="Guest" />;
      case 'staff':
        return <TokenDirectoryView category="Staff" />;
      case 'cleaners':
        return <TokenDirectoryView category="Cleaner" />;
      case 'volunteers':
        return <VolunteerCounterView mode="Volunteer" />;
      case 'counters':
        return <VolunteerCounterView mode="Counter" />;
      case 'bulk-upload':
        return <BulkUploadView />;
      case 'bulk-qr':
        return <BulkQrGeneratorView />;
      case 'reports':
        return <ReportsView />;
      case 'audit-log':
        return <AuditLogView />;
      case 'settings':
        return <SettingsBlueprintView />;
      default:
        return <DashboardView />;
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex">
      <Sidebar
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />
      <div className="flex-1 min-w-0 flex flex-col">
        <TopBar onOpenMobileMenu={() => setMobileMenuOpen(true)} />
        <main className="flex-1 p-4 lg:p-8 max-w-[1440px] w-full mx-auto print:p-0 print:max-w-none">
          {renderPage()}
        </main>
      </div>
      <OfflineIndicator />
    </div>
  );
};

export default function App() {
  return (
    <ErrorBoundary>
      <FestProvider>
        <AppShell />
      </FestProvider>
    </ErrorBoundary>
  );
}
