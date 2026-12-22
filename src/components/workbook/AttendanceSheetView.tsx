import { Plus, Trash2, X } from 'lucide-react';
import type {
  AttendanceLeaveItem,
  AttendanceRow,
  AttendanceSheet,
  AttendanceTardyItem,
  ColumnFilterState,
  ColumnSortState,
  SheetRowColor,
} from '../../types/workbook';
import {
  applySheetFiltersAndSort,
  computeAbsenteeismRate,
  computeAttendanceRow,
  formatFixed3,
  getRowColorBgClass,
  parseNumericText,
  type FilterColumnKind,
} from '../../utils/workbookEngine';
import { ExcelFilterHeaderCell } from './ExcelColumnFilterMenu';
import { FormattedNumberInput, SheetHeaderBlock, SheetSignatories } from './SheetFrameParts';

interface AttendanceSheetViewProps {
  sheet: AttendanceSheet;
  filters: Record<string, ColumnFilterState>;
  sort: ColumnSortState | null;
  selectedRowId: string | null;
  onSelectRow: (rowId: string) => void;
  onUpdateSheet: (next: AttendanceSheet) => void;
  onSetFilter: (columnKey: string, next: ColumnFilterState | undefined) => void;
  onSetSort: (next: ColumnSortState | null) => void;
  onExportVisibleCsv: () => void;
  onExportVisibleExcel: () => void;
}

export function getAttendanceCellValue(row: AttendanceRow, key: string): string {
  const calc = computeAttendanceRow(row);
  switch (key) {
    case 'empNo':
      return String(row.empNo);
    case 'name':
      return row.name;
    case 'leaveOthers':
      return row.leaves
        .map((l) => l.others.trim())
        .filter(Boolean)
        .join(', ');
    case 'woPay':
      return row.woPay;
    case 'tardyOthers':
      return Array.from(
        new Set(row.tardies.map((t) => t.others.trim().toUpperCase()).filter(Boolean)),
      ).join(', ');
    case 'utilVl':
      return formatFixed3(calc.utilVl);
    case 'endSl':
      return formatFixed3(calc.endSl);
    case 'endVl':
      return formatFixed3(calc.endVl);
    case 'remarks':
      return calc.remarksText;
    default:
      return '';
  }
}

export function getAttendanceColumnKind(key: string): FilterColumnKind {
  return key === 'empNo' || key === 'utilVl' || key === 'endSl' || key === 'endVl'
    ? 'number'
    : 'text';
}

export function AttendanceSheetView({
  sheet,
  filters,
  sort,
  selectedRowId,
  onSelectRow,
  onUpdateSheet,
  onSetFilter,
  onSetSort,
  onExportVisibleCsv,
  onExportVisibleExcel,
}: AttendanceSheetViewProps) {
  const visibleRows = applySheetFiltersAndSort({
    rows: sheet.rows,
    filters,
    sort,
    getCellValue: getAttendanceCellValue,
    getCellColor: (r) => r.color ?? '',
    getColumnKind: getAttendanceColumnKind,
  });

  const getAvailableForColumn = (colKey: string) => {
    const cross = applySheetFiltersAndSort({
      rows: sheet.rows,
      filters,
      sort: null,
      getCellValue: getAttendanceCellValue,
      getCellColor: (r) => r.color ?? '',
      getColumnKind: getAttendanceColumnKind,
      ignoreColumnKey: colKey,
    });
    return {
      values: cross.map((r) => getAttendanceCellValue(r, colKey)),
      colors: cross.map((r): SheetRowColor => r.color ?? ''),
    };
  };

  const updateRow = (rowId: string, updater: (row: AttendanceRow) => AttendanceRow) => {
    onUpdateSheet({
      ...sheet,
      rows: sheet.rows.map((r) => (r.id === rowId ? updater(r) : r)),
    });
  };

  const updateLeaveItem = (
    rowId: string,
    idx: number,
    field: keyof AttendanceLeaveItem,
    value: string,
  ) => {
    updateRow(rowId, (row) => {
      const nextLeaves = [...row.leaves];
      while (nextLeaves.length <= idx) {
        nextLeaves.push({ dates: '', sl: '', vl: '', others: '' });
      }
      nextLeaves[idx] = { ...nextLeaves[idx], [field]: value };
      return { ...row, leaves: nextLeaves };
    });
  };

  const updateTardyItem = (
    rowId: string,
    idx: number,
    field: keyof AttendanceTardyItem,
    value: string,
  ) => {
    updateRow(rowId, (row) => {
      const nextTardies = [...row.tardies];
      while (nextTardies.length <= idx) {
        nextTardies.push({ dates: '', minutes: '', others: '' });
      }
      nextTardies[idx] = { ...nextTardies[idx], [field]: value };
      return { ...row, tardies: nextTardies };
    });
  };

  const addSubRow = (rowId: string, target: 'leave' | 'tardy') => {
    updateRow(rowId, (row) =>
      target === 'leave'
        ? { ...row, leaves: [...row.leaves, { dates: '', sl: '', vl: '', others: '' }] }
        : { ...row, tardies: [...row.tardies, { dates: '', minutes: '', others: '' }] },
    );
  };

  const removeSubRow = (rowId: string, idx: number) => {
    updateRow(rowId, (row) => ({
      ...row,
      leaves: row.leaves.filter((_, i) => i !== idx),
      tardies: row.tardies.filter((_, i) => i !== idx),
    }));
  };

  const deleteRow = (rowId: string) => {
    onUpdateSheet({
      ...sheet,
      rows: sheet.rows.filter((r) => r.id !== rowId),
    });
  };

  const renderFilterHeader = (key: string, label: string, align: 'left' | 'center' = 'center') => {
    const avail = getAvailableForColumn(key);
    return (
      <ExcelFilterHeaderCell
        columnKey={key}
        columnLabel={label}
        kind={getAttendanceColumnKind(key)}
        availableValues={avail.values}
        availableColors={avail.colors}
        filter={filters[key]}
        sort={sort}
        onApplyFilter={(next) => onSetFilter(key, next)}
        onApplySort={onSetSort}
        onExportVisibleCsv={onExportVisibleCsv}
        onExportVisibleExcel={onExportVisibleExcel}
        align={align}
        compact
      />
    );
  };

  const absRate = computeAbsenteeismRate(
    sheet.meta.daysAbsent,
    sheet.meta.totalManpower,
    sheet.meta.workingDays,
  );

  const cellInputClass =
    'w-full bg-transparent px-1 py-0.5 text-[10.5px] leading-tight text-slate-900 focus:bg-white focus:outline-none focus:ring-1 focus:ring-inset focus:ring-[#107C41]';

  return (
    <div className="min-w-[1360px] wb-print-attendance">
      <SheetHeaderBlock
        officeName={sheet.officeName}
        officeAddress={sheet.officeAddress}
        title={sheet.title}
        subtitle={sheet.subtitle}
        onChangeField={(field, value) => onUpdateSheet({ ...sheet, [field]: value })}
      />

      <table
        className="w-full border-collapse text-[10.5px] table-fixed"
        data-testid="sheet-table-attendance"
      >
        <colgroup>
          <col className="w-[50px] wb-att-c1" />
          <col className="w-[164px] wb-att-c2" />
          <col className="w-[126px] wb-att-c3" />
          <col className="w-[34px] wb-att-c4" />
          <col className="w-[34px] wb-att-c5" />
          <col className="w-[134px] wb-att-c6" />
          <col className="w-[48px] wb-att-c7" />
          <col className="w-[48px] wb-att-c8" />
          <col className="w-[40px] wb-att-c9" />
          <col className="w-[68px] wb-att-c10" />
          <col className="w-[48px] wb-att-c11" />
          <col className="w-[58px] wb-att-c12" />
          <col className="w-[58px] wb-att-c13" />
          <col className="w-[52px] wb-att-c14" />
          <col className="w-[56px] wb-att-c15" />
          <col className="w-[46px] wb-att-c16" />
          <col className="w-[46px] wb-att-c17" />
          <col className="w-[64px] wb-att-c18" />
          <col className="w-[64px] wb-att-c19" />
          <col className="w-[76px] wb-att-c20" />
          <col className="no-print w-[40px]" />
        </colgroup>
        <thead>
          <tr className="bg-slate-50/70">
            <th rowSpan={2} className="border border-slate-900 px-1 py-1 align-middle">
              {renderFilterHeader('empNo', 'EMP NO.')}
            </th>
            <th rowSpan={2} className="border border-slate-900 px-1.5 py-1 align-middle">
              {renderFilterHeader('name', 'NAMES', 'center')}
            </th>
            <th colSpan={4} className="border border-slate-900 px-1 py-0.5 text-center font-bold text-[10px]">
              LEAVE WITH PAY
            </th>
            <th rowSpan={2} className="border border-slate-900 px-0.5 py-1 align-middle">
              {renderFilterHeader('woPay', 'W/O PAY')}
            </th>
            <th colSpan={3} className="border border-slate-900 px-1 py-0.5 text-center font-bold text-[10px]">
              TARDINESS / UNDERTIME
            </th>
            <th rowSpan={2} className="border border-slate-900 px-0.5 py-1 text-center font-bold text-[9.5px] leading-tight">
              LEAVE W/O PAY
            </th>
            <th colSpan={2} className="border border-slate-900 px-1 py-0.5 text-center font-bold text-[9.5px] leading-tight">
              BALANCE BEGINNING
            </th>
            <th colSpan={2} className="border border-slate-900 px-1 py-0.5 text-center font-bold text-[9.5px]">
              UTILIZED
            </th>
            <th colSpan={2} className="border border-slate-900 px-1 py-0.5 text-center font-bold text-[9.5px]">
              EARNED LEAVE
            </th>
            <th colSpan={2} className="border border-slate-900 px-1 py-0.5 text-center font-bold text-[9.5px]">
              BALANCE END
            </th>
            <th rowSpan={2} className="border border-slate-900 px-1 py-1 align-middle">
              {renderFilterHeader('remarks', 'REMARKS')}
            </th>
            <th rowSpan={2} className="no-print border-0 bg-white" aria-label="Row actions" />
          </tr>
          <tr className="bg-slate-50/70 text-[9.5px] font-bold">
            <th className="border border-slate-900 px-0.5 py-0.5 text-center">DATES</th>
            <th className="border border-slate-900 px-0.5 py-0.5 text-center">SL</th>
            <th className="border border-slate-900 px-0.5 py-0.5 text-center">VL</th>
            <th className="border border-slate-900 px-0.5 py-0.5 text-center">
              {renderFilterHeader('leaveOthers', 'OTHERS')}
            </th>
            <th className="border border-slate-900 px-0.5 py-0.5 text-center">DATES</th>
            <th className="border border-slate-900 px-0.5 py-0.5 text-center">MIN.</th>
            <th className="border border-slate-900 px-0.5 py-0.5 text-center">
              {renderFilterHeader('tardyOthers', 'OTHERS')}
            </th>
            <th className="border border-slate-900 px-0.5 py-0.5 text-center">SL</th>
            <th className="border border-slate-900 px-0.5 py-0.5 text-center">VL</th>
            <th className="border border-slate-900 px-0.5 py-0.5 text-center">SL</th>
            <th className="border border-slate-900 px-0.5 py-0.5 text-center">
              {renderFilterHeader('utilVl', 'VL')}
            </th>
            <th className="border border-slate-900 px-0.5 py-0.5 text-center">SL</th>
            <th className="border border-slate-900 px-0.5 py-0.5 text-center">VL</th>
            <th className="border border-slate-900 px-0.5 py-0.5 text-center">
              {renderFilterHeader('endSl', 'SL')}
            </th>
            <th className="border border-slate-900 px-0.5 py-0.5 text-center">
              {renderFilterHeader('endVl', 'VL')}
            </th>
          </tr>
        </thead>
        {visibleRows.map((row) => {
          const calc = computeAttendanceRow(row);
          const lineCount = Math.max(1, row.leaves.length, row.tardies.length);
          const hasTotalMinutesRow = calc.totalMinutes > 0;
          const totalMinutesLabel = Number.isInteger(calc.totalMinutes)
            ? String(calc.totalMinutes)
            : String(Number(calc.totalMinutes.toFixed(2)));
          const bgClass = getRowColorBgClass(row.color);
          const isSelected = selectedRowId === row.id;

          return (
            <tbody key={row.id} className="wb-emp-group">
              {Array.from({ length: lineCount }, (_, idx) => {
              const isFirst = idx === 0;
              const isLast = idx === lineCount - 1;
              const lv = row.leaves[idx];
              const td = row.tardies[idx];
              const bottomBorder =
                isLast && !hasTotalMinutesRow ? 'border-b-slate-900' : 'border-b-slate-300';
              const topBorder = isFirst ? 'border-t-slate-900' : 'border-t-slate-300';

              return (
                <tr
                  key={`${row.id}-sub-${idx}`}
                  onClick={() => onSelectRow(row.id)}
                  className={`group ${bgClass} ${isSelected ? 'bg-emerald-50/40' : ''}`}
                >
                  {/* EMP NO */}
                  <td className={`border-x border-x-slate-900 border-t border-b ${topBorder} ${bottomBorder} p-0 text-center`}>
                    {isFirst && (
                      <input
                        type="number"
                        value={row.empNo}
                        onChange={(e) =>
                          updateRow(row.id, (r) => ({
                            ...r,
                            empNo: Math.max(0, Number.parseInt(e.target.value, 10) || 0),
                          }))
                        }
                        aria-label={`Emp no ${row.empNo}`}
                        className={`${cellInputClass} text-center tabular-nums`}
                      />
                    )}
                  </td>
                  {/* NAME */}
                  <td className={`border-x border-x-slate-900 border-t border-b ${topBorder} ${bottomBorder} p-0`}>
                    {isFirst && (
                      <input
                        type="text"
                        value={row.name}
                        onChange={(e) =>
                          updateRow(row.id, (r) => ({ ...r, name: e.target.value }))
                        }
                        aria-label={`Name ${row.empNo}`}
                        className={`${cellInputClass} text-left`}
                      />
                    )}
                  </td>
                  {/* LEAVE DATES / SL / VL / OTHERS */}
                  <td className={`border-x border-x-slate-900 border-t border-b ${topBorder} ${bottomBorder} p-0`}>
                    <input
                      type="text"
                      value={lv?.dates ?? ''}
                      onChange={(e) => updateLeaveItem(row.id, idx, 'dates', e.target.value)}
                      aria-label={`${row.name} leave dates line ${idx + 1}`}
                      className={`${cellInputClass} text-center`}
                    />
                  </td>
                  <td className={`border-x border-x-slate-900 border-t border-b ${topBorder} ${bottomBorder} p-0`}>
                    <input
                      type="text"
                      value={lv?.sl ?? ''}
                      onChange={(e) => updateLeaveItem(row.id, idx, 'sl', e.target.value)}
                      aria-label={`${row.name} leave SL line ${idx + 1}`}
                      className={`${cellInputClass} text-center tabular-nums`}
                    />
                  </td>
                  <td className={`border-x border-x-slate-900 border-t border-b ${topBorder} ${bottomBorder} p-0`}>
                    <input
                      type="text"
                      value={lv?.vl ?? ''}
                      onChange={(e) => updateLeaveItem(row.id, idx, 'vl', e.target.value)}
                      aria-label={`${row.name} leave VL line ${idx + 1}`}
                      className={`${cellInputClass} text-center tabular-nums`}
                    />
                  </td>
                  <td className={`border-x border-x-slate-900 border-t border-b ${topBorder} ${bottomBorder} p-0`}>
                    <input
                      type="text"
                      value={lv?.others ?? ''}
                      onChange={(e) => updateLeaveItem(row.id, idx, 'others', e.target.value)}
                      aria-label={`${row.name} leave others line ${idx + 1}`}
                      className={`${cellInputClass} text-center`}
                    />
                  </td>
                  {/* W/O PAY */}
                  <td className={`border-x border-x-slate-900 border-t border-b ${topBorder} ${bottomBorder} p-0`}>
                    {isFirst && (
                      <input
                        type="text"
                        value={row.woPay}
                        onChange={(e) =>
                          updateRow(row.id, (r) => ({ ...r, woPay: e.target.value }))
                        }
                        aria-label={`${row.name} without pay`}
                        className={`${cellInputClass} text-center`}
                      />
                    )}
                  </td>
                  {/* TARDI DATES / MIN / OTHERS */}
                  <td className={`border-x border-x-slate-900 border-t border-b ${topBorder} ${bottomBorder} p-0`}>
                    <input
                      type="text"
                      value={td?.dates ?? ''}
                      onChange={(e) => updateTardyItem(row.id, idx, 'dates', e.target.value)}
                      aria-label={`${row.name} tardy date line ${idx + 1}`}
                      className={`${cellInputClass} text-center`}
                    />
                  </td>
                  <td className={`border-x border-x-slate-900 border-t border-b ${topBorder} ${bottomBorder} p-0`}>
                    <input
                      type="text"
                      value={td?.minutes ?? ''}
                      onChange={(e) => updateTardyItem(row.id, idx, 'minutes', e.target.value)}
                      aria-label={`${row.name} tardy minutes line ${idx + 1}`}
                      data-testid={`att-tardy-min-${row.id}-${idx}`}
                      className={`${cellInputClass} text-center tabular-nums`}
                    />
                  </td>
                  <td className={`border-x border-x-slate-900 border-t border-b ${topBorder} ${bottomBorder} p-0`}>
                    <input
                      type="text"
                      value={td?.others ?? ''}
                      onChange={(e) => updateTardyItem(row.id, idx, 'others', e.target.value)}
                      aria-label={`${row.name} tardy tag line ${idx + 1}`}
                      placeholder={isFirst && !td ? '' : ''}
                      className={`${cellInputClass} text-center uppercase`}
                    />
                  </td>
                  {/* LEAVE W/O PAY */}
                  <td className={`border-x border-x-slate-900 border-t border-b ${topBorder} ${bottomBorder} p-0`}>
                    {isFirst && (
                      <input
                        type="text"
                        value={row.leaveWoPay}
                        onChange={(e) =>
                          updateRow(row.id, (r) => ({ ...r, leaveWoPay: e.target.value }))
                        }
                        aria-label={`${row.name} leave without pay`}
                        className={`${cellInputClass} text-center`}
                      />
                    )}
                  </td>
                  {/* BALANCE BEGINNING */}
                  <td className={`border-x border-x-slate-900 border-t border-b ${topBorder} ${bottomBorder} p-0`}>
                    {isFirst && (
                      <FormattedNumberInput
                        value={String(row.begSl)}
                        formatted={formatFixed3(row.begSl)}
                        ariaLabel={`${row.name} beginning SL`}
                        onCommit={(raw) =>
                          updateRow(row.id, (r) => ({ ...r, begSl: parseNumericText(raw) }))
                        }
                        className={`${cellInputClass} text-center tabular-nums`}
                      />
                    )}
                  </td>
                  <td className={`border-x border-x-slate-900 border-t border-b ${topBorder} ${bottomBorder} p-0`}>
                    {isFirst && (
                      <FormattedNumberInput
                        value={String(row.begVl)}
                        formatted={formatFixed3(row.begVl)}
                        ariaLabel={`${row.name} beginning VL`}
                        onCommit={(raw) =>
                          updateRow(row.id, (r) => ({ ...r, begVl: parseNumericText(raw) }))
                        }
                        className={`${cellInputClass} text-center tabular-nums`}
                      />
                    )}
                  </td>
                  {/* UTILIZED (auto) */}
                  <td className={`border-x border-x-slate-900 border-t border-b ${topBorder} ${bottomBorder} text-center tabular-nums px-0.5 py-0.5 bg-slate-50/50`}>
                    {isFirst ? formatFixed3(calc.utilSl) : ''}
                  </td>
                  <td
                    data-testid={isFirst ? `att-util-vl-${row.id}` : undefined}
                    className={`border-x border-x-slate-900 border-t border-b ${topBorder} ${bottomBorder} text-center tabular-nums px-0.5 py-0.5 bg-slate-50/50`}
                  >
                    {isFirst ? formatFixed3(calc.utilVl) : ''}
                  </td>
                  {/* EARNED LEAVE */}
                  <td className={`border-x border-x-slate-900 border-t border-b ${topBorder} ${bottomBorder} p-0`}>
                    {isFirst && (
                      <FormattedNumberInput
                        value={String(row.earnedSl)}
                        formatted={row.earnedSl === 1.25 ? '1.25' : formatFixed3(row.earnedSl)}
                        ariaLabel={`${row.name} earned SL`}
                        onCommit={(raw) =>
                          updateRow(row.id, (r) => ({ ...r, earnedSl: parseNumericText(raw) }))
                        }
                        className={`${cellInputClass} text-center tabular-nums`}
                      />
                    )}
                  </td>
                  <td className={`border-x border-x-slate-900 border-t border-b ${topBorder} ${bottomBorder} p-0`}>
                    {isFirst && (
                      <FormattedNumberInput
                        value={String(row.earnedVl)}
                        formatted={row.earnedVl === 1.25 ? '1.25' : formatFixed3(row.earnedVl)}
                        ariaLabel={`${row.name} earned VL`}
                        onCommit={(raw) =>
                          updateRow(row.id, (r) => ({ ...r, earnedVl: parseNumericText(raw) }))
                        }
                        className={`${cellInputClass} text-center tabular-nums`}
                      />
                    )}
                  </td>
                  {/* BALANCE END (auto) */}
                  <td className={`border-x border-x-slate-900 border-t border-b ${topBorder} ${bottomBorder} text-center tabular-nums px-0.5 py-0.5 font-medium bg-slate-50/50`}>
                    {isFirst ? formatFixed3(calc.endSl) : ''}
                  </td>
                  <td
                    data-testid={isFirst ? `att-end-vl-${row.id}` : undefined}
                    className={`border-x border-x-slate-900 border-t border-b ${topBorder} ${bottomBorder} text-center tabular-nums px-0.5 py-0.5 font-medium bg-slate-50/50`}
                  >
                    {isFirst ? formatFixed3(calc.endVl) : ''}
                  </td>
                  {/* REMARKS (auto) */}
                  <td
                    data-testid={isFirst ? `att-remarks-${row.id}` : undefined}
                    className={`border-x border-x-slate-900 border-t border-b ${topBorder} ${bottomBorder} text-center font-bold px-0.5 py-0.5 text-[10px] leading-tight`}
                  >
                    {calc.remarksLines[idx] ?? ''}
                  </td>
                  {/* Row sub-actions (no-print) */}
                  <td className="no-print border-0 bg-white pl-1 align-middle">
                    <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                      {isFirst ? (
                        <>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              addSubRow(row.id, 'tardy');
                            }}
                            title="Add leave / tardiness line"
                            aria-label={`Add line for ${row.name}`}
                            className="wb-cell-btn p-0.5 rounded text-slate-400 hover:text-[#107C41] hover:bg-emerald-50"
                          >
                            <Plus className="w-3 h-3" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              deleteRow(row.id);
                            }}
                            title="Delete employee row"
                            aria-label={`Delete ${row.name}`}
                            className="wb-cell-btn p-0.5 rounded text-slate-400 hover:text-red-600 hover:bg-red-50"
                          >
                            <Trash2 className="w-3 h-3" aria-hidden="true" />
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            removeSubRow(row.id, idx);
                          }}
                          title="Remove line"
                          aria-label={`Remove line ${idx + 1} for ${row.name}`}
                          className="wb-cell-btn p-0.5 rounded text-slate-400 hover:text-red-600 hover:bg-red-50"
                        >
                          <X className="w-3 h-3" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              );
              })}
              {hasTotalMinutesRow && (
                <tr
                  data-testid={`att-total-min-row-${row.id}`}
                  onClick={() => onSelectRow(row.id)}
                  className={bgClass}
                >
                  <td className="border-x border-x-slate-900 border-t border-t-slate-300 border-b border-b-slate-900 p-0" />
                  <td className="border-x border-x-slate-900 border-t border-t-slate-300 border-b border-b-slate-900 p-0" />
                  <td className="border-x border-x-slate-900 border-t border-t-slate-300 border-b border-b-slate-900 p-0" />
                  <td className="border-x border-x-slate-900 border-t border-t-slate-300 border-b border-b-slate-900 p-0" />
                  <td className="border-x border-x-slate-900 border-t border-t-slate-300 border-b border-b-slate-900 p-0" />
                  <td className="border-x border-x-slate-900 border-t border-t-slate-300 border-b border-b-slate-900 p-0" />
                  <td className="border-x border-x-slate-900 border-t border-t-slate-300 border-b border-b-slate-900 p-0" />
                  <td className="border-x border-x-slate-900 border-t border-t-slate-400 border-b border-b-slate-900 bg-slate-100 px-1 py-0.5 text-right text-[9.5px] font-bold uppercase tracking-tight text-slate-700">
                    Total
                  </td>
                  <td
                    data-testid={`att-total-min-${row.id}`}
                    title={`${totalMinutesLabel} min ÷ 480 = ${formatFixed3(calc.minutesEquiv)} day(s)`}
                    className="border-x border-x-slate-900 border-t border-t-slate-400 border-b border-b-slate-900 bg-[#E2EFDA] px-0.5 py-0.5 text-center text-[10.5px] font-bold tabular-nums text-slate-950"
                  >
                    {totalMinutesLabel}
                  </td>
                  <td
                    title={`${totalMinutesLabel} ÷ 480`}
                    className="border-x border-x-slate-900 border-t border-t-slate-400 border-b border-b-slate-900 bg-slate-100 px-0.5 py-0.5 text-center text-[9.5px] font-medium tabular-nums text-slate-700"
                  >
                    {formatFixed3(calc.minutesEquiv)} d
                  </td>
                  <td className="border-x border-x-slate-900 border-t border-t-slate-300 border-b border-b-slate-900 p-0" />
                  <td className="border-x border-x-slate-900 border-t border-t-slate-300 border-b border-b-slate-900 p-0" />
                  <td className="border-x border-x-slate-900 border-t border-t-slate-300 border-b border-b-slate-900 p-0" />
                  <td className="border-x border-x-slate-900 border-t border-t-slate-300 border-b border-b-slate-900 p-0 bg-slate-50/50" />
                  <td className="border-x border-x-slate-900 border-t border-t-slate-300 border-b border-b-slate-900 p-0 bg-slate-50/50" />
                  <td className="border-x border-x-slate-900 border-t border-t-slate-300 border-b border-b-slate-900 p-0" />
                  <td className="border-x border-x-slate-900 border-t border-t-slate-300 border-b border-b-slate-900 p-0" />
                  <td className="border-x border-x-slate-900 border-t border-t-slate-300 border-b border-b-slate-900 p-0 bg-slate-50/50" />
                  <td className="border-x border-x-slate-900 border-t border-t-slate-300 border-b border-b-slate-900 p-0 bg-slate-50/50" />
                  <td className="border-x border-x-slate-900 border-t border-t-slate-300 border-b border-b-slate-900 p-0" />
                  <td className="no-print border-0 bg-white" />
                </tr>
              )}
            </tbody>
          );
        })}
        {visibleRows.length === 0 && (
          <tbody>
            <tr>
              <td colSpan={20} className="border border-slate-900 py-6 text-center text-slate-500">
                No rows match the active filters.
              </td>
            </tr>
          </tbody>
        )}
      </table>

      <div className="print:break-inside-avoid">
        <SheetSignatories
          signatories={sheet.signatories}
          onChange={(signatories) => onUpdateSheet({ ...sheet, signatories })}
        />

        {/* Rate of Absenteeism + Legend + Memo Schedule */}
        <div className="mt-6 space-y-4 text-[10.5px] text-slate-900 print:mt-3 print:space-y-2 print:text-[8.5px]">
          <div className="flex flex-wrap items-center gap-6 print:gap-4">
          <div className="flex items-center gap-3">
            <span className="font-medium">Rate of Absenteeism =</span>
            <div className="text-center leading-tight">
              <div className="border-b border-slate-800 px-3 pb-0.5">
                Total Number of Days Absent
              </div>
              <div className="pt-0.5 px-2">Total Manpower × Total No. of Working Days</div>
            </div>
            <span>× 100%</span>
          </div>

          <div className="flex items-center gap-3">
            <span className="font-medium">Rate of Absenteeism =</span>
            <div className="text-center leading-tight">
              <div className="border-b border-slate-800 px-2 pb-0.5">
                <input
                  type="number"
                  step="0.5"
                  value={sheet.meta.daysAbsent}
                  onChange={(e) =>
                    onUpdateSheet({
                      ...sheet,
                      meta: { ...sheet.meta, daysAbsent: parseNumericText(e.target.value) },
                    })
                  }
                  aria-label="Total days absent"
                  className="w-12 text-center tabular-nums bg-transparent border border-slate-200 rounded focus:border-[#107C41] focus:outline-none print:border-0 print:p-0 print:w-8"
                />
              </div>
              <div className="pt-0.5 flex items-center gap-1 justify-center">
                <input
                  type="number"
                  value={sheet.meta.totalManpower}
                  onChange={(e) =>
                    onUpdateSheet({
                      ...sheet,
                      meta: { ...sheet.meta, totalManpower: parseNumericText(e.target.value) },
                    })
                  }
                  aria-label="Total manpower"
                  className="w-10 text-center tabular-nums bg-transparent border border-slate-200 rounded focus:border-[#107C41] focus:outline-none print:border-0 print:p-0 print:w-7"
                />
                <span>×</span>
                <input
                  type="number"
                  step="0.5"
                  value={sheet.meta.workingDays}
                  onChange={(e) =>
                    onUpdateSheet({
                      ...sheet,
                      meta: { ...sheet.meta, workingDays: parseNumericText(e.target.value) },
                    })
                  }
                  aria-label="Total working days"
                  className="w-12 text-center tabular-nums bg-transparent border border-slate-200 rounded focus:border-[#107C41] focus:outline-none print:border-0 print:p-0 print:w-8"
                />
              </div>
            </div>
            <span>× 100%</span>
            <span className="ml-2 font-bold tabular-nums" title={`${absRate.percent.toFixed(3)}%`}>
              = {formatFixed3(absRate.ratio)}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap gap-10 items-start print:gap-6">
          <div className="text-[10.5px] leading-snug print:text-[8.5px]">
            <span className="font-medium">Legend:</span>{' '}
            <span className="ml-2">UT - undertime</span>
            <div className="pl-[52px] print:pl-[42px]">PO - pass-out (excluded from tardiness count)</div>
          </div>

          <div className="space-y-1 text-[10.5px] print:text-[8px]">
            {sheet.footerNotes.map((note, idx) => (
              <div key={`note-${idx}`} className="font-semibold italic text-slate-900">
                {note}
              </div>
            ))}
            <div className="grid grid-cols-[130px_auto_130px_auto_130px] gap-x-2 gap-y-0.5 items-center print:grid-cols-[105px_auto_96px_auto_96px]">
              <span>Mondays - Thursdays</span>
              <span className="text-slate-600">In</span>
              <input
                type="text"
                value={sheet.meta.monThuIn}
                onChange={(e) =>
                  onUpdateSheet({ ...sheet, meta: { ...sheet.meta, monThuIn: e.target.value } })
                }
                aria-label="Mondays to Thursdays time in"
                className="bg-transparent border border-transparent hover:border-slate-200 focus:border-[#107C41] focus:outline-none rounded px-1"
              />
              <span className="text-slate-600">Out</span>
              <input
                type="text"
                value={sheet.meta.monThuOut}
                onChange={(e) =>
                  onUpdateSheet({ ...sheet, meta: { ...sheet.meta, monThuOut: e.target.value } })
                }
                aria-label="Mondays to Thursdays time out"
                className="bg-transparent border border-transparent hover:border-slate-200 focus:border-[#107C41] focus:outline-none rounded px-1"
              />
              <span>Fridays</span>
              <span className="text-slate-600">In</span>
              <input
                type="text"
                value={sheet.meta.friIn}
                onChange={(e) =>
                  onUpdateSheet({ ...sheet, meta: { ...sheet.meta, friIn: e.target.value } })
                }
                aria-label="Fridays time in"
                className="bg-transparent border border-transparent hover:border-slate-200 focus:border-[#107C41] focus:outline-none rounded px-1"
              />
              <span className="text-slate-600">Out</span>
              <input
                type="text"
                value={sheet.meta.friOut}
                onChange={(e) =>
                  onUpdateSheet({ ...sheet, meta: { ...sheet.meta, friOut: e.target.value } })
                }
                aria-label="Fridays time out"
                className="bg-transparent border border-transparent hover:border-slate-200 focus:border-[#107C41] focus:outline-none rounded px-1"
              />
            </div>
          </div>
        </div>
        </div>
      </div>
    </div>
  );
}
