import { SystemSettings, UserProfile } from '../types/fest';

export const DEFAULT_EVENT_NAME = 'BAUST National CSE Fest 2027';
export const DEFAULT_EVENT_SUBTITLE = 'Food Management System';
export const DEFAULT_EVENT_DATE = '2027-02-15';
export const DEFAULT_EVENT_LOGO = '/assets/aistudio/image_44787da1.png';
export const MAX_EVENT_LOGO_LENGTH = 250_000;

const BRANDING_CACHE_KEY = 'fest_event_branding_cache_v1';
const ACTIVE_SESSION_CACHE_KEY = 'fest_active_session_cache_v1';
const AUTH_STATUS_CACHE_KEY = 'fest_auth_status_cache_v1';

export interface CachedEventBranding {
  eventName: string;
  eventSubtitle: string;
  eventDate: string;
  eventLogoUrl: string;
}

export interface CachedOperatorSession {
  user: UserProfile;
  activeCounterId: string;
  savedAt: string;
}

export function getEffectiveEventName(settings?: Partial<SystemSettings> | null): string {
  const name = settings?.eventName?.trim();
  return name && name.length > 0 ? name : DEFAULT_EVENT_NAME;
}

export function getEffectiveEventSubtitle(settings?: Partial<SystemSettings> | null): string {
  const sub = settings?.eventSubtitle?.trim();
  return sub && sub.length > 0 ? sub : DEFAULT_EVENT_SUBTITLE;
}

export function getEffectiveEventLogo(settings?: Partial<SystemSettings> | null): string {
  const url = settings?.eventLogoUrl?.trim();
  return url && url.length > 0 ? url : DEFAULT_EVENT_LOGO;
}

export function sanitizeEventSlug(eventName?: string): string {
  const clean = (eventName || DEFAULT_EVENT_NAME)
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  return clean || 'event_food_ops';
}

export function validateEventLogoUrl(value: string): { valid: boolean; error?: string } {
  const trimmed = value.trim();
  if (!trimmed) {
    return { valid: true };
  }
  if (trimmed.length > MAX_EVENT_LOGO_LENGTH) {
    return {
      valid: false,
      error: 'Logo image is too large (max ~240 KB after compression). Choose a smaller image or URL.',
    };
  }
  const isAllowedPrefix =
    trimmed.startsWith('/') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    /^data:image\/(?:png|jpeg|jpg|webp|gif|svg\+xml);base64,/i.test(trimmed);

  if (!isAllowedPrefix) {
    return {
      valid: false,
      error: 'Logo must be an uploaded image (PNG/JPG/WebP/SVG), a root-relative path (/...), or an http(s) URL.',
    };
  }
  return { valid: true };
}

export function loadBrandingCache(): CachedEventBranding | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(BRANDING_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedEventBranding>;
    return {
      eventName: getEffectiveEventName(parsed),
      eventSubtitle: getEffectiveEventSubtitle(parsed),
      eventDate: parsed.eventDate?.trim() || DEFAULT_EVENT_DATE,
      eventLogoUrl: getEffectiveEventLogo(parsed),
    };
  } catch {
    return null;
  }
}

export function saveBrandingCache(settings: Partial<SystemSettings>): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const payload: CachedEventBranding = {
      eventName: getEffectiveEventName(settings),
      eventSubtitle: getEffectiveEventSubtitle(settings),
      eventDate: settings.eventDate?.trim() || DEFAULT_EVENT_DATE,
      eventLogoUrl: getEffectiveEventLogo(settings),
    };
    window.localStorage.setItem(BRANDING_CACHE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadCachedOperatorSession(): CachedOperatorSession | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(ACTIVE_SESSION_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedOperatorSession;
    if (!parsed?.user?.uid || !parsed?.user?.role) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveCachedOperatorSession(session: CachedOperatorSession | null): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    if (!session) {
      window.localStorage.removeItem(ACTIVE_SESSION_CACHE_KEY);
      return;
    }
    window.localStorage.setItem(ACTIVE_SESSION_CACHE_KEY, JSON.stringify(session));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadCachedAuthStatus<T>(): T | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(AUTH_STATUS_CACHE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export function saveCachedAuthStatus<T>(status: T): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(AUTH_STATUS_CACHE_KEY, JSON.stringify(status));
  } catch {
    // Ignore storage quota errors
  }
}

export function syncDocumentBranding(settings: Partial<SystemSettings>): void {
  if (typeof document === 'undefined') return;
  const eventName = getEffectiveEventName(settings);
  const subtitle = getEffectiveEventSubtitle(settings);
  const logoUrl = getEffectiveEventLogo(settings);

  document.title = `${eventName} - ${subtitle}`;

  const iconLink = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  if (iconLink && iconLink.getAttribute('href') !== logoUrl) {
    iconLink.setAttribute('href', logoUrl);
  }
}

export async function resizeLogoFileToDataUrl(file: File, maxDim = 256): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please select a valid image file (PNG, JPG, WebP, or SVG).');
  }

  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read logo image file.'));
    reader.readAsDataURL(file);
  });

  if (file.type === 'image/svg+xml' && rawDataUrl.length <= MAX_EVENT_LOGO_LENGTH) {
    return rawDataUrl;
  }

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Could not decode selected logo image.'));
    image.src = rawDataUrl;
  });

  const scale = Math.min(maxDim / Math.max(img.width, 1), maxDim / Math.max(img.height, 1), 1);
  const width = Math.max(Math.round(img.width * scale), 1);
  const height = Math.max(Math.round(img.height * scale), 1);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context is unavailable for logo resizing.');
  }
  ctx.clearRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);

  const pngUrl = canvas.toDataURL('image/png');
  if (pngUrl.length <= MAX_EVENT_LOGO_LENGTH) {
    return pngUrl;
  }

  const webpUrl = canvas.toDataURL('image/webp', 0.85);
  if (webpUrl.length <= MAX_EVENT_LOGO_LENGTH) {
    return webpUrl;
  }

  throw new Error('Logo image exceeds maximum 240 KB size limit even after compression.');
}
