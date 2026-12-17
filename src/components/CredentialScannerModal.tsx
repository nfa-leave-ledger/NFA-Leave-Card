import { useCallback, useEffect, useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import QRCode from 'qrcode';
import {
  AlertCircle,
  Camera,
  Check,
  Copy,
  Loader2,
  RefreshCw,
  RotateCcw,
  ScanLine,
  Smartphone,
  Upload,
  X,
} from 'lucide-react';
import type { Unsubscribe } from 'firebase/firestore';
import type { ScanTargetMode, ScannedCredentialFields } from '../utils/credentialScanner';
import {
  captureVideoFrameToDataUrl,
  isStaticHostWithoutApi,
  prepareCredentialScanImage,
  scanCredentialsFromImage,
  type PreparedScanImage,
} from '../utils/clientCredentialScanner';
import {
  SCAN_SESSION_TTL_MS,
  formatCountdown,
  isPrivatePreviewHost,
} from '../utils/remoteScanSession';
import {
  createRemoteScanSession,
  deleteRemoteScanSession,
  subscribeToRemoteScanSession,
  type CreatedRemoteScanSession,
} from '../utils/remoteScanStorage';

interface CredentialScannerModalProps {
  isOpen: boolean;
  target: ScanTargetMode;
  title?: string;
  subtitle?: string;
  onClose: () => void;
  onDetected: (credentials: ScannedCredentialFields, detectedCount: number) => void | Promise<void>;
}

type CaptureView = 'choose' | 'camera' | 'preview' | 'phone';

export function CredentialScannerModal({
  isOpen,
  target,
  title = 'Scan Credentials from Image',
  subtitle = 'Capture a photo with your camera or upload an image to automatically fill in matching details.',
  onClose,
  onDetected,
}: CredentialScannerModalProps) {
  const [view, setView] = useState<CaptureView>('choose');
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [isStartingCamera, setIsStartingCamera] = useState(false);
  const [isScanning, setIsScanning] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [scanStatus, setScanStatus] = useState<string>('Reading credentials from photo...');
  const [error, setError] = useState<string | null>(null);
  const [isCreatingSession, setIsCreatingSession] = useState(false);
  const [remoteSession, setRemoteSession] = useState<CreatedRemoteScanSession | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [remainingMs, setRemainingMs] = useState(SCAN_SESSION_TTL_MS);
  const [isSessionExpired, setIsSessionExpired] = useState(false);
  const [isReceivingRemote, setIsReceivingRemote] = useState(false);
  const [hasCopiedLink, setHasCopiedLink] = useState(false);
  const usingStaticOnDeviceMode = isStaticHostWithoutApi();
  const isPrivateHost =
    typeof window !== 'undefined' && isPrivatePreviewHost(window.location.hostname);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const nativeCameraInputRef = useRef<HTMLInputElement | null>(null);
  const lastPreparedRef = useRef<PreparedScanImage | null>(null);
  const scanRequestIdRef = useRef(0);
  const isOpenRef = useRef(isOpen);
  const activeSessionIdRef = useRef<string | null>(null);
  const unsubscribeSessionRef = useRef<Unsubscribe | null>(null);
  const hasDeliveredRemoteRef = useRef(false);
  const copyTimerRef = useRef<number | null>(null);

  const stopCameraStream = useCallback(() => {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const cleanupRemoteSession = useCallback((deleteRemoteDoc = true) => {
    if (unsubscribeSessionRef.current) {
      unsubscribeSessionRef.current();
      unsubscribeSessionRef.current = null;
    }
    const pendingSessionId = activeSessionIdRef.current;
    activeSessionIdRef.current = null;
    if (deleteRemoteDoc && pendingSessionId) {
      void deleteRemoteScanSession(pendingSessionId);
    }
  }, []);

  const handleCloseModal = useCallback(() => {
    scanRequestIdRef.current += 1;
    stopCameraStream();
    cleanupRemoteSession(true);
    onClose();
  }, [cleanupRemoteSession, onClose, stopCameraStream]);

  useEffect(() => {
    isOpenRef.current = isOpen;
    if (!isOpen) {
      stopCameraStream();
      cleanupRemoteSession(true);
      return;
    }
    scanRequestIdRef.current += 1;
    lastPreparedRef.current = null;
    hasDeliveredRemoteRef.current = false;
    setView('choose');
    setIsStartingCamera(false);
    setIsScanning(false);
    setIsDragging(false);
    setPreviewUrl(null);
    setScanStatus('Reading credentials from photo...');
    setError(null);
    setIsCreatingSession(false);
    setRemoteSession(null);
    setQrDataUrl(null);
    setRemainingMs(SCAN_SESSION_TTL_MS);
    setIsSessionExpired(false);
    setIsReceivingRemote(false);
    setHasCopiedLink(false);

    return () => {
      isOpenRef.current = false;
      stopCameraStream();
      cleanupRemoteSession(true);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
        copyTimerRef.current = null;
      }
    };
  }, [cleanupRemoteSession, isOpen, stopCameraStream]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isScanning && !isReceivingRemote) {
        handleCloseModal();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleCloseModal, isOpen, isReceivingRemote, isScanning]);

  useEffect(() => {
    if (!isOpen || view !== 'phone' || !remoteSession || isSessionExpired || isReceivingRemote) {
      return;
    }
    const tick = () => {
      const next = Math.max(0, remoteSession.expiresAtMs - Date.now());
      setRemainingMs(next);
      if (next <= 0) {
        setIsSessionExpired(true);
        cleanupRemoteSession(true);
      }
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [cleanupRemoteSession, isOpen, isReceivingRemote, isSessionExpired, remoteSession, view]);

  const startPhoneSession = useCallback(async () => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setError('You appear to be offline. Connect to the internet to scan with your phone.');
      return;
    }
    const requestId = ++scanRequestIdRef.current;
    stopCameraStream();
    cleanupRemoteSession(true);
    hasDeliveredRemoteRef.current = false;
    setError(null);
    setView('phone');
    setIsCreatingSession(true);
    setIsSessionExpired(false);
    setIsReceivingRemote(false);
    setHasCopiedLink(false);
    setRemoteSession(null);
    setQrDataUrl(null);
    setRemainingMs(SCAN_SESSION_TTL_MS);

    try {
      const session = await createRemoteScanSession(target);
      if (!isOpenRef.current || scanRequestIdRef.current !== requestId) {
        void deleteRemoteScanSession(session.sessionId);
        return;
      }

      const dataUrl = await QRCode.toDataURL(session.url, {
        width: 240,
        margin: 2,
        errorCorrectionLevel: 'M',
        color: {
          dark: '#1E3A5F',
          light: '#FFFFFF',
        },
      });
      if (!isOpenRef.current || scanRequestIdRef.current !== requestId) {
        void deleteRemoteScanSession(session.sessionId);
        return;
      }

      activeSessionIdRef.current = session.sessionId;
      setRemoteSession(session);
      setQrDataUrl(dataUrl);
      setRemainingMs(SCAN_SESSION_TTL_MS);
      setIsCreatingSession(false);

      unsubscribeSessionRef.current = subscribeToRemoteScanSession({
        sessionId: session.sessionId,
        target,
        onCompleted: (payload) => {
          if (
            !isOpenRef.current ||
            scanRequestIdRef.current !== requestId ||
            hasDeliveredRemoteRef.current
          ) {
            return;
          }
          hasDeliveredRemoteRef.current = true;
          setIsReceivingRemote(true);
          cleanupRemoteSession(true);
          void Promise.resolve(onDetected(payload.credentials, payload.detectedCount))
            .then(() => {
              if (isOpenRef.current) {
                onClose();
              }
            })
            .catch((err) => {
              if (!isOpenRef.current) return;
              hasDeliveredRemoteRef.current = false;
              setIsReceivingRemote(false);
              setError(
                err instanceof Error
                  ? err.message
                  : 'Received details from your phone, but could not apply them.',
              );
            });
        },
        onError: (message) => {
          if (!isOpenRef.current || scanRequestIdRef.current !== requestId) return;
          setIsSessionExpired(true);
          setError(message);
          cleanupRemoteSession(false);
        },
      });
    } catch (err) {
      if (!isOpenRef.current || scanRequestIdRef.current !== requestId) return;
      setIsCreatingSession(false);
      setError(
        err instanceof Error && !err.message.startsWith('{')
          ? err.message
          : 'Could not create a phone pairing QR code right now. Please try again.',
      );
    }
  }, [cleanupRemoteSession, onClose, onDetected, stopCameraStream, target]);

  const handleCopyRemoteLink = async () => {
    if (!remoteSession?.url) return;
    try {
      await navigator.clipboard.writeText(remoteSession.url);
      setHasCopiedLink(true);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setHasCopiedLink(false);
        copyTimerRef.current = null;
      }, 2000);
    } catch {
      setError('Could not copy automatically. Select the link above and copy it manually.');
    }
  };

  const startCamera = useCallback(
    async (preferredFacing: 'environment' | 'user') => {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setError('Live camera access is unavailable in this browser. Please upload an image instead.');
        return;
      }

      stopCameraStream();
      setError(null);
      setIsStartingCamera(true);
      setView('camera');

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: preferredFacing },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        });
        if (!isOpenRef.current) {
          for (const track of stream.getTracks()) {
            track.stop();
          }
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {
            // Autoplay promise can resolve cleanly via attributes
          });
        }
      } catch (err) {
        stopCameraStream();
        setView('choose');
        const message =
          err instanceof Error && err.name === 'NotAllowedError'
            ? 'Camera permission was denied. Allow camera access or upload an image instead.'
            : 'Could not open your camera on this device. Please upload an image instead.';
        setError(message);
      } finally {
        setIsStartingCamera(false);
      }
    },
    [stopCameraStream],
  );

  const runScan = useCallback(
    async (prepared: PreparedScanImage) => {
      const requestId = ++scanRequestIdRef.current;
      lastPreparedRef.current = prepared;
      stopCameraStream();
      setPreviewUrl(prepared.imageDataUrl);
      setView('preview');
      setError(null);
      setScanStatus(
        usingStaticOnDeviceMode
          ? 'Using on-device text scanner...'
          : 'Reading credentials from photo...',
      );
      setIsScanning(true);

      try {
        const result = await scanCredentialsFromImage({
          imageDataUrl: prepared.imageDataUrl,
          mimeType: prepared.mimeType,
          target,
          onStatus: (message) => {
            if (isOpenRef.current && scanRequestIdRef.current === requestId) {
              setScanStatus(message);
            }
          },
        });

        if (!isOpenRef.current || scanRequestIdRef.current !== requestId) {
          return;
        }

        if (result.detectedCount === 0) {
          setError(
            result.source === 'browser-ocr'
              ? 'On-device scanning could not read clear text from this photo. Printed IDs and typed cards work best here; for handwritten leave cards, use the live published app server or type the details manually.'
              : 'No readable credentials were detected in this image. Please capture a closer, well-lit photo or try another image.',
          );
          return;
        }

        await onDetected(result.credentials, result.detectedCount);
        onClose();
      } catch (err) {
        if (!isOpenRef.current || scanRequestIdRef.current !== requestId) {
          return;
        }
        setError(
          err instanceof Error
            ? err.message
            : 'Unable to scan this image right now. Please try again.',
        );
      } finally {
        if (scanRequestIdRef.current === requestId) {
          setIsScanning(false);
        }
      }
    },
    [onClose, onDetected, stopCameraStream, target, usingStaticOnDeviceMode],
  );

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    setIsScanning(true);
    try {
      const prepared = await prepareCredentialScanImage(file);
      await runScan(prepared);
    } catch (err) {
      setIsScanning(false);
      setError(err instanceof Error ? err.message : 'Unable to process that image.');
    }
  };

  const handleFileInputChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    await handleFile(file);
  };

  const handleDrop = async (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    if (isScanning) return;
    const file = e.dataTransfer.files?.[0];
    await handleFile(file);
  };

  const handleCaptureCameraFrame = async () => {
    if (!videoRef.current || isScanning) return;
    try {
      const captured = captureVideoFrameToDataUrl(videoRef.current);
      await runScan(captured);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not capture photo from camera.');
    }
  };

  const handleFlipCamera = () => {
    const nextFacing = facingMode === 'environment' ? 'user' : 'environment';
    setFacingMode(nextFacing);
    void startCamera(nextFacing);
  };

  if (!isOpen) return null;

  return (
    <div
      className="no-print fixed inset-0 z-[60] flex items-center justify-center p-4 bg-slate-900/60"
      role="dialog"
      aria-modal="true"
      aria-labelledby="credential-scanner-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isScanning && !isReceivingRemote) {
          handleCloseModal();
        }
      }}
    >
      <div className="w-full max-w-lg bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden max-h-[92vh] flex flex-col">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 bg-slate-50 shrink-0">
          <div className="min-w-0">
            <h2
              id="credential-scanner-title"
              className="text-base font-semibold text-slate-900 flex items-center gap-2"
            >
              <ScanLine className="w-4 h-4 text-[#1E3A5F] shrink-0" aria-hidden="true" />
              <span className="truncate">{title}</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>
          </div>
          <button
            type="button"
            onClick={handleCloseModal}
            disabled={isScanning || isReceivingRemote}
            aria-label="Close credential scanner"
            className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 rounded-md transition-colors cursor-pointer disabled:opacity-50"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto">
          {error && (
            <div
              role="alert"
              data-testid="credential-scan-error"
              className="flex items-start gap-2 p-3 rounded-md bg-red-50 border border-red-200 text-xs text-red-700 leading-relaxed"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={(e) => void handleFileInputChange(e)}
            className="hidden"
            aria-label="Upload credential image"
            data-testid="credential-scan-file-input"
          />
          <input
            ref={nativeCameraInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            onChange={(e) => void handleFileInputChange(e)}
            className="hidden"
            aria-label="Take credential photo with device camera"
            data-testid="credential-native-camera-input"
          />

          {view === 'choose' && (
            <div className="space-y-4">
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={(e) => void handleDrop(e)}
                className={`border-2 border-dashed rounded-xl p-6 text-center transition-colors ${
                  isDragging
                    ? 'border-[#1E3A5F] bg-[#1E3A5F]/[0.05]'
                    : 'border-slate-300 bg-slate-50/70'
                }`}
              >
                <div className="mx-auto w-11 h-11 rounded-full bg-[#1E3A5F]/10 text-[#1E3A5F] flex items-center justify-center mb-3">
                  <ScanLine className="w-5 h-5" aria-hidden="true" />
                </div>
                <p className="text-sm font-semibold text-slate-900">
                  Capture or upload your credential image
                </p>
                <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto leading-relaxed">
                  Supports ID badges, physical NFA leave cards, appointment papers, or credential slips (JPEG, PNG, WebP).
                </p>
                {usingStaticOnDeviceMode && (
                  <p className="text-[11px] text-slate-600 mt-2 max-w-sm mx-auto leading-relaxed bg-white border border-slate-200 rounded-md px-2.5 py-1.5">
                    On-device scan mode is active on this host (works best on printed text; handwritten cards work best on the live published server).
                  </p>
                )}

                <div className="mt-4 flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => void startCamera(facingMode)}
                    disabled={isScanning}
                    data-testid="credential-open-camera-button"
                    className="min-h-[42px] inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#1E3A5F] rounded-lg hover:bg-[#294973] active:bg-[#162D4A] disabled:opacity-60 transition-colors cursor-pointer"
                  >
                    <Camera className="w-4 h-4" aria-hidden="true" />
                    <span>Capture with Camera</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={isScanning}
                    data-testid="credential-upload-button"
                    className="min-h-[42px] inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-[#1E3A5F] bg-white border border-slate-300 rounded-lg hover:bg-slate-100 hover:border-slate-400 disabled:opacity-60 transition-colors cursor-pointer"
                  >
                    <Upload className="w-4 h-4" aria-hidden="true" />
                    <span>Upload Image</span>
                  </button>
                </div>

                <div className="mt-4 pt-3.5 border-t border-slate-200/90">
                  <button
                    type="button"
                    onClick={() => void startPhoneSession()}
                    disabled={isScanning}
                    data-testid="credential-phone-scan-button"
                    className="w-full sm:w-auto min-h-[40px] inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-[#1E3A5F] bg-[#1E3A5F]/[0.07] border border-[#1E3A5F]/20 rounded-lg hover:bg-[#1E3A5F]/[0.13] hover:border-[#1E3A5F]/35 disabled:opacity-60 transition-colors cursor-pointer"
                  >
                    <Smartphone className="w-4 h-4" aria-hidden="true" />
                    <span>Scan with Phone</span>
                  </button>
                  <p className="text-[11px] text-slate-500 mt-1.5">
                    Scan a QR code with your smartphone to capture the photo and auto-fill here.
                  </p>
                </div>

                {error && error.toLowerCase().includes('camera') && (
                  <div className="mt-2.5">
                    <button
                      type="button"
                      onClick={() => nativeCameraInputRef.current?.click()}
                      disabled={isScanning}
                      data-testid="credential-native-camera-button"
                      className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
                    >
                      <Camera className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Use Phone Camera App</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {view === 'phone' && (
            <div data-testid="credential-phone-scan-view" className="space-y-4">
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-5 text-center space-y-3.5">
                {isCreatingSession ? (
                  <div className="py-12 flex flex-col items-center justify-center gap-2">
                    <Loader2 className="w-6 h-6 animate-spin text-[#1E3A5F]" aria-hidden="true" />
                    <p className="text-xs font-semibold text-slate-700">Generating QR code...</p>
                  </div>
                ) : isReceivingRemote ? (
                  <div className="py-12 flex flex-col items-center justify-center gap-2">
                    <Loader2 className="w-6 h-6 animate-spin text-emerald-700" aria-hidden="true" />
                    <p className="text-xs font-semibold text-emerald-800">
                      Received from your phone. Filling in details...
                    </p>
                  </div>
                ) : qrDataUrl && remoteSession ? (
                  <>
                    <div className="relative inline-flex items-center justify-center p-2.5 bg-white border border-slate-200 rounded-xl shadow-xs">
                      <img
                        src={qrDataUrl}
                        alt="QR code to scan credentials with your phone"
                        width={200}
                        height={200}
                        data-testid="remote-scan-qr-image"
                        className={`block w-[200px] h-[200px] ${
                          isSessionExpired ? 'opacity-20 blur-[2px]' : ''
                        }`}
                      />
                      {isSessionExpired && (
                        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-3">
                          <span className="text-xs font-semibold text-slate-900 bg-white/95 px-2.5 py-1 rounded border border-slate-200">
                            QR Code Expired
                          </span>
                          <button
                            type="button"
                            onClick={() => void startPhoneSession()}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#1E3A5F] rounded-md hover:bg-[#294973] cursor-pointer"
                          >
                            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>New QR Code</span>
                          </button>
                        </div>
                      )}
                    </div>

                    <div className="space-y-1">
                      <p
                        data-testid="remote-scan-countdown"
                        className={`text-xs font-semibold ${
                          isSessionExpired ? 'text-amber-700' : 'text-[#1E3A5F]'
                        }`}
                      >
                        {isSessionExpired
                          ? 'This QR code has expired. Generate a new one below.'
                          : `Waiting for your phone · Expires in ${formatCountdown(remainingMs)}`}
                      </p>
                      <p className="text-xs text-slate-600 max-w-sm mx-auto leading-relaxed">
                        1. Scan with your phone camera · 2. Take or upload a photo · 3. Tap{' '}
                        <span className="font-semibold text-slate-800">Send to Computer</span>.
                      </p>
                    </div>

                    {!isSessionExpired && (
                      <div className="flex items-center gap-2 max-w-sm mx-auto pt-1">
                        <input
                          type="text"
                          readOnly
                          value={remoteSession.url}
                          onFocus={(e) => e.currentTarget.select()}
                          aria-label="Phone scan link"
                          data-testid="remote-scan-url-input"
                          className="flex-1 min-w-0 h-9 px-2.5 text-[11px] font-mono text-slate-600 bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#1E3A5F]"
                        />
                        <button
                          type="button"
                          onClick={() => void handleCopyRemoteLink()}
                          data-testid="remote-scan-copy-link"
                          className="h-9 inline-flex items-center gap-1.5 px-3 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-100 shrink-0 cursor-pointer"
                        >
                          {hasCopiedLink ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
                              <span className="text-emerald-700">Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Copy Link</span>
                            </>
                          )}
                        </button>
                      </div>
                    )}

                    <div className="space-y-1 text-[11px] text-slate-500 pt-1">
                      {target === 'admin-auth' && (
                        <p className="text-slate-600 font-medium">
                          For security, passwords are not sent from your phone—email and name only.
                        </p>
                      )}
                      {isPrivateHost && (
                        <p className="text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-2.5 py-1.5">
                          A separate phone needs your public published or GitHub Pages link (or copy
                          the link above into another tab on this device to test).
                        </p>
                      )}
                      <p>Single-use · No phone sign-in needed · Photos are not saved.</p>
                    </div>
                  </>
                ) : (
                  <div className="py-8 space-y-2">
                    <p className="text-xs text-slate-600">
                      Unable to display a QR code right now.
                    </p>
                    <button
                      type="button"
                      onClick={() => void startPhoneSession()}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#1E3A5F] rounded-md hover:bg-[#294973] cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Try Again</span>
                    </button>
                  </div>
                )}
              </div>

              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  disabled={isReceivingRemote}
                  onClick={() => {
                    scanRequestIdRef.current += 1;
                    cleanupRemoteSession(true);
                    setRemoteSession(null);
                    setQrDataUrl(null);
                    setError(null);
                    setView('choose');
                  }}
                  className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-100 disabled:opacity-50 transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Back</span>
                </button>

                <button
                  type="button"
                  disabled={isCreatingSession || isReceivingRemote}
                  onClick={() => void startPhoneSession()}
                  className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-100 disabled:opacity-50 transition-colors cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>New QR Code</span>
                </button>
              </div>
            </div>
          )}

          {view === 'camera' && (
            <div className="space-y-3.5">
              <div className="relative rounded-xl overflow-hidden bg-slate-950 aspect-video flex items-center justify-center border border-slate-300">
                <video
                  ref={videoRef}
                  playsInline
                  muted
                  autoPlay
                  className="w-full h-full object-cover"
                />
                {isStartingCamera && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-950/75 text-white text-xs">
                    <Loader2 className="w-6 h-6 animate-spin" aria-hidden="true" />
                    <span>Starting camera...</span>
                  </div>
                )}
                {!isStartingCamera && (
                  <div className="pointer-events-none absolute inset-4 border-2 border-white/50 rounded-lg" />
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    stopCameraStream();
                    setView('choose');
                  }}
                  disabled={isScanning}
                  className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-100 transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Back</span>
                </button>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleFlipCamera}
                    disabled={isStartingCamera || isScanning}
                    className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-100 disabled:opacity-50 transition-colors cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Switch Camera</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleCaptureCameraFrame()}
                    disabled={isStartingCamera || isScanning}
                    data-testid="credential-capture-frame-button"
                    className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#1E3A5F] rounded-md hover:bg-[#294973] disabled:opacity-50 transition-colors cursor-pointer"
                  >
                    <Camera className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Capture &amp; Scan</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {view === 'preview' && (
            <div className="space-y-4">
              {previewUrl && (
                <div className="relative rounded-xl overflow-hidden border border-slate-200 bg-slate-100 max-h-72 flex items-center justify-center">
                  <img
                    src={previewUrl}
                    alt="Captured credential preview"
                    className="max-h-72 w-auto object-contain"
                  />
                  {isScanning && (
                    <div className="absolute inset-0 bg-slate-900/60 flex flex-col items-center justify-center gap-1.5 px-4 text-center text-white">
                      <Loader2 className="w-6 h-6 animate-spin" aria-hidden="true" />
                      <span
                        data-testid="credential-scan-status"
                        className="text-xs font-semibold tracking-wide"
                      >
                        {scanStatus}
                      </span>
                      <span className="text-[11px] text-white/80">
                        This usually takes a few seconds (longer on the first on-device scan).
                      </span>
                    </div>
                  )}
                </div>
              )}

              {!isScanning && (
                <div className="flex flex-wrap items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      lastPreparedRef.current = null;
                      setPreviewUrl(null);
                      setError(null);
                      setView('choose');
                    }}
                    className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-100 transition-colors cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Try Another Image</span>
                  </button>
                  {lastPreparedRef.current && (
                    <button
                      type="button"
                      onClick={() => {
                        if (lastPreparedRef.current) {
                          void runScan(lastPreparedRef.current);
                        }
                      }}
                      data-testid="credential-retry-scan-button"
                      className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#1E3A5F] rounded-md hover:bg-[#294973] transition-colors cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Retry Scan</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
