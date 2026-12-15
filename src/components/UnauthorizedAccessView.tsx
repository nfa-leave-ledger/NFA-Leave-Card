import { LogOut, RefreshCw } from 'lucide-react';
import { NfaLogo } from './NfaLogo';

interface UnauthorizedAccessViewProps {
  email: string;
  isChecking: boolean;
  errorMessage?: string | null;
  onRetry: () => void;
  onSignOut: () => void;
}

export function UnauthorizedAccessView({
  email,
  isChecking,
  errorMessage,
  onRetry,
  onSignOut,
}: UnauthorizedAccessViewProps) {
  return (
    <div className="min-h-screen bg-[#F4F6F9] flex flex-col items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
        <div className="px-6 py-5 border-b border-slate-200 bg-slate-50/70 flex items-center gap-3.5">
          <NfaLogo className="w-11 h-11 shrink-0" />
          <div>
            <p className="text-xs font-semibold tracking-wider text-slate-600 uppercase">
              National Food Authority
            </p>
            <h1 className="text-lg font-bold text-slate-900 tracking-tight">
              Access Not Configured
            </h1>
          </div>
        </div>

        <div className="p-6 space-y-4">
          <div className="p-3 rounded-md bg-slate-50 border border-slate-200 text-xs text-slate-700">
            Signed in as <strong className="text-slate-900">{email}</strong>
          </div>

          {errorMessage && (
            <div
              role="alert"
              className="p-3 rounded-md bg-red-50 border border-red-200 text-xs text-red-700 leading-relaxed"
            >
              {errorMessage}
            </div>
          )}

          <p className="text-sm text-slate-600 leading-relaxed">
            This email does not have administrator permissions and is not linked to an employee profile. Ask an administrator to grant Admin access, or sign out and use the <strong>Employee</strong> tab with just your surname or full name to view your leave card.
          </p>

          <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={onRetry}
              disabled={isChecking}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#1E3A5F] rounded-md hover:bg-[#294973] disabled:opacity-60 transition-colors cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{isChecking ? 'Checking...' : 'Check Again'}</span>
            </button>

            <button
              type="button"
              onClick={onSignOut}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-100 transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Sign out</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
