import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  applyActionCode,
  createUserWithEmailAndPassword,
  isSignInWithEmailLink,
  onAuthStateChanged,
  reauthenticateWithPopup,
  sendEmailVerification,
  sendPasswordResetEmail,
  sendSignInLinkToEmail,
  signInWithEmailAndPassword,
  signInWithEmailLink,
  signInWithPopup,
  signOut,
  updateProfile,
  verifyBeforeUpdateEmail,
  type User,
} from 'firebase/auth';
import { waitForPendingWrites } from 'firebase/firestore';
import {
  CheckCircle2,
  Eye,
  FileBarChart2,
  FileSpreadsheet,
  LogOut,
  ScanLine,
  UserPlus,
  X,
} from 'lucide-react';
import { AddEmployeeModal } from './components/AddEmployeeModal';
import { AdminAccessModal } from './components/AdminAccessModal';
import { AdminDashboard } from './components/AdminDashboard';
import { AdminSettingsModal } from './components/AdminSettingsModal';
import { EmailVerificationGate } from './components/EmailVerificationGate';
import { EmployeeQrModal } from './components/EmployeeQrModal';
import { ExportLeaveCardModal } from './components/ExportLeaveCardModal';
import {
  FullLeaveCardScannerModal,
  type FullLeaveCardImportPayload,
} from './components/FullLeaveCardScannerModal';
import { GoogleSignInGate } from './components/GoogleSignInGate';
import { LeaveCardHeader } from './components/LeaveCardHeader';
import { LeaveEntryForm } from './components/LeaveEntryForm';
import { LeaveLedgerTable } from './components/LeaveLedgerTable';
import { MobileBottomNav } from './components/MobileBottomNav';
import { NfaLogo } from './components/NfaLogo';
import { OfflineIndicator } from './components/OfflineIndicator';
import { OfflineModeToggle } from './components/OfflineModeToggle';
import { OfflineUnlockGate } from './components/OfflineUnlockGate';
import { OfficialLeaveCardSheet } from './components/OfficialLeaveCardSheet';
import { PrintLeaveCardModal } from './components/PrintLeaveCardModal';
import { DEFAULT_PRINT_OPTIONS, buildPrintPageCss } from './utils/printOptions';
import {
  ProfileModal,
  type EmailVerificationDraft,
  type EmailVerificationResult,
} from './components/ProfileModal';
import { RemotePhoneScannerView } from './components/RemotePhoneScannerView';
import { RosterSummaryView } from './components/RosterSummaryView';
import { SignOutConfirmModal } from './components/SignOutConfirmModal';
import { UnauthorizedAccessView } from './components/UnauthorizedAccessView';
import { LinkedSheetsPanel } from './components/LinkedSheetsPanel';
import { StatementsWorkspace } from './components/StatementsWorkspace';
import {
  WorkbookWorkspace,
  type WorkbookFocusRequest,
} from './components/workbook/WorkbookWorkspace';
import { createDefaultWorkbookSheets } from './data/seedWorkbook';
import { isAnnualBalancesSheet } from './utils/workbookEngine';
import {
  createStatementSheetForYear,
  ensureStatementSheetsForYears,
  getSortedStatementSheets,
  getStatementYearFromSheet,
  syncAllEmployeesIntoStatementSheets,
  upsertEmployeeIntoStatementSheets,
} from './utils/statementYearManager';
import { getNextAlphaCardNumber } from './utils/rosterSync';
import { PwaInstallAction } from './components/PwaInstallControl';
import { useOfflineMode } from './hooks/useOnlineStatus';
import type {
  ActiveView,
  AdminRecord,
  CivilStatusHistoryEntry,
  Employee,
  EmployeeSectionCode,
  LeaveEntry,
  PositionHistoryEntry,
  UserAccessRole,
  UserProfile,
} from './types/leave';
import type { WorkbookSheet } from './types/workbook';
import {
  buildEmailVerificationContinueUrl,
  formatFirebaseAuthError,
  normalizeAuthEmail,
} from './utils/authHelpers';
import {
  applyFirestoreNetworkMode,
  auth,
  db,
  googleProvider,
  setAppOfflineMode,
} from './utils/firebase';
import {
  findEmployeeCandidatesByNameInFirestore,
  loadEmployeeCardsByIdsInFirestore,
  addAdminInFirestore,
  addEntryInFirestore,
  createEmployeeInFirestore,
  deleteEmployeeWithEntriesInFirestore,
  deleteEntryInFirestore,
  fetchLinkedUserProfileByEmail,
  fetchProfilesForEmails,
  importScannedLeaveCardInFirestore,
  linkVerifiedEmployeeEmailInFirestore,
  loadSessionAccessAndEmployees,
  removeAdminInFirestore,
  restoreSampleEmployeesInFirestore,
  syncUserAccountOnLogin,
  transferPrimaryAdminInFirestore,
  updateEmployeeInFirestore,
  updateEntryInFirestore,
  updateUserProfileInFirestore,
} from './utils/firestoreLedger';
import type { LeaveCardImportProgress } from './utils/firestorePayloads';
import type { EmployeeNameSession } from './utils/employeeNameAuth';
import {
  OPEN_EMPLOYEE_QR_EVENT,
  hasMalformedEmployeeQrParam,
  isValidEmployeeQrId,
  parseEmployeeQrLink,
} from './utils/employeeQrCode';
import { maskEmailAddress, normalizeEmail } from './utils/firestorePayloads';
import { getSafeAvatarSrc } from './utils/profileHelpers';
import {
  OFFLINE_STATE_CHANGED_EVENT,
  clearCachedAdminSession,
  clearPendingOfflineWrites,
  getPendingOfflineWriteCount,
  isEffectiveOffline,
  saveCachedAdminSession,
} from './utils/offlineMode';
import {
  clearAppLockState,
  getAppLockState,
  hasOfflineUnlockForAccount,
  setAppLockState,
  type OfflineLockState,
} from './utils/offlineUnlock';
import {
  OPEN_REMOTE_SCAN_EVENT,
  hasMalformedRemoteScanParam,
  isValidScanSessionId,
  isValidScanToken,
  parseRemoteScanLink,
  type ParsedRemoteScanLink,
} from './utils/remoteScanSession';
import {
  computeLeaveLedger,
  sortEmployeesAlphabetically,
  summarizeLeaveBalances,
} from './utils/leaveCalculator';
import {
  resolveSelectedEmployeeId,
  resolveViewForRole,
} from './utils/navigationState';
import {
  loadActiveView,
  loadEmployeeNameSession,
  loadLocalEmployeeProfileDraft,
  loadPendingEmployeeVerification,
  loadSelectedEmployeeId,
  saveActiveSheetId,
  saveActiveView,
  saveEmployeeNameSession,
  saveLocalEmployeeProfileDraft,
  savePendingEmployeeVerification,
  saveSelectedEmployeeId,
  type LocalEmployeeProfileDraft,
} from './utils/storage';
import {
  deleteWorkbookSheetFromFirestore,
  loadWorkbookSheetsFromFirestore,
  saveWorkbookSheetToFirestore,
} from './utils/workbookStorage';

function parseReadableError(error: unknown, fallback: string): string {
  const raw = error instanceof Error ? error.message : String(error);
  try {
    const parsed = JSON.parse(raw) as { error?: string };
    if (parsed.error?.includes('Quota exceeded')) {
      return 'Daily database quota has been reached. Quota resets daily at midnight Pacific Time.';
    }
    if (parsed.error) return parsed.error;
  } catch {
    // Plain error string
  }
  return raw || fallback;
}

export default function App() {
  const [remoteScanLink, setRemoteScanLink] = useState<ParsedRemoteScanLink | null>(() => {
    if (typeof window === 'undefined') return null;
    const parsed = parseRemoteScanLink(window.location.search, window.location.hash);
    if (parsed) return parsed;
    if (hasMalformedRemoteScanParam(window.location.search, window.location.hash)) {
      return { sessionId: '', token: '' };
    }
    return null;
  });
  const [pendingEmployeeQrId, setPendingEmployeeQrId] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    return parseEmployeeQrLink(window.location.search, window.location.hash);
  });
  const [hasMalformedEmployeeQr, setHasMalformedEmployeeQr] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return hasMalformedEmployeeQrParam(window.location.search, window.location.hash);
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const hadEmployeeQrParam =
      parseEmployeeQrLink(window.location.search, window.location.hash) !== null ||
      hasMalformedEmployeeQrParam(window.location.search, window.location.hash);
    if (hadEmployeeQrParam) {
      try {
        window.history.replaceState({}, document.title, window.location.pathname);
      } catch {
        // Ignore history restrictions in sandboxed frames
      }
    }
  }, []);

  useEffect(() => {
    const handleOpenRemoteScan = (event: Event) => {
      const detail = (event as CustomEvent<unknown>).detail;
      if (!detail || typeof detail !== 'object') return;
      const { sessionId, token } = detail as Partial<ParsedRemoteScanLink>;
      if (isValidScanSessionId(sessionId) && isValidScanToken(token)) {
        setRemoteScanLink({ sessionId, token });
      }
    };
    const handleOpenEmployeeQr = (event: Event) => {
      const detail = (event as CustomEvent<unknown>).detail;
      if (!detail || typeof detail !== 'object') return;
      const { employeeId } = detail as { employeeId?: unknown };
      if (isValidEmployeeQrId(employeeId)) {
        setRemoteScanLink(null);
        setHasMalformedEmployeeQr(false);
        setPendingEmployeeQrId(employeeId);
      }
    };
    window.addEventListener(OPEN_REMOTE_SCAN_EVENT, handleOpenRemoteScan);
    window.addEventListener(OPEN_EMPLOYEE_QR_EVENT, handleOpenEmployeeQr);
    return () => {
      window.removeEventListener(OPEN_REMOTE_SCAN_EVENT, handleOpenRemoteScan);
      window.removeEventListener(OPEN_EMPLOYEE_QR_EVENT, handleOpenEmployeeQr);
    };
  }, []);

  const handleConsumeEmployeeQr = useCallback(() => {
    setPendingEmployeeQrId(null);
    setHasMalformedEmployeeQr(false);
  }, []);

  if (remoteScanLink) {
    return (
      <RemotePhoneScannerView
        sessionId={remoteScanLink.sessionId}
        token={remoteScanLink.token}
        onExit={() => setRemoteScanLink(null)}
        onOpenEmployeeQr={(employeeId) => {
          if (isValidEmployeeQrId(employeeId)) {
            setRemoteScanLink(null);
            setHasMalformedEmployeeQr(false);
            setPendingEmployeeQrId(employeeId);
          }
        }}
      />
    );
  }

  return (
    <NfaLeaveCardApp
      pendingEmployeeQrId={pendingEmployeeQrId}
      hasMalformedEmployeeQr={hasMalformedEmployeeQr}
      onConsumeEmployeeQr={handleConsumeEmployeeQr}
    />
  );
}

interface NfaLeaveCardAppProps {
  pendingEmployeeQrId: string | null;
  hasMalformedEmployeeQr: boolean;
  onConsumeEmployeeQr: () => void;
}

function NfaLeaveCardApp({
  pendingEmployeeQrId,
  hasMalformedEmployeeQr,
  onConsumeEmployeeQr,
}: NfaLeaveCardAppProps) {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [employeeNameSession, setEmployeeNameSession] = useState<EmployeeNameSession | null>(() =>
    loadEmployeeNameSession(),
  );
  const [candidateEmployees, setCandidateEmployees] = useState<Employee[]>([]);
  const [isEmailVerified, setIsEmailVerified] = useState(false);
  const [userRole, setUserRole] = useState<UserAccessRole | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [isCheckingVerification, setIsCheckingVerification] = useState(false);
  const [isResendingVerification, setIsResendingVerification] = useState(false);
  const [verificationError, setVerificationError] = useState<string | null>(null);
  const [verificationStatus, setVerificationStatus] = useState<string | null>(null);

  const [employees, setEmployees] = useState<Employee[]>([]);
  const [admins, setAdmins] = useState<AdminRecord[]>([]);
  const [linkedProfilesByEmail, setLinkedProfilesByEmail] = useState<Record<string, UserProfile | null>>({});
  const [selectedEmployeeId, setSelectedEmployeeId] = useState<string | null>(() =>
    loadSelectedEmployeeId(),
  );
  const [isDbLoading, setIsDbLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isSyncingOffline, setIsSyncingOffline] = useState(false);
  const [dbError, setDbError] = useState<string | null>(null);
  const [fatalError, setFatalError] = useState<Error | null>(null);

  const {
    isOnline,
    isBrowserOnline,
    isManualOffline,
    pendingWriteCount,
    setManualOffline,
    toggleManualOffline,
  } = useOfflineMode();
  const wasOfflineRef = useRef(!isOnline);
  const isSyncingOfflineRef = useRef(false);
  const hasAttemptedStartupSyncRef = useRef(false);
  const hasAutoRoutedDashboardRef = useRef(false);
  const skipNextNameSessionFetchRef = useRef(false);

  const [activeView, setActiveView] = useState<ActiveView>(() => loadActiveView() ?? 'card');
  const [isEmployeeModalOpen, setIsEmployeeModalOpen] = useState(false);
  const [isAdminModalOpen, setIsAdminModalOpen] = useState(false);
  const [isProfileModalOpen, setIsProfileModalOpen] = useState(false);
  const [isAdminSettingsModalOpen, setIsAdminSettingsModalOpen] = useState(false);
  const [isMapsQuotaExceeded, setIsMapsQuotaExceeded] = useState(false);
  const [editingEmployee, setEditingEmployee] = useState<Employee | null>(null);
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  const [isPrintModalOpen, setIsPrintModalOpen] = useState(false);
  const [qrModalState, setQrModalState] = useState<{
    open: boolean;
    employee: Employee | null;
    singleOnly: boolean;
  }>({ open: false, employee: null, singleOnly: false });
  const [fullCardScannerState, setFullCardScannerState] = useState<{
    open: boolean;
    targetEmployee: Employee | null;
  }>({ open: false, targetEmployee: null });
  const [isOpeningEmployeeQr, setIsOpeningEmployeeQr] = useState(false);
  const [isSignOutModalOpen, setIsSignOutModalOpen] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [offlineLockState, setOfflineLockState] = useState<OfflineLockState | null>(() =>
    getAppLockState(),
  );
  const [hasOfflineUnlock, setHasOfflineUnlock] = useState(false);

  const [localEmployeeProfileDraft, setLocalEmployeeProfileDraft] =
    useState<LocalEmployeeProfileDraft | null>(() =>
      loadLocalEmployeeProfileDraft(loadSelectedEmployeeId()),
    );
  const [profileNotice, setProfileNotice] = useState<string | null>(null);
  const hasHandledEmailLinkRef = useRef(false);

  const [workbookSheets, setWorkbookSheets] = useState<WorkbookSheet[]>(() =>
    ensureStatementSheetsForYears(createDefaultWorkbookSheets()),
  );
  const [dirtySheetIds, setDirtySheetIds] = useState<string[]>([]);
  const [hasLoadedWorkbook, setHasLoadedWorkbook] = useState(false);
  const [isWorkbookLoading, setIsWorkbookLoading] = useState(false);
  const [isSavingWorkbook, setIsSavingWorkbook] = useState(false);
  const [workbookError, setWorkbookError] = useState<string | null>(null);
  const [workbookStatus, setWorkbookStatus] = useState<string | null>(null);
  const [workbookFocusRequest, setWorkbookFocusRequest] =
    useState<WorkbookFocusRequest | null>(null);

  const hasLoadedWorkbookRef = useRef(hasLoadedWorkbook);
  hasLoadedWorkbookRef.current = hasLoadedWorkbook;
  const dirtySheetIdsRef = useRef(dirtySheetIds);
  dirtySheetIdsRef.current = dirtySheetIds;
  const workbookSheetsRef = useRef(workbookSheets);
  workbookSheetsRef.current = workbookSheets;
  const employeesRef = useRef(employees);
  employeesRef.current = employees;
  const userRoleRef = useRef(userRole);
  userRoleRef.current = userRole;

  if (fatalError) {
    throw fatalError;
  }

  useEffect(() => {
    const handleQuotaExceeded = () => {
      setIsMapsQuotaExceeded(true);
    };
    window.addEventListener('gmp-quota-exceeded', handleQuotaExceeded);
    return () => window.removeEventListener('gmp-quota-exceeded', handleQuotaExceeded);
  }, []);

  useEffect(() => {
    if (hasHandledEmailLinkRef.current || typeof window === 'undefined') {
      return;
    }
    const currentUrl = window.location.href;
    const reportLinkError = (message: string) => {
      setAuthError(message);
      if (loadEmployeeNameSession()) {
        setDbError(message);
      }
    };

    if (isSignInWithEmailLink(auth, currentUrl)) {
      hasHandledEmailLinkRef.current = true;
      const pending = loadPendingEmployeeVerification();
      if (!pending?.targetEmail) {
        reportLinkError(
          'Email verification link detected, but the pending verification session was not found on this browser. Please open the link in the same browser where you requested it.',
        );
        window.history.replaceState({}, document.title, window.location.pathname);
        return;
      }

      setIsSigningIn(true);
      void signInWithEmailLink(auth, pending.targetEmail, currentUrl)
        .then(() => {
          window.history.replaceState({}, document.title, window.location.pathname);
        })
        .catch((error) => {
          savePendingEmployeeVerification(null);
          reportLinkError(
            formatFirebaseAuthError(
              error,
              'Could not complete email link verification. Please request a fresh verification link.',
            ),
          );
          window.history.replaceState({}, document.title, window.location.pathname);
        })
        .finally(() => {
          setIsSigningIn(false);
        });
      return;
    }

    const params = new URLSearchParams(window.location.search);
    const mode = params.get('mode');
    const oobCode = params.get('oobCode');
    if (oobCode && (mode === 'verifyAndChangeEmail' || mode === 'verifyEmail')) {
      hasHandledEmailLinkRef.current = true;
      void applyActionCode(auth, oobCode)
        .then(async () => {
          window.history.replaceState({}, document.title, window.location.pathname);
          const currentUser = auth.currentUser;
          if (currentUser) {
            try {
              await currentUser.reload();
              await currentUser.getIdToken(true);
              setUser(auth.currentUser);
              setIsEmailVerified(Boolean(auth.currentUser?.emailVerified));
              setProfileNotice('Your email address has been verified.');
              return;
            } catch {
              // Email change can revoke the prior session token; prompt sign-in below
            }
          }
          setProfileNotice(
            'Your email address has been verified. Sign in with your verified email if prompted.',
          );
        })
        .catch((error) => {
          window.history.replaceState({}, document.title, window.location.pathname);
          reportLinkError(
            formatFirebaseAuthError(
              error,
              'This verification link is invalid or has expired. Please request a new link.',
            ),
          );
        });
    }
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setIsEmailVerified(Boolean(firebaseUser?.emailVerified));
      setAuthReady(true);
      setAuthError(null);
      setVerificationError(null);
      if (firebaseUser) {
        saveEmployeeNameSession(null);
        setEmployeeNameSession(null);
        setCandidateEmployees([]);
      } else {
        if (!loadEmployeeNameSession()) {
          setUserRole(null);
          setUserProfile(null);
          setEmployees([]);
          setAdmins([]);
          setLinkedProfilesByEmail({});
          setDbError(null);
          hasAutoRoutedDashboardRef.current = false;
          setActiveView('card');
        }
        setWorkbookSheets(createDefaultWorkbookSheets());
        setDirtySheetIds([]);
        setHasLoadedWorkbook(false);
        setWorkbookError(null);
        setWorkbookStatus(null);
        setVerificationStatus(null);
        setIsSignOutModalOpen(false);
        setIsSigningOut(false);
        setIsAdminSettingsModalOpen(false);
        setFullCardScannerState({ open: false, targetEmployee: null });
      }
    });
    return unsubscribe;
  }, []);

  const loadAccountAndEmployees = useCallback(async (signedInUser: User) => {
    setIsDbLoading(true);
    setDbError(null);
    try {
      let loadedProfile = await syncUserAccountOnLogin(signedInUser);

      const pending = loadPendingEmployeeVerification();
      const signedInEmail = normalizeEmail(signedInUser.email);
      if (
        !isEffectiveOffline() &&
        pending &&
        signedInUser.emailVerified &&
        (pending.allowAnyGoogleEmail ||
          normalizeEmail(pending.targetEmail) === signedInEmail)
      ) {
        savePendingEmployeeVerification(null);
        const localDraft = loadLocalEmployeeProfileDraft(pending.employeeId);
        const mergedPhoto = pending.customPhotoURL || localDraft?.customPhotoURL || '';
        const mergedContact = pending.contactNumber || localDraft?.contactNumber || '';

        if (mergedPhoto || mergedContact) {
          loadedProfile = await updateUserProfileInFirestore(signedInUser, {
            customPhotoURL: mergedPhoto,
            contactNumber: mergedContact,
          });
        }

        const linkResult = await linkVerifiedEmployeeEmailInFirestore(
          signedInUser,
          pending.employeeId,
        );
        if (linkResult.status === 'conflict') {
          setDbError(
            `This leave card is already linked to ${linkResult.existingMaskedEmail || 'another verified email address'}. Please verify with that email or contact an administrator.`,
          );
        } else if (linkResult.status === 'not-synced') {
          setProfileNotice(
            `Verified ${signedInEmail} and saved your profile photo and contact number. Your card will finish linking once an administrator signs in.`,
          );
        } else {
          saveLocalEmployeeProfileDraft(null, pending.employeeId);
          setLocalEmployeeProfileDraft(null);
          setSelectedEmployeeId(pending.employeeId);
          setProfileNotice(
            `Verified ${signedInEmail} and synced your profile picture and contact number.`,
          );
        }
      }

      setUserProfile(loadedProfile);
      const normalizedSelfEmail = normalizeEmail(loadedProfile.email);
      if (normalizedSelfEmail) {
        setLinkedProfilesByEmail((prev) => ({
          ...prev,
          [normalizedSelfEmail]: loadedProfile,
        }));
      }
      const session = await loadSessionAccessAndEmployees(signedInUser);
      setUserRole(session.role);
      setEmployees(session.employees);
      setAdmins(session.admins);
      if (session.role === 'admin') {
        if (!hasAutoRoutedDashboardRef.current) {
          hasAutoRoutedDashboardRef.current = true;
          setActiveView(
            resolveViewForRole(loadActiveView(), 'admin', session.employees.length),
          );
        }
        if (isEffectiveOffline() && session.employees.length === 0) {
          setDbError(
            'You are currently offline and no cached leave cards were found on this device yet. Connect to the internet once while signed in to cache them for offline editing.',
          );
        }
        if (!isEffectiveOffline()) {
          const profileEmails = [
            ...session.admins.map((a) => a.email),
            ...session.employees.map((e) => e.employeeEmail || ''),
          ].filter(Boolean);
          if (profileEmails.length > 0) {
            void fetchProfilesForEmails(profileEmails)
              .then((profilesMap) => {
                setLinkedProfilesByEmail((prev) => ({
                  ...prev,
                  ...profilesMap,
                }));
              })
              .catch(() => {
                // Ignore transient profile directory lookup failures
              });
          }
          // Warm-cache workbook sheets silently so the Sheets tab is ready offline too
          if (!hasLoadedWorkbookRef.current) {
            void loadWorkbookSheetsFromFirestore()
              .then((loadedSheets) => {
                setWorkbookSheets((prev) =>
                  dirtySheetIdsRef.current.length > 0 ? prev : loadedSheets,
                );
                setHasLoadedWorkbook(true);
              })
              .catch(() => {
                // Ignore background warm-cache failures; Sheets tab will load on demand
              });
          }
        }
      } else {
        hasAutoRoutedDashboardRef.current = false;
        setActiveView(
          resolveViewForRole(loadActiveView(), session.role, session.employees.length),
        );
      }
      setSelectedEmployeeId((prevId) =>
        resolveSelectedEmployeeId(prevId ?? loadSelectedEmployeeId(), session.employees),
      );
    } catch (error) {
      const message = parseReadableError(error, 'Failed to load your leave cards from Firestore.');
      if (message.includes('Missing or insufficient permissions')) {
        setFatalError(error instanceof Error ? error : new Error(message));
      } else if (message.includes('the client is offline')) {
        setDbError(
          'You are currently offline and no cached leave cards were found on this device yet. Connect to the internet once to sync your data for offline access.',
        );
      } else {
        setDbError(message);
      }
    } finally {
      setIsDbLoading(false);
    }
  }, []);

  const loadReadOnlyEmployeeSession = useCallback(async (session: EmployeeNameSession) => {
    setIsDbLoading(true);
    setDbError(null);
    try {
      const loaded = await loadEmployeeCardsByIdsInFirestore(session.employeeIds);
      if (loaded.length === 0) {
        saveEmployeeNameSession(null);
        setEmployeeNameSession(null);
        setUserRole(null);
        setEmployees([]);
        setAuthError(
          'Your leave card could not be found. Please re-enter your surname or full name.',
        );
        return;
      }
      setUserRole('employee');
      setUserProfile(null);
      setAdmins([]);
      setLinkedProfilesByEmail({});
      setEmployees(loaded);
      hasAutoRoutedDashboardRef.current = false;
      setActiveView(resolveViewForRole(loadActiveView(), 'employee', loaded.length));
      setSelectedEmployeeId(
        resolveSelectedEmployeeId(
          loadSelectedEmployeeId() ?? session.selectedEmployeeId,
          loaded,
        ),
      );
    } catch (error) {
      const message = parseReadableError(error, 'Failed to load your leave card from Firestore.');
      if (message.includes('Missing or insufficient permissions')) {
        setFatalError(error instanceof Error ? error : new Error(message));
      } else if (message.includes('the client is offline')) {
        setUserRole('employee');
        setDbError(
          'You are currently offline and no cached leave card was found on this device yet. Connect to the internet once to view and cache your card.',
        );
      } else {
        setUserRole('employee');
        setDbError(message);
      }
    } finally {
      setIsDbLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!authReady || !user || !isEmailVerified) return;
    void loadAccountAndEmployees(user);
  }, [authReady, user, isEmailVerified, loadAccountAndEmployees]);

  useEffect(() => {
    if (!authReady || user || !employeeNameSession || pendingEmployeeQrId) return;
    if (skipNextNameSessionFetchRef.current) {
      skipNextNameSessionFetchRef.current = false;
      return;
    }
    void loadReadOnlyEmployeeSession(employeeNameSession);
  }, [authReady, user, employeeNameSession, pendingEmployeeQrId, loadReadOnlyEmployeeSession]);

  const waitForPendingWritesWithTimeout = useCallback(async (timeoutMs = 20_000): Promise<boolean> => {
    let timerId: number | undefined;
    let onOffline: (() => void) | null = null;
    try {
      const outcome = await Promise.race([
        waitForPendingWrites(db).then(() => 'synced' as const),
        new Promise<'timeout'>((resolve) => {
          timerId = window.setTimeout(() => resolve('timeout'), timeoutMs);
        }),
        new Promise<'offline'>((resolve) => {
          onOffline = () => {
            if (isEffectiveOffline()) resolve('offline');
          };
          window.addEventListener('offline', onOffline);
          window.addEventListener(OFFLINE_STATE_CHANGED_EVENT, onOffline);
        }),
      ]);
      return outcome === 'synced';
    } finally {
      if (timerId !== undefined) window.clearTimeout(timerId);
      if (onOffline) {
        window.removeEventListener('offline', onOffline);
        window.removeEventListener(OFFLINE_STATE_CHANGED_EVENT, onOffline);
      }
    }
  }, []);

  const runOfflineSync = useCallback(
    async (options?: { showSuccessNotice?: boolean; reloadData?: boolean }) => {
      if (isSyncingOfflineRef.current || isEffectiveOffline()) return;
      const canSyncAdminOrVerified = Boolean(authReady && user && isEmailVerified);
      const canSyncNameSession = Boolean(authReady && !user && employeeNameSession);
      if (!canSyncAdminOrVerified && !canSyncNameSession) return;

      isSyncingOfflineRef.current = true;
      setIsSyncingOffline(true);
      const hadPending = getPendingOfflineWriteCount() > 0;
      const shouldReload = options?.reloadData !== false;

      try {
        await applyFirestoreNetworkMode(false);
        const synced = await waitForPendingWritesWithTimeout(20_000);
        if (!synced) {
          return;
        }
        clearPendingOfflineWrites();
        if (shouldReload) {
          if (user && isEmailVerified) {
            await loadAccountAndEmployees(user);
            if (
              hasLoadedWorkbookRef.current &&
              userRoleRef.current === 'admin' &&
              dirtySheetIdsRef.current.length === 0
            ) {
              try {
                const refreshedSheets = await loadWorkbookSheetsFromFirestore();
                setWorkbookSheets(refreshedSheets);
              } catch {
                // Keep cached workbook sheets if refresh fails transiently
              }
            }
          } else if (employeeNameSession) {
            await loadReadOnlyEmployeeSession(employeeNameSession);
          }
        }
        if (hadPending || options?.showSuccessNotice) {
          setProfileNotice('Back online — offline changes have been synced.');
        }
      } catch {
        // Keep current cached view; user can retry with Sync Now
      } finally {
        isSyncingOfflineRef.current = false;
        setIsSyncingOffline(false);
      }
    },
    [
      authReady,
      user,
      isEmailVerified,
      employeeNameSession,
      loadAccountAndEmployees,
      loadReadOnlyEmployeeSession,
      waitForPendingWritesWithTimeout,
    ],
  );

  useEffect(() => {
    if (!isOnline) {
      wasOfflineRef.current = true;
      return;
    }

    const canSyncAdminOrVerified = Boolean(authReady && user && isEmailVerified);
    const canSyncNameSession = Boolean(authReady && !user && employeeNameSession);
    if (!canSyncAdminOrVerified && !canSyncNameSession) {
      return;
    }

    const cameBackOnline = wasOfflineRef.current;
    const hasStartupPending =
      !hasAttemptedStartupSyncRef.current && getPendingOfflineWriteCount() > 0;
    if (!cameBackOnline && !hasStartupPending) {
      return;
    }

    wasOfflineRef.current = false;
    hasAttemptedStartupSyncRef.current = true;
    void runOfflineSync({ reloadData: cameBackOnline });
  }, [isOnline, authReady, user, isEmailVerified, employeeNameSession, runOfflineSync]);

  useEffect(() => {
    setLocalEmployeeProfileDraft(loadLocalEmployeeProfileDraft(selectedEmployeeId));
    if (selectedEmployeeId) {
      saveSelectedEmployeeId(selectedEmployeeId);
    }
  }, [selectedEmployeeId]);

  useEffect(() => {
    if (!authReady) return;
    if (!user && !employeeNameSession) return;
    if (user && (!isEmailVerified || userRole === null || userRole === 'unauthorized')) return;
    if (!user && employeeNameSession && userRole === null) return;
    saveActiveView(activeView);
  }, [authReady, user, employeeNameSession, isEmailVerified, userRole, activeView]);

  useEffect(() => {
    if (employees.length === 0) {
      if (userRole !== null && !isDbLoading && selectedEmployeeId !== null) {
        setSelectedEmployeeId(null);
        saveSelectedEmployeeId(null);
      }
      return;
    }
    const exists = employees.some((emp) => emp.id === selectedEmployeeId);
    if (!exists) {
      setSelectedEmployeeId(employees[0].id);
    }
  }, [employees, selectedEmployeeId, userRole, isDbLoading]);

  const activateEmployeeNameSession = useCallback((emp: Employee, queryName: string) => {
    const nextSession: EmployeeNameSession = {
      mode: 'employee-name',
      employeeIds: [emp.id],
      selectedEmployeeId: emp.id,
      displayName: emp.name,
      queryName: queryName.trim(),
    };
    skipNextNameSessionFetchRef.current = true;
    saveEmployeeNameSession(nextSession);
    setEmployeeNameSession(nextSession);
    setCandidateEmployees([]);
    setUserRole('employee');
    setUserProfile(null);
    setAdmins([]);
    setLinkedProfilesByEmail({});
    setEmployees([emp]);
    setSelectedEmployeeId(emp.id);
    hasAutoRoutedDashboardRef.current = false;
    setActiveView('card');
    setDbError(null);
  }, []);

  const handleEmployeeNameLookup = async (fullNameOrSurname: string) => {
    setIsSigningIn(true);
    setAuthError(null);
    setCandidateEmployees([]);
    try {
      const { candidates, resolvedEmployees } =
        await findEmployeeCandidatesByNameInFirestore(fullNameOrSurname);

      if (candidates.length === 0) {
        setAuthError(
          `No leave card found for "${fullNameOrSurname.trim()}". Try entering your surname only (e.g. AMOYAN) or check with an administrator.`,
        );
        return;
      }

      if (resolvedEmployees.length === 1) {
        activateEmployeeNameSession(resolvedEmployees[0], fullNameOrSurname);
        return;
      }

      if (candidates.length > 1) {
        setCandidateEmployees(candidates);
      }
    } catch (error) {
      const message = parseReadableError(error, 'Unable to look up your leave card.');
      if (message.includes('the client is offline')) {
        setAuthError(
          'You are currently offline. Connect to the internet once to look up and cache your leave card.',
        );
      } else {
        setAuthError(message);
      }
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleSelectEmployeeCandidate = async (candidate: Employee) => {
    setIsSigningIn(true);
    setAuthError(null);
    try {
      const loaded = await loadEmployeeCardsByIdsInFirestore([candidate.id]);
      if (loaded.length === 0) {
        setAuthError('That leave card is no longer available. Please search again.');
        setCandidateEmployees([]);
        return;
      }
      activateEmployeeNameSession(loaded[0], candidate.name);
    } catch (error) {
      setAuthError(parseReadableError(error, 'Unable to open the selected leave card.'));
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setIsSigningIn(true);
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (error) {
      setAuthError(formatFirebaseAuthError(error, 'Google sign-in failed. Please try again.'));
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleEmailSignIn = async (email: string, password: string) => {
    setIsSigningIn(true);
    setAuthError(null);
    try {
      await signInWithEmailAndPassword(auth, normalizeAuthEmail(email), password);
    } catch (error) {
      setAuthError(formatFirebaseAuthError(error, 'Email sign-in failed. Please try again.'));
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleEmailSignUp = async (displayName: string, email: string, password: string) => {
    setIsSigningIn(true);
    setAuthError(null);
    setVerificationError(null);
    let accountCreated = false;
    try {
      const normalizedEmail = normalizeAuthEmail(email);
      const credential = await createUserWithEmailAndPassword(auth, normalizedEmail, password);
      accountCreated = true;
      const trimmedName = displayName.trim();
      if (trimmedName) {
        await updateProfile(credential.user, { displayName: trimmedName });
      }
      await sendEmailVerification(credential.user);
      setVerificationStatus(
        `Verification link sent to ${normalizedEmail}. Verify your email, then click "I've Verified — Continue".`,
      );
    } catch (error) {
      const message = formatFirebaseAuthError(
        error,
        accountCreated
          ? 'Your account was created, but we could not send the verification email yet. Tap "Resend Verification Email" below.'
          : 'Could not create account. Please try again.',
      );
      if (accountCreated) {
        setVerificationError(message);
      } else {
        setAuthError(message);
      }
    } finally {
      setIsSigningIn(false);
    }
  };

  const handlePasswordReset = async (email: string) => {
    setIsSigningIn(true);
    setAuthError(null);
    try {
      await sendPasswordResetEmail(auth, normalizeAuthEmail(email));
    } catch (error) {
      const message = formatFirebaseAuthError(
        error,
        'Unable to send password reset email. Please try again.',
      );
      setAuthError(message);
      throw new Error(message);
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleCheckEmailVerification = async () => {
    const currentUser = auth.currentUser;
    if (!currentUser) return;
    setIsCheckingVerification(true);
    setVerificationError(null);
    try {
      await currentUser.reload();
      await currentUser.getIdToken(true);
      const refreshed = auth.currentUser;
      if (refreshed?.emailVerified) {
        setUser(refreshed);
        setIsEmailVerified(true);
        setVerificationStatus(null);
      } else {
        setVerificationError(
          'Your email address is not verified yet. Please click the verification link in your inbox and try again.',
        );
      }
    } catch (error) {
      setVerificationError(
        formatFirebaseAuthError(error, 'Unable to verify status right now. Please try again.'),
      );
    } finally {
      setIsCheckingVerification(false);
    }
  };

  const handleResendVerificationEmail = async () => {
    const currentUser = auth.currentUser;
    if (!currentUser) return;
    setIsResendingVerification(true);
    setVerificationError(null);
    setVerificationStatus(null);
    try {
      await sendEmailVerification(currentUser);
      setVerificationStatus(
        `A new verification link has been sent to ${currentUser.email ?? 'your email address'}.`,
      );
    } catch (error) {
      setVerificationError(
        formatFirebaseAuthError(error, 'Unable to resend verification email. Please try again.'),
      );
    } finally {
      setIsResendingVerification(false);
    }
  };

  const requestSignOut = () => {
    setIsSignOutModalOpen(true);
  };

  const handleConfirmSignOut = async () => {
    setIsSigningOut(true);
    try {
      setIsExportModalOpen(false);
      setIsPrintModalOpen(false);
      setIsEmployeeModalOpen(false);
      setIsAdminModalOpen(false);
      setIsProfileModalOpen(false);
      setIsAdminSettingsModalOpen(false);
      setFullCardScannerState({ open: false, targetEmployee: null });
      setVerificationError(null);
      setVerificationStatus(null);
      setProfileNotice(null);
      savePendingEmployeeVerification(null);
      saveEmployeeNameSession(null);
      saveActiveView(null);
      saveActiveSheetId(null);
      saveSelectedEmployeeId(null);
      setEmployeeNameSession(null);
      setCandidateEmployees([]);
      setUserRole(null);
      setEmployees([]);
      setAdmins([]);
      setLinkedProfilesByEmail({});
      setWorkbookSheets(createDefaultWorkbookSheets());
      setDirtySheetIds([]);
      setHasLoadedWorkbook(false);
      setWorkbookError(null);
      setWorkbookStatus(null);
      setDbError(null);
      clearCachedAdminSession();
      clearAppLockState();
      setOfflineLockState(null);
      if (isManualOffline) {
        await setAppOfflineMode(false);
      }
      if (auth.currentUser) {
        await signOut(auth);
      }
      setIsSignOutModalOpen(false);
    } finally {
      setIsSigningOut(false);
    }
  };

  const isAdmin = Boolean(user) && userRole === 'admin';
  const isReadOnlyEmployee = userRole === 'employee';

  useEffect(() => {
    if (!authReady) return;
    if (!user && offlineLockState) {
      clearAppLockState();
      setOfflineLockState(null);
    }
  }, [authReady, user, offlineLockState]);

  useEffect(() => {
    if (!isAdmin || !user?.email) {
      setHasOfflineUnlock(false);
      return;
    }
    setHasOfflineUnlock(hasOfflineUnlockForAccount(user.uid, user.email));
  }, [isAdmin, user?.uid, user?.email]);

  const handleLockForOffline = () => {
    if (!user?.uid || !user?.email || !hasOfflineUnlock) return;
    setIsSignOutModalOpen(false);
    setIsExportModalOpen(false);
    setIsPrintModalOpen(false);
    setIsEmployeeModalOpen(false);
    setIsAdminModalOpen(false);
    setIsProfileModalOpen(false);
    setIsAdminSettingsModalOpen(false);
    setFullCardScannerState({ open: false, targetEmployee: null });
    const nextLock = setAppLockState({ uid: user.uid, email: user.email });
    setOfflineLockState(nextLock);
  };

  const handleOfflineUnlocked = () => {
    clearAppLockState();
    setOfflineLockState(null);
  };

  const hasEmployeeNameSessionRef = useRef(Boolean(employeeNameSession));
  hasEmployeeNameSessionRef.current = Boolean(employeeNameSession);

  useEffect(() => {
    if (!authReady) return;
    if (hasMalformedEmployeeQr) {
      const msg = 'That Employee QR code link is invalid or incomplete. Please generate a new QR code and try again.';
      if (user || hasEmployeeNameSessionRef.current) {
        setDbError(msg);
      } else {
        setAuthError(msg);
      }
      onConsumeEmployeeQr();
      return;
    }
    if (!pendingEmployeeQrId) return;
    if (user && !isEmailVerified) return;
    if (user && isEmailVerified && (userRole === null || isDbLoading)) return;

    const targetId = pendingEmployeeQrId;
    if (user && isEmailVerified) {
      const existing = employees.find((emp) => emp.id === targetId);
      if (existing) {
        setSelectedEmployeeId(existing.id);
        setActiveView('card');
        setDbError(null);
        setQrModalState({ open: false, employee: null, singleOnly: false });
      } else if (userRole === 'admin') {
        setDbError('That Employee QR code could not be found. It may have been deleted.');
      } else {
        setDbError('That Employee QR code belongs to a different leave card than your signed-in account.');
      }
      onConsumeEmployeeQr();
      return;
    }

    let cancelled = false;
    setIsOpeningEmployeeQr(true);
    setAuthError(null);
    void loadEmployeeCardsByIdsInFirestore([targetId], { treatPermissionDeniedAsMissing: true })
      .then((loaded) => {
        if (cancelled) return;
        const found = loaded[0];
        setIsOpeningEmployeeQr(false);
        onConsumeEmployeeQr();
        if (!found) {
          const msg = 'That Employee QR code could not be found. It may have been deleted.';
          if (hasEmployeeNameSessionRef.current) {
            setDbError(msg);
          } else {
            setAuthError(msg);
          }
          return;
        }
        setQrModalState({ open: false, employee: null, singleOnly: false });
        activateEmployeeNameSession(found, found.name);
      })
      .catch((error) => {
        if (cancelled) return;
        const rawMsg = parseReadableError(error, 'Unable to open the scanned Employee QR code.');
        const msg = rawMsg.includes('Missing or insufficient permissions')
          ? 'That Employee QR code could not be found. It may have been deleted.'
          : rawMsg;
        setIsOpeningEmployeeQr(false);
        onConsumeEmployeeQr();
        if (hasEmployeeNameSessionRef.current) {
          setDbError(msg);
        } else {
          setAuthError(msg);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [
    activateEmployeeNameSession,
    authReady,
    employees,
    hasMalformedEmployeeQr,
    isDbLoading,
    isEmailVerified,
    onConsumeEmployeeQr,
    pendingEmployeeQrId,
    user,
    userRole,
  ]);

  const nonStatementSheets = useMemo(
    () => workbookSheets.filter((sheet) => sheet.sheetType !== 'statement'),
    [workbookSheets],
  );

  const statementSheets = useMemo(
    () => getSortedStatementSheets(ensureStatementSheetsForYears(workbookSheets)),
    [workbookSheets],
  );

  const loadWorkbookSheets = useCallback(async () => {
    setIsWorkbookLoading(true);
    setWorkbookError(null);
    try {
      const loaded = await loadWorkbookSheetsFromFirestore();
      setWorkbookSheets(
        ensureStatementSheetsForYears(loaded, { employees: employeesRef.current }),
      );
      setDirtySheetIds([]);
      setHasLoadedWorkbook(true);
    } catch (error) {
      setWorkbookError(
        parseReadableError(error, 'Could not load saved workbook sheets from Firestore.'),
      );
      setHasLoadedWorkbook(true);
    } finally {
      setIsWorkbookLoading(false);
    }
  }, []);

  useEffect(() => {
    if (userRole === null) return;
    if (
      !isAdmin &&
      (activeView === 'sheets' || activeView === 'statements' || activeView === 'dashboard')
    ) {
      setActiveView('card');
      return;
    }
    if (userRole === 'employee' && !isDbLoading && activeView === 'employees' && employees.length <= 1) {
      setActiveView('card');
    }
  }, [isAdmin, userRole, isDbLoading, activeView, employees.length]);

  useEffect(() => {
    if (
      isAdmin &&
      user &&
      (activeView === 'sheets' || activeView === 'statements' || activeView === 'card') &&
      !hasLoadedWorkbook &&
      !isWorkbookLoading
    ) {
      void loadWorkbookSheets();
    }
  }, [isAdmin, user, activeView, hasLoadedWorkbook, isWorkbookLoading, loadWorkbookSheets]);

  const handleChangeWorkbookSheet = useCallback((next: WorkbookSheet) => {
    setWorkbookSheets((prev) =>
      prev.map((sheet) => (sheet.sheetId === next.sheetId ? next : sheet)),
    );
    setDirtySheetIds((prev) => (prev.includes(next.sheetId) ? prev : [...prev, next.sheetId]));
    setWorkbookStatus(null);
  }, []);

  const handleSaveWorkbookSheet = useCallback(
    async (sheet: WorkbookSheet) => {
      if (!isAdmin || !user) return;
      setIsSavingWorkbook(true);
      setWorkbookError(null);
      setWorkbookStatus(null);
      try {
        const saved = await saveWorkbookSheetToFirestore(sheet, user.uid);
        setWorkbookSheets((prev) =>
          prev.map((item) => (item.sheetId === saved.sheetId ? saved : item)),
        );
        setDirtySheetIds((prev) => prev.filter((id) => id !== saved.sheetId));
        setWorkbookStatus(
          isEffectiveOffline()
            ? `Saved "${saved.tabLabel}" on this device — will sync when online.`
            : `Saved "${saved.tabLabel}" to Firestore.`,
        );
      } catch (error) {
        setWorkbookError(parseReadableError(error, `Could not save "${sheet.tabLabel}".`));
      } finally {
        setIsSavingWorkbook(false);
      }
    },
    [isAdmin, user],
  );

  const handleSaveAllDirtyStatements = useCallback(async () => {
    if (!isAdmin || !user) return;
    const targets = workbookSheetsRef.current.filter(
      (s) => s.sheetType === 'statement' && dirtySheetIdsRef.current.includes(s.sheetId),
    );
    if (targets.length === 0) return;
    setIsSavingWorkbook(true);
    setWorkbookError(null);
    setWorkbookStatus(null);
    try {
      const savedMap = new Map<string, WorkbookSheet>();
      for (const sheet of targets) {
        const saved = await saveWorkbookSheetToFirestore(sheet, user.uid);
        savedMap.set(saved.sheetId, saved);
      }
      setWorkbookSheets((prev) => prev.map((item) => savedMap.get(item.sheetId) ?? item));
      setDirtySheetIds((prev) => prev.filter((id) => !savedMap.has(id)));
      setWorkbookStatus(
        isEffectiveOffline()
          ? `Saved ${savedMap.size} statement year${savedMap.size === 1 ? '' : 's'} on this device — will sync when online.`
          : `Saved ${savedMap.size} statement year${savedMap.size === 1 ? '' : 's'} to Firestore.`,
      );
    } catch (error) {
      setWorkbookError(
        parseReadableError(error, 'Could not save all modified statement years.'),
      );
    } finally {
      setIsSavingWorkbook(false);
    }
  }, [isAdmin, user]);

  const handleSyncStatementsFromCards = useCallback(() => {
    const result = syncAllEmployeesIntoStatementSheets(workbookSheetsRef.current, employees, {
      syncBalancesFromCard: true,
    });
    if (result.modifiedSheetIds.length === 0) {
      setWorkbookStatus(
        'All Statement of Leave Credits sheets (2015–current year) are already up to date with Leave Cards.',
      );
      return;
    }
    setWorkbookSheets(result.nextSheets);
    setDirtySheetIds((prev) => {
      const merged = new Set(prev);
      for (const id of result.modifiedSheetIds) merged.add(id);
      return Array.from(merged);
    });
    const yearCount = result.modifiedSheetIds.length;
    setWorkbookStatus(
      result.totalAddedRows > 0
        ? `Added ${result.totalAddedRows} row${result.totalAddedRows === 1 ? '' : 's'} and synced Leave Card balances across ${yearCount} year${yearCount === 1 ? '' : 's'}. Click Save All to persist.`
        : `Synced SL and VL year-end balances across ${yearCount} year${yearCount === 1 ? '' : 's'}. Click Save All to persist.`,
    );
  }, [employees]);

  const autoInsertEmployeeIntoStatements = useCallback(
    async (newEmployee: Employee): Promise<string> => {
      if (!isAdmin || !user) return '';
      let baseSheets = workbookSheetsRef.current;
      if (!hasLoadedWorkbookRef.current && !isEffectiveOffline()) {
        try {
          const loaded = await loadWorkbookSheetsFromFirestore();
          baseSheets = ensureStatementSheetsForYears(loaded, {
            employees: employeesRef.current,
          });
          setHasLoadedWorkbook(true);
        } catch {
          // Fall back to in-memory sheets so creation still inserts into statements
        }
      }
      const upsert = upsertEmployeeIntoStatementSheets(baseSheets, newEmployee, {
        syncBalancesFromCard: true,
      });
      setWorkbookSheets(upsert.nextSheets);
      if (upsert.modifiedSheetIds.length === 0) return '';

      setDirtySheetIds((prev) => {
        const merged = new Set(prev);
        for (const id of upsert.modifiedSheetIds) merged.add(id);
        return Array.from(merged);
      });

      const savedIds: string[] = [];
      for (const sheetId of upsert.modifiedSheetIds) {
        const target = upsert.nextSheets.find((s) => s.sheetId === sheetId);
        if (!target) continue;
        try {
          const saved = await saveWorkbookSheetToFirestore(target, user.uid);
          savedIds.push(saved.sheetId);
          setWorkbookSheets((prev) =>
            prev.map((item) => (item.sheetId === saved.sheetId ? saved : item)),
          );
        } catch {
          // Keep sheet marked dirty so admin can retry saving from Leave Credits
        }
      }

      if (savedIds.length > 0) {
        setDirtySheetIds((prev) => prev.filter((id) => !savedIds.includes(id)));
      }

      const endYr = Math.max(2026, new Date().getFullYear());
      const rangeText =
        upsert.startYear === endYr ? `${upsert.startYear}` : `${upsert.startYear}–${endYr}`;
      return ` Also added to Statement of Leave Credits (${rangeText}).`;
    },
    [isAdmin, user],
  );

  const handleResetWorkbookSheet = useCallback((sheetId: string) => {
    const existingTarget = workbookSheetsRef.current.find((s) => s.sheetId === sheetId);
    if (existingTarget?.sheetType === 'statement') {
      const yr = getStatementYearFromSheet(existingTarget);
      if (yr !== null) {
        const fresh = createStatementSheetForYear(yr, { employees: employeesRef.current });
        setWorkbookSheets((prev) => prev.map((s) => (s.sheetId === sheetId ? fresh : s)));
        setDirtySheetIds((prev) => (prev.includes(sheetId) ? prev : [...prev, sheetId]));
        setWorkbookStatus(`Reset "${fresh.tabLabel}" to default template. Click Save Year to keep.`);
        return;
      }
    }
    const defaults = createDefaultWorkbookSheets();
    const match = defaults.find((s) => s.sheetId === sheetId);
    if (!match) return;
    setWorkbookSheets((prev) => prev.map((s) => (s.sheetId === sheetId ? match : s)));
    setDirtySheetIds((prev) => (prev.includes(sheetId) ? prev : [...prev, sheetId]));
    setWorkbookStatus(`Reset "${match.tabLabel}" to default template. Click Save Sheet to keep.`);
  }, []);

  const handleAddWorkbookSheet = useCallback((newSheet: WorkbookSheet) => {
    setWorkbookSheets((prev) => (prev.length >= 50 ? prev : [...prev, newSheet]));
    setDirtySheetIds((prev) =>
      prev.includes(newSheet.sheetId) ? prev : [...prev, newSheet.sheetId],
    );
    setWorkbookError(null);
    setWorkbookStatus(
      isEffectiveOffline()
        ? `Added "${newSheet.tabLabel}". Click Save Sheet to keep it on this device.`
        : `Added "${newSheet.tabLabel}". Click Save Sheet to save to Firestore.`,
    );
  }, []);

  const handleDeleteWorkbookSheet = useCallback(
    async (sheetId: string): Promise<boolean> => {
      const target = workbookSheets.find((s) => s.sheetId === sheetId);
      if (!target || workbookSheets.length <= 1) return false;
      setWorkbookError(null);
      setWorkbookStatus(null);
      if (target.updatedAt && isAdmin && user) {
        setIsSavingWorkbook(true);
        try {
          await deleteWorkbookSheetFromFirestore(sheetId);
        } catch (error) {
          setWorkbookError(parseReadableError(error, `Could not delete "${target.tabLabel}".`));
          return false;
        } finally {
          setIsSavingWorkbook(false);
        }
      }
      setWorkbookSheets((prev) => prev.filter((s) => s.sheetId !== sheetId));
      setDirtySheetIds((prev) => prev.filter((id) => id !== sheetId));
      setWorkbookStatus(
        target.updatedAt && isEffectiveOffline()
          ? `Deleted "${target.tabLabel}" on this device — will sync when online.`
          : `Deleted "${target.tabLabel}".`,
      );
      return true;
    },
    [workbookSheets, isAdmin, user],
  );

  const handleSyncBalancesFromCards = useCallback(() => {
    const normalizeKey = (name: string) => name.trim().toLowerCase().replace(/\s+/g, ' ');
    const cardBalances = new Map<string, { sl: number; vl: number }>();
    for (const emp of employees) {
      const summary = summarizeLeaveBalances(
        emp.initialVlBalance,
        emp.initialSlBalance,
        emp.entries,
      );
      cardBalances.set(normalizeKey(emp.name), {
        sl: summary.slBalance,
        vl: summary.vlBalance,
      });
    }
    let updatedCount = 0;
    const syncedSheetIds: string[] = [];
    const nextSheets = workbookSheets.map((sheet) => {
      if (sheet.sheetType !== 'balances' || isAnnualBalancesSheet(sheet)) return sheet;
      let sheetChanged = false;
      const nextRows = sheet.rows.map((row) => {
        const match = cardBalances.get(normalizeKey(row.name));
        if (!match) return row;
        updatedCount += 1;
        sheetChanged = true;
        return { ...row, sl: match.sl, vl: match.vl };
      });
      if (sheetChanged) {
        syncedSheetIds.push(sheet.sheetId);
        return { ...sheet, rows: nextRows };
      }
      return sheet;
    });
    if (updatedCount > 0) {
      setWorkbookSheets(nextSheets);
      setDirtySheetIds((prev) => {
        const merged = new Set(prev);
        for (const id of syncedSheetIds) merged.add(id);
        return Array.from(merged);
      });
      setWorkbookStatus(
        `Synced SL and VL balances for ${updatedCount} employee${updatedCount === 1 ? '' : 's'} from Leave Cards.`,
      );
    } else {
      setWorkbookStatus('No matching employee names found in Leave Cards to sync.');
    }
  }, [employees, workbookSheets]);

  const selectedEmployee = useMemo(
    () => employees.find((emp) => emp.id === selectedEmployeeId) ?? null,
    [employees, selectedEmployeeId],
  );

  const selectedEmployeeEmail = normalizeEmail(selectedEmployee?.employeeEmail);

  useEffect(() => {
    if (!authReady || !user || !isEmailVerified || !selectedEmployeeEmail) {
      return;
    }
    let cancelled = false;
    void fetchLinkedUserProfileByEmail(selectedEmployeeEmail)
      .then((profile) => {
        if (!cancelled) {
          setLinkedProfilesByEmail((prev) => ({
            ...prev,
            [selectedEmployeeEmail]: profile,
          }));
        }
      })
      .catch(() => {
        // Ignore transient offline/permission lookup errors
      });
    return () => {
      cancelled = true;
    };
  }, [authReady, user, isEmailVerified, selectedEmployeeEmail, isOnline]);

  const selectedEmployeeLinkedProfile = useMemo<UserProfile | null>(() => {
    if (selectedEmployeeEmail) {
      return (
        linkedProfilesByEmail[selectedEmployeeEmail] ??
        (userProfile && normalizeEmail(userProfile.email) === selectedEmployeeEmail
          ? userProfile
          : null)
      );
    }
    if (!user && selectedEmployee && localEmployeeProfileDraft?.employeeId === selectedEmployee.id) {
      return {
        uid: 'employee-name-session',
        displayName: selectedEmployee.name,
        email: '',
        photoURL: '',
        customPhotoURL: localEmployeeProfileDraft.customPhotoURL,
        contactNumber: localEmployeeProfileDraft.contactNumber,
      };
    }
    return null;
  }, [
    selectedEmployeeEmail,
    linkedProfilesByEmail,
    userProfile,
    user,
    selectedEmployee,
    localEmployeeProfileDraft,
  ]);

  const computedRows = useMemo(() => {
    if (!selectedEmployee) return [];
    return computeLeaveLedger(
      selectedEmployee.initialVlBalance,
      selectedEmployee.initialSlBalance,
      selectedEmployee.entries,
    );
  }, [selectedEmployee]);

  const balanceSummary = useMemo(() => {
    if (!selectedEmployee) {
      return {
        vlBalance: 0,
        slBalance: 0,
        totalVlEarned: 0,
        totalVlDeduction: 0,
        totalSlEarned: 0,
        totalSlDeduction: 0,
      };
    }
    return summarizeLeaveBalances(
      selectedEmployee.initialVlBalance,
      selectedEmployee.initialSlBalance,
      selectedEmployee.entries,
    );
  }, [selectedEmployee]);

  const nextCardNumber = useMemo(() => getNextAlphaCardNumber(employees), [employees]);

  const handleMutationError = (error: unknown, fallback: string) => {
    const message = parseReadableError(error, fallback);
    if (message.includes('Missing or insufficient permissions')) {
      setFatalError(error instanceof Error ? error : new Error(message));
    } else {
      setDbError(message);
    }
  };

  const handleOpenCreateEmployee = () => {
    if (!isAdmin) return;
    setEditingEmployee(null);
    setIsEmployeeModalOpen(true);
  };

  const handleOpenEditEmployee = () => {
    if (!isAdmin || !selectedEmployee) return;
    setEditingEmployee(selectedEmployee);
    setIsEmployeeModalOpen(true);
  };

  const handleOpenFullCardScanner = (targetEmployee: Employee | null = null) => {
    if (!isAdmin || !user) return;
    setFullCardScannerState({ open: true, targetEmployee });
  };

  const handleImportScannedLeaveCard = async (
    payload: FullLeaveCardImportPayload,
    onProgress?: (progress: LeaveCardImportProgress) => void,
  ) => {
    if (!user || !isAdmin) {
      throw new Error('Administrator access is required to import a scanned leave card.');
    }
    const lockedEmployee = fullCardScannerState.targetEmployee;
    if (lockedEmployee) {
      if (payload.mode === 'create' || payload.targetEmployeeId !== lockedEmployee.id) {
        throw new Error(
          `This scan is locked to ${lockedEmployee.name}. Use the Dashboard scanner to scan other employees.`,
        );
      }
    }
    const existingEmployee =
      payload.mode === 'create'
        ? null
        : (employees.find((emp) => emp.id === payload.targetEmployeeId) ?? null);

    setIsSaving(true);
    setDbError(null);
    try {
      const result = await importScannedLeaveCardInFirestore({
        adminUid: user.uid,
        mode: payload.mode,
        existingEmployee,
        headerData: payload.headerData,
        updateExistingHeader: payload.updateExistingHeader,
        applyPositionUpdate: payload.applyPositionUpdate,
        openingVlBalance: payload.openingVlBalance,
        openingSlBalance: payload.openingSlBalance,
        entries: payload.entries,
        onProgress,
      });

      setEmployees((prev) => {
        const filtered = prev.filter((emp) => emp.id !== result.employee.id);
        return sortEmployeesAlphabetically([...filtered, result.employee]);
      });
      setSelectedEmployeeId(result.employee.id);
      setActiveView('card');

      const rowWord = result.importedCount === 1 ? 'row' : 'rows';
      const offlineSuffix = isEffectiveOffline()
        ? ' Saved on this device — will sync when online.'
        : '';
      if (payload.mode === 'create') {
        const stmtSuffix = await autoInsertEmployeeIntoStatements(result.employee);
        setProfileNotice(
          `Created ${result.employee.name}'s leave card and imported ${result.importedCount} ${rowWord}.${stmtSuffix}${offlineSuffix}`,
        );
      } else if (payload.mode === 'append') {
        setProfileNotice(
          `Appended ${result.importedCount} ${rowWord} to ${result.employee.name}'s leave card.${offlineSuffix}`,
        );
      } else {
        setProfileNotice(
          `Replaced ${result.employee.name}'s leave card with ${result.importedCount} ${rowWord}${
            result.deletedCount > 0 ? ` (${result.deletedCount} previous removed)` : ''
          }.${offlineSuffix}`,
        );
      }
      setFullCardScannerState({ open: false, targetEmployee: null });
    } catch (error) {
      throw new Error(
        parseReadableError(error, 'Could not save the scanned leave card. Please try again.'),
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleSaveEmployee = async (data: {
    cardNumber: string;
    name: string;
    employeeEmail: string;
    position: string;
    positionHistory?: PositionHistoryEntry[];
    employmentStatus: string;
    civilStatus: string;
    civilStatusHistory?: CivilStatusHistoryEntry[];
    entranceToDuty: string;
    directorateOffice: string;
    section: EmployeeSectionCode;
    initialVlBalance: number;
    initialSlBalance: number;
  }) => {
    if (!user || !isAdmin) return;
    setIsSaving(true);
    setDbError(null);
    try {
      if (editingEmployee) {
        const emailChanged =
          normalizeEmail(editingEmployee.employeeEmail) !== normalizeEmail(data.employeeEmail);
        const sanitized = await updateEmployeeInFirestore(user.uid, editingEmployee.id, data, {
          clearLinkedUid: emailChanged,
        });
        setEmployees((prev) =>
          sortEmployeesAlphabetically(
            prev.map((emp) =>
              emp.id === editingEmployee.id
                ? {
                    ...emp,
                    ...sanitized,
                    hasLinkedEmail: Boolean(sanitized.employeeEmail),
                    maskedLinkedEmail: maskEmailAddress(sanitized.employeeEmail),
                    ...(emailChanged ? { employeeUid: '' } : {}),
                  }
                : emp,
            ),
          ),
        );
        return;
      }

      const newEmployee = await createEmployeeInFirestore(user.uid, data);
      setEmployees((prev) => sortEmployeesAlphabetically([...prev, newEmployee]));
      setSelectedEmployeeId(newEmployee.id);
      setActiveView('card');
      const stmtSuffix = await autoInsertEmployeeIntoStatements(newEmployee);
      if (stmtSuffix) {
        setProfileNotice(`Added ${newEmployee.name}.${stmtSuffix}`);
      }
    } catch (error) {
      handleMutationError(error, 'Failed to save employee card.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteEmployee = async (employeeId: string) => {
    if (!user || !isAdmin) return;
    setIsSaving(true);
    setDbError(null);
    try {
      await deleteEmployeeWithEntriesInFirestore(employeeId);
      setEmployees((prev) => prev.filter((emp) => emp.id !== employeeId));
    } catch (error) {
      handleMutationError(error, 'Failed to delete employee card.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleAddEntry = async (entryData: {
    year: string;
    period: string;
    particulars: string;
    vl: { earned: number; deduction: number };
    sl: { earned: number; deduction: number };
  }) => {
    if (!user || !isAdmin || !selectedEmployee) return;
    setIsSaving(true);
    setDbError(null);
    try {
      const newEntry = await addEntryInFirestore(user.uid, selectedEmployee.id, entryData);
      setEmployees((prev) =>
        prev.map((emp) =>
          emp.id === selectedEmployee.id
            ? { ...emp, entries: [...emp.entries, newEntry] }
            : emp,
        ),
      );
    } catch (error) {
      handleMutationError(error, 'Failed to add leave entry.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleUpdateEntry = async (
    entryId: string,
    updatedData: Omit<LeaveEntry, 'id' | 'createdAt'>,
  ) => {
    if (!user || !isAdmin || !selectedEmployee) return;
    setIsSaving(true);
    setDbError(null);
    try {
      const sanitized = await updateEntryInFirestore(
        user.uid,
        selectedEmployee.id,
        entryId,
        updatedData,
      );
      setEmployees((prev) =>
        prev.map((emp) =>
          emp.id === selectedEmployee.id
            ? {
                ...emp,
                entries: emp.entries.map((entry) =>
                  entry.id === entryId ? { ...entry, ...sanitized } : entry,
                ),
              }
            : emp,
        ),
      );
    } catch (error) {
      handleMutationError(error, 'Failed to update leave entry.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteEntry = async (entryId: string) => {
    if (!user || !isAdmin || !selectedEmployee) return;
    setIsSaving(true);
    setDbError(null);
    try {
      await deleteEntryInFirestore(selectedEmployee.id, entryId);
      setEmployees((prev) =>
        prev.map((emp) =>
          emp.id === selectedEmployee.id
            ? {
                ...emp,
                entries: emp.entries.filter((entry) => entry.id !== entryId),
              }
            : emp,
        ),
      );
    } catch (error) {
      handleMutationError(error, 'Failed to delete leave entry.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleRestoreSampleCards = async () => {
    if (!user || !isAdmin) return;
    setIsSaving(true);
    setDbError(null);
    try {
      const restored = await restoreSampleEmployeesInFirestore(user.uid);
      setEmployees(restored);
      setSelectedEmployeeId(restored[0]?.id ?? null);
    } catch (error) {
      handleMutationError(error, 'Failed to restore sample employee cards.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleAddAdmin = async (
    targetEmail: string,
    displayName: string,
    makePrimary = false,
  ) => {
    if (!user || !isAdmin) return;
    setIsSaving(true);
    try {
      const updated = await addAdminInFirestore(user, targetEmail, displayName, makePrimary);
      setAdmins(updated);
      saveCachedAdminSession({
        uid: user.uid,
        email: normalizeEmail(user.email),
        isAdmin: true,
        admins: updated,
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleMakePrimaryAdmin = async (targetEmail: string, displayName: string) => {
    if (!user || !isAdmin) return;
    setIsSaving(true);
    try {
      const updated = await transferPrimaryAdminInFirestore(user, targetEmail, displayName);
      setAdmins(updated);
      saveCachedAdminSession({
        uid: user.uid,
        email: normalizeEmail(user.email),
        isAdmin: true,
        admins: updated,
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleRemoveAdmin = async (targetEmail: string) => {
    if (!user || !isAdmin) return;
    setIsSaving(true);
    try {
      const updated = await removeAdminInFirestore(targetEmail);
      setAdmins(updated);
      saveCachedAdminSession({
        uid: user.uid,
        email: normalizeEmail(user.email),
        isAdmin: true,
        admins: updated,
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleSaveUserProfile = async (data: {
    customPhotoURL: string;
    contactNumber: string;
  }) => {
    if (!user) {
      if (!selectedEmployee) {
        throw new Error('No employee leave card selected.');
      }
      const nextDraft: LocalEmployeeProfileDraft = {
        employeeId: selectedEmployee.id,
        customPhotoURL: data.customPhotoURL,
        contactNumber: data.contactNumber,
        updatedAt: Date.now(),
      };
      saveLocalEmployeeProfileDraft(nextDraft, selectedEmployee.id);
      setLocalEmployeeProfileDraft(
        nextDraft.customPhotoURL || nextDraft.contactNumber ? nextDraft : null,
      );
      setProfileNotice(
        'Saved PFP and contact number on this device. Verify an email address in Edit Profile to sync across devices.',
      );
      return;
    }

    setIsSaving(true);
    try {
      const updated = await updateUserProfileInFirestore(user, data);
      setUserProfile(updated);
      const normalizedSelfEmail = normalizeEmail(updated.email);
      if (normalizedSelfEmail) {
        setLinkedProfilesByEmail((prev) => ({
          ...prev,
          [normalizedSelfEmail]: updated,
        }));
      }
      setProfileNotice('Profile picture and contact number updated.');
    } catch (error) {
      const message = parseReadableError(error, 'Failed to update profile settings.');
      if (message.includes('Missing or insufficient permissions')) {
        setFatalError(error instanceof Error ? error : new Error(message));
      }
      throw new Error(message);
    } finally {
      setIsSaving(false);
    }
  };

  const handleSendEmployeeEmailVerification = async (
    draft: EmailVerificationDraft,
  ): Promise<EmailVerificationResult> => {
    if (!selectedEmployee) {
      throw new Error('No employee leave card is currently selected.');
    }
    const targetEmail = normalizeAuthEmail(draft.email);
    const continueUrl = buildEmailVerificationContinueUrl();

    savePendingEmployeeVerification({
      employeeId: selectedEmployee.id,
      targetEmail,
      customPhotoURL: draft.customPhotoURL,
      contactNumber: draft.contactNumber,
      displayName: selectedEmployee.name,
      createdAt: Date.now(),
    });

    if (user && isEmailVerified) {
      try {
        const linkResult = await linkVerifiedEmployeeEmailInFirestore(user, selectedEmployee.id);
        if (linkResult.status === 'conflict') {
          throw new Error(
            `This leave card is already linked to ${linkResult.existingMaskedEmail || 'another verified email address'}.`,
          );
        }
        if (linkResult.status === 'not-synced') {
          throw new Error(
            'Your leave card has not finished syncing to the database yet. Ask an administrator to sign in once, then link your email.',
          );
        }
        await verifyBeforeUpdateEmail(user, targetEmail, {
          url: continueUrl,
          handleCodeInApp: false,
        });
        return {
          status: 'link-sent',
          message: `Verification link sent to ${targetEmail}. Open your inbox and click the link, then return or tap "I've Clicked the Link — Confirm".`,
        };
      } catch (error) {
        const code =
          typeof error === 'object' && error !== null && 'code' in error
            ? String((error as { code?: unknown }).code ?? '')
            : '';
        if (code === 'auth/requires-recent-login') {
          return {
            status: 'requires-recent-login',
            message:
              'For security, please re-authenticate before changing your verified email address.',
          };
        }
        savePendingEmployeeVerification(null);
        throw new Error(
          formatFirebaseAuthError(
            error,
            'Could not send email verification link. Please try again.',
          ),
        );
      }
    }

    if (draft.password) {
      let accountCreated = false;
      try {
        const credential = await createUserWithEmailAndPassword(auth, targetEmail, draft.password);
        accountCreated = true;
        await updateProfile(credential.user, { displayName: selectedEmployee.name });
        await sendEmailVerification(credential.user);
        const message = `Verification link sent to ${targetEmail}. Open your inbox and click the link to finish verifying your email.`;
        setVerificationError(null);
        setVerificationStatus(message);
        return {
          status: 'password-link-sent',
          message,
        };
      } catch (error) {
        const message = formatFirebaseAuthError(
          error,
          accountCreated
            ? 'Your account was created, but we could not send the verification email yet. Tap "Resend Verification Email" below.'
            : 'Unable to send verification email. Please check your details and try again.',
        );
        if (accountCreated) {
          // Keep pending verification link so the user can retry from EmailVerificationGate
          setVerificationStatus(null);
          setVerificationError(message);
        } else {
          savePendingEmployeeVerification(null);
        }
        throw new Error(message);
      }
    }

    try {
      await sendSignInLinkToEmail(auth, targetEmail, {
        url: continueUrl,
        handleCodeInApp: true,
      });
      return {
        status: 'link-sent',
        message: `Verification link sent to ${targetEmail}. Open your inbox and click the link to verify your email and sync your profile.`,
      };
    } catch (error) {
      const code =
        typeof error === 'object' && error !== null && 'code' in error
          ? String((error as { code?: unknown }).code ?? '')
          : '';
      if (code === 'auth/operation-not-allowed' || code === 'auth/admin-restricted-operation') {
        return {
          status: 'requires-password-fallback',
          message:
            'Passwordless email link sign-in is not yet enabled in Firebase Console. Set a quick password below to receive a verification link, or click "Verify with Google".',
        };
      }
      savePendingEmployeeVerification(null);
      throw new Error(
        formatFirebaseAuthError(
          error,
          'Unable to send verification link right now. Please try again.',
        ),
      );
    }
  };

  const handleVerifyEmployeeWithGoogle = async (draft: {
    customPhotoURL: string;
    contactNumber: string;
  }) => {
    if (!selectedEmployee) {
      throw new Error('No employee leave card is currently selected.');
    }
    savePendingEmployeeVerification({
      employeeId: selectedEmployee.id,
      targetEmail: '',
      customPhotoURL: draft.customPhotoURL,
      contactNumber: draft.contactNumber,
      displayName: selectedEmployee.name,
      allowAnyGoogleEmail: true,
      createdAt: Date.now(),
    });
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (error) {
      savePendingEmployeeVerification(null);
      throw new Error(
        formatFirebaseAuthError(error, 'Google verification failed. Please try again.'),
      );
    }
  };

  const handleCheckProfileEmailVerified = async (draft: {
    targetEmail: string;
    customPhotoURL: string;
    contactNumber: string;
  }): Promise<{ verified: boolean; message: string }> => {
    const currentUser = auth.currentUser;
    if (!currentUser) {
      return {
        verified: false,
        message: 'Open the verification link sent to your email inbox to finish verification.',
      };
    }
    try {
      await currentUser.reload();
      await currentUser.getIdToken(true);
    } catch (error) {
      const code =
        typeof error === 'object' && error !== null && 'code' in error
          ? String((error as { code?: unknown }).code ?? '')
          : '';
      if (code === 'auth/user-token-expired') {
        return {
          verified: false,
          message:
            'Your email was updated and your previous session expired. Please sign out and sign in again with your new email address (or surname) to confirm.',
        };
      }
      throw new Error(
        formatFirebaseAuthError(error, 'Could not confirm email verification yet. Please try again.'),
      );
    }
    const refreshed = auth.currentUser;
    const expected = normalizeAuthEmail(draft.targetEmail);
    const actual = normalizeAuthEmail(refreshed?.email ?? '');
    if (refreshed?.emailVerified && (!expected || actual === expected)) {
      if (selectedEmployee) {
        savePendingEmployeeVerification({
          employeeId: selectedEmployee.id,
          targetEmail: actual,
          customPhotoURL: draft.customPhotoURL,
          contactNumber: draft.contactNumber,
          displayName: selectedEmployee.name,
          createdAt: Date.now(),
        });
      }
      setUser(refreshed);
      setIsEmailVerified(true);
      await loadAccountAndEmployees(refreshed);
      return { verified: true, message: 'Email verified and synced!' };
    }
    return {
      verified: false,
      message:
        'Your new email is not verified yet. Please click the verification link in your inbox, then tap again.',
    };
  };

  const handleReauthenticateGoogleForEmailChange = async () => {
    if (!auth.currentUser) {
      throw new Error('No signed-in user session.');
    }
    try {
      await reauthenticateWithPopup(auth.currentUser, googleProvider);
    } catch (error) {
      throw new Error(
        formatFirebaseAuthError(error, 'Could not re-authenticate with Google. Please try again.'),
      );
    }
  };

  const handleSaveAdminSettings = async (data: {
    displayName: string;
    customPhotoURL: string;
    contactNumber: string;
  }) => {
    if (!user) return;
    setIsSaving(true);
    try {
      const updated = await updateUserProfileInFirestore(user, data);
      setUserProfile(updated);
      const normalizedSelfEmail = normalizeEmail(updated.email);
      if (normalizedSelfEmail) {
        setLinkedProfilesByEmail((prev) => ({
          ...prev,
          [normalizedSelfEmail]: updated,
        }));
        setAdmins((prev) =>
          prev.map((admin) =>
            normalizeEmail(admin.email) === normalizedSelfEmail && updated.displayName
              ? { ...admin, displayName: updated.displayName }
              : admin,
          ),
        );
      }
    } catch (error) {
      const message = parseReadableError(error, 'Failed to update admin settings.');
      if (message.includes('Missing or insufficient permissions')) {
        setFatalError(error instanceof Error ? error : new Error(message));
      }
      throw new Error(message);
    } finally {
      setIsSaving(false);
    }
  };

  const defaultEntryYear = useMemo(() => {
    if (selectedEmployee && selectedEmployee.entries.length > 0) {
      return selectedEmployee.entries[selectedEmployee.entries.length - 1].year;
    }
    return String(new Date().getFullYear());
  }, [selectedEmployee]);

  const employeeDisplayLabel =
    selectedEmployee?.name || employeeNameSession?.displayName || 'Employee';
  const resolvedProfile = useMemo<UserProfile>(
    () =>
      userProfile ?? {
        uid: user?.uid ?? 'employee-name-session',
        displayName: user?.displayName || user?.email || employeeDisplayLabel,
        email: user?.email || '',
        photoURL: user?.photoURL || '',
        customPhotoURL: selectedEmployeeLinkedProfile?.customPhotoURL || '',
        contactNumber: selectedEmployeeLinkedProfile?.contactNumber || '',
      },
    [
      userProfile,
      user?.uid,
      user?.displayName,
      user?.email,
      user?.photoURL,
      employeeDisplayLabel,
      selectedEmployeeLinkedProfile?.customPhotoURL,
      selectedEmployeeLinkedProfile?.contactNumber,
    ],
  );

  if (!authReady || (!user && !employeeNameSession && (pendingEmployeeQrId || isOpeningEmployeeQr))) {
    return (
      <div className="min-h-screen bg-[#F4F6F9] flex flex-col items-center justify-center p-6 gap-3">
        <NfaLogo className="w-12 h-12" />
        <p className="text-sm font-medium text-slate-600">
          {pendingEmployeeQrId || isOpeningEmployeeQr
            ? 'Opening employee leave card...'
            : 'Loading NFA Leave Card...'}
        </p>
      </div>
    );
  }

  if (!user && !employeeNameSession) {
    return (
      <>
        <GoogleSignInGate
          isSigningIn={isSigningIn}
          errorMessage={authError}
          candidateEmployees={candidateEmployees}
          onEmployeeNameLookup={handleEmployeeNameLookup}
          onSelectEmployeeCandidate={handleSelectEmployeeCandidate}
          onClearEmployeeCandidates={() => setCandidateEmployees([])}
          onGoogleSignIn={handleGoogleSignIn}
          onEmailSignIn={handleEmailSignIn}
          onEmailSignUp={handleEmailSignUp}
          onPasswordReset={handlePasswordReset}
          onOpenEmployeeQrGenerator={() =>
            setQrModalState({ open: true, employee: null, singleOnly: false })
          }
          onClearError={() => setAuthError(null)}
        />
        <EmployeeQrModal
          isOpen={qrModalState.open}
          onClose={() => setQrModalState({ open: false, employee: null, singleOnly: false })}
          initialEmployee={qrModalState.employee}
          singleEmployeeOnly={qrModalState.singleOnly}
        />
      </>
    );
  }

  if (user && !isEmailVerified) {
    return (
      <>
        <EmailVerificationGate
          email={user.email ?? 'your email address'}
          isChecking={isCheckingVerification}
          isResending={isResendingVerification}
          errorMessage={verificationError}
          statusMessage={verificationStatus}
          onCheckVerified={handleCheckEmailVerification}
          onResendEmail={handleResendVerificationEmail}
          onSignOut={requestSignOut}
        />
        <SignOutConfirmModal
          isOpen={isSignOutModalOpen}
          userEmail={user.email}
          isSigningOut={isSigningOut}
          pendingWriteCount={pendingWriteCount}
          isOnline={isOnline}
          onCancel={() => setIsSignOutModalOpen(false)}
          onConfirm={() => void handleConfirmSignOut()}
        />
      </>
    );
  }

  if (user && userRole === 'unauthorized' && !isDbLoading) {
    return (
      <>
        <UnauthorizedAccessView
          email={user.email ?? 'Unknown email'}
          isChecking={isDbLoading}
          errorMessage={dbError}
          onRetry={() => void loadAccountAndEmployees(user)}
          onSignOut={requestSignOut}
        />
        <SignOutConfirmModal
          isOpen={isSignOutModalOpen}
          userEmail={user.email}
          isSigningOut={isSigningOut}
          pendingWriteCount={pendingWriteCount}
          isOnline={isOnline}
          onCancel={() => setIsSignOutModalOpen(false)}
          onConfirm={() => void handleConfirmSignOut()}
        />
      </>
    );
  }

  const isLockedForOffline = Boolean(
    user &&
      isEmailVerified &&
      isAdmin &&
      offlineLockState?.locked &&
      offlineLockState.uid === user.uid &&
      normalizeEmail(offlineLockState.email) === normalizeEmail(user.email),
  );

  if (isLockedForOffline && user && user.email) {
    return (
      <>
        <OfflineUnlockGate
          expectedUid={user.uid}
          expectedEmail={user.email}
          isOnline={isOnline}
          onUnlocked={handleOfflineUnlocked}
          onSignOut={requestSignOut}
        />
        <SignOutConfirmModal
          isOpen={isSignOutModalOpen}
          userEmail={user.email}
          isSigningOut={isSigningOut}
          pendingWriteCount={pendingWriteCount}
          isOnline={isOnline}
          onCancel={() => setIsSignOutModalOpen(false)}
          onConfirm={() => void handleConfirmSignOut()}
        />
      </>
    );
  }

  const canViewEmployees = isAdmin || (isReadOnlyEmployee && employees.length > 1);
  const showMobileBottomNav = isAdmin || (isReadOnlyEmployee && canViewEmployees);
  const headerAvatarSrc = getSafeAvatarSrc(resolvedProfile.customPhotoURL, user?.photoURL);
  const activeAccountLabel = user?.email ?? employeeDisplayLabel;

  const mapsQuotaBanner = isMapsQuotaExceeded ? (
    <div
      role="alert"
      data-testid="gmp-quota-banner"
      className="no-print bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm"
    >
      <span>
        Google Maps Platform quota reached. If you are the app owner, visit{' '}
        <a
          href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
          target="_blank"
          rel="noopener noreferrer"
          className="underline font-semibold text-amber-950 hover:text-amber-800"
        >
          maps developer site
        </a>{' '}
        for instructions to update your account.
      </span>
    </div>
  ) : null;

  return (
    <div className="min-h-screen w-full max-w-full overflow-x-clip flex flex-col bg-[#F4F6F9] text-slate-900 print:block print:min-h-0 print:overflow-visible print:bg-white">
      {mapsQuotaBanner}
      {/* Top Bar: compact sticky header on mobile, strict 3-zone contract on desktop */}
      <header className="no-print sticky top-0 z-30 h-12 px-3 sm:px-4 xl:px-6 bg-white/95 backdrop-blur-md border-b border-slate-200 flex items-center justify-between gap-2 md:static md:h-14 md:gap-3 xl:gap-6 md:bg-white shrink-0">
        {/* Zone 1: Brand wordmark */}
        <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              setActiveView(isAdmin ? 'dashboard' : 'card');
            }}
            className="inline-flex items-center gap-2 min-w-0 text-sm sm:text-base font-bold tracking-tight text-[#1E3A5F] hover:text-[#294973] transition-colors"
          >
            <NfaLogo className="w-6 h-6 sm:w-7 sm:h-7 shrink-0" />
            <span className="truncate">NFA Leave Card</span>
          </a>
        </div>

        {/* Zone 2: Concise single-line navigation (desktop/tablet; moved to bottom nav on mobile) */}
        <nav
          aria-label="Primary"
          className="hidden md:flex items-center gap-1 lg:gap-2.5 xl:gap-4 text-xs lg:text-sm font-medium shrink-0"
        >
          {isAdmin && (
            <button
              type="button"
              onClick={() => setActiveView('dashboard')}
              className={`px-2 py-1.5 rounded-t-md border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeView === 'dashboard'
                  ? 'border-[#1E3A5F] text-slate-900 hover:bg-slate-100/70'
                  : 'border-transparent text-slate-500 hover:text-slate-900 hover:bg-slate-100/80 hover:border-slate-300'
              }`}
            >
              Dashboard
            </button>
          )}
          <button
            type="button"
            onClick={() => setActiveView('card')}
            className={`px-2 py-1.5 rounded-t-md border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeView === 'card'
                ? 'border-[#1E3A5F] text-slate-900 hover:bg-slate-100/70'
                : 'border-transparent text-slate-500 hover:text-slate-900 hover:bg-slate-100/80 hover:border-slate-300'
            }`}
          >
            {isReadOnlyEmployee ? 'My Leave Card' : 'Leave Card'}
          </button>
          {canViewEmployees && (
            <button
              type="button"
              onClick={() => setActiveView('employees')}
              className={`px-2 py-1.5 rounded-t-md border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeView === 'employees'
                  ? 'border-[#1E3A5F] text-slate-900 hover:bg-slate-100/70'
                  : 'border-transparent text-slate-500 hover:text-slate-900 hover:bg-slate-100/80 hover:border-slate-300'
              }`}
            >
              {isReadOnlyEmployee ? 'My Cards' : 'Employees'}
            </button>
          )}
          {isAdmin && (
            <>
              <button
                type="button"
                onClick={() => setActiveView('sheets')}
                data-testid="nav-sheets-tab"
                className={`inline-flex items-center gap-1.5 px-2 py-1.5 rounded-t-md border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeView === 'sheets'
                    ? 'border-[#107C41] text-[#0C6132] bg-emerald-50/60'
                    : 'border-transparent text-slate-500 hover:text-slate-900 hover:bg-slate-100/80 hover:border-slate-300'
                }`}
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-[#107C41]" aria-hidden="true" />
                <span>Sheets</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveView('statements')}
                data-testid="nav-statements-tab"
                className={`inline-flex items-center gap-1.5 px-2 py-1.5 rounded-t-md border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeView === 'statements'
                    ? 'border-[#1E3A5F] text-[#1E3A5F] bg-slate-100/80'
                    : 'border-transparent text-slate-500 hover:text-slate-900 hover:bg-slate-100/80 hover:border-slate-300'
                }`}
              >
                <FileBarChart2 className="w-3.5 h-3.5 text-[#1E3A5F]" aria-hidden="true" />
                <span>Leave Credits</span>
              </button>
            </>
          )}
        </nav>

        {/* Zone 3: Primary Actions + Signed-in Personal Account */}
        <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
          <PwaInstallAction variant="header" testId="pwa-install-button" />
          {isAdmin && (
            <OfflineModeToggle
              isBrowserOnline={isBrowserOnline}
              isManualOffline={isManualOffline}
              pendingWriteCount={pendingWriteCount}
              isSyncing={isSyncingOffline}
              disabled={isDbLoading}
              onToggle={() => void toggleManualOffline()}
            />
          )}

          {isReadOnlyEmployee && (
            <span className="inline-flex items-center gap-1 px-2 py-1 text-[11px] sm:text-xs font-medium text-slate-700 bg-slate-100 border border-slate-200 rounded-md whitespace-nowrap">
              <Eye className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
              <span>Read-Only</span>
            </span>
          )}

          <div className="flex items-center gap-1.5 md:pl-2 md:border-l md:border-slate-200">
            <button
              type="button"
              onClick={() =>
                isAdmin ? setIsAdminSettingsModalOpen(true) : setIsProfileModalOpen(true)
              }
              aria-label={isAdmin ? 'Open admin settings and profile' : 'Edit profile'}
              title={
                isAdmin
                  ? 'Edit profile picture, contact number, and credentials'
                  : 'Edit profile picture, contact number, and verified email'
              }
              data-testid={user ? 'profile-button' : 'employee-session-badge'}
              className="inline-flex items-center gap-2 min-h-[36px] px-1.5 py-1 rounded-md hover:bg-slate-100 transition-colors cursor-pointer"
            >
              {headerAvatarSrc ? (
                <img
                  src={headerAvatarSrc}
                  alt={resolvedProfile.displayName}
                  referrerPolicy="no-referrer"
                  className="w-7 h-7 rounded-full border border-slate-300 object-cover shrink-0"
                />
              ) : (
                <div className="w-7 h-7 rounded-full bg-[#1E3A5F] text-white text-xs font-semibold flex items-center justify-center shrink-0">
                  {resolvedProfile.displayName.slice(0, 1).toUpperCase()}
                </div>
              )}
              <span
                title={resolvedProfile.email || resolvedProfile.displayName}
                className="hidden xl:inline max-w-[140px] truncate text-xs font-medium text-slate-700"
              >
                {resolvedProfile.displayName}
              </span>
            </button>
            <button
              type="button"
              onClick={requestSignOut}
              aria-label="Sign out"
              title="Sign out"
              data-testid="signout-button"
              className="inline-flex items-center justify-center gap-1 min-h-[36px] min-w-[36px] md:min-h-0 md:min-w-0 px-2 py-1.5 text-xs font-medium text-slate-600 bg-white border border-slate-200 rounded-md hover:bg-slate-100 hover:text-slate-900 whitespace-nowrap cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden xl:inline">Sign out</span>
            </button>
          </div>
        </div>
      </header>

      {/* Workspace Body */}
      <div
        className={`flex-1 flex min-w-0 min-h-0 print:block ${
          isExportModalOpen || isPrintModalOpen || (activeView === 'card' && selectedEmployee)
            ? 'no-print'
            : ''
        }`}
      >
        <main
          className={`flex-1 w-full min-w-0 p-3 sm:p-6 md:pb-6 overflow-y-auto print-full-width ${
            showMobileBottomNav ? 'pb-24 sm:pb-24' : 'pb-6'
          }`}
        >
          <div
            className={`${
              activeView === 'sheets' || activeView === 'statements'
                ? 'max-w-[1460px]'
                : 'max-w-[1240px]'
            } w-full min-w-0 mx-auto space-y-4 sm:space-y-5 print-full-width`}
          >
            {profileNotice && (
              <div
                role="status"
                data-testid="profile-notice-banner"
                className="no-print flex items-center justify-between gap-3 px-4 py-2.5 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-800"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" aria-hidden="true" />
                  <span>{profileNotice}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setProfileNotice(null)}
                  aria-label="Dismiss notification"
                  className="min-h-[28px] min-w-[28px] inline-flex items-center justify-center text-emerald-700 hover:bg-emerald-100 rounded transition-colors cursor-pointer shrink-0"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            )}

            {dbError && (
              <div
                role="alert"
                className="no-print flex items-center justify-between gap-4 px-4 py-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700"
              >
                <span>{dbError}</span>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      if (user) {
                        void loadAccountAndEmployees(user);
                      } else if (employeeNameSession) {
                        void loadReadOnlyEmployeeSession(employeeNameSession);
                      }
                    }}
                    className="px-2.5 py-1 font-medium text-red-800 bg-white border border-red-300 rounded hover:bg-red-100 hover:border-red-400 transition-colors cursor-pointer"
                  >
                    Retry
                  </button>
                  <button
                    type="button"
                    onClick={() => setDbError(null)}
                    className="px-2 py-1 font-medium text-red-700 rounded hover:text-red-900 hover:bg-red-100 transition-colors cursor-pointer"
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            )}

            {isDbLoading ? (
              <section className="bg-white border border-slate-200 rounded-lg p-12 text-center space-y-3">
                <p className="text-sm font-medium text-slate-700">
                  Loading leave ledger from Firebase...
                </p>
              </section>
            ) : isAdmin && user && activeView === 'dashboard' ? (
              <AdminDashboard
                currentUserEmail={user.email ?? ''}
                currentProfile={resolvedProfile}
                employees={employees}
                admins={admins}
                profilesByEmail={linkedProfilesByEmail}
                isOnline={isOnline}
                isBusy={isSaving || isDbLoading}
                onOpenEmployeeCard={(id) => {
                  setSelectedEmployeeId(id);
                  setActiveView('card');
                }}
                onEditEmployee={(emp) => {
                  setEditingEmployee(emp);
                  setIsEmployeeModalOpen(true);
                }}
                onDeleteEmployee={(emp) => handleDeleteEmployee(emp.id)}
                onOpenEmployeeQr={(emp) =>
                  setQrModalState({ open: true, employee: emp ?? null, singleOnly: false })
                }
                onAddEmployee={handleOpenCreateEmployee}
                onScanFullLeaveCard={() => handleOpenFullCardScanner(null)}
                onOpenAdminAccess={() => setIsAdminModalOpen(true)}
                onOpenAdminSettings={() => setIsAdminSettingsModalOpen(true)}
              />
            ) : isAdmin && user && activeView === 'sheets' ? (
              <WorkbookWorkspace
                sheets={nonStatementSheets}
                dirtySheetIds={dirtySheetIds}
                isLoading={isWorkbookLoading}
                isSaving={isSavingWorkbook}
                errorMessage={workbookError}
                statusMessage={workbookStatus}
                focusRequest={workbookFocusRequest}
                onChangeSheet={handleChangeWorkbookSheet}
                onAddSheet={handleAddWorkbookSheet}
                onDeleteSheet={handleDeleteWorkbookSheet}
                onSaveSheet={handleSaveWorkbookSheet}
                onResetSheet={handleResetWorkbookSheet}
                onSyncBalancesFromCards={handleSyncBalancesFromCards}
                onReload={() => void loadWorkbookSheets()}
                onDismissError={() => setWorkbookError(null)}
                onDismissStatus={() => setWorkbookStatus(null)}
              />
            ) : isAdmin && user && activeView === 'statements' ? (
              <StatementsWorkspace
                sheets={statementSheets}
                dirtySheetIds={dirtySheetIds}
                isLoading={isWorkbookLoading}
                isSaving={isSavingWorkbook}
                errorMessage={workbookError}
                statusMessage={workbookStatus}
                focusRequest={workbookFocusRequest}
                onChangeSheet={handleChangeWorkbookSheet}
                onSaveSheet={handleSaveWorkbookSheet}
                onSaveAllDirty={handleSaveAllDirtyStatements}
                onResetSheet={handleResetWorkbookSheet}
                onSyncAllFromCards={handleSyncStatementsFromCards}
                onReload={() => void loadWorkbookSheets()}
                onDismissError={() => setWorkbookError(null)}
                onDismissStatus={() => setWorkbookStatus(null)}
              />
            ) : activeView === 'employees' ? (
              <RosterSummaryView
                employees={employees}
                onOpenEmployeeCard={(id) => {
                  setSelectedEmployeeId(id);
                  setActiveView('card');
                }}
              />
            ) : selectedEmployee ? (
              <>
                <LeaveCardHeader
                  employee={selectedEmployee}
                  summary={balanceSummary}
                  linkedProfile={selectedEmployeeLinkedProfile}
                  readOnly={!isAdmin}
                  onEditEmployee={handleOpenEditEmployee}
                  onScanFullLeaveCard={
                    isAdmin ? () => handleOpenFullCardScanner(selectedEmployee) : undefined
                  }
                  onEditProfile={!isAdmin ? () => setIsProfileModalOpen(true) : undefined}
                  onExportCard={() => setIsExportModalOpen(true)}
                  onPrintCard={() => setIsPrintModalOpen(true)}
                  onOpenEmployeeQr={() =>
                    setQrModalState({
                      open: true,
                      employee: selectedEmployee,
                      singleOnly: !isAdmin,
                    })
                  }
                  onDeleteEmployee={() => void handleDeleteEmployee(selectedEmployee.id)}
                />

                {isAdmin && (
                  <LeaveEntryForm
                    currentVlBalance={balanceSummary.vlBalance}
                    currentSlBalance={balanceSummary.slBalance}
                    defaultYear={defaultEntryYear}
                    onAddEntry={(entry) => void handleAddEntry(entry)}
                  />
                )}

                <LeaveLedgerTable
                  initialVlBalance={selectedEmployee.initialVlBalance}
                  initialSlBalance={selectedEmployee.initialSlBalance}
                  rows={computedRows}
                  currentPosition={selectedEmployee.position}
                  positionHistory={selectedEmployee.positionHistory}
                  currentCivilStatus={selectedEmployee.civilStatus}
                  civilStatusHistory={selectedEmployee.civilStatusHistory}
                  readOnly={!isAdmin}
                  onUpdateEntry={(entryId, data) => void handleUpdateEntry(entryId, data)}
                  onDeleteEntry={(entryId) => void handleDeleteEntry(entryId)}
                />

                {isAdmin && user && (
                  <LinkedSheetsPanel
                    employeeName={selectedEmployee.name}
                    sheets={workbookSheets}
                    isLoading={isWorkbookLoading}
                    onOpenSheet={(sheetId, employeeName) => {
                      const target = workbookSheets.find((s) => s.sheetId === sheetId);
                      setWorkbookFocusRequest({
                        sheetId,
                        employeeName,
                        nonce: Date.now(),
                      });
                      setActiveView(target?.sheetType === 'statement' ? 'statements' : 'sheets');
                    }}
                  />
                )}
              </>
            ) : (
              <section className="bg-white border border-slate-200 rounded-lg p-12 text-center space-y-4">
                <h1 className="text-lg font-semibold text-slate-900">
                  No Employee Leave Cards Yet
                </h1>
                <p className="text-sm text-slate-500 max-w-md mx-auto">
                  {isAdmin
                    ? 'Add a new employee to save their Vacation Leave and Sick Leave ledger in Firestore, or restore the sample records.'
                    : 'No leave card is currently assigned to your email address.'}
                </p>
                {isAdmin && (
                  <div className="flex items-center justify-center gap-3 pt-2">
                    <button
                      type="button"
                      onClick={handleOpenCreateEmployee}
                      disabled={isSaving}
                      className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#1E3A5F] rounded-md hover:bg-[#294973] active:bg-[#162D4A] disabled:opacity-60 transition-colors cursor-pointer"
                    >
                      <UserPlus className="w-4 h-4" aria-hidden="true" />
                      <span>Add Employee</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleOpenFullCardScanner(null)}
                      disabled={isSaving}
                      className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-[#1E3A5F] bg-white border border-slate-300 rounded-md hover:bg-slate-100 hover:border-slate-400 disabled:opacity-60 transition-colors cursor-pointer"
                    >
                      <ScanLine className="w-4 h-4" aria-hidden="true" />
                      <span>Scan Leave Card</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleRestoreSampleCards()}
                      disabled={isSaving}
                      className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-100 hover:text-slate-900 hover:border-slate-400 disabled:opacity-60 transition-colors cursor-pointer"
                    >
                      {isSaving ? 'Saving...' : 'Restore Sample Cards'}
                    </button>
                  </div>
                )}
              </section>
            )}
          </div>
        </main>
      </div>

      {/* Dedicated Print Sheet for "Print Card" when modals are closed */}
      {activeView === 'card' && selectedEmployee && !isExportModalOpen && !isPrintModalOpen && (
        <div className="hidden print:block bg-white">
          <style>{buildPrintPageCss(DEFAULT_PRINT_OPTIONS)}</style>
          <OfficialLeaveCardSheet
            employee={selectedEmployee}
            rows={computedRows}
            ariaLabel="Printable Official NFA Employee Leave Card"
          />
        </div>
      )}

      {isAdmin && user && (
        <>
          <AddEmployeeModal
            isOpen={isEmployeeModalOpen}
            editingEmployee={editingEmployee}
            nextCardNumber={nextCardNumber}
            onClose={() => setIsEmployeeModalOpen(false)}
            onOpenFullCardScanner={() => handleOpenFullCardScanner(editingEmployee)}
            onSave={(data) => void handleSaveEmployee(data)}
          />

          <AdminAccessModal
            isOpen={isAdminModalOpen}
            admins={admins}
            currentUserEmail={user.email ?? ''}
            isBusy={isSaving}
            onClose={() => setIsAdminModalOpen(false)}
            onAddAdmin={handleAddAdmin}
            onMakePrimaryAdmin={handleMakePrimaryAdmin}
            onRemoveAdmin={handleRemoveAdmin}
          />

          <AdminSettingsModal
            isOpen={isAdminSettingsModalOpen}
            user={user}
            profile={resolvedProfile}
            admins={admins}
            isSaving={isSaving}
            onClose={() => setIsAdminSettingsModalOpen(false)}
            onSaveProfile={handleSaveAdminSettings}
            onOpenManageAdmins={() => setIsAdminModalOpen(true)}
            onOfflineUnlockChange={setHasOfflineUnlock}
          />

          <FullLeaveCardScannerModal
            isOpen={fullCardScannerState.open}
            employees={employees}
            initialTargetEmployee={fullCardScannerState.targetEmployee}
            nextCardNumber={nextCardNumber}
            getIdToken={() => user.getIdToken()}
            onClose={() => setFullCardScannerState({ open: false, targetEmployee: null })}
            onImport={handleImportScannedLeaveCard}
          />
        </>
      )}

      {selectedEmployee && (
        <>
          <ExportLeaveCardModal
            isOpen={isExportModalOpen}
            employee={selectedEmployee}
            rows={computedRows}
            onClose={() => setIsExportModalOpen(false)}
          />

          <PrintLeaveCardModal
            isOpen={isPrintModalOpen}
            employee={selectedEmployee}
            rows={computedRows}
            onClose={() => setIsPrintModalOpen(false)}
          />
        </>
      )}

      {!isAdmin && (user || employeeNameSession) && (
        <ProfileModal
          isOpen={isProfileModalOpen}
          profile={resolvedProfile}
          role={userRole}
          hasVerifiedAuth={Boolean(user && isEmailVerified)}
          linkedCardEmailHint={
            selectedEmployee?.hasLinkedEmail ? selectedEmployee.maskedLinkedEmail : ''
          }
          isSaving={isSaving}
          onClose={() => setIsProfileModalOpen(false)}
          onSave={handleSaveUserProfile}
          onSendEmailVerification={handleSendEmployeeEmailVerification}
          onVerifyWithGoogle={handleVerifyEmployeeWithGoogle}
          onCheckEmailVerified={handleCheckProfileEmailVerified}
          onReauthenticateGoogle={handleReauthenticateGoogleForEmailChange}
        />
      )}

      <EmployeeQrModal
        isOpen={qrModalState.open}
        onClose={() => setQrModalState({ open: false, employee: null, singleOnly: false })}
        employees={isAdmin ? employees : undefined}
        initialEmployee={qrModalState.employee}
        singleEmployeeOnly={qrModalState.singleOnly}
      />

      <SignOutConfirmModal
        isOpen={isSignOutModalOpen}
        userEmail={activeAccountLabel}
        isSigningOut={isSigningOut}
        pendingWriteCount={isAdmin ? pendingWriteCount : 0}
        isOnline={isOnline}
        canLockOffline={isAdmin && hasOfflineUnlock}
        onLockOffline={handleLockForOffline}
        onCancel={() => setIsSignOutModalOpen(false)}
        onConfirm={() => void handleConfirmSignOut()}
      />

      <MobileBottomNav
        activeView={activeView}
        isAdmin={isAdmin}
        isReadOnlyEmployee={isReadOnlyEmployee}
        canViewEmployees={canViewEmployees}
        isBusy={isSaving || isDbLoading}
        onSelectView={setActiveView}
        onOpenAdmins={() => setIsAdminModalOpen(true)}
      />

      <OfflineIndicator
        isSyncing={isSyncingOffline}
        isManualOffline={isManualOffline}
        isBrowserOnline={isBrowserOnline}
        pendingWriteCount={pendingWriteCount}
        onGoOnline={() => void setManualOffline(false)}
        onSyncNow={
          isAdmin ? () => void runOfflineSync({ showSuccessNotice: true }) : undefined
        }
      />
    </div>
  );
}
