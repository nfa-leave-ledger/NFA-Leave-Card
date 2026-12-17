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
  Plus,
  RefreshCw,
  RotateCcw,
  RotateCw,
  ScanLine,
  SwitchCamera,
  Trash2,
  Upload,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { Employee, EmployeeSectionCode } from '../types/leave';
import { computeViewfinderCropRect } from '../utils/cameraCrop';
import {
  captureFullLeaveCardVideoFrame,
  isStaticHostWithoutApi,
  prepareLeaveCardScanImage,
  rotateImageDataUrl90,
  scanLeaveCardPageFromImage,
  type PreparedScanImage,
} from '../utils/clientCredentialScanner';
import {
  formatLeaveBalance,
  parseLeaveInput,
  summarizeLeaveBalances,
} from '../utils/leaveCalculator';
import {
  BALANCE_MATCH_TOLERANCE,
  MAX_SCANNED_PAGES,
  MAX_SCAN_NUMERIC_VALUE,
  findMatchingEmployeeForScan,
  mergeScannedLeaveCardPages,
  reconcileScannedLeaveRows,
  validateLeaveCardImport,
  type FullCardImportMode,
  type ReconciledScannedRow,
  type ScannedLeaveCardPageResult,
  type ScannedLeaveCardRow,
} from '../utils/leaveCardScanner';
import { NFA_SECTIONS } from '../utils/sections';

export interface FullLeaveCardImportPayload {
  mode: FullCardImportMode;
  targetEmployeeId: string;
  updateExistingHeader: boolean;
  headerData: {
    cardNumber: string;
    name: string;
    employeeEmail: string;
    position: string;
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
  entries: Array<{
    year: string;
    period: string;
    particulars: string;
    vl: { earned: number; deduction: number };
    sl: { earned: number; deduction: number };
  }>;
}

interface FullLeaveCardScannerModalProps {
  isOpen: boolean;
  employees: Employee[];
  initialTargetEmployee?: Employee | null;
  nextCardNumber: string;
  getIdToken: () => Promise<string>;
  onClose: () => void;
  onImport: (payload: FullLeaveCardImportPayload) => Promise<void>;
}

type ModalStage = 'queue' | 'scanning' | 'review';
type PageScanStatus = 'pending' | 'scanning' | 'done' | 'error';

interface QueuedCardPage {
  id: string;
  label: string;
  imageDataUrl: string;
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

interface NumericCellInputProps {
  value: number;
  ariaLabel: string;
  onChange: (next: number) => void;
  onFocus?: () => void;
  disabled?: boolean;
  tone?: 'vl' | 'sl' | 'deduction';
}

function NumericCellInput({
  value,
  ariaLabel,
  onChange,
  onFocus,
  disabled = false,
  tone = 'vl',
}: NumericCellInputProps) {
  const [draft, setDraft] = useState<string>(() => formatEditableNumber(value));
  const [isFocused, setIsFocused] = useState(false);

  useEffect(() => {
    if (!isFocused) {
      setDraft(formatEditableNumber(value));
    }
  }, [value, isFocused]);

  const toneClass =
    tone === 'deduction' && value > 0
      ? 'text-red-700 font-medium'
      : tone === 'sl' && value > 0
        ? 'text-emerald-800'
        : 'text-slate-900';

  return (
    <input
      type="text"
      inputMode="decimal"
      aria-label={ariaLabel}
      value={draft}
      disabled={disabled}
      placeholder="—"
      onFocus={() => {
        setIsFocused(true);
        setDraft(value === 0 ? '' : formatEditableNumber(value));
        onFocus?.();
      }}
      onBlur={() => {
        setIsFocused(false);
        const trimmed = draft.trim();
        if (!trimmed) {
          onChange(0);
          setDraft('');
          return;
        }
        const normalized = trimmed.startsWith('.') ? `0${trimmed}` : trimmed;
        const parsed = Number(normalized);
        if (Number.isFinite(parsed) && parsed >= 0) {
          const clamped = Math.min(MAX_SCAN_NUMERIC_VALUE, Math.round(parsed * 1000) / 1000);
          onChange(clamped);
          setDraft(formatEditableNumber(clamped));
        } else {
          setDraft(formatEditableNumber(value));
        }
      }}
      onChange={(e) => {
        const nextText = e.target.value;
        if (!/^\d*\.?\d{0,4}$/.test(nextText)) return;
        setDraft(nextText);
        if (nextText === '' || nextText === '.') {
          onChange(0);
          return;
        }
        const parsed = Number(nextText.startsWith('.') ? `0${nextText}` : nextText);
        if (Number.isFinite(parsed) && parsed >= 0) {
          onChange(Math.min(MAX_SCAN_NUMERIC_VALUE, Math.round(parsed * 1000) / 1000));
        }
      }}
      className={`w-[50px] px-1 py-1 text-right text-[11px] font-mono tabular-nums bg-transparent border border-transparent rounded hover:border-slate-300 focus:bg-white focus:border-[#1E3A5F] focus:outline-none focus:ring-1 focus:ring-[#1E3A5F]/30 disabled:opacity-40 placeholder:text-slate-300 ${toneClass}`}
    />
  );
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

  // Scanning state
  const [isScanning, setIsScanning] = useState(false);
  const [scanStatusNote, setScanStatusNote] = useState('');
  const [scanGlobalError, setScanGlobalError] = useState<string | null>(null);
  const scanAbortRef = useRef<AbortController | null>(null);

  // Review state
  const [mode, setMode] = useState<FullCardImportMode>('create');
  const [targetEmployeeId, setTargetEmployeeId] = useState('');
  const [updateExistingHeader, setUpdateExistingHeader] = useState(false);
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [hasScannedHeader, setHasScannedHeader] = useState(false);
  const [headerForm, setHeaderForm] = useState<HeaderFormState>(() =>
    createEmptyHeaderForm(nextCardNumber),
  );
  const [isHeaderExpanded, setIsHeaderExpanded] = useState(true);
  const [openingVlStr, setOpeningVlStr] = useState('0');
  const [openingSlStr, setOpeningSlStr] = useState('0');
  const [firstPageCarriedForward, setFirstPageCarriedForward] = useState<{
    vl: number | null;
    sl: number | null;
  }>({ vl: null, sl: null });
  const [rows, setRows] = useState<ScannedLeaveCardRow[]>([]);
  const [mergeWarnings, setMergeWarnings] = useState<string[]>([]);
  const [rowFilter, setRowFilter] = useState<'all' | 'attention'>('all');
  const [activePhotoPageNumber, setActivePhotoPageNumber] = useState(1);
  const [zoomIndex, setZoomIndex] = useState(0);
  const [mobileReviewTab, setMobileReviewTab] = useState<'rows' | 'photo'>('rows');
  const [activeRowId, setActiveRowId] = useState<string | null>(null);
  const [validationErrors, setValidationErrors] = useState<string[]>([]);
  const [invalidRowIds, setInvalidRowIds] = useState<string[]>([]);
  const [missingPositionError, setMissingPositionError] = useState(false);
  const [missingNameError, setMissingNameError] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [isImporting, setIsImporting] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraFallbackInputRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const videoContainerRef = useRef<HTMLDivElement | null>(null);
  const guideFrameRef = useRef<HTMLDivElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const wasOpenRef = useRef(false);

  const staticHostBlocked = isStaticHostWithoutApi();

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
    setConfirmReplace(false);
    setHasScannedHeader(false);
    setHeaderForm(createEmptyHeaderForm(nextCardNumber));
    setIsHeaderExpanded(true);
    setOpeningVlStr('0');
    setOpeningSlStr('0');
    setFirstPageCarriedForward({ vl: null, sl: null });
    setRows([]);
    setMergeWarnings([]);
    setRowFilter('all');
    setActivePhotoPageNumber(1);
    setZoomIndex(0);
    setMobileReviewTab('rows');
    setActiveRowId(null);
    setValidationErrors([]);
    setInvalidRowIds([]);
    setMissingPositionError(false);
    setMissingNameError(false);
    setImportError(null);
    setIsImporting(false);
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
      if (!isScanning && !isImporting) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isCameraOpen, isScanning, isImporting, onClose, stopCameraStream]);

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
            width: { ideal: 1920 },
            height: { ideal: 2560 },
          },
          audio: false,
        });
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {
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
        added.push({
          id: createClientPageId(),
          label: file.name || `Page ${pages.length + added.length + 1}`,
          imageDataUrl: prepared.imageDataUrl,
          mimeType: prepared.mimeType,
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

  const handleCaptureCameraPage = () => {
    if (!videoRef.current) return;
    if (pages.length >= MAX_SCANNED_PAGES) {
      setCameraError(`Maximum of ${MAX_SCANNED_PAGES} pages reached.`);
      return;
    }
    try {
      const video = videoRef.current;
      let crop;
      if (videoContainerRef.current && guideFrameRef.current && video.videoWidth > 0) {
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
          paddingRatio: 0.04,
        });
      }
      const prepared = captureFullLeaveCardVideoFrame(video, crop);
      const nextNum = pages.length + 1;
      setPages((prev) => [
        ...prev,
        {
          id: createClientPageId(),
          label: `Captured Page ${nextNum}`,
          imageDataUrl: prepared.imageDataUrl,
          mimeType: prepared.mimeType,
          status: 'pending',
          result: null,
          error: '',
        },
      ]);
      setLastCapturedFlash(`Added Page ${nextNum}`);
      window.setTimeout(() => setLastCapturedFlash(null), 1600);
    } catch (err) {
      setCameraError(err instanceof Error ? err.message : 'Could not capture frame.');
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
      const rotated = await rotateImageDataUrl90(target.imageDataUrl);
      setPages((prev) =>
        prev.map((p) =>
          p.id === pageId
            ? {
                ...p,
                imageDataUrl: rotated.imageDataUrl,
                mimeType: rotated.mimeType,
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
          : String(new Date().getFullYear());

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
      setIsHeaderExpanded(defaultMode === 'create' || shouldUpdateHdr);

      setHeaderForm({
        name: merged.header.name || '',
        cardNumber: merged.header.cardNumber || (defaultMode === 'create' ? nextCardNumber : ''),
        position: merged.header.position || '',
        employmentStatus: merged.header.employmentStatus || '',
        civilStatus: merged.header.civilStatus || '',
        entranceToDuty: merged.header.entranceToDuty || '',
        directorateOffice: merged.header.directorateOffice || '',
        section: merged.header.section || '',
      });

      const firstPage = validResults[0];
      setFirstPageCarriedForward({
        vl: firstPage?.carriedForwardVl ?? null,
        sl: firstPage?.carriedForwardSl ?? null,
      });

      const initVl = merged.header.initialVlBalance ?? 0;
      const initSl = merged.header.initialSlBalance ?? 0;
      setOpeningVlStr(formatEditableNumber(initVl) || '0');
      setOpeningSlStr(formatEditableNumber(initSl) || '0');
      setRows(merged.rows);
      setMergeWarnings(merged.warnings);
      setRowFilter('all');
      setActivePhotoPageNumber(firstPage?.pageNumber ?? 1);
      setZoomIndex(0);
      setMobileReviewTab('rows');
      setActiveRowId(null);
      setValidationErrors([]);
      setInvalidRowIds([]);
      setMissingPositionError(false);
      setMissingNameError(false);
      setImportError(null);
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
          .find((r) => r.printedVlBalance !== null)?.printedVlBalance;
        const lastPrintedSl = [...current.result.rows]
          .reverse()
          .find((r) => r.printedSlBalance !== null)?.printedSlBalance;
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
          .find((r) => r.printedVlBalance !== null)?.printedVlBalance;
        const lastPrintedSl = [...scannedPage.rows]
          .reverse()
          .find((r) => r.printedSlBalance !== null)?.printedSlBalance;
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

  const suggestedMatch = useMemo(() => {
    if (initialTargetEmployee || !headerForm.name.trim()) return null;
    return findMatchingEmployeeForScan(
      { name: headerForm.name, cardNumber: headerForm.cardNumber },
      employees,
    );
  }, [initialTargetEmployee, headerForm.name, headerForm.cardNumber, employees]);

  const activeWarnings = useMemo(() => {
    const list = [...mergeWarnings];
    if (mode === 'append' && selectedTargetEmployee && selectedTargetSummary) {
      if (firstPageCarriedForward.vl !== null) {
        const diff = selectedTargetSummary.vlBalance - firstPageCarriedForward.vl;
        if (Math.abs(diff) > BALANCE_MATCH_TOLERANCE) {
          list.push(
            `Scanned Page 1 brought-forward VL (${formatLeaveBalance(firstPageCarriedForward.vl)}) differs from ${selectedTargetEmployee.name}'s current VL balance (${formatLeaveBalance(selectedTargetSummary.vlBalance)}).`,
          );
        }
      }
      if (firstPageCarriedForward.sl !== null) {
        const diff = selectedTargetSummary.slBalance - firstPageCarriedForward.sl;
        if (Math.abs(diff) > BALANCE_MATCH_TOLERANCE) {
          list.push(
            `Scanned Page 1 brought-forward SL (${formatLeaveBalance(firstPageCarriedForward.sl)}) differs from ${selectedTargetEmployee.name}'s current SL balance (${formatLeaveBalance(selectedTargetSummary.slBalance)}).`,
          );
        }
      }
    }
    return list;
  }, [mergeWarnings, mode, selectedTargetEmployee, selectedTargetSummary, firstPageCarriedForward]);

  const invalidRowIdSet = useMemo(() => new Set(invalidRowIds), [invalidRowIds]);

  const isRowAttention = useCallback(
    (row: ReconciledScannedRow) =>
      invalidRowIdSet.has(row.id) ||
      row.rowStatus === 'mismatch' ||
      row.rowStatus === 'review' ||
      (reconciliation.rootMismatchCount === 0 && row.rowStatus === 'cascade'),
    [invalidRowIdSet, reconciliation.rootMismatchCount],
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

  const updateRow = (rowId: string, updater: (prev: ScannedLeaveCardRow) => ScannedLeaveCardRow) => {
    setRows((prev) => prev.map((r) => (r.id === rowId ? updater(r) : r)));
    if (invalidRowIdSet.has(rowId)) {
      setInvalidRowIds((prev) => prev.filter((id) => id !== rowId));
    }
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
        year: ref.year || String(new Date().getFullYear()),
        period: '',
        particulars: '',
        vlEarned: 0,
        vlDeduction: 0,
        slEarned: 0,
        slDeduction: 0,
        printedVlBalance: null,
        printedSlBalance: null,
        isNonDeductible: false,
        isCarriedForward: false,
        needsReview: false,
        note: 'Inserted manually',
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
          year: last?.year || String(new Date().getFullYear()),
          period: '',
          particulars: '',
          vlEarned: 0,
          vlDeduction: 0,
          slEarned: 0,
          slDeduction: 0,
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
    setInvalidRowIds((prev) => prev.filter((id) => id !== rowId));
  };

  const handleFocusRow = (row: ReconciledScannedRow) => {
    setActiveRowId(row.id);
    if (row.pageNumber >= 1 && row.pageNumber <= pages.length) {
      setActivePhotoPageNumber(row.pageNumber);
    }
  };

  const handleSwitchMode = (nextMode: FullCardImportMode, employeeIdOverride?: string) => {
    setMode(nextMode);
    setConfirmReplace(false);
    setValidationErrors([]);
    setMissingNameError(false);
    setMissingPositionError(false);
    setImportError(null);

    if (employeeIdOverride) {
      setTargetEmployeeId(employeeIdOverride);
    } else if (nextMode !== 'create' && !targetEmployeeId && suggestedMatch) {
      setTargetEmployeeId(suggestedMatch.employee.id);
    }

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

    const validation = validateLeaveCardImport({
      mode,
      employeeName: headerForm.name,
      targetEmployeeId,
      rows,
    });

    const allErrors = [...validation.errors];
    const nameMissing = mode === 'create' && !headerForm.name.trim();
    const posMissing = mode === 'create' && !headerForm.position.trim();
    if (posMissing) {
      allErrors.push('Position is required before creating a new leave card.');
    }

    const needsReplaceConfirm =
      mode === 'replace' && selectedTargetEmployee && selectedTargetEmployee.entries.length > 0;
    if (needsReplaceConfirm && !confirmReplace) {
      allErrors.push('Please confirm that you want to replace the existing leave entries.');
    }

    setMissingNameError(nameMissing);
    setMissingPositionError(posMissing);
    setInvalidRowIds(validation.invalidRowIds);
    setValidationErrors(allErrors);

    if (allErrors.length > 0) {
      if (nameMissing || posMissing) {
        setIsHeaderExpanded(true);
      }
      return;
    }

    const parsedOpeningVl = parseOpeningBalance(openingVlStr);
    const parsedOpeningSl = parseOpeningBalance(openingSlStr);

    setIsImporting(true);
    try {
      await onImport({
        mode,
        targetEmployeeId,
        updateExistingHeader: mode === 'create' ? true : updateExistingHeader,
        headerData: {
          cardNumber: headerForm.cardNumber.trim() || (mode === 'create' ? nextCardNumber : ''),
          name: headerForm.name.trim().toUpperCase(),
          employeeEmail: '',
          position: headerForm.position.trim().toUpperCase(),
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
        entries: validation.includedRows.map((row) => ({
          year: row.year.trim(),
          period: row.period.trim(),
          particulars: row.particulars.trim(),
          vl: { earned: row.vlEarned, deduction: row.vlDeduction },
          sl: { earned: row.slEarned, deduction: row.slDeduction },
        })),
      });
    } catch (err) {
      setImportError(
        err instanceof Error ? err.message : 'Could not save the scanned leave card. Please try again.',
      );
    } finally {
      setIsImporting(false);
    }
  };

  if (!isOpen) return null;

  const primarySaveLabel =
    mode === 'create'
      ? `Create Card & Import ${reconciliation.includedCount} ${reconciliation.includedCount === 1 ? 'Row' : 'Rows'}`
      : mode === 'append'
        ? `Append ${reconciliation.includedCount} ${reconciliation.includedCount === 1 ? 'Row' : 'Rows'}`
        : `Replace with ${reconciliation.includedCount} ${reconciliation.includedCount === 1 ? 'Row' : 'Rows'}`;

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
              <h2
                id="full-card-scanner-title"
                className="text-base sm:text-lg font-semibold text-slate-900 truncate"
              >
                Scan Full Leave Card
              </h2>
              <p className="text-xs text-slate-500 truncate">
                {stage === 'queue' &&
                  'Upload or capture front and continuation pages to transcribe the header and every ledger row.'}
                {stage === 'scanning' &&
                  'Reading handwritten columns and balancing carried-forward totals.'}
                {stage === 'review' &&
                  'Compare extracted rows side by side against the card photo, adjust any flagged cells, then save.'}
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

        {/* Target Employee Context Strip */}
        {initialTargetEmployee && initialTargetSummary && stage !== 'review' && (
          <div className="px-4 sm:px-6 py-2 bg-[#1E3A5F]/[0.05] border-b border-slate-200 text-xs text-slate-700 flex flex-wrap items-center gap-x-2 gap-y-0.5 shrink-0">
            <span className="font-semibold text-[#1E3A5F]">Scanning for:</span>
            <span className="font-semibold text-slate-900">{initialTargetEmployee.name}</span>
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
                      className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-100 cursor-pointer"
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
                        className="relative w-full h-[52vh] min-h-[320px] max-h-[540px] bg-slate-950 overflow-hidden flex items-center justify-center"
                      >
                        <video
                          ref={videoRef}
                          playsInline
                          muted
                          autoPlay
                          onLoadedMetadata={() => setCameraReady(true)}
                          className="w-full h-full object-cover"
                        />
                        {isStartingCamera && (
                          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-950/80 text-white text-xs">
                            <Loader2 className="w-6 h-6 animate-spin" aria-hidden="true" />
                            <span>Starting camera...</span>
                          </div>
                        )}
                        {/* Portrait Leave Card Guide Frame */}
                        <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-4">
                          <div
                            ref={guideFrameRef}
                            className="h-full max-h-[90%] aspect-[3/4] max-w-[90%] border-2 border-white/85 rounded-md shadow-[0_0_0_9999px_rgba(15,23,42,0.45)]"
                          />
                        </div>
                        {lastCapturedFlash && (
                          <div className="absolute top-3 left-1/2 -translate-x-1/2 px-3 py-1 rounded-md bg-emerald-600 text-white text-xs font-semibold shadow-md flex items-center gap-1.5">
                            <Check className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>{lastCapturedFlash}</span>
                          </div>
                        )}
                      </div>

                      <div className="px-4 py-3 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              const next = facingMode === 'environment' ? 'user' : 'environment';
                              setFacingMode(next);
                              void startCamera(next);
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-100 cursor-pointer"
                          >
                            <SwitchCamera className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Flip</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => cameraFallbackInputRef.current?.click()}
                            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-100 cursor-pointer"
                          >
                            <Camera className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Use Phone Camera App</span>
                          </button>
                        </div>

                        <button
                          type="button"
                          onClick={handleCaptureCameraPage}
                          disabled={!cameraReady || pages.length >= MAX_SCANNED_PAGES}
                          className="inline-flex items-center gap-1.5 px-5 py-2 text-xs font-semibold text-white bg-[#1E3A5F] rounded-md hover:bg-[#294973] disabled:opacity-50 cursor-pointer"
                        >
                          <Camera className="w-4 h-4" aria-hidden="true" />
                          <span>Capture Page {pages.length + 1}</span>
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
                    {pages.map((page, idx) => (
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
                          <button
                            type="button"
                            onClick={() => handleRemovePage(page.id)}
                            aria-label={`Remove page ${idx + 1}`}
                            className="p-1 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </div>

                        <div className="aspect-[3/4] bg-slate-100 overflow-hidden flex items-center justify-center p-1.5">
                          <img
                            src={page.imageDataUrl}
                            alt={`Leave card page ${idx + 1}: ${page.label}`}
                            className="max-w-full max-h-full object-contain rounded-xs"
                          />
                        </div>

                        <div className="px-2.5 py-2 border-t border-slate-100 flex items-center justify-between gap-1 bg-white">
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

                          <button
                            type="button"
                            onClick={() => void handleRotatePage(page.id)}
                            disabled={rotatingPageId === page.id}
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
                    ))}
                  </div>
                </section>
              )}

              {/* Compact Scanning Tips */}
              <div className="bg-white border border-slate-200 rounded-lg px-4 py-3 text-xs text-slate-600 grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <span className="font-semibold text-slate-800">Keep pages upright &amp; flat:</span>{' '}
                  Rotate sideways photos before scanning for better digit accuracy.
                </div>
                <div>
                  <span className="font-semibold text-slate-800">Automatic balance check:</span>{' '}
                  Every row is checked against the handwritten balance column so only discrepancies are flagged.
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
                      <button
                        type="button"
                        onClick={() => void handleRotatePage(activePhotoPage.id)}
                        disabled={rotatingPageId === activePhotoPage.id}
                        aria-label="Rotate current photo clockwise"
                        className="p-1 text-slate-700 border border-slate-200 rounded hover:bg-slate-100 disabled:opacity-35 cursor-pointer"
                      >
                        <RotateCw className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>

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
                      className="w-full sm:w-auto grid grid-cols-3 sm:inline-flex rounded-md border border-slate-300 overflow-hidden bg-slate-50"
                    >
                      {(
                        [
                          { id: 'create', label: 'Create New' },
                          { id: 'append', label: 'Append Rows' },
                          { id: 'replace', label: 'Replace All' },
                        ] as const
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

                  {mode === 'create' && suggestedMatch && (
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
                            setTargetEmployeeId(e.target.value);
                            setConfirmReplace(false);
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
                                placeholder="1"
                                className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-md focus:outline-none focus:border-[#1E3A5F] focus:ring-1 focus:ring-[#1E3A5F]/30"
                              />
                            </div>

                            <div>
                              <label
                                htmlFor="scan-hdr-position"
                                className="block text-[11px] font-medium text-slate-600 mb-0.5"
                              >
                                Position{' '}
                                {mode === 'create' && <span className="text-red-600">*</span>}
                              </label>
                              <input
                                id="scan-hdr-position"
                                type="text"
                                value={headerForm.position}
                                onChange={(e) => {
                                  setHeaderForm((prev) => ({ ...prev, position: e.target.value }));
                                  if (missingPositionError) setMissingPositionError(false);
                                }}
                                placeholder="GOA-I / CLERK III"
                                className={`w-full px-2.5 py-1.5 text-xs border rounded-md focus:outline-none focus:ring-1 ${
                                  missingPositionError
                                    ? 'border-red-500 bg-red-50/40 focus:ring-red-500/30'
                                    : 'border-slate-300 focus:border-[#1E3A5F] focus:ring-[#1E3A5F]/30'
                                }`}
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
                      </div>
                    )}
                  </section>
                )}

                {/* Continuity / Merge Warnings */}
                {activeWarnings.length > 0 && (
                  <div
                    role="status"
                    className="px-3 py-2 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-1"
                  >
                    {activeWarnings.map((warning, i) => (
                      <div key={i} className="flex items-start gap-2">
                        <AlertTriangle
                          className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5"
                          aria-hidden="true"
                        />
                        <span>{warning}</span>
                      </div>
                    ))}
                  </div>
                )}

                {/* Reconciliation Summary & Filter Toolbar */}
                <div className="bg-white border border-slate-200 rounded-lg px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-1.5">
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
                    <button
                      type="button"
                      onClick={() => setRowFilter('attention')}
                      aria-pressed={rowFilter === 'attention'}
                      data-testid="filter-needs-check"
                      className={`px-2.5 py-1 font-medium rounded-md border cursor-pointer ${
                        rowFilter === 'attention'
                          ? 'bg-amber-700 text-white border-amber-700'
                          : attentionFilterCount > 0
                            ? 'bg-amber-50 text-amber-900 border-amber-300 hover:bg-amber-100'
                            : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      Needs Check ({attentionFilterCount})
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    {reconciliation.rootMismatchCount === 0 &&
                    reconciliation.mismatchCount === 0 &&
                    reconciliation.reviewCount === 0 ? (
                      <span
                        data-testid="reconciliation-status"
                        className="inline-flex items-center gap-1 font-medium text-emerald-700"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                        All printed balances match
                      </span>
                    ) : (
                      <span
                        data-testid="reconciliation-status"
                        className="inline-flex items-center gap-1 font-medium text-amber-800"
                      >
                        <AlertTriangle className="w-3.5 h-3.5 text-amber-600" aria-hidden="true" />
                        {reconciliation.rootMismatchCount > 0 &&
                          `${reconciliation.rootMismatchCount} balance ${reconciliation.rootMismatchCount === 1 ? 'mismatch' : 'mismatches'}`}
                        {reconciliation.rootMismatchCount > 0 &&
                          reconciliation.reviewCount > 0 &&
                          ', '}
                        {reconciliation.reviewCount > 0 &&
                          `${reconciliation.reviewCount} flagged`}
                        {reconciliation.rootMismatchCount === 0 &&
                          reconciliation.reviewCount === 0 &&
                          reconciliation.mismatchCount > 0 &&
                          `${reconciliation.mismatchCount} shifted (check opening balance)`}
                      </span>
                    )}

                    {reconciliation.infoCount > 0 && (
                      <span className="text-slate-500">
                        {reconciliation.infoCount} non-deductible
                      </span>
                    )}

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
                            VL Ded.
                          </th>
                          <th className="px-1 py-2 text-right whitespace-nowrap text-[#1E3A5F] bg-[#1E3A5F]/[0.04]">
                            VL Bal.
                          </th>
                          <th className="px-0.5 py-2 text-right whitespace-nowrap text-emerald-800">
                            SL Earn
                          </th>
                          <th className="px-0.5 py-2 text-right whitespace-nowrap text-emerald-800">
                            SL Ded.
                          </th>
                          <th className="px-1 py-2 text-right whitespace-nowrap text-emerald-800 bg-emerald-50/70">
                            SL Bal.
                          </th>
                          <th className="px-0.5 py-2 w-[58px] text-center">Check</th>
                          <th className="px-0.5 py-2 w-11 text-right">
                            <span className="sr-only">Actions</span>
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {visibleRows.length === 0 ? (
                          <tr>
                            <td
                              colSpan={pages.length > 1 ? 13 : 12}
                              className="px-4 py-8 text-center text-xs text-slate-500"
                            >
                              {rowFilter === 'attention'
                                ? 'No rows currently need attention.'
                                : 'No ledger rows extracted yet. Add a row below or go back to scan another photo.'}
                            </td>
                          </tr>
                        ) : (
                          visibleRows.map((row, visibleIdx) => {
                            const rowNum = visibleIdx + 1;
                            const isInvalid = invalidRowIdSet.has(row.id);
                            const isActive = activeRowId === row.id;
                            const rowBg = !row.included
                              ? 'bg-slate-50/80 text-slate-400'
                              : isInvalid || row.rowStatus === 'mismatch'
                                ? 'bg-red-50/60'
                                : row.rowStatus === 'review'
                                  ? 'bg-amber-50/60'
                                  : isActive
                                    ? 'bg-[#1E3A5F]/[0.04]'
                                    : 'bg-white hover:bg-slate-50/70';

                            return (
                              <tr
                                key={row.id}
                                data-testid={`scan-row-${row.id}`}
                                data-row-status={row.rowStatus}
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
                                    className={`w-[44px] px-1 py-1 text-[11px] font-mono tabular-nums rounded border focus:outline-none focus:bg-white ${
                                      isInvalid && row.year.trim().length < 4
                                        ? 'border-red-500 bg-red-50'
                                        : 'border-transparent bg-transparent hover:border-slate-300 focus:border-[#1E3A5F]'
                                    }`}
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
                                        period: e.target.value.slice(0, 30),
                                      }))
                                    }
                                    placeholder="MM/DD"
                                    className={`w-[72px] px-1 py-1 text-[11px] font-mono rounded border focus:outline-none focus:bg-white ${
                                      isInvalid && !row.period.trim()
                                        ? 'border-red-500 bg-red-50'
                                        : 'border-transparent bg-transparent hover:border-slate-300 focus:border-[#1E3A5F]'
                                    }`}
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
                                        particulars: e.target.value.slice(0, 200),
                                      }))
                                    }
                                    className="w-full min-w-[104px] px-1 py-1 text-[11px] text-slate-800 rounded border border-transparent bg-transparent hover:border-slate-300 focus:bg-white focus:border-[#1E3A5F] focus:outline-none"
                                  />
                                  {row.note && (
                                    <p className="px-1 text-[10px] text-slate-500 leading-tight truncate max-w-[200px]" title={row.note}>
                                      {row.note}
                                    </p>
                                  )}
                                </td>

                                <td className="px-0.5 py-1 text-right">
                                  <NumericCellInput
                                    value={row.vlEarned}
                                    disabled={!row.included}
                                    ariaLabel={`Row ${rowNum} VL Earned`}
                                    onFocus={() => handleFocusRow(row)}
                                    onChange={(next) =>
                                      updateRow(row.id, (prev) => ({ ...prev, vlEarned: next }))
                                    }
                                  />
                                </td>

                                <td className="px-0.5 py-1 text-right">
                                  <NumericCellInput
                                    value={row.vlDeduction}
                                    disabled={!row.included}
                                    tone="deduction"
                                    ariaLabel={`Row ${rowNum} VL Deduction`}
                                    onFocus={() => handleFocusRow(row)}
                                    onChange={(next) =>
                                      updateRow(row.id, (prev) => ({ ...prev, vlDeduction: next }))
                                    }
                                  />
                                </td>

                                <td className="px-1 py-1.5 text-right font-mono tabular-nums bg-[#1E3A5F]/[0.03] whitespace-nowrap">
                                  <span
                                    className={`block font-semibold ${
                                      !row.included
                                        ? 'text-slate-400'
                                        : row.isStepVlMismatch
                                          ? 'text-red-700'
                                          : row.hasVlMismatch
                                            ? 'text-amber-800'
                                            : 'text-[#1E3A5F]'
                                    }`}
                                  >
                                    {row.included ? formatLeaveBalance(row.computedVlBalance) : '—'}
                                  </span>
                                  {row.included && row.hasVlMismatch && row.printedVlBalance !== null && (
                                    <span className="block text-[10px] text-red-600 leading-tight">
                                      Card: {formatLeaveBalance(row.printedVlBalance)}
                                    </span>
                                  )}
                                </td>

                                <td className="px-0.5 py-1 text-right">
                                  <NumericCellInput
                                    value={row.slEarned}
                                    disabled={!row.included}
                                    tone="sl"
                                    ariaLabel={`Row ${rowNum} SL Earned`}
                                    onFocus={() => handleFocusRow(row)}
                                    onChange={(next) =>
                                      updateRow(row.id, (prev) => ({ ...prev, slEarned: next }))
                                    }
                                  />
                                </td>

                                <td className="px-0.5 py-1 text-right">
                                  <NumericCellInput
                                    value={row.slDeduction}
                                    disabled={!row.included}
                                    tone="deduction"
                                    ariaLabel={`Row ${rowNum} SL Deduction`}
                                    onFocus={() => handleFocusRow(row)}
                                    onChange={(next) =>
                                      updateRow(row.id, (prev) => ({ ...prev, slDeduction: next }))
                                    }
                                  />
                                </td>

                                <td className="px-1 py-1.5 text-right font-mono tabular-nums bg-emerald-50/40 whitespace-nowrap">
                                  <span
                                    className={`block font-semibold ${
                                      !row.included
                                        ? 'text-slate-400'
                                        : row.isStepSlMismatch
                                          ? 'text-red-700'
                                          : row.hasSlMismatch
                                            ? 'text-amber-800'
                                            : 'text-emerald-800'
                                    }`}
                                  >
                                    {row.included ? formatLeaveBalance(row.computedSlBalance) : '—'}
                                  </span>
                                  {row.included && row.hasSlMismatch && row.printedSlBalance !== null && (
                                    <span className="block text-[9.5px] text-red-600 leading-tight">
                                      Card: {formatLeaveBalance(row.printedSlBalance)}
                                    </span>
                                  )}
                                </td>

                                <td className="px-0.5 py-1.5 text-center whitespace-nowrap">
                                  {row.rowStatus === 'excluded' && (
                                    <span className="text-[10px] text-slate-400">Skipped</span>
                                  )}
                                  {row.rowStatus === 'ok' && (
                                    <span
                                      className="inline-flex items-center gap-0.5 text-[11px] font-medium text-emerald-700"
                                      title="Matches card balance"
                                    >
                                      <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                                      <span>OK</span>
                                    </span>
                                  )}
                                  {row.rowStatus === 'mismatch' && (
                                    <span
                                      className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-red-700"
                                      title="Computed balance differs from the printed card balance on this row"
                                    >
                                      <AlertCircle className="w-3.5 h-3.5" aria-hidden="true" />
                                      <span>Check</span>
                                    </span>
                                  )}
                                  {row.rowStatus === 'cascade' && (
                                    <span
                                      className="text-[10px] font-medium text-amber-700"
                                      title="Shifted by an earlier balance mismatch above"
                                    >
                                      Shifted
                                    </span>
                                  )}
                                  {row.rowStatus === 'review' && (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        updateRow(row.id, (prev) => ({
                                          ...prev,
                                          needsReview: false,
                                        }));
                                      }}
                                      title={
                                        row.note
                                          ? `${row.note} — click to mark verified`
                                          : 'Click to mark row verified'
                                      }
                                      aria-label={`Mark row ${rowNum} verified`}
                                      className="inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900 bg-amber-100 border border-amber-300 rounded hover:bg-emerald-100 hover:text-emerald-800 hover:border-emerald-300 cursor-pointer"
                                    >
                                      <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                                      <span>Verify</span>
                                    </button>
                                  )}
                                  {row.rowStatus === 'info' && (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        updateRow(row.id, (prev) => ({
                                          ...prev,
                                          isNonDeductible: false,
                                          note: '',
                                        }));
                                      }}
                                      title="Non-deductible leave (SPCL/SPL). Click to treat as a regular row."
                                      aria-label={`Row ${rowNum} non-deductible leave`}
                                      className="inline-flex items-center gap-0.5 text-[10px] font-medium text-sky-800 hover:underline cursor-pointer"
                                    >
                                      <Info className="w-3 h-3" aria-hidden="true" />
                                      <span>No ded.</span>
                                    </button>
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
                      Click any cell to edit. Balances recalculate live.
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
            {stage === 'review' && (importError || validationErrors.length > 0) ? (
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
                  disabled={isImporting}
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
                  disabled={isImporting}
                  data-testid="confirm-full-card-import-button"
                  className={`w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white rounded-md disabled:opacity-50 cursor-pointer ${
                    mode === 'replace'
                      ? 'bg-red-700 hover:bg-red-800'
                      : 'bg-[#1E3A5F] hover:bg-[#294973]'
                  }`}
                >
                  {isImporting ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                      <span>Saving...</span>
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
