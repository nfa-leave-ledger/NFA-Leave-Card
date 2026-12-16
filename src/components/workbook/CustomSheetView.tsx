import { Trash2, X } from 'lucide-react';
import { MAX_CUSTOM_COLUMNS } from '../../data/seedWorkbook';
import type {
  ColumnFilterState,
  ColumnSortState,
  CustomSheet,
  CustomSheetColumn,
  CustomSheetRow,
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

interface CustomSheetViewProps {
  sheet: CustomSheet;
  filters: Record<string, ColumnFilterState>;
  sort: ColumnSortState | null;
  selectedRowId: string | null;
  selectedColKey: string | null;
  onSelectCell: (rowId: string, colKey: string | null) => void;
  onUpdateSheet: (next: CustomSheet) => void;
  onSetFilter: (columnKey: string, next: ColumnFilterState | undefined) => void;
  onSetSort: (next: ColumnSortState | null) => void;
  onExportVisibleCsv: () => void;
  onExportVisibleExcel: () => void;
}

export function getCustomCellValue(row: CustomSheetRow, key: string): string {
  if (key === 'no') return String(row.no);
  return row.cells[key] ?? '';
}

export function getCustomCellColor(row: CustomSheetRow, key: string): SheetRowColor {
  if (row.cellColors && key in row.cellColors && row.cellColors[key] !== undefined) {
    return row.cellColors[key];
  }
  return row.color ?? '';
}

export function makeCustomColumnKindGetter(
  columns: CustomSheetColumn[],
): (key: string) => FilterColumnKind {
  const byKey = new Map(columns.map((c) => [c.key, c.kind]));
  return (key: string) => {
    if (key === 'no') return 'number';
    return byKey.get(key) ?? 'text';
  };
}

export function CustomSheetView({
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
}: CustomSheetViewProps) {
  const columns = sheet.meta.columns;
  const getColumnKind = makeCustomColumnKindGetter(columns);

  const visibleRows = applySheetFiltersAndSort({
    rows: sheet.rows,
    filters,
    sort,
    getCellValue: getCustomCellValue,
    getCellColor: getCustomCellColor,
    getColumnKind,
  });

  const getAvailableForColumn = (colKey: string) => {
    const cross = applySheetFiltersAndSort({
      rows: sheet.rows,
      filters,
      sort: null,
      getCellValue: getCustomCellValue,
      getCellColor: getCustomCellColor,
      getColumnKind,
      ignoreColumnKey: colKey,
    });
    return {
      values: cross.map((r) => getCustomCellValue(r, colKey)),
      colors: cross.map((r): SheetRowColor => getCustomCellColor(r, colKey)),
    };
  };

  const updateRowNo = (rowId: string, no: number) => {
    onUpdateSheet({
      ...sheet,
      rows: sheet.rows.map((r) => (r.id === rowId ? { ...r, no } : r)),
    });
  };

  const updateCell = (rowId: string, colKey: string, value: string) => {
    onUpdateSheet({
      ...sheet,
      rows: sheet.rows.map((r) =>
        r.id === rowId ? { ...r, cells: { ...r.cells, [colKey]: value } } : r,
      ),
    });
  };

  const deleteRow = (rowId: string) => {
    onUpdateSheet({
      ...sheet,
      rows: sheet.rows.filter((r) => r.id !== rowId),
    });
  };

  const renameColumn = (colKey: string, label: string) => {
    onUpdateSheet({
      ...sheet,
      meta: {
        ...sheet.meta,
        columns: columns.map((c) => (c.key === colKey ? { ...c, label: label.slice(0, 60) } : c)),
      },
    });
  };

  const removeColumn = (colKey: string) => {
    if (columns.length <= 1) return;
    onUpdateSheet({
      ...sheet,
      meta: {
        ...sheet.meta,
        columns: columns.filter((c) => c.key !== colKey),
      },
      rows: sheet.rows.map((r) => {
        const nextCells = { ...r.cells };
        delete nextCells[colKey];
        const nextColors = r.cellColors ? { ...r.cellColors } : undefined;
        if (nextColors) {
          delete nextColors[colKey];
        }
        return nextColors ? { ...r, cells: nextCells, cellColors: nextColors } : { ...r, cells: nextCells };
      }),
    });
    onSetFilter(colKey, undefined);
    if (sort?.columnKey === colKey) {
      onSetSort(null);
    }
  };

  const noAvail = getAvailableForColumn('no');
  const isDense = columns.length > 10;

  return (
    <div className={`min-w-full wb-print-wide wb-print-custom ${isDense ? 'wb-print-dense' : ''}`}>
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
          data-testid="sheet-table-custom"
        >
          <colgroup>
            <col className="w-[48px] wb-cust-no" />
            {columns.map((col) => (
              <col key={col.key} className="min-w-[130px] wb-cust-data" />
            ))}
            <col className="no-print w-[28px]" />
          </colgroup>
          <thead>
            <tr className="bg-slate-50/70">
              <th className="border border-slate-900 px-1 py-1 w-[48px]">
                <ExcelFilterHeaderCell
                  columnKey="no"
                  columnLabel="NO"
                  kind="number"
                  availableValues={noAvail.values}
                  availableColors={noAvail.colors}
                  filter={filters.no}
                  sort={sort}
                  onApplyFilter={(next) => onSetFilter('no', next)}
                  onApplySort={onSetSort}
                  onExportVisibleCsv={onExportVisibleCsv}
                  onExportVisibleExcel={onExportVisibleExcel}
                  compact
                />
              </th>
              {columns.map((col) => {
                const avail = getAvailableForColumn(col.key);
                return (
                  <th
                    key={col.key}
                    className="group/col border border-slate-900 px-1 py-1 min-w-[130px]"
                  >
                    <div className="flex items-center gap-0.5 min-w-0">
                      <ExcelFilterHeaderCell
                        columnKey={col.key}
                        columnLabel={col.label || col.key}
                        kind={col.kind}
                        availableValues={avail.values}
                        availableColors={avail.colors}
                        filter={filters[col.key]}
                        sort={sort}
                        onApplyFilter={(next) => onSetFilter(col.key, next)}
                        onApplySort={onSetSort}
                        onExportVisibleCsv={onExportVisibleCsv}
                        onExportVisibleExcel={onExportVisibleExcel}
                        compact
                        labelNode={
                          <input
                            type="text"
                            value={col.label}
                            maxLength={60}
                            onChange={(e) => renameColumn(col.key, e.target.value)}
                            onBlur={(e) => {
                              if (!e.target.value.trim()) {
                                renameColumn(col.key, 'Column');
                              }
                            }}
                            aria-label={`Column header ${col.label || col.key}`}
                            data-testid={`custom-col-header-${col.key}`}
                            className="flex-1 min-w-0 w-full text-center font-bold text-[10.5px] uppercase text-slate-900 bg-transparent px-0.5 py-0 border border-transparent hover:border-slate-300 focus:border-[#107C41] focus:bg-white focus:outline-none rounded-sm"
                          />
                        }
                      />
                      {columns.length > 1 && (
                        <button
                          type="button"
                          onClick={() => removeColumn(col.key)}
                          title={`Remove column "${col.label}"`}
                          aria-label={`Remove column ${col.label}`}
                          className="wb-cell-btn no-print shrink-0 opacity-0 group-hover/col:opacity-100 focus:opacity-100 p-0.5 rounded text-slate-400 hover:text-red-600 hover:bg-red-50 transition-opacity"
                        >
                          <X className="w-2.5 h-2.5" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </th>
                );
              })}
              <th className="no-print border-0 w-7 bg-white" aria-label="Row actions" />
            </tr>
          </thead>
          <tbody>
            {visibleRows.map((row) => {
              const isRowSelected = selectedRowId === row.id;
              const noBg = getRowColorBgClass(getCustomCellColor(row, 'no'));
              return (
                <tr key={row.id} className="group">
                  <td
                    onClick={() => onSelectCell(row.id, null)}
                    className={`border border-slate-900 p-0 ${noBg} ${
                      isRowSelected && selectedColKey === null
                        ? 'ring-1 ring-inset ring-[#107C41]'
                        : ''
                    }`}
                  >
                    <input
                      type="number"
                      value={row.no}
                      onFocus={() => onSelectCell(row.id, null)}
                      onChange={(e) =>
                        updateRowNo(row.id, Math.max(0, Number.parseInt(e.target.value, 10) || 0))
                      }
                      aria-label={`Row number ${row.no}`}
                      className="w-full text-center tabular-nums px-1 py-1 bg-transparent focus:bg-white focus:outline-none focus:ring-1 focus:ring-inset focus:ring-[#107C41]"
                    />
                  </td>
                  {columns.map((col) => {
                    const val = row.cells[col.key] ?? '';
                    const cellBg = getRowColorBgClass(getCustomCellColor(row, col.key));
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
                          value={val}
                          onFocus={() => onSelectCell(row.id, col.key)}
                          onChange={(e) => updateCell(row.id, col.key, e.target.value)}
                          onBlur={(e) => {
                            if (col.kind === 'date') {
                              const normalized = normalizeSheetDateInput(e.target.value);
                              if (normalized !== val) {
                                updateCell(row.id, col.key, normalized);
                              }
                            }
                          }}
                          aria-label={`Row ${row.no} ${col.label}`}
                          data-testid={`custom-cell-${row.id}-${col.key}`}
                          className="w-full text-left px-1.5 py-1 bg-transparent text-slate-900 focus:bg-white focus:outline-none"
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
                      aria-label={`Delete row ${row.no}`}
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
                <td
                  colSpan={columns.length + 1}
                  className="border border-slate-900 py-6 text-center text-slate-500"
                >
                  No rows match the active filters.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <p className="no-print mt-1.5 text-[10px] text-slate-500">
        Click any column heading to rename it ({columns.length}/{MAX_CUSTOM_COLUMNS} columns).
      </p>

      <SheetSignatories
        signatories={sheet.signatories}
        onChange={(signatories) => onUpdateSheet({ ...sheet, signatories })}
      />
    </div>
  );
}
