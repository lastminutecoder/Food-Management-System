import { useEffect, useState } from 'react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export interface PwaSwStatus {
  offlineReady: boolean;
  needRefresh: boolean;
  swSupported: boolean;
  swRegistered: boolean;
}

const SW_STATUS_EVENT = 'fest-pwa-sw-status';

let globalSwStatus: PwaSwStatus = {
  offlineReady: false,
  needRefresh: false,
  swSupported: typeof navigator !== 'undefined' && 'serviceWorker' in navigator,
  swRegistered: false,
};

let pendingSwUpdateFn: ((reloadPage?: boolean) => Promise<void>) | null = null;

export function notifySwStatus(patch: Partial<PwaSwStatus>, updateFn?: (reloadPage?: boolean) => Promise<void>) {
  globalSwStatus = { ...globalSwStatus, ...patch };
  if (updateFn) {
    pendingSwUpdateFn = updateFn;
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(SW_STATUS_EVENT, { detail: globalSwStatus }));
  }
}

export function usePwaSwStatus() {
  const [status, setStatus] = useState<PwaSwStatus>(globalSwStatus);

  useEffect(() => {
    const sync = () => setStatus({ ...globalSwStatus });
    window.addEventListener(SW_STATUS_EVENT, sync);

    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.getRegistration().then((reg) => {
        if (reg) {
          notifySwStatus({ swRegistered: true, offlineReady: Boolean(reg.active) || globalSwStatus.offlineReady });
        }
      }).catch(() => {});
    }

    return () => window.removeEventListener(SW_STATUS_EVENT, sync);
  }, []);

  const triggerSwUpdate = async () => {
    if (pendingSwUpdateFn) {
      await pendingSwUpdateFn(true);
    } else {
      window.location.reload();
    }
  };

  return { ...status, triggerSwUpdate };
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIOS, setIsIOS] = useState(false);

  useEffect(() => {
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    setIsInstalled(isStandalone);

    const userAgent = window.navigator.userAgent.toLowerCase();
    setIsIOS(/iphone|ipad|ipod/.test(userAgent));

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  const install = async () => {
    if (!deferredPrompt) return false;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setIsInstalled(true);
      setDeferredPrompt(null);
      return true;
    }
    return false;
  };

  return {
    isInstallable: !!deferredPrompt,
    isInstalled,
    isIOS,
    install,
  };
}

export function useOnlineStatus() {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  return isOnline;
}
