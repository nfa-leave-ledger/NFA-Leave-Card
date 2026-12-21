import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_PRINT_OPTIONS,
  buildPrintPageCss,
  clampCopies,
  getMarginMm,
  getPaperLabel,
} from './printOptions.ts';

test('buildPrintPageCss produces valid top-level @page rule that suppresses browser URL footers', () => {
  assert.equal(DEFAULT_PRINT_OPTIONS.showPrintFooter, true);

  const defaultCss = buildPrintPageCss(DEFAULT_PRINT_OPTIONS);
  assert.ok(defaultCss.startsWith('@page { size: letter portrait; margin: 0;'));
  assert.ok(defaultCss.includes('@bottom-left { content: none; }'));
  assert.ok(defaultCss.includes('@media print { .print-page-sheet { padding: 10mm !important; box-sizing: border-box !important; } }'));

  const legalCss = buildPrintPageCss({
    ...DEFAULT_PRINT_OPTIONS,
    paperSize: 'legal',
    orientation: 'landscape',
    margins: 'narrow',
  });
  assert.ok(legalCss.startsWith('@page { size: legal landscape; margin: 0;'));
  assert.ok(legalCss.includes('padding: 5mm !important;'));

  const a4Css = buildPrintPageCss({
    ...DEFAULT_PRINT_OPTIONS,
    paperSize: 'a4',
    margins: 'wide',
  });
  assert.ok(a4Css.startsWith('@page { size: a4 portrait; margin: 0;'));
  assert.ok(a4Css.includes('padding: 18mm !important;'));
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
