import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { ComputedLeaveRow, Employee } from '../types/leave';
import { formatPreviousCivilStatusesFull } from './civilStatusHistory';
import {
  formatLeaveBalance,
  getLeaveRowDisplayValues,
  summarizeLeaveCardTotals,
} from './leaveCalculator';
import { splitIntoLeaveCardSheets } from './leaveCardSheets';
import { formatPreviousNamesFull } from './nameHistory';
import { NFA_LOGO_PNG_DATA_URL, buildNfaLogoHtmlSvg } from './nfaLogoAsset';
import { formatPreviousPositionsFull } from './positionHistory';

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeCsvCell(value: string): string {
  const str = String(value ?? '');
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildExportFilename(
  employee: Pick<Employee, 'name' | 'cardNumber'>,
  extension: 'html' | 'csv' | 'pdf',
): string {
  const cleanName = employee.name
    .trim()
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toUpperCase();
  const suffix = cleanName || (employee.cardNumber ? `CARD-${employee.cardNumber}` : 'EMPLOYEE');
  return `NFA-Leave-Card-${suffix}.${extension}`;
}

export function buildLeaveCardCsv(
  employee: Employee,
  rows: ComputedLeaveRow[],
): string {
  const openingYear = rows.find((r) => r.year)?.year || '';
  const previousNames = formatPreviousNamesFull(employee.name, employee.nameHistory);
  const previousPositions = formatPreviousPositionsFull(
    employee.position,
    employee.positionHistory,
  );
  const previousCivilStatuses = formatPreviousCivilStatusesFull(
    employee.civilStatus,
    employee.civilStatusHistory,
  );
  const lines: string[][] = [
    ['NATIONAL FOOD AUTHORITY - EMPLOYEE\'S LEAVE CARD'],
    ['Card No.', employee.cardNumber || '', 'Name', employee.name],
    [
      'Position',
      employee.position,
      'Employment Status',
      employee.employmentStatus,
      'Civil Status',
      employee.civilStatus,
    ],
    [
      'Entrance to Duty',
      employee.entranceToDuty,
      'Directorate/Office',
      employee.directorateOffice,
      ...(previousNames ? ['Former Name(s)', previousNames] : []),
      ...(previousPositions ? ['Previous Position(s)', previousPositions] : []),
      ...(previousCivilStatuses ? ['Previous Civil Status', previousCivilStatuses] : []),
    ],
    [],
    [
      'PERIOD',
      'PARTICULARS',
      'VL EARNED',
      'VL ABSENCE UNDERTIME W/PAY',
      'VL BALANCE',
      'VL ABSENCE UNDERTIME W/O PAY',
      'VL REMARKS',
      'SL EARNED',
      'SL ABSENCE UNDERTIME W/PAY',
      'SL BALANCE',
      'SL ABSENCE UNDERTIME W/O PAY',
      'SL REMARKS',
    ],
    [
      openingYear,
      'BAL. BROUGHT FORWARD:',
      '',
      '',
      employee.initialVlBalance > 0 ? formatLeaveBalance(employee.initialVlBalance) : '',
      '',
      '',
      '',
      '',
      employee.initialSlBalance > 0 ? formatLeaveBalance(employee.initialSlBalance) : '',
      '',
      '',
    ],
  ];

  let lastYear: string | null = openingYear || null;

  for (const row of rows) {
    if (row.year && row.year !== lastYear) {
      lines.push([row.year, '', '', '', '', '', '', '', '', '', '', '']);
      lastYear = row.year;
    }

    const display = getLeaveRowDisplayValues(row);
    lines.push([
      row.period,
      row.particulars,
      display.vlEarned,
      display.vlDeduction,
      display.vlBalance,
      display.vlWopay,
      display.vlRemarks,
      display.slEarned,
      display.slDeduction,
      display.slBalance,
      display.slWopay,
      display.slRemarks,
    ]);
  }

  if (rows.length > 0) {
    const totals = summarizeLeaveCardTotals(
      employee.initialVlBalance,
      employee.initialSlBalance,
      rows,
    );
    lines.push([
      '',
      'TOTAL',
      formatLeaveBalance(totals.totalVlEarned),
      formatLeaveBalance(totals.totalVlDeduction),
      formatLeaveBalance(totals.endingVlBalance),
      totals.totalVlWopay > 0 ? formatLeaveBalance(totals.totalVlWopay) : '',
      '',
      formatLeaveBalance(totals.totalSlEarned),
      formatLeaveBalance(totals.totalSlDeduction),
      formatLeaveBalance(totals.endingSlBalance),
      totals.totalSlWopay > 0 ? formatLeaveBalance(totals.totalSlWopay) : '',
      '',
    ]);
  }

  return lines.map((cols) => cols.map(escapeCsvCell).join(',')).join('\r\n');
}

export function buildLeaveCardHtml(
  employee: Employee,
  rows: ComputedLeaveRow[],
): string {
  const sheets = splitIntoLeaveCardSheets(employee, rows);
  const overallTotals =
    rows.length > 0
      ? summarizeLeaveCardTotals(employee.initialVlBalance, employee.initialSlBalance, rows)
      : null;
  const minRows = 30;

  const sheetsHtml = sheets
    .map((sheet, sheetIdx) => {
      const { openingYear } = sheet;
      let lastYear: string | null = openingYear || null;
      let renderedBodyRowCount = 1; // BAL. BROUGHT FORWARD row

      const rowsHtml = sheet.rows
        .map((row) => {
          let yearRow = '';
          if (row.year && row.year !== lastYear) {
            lastYear = row.year;
            renderedBodyRowCount += 1;
            yearRow = `<tr class="year-row">
            <td class="period-cell year-badge">${escapeHtml(row.year)}</td>
            <td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td>
          </tr>`;
          }

          const display = getLeaveRowDisplayValues(row);
          const rowClass =
            row.rowKind === 'brought_forward'
              ? ' class="brought-forward"'
              : row.rowKind === 'subtotal'
                ? ' class="subtotal-row"'
                : row.rowKind === 'note'
                  ? ' class="note-row"'
                  : '';
          renderedBodyRowCount += 1;
          return `${yearRow}
      <tr${rowClass}>
        <td class="period-cell">${escapeHtml(row.period)}</td>
        <td class="part-cell">${escapeHtml(row.particulars)}</td>
        <td class="num-cell">${escapeHtml(display.vlEarned)}</td>
        <td class="num-cell">${escapeHtml(display.vlDeduction)}</td>
        <td class="num-cell bal-cell">${escapeHtml(display.vlBalance)}</td>
        <td class="num-cell">${escapeHtml(display.vlWopay)}</td>
        <td class="text-cell">${escapeHtml(display.vlRemarks)}</td>
        <td class="num-cell">${escapeHtml(display.slEarned)}</td>
        <td class="num-cell">${escapeHtml(display.slDeduction)}</td>
        <td class="num-cell bal-cell">${escapeHtml(display.slBalance)}</td>
        <td class="num-cell">${escapeHtml(display.slWopay)}</td>
        <td class="text-cell">${escapeHtml(display.slRemarks)}</td>
      </tr>`;
        })
        .join('\n');

      const blankRowCount = Math.max(0, minRows - renderedBodyRowCount);
      const blankRowsHtml = Array.from({ length: blankRowCount })
        .map(
          () =>
            `<tr class="blank-row"><td>&nbsp;</td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td></tr>`,
        )
        .join('\n');

      const initialVlText = escapeHtml(
        sheet.openingVlBalanceText ??
          (sheet.initialVlBalance > 0 ? formatLeaveBalance(sheet.initialVlBalance) : ''),
      );
      const initialSlText = escapeHtml(
        sheet.openingSlBalanceText ??
          (sheet.initialSlBalance > 0 ? formatLeaveBalance(sheet.initialSlBalance) : ''),
      );
      const notes = [
        sheet.previousNames ? `Former Name(s): ${escapeHtml(sheet.previousNames)}` : '',
        sheet.previousPositions
          ? `Previous Position(s): ${escapeHtml(sheet.previousPositions)}`
          : '',
        sheet.previousCivilStatuses
          ? `Previous Civil Status: ${escapeHtml(sheet.previousCivilStatuses)}`
          : '',
      ].filter(Boolean);

      return `<div class="sheet${sheetIdx > 0 ? ' sheet-break' : ''}">
    <div class="top-header">
      <div class="brand-center">
        ${buildNfaLogoHtmlSvg(46)}
        <div class="title-stack">
          <p class="org">National Food Authority</p>
          <h1>Employee&apos;s Leave Card</h1>
        </div>
      </div>
      <div class="card-no-corner">${escapeHtml(sheet.cardNumber || '')}</div>
    </div>

    <div class="meta-grid">
      <div class="meta-field">
        <span class="meta-label">Name</span>
        <span class="meta-line">${escapeHtml(sheet.name)}</span>
      </div>
      <div class="meta-field">
        <span class="meta-label">Employment Status</span>
        <span class="meta-line">${escapeHtml(employee.employmentStatus || '')}</span>
      </div>
      <div class="meta-field">
        <span class="meta-label">Entrance to Duty</span>
        <span class="meta-line">${escapeHtml(employee.entranceToDuty || '')}</span>
      </div>
      <div class="meta-field">
        <span class="meta-label">Position</span>
        <span class="meta-line">${escapeHtml(sheet.position)}</span>
      </div>
      <div class="meta-field">
        <span class="meta-label">Civil Status</span>
        <span class="meta-line">${escapeHtml(sheet.civilStatus || '')}</span>
      </div>
      <div class="meta-field">
        <span class="meta-label">Directorate/Office</span>
        <span class="meta-line">${escapeHtml(employee.directorateOffice || '')}</span>
      </div>
    </div>
    ${notes.length > 0 ? `<p class="prev-positions">${notes.join(' · ')}</p>` : ''}

    <table>
      <colgroup>
        <col style="width: 8.5%;" />
        <col style="width: 22.5%;" />
        <col style="width: 6.5%;" />
        <col style="width: 7.5%;" />
        <col style="width: 7.5%;" />
        <col style="width: 7%;" />
        <col style="width: 6%;" />
        <col style="width: 6.5%;" />
        <col style="width: 7.5%;" />
        <col style="width: 7.5%;" />
        <col style="width: 7%;" />
        <col style="width: 6%;" />
      </colgroup>
      <thead>
        <tr class="group-head">
          <th rowspan="2">PERIOD</th>
          <th rowspan="2">PARTICULARS</th>
          <th colspan="5">VACATION LEAVE</th>
          <th colspan="5">SICK LEAVE</th>
        </tr>
        <tr class="sub-head">
          <th class="bold-col">EARNED</th>
          <th>Absence<br />Undertime<br />W/Pay</th>
          <th class="bold-col">BALANCE</th>
          <th>Absence<br />Undertime<br />W/O Pay</th>
          <th>REMARKS</th>
          <th class="bold-col">EARNED</th>
          <th>Absence<br />Undertime<br />W/Pay</th>
          <th class="bold-col">BALANCE</th>
          <th>Absence<br />Undertime<br />W/O Pay</th>
          <th>REMARKS</th>
        </tr>
      </thead>
      <tbody>
        <tr class="brought-forward">
          <td class="period-cell ${openingYear ? 'year-badge' : ''}">${escapeHtml(openingYear)}</td>
          <td class="part-cell">BAL. BROUGHT FORWARD:</td>
          <td></td>
          <td></td>
          <td class="num-cell bal-cell">${initialVlText}</td>
          <td></td>
          <td></td>
          <td></td>
          <td></td>
          <td class="num-cell bal-cell">${initialSlText}</td>
          <td></td>
          <td></td>
        </tr>
        ${rowsHtml}
        ${blankRowsHtml}
      </tbody>
      ${
        sheetIdx === sheets.length - 1 && overallTotals
          ? `<tfoot>
        <tr class="total-row">
          <td class="period-cell"></td>
          <td class="part-cell">TOTAL</td>
          <td class="num-cell">${escapeHtml(formatLeaveBalance(overallTotals.totalVlEarned))}</td>
          <td class="num-cell">${escapeHtml(formatLeaveBalance(overallTotals.totalVlDeduction))}</td>
          <td class="num-cell bal-cell">${escapeHtml(formatLeaveBalance(overallTotals.endingVlBalance))}</td>
          <td class="num-cell">${escapeHtml(overallTotals.totalVlWopay > 0 ? formatLeaveBalance(overallTotals.totalVlWopay) : '')}</td>
          <td class="text-cell"></td>
          <td class="num-cell">${escapeHtml(formatLeaveBalance(overallTotals.totalSlEarned))}</td>
          <td class="num-cell">${escapeHtml(formatLeaveBalance(overallTotals.totalSlDeduction))}</td>
          <td class="num-cell bal-cell">${escapeHtml(formatLeaveBalance(overallTotals.endingSlBalance))}</td>
          <td className="num-cell">${escapeHtml(overallTotals.totalSlWopay > 0 ? formatLeaveBalance(overallTotals.totalSlWopay) : '')}</td>
          <td class="text-cell"></td>
        </tr>
      </tfoot>`
          : ''
      }
    </table>
    <footer class="sheet-footer">
      National Food Authority &mdash; Employee&#39;s Leave Card${sheets.length > 1 ? ` (Card ${sheet.sheetIndex + 1} of ${sheets.length})` : ''}
    </footer>
  </div>`;
    })
    .join('\n');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>NFA Employee's Leave Card - ${escapeHtml(employee.name)}</title>
  <style>
    @page {
      size: letter portrait;
      margin: 0;
      @top-left { content: none; }
      @top-center { content: none; }
      @top-right { content: none; }
      @bottom-left { content: none; }
      @bottom-center { content: none; }
      @bottom-right { content: none; }
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 20px;
      font-family: Arial, Helvetica, sans-serif;
      color: #111827;
      background: #ffffff;
      font-size: 11px;
    }
    .sheet {
      max-width: 820px;
      margin: 0 auto;
    }
    .top-header {
      position: relative;
      display: flex;
      align-items: center;
      justify-content: center;
      margin-bottom: 18px;
      padding: 4px 0;
    }
    .brand-center {
      display: flex;
      align-items: center;
      gap: 14px;
    }
    .title-stack {
      text-align: center;
      line-height: 1.25;
    }
    .title-stack .org {
      margin: 0;
      font-size: 15px;
      font-weight: 700;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      color: #1f2937;
    }
    .title-stack h1 {
      margin: 2px 0 0;
      font-size: 17px;
      font-weight: 700;
      letter-spacing: 0.04em;
      text-transform: uppercase;
      color: #111827;
    }
    .card-no-corner {
      position: absolute;
      right: 14px;
      top: 4px;
      font-size: 20px;
      font-weight: 700;
      font-family: "Courier New", monospace;
      color: #111827;
    }
    .meta-grid {
      display: grid;
      grid-template-columns: 1.2fr 0.95fr 1.35fr;
      gap: 6px 10px;
      margin-bottom: 4px;
      font-size: 10.5px;
    }
    .meta-field {
      display: flex;
      align-items: baseline;
      gap: 5px;
      min-width: 0;
    }
    .meta-label {
      color: #1f2937;
      white-space: nowrap;
      font-size: 10px;
    }
    .meta-line {
      flex: 1;
      border-bottom: 1px solid #374151;
      padding: 0 4px 1px;
      font-weight: 600;
      color: #111827;
      min-height: 14px;
      line-height: 1.2;
      word-break: break-word;
    }
    .prev-positions {
      margin: 0 0 4px;
      font-size: 9px;
      color: #4b5563;
      line-height: 1.25;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      border-top: 2px solid #111827;
      border-bottom: 2px solid #111827;
      border-left: 1px solid #111827;
      border-right: 1px solid #111827;
      font-size: 10px;
      table-layout: fixed;
    }
    th, td {
      border: 1px solid #374151;
      padding: 2.5px 4px;
      vertical-align: middle;
      height: 20px;
    }
    thead th {
      background: #ffffff;
      color: #111827;
      font-weight: 700;
      text-align: center;
    }
    .group-head th {
      font-size: 10px;
      letter-spacing: 0.04em;
      padding: 3px 4px;
    }
    .sub-head th {
      font-size: 8px;
      font-weight: 600;
      line-height: 1.15;
      padding: 3px 2px;
    }
    .sub-head th.bold-col {
      font-weight: 700;
    }
    .period-cell {
      text-align: center;
      font-family: "Courier New", monospace;
      font-variant-numeric: tabular-nums;
      line-height: 1.15;
      word-break: break-word;
    }
    .part-cell {
      text-align: left;
      padding-left: 6px;
      line-height: 1.15;
      word-break: break-word;
    }
    .num-cell {
      text-align: center;
      font-family: "Courier New", monospace;
      font-variant-numeric: tabular-nums;
    }
    .bal-cell {
      font-weight: 700;
    }
    .text-cell {
      text-align: left;
      font-size: 9px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .brought-forward td {
      font-weight: 600;
      background: #f8fafc;
    }
    .brought-forward .part-cell {
      text-align: center;
      font-weight: 700;
      font-size: 9.5px;
      letter-spacing: 0.02em;
    }
    .subtotal-row td {
      font-weight: 600;
      font-style: italic;
      background: #f8fafc;
    }
    .total-row td {
      font-weight: 700;
      background: #f1f5f9;
      border-top: 1.5px solid #1f2937;
    }
    .total-row .part-cell {
      text-align: center;
      font-weight: 700;
      letter-spacing: 0.04em;
    }
    .note-row td {
      font-style: italic;
      color: #374151;
    }
    .year-badge {
      font-weight: 700;
      background: #ecfdf5;
      color: #065f46;
    }
    .brought-forward .year-badge {
      background: #fef9c3;
      color: #713f12;
    }
    .sheet-break {
      margin-top: 24px;
      padding-top: 20px;
      border-top: 1px dashed #cbd5e1;
    }
    .sheet-footer {
      margin-top: 10px;
      font-size: 9.5px;
      color: #475569;
    }
    @media print {
      body { padding: 0; }
      .sheet {
        max-width: none;
        padding: 10mm;
      }
      .sheet-break {
        margin-top: 0;
        padding-top: 10mm;
        border-top: 0;
        page-break-before: always;
        break-before: page;
      }
    }
  </style>
</head>
<body>
  ${sheetsHtml}
</body>
</html>`;
}

export function buildLeaveCardPdf(
  employee: Employee,
  rows: ComputedLeaveRow[],
): jsPDF {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'pt',
    format: 'letter',
  });

  const sheets = splitIntoLeaveCardSheets(employee, rows);
  const pageWidth = doc.internal.pageSize.getWidth(); // 612pt
  const marginX = 28;
  const contentWidth = pageWidth - marginX * 2; // 556pt
  const centerX = pageWidth / 2;

  const col1X = marginX;
  const col1End = marginX + 218;
  const col2X = marginX + 226;
  const col2End = marginX + 398;
  const col3X = marginX + 406;
  const col3End = marginX + contentWidth;

  const drawMetaField = (
    label: string,
    value: string,
    xStart: number,
    xEnd: number,
    y: number,
  ) => {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(31, 41, 55);
    doc.text(label, xStart, y);
    const labelWidth = doc.getTextWidth(label);
    const lineStart = xStart + labelWidth + 4;
    doc.setDrawColor(55, 65, 81);
    doc.setLineWidth(0.7);
    doc.line(lineStart, y + 2, xEnd, y + 2);

    if (value) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(17, 24, 39);
      const maxValWidth = Math.max(20, xEnd - lineStart - 4);
      const clipped = doc.splitTextToSize(value, maxValWidth)[0] || '';
      doc.text(clipped, lineStart + 3, y);
    }
  };

  type PdfRowKind = 'brought-forward' | 'year' | 'entry' | 'subtotal' | 'note' | 'blank' | 'total';
  const overallTotals =
    rows.length > 0
      ? summarizeLeaveCardTotals(employee.initialVlBalance, employee.initialSlBalance, rows)
      : null;

  sheets.forEach((sheet, sheetIdx) => {
    if (sheetIdx > 0) {
      doc.addPage();
    }

    // Top Header: Original Official NFA Seal + Centered Title + Card No.
    doc.addImage(NFA_LOGO_PNG_DATA_URL, 'PNG', centerX - 142, 24, 34, 34);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(31, 41, 55);
    doc.text('NATIONAL FOOD AUTHORITY', centerX + 8, 38, { align: 'center' });

    doc.setFontSize(13.5);
    doc.setTextColor(17, 24, 39);
    doc.text("EMPLOYEE'S LEAVE CARD", centerX + 8, 54, { align: 'center' });

    if (sheet.cardNumber) {
      doc.setFont('courier', 'bold');
      doc.setFontSize(15);
      doc.text(sheet.cardNumber, pageWidth - marginX - 6, 44, { align: 'right' });
    }

    // 2x3 Inline Metadata Lines
    drawMetaField('Name', sheet.name, col1X, col1End, 78);
    drawMetaField('Employment Status', employee.employmentStatus || '', col2X, col2End, 78);
    drawMetaField('Entrance to Duty', employee.entranceToDuty || '', col3X, col3End, 78);

    drawMetaField('Position', sheet.position, col1X, col1End, 94);
    drawMetaField('Civil Status', sheet.civilStatus || '', col2X, col2End, 94);
    drawMetaField('Directorate/Office', employee.directorateOffice || '', col3X, col3End, 94);

    const prevHistoryParts = [
      sheet.previousNames ? `Former Name(s): ${sheet.previousNames}` : '',
      sheet.previousPositions ? `Previous Position(s): ${sheet.previousPositions}` : '',
      sheet.previousCivilStatuses ? `Previous Civil Status: ${sheet.previousCivilStatuses}` : '',
    ].filter(Boolean);
    const prevHistoryPdf = prevHistoryParts.join('  ·  ');
    if (prevHistoryPdf) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.2);
      doc.setTextColor(75, 85, 99);
      const prevLine = doc.splitTextToSize(prevHistoryPdf, contentWidth)[0] || '';
      doc.text(prevLine, marginX, 105);
    }

    // Table rows matching Official NFA Leave Card
    const { openingYear } = sheet;
    const initialVlText =
      sheet.openingVlBalanceText ??
      (sheet.initialVlBalance > 0 ? formatLeaveBalance(sheet.initialVlBalance) : '');
    const initialSlText =
      sheet.openingSlBalanceText ??
      (sheet.initialSlBalance > 0 ? formatLeaveBalance(sheet.initialSlBalance) : '');

    const rowKinds: PdfRowKind[] = ['brought-forward'];
    const bodyRows: string[][] = [
      [
        openingYear,
        'BAL. BROUGHT FORWARD:',
        '',
        '',
        initialVlText,
        '',
        '',
        '',
        '',
        initialSlText,
        '',
        '',
      ],
    ];

    let lastYear: string | null = openingYear || null;

    for (const row of sheet.rows) {
      if (row.year && row.year !== lastYear) {
        lastYear = row.year;
        rowKinds.push('year');
        bodyRows.push([row.year, '', '', '', '', '', '', '', '', '', '', '']);
      }

      const display = getLeaveRowDisplayValues(row);
      const pdfKind: PdfRowKind =
        row.rowKind === 'brought_forward'
          ? 'brought-forward'
          : row.rowKind === 'subtotal'
            ? 'subtotal'
            : row.rowKind === 'note'
              ? 'note'
              : 'entry';
      rowKinds.push(pdfKind);
      bodyRows.push([
        row.period,
        row.particulars,
        display.vlEarned,
        display.vlDeduction,
        display.vlBalance,
        display.vlWopay,
        display.vlRemarks,
        display.slEarned,
        display.slDeduction,
        display.slBalance,
        display.slWopay,
        display.slRemarks,
      ]);
    }

    const minRows = 30;
    const blankCount = Math.max(0, minRows - bodyRows.length);
    for (let i = 0; i < blankCount; i += 1) {
      rowKinds.push('blank');
      bodyRows.push(['', '', '', '', '', '', '', '', '', '', '', '']);
    }

    if (sheet.sheetIndex === sheets.length - 1 && overallTotals) {
      rowKinds.push('total');
      bodyRows.push([
        '',
        'TOTAL',
        formatLeaveBalance(overallTotals.totalVlEarned),
        formatLeaveBalance(overallTotals.totalVlDeduction),
        formatLeaveBalance(overallTotals.endingVlBalance),
        overallTotals.totalVlWopay > 0 ? formatLeaveBalance(overallTotals.totalVlWopay) : '',
        '',
        formatLeaveBalance(overallTotals.totalSlEarned),
        formatLeaveBalance(overallTotals.totalSlDeduction),
        formatLeaveBalance(overallTotals.endingSlBalance),
        overallTotals.totalSlWopay > 0 ? formatLeaveBalance(overallTotals.totalSlWopay) : '',
        '',
      ]);
    }

    autoTable(doc, {
      startY: prevHistoryPdf ? 112 : 102,
      margin: { left: marginX, right: marginX, bottom: 24 },
      tableWidth: contentWidth,
      theme: 'grid',
      head: [
        [
          { content: 'PERIOD', rowSpan: 2, styles: { valign: 'middle', fontSize: 8 } },
          { content: 'PARTICULARS', rowSpan: 2, styles: { valign: 'middle', fontSize: 8 } },
          { content: 'VACATION LEAVE', colSpan: 5, styles: { halign: 'center', fontSize: 8 } },
          { content: 'SICK LEAVE', colSpan: 5, styles: { halign: 'center', fontSize: 8 } },
        ],
        [
          { content: 'EARNED', styles: { fontStyle: 'bold', fontSize: 6.5 } },
          { content: 'Absence\nUndertime\nW/Pay', styles: { fontStyle: 'normal', fontSize: 6 } },
          { content: 'BALANCE', styles: { fontStyle: 'bold', fontSize: 6.5 } },
          { content: 'Absence\nUndertime\nW/O Pay', styles: { fontStyle: 'normal', fontSize: 6 } },
          { content: 'REMARKS', styles: { fontStyle: 'normal', fontSize: 6 } },
          { content: 'EARNED', styles: { fontStyle: 'bold', fontSize: 6.5 } },
          { content: 'Absence\nUndertime\nW/Pay', styles: { fontStyle: 'normal', fontSize: 6 } },
          { content: 'BALANCE', styles: { fontStyle: 'bold', fontSize: 6.5 } },
          { content: 'Absence\nUndertime\nW/O Pay', styles: { fontStyle: 'normal', fontSize: 6 } },
          { content: 'REMARKS', styles: { fontStyle: 'normal', fontSize: 6 } },
        ],
      ],
      body: bodyRows,
      styles: {
        font: 'helvetica',
        fontSize: 7.5,
        textColor: [17, 24, 39],
        lineColor: [55, 65, 81],
        lineWidth: 0.5,
        cellPadding: { top: 2.5, right: 2.5, bottom: 2.5, left: 2.5 },
        valign: 'middle',
        halign: 'center',
        minCellHeight: 16,
      },
      headStyles: {
        fillColor: [255, 255, 255],
        textColor: [17, 24, 39],
        fontStyle: 'bold',
        halign: 'center',
        valign: 'middle',
        lineColor: [31, 41, 55],
        lineWidth: 0.7,
      },
      columnStyles: {
        0: { cellWidth: contentWidth * 0.07, font: 'courier', halign: 'center' },
        1: { cellWidth: contentWidth * 0.19, halign: 'left' },
        2: { cellWidth: contentWidth * 0.065, font: 'courier' },
        3: { cellWidth: contentWidth * 0.08, font: 'courier' },
        4: { cellWidth: contentWidth * 0.075, font: 'courier', fontStyle: 'bold' },
        5: { cellWidth: contentWidth * 0.08 },
        6: { cellWidth: contentWidth * 0.07 },
        7: { cellWidth: contentWidth * 0.065, font: 'courier' },
        8: { cellWidth: contentWidth * 0.08, font: 'courier' },
        9: { cellWidth: contentWidth * 0.075, font: 'courier', fontStyle: 'bold' },
        10: { cellWidth: contentWidth * 0.08 },
        11: { cellWidth: contentWidth * 0.07 },
      },
      didParseCell: (data) => {
        if (data.section !== 'body') return;
        const kind = rowKinds[data.row.index];
        if (kind === 'brought-forward') {
          if (data.row.index === 0 && data.column.index === 0 && openingYear) {
            data.cell.styles.fillColor = [254, 249, 195];
            data.cell.styles.textColor = [113, 63, 18];
            data.cell.styles.fontStyle = 'bold';
          } else if (data.row.index > 0) {
            data.cell.styles.fillColor = [248, 250, 252];
            data.cell.styles.fontStyle = 'bold';
          }
          if (data.column.index === 1) {
            data.cell.styles.halign = 'center';
            data.cell.styles.fontStyle = 'bold';
            data.cell.styles.fontSize = 7;
          }
        } else if (kind === 'subtotal') {
          data.cell.styles.fillColor = [248, 250, 252];
          data.cell.styles.fontStyle = 'bolditalic';
        } else if (kind === 'total') {
          data.cell.styles.fillColor = [241, 245, 249];
          data.cell.styles.fontStyle = 'bold';
          if (data.column.index === 1) {
            data.cell.styles.halign = 'center';
          }
        } else if (kind === 'note') {
          data.cell.styles.fontStyle = 'italic';
        } else if (kind === 'year' && data.column.index === 0) {
          data.cell.styles.fillColor = [236, 253, 245];
          data.cell.styles.textColor = [6, 95, 70];
          data.cell.styles.fontStyle = 'bold';
        }
      },
    });
  });

  return doc;
}

export function buildLeaveCardPdfBytes(
  employee: Employee,
  rows: ComputedLeaveRow[],
): Uint8Array {
  const doc = buildLeaveCardPdf(employee, rows);
  return new Uint8Array(doc.output('arraybuffer'));
}

export function downloadLeaveCardPdf(
  employee: Employee,
  rows: ComputedLeaveRow[],
): void {
  const doc = buildLeaveCardPdf(employee, rows);
  const filename = buildExportFilename(employee, 'pdf');
  doc.save(filename);
}

export function triggerFileDownload(
  content: string,
  filename: string,
  mimeType: string,
): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
