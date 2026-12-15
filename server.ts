import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import path from 'node:path';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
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
const GEMINI_SCAN_MODEL = 'gemini-3.5-flash-lite';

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
  type: Type.OBJECT,
  properties: {
    name: {
      type: Type.STRING,
      description:
        'Full name clearly visible on the ID, leave card, or credential sheet. When both surname and given name appear, prefer "SURNAME, FIRSTNAME M." format preserving diacritics like Ñ and suffixes like JR.',
    },
    cardNumber: {
      type: Type.STRING,
      description: 'Leave card number or employee ID card number if present.',
    },
    email: {
      type: Type.STRING,
      description: 'Email address if clearly printed or written in the image.',
    },
    password: {
      type: Type.STRING,
      description:
        'Account password ONLY if explicitly written/printed on a login credential slip or screenshot in admin-auth mode; otherwise empty string.',
    },
    contactNumber: {
      type: Type.STRING,
      description: 'Phone or mobile number if clearly shown in the image.',
    },
    position: {
      type: Type.STRING,
      description: 'Job title or position (for example, CLERK III, ADMINISTRATIVE OFFICER II).',
    },
    employmentStatus: {
      type: Type.STRING,
      description: 'One of Permanent, Temporary, Casual, Job Order, or empty string if absent.',
    },
    civilStatus: {
      type: Type.STRING,
      description: 'One of Single, Married, Widowed, Separated, or empty string if absent.',
    },
    entranceToDuty: {
      type: Type.STRING,
      description: 'Entrance to duty / appointment date string if shown in the image.',
    },
    directorateOffice: {
      type: Type.STRING,
      description: 'Directorate, branch, or office code/name (for example, DDN).',
    },
    section: {
      type: Type.STRING,
      description:
        'Branch section code if visible or clearly stated: AGS, BSM, FIN, FM, OBM, QA, or empty string.',
    },
    initialVlBalance: {
      type: Type.STRING,
      description: 'Opening Vacation Leave balance number as a string, or empty string.',
    },
    initialSlBalance: {
      type: Type.STRING,
      description: 'Opening Sick Leave balance number as a string, or empty string.',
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
          : 'Extract all National Food Authority (NFA) employee leave card or ID credentials visible in the image (name, card number, email, position, employment status, civil status, entrance to duty, directorate/office, section AGS/BSM/FIN/FM/OBM/QA, and opening VL/SL balances).';

  return [
    'You are reading an uploaded or camera-captured photo of employee credentials, an ID card, a physical NFA leave card, or a login credential document.',
    focusNote,
    'Rules:',
    '1. Extract ONLY text that is actually visible and legible in the image.',
    '2. Return an empty string "" for any field that is not present or cannot be read reliably. Never invent or guess values.',
    '3. Keep spelling exact, including Filipino diacritics (Ñ/ñ) and suffixes (JR., SR., II, III).',
    '4. For password, always return "" unless target mode explicitly requests login credentials AND a password is clearly written in the image.',
  ].join('\n');
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw Object.assign(new Error('Gemini API key is not configured on the server.'), {
      statusCode: 503,
    });
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      timeout: 25_000,
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function extractErrorDetails(err: unknown): { status: number; message: string } {
  const rawMessage = err instanceof Error ? err.message : String(err);
  const explicitStatus =
    typeof err === 'object' &&
    err !== null &&
    'statusCode' in err &&
    typeof (err as { statusCode?: unknown }).statusCode === 'number'
      ? (err as { statusCode: number }).statusCode
      : 0;

  if (explicitStatus === 503) {
    return { status: 503, message: rawMessage };
  }
  if (
    rawMessage.includes('API_KEY_INVALID') ||
    rawMessage.includes('PERMISSION_DENIED') ||
    rawMessage.includes('403')
  ) {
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
  return {
    status: 502,
    message: 'Unable to scan the image right now. Please try again with a clearer photo.',
  };
}

async function generateCredentialScan(
  ai: GoogleGenAI,
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp',
  base64Data: string,
  target: ScanTargetMode,
) {
  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      return await ai.models.generateContent({
        model: GEMINI_SCAN_MODEL,
        contents: {
          parts: [
            {
              inlineData: {
                mimeType,
                data: base64Data,
              },
            },
            {
              text: buildScanPrompt(target),
            },
          ],
        },
        config: {
          systemInstruction:
            'Extract structured employee and login credentials from images accurately without fabricating missing fields.',
          responseMimeType: 'application/json',
          responseSchema: SCAN_RESPONSE_SCHEMA,
          thinkingConfig: {
            thinkingLevel: ThinkingLevel.MINIMAL,
          },
        },
      });
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isTransient =
        msg.includes('429') ||
        msg.includes('503') ||
        msg.includes('504') ||
        msg.includes('UNAVAILABLE') ||
        msg.includes('DEADLINE_EXCEEDED');
      if (!isTransient || attempt === 1) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, 750));
    }
  }
  throw lastError;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '10mb' }));

  app.post('/api/scan-credentials', async (req: Request, res: Response) => {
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

      const ai = getGeminiClient();
      const response = await generateCredentialScan(
        ai,
        parsedImage.mimeType,
        parsedImage.base64Data,
        target,
      );

      const rawText = (response.text ?? '{}').trim();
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
      console.error('[api/scan-credentials] error:', err);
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
