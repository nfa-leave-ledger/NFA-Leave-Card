import { computeQrCoverageRatio, type VideoCropRect } from './cameraCrop';

export interface DetectedQrCode {
  data: string;
  coverage: number;
}

type JsQrFn = typeof import('jsqr').default;
let cachedJsQrPromise: Promise<JsQrFn> | null = null;

async function loadJsQr(): Promise<JsQrFn> {
  if (!cachedJsQrPromise) {
    cachedJsQrPromise = import('jsqr').then((mod) => {
      const candidate = (mod as { default?: JsQrFn }).default ?? (mod as unknown as JsQrFn);
      return candidate;
    });
  }
  return cachedJsQrPromise;
}

export async function decodeQrFromImageData(
  imageData: ImageData,
  attemptBoth = true,
): Promise<DetectedQrCode | null> {
  if (!imageData.width || !imageData.height) return null;
  const jsQR = await loadJsQr();
  const decoded = jsQR(imageData.data, imageData.width, imageData.height, {
    inversionAttempts: attemptBoth ? 'attemptBoth' : 'dontInvert',
  });
  if (!decoded || !decoded.data) return null;
  return {
    data: decoded.data,
    coverage: computeQrCoverageRatio(decoded.location, imageData.width, imageData.height),
  };
}

export async function decodeQrFromCanvasSource(
  source: CanvasImageSource,
  crop: VideoCropRect,
  options?: { maxDim?: number; attemptBoth?: boolean; reuseCanvas?: HTMLCanvasElement },
): Promise<DetectedQrCode | null> {
  if (crop.sw <= 0 || crop.sh <= 0) return null;
  const maxDim = options?.maxDim ?? 560;
  const scale = Math.min(1, maxDim / Math.max(crop.sw, crop.sh));
  const targetW = Math.max(1, Math.round(crop.sw * scale));
  const targetH = Math.max(1, Math.round(crop.sh * scale));

  const canvas = options?.reuseCanvas ?? document.createElement('canvas');
  if (canvas.width !== targetW) canvas.width = targetW;
  if (canvas.height !== targetH) canvas.height = targetH;

  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, targetW, targetH);
  ctx.drawImage(source, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, targetW, targetH);

  let imageData: ImageData;
  try {
    imageData = ctx.getImageData(0, 0, targetW, targetH);
  } catch {
    return null;
  }
  return decodeQrFromImageData(imageData, options?.attemptBoth ?? false);
}

/**
 * Decodes a QR code from a prepared data URL image.
 * Runs a fast 760px pass first, then falls back to 1280px when a QR code is
 * small or dense inside a full-frame uploaded photo.
 */
export async function decodeQrFromImageDataUrl(dataUrl: string): Promise<DetectedQrCode | null> {
  if (typeof document === 'undefined' || !dataUrl.startsWith('data:image/')) {
    return null;
  }

  const img = await new Promise<HTMLImageElement | null>((resolve) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => resolve(null);
    el.src = dataUrl;
  });
  if (!img) return null;

  const width = img.naturalWidth || img.width;
  const height = img.naturalHeight || img.height;
  if (!width || !height) return null;

  const crop: VideoCropRect = { sx: 0, sy: 0, sw: width, sh: height };
  const scratchCanvas = document.createElement('canvas');

  const firstPass = await decodeQrFromCanvasSource(img, crop, {
    maxDim: 760,
    attemptBoth: true,
    reuseCanvas: scratchCanvas,
  });
  if (firstPass) return firstPass;

  if (Math.max(width, height) > 760) {
    return decodeQrFromCanvasSource(img, crop, {
      maxDim: 1280,
      attemptBoth: true,
      reuseCanvas: scratchCanvas,
    });
  }
  return null;
}
