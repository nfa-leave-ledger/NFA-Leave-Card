import { isValidEmailAddress, maskEmailAddress } from './firestorePayloads';
export { maskEmailAddress };

export interface AuthValidationErrors {
  displayName?: string;
  email?: string;
  password?: string;
  confirmPassword?: string;
}

export function normalizeAuthEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function validateSignInInput(email: string, password: string): AuthValidationErrors {
  const errors: AuthValidationErrors = {};
  const normalizedEmail = normalizeAuthEmail(email);

  if (!normalizedEmail) {
    errors.email = 'Email address is required.';
  } else if (!isValidEmailAddress(normalizedEmail)) {
    errors.email = 'Please enter a valid email address.';
  }

  if (!password) {
    errors.password = 'Password is required.';
  }

  return errors;
}

export function validateSignUpInput(
  displayName: string,
  email: string,
  password: string,
  confirmPassword: string,
): AuthValidationErrors {
  const errors: AuthValidationErrors = {};
  const trimmedName = displayName.trim();
  const normalizedEmail = normalizeAuthEmail(email);

  if (trimmedName.length > 120) {
    errors.displayName = 'Full name must be 120 characters or fewer.';
  }

  if (!normalizedEmail) {
    errors.email = 'Email address is required.';
  } else if (!isValidEmailAddress(normalizedEmail)) {
    errors.email = 'Please enter a valid email address.';
  }

  if (!password) {
    errors.password = 'Password is required.';
  } else if (password.length < 6) {
    errors.password = 'Password must be at least 6 characters.';
  } else if (password.length > 128) {
    errors.password = 'Password must be 128 characters or fewer.';
  }

  if (!confirmPassword) {
    errors.confirmPassword = 'Please confirm your password.';
  } else if (confirmPassword !== password) {
    errors.confirmPassword = 'Passwords do not match.';
  }

  return errors;
}

export function validatePasswordResetInput(email: string): AuthValidationErrors {
  const errors: AuthValidationErrors = {};
  const normalizedEmail = normalizeAuthEmail(email);

  if (!normalizedEmail) {
    errors.email = 'Email address is required.';
  } else if (!isValidEmailAddress(normalizedEmail)) {
    errors.email = 'Please enter a valid email address.';
  }

  return errors;
}

export function validateEmployeeEmailInput(email: string): string | null {
  const normalized = normalizeAuthEmail(email);
  if (!normalized) {
    return 'Please enter an email address to verify.';
  }
  if (!isValidEmailAddress(normalized)) {
    return 'Please enter a valid email address.';
  }
  return null;
}

export function buildEmailVerificationContinueUrl(): string {
  if (typeof window === 'undefined' || !window.location) {
    return 'http://localhost:3000/';
  }
  return `${window.location.origin}${window.location.pathname}`;
}

const AUTH_ERROR_MAP: Record<string, string> = {
  'auth/invalid-credential': 'Incorrect email or password. Please check your credentials and try again.',
  'auth/wrong-password': 'Incorrect email or password. Please check your credentials and try again.',
  'auth/user-not-found': 'Incorrect email or password. Please check your credentials and try again.',
  'auth/invalid-email': 'Please enter a valid email address.',
  'auth/email-already-in-use':
    'An account with this email already exists. Try signing in or resetting your password.',
  'auth/weak-password': 'Password is too weak. Please use at least 6 characters.',
  'auth/operation-not-allowed':
    'Email/Password sign-in is not yet enabled in Firebase Authentication. Enable the Email/Password provider in Firebase Console.',
  'auth/too-many-requests': 'Too many attempts. Please wait a few minutes and try again.',
  'auth/user-disabled': 'This account has been disabled. Please contact your administrator.',
  'auth/popup-closed-by-user': 'Sign-in popup was closed before completing login. Please try again.',
  'auth/cancelled-popup-request': 'Sign-in popup was closed before completing login. Please try again.',
  'auth/user-cancelled': 'Google sign-in was cancelled. Please try again.',
  'auth/popup-blocked': 'Your browser blocked the Google sign-in popup. Please allow popups for this site.',
  'auth/operation-not-supported-in-this-environment':
    'Google sign-in popup is not supported in this browser environment. Try opening the site directly in a standard browser tab or sign in with Email and Password.',
  'auth/web-storage-unsupported':
    'Browser storage or third-party cookies are disabled, which prevents Google sign-in. Enable cookies/storage or sign in with Email and Password.',
  'auth/network-request-failed':
    'Network error while contacting the authentication service. Please check your connection and try again.',
  'auth/requires-recent-login': 'Please re-authenticate first, then retry updating your email.',
  'auth/invalid-action-code':
    'This verification link is invalid or has already been used. Please send a new verification link.',
  'auth/expired-action-code':
    'This verification link has expired. Please request a fresh verification link.',
  'auth/unauthorized-continue-uri':
    'Email verification links are blocked because this site domain is not in Firebase Authorized Domains. Add the domain in Firebase Console → Authentication → Settings → Authorized domains.',
  'auth/invalid-continue-uri':
    'The email verification redirect URL is invalid. Please reload the app and try again.',
  'auth/missing-continue-uri':
    'The email verification redirect URL is missing. Please reload the app and try again.',
  'auth/missing-email': 'Please enter an email address first.',
  'auth/admin-restricted-operation':
    'This sign-in or verification method is currently restricted in Firebase Authentication settings.',
  'auth/user-token-expired':
    'Your sign-in session expired (for example, after an email or password change). Please sign in again.',
};

function extractAuthErrorCode(error: unknown): string {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code ?? '')
      : '';
  if (code) return code;

  const rawMessage = error instanceof Error ? error.message : String(error ?? '');
  const codeMatch = rawMessage.match(/auth\/[a-z0-9-]+/);
  return codeMatch ? codeMatch[0] : '';
}

export function formatFirebaseAuthError(
  error: unknown,
  fallback = 'Authentication failed. Please try again.',
  currentHostname?: string,
): string {
  const code = extractAuthErrorCode(error);

  if (code === 'auth/unauthorized-domain') {
    const hostname =
      currentHostname ??
      (typeof window !== 'undefined' && window.location?.hostname ? window.location.hostname : '');
    const domainHint = hostname ? `"${hostname}"` : 'this site domain';
    return `Google Sign-In is blocked because ${domainHint} is not in Firebase Authorized Domains. Add ${domainHint} (hostname only, without https:// or /path) in Firebase Console → Authentication → Settings → Authorized domains, or sign in with Email & Password.`;
  }

  if (code && AUTH_ERROR_MAP[code]) {
    return AUTH_ERROR_MAP[code];
  }

  const rawMessage = error instanceof Error ? error.message : String(error ?? '');
  if (rawMessage && !rawMessage.startsWith('Firebase: Error')) {
    return rawMessage;
  }

  return fallback;
}
