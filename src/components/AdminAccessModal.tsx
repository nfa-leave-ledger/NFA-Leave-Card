import { useEffect, useState, type FormEvent } from 'react';
import { Crown, ShieldCheck, Trash2, UserPlus, X } from 'lucide-react';
import type { AdminRecord } from '../types/leave';
import { isValidEmailAddress } from '../utils/firestorePayloads';

interface AdminAccessModalProps {
  isOpen: boolean;
  admins: AdminRecord[];
  currentUserEmail: string;
  isBusy: boolean;
  onClose: () => void;
  onAddAdmin: (email: string, displayName: string, makePrimary: boolean) => Promise<void>;
  onMakePrimaryAdmin: (email: string, displayName: string) => Promise<void>;
  onRemoveAdmin: (email: string) => Promise<void>;
}

export function AdminAccessModal({
  isOpen,
  admins,
  currentUserEmail,
  isBusy,
  onClose,
  onAddAdmin,
  onMakePrimaryAdmin,
  onRemoveAdmin,
}: AdminAccessModalProps) {
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [makePrimary, setMakePrimary] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmRemoveEmail, setConfirmRemoveEmail] = useState<string | null>(null);
  const [confirmMakePrimaryEmail, setConfirmMakePrimaryEmail] = useState<string | null>(null);

  const normalizedCurrentEmail = currentUserEmail.trim().toLowerCase();
  const isCurrentUserPrimary = admins.some(
    (admin) => admin.isPrimary && admin.email.trim().toLowerCase() === normalizedCurrentEmail,
  );

  useEffect(() => {
    if (isOpen) {
      setEmail('');
      setDisplayName('');
      setMakePrimary(false);
      setError(null);
      setConfirmRemoveEmail(null);
      setConfirmMakePrimaryEmail(null);
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = email.trim().toLowerCase();
    if (!isValidEmailAddress(trimmed)) {
      setError('Please enter a valid email address.');
      return;
    }

    setError(null);
    try {
      await onAddAdmin(trimmed, displayName.trim(), isCurrentUserPrimary && makePrimary);
      setEmail('');
      setDisplayName('');
      setMakePrimary(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to add administrator.');
    }
  };

  const handleMakePrimary = async (targetEmail: string, targetDisplayName: string) => {
    setError(null);
    try {
      await onMakePrimaryAdmin(targetEmail, targetDisplayName);
      setConfirmMakePrimaryEmail(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to transfer primary admin role.');
    }
  };

  const handleRemove = async (targetEmail: string) => {
    setError(null);
    try {
      await onRemoveAdmin(targetEmail);
      setConfirmRemoveEmail(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to remove administrator.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 no-print"
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-modal-title"
    >
      <div className="w-full max-w-xl bg-white border border-slate-200 rounded-lg shadow-xl overflow-hidden max-h-[92vh] flex flex-col">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-slate-50 shrink-0">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="w-5 h-5 text-[#1E3A5F]" aria-hidden="true" />
            <div>
              <h2 id="admin-modal-title" className="text-lg font-semibold text-slate-900">
                Admin Access Management
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Admins can add, edit, or delete employee leave cards and manage administrators.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close admin access modal"
            className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 rounded-md transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <div className="p-6 space-y-5 overflow-y-auto">
          <form onSubmit={(e) => void handleSubmit(e)} noValidate className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="new-admin-email"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Admin Email Address <span className="text-red-600">*</span>
                </label>
                <input
                  id="new-admin-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder="co-admin@gmail.com"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20 focus:border-[#1E3A5F]"
                />
              </div>

              <div>
                <label
                  htmlFor="new-admin-name"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Name / Label (Optional)
                </label>
                <input
                  id="new-admin-name"
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="HR Officer"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20 focus:border-[#1E3A5F]"
                />
              </div>
            </div>

            {isCurrentUserPrimary ? (
              <label className="flex items-start gap-2.5 p-2.5 rounded-md border border-slate-200 bg-slate-50/80 hover:bg-slate-100/70 transition-colors cursor-pointer">
                <input
                  type="checkbox"
                  checked={makePrimary}
                  onChange={(e) => setMakePrimary(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#1E3A5F] focus:ring-[#1E3A5F] cursor-pointer"
                />
                <span className="text-xs text-slate-700 leading-relaxed">
                  <span className="font-semibold text-slate-900 block">
                    Appoint as Primary Admin
                  </span>
                  Transfers Primary Admin ownership to this email. Your account will remain a regular co-admin.
                </span>
              </label>
            ) : (
              <p className="text-xs text-slate-500">
                Only the current Primary Admin can appoint or transfer the Primary Admin role.
              </p>
            )}

            {error && (
              <p role="alert" className="text-xs text-red-600">
                {error}
              </p>
            )}

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={isBusy}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#1E3A5F] rounded-md hover:bg-[#294973] active:bg-[#162D4A] disabled:opacity-60 transition-colors cursor-pointer"
              >
                {isCurrentUserPrimary && makePrimary ? (
                  <Crown className="w-3.5 h-3.5" aria-hidden="true" />
                ) : (
                  <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span>
                  {isBusy
                    ? 'Saving...'
                    : isCurrentUserPrimary && makePrimary
                      ? 'Appoint Primary Admin'
                      : 'Add Admin'}
                </span>
              </button>
            </div>
          </form>

          <div className="border-t border-slate-200 pt-4 space-y-2.5">
            <h3 className="text-xs font-semibold tracking-wide text-slate-600 uppercase">
              Authorized Administrators ({admins.length})
            </h3>

            <ul className="divide-y divide-slate-200 border border-slate-200 rounded-md overflow-hidden">
              {admins.map((admin) => {
                const isSelf = admin.email.toLowerCase() === normalizedCurrentEmail;
                const isConfirmingRemove = confirmRemoveEmail === admin.email;
                const isConfirmingPrimary = confirmMakePrimaryEmail === admin.email;
                return (
                  <li
                    key={admin.id}
                    className="px-4 py-3 bg-white flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-medium text-slate-900 break-all">
                          {admin.email}
                        </span>
                        {admin.isPrimary && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-semibold bg-[#1E3A5F]/10 text-[#1E3A5F] rounded">
                            <Crown className="w-3 h-3" aria-hidden="true" />
                            <span>Primary Admin</span>
                          </span>
                        )}
                        {isSelf && (
                          <span className="px-2 py-0.5 text-[10px] font-medium bg-slate-100 text-slate-600 rounded">
                            You
                          </span>
                        )}
                      </div>
                      {admin.displayName && (
                        <p className="text-xs text-slate-500 mt-0.5">{admin.displayName}</p>
                      )}
                    </div>

                    {!admin.isPrimary && (
                      <div className="shrink-0">
                        {isConfirmingPrimary ? (
                          <div className="flex items-center gap-1.5">
                            <span className="text-[11px] font-medium text-slate-600 mr-0.5">
                              Make Primary?
                            </span>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleMakePrimary(admin.email, admin.displayName)}
                              className="px-2.5 py-1 text-xs font-medium text-white bg-[#1E3A5F] rounded hover:bg-[#294973] disabled:opacity-60 transition-colors cursor-pointer"
                            >
                              Confirm
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmMakePrimaryEmail(null)}
                              className="px-2 py-1 text-xs font-medium text-slate-600 bg-slate-100 rounded hover:bg-slate-200 transition-colors cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : isConfirmingRemove ? (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleRemove(admin.email)}
                              className="px-2.5 py-1 text-xs font-medium text-white bg-red-600 rounded hover:bg-red-700 disabled:opacity-60 transition-colors cursor-pointer"
                            >
                              Confirm
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmRemoveEmail(null)}
                              className="px-2 py-1 text-xs font-medium text-slate-600 bg-slate-100 rounded hover:bg-slate-200 transition-colors cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <div className="flex items-center gap-1.5">
                            {isCurrentUserPrimary && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => {
                                  setConfirmRemoveEmail(null);
                                  setConfirmMakePrimaryEmail(admin.email);
                                }}
                                aria-label={`Make ${admin.email} primary admin`}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#1E3A5F] bg-white border border-[#1E3A5F]/30 rounded hover:bg-[#1E3A5F]/10 disabled:opacity-60 transition-colors cursor-pointer"
                              >
                                <Crown className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>Make Primary</span>
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => {
                                setConfirmMakePrimaryEmail(null);
                                setConfirmRemoveEmail(admin.email);
                              }}
                              aria-label={`Remove admin ${admin.email}`}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-red-700 bg-white border border-red-200 rounded hover:bg-red-50 disabled:opacity-60 transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Remove</span>
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>

          <div className="p-3 rounded-md bg-slate-50 border border-slate-200 text-xs text-slate-600 leading-relaxed">
            To grant an employee <strong>read-only access</strong> to only their own leave card, enter their email address in <strong>Add Employee</strong> or <strong>Edit Details</strong>.
          </div>
        </div>
      </div>
    </div>
  );
}
