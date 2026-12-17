import QRCode from 'qrcode';
import fallbackNfaLogoSvgUrl from '../assets/nfa-logo.svg';

const QR_CANVAS_SIZE_PX = 512;
const QR_MARGIN_MODULES = 3;
const QR_DARK_COLOR = '#1E3A5F';
const QR_LIGHT_COLOR = '#FFFFFF';
// Level H recovers up to 30% of codewords; a 21.5% circular cushion covers ~4.5% of the matrix area.
const BADGE_DIAMETER_RATIO = 0.215;
const LOGO_DIAMETER_RATIO = 0.188;
const LOGO_LOAD_TIMEOUT_MS = 6000;
const CACHED_LOGO_SIZE_PX = 256;

function resolvePublicAssetUrl(relativePath: string): string {
  const base = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? './';
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  return `${normalizedBase}${relativePath.replace(/^\/+/, '')}`;
}

export const OFFICIAL_NFA_QR_LOGO_URL = resolvePublicAssetUrl(
  'assets/aistudio/image_7d2cd3b6.png',
);

let cachedPreparedLogo: HTMLCanvasElement | null = null;
let inFlightLogoPromise: Promise<HTMLCanvasElement | null> | null = null;

function loadImageElement(src: string, timeoutMs: number): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.decoding = 'async';
    let settled = false;

    const finish = (result: HTMLImageElement | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      img.onload = null;
      img.onerror = null;
      resolve(result);
    };

    const timer = window.setTimeout(() => finish(null), timeoutMs);
    img.onload = () => {
      if ((img.naturalWidth || img.width) > 0 && (img.naturalHeight || img.height) > 0) {
        finish(img);
      } else {
        finish(null);
      }
    };
    img.onerror = () => finish(null);
    img.src = src;
  });
}

/**
 * Progressively downsamples the high-resolution logo (e.g. 6000×6000 PNG) and
 * trims uneven outer white margin so the circular NFA seal renders sharply and
 * sits dead-center inside the QR badge.
 */
function prepareTrimmedLogoCanvas(img: HTMLImageElement): HTMLCanvasElement | null {
  const naturalW = img.naturalWidth || img.width;
  const naturalH = img.naturalHeight || img.height;
  if (!naturalW || !naturalH) return null;

  let current: CanvasImageSource = img;
  let curW = naturalW;
  let curH = naturalH;

  // Step down in halves to avoid aliasing artifacts when shrinking large PNGs.
  while (Math.max(curW, curH) > CACHED_LOGO_SIZE_PX * 2) {
    const nextW = Math.max(CACHED_LOGO_SIZE_PX, Math.round(curW / 2));
    const nextH = Math.max(CACHED_LOGO_SIZE_PX, Math.round(curH / 2));
    const stepCanvas = document.createElement('canvas');
    stepCanvas.width = nextW;
    stepCanvas.height = nextH;
    const stepCtx = stepCanvas.getContext('2d');
    if (!stepCtx) return null;
    stepCtx.imageSmoothingEnabled = true;
    stepCtx.imageSmoothingQuality = 'high';
    stepCtx.drawImage(current, 0, 0, nextW, nextH);
    current = stepCanvas;
    curW = nextW;
    curH = nextH;
  }

  const probeCanvas = document.createElement('canvas');
  probeCanvas.width = CACHED_LOGO_SIZE_PX;
  probeCanvas.height = CACHED_LOGO_SIZE_PX;
  const probeCtx = probeCanvas.getContext('2d', { willReadFrequently: true });
  if (!probeCtx) return null;
  probeCtx.fillStyle = '#FFFFFF';
  probeCtx.fillRect(0, 0, CACHED_LOGO_SIZE_PX, CACHED_LOGO_SIZE_PX);
  probeCtx.imageSmoothingEnabled = true;
  probeCtx.imageSmoothingQuality = 'high';
  probeCtx.drawImage(current, 0, 0, CACHED_LOGO_SIZE_PX, CACHED_LOGO_SIZE_PX);

  let minX = CACHED_LOGO_SIZE_PX;
  let minY = CACHED_LOGO_SIZE_PX;
  let maxX = -1;
  let maxY = -1;
  try {
    const { data } = probeCtx.getImageData(0, 0, CACHED_LOGO_SIZE_PX, CACHED_LOGO_SIZE_PX);
    for (let y = 0; y < CACHED_LOGO_SIZE_PX; y += 1) {
      for (let x = 0; x < CACHED_LOGO_SIZE_PX; x += 1) {
        const idx = (y * CACHED_LOGO_SIZE_PX + x) * 4;
        const alpha = data[idx + 3];
        if (alpha > 20 && (data[idx] < 238 || data[idx + 1] < 238 || data[idx + 2] < 238)) {
          if (x < minX) minX = x;
          if (y < minY) minY = y;
          if (x > maxX) maxX = x;
          if (y > maxY) maxY = y;
        }
      }
    }
  } catch {
    return probeCanvas;
  }

  if (maxX <= minX || maxY <= minY) {
    return probeCanvas;
  }

  const boxW = maxX - minX + 1;
  const boxH = maxY - minY + 1;
  const side = Math.min(CACHED_LOGO_SIZE_PX, Math.max(boxW, boxH) + 2);
  const centerX = (minX + maxX + 1) / 2;
  const centerY = (minY + maxY + 1) / 2;
  const sx = Math.max(0, Math.min(CACHED_LOGO_SIZE_PX - side, centerX - side / 2));
  const sy = Math.max(0, Math.min(CACHED_LOGO_SIZE_PX - side, centerY - side / 2));

  const outCanvas = document.createElement('canvas');
  outCanvas.width = CACHED_LOGO_SIZE_PX;
  outCanvas.height = CACHED_LOGO_SIZE_PX;
  const outCtx = outCanvas.getContext('2d');
  if (!outCtx) return probeCanvas;
  outCtx.fillStyle = '#FFFFFF';
  outCtx.fillRect(0, 0, CACHED_LOGO_SIZE_PX, CACHED_LOGO_SIZE_PX);
  outCtx.imageSmoothingEnabled = true;
  outCtx.imageSmoothingQuality = 'high';
  outCtx.drawImage(probeCanvas, sx, sy, side, side, 0, 0, CACHED_LOGO_SIZE_PX, CACHED_LOGO_SIZE_PX);
  return outCanvas;
}

async function getPreparedNfaLogo(logoUrl: string): Promise<HTMLCanvasElement | null> {
  if (logoUrl === OFFICIAL_NFA_QR_LOGO_URL && cachedPreparedLogo) {
    return cachedPreparedLogo;
  }

  const run = async (): Promise<HTMLCanvasElement | null> => {
    const primary = await loadImageElement(logoUrl, LOGO_LOAD_TIMEOUT_MS);
    if (primary) {
      const prepared = prepareTrimmedLogoCanvas(primary);
      if (prepared) {
        if (logoUrl === OFFICIAL_NFA_QR_LOGO_URL) {
          cachedPreparedLogo = prepared;
        }
        return prepared;
      }
    }
    if (fallbackNfaLogoSvgUrl && fallbackNfaLogoSvgUrl !== logoUrl) {
      const fallback = await loadImageElement(fallbackNfaLogoSvgUrl, 2500);
      if (fallback) {
        return prepareTrimmedLogoCanvas(fallback);
      }
    }
    return null;
  };

  if (logoUrl === OFFICIAL_NFA_QR_LOGO_URL) {
    if (!inFlightLogoPromise) {
      inFlightLogoPromise = run().finally(() => {
        inFlightLogoPromise = null;
      });
    }
    return inFlightLogoPromise;
  }
  return run();
}

/**
 * Generates a high-resolution PNG data URL for a QR code using level-H error
 * correction with the official circular NFA seal centered inside a white halo.
 */
export async function generateBrandedQrDataUrl(
  text: string,
  options?: { logoUrl?: string; size?: number },
): Promise<string> {
  const size = options?.size ?? QR_CANVAS_SIZE_PX;
  const logoUrl = options?.logoUrl ?? OFFICIAL_NFA_QR_LOGO_URL;

  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;

  const [, preparedLogo] = await Promise.all([
    QRCode.toCanvas(canvas, text, {
      width: size,
      margin: QR_MARGIN_MODULES,
      errorCorrectionLevel: 'H',
      color: {
        dark: QR_DARK_COLOR,
        light: QR_LIGHT_COLOR,
      },
    }),
    getPreparedNfaLogo(logoUrl),
  ]);

  const ctx = canvas.getContext('2d');
  if (ctx && preparedLogo) {
    const center = size / 2;
    const badgeRadius = Math.round((size * BADGE_DIAMETER_RATIO) / 2);
    const logoSize = Math.round(size * LOGO_DIAMETER_RATIO);
    const logoRadius = logoSize / 2;

    ctx.save();
    ctx.beginPath();
    ctx.arc(center, center, badgeRadius, 0, Math.PI * 2);
    ctx.fillStyle = QR_LIGHT_COLOR;
    ctx.fill();
    ctx.lineWidth = Math.max(1, Math.round(size * 0.0025));
    ctx.strokeStyle = '#E2E8F0';
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(center, center, logoRadius, 0, Math.PI * 2);
    ctx.clip();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(preparedLogo, center - logoRadius, center - logoRadius, logoSize, logoSize);
    ctx.restore();
  }

  try {
    return canvas.toDataURL('image/png');
  } catch {
    return QRCode.toDataURL(text, {
      width: size,
      margin: QR_MARGIN_MODULES,
      errorCorrectionLevel: 'H',
      color: {
        dark: QR_DARK_COLOR,
        light: QR_LIGHT_COLOR,
      },
    });
  }
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = words[0];

  for (let i = 1; i < words.length; i += 1) {
    const candidate = `${current} ${words[i]}`;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      current = words[i];
      if (lines.length === maxLines - 1) {
        const remaining = [current, ...words.slice(i + 1)].join(' ');
        current = remaining;
        break;
      }
    }
  }
  lines.push(current);

  const lastIdx = lines.length - 1;
  while (lines[lastIdx].length > 3 && ctx.measureText(lines[lastIdx]).width > maxWidth) {
    lines[lastIdx] = `${lines[lastIdx].slice(0, -2)}…`;
  }
  return lines;
}

/**
 * Renders a crisp 640×820 white badge PNG containing the NFA header, the
 * centered NFA-logo QR code, and the employee's name, card number, and role
 * so downloaded QR codes are immediately ready to save or print.
 */
export async function generateEmployeeQrCardPng(params: {
  qrDataUrl: string;
  employeeName: string;
  cardNumber?: string;
  position?: string;
  section?: string;
}): Promise<string> {
  const width = 640;
  const height = 820;
  const qrImg = await loadImageElement(params.qrDataUrl, 5000);
  if (!qrImg) return params.qrDataUrl;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return params.qrDataUrl;

  // White card base
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);

  // Subtle outer frame
  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 4;
  ctx.strokeRect(10, 10, width - 20, height - 20);

  // Navy header strip
  ctx.fillStyle = QR_DARK_COLOR;
  ctx.fillRect(10, 10, width - 20, 108);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#CBD5E1';
  ctx.font = '600 17px system-ui, -apple-system, sans-serif';
  ctx.fillText('NATIONAL FOOD AUTHORITY', width / 2, 46);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 25px system-ui, -apple-system, sans-serif';
  ctx.fillText('EMPLOYEE LEAVE CARD QR', width / 2, 82);

  // Branded QR code centered
  const qrSize = 468;
  const qrX = Math.round((width - qrSize) / 2);
  const qrY = 148;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(qrX - 10, qrY - 10, qrSize + 20, qrSize + 20);
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 2;
  ctx.strokeRect(qrX - 10, qrY - 10, qrSize + 20, qrSize + 20);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(qrImg, qrX, qrY, qrSize, qrSize);

  // Employee name (auto-fit up to 2 lines)
  const cleanName = params.employeeName.trim() || 'Employee';
  ctx.fillStyle = '#0F172A';
  let nameFontSize = 30;
  ctx.font = `700 ${nameFontSize}px system-ui, -apple-system, sans-serif`;
  while (nameFontSize > 22 && ctx.measureText(cleanName).width > width - 88) {
    nameFontSize -= 2;
    ctx.font = `700 ${nameFontSize}px system-ui, -apple-system, sans-serif`;
  }
  const nameLines = wrapCanvasText(ctx, cleanName, width - 88, 2);
  const nameStartY = nameLines.length === 1 ? 674 : 660;
  nameLines.forEach((line, idx) => {
    ctx.fillText(line, width / 2, nameStartY + idx * (nameFontSize + 6));
  });

  // Metadata subtitle
  const metaParts: string[] = [];
  if (params.cardNumber?.trim()) metaParts.push(`Card #${params.cardNumber.trim()}`);
  if (params.position?.trim()) metaParts.push(params.position.trim());
  if (params.section?.trim()) metaParts.push(params.section.trim());
  const metaText = metaParts.join(' · ');
  if (metaText) {
    ctx.fillStyle = '#475569';
    ctx.font = '500 18px system-ui, -apple-system, sans-serif';
    const metaLines = wrapCanvasText(ctx, metaText, width - 88, 1);
    ctx.fillText(metaLines[0] ?? metaText, width / 2, nameLines.length === 1 ? 718 : 730);
  }

  // Footer caption
  ctx.fillStyle = '#64748B';
  ctx.font = '500 15px system-ui, -apple-system, sans-serif';
  ctx.fillText('Scan with your phone camera to open this leave card', width / 2, 774);

  try {
    return canvas.toDataURL('image/png');
  } catch {
    return params.qrDataUrl;
  }
}
