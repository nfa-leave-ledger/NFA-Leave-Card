import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  EmailAuthProvider,
  linkWithCredential,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  sendPasswordResetEmail,
  updatePassword,
  type User,
} from 'firebase/auth';
import {
  Camera,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
  Phone,
  RotateCcw,
  Save,
  Shield,
  Trash2,
  User as UserIcon,
  X,
} from 'lucide-react';
import type { AdminRecord, UserProfile } from '../types/leave';
import { formatFirebaseAuthError } from '../utils/authHelpers';
import { auth, googleProvider } from '../utils/firebase';
import {
  hasOfflineUnlockForAccount,
  isOfflineUnlockSupported,
  removeOfflineUnlockForEmail,
  saveOfflineUnlockCredential,
  validateOfflinePasscodeInput,
} from '../utils/offlineUnlock';
import {
  CONTACT_NUMBER_MAX_LENGTH,
  compressProfileImageFile,
  getSafeAvatarSrc,
  normalizeContactNumber,
  validateContactNumber,
} from '../utils/profileHelpers';
import { PwaInstallAction } from './PwaInstallControl';

interface AdminSettingsModalProps {
  isOpen: boolean;
  user: User;
  profile: UserProfile;
  admins: AdminRecord[];
  isSaving: boolean;
  onClose: () => void;
  onSaveProfile: (data: {
    displayName: string;
    customPhotoURL: string;
    contactNumber: string;
  }) => Promise<void>;
  onOpenManageAdmins: () => void;
  onOfflineUnlockChange?: (enabled: boolean) => void;
}

type SettingsTab = 'profile' | 'credentials';

export function AdminSettingsModal({
  isOpen,
  user,
  profile,
  admins,
  isSaving,
  onClose,
  onSaveProfile,
  onOpenManageAdmins,
  onOfflineUnlockChange,
}: AdminSettingsModalProps) {
  const [activeTab, setActiveTab] = useState<SettingsTab>('profile');

  // Profile fields
  const [displayName, setDisplayName] = useState(profile.displayName);
  const [customPhotoURL, setCustomPhotoURL] = useState(profile.customPhotoURL);
  const [contactNumber, setContactNumber] = useState(profile.contactNumber);
  const [isProcessingImage, setIsProcessingImage] = useState(false);

  // Credentials fields
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [isUpdatingCreds, setIsUpdatingCreds] = useState(false);

  // Offline Unlock (this device) fields
  const [offlinePasscode, setOfflinePasscode] = useState('');
  const [confirmOfflinePasscode, setConfirmOfflinePasscode] = useState('');
  const [showOfflinePasscode, setShowOfflinePasscode] = useState(false);
  const [isSavingOfflineUnlock, setIsSavingOfflineUnlock] = useState(false);
  const [offlineUnlockEnabled, setOfflineUnlockEnabled] = useState(false);
  const offlineSupported = isOfflineUnlockSupported();

  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const wasOpenRef = useRef(false);
  const lastProfileUidRef = useRef('');

  const hasPasswordProvider = user.providerData.some((p) => p.providerId === 'password');
  const hasGoogleProvider = user.providerData.some((p) => p.providerId === 'google.com');
  const isPrimaryAdmin = admins.some(
    (a) => a.isPrimary && a.email.toLowerCase() === (profile.email || '').toLowerCase(),
  );

  useEffect(() => {
    if (!isOpen) {
      wasOpenRef.current = false;
      return;
    }
    const justOpened = !wasOpenRef.current;
    const uidChanged = lastProfileUidRef.current !== profile.uid;
    if (!justOpened && !uidChanged) {
      return;
    }
    wasOpenRef.current = true;
    lastProfileUidRef.current = profile.uid;
    setActiveTab('profile');
    setDisplayName(profile.displayName);
    setCustomPhotoURL(profile.customPhotoURL);
    setContactNumber(profile.contactNumber);
    setCurrentPassword('');
    setNewPassword('');
    setConfirmNewPassword('');
    setShowCurrentPassword(false);
    setShowNewPassword(false);
    setError(null);
    setStatusMessage(null);
    setIsProcessingImage(false);
    setIsUpdatingCreds(false);
    setOfflinePasscode('');
    setConfirmOfflinePasscode('');
    setShowOfflinePasscode(false);
    setIsSavingOfflineUnlock(false);
    setOfflineUnlockEnabled(hasOfflineUnlockForAccount(user.uid, profile.email));
  }, [isOpen, profile, user.uid]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSaving && !isUpdatingCreds) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isSaving, isUpdatingCreds, onClose]);

  if (!isOpen) {
    return null;
  }

  const effectiveAvatarSrc = getSafeAvatarSrc(customPhotoURL, profile.photoURL);
  const initialLetter = (displayName || profile.email || 'A').slice(0, 1).toUpperCase();

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setIsProcessingImage(true);
    setError(null);
    setStatusMessage(null);
    try {
      const compressedDataUrl = await compressProfileImageFile(file);
      setCustomPhotoURL(compressedDataUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to process selected photo.');
    } finally {
      setIsProcessingImage(false);
    }
  };

  const handleProfileSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmedName = displayName.trim();
    if (!trimmedName) {
      setError('Display name is required.');
      return;
    }
    const contactValidationError = validateContactNumber(contactNumber);
    if (contactValidationError) {
      setError(contactValidationError);
      return;
    }

    setError(null);
    setStatusMessage(null);
    try {
      await onSaveProfile({
        displayName: trimmedName,
        customPhotoURL,
        contactNumber: normalizeContactNumber(contactNumber),
      });
      setStatusMessage('Admin profile picture, name, and contact number saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save your settings.');
    }
  };

  const handlePasswordSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setStatusMessage(null);

    if (hasPasswordProvider && !currentPassword) {
      setError('Enter your current password to verify your identity.');
      return;
    }
    if (newPassword.length < 6) {
      setError('New password must be at least 6 characters.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setError('New password and confirmation do not match.');
      return;
    }

    const activeUser = auth.currentUser ?? user;
    if (!activeUser.email) {
      setError('No verified email address found on this account.');
      return;
    }

    setIsUpdatingCreds(true);
    try {
      if (hasPasswordProvider) {
        const cred = EmailAuthProvider.credential(activeUser.email, currentPassword);
        await reauthenticateWithCredential(activeUser, cred);
        await updatePassword(activeUser, newPassword);
        setStatusMessage('Your password has been updated successfully.');
      } else {
        const cred = EmailAuthProvider.credential(activeUser.email, newPassword);
        try {
          await linkWithCredential(activeUser, cred);
        } catch (linkErr) {
          const code =
            typeof linkErr === 'object' && linkErr !== null && 'code' in linkErr
              ? String((linkErr as { code?: unknown }).code)
              : '';
          if (code === 'auth/requires-recent-login' && hasGoogleProvider) {
            await reauthenticateWithPopup(activeUser, googleProvider);
            await linkWithCredential(activeUser, cred);
          } else {
            throw linkErr;
          }
        }
        setStatusMessage(
          'Email & password sign-in is now enabled alongside your Google account.',
        );
      }

      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
    } catch (err) {
      setError(
        formatFirebaseAuthError(err, 'Unable to update your credentials right now.'),
      );
    } finally {
      setIsUpdatingCreds(false);
    }
  };

  const handleSendPasswordReset = async () => {
    const email = user.email?.trim();
    if (!email) return;
    setIsUpdatingCreds(true);
    setError(null);
    setStatusMessage(null);
    try {
      await sendPasswordResetEmail(auth, email);
      setStatusMessage(
        `A password reset email was sent to ${email}. Check your inbox to complete the change.`,
      );
    } catch (err) {
      setError(
        formatFirebaseAuthError(err, 'Unable to send password reset email right now.'),
      );
    } finally {
      setIsUpdatingCreds(false);
    }
  };

  const handleSaveOfflineUnlock = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setStatusMessage(null);
    const validationErr = validateOfflinePasscodeInput(
      offlinePasscode,
      confirmOfflinePasscode,
    );
    if (validationErr) {
      setError(validationErr);
      return;
    }
    setIsSavingOfflineUnlock(true);
    try {
      await saveOfflineUnlockCredential({
        uid: user.uid,
        email: profile.email,
        displayName: profile.displayName,
        passcode: offlinePasscode,
      });
      setOfflineUnlockEnabled(true);
      setOfflinePasscode('');
      setConfirmOfflinePasscode('');
      onOfflineUnlockChange?.(true);
      setStatusMessage(
        'Offline Unlock is enabled on this device. You can now use "Lock Offline" and unlock with your Admin Email and Offline PIN/password—no Gmail needed.',
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to save Offline Unlock on this device.',
      );
    } finally {
      setIsSavingOfflineUnlock(false);
    }
  };

  const handleRemoveOfflineUnlock = () => {
    removeOfflineUnlockForEmail(profile.email);
    setOfflineUnlockEnabled(false);
    setOfflinePasscode('');
    setConfirmOfflinePasscode('');
    setError(null);
    onOfflineUnlockChange?.(false);
    setStatusMessage('Offline Unlock was removed from this device.');
  };

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-settings-modal-title"
    >
      <div className="w-full max-w-lg bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden max-h-[92vh] flex flex-col">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 bg-slate-50 shrink-0">
          <div className="min-w-0">
            <h2 id="admin-settings-modal-title" className="text-base font-bold text-slate-900">
              Admin Settings
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Edit your profile picture, display details, and sign-in credentials.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSaving || isUpdatingCreds}
            aria-label="Close admin settings modal"
            className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 rounded-md transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Section Tabs */}
        <div className="px-5 pt-3 bg-white border-b border-slate-200 shrink-0">
          <div role="tablist" aria-label="Settings sections" className="flex items-center gap-2">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'profile'}
              onClick={() => {
                setActiveTab('profile');
                setError(null);
              }}
              className={`px-3 py-2 text-xs font-semibold rounded-t-md border-b-2 whitespace-nowrap cursor-pointer ${
                activeTab === 'profile'
                  ? 'border-[#1E3A5F] text-[#1E3A5F]'
                  : 'border-transparent text-slate-500 hover:text-slate-900'
              }`}
            >
              Profile &amp; Photo (PFP)
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'credentials'}
              onClick={() => {
                setActiveTab('credentials');
                setError(null);
              }}
              className={`px-3 py-2 text-xs font-semibold rounded-t-md border-b-2 whitespace-nowrap cursor-pointer ${
                activeTab === 'credentials'
                  ? 'border-[#1E3A5F] text-[#1E3A5F]'
                  : 'border-transparent text-slate-500 hover:text-slate-900'
              }`}
            >
              Credentials &amp; Security
            </button>
          </div>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto">
          {error && (
            <div
              role="alert"
              className="px-3 py-2.5 rounded-md bg-red-50 border border-red-200 text-xs text-red-700"
            >
              {error}
            </div>
          )}

          {statusMessage && (
            <div
              role="status"
              className="flex items-start gap-2 px-3 py-2.5 rounded-md bg-emerald-50 border border-emerald-200 text-xs text-emerald-800"
            >
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{statusMessage}</span>
            </div>
          )}

          {activeTab === 'profile' && (
            <form onSubmit={(e) => void handleProfileSubmit(e)} noValidate className="space-y-4">
              {/* Avatar Upload */}
              <div className="flex flex-col sm:flex-row items-center gap-4 pb-4 border-b border-slate-100">
                <div className="relative shrink-0">
                  {effectiveAvatarSrc ? (
                    <img
                      src={effectiveAvatarSrc}
                      alt={displayName || profile.email}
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
                      {displayName || profile.displayName}
                    </p>
                    <p className="text-xs text-slate-500 break-all">{profile.email}</p>
                    <p className="inline-flex items-center gap-1 text-[11px] font-medium text-[#1E3A5F] mt-1">
                      <Shield className="w-3 h-3" aria-hidden="true" />
                      <span>{isPrimaryAdmin ? 'Primary Administrator' : 'Administrator'}</span>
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
                    />
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={isProcessingImage || isSaving}
                      className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 text-xs font-medium text-[#1E3A5F] bg-[#1E3A5F]/[0.07] border border-[#1E3A5F]/25 rounded-md hover:bg-[#1E3A5F]/15 disabled:opacity-60 cursor-pointer"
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
                        disabled={isProcessingImage || isSaving}
                        className="inline-flex items-center gap-1.5 min-h-[36px] px-2.5 py-1.5 text-xs font-medium text-slate-600 bg-white border border-slate-300 rounded-md hover:bg-slate-100 hover:text-slate-900 disabled:opacity-60 cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>{profile.photoURL ? 'Use Google Photo' : 'Remove Photo'}</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div>
                <label
                  htmlFor="admin-settings-display-name"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Display Name <span className="text-red-600">*</span>
                </label>
                <div className="relative">
                  <UserIcon
                    className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    id="admin-settings-display-name"
                    type="text"
                    required
                    maxLength={120}
                    value={displayName}
                    onChange={(e) => {
                      setDisplayName(e.target.value);
                      if (error) setError(null);
                    }}
                    placeholder="Admin Full Name"
                    className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20 focus:border-[#1E3A5F]"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="admin-settings-contact"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Contact Number
                </label>
                <div className="relative">
                  <Phone
                    className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    id="admin-settings-contact"
                    type="tel"
                    inputMode="tel"
                    maxLength={CONTACT_NUMBER_MAX_LENGTH}
                    value={contactNumber}
                    onChange={(e) => {
                      setContactNumber(e.target.value);
                      if (error) setError(null);
                    }}
                    placeholder="e.g. +63 917 123 4567"
                    className="w-full pl-9 pr-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20 focus:border-[#1E3A5F]"
                  />
                </div>
              </div>

              <PwaInstallAction variant="card" testId="admin-settings-pwa-install-button" />

              <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={onClose}
                  disabled={isSaving}
                  className="min-h-[40px] px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-100 disabled:opacity-60 cursor-pointer"
                >
                  Close
                </button>
                <button
                  type="submit"
                  disabled={isSaving || isProcessingImage}
                  className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 text-xs font-semibold text-white bg-[#1E3A5F] rounded-md hover:bg-[#294973] disabled:opacity-60 cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{isSaving ? 'Saving...' : 'Save Settings'}</span>
                </button>
              </div>
            </form>
          )}

          {activeTab === 'credentials' && (
            <div className="space-y-4">
              <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-2.5 text-xs">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-0.5 sm:gap-3">
                  <span className="font-medium text-slate-600 shrink-0">
                    Verified Sign-In Email
                  </span>
                  <span className="font-semibold text-slate-900 break-all sm:text-right">
                    {profile.email}
                  </span>
                </div>
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-0.5 sm:gap-3">
                  <span className="font-medium text-slate-600 shrink-0">Sign-In Methods</span>
                  <span className="text-slate-800 sm:text-right">
                    {[
                      hasGoogleProvider ? 'Google' : null,
                      hasPasswordProvider ? 'Email & Password' : null,
                    ]
                      .filter(Boolean)
                      .join(' · ') || 'Firebase Auth'}
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 pt-1 border-t border-slate-200/80 leading-relaxed">
                  Admin permissions are bound to your verified email address. To authorize a different admin email or transfer Primary Admin ownership, use{' '}
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenManageAdmins();
                    }}
                    className="font-semibold text-[#1E3A5F] underline hover:text-[#294973] cursor-pointer"
                  >
                    Manage Admins
                  </button>
                  .
                </p>
              </div>

              <form onSubmit={(e) => void handlePasswordSubmit(e)} noValidate className="space-y-3.5">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
                  <KeyRound className="w-4 h-4 text-[#1E3A5F]" aria-hidden="true" />
                  <span>
                    {hasPasswordProvider
                      ? 'Change Account Password'
                      : 'Add Email & Password Sign-In'}
                  </span>
                </div>

                {hasPasswordProvider && (
                  <div>
                    <label
                      htmlFor="admin-current-password"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Current Password
                    </label>
                    <div className="relative">
                      <input
                        id="admin-current-password"
                        type={showCurrentPassword ? 'text' : 'password'}
                        autoComplete="current-password"
                        value={currentPassword}
                        onChange={(e) => {
                          setCurrentPassword(e.target.value);
                          if (error) setError(null);
                        }}
                        placeholder="Enter current password"
                        className="w-full pl-3 pr-10 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20 focus:border-[#1E3A5F]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowCurrentPassword((prev) => !prev)}
                        aria-label={showCurrentPassword ? 'Hide current password' : 'Show current password'}
                        className="absolute inset-y-0 right-1.5 my-auto h-7 w-7 inline-flex items-center justify-center text-slate-400 hover:text-slate-700 rounded cursor-pointer"
                      >
                        {showCurrentPassword ? (
                          <EyeOff className="w-4 h-4" aria-hidden="true" />
                        ) : (
                          <Eye className="w-4 h-4" aria-hidden="true" />
                        )}
                      </button>
                    </div>
                  </div>
                )}

                <div>
                  <label
                    htmlFor="admin-new-password"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    New Password
                  </label>
                  <div className="relative">
                    <input
                      id="admin-new-password"
                      type={showNewPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      value={newPassword}
                      onChange={(e) => {
                        setNewPassword(e.target.value);
                        if (error) setError(null);
                      }}
                      placeholder="Minimum 6 characters"
                      className="w-full pl-3 pr-10 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20 focus:border-[#1E3A5F]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowNewPassword((prev) => !prev)}
                      aria-label={showNewPassword ? 'Hide new password' : 'Show new password'}
                      className="absolute inset-y-0 right-1.5 my-auto h-7 w-7 inline-flex items-center justify-center text-slate-400 hover:text-slate-700 rounded cursor-pointer"
                    >
                      {showNewPassword ? (
                        <EyeOff className="w-4 h-4" aria-hidden="true" />
                      ) : (
                        <Eye className="w-4 h-4" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="admin-confirm-password"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    Confirm New Password
                  </label>
                  <input
                    id="admin-confirm-password"
                    type={showNewPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={confirmNewPassword}
                    onChange={(e) => {
                      setConfirmNewPassword(e.target.value);
                      if (error) setError(null);
                    }}
                    placeholder="Re-enter new password"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20 focus:border-[#1E3A5F]"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-200">
                  <button
                    type="button"
                    onClick={() => void handleSendPasswordReset()}
                    disabled={isUpdatingCreds}
                    className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-100 disabled:opacity-60 cursor-pointer"
                  >
                    <Mail className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Email Reset Link</span>
                  </button>

                  <button
                    type="submit"
                    disabled={isUpdatingCreds}
                    className="inline-flex items-center gap-1.5 min-h-[38px] px-4 py-1.5 text-xs font-semibold text-white bg-[#1E3A5F] rounded-md hover:bg-[#294973] disabled:opacity-60 cursor-pointer"
                  >
                    <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>
                      {isUpdatingCreds
                        ? 'Updating...'
                        : hasPasswordProvider
                          ? 'Update Password'
                          : 'Set Password'}
                    </span>
                  </button>
                </div>
              </form>

              {/* Local Offline Unlock Section */}
              <form
                onSubmit={(e) => void handleSaveOfflineUnlock(e)}
                noValidate
                data-testid="offline-unlock-settings-form"
                className="pt-4 border-t border-slate-200 space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
                    <Lock className="w-4 h-4 text-[#1E3A5F] shrink-0" aria-hidden="true" />
                    <span>Offline Unlock (This Device)</span>
                  </div>
                  <span
                    data-testid="offline-unlock-status"
                    className={`text-[11px] font-semibold shrink-0 ${
                      offlineUnlockEnabled ? 'text-emerald-700' : 'text-slate-500'
                    }`}
                  >
                    {offlineUnlockEnabled ? 'Enabled' : 'Not set up'}
                  </span>
                </div>

                <p className="text-[11px] text-slate-600 leading-relaxed">
                  Set a local PIN or password for <strong className="font-semibold text-slate-800">{profile.email}</strong> so you can lock the app and unlock it later without internet or Gmail. Your leave cards stay saved locally and sync once back online.
                </p>

                {!offlineSupported ? (
                  <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-3 py-2">
                    This browser does not support encrypted offline unlock.
                  </p>
                ) : (
                  <>
                    <div>
                      <label
                        htmlFor="offline-unlock-new-pin"
                        className="block text-xs font-medium text-slate-700 mb-1"
                      >
                        {offlineUnlockEnabled ? 'New Offline PIN / Password' : 'Offline PIN / Password'}
                      </label>
                      <div className="relative">
                        <input
                          id="offline-unlock-new-pin"
                          data-testid="offline-unlock-new-pin"
                          type={showOfflinePasscode ? 'text' : 'password'}
                          autoComplete="new-password"
                          value={offlinePasscode}
                          onChange={(e) => {
                            setOfflinePasscode(e.target.value);
                            if (error) setError(null);
                          }}
                          placeholder="Minimum 6 characters"
                          className="w-full pl-3 pr-10 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20 focus:border-[#1E3A5F]"
                        />
                        <button
                          type="button"
                          onClick={() => setShowOfflinePasscode((prev) => !prev)}
                          aria-label={
                            showOfflinePasscode ? 'Hide offline PIN' : 'Show offline PIN'
                          }
                          className="absolute inset-y-0 right-1.5 my-auto h-7 w-7 inline-flex items-center justify-center text-slate-400 hover:text-slate-700 rounded cursor-pointer"
                        >
                          {showOfflinePasscode ? (
                            <EyeOff className="w-4 h-4" aria-hidden="true" />
                          ) : (
                            <Eye className="w-4 h-4" aria-hidden="true" />
                          )}
                        </button>
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="offline-unlock-confirm-pin"
                        className="block text-xs font-medium text-slate-700 mb-1"
                      >
                        Confirm Offline PIN / Password
                      </label>
                      <input
                        id="offline-unlock-confirm-pin"
                        data-testid="offline-unlock-confirm-pin"
                        type={showOfflinePasscode ? 'text' : 'password'}
                        autoComplete="new-password"
                        value={confirmOfflinePasscode}
                        onChange={(e) => {
                          setConfirmOfflinePasscode(e.target.value);
                          if (error) setError(null);
                        }}
                        placeholder="Re-enter offline PIN or password"
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20 focus:border-[#1E3A5F]"
                      />
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      {offlineUnlockEnabled ? (
                        <button
                          type="button"
                          onClick={handleRemoveOfflineUnlock}
                          disabled={isSavingOfflineUnlock}
                          data-testid="remove-offline-unlock-button"
                          className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 text-xs font-medium text-red-700 bg-white border border-red-200 rounded-md hover:bg-red-50 disabled:opacity-60 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Remove</span>
                        </button>
                      ) : (
                        <span />
                      )}

                      <button
                        type="submit"
                        disabled={isSavingOfflineUnlock}
                        data-testid="save-offline-unlock-button"
                        className="inline-flex items-center gap-1.5 min-h-[38px] px-4 py-1.5 text-xs font-semibold text-white bg-[#1E3A5F] rounded-md hover:bg-[#294973] disabled:opacity-60 cursor-pointer"
                      >
                        <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>
                          {isSavingOfflineUnlock
                            ? 'Saving...'
                            : offlineUnlockEnabled
                              ? 'Update Offline Unlock'
                              : 'Enable Offline Unlock'}
                        </span>
                      </button>
                    </div>
                  </>
                )}
              </form>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
