import { useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  ChevronRight,
  Eye,
  EyeOff,
  KeyRound,
  LogIn,
  Mail,
  QrCode,
  ScanLine,
  Search,
  ShieldCheck,
  UserPlus,
  UserRound,
  WifiOff,
} from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import type { Employee } from '../types/leave';
import {
  validatePasswordResetInput,
  validateSignInInput,
  validateSignUpInput,
  type AuthValidationErrors,
} from '../utils/authHelpers';
import type { ScannedCredentialFields } from '../utils/credentialScanner';
import { validateEmployeeNameQuery } from '../utils/employeeNameAuth';
import { CredentialScannerModal } from './CredentialScannerModal';
import { NfaLogo } from './NfaLogo';
import { OfflineIndicator } from './OfflineIndicator';

type RolePortal = 'employee' | 'admin';
type AdminAuthMode = 'signin' | 'signup' | 'forgot';

interface GoogleSignInGateProps {
  isSigningIn: boolean;
  errorMessage: string | null;
  candidateEmployees: Employee[];
  onEmployeeNameLookup: (fullNameOrSurname: string) => Promise<void>;
  onSelectEmployeeCandidate: (employee: Employee) => Promise<void>;
  onClearEmployeeCandidates: () => void;
  onGoogleSignIn: () => Promise<void>;
  onEmailSignIn: (email: string, password: string) => Promise<void>;
  onEmailSignUp: (displayName: string, email: string, password: string) => Promise<void>;
  onPasswordReset: (email: string) => Promise<void>;
  onOpenEmployeeQrGenerator?: () => void;
  onClearError: () => void;
}

export function GoogleSignInGate({
  isSigningIn,
  errorMessage,
  candidateEmployees,
  onEmployeeNameLookup,
  onSelectEmployeeCandidate,
  onClearEmployeeCandidates,
  onGoogleSignIn,
  onEmailSignIn,
  onEmailSignUp,
  onPasswordReset,
  onOpenEmployeeQrGenerator,
  onClearError,
}: GoogleSignInGateProps) {
  const [portal, setPortal] = useState<RolePortal>('employee');
  const [adminMode, setAdminMode] = useState<AdminAuthMode>('signin');

  // Read-only Employee Name Sign-In state
  const [employeeNameInput, setEmployeeNameInput] = useState('');
  const [employeeNameError, setEmployeeNameError] = useState<string | null>(null);

  // Admin Email / Google Sign-In state
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<AuthValidationErrors>({});
  const [resetSentMessage, setResetSentMessage] = useState<string | null>(null);
  const [scanNotice, setScanNotice] = useState<string | null>(null);
  const [scannerTarget, setScannerTarget] = useState<'employee-lookup' | 'admin-auth' | null>(null);
  const [scannerCameraMode, setScannerCameraMode] = useState<'card' | 'qr'>('card');
  const [scannerAutoStart, setScannerAutoStart] = useState(false);

  const isOnline = useOnlineStatus();

  const switchPortal = (nextPortal: RolePortal) => {
    setPortal(nextPortal);
    setEmployeeNameError(null);
    setFieldErrors({});
    setResetSentMessage(null);
    setScanNotice(null);
    onClearEmployeeCandidates();
    onClearError();
  };

  const switchAdminMode = (nextMode: AdminAuthMode) => {
    setAdminMode(nextMode);
    setFieldErrors({});
    setResetSentMessage(null);
    onClearError();
  };

  const handleEmployeeSubmit = async (e: FormEvent) => {
    e.preventDefault();
    onClearError();
    const validationError = validateEmployeeNameQuery(employeeNameInput);
    if (validationError) {
      setEmployeeNameError(validationError);
      return;
    }
    setEmployeeNameError(null);
    await onEmployeeNameLookup(employeeNameInput);
  };

  const handleScannedCredentials = async (credentials: ScannedCredentialFields) => {
    setScanNotice(null);
    if (scannerTarget === 'employee-lookup') {
      const scannedName = credentials.name.trim();
      if (!scannedName) return;
      setEmployeeNameInput(scannedName);
      setEmployeeNameError(null);
      onClearEmployeeCandidates();
      onClearError();
      const validationError = validateEmployeeNameQuery(scannedName);
      if (validationError) {
        setEmployeeNameError(validationError);
        return;
      }
      await onEmployeeNameLookup(scannedName);
      return;
    }

    if (scannerTarget === 'admin-auth') {
      const updatedFields: string[] = [];
      if (credentials.email) {
        setEmail(credentials.email);
        updatedFields.push('email');
      }
      if (credentials.name && adminMode === 'signup') {
        setDisplayName(credentials.name);
        updatedFields.push('name');
      }
      if (credentials.password) {
        setPassword(credentials.password);
        if (adminMode === 'signup') {
          setConfirmPassword(credentials.password);
        }
        updatedFields.push('password');
      }
      setFieldErrors({});
      onClearError();
      if (updatedFields.length > 0) {
        setScanNotice(`Scanned and filled ${updatedFields.join(', ')} from your image.`);
      }
    }
  };

  const handleSignInSubmit = async (e: FormEvent) => {
    e.preventDefault();
    onClearError();
    const validation = validateSignInInput(email, password);
    if (Object.keys(validation).length > 0) {
      setFieldErrors(validation);
      return;
    }
    setFieldErrors({});
    await onEmailSignIn(email, password);
  };

  const handleSignUpSubmit = async (e: FormEvent) => {
    e.preventDefault();
    onClearError();
    const validation = validateSignUpInput(displayName, email, password, confirmPassword);
    if (Object.keys(validation).length > 0) {
      setFieldErrors(validation);
      return;
    }
    setFieldErrors({});
    await onEmailSignUp(displayName, email, password);
  };

  const handleResetSubmit = async (e: FormEvent) => {
    e.preventDefault();
    onClearError();
    setResetSentMessage(null);
    const validation = validatePasswordResetInput(email);
    if (Object.keys(validation).length > 0) {
      setFieldErrors(validation);
      return;
    }
    setFieldErrors({});
    try {
      await onPasswordReset(email);
      setResetSentMessage(
        `If an account exists for ${email.trim().toLowerCase()}, a password reset link has been sent. Please check your inbox and spam folder.`,
      );
    } catch {
      // Error surfaced via errorMessage prop from App
    }
  };

  return (
    <div className="min-h-screen bg-[#F4F6F9] flex flex-col items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
        {/* Institutional Header */}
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
          {/* Top Role Switcher: Employee (Read-Only) vs Admin */}
          <div
            role="tablist"
            aria-label="Sign-in role"
            className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 border border-slate-200 rounded-lg"
          >
            <button
              type="button"
              role="tab"
              aria-selected={portal === 'employee'}
              data-testid="role-tab-employee"
              disabled={isSigningIn}
              onClick={() => switchPortal('employee')}
              className={`min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                portal === 'employee'
                  ? 'bg-[#1E3A5F] text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/70'
              }`}
            >
              <UserRound className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Employee</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={portal === 'admin'}
              data-testid="role-tab-admin"
              disabled={isSigningIn}
              onClick={() => switchPortal('admin')}
              className={`min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                portal === 'admin'
                  ? 'bg-[#1E3A5F] text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/70'
              }`}
            >
              <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Admin</span>
            </button>
          </div>

          {!isOnline && (
            <div
              role="status"
              className="flex items-start gap-2 p-3 rounded-md bg-amber-50 border border-amber-200 text-xs text-amber-800 leading-relaxed"
            >
              <WifiOff className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" aria-hidden="true" />
              <span>
                You are currently offline. Connect to the internet once to load leave cards and cache them for offline viewing.
              </span>
            </div>
          )}

          {resetSentMessage && portal === 'admin' && (
            <div
              role="status"
              data-testid="reset-success-alert"
              className="flex items-start gap-2 p-3 rounded-md bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 leading-relaxed"
            >
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-700" aria-hidden="true" />
              <span>{resetSentMessage}</span>
            </div>
          )}

          {scanNotice && (
            <div
              role="status"
              data-testid="auth-scan-notice"
              className="flex items-start gap-2 p-3 rounded-md bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 leading-relaxed"
            >
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-700" aria-hidden="true" />
              <span>{scanNotice}</span>
            </div>
          )}

          {errorMessage && (
            <div
              role="alert"
              data-testid="auth-error-alert"
              className="p-3 rounded-md bg-red-50 border border-red-200 text-xs text-red-700 leading-relaxed"
            >
              {errorMessage}
            </div>
          )}

          {portal === 'employee' ? (
            <div className="space-y-4">
              <div className="space-y-1">
                <h2 className="text-sm font-semibold text-slate-900">
                  Employee Read-Only Access
                </h2>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Enter your surname or full name to view your leave card immediately. Middle initial is optional, and no email or password is required.
                </p>
              </div>

              <form onSubmit={(e) => void handleEmployeeSubmit(e)} noValidate className="space-y-3.5">
                <div>
                  <label
                    htmlFor="employee-name-input"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    Full Name or Surname
                  </label>
                  <input
                    id="employee-name-input"
                    data-testid="employee-name-input"
                    type="text"
                    autoComplete="name"
                    value={employeeNameInput}
                    onChange={(e) => {
                      setEmployeeNameInput(e.target.value);
                      if (employeeNameError) setEmployeeNameError(null);
                      if (candidateEmployees.length > 0) onClearEmployeeCandidates();
                      if (errorMessage) onClearError();
                    }}
                    placeholder="e.g. AMOYAN or Amoyan, Mark Ray"
                    className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20 focus:border-[#1E3A5F]"
                  />
                  <p className="mt-1.5 text-[11px] text-slate-500">
                    Accepts Surname (e.g. AMOYAN), First Last, or Surname, First M.
                  </p>
                  {employeeNameError && (
                    <p
                      data-testid="employee-name-error"
                      className="mt-1.5 text-xs text-red-600"
                    >
                      {employeeNameError}
                    </p>
                  )}
                </div>

                <div className="space-y-2">
                  <button
                    type="submit"
                    disabled={isSigningIn}
                    data-testid="employee-name-submit"
                    className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-[#1E3A5F] rounded-lg hover:bg-[#294973] active:bg-[#162D4A] disabled:opacity-60 disabled:cursor-not-allowed transition-colors cursor-pointer"
                  >
                    <Search className="w-4 h-4" aria-hidden="true" />
                    <span>{isSigningIn ? 'Looking up leave card...' : 'View My Leave Card'}</span>
                  </button>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={isSigningIn}
                      onClick={() => {
                        setScannerCameraMode('card');
                        setScannerAutoStart(false);
                        setScannerTarget('employee-lookup');
                      }}
                      data-testid="employee-scan-credentials-button"
                      className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#1E3A5F] bg-white border border-slate-300 rounded-lg hover:bg-slate-50 hover:border-slate-400 disabled:opacity-60 transition-colors cursor-pointer"
                    >
                      <ScanLine className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>Scan ID / Card</span>
                    </button>

                    <button
                      type="button"
                      disabled={isSigningIn}
                      onClick={() => {
                        setScannerCameraMode('qr');
                        setScannerAutoStart(true);
                        setScannerTarget('employee-lookup');
                      }}
                      data-testid="employee-scan-qr-button"
                      className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#1E3A5F] bg-[#1E3A5F]/[0.07] border border-[#1E3A5F]/20 rounded-lg hover:bg-[#1E3A5F]/[0.13] hover:border-[#1E3A5F]/35 disabled:opacity-60 transition-colors cursor-pointer"
                    >
                      <QrCode className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>Scan QR Code</span>
                    </button>
                  </div>

                  {onOpenEmployeeQrGenerator && (
                    <button
                      type="button"
                      disabled={isSigningIn}
                      onClick={onOpenEmployeeQrGenerator}
                      data-testid="employee-generate-qr-button"
                      className="w-full min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-600 bg-slate-50 border border-slate-200 rounded-lg hover:bg-slate-100 hover:text-slate-900 disabled:opacity-60 transition-colors cursor-pointer"
                    >
                      <QrCode className="w-3.5 h-3.5 text-[#1E3A5F] shrink-0" aria-hidden="true" />
                      <span>Generate Employee QR Code</span>
                    </button>
                  )}
                </div>
              </form>

              {candidateEmployees.length > 1 && (
                <div
                  data-testid="employee-match-picker"
                  className="pt-2 border-t border-slate-200 space-y-2"
                >
                  <p className="text-xs font-semibold text-slate-700">
                    {candidateEmployees.length} records matched. Select your name:
                  </p>
                  <div className="space-y-2 max-h-60 overflow-y-auto pr-0.5">
                    {candidateEmployees.map((candidate) => (
                      <button
                        key={candidate.id}
                        type="button"
                        disabled={isSigningIn}
                        onClick={() => void onSelectEmployeeCandidate(candidate)}
                        className="w-full min-h-[52px] px-3.5 py-2.5 text-left bg-slate-50 hover:bg-[#1E3A5F]/[0.06] border border-slate-200 hover:border-[#1E3A5F]/40 rounded-lg flex items-center justify-between gap-3 transition-colors disabled:opacity-60 cursor-pointer"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-slate-900 truncate">
                            {candidate.name}
                          </p>
                          <p className="text-[11px] text-slate-500 truncate mt-0.5">
                            Card #{candidate.cardNumber || '—'} · {candidate.position || 'Employee'}
                            {candidate.section ? ` · ${candidate.section}` : ''}
                          </p>
                        </div>
                        <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              {adminMode !== 'forgot' ? (
                <div
                  role="tablist"
                  aria-label="Admin authentication mode"
                  className="grid grid-cols-2 gap-1 p-1 bg-slate-100 border border-slate-200 rounded-lg"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={adminMode === 'signin'}
                    data-testid="tab-signin"
                    disabled={isSigningIn}
                    onClick={() => switchAdminMode('signin')}
                    className={`min-h-[38px] px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                      adminMode === 'signin'
                        ? 'bg-white text-[#1E3A5F] shadow-xs hover:bg-slate-50'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/70'
                    }`}
                  >
                    Sign In
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={adminMode === 'signup'}
                    data-testid="tab-signup"
                    disabled={isSigningIn}
                    onClick={() => switchAdminMode('signup')}
                    className={`min-h-[38px] px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                      adminMode === 'signup'
                        ? 'bg-white text-[#1E3A5F] shadow-xs hover:bg-slate-50'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/70'
                    }`}
                  >
                    Create Account
                  </button>
                </div>
              ) : (
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <KeyRound className="w-4 h-4 text-[#1E3A5F]" aria-hidden="true" />
                    <h2 className="text-base font-semibold text-slate-900">Reset Your Password</h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => switchAdminMode('signin')}
                    disabled={isSigningIn}
                    data-testid="back-to-signin-button"
                    className="inline-flex items-center gap-1 min-h-[36px] px-2.5 py-1 text-xs font-medium text-slate-600 bg-white border border-slate-200 rounded-md hover:bg-slate-100 hover:text-slate-900 transition-colors cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Back</span>
                  </button>
                </div>
              )}

              <p className="text-xs text-slate-600 leading-relaxed">
                {adminMode === 'signin' &&
                  'Sign in with your authorized administrator email and password or Gmail account to manage employee leave cards.'}
                {adminMode === 'signup' &&
                  'Create an administrator account with your email. Email verification is required once before admin access becomes active.'}
                {adminMode === 'forgot' &&
                  'Enter your registered administrator email address and we will send a link to reset your password.'}
              </p>

              {adminMode === 'signin' && (
                <form onSubmit={(e) => void handleSignInSubmit(e)} noValidate className="space-y-3.5">
                  <div>
                    <label
                      htmlFor="signin-email"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Admin Email Address
                    </label>
                    <input
                      id="signin-email"
                      type="email"
                      autoComplete="email"
                      value={email}
                      onChange={(e) => {
                        setEmail(e.target.value);
                        if (fieldErrors.email) setFieldErrors((prev) => ({ ...prev, email: undefined }));
                      }}
                      placeholder="admin@gmail.com"
                      className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20 focus:border-[#1E3A5F]"
                    />
                    {fieldErrors.email && (
                      <p className="mt-1 text-xs text-red-600">{fieldErrors.email}</p>
                    )}
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label
                        htmlFor="signin-password"
                        className="block text-xs font-medium text-slate-700"
                      >
                        Password
                      </label>
                      <button
                        type="button"
                        onClick={() => switchAdminMode('forgot')}
                        disabled={isSigningIn}
                        data-testid="forgot-password-button"
                        className="px-2 py-0.5 text-xs font-medium text-[#1E3A5F] rounded hover:bg-slate-100 hover:text-[#162D4A] transition-colors cursor-pointer"
                      >
                        Forgot password?
                      </button>
                    </div>
                    <div className="relative">
                      <input
                        id="signin-password"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="current-password"
                        value={password}
                        onChange={(e) => {
                          setPassword(e.target.value);
                          if (fieldErrors.password) {
                            setFieldErrors((prev) => ({ ...prev, password: undefined }));
                          }
                        }}
                        placeholder="Enter your password"
                        className="w-full min-h-[42px] pl-3 pr-10 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20 focus:border-[#1E3A5F]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        className="absolute inset-y-0 right-1.5 my-auto h-8 w-8 inline-flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded transition-colors cursor-pointer"
                      >
                        {showPassword ? (
                          <EyeOff className="w-4 h-4" aria-hidden="true" />
                        ) : (
                          <Eye className="w-4 h-4" aria-hidden="true" />
                        )}
                      </button>
                    </div>
                    {fieldErrors.password && (
                      <p className="mt-1 text-xs text-red-600">{fieldErrors.password}</p>
                    )}
                  </div>

                  <button
                    type="submit"
                    disabled={isSigningIn}
                    data-testid="email-signin-submit"
                    className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-[#1E3A5F] rounded-lg hover:bg-[#294973] active:bg-[#162D4A] disabled:opacity-60 disabled:cursor-not-allowed transition-colors cursor-pointer"
                  >
                    <LogIn className="w-4 h-4" aria-hidden="true" />
                    <span>{isSigningIn ? 'Signing in...' : 'Sign In with Email'}</span>
                  </button>
                </form>
              )}

              {adminMode === 'signup' && (
                <form onSubmit={(e) => void handleSignUpSubmit(e)} noValidate className="space-y-3.5">
                  <div>
                    <label
                      htmlFor="signup-name"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Full Name <span className="text-slate-400 font-normal">(Optional)</span>
                    </label>
                    <input
                      id="signup-name"
                      type="text"
                      autoComplete="name"
                      value={displayName}
                      onChange={(e) => {
                        setDisplayName(e.target.value);
                        if (fieldErrors.displayName) {
                          setFieldErrors((prev) => ({ ...prev, displayName: undefined }));
                        }
                      }}
                      placeholder="Juan Dela Cruz"
                      className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20 focus:border-[#1E3A5F]"
                    />
                    {fieldErrors.displayName && (
                      <p className="mt-1 text-xs text-red-600">{fieldErrors.displayName}</p>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="signup-email"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Admin Email Address <span className="text-red-600">*</span>
                    </label>
                    <input
                      id="signup-email"
                      type="email"
                      autoComplete="email"
                      value={email}
                      onChange={(e) => {
                        setEmail(e.target.value);
                        if (fieldErrors.email) setFieldErrors((prev) => ({ ...prev, email: undefined }));
                      }}
                      placeholder="admin@gmail.com"
                      className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20 focus:border-[#1E3A5F]"
                    />
                    {fieldErrors.email && (
                      <p className="mt-1 text-xs text-red-600">{fieldErrors.email}</p>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="signup-password"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Password <span className="text-red-600">*</span>
                    </label>
                    <div className="relative">
                      <input
                        id="signup-password"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        value={password}
                        onChange={(e) => {
                          setPassword(e.target.value);
                          if (fieldErrors.password) {
                            setFieldErrors((prev) => ({ ...prev, password: undefined }));
                          }
                        }}
                        placeholder="Minimum 6 characters"
                        className="w-full min-h-[42px] pl-3 pr-10 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20 focus:border-[#1E3A5F]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        className="absolute inset-y-0 right-1.5 my-auto h-8 w-8 inline-flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded transition-colors cursor-pointer"
                      >
                        {showPassword ? (
                          <EyeOff className="w-4 h-4" aria-hidden="true" />
                        ) : (
                          <Eye className="w-4 h-4" aria-hidden="true" />
                        )}
                      </button>
                    </div>
                    {fieldErrors.password && (
                      <p className="mt-1 text-xs text-red-600">{fieldErrors.password}</p>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="signup-confirm-password"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Confirm Password <span className="text-red-600">*</span>
                    </label>
                    <div className="relative">
                      <input
                        id="signup-confirm-password"
                        type={showConfirmPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        value={confirmPassword}
                        onChange={(e) => {
                          setConfirmPassword(e.target.value);
                          if (fieldErrors.confirmPassword) {
                            setFieldErrors((prev) => ({ ...prev, confirmPassword: undefined }));
                          }
                        }}
                        placeholder="Re-enter your password"
                        className="w-full min-h-[42px] pl-3 pr-10 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20 focus:border-[#1E3A5F]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowConfirmPassword((prev) => !prev)}
                        aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                        className="absolute inset-y-0 right-1.5 my-auto h-8 w-8 inline-flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded transition-colors cursor-pointer"
                      >
                        {showConfirmPassword ? (
                          <EyeOff className="w-4 h-4" aria-hidden="true" />
                        ) : (
                          <Eye className="w-4 h-4" aria-hidden="true" />
                        )}
                      </button>
                    </div>
                    {fieldErrors.confirmPassword && (
                      <p className="mt-1 text-xs text-red-600">{fieldErrors.confirmPassword}</p>
                    )}
                  </div>

                  <button
                    type="submit"
                    disabled={isSigningIn}
                    data-testid="email-signup-submit"
                    className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-[#1E3A5F] rounded-lg hover:bg-[#294973] active:bg-[#162D4A] disabled:opacity-60 disabled:cursor-not-allowed transition-colors cursor-pointer"
                  >
                    <UserPlus className="w-4 h-4" aria-hidden="true" />
                    <span>{isSigningIn ? 'Creating account...' : 'Create Account'}</span>
                  </button>
                </form>
              )}

              {adminMode === 'forgot' && (
                <form onSubmit={(e) => void handleResetSubmit(e)} noValidate className="space-y-3.5">
                  <div>
                    <label
                      htmlFor="reset-email"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Admin Email Address
                    </label>
                    <input
                      id="reset-email"
                      type="email"
                      autoComplete="email"
                      value={email}
                      onChange={(e) => {
                        setEmail(e.target.value);
                        if (fieldErrors.email) setFieldErrors((prev) => ({ ...prev, email: undefined }));
                      }}
                      placeholder="admin@gmail.com"
                      className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20 focus:border-[#1E3A5F]"
                    />
                    {fieldErrors.email && (
                      <p className="mt-1 text-xs text-red-600">{fieldErrors.email}</p>
                    )}
                  </div>

                  <button
                    type="submit"
                    disabled={isSigningIn}
                    data-testid="reset-password-submit"
                    className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-[#1E3A5F] rounded-lg hover:bg-[#294973] active:bg-[#162D4A] disabled:opacity-60 disabled:cursor-not-allowed transition-colors cursor-pointer"
                  >
                    <Mail className="w-4 h-4" aria-hidden="true" />
                    <span>{isSigningIn ? 'Sending reset link...' : 'Send Password Reset Link'}</span>
                  </button>
                </form>
              )}

              {adminMode !== 'forgot' && (
                <>
                  <div className="relative flex items-center py-1">
                    <div className="flex-grow border-t border-slate-200" />
                    <span className="shrink mx-3 text-[11px] font-medium uppercase tracking-wider text-slate-400">
                      or
                    </span>
                    <div className="flex-grow border-t border-slate-200" />
                  </div>

                  <button
                    type="button"
                    onClick={() => void onGoogleSignIn()}
                    disabled={isSigningIn}
                    data-testid="google-signin-button"
                    className="w-full min-h-[44px] inline-flex items-center justify-center gap-3 px-4 py-2.5 text-sm font-semibold text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 hover:border-slate-400 active:bg-slate-100 disabled:opacity-60 disabled:cursor-not-allowed transition-colors cursor-pointer shadow-xs"
                  >
                    <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                      <path
                        fill="#4285F4"
                        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                      />
                      <path
                        fill="#34A853"
                        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                      />
                      <path
                        fill="#EA4335"
                        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                      />
                    </svg>
                    <span>{isSigningIn ? 'Signing in...' : 'Continue with Gmail / Google'}</span>
                  </button>

                  <button
                    type="button"
                    disabled={isSigningIn}
                    onClick={() => {
                      setScannerCameraMode('card');
                      setScannerAutoStart(false);
                      setScannerTarget('admin-auth');
                    }}
                    data-testid="admin-scan-credentials-button"
                    className="w-full min-h-[40px] inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold text-[#1E3A5F] bg-slate-50 border border-slate-300 rounded-lg hover:bg-slate-100 hover:border-slate-400 disabled:opacity-60 transition-colors cursor-pointer"
                  >
                    <ScanLine className="w-4 h-4" aria-hidden="true" />
                    <span>Scan Credentials Image</span>
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      </div>
      <CredentialScannerModal
        isOpen={scannerTarget !== null}
        target={scannerTarget ?? 'employee-lookup'}
        initialCameraMode={scannerCameraMode}
        autoStartCamera={scannerAutoStart}
        title={
          scannerTarget === 'admin-auth'
            ? 'Scan Admin Credentials'
            : scannerCameraMode === 'qr'
              ? 'Scan Employee QR Code'
              : 'Scan ID or Leave Card'
        }
        subtitle={
          scannerTarget === 'admin-auth'
            ? 'Capture or upload an image containing your email or credential note to auto-fill your sign-in fields.'
            : 'Scan an Employee QR code to open a leave card directly, or capture/upload an ID or leave card photo.'
        }
        onClose={() => {
          setScannerTarget(null);
          setScannerAutoStart(false);
        }}
        onDetected={handleScannedCredentials}
      />
      <OfflineIndicator />
    </div>
  );
}
