const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function isValidEmail(email: string): boolean {
  const cleaned = normalizeEmail(email);
  return cleaned.length >= 3 && cleaned.length <= 200 && EMAIL_REGEX.test(cleaned);
}

export function validateSuperAdminSetupForm(input: {
  email: string;
  password: string;
  confirmPassword: string;
}): { valid: boolean; error?: string } {
  if (!isValidEmail(input.email)) {
    return { valid: false, error: 'Enter a valid email address.' };
  }
  if (typeof input.password !== 'string' || input.password.length < 6) {
    return { valid: false, error: 'Password must be at least 6 characters.' };
  }
  if (input.password.length > 128) {
    return { valid: false, error: 'Password must be 128 characters or fewer.' };
  }
  if (input.password !== input.confirmPassword) {
    return { valid: false, error: 'Password and Confirm Password do not match.' };
  }
  return { valid: true };
}

export async function sha256Hex(raw: string): Promise<string> {
  const bytes = new TextEncoder().encode(raw);
  const hashBuffer = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function mapFirebaseAuthError(error: unknown): string {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code || '')
      : '';
  switch (code) {
    case 'auth/invalid-email':
      return 'Invalid email address format.';
    case 'auth/user-disabled':
      return 'This account has been disabled. Contact the Super Admin.';
    case 'auth/user-not-found':
    case 'auth/wrong-password':
    case 'auth/invalid-credential':
      return 'Invalid email or password.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists in Firebase Authentication.';
    case 'auth/weak-password':
      return 'Password must be at least 6 characters.';
    case 'auth/operation-not-allowed':
      return 'Email/Password sign-in is not enabled in Firebase Authentication Console.';
    case 'auth/too-many-requests':
      return 'Too many failed attempts. Please wait a few minutes and try again.';
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return 'Google sign-in popup was closed before completing authentication.';
    case 'auth/network-request-failed':
      return 'Network error while contacting Firebase Authentication. Check your connection.';
    default:
      return error instanceof Error && error.message
        ? error.message
        : 'Authentication failed. Please try again.';
  }
}
