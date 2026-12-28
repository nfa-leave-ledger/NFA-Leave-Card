import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
} from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Info,
  Loader2,
  Lock,
  Maximize2,
  Plus,
  RefreshCw,
  RotateCcw,
  RotateCw,
  ScanLine,
  Sparkles,
  SwitchCamera,
  Trash2,
  Upload,
  X,
  Zap,
  ZapOff,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  Employee,
  EmployeeSectionCode,
  PositionHistoryEntry,
} from '../types/leave';
import { computeViewfinderCropRect } from '../utils/cameraCrop';
import {
  assessLeaveCardDataUrlQuality,
  captureFullLeaveCardFromTrackOrVideo,
  enhanceLeaveCardDataUrl,
  isStaticHostWithoutApi,
  prepareLeaveCardScanImage,
  rotateImageDataUrl90,
  scanLeaveCardPageFromImage,
  type PreparedScanImage,
} from '../utils/clientCredentialScanner';
import type { LedgerImageQualityReport } from '../utils/ledgerImageEnhance';
import type { EntryInputPayload, LeaveCardImportProgress } from '../utils/firestorePayloads';
import {
  formatLeaveBalance,
  parseLeaveInput,
  summarizeLeaveBalances,
} from '../utils/leaveCalculator';
import {
  MAX_SCANNED_PAGES,
  MAX_SCAN_NUMERIC_VALUE,
  checkScannedEmployeeMatchTarget,
  deriveScannedPagePositionEntry,
  extractValidYear,
  findMatchingEmployeeForScan,
  formatNonDeductibleBadgeLabel,
  mergeScannedLeaveCardPages,
  parseHandwrittenLeaveNumber,
  parseSignedHandwrittenBalance,
  reconcileScannedLeaveRows,
  replaceScannedPageRows,
  validateLeaveCardImport,
  type FullCardImportMode,
  type ReconciledScannedRow,
  type ScannedLeaveCardPageResult,
  type ScannedLeaveCardRow,
} from '../utils/leaveCardScanner';
import {
  arePositionsEquivalent,
  buildSeededPositionHistory,
  formatPositionHistoryEntryLabel,
  mergePositionHistory,
  sanitizePositionHistory,
} from '../utils/positionHistory';
import { resolvePreservedCardNumber } from '../utils/rosterSync';
import { NFA_SECTIONS } from '../utils/sections';
import {
  buildSeededNameHistory,
  mergeNameHistory,
  sanitizeNameHistory,
} from '../utils/nameHistory';
import type { NameHistoryEntry } from '../types/leave';
import { PositionHistoryEditor } from './PositionHistoryEditor';

export interface FullLeaveCardImportPayload {
  mode: FullCardImportMode;
  targetEmployeeId: string;
  updateExistingHeader: boolean;
  applyPositionUpdate?: boolean;
  headerData: {
    cardNumber: string;
    name: string;
    nameHistory?: NameHistoryEntry[];
    employeeEmail: string;
    position: string;
    positionHistory?: PositionHistoryEntry[];
    employmentStatus: string;
    civilStatus: string;
    entranceToDuty: string;
    directorateOffice: string;
    section: EmployeeSectionCode;
    initialVlBalance: number;
    initialSlBalance: number;
  };
  openingVlBalance: number;
  openingSlBalance: number;
  entries: EntryInputPayload[];
}

interface FullLeaveCardScannerModalProps {
  isOpen: boolean;
  employees: Employee[];
  initialTargetEmployee?: Employee | null;
  nextCardNumber: string;
  getIdToken: () => Promise<string>;
  onClose: () => void;
  onImport: (
    payload: FullLeaveCardImportPayload,
    onProgress?: (progress: LeaveCardImportProgress) => void,
  ) => Promise<void>;
}

type ModalStage = 'queue' | 'scanning' | 'review';
type PageScanStatus = 'pending' | 'scanning' | 'done' | 'error';

interface QueuedCardPage {
  id: string;
  label: string;
  imageDataUrl: string;
  originalImageDataUrl?: string;
  isEnhanced?: boolean;
  quality?: LedgerImageQualityReport | null;
  mimeType: PreparedScanImage['mimeType'];
  status: PageScanStatus;
  result: ScannedLeaveCardPageResult | null;
  error: string;
}

interface HeaderFormState {
  name: string;
  cardNumber: string;
  position: string;
  employmentStatus: string;
  civilStatus: string;
  entranceToDuty: string;
  directorateOffice: string;
  section: EmployeeSectionCode;
}

const ZOOM_LEVELS = [
  { label: '100%', className: 'w-full' },
  { label: '130%', className: 'w-[130%] max-w-none' },
  { label: '165%', className: 'w-[165%] max-w-none' },
  { label: '205%', className: 'w-[205%] max-w-none' },
  { label: '250%', className: 'w-[250%] max-w-none' },
] as const;

const EMPLOYMENT_STATUS_OPTIONS = ['Permanent', 'Temporary', 'Casual', 'Job Order'] as const;
const CIVIL_STATUS_OPTIONS = ['Single', 'Married', 'Widowed', 'Separated'] as const;

function createEmptyHeaderForm(defaultCardNumber = ''): HeaderFormState {
  return {
    name: '',
    cardNumber: defaultCardNumber,
    position: '',
    employmentStatus: '',
    civilStatus: '',
    entranceToDuty: '',
    directorateOffice: '',
    section: '',
  };
}

function formatEditableNumber(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '';
  return Number(value.toFixed(3)).toString();
}

function createClientPageId(): string {
  return `pg-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function createManualRowId(): string {
  return `scan-manual-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function parseOpeningBalance(raw: string): number {
  const parsed = parseLeaveInput(raw);
  if (!Number.isFinite(parsed) || parsed < 0) return 0;
  return Math.min(MAX_SCAN_NUMERIC_VALUE, parsed);
}


export function FullLeaveCardScannerModal({
  isOpen,
  employees,
  initialTargetEmployee = null,
  nextCardNumber,
  getIdToken,
  onClose,
  onImport,
}: FullLeaveCardScannerModalProps) {
  const [stage, setStage] = useState<ModalStage>('queue');
  const [pages, setPages] = useState<QueuedCardPage[]>([]);
  const [queueError, setQueueError] = useState<string | null>(null);
  const [isPreparingFiles, setIsPreparingFiles] = useState(false);
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const [rotatingPageId, setRotatingPageId] = useState<string | null>(null);

  // Inline camera capture sub-view
  const [isCameraOpen, setIsCameraOpen] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [isStartingCamera, setIsStartingCamera] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [lastCapturedFlash, setLastCapturedFlash] = useState<string | null>(null);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchEnabled, setTorchEnabled] = useState(false);
  const [captureFullFrame, setCaptureFullFrame] = useState(true);
  const [autoEnhanceCapture, setAutoEnhanceCapture] = useState(true);
  const [isCapturingFrame, setIsCapturingFrame] = useState(false);
  const [enhancingPageId, setEnhancingPageId] = useState<string | null>(null);
  const [focusPoint, setFocusPoint] = useState<{ x: number; y: number } | null>(null);

  // Scanning state
  const [isScanning, setIsScanning] = useState(false);
  const [scanStatusNote, setScanStatusNote] = useState('');
  const [scanGlobalError, setScanGlobalError] = useState<string | null>(null);
  const scanAbortRef = useRef<AbortController | null>(null);

  // Review state
  const [mode, setMode] = useState<FullCardImportMode>('create');
  const [targetEmployeeId, setTargetEmployeeId] = useState('');
  const [updateExistingHeader, setUpdateExistingHeader] = useState(false);
  const [applyPositionUpdate, setApplyPositionUpdate] = useState(false);
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [hasScannedHeader, setHasScannedHeader] = useState(false);
  const [headerForm, setHeaderForm] = useState<HeaderFormState>(() =>
    createEmptyHeaderForm(nextCardNumber),
  );
  const [nameHistory, setNameHistory] = useState<NameHistoryEntry[]>([]);
  const [scannedPositionHistory, setScannedPositionHistory] = useState<PositionHistoryEntry[]>([]);
  const [positionHistory, setPositionHistory] = useState<PositionHistoryEntry[]>([]);
  const [isEditingPositionHistory, setIsEditingPositionHistory] = useState(false);
  const [isHeaderExpanded, setIsHeaderExpanded] = useState(true);
  const [openingVlStr, setOpeningVlStr] = useState('0');
  const [openingSlStr, setOpeningSlStr] = useState('0');
  const [rows, setRows] = useState<ScannedLeaveCardRow[]>([]);
  const [mergeWarnings, setMergeWarnings] = useState<string[]>([]);
  const [showNotices, setShowNotices] = useState(false);
  const [showExtraCols, setShowExtraCols] = useState(false);
  const [rowFilter, setRowFilter] = useState<'all' | 'attention'>('all');
  const [activePhotoPageNumber, setActivePhotoPageNumber] = useState(1);
  const [zoomIndex, setZoomIndex] = useState(0);
  const [mobileReviewTab, setMobileReviewTab] = useState<'rows' | 'photo'>('rows');
  const [activeRowId, setActiveRowId] = useState<string | null>(null);
  const [validationErrors, setValidationErrors] = useState<string[]>([]);
  const [missingNameError, setMissingNameError] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [isImporting, setIsImporting] = useState(false);
  const [importProgress, setImportProgress] = useState<LeaveCardImportProgress | null>(null);
  const [isImportSlow, setIsImportSlow] = useState(false);
  const [rescanningPageNumber, setRescanningPageNumber] = useState<number | null>(null);
  const [rescanError, setRescanError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraFallbackInputRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const videoContainerRef = useRef<HTMLDivElement | null>(null);
  const guideFrameRef = useRef<HTMLDivElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const wasOpenRef = useRef(false);

  const staticHostBlocked = isStaticHostWithoutApi();

  useEffect(() => {
    if (!isImporting) {
      setIsImportSlow(false);
      return;
    }
    const timer = window.setTimeout(() => setIsImportSlow(true), 8_000);
    return () => window.clearTimeout(timer);
  }, [isImporting]);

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
    setCameraReady(false);
    setIsStartingCamera(false);
    setTorchSupported(false);
    setTorchEnabled(false);
    setFocusPoint(null);
  }, []);

  // Reset modal cleanly each time it transitions from closed to open
  useEffect(() => {
    if (!isOpen) {
      if (wasOpenRef.current) {
        scanAbortRef.current?.abort();
        scanAbortRef.current = null;
        stopCameraStream();
      }
      wasOpenRef.current = false;
      return;
    }
    if (wasOpenRef.current) return;
    wasOpenRef.current = true;

    setStage('queue');
    setPages([]);
    setQueueError(null);
    setIsPreparingFiles(false);
    setIsDraggingOver(false);
    setRotatingPageId(null);
    setIsCameraOpen(false);
    setCameraError(null);
    setFacingMode('environment');
    setLastCapturedFlash(null);
    setIsScanning(false);
    setScanStatusNote('');
    setScanGlobalError(null);
    setMode(
      initialTargetEmployee
        ? initialTargetEmployee.entries.length > 0
          ? 'append'
          : 'replace'
        : 'create',
    );
    setTargetEmployeeId(initialTargetEmployee?.id ?? '');
    setUpdateExistingHeader(false);
    setApplyPositionUpdate(false);
    setConfirmReplace(false);
    setHasScannedHeader(false);
    setHeaderForm(createEmptyHeaderForm(nextCardNumber));
    setScannedPositionHistory([]);
    setPositionHistory([]);
    setIsEditingPositionHistory(false);
    setIsHeaderExpanded(true);
    setOpeningVlStr('0');
    setOpeningSlStr('0');
    setRows([]);
    setMergeWarnings([]);
    setShowNotices(false);
    setShowExtraCols(false);
    setRowFilter('all');
    setActivePhotoPageNumber(1);
    setZoomIndex(0);
    setMobileReviewTab('rows');
    setActiveRowId(null);
    setValidationErrors([]);
    setMissingNameError(false);
    setImportError(null);
    setIsImporting(false);
    setRescanningPageNumber(null);
    setRescanError(null);
  }, [isOpen, initialTargetEmployee, nextCardNumber, stopCameraStream]);

  useEffect(() => {
    return () => {
      scanAbortRef.current?.abort();
      stopCameraStream();
    };
  }, [stopCameraStream]);

  // Escape key closes modal when idle
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (isCameraOpen) {
        stopCameraStream();
        setIsCameraOpen(false);
        return;
      }
      if (!isScanning && !isImporting && rescanningPageNumber === null) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isCameraOpen, isScanning, isImporting, rescanningPageNumber, onClose, stopCameraStream]);

  const startCamera = useCallback(
    async (requestedFacing: 'environment' | 'user') => {
      stopCameraStream();
      setCameraError(null);
      setIsStartingCamera(true);
      setIsCameraOpen(true);

      if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices ||
        typeof navigator.mediaDevices.getUserMedia !== 'function'
      ) {
        setIsStartingCamera(false);
        setCameraError(
          'Live camera preview is not available in this browser. Use the phone camera button or upload a photo instead.',
        );
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: requestedFacing },
            width: { ideal: 2560 },
            height: { ideal: 1920 },
          },
          audio: false,
        });
        streamRef.current = stream;

        const videoTrack = stream.getVideoTracks()[0];
        if (videoTrack) {
          const caps =
            typeof videoTrack.getCapabilities === 'function'
              ? (videoTrack.getCapabilities() as MediaTrackCapabilities & {
                  torch?: boolean;
                  focusMode?: string[];
                  exposureMode?: string[];
                })
              : undefined;
          setTorchSupported(Boolean(caps?.torch));

          const advanced: Record<string, unknown> = {};
          if (caps && Array.isArray(caps.focusMode) && caps.focusMode.includes('continuous')) {
            advanced.focusMode = 'continuous';
          }
          if (caps && Array.isArray(caps.exposureMode) && caps.exposureMode.includes('continuous')) {
            advanced.exposureMode = 'continuous';
          }
          if (Object.keys(advanced).length > 0 && typeof videoTrack.applyConstraints === 'function') {
            await videoTrack
              .applyConstraints({ advanced: [advanced] } as unknown as MediaTrackConstraints)
              .catch(() => {
                // Ignore unsupported constraint combinations on older phones
              });
          }
        }

        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play().catch(() => {
            // Autoplay promise may reject quietly if already playing
          });
        }
        setIsStartingCamera(false);
      } catch (err) {
        setIsStartingCamera(false);
        const msg = err instanceof Error ? err.message : '';
        if (msg.toLowerCase().includes('permission') || msg.toLowerCase().includes('notallowed')) {
          setCameraError(
            'Camera permission was denied. Allow camera access or tap "Use Phone Camera App" below.',
          );
        } else {
          setCameraError(
            'Could not open the camera on this device. Tap "Use Phone Camera App" or upload saved photos instead.',
          );
        }
      }
    },
    [stopCameraStream],
  );

  const handleToggleTorch = async () => {
    const videoTrack = streamRef.current?.getVideoTracks()[0];
    if (!videoTrack || !torchSupported) return;
    const next = !torchEnabled;
    try {
      await videoTrack.applyConstraints({
        advanced: [{ torch: next }],
      } as unknown as MediaTrackConstraints);
      setTorchEnabled(next);
    } catch {
      setCameraError('Flash/torch could not be toggled on this device.');
    }
  };

  const handleTapToFocus = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const xPct = Math.min(95, Math.max(5, ((e.clientX - rect.left) / rect.width) * 100));
    const yPct = Math.min(95, Math.max(5, ((e.clientY - rect.top) / rect.height) * 100));
    setFocusPoint({ x: xPct, y: yPct });
    window.setTimeout(() => setFocusPoint(null), 900);

    const videoTrack = streamRef.current?.getVideoTracks()[0];
    if (!videoTrack || typeof videoTrack.applyConstraints !== 'function') return;
    const caps =
      typeof videoTrack.getCapabilities === 'function'
        ? (videoTrack.getCapabilities() as MediaTrackCapabilities & {
            focusMode?: string[];
          })
        : undefined;
    if (caps && Array.isArray(caps.focusMode)) {
      const targetMode = caps.focusMode.includes('single-shot')
        ? 'single-shot'
        : caps.focusMode.includes('continuous')
          ? 'continuous'
          : '';
      if (targetMode) {
        void videoTrack
          .applyConstraints({
            advanced: [
              {
                focusMode: targetMode,
                pointsOfInterest: [{ x: xPct / 100, y: yPct / 100 }],
              },
            ],
          } as unknown as MediaTrackConstraints)
          .catch(() => {
            // Fall back silently if device ignores pointsOfInterest
          });
      }
    }
  };

  const handleCloseCamera = () => {
    stopCameraStream();
    setIsCameraOpen(false);
    setCameraError(null);
  };

  const handleAddFiles = async (fileList: FileList | File[]) => {
    const incoming = Array.from(fileList);
    if (incoming.length === 0) return;

    setQueueError(null);
    const remainingSlots = MAX_SCANNED_PAGES - pages.length;
    if (remainingSlots <= 0) {
      setQueueError(`You can scan up to ${MAX_SCANNED_PAGES} pages in one batch.`);
      return;
    }

    const filesToProcess = incoming.slice(0, remainingSlots);
    const skippedCount = incoming.length - filesToProcess.length;
    setIsPreparingFiles(true);

    const added: QueuedCardPage[] = [];
    const failures: string[] = [];

    for (const file of filesToProcess) {
      try {
        const prepared = await prepareLeaveCardScanImage(file);
        const pageId = createClientPageId();
        let displayDataUrl = prepared.imageDataUrl;
        let isEnhanced = false;
        if (autoEnhanceCapture) {
          try {
            const enhanced = await enhanceLeaveCardDataUrl(prepared.imageDataUrl);
            displayDataUrl = enhanced.imageDataUrl;
            isEnhanced = true;
          } catch {
            // Keep original photo if enhancement fails
          }
        }
        const quality = await assessLeaveCardDataUrlQuality(prepared.imageDataUrl);
        added.push({
          id: pageId,
          label: file.name || `Page ${pages.length + added.length + 1}`,
          imageDataUrl: displayDataUrl,
          originalImageDataUrl: prepared.imageDataUrl,
          isEnhanced,
          quality,
          mimeType: isEnhanced ? 'image/jpeg' : prepared.mimeType,
          status: 'pending',
          result: null,
          error: '',
        });
      } catch (err) {
        failures.push(err instanceof Error ? err.message : `Could not read ${file.name}.`);
      }
    }

    if (added.length > 0) {
      setPages((prev) => [...prev, ...added]);
    }

    const notices: string[] = [];
    if (skippedCount > 0) {
      notices.push(
        `Only the first ${filesToProcess.length} image${filesToProcess.length === 1 ? '' : 's'} fit the ${MAX_SCANNED_PAGES}-page limit.`,
      );
    }
    if (failures.length > 0) {
      notices.push(failures[0]);
    }
    if (notices.length > 0) {
      setQueueError(notices.join(' '));
    }

    setIsPreparingFiles(false);
  };

  const handleFileInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    if (e.target.files) {
      void handleAddFiles(e.target.files);
    }
    e.target.value = '';
  };

  const handleDropFiles = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDraggingOver(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      void handleAddFiles(e.dataTransfer.files);
    }
  };

  const handleCaptureCameraPage = async () => {
    if (!videoRef.current || isCapturingFrame) return;
    if (pages.length >= MAX_SCANNED_PAGES) {
      setCameraError(`Maximum of ${MAX_SCANNED_PAGES} pages reached.`);
      return;
    }
    setIsCapturingFrame(true);
    setCameraError(null);
    try {
      const video = videoRef.current;
      let crop;
      if (
        !captureFullFrame &&
        videoContainerRef.current &&
        guideFrameRef.current &&
        video.videoWidth > 0
      ) {
        const containerRect = videoContainerRef.current.getBoundingClientRect();
        const frameRect = guideFrameRef.current.getBoundingClientRect();
        crop = computeViewfinderCropRect({
          videoWidth: video.videoWidth,
          videoHeight: video.videoHeight,
          containerWidth: containerRect.width,
          containerHeight: containerRect.height,
          frameLeft: frameRect.left - containerRect.left,
          frameTop: frameRect.top - containerRect.top,
          frameWidth: frameRect.width,
          frameHeight: frameRect.height,
          paddingRatio: 0.08,
        });
      }
      const videoTrack = streamRef.current?.getVideoTracks()[0] ?? null;
      const captured = await captureFullLeaveCardFromTrackOrVideo({
        track: videoTrack,
        video,
        crop,
        enhance: autoEnhanceCapture,
      });
      const quality = await assessLeaveCardDataUrlQuality(captured.originalDataUrl);
      const nextNum = pages.length + 1;
      setPages((prev) => [
        ...prev,
        {
          id: createClientPageId(),
          label: `Captured Page ${nextNum}`,
          imageDataUrl: captured.imageDataUrl,
          originalImageDataUrl: captured.originalDataUrl,
          isEnhanced: autoEnhanceCapture,
          quality,
          mimeType: captured.mimeType,
          status: 'pending',
          result: null,
          error: '',
        },
      ]);
      const qualityHint =
        quality && quality.status === 'warning'
          ? ` — ${quality.issues[0].label}`
          : captured.usedHighResPhoto
            ? ' (HD Photo)'
            : '';
      setLastCapturedFlash(`Added Page ${nextNum}${qualityHint}`);
      window.setTimeout(() => setLastCapturedFlash(null), 2000);
    } catch (err) {
      setCameraError(err instanceof Error ? err.message : 'Could not capture frame.');
    } finally {
      setIsCapturingFrame(false);
    }
  };

  const handleToggleEnhancePage = async (pageId: string) => {
    const target = pages.find((p) => p.id === pageId);
    if (!target || enhancingPageId) return;
    const baseOriginal = target.originalImageDataUrl ?? target.imageDataUrl;
    if (target.isEnhanced) {
      setPages((prev) =>
        prev.map((p) =>
          p.id === pageId
            ? {
                ...p,
                imageDataUrl: baseOriginal,
                isEnhanced: false,
                status: stage === 'review' ? p.status : 'pending',
                result: stage === 'review' ? p.result : null,
                error: stage === 'review' ? p.error : '',
              }
            : p,
        ),
      );
      return;
    }

    setEnhancingPageId(pageId);
    try {
      const enhanced = await enhanceLeaveCardDataUrl(baseOriginal);
      setPages((prev) =>
        prev.map((p) =>
          p.id === pageId
            ? {
                ...p,
                imageDataUrl: enhanced.imageDataUrl,
                originalImageDataUrl: baseOriginal,
                isEnhanced: true,
                mimeType: enhanced.mimeType,
                status: stage === 'review' ? p.status : 'pending',
                result: stage === 'review' ? p.result : null,
                error: stage === 'review' ? p.error : '',
              }
            : p,
        ),
      );
    } catch (err) {
      setQueueError(err instanceof Error ? err.message : 'Could not enhance image.');
    } finally {
      setEnhancingPageId(null);
    }
  };

  const handleMovePage = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= pages.length) return;
    setPages((prev) => {
      const next = [...prev];
      const [moved] = next.splice(index, 1);
      next.splice(target, 0, moved);
      return next.map((pg) => ({ ...pg, status: 'pending', result: null, error: '' }));
    });
  };

  const handleRotatePage = async (pageId: string) => {
    const target = pages.find((p) => p.id === pageId);
    if (!target || rotatingPageId) return;
    setRotatingPageId(pageId);
    try {
      const baseOriginal = target.originalImageDataUrl ?? target.imageDataUrl;
      const rotatedOriginal = await rotateImageDataUrl90(baseOriginal);
      const nextDisplay = target.isEnhanced
        ? await enhanceLeaveCardDataUrl(rotatedOriginal.imageDataUrl)
        : rotatedOriginal;
      const quality = await assessLeaveCardDataUrlQuality(rotatedOriginal.imageDataUrl);
      setPages((prev) =>
        prev.map((p) =>
          p.id === pageId
            ? {
                ...p,
                imageDataUrl: nextDisplay.imageDataUrl,
                originalImageDataUrl: rotatedOriginal.imageDataUrl,
                quality,
                mimeType: nextDisplay.mimeType,
                status: stage === 'review' ? p.status : 'pending',
                result: stage === 'review' ? p.result : null,
                error: stage === 'review' ? p.error : '',
              }
            : p,
        ),
      );
    } catch (err) {
      setQueueError(err instanceof Error ? err.message : 'Could not rotate image.');
    } finally {
      setRotatingPageId(null);
    }
  };

  const handleRemovePage = (pageId: string) => {
    setPages((prev) => prev.filter((p) => p.id !== pageId));
  };

  const initialTargetSummary = useMemo(() => {
    if (!initialTargetEmployee) return null;
    return summarizeLeaveBalances(
      initialTargetEmployee.initialVlBalance,
      initialTargetEmployee.initialSlBalance,
      initialTargetEmployee.entries,
    );
  }, [initialTargetEmployee]);

  const enterReviewStage = useCallback(
    (completedPages: QueuedCardPage[]) => {
      const validResults = completedPages
        .map((pg) => pg.result)
        .filter((res): res is ScannedLeaveCardPageResult => res !== null);
      if (validResults.length === 0) return;

      const defaultFallbackYear =
        initialTargetEmployee && initialTargetEmployee.entries.length > 0
          ? initialTargetEmployee.entries[initialTargetEmployee.entries.length - 1].year
          : '';

      const openingOverride =
        initialTargetEmployee && initialTargetEmployee.entries.length > 0 && initialTargetSummary
          ? { vl: initialTargetSummary.vlBalance, sl: initialTargetSummary.slBalance }
          : undefined;

      const merged = mergeScannedLeaveCardPages(validResults, defaultFallbackYear, openingOverride);

      const defaultMode: FullCardImportMode = initialTargetEmployee
        ? initialTargetEmployee.entries.length > 0
          ? 'append'
          : 'replace'
        : 'create';

      setMode(defaultMode);
      setTargetEmployeeId(initialTargetEmployee?.id ?? '');
      setHasScannedHeader(merged.header.hasHeader);
      const shouldUpdateHdr = defaultMode === 'replace' && merged.header.hasHeader;
      setUpdateExistingHeader(shouldUpdateHdr);
      setConfirmReplace(false);

      const detectedNameHistory = sanitizeNameHistory(merged.nameHistory, {
        uppercaseNames: true,
      });
      if (defaultMode === 'append' && initialTargetEmployee) {
        const baseNames = buildSeededNameHistory(initialTargetEmployee);
        setNameHistory(
          mergeNameHistory(baseNames, detectedNameHistory, { uppercaseNames: true }),
        );
      } else {
        setNameHistory(detectedNameHistory);
      }

      const detectedHistory = sanitizePositionHistory(merged.positionHistory, {
        uppercasePositions: true,
      });
      setScannedPositionHistory(detectedHistory);
      if (defaultMode === 'append' && initialTargetEmployee) {
        const base = buildSeededPositionHistory(initialTargetEmployee);
        const combined = mergePositionHistory(base, detectedHistory, { uppercasePositions: true });
        const latestScanned =
          detectedHistory[detectedHistory.length - 1]?.position || merged.header.position;
        const hasPositionDiff = Boolean(
          latestScanned && !arePositionsEquivalent(initialTargetEmployee.position, latestScanned),
        );
        setPositionHistory(hasPositionDiff ? combined : base);
        setApplyPositionUpdate(hasPositionDiff);
        setIsEditingPositionHistory(false);
      } else {
        setPositionHistory(detectedHistory);
        setApplyPositionUpdate(false);
        setIsEditingPositionHistory(detectedHistory.length > 1);
      }

      setIsHeaderExpanded(
        defaultMode === 'create' || shouldUpdateHdr || (defaultMode !== 'append' && detectedHistory.length > 1),
      );

      setHeaderForm({
        name: merged.header.name || '',
        cardNumber: resolvePreservedCardNumber({
          existingCardNumber: initialTargetEmployee?.cardNumber ?? '',
          scannedCardNumber: merged.header.cardNumber,
          fallbackAlphaCard:
            defaultMode === 'create'
              ? nextCardNumber
              : (initialTargetEmployee?.cardNumber ?? ''),
        }),
        position: merged.header.position || '',
        employmentStatus: merged.header.employmentStatus || '',
        civilStatus: merged.header.civilStatus || '',
        entranceToDuty: merged.header.entranceToDuty || '',
        directorateOffice: merged.header.directorateOffice || '',
        section: merged.header.section || '',
      });

      const firstPage = validResults[0];
      const initVl = merged.header.initialVlBalance ?? 0;
      const initSl = merged.header.initialSlBalance ?? 0;
      setOpeningVlStr(formatEditableNumber(initVl) || '0');
      setOpeningSlStr(formatEditableNumber(initSl) || '0');
      setRows(merged.rows);
      setMergeWarnings(merged.warnings);
      setShowNotices(false);
      setShowExtraCols(
        merged.rows.some((r) => Boolean(r.vlWopay || r.vlRemarks || r.slWopay || r.slRemarks)),
      );
      setRowFilter('all');
      setActivePhotoPageNumber(firstPage?.pageNumber ?? 1);
      setZoomIndex(0);
      setMobileReviewTab('rows');
      setActiveRowId(null);
      setValidationErrors([]);
      setMissingNameError(false);
      setImportError(null);
      setRescanningPageNumber(null);
      setRescanError(null);
      setStage('review');
    },
    [initialTargetEmployee, initialTargetSummary, nextCardNumber],
  );

  const runScanLoop = async (onlyFailed: boolean) => {
    if (pages.length === 0 || isScanning) return;
    if (staticHostBlocked) {
      setQueueError(
        'Full leave card scanning requires the live published app server. Open the live published app link to scan handwritten leave cards.',
      );
      return;
    }

    stopCameraStream();
    setIsCameraOpen(false);
    setStage('scanning');
    setIsScanning(true);
    setScanGlobalError(null);
    setScanStatusNote('Verifying administrator session...');

    const controller = new AbortController();
    scanAbortRef.current = controller;

    let idToken = '';
    try {
      idToken = await getIdToken();
      if (!idToken.trim()) {
        throw new Error('Could not read your sign-in token. Please sign in again.');
      }
    } catch (err) {
      setIsScanning(false);
      setScanGlobalError(
        err instanceof Error ? err.message : 'Unable to verify administrator session.',
      );
      return;
    }

    const working: QueuedCardPage[] = pages.map((pg) => {
      if (onlyFailed && pg.status === 'done' && pg.result) {
        return pg;
      }
      return { ...pg, status: 'pending', result: null, error: '' };
    });
    setPages(working.slice());

    let runningYear =
      initialTargetEmployee && initialTargetEmployee.entries.length > 0
        ? initialTargetEmployee.entries[initialTargetEmployee.entries.length - 1].year
        : '';
    let runningVl: number | null =
      initialTargetEmployee && initialTargetEmployee.entries.length > 0 && initialTargetSummary
        ? initialTargetSummary.vlBalance
        : null;
    let runningSl: number | null =
      initialTargetEmployee && initialTargetEmployee.entries.length > 0 && initialTargetSummary
        ? initialTargetSummary.slBalance
        : null;

    let failedCount = 0;

    for (let i = 0; i < working.length; i += 1) {
      const pageNumber = i + 1;
      const current = working[i];

      if (controller.signal.aborted) {
        break;
      }

      if (current.status === 'done' && current.result) {
        if (current.result.lastDetectedYear) {
          runningYear = current.result.lastDetectedYear;
        }
        const startVl = current.result.carriedForwardVl ?? runningVl ?? 0;
        const startSl = current.result.carriedForwardSl ?? runningSl ?? 0;
        const rec = reconcileScannedLeaveRows(current.result.rows, startVl, startSl);
        const lastPrintedVl = [...current.result.rows]
          .reverse()
          .find(
            (r) =>
              r.rowKind !== 'subtotal' && r.rowKind !== 'note' && r.printedVlBalance !== null,
          )?.printedVlBalance;
        const lastPrintedSl = [...current.result.rows]
          .reverse()
          .find(
            (r) =>
              r.rowKind !== 'subtotal' && r.rowKind !== 'note' && r.printedSlBalance !== null,
          )?.printedSlBalance;
        runningVl = lastPrintedVl ?? rec.endingVl;
        runningSl = lastPrintedSl ?? rec.endingSl;
        continue;
      }

      working[i] = { ...current, status: 'scanning', error: '' };
      setPages(working.slice());
      setScanStatusNote(
        `Reading page ${pageNumber} of ${working.length} — handwriting & ledger columns...`,
      );

      try {
        const response = await scanLeaveCardPageFromImage({
          imageDataUrl: current.imageDataUrl,
          mimeType: current.mimeType,
          idToken,
          pageNumber,
          previousYear: runningYear || undefined,
          previousVlBalance: runningVl,
          previousSlBalance: runningSl,
          signal: controller.signal,
        });

        const scannedPage: ScannedLeaveCardPageResult = {
          ...response.page,
          pageNumber,
        };
        working[i] = { ...current, status: 'done', result: scannedPage, error: '' };
        setPages(working.slice());

        if (scannedPage.lastDetectedYear) {
          runningYear = scannedPage.lastDetectedYear;
        }
        const startVl = scannedPage.carriedForwardVl ?? runningVl ?? 0;
        const startSl = scannedPage.carriedForwardSl ?? runningSl ?? 0;
        const rec = reconcileScannedLeaveRows(scannedPage.rows, startVl, startSl);
        const lastPrintedVl = [...scannedPage.rows]
          .reverse()
          .find(
            (r) =>
              r.rowKind !== 'subtotal' && r.rowKind !== 'note' && r.printedVlBalance !== null,
          )?.printedVlBalance;
        const lastPrintedSl = [...scannedPage.rows]
          .reverse()
          .find(
            (r) =>
              r.rowKind !== 'subtotal' && r.rowKind !== 'note' && r.printedSlBalance !== null,
          )?.printedSlBalance;
        runningVl = lastPrintedVl ?? rec.endingVl;
        runningSl = lastPrintedSl ?? rec.endingSl;
      } catch (err) {
        if (controller.signal.aborted) {
          working[i] = { ...current, status: 'pending', error: '' };
          setPages(working.slice());
          break;
        }
        failedCount += 1;
        working[i] = {
          ...current,
          status: 'error',
          result: null,
          error: err instanceof Error ? err.message : `Failed to scan page ${pageNumber}.`,
        };
        setPages(working.slice());
      }
    }

    scanAbortRef.current = null;
    setIsScanning(false);

    if (controller.signal.aborted) {
      setScanStatusNote('Scanning cancelled.');
      return;
    }

    if (failedCount === 0) {
      enterReviewStage(working);
    } else {
      setScanStatusNote(
        `${failedCount} page${failedCount === 1 ? '' : 's'} could not be read. Retry failed pages or continue with completed pages.`,
      );
    }
  };

  const handleCancelScan = () => {
    scanAbortRef.current?.abort();
  };

  // Review derived calculations
  const selectedTargetEmployee = useMemo(
    () => employees.find((emp) => emp.id === targetEmployeeId) ?? null,
    [employees, targetEmployeeId],
  );

  const selectedTargetSummary = useMemo(() => {
    if (!selectedTargetEmployee) return null;
    return summarizeLeaveBalances(
      selectedTargetEmployee.initialVlBalance,
      selectedTargetEmployee.initialSlBalance,
      selectedTargetEmployee.entries,
    );
  }, [selectedTargetEmployee]);

  const effectiveOpeningVl =
    mode === 'append'
      ? (selectedTargetSummary?.vlBalance ?? 0)
      : parseOpeningBalance(openingVlStr);
  const effectiveOpeningSl =
    mode === 'append'
      ? (selectedTargetSummary?.slBalance ?? 0)
      : parseOpeningBalance(openingSlStr);

  const reconciliation = useMemo(
    () => reconcileScannedLeaveRows(rows, effectiveOpeningVl, effectiveOpeningSl),
    [rows, effectiveOpeningVl, effectiveOpeningSl],
  );

  const isLockedToTarget = Boolean(initialTargetEmployee);

  const lockedTargetCheck = useMemo(() => {
    if (!initialTargetEmployee) return null;
    return checkScannedEmployeeMatchTarget(
      { name: headerForm.name, cardNumber: headerForm.cardNumber },
      initialTargetEmployee,
      employees,
    );
  }, [initialTargetEmployee, headerForm.name, headerForm.cardNumber, employees]);

  const isLockedMismatch = lockedTargetCheck?.status === 'mismatch';

  const suggestedMatch = useMemo(() => {
    if (initialTargetEmployee || !headerForm.name.trim()) return null;
    return findMatchingEmployeeForScan(
      { name: headerForm.name, cardNumber: headerForm.cardNumber },
      employees,
    );
  }, [initialTargetEmployee, headerForm.name, headerForm.cardNumber, employees]);

  const activeWarnings = mergeWarnings;

  const isRowAttention = useCallback(
    (row: ReconciledScannedRow) => row.rowStatus === 'review',
    [],
  );

  const visibleRows = useMemo(
    () => (rowFilter === 'attention' ? reconciliation.rows.filter(isRowAttention) : reconciliation.rows),
    [rowFilter, reconciliation.rows, isRowAttention],
  );

  const attentionFilterCount = useMemo(
    () => reconciliation.rows.filter(isRowAttention).length,
    [reconciliation.rows, isRowAttention],
  );

  const activePhotoPage = pages[activePhotoPageNumber - 1] ?? pages[0] ?? null;
  const donePagesCount = pages.filter((p) => p.status === 'done' && p.result).length;
  const failedPagesCount = pages.filter((p) => p.status === 'error').length;

  const handleRescanActivePage = async () => {
    const targetPage = activePhotoPage;
    if (!targetPage || isScanning || isImporting || rotatingPageId || rescanningPageNumber !== null) {
      return;
    }
    if (staticHostBlocked) {
      setRescanError(
        'Full leave card scanning requires the live published app server.',
      );
      return;
    }

    const pageIdx = pages.findIndex((p) => p.id === targetPage.id);
    if (pageIdx === -1) return;
    const pageNumber = pageIdx + 1;

    setRescanningPageNumber(pageNumber);
    setRescanError(null);
    setImportError(null);

    const controller = new AbortController();
    scanAbortRef.current = controller;

    try {
      const idToken = await getIdToken();
      if (!idToken.trim()) {
        throw new Error('Could not read your sign-in token. Please sign in again.');
      }

      const fallbackYear =
        initialTargetEmployee && initialTargetEmployee.entries.length > 0
          ? initialTargetEmployee.entries[initialTargetEmployee.entries.length - 1].year
          : '';
      let previousYear = extractValidYear(fallbackYear);
      for (const row of rows) {
        if (row.pageNumber < pageNumber) {
          const yr = extractValidYear(row.year);
          if (yr) previousYear = yr;
        }
      }

      const response = await scanLeaveCardPageFromImage({
        imageDataUrl: targetPage.imageDataUrl,
        mimeType: targetPage.mimeType,
        idToken,
        pageNumber,
        previousYear: previousYear || undefined,
        signal: controller.signal,
      });

      if (controller.signal.aborted) return;

      const scannedPage: ScannedLeaveCardPageResult = {
        ...response.page,
        pageNumber,
      };

      setPages((prev) =>
        prev.map((pg) =>
          pg.id === targetPage.id
            ? { ...pg, status: 'done', result: scannedPage, error: '' }
            : pg,
        ),
      );
      setRows((prev) =>
        replaceScannedPageRows(prev, pageNumber, scannedPage.rows, fallbackYear),
      );
      if (scannedPage.header.hasHeader) {
        setHasScannedHeader(true);
      }
      if (scannedPage.header.position.trim()) {
        const hasEarlierPositionPage = pages.some(
          (pg, idx) => idx + 1 < pageNumber && Boolean(pg.result?.header.position.trim()),
        );
        const derivedEntry = deriveScannedPagePositionEntry(scannedPage, !hasEarlierPositionPage);
        if (derivedEntry) {
          setScannedPositionHistory((prev) =>
            mergePositionHistory(prev, [derivedEntry], { uppercasePositions: true }),
          );
          setPositionHistory((prev) =>
            mergePositionHistory(prev, [derivedEntry], { uppercasePositions: true }),
          );
        }
        const hasLaterPositionPage = pages.some(
          (pg, idx) => idx + 1 > pageNumber && Boolean(pg.result?.header.position.trim()),
        );
        if (!hasLaterPositionPage) {
          setHeaderForm((prev) => ({
            ...prev,
            position: scannedPage.header.position.trim(),
          }));
          if (
            mode === 'append' &&
            selectedTargetEmployee &&
            !arePositionsEquivalent(selectedTargetEmployee.position, scannedPage.header.position)
          ) {
            setApplyPositionUpdate(true);
          }
        }
      }
      if (
        scannedPage.rows.some((r) =>
          Boolean(r.vlWopay || r.vlRemarks || r.slWopay || r.slRemarks),
        )
      ) {
        setShowExtraCols(true);
      }
    } catch (err) {
      if (!controller.signal.aborted) {
        setRescanError(
          err instanceof Error ? err.message : `Failed to re-scan page ${pageNumber}.`,
        );
      }
    } finally {
      if (scanAbortRef.current === controller) {
        scanAbortRef.current = null;
      }
      setRescanningPageNumber(null);
    }
  };

  const updateRow = (rowId: string, updater: (prev: ScannedLeaveCardRow) => ScannedLeaveCardRow) => {
    setRows((prev) => prev.map((r) => (r.id === rowId ? updater(r) : r)));
    if (importError) setImportError(null);
  };

  const handleInsertRowBelow = (rowId: string) => {
    setRows((prev) => {
      const idx = prev.findIndex((r) => r.id === rowId);
      if (idx === -1) return prev;
      const ref = prev[idx];
      const newRow: ScannedLeaveCardRow = {
        id: createManualRowId(),
        pageNumber: ref.pageNumber,
        rowKind: 'entry',
        year: ref.year || '',
        period: '',
        particulars: '',
        vlEarned: 0,
        vlDeduction: 0,
        slEarned: 0,
        slDeduction: 0,
        vlEarnedText: '',
        vlDeductionText: '',
        vlBalanceText: '',
        vlWopay: '',
        vlRemarks: '',
        slEarnedText: '',
        slDeductionText: '',
        slBalanceText: '',
        slWopay: '',
        slRemarks: '',
        printedVlBalance: null,
        printedSlBalance: null,
        isNonDeductible: false,
        isCarriedForward: false,
        needsReview: false,
        note: '',
        included: true,
      };
      const next = [...prev];
      next.splice(idx + 1, 0, newRow);
      return next;
    });
  };

  const handleAddRowAtEnd = () => {
    setRows((prev) => {
      const last = prev[prev.length - 1];
      return [
        ...prev,
        {
          id: createManualRowId(),
          pageNumber: last?.pageNumber ?? activePhotoPageNumber,
          rowKind: 'entry',
          year: last?.year || '',
          period: '',
          particulars: '',
          vlEarned: 0,
          vlDeduction: 0,
          slEarned: 0,
          slDeduction: 0,
          vlEarnedText: '',
          vlDeductionText: '',
          vlBalanceText: '',
          vlWopay: '',
          vlRemarks: '',
          slEarnedText: '',
          slDeductionText: '',
          slBalanceText: '',
          slWopay: '',
          slRemarks: '',
          printedVlBalance: null,
          printedSlBalance: null,
          isNonDeductible: false,
          isCarriedForward: false,
          needsReview: false,
          note: '',
          included: true,
        },
      ];
    });
  };

  const handleDeleteRow = (rowId: string) => {
    setRows((prev) => prev.filter((r) => r.id !== rowId));
  };

  const handleFocusRow = (row: ReconciledScannedRow) => {
    setActiveRowId(row.id);
    if (row.pageNumber >= 1 && row.pageNumber <= pages.length) {
      setActivePhotoPageNumber(row.pageNumber);
    }
  };

  const syncPositionHistoryForTarget = (
    nextMode: FullCardImportMode,
    nextTargetId: string,
  ) => {
    const nextTarget = employees.find((emp) => emp.id === nextTargetId) ?? null;
    if (nextMode === 'append' && nextTarget) {
      const base = buildSeededPositionHistory(nextTarget);
      const combined = mergePositionHistory(base, scannedPositionHistory, {
        uppercasePositions: true,
      });
      const latestScanned =
        scannedPositionHistory[scannedPositionHistory.length - 1]?.position || headerForm.position;
      const hasPositionDiff = Boolean(
        latestScanned && !arePositionsEquivalent(nextTarget.position, latestScanned),
      );
      setPositionHistory(hasPositionDiff ? combined : base);
      setApplyPositionUpdate(hasPositionDiff);
      setIsEditingPositionHistory(false);
    } else {
      setPositionHistory(scannedPositionHistory);
      setApplyPositionUpdate(false);
      setIsEditingPositionHistory(scannedPositionHistory.length > 1);
    }
  };

  const handleSwitchMode = (nextMode: FullCardImportMode, employeeIdOverride?: string) => {
    if (initialTargetEmployee && nextMode === 'create') {
      return;
    }
    setMode(nextMode);
    setConfirmReplace(false);
    setValidationErrors([]);
    setMissingNameError(false);
    setImportError(null);

    let resolvedTargetId = initialTargetEmployee ? initialTargetEmployee.id : targetEmployeeId;
    if (!initialTargetEmployee) {
      if (employeeIdOverride) {
        resolvedTargetId = employeeIdOverride;
        setTargetEmployeeId(employeeIdOverride);
      } else if (nextMode !== 'create' && !targetEmployeeId && suggestedMatch) {
        resolvedTargetId = suggestedMatch.employee.id;
        setTargetEmployeeId(suggestedMatch.employee.id);
      }
    } else {
      setTargetEmployeeId(initialTargetEmployee.id);
    }

    syncPositionHistoryForTarget(nextMode, resolvedTargetId);

    if (nextMode === 'create') {
      setIsHeaderExpanded(true);
    } else if (nextMode === 'replace') {
      const nextUpdate = hasScannedHeader;
      setUpdateExistingHeader(nextUpdate);
      setIsHeaderExpanded(nextUpdate);
    } else {
      setUpdateExistingHeader(false);
      setIsHeaderExpanded(false);
    }
  };

  const handleConfirmImport = async () => {
    if (isImporting) return;
    setImportError(null);

    const effectiveTargetId = initialTargetEmployee ? initialTargetEmployee.id : targetEmployeeId;
    const validation = validateLeaveCardImport({
      mode,
      employeeName: headerForm.name,
      targetEmployeeId: effectiveTargetId,
      rows,
      lockedTargetEmployee: initialTargetEmployee,
      scannedHeaderName: headerForm.name,
      scannedCardNumber: headerForm.cardNumber,
      allEmployees: employees,
    });

    const allErrors = [...validation.errors];
    const nameMissing = mode === 'create' && !headerForm.name.trim();

    const needsReplaceConfirm =
      mode === 'replace' && selectedTargetEmployee && selectedTargetEmployee.entries.length > 0;
    if (needsReplaceConfirm && !confirmReplace) {
      allErrors.push('Please confirm that you want to replace the existing leave entries.');
    }

    setMissingNameError(nameMissing);
    setValidationErrors(allErrors);

    if (allErrors.length > 0) {
      if (nameMissing) {
        setIsHeaderExpanded(true);
      }
      return;
    }

    const parsedOpeningVl = parseOpeningBalance(openingVlStr);
    const parsedOpeningSl = parseOpeningBalance(openingSlStr);

    let rowsToSave = validation.includedRows;
    if (
      (mode === 'create' || mode === 'replace') &&
      rowsToSave.length > 1 &&
      rowsToSave[0].rowKind === 'brought_forward' &&
      (rowsToSave[0].printedVlBalance ?? 0) === parsedOpeningVl &&
      (rowsToSave[0].printedSlBalance ?? 0) === parsedOpeningSl &&
      !rowsToSave[0].vlWopay &&
      !rowsToSave[0].vlRemarks &&
      !rowsToSave[0].slWopay &&
      !rowsToSave[0].slRemarks
    ) {
      rowsToSave = rowsToSave.slice(1);
    }

    const entries: EntryInputPayload[] = rowsToSave.map((row) => {
      const entry: EntryInputPayload = {
        year: row.year.trim(),
        period: row.period.trim(),
        particulars: row.particulars.trim(),
        vl: { earned: row.vlEarned, deduction: row.vlDeduction },
        sl: { earned: row.slEarned, deduction: row.slDeduction },
        rowKind: row.rowKind,
        isScannedLiteral: true,
      };
      if (row.vlEarnedText.trim()) entry.vlEarnedText = row.vlEarnedText.trim();
      if (row.vlDeductionText.trim()) entry.vlDeductionText = row.vlDeductionText.trim();
      if (row.vlBalanceText.trim()) entry.vlBalanceText = row.vlBalanceText.trim();
      if (row.vlWopay.trim()) entry.vlWopay = row.vlWopay.trim();
      if (row.vlRemarks.trim()) entry.vlRemarks = row.vlRemarks.trim();
      if (row.slEarnedText.trim()) entry.slEarnedText = row.slEarnedText.trim();
      if (row.slDeductionText.trim()) entry.slDeductionText = row.slDeductionText.trim();
      if (row.slBalanceText.trim()) entry.slBalanceText = row.slBalanceText.trim();
      if (row.slWopay.trim()) entry.slWopay = row.slWopay.trim();
      if (row.slRemarks.trim()) entry.slRemarks = row.slRemarks.trim();
      return entry;
    });

    const sanitizedHistory = sanitizePositionHistory(positionHistory, { uppercasePositions: true });
    const isHeaderUpdating = mode === 'create' || updateExistingHeader;
    const isPositionOnlyUpdating =
      mode === 'append' && !updateExistingHeader && applyPositionUpdate;
    const trimmedHeaderPosition = headerForm.position.trim().toUpperCase();
    const finalHistory =
      isHeaderUpdating || isPositionOnlyUpdating
        ? sanitizedHistory.length > 0 && isHeaderUpdating && trimmedHeaderPosition
          ? mergePositionHistory(sanitizedHistory, [
              { position: trimmedHeaderPosition, effectiveDate: '' },
            ])
          : sanitizedHistory
        : undefined;
    const resolvedPosition = isPositionOnlyUpdating
      ? (finalHistory?.[finalHistory.length - 1]?.position || trimmedHeaderPosition)
      : trimmedHeaderPosition;

    const trimmedHeaderName = headerForm.name.trim().toUpperCase();
    const sanitizedNameHistory = sanitizeNameHistory(nameHistory, { uppercaseNames: true });
    const finalNameHistory =
      isHeaderUpdating && sanitizedNameHistory.length > 1
        ? trimmedHeaderName
          ? mergeNameHistory(sanitizedNameHistory, [
              { name: trimmedHeaderName, effectiveDate: '' },
            ], { uppercaseNames: true })
          : sanitizedNameHistory
        : undefined;

    setImportProgress(null);
    setIsImporting(true);
    try {
      await onImport(
        {
          mode,
          targetEmployeeId,
          updateExistingHeader: mode === 'create' ? true : updateExistingHeader,
          applyPositionUpdate: isPositionOnlyUpdating,
          headerData: {
            cardNumber: resolvePreservedCardNumber({
              existingCardNumber:
                mode !== 'create'
                  ? (employees.find((emp) => emp.id === targetEmployeeId)?.cardNumber ??
                    initialTargetEmployee?.cardNumber ??
                    '')
                  : '',
              scannedCardNumber: headerForm.cardNumber,
              fallbackAlphaCard:
                mode === 'create'
                  ? nextCardNumber
                  : (employees.find((emp) => emp.id === targetEmployeeId)?.cardNumber ??
                    initialTargetEmployee?.cardNumber ??
                    ''),
            }),
            name: trimmedHeaderName,
            ...(finalNameHistory && finalNameHistory.length > 1
              ? { nameHistory: finalNameHistory }
              : {}),
            employeeEmail: '',
            position: resolvedPosition,
            ...(finalHistory && finalHistory.length > 0 ? { positionHistory: finalHistory } : {}),
            employmentStatus: headerForm.employmentStatus.trim(),
            civilStatus: headerForm.civilStatus.trim(),
            entranceToDuty: headerForm.entranceToDuty.trim(),
            directorateOffice: headerForm.directorateOffice.trim().toUpperCase(),
            section: headerForm.section,
            initialVlBalance: parsedOpeningVl,
            initialSlBalance: parsedOpeningSl,
          },
          openingVlBalance: parsedOpeningVl,
          openingSlBalance: parsedOpeningSl,
          entries,
        },
        setImportProgress,
      );
    } catch (err) {
      setImportError(
        err instanceof Error ? err.message : 'Could not save the scanned leave card. Please try again.',
      );
    } finally {
      setIsImporting(false);
      setImportProgress(null);
    }
  };

  if (!isOpen) return null;

  const firstIncludedRow = rows.find((r) => r.included);
  const willDedupeOpeningBf =
    (mode === 'create' || mode === 'replace') &&
    reconciliation.includedCount > 1 &&
    firstIncludedRow !== undefined &&
    firstIncludedRow.rowKind === 'brought_forward' &&
    (firstIncludedRow.printedVlBalance ?? 0) === parseOpeningBalance(openingVlStr) &&
    (firstIncludedRow.printedSlBalance ?? 0) === parseOpeningBalance(openingSlStr) &&
    !firstIncludedRow.vlWopay &&
    !firstIncludedRow.vlRemarks &&
    !firstIncludedRow.slWopay &&
    !firstIncludedRow.slRemarks;
  const saveRowCount = willDedupeOpeningBf
    ? reconciliation.includedCount - 1
    : reconciliation.includedCount;

  const primarySaveLabel =
    mode === 'create'
      ? `Create Card & Import ${saveRowCount} ${saveRowCount === 1 ? 'Row' : 'Rows'}`
      : mode === 'append'
        ? `Append ${saveRowCount} ${saveRowCount === 1 ? 'Row' : 'Rows'}`
        : `Replace with ${saveRowCount} ${saveRowCount === 1 ? 'Row' : 'Rows'}`;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-slate-900/60 no-print"
      role="dialog"
      aria-modal="true"
      aria-labelledby="full-card-scanner-title"
      data-testid="full-leave-card-scanner-modal"
    >
      <div className="w-full max-w-[96vw] xl:max-w-[1440px] h-[94vh] sm:h-[92vh] bg-white border border-slate-200 rounded-xl shadow-2xl flex flex-col overflow-hidden">
        {/* Top Modal Header */}
        <header className="px-4 sm:px-6 py-3.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-[#1E3A5F] text-white flex items-center justify-center shrink-0">
              <ScanLine className="w-4.5 h-4.5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 min-w-0">
                <h2
                  id="full-card-scanner-title"
                  className="text-base sm:text-lg font-semibold text-slate-900 truncate"
                >
                  {initialTargetEmployee
                    ? `Scan Card — ${initialTargetEmployee.name}`
                    : 'Scan Full Leave Card (All Employees)'}
                </h2>
                {isLockedToTarget && (
                  <span
                    data-testid="locked-scanner-header-badge"
                    className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-[11px] font-semibold text-amber-800 shrink-0"
                  >
                    <Lock className="w-3 h-3" aria-hidden="true" />
                    <span>Card-Locked</span>
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 truncate">
                {isLockedToTarget && initialTargetEmployee
                  ? `Locked to ${initialTargetEmployee.name}'s card/ledger only. Use the Dashboard scanner to scan other employees.`
                  : stage === 'queue'
                    ? 'Dashboard mode: upload or capture any employee leave card to create, append, or replace.'
                    : stage === 'scanning'
                      ? 'Reading every line and column verbatim from your leave card.'
                      : 'Everything on the card is copied literally. Edit any cell if needed, then save.'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {/* Compact Step Indicator */}
            <ol className="hidden md:flex items-center gap-1.5 text-xs">
              {(
                [
                  { id: 'queue', label: '1. Pages' },
                  { id: 'scanning', label: '2. Scan' },
                  { id: 'review', label: '3. Review & Save' },
                ] as const
              ).map((step, idx) => {
                const isActive = stage === step.id;
                const isDone =
                  (stage === 'scanning' && idx === 0) || (stage === 'review' && idx < 2);
                return (
                  <li key={step.id} className="flex items-center gap-1.5">
                    {idx > 0 && <span className="text-slate-300" aria-hidden="true">/</span>}
                    <span
                      className={`px-2 py-0.5 rounded-md font-medium ${
                        isActive
                          ? 'bg-[#1E3A5F] text-white'
                          : isDone
                            ? 'text-emerald-700 bg-emerald-50 border border-emerald-200'
                            : 'text-slate-500'
                      }`}
                    >
                      {step.label}
                    </span>
                  </li>
                );
              })}
            </ol>

            <button
              type="button"
              onClick={() => {
                if (isScanning) {
                  handleCancelScan();
                } else if (!isImporting) {
                  onClose();
                }
              }}
              disabled={isImporting}
              aria-label="Close full leave card scanner"
              className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-200/70 rounded-md disabled:opacity-40 transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>
        </header>

        {/* Target Employee Context Strip (shown in all stages when locked to a specific employee card) */}
        {initialTargetEmployee && initialTargetSummary && (
          <div
            data-testid="locked-scanner-context-strip"
            className="px-4 sm:px-6 py-2 bg-[#1E3A5F]/[0.05] border-b border-slate-200 text-xs text-slate-700 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 shrink-0"
          >
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
              <Lock className="w-3.5 h-3.5 text-[#1E3A5F] shrink-0" aria-hidden="true" />
              <span className="font-semibold text-[#1E3A5F]">Locked to:</span>
              <span className="font-semibold text-slate-900">{initialTargetEmployee.name}</span>
              <span className="text-slate-400" aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                Card #{initialTargetEmployee.cardNumber || '—'}
              </span>
              <span className="text-slate-400" aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                {initialTargetEmployee.entries.length}{' '}
                {initialTargetEmployee.entries.length === 1 ? 'existing entry' : 'existing entries'}
              </span>
              <span className="text-slate-400" aria-hidden="true">·</span>
              <span className="font-mono tabular-nums text-[#1E3A5F]">
                VL {formatLeaveBalance(initialTargetSummary.vlBalance)}
              </span>
              <span className="text-slate-400" aria-hidden="true">/</span>
              <span className="font-mono tabular-nums text-emerald-700">
                SL {formatLeaveBalance(initialTargetSummary.slBalance)}
              </span>
            </div>
            <span className="text-[11px] font-medium text-slate-500">
              Only this employee&apos;s card can be saved here.
            </span>
          </div>
        )}

        {/* Hidden File Inputs */}
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          multiple
          onChange={handleFileInputChange}
          aria-label="Upload leave card page photos"
          data-testid="full-card-file-input"
          className="hidden"
        />
        <input
          ref={cameraFallbackInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          onChange={handleFileInputChange}
          aria-label="Capture leave card photo with phone camera"
          className="hidden"
        />

        {/* STAGE 1: QUEUE / CAMERA */}
        {stage === 'queue' && (
          <div className="flex-1 overflow-y-auto p-4 sm:p-5 bg-[#F4F6F9]">
            <div className="max-w-5xl mx-auto space-y-4">
              {staticHostBlocked && (
                <div
                  role="alert"
                  className="flex items-start gap-3 p-3.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900"
                >
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" aria-hidden="true" />
                  <div>
                    <p className="font-semibold">Live app server required for full-card scanning</p>
                    <p className="mt-0.5 text-amber-800">
                      Reading dense handwritten leave card tables runs on the live server. Open the published app link (or set VITE_API_BASE_URL to point to it) to scan full leave cards.
                    </p>
                  </div>
                </div>
              )}

              {queueError && (
                <div
                  role="alert"
                  className="flex items-center justify-between gap-3 p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>{queueError}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setQueueError(null)}
                    aria-label="Dismiss error"
                    className="p-1 text-red-600 hover:bg-red-100 rounded cursor-pointer shrink-0"
                  >
                    <X className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              )}

              {isCameraOpen ? (
                <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
                  <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900">
                        Camera Capture ({pages.length} {pages.length === 1 ? 'page' : 'pages'} queued)
                      </h3>
                      <p className="text-xs text-slate-500">
                        Align the entire leave card inside the frame. Capture front first, then back or continuation pages.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleCloseCamera}
                      className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-100 cursor-pointer whitespace-nowrap shrink-0"
                    >
                      Done Capturing
                    </button>
                  </div>

                  {cameraError ? (
                    <div className="p-8 text-center space-y-3">
                      <AlertTriangle className="w-7 h-7 text-amber-600 mx-auto" aria-hidden="true" />
                      <p className="text-xs text-slate-700 max-w-md mx-auto">{cameraError}</p>
                      <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => cameraFallbackInputRef.current?.click()}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#1E3A5F] rounded-md hover:bg-[#294973] cursor-pointer"
                        >
                          <Camera className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Use Phone Camera App</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-100 cursor-pointer"
                        >
                          <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Upload Photos</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div
                        ref={videoContainerRef}
                        onClick={handleTapToFocus}
                        title="Tap anywhere on the ledger to focus"
                        className="relative w-full h-[38vh] min-h-[220px] max-h-[540px] sm:h-[52vh] sm:min-h-[320px] bg-slate-950 overflow-hidden flex items-center justify-center cursor-crosshair"
                      >
                        <video
                          ref={videoRef}
                          playsInline
                          muted
                          autoPlay
                          onLoadedMetadata={() => {
                            setCameraReady(true);
                            setIsStartingCamera(false);
                          }}
                          onPlaying={() => {
                            setCameraReady(true);
                            setIsStartingCamera(false);
                          }}
                          className={`w-full h-full ${
                            captureFullFrame ? 'object-contain' : 'object-cover'
                          }`}
                        />
                        {isStartingCamera && (
                          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-950/80 text-white text-xs">
                            <Loader2 className="w-6 h-6 animate-spin" aria-hidden="true" />
                            <span>Starting camera...</span>
                          </div>
                        )}
                        {/* Portrait Leave Card Guide Frame (hidden when Full Frame mode is active so edges aren't cropped) */}
                        {!captureFullFrame && (
                          <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-4">
                            <div
                              ref={guideFrameRef}
                              className="h-full max-h-[90%] aspect-[3/4] max-w-[90%] border-2 border-white/85 rounded-md shadow-[0_0_0_9999px_rgba(15,23,42,0.45)]"
                            />
                          </div>
                        )}
                        {/* Subtle edge hint for Full Frame mode */}
                        {captureFullFrame && !isStartingCamera && (
                          <div className="pointer-events-none absolute bottom-2.5 left-1/2 -translate-x-1/2 px-2.5 py-1 rounded bg-slate-900/75 text-white/95 text-[11px] font-medium whitespace-nowrap">
                            Full frame — tap ledger to focus &amp; keep all columns inside
                          </div>
                        )}
                        {focusPoint && (
                          <div
                            aria-hidden="true"
                            className="pointer-events-none absolute w-12 h-12 -translate-x-1/2 -translate-y-1/2 rounded-md border-2 border-amber-300 shadow-sm animate-ping"
                            style={{ left: `${focusPoint.x}%`, top: `${focusPoint.y}%` }}
                          />
                        )}
                        {lastCapturedFlash && (
                          <div className="absolute top-3 left-1/2 -translate-x-1/2 px-3 py-1 rounded-md bg-emerald-600 text-white text-xs font-semibold shadow-md flex items-center gap-1.5 whitespace-nowrap">
                            <Check className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>{lastCapturedFlash}</span>
                          </div>
                        )}
                      </div>

                      <div className="px-3 sm:px-4 py-3 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              const next = facingMode === 'environment' ? 'user' : 'environment';
                              setFacingMode(next);
                              void startCamera(next);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-100 cursor-pointer"
                          >
                            <SwitchCamera className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Flip</span>
                          </button>
                          {torchSupported && (
                            <button
                              type="button"
                              onClick={() => void handleToggleTorch()}
                              aria-pressed={torchEnabled}
                              data-testid="camera-torch-toggle"
                              className={`inline-flex items-center gap-1 px-2.5 py-2 text-xs font-medium border rounded-md cursor-pointer ${
                                torchEnabled
                                  ? 'bg-amber-500 text-white border-amber-600 hover:bg-amber-600'
                                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                              }`}
                            >
                              {torchEnabled ? (
                                <Zap className="w-3.5 h-3.5" aria-hidden="true" />
                              ) : (
                                <ZapOff className="w-3.5 h-3.5" aria-hidden="true" />
                              )}
                              <span>{torchEnabled ? 'Flash On' : 'Flash'}</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setCaptureFullFrame((prev) => !prev)}
                            aria-pressed={captureFullFrame}
                            data-testid="camera-fullframe-toggle"
                            title="Full Frame keeps every left/right column from getting clipped"
                            className={`inline-flex items-center gap-1 px-2.5 py-2 text-xs font-medium border rounded-md cursor-pointer ${
                              captureFullFrame
                                ? 'bg-[#1E3A5F]/10 text-[#1E3A5F] border-[#1E3A5F]/30'
                                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                            }`}
                          >
                            <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>{captureFullFrame ? 'Full Frame' : 'Crop Guide'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setAutoEnhanceCapture((prev) => !prev)}
                            aria-pressed={autoEnhanceCapture}
                            data-testid="camera-enhance-toggle"
                            title="Auto-brightens shadows, sharpens handwriting, and keeps ink colors"
                            className={`inline-flex items-center gap-1 px-2.5 py-2 text-xs font-medium border rounded-md cursor-pointer ${
                              autoEnhanceCapture
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                            }`}
                          >
                            <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>{autoEnhanceCapture ? 'Enhance On' : 'Enhance Off'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => cameraFallbackInputRef.current?.click()}
                            title="Open your phone's native HDR camera for the sharpest possible capture"
                            className="inline-flex items-center gap-1 px-2.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-100 cursor-pointer"
                          >
                            <Camera className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Phone Camera App</span>
                          </button>
                        </div>

                        <button
                          type="button"
                          onClick={() => void handleCaptureCameraPage()}
                          disabled={!cameraReady || isCapturingFrame || pages.length >= MAX_SCANNED_PAGES}
                          className="order-first w-full justify-center sm:order-none sm:w-auto inline-flex items-center gap-1.5 px-5 py-2.5 sm:py-2 text-xs font-semibold text-white bg-[#1E3A5F] rounded-md hover:bg-[#294973] disabled:opacity-50 cursor-pointer"
                        >
                          {isCapturingFrame ? (
                            <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                          ) : (
                            <Camera className="w-4 h-4" aria-hidden="true" />
                          )}
                          <span>
                            {isCapturingFrame
                              ? 'Capturing...'
                              : `Capture Page ${pages.length + 1}`}
                          </span>
                        </button>
                      </div>
                    </>
                  )}
                </div>
              ) : (
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDraggingOver(true);
                  }}
                  onDragLeave={() => setIsDraggingOver(false)}
                  onDrop={handleDropFiles}
                  className={`bg-white border-2 border-dashed rounded-xl transition-colors ${
                    pages.length === 0
                      ? 'p-6 sm:p-8 text-center'
                      : 'p-3.5 sm:px-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-left'
                  } ${
                    isDraggingOver
                      ? 'border-[#1E3A5F] bg-[#1E3A5F]/[0.04]'
                      : 'border-slate-300 hover:border-slate-400'
                  }`}
                >
                  {pages.length === 0 ? (
                    <>
                      <div className="w-11 h-11 rounded-lg bg-slate-100 text-[#1E3A5F] flex items-center justify-center mx-auto">
                        {isPreparingFiles ? (
                          <Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" />
                        ) : (
                          <Upload className="w-5 h-5" aria-hidden="true" />
                        )}
                      </div>
                      <h3 className="mt-3 text-sm sm:text-base font-semibold text-slate-900">
                        Add leave card photos (front and back)
                      </h3>
                      <p className="mt-1 text-xs text-slate-600 max-w-lg mx-auto">
                        Place the front page first (with the employee header), followed by continuation pages in chronological order. Supports JPEG, PNG, and WebP up to {MAX_SCANNED_PAGES} pages.
                      </p>
                    </>
                  ) : (
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-9 h-9 rounded-lg bg-slate-100 text-[#1E3A5F] flex items-center justify-center shrink-0">
                        {isPreparingFiles ? (
                          <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                        ) : (
                          <Upload className="w-4 h-4" aria-hidden="true" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-xs sm:text-sm font-semibold text-slate-900">
                          Add more pages to this batch
                        </h3>
                        <p className="text-[11px] sm:text-xs text-slate-600">
                          Drop photos here or browse. Front page first, then continuation pages (up to {MAX_SCANNED_PAGES} pages).
                        </p>
                      </div>
                    </div>
                  )}
                  <div
                    className={`flex flex-wrap items-center gap-2 shrink-0 ${
                      pages.length === 0 ? 'mt-4 justify-center' : 'justify-start sm:justify-end'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={isPreparingFiles || pages.length >= MAX_SCANNED_PAGES}
                      data-testid="full-card-upload-button"
                      className="inline-flex items-center gap-1.5 min-h-[36px] px-3.5 py-1.5 text-xs font-semibold text-white bg-[#1E3A5F] rounded-md hover:bg-[#294973] disabled:opacity-50 cursor-pointer whitespace-nowrap"
                    >
                      <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Upload Photos</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void startCamera(facingMode)}
                      disabled={isPreparingFiles || pages.length >= MAX_SCANNED_PAGES}
                      className="inline-flex items-center gap-1.5 min-h-[36px] px-3.5 py-1.5 text-xs font-medium text-[#1E3A5F] bg-white border border-slate-300 rounded-md hover:bg-slate-100 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                    >
                      <Camera className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Capture with Camera</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => cameraFallbackInputRef.current?.click()}
                      disabled={isPreparingFiles || pages.length >= MAX_SCANNED_PAGES}
                      className="sm:hidden inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-100 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                    >
                      <Camera className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Phone Camera App</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Queued Pages Grid */}
              {pages.length > 0 && (
                <section aria-label="Queued leave card pages" className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                      Queued Pages ({pages.length})
                    </h3>
                    <button
                      type="button"
                      onClick={() => setPages([])}
                      className="text-xs font-medium text-slate-500 hover:text-red-600 cursor-pointer"
                    >
                      Clear all
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                    {pages.map((page, idx) => {
                      const primaryIssue =
                        page.quality && page.quality.status === 'warning'
                          ? page.quality.issues[0]
                          : null;
                      return (
                        <div
                          key={page.id}
                          data-testid={`queued-page-${idx + 1}`}
                          className="bg-white border border-slate-200 rounded-lg overflow-hidden flex flex-col"
                        >
                          <div className="px-3 py-2 border-b border-slate-100 flex items-center justify-between gap-2 bg-slate-50">
                            <span className="text-xs font-semibold text-slate-800 truncate">
                              Page {idx + 1}
                              {idx === 0 ? ' (Front)' : ''}
                            </span>
                            <div className="flex items-center gap-1 shrink-0">
                              {page.quality?.status === 'good' && (
                                <span
                                  data-testid={`page-quality-badge-${idx + 1}`}
                                  title="Sharp and evenly lit for accurate reading"
                                  className="inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded"
                                >
                                  <Check className="w-2.5 h-2.5" aria-hidden="true" />
                                  <span>Sharp</span>
                                </span>
                              )}
                              {primaryIssue && (
                                <span
                                  data-testid={`page-quality-badge-${idx + 1}`}
                                  title={primaryIssue.tip}
                                  className="inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded"
                                >
                                  <AlertTriangle className="w-2.5 h-2.5" aria-hidden="true" />
                                  <span>{primaryIssue.label}</span>
                                </span>
                              )}
                              <button
                                type="button"
                                onClick={() => handleRemovePage(page.id)}
                                aria-label={`Remove page ${idx + 1}`}
                                className="p-1 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                            </div>
                          </div>

                          <div className="aspect-[3/4] bg-slate-100 overflow-hidden flex items-center justify-center p-1.5">
                            <img
                              src={page.imageDataUrl}
                              alt={`Leave card page ${idx + 1}: ${page.label}`}
                              className="max-w-full max-h-full object-contain rounded-xs"
                            />
                          </div>

                          {primaryIssue && (
                            <div
                              data-testid={`page-quality-tip-${idx + 1}`}
                              className="px-2.5 py-1.5 bg-amber-50/90 border-t border-amber-200/80 text-[11px] leading-snug text-amber-900"
                            >
                              {primaryIssue.tip}
                            </div>
                          )}

                          <div className="px-2.5 py-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-1.5 bg-white mt-auto">
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => handleMovePage(idx, -1)}
                                disabled={idx === 0}
                                aria-label={`Move page ${idx + 1} earlier`}
                                title="Move earlier"
                                className="p-1 text-slate-600 border border-slate-200 rounded hover:bg-slate-100 disabled:opacity-35 cursor-pointer"
                              >
                                <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleMovePage(idx, 1)}
                                disabled={idx === pages.length - 1}
                                aria-label={`Move page ${idx + 1} later`}
                                title="Move later"
                                className="p-1 text-slate-600 border border-slate-200 rounded hover:bg-slate-100 disabled:opacity-35 cursor-pointer"
                              >
                                <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                            </div>

                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => void handleToggleEnhancePage(page.id)}
                                disabled={enhancingPageId === page.id || rotatingPageId === page.id}
                                aria-pressed={Boolean(page.isEnhanced)}
                                aria-label={`${page.isEnhanced ? 'Use original photo for' : 'Enhance'} page ${idx + 1}`}
                                data-testid={`page-enhance-toggle-${idx + 1}`}
                                title={
                                  page.isEnhanced
                                    ? 'Enhanced for faded ink & shadows — click to switch back to original'
                                    : 'Boost contrast & sharpen handwriting while preserving ink colors'
                                }
                                className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium border rounded disabled:opacity-50 cursor-pointer ${
                                  page.isEnhanced
                                    ? 'bg-emerald-50 text-emerald-800 border-emerald-300 hover:bg-emerald-100'
                                    : 'text-slate-700 border-slate-200 hover:bg-slate-100'
                                }`}
                              >
                                {enhancingPageId === page.id ? (
                                  <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                                ) : (
                                  <Sparkles className="w-3 h-3" aria-hidden="true" />
                                )}
                                <span>{page.isEnhanced ? 'Enhanced' : 'Enhance'}</span>
                              </button>

                              <button
                                type="button"
                                onClick={() => void handleRotatePage(page.id)}
                                disabled={rotatingPageId === page.id || enhancingPageId === page.id}
                                aria-label={`Rotate page ${idx + 1} clockwise`}
                                title="Rotate 90° clockwise"
                                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-700 border border-slate-200 rounded hover:bg-slate-100 disabled:opacity-50 cursor-pointer"
                              >
                                {rotatingPageId === page.id ? (
                                  <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                                ) : (
                                  <RotateCw className="w-3 h-3" aria-hidden="true" />
                                )}
                                <span>Rotate</span>
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}

              {/* Compact Scanning Tips */}
              <div className="bg-white border border-slate-200 rounded-lg px-4 py-3 text-xs text-slate-600 grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <span className="font-semibold text-slate-800">Crisp phone capture:</span>{' '}
                  Keep pages flat in Full Frame, tap to focus, use Flash in dim light, and leave Enhance on for faded ink.
                </div>
                <div>
                  <span className="font-semibold text-slate-800">Copies every line &amp; column:</span>{' '}
                  Includes balances, W/O Pay, remarks, subtotals, notes, and lines without dates—no save blocks.
                </div>
                <div>
                  <span className="font-semibold text-slate-800">SPCL / SPL aware:</span>{' '}
                  Special Privilege Leave entries are kept as records without deducting from VL/SL.
                </div>
              </div>
            </div>
          </div>
        )}

        {/* STAGE 2: SCANNING PROGRESS */}
        {stage === 'scanning' && (
          <div className="flex-1 overflow-y-auto p-4 sm:p-8 bg-[#F4F6F9] flex items-start justify-center">
            <div className="w-full max-w-xl bg-white border border-slate-200 rounded-xl p-6 space-y-5 my-auto">
              <div className="space-y-2 text-center">
                <div className="w-11 h-11 rounded-lg bg-[#1E3A5F]/10 text-[#1E3A5F] flex items-center justify-center mx-auto">
                  {isScanning ? (
                    <Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" />
                  ) : failedPagesCount > 0 || scanGlobalError ? (
                    <AlertTriangle className="w-5 h-5 text-amber-600" aria-hidden="true" />
                  ) : (
                    <CheckCircle2 className="w-5 h-5 text-emerald-700" aria-hidden="true" />
                  )}
                </div>
                <h3 className="text-base font-semibold text-slate-900">
                  {isScanning
                    ? `Scanning ${pages.length} ${pages.length === 1 ? 'Page' : 'Pages'}...`
                    : scanGlobalError
                      ? 'Could Not Start Scan'
                      : failedPagesCount > 0
                        ? 'Scan Finished with Issues'
                        : 'Scan Stopped'}
                </h3>
                <p className="text-xs text-slate-600">{scanGlobalError || scanStatusNote}</p>
              </div>

              {/* Segmented per-page progress track (no inline styles) */}
              <div className="flex items-center gap-1.5 h-2" aria-label="Scan progress">
                {pages.map((pg) => (
                  <div
                    key={pg.id}
                    className={`flex-1 h-full rounded-xs transition-colors ${
                      pg.status === 'done'
                        ? 'bg-emerald-600'
                        : pg.status === 'scanning'
                          ? 'bg-[#1E3A5F] animate-pulse'
                          : pg.status === 'error'
                            ? 'bg-red-500'
                            : 'bg-slate-200'
                    }`}
                  />
                ))}
              </div>

              <ul className="divide-y divide-slate-100 border border-slate-200 rounded-lg overflow-hidden">
                {pages.map((pg, idx) => (
                  <li key={pg.id} className="px-3.5 py-2.5 flex items-start justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-800 truncate">
                        Page {idx + 1}
                        {idx === 0 ? ' (Front)' : ''}
                      </p>
                      {pg.error && <p className="text-red-600 mt-0.5">{pg.error}</p>}
                    </div>
                    <div className="shrink-0 flex items-center gap-1.5 font-medium">
                      {pg.status === 'pending' && <span className="text-slate-400">Queued</span>}
                      {pg.status === 'scanning' && (
                        <span className="text-[#1E3A5F] inline-flex items-center gap-1">
                          <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                          Reading...
                        </span>
                      )}
                      {pg.status === 'done' && (
                        <span className="text-emerald-700 inline-flex items-center gap-1 font-mono tabular-nums">
                          <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                          {pg.result?.rows.length ?? 0} rows
                        </span>
                      )}
                      {pg.status === 'error' && (
                        <span className="text-red-600 inline-flex items-center gap-1">
                          <AlertCircle className="w-3.5 h-3.5" aria-hidden="true" />
                          Failed
                        </span>
                      )}
                    </div>
                  </li>
                ))}
              </ul>

              <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                {isScanning ? (
                  <button
                    type="button"
                    onClick={handleCancelScan}
                    className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-100 cursor-pointer"
                  >
                    Cancel Scan
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => setStage('queue')}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-100 cursor-pointer"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Back to Pages</span>
                    </button>
                    {(failedPagesCount > 0 || scanGlobalError || donePagesCount < pages.length) && (
                      <button
                        type="button"
                        onClick={() => void runScanLoop(true)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#1E3A5F] rounded-md hover:bg-[#294973] cursor-pointer"
                      >
                        <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>
                          {failedPagesCount > 0 ? 'Retry Failed Pages' : 'Retry Scan'}
                        </span>
                      </button>
                    )}
                    {donePagesCount > 0 && (
                      <button
                        type="button"
                        onClick={() => enterReviewStage(pages)}
                        className="px-3.5 py-2 text-xs font-semibold text-[#1E3A5F] bg-[#1E3A5F]/10 border border-[#1E3A5F]/25 rounded-md hover:bg-[#1E3A5F]/15 cursor-pointer"
                      >
                        Continue with {donePagesCount} Scanned
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>
          </div>
        )}

        {/* STAGE 3: SIDE-BY-SIDE REVIEW & EDIT */}
        {stage === 'review' && (
          <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
            {/* Mobile Tab Switcher */}
            <div className="lg:hidden px-3 py-2 border-b border-slate-200 bg-white flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setMobileReviewTab('rows')}
                className={`flex-1 py-1.5 text-xs font-semibold rounded-md border cursor-pointer ${
                  mobileReviewTab === 'rows'
                    ? 'bg-[#1E3A5F] text-white border-[#1E3A5F]'
                    : 'bg-slate-50 text-slate-700 border-slate-200'
                }`}
              >
                Ledger Rows ({reconciliation.includedCount})
              </button>
              <button
                type="button"
                onClick={() => setMobileReviewTab('photo')}
                className={`flex-1 py-1.5 text-xs font-semibold rounded-md border cursor-pointer ${
                  mobileReviewTab === 'photo'
                    ? 'bg-[#1E3A5F] text-white border-[#1E3A5F]'
                    : 'bg-slate-50 text-slate-700 border-slate-200'
                }`}
              >
                Card Photo (P{activePhotoPageNumber})
              </button>
            </div>

            <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
              {/* Left Pane: Original Card Photo Viewer */}
              <aside
                aria-label="Original leave card photo"
                className={`${
                  mobileReviewTab === 'photo' ? 'flex' : 'hidden'
                } lg:flex flex-col flex-1 lg:flex-none lg:w-[34%] xl:w-[31%] min-h-0 border-b lg:border-b-0 lg:border-r border-slate-200 bg-slate-100 shrink-0`}
              >
                <div className="px-3 py-2 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 shrink-0">
                  <div className="flex items-center gap-1 overflow-x-auto">
                    {pages.map((pg, idx) => {
                      const num = idx + 1;
                      const isCurrent = num === activePhotoPageNumber;
                      return (
                        <button
                          key={pg.id}
                          type="button"
                          onClick={() => {
                            setActivePhotoPageNumber(num);
                            setZoomIndex(0);
                            setRescanError(null);
                          }}
                          className={`px-2 py-1 text-[11px] font-semibold rounded-md border whitespace-nowrap cursor-pointer ${
                            isCurrent
                              ? 'bg-[#1E3A5F] text-white border-[#1E3A5F]'
                              : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          Page {num}
                        </button>
                      );
                    })}
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setZoomIndex((z) => Math.max(0, z - 1))}
                      disabled={zoomIndex === 0}
                      aria-label="Zoom out photo"
                      className="p-1 text-slate-700 border border-slate-200 rounded hover:bg-slate-100 disabled:opacity-35 cursor-pointer"
                    >
                      <ZoomOut className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                    <span className="text-[11px] font-mono tabular-nums text-slate-600 w-10 text-center">
                      {ZOOM_LEVELS[zoomIndex].label}
                    </span>
                    <button
                      type="button"
                      onClick={() => setZoomIndex((z) => Math.min(ZOOM_LEVELS.length - 1, z + 1))}
                      disabled={zoomIndex === ZOOM_LEVELS.length - 1}
                      aria-label="Zoom in photo"
                      className="p-1 text-slate-700 border border-slate-200 rounded hover:bg-slate-100 disabled:opacity-35 cursor-pointer"
                    >
                      <ZoomIn className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setZoomIndex(0)}
                      disabled={zoomIndex === 0}
                      aria-label="Reset photo zoom"
                      className="p-1 text-slate-700 border border-slate-200 rounded hover:bg-slate-100 disabled:opacity-35 cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                    {activePhotoPage && (
                      <>
                        <button
                          type="button"
                          onClick={() => void handleRotatePage(activePhotoPage.id)}
                          disabled={
                            rotatingPageId === activePhotoPage.id ||
                            rescanningPageNumber === activePhotoPageNumber ||
                            isImporting
                          }
                          aria-label="Rotate current photo clockwise"
                          className="p-1 text-slate-700 border border-slate-200 rounded hover:bg-slate-100 disabled:opacity-35 cursor-pointer"
                        >
                          <RotateCw className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleRescanActivePage()}
                          disabled={
                            rescanningPageNumber !== null ||
                            rotatingPageId !== null ||
                            isScanning ||
                            isImporting ||
                            staticHostBlocked
                          }
                          aria-label="Re-scan current page photo"
                          data-testid="rescan-active-page-button"
                          className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-[#1E3A5F] bg-slate-50 border border-slate-200 rounded hover:bg-slate-100 disabled:opacity-45 whitespace-nowrap cursor-pointer"
                        >
                          {rescanningPageNumber === activePhotoPageNumber ? (
                            <>
                              <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                              <span>Scanning...</span>
                            </>
                          ) : (
                            <>
                              <RefreshCw className="w-3 h-3" aria-hidden="true" />
                              <span>Re-scan</span>
                            </>
                          )}
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {rescanError && (
                  <div
                    role="alert"
                    className="px-3 py-1.5 bg-red-50 border-b border-red-200 text-[11px] text-red-700 flex items-center gap-1.5 shrink-0"
                  >
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span className="truncate" title={rescanError}>
                      {rescanError}
                    </span>
                  </div>
                )}

                <div className="flex-1 overflow-auto p-2.5">
                  {activePhotoPage ? (
                    <img
                      src={activePhotoPage.imageDataUrl}
                      alt={`Scanned leave card page ${activePhotoPageNumber}`}
                      data-testid="review-photo-image"
                      className={`${ZOOM_LEVELS[zoomIndex].className} h-auto rounded border border-slate-300 bg-white block`}
                    />
                  ) : (
                    <p className="text-xs text-slate-500 text-center py-12">No photo available.</p>
                  )}
                </div>
              </aside>

              {/* Right Pane: Target Mode, Header & Editable Ledger */}
              <div
                className={`${
                  mobileReviewTab === 'rows' ? 'block' : 'hidden'
                } lg:block flex-1 min-w-0 min-h-0 overflow-y-auto bg-[#F4F6F9] p-3 sm:p-4 space-y-3`}
              >
                {/* Import Target & Mode Card */}
                <section className="bg-white border border-slate-200 rounded-lg p-3 space-y-2.5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-700">Save Destination</span>
                    <div
                      role="group"
                      aria-label="Import mode"
                      className={`w-full sm:w-auto grid ${
                        isLockedToTarget ? 'grid-cols-2' : 'grid-cols-3'
                      } sm:inline-flex rounded-md border border-slate-300 overflow-hidden bg-slate-50`}
                    >
                      {(isLockedToTarget
                        ? ([
                            { id: 'append', label: 'Append Rows' },
                            { id: 'replace', label: 'Replace All' },
                          ] as const)
                        : ([
                            { id: 'create', label: 'Create New' },
                            { id: 'append', label: 'Append Rows' },
                            { id: 'replace', label: 'Replace All' },
                          ] as const)
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => handleSwitchMode(opt.id)}
                          aria-pressed={mode === opt.id}
                          data-testid={`import-mode-${opt.id}`}
                          className={`px-1.5 sm:px-2.5 py-1.5 text-[11px] sm:text-xs font-medium text-center border-r last:border-r-0 border-slate-300 transition-colors cursor-pointer whitespace-nowrap ${
                            mode === opt.id
                              ? opt.id === 'replace'
                                ? 'bg-red-700 text-white'
                                : 'bg-[#1E3A5F] text-white'
                              : 'text-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Employee-specific mismatch blocker / match verification */}
                  {isLockedToTarget && initialTargetEmployee && lockedTargetCheck && (
                    lockedTargetCheck.status === 'mismatch' ? (
                      <div
                        role="alert"
                        data-testid="locked-employee-mismatch-banner"
                        className="p-3 rounded-md bg-red-50 border border-red-300 text-xs text-red-900 space-y-2"
                      >
                        <div className="flex items-start gap-2">
                          <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" aria-hidden="true" />
                          <div className="min-w-0 space-y-0.5">
                            <p className="font-semibold">Wrong employee card detected</p>
                            <p className="text-red-800">
                              This scanned card shows{' '}
                              <strong className="font-semibold">&ldquo;{lockedTargetCheck.scannedName}&rdquo;</strong>
                              {lockedTargetCheck.otherMatchName
                                ? ` (matches ${lockedTargetCheck.otherMatchName})`
                                : ''}
                              , not <strong className="font-semibold">{initialTargetEmployee.name}</strong>.
                              Only {initialTargetEmployee.name}&apos;s card can be saved here. Use the{' '}
                              <strong className="font-semibold">Dashboard</strong> scanner to scan other employees.
                            </p>
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 sm:pl-6">
                          <button
                            type="button"
                            onClick={() => setStage('queue')}
                            className="px-2.5 py-1 text-[11px] font-semibold text-red-800 bg-white border border-red-300 rounded hover:bg-red-100 cursor-pointer"
                          >
                            Replace Photos
                          </button>
                          <button
                            type="button"
                            onClick={onClose}
                            className="px-2.5 py-1 text-[11px] font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-100 cursor-pointer"
                          >
                            Close Scanner
                          </button>
                        </div>
                      </div>
                    ) : lockedTargetCheck.status === 'match' && lockedTargetCheck.confidence === 'exact' ? (
                      <div
                        data-testid="locked-employee-match-banner"
                        className="flex items-center gap-2 px-3 py-2 rounded-md bg-emerald-50 border border-emerald-200 text-xs text-emerald-800"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" aria-hidden="true" />
                        <span>
                          Verified card owner: <strong className="font-semibold">{initialTargetEmployee.name}</strong>
                        </span>
                      </div>
                    ) : (
                      <div
                        data-testid="locked-employee-caution-banner"
                        className="flex items-start gap-2 px-3 py-2 rounded-md bg-amber-50 border border-amber-200 text-xs text-amber-900"
                      >
                        <Info className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" aria-hidden="true" />
                        <span>
                          {lockedTargetCheck.status === 'match'
                            ? `Partial name match (another employee may share this surname). Confirm these pages belong to ${initialTargetEmployee.name} before saving.`
                            : `No name header detected (continuation page). Confirm these rows belong to ${initialTargetEmployee.name} before saving.`}
                        </span>
                      </div>
                    )
                  )}

                  {!isLockedToTarget && mode === 'create' && suggestedMatch && (
                    <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-md bg-amber-50 border border-amber-200 text-xs text-amber-900">
                      <span>
                        Matches existing card:{' '}
                        <strong className="font-semibold">{suggestedMatch.employee.name}</strong>
                        {suggestedMatch.employee.position
                          ? ` (${suggestedMatch.employee.position})`
                          : ''}
                        .
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleSwitchMode('append', suggestedMatch.employee.id)}
                          className="px-2 py-1 text-[11px] font-semibold text-[#1E3A5F] bg-white border border-amber-300 rounded hover:bg-amber-100 cursor-pointer"
                        >
                          Switch to Append
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSwitchMode('replace', suggestedMatch.employee.id)}
                          className="px-2 py-1 text-[11px] font-semibold text-red-700 bg-white border border-amber-300 rounded hover:bg-red-50 cursor-pointer"
                        >
                          Switch to Replace
                        </button>
                      </div>
                    </div>
                  )}

                  {mode !== 'create' && (
                    <div className="space-y-2">
                      {isLockedToTarget && initialTargetEmployee ? (
                        <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                          <span className="text-xs font-medium text-slate-600 shrink-0">
                            Employee Card:
                          </span>
                          <div
                            data-testid="locked-target-employee-display"
                            className="flex-1 min-w-0 inline-flex items-center gap-2 px-2.5 py-1.5 text-xs bg-slate-100 border border-slate-300 rounded-md text-slate-900 font-medium"
                          >
                            <Lock className="w-3.5 h-3.5 text-slate-500 shrink-0" aria-hidden="true" />
                            <span className="truncate">
                              {initialTargetEmployee.name} (Card #{initialTargetEmployee.cardNumber || '—'} ·{' '}
                              {initialTargetEmployee.entries.length}{' '}
                              {initialTargetEmployee.entries.length === 1 ? 'row' : 'rows'})
                            </span>
                          </div>
                        </div>
                      ) : (
                        <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                          <label
                            htmlFor="scan-target-employee"
                            className="text-xs font-medium text-slate-600 shrink-0"
                          >
                            Employee Card:
                          </label>
                          <select
                            id="scan-target-employee"
                            value={targetEmployeeId}
                            onChange={(e) => {
                              const nextId = e.target.value;
                              setTargetEmployeeId(nextId);
                              setConfirmReplace(false);
                              syncPositionHistoryForTarget(mode, nextId);
                            }}
                            className="flex-1 min-w-0 px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#1E3A5F] focus:ring-1 focus:ring-[#1E3A5F]/30"
                          >
                            <option value="">— Select existing employee —</option>
                            {employees.map((emp) => (
                              <option key={emp.id} value={emp.id}>
                                {emp.name} (Card #{emp.cardNumber || '—'} · {emp.entries.length}{' '}
                                {emp.entries.length === 1 ? 'row' : 'rows'})
                              </option>
                            ))}
                          </select>
                        </div>
                      )}

                      {hasScannedHeader && (
                        <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={updateExistingHeader}
                            onChange={(e) => {
                              setUpdateExistingHeader(e.target.checked);
                              setIsHeaderExpanded(e.target.checked);
                            }}
                            className="rounded border-slate-300 text-[#1E3A5F] focus:ring-[#1E3A5F]"
                          />
                          <span>Also update employee header details from the scanned front page</span>
                        </label>
                      )}

                      {mode === 'append' &&
                        !updateExistingHeader &&
                        selectedTargetEmployee &&
                        (() => {
                          const latestScannedPos =
                            scannedPositionHistory[scannedPositionHistory.length - 1]?.position ||
                            headerForm.position.trim().toUpperCase();
                          if (
                            !latestScannedPos ||
                            arePositionsEquivalent(
                              selectedTargetEmployee.position,
                              latestScannedPos,
                            )
                          ) {
                            return null;
                          }
                          return (
                            <div
                              data-testid="append-position-change-banner"
                              className="p-2.5 rounded-md bg-[#1E3A5F]/[0.05] border border-[#1E3A5F]/20 text-xs text-slate-800 space-y-2"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <label className="inline-flex items-start gap-2 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={applyPositionUpdate}
                                    onChange={(e) => setApplyPositionUpdate(e.target.checked)}
                                    data-testid="append-apply-position-checkbox"
                                    className="mt-0.5 rounded border-slate-300 text-[#1E3A5F] focus:ring-[#1E3A5F]"
                                  />
                                  <span>
                                    <span className="font-semibold text-[#1E3A5F]">
                                      Position change detected:
                                    </span>{' '}
                                    {selectedTargetEmployee.position || 'Blank'} &rarr;{' '}
                                    <strong className="font-semibold">{latestScannedPos}</strong>.
                                    Update current position &amp; save history.
                                  </span>
                                </label>
                                {applyPositionUpdate && (
                                  <button
                                    type="button"
                                    onClick={() => setIsEditingPositionHistory((prev) => !prev)}
                                    data-testid="append-edit-position-history-toggle"
                                    className="text-[11px] font-medium text-[#1E3A5F] hover:underline cursor-pointer shrink-0"
                                  >
                                    {isEditingPositionHistory ? 'Hide history' : 'Edit dates'}
                                  </button>
                                )}
                              </div>
                              {applyPositionUpdate && !isEditingPositionHistory && positionHistory.length > 0 && (
                                <p className="text-[11px] text-slate-600 sm:pl-5 truncate">
                                  {positionHistory
                                    .map((entry) => formatPositionHistoryEntryLabel(entry))
                                    .join(' → ')}
                                </p>
                              )}
                              {applyPositionUpdate && isEditingPositionHistory && (
                                <div className="sm:pl-5 pt-1">
                                  <PositionHistoryEditor
                                    entries={positionHistory}
                                    onChange={setPositionHistory}
                                    compact
                                    idPrefix="scan-append"
                                  />
                                </div>
                              )}
                            </div>
                          );
                        })()}

                      {mode === 'append' && selectedTargetEmployee && selectedTargetSummary && (
                        <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-md px-2.5 py-1.5">
                          Starting from current card balance:{' '}
                          <span className="font-mono font-semibold tabular-nums text-[#1E3A5F]">
                            VL {formatLeaveBalance(selectedTargetSummary.vlBalance)}
                          </span>{' '}
                          ·{' '}
                          <span className="font-mono font-semibold tabular-nums text-emerald-700">
                            SL {formatLeaveBalance(selectedTargetSummary.slBalance)}
                          </span>
                        </p>
                      )}

                      {mode === 'replace' &&
                        selectedTargetEmployee &&
                        selectedTargetEmployee.entries.length > 0 && (
                          <div className="p-2.5 rounded-md bg-red-50 border border-red-200 text-xs text-red-800 space-y-1.5">
                            <p className="font-medium">
                              Replacing all rows will remove {selectedTargetEmployee.entries.length}{' '}
                              existing{' '}
                              {selectedTargetEmployee.entries.length === 1 ? 'entry' : 'entries'} on{' '}
                              {selectedTargetEmployee.name}&apos;s card and update the opening balance.
                            </p>
                            <label className="inline-flex items-center gap-2 font-semibold cursor-pointer">
                              <input
                                type="checkbox"
                                checked={confirmReplace}
                                onChange={(e) => setConfirmReplace(e.target.checked)}
                                className="rounded border-red-400 text-red-700 focus:ring-red-600"
                              />
                              <span>
                                I confirm replacing {selectedTargetEmployee.entries.length} existing{' '}
                                {selectedTargetEmployee.entries.length === 1 ? 'entry' : 'entries'}
                              </span>
                            </label>
                          </div>
                        )}
                    </div>
                  )}
                </section>

                {/* Employee Header & Opening Balance Section */}
                {(mode !== 'append' || updateExistingHeader) && (
                  <section
                    data-testid="review-employee-header"
                    className="bg-white border border-slate-200 rounded-lg overflow-hidden"
                  >
                    <button
                      type="button"
                      onClick={() => setIsHeaderExpanded((prev) => !prev)}
                      aria-expanded={isHeaderExpanded}
                      className="w-full px-3 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2 text-left cursor-pointer hover:bg-slate-100/70"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-xs font-semibold text-slate-800">
                          {mode === 'create' || updateExistingHeader
                            ? 'Employee Header & Opening Balance'
                            : 'Opening Balance (BAL. BROUGHT FORWARD)'}
                        </span>
                        {!isHeaderExpanded && headerForm.name && (
                          <span className="text-xs text-slate-500 truncate">
                            — {headerForm.name}
                          </span>
                        )}
                      </div>
                      {isHeaderExpanded ? (
                        <ChevronUp className="w-4 h-4 text-slate-500 shrink-0" aria-hidden="true" />
                      ) : (
                        <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" aria-hidden="true" />
                      )}
                    </button>

                    {isHeaderExpanded && (
                      <div className="p-3 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2.5 text-xs">
                        {(mode === 'create' || updateExistingHeader) && (
                          <>
                            <div className="sm:col-span-2">
                              <label
                                htmlFor="scan-hdr-name"
                                className="block text-[11px] font-medium text-slate-600 mb-0.5"
                              >
                                Employee Name{' '}
                                {mode === 'create' && <span className="text-red-600">*</span>}
                              </label>
                              <input
                                id="scan-hdr-name"
                                type="text"
                                value={headerForm.name}
                                onChange={(e) => {
                                  setHeaderForm((prev) => ({ ...prev, name: e.target.value }));
                                  if (missingNameError) setMissingNameError(false);
                                }}
                                placeholder="SURNAME, Firstname M."
                                className={`w-full px-2.5 py-1.5 text-xs border rounded-md focus:outline-none focus:ring-1 ${
                                  missingNameError
                                    ? 'border-red-500 bg-red-50/40 focus:ring-red-500/30'
                                    : 'border-slate-300 focus:border-[#1E3A5F] focus:ring-[#1E3A5F]/30'
                                }`}
                              />
                            </div>

                            <div>
                              <label
                                htmlFor="scan-hdr-card"
                                className="block text-[11px] font-medium text-slate-600 mb-0.5"
                              >
                                Card No.
                              </label>
                              <input
                                id="scan-hdr-card"
                                type="text"
                                value={headerForm.cardNumber}
                                onChange={(e) =>
                                  setHeaderForm((prev) => ({ ...prev, cardNumber: e.target.value }))
                                }
                                placeholder={nextCardNumber || 'A-01'}
                                className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-md focus:outline-none focus:border-[#1E3A5F] focus:ring-1 focus:ring-[#1E3A5F]/30"
                              />
                            </div>

                            <div>
                              <label
                                htmlFor="scan-hdr-position"
                                className="block text-[11px] font-medium text-slate-600 mb-0.5"
                              >
                                Position
                              </label>
                              <input
                                id="scan-hdr-position"
                                type="text"
                                value={headerForm.position}
                                onChange={(e) =>
                                  setHeaderForm((prev) => ({ ...prev, position: e.target.value }))
                                }
                                placeholder="GOA-I / CLERK III"
                                className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md focus:outline-none focus:border-[#1E3A5F] focus:ring-1 focus:ring-[#1E3A5F]/30"
                              />
                            </div>

                            <div>
                              <label
                                htmlFor="scan-hdr-status"
                                className="block text-[11px] font-medium text-slate-600 mb-0.5"
                              >
                                Employment Status
                              </label>
                              <select
                                id="scan-hdr-status"
                                value={headerForm.employmentStatus}
                                onChange={(e) =>
                                  setHeaderForm((prev) => ({
                                    ...prev,
                                    employmentStatus: e.target.value,
                                  }))
                                }
                                className="w-full px-2 py-1.5 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#1E3A5F]"
                              >
                                <option value="">Not specified</option>
                                {EMPLOYMENT_STATUS_OPTIONS.map((opt) => (
                                  <option key={opt} value={opt}>
                                    {opt}
                                  </option>
                                ))}
                                {headerForm.employmentStatus &&
                                  !(EMPLOYMENT_STATUS_OPTIONS as readonly string[]).includes(
                                    headerForm.employmentStatus,
                                  ) && (
                                    <option value={headerForm.employmentStatus}>
                                      {headerForm.employmentStatus}
                                    </option>
                                  )}
                              </select>
                            </div>

                            <div>
                              <label
                                htmlFor="scan-hdr-civil"
                                className="block text-[11px] font-medium text-slate-600 mb-0.5"
                              >
                                Civil Status
                              </label>
                              <select
                                id="scan-hdr-civil"
                                value={headerForm.civilStatus}
                                onChange={(e) =>
                                  setHeaderForm((prev) => ({
                                    ...prev,
                                    civilStatus: e.target.value,
                                  }))
                                }
                                className="w-full px-2 py-1.5 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#1E3A5F]"
                              >
                                <option value="">Not specified</option>
                                {CIVIL_STATUS_OPTIONS.map((opt) => (
                                  <option key={opt} value={opt}>
                                    {opt}
                                  </option>
                                ))}
                                {headerForm.civilStatus &&
                                  !(CIVIL_STATUS_OPTIONS as readonly string[]).includes(
                                    headerForm.civilStatus,
                                  ) && (
                                    <option value={headerForm.civilStatus}>
                                      {headerForm.civilStatus}
                                    </option>
                                  )}
                              </select>
                            </div>

                            <div>
                              <label
                                htmlFor="scan-hdr-entrance"
                                className="block text-[11px] font-medium text-slate-600 mb-0.5"
                              >
                                Entrance to Duty
                              </label>
                              <input
                                id="scan-hdr-entrance"
                                type="text"
                                value={headerForm.entranceToDuty}
                                onChange={(e) =>
                                  setHeaderForm((prev) => ({
                                    ...prev,
                                    entranceToDuty: e.target.value,
                                  }))
                                }
                                placeholder="6/16/14"
                                className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md focus:outline-none focus:border-[#1E3A5F]"
                              />
                            </div>

                            <div>
                              <label
                                htmlFor="scan-hdr-office"
                                className="block text-[11px] font-medium text-slate-600 mb-0.5"
                              >
                                Directorate / Office
                              </label>
                              <input
                                id="scan-hdr-office"
                                type="text"
                                value={headerForm.directorateOffice}
                                onChange={(e) =>
                                  setHeaderForm((prev) => ({
                                    ...prev,
                                    directorateOffice: e.target.value,
                                  }))
                                }
                                placeholder="DDN"
                                className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md focus:outline-none focus:border-[#1E3A5F]"
                              />
                            </div>

                            <div className="sm:col-span-2">
                              <label
                                htmlFor="scan-hdr-section"
                                className="block text-[11px] font-medium text-slate-600 mb-0.5"
                              >
                                Branch Section
                              </label>
                              <select
                                id="scan-hdr-section"
                                value={headerForm.section}
                                onChange={(e) =>
                                  setHeaderForm((prev) => ({
                                    ...prev,
                                    section: e.target.value as EmployeeSectionCode,
                                  }))
                                }
                                className="w-full px-2 py-1.5 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#1E3A5F]"
                              >
                                <option value="">Unassigned</option>
                                {NFA_SECTIONS.map((sec) => (
                                  <option key={sec.code} value={sec.code}>
                                    {sec.code} — {sec.name}
                                  </option>
                                ))}
                              </select>
                            </div>
                          </>
                        )}

                        {mode !== 'append' && (
                          <>
                            <div>
                              <label
                                htmlFor="scan-opening-vl"
                                className="block text-[11px] font-medium text-slate-600 mb-0.5"
                              >
                                Opening VL Balance
                              </label>
                              <input
                                id="scan-opening-vl"
                                type="number"
                                step="0.001"
                                min="0"
                                value={openingVlStr}
                                onChange={(e) => setOpeningVlStr(e.target.value)}
                                className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums text-[#1E3A5F] border border-slate-300 rounded-md focus:outline-none focus:border-[#1E3A5F]"
                              />
                            </div>
                            <div>
                              <label
                                htmlFor="scan-opening-sl"
                                className="block text-[11px] font-medium text-slate-600 mb-0.5"
                              >
                                Opening SL Balance
                              </label>
                              <input
                                id="scan-opening-sl"
                                type="number"
                                step="0.001"
                                min="0"
                                value={openingSlStr}
                                onChange={(e) => setOpeningSlStr(e.target.value)}
                                className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums text-emerald-700 border border-slate-300 rounded-md focus:outline-none focus:border-[#1E3A5F]"
                              />
                            </div>
                          </>
                        )}

                        {(mode === 'create' || updateExistingHeader) && (
                          <div className="sm:col-span-2 xl:col-span-4 pt-2 mt-0.5 border-t border-slate-200 space-y-2">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-[11px] font-semibold text-slate-700">
                                Position History
                                {positionHistory.length > 1 && (
                                  <span className="ml-1.5 font-normal text-[#1E3A5F]">
                                    ({positionHistory.length} positions detected across scanned
                                    cards)
                                  </span>
                                )}
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  if (!isEditingPositionHistory && positionHistory.length === 0) {
                                    setPositionHistory([
                                      { position: '', effectiveDate: '', cardNumber: '' },
                                    ]);
                                  }
                                  setIsEditingPositionHistory((prev) => !prev);
                                }}
                                data-testid="scan-header-position-history-toggle"
                                className="inline-flex items-center gap-1 text-[11px] font-medium text-[#1E3A5F] hover:underline cursor-pointer"
                              >
                                {isEditingPositionHistory
                                  ? 'Hide'
                                  : positionHistory.length > 0
                                    ? 'Edit history'
                                    : '+ Add position history'}
                              </button>
                            </div>
                            {!isEditingPositionHistory && positionHistory.length > 1 && (
                              <p
                                data-testid="scan-header-position-history-summary"
                                className="text-[11px] text-slate-600"
                              >
                                {positionHistory
                                  .map((entry) => formatPositionHistoryEntryLabel(entry))
                                  .join(' → ')}
                              </p>
                            )}
                            {isEditingPositionHistory && (
                              <PositionHistoryEditor
                                entries={positionHistory}
                                onChange={setPositionHistory}
                                compact
                                idPrefix="scan-header"
                              />
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </section>
                )}

                {/* Collapsible Scan Notices (default collapsed, never blocks the table) */}
                {activeWarnings.length > 0 && (
                  <div className="rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700 overflow-hidden">
                    <button
                      type="button"
                      onClick={() => setShowNotices((prev) => !prev)}
                      aria-expanded={showNotices}
                      data-testid="scan-notices-toggle"
                      className="w-full px-3 py-1.5 flex items-center justify-between gap-2 text-left hover:bg-slate-100/80 cursor-pointer"
                    >
                      <span className="inline-flex items-center gap-1.5 font-medium text-slate-700">
                        <Info className="w-3.5 h-3.5 text-slate-500 shrink-0" aria-hidden="true" />
                        <span>
                          {activeWarnings.length}{' '}
                          {activeWarnings.length === 1 ? 'scan notice' : 'scan notices'}
                        </span>
                      </span>
                      {showNotices ? (
                        <ChevronUp className="w-3.5 h-3.5 text-slate-500 shrink-0" aria-hidden="true" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5 text-slate-500 shrink-0" aria-hidden="true" />
                      )}
                    </button>
                    {showNotices && (
                      <ul
                        role="status"
                        className="px-3 pb-2 pt-1 border-t border-slate-200 space-y-1 text-[11px] text-slate-600"
                      >
                        {activeWarnings.map((warning, i) => (
                          <li key={i}>{warning}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}

                {/* Summary & Column Filter Toolbar */}
                <div className="bg-white border border-slate-200 rounded-lg px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setRowFilter('all')}
                      aria-pressed={rowFilter === 'all'}
                      className={`px-2.5 py-1 font-medium rounded-md border cursor-pointer ${
                        rowFilter === 'all'
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      All Rows ({rows.length})
                    </button>
                    {attentionFilterCount > 0 && (
                      <button
                        type="button"
                        onClick={() => setRowFilter('attention')}
                        aria-pressed={rowFilter === 'attention'}
                        data-testid="filter-needs-check"
                        className={`px-2.5 py-1 font-medium rounded-md border cursor-pointer ${
                          rowFilter === 'attention'
                            ? 'bg-amber-700 text-white border-amber-700'
                            : 'bg-amber-50 text-amber-900 border-amber-300 hover:bg-amber-100'
                        }`}
                      >
                        Faint / Flagged ({attentionFilterCount})
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setShowExtraCols((prev) => !prev)}
                      aria-pressed={showExtraCols}
                      data-testid="toggle-extra-cols"
                      className={`px-2.5 py-1 font-medium rounded-md border cursor-pointer ${
                        showExtraCols
                          ? 'bg-[#1E3A5F] text-white border-[#1E3A5F]'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      W/O Pay &amp; Remarks
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span
                      data-testid="reconciliation-status"
                      className="inline-flex items-center gap-1 font-medium text-emerald-700"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>
                        Copied literally from {donePagesCount}{' '}
                        {donePagesCount === 1 ? 'page' : 'pages'}
                      </span>
                      {reconciliation.reviewCount > 0 && (
                        <span className="text-amber-800">
                          · {reconciliation.reviewCount} faint
                        </span>
                      )}
                    </span>

                    <span className="font-mono tabular-nums text-slate-700 sm:border-l sm:border-slate-200 sm:pl-3">
                      Ending:{' '}
                      <strong className="text-[#1E3A5F]" data-testid="review-ending-vl">
                        VL {formatLeaveBalance(reconciliation.endingVl)}
                      </strong>{' '}
                      ·{' '}
                      <strong className="text-emerald-700" data-testid="review-ending-sl">
                        SL {formatLeaveBalance(reconciliation.endingSl)}
                      </strong>
                    </span>
                  </div>
                </div>

                {/* Dense Editable Ledger Table */}
                <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
                  <div data-testid="review-table-wrapper" className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-[11px]">
                      <thead className="bg-slate-100 border-b border-slate-200 text-[10px] font-semibold text-slate-600">
                        <tr>
                          <th className="px-1 py-2 w-6 text-center">
                            <span className="sr-only">Include row</span>
                          </th>
                          {pages.length > 1 && (
                            <th className="px-0.5 py-2 w-7 text-center">Pg</th>
                          )}
                          <th className="px-0.5 py-2 w-12">Year</th>
                          <th className="px-0.5 py-2 w-[74px]">Period</th>
                          <th className="px-1 py-2 min-w-[110px]">Particulars</th>
                          <th className="px-0.5 py-2 text-right whitespace-nowrap text-[#1E3A5F]">
                            VL Earn
                          </th>
                          <th className="px-0.5 py-2 text-right whitespace-nowrap text-[#1E3A5F]">
                            VL W/Pay
                          </th>
                          <th className="px-1 py-2 text-right whitespace-nowrap text-[#1E3A5F] bg-[#1E3A5F]/[0.04]">
                            VL Bal.
                          </th>
                          {showExtraCols && (
                            <>
                              <th className="px-0.5 py-2 text-right whitespace-nowrap text-[#1E3A5F]">
                                VL W/O Pay
                              </th>
                              <th className="px-1 py-2 text-left whitespace-nowrap text-[#1E3A5F] min-w-[90px]">
                                VL Remarks
                              </th>
                            </>
                          )}
                          <th className="px-0.5 py-2 text-right whitespace-nowrap text-emerald-800">
                            SL Earn
                          </th>
                          <th className="px-0.5 py-2 text-right whitespace-nowrap text-emerald-800">
                            SL W/Pay
                          </th>
                          <th className="px-1 py-2 text-right whitespace-nowrap text-emerald-800 bg-emerald-50/70">
                            SL Bal.
                          </th>
                          {showExtraCols && (
                            <>
                              <th className="px-0.5 py-2 text-right whitespace-nowrap text-emerald-800">
                                SL W/O Pay
                              </th>
                              <th className="px-1 py-2 text-left whitespace-nowrap text-emerald-800 min-w-[90px]">
                                SL Remarks
                              </th>
                            </>
                          )}
                          <th className="px-0.5 py-2 w-[50px] text-center">Type</th>
                          <th className="px-0.5 py-2 w-11 text-right">
                            <span className="sr-only">Actions</span>
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {visibleRows.length === 0 ? (
                          <tr>
                            <td
                              colSpan={(pages.length > 1 ? 13 : 12) + (showExtraCols ? 4 : 0)}
                              className="px-4 py-8 text-center text-xs text-slate-500"
                            >
                              {rowFilter === 'attention'
                                ? 'No faint or flagged rows.'
                                : 'No ledger rows extracted yet. Add a row below or go back to scan another photo.'}
                            </td>
                          </tr>
                        ) : (
                          visibleRows.map((row, visibleIdx) => {
                            const rowNum = visibleIdx + 1;
                            const isActive = activeRowId === row.id;
                            const rowBg = !row.included
                              ? 'bg-slate-50/80 text-slate-400'
                              : row.rowKind === 'brought_forward'
                                ? 'bg-slate-100/80 font-medium'
                                : row.rowKind === 'subtotal'
                                  ? 'bg-slate-50 italic'
                                  : row.rowKind === 'note'
                                    ? 'bg-amber-50/25 italic'
                                    : row.rowStatus === 'review'
                                      ? 'bg-amber-50/40'
                                      : isActive
                                        ? 'bg-[#1E3A5F]/[0.04]'
                                        : 'bg-white hover:bg-slate-50/70';

                            return (
                              <tr
                                key={row.id}
                                data-testid={`scan-row-${row.id}`}
                                data-row-status={row.rowStatus}
                                data-row-kind={row.rowKind}
                                onClick={() => handleFocusRow(row)}
                                className={`align-top transition-colors ${rowBg}`}
                              >
                                <td className="px-1 py-1.5 text-center">
                                  <input
                                    type="checkbox"
                                    checked={row.included}
                                    aria-label={`Include row ${rowNum}`}
                                    onChange={(e) =>
                                      updateRow(row.id, (prev) => ({
                                        ...prev,
                                        included: e.target.checked,
                                      }))
                                    }
                                    className="mt-1 rounded border-slate-300 text-[#1E3A5F] focus:ring-[#1E3A5F] cursor-pointer"
                                  />
                                </td>

                                {pages.length > 1 && (
                                  <td className="px-0.5 py-1.5 text-center">
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setActivePhotoPageNumber(row.pageNumber);
                                        setMobileReviewTab('photo');
                                      }}
                                      aria-label={`View page ${row.pageNumber} photo for row ${rowNum}`}
                                      className="px-1 py-0.5 text-[10px] font-mono font-semibold text-slate-600 bg-slate-100 border border-slate-200 rounded hover:bg-[#1E3A5F] hover:text-white hover:border-[#1E3A5F] cursor-pointer"
                                    >
                                      P{row.pageNumber}
                                    </button>
                                  </td>
                                )}

                                <td className="px-0.5 py-1">
                                  <input
                                    type="text"
                                    value={row.year}
                                    disabled={!row.included}
                                    aria-label={`Row ${rowNum} Year`}
                                    onFocus={() => handleFocusRow(row)}
                                    onChange={(e) =>
                                      updateRow(row.id, (prev) => ({
                                        ...prev,
                                        year: e.target.value.slice(0, 10),
                                      }))
                                    }
                                    className="w-[44px] px-1 py-1 text-[11px] font-mono tabular-nums rounded border border-transparent bg-transparent hover:border-slate-300 focus:bg-white focus:border-[#1E3A5F] focus:outline-none disabled:opacity-40"
                                  />
                                </td>

                                <td className="px-0.5 py-1">
                                  <input
                                    type="text"
                                    value={row.period}
                                    disabled={!row.included}
                                    aria-label={`Row ${rowNum} Period`}
                                    onFocus={() => handleFocusRow(row)}
                                    onChange={(e) =>
                                      updateRow(row.id, (prev) => ({
                                        ...prev,
                                        period: e.target.value.slice(0, 40),
                                      }))
                                    }
                                    className="w-[72px] px-1 py-1 text-[11px] font-mono rounded border border-transparent bg-transparent hover:border-slate-300 focus:bg-white focus:border-[#1E3A5F] focus:outline-none disabled:opacity-40"
                                  />
                                </td>

                                <td className="px-0.5 py-1">
                                  <input
                                    type="text"
                                    value={row.particulars}
                                    disabled={!row.included}
                                    aria-label={`Row ${rowNum} Particulars`}
                                    onFocus={() => handleFocusRow(row)}
                                    onChange={(e) =>
                                      updateRow(row.id, (prev) => ({
                                        ...prev,
                                        particulars: e.target.value.slice(0, 300),
                                      }))
                                    }
                                    className="w-full min-w-[130px] px-1 py-1 text-[11px] text-slate-800 rounded border border-transparent bg-transparent hover:border-slate-300 focus:bg-white focus:border-[#1E3A5F] focus:outline-none disabled:opacity-40"
                                  />
                                  {row.note && (
                                    <p
                                      className="px-1 text-[10px] text-slate-500 leading-tight truncate max-w-[200px]"
                                      title={row.note}
                                    >
                                      {row.note}
                                    </p>
                                  )}
                                </td>

                                <td className="px-0.5 py-1 text-right">
                                  <input
                                    type="text"
                                    value={row.vlEarnedText}
                                    disabled={!row.included}
                                    aria-label={`Row ${rowNum} VL Earned`}
                                    onFocus={() => handleFocusRow(row)}
                                    onChange={(e) => {
                                      const val = e.target.value.slice(0, 30);
                                      updateRow(row.id, (prev) => ({
                                        ...prev,
                                        vlEarnedText: val,
                                        vlEarned:
                                          prev.rowKind === 'entry'
                                            ? (parseHandwrittenLeaveNumber(val) ?? 0)
                                            : 0,
                                      }));
                                    }}
                                    className="w-[50px] px-1 py-1 text-right text-[11px] font-mono tabular-nums text-slate-900 bg-transparent border border-transparent rounded hover:border-slate-300 focus:bg-white focus:border-[#1E3A5F] focus:outline-none disabled:opacity-40"
                                  />
                                </td>

                                <td className="px-0.5 py-1 text-right">
                                  <input
                                    type="text"
                                    value={row.vlDeductionText}
                                    disabled={!row.included}
                                    aria-label={`Row ${rowNum} VL W/Pay`}
                                    onFocus={() => handleFocusRow(row)}
                                    onChange={(e) => {
                                      const val = e.target.value.slice(0, 30);
                                      updateRow(row.id, (prev) => ({
                                        ...prev,
                                        vlDeductionText: val,
                                        vlDeduction:
                                          prev.rowKind === 'entry' && !prev.isNonDeductible
                                            ? (parseHandwrittenLeaveNumber(val) ?? 0)
                                            : 0,
                                      }));
                                    }}
                                    className={`w-[50px] px-1 py-1 text-right text-[11px] font-mono tabular-nums bg-transparent border border-transparent rounded hover:border-slate-300 focus:bg-white focus:border-[#1E3A5F] focus:outline-none disabled:opacity-40 ${
                                      row.vlDeduction > 0
                                        ? 'text-red-700 font-medium'
                                        : 'text-slate-700'
                                    }`}
                                  />
                                </td>

                                <td className="px-0.5 py-1 text-right bg-[#1E3A5F]/[0.03]">
                                  <input
                                    type="text"
                                    value={row.vlBalanceText}
                                    disabled={!row.included}
                                    aria-label={`Row ${rowNum} VL Balance`}
                                    onFocus={() => handleFocusRow(row)}
                                    onChange={(e) => {
                                      const val = e.target.value.slice(0, 40);
                                      updateRow(row.id, (prev) => ({
                                        ...prev,
                                        vlBalanceText: val,
                                        printedVlBalance: parseSignedHandwrittenBalance(val),
                                      }));
                                    }}
                                    className="w-[56px] px-1 py-1 text-right text-[11px] font-mono font-semibold tabular-nums text-[#1E3A5F] bg-transparent border border-transparent rounded hover:border-slate-300 focus:bg-white focus:border-[#1E3A5F] focus:outline-none disabled:opacity-40"
                                  />
                                </td>

                                {showExtraCols && (
                                  <>
                                    <td className="px-0.5 py-1 text-right">
                                      <input
                                        type="text"
                                        value={row.vlWopay}
                                        disabled={!row.included}
                                        aria-label={`Row ${rowNum} VL W/O Pay`}
                                        onFocus={() => handleFocusRow(row)}
                                        onChange={(e) =>
                                          updateRow(row.id, (prev) => ({
                                            ...prev,
                                            vlWopay: e.target.value.slice(0, 40),
                                          }))
                                        }
                                        className="w-[52px] px-1 py-1 text-right text-[11px] font-mono tabular-nums text-slate-800 bg-transparent border border-transparent rounded hover:border-slate-300 focus:bg-white focus:border-[#1E3A5F] focus:outline-none disabled:opacity-40"
                                      />
                                    </td>
                                    <td className="px-0.5 py-1">
                                      <input
                                        type="text"
                                        value={row.vlRemarks}
                                        disabled={!row.included}
                                        aria-label={`Row ${rowNum} VL Remarks`}
                                        onFocus={() => handleFocusRow(row)}
                                        onChange={(e) =>
                                          updateRow(row.id, (prev) => ({
                                            ...prev,
                                            vlRemarks: e.target.value.slice(0, 200),
                                          }))
                                        }
                                        className="w-full min-w-[84px] px-1 py-1 text-[11px] text-slate-700 bg-transparent border border-transparent rounded hover:border-slate-300 focus:bg-white focus:border-[#1E3A5F] focus:outline-none disabled:opacity-40"
                                      />
                                    </td>
                                  </>
                                )}

                                <td className="px-0.5 py-1 text-right">
                                  <input
                                    type="text"
                                    value={row.slEarnedText}
                                    disabled={!row.included}
                                    aria-label={`Row ${rowNum} SL Earned`}
                                    onFocus={() => handleFocusRow(row)}
                                    onChange={(e) => {
                                      const val = e.target.value.slice(0, 30);
                                      updateRow(row.id, (prev) => ({
                                        ...prev,
                                        slEarnedText: val,
                                        slEarned:
                                          prev.rowKind === 'entry'
                                            ? (parseHandwrittenLeaveNumber(val) ?? 0)
                                            : 0,
                                      }));
                                    }}
                                    className="w-[50px] px-1 py-1 text-right text-[11px] font-mono tabular-nums text-emerald-800 bg-transparent border border-transparent rounded hover:border-slate-300 focus:bg-white focus:border-[#1E3A5F] focus:outline-none disabled:opacity-40"
                                  />
                                </td>

                                <td className="px-0.5 py-1 text-right">
                                  <input
                                    type="text"
                                    value={row.slDeductionText}
                                    disabled={!row.included}
                                    aria-label={`Row ${rowNum} SL W/Pay`}
                                    onFocus={() => handleFocusRow(row)}
                                    onChange={(e) => {
                                      const val = e.target.value.slice(0, 30);
                                      updateRow(row.id, (prev) => ({
                                        ...prev,
                                        slDeductionText: val,
                                        slDeduction:
                                          prev.rowKind === 'entry' && !prev.isNonDeductible
                                            ? (parseHandwrittenLeaveNumber(val) ?? 0)
                                            : 0,
                                      }));
                                    }}
                                    className={`w-[50px] px-1 py-1 text-right text-[11px] font-mono tabular-nums bg-transparent border border-transparent rounded hover:border-slate-300 focus:bg-white focus:border-[#1E3A5F] focus:outline-none disabled:opacity-40 ${
                                      row.slDeduction > 0
                                        ? 'text-red-700 font-medium'
                                        : 'text-slate-700'
                                    }`}
                                  />
                                </td>

                                <td className="px-0.5 py-1 text-right bg-emerald-50/40">
                                  <input
                                    type="text"
                                    value={row.slBalanceText}
                                    disabled={!row.included}
                                    aria-label={`Row ${rowNum} SL Balance`}
                                    onFocus={() => handleFocusRow(row)}
                                    onChange={(e) => {
                                      const val = e.target.value.slice(0, 40);
                                      updateRow(row.id, (prev) => ({
                                        ...prev,
                                        slBalanceText: val,
                                        printedSlBalance: parseSignedHandwrittenBalance(val),
                                      }));
                                    }}
                                    className="w-[56px] px-1 py-1 text-right text-[11px] font-mono font-semibold tabular-nums text-emerald-800 bg-transparent border border-transparent rounded hover:border-slate-300 focus:bg-white focus:border-[#1E3A5F] focus:outline-none disabled:opacity-40"
                                  />
                                </td>

                                {showExtraCols && (
                                  <>
                                    <td className="px-0.5 py-1 text-right">
                                      <input
                                        type="text"
                                        value={row.slWopay}
                                        disabled={!row.included}
                                        aria-label={`Row ${rowNum} SL W/O Pay`}
                                        onFocus={() => handleFocusRow(row)}
                                        onChange={(e) =>
                                          updateRow(row.id, (prev) => ({
                                            ...prev,
                                            slWopay: e.target.value.slice(0, 40),
                                          }))
                                        }
                                        className="w-[52px] px-1 py-1 text-right text-[11px] font-mono tabular-nums text-slate-800 bg-transparent border border-transparent rounded hover:border-slate-300 focus:bg-white focus:border-[#1E3A5F] focus:outline-none disabled:opacity-40"
                                      />
                                    </td>
                                    <td className="px-0.5 py-1">
                                      <input
                                        type="text"
                                        value={row.slRemarks}
                                        disabled={!row.included}
                                        aria-label={`Row ${rowNum} SL Remarks`}
                                        onFocus={() => handleFocusRow(row)}
                                        onChange={(e) =>
                                          updateRow(row.id, (prev) => ({
                                            ...prev,
                                            slRemarks: e.target.value.slice(0, 200),
                                          }))
                                        }
                                        className="w-full min-w-[84px] px-1 py-1 text-[11px] text-slate-700 bg-transparent border border-transparent rounded hover:border-slate-300 focus:bg-white focus:border-[#1E3A5F] focus:outline-none disabled:opacity-40"
                                      />
                                    </td>
                                  </>
                                )}

                                <td className="px-0.5 py-1.5 text-center whitespace-nowrap">
                                  {row.rowStatus === 'excluded' ? (
                                    <span className="text-[10px] text-slate-400">Skipped</span>
                                  ) : row.needsReview ? (
                                    (() => {
                                      const isAlignmentFlag = /alignment|merged|row|Particulars/i.test(
                                        row.note,
                                      );
                                      const label = isAlignmentFlag ? 'Check' : 'Faint';
                                      return (
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            updateRow(row.id, (prev) => ({
                                              ...prev,
                                              needsReview: false,
                                              note: isAlignmentFlag ? '' : prev.note,
                                            }));
                                          }}
                                          title={
                                            row.note
                                              ? `${row.note} — click to clear`
                                              : 'Faint handwriting — click to clear mark'
                                          }
                                          aria-label={`Clear ${label.toLowerCase()} mark on row ${rowNum}`}
                                          className="inline-flex items-center px-1.5 py-0.5 text-[10px] font-semibold text-amber-900 bg-amber-100 border border-amber-300 rounded hover:bg-emerald-100 hover:text-emerald-800 hover:border-emerald-300 cursor-pointer"
                                        >
                                          {label}
                                        </button>
                                      );
                                    })()
                                  ) : row.rowKind === 'brought_forward' ? (
                                    <span className="text-[10px] font-semibold text-[#1E3A5F] bg-[#1E3A5F]/10 px-1.5 py-0.5 rounded">
                                      BF
                                    </span>
                                  ) : row.rowKind === 'subtotal' ? (
                                    <span className="text-[10px] font-medium text-slate-600 bg-slate-200/70 px-1.5 py-0.5 rounded">
                                      Sub
                                    </span>
                                  ) : row.rowKind === 'note' ? (
                                    <span className="text-[10px] font-medium text-slate-600 bg-amber-100/70 px-1.5 py-0.5 rounded">
                                      Note
                                    </span>
                                  ) : row.isNonDeductible ? (
                                    <span className="text-[10px] font-medium text-sky-800 bg-sky-50 px-1.5 py-0.5 rounded">
                                      {formatNonDeductibleBadgeLabel(row.particulars)}
                                    </span>
                                  ) : (
                                    <span className="text-[10px] text-slate-300" aria-hidden="true">
                                      —
                                    </span>
                                  )}
                                </td>

                                <td className="px-0.5 py-1.5 text-right whitespace-nowrap">
                                  <div className="inline-flex items-center">
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        handleInsertRowBelow(row.id);
                                      }}
                                      aria-label={`Insert row below row ${rowNum}`}
                                      title="Insert row below"
                                      className="p-0.5 text-slate-400 hover:text-[#1E3A5F] hover:bg-slate-100 rounded cursor-pointer"
                                    >
                                      <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        handleDeleteRow(row.id);
                                      }}
                                      aria-label={`Delete row ${rowNum}`}
                                      title="Delete row"
                                      className="p-0.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded cursor-pointer"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>

                  <div className="px-3 py-2 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={handleAddRowAtEnd}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#1E3A5F] bg-white border border-slate-300 rounded-md hover:bg-slate-100 cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Add Row</span>
                    </button>
                    <span className="text-[11px] text-slate-500">
                      Click any cell to edit. Every value is saved literally as shown.
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Sticky Footer */}
        <footer className="px-4 sm:px-6 py-3 border-t border-slate-200 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0">
          <div className="min-w-0 flex-1 text-xs">
            {stage === 'queue' && (
              <p className="text-slate-500">
                Photos are processed on the server for transcription only and are not stored.
              </p>
            )}
            {stage === 'scanning' && (
              <p className="text-slate-500">
                Keep this window open while pages are being read.
              </p>
            )}
            {stage === 'review' && isImporting ? (
              <p role="status" aria-live="polite" className="text-[#1E3A5F] font-medium">
                {isImportSlow
                  ? `Still saving to the database — keep this window open; your rows will not be duplicated${
                      importProgress && importProgress.totalBatches > 1 && importProgress.completedBatches > 0
                        ? ` (${importProgress.completedBatches} of ${importProgress.totalBatches} batches saved)`
                        : ''
                    }.`
                  : importProgress?.phase === 'loading_existing'
                    ? 'Checking existing rows before replacing — keep this window open.'
                    : importProgress && importProgress.totalBatches > 1
                      ? `Saving ${importProgress.completedOps} of ${importProgress.totalOps} changes (batch ${Math.min(importProgress.completedBatches + 1, importProgress.totalBatches)} of ${importProgress.totalBatches}) — keep this window open.`
                      : `Saving ${reconciliation.includedCount} ${reconciliation.includedCount === 1 ? 'row' : 'rows'} to the database — keep this window open.`}
              </p>
            ) : stage === 'review' && (importError || validationErrors.length > 0) ? (
              <p role="alert" className="text-red-700 font-medium">
                {importError || validationErrors[0]}
              </p>
            ) : (
              stage === 'review' && (
                <p className="text-slate-500">
                  {reconciliation.includedCount} of {rows.length}{' '}
                  {rows.length === 1 ? 'row' : 'rows'} selected for import
                  {reconciliation.excludedCount > 0 ? ` (${reconciliation.excludedCount} skipped)` : ''}.
                </p>
              )
            )}
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 shrink-0 w-full sm:w-auto">
            {stage === 'queue' && (
              <>
                <button
                  type="button"
                  onClick={onClose}
                  className="flex-1 sm:flex-none px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-100 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => void runScanLoop(false)}
                  disabled={pages.length === 0 || isPreparingFiles || staticHostBlocked}
                  data-testid="start-full-card-scan-button"
                  className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#1E3A5F] rounded-md hover:bg-[#294973] disabled:opacity-50 cursor-pointer"
                >
                  <ScanLine className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>
                    Scan {pages.length} {pages.length === 1 ? 'Page' : 'Pages'}
                  </span>
                </button>
              </>
            )}

            {stage === 'review' && (
              <>
                <button
                  type="button"
                  onClick={() => setStage('queue')}
                  disabled={isImporting || rescanningPageNumber !== null}
                  className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-100 disabled:opacity-50 cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Back to Pages</span>
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  disabled={isImporting}
                  className="flex-1 sm:flex-none px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-100 disabled:opacity-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => void handleConfirmImport()}
                  disabled={isImporting || rescanningPageNumber !== null || isLockedMismatch}
                  data-testid="confirm-full-card-import-button"
                  title={
                    isLockedMismatch && initialTargetEmployee
                      ? `Blocked: scanned card does not match ${initialTargetEmployee.name}`
                      : undefined
                  }
                  className={`w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white rounded-md disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer ${
                    mode === 'replace'
                      ? 'bg-red-700 hover:bg-red-800'
                      : 'bg-[#1E3A5F] hover:bg-[#294973]'
                  }`}
                >
                  {isImporting ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                      <span>
                        {importProgress?.phase === 'loading_existing'
                          ? 'Preparing...'
                          : importProgress && importProgress.totalBatches > 1
                            ? `Saving (${Math.min(importProgress.completedBatches + 1, importProgress.totalBatches)}/${importProgress.totalBatches})...`
                            : 'Saving...'}
                      </span>
                    </>
                  ) : (
                    <>
                      <Check className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{primarySaveLabel}</span>
                    </>
                  )}
                </button>
              </>
            )}
          </div>
        </footer>
      </div>
    </div>
  );
}
