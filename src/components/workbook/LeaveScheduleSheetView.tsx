import { Trash2 } from 'lucide-react';
import type {
  ColumnFilterState,
  ColumnSortState,
  LeaveScheduleRow,
  LeaveScheduleSheet,
  ScheduleDateField,
  SheetRowColor,
} from '../../types/workbook';
import {
  applySheetFiltersAndSort,
  getRowColorBgClass,
  normalizeSheetDateInput,
  type FilterColumnKind,
} from '../../utils/workbookEngine';
import { ExcelFilterHeaderCell } from './ExcelColumnFilterMenu';
import { SheetHeaderBlock, SheetSignatories } from './SheetFrameParts';

export const SCHEDULE_DATE_COLUMNS: readonly { key: ScheduleDateField; label: string }[] = [
  { key: 'fl1', label: 'FL #1' },
  { key: 'fl2', label: 'FL #2' },
  { key: 'fl3', label: 'FL #3' },
  { key: 'fl4', label: 'FL #4' },
  { key: 'fl5', label: 'FL #5' },
  { key: 'spcl1', label: 'SPCL #1' },
  { key: 'spcl2', label: 'SPCL #2' },
  { key: 'spcl3', label: 'SPCL #3' },
];

const DATE_FIELD_SET = new Set<string>(SCHEDULE_DATE_COLUMNS.map((c) => c.key));

interface LeaveScheduleSheetViewProps {
  sheet: LeaveScheduleSheet;
  filters: Record<string, ColumnFilterState>;
  sort: ColumnSortState | null;
  selectedRowId: string | null;
  selectedColKey: string | null;
  onSelectCell: (rowId: string, colKey: string | null) => void;
  onUpdateSheet: (next: LeaveScheduleSheet) => void;
  onSetFilter: (columnKey: string, next: ColumnFilterState | undefined) => void;
  onSetSort: (next: ColumnSortState | null) => void;
  onExportVisibleCsv: () => void;
  onExportVisibleExcel: () => void;
}

export function getScheduleCellValue(row: LeaveScheduleRow, key: string): string {
  if (key === 'no') return String(row.no);
  if (key === 'name') return row.name;
  if (DATE_FIELD_SET.has(key)) return row[key as ScheduleDateField] ?? '';
  return '';
}

export function getScheduleCellColor(row: LeaveScheduleRow, key: string): SheetRowColor {
  if (row.cellColors && key in row.cellColors && row.cellColors[key] !== undefined) {
    return row.cellColors[key];
  }
  return row.color ?? '';
}

export function getScheduleColumnKind(key: string): FilterColumnKind {
  if (key === 'no') return 'number';
  if (key === 'name') return 'text';
  return 'date';
}

export function LeaveScheduleSheetView({
  sheet,
  filters,
  sort,
  selectedRowId,
  selectedColKey,
  onSelectCell,
  onUpdateSheet,
  onSetFilter,
  onSetSort,
  onExportVisibleCsv,
  onExportVisibleExcel,
}: LeaveScheduleSheetViewProps) {
  const visibleRows = applySheetFiltersAndSort({
    rows: sheet.rows,
    filters,
    sort,
    getCellValue: getScheduleCellValue,
    getCellColor: getScheduleCellColor,
    getColumnKind: getScheduleColumnKind,
  });

  const getAvailableForColumn = (colKey: string) => {
    const cross = applySheetFiltersAndSort({
      rows: sheet.rows,
      filters,
      sort: null,
      getCellValue: getScheduleCellValue,
      getCellColor: getScheduleCellColor,
      getColumnKind: getScheduleColumnKind,
      ignoreColumnKey: colKey,
    });
    return {
      values: cross.map((r) => getScheduleCellValue(r, colKey)),
      colors: cross.map((r): SheetRowColor => getScheduleCellColor(r, colKey)),
    };
  };

  const updateRow = (rowId: string, patch: Partial<LeaveScheduleRow>) => {
    onUpdateSheet({
      ...sheet,
      rows: sheet.rows.map((r) => (r.id === rowId ? { ...r, ...patch } : r)),
    });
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
        kind={getScheduleColumnKind(key)}
        availableValues={avail.values}
        availableColors={avail.colors}
        filter={filters[key]}
        sort={sort}
        onApplyFilter={(next) => onSetFilter(key, next)}
        onApplySort={onSetSort}
        onExportVisibleCsv={onExportVisibleCsv}
        onExportVisibleExcel={onExportVisibleExcel}
        align={align}
        prominentTrigger
      />
    );
  };

  return (
    <div className="min-w-[1060px] wb-print-wide wb-print-schedule">
      <SheetHeaderBlock
        officeName={sheet.officeName}
        officeAddress={sheet.officeAddress}
        title={sheet.title}
        subtitle={sheet.subtitle}
        onChangeField={(field, value) => onUpdateSheet({ ...sheet, [field]: value })}
      />

      {sheet.rows.length > 0 &&
        sheet.rows.every((row) =>
          SCHEDULE_DATE_COLUMNS.every((col) => !(row[col.key] ?? '').trim()),
        ) && (
          <p className="no-print text-[11px] text-slate-500 text-center mb-2">
            No FL/SPCL dates recorded yet for this period. Enter dates as DD/MM/YYYY or click Sync from Cards to pull FL/SPCL dates from Leave Cards.
          </p>
        )}

      <table
        className="w-full border-collapse text-[11px]"
        data-testid="sheet-table-schedule"
      >
        <colgroup>
          <col className="w-[50px] wb-sched-no" />
          <col className="w-[235px] wb-sched-name" />
          {SCHEDULE_DATE_COLUMNS.map((col) => (
            <col key={col.key} className="w-[96px] wb-sched-date" />
          ))}
          <col className="no-print w-7" />
        </colgroup>
        <thead>
          <tr className="bg-white">
            <th className="border border-slate-900 px-1 py-1 w-[50px]">
              {renderFilterHeader('no', 'NO')}
            </th>
            <th className="border border-slate-900 px-1.5 py-1 min-w-[235px]">
              {renderFilterHeader('name', 'NAME OF EMPLOYEES', 'center')}
            </th>
            {SCHEDULE_DATE_COLUMNS.map((col) => (
              <th key={col.key} className="border border-slate-900 px-1 py-1 w-[96px]">
                {renderFilterHeader(col.key, col.label)}
              </th>
            ))}
            <th className="no-print border-0 w-7 bg-white" aria-label="Row actions" />
          </tr>
        </thead>
        <tbody>
          {visibleRows.map((row) => {
            const isRowSelected = selectedRowId === row.id;
            const noBg = getRowColorBgClass(getScheduleCellColor(row, 'no'));
            const nameBg = getRowColorBgClass(getScheduleCellColor(row, 'name'));
            return (
              <tr key={row.id} className="group">
                <td
                  onClick={() => onSelectCell(row.id, null)}
                  className={`border border-slate-900 p-0 ${noBg} ${
                    isRowSelected && selectedColKey === null ? 'ring-1 ring-inset ring-[#107C41]' : ''
                  }`}
                >
                  <input
                    type="number"
                    value={row.no}
                    onFocus={() => onSelectCell(row.id, null)}
                    onChange={(e) =>
                      updateRow(row.id, { no: Math.max(0, Number.parseInt(e.target.value, 10) || 0) })
                    }
                    aria-label={`Row number ${row.no}`}
                    className="w-full text-center tabular-nums px-1 py-0.5 bg-transparent focus:bg-white focus:outline-none focus:ring-1 focus:ring-inset focus:ring-[#107C41]"
                  />
                </td>
                <td
                  onClick={() => onSelectCell(row.id, 'name')}
                  className={`border border-slate-900 p-0 ${nameBg} ${
                    isRowSelected && selectedColKey === 'name' ? 'ring-2 ring-inset ring-[#107C41]' : ''
                  }`}
                >
                  <input
                    type="text"
                    value={row.name}
                    onFocus={() => onSelectCell(row.id, 'name')}
                    onChange={(e) => updateRow(row.id, { name: e.target.value })}
                    aria-label={`Employee name ${row.no}`}
                    className="w-full text-left px-1.5 py-0.5 bg-transparent focus:bg-white focus:outline-none"
                  />
                </td>
                {SCHEDULE_DATE_COLUMNS.map((col) => {
                  const cellBg = getRowColorBgClass(getScheduleCellColor(row, col.key));
                  const isCellSelected = isRowSelected && selectedColKey === col.key;
                  return (
                    <td
                      key={col.key}
                      onClick={() => onSelectCell(row.id, col.key)}
                      className={`border border-slate-900 p-0 ${cellBg} ${
                        isCellSelected ? 'ring-2 ring-inset ring-[#107C41]' : ''
                      }`}
                    >
                      <input
                        type="text"
                        value={row[col.key]}
                        placeholder="DD/MM/YYYY"
                        onFocus={() => onSelectCell(row.id, col.key)}
                        onChange={(e) => updateRow(row.id, { [col.key]: e.target.value })}
                        onBlur={(e) => {
                          const normalized = normalizeSheetDateInput(e.target.value);
                          if (normalized !== row[col.key]) {
                            updateRow(row.id, { [col.key]: normalized });
                          }
                        }}
                        aria-label={`${row.name} ${col.label}`}
                        className="w-full text-center tabular-nums px-1 py-0.5 bg-transparent placeholder:text-slate-300 focus:bg-white focus:outline-none"
                      />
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
              <td colSpan={10} className="border border-slate-900 py-6 text-center text-slate-500">
                No rows match the active filters.
              </td>
            </tr>
          )}
        </tbody>
      </table>

      <div className="print:break-inside-avoid">
        {/* Footer Notes */}
        {sheet.footerNotes.length > 0 && (
          <div className="mt-2.5 space-y-0.5 text-[10.5px] italic text-slate-900 print:mt-1.5 print:text-[8.5px]">
            {sheet.footerNotes.map((note, idx) => (
              <input
                key={`sched-note-${idx}`}
                type="text"
                value={note}
                onChange={(e) => {
                  const next = sheet.footerNotes.map((n, i) => (i === idx ? e.target.value : n));
                  onUpdateSheet({ ...sheet, footerNotes: next });
                }}
                aria-label={`Footer note ${idx + 1}`}
                className={`w-full bg-transparent border border-transparent hover:border-slate-200 focus:border-[#107C41] focus:outline-none rounded px-0.5 ${
                  idx < 2 ? 'font-medium' : ''
                }`}
              />
            ))}
          </div>
        )}

        <SheetSignatories
          signatories={sheet.signatories}
          onChange={(signatories) => onUpdateSheet({ ...sheet, signatories })}
        />
      </div>
    </div>
  );
}
