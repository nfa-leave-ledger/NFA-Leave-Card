import assert from 'node:assert/strict';
import test from 'node:test';
import {
  formatFirebaseAuthError,
  maskEmailAddress,
  normalizeAuthEmail,
  validateEmployeeEmailInput,
  validatePasswordResetInput,
  validateSignInInput,
  validateSignUpInput,
} from './authHelpers';

test('normalizeAuthEmail trims whitespace and lowercases email', () => {
  assert.equal(normalizeAuthEmail('  Admin@Example.COM '), 'admin@example.com');
});

test('validateSignInInput validates required email and password', () => {
  assert.deepEqual(validateSignInInput('', ''), {
    email: 'Email address is required.',
    password: 'Password is required.',
  });
  assert.deepEqual(validateSignInInput('bad-email', 'secret123'), {
    email: 'Please enter a valid email address.',
  });
  assert.deepEqual(validateSignInInput('user@nfa.gov.ph', 'secret123'), {});
});

test('validateSignUpInput checks email, password length, and confirmation match', () => {
  assert.deepEqual(validateSignUpInput('Juan Dela Cruz', 'juan@nfa.gov.ph', '12345', '123456'), {
    password: 'Password must be at least 6 characters.',
    confirmPassword: 'Passwords do not match.',
  });

  assert.deepEqual(validateSignUpInput('Juan Dela Cruz', 'juan@nfa.gov.ph', 'secret123', 'secret123'), {});
});

test('validatePasswordResetInput validates email format', () => {
  assert.deepEqual(validatePasswordResetInput(''), {
    email: 'Email address is required.',
  });
  assert.deepEqual(validatePasswordResetInput('invalid'), {
    email: 'Please enter a valid email address.',
  });
  assert.deepEqual(validatePasswordResetInput('employee@gmail.com'), {});
});

test('formatFirebaseAuthError maps Firebase Auth error codes to friendly messages', () => {
  assert.equal(
    formatFirebaseAuthError({ code: 'auth/invalid-credential' }),
    'Incorrect email or password. Please check your credentials and try again.',
  );
  assert.equal(
    formatFirebaseAuthError({ code: 'auth/email-already-in-use' }),
    'An account with this email already exists. Try signing in or resetting your password.',
  );
  assert.match(
    formatFirebaseAuthError({ code: 'auth/operation-not-allowed' }),
    /Email\/Password provider in Firebase Console/,
  );
  assert.equal(
    formatFirebaseAuthError(new Error('Firebase: Error (auth/too-many-requests).')),
    'Too many attempts. Please wait a few minutes and try again.',
  );
  const unauthorizedMsg = formatFirebaseAuthError(
    { code: 'auth/unauthorized-domain' },
    'Google sign-in failed.',
    'myuser.github.io',
  );
  assert.match(unauthorizedMsg, /myuser\.github\.io/);
  assert.match(unauthorizedMsg, /Authorized domains/i);
  assert.match(
    formatFirebaseAuthError({ code: 'auth/operation-not-supported-in-this-environment' }),
    /Email and Password/,
  );
  assert.match(formatFirebaseAuthError({ code: 'auth/expired-action-code' }), /expired/i);
  assert.match(formatFirebaseAuthError({ code: 'auth/invalid-action-code' }), /invalid/i);
  assert.match(
    formatFirebaseAuthError({ code: 'auth/unauthorized-continue-uri' }),
    /Authorized domains/i,
  );
  assert.match(formatFirebaseAuthError({ code: 'auth/user-token-expired' }), /session expired/i);
  assert.match(formatFirebaseAuthError({ code: 'auth/missing-email' }), /email address/i);
});

test('validateEmployeeEmailInput and maskEmailAddress validate and mask employee emails safely', () => {
  assert.equal(validateEmployeeEmailInput(''), 'Please enter an email address to verify.');
  assert.equal(validateEmployeeEmailInput('not-an-email'), 'Please enter a valid email address.');
  assert.equal(validateEmployeeEmailInput('amoyan@gmail.com'), null);

  assert.equal(maskEmailAddress(''), '');
  assert.equal(maskEmailAddress('a@gmail.com'), 'a*@gmail.com');
  assert.equal(maskEmailAddress('ab@gmail.com'), 'a*@gmail.com');
  assert.equal(maskEmailAddress('amoyan@gmail.com'), 'a***n@gmail.com');
});

