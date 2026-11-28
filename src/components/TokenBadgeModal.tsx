import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { X, Printer, Download } from 'lucide-react';
import { FoodToken } from '../types/fest';
import { useFest } from '../context/FestContext';
import { getEffectiveEventLogo, getEffectiveEventName } from '../utils/eventBranding';

interface TokenBadgeModalProps {
  token: FoodToken | null;
  onClose: () => void;
}

export const TokenBadgeModal: React.FC<TokenBadgeModalProps> = ({ token, onClose }) => {
  const { settings } = useFest();
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const eventName = getEffectiveEventName(settings);
  const eventLogo = getEffectiveEventLogo(settings);

  useEffect(() => {
    if (!token || !token.qrCode) {
      setQrDataUrl('');
      return;
    }
    let active = true;
    QRCode.toDataURL(token.qrCode, {
      width: 240,
      margin: 2,
      color: { dark: '#0A192F', light: '#FFFFFF' },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [token]);

  if (!token) return null;

  const handleDownload = () => {
    if (!qrDataUrl) return;
    const a = document.createElement('a');
    a.href = qrDataUrl;
    a.download = `${token.tokenNumber}_${token.fullName.replace(/\s+/g, '_')}.png`;
    a.click();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`QR Food Pass for ${token.fullName}`}
      className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4"
    >
      <div className="bg-white border border-slate-200 rounded-lg max-w-sm w-full overflow-hidden">
        <div className="bg-[#0A192F] text-white px-5 py-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src={eventLogo}
              alt={`${eventName} Logo`}
              className="w-9 h-9 rounded bg-white p-0.5 object-contain shrink-0"
            />
            <div className="min-w-0">
              <p className="text-xs font-mono text-emerald-400 truncate uppercase">{eventName}</p>
              <h2 className="text-base font-bold mt-0.5">Official Meal Token</h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close QR badge modal"
            className="p-1 text-slate-300 hover:text-white rounded cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 text-center space-y-4">
          {qrDataUrl ? (
            <img
              src={qrDataUrl}
              alt={`QR Code for ${token.tokenNumber}`}
              className="w-48 h-48 mx-auto border border-slate-200 rounded-md p-2 bg-white"
            />
          ) : (
            <div className="p-4 bg-slate-50 border border-slate-200 rounded-md text-xs text-slate-600">
              No QR Code Issued — Verified via Counter Name Search
            </div>
          )}

          <div>
            <p className="text-lg font-bold text-slate-900">{token.fullName}</p>
            <p className="text-xs text-slate-600 mt-0.5">
              {token.category}
              {token.subCategory ? ` · ${token.subCategory}` : ''}
              {token.institution ? ` · ${token.institution}` : ''}
            </p>
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-md p-3 text-xs font-mono space-y-1 text-slate-700">
            <p>Token: {token.tokenNumber}</p>
            <p>QR ID: {token.qrCode || 'N/A (Name Verification)'}</p>
            <p>Reg ID: {token.registrationId}</p>
            <p>Status: {token.status}</p>
          </div>

          <div className="flex items-center gap-2 pt-2">
            {qrDataUrl && (
              <button
                type="button"
                onClick={handleDownload}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 bg-[#0A192F] text-white text-xs font-medium rounded-md hover:bg-slate-800 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Download QR
              </button>
            )}
            <button
              type="button"
              onClick={() => window.print()}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 border border-slate-300 bg-white text-slate-700 text-xs font-medium rounded-md hover:bg-slate-50 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              Print Pass
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
