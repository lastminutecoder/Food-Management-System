import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const GOOGLE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';
const SUPER_ADMIN_GOOGLE_EMAIL = '0802510405101022@baust.edu.bd';

interface CertCache {
  certs: Record<string, string>;
  expiresAtMs: number;
}

let certCache: CertCache | null = null;

function readFirebaseProjectId(): string {
  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    const raw = fs.readFileSync(configPath, 'utf8');
    const parsed = JSON.parse(raw) as { projectId?: string };
    return (parsed.projectId || '').trim();
  } catch {
    return '';
  }
}

function parseMaxAgeSeconds(cacheControl: string | null): number {
  if (!cacheControl) return 300;
  const match = cacheControl.match(/max-age=(\d+)/i);
  if (!match) return 300;
  const seconds = Number(match[1]);
  if (!Number.isFinite(seconds)) return 300;
  return Math.max(60, Math.min(seconds, 3600));
}

async function fetchGooglePublicCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (certCache && certCache.expiresAtMs > now) {
    return certCache.certs;
  }
  const response = await fetch(GOOGLE_CERTS_URL);
  if (!response.ok) {
    throw new Error(`Failed to fetch Firebase signing certificates (${response.status}).`);
  }
  const certs = (await response.json()) as Record<string, string>;
  const maxAge = parseMaxAgeSeconds(response.headers.get('cache-control'));
  certCache = {
    certs,
    expiresAtMs: now + maxAge * 1000,
  };
  return certs;
}

export async function verifySuperAdminFirebaseToken(
  idToken: string,
  options?: { projectId?: string; getCerts?: () => Promise<Record<string, string>> }
): Promise<{ ok: true; email: string; uid: string } | { ok: false; status: number; error: string }> {
  const token = typeof idToken === 'string' ? idToken.trim() : '';
  const parts = token.split('.');
  if (parts.length !== 3 || parts.some((p) => p.length === 0)) {
    return { ok: false, status: 401, error: 'Malformed Firebase ID token.' };
  }

  const [headerB64, payloadB64, sigB64] = parts;
  let header: { alg?: string; kid?: string };
  let payload: {
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    email?: string;
    email_verified?: boolean;
  };

  try {
    header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8'));
    payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
  } catch {
    return { ok: false, status: 401, error: 'Invalid Firebase ID token encoding.' };
  }

  if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid) {
    return { ok: false, status: 401, error: 'Unsupported Firebase token signature algorithm.' };
  }

  const projectId = (options?.projectId || readFirebaseProjectId()).trim();
  if (!projectId) {
    return { ok: false, status: 500, error: 'Firebase project configuration unavailable.' };
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (payload.aud !== projectId) {
    return { ok: false, status: 401, error: 'Token audience mismatch.' };
  }
  if (payload.iss !== `https://securetoken.google.com/${projectId}`) {
    return { ok: false, status: 401, error: 'Token issuer mismatch.' };
  }
  if (typeof payload.sub !== 'string' || payload.sub.length === 0 || payload.sub.length > 128) {
    return { ok: false, status: 401, error: 'Invalid token subject.' };
  }
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    return { ok: false, status: 401, error: 'Firebase session expired. Please sign in again.' };
  }
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) {
    return { ok: false, status: 401, error: 'Invalid token issue timestamp.' };
  }

  let certs: Record<string, string>;
  try {
    certs = options?.getCerts ? await options.getCerts() : await fetchGooglePublicCerts();
  } catch {
    return { ok: false, status: 503, error: 'Unable to reach Firebase certificate authority.' };
  }

  const certPem = certs[header.kid];
  if (!certPem) {
    return { ok: false, status: 401, error: 'Unknown Firebase token signing key.' };
  }

  try {
    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${headerB64}.${payloadB64}`);
    verifier.end();
    const signatureValid = verifier.verify(certPem, Buffer.from(sigB64, 'base64url'));
    if (!signatureValid) {
      return { ok: false, status: 401, error: 'Invalid Firebase token signature.' };
    }
  } catch {
    return { ok: false, status: 401, error: 'Firebase signature verification failed.' };
  }

  const email = (payload.email || '').trim().toLowerCase();
  if (payload.email_verified !== true || email !== SUPER_ADMIN_GOOGLE_EMAIL) {
    return {
      ok: false,
      status: 403,
      error: `Only verified Super Admin (${SUPER_ADMIN_GOOGLE_EMAIL}) can unlock or reset credentials.`,
    };
  }

  return { ok: true, email, uid: payload.sub };
}
