import React, { useEffect, useRef, useState } from 'react';
import { ImagePlus, RotateCcw, Save, X, CheckCircle2 } from 'lucide-react';
import { useFest } from '../context/FestContext';
import { ROLE_PERMISSIONS } from '../types/fest';
import {
  DEFAULT_EVENT_DATE,
  DEFAULT_EVENT_LOGO,
  DEFAULT_EVENT_NAME,
  DEFAULT_EVENT_SUBTITLE,
  getEffectiveEventLogo,
  getEffectiveEventName,
  getEffectiveEventSubtitle,
  resizeLogoFileToDataUrl,
  validateEventLogoUrl,
} from '../utils/eventBranding';

interface EditEventModalProps {
  open: boolean;
  onClose: () => void;
}

export const EditEventModal: React.FC<EditEventModalProps> = ({ open, onClose }) => {
  const { currentUser, settings, updateSettings } = useFest();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [eventName, setEventName] = useState(getEffectiveEventName(settings));
  const [eventSubtitle, setEventSubtitle] = useState(getEffectiveEventSubtitle(settings));
  const [eventDate, setEventDate] = useState(settings.eventDate || DEFAULT_EVENT_DATE);
  const [eventLogoUrl, setEventLogoUrl] = useState(getEffectiveEventLogo(settings));
  const [logoPreviewError, setLogoPreviewError] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setEventName(getEffectiveEventName(settings));
      setEventSubtitle(getEffectiveEventSubtitle(settings));
      setEventDate(settings.eventDate || DEFAULT_EVENT_DATE);
      setEventLogoUrl(getEffectiveEventLogo(settings));
      setLogoPreviewError(false);
      setErrorMsg(null);
    }
  }, [open, settings]);

  if (!open || !currentUser || !ROLE_PERMISSIONS[currentUser.role].canEditSettings) {
    return null;
  }

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErrorMsg(null);
    try {
      const dataUrl = await resizeLogoFileToDataUrl(file, 256);
      setEventLogoUrl(dataUrl);
      setLogoPreviewError(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to process logo file.');
    }
  };

  const handleResetDefault = () => {
    setEventName(DEFAULT_EVENT_NAME);
    setEventSubtitle(DEFAULT_EVENT_SUBTITLE);
    setEventDate(DEFAULT_EVENT_DATE);
    setEventLogoUrl(DEFAULT_EVENT_LOGO);
    setLogoPreviewError(false);
    setErrorMsg(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = eventName.trim();
    if (!cleanName) {
      setErrorMsg('Event name cannot be empty.');
      return;
    }
    const logoCheck = validateEventLogoUrl(eventLogoUrl);
    if (!logoCheck.valid) {
      setErrorMsg(logoCheck.error || 'Invalid logo image or URL.');
      return;
    }

    setSaving(true);
    setErrorMsg(null);
    try {
      await updateSettings({
        eventName: cleanName.slice(0, 150),
        eventSubtitle: (eventSubtitle.trim() || DEFAULT_EVENT_SUBTITLE).slice(0, 100),
        eventDate: (eventDate.trim() || DEFAULT_EVENT_DATE).slice(0, 32),
        eventLogoUrl: eventLogoUrl.trim() || DEFAULT_EVENT_LOGO,
      });
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not update event branding.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Edit Event Name and Logo"
      className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4"
    >
      <div className="bg-white border border-slate-200 rounded-lg max-w-lg w-full overflow-hidden shadow-lg">
        <div className="bg-[#0A192F] text-white px-5 py-4 flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold">Edit Event Name &amp; Logo</h2>
            <p className="text-xs text-slate-300 mt-0.5">
              Customize event branding across the header, sidebar, passes, and PDF exports.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close edit event modal"
            className="p-1 text-slate-300 hover:text-white rounded cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="p-5 space-y-4">
          {errorMsg && (
            <div role="alert" className="p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-800">
              {errorMsg}
            </div>
          )}

          {/* Logo Preview + Upload */}
          <div className="flex flex-col sm:flex-row sm:items-center gap-4 p-3.5 bg-slate-50 border border-slate-200 rounded-md">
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
              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/svg+xml"
                  onChange={(e) => void handleFileChange(e)}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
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
                  Default Logo
                </button>
              </div>
              <p className="text-[11px] text-slate-500">
                PNG, JPG, WebP, or SVG. Automatically resized to 256×256 for fast offline caching.
              </p>
            </div>
          </div>

          <div>
            <label htmlFor="modal-event-name" className="block text-xs font-medium text-slate-700 mb-1">
              Event Name
            </label>
            <input
              id="modal-event-name"
              type="text"
              required
              maxLength={150}
              value={eventName}
              onChange={(e) => setEventName(e.target.value)}
              placeholder="e.g. BAUST Tech Carnival 2027"
              className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-700"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="modal-event-subtitle" className="block text-xs font-medium text-slate-700 mb-1">
                Subtitle / Tagline
              </label>
              <input
                id="modal-event-subtitle"
                type="text"
                maxLength={100}
                value={eventSubtitle}
                onChange={(e) => setEventSubtitle(e.target.value)}
                placeholder="Food Management System"
                className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-700"
              />
            </div>
            <div>
              <label htmlFor="modal-event-date" className="block text-xs font-medium text-slate-700 mb-1">
                Event Date
              </label>
              <input
                id="modal-event-date"
                type="date"
                value={eventDate}
                onChange={(e) => setEventDate(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-700"
              />
            </div>
          </div>

          <div>
            <label htmlFor="modal-event-logo-url" className="block text-xs font-medium text-slate-700 mb-1">
              Logo Image URL or Data URI (optional)
            </label>
            <input
              id="modal-event-logo-url"
              type="text"
              value={eventLogoUrl}
              onChange={(e) => {
                setEventLogoUrl(e.target.value);
                setLogoPreviewError(false);
              }}
              placeholder="/assets/aistudio/image_44787da1.png or https://..."
              className="w-full px-3 py-2 border border-slate-300 rounded-md text-xs font-mono text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-700"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200">
            <button
              type="button"
              onClick={handleResetDefault}
              className="inline-flex items-center gap-1.5 px-3 py-2 border border-slate-300 bg-white text-slate-700 text-xs font-medium rounded-md hover:bg-slate-50 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset All Branding
            </button>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-2 border border-slate-300 bg-white text-slate-700 text-xs font-medium rounded-md hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-700 text-white text-xs font-medium rounded-md hover:bg-emerald-800 disabled:opacity-60 cursor-pointer"
              >
                {saving ? <CheckCircle2 className="w-3.5 h-3.5" /> : <Save className="w-3.5 h-3.5" />}
                {saving ? 'Saving...' : 'Save Event Branding'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
