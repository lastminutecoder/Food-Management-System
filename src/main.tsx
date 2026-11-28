import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';
import { notifySwStatus } from './hooks/usePwaOffline';

function isBenignStorageOrAbortError(reason: unknown): boolean {
  if (!reason) return false;
  const name =
    typeof reason === 'object' && reason !== null && 'name' in reason
      ? String((reason as { name?: unknown }).name || '')
      : '';
  const msg =
    reason instanceof Error
      ? reason.message
      : typeof reason === 'object' && reason !== null && 'message' in reason
      ? String((reason as { message?: unknown }).message || '')
      : String(reason);
  const combined = `${name} ${msg}`.toLowerCase();
  return (
    name === 'AbortError' ||
    name === 'QuotaExceededError' ||
    combined.includes('disk full') ||
    combined.includes('committing transaction') ||
    combined.includes('quotaexceedederror')
  );
}

function purgeStaleBrowserCaches(): void {
  if (typeof caches === 'undefined') return;
  void caches
    .keys()
    .then((keys) => Promise.all(keys.map((k) => caches.delete(k))))
    .catch(() => {});
}

if (typeof window !== 'undefined') {
  window.addEventListener('unhandledrejection', (event) => {
    if (isBenignStorageOrAbortError(event.reason)) {
      event.preventDefault();
      purgeStaleBrowserCaches();
    }
  });
  window.addEventListener('error', (event) => {
    if (isBenignStorageOrAbortError(event.error || event.message)) {
      event.preventDefault();
      purgeStaleBrowserCaches();
    }
  });
}

if (import.meta.env.DEV) {
  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    void navigator.serviceWorker
      .getRegistrations()
      .then((regs) => Promise.all(regs.map((r) => r.unregister())))
      .catch(() => {});
  }
  purgeStaleBrowserCaches();
} else {
  const updateSW = registerSW({
    immediate: true,
    onOfflineReady() {
      notifySwStatus({ offlineReady: true, swRegistered: true });
    },
    onNeedRefresh() {
      notifySwStatus({ needRefresh: true, swRegistered: true }, updateSW);
    },
    onRegisteredSW() {
      notifySwStatus({ swRegistered: true });
    },
  });
}

createRoot(document.getElementById('root')!).render(<App />);
