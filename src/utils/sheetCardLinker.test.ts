import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createBlankWorkbookSheet,
  createDefaultWorkbookSheets,
} from '../data/seedWorkbook';
import {
  buildLinkedSheetSummaries,
  employeeNamesMatch,
  normalizeEmployeeMatchKey,
} from './sheetCardLinker';

test('normalizeEmployeeMatchKey and employeeNamesMatch match variants safely without false positives', () => {
  assert.equal(normalizeEmployeeMatchKey('AMOYAN, Mark Ray E.'), 'amoyan, mark ray e');
  assert.equal(employeeNamesMatch('AMOYAN, Mark Ray E.', 'AMOYAN, MARK RAY E.'), true);
  assert.equal(employeeNamesMatch('LOGROÑO, MA. LOIDA FE B.', 'LOGRONO, MA LOIDA FE B'), true);
  assert.equal(employeeNamesMatch('Mark Ray E. Amoyan', 'AMOYAN, MARK RAY E.'), true);

  // Same surname, different given names MUST NOT match
  assert.equal(employeeNamesMatch('AMOYAN, GLADYS O.', 'AMOYAN, MARK RAY E.'), false);
  assert.equal(employeeNamesMatch('CASAS, RENELLE JEANNE D.', 'CASAS, ROLAND L.'), false);
  assert.equal(employeeNamesMatch('DAQUIPIL, JANETTE C.', 'DAQUIPIL, JOEBERT S.'), false);
});

test('buildLinkedSheetSummaries links all default workbook sheets including annual balances and Solo Parent', () => {
  const sheets = createDefaultWorkbookSheets();

  // ORDISTA, IRENE P. appears in Leave Balances 2026 AND Solo Parent sub-table
  const ordistaLinks = buildLinkedSheetSummaries('ORDISTA, IRENE P.', sheets);
  const annual = ordistaLinks.find((s) => s.kind === 'annual_balances');
  assert.ok(annual, 'Expected annual balances link for ORDISTA, IRENE P.');
  assert.equal(annual.badgeText, 'OBM');
  assert.equal(
    annual.metrics.some((m) => m.label === 'Solo Parent' && m.value.includes('7 availed')),
    true,
  );

  // AMOYAN, MARK RAY E. links to multiple sheets (annual, attendance, statement, perfect, schedule)
  const amoyanLinks = buildLinkedSheetSummaries('AMOYAN, Mark Ray E.', sheets);
  const kinds = new Set(amoyanLinks.map((s) => s.kind));
  assert.equal(kinds.has('annual_balances'), true);
  assert.equal(kinds.has('statement'), true);
  assert.equal(kinds.has('perfect_attendance'), true);
  assert.equal(kinds.has('leave_schedule'), true);

  // Custom sheet linking works too
  const custom = createBlankWorkbookSheet('custom', {
    tabLabel: 'Special Notes',
    existingSheets: sheets,
  });
  assert.equal(custom.sheetType, 'custom');
  custom.rows[0].cells.col_a = 'AMOYAN, MARK RAY E.';
  custom.rows[0].cells.col_b = 'Cleared';
  const withCustom = buildLinkedSheetSummaries('AMOYAN, MARK RAY E.', [...sheets, custom]);
  const customLink = withCustom.find((s) => s.kind === 'custom');
  assert.ok(customLink);
  assert.equal(customLink.tabLabel, 'Special Notes');
  assert.equal(customLink.metrics[0]?.value, 'Cleared');

  // Unknown employee returns empty array
  assert.deepEqual(buildLinkedSheetSummaries('UNKNOWN, PERSON X.', sheets), []);
});
