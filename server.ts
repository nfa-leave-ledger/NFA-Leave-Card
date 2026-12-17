import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import path from 'node:path';
import { GoogleGenAI } from '@google/genai';
import {
  countDetectedCredentialFields,
  isValidScanTargetMode,
  normalizeScannedCredentials,
  parseImageDataUrl,
  type ScanTargetMode,
} from './src/utils/credentialScanner.ts';

function resolveServerPort(): number {
  const portFlagIndex = process.argv.indexOf('--port');
  if (portFlagIndex !== -1 && process.argv[portFlagIndex + 1]) {
    const cliPort = Number.parseInt(process.argv[portFlagIndex + 1], 10);
    if (Number.isFinite(cliPort) && cliPort > 0) return cliPort;
  }
  const envPort = Number.parseInt(process.env.PORT ?? '3000', 10);
  return Number.isFinite(envPort) && envPort > 0 ? envPort : 3000;
}

const PORT = resolveServerPort();
const ROOT_DIR = import.meta.dirname;
const GEMINI_PRIMARY_SCAN_MODEL = 'gemini-3.5-flash-lite';
const GEMINI_FALLBACK_SCAN_MODEL = 'gemini-4-hydrogen';
const DEFAULT_ALLOWED_SCAN_ORIGINS = ['https://nfa-leave-ledger.github.io'];
const SCAN_RATE_WINDOW_MS = 5 * 60 * 1000;
const SCAN_RATE_MAX_REQUESTS = 20;
const SCAN_RATE_MAX_TRACKED_IPS = 5_000;

const DEV_VITE_CLIENT_SHIM = `import "/node_modules/vite/dist/client/env.mjs";

const sheetsMap = new Map();
const linkSheetsMap = new Map();
if ("document" in globalThis) {
  document.querySelectorAll("style[data-vite-dev-id]").forEach((el) => {
    sheetsMap.set(el.getAttribute("data-vite-dev-id"), el);
  });
  document.querySelectorAll('link[rel="stylesheet"][data-vite-dev-id]').forEach((el) => {
    linkSheetsMap.set(el.getAttribute("data-vite-dev-id"), el);
  });
}

let lastInsertedStyle;
function updateStyle(id, content) {
  if (linkSheetsMap.has(id)) return;
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement("style");
    style.setAttribute("type", "text/css");
    style.setAttribute("data-vite-dev-id", id);
    style.textContent = content;
    if (!lastInsertedStyle) {
      document.head.appendChild(style);
      setTimeout(() => {
        lastInsertedStyle = undefined;
      }, 0);
    } else {
      lastInsertedStyle.insertAdjacentElement("afterend", style);
    }
    lastInsertedStyle = style;
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
  sheetsMap.set(id, style);
}

function removeStyle(id) {
  if (linkSheetsMap.has(id)) {
    document
      .querySelectorAll(\`link[rel="stylesheet"][data-vite-dev-id="\${CSS.escape(id)}"]\`)
      .forEach((el) => el.remove());
    linkSheetsMap.delete(id);
  }
  const style = sheetsMap.get(id);
  if (style && style.parentNode) {
    style.parentNode.removeChild(style);
    sheetsMap.delete(id);
  }
}

function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}

function injectQuery(url, queryToInject) {
  if (url[0] !== "." && url[0] !== "/") return url;
  const pathname = url.replace(/[?#].*$/, "");
  const { search, hash } = new URL(url, "http://vite.dev");
  return \`\${pathname}?\${queryToInject}\${search ? "&" + search.slice(1) : ""}\${hash || ""}\`;
}

const { HTMLElement = class {} } = globalThis;
class ErrorOverlay extends HTMLElement {
  close() {
    this.parentNode?.removeChild(this);
  }
}

export { ErrorOverlay, createHotContext, injectQuery, removeStyle, updateStyle };
`;

const DEV_SW_CLEANUP_SHIM = `self.addEventListener('install', () => {
  self.skipWaiting();
});
self.addEventListener('activate', (event) => {
  event.waitUntil(
    self.registration
      .unregister()
      .then(() => self.clients.matchAll({ type: 'window' }))
      .then((clients) => {
        clients.forEach((client) => {
          if ('navigate' in client) {
            void client.navigate(client.url);
          }
        });
      }),
  );
});
`;

const SCAN_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    name: {
      type: 'string',
      description:
        'Full name clearly visible on the ID, leave card, or credential sheet. When both surname and given name appear, prefer "SURNAME, FIRSTNAME M." format preserving diacritics like Ñ and suffixes like JR.',
    },
    cardNumber: {
      type: 'string',
      description: 'Leave card number (often printed or written near the top-right corner) or employee ID card number if present.',
    },
    email: {
      type: 'string',
      description: 'Email address if clearly printed or written in the image.',
    },
    password: {
      type: 'string',
      description:
        'Account password ONLY if explicitly written/printed on a login credential slip or screenshot in admin-auth mode; otherwise empty string.',
    },
    contactNumber: {
      type: 'string',
      description: 'Phone or mobile number if clearly shown in the image.',
    },
    position: {
      type: 'string',
      description: 'Job title or position (for example, CLERK III, ADMINISTRATIVE OFFICER II).',
    },
    employmentStatus: {
      type: 'string',
      description: 'One of Permanent, Temporary, Casual, Job Order, or empty string if absent.',
    },
    civilStatus: {
      type: 'string',
      description: 'One of Single, Married, Widowed, Separated, or empty string if absent.',
    },
    entranceToDuty: {
      type: 'string',
      description: 'Entrance to duty / appointment date string if shown in the image (for example, July 20, 2015).',
    },
    directorateOffice: {
      type: 'string',
      description: 'Directorate, branch, or office code/name (for example, DDN).',
    },
    section: {
      type: 'string',
      description:
        'Branch section code if visible or clearly stated: AGS, BSM, FIN, FM, OBM, QA, or empty string.',
    },
    initialVlBalance: {
      type: 'string',
      description: 'Opening Vacation Leave balance number (e.g. BAL. BROUGHT FORWARD) as a string, or empty string.',
    },
    initialSlBalance: {
      type: 'string',
      description: 'Opening Sick Leave balance number (e.g. BAL. BROUGHT FORWARD) as a string, or empty string.',
    },
  },
};

function buildScanPrompt(target: ScanTargetMode): string {
  const focusNote =
    target === 'employee-lookup'
      ? 'Focus on accurately reading the employee full name or surname from the ID card, appointment document, or leave card.'
      : target === 'admin-auth'
        ? 'Extract administrator login or registration details visible in the image (email, display name, and password only if explicitly shown on a credential note or slip).'
        : target === 'profile-contact'
          ? 'Focus on extracting the person email address and contact/mobile number visible in the image.'
          : 'Extract all National Food Authority (NFA) employee leave card or ID credentials visible in the image. On a physical NFA Employee\'s Leave Card, Card No. is near the top-right; row 1 has Name, Employment Status, and Entrance to Duty; row 2 has Position, Civil Status, and Directorate/Office; the first ledger row "BAL. BROUGHT FORWARD" holds opening VL and SL balances if filled. Also include email and section (AGS/BSM/FIN/FM/OBM/QA) if visible.';

  return [
    'You are reading an uploaded or camera-captured photo of employee credentials, an ID card, a physical (possibly handwritten) NFA leave card, or a login credential document.',
    focusNote,
    'Rules:',
    '1. Extract ONLY text that is actually visible and legible in the image. Inspect handwritten header lines carefully before deciding.',
    '2. Return an empty string "" for any field that is not present or cannot be read reliably. Never invent values.',
    '3. Keep spelling exact, including Filipino diacritics (Ñ/ñ) and suffixes (JR., SR., II, III).',
    '4. For password, always return "" unless target mode explicitly requests login credentials AND a password is clearly written in the image.',
  ].join('\n');
}

function getGeminiClient(timeoutMs = 24_000): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw Object.assign(new Error('Gemini API key is not configured on the server.'), {
      statusCode: 503,
    });
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      timeout: timeoutMs,
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function extractErrorDetails(err: unknown): { status: number; message: string } {
  const rawMessage = err instanceof Error ? err.message : String(err);
  const lower = rawMessage.toLowerCase();
  const explicitStatus =
    typeof err === 'object' &&
    err !== null &&
    'statusCode' in err &&
    typeof (err as { statusCode?: unknown }).statusCode === 'number'
      ? (err as { statusCode: number }).statusCode
      : 0;

  if (explicitStatus === 503 && rawMessage.includes('API key is not configured')) {
    return { status: 503, message: rawMessage };
  }
  if (rawMessage.includes('API_KEY_INVALID') || rawMessage.includes('PERMISSION_DENIED') || rawMessage.includes('403')) {
    return {
      status: 403,
      message: 'Gemini API access was denied. Check your API key in Settings > Secrets.',
    };
  }
  if (rawMessage.includes('RESOURCE_EXHAUSTED') || rawMessage.includes('429')) {
    return {
      status: 429,
      message: 'Scanning is temporarily busy. Please wait a moment and try again.',
    };
  }
  if (
    explicitStatus === 503 ||
    rawMessage.includes('503') ||
    rawMessage.includes('UNAVAILABLE') ||
    lower.includes('high demand') ||
    lower.includes('overloaded')
  ) {
    return {
      status: 503,
      message:
        'The scanning service is temporarily experiencing high demand. Please wait a few seconds and tap Retry Scan.',
    };
  }
  if (
    rawMessage.includes('DEADLINE_EXCEEDED') ||
    rawMessage.includes('504') ||
    lower.includes('timeout') ||
    lower.includes('aborted')
  ) {
    return {
      status: 504,
      message: 'Scanning took too long on that photo. Please try again with a closer, clearer shot.',
    };
  }
  return {
    status: 502,
    message: 'Unable to scan the image right now. Please try again with a clearer photo.',
  };
}

function stripJsonCodeFences(raw: string): string {
  const trimmed = raw.trim();
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  return fenced ? fenced[1].trim() : trimmed;
}

function isTransientScanError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  const lower = msg.toLowerCase();
  return (
    msg.includes('429') ||
    msg.includes('500') ||
    msg.includes('502') ||
    msg.includes('503') ||
    msg.includes('504') ||
    msg.includes('UNAVAILABLE') ||
    msg.includes('DEADLINE_EXCEEDED') ||
    lower.includes('high demand') ||
    lower.includes('overloaded') ||
    lower.includes('fetch failed') ||
    lower.includes('timeout') ||
    lower.includes('aborted')
  );
}

function withHardTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Scan attempt timeout after ${timeoutMs}ms (DEADLINE_EXCEEDED).`));
    }, timeoutMs);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

function normalizeOrigin(raw: string, allowLoopbackHttp: boolean): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    const isHttps = parsed.protocol === 'https:';
    const isLocalHttp =
      allowLoopbackHttp &&
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1');
    if (!isHttps && !isLocalHttp) return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

function buildAllowedScanOrigins(): Set<string> {
  const isProd = process.env.NODE_ENV === 'production';
  const allowLoopbackHttp = !isProd;
  const configured = (process.env.ALLOWED_SCAN_ORIGINS ?? '')
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
  const candidates = [
    ...DEFAULT_ALLOWED_SCAN_ORIGINS,
    ...configured,
    ...(process.env.APP_URL ? [process.env.APP_URL] : []),
  ];
  const allowed = new Set<string>();
  for (const candidate of candidates) {
    const origin = normalizeOrigin(candidate, allowLoopbackHttp);
    if (origin) allowed.add(origin);
  }
  return allowed;
}

function isSameHostOrigin(origin: string, req: Request): boolean {
  const forwardedHost = req.header('x-forwarded-host')?.split(',')[0]?.trim();
  const host = forwardedHost || req.header('host')?.trim();
  if (!host) return false;
  try {
    const parsed = new URL(origin);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    if (req.protocol === 'https' && parsed.protocol !== 'https:') return false;
    return parsed.host.toLowerCase() === host.toLowerCase();
  } catch {
    return false;
  }
}

function createScanRateLimiter() {
  const buckets = new Map<string, { count: number; resetAt: number }>();
  return function checkRateLimit(ip: string): { allowed: boolean; retryAfterSec: number } {
    const now = Date.now();
    if (buckets.size >= SCAN_RATE_MAX_TRACKED_IPS) {
      for (const [key, entry] of buckets) {
        if (entry.resetAt <= now) buckets.delete(key);
      }
      if (buckets.size >= SCAN_RATE_MAX_TRACKED_IPS) {
        const oldestKey = buckets.keys().next().value;
        if (oldestKey !== undefined) buckets.delete(oldestKey);
      }
    }
    const existing = buckets.get(ip);
    if (!existing || existing.resetAt <= now) {
      buckets.set(ip, { count: 1, resetAt: now + SCAN_RATE_WINDOW_MS });
      return { allowed: true, retryAfterSec: 0 };
    }
    if (existing.count >= SCAN_RATE_MAX_REQUESTS) {
      return {
        allowed: false,
        retryAfterSec: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
      };
    }
    existing.count += 1;
    return { allowed: true, retryAfterSec: 0 };
  };
}

async function generateCredentialScan(
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp',
  base64Data: string,
  target: ScanTargetMode,
): Promise<string> {
  const attempts: {
    model: string;
    thinkingLevel: 'low' | 'minimal';
    timeoutMs: number;
  }[] = [
    { model: GEMINI_PRIMARY_SCAN_MODEL, thinkingLevel: 'low', timeoutMs: 16_000 },
    { model: GEMINI_PRIMARY_SCAN_MODEL, thinkingLevel: 'minimal', timeoutMs: 14_000 },
    { model: GEMINI_FALLBACK_SCAN_MODEL, thinkingLevel: 'low', timeoutMs: 20_000 },
  ];

  let lastError: unknown;
  for (let i = 0; i < attempts.length; i += 1) {
    const plan = attempts[i];
    try {
      const ai = getGeminiClient(plan.timeoutMs);
      const interaction = await withHardTimeout(
        ai.interactions.create({
          model: plan.model,
          store: false,
          system_instruction:
            'Extract structured employee and login credentials from images accurately without fabricating missing fields. Return JSON matching the requested schema only.',
          input: [
            {
              type: 'image',
              mime_type: mimeType,
              data: base64Data,
            },
            {
              type: 'text',
              text: buildScanPrompt(target),
            },
          ],
          generation_config: {
            thinking_level: plan.thinkingLevel,
          },
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: SCAN_RESPONSE_SCHEMA,
          },
        }),
        plan.timeoutMs,
      );
      return interaction.output_text ?? '{}';
    } catch (err) {
      lastError = err;
      const isLast = i === attempts.length - 1;
      if (!isTransientScanError(err) || isLast) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, 350));
    }
  }
  throw lastError;
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);

  const allowedScanOrigins = buildAllowedScanOrigins();
  const checkScanRateLimit = createScanRateLimiter();

  app.use('/api/scan-credentials', (req: Request, res: Response, next: NextFunction) => {
    const origin = req.header('origin');
    if (origin) {
      res.set('Vary', 'Origin');
      const isAllowed = isSameHostOrigin(origin, req) || allowedScanOrigins.has(origin);
      if (!isAllowed) {
        res.status(403).json({ error: 'This site origin is not allowed to call the scan endpoint.' });
        return;
      }
      res.set('Access-Control-Allow-Origin', origin);
      res.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
      res.set('Access-Control-Allow-Headers', 'Content-Type, Accept');
      res.set('Access-Control-Max-Age', '600');
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.use(express.json({ limit: '10mb' }));

  app.post('/api/scan-credentials', async (req: Request, res: Response) => {
    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    const rateCheck = checkScanRateLimit(clientIp);
    if (!rateCheck.allowed) {
      res.set('Retry-After', String(rateCheck.retryAfterSec));
      res.status(429).json({
        error: 'Too many scan requests from this connection. Please wait a few minutes and try again.',
      });
      return;
    }
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const target: ScanTargetMode = isValidScanTargetMode(body.target)
        ? body.target
        : 'employee-card';
      const parsedImage = parseImageDataUrl(
        body.imageDataUrl ?? body.imageBase64,
        body.mimeType,
      );

      if (!parsedImage) {
        res.status(400).json({
          error: 'Please capture or upload a valid JPEG, PNG, or WebP image (max 6 MB).',
        });
        return;
      }

      const rawOutput = await generateCredentialScan(
        parsedImage.mimeType,
        parsedImage.base64Data,
        target,
      );

      const rawText = stripJsonCodeFences(rawOutput || '{}');
      let parsedJson: Record<string, unknown> = {};
      try {
        const candidate = JSON.parse(rawText);
        if (candidate && typeof candidate === 'object' && !Array.isArray(candidate)) {
          parsedJson = candidate as Record<string, unknown>;
        }
      } catch {
        res.status(502).json({
          error: 'Could not read structured credentials from that image. Please try a clearer photo.',
        });
        return;
      }

      const credentials = normalizeScannedCredentials(parsedJson, target);
      const detectedCount = countDetectedCredentialFields(credentials, target);

      res.json({
        credentials,
        detectedCount,
      });
    } catch (err) {
      const { status, message } = extractErrorDetails(err);
      console.error('[api/scan-credentials] error:', err instanceof Error ? err.message : String(err));
      res.status(status).json({ error: message });
    }
  });

  app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) {
      next(err);
      return;
    }
    const status =
      typeof err === 'object' && err !== null && 'status' in err && typeof err.status === 'number'
        ? err.status
        : 400;
    const type =
      typeof err === 'object' && err !== null && 'type' in err && typeof err.type === 'string'
        ? err.type
        : '';
    if (type === 'entity.too.large' || status === 413) {
      res.status(413).json({ error: 'Uploaded image is too large. Please choose a smaller photo.' });
      return;
    }
    if (type === 'entity.parse.failed' || status === 400) {
      res.status(400).json({ error: 'Invalid request payload. Please try again.' });
      return;
    }
    console.error('[server] unhandled error:', err);
    res.status(500).json({ error: 'An unexpected server error occurred. Please try again.' });
  });

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(ROOT_DIR, 'dist');
    app.use(express.static(distDir));
    app.all('/api/*', (_req, res) => {
      res.status(404).json({ error: 'API endpoint not found.' });
    });
    app.get('/assets/*', (_req, res) => {
      res.status(404).type('text/plain').send('Asset not found.');
    });
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    app.get('/@vite/client', (_req, res) => {
      res.set('Cache-Control', 'no-store').type('application/javascript').send(DEV_VITE_CLIENT_SHIM);
    });
    app.get(['/dev-sw.js', '/sw.js'], (_req, res) => {
      res.set('Cache-Control', 'no-store').type('application/javascript').send(DEV_SW_CLEANUP_SHIM);
    });
    app.get('/manifest.webmanifest', (_req, res) => {
      res
        .set('Cache-Control', 'no-store')
        .type('application/manifest+json')
        .json({
          id: './',
          name: 'NFA Leave Card',
          short_name: 'NFA Leave',
          description:
            'Digital employee leave card ledger system with automatic Vacation Leave and Sick Leave balance calculation.',
          theme_color: '#1E3A5F',
          background_color: '#F4F6F9',
          display: 'standalone',
          start_url: './',
          scope: './',
          icons: [
            { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
            { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
            { src: 'pwa-maskable-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          ],
        });
    });
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
        watch: null,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    const mode = process.env.NODE_ENV === 'production' ? 'production' : 'development';
    console.log(`NFA Leave Card server running on http://0.0.0.0:${PORT} (${mode})`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
