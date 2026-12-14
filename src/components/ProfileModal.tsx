import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { Camera, Phone, RotateCcw, Save, Shield, User as UserIcon, X } from 'lucide-react';
import type { UserAccessRole, UserProfile } from '../types/leave';
import {
  CONTACT_NUMBER_MAX_LENGTH,
  compressProfileImageFile,
  getSafeAvatarSrc,
  normalizeContactNumber,
  validateContactNumber,
} from '../utils/profileHelpers';

interface ProfileModalProps {
  isOpen: boolean;
  profile: UserProfile;
  role: UserAccessRole | null;
  isSaving: boolean;
  onClose: () => void;
  onSave: (data: { customPhotoURL: string; contactNumber: string }) => Promise<void>;
}

export function ProfileModal({
  isOpen,
  profile,
  role,
  isSaving,
  onClose,
  onSave,
}: ProfileModalProps) {
  const [customPhotoURL, setCustomPhotoURL] = useState(profile.customPhotoURL);
  const [contactNumber, setContactNumber] = useState(profile.contactNumber);
  const [isProcessingImage, setIsProcessingImage] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setCustomPhotoURL(profile.customPhotoURL);
    setContactNumber(profile.contactNumber);
    setError(null);
    setIsProcessingImage(false);
  }, [isOpen, profile]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSaving) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isSaving, onClose]);

  if (!isOpen) {
    return null;
  }

  const effectiveAvatarSrc = getSafeAvatarSrc(customPhotoURL, profile.photoURL);
  const initialLetter = (profile.displayName || profile.email || 'U').slice(0, 1).toUpperCase();
  const roleLabel =
    role === 'admin' ? 'Administrator' : role === 'employee' ? 'Employee (Read-Only)' : 'Member';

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

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const contactValidationError = validateContactNumber(contactNumber);
    if (contactValidationError) {
      setError(contactValidationError);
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
    >
      <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 bg-slate-50">
          <div className="min-w-0">
            <h2 id="profile-modal-title" className="text-base font-semibold text-slate-900">
              My Profile
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Update your profile picture and contact number.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSaving}
            aria-label="Close profile dialog"
            className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 rounded-md transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} noValidate className="p-5 space-y-5">
          {error && (
            <div
              role="alert"
              className="px-3 py-2.5 rounded-md bg-red-50 border border-red-200 text-xs text-red-700"
            >
              {error}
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
                <p className="text-xs text-slate-500 break-all">{profile.email}</p>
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
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isProcessingImage || isSaving}
                  className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 text-xs font-medium text-[#1E3A5F] bg-[#1E3A5F]/[0.07] border border-[#1E3A5F]/25 rounded-md hover:bg-[#1E3A5F]/15 disabled:opacity-60 transition-colors cursor-pointer"
                >
                  <Camera className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{isProcessingImage ? 'Processing...' : 'Change Photo'}</span>
                </button>

                {customPhotoURL && (
                  <button
                    type="button"
                    onClick={() => {
                      setCustomPhotoURL('');
                      setError(null);
                    }}
                    disabled={isProcessingImage || isSaving}
                    className="inline-flex items-center gap-1.5 min-h-[36px] px-2.5 py-1.5 text-xs font-medium text-slate-600 bg-white border border-slate-300 rounded-md hover:bg-slate-100 hover:text-slate-900 disabled:opacity-60 transition-colors cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{profile.photoURL ? 'Use Google Photo' : 'Remove Photo'}</span>
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Account Info + Contact Number Field */}
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-3 text-xs">
              <div className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-md flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 sm:gap-2">
                <span className="inline-flex items-center gap-1.5 text-slate-500 shrink-0">
                  <UserIcon className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Account</span>
                </span>
                <span className="font-medium text-slate-800 break-all sm:text-right">
                  {profile.email}
                </span>
              </div>
            </div>

            <div>
              <label
                htmlFor="profile-contact-number"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                Contact Number
              </label>
              <div className="relative">
                <Phone
                  className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  id="profile-contact-number"
                  type="tel"
                  inputMode="tel"
                  maxLength={CONTACT_NUMBER_MAX_LENGTH}
                  value={contactNumber}
                  onChange={(e) => {
                    setContactNumber(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder="e.g. +63 917 123 4567"
                  className="w-full pl-9 pr-3 py-2.5 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20 focus:border-[#1E3A5F]"
                />
              </div>
              <p className="mt-1 text-[11px] text-slate-500">
                Enter your mobile or landline number (7–30 characters), or leave blank to clear.
              </p>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-200">
            <button
              type="button"
              onClick={onClose}
              disabled={isSaving}
              className="min-h-[40px] px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-100 hover:text-slate-900 disabled:opacity-60 transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSaving || isProcessingImage}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 text-xs font-semibold text-white bg-[#1E3A5F] rounded-md hover:bg-[#294973] active:bg-[#162D4A] disabled:opacity-60 transition-colors cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{isSaving ? 'Saving...' : 'Save Profile'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
