import { useCallback, useEffect, useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import {
  AlertCircle,
  Camera,
  Loader2,
  RefreshCw,
  RotateCcw,
  ScanLine,
  Upload,
  X,
} from 'lucide-react';
import type { ScanTargetMode, ScannedCredentialFields } from '../utils/credentialScanner';
import {
  captureVideoFrameToDataUrl,
  isStaticHostWithoutApi,
  prepareCredentialScanImage,
  scanCredentialsFromImage,
  type PreparedScanImage,
} from '../utils/clientCredentialScanner';

interface CredentialScannerModalProps {
  isOpen: boolean;
  target: ScanTargetMode;
  title?: string;
  subtitle?: string;
  onClose: () => void;
  onDetected: (credentials: ScannedCredentialFields, detectedCount: number) => void | Promise<void>;
}

type CaptureView = 'choose' | 'camera' | 'preview';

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
  const usingStaticOnDeviceMode = isStaticHostWithoutApi();

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const nativeCameraInputRef = useRef<HTMLInputElement | null>(null);
  const lastPreparedRef = useRef<PreparedScanImage | null>(null);
  const scanRequestIdRef = useRef(0);
  const isOpenRef = useRef(isOpen);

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

  useEffect(() => {
    isOpenRef.current = isOpen;
    if (!isOpen) {
      stopCameraStream();
      return;
    }
    scanRequestIdRef.current += 1;
    lastPreparedRef.current = null;
    setView('choose');
    setIsStartingCamera(false);
    setIsScanning(false);
    setIsDragging(false);
    setPreviewUrl(null);
    setScanStatus('Reading credentials from photo...');
    setError(null);

    return () => {
      isOpenRef.current = false;
      stopCameraStream();
    };
  }, [isOpen, stopCameraStream]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isScanning) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isScanning, onClose]);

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
        if (e.target === e.currentTarget && !isScanning) {
          stopCameraStream();
          onClose();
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
            onClick={() => {
              stopCameraStream();
              onClose();
            }}
            disabled={isScanning}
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
