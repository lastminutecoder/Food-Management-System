import jsQR from 'jsqr';

export interface CameraErrorContext {
  isSecureContext: boolean;
  inIframe: boolean;
  hasMediaDevices: boolean;
  permissionState?: 'granted' | 'denied' | 'prompt' | 'unknown';
}

export interface ClassifiedCameraError {
  code:
    | 'UNSUPPORTED_CONTEXT'
    | 'PERMISSION_DENIED'
    | 'NO_CAMERA_FOUND'
    | 'CAMERA_IN_USE'
    | 'OVERCONSTRAINED'
    | 'IFRAME_BLOCKED'
    | 'UNKNOWN';
  message: string;
  hint: string;
  steps: string[];
}

export function buildCameraConstraintsList(preferredDeviceId?: string): MediaStreamConstraints[] {
  const list: MediaStreamConstraints[] = [];
  if (preferredDeviceId && preferredDeviceId.trim().length > 0) {
    list.push({
      video: {
        deviceId: { exact: preferredDeviceId.trim() },
        width: { ideal: 1280 },
        height: { ideal: 720 },
      },
      audio: false,
    });
  }
  list.push({
    video: {
      facingMode: { ideal: 'environment' },
      width: { ideal: 1280 },
      height: { ideal: 720 },
    },
    audio: false,
  });
  list.push({
    video: true,
    audio: false,
  });
  return list;
}

export function shouldRetryNextConstraint(err: unknown): boolean {
  const name = extractErrorName(err);
  return (
    name === 'OverconstrainedError' ||
    name === 'ConstraintNotSatisfiedError' ||
    name === 'NotFoundError' ||
    name === 'DevicesNotFoundError' ||
    name === 'AbortError'
  );
}

function extractErrorName(err: unknown): string {
  if (!err || typeof err !== 'object') return '';
  if ('name' in err && typeof (err as { name?: unknown }).name === 'string') {
    return (err as { name: string }).name;
  }
  return '';
}

function extractErrorMessage(err: unknown): string {
  if (!err) return '';
  if (typeof err === 'string') return err;
  if (typeof err === 'object' && 'message' in err && typeof (err as { message?: unknown }).message === 'string') {
    return (err as { message: string }).message;
  }
  return '';
}

export function classifyCameraError(
  err: unknown,
  ctx: CameraErrorContext
): ClassifiedCameraError {
  if (!ctx.isSecureContext || !ctx.hasMediaDevices) {
    return {
      code: 'UNSUPPORTED_CONTEXT',
      message: 'Live browser camera requires a secure HTTPS (or localhost) connection.',
      hint: 'Open the HTTPS app URL in Chrome/Safari, or use Photo / Upload QR or the scanner input field.',
      steps: [
        'Use the HTTPS App URL instead of a plain HTTP link.',
        'Or tap "Photo / Upload QR" to scan using your device camera/gallery.',
      ],
    };
  }

  const name = extractErrorName(err);
  const rawMsg = extractErrorMessage(err).toLowerCase();

  if (
    name === 'NotAllowedError' ||
    name === 'PermissionDeniedError' ||
    name === 'SecurityError' ||
    rawMsg.includes('permission') ||
    rawMsg.includes('not allowed')
  ) {
    if (ctx.inIframe) {
      return {
        code: 'IFRAME_BLOCKED',
        message: 'Live camera is blocked inside this embedded preview window.',
        hint: 'Embedded preview frames often restrict live camera streams. Open the app in a full browser tab to enable the live scanner immediately.',
        steps: [
          'Click "Open in Full Tab" below (or paste the Shared App URL in Chrome/Safari).',
          'When prompted by the browser, tap "Allow" for Camera access.',
          'In the embedded preview, you can also tap "Photo / Upload QR" to capture and scan a QR photo right away.',
        ],
      };
    }
    return {
      code: 'PERMISSION_DENIED',
      message:
        ctx.permissionState === 'denied'
          ? 'Camera permission is currently set to Block in your browser.'
          : 'Camera permission was dismissed or denied.',
      hint: 'Allow camera permission for this site in your browser address bar, then click Retry Camera.',
      steps: [
        'Click the Lock / Site Settings icon to the left of the browser address bar.',
        'Change "Camera" from Block/Ask to "Allow".',
        'Click "Retry Camera" below (or tap "Photo / Upload QR" as an instant fallback).',
      ],
    };
  }

  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return {
      code: 'NO_CAMERA_FOUND',
      message: 'No camera device was detected on this computer or phone.',
      hint: 'Connect a webcam, or use a USB barcode scanner / "Photo / Upload QR".',
      steps: [
        'Connect or enable a built-in/USB camera in OS privacy settings.',
        'Or use "Photo / Upload QR" or a hardware USB QR scanner on the right.',
      ],
    };
  }

  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return {
      code: 'CAMERA_IN_USE',
      message: 'Camera is currently in use by another app or browser tab.',
      hint: 'Close other apps/tabs using the camera and click Retry Camera.',
      steps: [
        'Close Zoom, Google Meet, OBS, or other browser tabs using the camera.',
        'Click "Retry Camera" below.',
      ],
    };
  }

  if (name === 'OverconstrainedError' || name === 'ConstraintNotSatisfiedError') {
    return {
      code: 'OVERCONSTRAINED',
      message: 'Selected camera could not start with the requested resolution or lens.',
      hint: 'Switch to Auto/Default camera or use "Photo / Upload QR".',
      steps: [
        'Set Camera Lens to "Auto (Rear / Default Camera)".',
        'Click "Retry Camera".',
      ],
    };
  }

  return {
    code: 'UNKNOWN',
    message: 'Unable to start live camera feed in this browser.',
    hint: 'Open in a full browser tab, tap "Photo / Upload QR", or enter the Token Number on the right.',
    steps: [
      'Click "Open in Full Tab" or tap "Photo / Upload QR".',
      'Hardware USB QR scanners and manual Token Number entry also work without camera access.',
    ],
  };
}

export function decodeQrFromImageData(imageData: ImageData): string | null {
  const result = jsQR(imageData.data, imageData.width, imageData.height, {
    inversionAttempts: 'attemptBoth',
  });
  return result?.data ? result.data.trim() : null;
}
