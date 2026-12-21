import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_PRINT_OPTIONS,
  buildPrintPageCss,
  clampCopies,
  getMarginMm,
  getPaperLabel,
} from './printOptions.ts';

test('buildPrintPageCss produces valid @page rule for default and custom printer options', () => {
  assert.equal(DEFAULT_PRINT_OPTIONS.showPrintFooter, true);

  assert.equal(
    buildPrintPageCss(DEFAULT_PRINT_OPTIONS),
    '@page { size: letter portrait; margin: 0; } .print-page-sheet { padding: 10mm !important; box-sizing: border-box !important; }',
  );

  assert.equal(
    buildPrintPageCss({
      ...DEFAULT_PRINT_OPTIONS,
      paperSize: 'legal',
      orientation: 'landscape',
      margins: 'narrow',
    }),
    '@page { size: legal landscape; margin: 0; } .print-page-sheet { padding: 5mm !important; box-sizing: border-box !important; }',
  );

  assert.equal(
    buildPrintPageCss({
      ...DEFAULT_PRINT_OPTIONS,
      paperSize: 'a4',
      margins: 'wide',
    }),
    '@page { size: a4 portrait; margin: 0; } .print-page-sheet { padding: 18mm !important; box-sizing: border-box !important; }',
  );
});

test('clampCopies enforces bounds between 1 and 20', () => {
  assert.equal(clampCopies(0), 1);
  assert.equal(clampCopies(-3), 1);
  assert.equal(clampCopies(3), 3);
  assert.equal(clampCopies(99), 20);
  assert.equal(clampCopies(Number.NaN), 1);
});

test('getMarginMm and getPaperLabel return expected values', () => {
  assert.equal(getMarginMm('narrow'), 5);
  assert.equal(getMarginMm('default'), 10);
  assert.equal(getMarginMm('wide'), 18);
  assert.equal(getPaperLabel('letter'), 'Letter');
  assert.equal(getPaperLabel('a4'), 'A4');
  assert.equal(getPaperLabel('legal'), 'Legal');
});
