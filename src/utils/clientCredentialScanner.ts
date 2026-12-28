import type { ScanTargetMode, ScannedCredentialFields } from './credentialScanner';
import type { ScannedLeaveCardPageResult } from './leaveCardScanner';
import type { VideoCropRect } from './cameraCrop';
import {
  analyzeLedgerImageQuality,
  enhanceLedgerRgbaBuffer,
  type LedgerImageQualityReport,
} from './ledgerImageEnhance';
import { formatOfflineActionError, isEffectiveOffline } from './offlineMode';

const MAX_SCAN_DIMENSION_PX = 1600;
const MAX_FULL_CARD_DIMENSION_PX = 3072;
const MAX_RAW_UPLOAD_BYTES = 25 * 1024 * 1024;
const TARGET_MAX_DATA_URL_CHARS = 1_450_000;
const TARGET_MAX_FULL_CARD_DATA_URL_CHARS = 5_600_000;
const SCAN_REQUEST_TIMEOUT_MS = 72_000;
const FULL_CARD_SCAN_TIMEOUT_MS = 165_000;

const COMPRESSION_STEPS: readonly (readonly [number, number])[] = [
  [1600, 0.86],
  [1400, 0.78],
  [1200, 0.7],
  [1000, 0.62],
  [840, 0.56],
];

const FULL_CARD_COMPRESSION_STEPS: readonly (readonly [number, number])[] = [
  [3072, 0.92],
  [2600, 0.92],
  [2200, 0.9],
  [1920, 0.86],
  [1650, 0.82],
  [1400, 0.74],
  [1180, 0.66],
];

export interface PreparedScanImage {
  imageDataUrl: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
}

export type CredentialScanSource = 'server' | 'browser-ocr';

export interface ScanCredentialsApiResponse {
  credentials: ScannedCredentialFields;
  detectedCount: number;
  source: CredentialScanSource;
}

interface DecodedImage {
  source: CanvasImageSource;
  width: number;
  height: number;
  cleanup: () => void;
}

function readBlobAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Could not read the selected image file.'));
      }
    };
    reader.onerror = () => reject(new Error('Could not read the selected image file.'));
    reader.readAsDataURL(blob);
  });
}

async function decodeImageSource(file: Blob): Promise<DecodedImage> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      if (bitmap.width > 0 && bitmap.height > 0) {
        return {
          source: bitmap,
          width: bitmap.width,
          height: bitmap.height,
          cleanup: () => bitmap.close(),
        };
      }
      bitmap.close();
    } catch {
      // Fall through to HTMLImageElement decoding
    }
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () =>
        reject(
          new Error(
            'This image format could not be read by your browser. Please save or screenshot it as JPEG or PNG and try again.',
          ),
        );
      el.src = objectUrl;
    });
    const width = img.naturalWidth || img.width;
    const height = img.naturalHeight || img.height;
    if (!width || !height) {
      URL.revokeObjectURL(objectUrl);
      throw new Error('Unable to read image dimensions.');
    }
    return {
      source: img,
      width,
      height,
      cleanup: () => URL.revokeObjectURL(objectUrl),
    };
  } catch (err) {
    URL.revokeObjectURL(objectUrl);
    throw err;
  }
}

function encodeCanvasAdaptively(
  source: CanvasImageSource,
  width: number,
  height: number,
  crop?: VideoCropRect,
  options?: {
    steps?: readonly (readonly [number, number])[];
    maxChars?: number;
    enhance?: boolean;
  },
): PreparedScanImage {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', options?.enhance ? { willReadFrequently: true } : undefined);
  if (!ctx) {
    throw new Error('Browser canvas is unavailable to process this image.');
  }

  const sx = crop ? crop.sx : 0;
  const sy = crop ? crop.sy : 0;
  const sw = crop && crop.sw > 0 ? crop.sw : width;
  const sh = crop && crop.sh > 0 ? crop.sh : height;
  const steps = options?.steps ?? COMPRESSION_STEPS;
  const maxChars = options?.maxChars ?? TARGET_MAX_DATA_URL_CHARS;

  let bestDataUrl = '';
  for (const [maxDim, quality] of steps) {
    const scale = Math.min(1, maxDim / Math.max(sw, sh));
    const targetWidth = Math.max(1, Math.round(sw * scale));
    const targetHeight = Math.max(1, Math.round(sh * scale));
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, targetWidth, targetHeight);
    ctx.drawImage(source, sx, sy, sw, sh, 0, 0, targetWidth, targetHeight);
    if (options?.enhance) {
      try {
        const imgData = ctx.getImageData(0, 0, targetWidth, targetHeight);
        enhanceLedgerRgbaBuffer(imgData.data, targetWidth, targetHeight);
        ctx.putImageData(imgData, 0, 0);
      } catch {
        // Leave original un-enhanced image if pixel read fails
      }
    }
    bestDataUrl = canvas.toDataURL('image/jpeg', quality);
    if (bestDataUrl.length <= maxChars) {
      break;
    }
  }

  return {
    imageDataUrl: bestDataUrl,
    mimeType: 'image/jpeg',
  };
}

async function prepareImageWithPreset(
  file: Blob,
  preset: {
    maxDim: number;
    maxRawLosslessBytes: number;
    maxChars: number;
    steps: readonly (readonly [number, number])[];
  },
): Promise<PreparedScanImage> {
  const rawType = file.type.trim().toLowerCase();
  if (rawType && !rawType.startsWith('image/')) {
    throw new Error('Please choose an image file (JPEG, PNG, or WebP).');
  }
  if (file.size === 0) {
    throw new Error('The selected image file is empty. Please pick another photo.');
  }
  if (file.size > MAX_RAW_UPLOAD_BYTES) {
    throw new Error('Image is too large. Please choose a photo under 25 MB.');
  }

  const decoded = await decodeImageSource(file);
  try {
    const fitsWithoutResize = Math.max(decoded.width, decoded.height) <= preset.maxDim;
    if (
      fitsWithoutResize &&
      file.size <= preset.maxRawLosslessBytes &&
      (rawType === 'image/png' || rawType === 'image/webp')
    ) {
      const rawDataUrl = await readBlobAsDataUrl(file);
      if (rawDataUrl.length <= preset.maxChars) {
        return {
          imageDataUrl: rawDataUrl,
          mimeType: rawType as 'image/png' | 'image/webp',
        };
      }
    }

    return encodeCanvasAdaptively(decoded.source, decoded.width, decoded.height, undefined, {
      steps: preset.steps,
      maxChars: preset.maxChars,
    });
  } finally {
    decoded.cleanup();
  }
}

export async function prepareCredentialScanImage(file: Blob): Promise<PreparedScanImage> {
  return prepareImageWithPreset(file, {
    maxDim: MAX_SCAN_DIMENSION_PX,
    maxRawLosslessBytes: 900_000,
    maxChars: TARGET_MAX_DATA_URL_CHARS,
    steps: COMPRESSION_STEPS,
  });
}

export async function prepareLeaveCardScanImage(file: Blob): Promise<PreparedScanImage> {
  return prepareImageWithPreset(file, {
    maxDim: MAX_FULL_CARD_DIMENSION_PX,
    maxRawLosslessBytes: 2_800_000,
    maxChars: TARGET_MAX_FULL_CARD_DATA_URL_CHARS,
    steps: FULL_CARD_COMPRESSION_STEPS,
  });
}

export async function rotateImageDataUrl90(dataUrl: string): Promise<PreparedScanImage> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Could not rotate this image.'));
    el.src = dataUrl;
  });
  const width = img.naturalWidth || img.width;
  const height = img.naturalHeight || img.height;
  if (!width || !height) {
    throw new Error('Unable to read image dimensions for rotation.');
  }

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Browser canvas is unavailable to rotate this image.');
  }

  let bestDataUrl = '';
  for (const [maxDim, quality] of FULL_CARD_COMPRESSION_STEPS) {
    const scale = Math.min(1, maxDim / Math.max(width, height));
    const drawW = Math.max(1, Math.round(width * scale));
    const drawH = Math.max(1, Math.round(height * scale));
    canvas.width = drawH;
    canvas.height = drawW;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate(Math.PI / 2);
    ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
    bestDataUrl = canvas.toDataURL('image/jpeg', quality);
    if (bestDataUrl.length <= TARGET_MAX_FULL_CARD_DATA_URL_CHARS) {
      break;
    }
  }

  return {
    imageDataUrl: bestDataUrl,
    mimeType: 'image/jpeg',
  };
}

export function captureVideoFrameToDataUrl(
  video: HTMLVideoElement,
  crop?: VideoCropRect,
): PreparedScanImage {
  const width = video.videoWidth;
  const height = video.videoHeight;
  if (!width || !height) {
    throw new Error('Camera feed is still starting. Please wait a moment and try again.');
  }
  return encodeCanvasAdaptively(video, width, height, crop);
}

export function captureFullLeaveCardVideoFrame(
  video: HTMLVideoElement,
  crop?: VideoCropRect,
  options?: { enhance?: boolean },
): PreparedScanImage {
  const width = video.videoWidth;
  const height = video.videoHeight;
  if (!width || !height) {
    throw new Error('Camera feed is still starting. Please wait a moment and try again.');
  }
  return encodeCanvasAdaptively(video, width, height, crop, {
    steps: FULL_CARD_COMPRESSION_STEPS,
    maxChars: TARGET_MAX_FULL_CARD_DATA_URL_CHARS,
    enhance: options?.enhance,
  });
}

export async function assessLeaveCardDataUrlQuality(
  dataUrl: string,
): Promise<LedgerImageQualityReport | null> {
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode image for quality check.'));
      el.src = dataUrl;
    });
    const srcW = img.naturalWidth || img.width;
    const srcH = img.naturalHeight || img.height;
    if (!srcW || !srcH) return null;

    const maxThumbDim = 420;
    const scale = Math.min(1, maxThumbDim / Math.max(srcW, srcH));
    const thumbW = Math.max(3, Math.round(srcW * scale));
    const thumbH = Math.max(3, Math.round(srcH * scale));
    const canvas = document.createElement('canvas');
    canvas.width = thumbW;
    canvas.height = thumbH;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, thumbW, thumbH);
    const data = ctx.getImageData(0, 0, thumbW, thumbH);
    return analyzeLedgerImageQuality(data.data, thumbW, thumbH, srcW, srcH);
  } catch {
    return null;
  }
}

export async function enhanceLeaveCardDataUrl(dataUrl: string): Promise<PreparedScanImage> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Could not enhance this image.'));
    el.src = dataUrl;
  });
  const width = img.naturalWidth || img.width;
  const height = img.naturalHeight || img.height;
  if (!width || !height) {
    throw new Error('Unable to read image dimensions for enhancement.');
  }
  return encodeCanvasAdaptively(img, width, height, undefined, {
    steps: FULL_CARD_COMPRESSION_STEPS,
    maxChars: TARGET_MAX_FULL_CARD_DATA_URL_CHARS,
    enhance: true,
  });
}

export interface EnhancedCameraCaptureResult extends PreparedScanImage {
  originalDataUrl: string;
  usedHighResPhoto: boolean;
  sourceWidth: number;
  sourceHeight: number;
}

/**
 * Captures the sharpest possible still frame of a physical leave ledger:
 * 1. Tries ImageCapture.takePhoto() on supported phone browsers to get the full camera sensor
 *    resolution (typically 8-12 MP instead of a soft 1080p video frame).
 * 2. Falls back cleanly to a high-resolution video frame capture.
 * 3. Keeps an un-enhanced original copy so users can toggle Enhance on/off non-destructively.
 */
export async function captureFullLeaveCardFromTrackOrVideo(params: {
  track: MediaStreamTrack | null;
  video: HTMLVideoElement;
  crop?: VideoCropRect;
  enhance?: boolean;
}): Promise<EnhancedCameraCaptureResult> {
  const { track, video, crop, enhance = true } = params;
  const videoW = video.videoWidth;
  const videoH = video.videoHeight;

  const maybeImageCapture = (
    globalThis as unknown as {
      ImageCapture?: new (track: MediaStreamTrack) => {
        takePhoto: () => Promise<Blob>;
      };
    }
  ).ImageCapture;

  if (track && typeof maybeImageCapture === 'function' && track.readyState === 'live') {
    try {
      const imageCapture = new maybeImageCapture(track);
      const photoBlob = await imageCapture.takePhoto();
      if (photoBlob && photoBlob.size > 0) {
        const decoded = await decodeImageSource(photoBlob);
        try {
          let mappedCrop: VideoCropRect | undefined;
          if (crop && videoW > 0 && videoH > 0) {
            const scaleX = decoded.width / videoW;
            const scaleY = decoded.height / videoH;
            const sx = Math.max(0, Math.min(decoded.width - 1, Math.round(crop.sx * scaleX)));
            const sy = Math.max(0, Math.min(decoded.height - 1, Math.round(crop.sy * scaleY)));
            const sw = Math.max(1, Math.min(decoded.width - sx, Math.round(crop.sw * scaleX)));
            const sh = Math.max(1, Math.min(decoded.height - sy, Math.round(crop.sh * scaleY)));
            mappedCrop = { sx, sy, sw, sh };
          }
          const original = encodeCanvasAdaptively(
            decoded.source,
            decoded.width,
            decoded.height,
            mappedCrop,
            {
              steps: FULL_CARD_COMPRESSION_STEPS,
              maxChars: TARGET_MAX_FULL_CARD_DATA_URL_CHARS,
              enhance: false,
            },
          );
          const finalImage = enhance
            ? encodeCanvasAdaptively(
                decoded.source,
                decoded.width,
                decoded.height,
                mappedCrop,
                {
                  steps: FULL_CARD_COMPRESSION_STEPS,
                  maxChars: TARGET_MAX_FULL_CARD_DATA_URL_CHARS,
                  enhance: true,
                },
              )
            : original;

          return {
            ...finalImage,
            originalDataUrl: original.imageDataUrl,
            usedHighResPhoto: true,
            sourceWidth: mappedCrop ? mappedCrop.sw : decoded.width,
            sourceHeight: mappedCrop ? mappedCrop.sh : decoded.height,
          };
        } finally {
          decoded.cleanup();
        }
      }
    } catch {
      // Fall through cleanly to video frame capture if takePhoto is unsupported on this device
    }
  }

  const original = captureFullLeaveCardVideoFrame(video, crop, { enhance: false });
  const finalImage = enhance
    ? captureFullLeaveCardVideoFrame(video, crop, { enhance: true })
    : original;

  return {
    ...finalImage,
    originalDataUrl: original.imageDataUrl,
    usedHighResPhoto: false,
    sourceWidth: crop ? crop.sw : videoW,
    sourceHeight: crop ? crop.sh : videoH,
  };
}

function sanitizeApiBaseUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    const isHttps = parsed.protocol === 'https:';
    const isLocalHttp =
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1');
    if (!isHttps && !isLocalHttp) return '';
    if (/\.github\.io$/i.test(parsed.hostname)) return '';
    const cleanPath = parsed.pathname
      .replace(/\/api\/scan-(?:credentials|leave-card)\/?$/i, '')
      .replace(/\/+$/, '');
    return `${parsed.origin}${cleanPath === '/' ? '' : cleanPath}`;
  } catch {
    return '';
  }
}

export function getConfiguredApiBaseUrl(): string {
  const raw =
    (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_API_BASE_URL ?? '';
  return sanitizeApiBaseUrl(raw);
}

export function resolveScanEndpointUrl(overrideBaseUrl?: string): string {
  const configuredBase =
    overrideBaseUrl !== undefined ? sanitizeApiBaseUrl(overrideBaseUrl) : getConfiguredApiBaseUrl();
  if (configuredBase) {
    return `${configuredBase}/api/scan-credentials`;
  }
  return '/api/scan-credentials';
}

export function resolveLeaveCardScanEndpointUrl(overrideBaseUrl?: string): string {
  const configuredBase =
    overrideBaseUrl !== undefined ? sanitizeApiBaseUrl(overrideBaseUrl) : getConfiguredApiBaseUrl();
  if (configuredBase) {
    return `${configuredBase}/api/scan-leave-card`;
  }
  return '/api/scan-leave-card';
}

export function isStaticHostWithoutApi(hostnameOverride?: string, overrideBaseUrl?: string): boolean {
  const configuredBase =
    overrideBaseUrl !== undefined ? sanitizeApiBaseUrl(overrideBaseUrl) : getConfiguredApiBaseUrl();
  if (configuredBase) return false;
  const host =
    hostnameOverride ?? (typeof window !== 'undefined' ? window.location.hostname : '');
  return /\.github\.io$/i.test(host.trim());
}

function isCrossOriginEndpoint(endpoint: string): boolean {
  if (typeof window === 'undefined' || endpoint.startsWith('/')) return false;
  try {
    return new URL(endpoint).origin !== window.location.origin;
  } catch {
    return false;
  }
}

async function runBrowserOcrFallback(params: {
  imageDataUrl: string;
  target: ScanTargetMode;
  onStatus?: (message: string) => void;
}): Promise<ScanCredentialsApiResponse> {
  const { scanCredentialsInBrowser } = await import('./browserOcrScanner');
  const result = await scanCredentialsInBrowser({
    imageDataUrl: params.imageDataUrl,
    target: params.target,
    onStatus: params.onStatus,
  });
  return {
    credentials: result.credentials,
    detectedCount: result.detectedCount,
    source: 'browser-ocr',
  };
}

export async function scanCredentialsFromImage(params: {
  imageDataUrl: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  target: ScanTargetMode;
  onStatus?: (message: string) => void;
}): Promise<ScanCredentialsApiResponse> {
  if (isStaticHostWithoutApi()) {
    params.onStatus?.('Using on-device text scanner on this static host...');
    return runBrowserOcrFallback(params);
  }

  if (isEffectiveOffline()) {
    throw new Error(formatOfflineActionError('Scanning an image requires a live connection.'));
  }

  const endpoint = resolveScanEndpointUrl();
  const hasExplicitApiBase = Boolean(getConfiguredApiBaseUrl());
  const crossOrigin = isCrossOriginEndpoint(endpoint);
  const controller = new AbortController();
  const timeoutId = globalThis.setTimeout(() => controller.abort(), SCAN_REQUEST_TIMEOUT_MS);

  params.onStatus?.('Reading credentials from photo...');

  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      credentials: crossOrigin ? 'omit' : 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        imageDataUrl: params.imageDataUrl,
        mimeType: params.mimeType,
        target: params.target,
      }),
      signal: controller.signal,
    });
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('Scanning timed out. Please try again with a closer, well-lit photo.');
    }
    if (hasExplicitApiBase) {
      const isPreviewHost = /^https?:\/\/ais-(?:dev|pre)-/i.test(endpoint);
      throw new Error(
        isPreviewHost
          ? 'VITE_API_BASE_URL points to a temporary preview link (ais-dev/ais-pre), which cannot be called from GitHub Pages. Replace it with your public published .run.app link, or remove it to use the built-in browser scanner.'
          : 'Could not reach the configured live scan server. Make sure VITE_API_BASE_URL points to your public published app link (not GitHub Pages) and try again.',
      );
    }
    throw new Error(
      'Could not reach the scanner service. Check your connection and try again.',
    );
  } finally {
    globalThis.clearTimeout(timeoutId);
  }

  const contentType = (response.headers.get('content-type') ?? '').toLowerCase();
  const isJson = contentType.includes('application/json');
  const payload = (isJson ? await response.json().catch(() => ({})) : {}) as {
    credentials?: ScannedCredentialFields;
    detectedCount?: number;
    error?: string;
  };

  if (!response.ok) {
    if ((response.status === 404 || response.status === 405) && !isJson && !hasExplicitApiBase) {
      params.onStatus?.('No live scan server here — switching to on-device text scanner...');
      return runBrowserOcrFallback(params);
    }
    if (payload.error) {
      throw new Error(payload.error);
    }
    if ((response.status === 404 || response.status === 405) && !isJson) {
      throw new Error(
        'The configured scan server returned no scan endpoint. Make sure VITE_API_BASE_URL is your public published server link (not your GitHub Pages link), or remove it to use the built-in browser scanner.',
      );
    }
    if ((response.status === 401 || response.status === 403) && !isJson) {
      throw new Error('Your app session needs to be refreshed. Reload the page and try scanning again.');
    }
    if (response.status === 413) {
      throw new Error('That photo is too large to upload. Try taking a closer shot or picking a smaller image.');
    }
    if (response.status === 429) {
      throw new Error('Scanning is temporarily busy. Please wait a moment and try again.');
    }
    if (response.status === 502 || response.status === 503 || response.status === 504) {
      throw new Error(
        `The scanner service is temporarily unavailable (HTTP ${response.status}). Please tap Retry Scan in a moment.`,
      );
    }
    throw new Error(
      `Unable to scan credentials from the image right now (HTTP ${response.status}). Please try again.`,
    );
  }

  if (!isJson || !payload.credentials) {
    if (!hasExplicitApiBase) {
      params.onStatus?.('No live scan server here — switching to on-device text scanner...');
      return runBrowserOcrFallback(params);
    }
    throw new Error(
      'Image scanning is unavailable from this host because the server did not return scan data. Open the live published app link or enter the details manually.',
    );
  }

  return {
    credentials: payload.credentials,
    detectedCount: Number(payload.detectedCount ?? 0),
    source: 'server',
  };
}

export interface ScanLeaveCardPageApiResponse {
  page: ScannedLeaveCardPageResult;
  rawRowCount: number;
}

export async function scanLeaveCardPageFromImage(params: {
  imageDataUrl: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  idToken: string;
  pageNumber: number;
  previousYear?: string;
  previousVlBalance?: number | null;
  previousSlBalance?: number | null;
  signal?: AbortSignal;
}): Promise<ScanLeaveCardPageApiResponse> {
  if (isStaticHostWithoutApi()) {
    throw new Error(
      'Full leave card scanning reads dense handwritten tables and requires the live published app server. Open the live published app link (or configure VITE_API_BASE_URL to point to it).',
    );
  }
  if (isEffectiveOffline()) {
    throw new Error(formatOfflineActionError('Scanning leave cards requires a live connection.'));
  }
  if (!params.idToken.trim()) {
    throw new Error('Please sign in as an administrator to scan a full leave card.');
  }

  const endpoint = resolveLeaveCardScanEndpointUrl();
  const hasExplicitApiBase = Boolean(getConfiguredApiBaseUrl());
  const crossOrigin = isCrossOriginEndpoint(endpoint);
  const controller = new AbortController();
  const timeoutId = globalThis.setTimeout(() => controller.abort(), FULL_CARD_SCAN_TIMEOUT_MS);

  const onExternalAbort = () => controller.abort();
  params.signal?.addEventListener('abort', onExternalAbort, { once: true });

  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      credentials: crossOrigin ? 'omit' : 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${params.idToken}`,
      },
      body: JSON.stringify({
        imageDataUrl: params.imageDataUrl,
        mimeType: params.mimeType,
        pageNumber: params.pageNumber,
        previousYear: params.previousYear ?? '',
        previousVlBalance: params.previousVlBalance ?? null,
        previousSlBalance: params.previousSlBalance ?? null,
      }),
      signal: controller.signal,
    });
  } catch (err) {
    if (params.signal?.aborted) {
      throw new Error('Scan cancelled.');
    }
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error(
        `Scanning page ${params.pageNumber} timed out. Try a clearer photo or scan fewer pages at a time.`,
      );
    }
    if (hasExplicitApiBase) {
      throw new Error(
        'Could not reach the configured live scan server. Make sure VITE_API_BASE_URL points to your public published app server.',
      );
    }
    throw new Error('Could not reach the scanner server. Check your connection and try again.');
  } finally {
    globalThis.clearTimeout(timeoutId);
    params.signal?.removeEventListener('abort', onExternalAbort);
  }

  const contentType = (response.headers.get('content-type') ?? '').toLowerCase();
  const isJson = contentType.includes('application/json');
  const payload = (isJson ? await response.json().catch(() => ({})) : {}) as {
    page?: ScannedLeaveCardPageResult;
    rawRowCount?: number;
    error?: string;
  };

  if (!response.ok) {
    if (payload.error) {
      throw new Error(payload.error);
    }
    if ((response.status === 404 || response.status === 405) && !isJson) {
      throw new Error(
        'This host does not expose the full leave card scan endpoint. Open the live published app server to scan handwritten leave cards.',
      );
    }
    if (response.status === 401) {
      throw new Error('Your administrator session expired. Refresh the page and sign in again.');
    }
    if (response.status === 403) {
      throw new Error('Administrator access is required to scan full leave cards.');
    }
    if (response.status === 413) {
      throw new Error(`Page ${params.pageNumber} image is too large. Please pick a smaller photo.`);
    }
    if (response.status === 429) {
      throw new Error('Scanning is temporarily busy. Please wait a moment and try again.');
    }
    throw new Error(
      `Unable to scan page ${params.pageNumber} right now (HTTP ${response.status}). Please try again.`,
    );
  }

  if (!isJson || !payload.page) {
    throw new Error(
      'The scan server returned an unexpected response. Make sure you are using the live published app link.',
    );
  }

  return {
    page: payload.page,
    rawRowCount: Number(payload.rawRowCount ?? payload.page.rows.length),
  };
}
