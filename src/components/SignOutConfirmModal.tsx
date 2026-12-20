import { useEffect } from 'react';
import { AlertTriangle, Lock, LogOut, X } from 'lucide-react';

export interface SignOutConfirmModalProps {
  isOpen: boolean;
  userEmail?: string | null;
  isSigningOut?: boolean;
  pendingWriteCount?: number;
  isOnline?: boolean;
  canLockOffline?: boolean;
  onLockOffline?: () => void;
  onCancel: () => void;
  onConfirm: () => void;
}

export function SignOutConfirmModal({
  isOpen,
  userEmail,
  isSigningOut = false,
  pendingWriteCount = 0,
  isOnline = true,
  canLockOffline = false,
  onLockOffline,
  onCancel,
  onConfirm,
}: SignOutConfirmModalProps) {
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSigningOut) {
        onCancel();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isSigningOut, onCancel]);

  if (!isOpen) {
    return null;
  }

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="signout-confirm-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isSigningOut) {
          onCancel();
        }
      }}
    >
      <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden">
        <div className="relative px-5 pt-5 pb-4 border-b border-slate-100 flex items-center gap-3.5">
          <div className="w-10 h-10 rounded-full bg-red-50 border border-red-100 text-red-600 flex items-center justify-center shrink-0">
            <LogOut className="w-5 h-5" aria-hidden="true" />
          </div>
          <div className="min-w-0 pr-8">
            <h2 id="signout-confirm-title" className="text-base font-semibold text-slate-900 leading-snug">
              Are you sure you want to log out?
            </h2>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={isSigningOut}
            aria-label="Close logout confirmation"
            className="absolute top-3.5 right-3.5 min-h-[36px] min-w-[36px] inline-flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-md cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="px-5 py-4 space-y-2.5">
          {userEmail && (
            <p className="text-xs text-slate-600 leading-relaxed">
              Signed in as{' '}
              <span className="font-semibold text-slate-800 break-all">{userEmail}</span>
            </p>
          )}
          {pendingWriteCount > 0 && (
            <div
              role="alert"
              data-testid="signout-pending-warning"
              className="flex items-start gap-2 p-2.5 rounded-md bg-amber-50 border border-amber-200 text-xs text-amber-900 leading-relaxed"
            >
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
              <span>
                You have{' '}
                <strong className="font-semibold">
                  {pendingWriteCount} unsynced offline {pendingWriteCount === 1 ? 'change' : 'changes'}
                </strong>{' '}
                saved on this device. Lock instead of logging out to keep them ready, or go online
                to let them sync first.
              </span>
            </div>
          )}
          {!isOnline && pendingWriteCount === 0 && (
            <div
              role="status"
              data-testid="signout-offline-warning"
              className="flex items-start gap-2 p-2.5 rounded-md bg-amber-50 border border-amber-200 text-xs text-amber-900 leading-relaxed"
            >
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
              <span>
                {canLockOffline
                  ? 'You are currently offline. Use "Lock Offline" to unlock again with your Admin Email and Offline PIN/password without internet.'
                  : 'You are currently offline. You will need an internet connection to log back in after signing out.'}
              </span>
            </div>
          )}
          {canLockOffline && (
            <p className="text-xs text-slate-600 leading-relaxed">
              <strong className="font-semibold text-slate-800">Lock Offline</strong> keeps your leave
              cards ready on this device so you can unlock later with your Admin Email and Offline
              PIN/password—no Gmail needed.
            </p>
          )}
          {!canLockOffline && (
            <p className="text-xs text-slate-500 leading-relaxed">
              You will need to sign in again to view or manage leave cards.
            </p>
          )}
        </div>

        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            disabled={isSigningOut}
            data-testid="cancel-signout-button"
            className="min-h-[40px] px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-100 hover:text-slate-900 disabled:opacity-60 cursor-pointer"
          >
            Cancel
          </button>
          {canLockOffline && onLockOffline && (
            <button
              type="button"
              onClick={onLockOffline}
              disabled={isSigningOut}
              data-testid="lock-offline-button"
              className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 text-xs font-semibold text-white bg-[#1E3A5F] rounded-md hover:bg-[#294973] disabled:opacity-60 cursor-pointer"
            >
              <Lock className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Lock Offline</span>
            </button>
          )}
          <button
            type="button"
            onClick={onConfirm}
            disabled={isSigningOut}
            data-testid="confirm-signout-button"
            className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 text-xs font-semibold text-white bg-red-600 rounded-md hover:bg-red-700 disabled:opacity-60 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{isSigningOut ? 'Logging out...' : 'Log Out'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
