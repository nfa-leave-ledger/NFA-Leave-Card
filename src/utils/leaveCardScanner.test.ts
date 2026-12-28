import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MAX_SCANNED_PAGES,
  MAX_SCANNED_ROWS_PER_PAGE,
  applyQualityFlagsToScannedPage,
  assessScannedLeaveCardQuality,
  buildLeaveCardRepairPrompt,
  buildLeaveCardScanPrompt,
  checkScannedEmployeeMatchTarget,
  findMatchingEmployeeForScan,
  formatNonDeductibleBadgeLabel,
  formatScanBatchEntryId,
  isNonDeductibleLeaveParticulars,
  isParenthesizedValue,
  mergeScannedLeaveCardPages,
  normalizeScannedLeaveCardPage,
  parseHandwrittenLeaveNumber,
  parseScanBatchEntryId,
  parseSignedHandwrittenBalance,
  realignShiftedLeaveCardPage,
  reconcileScannedLeaveRows,
  replaceScannedPageRows,
  validateLeaveCardImport,
} from './leaveCardScanner';

test('parseHandwrittenLeaveNumber handles leading decimals, zero markers, parentheses, and blanks', () => {
  assert.equal(parseHandwrittenLeaveNumber('.01'), 0.01);
  assert.equal(parseHandwrittenLeaveNumber('.417'), 0.417);
  assert.equal(parseHandwrittenLeaveNumber('.001'), 0.001);
  assert.equal(parseHandwrittenLeaveNumber('- 0 -'), 0);
  assert.equal(parseHandwrittenLeaveNumber('-0-'), 0);
  assert.equal(parseHandwrittenLeaveNumber('—'), 0);
  assert.equal(parseHandwrittenLeaveNumber('0'), 0);
  assert.equal(parseHandwrittenLeaveNumber('(1)'), 1);
  assert.equal(parseHandwrittenLeaveNumber('18.79'), 18.79);
  assert.equal(parseHandwrittenLeaveNumber('1,250.5'), 1250.5);
  assert.equal(parseHandwrittenLeaveNumber(''), null);
  assert.equal(parseHandwrittenLeaveNumber('   '), null);
  assert.equal(parseHandwrittenLeaveNumber(null), null);
  assert.equal(parseHandwrittenLeaveNumber('null'), null);
  assert.equal(parseHandwrittenLeaveNumber('-2'), null);
  assert.equal(parseHandwrittenLeaveNumber(999999), 100_000);

  assert.equal(isParenthesizedValue('(1)'), true);
  assert.equal(isParenthesizedValue('( 1.5 )'), true);
  assert.equal(isParenthesizedValue('1'), false);
});

test('isNonDeductibleLeaveParticulars isolates SPCL/SPL from deductible VL/FLVL/FL/VL rows', () => {
  assert.equal(isNonDeductibleLeaveParticulars('SPCL'), true);
  assert.equal(isNonDeductibleLeaveParticulars('SPCL 1-0-0'), true);
  assert.equal(isNonDeductibleLeaveParticulars('SPL 1-0-0'), true);
  assert.equal(isNonDeductibleLeaveParticulars('Special Privilege Leave'), true);
  assert.equal(isNonDeductibleLeaveParticulars('Solo Parent Leave'), true);
  assert.equal(isNonDeductibleLeaveParticulars('Paternity Leave'), true);

  assert.equal(isNonDeductibleLeaveParticulars('FLVL'), false);
  assert.equal(isNonDeductibleLeaveParticulars('FL/VL 1-0-0'), false);
  assert.equal(isNonDeductibleLeaveParticulars('VL'), false);
  assert.equal(isNonDeductibleLeaveParticulars('SL'), false);
  assert.equal(isNonDeductibleLeaveParticulars('Leave Monetization'), false);
  assert.equal(isNonDeductibleLeaveParticulars('LC/Tardi 0-0-362 4x'), false);
});

test('front and continuation NFA leave card normalization, SPCL handling, and reconciliation match real card math', () => {
  const page1 = normalizeScannedLeaveCardPage(
    {
      isContinuationPage: false,
      header: {
        name: 'POLICIOS, Eden Charity',
        cardNumber: '1',
        position: 'GOA-I',
        employmentStatus: 'Permanent',
        civilStatus: 'Single',
        entranceToDuty: '6/16/14',
        directorateOffice: '',
        section: '',
      },
      carriedForwardVl: '- 0 -',
      carriedForwardSl: '- 0 -',
      rows: [
        { rowType: 'year_marker', year: '2014', period: '2014' },
        {
          year: '2014',
          period: '06/30',
          particulars: 'LC/Tardi 1x',
          vlEarned: 1.25,
          vlDeduction: '.01',
          printedVlBalance: 1.24,
          slEarned: 1.25,
          slDeduction: '',
          printedSlBalance: 1.25,
        },
        {
          year: '2014',
          period: '07/31',
          particulars: 'LC/Tardi',
          vlEarned: 1.25,
          vlDeduction: '',
          printedVlBalance: 2.49,
          slEarned: 1.25,
          slDeduction: '',
          printedSlBalance: 2.5,
        },
        {
          // 2.49 + 1.25 - 0.001 = 3.739 vs clerk-rounded 3.74 (within 0.001 tolerance)
          year: '2014',
          period: '08/31',
          particulars: 'LC/Tardi 1x',
          vlEarned: 1.25,
          vlDeduction: '.001',
          printedVlBalance: 3.74,
          slEarned: 1.25,
          slDeduction: '',
          printedSlBalance: 3.75,
        },
        {
          // Mid-month deduction with blank balance cell -> NOT a mismatch
          year: '2014',
          period: '11/26-27',
          particulars: 'FLVL',
          vlEarned: 0,
          vlDeduction: '2',
          printedVlBalance: null,
          slEarned: 0,
          slDeduction: '',
          printedSlBalance: null,
        },
        {
          // SPCL (1) must NOT deduct from VL balance
          year: '2014',
          period: '11/28',
          particulars: 'SPCL',
          vlEarned: 0,
          vlDeduction: '(1)',
          printedVlBalance: null,
          slEarned: 0,
          slDeduction: '',
          printedSlBalance: null,
        },
        {
          year: '2014',
          period: '11/30',
          particulars: 'LC/Tardi',
          vlEarned: 1.25,
          vlDeduction: '',
          printedVlBalance: 2.99,
          slEarned: 1.25,
          slDeduction: '',
          printedSlBalance: 5,
        },
        { rowType: 'year_marker', year: '2016', period: '2016' },
        {
          year: '',
          period: '05/31',
          particulars: 'LC/Tardi 2x',
          vlEarned: 1.25,
          vlDeduction: '.06',
          printedVlBalance: 4.18,
          slEarned: 1.25,
          slDeduction: '',
          printedSlBalance: 6.25,
        },
      ],
    },
    { pageNumber: 1 },
  );

  assert.equal(page1.isContinuationPage, false);
  assert.equal(page1.header.name, 'POLICIOS, Eden Charity');
  assert.equal(page1.header.initialVlBalance, 0);
  assert.equal(page1.header.initialSlBalance, 0);
  assert.equal(page1.rows.length, 7);
  assert.equal(page1.lastDetectedYear, '2016');

  const spclRow = page1.rows[4];
  assert.equal(spclRow.isNonDeductible, true);
  assert.equal(spclRow.vlDeduction, 0);
  assert.equal(spclRow.vlDeductionText, '(1)');
  assert.equal(spclRow.particulars, 'SPCL');

  const page2 = normalizeScannedLeaveCardPage(
    {
      isContinuationPage: true,
      header: {},
      carriedForwardVl: 4.18,
      carriedForwardSl: 6.25,
      rows: [
        {
          // Brought-forward row inside rows[] should be captured and skipped
          period: '',
          particulars: 'BAL. BROUGHT FORWARD',
          printedVlBalance: 4.18,
          printedSlBalance: 6.25,
        },
        {
          // Inherits 2016 from page 1
          year: '',
          period: '06/30',
          particulars: 'LC/Tardi 1x',
          vlEarned: 1.25,
          vlDeduction: '.28',
          printedVlBalance: 5.15,
          slEarned: 1.25,
          slDeduction: '',
          printedSlBalance: 7.5,
        },
        { rowType: 'year_marker', period: '2018' },
        {
          // Circled (1) on FL/VL IS deductible (matches 1/2/2018 on real card), flagged for check
          year: '',
          period: '1/2',
          particulars: 'FL/VL 1-0-0',
          vlEarned: 0,
          vlDeduction: '(1)',
          printedVlBalance: null,
          slEarned: 0,
          slDeduction: '',
          printedSlBalance: null,
        },
        {
          // Plain "1" on SPCL is STILL non-deductible (matches 2/23/2018 on real card)
          year: '2018',
          period: '2/23',
          particulars: 'SPCL 1-0-0',
          vlEarned: 0,
          vlDeduction: '1',
          printedVlBalance: null,
          slEarned: 0,
          slDeduction: '',
          printedSlBalance: null,
        },
        {
          year: '2018',
          period: '2/1-28',
          particulars: 'LC/Tardi 0-0-240 15x',
          vlEarned: 1.25,
          vlDeduction: '.50',
          printedVlBalance: 4.9,
          slEarned: 1.25,
          slDeduction: '',
          printedSlBalance: 8.75,
        },
      ],
    },
    { pageNumber: 2, previousYear: page1.lastDetectedYear },
  );

  assert.equal(page2.isContinuationPage, true);
  assert.equal(page2.rows.length, 5);
  assert.equal(page2.rows[0].rowKind, 'brought_forward');
  assert.equal(page2.rows[0].vlBalanceText, '4.18');
  assert.equal(page2.rows[0].slBalanceText, '6.25');
  assert.equal(page2.rows[1].year, '2016');
  assert.equal(page2.rows[2].year, '2018');
  assert.equal(page2.rows[2].vlDeduction, 1);
  assert.equal(page2.rows[2].vlDeductionText, '(1)');
  assert.equal(page2.rows[2].needsReview, false);
  assert.equal(page2.rows[3].vlDeduction, 0);
  assert.equal(page2.rows[3].vlDeductionText, '1');
  assert.equal(page2.rows[3].isNonDeductible, true);

  const merged = mergeScannedLeaveCardPages([page1, page2], '2014');
  assert.equal(merged.warnings.length, 0);
  assert.equal(merged.rows.length, 12);

  const summary = reconcileScannedLeaveRows(merged.rows, 0, 0);
  assert.equal(summary.mismatchCount, 0);
  assert.equal(summary.rootMismatchCount, 0);
  assert.equal(summary.infoCount, 3);
  assert.equal(summary.endingVl, 4.9);
  assert.equal(summary.endingSl, 8.75);
});

test('literal copy anchors balances to printed card figures without cascading or brought-forward warnings', () => {
  assert.equal(MAX_SCANNED_PAGES, 40);
  assert.equal(parseSignedHandwrittenBalance('-81.602'), -81.602);
  assert.equal(parseSignedHandwrittenBalance('(1.5)'), -1.5);
  assert.equal(parseSignedHandwrittenBalance('- 0 -'), 0);

  const page1 = normalizeScannedLeaveCardPage(
    {
      header: {
        name: 'CRUZ, MARIA',
        employmentStatus: 'Co-Terminus',
        civilStatus: 'Annulled',
      },
      carriedForwardVl: 10,
      carriedForwardSl: 10,
      rows: [
        {
          rowType: 'entry',
          year: '2017',
          period: '01/31',
          particulars: 'LC/Tardi',
          vlEarned: '1.25',
          vlDeduction: '0.25',
          vlBalanceText: '10.50',
          vlWopay: '1',
          vlRemarks: 'LWOP note',
          slEarned: '1.25',
          slDeduction: '',
          slBalanceText: '11.25',
          slWopay: '0.5',
          slRemarks: 'Med cert',
        },
        {
          rowType: 'subtotal',
          year: '',
          period: '',
          particulars: 'Total',
          vlEarned: '15',
          vlBalanceText: '10.50',
        },
        {
          rowType: 'note',
          period: '',
          particulars: 'Transferred to Region XI',
        },
        {
          rowType: 'entry',
          year: '2017',
          period: '02/28',
          particulars: 'LC/Tardi',
          vlEarned: '1.25',
          vlDeduction: '0.10',
          vlBalanceText: '-81.602',
          slEarned: '1.25',
          slBalanceText: '12.50',
        },
      ],
    },
    { pageNumber: 1 },
  );

  assert.equal(page1.header.employmentStatus, 'Co-Terminus');
  assert.equal(page1.header.civilStatus, 'Annulled');
  assert.equal(page1.rows.length, 4);
  assert.equal(page1.rows[0].vlWopay, '1');
  assert.equal(page1.rows[0].vlRemarks, 'LWOP note');
  assert.equal(page1.rows[0].slWopay, '0.5');
  assert.equal(page1.rows[0].slRemarks, 'Med cert');
  assert.equal(page1.rows[1].rowKind, 'subtotal');
  assert.equal(page1.rows[1].vlEarned, 0);
  assert.equal(page1.rows[1].vlEarnedText, '15');
  assert.equal(page1.rows[2].rowKind, 'note');

  const page2 = normalizeScannedLeaveCardPage(
    {
      isContinuationPage: true,
      carriedForwardVl: 12.014,
      carriedForwardSl: 63.375,
      rows: [
        {
          rowType: 'brought_forward',
          particulars: 'BAL. BROUGHT FORWARD:',
          vlBalanceText: '12.014',
          slBalanceText: '63.375',
        },
      ],
    },
    { pageNumber: 2 },
  );

  const merged = mergeScannedLeaveCardPages([page1, page2], '');
  assert.equal(merged.warnings.length, 0);
  assert.equal(merged.pageSummaries[0].endingVl, -81.602);
  assert.equal(merged.pageSummaries[1].endingVl, 12.014);

  const summary = reconcileScannedLeaveRows(merged.rows, 10, 10);
  assert.equal(summary.rows[0].rowStatus, 'ok');
  assert.equal(summary.rows[0].computedVlBalance, 10.5);
  assert.equal(summary.rows[1].rowStatus, 'info');
  assert.equal(summary.rows[1].computedVlBalance, 10.5);
  assert.equal(summary.rows[2].rowStatus, 'info');
  assert.equal(summary.rows[3].computedVlBalance, -81.602);
  assert.equal(summary.rows[4].rowKind, 'brought_forward');
  assert.equal(summary.rows[4].computedVlBalance, 12.014);
  assert.equal(summary.endingVl, 12.014);
  assert.equal(summary.endingSl, 63.375);
  assert.equal(summary.attentionCount, 0);
});

test('findMatchingEmployeeForScan matches names without falsely matching shared card number 1', () => {
  const roster = [
    { id: 'emp-1', name: 'AMOYAN, MARK RAY E.', cardNumber: '1' },
    { id: 'emp-2', name: 'POLICIOS, EDEN CHARITY M.', cardNumber: '1' },
    { id: 'emp-3', name: 'POLICIOS, JUAN', cardNumber: '1' },
    { id: 'emp-4', name: 'PEÑA, MARIA CLARA S.', cardNumber: '2' },
  ];

  const exact = findMatchingEmployeeForScan({ name: 'POLICIOS, Eden Charity', cardNumber: '1' }, roster);
  assert.equal(exact?.employee.id, 'emp-2');
  assert.equal(exact?.confidence, 'exact');

  const diacritic = findMatchingEmployeeForScan({ name: 'Maria Clara Pena', cardNumber: '' }, roster);
  assert.equal(diacritic?.employee.id, 'emp-4');
  assert.equal(diacritic?.confidence, 'exact');

  const noMatch = findMatchingEmployeeForScan({ name: 'SANTOS, ROBERTO', cardNumber: '1' }, roster);
  assert.equal(noMatch, null);
});

test('normalization clamps oversize strings and row counts, and batch ID round-trips', () => {
  const rawRows = Array.from({ length: MAX_SCANNED_ROWS_PER_PAGE + 15 }, (_, idx) => ({
    year: '20201234567890',
    period: `01/${(idx % 28) + 1}` + 'x'.repeat(50),
    particulars: 'P'.repeat(350),
    vlEarned: 1.25,
    vlDeduction: '0',
    printedVlBalance: null,
    slEarned: 0,
    slDeduction: '0',
    printedSlBalance: null,
  }));

  const normalized = normalizeScannedLeaveCardPage({ rows: rawRows }, { pageNumber: 1 });
  assert.equal(normalized.rows.length, MAX_SCANNED_ROWS_PER_PAGE);
  assert.equal(normalized.rows[0].period.length, 40);
  assert.equal(normalized.rows[0].particulars.length, 300);
  assert.equal(normalized.warnings.length >= 1, true);

  const id = formatScanBatchEntryId('abc99', 42);
  assert.equal(id, 'entry-scan-abc99-0042');
  assert.deepEqual(parseScanBatchEntryId(id), { batchStamp: 'abc99', index: 42 });
  assert.equal(parseScanBatchEntryId('entry-regular-123'), null);

  // Blank year/period never blocks saving; only missing employee name / target / zero included rows block
  const missingName = validateLeaveCardImport({
    mode: 'create',
    employeeName: '   ',
    targetEmployeeId: '',
    rows: [{ ...normalized.rows[0], year: '20', period: '' }],
  });
  assert.equal(missingName.valid, false);
  assert.equal(missingName.invalidRowIds.length, 0);
  assert.equal(missingName.errors.length, 1);

  const blankDatesAllowed = validateLeaveCardImport({
    mode: 'append',
    employeeName: '',
    targetEmployeeId: 'emp-1',
    rows: [{ ...normalized.rows[0], year: '', period: '', particulars: 'Continuation line' }],
  });
  assert.equal(blankDatesAllowed.valid, true);
  assert.equal(blankDatesAllowed.includedRows.length, 1);
});

test('mergeScannedLeaveCardPages handles 9 pages (251 rows) without inventing years or warnings', () => {
  const noYearPage = normalizeScannedLeaveCardPage(
    { rows: [{ rowType: 'entry', year: '', period: '', particulars: 'Undated remark' }] },
    { pageNumber: 1 },
  );
  const noYearMerged = mergeScannedLeaveCardPages([noYearPage], '');
  assert.equal(noYearMerged.rows[0].year, '');

  const pages = Array.from({ length: 9 }, (_, pIdx) => {
    const count = pIdx === 8 ? 27 : 28; // 8 * 28 + 27 = 251
    return normalizeScannedLeaveCardPage(
      {
        isContinuationPage: pIdx > 0,
        carriedForwardVl: 10 + pIdx * 5.25,
        carriedForwardSl: 20 + pIdx * 10,
        rows: Array.from({ length: count }, (_, rIdx) =>
          rIdx === 0
            ? {
                rowType: 'brought_forward',
                particulars: 'BAL. BROUGHT FORWARD:',
                vlBalanceText: String(10 + pIdx * 5.25),
                slBalanceText: String(20 + pIdx * 10),
              }
            : {
                rowType: 'entry',
                period: rIdx % 4 === 0 ? '' : `0${(rIdx % 9) + 1}/15`,
                particulars: `Row ${rIdx}`,
                vlEarned: '1.25',
              },
        ),
      },
      { pageNumber: pIdx + 1 },
    );
  });

  const merged = mergeScannedLeaveCardPages(pages, '');
  assert.equal(merged.rows.length, 251);
  assert.equal(merged.warnings.length, 0);
  const check = validateLeaveCardImport({
    mode: 'append',
    employeeName: '',
    targetEmployeeId: 'emp-1',
    rows: merged.rows,
  });
  assert.equal(check.valid, true);
  assert.equal(check.includedRows.length, 251);
});

test('buildLeaveCardScanPrompt formats signed previous balances with 2 or 3 decimals', () => {
  const prompt = buildLeaveCardScanPrompt({
    pageNumber: 2,
    previousYear: '2019',
    previousVlBalance: -81.602,
    previousSlBalance: 60.625,
  });
  assert.match(prompt, /page 2/i);
  assert.match(prompt, /2019/);
  assert.match(prompt, /-81\.602/);
  assert.match(prompt, /60\.625/);

  const twoDecimalPrompt = buildLeaveCardScanPrompt({
    pageNumber: 3,
    previousVlBalance: 18.7,
    previousSlBalance: -0.00001,
  });
  assert.match(twoDecimalPrompt, /18\.70/);
  assert.match(twoDecimalPrompt, /balance 0\.00\./);
});

test('WL and CTO are recognized as non-deductible with distinct badge labels', () => {
  assert.equal(isNonDeductibleLeaveParticulars('WL'), true);
  assert.equal(isNonDeductibleLeaveParticulars('2/20 WL'), true);
  assert.equal(isNonDeductibleLeaveParticulars('Wellness Leave'), true);
  assert.equal(isNonDeductibleLeaveParticulars('CTO'), true);
  assert.equal(isNonDeductibleLeaveParticulars('1/27 CTO 4HRS (PM)'), true);
  assert.equal(isNonDeductibleLeaveParticulars('Compensatory Time-Off'), true);
  assert.equal(isNonDeductibleLeaveParticulars('10/24 VL'), false);

  assert.equal(formatNonDeductibleBadgeLabel('2/20 WL'), 'WL');
  assert.equal(formatNonDeductibleBadgeLabel('Wellness Leave'), 'WL');
  assert.equal(formatNonDeductibleBadgeLabel('1/27 CTO 4HRS (PM)'), 'CTO');
  assert.equal(formatNonDeductibleBadgeLabel('SPCL 1-0-0'), 'SPCL');
  assert.equal(formatNonDeductibleBadgeLabel('Solo Parent Leave'), 'N/D');
});

test('normalizeScannedLeaveCardPage handles compact optional-key rows and month-only PERIOD layout', () => {
  const page = normalizeScannedLeaveCardPage(
    {
      isContinuationPage: true,
      carriedForwardVl: null,
      carriedForwardSl: null,
      rows: [
        { lineNumber: 1, rowType: 'entry', particulars: '2026' },
        { lineNumber: 2, rowType: 'entry', period: 'Jan', particulars: '1/27 CTO 4HRS (PM)', isNonDeductible: true },
        { lineNumber: 3, rowType: 'entry', particulars: '1/29 CTO 4HRS (PM)', isNonDeductible: true },
        {
          lineNumber: 4,
          rowType: 'entry',
          particulars: 'LC/PO 0-0-26',
          vlEarned: '1.25',
          vlDeduction: '0.054',
          vlBalanceText: '10.299',
          slEarned: '1.25',
          slBalanceText: '89.125',
        },
        { lineNumber: 5, rowType: 'entry', period: 'Feb', particulars: '2/20 WL', vlDeduction: '(1)', vlRemarks: 'WL #1' },
      ],
    },
    { pageNumber: 9, previousYear: '2025' },
  );

  assert.equal(page.rows.length, 4);
  assert.equal(page.rows[0].year, '2026');
  assert.equal(page.rows[0].period, 'Jan');
  assert.equal(page.rows[0].particulars, '1/27 CTO 4HRS (PM)');
  assert.equal(page.rows[0].vlBalanceText, '');
  assert.equal(page.rows[1].period, '');
  assert.equal(page.rows[1].particulars, '1/29 CTO 4HRS (PM)');
  assert.equal(page.rows[2].period, '');
  assert.equal(page.rows[2].vlDeductionText, '0.054');
  assert.equal(page.rows[2].slBalanceText, '89.125');
  assert.equal(page.rows[3].isNonDeductible, true);
  assert.equal(page.rows[3].vlDeduction, 0);
  assert.equal(page.rows[3].vlDeductionText, '(1)');
});

test('assessScannedLeaveCardQuality flags merged rows, multi-value cells, orphan SL/VL, and tilted shifts', () => {
  const flawed = normalizeScannedLeaveCardPage(
    {
      isContinuationPage: true,
      carriedForwardVl: null,
      carriedForwardSl: null,
      rows: [
        { rowType: 'entry', year: '2026', period: 'Jan 1/27 1/29', particulars: 'CTD 4hrs (pm) CTD 4hrs (pm)', vlEarned: '1.25', vlBalanceText: '11.330' },
        { rowType: 'entry', year: '2026', slEarned: '1.25', slBalanceText: '89.125' },
        {
          rowType: 'entry',
          year: '2026',
          period: 'Feb 2/20 LC/po LC/tardi 1x',
          particulars: 'WL 0-0-24 0-0-19',
          vlEarned: '1.25',
          vlDeduction: '0.004 0.040',
          vlBalanceText: '12.576 12.536',
          vlRemarks: 'WL #1 (1)',
        },
        { rowType: 'entry', year: '2026', period: 'Jan 1/27', particulars: 'CTO 4HRS' },
        { rowType: 'entry', year: '2026', period: 'Mar 3/27 LC', particulars: 'CTD 8hrs', vlEarned: '1.25', vlBalanceText: '13.786' },
      ],
    },
    { pageNumber: 9 },
  );

  const report = assessScannedLeaveCardQuality(flawed);
  assert.ok(report.score > 20);
  const codes = new Set(report.issues.map((i) => i.code));
  assert.equal(codes.has('merged_period'), true);
  assert.equal(codes.has('merged_particulars'), true);
  assert.equal(codes.has('multi_value_cell'), true);
  assert.equal(codes.has('orphan_sl_row'), true);
  assert.equal(report.flaggedRowIndices.includes(3), true);

  const flaggedPage = applyQualityFlagsToScannedPage(flawed, report);
  assert.equal(flaggedPage.rows[0].needsReview, true);
  assert.match(flaggedPage.rows[0].note, /merged/i);
  assert.equal(flaggedPage.rows[1].needsReview, true);
  assert.match(flaggedPage.rows[1].note, /alignment/i);

  const shifted = normalizeScannedLeaveCardPage(
    {
      isContinuationPage: true,
      carriedForwardVl: 18.79,
      carriedForwardSl: 30,
      rows: [
        { rowType: 'brought_forward', particulars: 'BAL. BROUGHT FORWARD', vlBalanceText: '18.79', slBalanceText: '30' },
        { rowType: 'entry', vlEarned: '1.25', vlDeduction: '.18', vlBalanceText: '19.86' },
        { rowType: 'entry', period: '07/14-15', particulars: 'FLVL', vlEarned: '1.25', vlBalanceText: '18.99' },
        { rowType: 'entry', period: '12/31', particulars: 'LC/Tardi' },
        { rowType: 'entry', period: '01/31', particulars: 'LC/Tardi', vlEarned: '1.25', vlBalanceText: '20.00', vlRemarks: '4x' },
      ],
    },
    { pageNumber: 2, previousYear: '2016' },
  );
  const shiftReport = assessScannedLeaveCardQuality(shifted);
  const shiftCodes = new Set(shiftReport.issues.map((i) => i.code));
  assert.equal(shiftCodes.has('orphan_vl_row'), true);
  assert.equal(shiftCodes.has('earned_on_midmonth_leave'), true);
  assert.equal(shiftCodes.has('lc_missing_credits'), true);
  assert.equal(shiftCodes.has('lc_missing_sl'), true);
  assert.equal(shiftCodes.has('tardiness_in_remarks'), true);

  const repairPrompt = buildLeaveCardRepairPrompt({ pageNumber: 2, previousYear: '2016' }, shifted, shiftReport);
  assert.match(repairPrompt, /FLVL/);
  assert.match(repairPrompt, /tardiness count "4x"/i);
  assert.match(repairPrompt, /ALIGNMENT & ROW-SPLIT RE-CHECK/);
});

test('assessScannedLeaveCardQuality scores 0 on clean multi-row months, cropped VL-only pages, and clerk math errors', () => {
  const cleanFull = normalizeScannedLeaveCardPage(
    {
      isContinuationPage: true,
      carriedForwardVl: 0,
      carriedForwardSl: 0,
      rows: [
        { rowType: 'brought_forward', particulars: 'BAL. BROUGHT FORWARD:', vlBalanceText: '- 0 -', slBalanceText: '- 0 -' },
        { rowType: 'entry', year: '2026', period: 'Jan', particulars: '1/27 CTO 4HRS (PM)' },
        { rowType: 'entry', year: '2026', particulars: '1/29 CTO 4HRS (PM)' },
        { rowType: 'entry', year: '2026', particulars: 'LC/PO 0-0-26', vlEarned: '1.25', vlDeduction: '0.054', vlBalanceText: '10.999', slEarned: '1.25', slBalanceText: '89.125' },
        { rowType: 'entry', year: '2026', period: 'Feb', particulars: '2/20 WL', vlDeduction: '(1)', vlRemarks: 'WL #1' },
        { rowType: 'entry', year: '2026', particulars: 'LC/Tardi 1x 0-0-19', vlEarned: '1.25', vlDeduction: '0.040', vlBalanceText: '11.509', slEarned: '1.25', slBalanceText: '90.375' },
        { rowType: 'entry', year: '2026', period: 'Mar', particulars: '3/27 CTO 8HRS' },
        { rowType: 'entry', year: '2026', particulars: 'LC', vlEarned: '1.25', vlBalanceText: '12.759', slEarned: '1.25', slBalanceText: '91.625' },
        { rowType: 'entry', year: '2026', period: '12/9,10,11', particulars: 'FLVL', vlDeduction: '3' },
        { rowType: 'entry', year: '2026', period: '01/1-31', particulars: 'LC/Tardi 0-0-362 4x', vlEarned: '1.25', vlDeduction: '.75', vlBalanceText: '12.02', slEarned: '1.25', slBalanceText: '92.875' },
      ],
    },
    { pageNumber: 9 },
  );
  assert.equal(assessScannedLeaveCardQuality(cleanFull).score, 0);

  const cleanCroppedVlOnly = normalizeScannedLeaveCardPage(
    {
      isContinuationPage: true,
      carriedForwardVl: null,
      carriedForwardSl: null,
      rows: [
        { rowType: 'entry', year: '2026', period: 'Jan', particulars: '1/27 CTO 4HRS (PM)' },
        { rowType: 'entry', year: '2026', particulars: '1/29 CTO 4HRS (PM)' },
        { rowType: 'entry', year: '2026', particulars: 'LC/PO 0-0-26', vlEarned: '1.25', vlDeduction: '0.054', vlBalanceText: '10.299' },
      ],
    },
    { pageNumber: 9 },
  );
  assert.equal(assessScannedLeaveCardQuality(cleanCroppedVlOnly).score, 0);
});

test('replaceScannedPageRows replaces only the target page in place and carries prior year', () => {
  const p1 = normalizeScannedLeaveCardPage(
    { rows: [{ rowType: 'entry', year: '2025', period: 'Dec', particulars: 'Edited P1' }] },
    { pageNumber: 1 },
  ).rows;
  const p2Old = normalizeScannedLeaveCardPage(
    { rows: [{ rowType: 'entry', year: '2025', period: 'Jan', particulars: 'Bad P2 merged' }] },
    { pageNumber: 2 },
  ).rows;
  const p3 = normalizeScannedLeaveCardPage(
    { rows: [{ rowType: 'entry', year: '2026', period: 'Apr', particulars: 'Edited P3' }] },
    { pageNumber: 3 },
  ).rows;

  const p2New = normalizeScannedLeaveCardPage(
    {
      rows: [
        { rowType: 'entry', period: 'Jan', particulars: '1/27 CTO 4HRS (PM)' },
        { rowType: 'entry', year: '2026', particulars: '1/29 CTO 4HRS (PM)' },
        { rowType: 'entry', particulars: 'LC/PO 0-0-26', vlEarned: '1.25' },
      ],
    },
    { pageNumber: 2 },
  ).rows;

  const updated = replaceScannedPageRows([...p1, ...p2Old, ...p3], 2, p2New, '2020', 'test1');
  assert.equal(updated.length, 5);
  assert.equal(updated[0].particulars, 'Edited P1');
  assert.equal(updated[0].id, p1[0].id);
  assert.equal(updated[1].year, '2025');
  assert.equal(updated[1].id, 'scan-p2-retest1-1');
  assert.equal(updated[2].year, '2026');
  assert.equal(updated[3].year, '2026');
  assert.equal(updated[4].particulars, 'Edited P3');
  assert.equal(updated[4].id, p3[0].id);
});

test('realignShiftedLeaveCardPage fixes 1-row tilted VL+SL shifts and orphan SL rows without touching clean or CTO rows', () => {
  // CCW tilt: orphan VL/SL above 06/30 LC/Tardi, blank VL/SL on SPCL at end of shifted run
  const tilted = normalizeScannedLeaveCardPage(
    {
      isContinuationPage: true,
      carriedForwardVl: 18.79,
      carriedForwardSl: 30,
      rows: [
        { rowType: 'brought_forward', particulars: 'BAL. BROUGHT FORWARD', vlBalanceText: '18.79', slBalanceText: '30' },
        { rowType: 'entry', vlEarned: '1.25', vlDeduction: '.18', vlBalanceText: '19.86', slEarned: '1.25', slBalanceText: '31.25' },
        { rowType: 'entry', period: '06/30', particulars: 'LC/Tardi', vlDeduction: '2' },
        { rowType: 'entry', period: '07/14-15', particulars: 'FLVL', vlEarned: '1.25', vlDeduction: '.02', vlBalanceText: '18.99', slEarned: '1.25', slBalanceText: '32.50' },
        { rowType: 'entry', period: '07/31', particulars: 'LC/Tardi 2x', vlDeduction: '(1)' },
        { rowType: 'entry', period: '12/28', particulars: 'SPCL' },
      ],
    },
    { pageNumber: 2, previousYear: '2016' },
  );
  assert.ok(assessScannedLeaveCardQuality(tilted).score >= 10);
  const fixedTilt = realignShiftedLeaveCardPage(tilted);
  assert.equal(assessScannedLeaveCardQuality(fixedTilt).score, 0);
  assert.equal(fixedTilt.rows.length, 5);
  assert.equal(fixedTilt.rows[1].period, '06/30');
  assert.equal(fixedTilt.rows[1].vlBalanceText, '19.86');
  assert.equal(fixedTilt.rows[1].slBalanceText, '31.25');
  assert.equal(fixedTilt.rows[2].particulars, 'FLVL');
  assert.equal(fixedTilt.rows[2].vlDeductionText, '2');
  assert.equal(fixedTilt.rows[2].vlDeduction, 2);
  assert.equal(fixedTilt.rows[3].vlBalanceText, '18.99');
  assert.equal(fixedTilt.rows[4].particulars, 'SPCL');
  assert.equal(fixedTilt.rows[4].vlDeductionText, '(1)');
  assert.equal(fixedTilt.rows[4].vlDeduction, 0);

  // Orphan SL-only row below LC row
  const splitSl = normalizeScannedLeaveCardPage(
    {
      rows: [
        { rowType: 'entry', year: '2026', period: 'Jan', particulars: '1/27 CTO 4HRS (PM)' },
        { rowType: 'entry', year: '2026', particulars: 'LC/PO 0-0-26', vlEarned: '1.25', vlDeduction: '0.054', vlBalanceText: '10.299' },
        { rowType: 'entry', year: '2026', slEarned: '1.25', slBalanceText: '89.125' },
      ],
    },
    { pageNumber: 9 },
  );
  const fixedSl = realignShiftedLeaveCardPage(splitSl);
  assert.equal(assessScannedLeaveCardQuality(fixedSl).score, 0);
  assert.equal(fixedSl.rows.length, 2);
  assert.equal(fixedSl.rows[1].slEarnedText, '1.25');
  assert.equal(fixedSl.rows[1].slBalanceText, '89.125');

  // Never shifts an orphan deduction onto a CTO row
  const withCto = normalizeScannedLeaveCardPage(
    {
      rows: [
        { rowType: 'entry', year: '2026', vlEarned: '1.25', vlBalanceText: '5.00' },
        { rowType: 'entry', year: '2026', period: 'Jan', particulars: '1/27 CTO 4HRS (PM)' },
      ],
    },
    { pageNumber: 9 },
  );
  const untouchedCto = realignShiftedLeaveCardPage(withCto);
  assert.equal(untouchedCto.rows.length, 2);
  assert.equal(untouchedCto.rows[1].vlEarnedText, '');
});

test('checkScannedEmployeeMatchTarget enforces locked employee match including shared surnames', () => {
  const gladys = { id: 'emp-gladys', name: 'AMOYAN, GLADYS O.', cardNumber: 'A-01' };
  const mark = { id: 'emp-mark', name: 'AMOYAN, MARK RAY E.', cardNumber: 'A-02' };
  const baran = { id: 'emp-baran', name: 'BARAN, FHEL JR. U.', cardNumber: 'A-04' };
  const roster = [gladys, mark, baran];

  assert.deepEqual(
    checkScannedEmployeeMatchTarget({ name: 'AMOYAN, GLADYS O.', cardNumber: '1' }, gladys, roster),
    { status: 'match', confidence: 'exact', matchedName: 'AMOYAN, GLADYS O.' },
  );
  assert.deepEqual(
    checkScannedEmployeeMatchTarget({ name: 'AMOYAN, GLADYS', cardNumber: '2' }, gladys, roster),
    { status: 'match', confidence: 'exact', matchedName: 'AMOYAN, GLADYS O.' },
  );
  assert.deepEqual(
    checkScannedEmployeeMatchTarget({ name: 'GLADYS O. AMOYAN', cardNumber: '' }, gladys, roster),
    { status: 'match', confidence: 'exact', matchedName: 'AMOYAN, GLADYS O.' },
  );

  // Blank header (continuation page) -> unknown
  assert.deepEqual(
    checkScannedEmployeeMatchTarget({ name: '  ', cardNumber: '' }, gladys, roster),
    { status: 'unknown' },
  );

  // Shared surname, DIFFERENT employee -> MUST mismatch
  assert.deepEqual(
    checkScannedEmployeeMatchTarget({ name: 'AMOYAN, MARK RAY E.', cardNumber: 'A-02' }, gladys, roster),
    {
      status: 'mismatch',
      scannedName: 'AMOYAN, MARK RAY E.',
      otherMatchName: 'AMOYAN, MARK RAY E.',
    },
  );

  // Completely different roster employee -> mismatch
  assert.deepEqual(
    checkScannedEmployeeMatchTarget({ name: 'BARAN, FHEL JR. U.', cardNumber: 'A-04' }, gladys, roster),
    {
      status: 'mismatch',
      scannedName: 'BARAN, FHEL JR. U.',
      otherMatchName: 'BARAN, FHEL JR. U.',
    },
  );

  // Non-roster person -> mismatch without otherMatchName
  assert.deepEqual(
    checkScannedEmployeeMatchTarget({ name: 'DELA CRUZ, JUAN', cardNumber: '99' }, gladys, roster),
    {
      status: 'mismatch',
      scannedName: 'DELA CRUZ, JUAN',
    },
  );

  // Ambiguous surname-only when another employee shares surname -> possible
  assert.deepEqual(
    checkScannedEmployeeMatchTarget({ name: 'AMOYAN', cardNumber: '' }, gladys, roster),
    { status: 'match', confidence: 'possible', matchedName: 'AMOYAN, GLADYS O.' },
  );
});

test('validateLeaveCardImport blocks create mode, wrong target ID, and wrong employee card when locked', () => {
  const gladys = { id: 'emp-gladys', name: 'AMOYAN, GLADYS O.', cardNumber: 'A-01' };
  const mark = { id: 'emp-mark', name: 'AMOYAN, MARK RAY E.', cardNumber: 'A-02' };
  const sampleRows = [
    {
      id: 'r1',
      pageNumber: 1,
      rowKind: 'entry' as const,
      year: '2026',
      period: '01/01',
      particulars: 'Earned',
      vlEarned: 1.25,
      vlDeduction: 0,
      slEarned: 1.25,
      slDeduction: 0,
      vlEarnedText: '1.25',
      vlDeductionText: '',
      vlBalanceText: '',
      vlWopay: '',
      vlRemarks: '',
      slEarnedText: '1.25',
      slDeductionText: '',
      slBalanceText: '',
      slWopay: '',
      slRemarks: '',
      printedVlBalance: null,
      printedSlBalance: null,
      isNonDeductible: false,
      isCarriedForward: false,
      needsReview: false,
      note: '',
      included: true,
    },
  ];

  const createBlocked = validateLeaveCardImport({
    mode: 'create',
    employeeName: 'AMOYAN, GLADYS O.',
    targetEmployeeId: '',
    rows: sampleRows,
    lockedTargetEmployee: gladys,
    scannedHeaderName: 'AMOYAN, GLADYS O.',
    allEmployees: [gladys, mark],
  });
  assert.equal(createBlocked.valid, false);
  assert.match(createBlocked.errors[0], /cannot create a new employee card/i);

  const wrongTargetBlocked = validateLeaveCardImport({
    mode: 'append',
    employeeName: 'AMOYAN, MARK RAY E.',
    targetEmployeeId: mark.id,
    rows: sampleRows,
    lockedTargetEmployee: gladys,
    scannedHeaderName: 'AMOYAN, MARK RAY E.',
    allEmployees: [gladys, mark],
  });
  assert.equal(wrongTargetBlocked.valid, false);
  assert.ok(wrongTargetBlocked.errors.some((e) => /locked to AMOYAN, GLADYS O\./i.test(e)));
  assert.ok(wrongTargetBlocked.errors.some((e) => /Wrong employee card/i.test(e)));

  const wrongScanOnRightTarget = validateLeaveCardImport({
    mode: 'append',
    employeeName: 'AMOYAN, MARK RAY E.',
    targetEmployeeId: gladys.id,
    rows: sampleRows,
    lockedTargetEmployee: gladys,
    scannedHeaderName: 'AMOYAN, MARK RAY E.',
    allEmployees: [gladys, mark],
  });
  assert.equal(wrongScanOnRightTarget.valid, false);
  assert.match(wrongScanOnRightTarget.errors[0], /Wrong employee card/i);

  const validLocked = validateLeaveCardImport({
    mode: 'append',
    employeeName: 'AMOYAN, GLADYS O.',
    targetEmployeeId: gladys.id,
    rows: sampleRows,
    lockedTargetEmployee: gladys,
    scannedHeaderName: 'AMOYAN, GLADYS O.',
    allEmployees: [gladys, mark],
  });
  assert.equal(validLocked.valid, true);
});
