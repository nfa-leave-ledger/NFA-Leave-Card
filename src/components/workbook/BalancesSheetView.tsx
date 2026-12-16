import { Trash2 } from 'lucide-react';
import type {
  BalanceRow,
  BalanceSheet,
  ColumnFilterState,
  ColumnSortState,
  SheetRowColor,
} from '../../types/workbook';
import {
  applySheetFiltersAndSort,
  formatFixed3,
  getRowColorBgClass,
  parseNumericText,
  type FilterColumnKind,
} from '../../utils/workbookEngine';
import { ExcelFilterHeaderCell } from './ExcelColumnFilterMenu';
import { FormattedNumberInput, SheetHeaderBlock } from './SheetFrameParts';

interface BalancesSheetViewProps {
  sheet: BalanceSheet;
  filters: Record<string, ColumnFilterState>;
  sort: ColumnSortState | null;
  selectedRowId: string | null;
  onSelectRow: (rowId: string) => void;
  onUpdateSheet: (next: BalanceSheet) => void;
  onSetFilter: (columnKey: string, next: ColumnFilterState | undefined) => void;
  onSetSort: (next: ColumnSortState | null) => void;
  onExportVisibleCsv: () => void;
  onExportVisibleExcel: () => void;
}

export function getBalanceCellValue(row: BalanceRow, key: string): string {
  switch (key) {
    case 'empNo':
      return String(row.empNo);
    case 'name':
      return row.name;
    case 'sl':
      return formatFixed3(row.sl);
    case 'vl':
      return formatFixed3(row.vl);
    case 'remarks':
      return row.remarks;
    default:
      return '';
  }
}

export function getBalanceColumnKind(key: string): FilterColumnKind {
  return key === 'empNo' || key === 'sl' || key === 'vl' ? 'number' : 'text';
}

export function BalancesSheetView({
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
}: BalancesSheetViewProps) {
  const visibleRows = applySheetFiltersAndSort({
    rows: sheet.rows,
    filters,
    sort,
    getCellValue: getBalanceCellValue,
    getCellColor: (r) => r.color ?? '',
    getColumnKind: getBalanceColumnKind,
  });

  const getAvailableForColumn = (colKey: string) => {
    const cross = applySheetFiltersAndSort({
      rows: sheet.rows,
      filters,
      sort: null,
      getCellValue: getBalanceCellValue,
      getCellColor: (r) => r.color ?? '',
      getColumnKind: getBalanceColumnKind,
      ignoreColumnKey: colKey,
    });
    return {
      values: cross.map((r) => getBalanceCellValue(r, colKey)),
      colors: cross.map((r): SheetRowColor => r.color ?? ''),
    };
  };

  const updateRow = (rowId: string, patch: Partial<BalanceRow>) => {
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
        kind={getBalanceColumnKind(key)}
        availableValues={avail.values}
        availableColors={avail.colors}
        filter={filters[key]}
        sort={sort}
        onApplyFilter={(next) => onSetFilter(key, next)}
        onApplySort={onSetSort}
        onExportVisibleCsv={onExportVisibleCsv}
        onExportVisibleExcel={onExportVisibleExcel}
        align={align}
      />
    );
  };

  return (
    <div className="max-w-[720px] mx-auto print:max-w-none print:w-full wb-print-balances">
      <SheetHeaderBlock
        showAgency={false}
        officeName={sheet.officeName}
        officeAddress={sheet.officeAddress}
        title={sheet.title}
        subtitle={sheet.subtitle}
        onChangeField={(field, value) => onUpdateSheet({ ...sheet, [field]: value })}
      />

      <div className="overflow-x-auto print:overflow-visible">
        <table
          className="w-full border-collapse text-[12px]"
          data-testid="sheet-table-balances"
        >
          <colgroup>
            <col className="w-[64px] wb-bal-no" />
            <col className="w-[230px] wb-bal-name" />
            <col className="w-[112px] wb-bal-sl" />
            <col className="w-[112px] wb-bal-vl" />
            <col className="w-[150px] wb-bal-rem" />
            <col className="no-print w-7" />
          </colgroup>
          <thead>
            <tr className="bg-white">
              <th className="border border-slate-900 px-1.5 py-1.5 w-[64px]">
                {renderFilterHeader('empNo', 'EMP NO.')}
              </th>
              <th className="border border-slate-900 px-2 py-1.5 min-w-[230px]">
                {renderFilterHeader('name', 'NAME OF EMPLOYEES', 'center')}
              </th>
              <th className="border border-slate-900 px-2 py-1.5 w-[112px]">
                {renderFilterHeader('sl', 'SL')}
              </th>
              <th className="border border-slate-900 px-2 py-1.5 w-[112px]">
                {renderFilterHeader('vl', 'VL')}
              </th>
              <th className="border border-slate-900 px-2 py-1.5 w-[150px]">
                {renderFilterHeader('remarks', 'REMARKS')}
              </th>
              <th className="no-print border-0 w-7 bg-white" aria-label="Row actions" />
            </tr>
          </thead>
          <tbody>
            {visibleRows.map((row) => {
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
                      value={row.empNo}
                      onChange={(e) =>
                        updateRow(row.id, { empNo: Math.max(0, Number.parseInt(e.target.value, 10) || 0) })
                      }
                      aria-label={`Employee number row ${row.empNo}`}
                      className="w-full text-center tabular-nums px-1 py-1 bg-transparent focus:bg-white focus:outline-none focus:ring-1 focus:ring-inset focus:ring-[#107C41]"
                    />
                  </td>
                  <td className="border border-slate-900 p-0">
                    <input
                      type="text"
                      value={row.name}
                      onChange={(e) => updateRow(row.id, { name: e.target.value })}
                      aria-label={`Employee name row ${row.empNo}`}
                      className="w-full text-left px-2 py-1 bg-transparent focus:bg-white focus:outline-none focus:ring-1 focus:ring-inset focus:ring-[#107C41]"
                    />
                  </td>
                  <td className="border border-slate-900 p-0">
                    <FormattedNumberInput
                      value={String(row.sl)}
                      formatted={formatFixed3(row.sl)}
                      ariaLabel={`SL balance for ${row.name}`}
                      onCommit={(raw) => updateRow(row.id, { sl: parseNumericText(raw) })}
                      className="w-full text-center tabular-nums px-1.5 py-1 bg-transparent focus:bg-white focus:outline-none focus:ring-1 focus:ring-inset focus:ring-[#107C41]"
                    />
                  </td>
                  <td className="border border-slate-900 p-0">
                    <FormattedNumberInput
                      value={String(row.vl)}
                      formatted={formatFixed3(row.vl)}
                      ariaLabel={`VL balance for ${row.name}`}
                      onCommit={(raw) => updateRow(row.id, { vl: parseNumericText(raw) })}
                      className="w-full text-center tabular-nums px-1.5 py-1 bg-transparent focus:bg-white focus:outline-none focus:ring-1 focus:ring-inset focus:ring-[#107C41]"
                    />
                  </td>
                  <td className="border border-slate-900 p-0 bg-[#FCE59B]">
                    <input
                      type="text"
                      value={row.remarks}
                      onChange={(e) => updateRow(row.id, { remarks: e.target.value })}
                      aria-label={`Remarks for ${row.name}`}
                      className="w-full text-left px-2 py-1 bg-transparent focus:bg-amber-100/80 focus:outline-none focus:ring-1 focus:ring-inset focus:ring-[#107C41]"
                    />
                  </td>
                  <td className="no-print border-0 bg-white pl-1 align-middle">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        deleteRow(row.id);
                      }}
                      aria-label={`Delete ${row.name || 'row'}`}
                      className="wb-cell-btn opacity-0 group-hover:opacity-100 focus:opacity-100 p-1 rounded text-slate-400 hover:text-red-600 hover:bg-red-50 transition-opacity"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </td>
                </tr>
              );
            })}
            {visibleRows.length === 0 && (
              <tr>
                <td colSpan={5} className="border border-slate-900 py-6 text-center text-slate-500">
                  No rows match the active filters.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
