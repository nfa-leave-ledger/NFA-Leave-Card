export type LedgerQualityIssueCode = 'blurry' | 'too_dark' | 'glare' | 'low_resolution';

export interface LedgerQualityIssue {
  code: LedgerQualityIssueCode;
  label: string;
  tip: string;
}

export interface LedgerImageQualityReport {
  status: 'good' | 'warning';
  sharpnessScore: number;
  meanBrightness: number;
  glareRatio: number;
  lowResolution: boolean;
  issues: LedgerQualityIssue[];
}

export interface LedgerEnhanceOptions {
  /** Blend factor (0..1) for auto-levels contrast lift. Default 0.85. */
  contrastStrength?: number;
  /** Unsharp mask strength (0..1.5) for crisp handwritten digits. Default 0.55. */
  sharpenAmount?: number;
  /** Minimum local contrast delta before sharpening kicks in (suppresses paper grain). Default 6. */
  sharpenThreshold?: number;
}

export interface AutoLevelsResult {
  blackPoint: number;
  whitePoint: number;
  lut: Uint8Array;
  applied: boolean;
}

function clampByte(value: number): number {
  if (value <= 0) return 0;
  if (value >= 255) return 255;
  return Math.round(value);
}

/**
 * Computes a percentile-based luminance lookup table so yellowed/shaded paper
 * brightens toward white and faint pencil/ink deepens without destroying color hues
 * (preserving red deductions vs. blue/black earned ink).
 */
export function computeAutoLevelsLut(
  rgbaData: Uint8ClampedArray,
  width: number,
  height: number,
): AutoLevelsResult {
  const totalPixels = Math.max(0, width * height);
  const identityLut = new Uint8Array(256);
  for (let i = 0; i < 256; i += 1) identityLut[i] = i;

  if (totalPixels === 0 || rgbaData.length < totalPixels * 4) {
    return { blackPoint: 0, whitePoint: 255, lut: identityLut, applied: false };
  }

  const histogram = new Uint32Array(256);
  const stride = Math.max(1, Math.floor(totalPixels / 50_000));
  let sampled = 0;

  for (let p = 0; p < totalPixels; p += stride) {
    const idx = p * 4;
    const lum = Math.round(
      rgbaData[idx] * 0.299 + rgbaData[idx + 1] * 0.587 + rgbaData[idx + 2] * 0.114,
    );
    histogram[clampByte(lum)] += 1;
    sampled += 1;
  }

  if (sampled === 0) {
    return { blackPoint: 0, whitePoint: 255, lut: identityLut, applied: false };
  }

  const lowTarget = sampled * 0.015;
  const highTarget = sampled * 0.985;

  let cumulative = 0;
  let blackPoint = 0;
  for (let i = 0; i < 256; i += 1) {
    cumulative += histogram[i];
    if (cumulative >= lowTarget) {
      blackPoint = i;
      break;
    }
  }

  cumulative = 0;
  let whitePoint = 255;
  for (let i = 255; i >= 0; i -= 1) {
    cumulative += histogram[i];
    if (cumulative >= sampled - highTarget) {
      whitePoint = i;
      break;
    }
  }

  // Avoid stretching blank/flat single-tone images into harsh noise
  if (whitePoint - blackPoint < 35) {
    return { blackPoint, whitePoint, lut: identityLut, applied: false };
  }

  // Keep ink dark point slightly conservative so mid-gray handwritten strokes pop
  const safeBlack = Math.min(blackPoint, 110);
  const safeWhite = Math.max(whitePoint, 150);
  if (safeWhite - safeBlack < 35) {
    return { blackPoint: safeBlack, whitePoint: safeWhite, lut: identityLut, applied: false };
  }

  // Gentle paper-brightening gamma if image is underexposed overall
  const gamma = safeWhite < 215 ? 0.9 : 0.96;
  const lut = new Uint8Array(256);
  const span = safeWhite - safeBlack;
  for (let i = 0; i < 256; i += 1) {
    const normalized = Math.min(1, Math.max(0, (i - safeBlack) / span));
    const curved = Math.pow(normalized, gamma);
    lut[i] = clampByte(curved * 255);
  }

  return {
    blackPoint: safeBlack,
    whitePoint: safeWhite,
    lut,
    applied: safeBlack > 4 || safeWhite < 248,
  };
}

/**
 * Enhances a physical ledger photo buffer in place:
 * 1. Color-preserving luminance auto-levels (lifts shadows & deepens faded ink).
 * 2. Thresholded 3x3 luminance unsharp mask (sharpens small handwritten digits without amplifying grain).
 */
export function enhanceLedgerRgbaBuffer(
  rgbaData: Uint8ClampedArray,
  width: number,
  height: number,
  options: LedgerEnhanceOptions = {},
): { enhanced: boolean; blackPoint: number; whitePoint: number } {
  const pixelCount = width * height;
  if (width < 3 || height < 3 || rgbaData.length < pixelCount * 4) {
    return { enhanced: false, blackPoint: 0, whitePoint: 255 };
  }

  const contrastStrength = Math.min(1, Math.max(0, options.contrastStrength ?? 0.85));
  const sharpenAmount = Math.min(1.5, Math.max(0, options.sharpenAmount ?? 0.55));
  const sharpenThreshold = Math.max(0, options.sharpenThreshold ?? 6);

  const levels = computeAutoLevelsLut(rgbaData, width, height);
  const lumBuffer = new Uint8Array(pixelCount);

  // Pass 1: compute stretched luminance per pixel and store in lumBuffer
  for (let p = 0; p < pixelCount; p += 1) {
    const idx = p * 4;
    const origLum = rgbaData[idx] * 0.299 + rgbaData[idx + 1] * 0.587 + rgbaData[idx + 2] * 0.114;
    const origByte = clampByte(origLum);
    const targetLum = levels.applied
      ? origLum + (levels.lut[origByte] - origLum) * contrastStrength
      : origLum;
    lumBuffer[p] = clampByte(targetLum);
  }

  // Pass 2: apply thresholded 3x3 unsharp mask on luminance & preserve RGB hue ratios
  for (let y = 0; y < height; y += 1) {
    const isBorderY = y === 0 || y === height - 1;
    const rowOffset = y * width;
    for (let x = 0; x < width; x += 1) {
      const p = rowOffset + x;
      const idx = p * 4;
      const origR = rgbaData[idx];
      const origG = rgbaData[idx + 1];
      const origB = rgbaData[idx + 2];
      const origLum = origR * 0.299 + origG * 0.587 + origB * 0.114;

      let nextLum = lumBuffer[p];
      if (!isBorderY && x > 0 && x < width - 1 && sharpenAmount > 0) {
        // 3x3 Gaussian-like weighted neighbor average
        const blur =
          (lumBuffer[p - width - 1] +
            lumBuffer[p - width] * 2 +
            lumBuffer[p - width + 1] +
            lumBuffer[p - 1] * 2 +
            lumBuffer[p] * 4 +
            lumBuffer[p + 1] * 2 +
            lumBuffer[p + width - 1] +
            lumBuffer[p + width] * 2 +
            lumBuffer[p + width + 1]) /
          16;
        const diff = nextLum - blur;
        if (Math.abs(diff) >= sharpenThreshold) {
          nextLum = clampByte(nextLum + diff * sharpenAmount);
        }
      }

      const chroma = Math.max(origR, origG, origB) - Math.min(origR, origG, origB);
      if (chroma > 40 && nextLum < origLum) {
        // Keep colored ink (e.g., red deductions) vivid rather than crushing to near-black
        const chromaMix = Math.min(0.6, (chroma - 40) / 100);
        const minColorLum = origLum * (0.45 + 0.25 * chromaMix);
        if (nextLum < minColorLum) {
          nextLum = minColorLum;
        }
      }

      if (origLum >= 1) {
        // Shift luminance additively so ink colors (red/blue) stay faithful
        const delta = nextLum - origLum;
        rgbaData[idx] = clampByte(origR + delta);
        rgbaData[idx + 1] = clampByte(origG + delta);
        rgbaData[idx + 2] = clampByte(origB + delta);
      } else {
        rgbaData[idx] = nextLum;
        rgbaData[idx + 1] = nextLum;
        rgbaData[idx + 2] = nextLum;
      }
      rgbaData[idx + 3] = 255;
    }
  }

  return {
    enhanced: true,
    blackPoint: levels.blackPoint,
    whitePoint: levels.whitePoint,
  };
}

/**
 * Evaluates a physical ledger capture for common failure causes (motion blur,
 * dim lighting/shadows, flash glare, or overly low source resolution).
 */
export function analyzeLedgerImageQuality(
  rgbaData: Uint8ClampedArray,
  width: number,
  height: number,
  sourceWidth = width,
  sourceHeight = height,
): LedgerImageQualityReport {
  const pixelCount = width * height;
  if (width < 3 || height < 3 || rgbaData.length < pixelCount * 4) {
    return {
      status: 'good',
      sharpnessScore: 0,
      meanBrightness: 200,
      glareRatio: 0,
      lowResolution: false,
      issues: [],
    };
  }

  const gray = new Float32Array(pixelCount);
  let brightnessSum = 0;
  let glaredCount = 0;

  for (let p = 0; p < pixelCount; p += 1) {
    const idx = p * 4;
    const lum = rgbaData[idx] * 0.299 + rgbaData[idx + 1] * 0.587 + rgbaData[idx + 2] * 0.114;
    gray[p] = lum;
    brightnessSum += lum;
    if (lum >= 253) glaredCount += 1;
  }

  const meanBrightness = Math.round((brightnessSum / pixelCount) * 10) / 10;
  const glareRatio = Math.round((glaredCount / pixelCount) * 1000) / 1000;

  // Laplacian variance over interior pixels measures edge sharpness (ink vs paper)
  let lapSum = 0;
  let lapSqSum = 0;
  let interiorCount = 0;
  for (let y = 1; y < height - 1; y += 1) {
    const rowOffset = y * width;
    for (let x = 1; x < width - 1; x += 1) {
      const p = rowOffset + x;
      const lap =
        gray[p - width] + gray[p + width] + gray[p - 1] + gray[p + 1] - gray[p] * 4;
      lapSum += lap;
      lapSqSum += lap * lap;
      interiorCount += 1;
    }
  }

  const meanLap = interiorCount > 0 ? lapSum / interiorCount : 0;
  const lapVariance = interiorCount > 0 ? lapSqSum / interiorCount - meanLap * meanLap : 0;
  const sharpnessScore = Math.max(0, Math.round(lapVariance * 10) / 10);

  const longEdge = Math.max(sourceWidth, sourceHeight);
  const lowResolution = longEdge > 0 && longEdge < 1100;

  const issues: LedgerQualityIssue[] = [];
  if (lowResolution) {
    issues.push({
      code: 'low_resolution',
      label: 'Low res',
      tip: 'Move closer or use Phone Camera App for sharper text.',
    });
  }
  if (sharpnessScore < 85) {
    issues.push({
      code: 'blurry',
      label: 'Blurry',
      tip: 'Hold steady, tap to focus, and retake this page.',
    });
  }
  if (meanBrightness < 95) {
    issues.push({
      code: 'too_dark',
      label: 'Too dark',
      tip: 'Turn on Flash or move to brighter light so shadows disappear.',
    });
  }
  if (glareRatio > 0.55) {
    issues.push({
      code: 'glare',
      label: 'Glare',
      tip: 'Angle the phone slightly away from overhead lights or flash.',
    });
  }

  return {
    status: issues.length > 0 ? 'warning' : 'good',
    sharpnessScore,
    meanBrightness,
    glareRatio,
    lowResolution,
    issues,
  };
}
