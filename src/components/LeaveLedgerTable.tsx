import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Check, Pencil, Trash2, X } from 'lucide-react';
import type {
  CivilStatusHistoryEntry,
  ComputedLeaveRow,
  LeaveEntry,
  LeaveRowKind,
  NameHistoryEntry,
  PositionHistoryEntry,
} from '../types/leave';
import {
  getCivilStatusTransitionsByYear,
  type CivilStatusTransition,
} from '../utils/civilStatusHistory';
import {
  formatLeaveBalance,
  formatLeaveDelta,
  getLeaveRowDisplayValues,
  parseLeaveInput,
  parseSignedLeaveBalance,
  previewNextBalance,
  summarizeLeaveCardTotals,
} from '../utils/leaveCalculator';
import {
  getNameTransitionsByYear,
  type NameTransition,
} from '../utils/nameHistory';
import {
  extractPositionHistoryYear,
  getPositionTransitionsByYear,
  type PositionTransition,
} from '../utils/positionHistory';

interface LeaveLedgerTableProps {
  initialVlBalance: number;
  initialSlBalance: number;
  rows: ComputedLeaveRow[];
  currentName?: string;
  nameHistory?: NameHistoryEntry[];
  currentPosition?: string;
  positionHistory?: PositionHistoryEntry[];
  currentCivilStatus?: string;
  civilStatusHistory?: CivilStatusHistoryEntry[];
  readOnly?: boolean;
  onUpdateEntry: (id: string, updated: Omit<LeaveEntry, 'id' | 'createdAt'>) => void;
  onDeleteEntry: (id: string) => void;
}

interface EditDraft {
  year: string;
  period: string;
  particulars: string;
  vlEarned: string;
  vlDeduction: string;
  vlBalance: string;
  vlWopay: string;
  vlRemarks: string;
  slEarned: string;
  slDeduction: string;
  slBalance: string;
  slWopay: string;
  slRemarks: string;
  rowKind?: LeaveRowKind;
  isScannedLiteral?: boolean;
}

export function LeaveLedgerTable({
  initialVlBalance,
  initialSlBalance,
  rows,
  currentName = '',
  nameHistory,
  currentPosition = '',
  positionHistory,
  currentCivilStatus = '',
  civilStatusHistory,
  readOnly = false,
  onUpdateEntry,
  onDeleteEntry,
}: LeaveLedgerTableProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<EditDraft | null>(null);
  const [pendingDeleteRow, setPendingDeleteRow] = useState<ComputedLeaveRow | null>(null);

  const nameTransitionsByYear = useMemo(
    () => getNameTransitionsByYear(currentName, nameHistory),
    [currentName, nameHistory],
  );
  const transitionsByYear = useMemo(
    () => getPositionTransitionsByYear(currentPosition, positionHistory),
    [currentPosition, positionHistory],
  );
  const civilStatusTransitionsByYear = useMemo(
    () => getCivilStatusTransitionsByYear(currentCivilStatus, civilStatusHistory),
    [currentCivilStatus, civilStatusHistory],
  );
  const totals = useMemo(
    () => summarizeLeaveCardTotals(initialVlBalance, initialSlBalance, rows),
    [initialVlBalance, initialSlBalance, rows],
  );

  useEffect(() => {
    if (!pendingDeleteRow) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPendingDeleteRow(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [pendingDeleteRow]);

  const startEdit = (row: ComputedLeaveRow) => {
    const display = getLeaveRowDisplayValues(row);
    setEditingId(row.id);
    setDraft({
      year: row.year,
      period: row.period,
      particulars: row.particulars,
      vlEarned: row.isScannedLiteral ? display.vlEarned : String(row.vl.earned),
      vlDeduction: row.isScannedLiteral ? display.vlDeduction : String(row.vl.deduction),
      vlBalance: row.isScannedLiteral ? display.vlBalance : formatLeaveBalance(row.vlBalance),
      vlWopay: display.vlWopay,
      vlRemarks: display.vlRemarks,
      slEarned: row.isScannedLiteral ? display.slEarned : String(row.sl.earned),
      slDeduction: row.isScannedLiteral ? display.slDeduction : String(row.sl.deduction),
      slBalance: row.isScannedLiteral ? display.slBalance : formatLeaveBalance(row.slBalance),
      slWopay: display.slWopay,
      slRemarks: display.slRemarks,
      rowKind: row.rowKind,
      isScannedLiteral: row.isScannedLiteral,
    });
  };

  const cancelEdit = () => {
    setEditingId(null);
    setDraft(null);
  };

  const saveEdit = (row: ComputedLeaveRow) => {
    if (!draft) return;

    const isLiteral = Boolean(draft.isScannedLiteral);
    const vlEarnedText = draft.vlEarned.trim();
    const vlDeductionText = draft.vlDeduction.trim();
    const slEarnedText = draft.slEarned.trim();
    const slDeductionText = draft.slDeduction.trim();
    const isVlParen = /^\(\s*\d*(?:\.\d+)?\s*\)$/.test(vlDeductionText);
    const isSlParen = /^\(\s*\d*(?:\.\d+)?\s*\)$/.test(slDeductionText);
    const isNonEntryKind = Boolean(draft.rowKind && draft.rowKind !== 'entry');

    const payload: Omit<LeaveEntry, 'id' | 'createdAt'> = {
      year: draft.year.trim().slice(0, 10),
      period: draft.period.trim().slice(0, 40),
      particulars: draft.particulars.trim().slice(0, 300),
      vl: {
        earned: isNonEntryKind ? 0 : Math.max(0, parseLeaveInput(vlEarnedText)),
        deduction: isNonEntryKind || isVlParen ? 0 : Math.max(0, parseLeaveInput(vlDeductionText)),
      },
      sl: {
        earned: isNonEntryKind ? 0 : Math.max(0, parseLeaveInput(slEarnedText)),
        deduction: isNonEntryKind || isSlParen ? 0 : Math.max(0, parseLeaveInput(slDeductionText)),
      },
    };

    const vlWopay = draft.vlWopay.trim().slice(0, 40);
    const vlRemarks = draft.vlRemarks.trim().slice(0, 200);
    const slWopay = draft.slWopay.trim().slice(0, 40);
    const slRemarks = draft.slRemarks.trim().slice(0, 200);

    if (vlWopay || row.vlWopay !== undefined) payload.vlWopay = vlWopay;
    if (vlRemarks || row.vlRemarks !== undefined) payload.vlRemarks = vlRemarks;
    if (slWopay || row.slWopay !== undefined) payload.slWopay = slWopay;
    if (slRemarks || row.slRemarks !== undefined) payload.slRemarks = slRemarks;

    if (isLiteral) {
      payload.isScannedLiteral = true;
      if (draft.rowKind) payload.rowKind = draft.rowKind;
      payload.vlEarnedText = vlEarnedText.slice(0, 30);
      payload.vlDeductionText = vlDeductionText.slice(0, 30);
      payload.vlBalanceText = draft.vlBalance.trim().slice(0, 40);
      payload.slEarnedText = slEarnedText.slice(0, 30);
      payload.slDeductionText = slDeductionText.slice(0, 30);
      payload.slBalanceText = draft.slBalance.trim().slice(0, 40);
    } else if (draft.rowKind) {
      payload.rowKind = draft.rowKind;
    }

    onUpdateEntry(row.id, payload);
    setEditingId(null);
    setDraft(null);
  };

  let lastRenderedYear: string | null = null;

  return (
    <section
      aria-label="Employee Leave Card Ledger"
      className="w-full min-w-0 bg-white border border-slate-200 rounded-lg overflow-hidden"
    >
      <div className="w-full min-w-0 overflow-x-auto">
        <table className="w-full border-collapse text-xs">
          <thead>
            {/* Group Header Row matching NFA Leave Card */}
            <tr className="bg-slate-100 text-slate-900 border-b border-slate-300">
              <th
                rowSpan={2}
                scope="col"
                className="px-3 py-2.5 text-left font-bold tracking-wide uppercase border-r border-slate-300 w-20"
              >
                PERIOD
              </th>
              <th
                rowSpan={2}
                scope="col"
                className="px-3 py-2.5 text-left font-bold tracking-wide uppercase border-r border-slate-300 min-w-[140px]"
              >
                PARTICULARS
              </th>
              <th
                colSpan={5}
                scope="colgroup"
                className="px-2 py-2 text-center font-bold tracking-wider uppercase border-r border-slate-300 bg-[#1E3A5F]/[0.06] text-[#1E3A5F]"
              >
                VACATION LEAVE
              </th>
              <th
                colSpan={5}
                scope="colgroup"
                className="px-2 py-2 text-center font-bold tracking-wider uppercase border-r border-slate-300 bg-emerald-700/[0.06] text-emerald-900"
              >
                SICK LEAVE
              </th>
              {!readOnly && (
                <th
                  rowSpan={2}
                  scope="col"
                  className="no-print px-2.5 py-2.5 text-center font-bold tracking-wide uppercase w-20"
                >
                  Actions
                </th>
              )}
            </tr>

            {/* Sub-column Header Row */}
            <tr className="bg-slate-50 text-slate-700 border-b-2 border-slate-300 text-[11px]">
              {/* Vacation Leave 5 sub-columns */}
              <th scope="col" className="px-2.5 py-2 text-right font-semibold border-r border-slate-200 w-16">
                EARNED
              </th>
              <th
                scope="col"
                className="px-2 py-2 text-right font-semibold border-r border-slate-200 leading-tight w-24"
                title="Deductions subtracted from Vacation Leave Balance"
              >
                Absence Undertime W/Pay
              </th>
              <th scope="col" className="px-2.5 py-2 text-right font-bold border-r border-slate-200 text-[#1E3A5F] w-20">
                BALANCE
              </th>
              <th
                scope="col"
                className="px-2 py-2 text-center font-semibold text-slate-700 border-r border-slate-200 leading-tight w-24"
              >
                Absence Undertime W/O Pay
              </th>
              <th
                scope="col"
                className="px-2 py-2 text-center font-semibold text-slate-700 border-r border-slate-300 w-24"
              >
                REMARKS
              </th>

              {/* Sick Leave 5 sub-columns */}
              <th scope="col" className="px-2.5 py-2 text-right font-semibold border-r border-slate-200 w-16">
                EARNED
              </th>
              <th
                scope="col"
                className="px-2 py-2 text-right font-semibold border-r border-slate-200 leading-tight w-24"
                title="Deductions subtracted from Sick Leave Balance"
              >
                Absence Undertime W/Pay
              </th>
              <th scope="col" className="px-2.5 py-2 text-right font-bold border-r border-slate-200 text-emerald-800 w-20">
                BALANCE
              </th>
              <th
                scope="col"
                className="px-2 py-2 text-center font-semibold text-slate-700 border-r border-slate-200 leading-tight w-24"
              >
                Absence Undertime W/O Pay
              </th>
              <th
                scope="col"
                className="px-2 py-2 text-center font-semibold text-slate-700 border-r border-slate-300 w-24"
              >
                REMARKS
              </th>
            </tr>
          </thead>

          <tbody className="divide-y divide-slate-200">
            {/* Balance Brought Forward Row */}
            <tr className="bg-slate-50/70 font-medium text-slate-700">
              <td className="px-3 py-2 font-mono tabular-nums border-r border-slate-200 text-slate-500">
                {rows.find((r) => r.year)?.year || '—'}
              </td>
              <td className="px-3 py-2 font-semibold tracking-wide border-r border-slate-300">
                BAL. BROUGHT FORWARD:
              </td>
              <td className="px-2.5 py-2 text-right font-mono tabular-nums border-r border-slate-200" />
              <td className="px-2 py-2 text-right font-mono tabular-nums border-r border-slate-200" />
              <td
                data-testid="opening-vl-balance"
                className="px-2.5 py-2 text-right font-mono font-semibold tabular-nums border-r border-slate-200 text-[#1E3A5F]"
              >
                {formatLeaveBalance(initialVlBalance)}
              </td>
              <td className="px-2 py-2 border-r border-slate-200 bg-slate-50/40" />
              <td className="px-2 py-2 border-r border-slate-300 bg-slate-50/40" />

              <td className="px-2.5 py-2 text-right font-mono tabular-nums border-r border-slate-200" />
              <td className="px-2 py-2 text-right font-mono tabular-nums border-r border-slate-200" />
              <td
                data-testid="opening-sl-balance"
                className="px-2.5 py-2 text-right font-mono font-semibold tabular-nums border-r border-slate-200 text-emerald-800"
              >
                {formatLeaveBalance(initialSlBalance)}
              </td>
              <td className="px-2 py-2 border-r border-slate-200 bg-slate-50/40" />
              <td className="px-2 py-2 border-r border-slate-300 bg-slate-50/40" />
              {!readOnly && <td className="no-print px-2 py-2" />}
            </tr>

            {rows.length === 0 ? (
              <tr>
                <td colSpan={readOnly ? 12 : 13} className="px-6 py-10 text-center text-sm text-slate-500">
                  {readOnly
                    ? 'No leave transactions have been recorded on your leave card yet.'
                    : 'No leave transactions logged yet. Use the form above to record the first entry with standard 1.25 credits or deductions.'}
                </td>
              </tr>
            ) : (
              rows.map((row) => {
                const showYearBanner = Boolean(row.year) && row.year !== lastRenderedYear;
                if (row.year) {
                  lastRenderedYear = row.year;
                }
                const isEditing = !readOnly && editingId === row.id && draft !== null;

                const editVlPreview = isEditing
                  ? previewNextBalance(
                      row.vlPreviousBalance,
                      parseLeaveInput(draft.vlEarned),
                      parseLeaveInput(draft.vlDeduction),
                    )
                  : row.vlBalance;

                const editSlPreview = isEditing
                  ? previewNextBalance(
                      row.slPreviousBalance,
                      parseLeaveInput(draft.slEarned),
                      parseLeaveInput(draft.slDeduction),
                    )
                  : row.slBalance;

                const normalizedBannerYear =
                  extractPositionHistoryYear(row.year) || row.year.trim();
                const yearNameTransitions = showYearBanner
                  ? (nameTransitionsByYear[normalizedBannerYear] ?? [])
                  : [];
                const yearTransitions = showYearBanner
                  ? (transitionsByYear[normalizedBannerYear] ?? [])
                  : [];
                const yearCivilStatusTransitions = showYearBanner
                  ? (civilStatusTransitionsByYear[normalizedBannerYear] ?? [])
                  : [];

                return (
                  <FragmentRow
                    key={row.id}
                    row={row}
                    readOnly={readOnly}
                    showYearBanner={showYearBanner}
                    yearNameTransitions={yearNameTransitions}
                    yearTransitions={yearTransitions}
                    yearCivilStatusTransitions={yearCivilStatusTransitions}
                    isEditing={isEditing}
                    draft={draft}
                    editVlPreview={editVlPreview}
                    editSlPreview={editSlPreview}
                    onDraftChange={setDraft}
                    onStartEdit={() => startEdit(row)}
                    onSaveEdit={() => saveEdit(row)}
                    onCancelEdit={cancelEdit}
                    onDelete={() => setPendingDeleteRow(row)}
                  />
                );
              })
            )}
          </tbody>
          {rows.length > 0 && (
            <tfoot>
              <tr
                data-testid="ledger-totals-row"
                className="bg-slate-100/90 border-t-2 border-slate-300 font-semibold text-slate-900"
              >
                <td className="px-3 py-2.5 font-mono tabular-nums text-slate-500 border-r border-slate-200 whitespace-nowrap" />
                <td
                  title={`${totals.entryCount} leave transaction${totals.entryCount === 1 ? '' : 's'}`}
                  className="px-3 py-2.5 font-bold tracking-wide uppercase border-r border-slate-300"
                >
                  TOTAL
                </td>
                <td
                  data-testid="total-vl-earned"
                  className="px-2.5 py-2.5 text-right font-mono font-bold tabular-nums border-r border-slate-200 whitespace-nowrap text-slate-900"
                >
                  {formatLeaveBalance(totals.totalVlEarned)}
                </td>
                <td
                  data-testid="total-vl-deduction"
                  className={`px-2 py-2.5 text-right font-mono font-bold tabular-nums border-r border-slate-200 whitespace-nowrap ${
                    totals.totalVlDeduction > 0 ? 'text-red-700' : 'text-slate-900'
                  }`}
                >
                  {formatLeaveBalance(totals.totalVlDeduction)}
                </td>
                <td
                  data-testid="total-vl-balance"
                  className={`px-2.5 py-2.5 text-right font-mono font-bold tabular-nums border-r border-slate-200 whitespace-nowrap ${
                    totals.endingVlBalance < 0 ? 'text-red-600' : 'text-[#1E3A5F]'
                  }`}
                >
                  {formatLeaveBalance(totals.endingVlBalance)}
                </td>
                <td
                  data-testid="total-vl-wopay"
                  className="px-2 py-2.5 text-center font-mono font-bold tabular-nums border-r border-slate-200 whitespace-nowrap text-slate-800"
                >
                  {totals.totalVlWopay > 0 ? formatLeaveBalance(totals.totalVlWopay) : ''}
                </td>
                <td className="px-2 py-2.5 border-r border-slate-300" />
                <td
                  data-testid="total-sl-earned"
                  className="px-2.5 py-2.5 text-right font-mono font-bold tabular-nums border-r border-slate-200 whitespace-nowrap text-slate-900"
                >
                  {formatLeaveBalance(totals.totalSlEarned)}
                </td>
                <td
                  data-testid="total-sl-deduction"
                  className={`px-2 py-2.5 text-right font-mono font-bold tabular-nums border-r border-slate-200 whitespace-nowrap ${
                    totals.totalSlDeduction > 0 ? 'text-red-700' : 'text-slate-900'
                  }`}
                >
                  {formatLeaveBalance(totals.totalSlDeduction)}
                </td>
                <td
                  data-testid="total-sl-balance"
                  className={`px-2.5 py-2.5 text-right font-mono font-bold tabular-nums border-r border-slate-200 whitespace-nowrap ${
                    totals.endingSlBalance < 0 ? 'text-red-600' : 'text-emerald-800'
                  }`}
                >
                  {formatLeaveBalance(totals.endingSlBalance)}
                </td>
                <td
                  data-testid="total-sl-wopay"
                  className="px-2 py-2.5 text-center font-mono font-bold tabular-nums border-r border-slate-200 whitespace-nowrap text-slate-800"
                >
                  {totals.totalSlWopay > 0 ? formatLeaveBalance(totals.totalSlWopay) : ''}
                </td>
                <td className="px-2 py-2.5 border-r border-slate-300" />
                {!readOnly && <td className="no-print px-2 py-2.5" />}
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      {pendingDeleteRow && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 no-print"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-entry-modal-title"
        >
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-lg shadow-xl overflow-hidden">
            <div className="flex items-start gap-3 px-6 py-4 border-b border-slate-200 bg-slate-50">
              <div className="p-2 bg-red-50 text-red-600 rounded-md shrink-0">
                <AlertTriangle className="w-5 h-5" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <h2 id="delete-entry-modal-title" className="text-base font-semibold text-slate-900">
                  Delete Leave Entry?
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  This will remove the selected row and automatically recalculate subsequent balances.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPendingDeleteRow(null)}
                aria-label="Close confirmation"
                className="p-1 text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 rounded-md transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="px-6 py-4 space-y-3 text-sm">
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-md space-y-1">
                <p className="font-medium text-slate-900">
                  {pendingDeleteRow.year && (
                    <span className="font-mono tabular-nums">{pendingDeleteRow.year}</span>
                  )}
                  {pendingDeleteRow.year && pendingDeleteRow.period && (
                    <span aria-hidden="true"> · </span>
                  )}
                  {pendingDeleteRow.period && (
                    <span className="font-mono tabular-nums">{pendingDeleteRow.period}</span>
                  )}
                  {pendingDeleteRow.particulars && (
                    <>
                      {(pendingDeleteRow.year || pendingDeleteRow.period) && (
                        <span aria-hidden="true"> — </span>
                      )}
                      <span>{pendingDeleteRow.particulars}</span>
                    </>
                  )}
                </p>
                <p className="text-xs font-mono tabular-nums text-slate-600">
                  VL Earned: {formatLeaveDelta(pendingDeleteRow.vl.earned) || '0'} · VL Ded:{' '}
                  {formatLeaveDelta(pendingDeleteRow.vl.deduction) || '0'} | SL Earned:{' '}
                  {formatLeaveDelta(pendingDeleteRow.sl.earned) || '0'} · SL Ded:{' '}
                  {formatLeaveDelta(pendingDeleteRow.sl.deduction) || '0'}
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-slate-200 bg-slate-50/60">
              <button
                type="button"
                onClick={() => setPendingDeleteRow(null)}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-100 hover:text-slate-900 hover:border-slate-400 transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const idToDelete = pendingDeleteRow.id;
                  setPendingDeleteRow(null);
                  if (editingId === idToDelete) {
                    setEditingId(null);
                    setDraft(null);
                  }
                  onDeleteEntry(idToDelete);
                }}
                className="px-4 py-2 text-xs font-medium text-white bg-red-600 rounded-md hover:bg-red-700 transition-colors cursor-pointer"
              >
                Confirm Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

interface FragmentRowProps {
  row: ComputedLeaveRow;
  readOnly: boolean;
  showYearBanner: boolean;
  yearNameTransitions: NameTransition[];
  yearTransitions: PositionTransition[];
  yearCivilStatusTransitions: CivilStatusTransition[];
  isEditing: boolean;
  draft: EditDraft | null;
  editVlPreview: number;
  editSlPreview: number;
  onDraftChange: (draft: EditDraft) => void;
  onStartEdit: () => void;
  onSaveEdit: () => void;
  onCancelEdit: () => void;
  onDelete: () => void;
}

function FragmentRow({
  row,
  readOnly,
  showYearBanner,
  yearNameTransitions,
  yearTransitions,
  yearCivilStatusTransitions,
  isEditing,
  draft,
  editVlPreview,
  editSlPreview,
  onDraftChange,
  onStartEdit,
  onSaveEdit,
  onCancelEdit,
  onDelete,
}: FragmentRowProps) {
  const display = getLeaveRowDisplayValues(row);
  const isLiteral = Boolean(row.isScannedLiteral);
  const parsedVlDisplay = isLiteral ? parseSignedLeaveBalance(display.vlBalance) : editVlPreview;
  const parsedSlDisplay = isLiteral ? parseSignedLeaveBalance(display.slBalance) : editSlPreview;

  const rowToneClass = isEditing
    ? 'bg-amber-50/50'
    : row.rowKind === 'brought_forward'
      ? 'bg-slate-100/80 font-semibold'
      : row.rowKind === 'subtotal'
        ? 'bg-slate-50 font-semibold border-t border-slate-300'
        : row.rowKind === 'note'
          ? 'bg-amber-50/30 italic text-slate-600'
          : 'hover:bg-slate-50/90';

  return (
    <>
      {showYearBanner && (
        <tr className="bg-emerald-50/70 border-y border-emerald-200/80">
          <td className="px-3 py-1 font-mono font-bold tabular-nums text-emerald-900 border-r border-slate-200">
            {row.year}
          </td>
          <td colSpan={11} className="px-3 py-1 text-[11px] font-medium text-emerald-800 border-r border-slate-300">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
              <span>Calendar Year {row.year}</span>
              {yearNameTransitions.map((transition, idx) => (
                <span
                  key={`name-${transition.year}-${idx}`}
                  data-testid={`name-transition-${transition.year}`}
                  className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#1E3A5F]"
                >
                  <span className="text-emerald-400" aria-hidden="true">
                    ·
                  </span>
                  <span>
                    Name changed: {transition.fromName} &rarr; {transition.toName}
                    {transition.effectiveDate && transition.effectiveDate !== transition.year
                      ? ` (${transition.effectiveDate})`
                      : ''}
                  </span>
                </span>
              ))}
              {yearTransitions.map((transition, idx) => (
                <span
                  key={`${transition.year}-${idx}`}
                  data-testid={`position-transition-${transition.year}`}
                  className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#1E3A5F]"
                >
                  <span className="text-emerald-400" aria-hidden="true">
                    ·
                  </span>
                  <span>
                    Position changed: {transition.fromPosition} &rarr; {transition.toPosition}
                    {transition.effectiveDate && transition.effectiveDate !== transition.year
                      ? ` (${transition.effectiveDate})`
                      : ''}
                  </span>
                </span>
              ))}
              {yearCivilStatusTransitions.map((transition, idx) => (
                <span
                  key={`civil-${transition.year}-${idx}`}
                  data-testid={`civil-status-transition-${transition.year}`}
                  className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#1E3A5F]"
                >
                  <span className="text-emerald-400" aria-hidden="true">
                    ·
                  </span>
                  <span>
                    Civil Status changed: {transition.fromCivilStatus} &rarr;{' '}
                    {transition.toCivilStatus}
                    {transition.effectiveDate && transition.effectiveDate !== transition.year
                      ? ` (${transition.effectiveDate})`
                      : ''}
                  </span>
                </span>
              ))}
            </div>
          </td>
          {!readOnly && <td className="no-print px-2 py-1" />}
        </tr>
      )}

      <tr
        data-testid={`ledger-row-${row.id}`}
        data-row-kind={row.rowKind ?? 'entry'}
        className={`transition-colors ${rowToneClass}`}
      >
        {/* PERIOD */}
        <td className="px-3 py-2 font-mono tabular-nums text-slate-800 border-r border-slate-200 whitespace-nowrap">
          {isEditing && draft ? (
            <input
              type="text"
              aria-label="Edit period"
              value={draft.period}
              onChange={(e) => onDraftChange({ ...draft, period: e.target.value })}
              className="w-20 px-1.5 py-1 text-xs font-mono border border-slate-300 rounded bg-white"
            />
          ) : (
            row.period
          )}
        </td>

        {/* PARTICULARS */}
        <td className="px-3 py-2 text-slate-800 border-r border-slate-300">
          {isEditing && draft ? (
            <input
              type="text"
              aria-label="Edit particulars"
              value={draft.particulars}
              onChange={(e) => onDraftChange({ ...draft, particulars: e.target.value })}
              className="w-full min-w-[110px] px-1.5 py-1 text-xs border border-slate-300 rounded bg-white"
            />
          ) : (
            row.particulars || (!isLiteral ? <span className="text-slate-300">—</span> : '')
          )}
        </td>

        {/* VACATION LEAVE: EARNED */}
        <td className="px-2.5 py-2 text-right font-mono tabular-nums text-slate-800 border-r border-slate-200 whitespace-nowrap">
          {isEditing && draft ? (
            <input
              type={draft.isScannedLiteral ? 'text' : 'number'}
              step={draft.isScannedLiteral ? undefined : '0.001'}
              min={draft.isScannedLiteral ? undefined : '0'}
              aria-label="Edit Vacation Leave Earned"
              value={draft.vlEarned}
              onChange={(e) => onDraftChange({ ...draft, vlEarned: e.target.value })}
              className="w-16 px-1.5 py-1 text-xs text-right font-mono border border-slate-300 rounded bg-white"
            />
          ) : (
            display.vlEarned
          )}
        </td>

        {/* VACATION LEAVE: ABSENCE UNDERTIME W/PAY */}
        <td
          className={`px-2 py-2 text-right font-mono tabular-nums border-r border-slate-200 whitespace-nowrap ${
            row.vl.deduction > 0 ? 'text-red-700' : 'text-slate-700'
          }`}
        >
          {isEditing && draft ? (
            <input
              type={draft.isScannedLiteral ? 'text' : 'number'}
              step={draft.isScannedLiteral ? undefined : '0.001'}
              min={draft.isScannedLiteral ? undefined : '0'}
              aria-label="Edit Vacation Leave Deduction"
              value={draft.vlDeduction}
              onChange={(e) => onDraftChange({ ...draft, vlDeduction: e.target.value })}
              className="w-16 px-1.5 py-1 text-xs text-right font-mono border border-slate-300 rounded bg-white"
            />
          ) : (
            display.vlDeduction
          )}
        </td>

        {/* VACATION LEAVE: BALANCE */}
        <td
          data-testid="row-vl-balance"
          className={`px-2.5 py-2 text-right font-mono font-semibold tabular-nums border-r border-slate-200 whitespace-nowrap ${
            parsedVlDisplay !== null && parsedVlDisplay < 0 ? 'text-red-600' : 'text-[#1E3A5F]'
          }`}
        >
          {isEditing && draft && draft.isScannedLiteral ? (
            <input
              type="text"
              aria-label="Edit Vacation Leave Balance"
              value={draft.vlBalance}
              onChange={(e) => onDraftChange({ ...draft, vlBalance: e.target.value })}
              className="w-20 px-1.5 py-1 text-xs text-right font-mono border border-slate-300 rounded bg-white"
            />
          ) : (
            display.vlBalance
          )}
        </td>

        {/* VACATION LEAVE: W/O PAY */}
        <td
          data-testid="row-vl-wopay"
          className="px-2 py-2 text-center font-mono tabular-nums text-slate-700 border-r border-slate-200"
        >
          {isEditing && draft ? (
            <input
              type="text"
              aria-label="Edit Vacation Leave W/O Pay"
              value={draft.vlWopay}
              onChange={(e) => onDraftChange({ ...draft, vlWopay: e.target.value })}
              className="w-16 px-1.5 py-1 text-xs font-mono border border-slate-300 rounded bg-white"
            />
          ) : (
            display.vlWopay
          )}
        </td>

        {/* VACATION LEAVE: REMARKS */}
        <td
          data-testid="row-vl-remarks"
          className="px-2 py-2 text-left text-slate-700 border-r border-slate-300"
        >
          {isEditing && draft ? (
            <input
              type="text"
              aria-label="Edit Vacation Leave Remarks"
              value={draft.vlRemarks}
              onChange={(e) => onDraftChange({ ...draft, vlRemarks: e.target.value })}
              className="w-full min-w-[80px] px-1.5 py-1 text-xs border border-slate-300 rounded bg-white"
            />
          ) : (
            display.vlRemarks
          )}
        </td>

        {/* SICK LEAVE: EARNED */}
        <td className="px-2.5 py-2 text-right font-mono tabular-nums text-slate-800 border-r border-slate-200 whitespace-nowrap">
          {isEditing && draft ? (
            <input
              type={draft.isScannedLiteral ? 'text' : 'number'}
              step={draft.isScannedLiteral ? undefined : '0.001'}
              min={draft.isScannedLiteral ? undefined : '0'}
              aria-label="Edit Sick Leave Earned"
              value={draft.slEarned}
              onChange={(e) => onDraftChange({ ...draft, slEarned: e.target.value })}
              className="w-16 px-1.5 py-1 text-xs text-right font-mono border border-slate-300 rounded bg-white"
            />
          ) : (
            display.slEarned
          )}
        </td>

        {/* SICK LEAVE: ABSENCE UNDERTIME W/PAY */}
        <td
          className={`px-2 py-2 text-right font-mono tabular-nums border-r border-slate-200 whitespace-nowrap ${
            row.sl.deduction > 0 ? 'text-red-700' : 'text-slate-700'
          }`}
        >
          {isEditing && draft ? (
            <input
              type={draft.isScannedLiteral ? 'text' : 'number'}
              step={draft.isScannedLiteral ? undefined : '0.001'}
              min={draft.isScannedLiteral ? undefined : '0'}
              aria-label="Edit Sick Leave Deduction"
              value={draft.slDeduction}
              onChange={(e) => onDraftChange({ ...draft, slDeduction: e.target.value })}
              className="w-16 px-1.5 py-1 text-xs text-right font-mono border border-slate-300 rounded bg-white"
            />
          ) : (
            display.slDeduction
          )}
        </td>

        {/* SICK LEAVE: BALANCE */}
        <td
          data-testid="row-sl-balance"
          className={`px-2.5 py-2 text-right font-mono font-semibold tabular-nums border-r border-slate-200 whitespace-nowrap ${
            parsedSlDisplay !== null && parsedSlDisplay < 0 ? 'text-red-600' : 'text-emerald-800'
          }`}
        >
          {isEditing && draft && draft.isScannedLiteral ? (
            <input
              type="text"
              aria-label="Edit Sick Leave Balance"
              value={draft.slBalance}
              onChange={(e) => onDraftChange({ ...draft, slBalance: e.target.value })}
              className="w-20 px-1.5 py-1 text-xs text-right font-mono border border-slate-300 rounded bg-white"
            />
          ) : (
            display.slBalance
          )}
        </td>

        {/* SICK LEAVE: W/O PAY */}
        <td
          data-testid="row-sl-wopay"
          className="px-2 py-2 text-center font-mono tabular-nums text-slate-700 border-r border-slate-200"
        >
          {isEditing && draft ? (
            <input
              type="text"
              aria-label="Edit Sick Leave W/O Pay"
              value={draft.slWopay}
              onChange={(e) => onDraftChange({ ...draft, slWopay: e.target.value })}
              className="w-16 px-1.5 py-1 text-xs font-mono border border-slate-300 rounded bg-white"
            />
          ) : (
            display.slWopay
          )}
        </td>

        {/* SICK LEAVE: REMARKS */}
        <td
          data-testid="row-sl-remarks"
          className="px-2 py-2 text-left text-slate-700 border-r border-slate-300"
        >
          {isEditing && draft ? (
            <input
              type="text"
              aria-label="Edit Sick Leave Remarks"
              value={draft.slRemarks}
              onChange={(e) => onDraftChange({ ...draft, slRemarks: e.target.value })}
              className="w-full min-w-[80px] px-1.5 py-1 text-xs border border-slate-300 rounded bg-white"
            />
          ) : (
            display.slRemarks
          )}
        </td>

        {/* ACTIONS */}
        {!readOnly && (
          <td className="no-print px-2 py-1.5 text-center whitespace-nowrap">
            {isEditing ? (
              <div className="inline-flex items-center gap-1">
                <button
                  type="button"
                  onClick={onSaveEdit}
                  aria-label={`Save row ${row.period}`}
                  className="p-1 text-emerald-700 hover:text-emerald-800 hover:bg-emerald-50 rounded transition-colors cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={onCancelEdit}
                  aria-label={`Cancel editing row ${row.period}`}
                  className="p-1 text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded transition-colors cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            ) : (
              <div className="inline-flex items-center gap-1">
                <button
                  type="button"
                  onClick={onStartEdit}
                  aria-label={`Edit entry ${row.period} ${row.particulars}`}
                  className="p-1 text-slate-500 hover:text-[#1E3A5F] hover:bg-slate-100 rounded transition-colors cursor-pointer"
                >
                  <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={onDelete}
                  aria-label={`Delete entry ${row.period} ${row.particulars}`}
                  className="p-1 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded transition-colors cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            )}
          </td>
        )}
      </tr>
    </>
  );
}
