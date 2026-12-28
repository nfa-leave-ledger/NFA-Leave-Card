import type { ComputedLeaveRow, Employee } from '../types/leave';
import {
  formatLeaveBalance,
  getLeaveRowDisplayValues,
  summarizeLeaveCardTotals,
  type LeaveCardTotals,
} from '../utils/leaveCalculator';
import {
  splitIntoLeaveCardSheets,
  type LeaveCardSheetData,
} from '../utils/leaveCardSheets';
import type { PrintFontSize } from '../utils/printOptions';
import { NfaLogo } from './NfaLogo';

interface OfficialLeaveCardSheetProps {
  employee: Employee;
  rows: ComputedLeaveRow[];
  ariaLabel?: string;
  minRows?: number;
  monochrome?: boolean;
  showYearHighlights?: boolean;
  fontSize?: PrintFontSize;
  showPrintFooter?: boolean;
  landscape?: boolean;
  scale?: number;
}

const DEFAULT_MIN_FORM_ROWS = 30;

export function OfficialLeaveCardSheet({
  employee,
  rows,
  ariaLabel = 'Official NFA Employee Leave Card',
  minRows = DEFAULT_MIN_FORM_ROWS,
  monochrome = false,
  showYearHighlights = true,
  fontSize = 'standard',
  showPrintFooter = true,
  landscape = false,
  scale = 100,
}: OfficialLeaveCardSheetProps) {
  const sheets = splitIntoLeaveCardSheets(employee, rows);
  const overallTotals =
    rows.length > 0
      ? summarizeLeaveCardTotals(employee.initialVlBalance, employee.initialSlBalance, rows)
      : null;

  if (sheets.length === 1) {
    return (
      <SingleLeaveCardSheet
        employee={employee}
        sheet={sheets[0]}
        ariaLabel={ariaLabel}
        minRows={minRows}
        monochrome={monochrome}
        showYearHighlights={showYearHighlights}
        fontSize={fontSize}
        showPrintFooter={showPrintFooter}
        landscape={landscape}
        scale={scale}
        totals={overallTotals}
      />
    );
  }

  return (
    <div className="space-y-6 print:space-y-0" data-testid="multi-leave-card-sheets">
      {sheets.map((sheet, idx) => (
        <div
          key={`card-sheet-${idx}`}
          className={idx > 0 ? 'print:break-before-page' : ''}
        >
          <p
            data-testid={`leave-card-sheet-label-${idx + 1}`}
            className={`no-print mx-auto mb-1.5 flex items-center justify-between text-[11px] font-medium text-slate-600 px-1 ${
              landscape ? 'max-w-[1040px]' : 'max-w-[840px]'
            }`}
          >
            <span>
              Card {idx + 1} of {sheets.length}
              {sheet.cardNumber ? ` (Card No. ${sheet.cardNumber})` : ''}
            </span>
            <span className="text-slate-500">
              {[sheet.name, sheet.position, sheet.civilStatus].filter(Boolean).join(' · ')}
            </span>
          </p>
          <SingleLeaveCardSheet
            employee={employee}
            sheet={sheet}
            ariaLabel={`${ariaLabel} — Card ${idx + 1} of ${sheets.length}`}
            minRows={minRows}
            monochrome={monochrome}
            showYearHighlights={showYearHighlights}
            fontSize={fontSize}
            showPrintFooter={showPrintFooter}
            landscape={landscape}
            scale={scale}
            totals={idx === sheets.length - 1 ? overallTotals : null}
          />
        </div>
      ))}
    </div>
  );
}

interface SingleLeaveCardSheetProps {
  employee: Employee;
  sheet: LeaveCardSheetData;
  ariaLabel: string;
  minRows: number;
  monochrome: boolean;
  showYearHighlights: boolean;
  fontSize: PrintFontSize;
  showPrintFooter: boolean;
  landscape: boolean;
  scale: number;
  totals: LeaveCardTotals | null;
}

function SingleLeaveCardSheet({
  employee,
  sheet,
  ariaLabel,
  minRows,
  monochrome,
  showYearHighlights,
  fontSize,
  showPrintFooter,
  landscape,
  scale,
  totals,
}: SingleLeaveCardSheetProps) {
  const { openingYear } = sheet;
  let lastYear: string | null = openingYear || null;

  const renderedRows: Array<
    | { type: 'year'; key: string; year: string }
    | { type: 'entry'; key: string; row: ComputedLeaveRow }
  > = [];

  for (const row of sheet.rows) {
    if (row.year && row.year !== lastYear) {
      renderedRows.push({
        type: 'year',
        key: `year-${row.year}-${row.id}`,
        year: row.year,
      });
      lastYear = row.year;
    }
    renderedRows.push({
      type: 'entry',
      key: row.id,
      row,
    });
  }

  const blankRowCount = Math.max(0, minRows - (1 + renderedRows.length));

  const tableTextClass =
    fontSize === 'compact'
      ? 'text-[9.5px]'
      : fontSize === 'large'
        ? 'text-[11.5px]'
        : 'text-[10.5px]';

  const rowHeightClass =
    fontSize === 'compact'
      ? 'h-[19px]'
      : fontSize === 'large'
        ? 'h-[24px]'
        : 'h-[22px]';

  const openingYearHighlightClass =
    openingYear && showYearHighlights && !monochrome
      ? 'bg-amber-100/80 text-amber-950'
      : '';

  const transitionYearHighlightClass =
    showYearHighlights && !monochrome
      ? 'bg-emerald-100/80 text-emerald-950'
      : 'bg-slate-100/60 text-slate-900';

  const zoomRatio = scale !== 100 ? scale / 100 : undefined;

  const openingVlDisplay =
    sheet.openingVlBalanceText ??
    (sheet.initialVlBalance > 0 ? formatLeaveBalance(sheet.initialVlBalance) : '');
  const openingSlDisplay =
    sheet.openingSlBalanceText ??
    (sheet.initialSlBalance > 0 ? formatLeaveBalance(sheet.initialSlBalance) : '');

  return (
    <article
      aria-label={ariaLabel}
      data-testid={`official-leave-card-sheet-${sheet.sheetIndex + 1}`}
      className={`print-page-sheet bg-white border border-slate-300 shadow-sm mx-auto p-4 sm:p-6 text-slate-900 print:border-0 print:shadow-none print:max-w-none print:mx-0 print:w-full ${
        landscape ? 'max-w-[1040px]' : 'max-w-[840px]'
      } ${monochrome ? 'grayscale' : ''}`}
    >
      <div style={zoomRatio ? { zoom: zoomRatio } : undefined}>
      {/* Centered Official NFA Header matching physical form */}
      <header className="relative flex items-center justify-center py-1 mb-4">
        <div className="flex items-center gap-3.5">
          <NfaLogo className="w-12 h-12" />
          <div className="text-center leading-tight">
            <p className="text-sm sm:text-base font-bold tracking-wider uppercase text-slate-800">
              National Food Authority
            </p>
            <h3 className="text-base sm:text-lg font-bold tracking-wide uppercase text-slate-900 mt-0.5">
              Employee&apos;s Leave Card
            </h3>
          </div>
        </div>

        {sheet.cardNumber && (
          <span
            aria-label="Card number"
            className="absolute right-2 sm:right-4 top-1 text-lg sm:text-xl font-mono font-bold tabular-nums text-slate-900"
          >
            {sheet.cardNumber}
          </span>
        )}
      </header>

      {/* 2x3 Inline Fill-in-the-Blank Metadata Lines */}
      <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1.2fr)_minmax(0,0.95fr)_minmax(0,1.35fr)] print:grid-cols-[minmax(0,1.2fr)_minmax(0,0.95fr)_minmax(0,1.35fr)] gap-x-3 gap-y-1.5 mb-1.5 text-[11px]">
        <div className="flex items-baseline gap-1.5 min-w-0">
          <span className="text-slate-800 shrink-0">Name</span>
          <span className="flex-1 border-b border-slate-700 px-1.5 pb-0.5 font-semibold text-slate-900 whitespace-normal break-words leading-tight min-h-[16px]">
            {sheet.name}
          </span>
        </div>
        <div className="flex items-baseline gap-1.5 min-w-0">
          <span className="text-slate-800 shrink-0">Employment Status</span>
          <span className="flex-1 border-b border-slate-700 px-1.5 pb-0.5 font-semibold text-slate-900 whitespace-normal break-words leading-tight min-h-[16px]">
            {employee.employmentStatus}
          </span>
        </div>
        <div className="flex items-baseline gap-1.5 min-w-0">
          <span className="text-slate-800 shrink-0">Entrance to Duty</span>
          <span className="flex-1 border-b border-slate-700 px-1.5 pb-0.5 font-semibold text-slate-900 whitespace-normal break-words leading-tight min-h-[16px]">
            {employee.entranceToDuty}
          </span>
        </div>

        <div className="flex items-baseline gap-1.5 min-w-0">
          <span className="text-slate-800 shrink-0">Position</span>
          <span className="flex-1 border-b border-slate-700 px-1.5 pb-0.5 font-semibold text-slate-900 whitespace-normal break-words leading-tight min-h-[16px]">
            {sheet.position}
          </span>
        </div>
        <div className="flex items-baseline gap-1.5 min-w-0">
          <span className="text-slate-800 shrink-0">Civil Status</span>
          <span className="flex-1 border-b border-slate-700 px-1.5 pb-0.5 font-semibold text-slate-900 whitespace-normal break-words leading-tight min-h-[16px]">
            {sheet.civilStatus}
          </span>
        </div>
        <div className="flex items-baseline gap-1.5 min-w-0">
          <span className="text-slate-800 shrink-0">Directorate/Office</span>
          <span className="flex-1 border-b border-slate-700 px-1.5 pb-0.5 font-semibold text-slate-900 whitespace-normal break-words leading-tight min-h-[16px]">
            {employee.directorateOffice}
          </span>
        </div>
        {(sheet.previousNames || sheet.previousPositions || sheet.previousCivilStatuses) && (
          <p className="col-span-full text-[9px] text-slate-600 leading-tight">
            {[
              sheet.previousNames ? `Former Name(s): ${sheet.previousNames}` : '',
              sheet.previousPositions ? `Previous Position(s): ${sheet.previousPositions}` : '',
              sheet.previousCivilStatuses
                ? `Previous Civil Status: ${sheet.previousCivilStatuses}`
                : '',
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
        )}
      </div>

      {/* Official 12-Column NFA Leave Card Grid */}
      <div className="overflow-x-auto print:overflow-visible">
        <table
          className={`w-full min-w-[560px] md:min-w-0 print:min-w-0 border-collapse ${tableTextClass} border-x border-slate-900 border-t-2 border-b-2 table-fixed`}
        >
          <colgroup>
            <col className="w-[8.5%]" />
            <col className="w-[22.5%]" />
            <col className="w-[6.5%]" />
            <col className="w-[7.5%]" />
            <col className="w-[7.5%]" />
            <col className="w-[7%]" />
            <col className="w-[6%]" />
            <col className="w-[6.5%]" />
            <col className="w-[7.5%]" />
            <col className="w-[7.5%]" />
            <col className="w-[7%]" />
            <col className="w-[6%]" />
          </colgroup>
          <thead>
            <tr className="bg-white text-slate-900">
              <th
                rowSpan={2}
                className="border border-slate-700 px-1 py-1.5 font-bold uppercase text-center text-[10px]"
              >
                PERIOD
              </th>
              <th
                rowSpan={2}
                className="border border-slate-700 px-1 py-1.5 font-bold uppercase text-center text-[10px]"
              >
                PARTICULARS
              </th>
              <th
                colSpan={5}
                className="border border-slate-700 px-1 py-1 font-bold uppercase text-center text-[10px] tracking-wide"
              >
                VACATION LEAVE
              </th>
              <th
                colSpan={5}
                className="border border-slate-700 px-1 py-1 font-bold uppercase text-center text-[10px] tracking-wide"
              >
                SICK LEAVE
              </th>
            </tr>
            <tr className="bg-white text-slate-800 text-[8.5px] leading-tight">
              <th className="border border-slate-700 px-0.5 py-1 font-bold text-center">EARNED</th>
              <th className="border border-slate-700 px-0.5 py-1 font-medium text-center">
                Absence<br />Undertime<br />W/Pay
              </th>
              <th className="border border-slate-700 px-0.5 py-1 font-bold text-center">BALANCE</th>
              <th className="border border-slate-700 px-0.5 py-1 font-medium text-center">
                Absence<br />Undertime<br />W/O Pay
              </th>
              <th className="border border-slate-700 px-0.5 py-1 font-medium text-center">
                REMARKS
              </th>

              <th className="border border-slate-700 px-0.5 py-1 font-bold text-center">EARNED</th>
              <th className="border border-slate-700 px-0.5 py-1 font-medium text-center">
                Absence<br />Undertime<br />W/Pay
              </th>
              <th className="border border-slate-700 px-0.5 py-1 font-bold text-center">BALANCE</th>
              <th className="border border-slate-700 px-0.5 py-1 font-medium text-center">
                Absence<br />Undertime<br />W/O Pay
              </th>
              <th className="border border-slate-700 px-0.5 py-1 font-medium text-center">
                REMARKS
              </th>
            </tr>
          </thead>
          <tbody>
            {/* Row 1: BAL. BROUGHT FORWARD with starting year */}
            <tr className={rowHeightClass}>
              <td
                className={`border border-slate-700 px-1 py-0.5 text-center font-mono font-bold tabular-nums ${openingYearHighlightClass}`}
              >
                {openingYear}
              </td>
              <td className="border border-slate-700 px-1.5 py-0.5 text-center font-bold text-[9.5px] tracking-tight">
                BAL. BROUGHT FORWARD:
              </td>
              <td className="border border-slate-700 px-1 py-0.5" />
              <td className="border border-slate-700 px-1 py-0.5" />
              <td className="border border-slate-700 px-1 py-0.5 text-center font-mono font-bold tabular-nums">
                {openingVlDisplay}
              </td>
              <td className="border border-slate-700 px-1 py-0.5" />
              <td className="border border-slate-700 px-1 py-0.5" />
              <td className="border border-slate-700 px-1 py-0.5" />
              <td className="border border-slate-700 px-1 py-0.5" />
              <td className="border border-slate-700 px-1 py-0.5 text-center font-mono font-bold tabular-nums">
                {openingSlDisplay}
              </td>
              <td className="border border-slate-700 px-1 py-0.5" />
              <td className="border border-slate-700 px-1 py-0.5" />
            </tr>

            {renderedRows.map((item) =>
              item.type === 'year' ? (
                <tr key={item.key} className={rowHeightClass}>
                  <td
                    className={`border border-slate-700 px-1 py-0.5 text-center font-mono font-bold tabular-nums ${transitionYearHighlightClass}`}
                  >
                    {item.year}
                  </td>
                  <td className="border border-slate-700 px-1 py-0.5" />
                  <td className="border border-slate-700 px-1 py-0.5" />
                  <td className="border border-slate-700 px-1 py-0.5" />
                  <td className="border border-slate-700 px-1 py-0.5" />
                  <td className="border border-slate-700 px-1 py-0.5" />
                  <td className="border border-slate-700 px-1 py-0.5" />
                  <td className="border border-slate-700 px-1 py-0.5" />
                  <td className="border border-slate-700 px-1 py-0.5" />
                  <td className="border border-slate-700 px-1 py-0.5" />
                  <td className="border border-slate-700 px-1 py-0.5" />
                  <td className="border border-slate-700 px-1 py-0.5" />
                </tr>
              ) : (() => {
                const display = getLeaveRowDisplayValues(item.row);
                const kindClass =
                  item.row.rowKind === 'brought_forward'
                    ? 'bg-slate-100/70 font-semibold'
                    : item.row.rowKind === 'subtotal'
                      ? 'bg-slate-50 font-semibold italic'
                      : item.row.rowKind === 'note'
                        ? 'italic text-slate-700'
                        : '';
                return (
                  <tr key={item.key} className={`${rowHeightClass} ${kindClass}`}>
                    <td className="border border-slate-700 px-1 py-0.5 text-center font-mono tabular-nums break-words leading-tight">
                      {item.row.period}
                    </td>
                    <td className="border border-slate-700 px-1.5 py-0.5 text-left break-words leading-tight">
                      {item.row.particulars}
                    </td>
                    <td className="border border-slate-700 px-1 py-0.5 text-center font-mono tabular-nums break-words leading-tight">
                      {display.vlEarned}
                    </td>
                    <td className="border border-slate-700 px-1 py-0.5 text-center font-mono tabular-nums break-words leading-tight">
                      {display.vlDeduction}
                    </td>
                    <td className="border border-slate-700 px-1 py-0.5 text-center font-mono font-bold tabular-nums break-words leading-tight">
                      {display.vlBalance}
                    </td>
                    <td className="border border-slate-700 px-1 py-0.5 text-center font-mono tabular-nums break-words leading-tight">
                      {display.vlWopay}
                    </td>
                    <td className="border border-slate-700 px-1 py-0.5 text-left break-words leading-tight">
                      {display.vlRemarks}
                    </td>
                    <td className="border border-slate-700 px-1 py-0.5 text-center font-mono tabular-nums break-words leading-tight">
                      {display.slEarned}
                    </td>
                    <td className="border border-slate-700 px-1 py-0.5 text-center font-mono tabular-nums break-words leading-tight">
                      {display.slDeduction}
                    </td>
                    <td className="border border-slate-700 px-1 py-0.5 text-center font-mono font-bold tabular-nums break-words leading-tight">
                      {display.slBalance}
                    </td>
                    <td className="border border-slate-700 px-1 py-0.5 text-center font-mono tabular-nums break-words leading-tight">
                      {display.slWopay}
                    </td>
                    <td className="border border-slate-700 px-1 py-0.5 text-left break-words leading-tight">
                      {display.slRemarks}
                    </td>
                  </tr>
                );
              })(),
            )}

            {Array.from({ length: blankRowCount }).map((_, idx) => (
              <tr key={`blank-${idx}`} className={rowHeightClass}>
                <td className="border border-slate-700 px-1 py-0.5">&nbsp;</td>
                <td className="border border-slate-700 px-1 py-0.5" />
                <td className="border border-slate-700 px-1 py-0.5" />
                <td className="border border-slate-700 px-1 py-0.5" />
                <td className="border border-slate-700 px-1 py-0.5" />
                <td className="border border-slate-700 px-1 py-0.5" />
                <td className="border border-slate-700 px-1 py-0.5" />
                <td className="border border-slate-700 px-1 py-0.5" />
                <td className="border border-slate-700 px-1 py-0.5" />
                <td className="border border-slate-700 px-1 py-0.5" />
                <td className="border border-slate-700 px-1 py-0.5" />
                <td className="border border-slate-700 px-1 py-0.5" />
              </tr>
            ))}
          </tbody>
          {totals && (
            <tfoot>
              <tr
                data-testid="official-card-totals-row"
                className={`${rowHeightClass} font-bold ${monochrome ? 'bg-white' : 'bg-slate-100'}`}
              >
                <td className="border border-slate-700 px-1 py-0.5" />
                <td className="border border-slate-700 px-1.5 py-0.5 text-center font-bold tracking-wide">
                  TOTAL
                </td>
                <td className="border border-slate-700 px-1 py-0.5 text-center font-mono tabular-nums">
                  {formatLeaveBalance(totals.totalVlEarned)}
                </td>
                <td className="border border-slate-700 px-1 py-0.5 text-center font-mono tabular-nums">
                  {formatLeaveBalance(totals.totalVlDeduction)}
                </td>
                <td className="border border-slate-700 px-1 py-0.5 text-center font-mono tabular-nums">
                  {formatLeaveBalance(totals.endingVlBalance)}
                </td>
                <td className="border border-slate-700 px-1 py-0.5 text-center font-mono tabular-nums">
                  {totals.totalVlWopay > 0 ? formatLeaveBalance(totals.totalVlWopay) : ''}
                </td>
                <td className="border border-slate-700 px-1 py-0.5" />
                <td className="border border-slate-700 px-1 py-0.5 text-center font-mono tabular-nums">
                  {formatLeaveBalance(totals.totalSlEarned)}
                </td>
                <td className="border border-slate-700 px-1 py-0.5 text-center font-mono tabular-nums">
                  {formatLeaveBalance(totals.totalSlDeduction)}
                </td>
                <td className="border border-slate-700 px-1 py-0.5 text-center font-mono tabular-nums">
                  {formatLeaveBalance(totals.endingSlBalance)}
                </td>
                <td className="border border-slate-700 px-1 py-0.5 text-center font-mono tabular-nums">
                  {totals.totalSlWopay > 0 ? formatLeaveBalance(totals.totalSlWopay) : ''}
                </td>
                <td className="border border-slate-700 px-1 py-0.5" />
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      {showPrintFooter && (
        <footer
          data-testid="leave-card-print-footer"
          className="mt-2.5 flex items-center justify-between text-[9.5px] text-slate-600"
        >
          <span>
            National Food Authority &mdash; Employee&apos;s Leave Card
            {sheet.totalSheets > 1 ? ` (Card ${sheet.sheetIndex + 1} of ${sheet.totalSheets})` : ''}
          </span>
        </footer>
      )}
      </div>
    </article>
  );
}
