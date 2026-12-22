import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Camera,
  CheckCircle2,
  Eye,
  EyeOff,
  Mail,
  Phone,
  RefreshCw,
  RotateCcw,
  Save,
  ScanLine,
  Send,
  Shield,
  X,
} from 'lucide-react';
import type { UserAccessRole, UserProfile } from '../types/leave';
import {
  normalizeAuthEmail,
  validateEmployeeEmailInput,
} from '../utils/authHelpers';
import type { ScannedCredentialFields } from '../utils/credentialScanner';
import {
  CONTACT_NUMBER_MAX_LENGTH,
  compressProfileImageFile,
  getSafeAvatarSrc,
  normalizeContactNumber,
  validateContactNumber,
} from '../utils/profileHelpers';
import { CredentialScannerModal } from './CredentialScannerModal';
import { PwaInstallAction } from './PwaInstallControl';

export interface EmailVerificationDraft {
  email: string;
  customPhotoURL: string;
  contactNumber: string;
  password?: string;
}

export interface EmailVerificationResult {
  status: 'link-sent' | 'password-link-sent' | 'requires-password-fallback' | 'requires-recent-login';
  message: string;
}

interface ProfileModalProps {
  isOpen: boolean;
  profile: UserProfile;
  role: UserAccessRole | null;
  hasVerifiedAuth: boolean;
  linkedCardEmailHint?: string;
  isSaving: boolean;
  onClose: () => void;
  onSave: (data: { customPhotoURL: string; contactNumber: string }) => Promise<void>;
  onSendEmailVerification?: (draft: EmailVerificationDraft) => Promise<EmailVerificationResult>;
  onVerifyWithGoogle?: (draft: { customPhotoURL: string; contactNumber: string }) => Promise<void>;
  onCheckEmailVerified?: (draft: {
    targetEmail: string;
    customPhotoURL: string;
    contactNumber: string;
  }) => Promise<{ verified: boolean; message: string }>;
  onReauthenticateGoogle?: () => Promise<void>;
}

export function ProfileModal({
  isOpen,
  profile,
  role,
  hasVerifiedAuth,
  linkedCardEmailHint,
  isSaving,
  onClose,
  onSave,
  onSendEmailVerification,
  onVerifyWithGoogle,
  onCheckEmailVerified,
  onReauthenticateGoogle,
}: ProfileModalProps) {
  const [customPhotoURL, setCustomPhotoURL] = useState(profile.customPhotoURL);
  const [contactNumber, setContactNumber] = useState(profile.contactNumber);
  const [emailInput, setEmailInput] = useState(profile.email);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showPasswordFallback, setShowPasswordFallback] = useState(false);
  const [needsRecentLogin, setNeedsRecentLogin] = useState(false);
  const [isProcessingImage, setIsProcessingImage] = useState(false);
  const [isVerifyingEmail, setIsVerifyingEmail] = useState(false);
  const [isCheckingVerified, setIsCheckingVerified] = useState(false);
  const [pendingVerificationEmail, setPendingVerificationEmail] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const wasOpenRef = useRef(false);
  const lastIdentityRef = useRef('');

  const currentVerifiedEmail = hasVerifiedAuth ? normalizeAuthEmail(profile.email) : '';
  const profileIdentity = `${profile.uid}|${hasVerifiedAuth ? '1' : '0'}|${normalizeAuthEmail(profile.email)}`;

  useEffect(() => {
    if (!isOpen) {
      wasOpenRef.current = false;
      return;
    }
    const justOpened = !wasOpenRef.current;
    const identityChanged = lastIdentityRef.current !== profileIdentity;
    if (!justOpened && !identityChanged) {
      return;
    }
    wasOpenRef.current = true;
    lastIdentityRef.current = profileIdentity;
    setCustomPhotoURL(profile.customPhotoURL);
    setContactNumber(profile.contactNumber);
    setEmailInput(hasVerifiedAuth ? profile.email : '');
    setPassword('');
    setConfirmPassword('');
    setShowPassword(false);
    setShowPasswordFallback(false);
    setNeedsRecentLogin(false);
    setPendingVerificationEmail(null);
    setError(null);
    setStatusMessage(null);
    setIsScannerOpen(false);
    setIsProcessingImage(false);
    setIsVerifyingEmail(false);
    setIsCheckingVerified(false);
  }, [isOpen, profileIdentity, profile, hasVerifiedAuth]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        e.key === 'Escape' &&
        !isScannerOpen &&
        !isSaving &&
        !isVerifyingEmail &&
        !isCheckingVerified
      ) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isScannerOpen, isSaving, isVerifyingEmail, isCheckingVerified, onClose]);

  if (!isOpen) {
    return null;
  }

  const effectiveAvatarSrc = getSafeAvatarSrc(customPhotoURL, profile.photoURL);
  const initialLetter = (profile.displayName || profile.email || 'U').slice(0, 1).toUpperCase();
  const roleLabel =
    role === 'admin' ? 'Administrator' : role === 'employee' ? 'Employee (Read-Only)' : 'Member';

  const normalizedEmailInput = normalizeAuthEmail(emailInput);
  const isCurrentEmailVerified =
    Boolean(currentVerifiedEmail) && normalizedEmailInput === currentVerifiedEmail;
  const hasUnverifiedEmailChange =
    normalizedEmailInput !== '' && normalizedEmailInput !== currentVerifiedEmail;

  const isBusy = isSaving || isProcessingImage || isVerifyingEmail || isCheckingVerified;

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setIsProcessingImage(true);
    setError(null);
    try {
      const compressedDataUrl = await compressProfileImageFile(file);
      setCustomPhotoURL(compressedDataUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to process selected photo.');
    } finally {
      setIsProcessingImage(false);
    }
  };

  const handleSendVerification = async () => {
    if (!onSendEmailVerification) return;
    setError(null);
    setStatusMessage(null);

    const emailError = validateEmployeeEmailInput(emailInput);
    if (emailError) {
      setError(emailError);
      return;
    }

    const contactError = validateContactNumber(contactNumber);
    if (contactError) {
      setError(contactError);
      return;
    }

    if (hasVerifiedAuth && normalizedEmailInput === currentVerifiedEmail) {
      setStatusMessage('This email address is already verified on your account.');
      return;
    }

    if (showPasswordFallback) {
      if (password.length < 6) {
        setError('Please enter a password of at least 6 characters to send a verification link.');
        return;
      }
      if (confirmPassword !== password) {
        setError('Passwords do not match.');
        return;
      }
    }

    setIsVerifyingEmail(true);
    try {
      const result = await onSendEmailVerification({
        email: normalizedEmailInput,
        customPhotoURL,
        contactNumber: normalizeContactNumber(contactNumber),
        password: showPasswordFallback ? password : undefined,
      });

      if (result.status === 'requires-password-fallback') {
        setShowPasswordFallback(true);
        setStatusMessage(result.message);
        return;
      }

      if (result.status === 'requires-recent-login') {
        setNeedsRecentLogin(true);
        setError(result.message);
        return;
      }

      setPendingVerificationEmail(normalizedEmailInput);
      setNeedsRecentLogin(false);
      setStatusMessage(result.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send verification link.');
    } finally {
      setIsVerifyingEmail(false);
    }
  };

  const handleVerifyGoogle = async () => {
    if (!onVerifyWithGoogle) return;
    const contactError = validateContactNumber(contactNumber);
    if (contactError) {
      setError(contactError);
      return;
    }

    setError(null);
    setStatusMessage(null);
    setIsVerifyingEmail(true);
    try {
      await onVerifyWithGoogle({
        customPhotoURL,
        contactNumber: normalizeContactNumber(contactNumber),
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google verification was cancelled.');
    } finally {
      setIsVerifyingEmail(false);
    }
  };

  const handleCheckVerified = async () => {
    if (!onCheckEmailVerified) return;
    setError(null);
    setStatusMessage(null);
    setIsCheckingVerified(true);
    try {
      const outcome = await onCheckEmailVerified({
        targetEmail: pendingVerificationEmail || normalizedEmailInput,
        customPhotoURL,
        contactNumber: normalizeContactNumber(contactNumber),
      });
      if (outcome.verified) {
        onClose();
      } else {
        setError(outcome.message);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not confirm email verification yet.');
    } finally {
      setIsCheckingVerified(false);
    }
  };

  const handleReauthAndRetry = async () => {
    if (!onReauthenticateGoogle) return;
    setError(null);
    setIsVerifyingEmail(true);
    try {
      await onReauthenticateGoogle();
      setNeedsRecentLogin(false);
      setStatusMessage('Identity confirmed. Click "Send Verification Link" again to continue.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to re-authenticate.');
    } finally {
      setIsVerifyingEmail(false);
    }
  };

  const handleScannedProfileContact = (credentials: ScannedCredentialFields) => {
    const updated: string[] = [];
    if (credentials.contactNumber) {
      setContactNumber(normalizeContactNumber(credentials.contactNumber));
      updated.push('contact number');
    }
    if (credentials.email) {
      setEmailInput(credentials.email);
      setShowPasswordFallback(false);
      setPendingVerificationEmail(null);
      updated.push('email address');
    }
    setError(null);
    if (updated.length > 0) {
      setStatusMessage(`Scanned and filled ${updated.join(' and ')} from image.`);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const contactValidationError = validateContactNumber(contactNumber);
    if (contactValidationError) {
      setError(contactValidationError);
      return;
    }

    if (hasUnverifiedEmailChange) {
      setError(
        'Please verify your new email address using "Send Verification Link" (or clear the email field) before saving.',
      );
      return;
    }

    setError(null);
    try {
      await onSave({
        customPhotoURL,
        contactNumber: normalizeContactNumber(contactNumber),
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save your profile changes.');
    }
  };

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="profile-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isBusy) {
          onClose();
        }
      }}
    >
      <div className="w-full max-w-md max-h-[90vh] flex flex-col bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 bg-slate-50 shrink-0">
          <div className="min-w-0">
            <h2 id="profile-modal-title" className="text-base font-semibold text-slate-900">
              My Profile
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Edit only your profile photo, contact number, and verified email.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isBusy}
            aria-label="Close profile dialog"
            className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 rounded-md transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <form
          onSubmit={(e) => void handleSubmit(e)}
          noValidate
          className="flex-1 overflow-y-auto p-5 space-y-5"
        >
          {error && (
            <div
              role="alert"
              data-testid="profile-error-alert"
              className="px-3 py-2.5 rounded-md bg-red-50 border border-red-200 text-xs text-red-700 leading-relaxed"
            >
              {error}
            </div>
          )}

          {statusMessage && (
            <div
              role="status"
              data-testid="profile-status-alert"
              className="px-3 py-2.5 rounded-md bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 leading-relaxed space-y-2"
            >
              <p>{statusMessage}</p>
              {pendingVerificationEmail && onCheckEmailVerified && (
                <button
                  type="button"
                  onClick={() => void handleCheckVerified()}
                  disabled={isBusy}
                  data-testid="profile-check-verified-button"
                  className="inline-flex items-center gap-1.5 min-h-[34px] px-3 py-1 text-xs font-semibold text-emerald-900 bg-white border border-emerald-300 rounded-md hover:bg-emerald-100 transition-colors cursor-pointer"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${isCheckingVerified ? 'animate-spin' : ''}`}
                    aria-hidden="true"
                  />
                  <span>
                    {isCheckingVerified ? 'Checking...' : "I've Clicked the Link — Confirm"}
                  </span>
                </button>
              )}
            </div>
          )}

          {/* Avatar Upload & Preview */}
          <div className="flex flex-col sm:flex-row items-center gap-4 pb-4 border-b border-slate-100">
            <div className="relative shrink-0">
              {effectiveAvatarSrc ? (
                <img
                  src={effectiveAvatarSrc}
                  alt={profile.displayName || profile.email}
                  referrerPolicy="no-referrer"
                  className="w-20 h-20 rounded-full border-2 border-slate-200 object-cover bg-slate-100"
                />
              ) : (
                <div className="w-20 h-20 rounded-full bg-[#1E3A5F] text-white text-2xl font-semibold flex items-center justify-center border-2 border-slate-200">
                  {initialLetter}
                </div>
              )}
            </div>

            <div className="flex-1 min-w-0 text-center sm:text-left space-y-2">
              <div>
                <p className="text-sm font-semibold text-slate-900 truncate">
                  {profile.displayName}
                </p>
                {currentVerifiedEmail ? (
                  <p className="text-xs text-slate-500 break-all">{currentVerifiedEmail}</p>
                ) : linkedCardEmailHint ? (
                  <p className="text-xs text-emerald-700 break-all">
                    Linked email: {linkedCardEmailHint}
                  </p>
                ) : (
                  <p className="text-xs text-slate-400 italic">No verified email linked yet</p>
                )}
                <p className="inline-flex items-center gap-1 text-[11px] font-medium text-[#1E3A5F] mt-1">
                  <Shield className="w-3 h-3" aria-hidden="true" />
                  <span>{roleLabel}</span>
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(e) => void handleFileChange(e)}
                  className="hidden"
                  aria-label="Choose profile photo file"
                  data-testid="profile-photo-input"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isBusy}
                  data-testid="profile-change-photo-button"
                  className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 text-xs font-medium text-[#1E3A5F] bg-[#1E3A5F]/[0.07] border border-[#1E3A5F]/25 rounded-md hover:bg-[#1E3A5F]/15 disabled:opacity-60 transition-colors cursor-pointer"
                >
                  <Camera className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{isProcessingImage ? 'Processing...' : 'Change PFP'}</span>
                </button>

                {customPhotoURL && (
                  <button
                    type="button"
                    onClick={() => {
                      setCustomPhotoURL('');
                      setError(null);
                    }}
                    disabled={isBusy}
                    className="inline-flex items-center gap-1.5 min-h-[36px] px-2.5 py-1.5 text-xs font-medium text-slate-600 bg-white border border-slate-300 rounded-md hover:bg-slate-100 hover:text-slate-900 disabled:opacity-60 transition-colors cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{profile.photoURL ? 'Use Google Photo' : 'Remove PFP'}</span>
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Contact Number Field */}
          <div className="space-y-4">
            <div>
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <label
                  htmlFor="profile-contact-number"
                  className="block text-xs font-medium text-slate-700"
                >
                  Contact Number
                </label>
                <button
                  type="button"
                  onClick={() => setIsScannerOpen(true)}
                  disabled={isBusy}
                  data-testid="profile-scan-credentials-button"
                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-[#1E3A5F] bg-slate-100 hover:bg-slate-200/80 rounded transition-colors cursor-pointer disabled:opacity-50"
                >
                  <ScanLine className="w-3 h-3" aria-hidden="true" />
                  <span>Scan Contact / Email</span>
                </button>
              </div>
              <div className="relative">
                <Phone
                  className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  id="profile-contact-number"
                  data-testid="profile-contact-input"
                  type="tel"
                  inputMode="tel"
                  maxLength={CONTACT_NUMBER_MAX_LENGTH}
                  value={contactNumber}
                  onChange={(e) => {
                    setContactNumber(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder="e.g. +63 917 123 4567"
                  className="w-full min-h-[42px] pl-9 pr-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20 focus:border-[#1E3A5F]"
                />
              </div>
              <p className="mt-1 text-[11px] text-slate-500">
                Enter your mobile or landline number (7–30 characters), or leave blank to clear.
              </p>
            </div>

            {/* Email Address & Verification */}
            <div className="pt-2 border-t border-slate-100 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="profile-email-input"
                  className="block text-xs font-medium text-slate-700"
                >
                  Email Address
                </label>
                {isCurrentEmailVerified ? (
                  <span
                    data-testid="profile-email-verified-badge"
                    className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 rounded"
                  >
                    <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                    <span>Verified</span>
                  </span>
                ) : (
                  <span className="text-[11px] font-medium text-amber-700">
                    Verification required
                  </span>
                )}
              </div>

              <div className="relative">
                <Mail
                  className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  id="profile-email-input"
                  data-testid="profile-email-input"
                  type="email"
                  autoComplete="email"
                  value={emailInput}
                  onChange={(e) => {
                    setEmailInput(e.target.value);
                    setShowPasswordFallback(false);
                    setPendingVerificationEmail(null);
                    if (error) setError(null);
                  }}
                  placeholder={
                    linkedCardEmailHint
                      ? `Enter linked email (${linkedCardEmailHint}) or verify email`
                      : 'employee@gmail.com'
                  }
                  className="w-full min-h-[42px] pl-9 pr-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20 focus:border-[#1E3A5F]"
                />
              </div>

              {showPasswordFallback && (
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-2.5">
                  <p className="text-[11px] text-slate-600 leading-relaxed">
                    Set a password for this email so we can send an email verification link to your inbox:
                  </p>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Password (min 6 characters)"
                      aria-label="Password for email verification"
                      className="w-full min-h-[38px] pl-3 pr-9 py-1.5 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20 focus:border-[#1E3A5F]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute inset-y-0 right-1.5 my-auto h-7 w-7 inline-flex items-center justify-center text-slate-400 hover:text-slate-700"
                    >
                      {showPassword ? (
                        <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
                      ) : (
                        <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Confirm password"
                    aria-label="Confirm password for email verification"
                    className="w-full min-h-[38px] px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20 focus:border-[#1E3A5F]"
                  />
                </div>
              )}

              {onSendEmailVerification && (hasUnverifiedEmailChange || !hasVerifiedAuth) && (
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-0.5">
                  <button
                    type="button"
                    onClick={() => void handleSendVerification()}
                    disabled={isBusy || !normalizedEmailInput}
                    data-testid="profile-send-verification-button"
                    className="flex-1 inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3 py-2 text-xs font-semibold text-[#1E3A5F] bg-[#1E3A5F]/[0.08] border border-[#1E3A5F]/30 rounded-md hover:bg-[#1E3A5F]/15 disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>
                      {isVerifyingEmail
                        ? 'Sending link...'
                        : showPasswordFallback
                          ? 'Create & Send Verification Link'
                          : 'Send Verification Link'}
                    </span>
                  </button>

                  {!hasVerifiedAuth && onVerifyWithGoogle && (
                    <button
                      type="button"
                      onClick={() => void handleVerifyGoogle()}
                      disabled={isBusy}
                      data-testid="profile-verify-google-button"
                      className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 hover:border-slate-400 disabled:opacity-50 transition-colors cursor-pointer"
                    >
                      <span>Verify with Google</span>
                    </button>
                  )}
                </div>
              )}

              {needsRecentLogin && onReauthenticateGoogle && (
                <button
                  type="button"
                  onClick={() => void handleReauthAndRetry()}
                  disabled={isBusy}
                  className="w-full inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3 py-1.5 text-xs font-medium text-[#1E3A5F] bg-white border border-[#1E3A5F]/30 rounded-md hover:bg-slate-50 transition-colors cursor-pointer"
                >
                  <span>Re-authenticate with Google to Continue</span>
                </button>
              )}

              <p className="text-[11px] text-slate-500 leading-relaxed">
                {hasVerifiedAuth
                  ? 'Changing your email sends a verification link to the new address. Your email only updates after you click the link.'
                  : 'We send a verification link to confirm you own this email before linking it to your leave card and syncing your PFP and contact number.'}
              </p>
            </div>
          </div>

          <PwaInstallAction variant="card" testId="profile-pwa-install-button" />

          <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-200">
            <button
              type="button"
              onClick={onClose}
              disabled={isBusy}
              className="min-h-[40px] px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-100 hover:text-slate-900 disabled:opacity-60 transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isBusy}
              data-testid="profile-save-button"
              className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 text-xs font-semibold text-white bg-[#1E3A5F] rounded-md hover:bg-[#294973] active:bg-[#162D4A] disabled:opacity-60 transition-colors cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{isSaving ? 'Saving...' : 'Save Profile'}</span>
            </button>
          </div>
        </form>
      </div>
      <CredentialScannerModal
        isOpen={isScannerOpen}
        target="profile-contact"
        title="Scan Contact & Email"
        subtitle="Capture or upload an ID card or contact note to fill your phone number and email address."
        onClose={() => setIsScannerOpen(false)}
        onDetected={handleScannedProfileContact}
      />
    </div>
  );
}
