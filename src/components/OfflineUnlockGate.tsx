import { useState, type FormEvent } from 'react';
import { Eye, EyeOff, Lock, LogOut, Unlock } from 'lucide-react';
import {
  maskEmailHint,
  verifyOfflineUnlockCredential,
} from '../utils/offlineUnlock';
import { NfaLogo } from './NfaLogo';
import { OfflineIndicator } from './OfflineIndicator';
import { PwaInstallAction } from './PwaInstallControl';

interface OfflineUnlockGateProps {
  expectedUid: string;
  expectedEmail: string;
  isOnline: boolean;
  onUnlocked: () => void;
  onSignOut: () => void;
}

export function OfflineUnlockGate({
  expectedUid,
  expectedEmail,
  isOnline,
  onUnlocked,
  onSignOut,
}: OfflineUnlockGateProps) {
  const [email, setEmail] = useState('');
  const [passcode, setPasscode] = useState('');
  const [showPasscode, setShowPasscode] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isVerifying, setIsVerifying] = useState(false);

  const hint = maskEmailHint(expectedEmail);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setIsVerifying(true);
    try {
      const result = await verifyOfflineUnlockCredential({
        email,
        passcode,
        expectedUid,
        expectedEmail,
      });
      if (result.ok) {
        setPasscode('');
        onUnlocked();
        return;
      }
      setErrorMessage(result.message);
    } catch {
      setErrorMessage('Could not verify your offline PIN/password. Please try again.');
    } finally {
      setIsVerifying(false);
    }
  };

  return (
    <div
      className="min-h-screen bg-[#F4F6F9] flex flex-col items-center justify-center p-4 sm:p-6"
      data-testid="offline-unlock-gate"
    >
      <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
        <div className="px-6 py-5 border-b border-slate-200 bg-slate-50/70 flex items-center gap-3.5">
          <NfaLogo className="w-12 h-12 shrink-0" />
          <div className="min-w-0">
            <p className="text-xs font-semibold tracking-wider text-slate-600 uppercase">
              National Food Authority
            </p>
            <h1 className="text-lg font-bold text-slate-900 tracking-tight truncate">
              NFA Leave Card
            </h1>
          </div>
        </div>

        <div className="p-5 sm:p-7 space-y-5">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-full bg-[#1E3A5F]/[0.08] border border-[#1E3A5F]/20 text-[#1E3A5F] flex items-center justify-center shrink-0">
              <Lock className="w-5 h-5" aria-hidden="true" />
            </div>
            <div className="min-w-0 space-y-1">
              <h2 className="text-base font-semibold text-slate-900">
                Offline Admin Unlock
              </h2>
              <p className="text-xs text-slate-600 leading-relaxed">
                Enter your authorized Admin Email Address and local Offline PIN/password to continue—no Gmail login or internet connection required.
              </p>
              {hint && (
                <p className="text-[11px] text-slate-500">
                  Locked on this device for <span className="font-mono font-medium text-slate-700">{hint}</span>
                </p>
              )}
            </div>
          </div>

          {errorMessage && (
            <div
              role="alert"
              data-testid="offline-unlock-error"
              className="p-3 rounded-md bg-red-50 border border-red-200 text-xs text-red-700 leading-relaxed"
            >
              {errorMessage}
            </div>
          )}

          <form onSubmit={(e) => void handleSubmit(e)} noValidate className="space-y-3.5">
            <div>
              <label
                htmlFor="offline-unlock-email"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Admin Email Address
              </label>
              <input
                id="offline-unlock-email"
                data-testid="offline-unlock-email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (errorMessage) setErrorMessage(null);
                }}
                placeholder="admin@gmail.com"
                className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20 focus:border-[#1E3A5F]"
              />
            </div>

            <div>
              <label
                htmlFor="offline-unlock-passcode"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Offline PIN / Password
              </label>
              <div className="relative">
                <input
                  id="offline-unlock-passcode"
                  data-testid="offline-unlock-passcode"
                  type={showPasscode ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={passcode}
                  onChange={(e) => {
                    setPasscode(e.target.value);
                    if (errorMessage) setErrorMessage(null);
                  }}
                  placeholder="Enter your offline PIN or password"
                  className="w-full min-h-[42px] pl-3 pr-10 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20 focus:border-[#1E3A5F]"
                />
                <button
                  type="button"
                  onClick={() => setShowPasscode((prev) => !prev)}
                  aria-label={showPasscode ? 'Hide PIN or password' : 'Show PIN or password'}
                  className="absolute inset-y-0 right-1.5 my-auto h-8 w-8 inline-flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded transition-colors cursor-pointer"
                >
                  {showPasscode ? (
                    <EyeOff className="w-4 h-4" aria-hidden="true" />
                  ) : (
                    <Eye className="w-4 h-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={isVerifying}
              data-testid="offline-unlock-submit"
              className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-[#1E3A5F] rounded-lg hover:bg-[#294973] active:bg-[#162D4A] disabled:opacity-60 disabled:cursor-not-allowed transition-colors cursor-pointer"
            >
              <Unlock className="w-4 h-4" aria-hidden="true" />
              <span>{isVerifying ? 'Unlocking...' : 'Unlock Leave Cards'}</span>
            </button>
          </form>

          <div className="pt-3 border-t border-slate-200 space-y-2">
            <button
              type="button"
              onClick={onSignOut}
              disabled={isVerifying}
              data-testid="offline-unlock-signout"
              className="w-full min-h-[40px] inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-300 rounded-lg hover:bg-slate-100 hover:text-slate-900 disabled:opacity-60 transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Sign Out &amp; Use Online Sign-In</span>
            </button>
            <p className="text-[11px] text-center text-slate-500 leading-relaxed">
              {isOnline
                ? 'Forgot your offline PIN/password? Sign out above and sign in online to reset it.'
                : 'Reconnect to the internet only if you forgot your offline PIN/password or need to switch accounts.'}
            </p>
            <PwaInstallAction variant="subtle" testId="offline-pwa-install-button" />
          </div>
        </div>
      </div>
      <OfflineIndicator />
    </div>
  );
}
