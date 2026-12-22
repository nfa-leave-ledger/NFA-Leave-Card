import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  PERFECT_ATTENDANCE_MONTHS,
  type AttendanceSheet,
  type BalanceSheet,
  type CustomSheet,
  type LeaveScheduleSheet,
  type PerfectAttendanceSheet,
  type StatementSheet,
  type WorkbookSheet,
} from '../types/workbook';
import {
  MONTH_SHORT_LABELS,
  computeAnnualBalanceRow,
  computeAttendanceRow,
  computeSoloParentRow,
  computeStatementRow,
  computeStatementTotals,
  countPerfectMonths,
  formatCompactDecimal,
  formatCurrency,
  formatFixed2,
  formatFixed3,
  isAnnualBalancesSheet,
} from './workbookEngine';

function escapeCsv(value: string | number | null | undefined): string {
  const str = String(value ?? '');
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function escapeHtml(value: string | number | null | undefined): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function slugifyFilename(value: string): string {
  return (
    value
      .trim()
      .replace(/[^a-zA-Z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .toUpperCase() || 'NFA-SHEET'
  );
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export interface FlatSheetExport {
  filenameBase: string;
  titleLines: string[];
  headers: string[];
  rows: string[][];
  landscape: boolean;
}

export function buildFlatExportForSheet(sheet: WorkbookSheet): FlatSheetExport {
  const baseLines = [
    'NATIONAL FOOD AUTHORITY',
    sheet.officeName,
    sheet.officeAddress,
    sheet.title,
    sheet.subtitle,
  ].filter(Boolean);

  switch (sheet.sheetType) {
    case 'attendance':
      return buildAttendanceExport(sheet, baseLines);
    case 'balances':
      return buildBalancesExport(sheet, baseLines);
    case 'statement':
      return buildStatementExport(sheet, baseLines);
    case 'perfect_attendance':
      return buildPerfectExport(sheet, baseLines);
    case 'leave_schedule':
      return buildScheduleExport(sheet, baseLines);
    case 'custom':
      return buildCustomExport(sheet, baseLines);
  }
}

function buildAttendanceExport(sheet: AttendanceSheet, titleLines: string[]): FlatSheetExport {
  const headers = [
    'EMP NO.',
    'NAMES',
    'LEAVE DATES',
    'SL',
    'VL',
    'LEAVE OTHERS',
    'W/O PAY',
    'TARDI DATES',
    'MIN.',
    'TARDI OTHERS',
    'LEAVE W/O PAY',
    'BEG SL',
    'BEG VL',
    'UTIL SL',
    'UTIL VL',
    'EARNED SL',
    'EARNED VL',
    'END SL',
    'END VL',
    'REMARKS',
  ];
  const rows: string[][] = [];
  for (const row of sheet.rows) {
    const calc = computeAttendanceRow(row);
    const lineCount = Math.max(1, row.leaves.length, row.tardies.length);
    for (let i = 0; i < lineCount; i += 1) {
      const lv = row.leaves[i];
      const td = row.tardies[i];
      const isFirst = i === 0;
      rows.push([
        isFirst ? String(row.empNo) : '',
        isFirst ? row.name : '',
        lv?.dates ?? '',
        lv?.sl ?? '',
        lv?.vl ?? '',
        lv?.others ?? '',
        isFirst ? row.woPay : '',
        td?.dates ?? '',
        td?.minutes ?? '',
        td?.others ?? '',
        isFirst ? row.leaveWoPay : '',
        isFirst ? formatFixed3(row.begSl) : '',
        isFirst ? formatFixed3(row.begVl) : '',
        isFirst ? formatFixed3(calc.utilSl) : '',
        isFirst ? formatFixed3(calc.utilVl) : '',
        isFirst ? formatFixed3(row.earnedSl) : '',
        isFirst ? formatFixed3(row.earnedVl) : '',
        isFirst ? formatFixed3(calc.endSl) : '',
        isFirst ? formatFixed3(calc.endVl) : '',
        calc.remarksLines[i] ?? '',
      ]);
    }
    if (calc.totalMinutes > 0) {
      const totalLabel = Number.isInteger(calc.totalMinutes)
        ? String(calc.totalMinutes)
        : String(Number(calc.totalMinutes.toFixed(2)));
      rows.push([
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        'TOTAL',
        totalLabel,
        `${formatFixed3(calc.minutesEquiv)} d`,
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
      ]);
    }
  }
  return {
    filenameBase: `NFA-${slugifyFilename(sheet.tabLabel)}-${slugifyFilename(sheet.subtitle)}`,
    titleLines,
    headers,
    rows,
    landscape: true,
  };
}

function buildBalancesExport(sheet: BalanceSheet, titleLines: string[]): FlatSheetExport {
  if (isAnnualBalancesSheet(sheet)) {
    const rows = sheet.rows.map((r) => {
      const calc = computeAnnualBalanceRow(r, sheet.meta);
      return [
        r.name,
        r.novFl ?? '',
        r.novSpcl ?? '',
        r.novWl ?? '',
        r.decFl ?? '',
        r.decSpcl ?? '',
        r.decWl ?? '',
        String(r.availedFl ?? ''),
        String(r.availedSpcl ?? ''),
        String(r.availedWl ?? ''),
        String(calc.remFl),
        String(calc.remSpcl),
        String(calc.remWl),
        String(calc.totalRemaining),
        r.office ?? '',
      ];
    });
    const spRows = sheet.meta.soloParentRows ?? [];
    if (spRows.length > 0) {
      rows.push(['', '', '', '', '', '', '', '', '', '', '', '', '', '', '']);
      rows.push(['SOLO PARENT', '', '', '', '', '', '', 'AVAILED', '', '', 'REMAINING BAL.', '', '', 'TOTAL LEAVE', '']);
      for (const sp of spRows) {
        const calcSp = computeSoloParentRow(sp, sheet.meta.soloParentEntitlement);
        rows.push([
          sp.name,
          '', '', '', '', '', '',
          String(calcSp.availed), '', '',
          String(calcSp.remaining), '', '',
          String(calcSp.remaining), '',
        ]);
      }
    }
    return {
      filenameBase: `NFA-${slugifyFilename(sheet.tabLabel)}-${slugifyFilename(sheet.meta.year ?? '2026')}`,
      titleLines,
      headers: [
        'NAME OF EMPLOYEES',
        'NOV FL',
        'NOV SPCL',
        'NOV WL',
        'DEC FL',
        'DEC SPCL',
        'DEC WL',
        'AVAILED FL',
        'AVAILED SPCL',
        'AVAILED WL',
        'REM. FL',
        'REM. SPCL',
        'REM. WL',
        'TOTAL LEAVE',
        'OFFICE',
      ],
      rows,
      landscape: true,
    };
  }
  return {
    filenameBase: `NFA-${slugifyFilename(sheet.tabLabel)}-${slugifyFilename(sheet.subtitle)}`,
    titleLines,
    headers: ['EMP NO.', 'NAME OF EMPLOYEES', 'SL', 'VL', 'REMARKS'],
    rows: sheet.rows.map((r) => [
      String(r.empNo),
      r.name,
      formatFixed3(r.sl),
      formatFixed3(r.vl),
      r.remarks,
    ]),
    landscape: false,
  };
}

function buildStatementExport(sheet: StatementSheet, titleLines: string[]): FlatSheetExport {
  const totals = computeStatementTotals(sheet.rows);
  const rows = sheet.rows.map((r) => {
    const calc = computeStatementRow(r);
    return [
      String(r.empNo),
      r.name,
      formatCurrency(r.basicSalary),
      formatCompactDecimal(r.slCurrent),
      formatCompactDecimal(r.vlCurrent),
      r.slPrevious !== null ? formatFixed3(r.slPrevious) : '',
      r.vlPrevious !== null ? formatFixed3(r.vlPrevious) : '',
      formatFixed2(calc.varianceSl),
      formatFixed2(calc.varianceVl),
      formatFixed2(calc.total),
      String(r.constantFactor),
      formatCurrency(calc.amount),
    ];
  });
  rows.push([
    '',
    'TOTAL',
    formatCurrency(totals.totalSalary),
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    formatCurrency(totals.totalAmount),
  ]);
  return {
    filenameBase: `NFA-${slugifyFilename(sheet.tabLabel)}-${slugifyFilename(sheet.subtitle)}`,
    titleLines,
    headers: [
      'EMP NO.',
      'NAMES',
      `BASIC SALARY (${sheet.meta.salaryAsOf})`,
      `SL (${sheet.meta.currentBalanceAsOf})`,
      `VL (${sheet.meta.currentBalanceAsOf})`,
      `SL (${sheet.meta.previousBalanceAsOf})`,
      `VL (${sheet.meta.previousBalanceAsOf})`,
      'VAR SL',
      'VAR VL',
      'TOTAL',
      'CONSTANT FACTOR',
      'AMOUNT',
    ],
    rows,
    landscape: true,
  };
}

function buildPerfectExport(sheet: PerfectAttendanceSheet, titleLines: string[]): FlatSheetExport {
  return {
    filenameBase: `NFA-${slugifyFilename(sheet.tabLabel)}-${slugifyFilename(sheet.meta.year)}`,
    titleLines,
    headers: ['NO', 'NAME OF EMPLOYEES', 'TOTAL', ...MONTH_SHORT_LABELS],
    rows: sheet.rows.map((r) => [
      String(r.no),
      r.name,
      String(countPerfectMonths(r)),
      ...PERFECT_ATTENDANCE_MONTHS.map((m) => (r.months[m] ? '1' : '')),
    ]),
    landscape: false,
  };
}

function buildScheduleExport(sheet: LeaveScheduleSheet, titleLines: string[]): FlatSheetExport {
  return {
    filenameBase: `NFA-${slugifyFilename(sheet.tabLabel)}-${slugifyFilename(sheet.meta.year)}`,
    titleLines,
    headers: [
      'NO',
      'NAME OF EMPLOYEES',
      'FL #1',
      'FL #2',
      'FL #3',
      'FL #4',
      'FL #5',
      'SPCL #1',
      'SPCL #2',
      'SPCL #3',
    ],
    rows: sheet.rows.map((r) => [
      String(r.no),
      r.name,
      r.fl1,
      r.fl2,
      r.fl3,
      r.fl4,
      r.fl5,
      r.spcl1,
      r.spcl2,
      r.spcl3,
    ]),
    landscape: true,
  };
}

function buildCustomExport(sheet: CustomSheet, titleLines: string[]): FlatSheetExport {
  const columns = sheet.meta.columns;
  return {
    filenameBase: `NFA-${slugifyFilename(sheet.tabLabel)}`,
    titleLines,
    headers: ['NO', ...columns.map((c) => c.label)],
    rows: sheet.rows.map((r) => [String(r.no), ...columns.map((c) => r.cells[c.key] ?? '')]),
    landscape: columns.length > 5,
  };
}

export function buildCsvString(flat: FlatSheetExport): string {
  const lines: string[][] = [
    ...flat.titleLines.map((line) => [line]),
    [],
    flat.headers,
    ...flat.rows,
  ];
  return '\uFEFF' + lines.map((cols) => cols.map(escapeCsv).join(',')).join('\r\n');
}

export function downloadFlatExportCsv(flat: FlatSheetExport): void {
  const csv = buildCsvString(flat);
  triggerBlobDownload(new Blob([csv], { type: 'text/csv;charset=utf-8' }), `${flat.filenameBase}.csv`);
}

export function downloadFlatExportExcelHtml(flat: FlatSheetExport): void {
  const colSpan = Math.max(1, flat.headers.length);
  const html = `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel">
<head><meta charset="utf-8" /><title>${escapeHtml(flat.filenameBase)}</title>
<style>
  body { font-family: Arial, sans-serif; font-size: 11px; }
  table { border-collapse: collapse; width: 100%; }
  th, td { border: 1px solid #111; padding: 4px 6px; }
  th { background: #f1f5f9; font-weight: bold; text-align: center; }
  .title td { border: none; text-align: center; font-weight: bold; }
</style>
</head>
<body>
  <table>
    ${flat.titleLines.map((line) => `<tr class="title"><td colspan="${colSpan}">${escapeHtml(line)}</td></tr>`).join('')}
    <tr>${flat.headers.map((h) => `<th>${escapeHtml(h)}</th>`).join('')}</tr>
    ${flat.rows.map((r) => `<tr>${r.map((c) => `<td>${escapeHtml(c)}</td>`).join('')}</tr>`).join('')}
  </table>
</body></html>`;
  triggerBlobDownload(
    new Blob([html], { type: 'application/vnd.ms-excel;charset=utf-8' }),
    `${flat.filenameBase}.xls`,
  );
}

export function downloadWorkbookSheetPdf(sheet: WorkbookSheet, overrideRows?: string[][]): void {
  const flat = buildFlatExportForSheet(sheet);
  const bodyRows = overrideRows ?? flat.rows;
  const doc = new jsPDF({
    orientation: flat.landscape ? 'landscape' : 'portrait',
    unit: 'pt',
    format: 'legal',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  let cursorY = 34;
  flat.titleLines.forEach((line, idx) => {
    doc.setFont('helvetica', idx === 0 || idx === 3 ? 'bold' : 'normal');
    doc.setFontSize(idx === 0 || idx === 3 ? 10 : 8.5);
    doc.text(line, pageWidth / 2, cursorY, { align: 'center' });
    cursorY += idx === 2 ? 15 : 11;
  });

  autoTable(doc, {
    startY: cursorY + 6,
    head: [flat.headers],
    body: bodyRows,
    theme: 'grid',
    styles: {
      fontSize: flat.headers.length > 14 ? 6.2 : 7.5,
      cellPadding: 2.5,
      lineColor: [30, 41, 59],
      lineWidth: 0.4,
      textColor: [15, 23, 42],
    },
    headStyles: {
      fillColor: [241, 245, 249],
      textColor: [15, 23, 42],
      fontStyle: 'bold',
      halign: 'center',
    },
    margin: { left: 24, right: 24, bottom: 32 },
  });

  doc.save(`${flat.filenameBase}.pdf`);
}
