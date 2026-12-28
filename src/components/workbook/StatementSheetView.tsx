import { useEffect, useRef, useState } from 'react';
import { Trash2 } from 'lucide-react';
import type {
  ColumnFilterState,
  ColumnSortState,
  SheetRowColor,
  StatementRow,
  StatementSheet,
} from '../../types/workbook';
import {
  DEFAULT_CONSTANT_FACTOR,
  applySheetFiltersAndSort,
  computeStatementRow,
  computeStatementTotals,
  formatCompactDecimal,
  formatCurrency,
  formatFixed2,
  formatFixed3,
  getRowColorBgClass,
  parseNullableNumericText,
  parseNumericText,
  type FilterColumnKind,
} from '../../utils/workbookEngine';
import { employeeNamesMatch } from '../../utils/sheetCardLinker';
import { ExcelFilterHeaderCell } from './ExcelColumnFilterMenu';
import { SheetHeaderBlock, SheetSignatories } from './SheetFrameParts';

interface StatementSheetViewProps {
  sheet: StatementSheet;
  filters: Record<string, ColumnFilterState>;
  sort: ColumnSortState | null;
  selectedRowId: string | null;
  highlightEmployeeName?: string | null;
  onSelectRow: (rowId: string) => void;
  onUpdateSheet: (next: StatementSheet) => void;
  onSetFilter: (columnKey: string, next: ColumnFilterState | undefined) => void;
  onSetSort: (next: ColumnSortState | null) => void;
  onExportVisibleCsv: () => void;
  onExportVisibleExcel: () => void;
}

function FormattedCellInput({
  value,
  formatted,
  ariaLabel,
  align = 'right',
  onCommit,
}: {
  value: string;
  formatted: string;
  ariaLabel: string;
  align?: 'right' | 'center';
  onCommit: (raw: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);

  return (
    <input
      type="text"
      inputMode="decimal"
      value={editing ? draft : formatted}
      onFocus={() => {
        setDraft(value);
        setEditing(true);
      }}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        setEditing(false);
        if (draft !== value) {
          onCommit(draft);
        }
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.currentTarget.blur();
        } else if (e.key === 'Escape') {
          setDraft(value);
          setEditing(false);
        }
      }}
      aria-label={ariaLabel}
      className={`w-full bg-transparent px-1.5 py-0.5 text-[11px] tabular-nums focus:bg-white focus:outline-none focus:ring-1 focus:ring-inset focus:ring-[#107C41] ${
        align === 'center' ? 'text-center' : 'text-right'
      }`}
    />
  );
}

export function getStatementCellValue(row: StatementRow, key: string): string {
  const calc = computeStatementRow(row);
  switch (key) {
    case 'empNo':
      return String(row.empNo);
    case 'name':
      return row.name;
    case 'basicSalary':
      return formatCurrency(row.basicSalary);
    case 'slCurrent':
      return formatCompactDecimal(row.slCurrent);
    case 'vlCurrent':
      return formatCompactDecimal(row.vlCurrent);
    case 'slPrevious':
      return row.slPrevious !== null ? formatFixed3(row.slPrevious) : '';
    case 'vlPrevious':
      return row.vlPrevious !== null ? formatFixed3(row.vlPrevious) : '';
    case 'varianceSl':
      return formatFixed2(calc.varianceSl);
    case 'varianceVl':
      return formatFixed2(calc.varianceVl);
    case 'total':
      return formatFixed2(calc.total);
    case 'amount':
      return formatCurrency(calc.amount);
    default:
      return '';
  }
}

export function getStatementColumnKind(key: string): FilterColumnKind {
  return key === 'name' ? 'text' : 'number';
}

export function StatementSheetView({
  sheet,
  filters,
  sort,
  selectedRowId,
  highlightEmployeeName,
  onSelectRow,
  onUpdateSheet,
  onSetFilter,
  onSetSort,
  onExportVisibleCsv,
  onExportVisibleExcel,
}: StatementSheetViewProps) {
  const highlightedRowRef = useRef<HTMLTableRowElement | null>(null);

  useEffect(() => {
    if (highlightEmployeeName && highlightedRowRef.current) {
      highlightedRowRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [highlightEmployeeName, sheet.sheetId]);
  const visibleRows = applySheetFiltersAndSort({
    rows: sheet.rows,
    filters,
    sort,
    getCellValue: getStatementCellValue,
    getCellColor: (r) => r.color ?? '',
    getColumnKind: getStatementColumnKind,
  });

  const totals = computeStatementTotals(visibleRows);

  const getAvailableForColumn = (colKey: string) => {
    const cross = applySheetFiltersAndSort({
      rows: sheet.rows,
      filters,
      sort: null,
      getCellValue: getStatementCellValue,
      getCellColor: (r) => r.color ?? '',
      getColumnKind: getStatementColumnKind,
      ignoreColumnKey: colKey,
    });
    return {
      values: cross.map((r) => getStatementCellValue(r, colKey)),
      colors: cross.map((r): SheetRowColor => r.color ?? ''),
    };
  };

  const updateRow = (rowId: string, patch: Partial<StatementRow>) => {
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

  const renderFilterHeader = (key: string, label: string, compact = true) => {
    const avail = getAvailableForColumn(key);
    return (
      <ExcelFilterHeaderCell
        columnKey={key}
        columnLabel={label}
        kind={getStatementColumnKind(key)}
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
    <div className="min-w-[1040px] wb-print-wide wb-print-statement">
      <SheetHeaderBlock
        officeName={sheet.officeName}
        officeAddress={sheet.officeAddress}
        title={sheet.title}
        subtitle={sheet.subtitle}
        onChangeField={(field, value) => onUpdateSheet({ ...sheet, [field]: value })}
      />

      <table
        className="w-full border-collapse text-[11px]"
        data-testid="sheet-table-statement"
      >
        <colgroup>
          <col className="w-[52px] wb-stmt-c1" />
          <col className="w-[205px] wb-stmt-c2" />
          <col className="w-[106px] wb-stmt-c3" />
          <col className="w-[74px] wb-stmt-c4" />
          <col className="w-[74px] wb-stmt-c5" />
          <col className="w-[74px] wb-stmt-c6" />
          <col className="w-[74px] wb-stmt-c7" />
          <col className="w-[64px] wb-stmt-c8" />
          <col className="w-[64px] wb-stmt-c9" />
          <col className="w-[72px] wb-stmt-c10" />
          <col className="w-[84px] wb-stmt-c11" />
          <col className="w-[108px] wb-stmt-c12" />
          <col className="no-print w-7" />
        </colgroup>
        <thead>
          <tr className="bg-slate-50/70">
            <th rowSpan={2} className="border border-slate-900 px-1 py-1 w-[52px]">
              {renderFilterHeader('empNo', 'EMP NO.')}
            </th>
            <th rowSpan={2} className="border border-slate-900 px-2 py-1 min-w-[205px]">
              {renderFilterHeader('name', 'NAMES', false)}
            </th>
            <th rowSpan={2} className="border border-slate-900 px-1 py-1 w-[106px]">
              {renderFilterHeader('basicSalary', `BASIC SALARY AS OF ${sheet.meta.salaryAsOf}`)}
            </th>
            <th colSpan={2} className="border border-slate-900 px-1 py-0.5 text-center font-bold text-[10px] leading-tight">
              BALANCE END AS OF {sheet.meta.currentBalanceAsOf}
            </th>
            <th colSpan={2} className="border border-slate-900 px-1 py-0.5 text-center font-bold text-[10px] leading-tight">
              BALANCE END AS OF {sheet.meta.previousBalanceAsOf}
            </th>
            <th colSpan={2} className="border border-slate-900 px-1 py-0.5 text-center font-bold text-[10px]">
              VARIANCE
            </th>
            <th rowSpan={2} className="border border-slate-900 px-1 py-1 w-[72px]">
              {renderFilterHeader('total', 'TOTAL')}
            </th>
            <th rowSpan={2} className="border border-slate-900 px-1 py-1 w-[84px] text-center font-bold text-[9.5px] leading-tight">
              CONSTANT FACTOR
            </th>
            <th rowSpan={2} className="border border-slate-900 px-1 py-1 w-[108px]">
              {renderFilterHeader('amount', 'AMOUNT')}
            </th>
            <th rowSpan={2} className="no-print border-0 w-7 bg-white" aria-label="Row actions" />
          </tr>
          <tr className="bg-slate-50/70 text-[10px] font-bold">
            <th className="border border-slate-900 px-1 py-0.5 w-[74px]">
              {renderFilterHeader('slCurrent', 'SL')}
            </th>
            <th className="border border-slate-900 px-1 py-0.5 w-[74px]">
              {renderFilterHeader('vlCurrent', 'VL')}
            </th>
            <th className="border border-slate-900 px-1 py-0.5 w-[74px]">
              {renderFilterHeader('slPrevious', 'SL')}
            </th>
            <th className="border border-slate-900 px-1 py-0.5 w-[74px]">
              {renderFilterHeader('vlPrevious', 'VL')}
            </th>
            <th className="border border-slate-900 px-1 py-0.5 w-[64px]">
              {renderFilterHeader('varianceSl', 'SL')}
            </th>
            <th className="border border-slate-900 px-1 py-0.5 w-[64px]">
              {renderFilterHeader('varianceVl', 'VL')}
            </th>
          </tr>
        </thead>
        <tbody>
          {visibleRows.map((row) => {
            const calc = computeStatementRow(row);
            const bgClass = getRowColorBgClass(row.color);
            const isSelected = selectedRowId === row.id;
            const isHighlighted = Boolean(
              highlightEmployeeName && employeeNamesMatch(highlightEmployeeName, row.name),
            );

            return (
              <tr
                key={row.id}
                ref={isHighlighted ? highlightedRowRef : undefined}
                data-highlighted={isHighlighted ? 'true' : undefined}
                onClick={() => onSelectRow(row.id)}
                className={`group ${bgClass} ${
                  isHighlighted
                    ? 'bg-emerald-50/90 ring-2 ring-inset ring-[#107C41]'
                    : isSelected
                      ? 'ring-1 ring-inset ring-[#107C41]'
                      : ''
                }`}
              >
                <td className="border border-slate-900 p-0">
                  <input
                    type="number"
                    value={row.empNo}
                    onChange={(e) =>
                      updateRow(row.id, { empNo: Math.max(0, Number.parseInt(e.target.value, 10) || 0) })
                    }
                    aria-label={`Emp no ${row.empNo}`}
                    className="w-full text-center tabular-nums px-1 py-0.5 bg-transparent focus:bg-white focus:outline-none"
                  />
                </td>
                <td className="border border-slate-900 p-0">
                  <input
                    type="text"
                    value={row.name}
                    onChange={(e) => updateRow(row.id, { name: e.target.value })}
                    aria-label={`Name ${row.empNo}`}
                    className="w-full text-left px-1.5 py-0.5 bg-transparent focus:bg-white focus:outline-none"
                  />
                </td>
                <td className="border border-slate-900 p-0">
                  <FormattedCellInput
                    value={String(row.basicSalary)}
                    formatted={formatCurrency(row.basicSalary)}
                    ariaLabel={`Basic salary for ${row.name}`}
                    onCommit={(raw) => updateRow(row.id, { basicSalary: parseNumericText(raw) })}
                  />
                </td>
                <td className="border border-slate-900 p-0">
                  <FormattedCellInput
                    value={row.slCurrent === null ? '' : String(row.slCurrent)}
                    formatted={formatCompactDecimal(row.slCurrent, 4)}
                    ariaLabel={`Current SL for ${row.name}`}
                    onCommit={(raw) =>
                      updateRow(row.id, { slCurrent: parseNullableNumericText(raw) })
                    }
                  />
                </td>
                <td className="border border-slate-900 p-0">
                  <FormattedCellInput
                    value={row.vlCurrent === null ? '' : String(row.vlCurrent)}
                    formatted={formatCompactDecimal(row.vlCurrent, 4)}
                    ariaLabel={`Current VL for ${row.name}`}
                    onCommit={(raw) =>
                      updateRow(row.id, { vlCurrent: parseNullableNumericText(raw) })
                    }
                  />
                </td>
                <td className="border border-slate-900 p-0">
                  <FormattedCellInput
                    value={row.slPrevious === null ? '' : String(row.slPrevious)}
                    formatted={row.slPrevious !== null ? formatFixed3(row.slPrevious) : ''}
                    ariaLabel={`Previous SL for ${row.name}`}
                    onCommit={(raw) =>
                      updateRow(row.id, { slPrevious: parseNullableNumericText(raw) })
                    }
                  />
                </td>
                <td className="border border-slate-900 p-0">
                  <FormattedCellInput
                    value={row.vlPrevious === null ? '' : String(row.vlPrevious)}
                    formatted={row.vlPrevious !== null ? formatFixed3(row.vlPrevious) : ''}
                    ariaLabel={`Previous VL for ${row.name}`}
                    onCommit={(raw) =>
                      updateRow(row.id, { vlPrevious: parseNullableNumericText(raw) })
                    }
                  />
                </td>
                <td className="border border-slate-900 px-1.5 py-0.5 text-right tabular-nums bg-slate-50/50">
                  {formatFixed2(calc.varianceSl)}
                </td>
                <td className="border border-slate-900 px-1.5 py-0.5 text-right tabular-nums bg-slate-50/50">
                  {formatFixed2(calc.varianceVl)}
                </td>
                <td className="border border-slate-900 px-1.5 py-0.5 text-right tabular-nums font-medium bg-slate-50/50">
                  {formatFixed2(calc.total)}
                </td>
                <td className="border border-slate-900 p-0">
                  <FormattedCellInput
                    value={String(row.constantFactor)}
                    formatted={String(row.constantFactor)}
                    ariaLabel={`Constant factor for ${row.name}`}
                    align="center"
                    onCommit={(raw) =>
                      updateRow(row.id, {
                        constantFactor: parseNumericText(raw) || DEFAULT_CONSTANT_FACTOR,
                      })
                    }
                  />
                </td>
                <td className="border border-slate-900 px-1.5 py-0.5 text-right tabular-nums font-medium bg-slate-50/50">
                  {formatCurrency(calc.amount)}
                </td>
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
              <td colSpan={12} className="border border-slate-900 py-6 text-center text-slate-500">
                No rows match the active filters.
              </td>
            </tr>
          )}
        </tbody>
        <tfoot className="print:table-row-group">
          <tr className="font-bold bg-slate-100/80">
            <td className="border border-slate-900 py-1" colSpan={2} />
            <td
              data-testid="statement-total-salary"
              className="border border-slate-900 px-1.5 py-1 text-right tabular-nums"
            >
              {formatCurrency(totals.totalSalary)}
            </td>
            <td className="border border-slate-900 py-1" colSpan={8} />
            <td
              data-testid="statement-total-amount"
              className="border border-slate-900 px-1.5 py-1 text-right tabular-nums"
            >
              {formatCurrency(totals.totalAmount)}
            </td>
            <td className="no-print border-0 bg-white" />
          </tr>
        </tfoot>
      </table>

      <SheetSignatories
        signatories={sheet.signatories}
        onChange={(signatories) => onUpdateSheet({ ...sheet, signatories })}
      />
    </div>
  );
}
