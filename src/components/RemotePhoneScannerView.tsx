import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Loader2,
  QrCode,
  RefreshCw,
  RotateCcw,
  Send,
  Smartphone,
  Upload,
} from 'lucide-react';
import type { EmployeeSectionCode } from '../types/leave';
import type { ScanTargetMode } from '../utils/credentialScanner';
import {
  isStaticHostWithoutApi,
  prepareCredentialScanImage,
  scanCredentialsFromImage,
  type PreparedScanImage,
} from '../utils/clientCredentialScanner';
import { looksLikeEmployeeQrText, parseEmployeeQrPayload } from '../utils/employeeQrCode';
import { loadEmployeeCardsByIdsInFirestore } from '../utils/firestoreLedger';
import { decodeQrFromImageDataUrl } from '../utils/qrCodeScanner';
import {
  REMOTE_CREDENTIAL_MAX_LENGTHS,
  countDetectedRemoteFields,
  createEmptyRemoteCredentials,
  getAllowedRemoteKeysForTarget,
  getRemoteScanTargetMeta,
  isValidScanSessionId,
  isValidScanToken,
  looksLikePairingQrText,
  parsePairingQrPayload,
  sanitizeRemoteCredentials,
  type RemoteCredentialKey,
  type RemoteScannedCredentials,
} from '../utils/remoteScanSession';
import { fetchRemoteScanSession, submitRemoteScanSession } from '../utils/remoteScanStorage';
import { NfaLogo } from './NfaLogo';

interface RemotePhoneScannerViewProps {
  sessionId: string;
  token: string;
  onExit: () => void;
  onOpenEmployeeQr?: (employeeId: string) => void;
}

type PhoneStage =
  | 'loading'
  | 'ready'
  | 'scanning'
  | 'review'
  | 'sending'
  | 'sent'
  | 'used'
  | 'expired'
  | 'invalid'
  | 'error';

const FIELD_LABELS: Record<RemoteCredentialKey, { label: string; placeholder?: string }> = {
  name: { label: 'Full Name', placeholder: 'LAST, FIRST M.' },
  cardNumber: { label: 'Card No.', placeholder: 'e.g. 1' },
  email: { label: 'Email Address', placeholder: 'name@example.com' },
  contactNumber: { label: 'Contact Number', placeholder: '+63 9XX XXX XXXX' },
  position: { label: 'Position', placeholder: 'e.g. CLERK III' },
  employmentStatus: { label: 'Employment Status' },
  civilStatus: { label: 'Civil Status' },
  entranceToDuty: { label: 'Entrance to Duty', placeholder: 'e.g. July 20, 2015' },
  directorateOffice: { label: 'Directorate / Office', placeholder: 'e.g. DDN' },
  section: { label: 'Section' },
  initialVlBalance: { label: 'Opening VL Balance', placeholder: 'e.g. 19.097' },
  initialSlBalance: { label: 'Opening SL Balance', placeholder: 'e.g. 24.417' },
};

const EMPLOYMENT_STATUS_OPTIONS = ['', 'Permanent', 'Temporary', 'Casual', 'Job Order'] as const;
const CIVIL_STATUS_OPTIONS = ['', 'Single', 'Married', 'Widowed', 'Separated'] as const;
const SECTION_OPTIONS: readonly EmployeeSectionCode[] = ['', 'AGS', 'BSM', 'FIN', 'FM', 'OBM', 'QA'];

export function RemotePhoneScannerView({
  sessionId,
  token,
  onExit,
  onOpenEmployeeQr,
}: RemotePhoneScannerViewProps) {
  const hasValidParams = isValidScanSessionId(sessionId) && isValidScanToken(token);
  const [stage, setStage] = useState<PhoneStage>(hasValidParams ? 'loading' : 'invalid');
  const [target, setTarget] = useState<ScanTargetMode>('employee-card');
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [scanStatus, setScanStatus] = useState('Reading credentials from photo...');
  const [draft, setDraft] = useState<RemoteScannedCredentials>(() => createEmptyRemoteCredentials());
  const [showAllCardFields, setShowAllCardFields] = useState(false);
  const [sentCount, setSentCount] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [detectedEmployeeQr, setDetectedEmployeeQr] = useState<{ id: string; name: string } | null>(
    null,
  );

  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const lastPreparedRef = useRef<PreparedScanImage | null>(null);
  const requestIdRef = useRef(0);
  const mountedRef = useRef(true);
  const usingStaticOnDeviceMode = isStaticHostWithoutApi();

  useEffect(() => {
    mountedRef.current = true;
    // Strip the pairing session ID and secret URL-fragment token from the address bar
    // so they are not left in browser history or accidentally captured in screenshots.
    if (typeof window !== 'undefined' && (window.location.search || window.location.hash)) {
      try {
        window.history.replaceState({}, document.title, window.location.pathname);
      } catch {
        // Ignore history restrictions in sandboxed frames
      }
    }
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const verifySession = useCallback(async () => {
    if (!hasValidParams) {
      setStage('invalid');
      return;
    }
    setStage('loading');
    setError(null);
    try {
      const result = await fetchRemoteScanSession(sessionId);
      if (!mountedRef.current) return;
      if (result.state === 'ready') {
        setTarget(result.meta.target);
        setStage('ready');
        return;
      }
      if (result.state === 'used') {
        setStage('used');
        return;
      }
      setStage('expired');
    } catch {
      if (!mountedRef.current) return;
      setError('Could not connect to check this QR code. Check your internet connection and retry.');
      setStage('error');
    }
  }, [hasValidParams, sessionId]);

  useEffect(() => {
    void verifySession();
  }, [verifySession]);

  const runScan = useCallback(
    async (prepared: PreparedScanImage) => {
      const reqId = ++requestIdRef.current;
      lastPreparedRef.current = prepared;
      setPreviewUrl(prepared.imageDataUrl);
      setError(null);
      setDetectedEmployeeQr(null);
      setScanStatus(
        usingStaticOnDeviceMode
          ? 'Using on-device text scanner...'
          : 'Reading credentials from photo...',
      );
      setStage('scanning');

      try {
        const detectedQr = await decodeQrFromImageDataUrl(prepared.imageDataUrl).catch(() => null);
        if (!mountedRef.current || requestIdRef.current !== reqId) return;
        if (detectedQr) {
          const currentOrigin =
            typeof window !== 'undefined' ? window.location.origin : undefined;
          const employeeId = parseEmployeeQrPayload(detectedQr.data, currentOrigin);
          if (employeeId) {
            setScanStatus('Looking up employee QR code...');
            const loaded = await loadEmployeeCardsByIdsInFirestore([employeeId], {
              treatPermissionDeniedAsMissing: true,
            }).catch(() => []);
            if (!mountedRef.current || requestIdRef.current !== reqId) return;
            const emp = loaded[0];
            if (!emp) {
              setError('That Employee QR code could not be found. It may have been deleted.');
              setStage('ready');
              return;
            }
            setDetectedEmployeeQr({ id: emp.id, name: emp.name });
            if (target === 'employee-lookup' || target === 'employee-card') {
              const sanitized = sanitizeRemoteCredentials(
                {
                  name: emp.name,
                  cardNumber: emp.cardNumber,
                  position: emp.position,
                  employmentStatus: emp.employmentStatus,
                  civilStatus: emp.civilStatus,
                  entranceToDuty: emp.entranceToDuty,
                  directorateOffice: emp.directorateOffice,
                  section: emp.section,
                  initialVlBalance: String(emp.initialVlBalance),
                  initialSlBalance: String(emp.initialSlBalance),
                },
                target,
              );
              setDraft(sanitized);
              setShowAllCardFields(false);
              setStage('review');
              return;
            }
            setStage('ready');
            return;
          }

          const pairingLink = parsePairingQrPayload(detectedQr.data, currentOrigin);
          if (pairingLink) {
            setError(
              "You're already connected to your computer. Now take a photo of the ID or leave card (or an Employee QR code).",
            );
            setStage('ready');
            return;
          }
          if (
            looksLikeEmployeeQrText(detectedQr.data) ||
            looksLikePairingQrText(detectedQr.data) ||
            detectedQr.coverage >= 0.18
          ) {
            setError(
              'That looks like an unrecognized QR code. Take a photo of an ID, leave card, or Employee QR code instead.',
            );
            setStage('ready');
            return;
          }
        }

        const result = await scanCredentialsFromImage({
          imageDataUrl: prepared.imageDataUrl,
          mimeType: prepared.mimeType,
          target,
          onStatus: (message) => {
            if (mountedRef.current && requestIdRef.current === reqId) {
              setScanStatus(message);
            }
          },
        });
        if (!mountedRef.current || requestIdRef.current !== reqId) return;

        const sanitized = sanitizeRemoteCredentials(
          result.credentials as unknown as Record<string, unknown>,
          target,
        );
        const count = countDetectedRemoteFields(sanitized, target);

        if (count === 0) {
          setError(
            detectedQr
              ? 'Only a QR code was detected here. Take a photo showing the text on the ID or leave card instead.'
              : target === 'admin-auth'
                ? 'No email or name was detected in this photo. (Passwords are never sent from your phone.) Try a clearer photo or type on your computer.'
                : result.source === 'browser-ocr'
                  ? 'On-device scanning could not read clear text from this photo. Try a closer, well-lit shot of printed text, or open the published app link.'
                  : 'No readable details were found in this photo. Take a closer, well-lit photo and try again.',
          );
          setStage('ready');
          return;
        }

        setDraft(sanitized);
        setShowAllCardFields(false);
        setStage('review');
      } catch (err) {
        if (!mountedRef.current || requestIdRef.current !== reqId) return;
        setError(
          err instanceof Error
            ? err.message
            : 'Unable to scan this photo right now. Please try again.',
        );
        setStage('ready');
      }
    },
    [target, usingStaticOnDeviceMode],
  );

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    setStage('scanning');
    setScanStatus('Preparing photo...');
    try {
      const prepared = await prepareCredentialScanImage(file);
      await runScan(prepared);
    } catch (err) {
      if (!mountedRef.current) return;
      setError(err instanceof Error ? err.message : 'Could not process that photo.');
      setStage('ready');
    }
  };

  const handleFieldChange = (key: RemoteCredentialKey, value: string) => {
    setDraft((prev) => ({
      ...prev,
      [key]: key === 'section' ? (value as EmployeeSectionCode) : value,
    }));
  };

  const handleSendToComputer = async () => {
    setError(null);
    setStage('sending');
    try {
      const count = await submitRemoteScanSession({
        sessionId,
        token,
        target,
        credentials: draft as unknown as Record<string, unknown>,
      });
      if (!mountedRef.current) return;
      setSentCount(count);
      setStage('sent');
    } catch (err) {
      if (!mountedRef.current) return;
      setError(
        err instanceof Error
          ? err.message
          : 'Could not send details to your computer. Please try again.',
      );
      setStage('review');
    }
  };

  const targetMeta = getRemoteScanTargetMeta(target);
  const allowedKeys = getAllowedRemoteKeysForTarget(target);
  const detectedDraftCount = countDetectedRemoteFields(draft, target);

  const visibleReviewKeys =
    target === 'employee-card' && !showAllCardFields
      ? allowedKeys.filter(
          (key) => key === 'name' || key === 'cardNumber' || draft[key].trim().length > 0,
        )
      : allowedKeys;
  const hiddenCardFieldCount =
    target === 'employee-card' ? allowedKeys.length - visibleReviewKeys.length : 0;

  return (
    <div
      data-testid="remote-phone-scanner-view"
      className="min-h-screen w-full bg-[#F4F6F9] text-slate-900 flex flex-col"
    >
      <header className="h-14 px-4 bg-white border-b border-slate-200 flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <NfaLogo className="w-7 h-7 shrink-0" />
          <div className="min-w-0">
            <p className="text-sm font-bold text-[#1E3A5F] leading-tight truncate">NFA Leave Card</p>
            <p className="text-[11px] text-slate-500 leading-tight truncate">Phone Scanner</p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {(stage === 'ready' || stage === 'review') && (
            <span className="hidden sm:inline-flex items-center gap-1.5 text-xs font-medium text-slate-500">
              <Smartphone className="w-3.5 h-3.5 text-[#1E3A5F]" aria-hidden="true" />
              <span>{targetMeta.label}</span>
            </span>
          )}
          <button
            type="button"
            onClick={onExit}
            aria-label="Return to NFA Leave Card"
            data-testid="remote-phone-exit-button"
            className="inline-flex items-center gap-1.5 min-h-[34px] px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-100 hover:text-slate-900 transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Exit</span>
          </button>
        </div>
      </header>

      <main className="flex-1 w-full px-4 py-6 flex flex-col items-center justify-start sm:justify-center">
        <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden">
          <input
            ref={cameraInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            onChange={(e) => void handleFileChange(e)}
            className="hidden"
            aria-label="Take photo with phone camera"
            data-testid="remote-phone-camera-input"
          />
          <input
            ref={galleryInputRef}
            type="file"
            accept="image/*"
            onChange={(e) => void handleFileChange(e)}
            className="hidden"
            aria-label="Upload photo from gallery"
            data-testid="remote-phone-file-input"
          />

          {stage === 'loading' && (
            <div className="p-8 text-center space-y-3">
              <Loader2 className="w-7 h-7 animate-spin text-[#1E3A5F] mx-auto" aria-hidden="true" />
              <p className="text-sm font-semibold text-slate-900">Connecting to your computer...</p>
              <p className="text-xs text-slate-500">Checking your pairing QR code.</p>
            </div>
          )}

          {stage === 'error' && (
            <div className="p-7 text-center space-y-4">
              <div className="w-11 h-11 rounded-full bg-red-50 text-red-600 flex items-center justify-center mx-auto">
                <AlertCircle className="w-5 h-5" aria-hidden="true" />
              </div>
              <div className="space-y-1">
                <h1 className="text-base font-bold text-slate-900">Connection Error</h1>
                <p className="text-xs text-slate-600 leading-relaxed">{error}</p>
              </div>
              <div className="flex flex-col gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => void verifySession()}
                  className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-[#1E3A5F] rounded-lg hover:bg-[#294973] transition-colors cursor-pointer"
                >
                  <RefreshCw className="w-4 h-4" aria-hidden="true" />
                  <span>Try Again</span>
                </button>
                <button
                  type="button"
                  onClick={onExit}
                  className="w-full min-h-[42px] px-4 py-2 text-xs font-medium text-slate-600 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer"
                >
                  Open NFA Leave Card
                </button>
              </div>
            </div>
          )}

          {(stage === 'expired' || stage === 'used' || stage === 'invalid') && (
            <div data-testid="remote-phone-expired" className="p-7 text-center space-y-4">
              <div className="w-11 h-11 rounded-full bg-amber-50 text-amber-700 flex items-center justify-center mx-auto">
                <AlertCircle className="w-5 h-5" aria-hidden="true" />
              </div>
              <div className="space-y-1">
                <h1 className="text-base font-bold text-slate-900">
                  {stage === 'invalid'
                    ? 'Incomplete QR Scan Link'
                    : stage === 'used'
                      ? 'QR Code Already Used'
                      : 'QR Code Expired or Already Used'}
                </h1>
                <p className="text-xs text-slate-600 leading-relaxed">
                  For security, each QR code works once and expires after 5 minutes. Generate a new
                  QR code on your computer and scan it again.
                </p>
              </div>
              <button
                type="button"
                onClick={onExit}
                className="w-full min-h-[44px] px-4 py-2.5 text-sm font-semibold text-white bg-[#1E3A5F] rounded-lg hover:bg-[#294973] transition-colors cursor-pointer"
              >
                Open NFA Leave Card
              </button>
            </div>
          )}

          {(stage === 'ready' || stage === 'scanning') && (
            <div className="p-5 sm:p-6 space-y-4">
              <div className="space-y-1">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#1E3A5F]">
                  {targetMeta.label}
                </p>
                <h1 className="text-lg font-bold text-slate-900">Scan with Your Phone</h1>
                <p className="text-xs text-slate-600 leading-relaxed">{targetMeta.description}</p>
              </div>

              {detectedEmployeeQr && stage === 'ready' && (
                <div
                  role="status"
                  data-testid="remote-phone-employee-qr-card"
                  className="p-3 rounded-lg bg-[#1E3A5F]/[0.06] border border-[#1E3A5F]/20 space-y-2"
                >
                  <p className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                    <QrCode className="w-4 h-4 text-[#1E3A5F] shrink-0" aria-hidden="true" />
                    <span className="truncate">Employee QR: {detectedEmployeeQr.name}</span>
                  </p>
                  {onOpenEmployeeQr && (
                    <button
                      type="button"
                      onClick={() => onOpenEmployeeQr(detectedEmployeeQr.id)}
                      className="w-full min-h-[38px] px-3 py-1.5 text-xs font-semibold text-white bg-[#1E3A5F] rounded-md hover:bg-[#294973] cursor-pointer"
                    >
                      Open Leave Card on This Phone
                    </button>
                  )}
                </div>
              )}

              {error && (
                <div
                  role="alert"
                  data-testid="remote-phone-error"
                  className="flex items-start gap-2 p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 leading-relaxed"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" aria-hidden="true" />
                  <span>{error}</span>
                </div>
              )}

              {previewUrl && (
                <div className="relative rounded-lg overflow-hidden border border-slate-200 bg-slate-100 max-h-60 flex items-center justify-center">
                  <img
                    src={previewUrl}
                    alt="Selected credential photo"
                    className="max-h-60 w-auto object-contain"
                  />
                  {stage === 'scanning' && (
                    <div className="absolute inset-0 bg-slate-900/65 flex flex-col items-center justify-center gap-1.5 px-4 text-center text-white">
                      <Loader2 className="w-6 h-6 animate-spin" aria-hidden="true" />
                      <span className="text-xs font-semibold">{scanStatus}</span>
                    </div>
                  )}
                </div>
              )}

              {stage === 'scanning' && !previewUrl && (
                <div className="py-10 flex flex-col items-center justify-center gap-2 text-center bg-slate-50 border border-slate-200 rounded-lg">
                  <Loader2 className="w-6 h-6 animate-spin text-[#1E3A5F]" aria-hidden="true" />
                  <span className="text-xs font-semibold text-slate-700">{scanStatus}</span>
                </div>
              )}

              {stage === 'ready' && (
                <div className="space-y-2.5 pt-1">
                  <button
                    type="button"
                    onClick={() => cameraInputRef.current?.click()}
                    data-testid="remote-phone-camera-button"
                    className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-[#1E3A5F] rounded-lg hover:bg-[#294973] active:bg-[#162D4A] transition-colors cursor-pointer"
                  >
                    <Camera className="w-4 h-4" aria-hidden="true" />
                    <span>Take Photo</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => galleryInputRef.current?.click()}
                    data-testid="remote-phone-upload-button"
                    className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-[#1E3A5F] bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer"
                  >
                    <Upload className="w-4 h-4" aria-hidden="true" />
                    <span>Upload from Gallery</span>
                  </button>

                  {lastPreparedRef.current && error && (
                    <button
                      type="button"
                      onClick={() => {
                        if (lastPreparedRef.current) {
                          void runScan(lastPreparedRef.current);
                        }
                      }}
                      className="w-full min-h-[42px] inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 transition-colors cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Retry Scan</span>
                    </button>
                  )}
                </div>
              )}

              <div className="pt-2 border-t border-slate-100 space-y-1 text-[11px] text-slate-500 text-center">
                {usingStaticOnDeviceMode && (
                  <p>On-device scan mode is active here (best for printed text).</p>
                )}
                {target === 'admin-auth' && (
                  <p className="text-slate-600 font-medium">
                    Passwords are not sent from your phone for security.
                  </p>
                )}
                <p>Only extracted text is sent. Your photo is not saved.</p>
              </div>
            </div>
          )}

          {(stage === 'review' || stage === 'sending') && (
            <div data-testid="remote-phone-review" className="p-5 sm:p-6 space-y-4">
              <div className="space-y-1">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-emerald-700">
                  Scan Complete
                </p>
                <h1 className="text-lg font-bold text-slate-900">Review &amp; Send to Computer</h1>
                <p className="text-xs text-slate-600">
                  {detectedEmployeeQr
                    ? `Employee QR recognized for ${detectedEmployeeQr.name}. Send it to your computer or open the card right here.`
                    : 'Check the extracted text below and fix any typo before sending.'}
                </p>
              </div>

              {error && (
                <div
                  role="alert"
                  data-testid="remote-phone-error"
                  className="flex items-start gap-2 p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 leading-relaxed"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" aria-hidden="true" />
                  <span>{error}</span>
                </div>
              )}

              {previewUrl && (
                <div className="rounded-lg overflow-hidden border border-slate-200 bg-slate-100 h-24 flex items-center justify-center">
                  <img
                    src={previewUrl}
                    alt="Scanned credential thumbnail"
                    className="h-full w-auto object-contain"
                  />
                </div>
              )}

              <div className="space-y-3">
                {visibleReviewKeys.map((key) => {
                  const inputId = `remote-field-${key}`;
                  const meta = FIELD_LABELS[key];
                  const isDisabled = stage === 'sending';

                  if (key === 'employmentStatus') {
                    return (
                      <div key={key}>
                        <label
                          htmlFor={inputId}
                          className="block text-xs font-medium text-slate-700 mb-1"
                        >
                          {meta.label}
                        </label>
                        <select
                          id={inputId}
                          value={draft.employmentStatus}
                          disabled={isDisabled}
                          onChange={(e) => handleFieldChange(key, e.target.value)}
                          className="w-full min-h-[42px] px-3 py-2 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/25 focus:border-[#1E3A5F]"
                        >
                          <option value="">Not specified</option>
                          {EMPLOYMENT_STATUS_OPTIONS.filter(Boolean).map((opt) => (
                            <option key={opt} value={opt}>
                              {opt}
                            </option>
                          ))}
                        </select>
                      </div>
                    );
                  }

                  if (key === 'civilStatus') {
                    return (
                      <div key={key}>
                        <label
                          htmlFor={inputId}
                          className="block text-xs font-medium text-slate-700 mb-1"
                        >
                          {meta.label}
                        </label>
                        <select
                          id={inputId}
                          value={draft.civilStatus}
                          disabled={isDisabled}
                          onChange={(e) => handleFieldChange(key, e.target.value)}
                          className="w-full min-h-[42px] px-3 py-2 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/25 focus:border-[#1E3A5F]"
                        >
                          <option value="">Not specified</option>
                          {CIVIL_STATUS_OPTIONS.filter(Boolean).map((opt) => (
                            <option key={opt} value={opt}>
                              {opt}
                            </option>
                          ))}
                        </select>
                      </div>
                    );
                  }

                  if (key === 'section') {
                    return (
                      <div key={key}>
                        <label
                          htmlFor={inputId}
                          className="block text-xs font-medium text-slate-700 mb-1"
                        >
                          {meta.label}
                        </label>
                        <select
                          id={inputId}
                          value={draft.section}
                          disabled={isDisabled}
                          onChange={(e) => handleFieldChange(key, e.target.value)}
                          className="w-full min-h-[42px] px-3 py-2 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/25 focus:border-[#1E3A5F]"
                        >
                          <option value="">None</option>
                          {SECTION_OPTIONS.filter(Boolean).map((opt) => (
                            <option key={opt} value={opt}>
                              {opt}
                            </option>
                          ))}
                        </select>
                      </div>
                    );
                  }

                  return (
                    <div key={key}>
                      <label
                        htmlFor={inputId}
                        className="block text-xs font-medium text-slate-700 mb-1"
                      >
                        {meta.label}
                      </label>
                      <input
                        id={inputId}
                        type={key === 'email' ? 'email' : key === 'contactNumber' ? 'tel' : 'text'}
                        value={draft[key]}
                        maxLength={REMOTE_CREDENTIAL_MAX_LENGTHS[key]}
                        placeholder={meta.placeholder}
                        disabled={isDisabled}
                        onChange={(e) => handleFieldChange(key, e.target.value)}
                        className="w-full min-h-[42px] px-3 py-2 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/25 focus:border-[#1E3A5F]"
                      />
                    </div>
                  );
                })}

                {target === 'employee-card' && (hiddenCardFieldCount > 0 || showAllCardFields) && (
                  <button
                    type="button"
                    onClick={() => setShowAllCardFields((prev) => !prev)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#1E3A5F] hover:underline cursor-pointer"
                  >
                    {showAllCardFields ? (
                      <>
                        <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Hide blank fields</span>
                      </>
                    ) : (
                      <>
                        <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Show {hiddenCardFieldCount} more fields</span>
                      </>
                    )}
                  </button>
                )}
              </div>

              {target === 'admin-auth' && (
                <p className="text-[11px] text-slate-500">
                  For security, enter your password directly on your computer.
                </p>
              )}

              <div className="space-y-2 pt-2">
                <button
                  type="button"
                  onClick={() => void handleSendToComputer()}
                  disabled={stage === 'sending' || detectedDraftCount === 0}
                  data-testid="remote-scan-send-button"
                  className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-[#1E3A5F] rounded-lg hover:bg-[#294973] active:bg-[#162D4A] disabled:opacity-60 transition-colors cursor-pointer"
                >
                  {stage === 'sending' ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                      <span>Sending...</span>
                    </>
                  ) : (
                    <>
                      <Send className="w-4 h-4" aria-hidden="true" />
                      <span>Send to Computer</span>
                    </>
                  )}
                </button>

                {detectedEmployeeQr && onOpenEmployeeQr && (
                  <button
                    type="button"
                    disabled={stage === 'sending'}
                    onClick={() => onOpenEmployeeQr(detectedEmployeeQr.id)}
                    className="w-full min-h-[42px] inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-[#1E3A5F] bg-[#1E3A5F]/[0.07] border border-[#1E3A5F]/20 rounded-lg hover:bg-[#1E3A5F]/[0.13] disabled:opacity-50 transition-colors cursor-pointer"
                  >
                    <QrCode className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Open Card on This Phone</span>
                  </button>
                )}

                <button
                  type="button"
                  disabled={stage === 'sending'}
                  onClick={() => {
                    setError(null);
                    setDetectedEmployeeQr(null);
                    setStage('ready');
                  }}
                  className="w-full min-h-[42px] inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50 transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Retake Photo</span>
                </button>
              </div>
            </div>
          )}

          {stage === 'sent' && (
            <div data-testid="remote-phone-sent" className="p-7 text-center space-y-4">
              <div className="w-12 h-12 rounded-full bg-emerald-50 text-emerald-700 flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-6 h-6" aria-hidden="true" />
              </div>
              <div className="space-y-1">
                <h1 className="text-lg font-bold text-slate-900">Sent to Your Computer!</h1>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Sent {sentCount} {sentCount === 1 ? 'field' : 'fields'}. Check your computer
                  screen — you can close this page now.
                </p>
              </div>
              <button
                type="button"
                onClick={onExit}
                className="w-full min-h-[44px] px-4 py-2.5 text-sm font-medium text-[#1E3A5F] bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer"
              >
                Open NFA Leave Card
              </button>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
