import { useMemo, useState } from 'react';
import { Trash2 } from 'lucide-react';
import {
  PERFECT_ATTENDANCE_MONTHS,
  type ColumnFilterState,
  type ColumnSortState,
  type MonthKey,
  type PerfectAttendanceRow,
  type PerfectAttendanceSheet,
  type SheetRowColor,
} from '../../types/workbook';
import {
  MONTH_SHORT_LABELS,
  applySheetFiltersAndSort,
  computePerfectAttendanceRecap,
  countPerfectMonths,
  getRowColorBgClass,
  type FilterColumnKind,
} from '../../utils/workbookEngine';
import { ExcelFilterHeaderCell } from './ExcelColumnFilterMenu';
import { SheetHeaderBlock, SheetSignatories } from './SheetFrameParts';

interface PerfectAttendanceSheetViewProps {
  sheet: PerfectAttendanceSheet;
  filters: Record<string, ColumnFilterState>;
  sort: ColumnSortState | null;
  selectedRowId: string | null;
  onSelectRow: (rowId: string) => void;
  onUpdateSheet: (next: PerfectAttendanceSheet) => void;
  onSetFilter: (columnKey: string, next: ColumnFilterState | undefined) => void;
  onSetSort: (next: ColumnSortState | null) => void;
  onExportVisibleCsv: () => void;
  onExportVisibleExcel: () => void;
  highlightedMonth?: number | null;
}

export function getPerfectCellValue(row: PerfectAttendanceRow, key: string): string {
  if (key === 'no') return String(row.no);
  if (key === 'name') return row.name;
  if (key === 'total') return String(countPerfectMonths(row));
  if ((PERFECT_ATTENDANCE_MONTHS as readonly string[]).includes(key)) {
    return row.months[key as MonthKey] ? '1' : '';
  }
  return '';
}

export function getPerfectColumnKind(key: string): FilterColumnKind {
  return key === 'name' ? 'text' : 'number';
}

export function PerfectAttendanceSheetView({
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
  highlightedMonth = null,
}: PerfectAttendanceSheetViewProps) {
  const [excludeStaffhouse, setExcludeStaffhouse] = useState(false);
  const highlightedMonthKey: MonthKey | null =
    highlightedMonth && highlightedMonth >= 1 && highlightedMonth <= 12
      ? PERFECT_ATTENDANCE_MONTHS[highlightedMonth - 1]
      : null;

  const visibleRows = applySheetFiltersAndSort({
    rows: sheet.rows,
    filters,
    sort,
    getCellValue: getPerfectCellValue,
    getCellColor: (r) => r.color ?? '',
    getColumnKind: getPerfectColumnKind,
  });

  const recapRows = useMemo(() => {
    const source = excludeStaffhouse
      ? sheet.rows.filter((r) => r.color !== 'peach')
      : sheet.rows;
    return computePerfectAttendanceRecap(source, 5);
  }, [sheet.rows, excludeStaffhouse]);

  const getAvailableForColumn = (colKey: string) => {
    const cross = applySheetFiltersAndSort({
      rows: sheet.rows,
      filters,
      sort: null,
      getCellValue: getPerfectCellValue,
      getCellColor: (r) => r.color ?? '',
      getColumnKind: getPerfectColumnKind,
      ignoreColumnKey: colKey,
    });
    return {
      values: cross.map((r) => getPerfectCellValue(r, colKey)),
      colors: cross.map((r): SheetRowColor => r.color ?? ''),
    };
  };

  const updateRow = (rowId: string, patch: Partial<PerfectAttendanceRow>) => {
    onUpdateSheet({
      ...sheet,
      rows: sheet.rows.map((r) => (r.id === rowId ? { ...r, ...patch } : r)),
    });
  };

  const toggleMonth = (rowId: string, month: MonthKey) => {
    onUpdateSheet({
      ...sheet,
      rows: sheet.rows.map((r) =>
        r.id === rowId ? { ...r, months: { ...r.months, [month]: !r.months[month] } } : r,
      ),
    });
  };

  const deleteRow = (rowId: string) => {
    onUpdateSheet({
      ...sheet,
      rows: sheet.rows.filter((r) => r.id !== rowId),
    });
  };

  const renderFilterHeader = (key: string, label: string, compact = true) => {
    const avail = getAvailableForColumn(key);
    return (
      <ExcelFilterHeaderCell
        columnKey={key}
        columnLabel={label}
        kind={getPerfectColumnKind(key)}
        availableValues={avail.values}
        availableColors={avail.colors}
        filter={filters[key]}
        sort={sort}
        onApplyFilter={(next) => onSetFilter(key, next)}
        onApplySort={onSetSort}
        onExportVisibleCsv={onExportVisibleCsv}
        onExportVisibleExcel={onExportVisibleExcel}
        compact={compact}
      />
    );
  };

  return (
    <div className="max-w-[920px] mx-auto wb-print-wide wb-print-perfect">
      <SheetHeaderBlock
        officeName={sheet.officeName}
        officeAddress={sheet.officeAddress}
        title={sheet.title}
        subtitle={sheet.subtitle}
        onChangeField={(field, value) => onUpdateSheet({ ...sheet, [field]: value })}
      />

      <div className="overflow-x-auto print:overflow-visible">
        <table
          className="w-full border-collapse text-[11px]"
          data-testid="sheet-table-perfect"
        >
          <colgroup>
            <col className="w-[46px] wb-perf-no" />
            <col className="w-[220px] wb-perf-name" />
            <col className="w-[62px] wb-perf-total" />
            {PERFECT_ATTENDANCE_MONTHS.map((m) => (
              <col key={m} className="w-[44px] wb-perf-month" />
            ))}
            <col className="no-print w-7" />
          </colgroup>
          <thead>
            <tr className="bg-white">
              <th className="border border-slate-900 px-1 py-1 w-[46px]">
                {renderFilterHeader('no', 'NO')}
              </th>
              <th className="border border-slate-900 px-1.5 py-1 min-w-[220px]">
                {renderFilterHeader('name', 'NAME OF EMPLOYEES', false)}
              </th>
              <th className="border border-slate-900 px-1 py-1 w-[62px]">
                {renderFilterHeader('total', 'TOTAL')}
              </th>
              {PERFECT_ATTENDANCE_MONTHS.map((m, idx) => (
                <th
                  key={m}
                  data-highlighted={m === highlightedMonthKey ? 'true' : undefined}
                  className={`border border-slate-900 px-0.5 py-1 w-[44px] ${
                    m === highlightedMonthKey ? 'bg-blue-100/80' : ''
                  }`}
                >
                  {renderFilterHeader(m, MONTH_SHORT_LABELS[idx])}
                </th>
              ))}
              <th className="no-print border-0 w-7 bg-white" aria-label="Row actions" />
            </tr>
          </thead>
          <tbody>
            {visibleRows.map((row) => {
              const total = countPerfectMonths(row);
              const bgClass = getRowColorBgClass(row.color);
              const isSelected = selectedRowId === row.id;
              return (
                <tr
                  key={row.id}
                  onClick={() => onSelectRow(row.id)}
                  className={`group ${bgClass} ${isSelected ? 'ring-1 ring-inset ring-[#107C41]' : ''}`}
                >
                  <td className="border border-slate-900 p-0">
                    <input
                      type="number"
                      value={row.no}
                      onChange={(e) =>
                        updateRow(row.id, { no: Math.max(0, Number.parseInt(e.target.value, 10) || 0) })
                      }
                      aria-label={`Row number ${row.no}`}
                      className="w-full text-right pr-1.5 py-0.5 tabular-nums bg-transparent focus:bg-white focus:outline-none"
                    />
                  </td>
                  <td className="border border-slate-900 p-0">
                    <input
                      type="text"
                      value={row.name}
                      onChange={(e) => updateRow(row.id, { name: e.target.value })}
                      aria-label={`Employee name ${row.no}`}
                      className="w-full text-left px-1.5 py-0.5 bg-transparent focus:bg-white focus:outline-none"
                    />
                  </td>
                  <td
                    data-testid={`perfect-total-${row.id}`}
                    className="border border-slate-900 text-center font-bold text-red-600 tabular-nums py-0.5"
                  >
                    {total}
                  </td>
                  {PERFECT_ATTENDANCE_MONTHS.map((m, idx) => {
                    const checked = Boolean(row.months[m]);
                    const isHighlighted = m === highlightedMonthKey;
                    return (
                      <td
                        key={m}
                        className={`border border-slate-900 p-0 text-center ${
                          isHighlighted ? 'bg-blue-50/70' : ''
                        }`}
                      >
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectRow(row.id);
                            toggleMonth(row.id, m);
                          }}
                          aria-pressed={checked}
                          aria-label={`${row.name} ${MONTH_SHORT_LABELS[idx]}: ${checked ? 'perfect attendance' : 'blank'}`}
                          data-testid={`perfect-cell-${row.id}-${m}`}
                          className="wb-cell-btn w-full h-6 inline-flex items-center justify-center tabular-nums font-medium text-slate-900 hover:bg-emerald-100/60"
                        >
                          {checked ? '1' : ''}
                        </button>
                      </td>
                    );
                  })}
                  <td className="no-print border-0 bg-white pl-1 align-middle">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        deleteRow(row.id);
                      }}
                      aria-label={`Delete ${row.name || 'row'}`}
                      className="wb-cell-btn opacity-0 group-hover:opacity-100 focus:opacity-100 p-0.5 rounded text-slate-400 hover:text-red-600 hover:bg-red-50 transition-opacity"
                    >
                      <Trash2 className="w-3 h-3" aria-hidden="true" />
                    </button>
                  </td>
                </tr>
              );
            })}
            {visibleRows.length === 0 && (
              <tr>
                <td colSpan={15} className="border border-slate-900 py-6 text-center text-slate-500">
                  No rows match the active filters.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="print:break-inside-avoid">
      {/* RECAP + Legend */}
      <div className="mt-4 flex flex-wrap items-start gap-8 print:mt-3 print:gap-5">
        <div>
          <div className="flex items-center justify-between gap-4 mb-1">
            <span className="text-[11px] font-bold italic text-slate-900 print:text-[9px]">RECAP</span>
            <label className="no-print inline-flex items-center gap-1.5 text-[10.5px] text-slate-600 cursor-pointer">
              <input
                type="checkbox"
                checked={excludeStaffhouse}
                onChange={(e) => setExcludeStaffhouse(e.target.checked)}
                className="h-3 w-3 accent-[#107C41]"
              />
              <span>Exclude staffhouse</span>
            </label>
          </div>
          <table
            className="wb-recap-table border-collapse border border-slate-900 text-[11px] min-w-[300px] print:text-[8.5px] print:min-w-[240px]"
            data-testid="perfect-recap-table"
          >
            <tbody>
              {recapRows.map((item) => {
                const tierBg = item.tier === 'top3' ? 'bg-[#E2EFDA]' : 'bg-[#DDEBF7]';
                return (
                  <tr key={item.rowId} className={tierBg}>
                    {item.isFirstInRank && (
                      <td
                        rowSpan={item.rankSpan}
                        className="border border-slate-900 px-2.5 py-0.5 text-center font-semibold tabular-nums w-9 align-middle"
                      >
                        {item.rank}
                      </td>
                    )}
                    <td className="border border-slate-900 px-2 py-0.5 text-slate-900">
                      {item.name}
                    </td>
                    <td className="border border-slate-900 px-3 py-0.5 text-center font-bold text-red-600 tabular-nums w-12">
                      {item.total}
                    </td>
                  </tr>
                );
              })}
              {recapRows.length === 0 && (
                <tr>
                  <td colSpan={3} className="border border-slate-900 px-3 py-2 text-slate-500">
                    No perfect attendance months recorded.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="text-[11px] space-y-1 pt-0.5">
          <p className="italic font-medium text-slate-900">*Legend</p>
          <div className="flex items-center gap-2">
            <span
              className="w-8 h-4 border border-slate-900 bg-[#FCE4D6] inline-block shrink-0"
              aria-hidden="true"
            />
            <input
              type="text"
              value={sheet.meta.peachLegend}
              onChange={(e) =>
                onUpdateSheet({ ...sheet, meta: { ...sheet.meta, peachLegend: e.target.value } })
              }
              aria-label="Peach highlight legend"
              className="italic text-slate-800 bg-transparent border border-transparent hover:border-slate-200 focus:border-[#107C41] focus:outline-none rounded px-1 w-56"
            />
          </div>
          <div className="flex items-center gap-2">
            <span
              className="w-8 h-4 border border-slate-900 bg-[#FEF08A] inline-block shrink-0"
              aria-hidden="true"
            />
            <input
              type="text"
              value={sheet.meta.yellowLegend}
              onChange={(e) =>
                onUpdateSheet({ ...sheet, meta: { ...sheet.meta, yellowLegend: e.target.value } })
              }
              aria-label="Yellow highlight legend"
              className="italic text-slate-800 bg-transparent border border-transparent hover:border-slate-200 focus:border-[#107C41] focus:outline-none rounded px-1 w-56"
            />
          </div>
          <p className="no-print text-[10px] text-slate-500 pt-1">
            Tip: Click any row and choose Fill Color in the toolbar to mark peach or yellow.
          </p>
        </div>
      </div>

      <SheetSignatories
        signatories={sheet.signatories}
        onChange={(signatories) => onUpdateSheet({ ...sheet, signatories })}
      />
      </div>
    </div>
  );
}
