import { useCallback, useEffect, useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import {
  AlertCircle,
  Camera,
  CreditCard,
  Loader2,
  QrCode,
  RefreshCw,
  RotateCcw,
  ScanLine,
  Upload,
  X,
} from 'lucide-react';
import type { ScanTargetMode, ScannedCredentialFields } from '../utils/credentialScanner';
import { computeViewfinderCropRect, type VideoCropRect } from '../utils/cameraCrop';
import {
  captureVideoFrameToDataUrl,
  isStaticHostWithoutApi,
  prepareCredentialScanImage,
  scanCredentialsFromImage,
  type PreparedScanImage,
} from '../utils/clientCredentialScanner';
import { decodeQrFromCanvasSource, decodeQrFromImageDataUrl } from '../utils/qrCodeScanner';
import {
  dispatchOpenEmployeeQr,
  looksLikeEmployeeQrText,
  parseEmployeeQrPayload,
} from '../utils/employeeQrCode';
import { looksLikePairingQrText } from '../utils/remoteScanSession';

interface CredentialScannerModalProps {
  isOpen: boolean;
  target: ScanTargetMode;
  title?: string;
  subtitle?: string;
  initialCameraMode?: 'card' | 'qr';
  autoStartCamera?: boolean;
  onClose: () => void;
  onDetected: (credentials: ScannedCredentialFields, detectedCount: number) => void | Promise<void>;
}

type CaptureView = 'choose' | 'camera' | 'preview';
type CameraMode = 'card' | 'qr';
type ScanSourceMode = CameraMode | 'upload';

const UNRECOGNIZED_QR_MESSAGE =
  "That QR code isn't a valid Employee QR code for this app. Please scan an employee's leave card QR code.";

export function CredentialScannerModal({
  isOpen,
  target,
  title = 'Scan Credentials from Image',
  subtitle = 'Capture a photo with your camera or upload an image to automatically fill in matching details.',
  initialCameraMode = 'card',
  autoStartCamera = false,
  onClose,
  onDetected,
}: CredentialScannerModalProps) {
  const [view, setView] = useState<CaptureView>('choose');
  const [cameraMode, setCameraMode] = useState<CameraMode>(initialCameraMode);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [isStartingCamera, setIsStartingCamera] = useState(false);
  const [isScanning, setIsScanning] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [scanStatus, setScanStatus] = useState<string>('Reading credentials from photo...');
  const [error, setError] = useState<string | null>(null);
  const usingStaticOnDeviceMode = isStaticHostWithoutApi();

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const videoContainerRef = useRef<HTMLDivElement | null>(null);
  const guideFrameRef = useRef<HTMLDivElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const nativeCameraInputRef = useRef<HTMLInputElement | null>(null);
  const lastPreparedRef = useRef<PreparedScanImage | null>(null);
  const lastSourceModeRef = useRef<ScanSourceMode>('upload');
  const scanRequestIdRef = useRef(0);
  const isOpenRef = useRef(isOpen);
  const hasDispatchedQrRef = useRef(false);
  const hasAutoStartedRef = useRef(false);
  const facingModeRef = useRef(facingMode);
  facingModeRef.current = facingMode;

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

  const handleCloseModal = useCallback(() => {
    scanRequestIdRef.current += 1;
    stopCameraStream();
    onClose();
  }, [onClose, stopCameraStream]);

  useEffect(() => {
    isOpenRef.current = isOpen;
    if (!isOpen) {
      stopCameraStream();
      return;
    }
    scanRequestIdRef.current += 1;
    lastPreparedRef.current = null;
    lastSourceModeRef.current = 'upload';
    hasDispatchedQrRef.current = false;
    hasAutoStartedRef.current = false;
    setView('choose');
    setCameraMode(initialCameraMode);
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
  }, [initialCameraMode, isOpen, stopCameraStream]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isScanning) {
        handleCloseModal();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleCloseModal, isOpen, isScanning]);

  const openDetectedEmployeeQr = useCallback(
    (employeeId: string) => {
      if (hasDispatchedQrRef.current) return;
      hasDispatchedQrRef.current = true;
      handleCloseModal();
      dispatchOpenEmployeeQr(employeeId);
    },
    [handleCloseModal],
  );

  const getActiveViewfinderCrop = useCallback((paddingRatio: number): VideoCropRect | undefined => {
    const video = videoRef.current;
    const container = videoContainerRef.current;
    const guide = guideFrameRef.current;
    if (!video || !video.videoWidth || !video.videoHeight || !container || !guide) {
      return undefined;
    }
    const containerRect = container.getBoundingClientRect();
    const guideRect = guide.getBoundingClientRect();
    if (containerRect.width <= 0 || containerRect.height <= 0) {
      return undefined;
    }
    return computeViewfinderCropRect({
      videoWidth: video.videoWidth,
      videoHeight: video.videoHeight,
      containerWidth: containerRect.width,
      containerHeight: containerRect.height,
      frameLeft: guideRect.left - containerRect.left,
      frameTop: guideRect.top - containerRect.top,
      frameWidth: guideRect.width,
      frameHeight: guideRect.height,
      paddingRatio,
    });
  }, []);

  const startCamera = useCallback(
    async (preferredFacing: 'environment' | 'user', nextMode?: CameraMode) => {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setError('Live camera access is unavailable in this browser. Please upload an image instead.');
        return;
      }

      if (nextMode) {
        setCameraMode(nextMode);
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

  // Ensure the stream attaches cleanly even when getUserMedia resolves before the <video> ref commits.
  useEffect(() => {
    if (!isOpen || view !== 'camera' || !streamRef.current || !videoRef.current) return;
    if (videoRef.current.srcObject !== streamRef.current) {
      videoRef.current.srcObject = streamRef.current;
      void videoRef.current.play().catch(() => {
        // Autoplay promise can resolve cleanly via attributes
      });
    }
  }, [isOpen, isStartingCamera, view]);

  useEffect(() => {
    if (!isOpen || !autoStartCamera || hasAutoStartedRef.current) return;
    hasAutoStartedRef.current = true;
    void startCamera(facingModeRef.current, initialCameraMode);
  }, [autoStartCamera, initialCameraMode, isOpen, startCamera]);

  // Continuously scan the centered viewfinder for a valid Employee or pairing QR code while the camera is open.
  useEffect(() => {
    if (!isOpen || view !== 'camera' || isStartingCamera || isScanning) {
      return;
    }
    let cancelled = false;
    let timerId: number | null = null;
    const scratchCanvas = document.createElement('canvas');
    const intervalMs = cameraMode === 'qr' ? 240 : 480;

    const tick = async () => {
      if (cancelled || hasDispatchedQrRef.current) return;
      const video = videoRef.current;
      if (video && video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0) {
        const crop = getActiveViewfinderCrop(cameraMode === 'qr' ? 0.14 : 0.08) ?? {
          sx: 0,
          sy: 0,
          sw: video.videoWidth,
          sh: video.videoHeight,
        };
        try {
          const detected = await decodeQrFromCanvasSource(video, crop, {
            maxDim: cameraMode === 'qr' ? 560 : 480,
            attemptBoth: false,
            reuseCanvas: scratchCanvas,
          });
          if (!cancelled && detected) {
            const employeeId = parseEmployeeQrPayload(detected.data, window.location.origin);
            if (employeeId) {
              openDetectedEmployeeQr(employeeId);
              return;
            }
          }
        } catch {
          // Ignore transient frame decoding errors while focusing
        }
      }
      if (!cancelled && !hasDispatchedQrRef.current) {
        timerId = window.setTimeout(() => void tick(), intervalMs);
      }
    };

    timerId = window.setTimeout(() => void tick(), 200);
    return () => {
      cancelled = true;
      if (timerId !== null) {
        window.clearTimeout(timerId);
      }
    };
  }, [
    cameraMode,
    getActiveViewfinderCrop,
    isOpen,
    isScanning,
    isStartingCamera,
    openDetectedEmployeeQr,
    view,
  ]);

  const runScan = useCallback(
    async (prepared: PreparedScanImage, sourceMode: ScanSourceMode = 'upload') => {
      const requestId = ++scanRequestIdRef.current;
      lastPreparedRef.current = prepared;
      lastSourceModeRef.current = sourceMode;
      stopCameraStream();
      setPreviewUrl(prepared.imageDataUrl);
      setView('preview');
      setError(null);
      setScanStatus(
        sourceMode === 'qr'
          ? 'Checking QR code...'
          : usingStaticOnDeviceMode
            ? 'Using on-device text scanner...'
            : 'Reading credentials from photo...',
      );
      setIsScanning(true);

      try {
        // Check locally for a QR code first so pairing QR images connect right away
        // without sending the photo or session token to the credential scanner API.
        const detectedQr = await decodeQrFromImageDataUrl(prepared.imageDataUrl).catch(() => null);
        if (!isOpenRef.current || scanRequestIdRef.current !== requestId) {
          return;
        }
        if (detectedQr) {
          const currentOrigin =
            typeof window !== 'undefined' ? window.location.origin : undefined;
          const employeeId = parseEmployeeQrPayload(detectedQr.data, currentOrigin);
          if (employeeId) {
            setIsScanning(false);
            openDetectedEmployeeQr(employeeId);
            return;
          }
          if (
            sourceMode === 'qr' ||
            looksLikeEmployeeQrText(detectedQr.data) ||
            looksLikePairingQrText(detectedQr.data) ||
            detectedQr.coverage >= 0.18
          ) {
            setError(UNRECOGNIZED_QR_MESSAGE);
            return;
          }
        }

        if (sourceMode === 'qr') {
          setError(
            "No QR code was detected inside the square. Hold the phone steady so the entire QR code fits inside the box, or tap 'ID / Card' to scan an ID.",
          );
          return;
        }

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
            detectedQr
              ? UNRECOGNIZED_QR_MESSAGE
              : result.source === 'browser-ocr'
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
    [
      onClose,
      onDetected,
      openDetectedEmployeeQr,
      stopCameraStream,
      target,
      usingStaticOnDeviceMode,
    ],
  );

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    setIsScanning(true);
    try {
      const prepared = await prepareCredentialScanImage(file);
      await runScan(prepared, 'upload');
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
      const crop = getActiveViewfinderCrop(cameraMode === 'qr' ? 0.06 : 0.02);
      const captured = captureVideoFrameToDataUrl(videoRef.current, crop);
      await runScan(captured, cameraMode);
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
                    onClick={() => void startCamera(facingMode, 'card')}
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
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center">
                    <button
                      type="button"
                      onClick={() => void startCamera(facingMode, 'qr')}
                      disabled={isScanning}
                      data-testid="credential-scan-qr-button"
                      className="min-h-[40px] inline-flex items-center justify-center gap-2 px-5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 hover:border-slate-400 disabled:opacity-60 transition-colors cursor-pointer"
                    >
                      <QrCode className="w-4 h-4 text-[#1E3A5F]" aria-hidden="true" />
                      <span>Scan QR Code</span>
                    </button>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1.5 max-w-sm mx-auto leading-relaxed">
                    Use <span className="font-medium text-slate-700">Scan QR Code</span> to open an Employee QR code directly.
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



          {view === 'camera' && (
            <div className="space-y-3">
              <div
                role="tablist"
                aria-label="Camera scan mode"
                className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-slate-100 border border-slate-200"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={cameraMode === 'card'}
                  data-testid="camera-mode-card"
                  onClick={() => {
                    setCameraMode('card');
                    setError(null);
                  }}
                  className={`min-h-[36px] inline-flex items-center justify-center gap-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                    cameraMode === 'card'
                      ? 'bg-white text-[#1E3A5F] shadow-xs border border-slate-200/80'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <CreditCard className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>ID / Card</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={cameraMode === 'qr'}
                  data-testid="camera-mode-qr"
                  onClick={() => {
                    setCameraMode('qr');
                    setError(null);
                  }}
                  className={`min-h-[36px] inline-flex items-center justify-center gap-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                    cameraMode === 'qr'
                      ? 'bg-white text-[#1E3A5F] shadow-xs border border-slate-200/80'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <QrCode className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>QR Code</span>
                </button>
              </div>

              <div
                ref={videoContainerRef}
                data-testid="credential-camera-viewport"
                className="relative mx-auto w-full aspect-[4/5] sm:aspect-[4/3] max-h-[54vh] rounded-xl overflow-hidden bg-slate-950 flex items-center justify-center border border-slate-300"
              >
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
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center pb-8">
                    <div
                      ref={guideFrameRef}
                      data-testid="credential-camera-guide"
                      data-mode={cameraMode}
                      className={`relative border border-white/55 shadow-[0_0_0_9999px_rgba(15,23,42,0.62)] transition-[width,height,border-radius] duration-150 ${
                        cameraMode === 'qr'
                          ? 'w-[62%] max-w-[232px] aspect-square rounded-2xl'
                          : 'w-[88%] max-w-[380px] aspect-[1.58/1] max-h-[68%] rounded-xl'
                      }`}
                    >
                      <span className="absolute -top-0.5 -left-0.5 w-6 h-6 border-t-[3px] border-l-[3px] border-white rounded-tl-xl" />
                      <span className="absolute -top-0.5 -right-0.5 w-6 h-6 border-t-[3px] border-r-[3px] border-white rounded-tr-xl" />
                      <span className="absolute -bottom-0.5 -left-0.5 w-6 h-6 border-b-[3px] border-l-[3px] border-white rounded-bl-xl" />
                      <span className="absolute -bottom-0.5 -right-0.5 w-6 h-6 border-b-[3px] border-r-[3px] border-white rounded-br-xl" />
                    </div>
                    <p className="absolute bottom-3 inset-x-3 text-center">
                      <span className="inline-block px-3 py-1 rounded-md bg-slate-950/80 text-[11px] font-medium text-white/95">
                        {cameraMode === 'qr'
                          ? 'Center the QR code in the square — scans automatically'
                          : 'Fit the ID or card inside the box — only this area is captured'}
                      </span>
                    </p>
                  </div>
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
                    <span>Flip</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleCaptureCameraFrame()}
                    disabled={isStartingCamera || isScanning}
                    data-testid="credential-capture-frame-button"
                    className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#1E3A5F] rounded-md hover:bg-[#294973] disabled:opacity-50 transition-colors cursor-pointer"
                  >
                    <Camera className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{cameraMode === 'qr' ? 'Scan QR Now' : 'Capture & Scan'}</span>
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
                          void runScan(lastPreparedRef.current, lastSourceModeRef.current);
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
