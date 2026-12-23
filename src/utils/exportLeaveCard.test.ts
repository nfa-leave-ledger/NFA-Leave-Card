import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildExportFilename,
  buildLeaveCardCsv,
  buildLeaveCardHtml,
  buildLeaveCardPdfBytes,
} from './exportLeaveCard';
import { computeLeaveLedger } from './leaveCalculator';
import type { Employee } from '../types/leave';

const sampleEmployee: Employee = {
  id: 'emp-1',
  cardNumber: '1',
  name: 'AMOYAN, MARK RAY E.',
  position: 'CLERK III',
  employmentStatus: 'Permanent',
  civilStatus: 'Single',
  entranceToDuty: 'July 20, 2015',
  directorateOffice: 'DDN',
  initialVlBalance: 0,
  initialSlBalance: 0,
  createdAt: '2026-01-01T00:00:00.000Z',
  entries: [
    {
      id: 'e1',
      year: '2015',
      period: '07/30',
      particulars: 'Initial Credit',
      vl: { earned: 0.417, deduction: 0 },
      sl: { earned: 0.417, deduction: 0 },
      createdAt: '2026-01-01T00:00:00.000Z',
    },
    {
      id: 'e2',
      year: '2015',
      period: '08/31',
      particulars: 'LC/Tardi, Late',
      vl: { earned: 1.25, deduction: 0.25 },
      sl: { earned: 1.25, deduction: 0 },
      createdAt: '2026-01-01T00:00:00.000Z',
    },
    {
      id: 'e3',
      year: '2016',
      period: '01/31',
      particulars: 'LC/Tardi',
      vl: { earned: 1.25, deduction: 0 },
      sl: { earned: 1.25, deduction: 0 },
      createdAt: '2026-01-01T00:00:00.000Z',
    },
  ],
};

test('buildExportFilename creates sanitized NFA filenames for html, csv, and pdf', () => {
  assert.equal(
    buildExportFilename(sampleEmployee, 'html'),
    'NFA-Leave-Card-AMOYAN-MARK-RAY-E.html',
  );
  assert.equal(
    buildExportFilename(sampleEmployee, 'csv'),
    'NFA-Leave-Card-AMOYAN-MARK-RAY-E.csv',
  );
  assert.equal(
    buildExportFilename(sampleEmployee, 'pdf'),
    'NFA-Leave-Card-AMOYAN-MARK-RAY-E.pdf',
  );
});

test('buildLeaveCardCsv includes official form metadata, brought forward, year transitions, and quoted rows', () => {
  const rows = computeLeaveLedger(
    sampleEmployee.initialVlBalance,
    sampleEmployee.initialSlBalance,
    sampleEmployee.entries,
  );
  const csv = buildLeaveCardCsv(sampleEmployee, rows);

  assert.ok(csv.includes('"AMOYAN, MARK RAY E."'));
  assert.ok(csv.includes('Directorate/Office'));
  assert.ok(csv.includes('2015,BAL. BROUGHT FORWARD:'));
  assert.ok(csv.includes('"LC/Tardi, Late"'));
  assert.ok(csv.includes('\r\n2016,,,,,,,,,,,'));
  assert.ok(csv.includes('1.417'));
  assert.ok(csv.includes('1.667'));
  assert.ok(csv.includes(',TOTAL,2.917,0.25,2.667,,,2.917,0.00,2.917,,'));
});

test('buildLeaveCardHtml matches official NFA form layout without Calendar Year banner text and escapes HTML', () => {
  const unsafeEmployee: Employee = {
    ...sampleEmployee,
    name: 'DOE, <JANE> & CO',
  };
  const rows = computeLeaveLedger(0, 0, unsafeEmployee.entries);
  const html = buildLeaveCardHtml(unsafeEmployee, rows);

  assert.ok(html.includes('National Food Authority'));
  assert.ok(html.includes('DOE, &lt;JANE&gt; &amp; CO'));
  assert.ok(!html.includes('<JANE>'));
  assert.ok(html.includes('Directorate/Office'));
  assert.ok(html.includes('BAL. BROUGHT FORWARD:'));
  assert.ok(html.includes('VACATION LEAVE'));
  assert.ok(html.includes('SICK LEAVE'));
  assert.ok(!html.includes('Calendar Year'));
  assert.ok(html.includes('>2015</td>'));
  assert.ok(html.includes('>2016</td>'));
  assert.ok(html.includes('class="total-row"'));
  assert.ok(html.includes('>TOTAL</td>'));
  assert.ok(html.includes('>2.917</td>'));
  assert.ok(html.includes('>2.667</td>'));
});

test('buildLeaveCardPdfBytes generates a valid non-empty PDF document', () => {
  const rows = computeLeaveLedger(
    sampleEmployee.initialVlBalance,
    sampleEmployee.initialSlBalance,
    sampleEmployee.entries,
  );
  const bytes = buildLeaveCardPdfBytes(sampleEmployee, rows);
  assert.ok(bytes.byteLength > 1000);
  const header = new TextDecoder().decode(bytes.slice(0, 5));
  assert.equal(header, '%PDF-');
});

test('CSV, HTML, and PDF exports preserve literal scanned values, W/O Pay, REMARKS, and special row kinds', () => {
  const literalEmployee: Employee = {
    ...sampleEmployee,
    entries: [
      {
        id: 'l1',
        year: '2019',
        period: '',
        particulars: 'BAL. BROUGHT FORWARD:',
        vl: { earned: 0, deduction: 0 },
        sl: { earned: 0, deduction: 0 },
        rowKind: 'brought_forward',
        isScannedLiteral: true,
        vlBalanceText: '- 0 -',
        slBalanceText: '12.50',
        createdAt: '2026-01-01T00:00:00.000Z',
      },
      {
        id: 'l2',
        year: '2019',
        period: '07/16',
        particulars: 'SPCL',
        vl: { earned: 0, deduction: 0 },
        sl: { earned: 0, deduction: 0 },
        rowKind: 'entry',
        isScannedLiteral: true,
        vlDeductionText: '(1)',
        vlWopay: '0.5',
        vlRemarks: 'Approved <SO>',
        slWopay: '1',
        slRemarks: 'MedCert',
        createdAt: '2026-01-01T00:00:00.000Z',
      },
      {
        id: 'l3',
        year: '',
        period: '',
        particulars: 'Total',
        vl: { earned: 0, deduction: 0 },
        sl: { earned: 0, deduction: 0 },
        rowKind: 'subtotal',
        isScannedLiteral: true,
        vlEarnedText: '15',
        createdAt: '2026-01-01T00:00:00.000Z',
      },
      {
        id: 'l4',
        year: '',
        period: '',
        particulars: 'Pencil memo',
        vl: { earned: 0, deduction: 0 },
        sl: { earned: 0, deduction: 0 },
        rowKind: 'note',
        isScannedLiteral: true,
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    ],
  };
  const rows = computeLeaveLedger(0, 0, literalEmployee.entries);
  const csv = buildLeaveCardCsv(literalEmployee, rows);
  assert.ok(csv.includes('- 0 -'));
  assert.ok(csv.includes('(1)'));
  assert.ok(csv.includes('0.5'));
  assert.ok(csv.includes('Approved <SO>'));
  assert.ok(csv.includes('MedCert'));
  assert.ok(csv.includes('Pencil memo'));

  const html = buildLeaveCardHtml(literalEmployee, rows);
  assert.ok(html.includes('- 0 -'));
  assert.ok(html.includes('(1)'));
  assert.ok(html.includes('Approved &lt;SO&gt;'));
  assert.ok(html.includes('MedCert'));
  assert.ok(html.includes('Pencil memo'));
  assert.ok(html.includes('>15<'));

  const pdfBytes = buildLeaveCardPdfBytes(literalEmployee, rows);
  assert.ok(pdfBytes.byteLength > 1000);
});
