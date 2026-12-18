import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MAX_SCANNED_PAGES,
  MAX_SCANNED_ROWS_PER_PAGE,
  buildLeaveCardScanPrompt,
  findMatchingEmployeeForScan,
  formatScanBatchEntryId,
  isNonDeductibleLeaveParticulars,
  isParenthesizedValue,
  mergeScannedLeaveCardPages,
  normalizeScannedLeaveCardPage,
  parseHandwrittenLeaveNumber,
  parseScanBatchEntryId,
  parseSignedHandwrittenBalance,
  reconcileScannedLeaveRows,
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

