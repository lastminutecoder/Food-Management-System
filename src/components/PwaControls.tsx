import React, { useState } from 'react';
import { Download, Wifi, WifiOff, RefreshCw, X, CheckCircle2 } from 'lucide-react';
import { useOnlineStatus, usePWAInstall, usePwaSwStatus } from '../hooks/usePwaOffline';

interface PWAInstallButtonProps {
  compact?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ compact = false }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className={`inline-flex items-center gap-1.5 rounded-md bg-emerald-700 text-white font-medium hover:bg-emerald-800 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
          compact ? 'px-2.5 py-1.5 text-xs' : 'px-3.5 py-2 text-xs'
        }`}
      >
        <Download className="w-3.5 h-3.5 shrink-0" />
        <span>Install Offline App</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className={`inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white text-slate-700 font-medium hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
            compact ? 'px-2.5 py-1.5 text-xs' : 'px-3 py-2 text-xs'
          }`}
        >
          <Download className="w-3.5 h-3.5 shrink-0" />
          <span>Install on iOS</span>
        </button>

        {showIOSGuide && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Install on iPhone or iPad"
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          >
            <div className="w-full max-w-sm rounded-lg bg-white border border-slate-200 p-6 shadow-lg">
              <div className="flex items-center justify-between gap-3">
                <h3 className="text-base font-bold text-slate-900">Install on iPhone / iPad</h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Close iOS install instructions"
                  className="p-1 text-slate-400 hover:text-slate-700 rounded cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="mt-2.5 text-xs text-slate-600 leading-relaxed">
                1. Tap the <strong>Share</strong> button in Safari&apos;s toolbar.
                <br />
                2. Scroll down and tap <strong>Add to Home Screen</strong> to use the app offline.
              </p>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-4 w-full rounded-md bg-[#0A192F] py-2 text-xs font-medium text-white hover:bg-slate-800 cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};

export const OfflineStatusBadge: React.FC = () => {
  const isOnline = useOnlineStatus();
  const { offlineReady, needRefresh, swRegistered, triggerSwUpdate } = usePwaSwStatus();

  if (!isOnline) {
    return (
      <div
        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-amber-50 border border-amber-300 rounded-md text-xs font-medium text-amber-900 whitespace-nowrap shrink-0"
        title="Working offline using cached assets and local database persistence."
      >
        <WifiOff className="w-3.5 h-3.5 text-amber-700 shrink-0" />
        <span>Offline Mode</span>
      </div>
    );
  }

  if (needRefresh) {
    return (
      <button
        type="button"
        onClick={() => void triggerSwUpdate()}
        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-emerald-50 border border-emerald-300 rounded-md text-xs font-medium text-emerald-900 hover:bg-emerald-100 whitespace-nowrap shrink-0 cursor-pointer"
      >
        <RefreshCw className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
        <span>Update App</span>
      </button>
    );
  }

  return (
    <div
      className="hidden lg:inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-md text-xs font-medium text-slate-700 whitespace-nowrap shrink-0"
      title={
        offlineReady || swRegistered
          ? 'Online · Offline cache & IndexedDB persistence active'
          : 'Online · Local persistence active'
      }
    >
      {offlineReady || swRegistered ? (
        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
      ) : (
        <Wifi className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
      )}
      <span>{offlineReady || swRegistered ? 'Offline Ready' : 'Online'}</span>
    </div>
  );
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 left-4 lg:left-[280px] z-50 max-w-[calc(100vw-2rem)] flex items-center gap-2 rounded-md bg-amber-600 px-3.5 py-2 text-xs font-medium text-white shadow-md no-print"
    >
      <WifiOff className="w-3.5 h-3.5 shrink-0" />
      <span>Offline Mode — Cached data active; scans &amp; edits saved locally.</span>
    </div>
  );
};
