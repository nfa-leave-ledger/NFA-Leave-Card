import assert from 'node:assert/strict';
import test from 'node:test';
import { createDefaultWorkbookSheets } from '../data/seedWorkbook';
import {
  applyCustomSheetViewModelToExtraPage,
  createExtraPageForSheet,
  extraPageToCustomSheetViewModel,
  getSheetExtraPages,
  withUpdatedExtraPages,
} from './workbookPages';

test('createExtraPageForSheet builds Page 2 and Page 3 with starter columns and unique IDs', () => {
  const sheets = createDefaultWorkbookSheets();
  const annualSheet = sheets[0];
  const attendanceSheet = sheets.find((s) => s.sheetType === 'attendance')!;

  const page2 = createExtraPageForSheet(annualSheet);
  assert.equal(page2.pageId, 'page-2');
  assert.equal(page2.label, 'Page 2');
  assert.equal(page2.rows.length, 8);
  assert.equal(page2.columns[0].label, 'NAME OF EMPLOYEES');

  const updated = withUpdatedExtraPages(annualSheet, [page2]);
  const page3 = createExtraPageForSheet(updated);
  assert.equal(page3.pageId, 'page-3');
  assert.equal(page3.label, 'Page 3');

  const attPage2 = createExtraPageForSheet(attendanceSheet);
  assert.equal(attPage2.columns[2].label, 'MIN.');
  assert.equal(getSheetExtraPages(annualSheet).length, 0);
  assert.equal(getSheetExtraPages(updated).length, 1);
});

test('extraPageToCustomSheetViewModel round-trips edits cleanly back into extra page', () => {
  const sheet = createDefaultWorkbookSheets()[0];
  const page2 = createExtraPageForSheet(sheet);
  const vm = extraPageToCustomSheetViewModel(sheet, page2);

  assert.equal(vm.sheetType, 'custom');
  assert.equal(vm.title, page2.title);

  const edited = {
    ...vm,
    title: 'LEAVE BALANCES 2026 — CONTINUATION',
    rows: vm.rows.map((row, idx) =>
      idx === 0 ? { ...row, cells: { ...row.cells, name: 'TEST, USER A.' } } : row,
    ),
  };

  const merged = applyCustomSheetViewModelToExtraPage(page2, edited);
  assert.equal(merged.title, 'LEAVE BALANCES 2026 — CONTINUATION');
  assert.equal(merged.rows[0].cells.name, 'TEST, USER A.');
  assert.equal(merged.pageId, 'page-2');
});
