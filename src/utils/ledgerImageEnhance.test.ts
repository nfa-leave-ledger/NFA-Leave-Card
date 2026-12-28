import assert from 'node:assert/strict';
import test from 'node:test';
import {
  analyzeLedgerImageQuality,
  computeAutoLevelsLut,
  enhanceLedgerRgbaBuffer,
} from './ledgerImageEnhance';

function makeSolidRgba(w: number, h: number, r: number, g: number, b: number): Uint8ClampedArray {
  const buf = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i += 1) {
    buf[i * 4] = r;
    buf[i * 4 + 1] = g;
    buf[i * 4 + 2] = b;
    buf[i * 4 + 3] = 255;
  }
  return buf;
}

function makeSyntheticLedger(
  w: number,
  h: number,
  paperRgb: readonly [number, number, number],
  inkRgb: readonly [number, number, number],
  redInkRgb: readonly [number, number, number],
): Uint8ClampedArray {
  const buf = makeSolidRgba(w, h, paperRgb[0], paperRgb[1], paperRgb[2]);
  // Draw ruled horizontal ledger lines and vertical stroke digits
  for (let y = 4; y < h - 4; y += 6) {
    for (let x = 2; x < w - 2; x += 1) {
      const p = (y * w + x) * 4;
      const isRed = x > w * 0.65;
      const color = isRed ? redInkRgb : inkRgb;
      buf[p] = color[0];
      buf[p + 1] = color[1];
      buf[p + 2] = color[2];
    }
  }
  for (let x = 6; x < w - 6; x += 8) {
    for (let y = 2; y < h - 2; y += 1) {
      const p = (y * w + x) * 4;
      buf[p] = inkRgb[0];
      buf[p + 1] = inkRgb[1];
      buf[p + 2] = inkRgb[2];
    }
  }
  return buf;
}

test('computeAutoLevelsLut leaves flat single-color images untouched to avoid noise amplification', () => {
  const flat = makeSolidRgba(32, 32, 180, 180, 175);
  const res = computeAutoLevelsLut(flat, 32, 32);
  assert.equal(res.applied, false);
  assert.equal(res.lut[100], 100);
});

test('enhanceLedgerRgbaBuffer lifts faded shadow paper toward white, deepens ink, and keeps red ink red', () => {
  // Dim yellowed paper (160,152,135), dark ink (90,92,98), muted red deduction ink (150,70,70)
  const buf = makeSyntheticLedger(48, 48, [160, 152, 135], [90, 92, 98], [150, 70, 70]);
  const paperIdx = (1 * 48 + 1) * 4;
  const inkIdx = (4 * 48 + 4) * 4;
  const redIdx = (4 * 48 + 36) * 4;

  const origPaperLum = buf[paperIdx];
  const origInkLum = buf[inkIdx];

  const result = enhanceLedgerRgbaBuffer(buf, 48, 48);
  assert.equal(result.enhanced, true);
  assert.ok(buf[paperIdx] > origPaperLum + 40, 'paper should brighten significantly');
  assert.ok(buf[inkIdx] < origInkLum - 30, 'faint ink should darken significantly');
  assert.ok(buf[redIdx] > buf[redIdx + 1] + 40, 'red deduction ink must preserve red dominance');
  assert.ok(buf[redIdx] > buf[redIdx + 2] + 40, 'red deduction ink must preserve red dominance');
});

test('analyzeLedgerImageQuality flags blurry, dark, glared, and low-res captures while passing sharp well-lit cards', () => {
  const sharp = makeSyntheticLedger(80, 80, [235, 235, 230], [35, 40, 60], [180, 30, 30]);
  const sharpReport = analyzeLedgerImageQuality(sharp, 80, 80, 2000, 2600);
  assert.equal(sharpReport.status, 'good');
  assert.equal(sharpReport.issues.length, 0);
  assert.ok(sharpReport.sharpnessScore > 85);

  const blurry = makeSolidRgba(80, 80, 210, 210, 210);
  const blurryReport = analyzeLedgerImageQuality(blurry, 80, 80, 2000, 2600);
  assert.equal(blurryReport.status, 'warning');
  assert.ok(blurryReport.issues.some((i) => i.code === 'blurry'));

  const dark = makeSyntheticLedger(80, 80, [65, 62, 58], [20, 20, 20], [80, 25, 25]);
  const darkReport = analyzeLedgerImageQuality(dark, 80, 80, 2000, 2600);
  assert.ok(darkReport.issues.some((i) => i.code === 'too_dark'));

  const glared = makeSolidRgba(80, 80, 254, 254, 254);
  const glareReport = analyzeLedgerImageQuality(glared, 80, 80, 2000, 2600);
  assert.ok(glareReport.issues.some((i) => i.code === 'glare'));

  const lowResReport = analyzeLedgerImageQuality(sharp, 80, 80, 720, 960);
  assert.ok(lowResReport.issues.some((i) => i.code === 'low_resolution'));
});
