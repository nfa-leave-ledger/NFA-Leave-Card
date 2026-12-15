import type { ScanTargetMode, ScannedCredentialFields } from './credentialScanner';

const MAX_SCAN_DIMENSION_PX = 1600;
const MAX_UPLOAD_BYTES = 6 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);

export interface PreparedScanImage {
  imageDataUrl: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
}

export interface ScanCredentialsApiResponse {
  credentials: ScannedCredentialFields;
  detectedCount: number;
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

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('The selected file is not a valid readable image.'));
    img.src = src;
  });
}

export async function prepareCredentialScanImage(file: Blob): Promise<PreparedScanImage> {
  const rawType = file.type.toLowerCase();
  if (rawType && !ALLOWED_IMAGE_TYPES.has(rawType)) {
    throw new Error('Please choose a JPEG, PNG, or WebP image.');
  }
  if (file.size > MAX_UPLOAD_BYTES * 2) {
    throw new Error('Image is too large. Please choose a photo under 12 MB.');
  }

  const rawDataUrl = await readBlobAsDataUrl(file);
  const img = await loadImageElement(rawDataUrl);

  const width = img.naturalWidth || img.width;
  const height = img.naturalHeight || img.height;
  if (!width || !height) {
    throw new Error('Unable to read image dimensions.');
  }

  const scale = Math.min(1, MAX_SCAN_DIMENSION_PX / Math.max(width, height));
  const targetWidth = Math.max(1, Math.round(width * scale));
  const targetHeight = Math.max(1, Math.round(height * scale));

  if (scale === 1 && file.size <= 1_500_000 && (rawType === 'image/png' || rawType === 'image/webp')) {
    return {
      imageDataUrl: rawDataUrl,
      mimeType: rawType as 'image/png' | 'image/webp',
    };
  }

  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Browser canvas is unavailable to process this image.');
  }
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, targetWidth, targetHeight);
  ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

  const jpegDataUrl = canvas.toDataURL('image/jpeg', 0.88);
  return {
    imageDataUrl: jpegDataUrl,
    mimeType: 'image/jpeg',
  };
}

export function captureVideoFrameToDataUrl(video: HTMLVideoElement): PreparedScanImage {
  const width = video.videoWidth;
  const height = video.videoHeight;
  if (!width || !height) {
    throw new Error('Camera feed is still starting. Please wait a moment and try again.');
  }

  const scale = Math.min(1, MAX_SCAN_DIMENSION_PX / Math.max(width, height));
  const targetWidth = Math.max(1, Math.round(width * scale));
  const targetHeight = Math.max(1, Math.round(height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not capture frame from camera.');
  }
  ctx.drawImage(video, 0, 0, targetWidth, targetHeight);

  return {
    imageDataUrl: canvas.toDataURL('image/jpeg', 0.9),
    mimeType: 'image/jpeg',
  };
}

export async function scanCredentialsFromImage(params: {
  imageDataUrl: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  target: ScanTargetMode;
}): Promise<ScanCredentialsApiResponse> {
  let response: Response;
  try {
    response = await fetch('/api/scan-credentials', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(params),
    });
  } catch {
    throw new Error(
      'Could not reach the credential scanner service. Please check your connection and try again.',
    );
  }

  const contentType = response.headers.get('content-type') ?? '';
  const payload = (await response.json().catch(() => ({}))) as {
    credentials?: ScannedCredentialFields;
    detectedCount?: number;
    error?: string;
  };

  if (!response.ok) {
    if ((response.status === 404 || response.status === 405) && !contentType.includes('application/json')) {
      throw new Error(
        'Credential image scanning requires the live app server and is unavailable on static hosting.',
      );
    }
    throw new Error(
      payload.error || 'Unable to scan credentials from the image right now. Please try again.',
    );
  }

  if (!payload.credentials) {
    throw new Error('Unexpected response from credential scanner.');
  }

  return {
    credentials: payload.credentials,
    detectedCount: Number(payload.detectedCount ?? 0),
  };
}
