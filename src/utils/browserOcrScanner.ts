import type { Worker } from 'tesseract.js';
import {
  countDetectedCredentialFields,
  type ScanTargetMode,
  type ScannedCredentialFields,
} from './credentialScanner';
import { parseCredentialsFromOcrText } from './ocrCredentialParser';

const OCR_TIMEOUT_MS = 40_000;

let sharedWorkerPromise: Promise<Worker> | null = null;
let activeProgressListener: ((message: string) => void) | null = null;

function formatLoggerStatus(status: string, progress: number): string {
  const pct = Math.max(0, Math.min(100, Math.round(progress * 100)));
  if (status.includes('loading tesseract core') || status.includes('initializing tesseract')) {
    return 'Loading on-device text scanner...';
  }
  if (status.includes('loading language')) {
    return pct > 0
      ? `Downloading language data (${pct}%)...`
      : 'Downloading language data (first scan only)...';
  }
  if (status.includes('recognizing text')) {
    return pct > 0 ? `Reading text on your device (${pct}%)...` : 'Reading text on your device...';
  }
  return 'Preparing on-device text scanner...';
}

async function getOcrWorker(): Promise<Worker> {
  if (!sharedWorkerPromise) {
    sharedWorkerPromise = (async () => {
      const { createWorker } = await import('tesseract.js');
      return createWorker('eng', 1, {
        logger: (info: { status?: string; progress?: number }) => {
          if (activeProgressListener && typeof info.status === 'string') {
            activeProgressListener(formatLoggerStatus(info.status, Number(info.progress ?? 0)));
          }
        },
      });
    })().catch((err) => {
      sharedWorkerPromise = null;
      throw err;
    });
  }
  return sharedWorkerPromise;
}

function runWithTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = globalThis.setTimeout(() => {
      reject(new Error('On-device scanning timed out. Please try a clearer, cropped photo.'));
    }, timeoutMs);
    promise.then(
      (value) => {
        globalThis.clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        globalThis.clearTimeout(timer);
        reject(err);
      },
    );
  });
}

export async function scanCredentialsInBrowser(params: {
  imageDataUrl: string;
  target: ScanTargetMode;
  onStatus?: (message: string) => void;
}): Promise<{ credentials: ScannedCredentialFields; detectedCount: number }> {
  params.onStatus?.('Loading on-device text scanner (first scan only)...');
  activeProgressListener = params.onStatus ?? null;
  try {
    const worker = await runWithTimeout(getOcrWorker(), OCR_TIMEOUT_MS);
    const { data } = await runWithTimeout(worker.recognize(params.imageDataUrl), OCR_TIMEOUT_MS);
    const rawText = typeof data?.text === 'string' ? data.text : '';
    const credentials = parseCredentialsFromOcrText(rawText, params.target);
    const detectedCount = countDetectedCredentialFields(credentials, params.target);
    return { credentials, detectedCount };
  } catch (err) {
    sharedWorkerPromise = null;
    if (err instanceof Error && err.message.includes('timed out')) {
      throw err;
    }
    throw new Error(
      'Could not load the on-device text scanner. Check your internet connection, open the live published app link, or type the details manually.',
    );
  } finally {
    activeProgressListener = null;
  }
}
