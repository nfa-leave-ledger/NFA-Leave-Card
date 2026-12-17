import type { ScanTargetMode, ScannedCredentialFields } from './credentialScanner';
import type { VideoCropRect } from './cameraCrop';

const MAX_SCAN_DIMENSION_PX = 1600;
const MAX_RAW_UPLOAD_BYTES = 25 * 1024 * 1024;
const TARGET_MAX_DATA_URL_CHARS = 1_450_000;
const SCAN_REQUEST_TIMEOUT_MS = 72_000;

const COMPRESSION_STEPS: readonly (readonly [number, number])[] = [
  [1600, 0.86],
  [1400, 0.78],
  [1200, 0.7],
  [1000, 0.62],
  [840, 0.56],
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
): PreparedScanImage {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Browser canvas is unavailable to process this image.');
  }

  const sx = crop ? crop.sx : 0;
  const sy = crop ? crop.sy : 0;
  const sw = crop && crop.sw > 0 ? crop.sw : width;
  const sh = crop && crop.sh > 0 ? crop.sh : height;

  let bestDataUrl = '';
  for (const [maxDim, quality] of COMPRESSION_STEPS) {
    const scale = Math.min(1, maxDim / Math.max(sw, sh));
    const targetWidth = Math.max(1, Math.round(sw * scale));
    const targetHeight = Math.max(1, Math.round(sh * scale));
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, targetWidth, targetHeight);
    ctx.drawImage(source, sx, sy, sw, sh, 0, 0, targetWidth, targetHeight);
    bestDataUrl = canvas.toDataURL('image/jpeg', quality);
    if (bestDataUrl.length <= TARGET_MAX_DATA_URL_CHARS) {
      break;
    }
  }

  return {
    imageDataUrl: bestDataUrl,
    mimeType: 'image/jpeg',
  };
}

export async function prepareCredentialScanImage(file: Blob): Promise<PreparedScanImage> {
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
    const fitsWithoutResize = Math.max(decoded.width, decoded.height) <= MAX_SCAN_DIMENSION_PX;
    if (
      fitsWithoutResize &&
      file.size <= 900_000 &&
      (rawType === 'image/png' || rawType === 'image/webp')
    ) {
      const rawDataUrl = await readBlobAsDataUrl(file);
      if (rawDataUrl.length <= TARGET_MAX_DATA_URL_CHARS) {
        return {
          imageDataUrl: rawDataUrl,
          mimeType: rawType as 'image/png' | 'image/webp',
        };
      }
    }

    return encodeCanvasAdaptively(decoded.source, decoded.width, decoded.height);
  } finally {
    decoded.cleanup();
  }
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
      .replace(/\/api\/scan-credentials\/?$/i, '')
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

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error('You appear to be offline. Connect to the internet to scan an image.');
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
