import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  CameraOff,
  CheckCircle2,
  QrCode,
  ShieldAlert,
  AlertTriangle,
  ScanLine,
  Upload,
  RefreshCw,
  ExternalLink,
} from 'lucide-react';
import { useFest } from '../context/FestContext';
import { requiresQrCode, ROLE_PERMISSIONS } from '../types/fest';
import {
  SCAN_COOLDOWN_MS,
  ScanAttemptOutcome,
  filterTokensByQuery,
  getScanCooldownRemainingMs,
} from '../utils/foodEngine';
import {
  buildCameraConstraintsList,
  classifyCameraError,
  ClassifiedCameraError,
  decodeQrFromImageData,
  shouldRetryNextConstraint,
} from '../utils/cameraQrHelper';
import { formatBdtTime } from '../utils/bdtTime';

interface CameraDeviceOption {
  deviceId: string;
  label: string;
}

export const QrScannerView: React.FC = () => {
  const {
    currentUser,
    tokens,
    counters,
    activeCounterId,
    setActiveCounterId,
    verifyAndCollect,
    updateCounter,
  } = useFest();

  const [manualCode, setManualCode] = useState('');
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraStarting, setCameraStarting] = useState(false);
  const [videoReady, setVideoReady] = useState(false);
  const [streamVersion, setStreamVersion] = useState(0);
  const [cameraError, setCameraError] = useState<ClassifiedCameraError | null>(null);
  const [photoScanStatus, setPhotoScanStatus] = useState<string | null>(null);
  const [devices, setDevices] = useState<CameraDeviceOption[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const [lastOutcome, setLastOutcome] = useState<ScanAttemptOutcome | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [cooldownRemainingMs, setCooldownRemainingMs] = useState(0);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const scanningRef = useRef(false);
  const isProcessingRef = useRef(false);
  const handleSubmitRef = useRef<(code: string) => Promise<void>>(async () => {});
  const lastDecodedRef = useRef<{ code: string; at: number }>({ code: '', at: 0 });
  const lastScanAtRef = useRef<number | null>(null);

  const activeCounter = counters.find((c) => c.id === activeCounterId) || counters[0];
  const activeRemaining = activeCounter
    ? Math.max(activeCounter.allocatedMeals - activeCounter.servedCount, 0)
    : 0;
  const isCounterBlocked =
    !activeCounter || activeCounter.status !== 'Active' || activeRemaining <= 0;
  const isCooldownActive = cooldownRemainingMs > 0;
  const cooldownSeconds = Math.ceil(cooldownRemainingMs / 1000);

  useEffect(() => {
    if (cooldownRemainingMs <= 0) return;
    const timer = window.setInterval(() => {
      const rem = getScanCooldownRemainingMs(lastScanAtRef.current, Date.now(), SCAN_COOLDOWN_MS);
      setCooldownRemainingMs(rem);
    }, 100);
    return () => window.clearInterval(timer);
  }, [cooldownRemainingMs]);

  const stopCamera = useCallback(() => {
    scanningRef.current = false;
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.pause();
      videoRef.current.srcObject = null;
    }
    setVideoReady(false);
    setCameraStarting(false);
    setCameraActive(false);
  }, []);

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, [stopCamera]);

  const handleSubmitCode = useCallback(
    async (rawCode: string) => {
      const trimmed = rawCode.trim();
      if (!trimmed || isProcessingRef.current) return;
      const cooldownLeft = getScanCooldownRemainingMs(
        lastScanAtRef.current,
        Date.now(),
        SCAN_COOLDOWN_MS
      );
      if (cooldownLeft > 0) {
        setCooldownRemainingMs(cooldownLeft);
        return;
      }

      isProcessingRef.current = true;
      setIsProcessing(true);
      try {
        const outcome = await verifyAndCollect({
          codeOrTokenId: trimmed,
          mode: 'QR_SCAN',
          counterId: activeCounterId,
        });
        setLastOutcome(outcome);
        if (outcome.ok) {
          setManualCode('');
        }
      } finally {
        lastScanAtRef.current = Date.now();
        setCooldownRemainingMs(SCAN_COOLDOWN_MS);
        isProcessingRef.current = false;
        setIsProcessing(false);
      }
    },
    [activeCounterId, verifyAndCollect]
  );

  useEffect(() => {
    handleSubmitRef.current = handleSubmitCode;
  }, [handleSubmitCode]);

  const scanFrame = useCallback(() => {
    if (!scanningRef.current) return;
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || !streamRef.current) return;

    if (video.readyState >= video.HAVE_CURRENT_DATA && video.videoWidth > 0 && video.videoHeight > 0) {
      setVideoReady(true);
      const cooldownLeft = getScanCooldownRemainingMs(
        lastScanAtRef.current,
        Date.now(),
        SCAN_COOLDOWN_MS
      );
      if (!isProcessingRef.current && cooldownLeft <= 0) {
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (ctx) {
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const decoded = decodeQrFromImageData(imageData);

          if (decoded) {
            const now = Date.now();
            if (
              decoded !== lastDecodedRef.current.code ||
              now - lastDecodedRef.current.at > SCAN_COOLDOWN_MS
            ) {
              lastDecodedRef.current = { code: decoded, at: now };
              setManualCode(decoded);
              void handleSubmitRef.current(decoded);
            }
          }
        }
      }
    }

    if (scanningRef.current) {
      rafRef.current = requestAnimationFrame(scanFrame);
    }
  }, []);

  // Attach active MediaStream whenever cameraActive flips true or streamVersion increments
  useEffect(() => {
    if (!cameraActive || !streamRef.current || !videoRef.current) return;
    const video = videoRef.current;
    const stream = streamRef.current;

    if (video.srcObject !== stream) {
      video.srcObject = stream;
    }
    video.setAttribute('playsinline', 'true');
    video.muted = true;

    let cancelled = false;
    const beginPlayback = async () => {
      try {
        await video.play();
      } catch (err) {
        if (
          err &&
          typeof err === 'object' &&
          'name' in err &&
          (err as { name: string }).name === 'AbortError'
        ) {
          return;
        }
      }
      if (!cancelled && scanningRef.current) {
        if (video.videoWidth > 0) {
          setVideoReady(true);
        }
        if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
        rafRef.current = requestAnimationFrame(scanFrame);
      }
    };

    void beginPlayback();
    return () => {
      cancelled = true;
    };
  }, [cameraActive, streamVersion, scanFrame]);

  const refreshVideoDevices = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const all = await navigator.mediaDevices.enumerateDevices();
      const cams = all
        .filter((d) => d.kind === 'videoinput')
        .map((d, idx) => ({
          deviceId: d.deviceId,
          label: d.label || `Camera ${idx + 1}`,
        }));
      setDevices(cams);
    } catch {
      // Device enumeration unavailable before permission grant
    }
  }, []);

  const startCamera = async (overrideDeviceId?: string) => {
    stopCamera();
    setCameraError(null);
    setPhotoScanStatus(null);
    setCameraStarting(true);

    const hasMediaDevices = Boolean(
      typeof navigator !== 'undefined' &&
        navigator.mediaDevices &&
        typeof navigator.mediaDevices.getUserMedia === 'function'
    );
    const inIframe =
      typeof window !== 'undefined' && window.self !== window.top;
    const isSecure =
      typeof window !== 'undefined' ? window.isSecureContext : true;

    let permissionState: 'granted' | 'denied' | 'prompt' | 'unknown' = 'unknown';
    try {
      if (typeof navigator !== 'undefined' && navigator.permissions?.query) {
        const res = await navigator.permissions.query({
          name: 'camera' as PermissionName,
        });
        permissionState = res.state;
      }
    } catch {
      permissionState = 'unknown';
    }

    if (!hasMediaDevices || !isSecure) {
      setCameraStarting(false);
      setCameraError(
        classifyCameraError(null, {
          isSecureContext: isSecure,
          inIframe,
          hasMediaDevices,
          permissionState,
        })
      );
      return;
    }

    const constraintsList = buildCameraConstraintsList(
      overrideDeviceId !== undefined ? overrideDeviceId : selectedDeviceId
    );

    let acquiredStream: MediaStream | null = null;
    let lastErr: unknown = null;

    for (let i = 0; i < constraintsList.length; i += 1) {
      try {
        acquiredStream = await navigator.mediaDevices.getUserMedia(constraintsList[i]);
        break;
      } catch (err) {
        lastErr = err;
        const hasMore = i < constraintsList.length - 1;
        if (!hasMore || !shouldRetryNextConstraint(err)) {
          break;
        }
      }
    }

    if (!acquiredStream) {
      setCameraStarting(false);
      setCameraError(
        classifyCameraError(lastErr, {
          isSecureContext: isSecure,
          inIframe,
          hasMediaDevices,
          permissionState,
        })
      );
      return;
    }

    streamRef.current = acquiredStream;
    scanningRef.current = true;
    setCameraActive(true);
    setStreamVersion((v) => v + 1);
    setCameraStarting(false);
    void refreshVideoDevices();
  };

  const handlePhotoCapture = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setPhotoScanStatus('Scanning photo for QR code...');
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Failed to read selected image.'));
        reader.readAsDataURL(file);
      });

      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Selected file could not be decoded as an image.'));
        el.src = dataUrl;
      });

      const maxDim = 1600;
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height, 1));
      const w = Math.max(1, Math.round(img.width * scale));
      const h = Math.max(1, Math.round(img.height * scale));

      const canvas = canvasRef.current || document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) {
        setPhotoScanStatus('Canvas decoder unavailable in this browser.');
        return;
      }
      ctx.drawImage(img, 0, 0, w, h);
      const imageData = ctx.getImageData(0, 0, w, h);
      const decoded = decodeQrFromImageData(imageData);

      if (!decoded) {
        setPhotoScanStatus(
          'No QR code was detected in that photo. Center the QR code clearly or type the Token Number.'
        );
        return;
      }

      setPhotoScanStatus(`Decoded QR: ${decoded}`);
      setManualCode(decoded);
      await handleSubmitCode(decoded);
    } catch (err) {
      setPhotoScanStatus(
        err instanceof Error ? err.message : 'Unable to scan QR from photo.'
      );
    }
  };

  // Sample quick-test tokens for rapid counter verification & QA
  const samplePending = tokens.find(
    (t) => t.category === 'Participant' && t.status === 'Pending'
  );
  const sampleCollected = tokens.find(
    (t) => t.category === 'Participant' && t.status === 'Collected'
  );

  const matchingJudgeGuestTokens =
    manualCode.trim().length >= 2
      ? filterTokensByQuery(
          tokens.filter((t) => !requiresQrCode(t.category) && t.status === 'Pending'),
          manualCode
        ).slice(0, 3)
      : [];

  const handleAutoApproveJudgeGuest = async (tokenId: string) => {
    if (isProcessingRef.current || activeRemaining <= 0) return;
    isProcessingRef.current = true;
    setIsProcessing(true);
    try {
      const outcome = await verifyAndCollect({
        codeOrTokenId: tokenId,
        byTokenId: true,
        mode: 'NAME_AUTO_VERIFY',
        counterId: activeCounterId,
      });
      setLastOutcome(outcome);
      if (outcome.ok) {
        setManualCode('');
      }
    } finally {
      isProcessingRef.current = false;
      setIsProcessing(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
            Single-Use QR Token Scanner
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Scan Participant, Volunteer, and registered member QR codes with atomic duplicate lock.
            (Judges &amp; VIP Guests verify by name without QR.)
          </p>
        </div>

        <div className="flex items-center gap-2">
          <label htmlFor="scanner-counter-select" className="text-xs font-medium text-slate-700">
            Serving Counter:
          </label>
          <select
            id="scanner-counter-select"
            value={activeCounterId}
            onChange={(e) => setActiveCounterId(e.target.value)}
            className="px-3 py-2 bg-white border border-slate-300 rounded-md text-xs font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-700"
          >
            {counters.map((c) => (
              <option key={c.id} value={c.id}>
                {c.code} · {c.name} ({c.status})
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Counter Paused / Closed / Out-of-Stock Alert */}
      {isCounterBlocked && activeCounter && (
        <div
          role="alert"
          data-testid="counter-blocked-banner"
          className="bg-amber-50 border border-amber-300 rounded-lg p-4 flex flex-wrap items-center justify-between gap-3 text-amber-950"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
            <div className="text-xs leading-relaxed">
              <p className="font-bold text-sm">
                {activeRemaining <= 0
                  ? `${activeCounter.name} (${activeCounter.code}) is out of meal stock (Paused)`
                  : `${activeCounter.name} (${activeCounter.code}) is ${activeCounter.status}`}
              </p>
              <p className="mt-0.5 text-amber-900">
                {activeRemaining <= 0
                  ? 'Remaining meal stock reached 0 and this counter was automatically paused. Switch to an Active counter or ask an Admin to increase its meal allocation.'
                  : 'Serving is disabled while this counter is not Active. Start this counter or switch to an Active counter above to continue scanning.'}
              </p>
            </div>
          </div>
          {currentUser &&
            ROLE_PERMISSIONS[currentUser.role].canManagePeople &&
            activeRemaining > 0 && (
              <button
                type="button"
                onClick={() => void updateCounter(activeCounter.id, { status: 'Active' })}
                className="px-3 py-1.5 bg-emerald-700 text-white text-xs font-medium rounded-md hover:bg-emerald-800 cursor-pointer shrink-0"
              >
                Start Counter
              </button>
            )}
        </div>
      )}

      {/* 3-Second Anti-Double-Scan Cooldown Banner */}
      {isCooldownActive && (
        <div
          role="status"
          data-testid="scan-cooldown-banner"
          className="bg-slate-900 text-white border border-slate-700 rounded-lg px-4 py-3 flex items-center justify-between gap-3 text-xs"
        >
          <span className="font-medium">
            Scanner cooldown active to prevent accidental double-scans...
          </span>
          <span className="font-mono font-bold text-emerald-400 tabular-nums whitespace-nowrap">
            Wait {cooldownSeconds}s
          </span>
        </div>
      )}

      {/* Verification Outcome Banner */}
      {lastOutcome && (
        <div
          role="status"
          data-testid="scan-result-banner"
          className={`border rounded-lg p-5 flex items-start gap-4 ${
            lastOutcome.ok
              ? 'bg-emerald-50 border-emerald-300 text-emerald-950'
              : lastOutcome.code === 'ALREADY_COLLECTED'
              ? 'bg-red-50 border-red-300 text-red-950'
              : 'bg-amber-50 border-amber-300 text-amber-950'
          }`}
        >
          {lastOutcome.ok ? (
            <CheckCircle2 className="w-7 h-7 text-emerald-700 shrink-0 mt-0.5" />
          ) : lastOutcome.code === 'ALREADY_COLLECTED' ? (
            <ShieldAlert className="w-7 h-7 text-red-700 shrink-0 mt-0.5" />
          ) : (
            <AlertTriangle className="w-7 h-7 text-amber-700 shrink-0 mt-0.5" />
          )}
          <div className="flex-1 min-w-0">
            <h2 className="text-lg font-bold">{lastOutcome.headline}</h2>
            <p className="text-sm mt-1">{lastOutcome.message}</p>
            {lastOutcome.matchedToken && (
              <div className="mt-3 pt-3 border-t border-black/10 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-mono">
                <span>Token: {lastOutcome.matchedToken.tokenNumber}</span>
                <span aria-hidden="true">·</span>
                <span>Category: {lastOutcome.matchedToken.category}</span>
                <span aria-hidden="true">·</span>
                <span>Status: {lastOutcome.matchedToken.status}</span>
                {lastOutcome.matchedToken.collectedCounterId && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>Counter ID: {lastOutcome.matchedToken.collectedCounterId}</span>
                  </>
                )}
                {lastOutcome.matchedToken.collectedByUid && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>Operator/Volunteer ID: {lastOutcome.matchedToken.collectedByUid}</span>
                  </>
                )}
                {lastOutcome.matchedToken.collectedAt && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>
                      Time: {formatBdtTime(lastOutcome.matchedToken.collectedAt, { includeSeconds: true })}
                    </span>
                  </>
                )}
              </div>
            )}
            {lastOutcome.headline === 'Name Search Verification Required' &&
              lastOutcome.matchedToken &&
              lastOutcome.matchedToken.status === 'Pending' &&
              currentUser &&
              ROLE_PERMISSIONS[currentUser.role].canAutoVerifyJudgeGuest && (
                <div className="mt-3">
                  <button
                    type="button"
                    disabled={isProcessing || activeRemaining <= 0}
                    onClick={() => void handleAutoApproveJudgeGuest(lastOutcome.matchedToken!.id)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-emerald-700 text-white text-xs font-medium rounded-md hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Auto-Approve {lastOutcome.matchedToken.fullName} at{' '}
                    {activeCounter?.code || 'Selected Counter'}
                  </button>
                </div>
              )}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: HTML5 Camera Viewport */}
        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-lg p-5 flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div className="flex items-center gap-2">
              <Camera className="w-4 h-4 text-slate-700" />
              <h2 className="text-base font-semibold text-slate-900">
                Live Camera Scanner
              </h2>
            </div>

            <div className="flex items-center gap-2">
              <input
                ref={photoInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                onChange={(e) => void handlePhotoCapture(e)}
                className="hidden"
                aria-label="Capture or upload QR code image"
              />
              <button
                type="button"
                disabled={isProcessing || isCooldownActive || isCounterBlocked}
                onClick={() => photoInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-300 bg-white text-slate-700 text-xs font-medium rounded-md hover:bg-slate-50 disabled:opacity-50 transition-colors cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                Photo / Upload QR
              </button>

              {cameraActive ? (
                <button
                  type="button"
                  onClick={stopCamera}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-red-700 text-white text-xs font-medium rounded-md hover:bg-red-800 transition-colors cursor-pointer"
                >
                  <CameraOff className="w-3.5 h-3.5" />
                  Stop Camera
                </button>
              ) : (
                <button
                  type="button"
                  disabled={cameraStarting}
                  onClick={() => void startCamera()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#0A192F] text-white text-xs font-medium rounded-md hover:bg-slate-800 disabled:opacity-60 transition-colors cursor-pointer"
                >
                  {cameraStarting ? (
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Camera className="w-3.5 h-3.5" />
                  )}
                  {cameraStarting ? 'Starting...' : 'Start Camera'}
                </button>
              )}
            </div>
          </div>

          {devices.length > 1 && (
            <div className="mb-3 flex items-center gap-2">
              <label htmlFor="camera-device-select" className="text-xs font-medium text-slate-600 shrink-0">
                Camera Lens:
              </label>
              <select
                id="camera-device-select"
                value={selectedDeviceId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setSelectedDeviceId(nextId);
                  if (cameraActive) {
                    void startCamera(nextId);
                  }
                }}
                className="flex-1 px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded text-xs text-slate-800"
              >
                <option value="">Auto (Rear / Default Camera)</option>
                {devices.map((dev) => (
                  <option key={dev.deviceId} value={dev.deviceId}>
                    {dev.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="relative bg-slate-950 rounded-md overflow-hidden aspect-[4/3] flex items-center justify-center border border-slate-800">
            <video
              ref={videoRef}
              playsInline
              muted
              autoPlay
              onLoadedMetadata={() => setVideoReady(true)}
              className={cameraActive ? 'w-full h-full object-cover' : 'hidden'}
            />

            {cameraActive && !videoReady && (
              <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-950/90 text-slate-200 px-6 text-center">
                <RefreshCw className="w-8 h-8 text-emerald-400 animate-spin mb-2" />
                <p className="text-xs font-medium">Initializing camera stream...</p>
              </div>
            )}

            {cameraActive && videoReady && (
              <div className="absolute inset-8 border-2 border-emerald-400/70 rounded-md pointer-events-none flex items-center justify-center">
                <ScanLine className="w-8 h-8 text-emerald-400/80" />
              </div>
            )}

            {!cameraActive && (
              <div className="text-center px-6 py-8">
                <QrCode className="w-12 h-12 text-slate-500 mx-auto mb-3" />
                <p className="text-sm font-medium text-slate-200">
                  Camera Feed Standby
                </p>
                <p className="text-xs text-slate-400 mt-1 max-w-xs mx-auto">
                  Tap <strong>Start Camera</strong> for live QR scanning, or use{' '}
                  <strong>Photo / Upload QR</strong> to scan directly from your device camera or
                  screenshot.
                </p>
              </div>
            )}
            <canvas ref={canvasRef} className="hidden" />
          </div>

          {cameraError && (
            <div
              role="alert"
              className="mt-3 text-xs text-amber-950 bg-amber-50 border border-amber-200 rounded-md p-3.5 space-y-2.5"
            >
              <div>
                <p className="font-semibold text-sm text-amber-950">{cameraError.message}</p>
                <p className="text-amber-800 mt-0.5">{cameraError.hint}</p>
              </div>
              {cameraError.steps.length > 0 && (
                <ol className="list-decimal list-inside space-y-1 text-amber-900">
                  {cameraError.steps.map((step, idx) => (
                    <li key={idx}>{step}</li>
                  ))}
                </ol>
              )}
              <div className="flex flex-wrap items-center gap-2 pt-1">
                {typeof window !== 'undefined' && (
                  <a
                    href={window.location.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#0A192F] text-white text-xs font-medium rounded-md hover:bg-slate-800 transition-colors"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    Open in Full Tab
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => photoInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-700 text-white text-xs font-medium rounded-md hover:bg-emerald-800 transition-colors cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  Photo / Upload QR
                </button>
                <button
                  type="button"
                  onClick={() => void startCamera()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-amber-300 bg-white text-amber-900 text-xs font-medium rounded-md hover:bg-amber-100 transition-colors cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Retry Camera
                </button>
              </div>
            </div>
          )}

          {photoScanStatus && (
            <p className="mt-3 text-xs text-slate-700 bg-slate-100 border border-slate-200 rounded-md p-2.5">
              {photoScanStatus}
            </p>
          )}
        </div>

        {/* Right: Rapid Barcode / Manual Token Input + Counter Live Telemetry */}
        <div className="lg:col-span-6 space-y-6">
          <div className="bg-white border border-slate-200 rounded-lg p-5">
            <h2 className="text-base font-semibold text-slate-900 mb-1">
              Barcode / Manual QR Verification
            </h2>
            <p className="text-xs text-slate-500 mb-4">
              Supports hardware USB QR scanners, Token Numbers (BAUST-27-XXXX), or QR payload IDs.
            </p>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleSubmitCode(manualCode);
              }}
              className="space-y-3"
            >
              <div>
                <label
                  htmlFor="qr-code-input"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  QR Code or Token Number
                </label>
                <input
                  id="qr-code-input"
                  type="text"
                  value={manualCode}
                  onChange={(e) => setManualCode(e.target.value)}
                  placeholder="e.g. BNCF27-PAR-1001 or BAUST-27-1001"
                  className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-md font-mono text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-700"
                />
              </div>

              <button
                type="submit"
                disabled={isProcessing || isCooldownActive || isCounterBlocked || !manualCode.trim()}
                className="w-full flex items-center justify-center gap-2 px-4 py-2.5 bg-emerald-700 text-white text-sm font-medium rounded-md hover:bg-emerald-800 disabled:opacity-50 transition-colors cursor-pointer"
              >
                <QrCode className="w-4 h-4" />
                {isCooldownActive
                  ? `Cooldown (${cooldownSeconds}s)...`
                  : isCounterBlocked
                  ? `Counter ${activeCounter?.status || 'Unavailable'}`
                  : 'Verify & Dispatch Meal'}
              </button>
            </form>

            {matchingJudgeGuestTokens.length > 0 &&
              currentUser &&
              ROLE_PERMISSIONS[currentUser.role].canAutoVerifyJudgeGuest && (
                <div className="mt-3 p-3 bg-emerald-50 border border-emerald-200 rounded-md space-y-2">
                  <p className="text-[11px] font-semibold text-emerald-950">
                    Judge / VIP &amp; Guest Match — Auto-Approved on Any Counter (
                    {activeCounter?.code || 'Select Counter'}):
                  </p>
                  <div className="space-y-1.5">
                    {matchingJudgeGuestTokens.map((t) => (
                      <div
                        key={t.id}
                        className="flex items-center justify-between gap-2 bg-white border border-emerald-200 rounded px-2.5 py-1.5 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="font-semibold text-slate-900 truncate">{t.fullName}</p>
                          <p className="text-[11px] text-slate-500">
                            {t.subCategory || t.category} · {t.registrationId}
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={isProcessing || activeRemaining <= 0}
                          onClick={() => void handleAutoApproveJudgeGuest(t.id)}
                          className="px-2.5 py-1 bg-emerald-700 text-white text-[11px] font-medium rounded hover:bg-emerald-800 disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
                        >
                          Auto-Approve
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

            {/* Quick Verification Shortcuts */}
            <div className="mt-5 pt-4 border-t border-slate-200">
              <p className="text-xs font-medium text-slate-600 mb-2">
                Quick Counter Test Codes
              </p>
              <div className="flex flex-wrap gap-2">
                {samplePending && samplePending.qrCode && (
                  <button
                    type="button"
                    disabled={isProcessing || isCooldownActive || isCounterBlocked}
                    onClick={() => void handleSubmitCode(samplePending.qrCode!)}
                    className="px-2.5 py-1.5 text-xs font-mono bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-300 rounded disabled:opacity-50 cursor-pointer"
                  >
                    Scan Pending ({samplePending.qrCode})
                  </button>
                )}
                {sampleCollected && sampleCollected.qrCode && (
                  <button
                    type="button"
                    disabled={isProcessing || isCooldownActive || isCounterBlocked}
                    onClick={() => void handleSubmitCode(sampleCollected.qrCode!)}
                    className="px-2.5 py-1.5 text-xs font-mono bg-red-50 hover:bg-red-100 text-red-800 border border-red-200 rounded disabled:opacity-50 cursor-pointer"
                  >
                    Test Duplicate ({sampleCollected.qrCode})
                  </button>
                )}
                <button
                  type="button"
                  disabled={isProcessing || isCooldownActive || isCounterBlocked}
                  onClick={() => void handleSubmitCode('INVALID-QR-0000')}
                  className="px-2.5 py-1.5 text-xs font-mono bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 rounded disabled:opacity-50 cursor-pointer"
                >
                  Test Invalid QR
                </button>
              </div>
            </div>
          </div>

          {/* Active Counter Telemetry Card */}
          {activeCounter && (
            <div className="bg-white border border-slate-200 rounded-lg p-5">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-sm font-semibold text-slate-900">
                  Selected Station · {activeCounter.name}
                </h3>
                <span
                  className={`text-xs font-mono font-semibold ${
                    activeCounter.status === 'Active'
                      ? 'text-emerald-700'
                      : activeCounter.status === 'Paused'
                      ? 'text-amber-700'
                      : 'text-red-700'
                  }`}
                >
                  {activeCounter.status}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div className="p-3 bg-slate-50 rounded">
                  <p className="text-xs text-slate-500">Served Today</p>
                  <p className="font-mono text-xl font-semibold text-slate-900 tabular-nums mt-0.5">
                    {activeCounter.servedCount}
                  </p>
                </div>
                <div className="p-3 bg-slate-50 rounded">
                  <p className="text-xs text-slate-500">Remaining</p>
                  <p className="font-mono text-xl font-semibold text-[#0A192F] tabular-nums mt-0.5">
                    {Math.max(activeCounter.allocatedMeals - activeCounter.servedCount, 0)}
                  </p>
                </div>
                <div className="p-3 bg-slate-50 rounded">
                  <p className="text-xs text-slate-500">Duplicates</p>
                  <p className="font-mono text-xl font-semibold text-red-700 tabular-nums mt-0.5">
                    {activeCounter.duplicateAttempts}
                  </p>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

