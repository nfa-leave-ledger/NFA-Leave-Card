import { useEffect, useRef } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import type {
  BalanceMeta,
  BalanceRow,
  BalanceSheet,
  ColumnFilterState,
  ColumnSortState,
  SheetRowColor,
  SoloParentBalanceRow,
} from '../../types/workbook';
import {
  DEFAULT_ANNUAL_ENTITLEMENTS,
  applySheetFiltersAndSort,
  computeAnnualBalanceRow,
  computeSoloParentRow,
  createWorkbookRowId,
  getRowColorBgClass,
  type FilterColumnKind,
} from '../../utils/workbookEngine';
import { ExcelFilterHeaderCell } from './ExcelColumnFilterMenu';
import { SheetHeaderBlock } from './SheetFrameParts';

export const ANNUAL_BALANCE_EDITABLE_KEYS = [
  'name',
  'novFl',
  'novSpcl',
  'novWl',
  'decFl',
  'decSpcl',
  'decWl',
  'availedFl',
  'availedSpcl',
  'availedWl',
  'office',
] as const;

type EditableFieldKey = (typeof ANNUAL_BALANCE_EDITABLE_KEYS)[number];

interface AnnualLeaveBalancesSheetViewProps {
  sheet: BalanceSheet;
  filters: Record<string, ColumnFilterState>;
  sort: ColumnSortState | null;
  selectedRowId: string | null;
  selectedColKey: string | null;
  highlightEmployeeName?: string | null;
  onSelectCell: (rowId: string, colKey: string | null) => void;
  onUpdateSheet: (next: BalanceSheet) => void;
  onSetFilter: (columnKey: string, next: ColumnFilterState | undefined) => void;
  onSetSort: (next: ColumnSortState | null) => void;
  onExportVisibleCsv: () => void;
  onExportVisibleExcel: () => void;
}

function normalizeMatch(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function formatNumDisplay(val: number): string {
  if (!Number.isFinite(val)) return '0';
  return Number.isInteger(val) ? String(val) : String(Number(val.toFixed(3)));
}

export function getAnnualBalanceCellValue(
  row: BalanceRow,
  key: string,
  meta?: BalanceMeta | null,
): string {
  const computed = computeAnnualBalanceRow(row, meta);
  switch (key) {
    case 'empNo':
      return String(row.empNo);
    case 'name':
      return row.name;
    case 'novFl':
      return row.novFl ?? '';
    case 'novSpcl':
      return row.novSpcl ?? '';
    case 'novWl':
      return row.novWl ?? '';
    case 'decFl':
      return row.decFl ?? '';
    case 'decSpcl':
      return row.decSpcl ?? '';
    case 'decWl':
      return row.decWl ?? '';
    case 'availedFl':
      return row.availedFl ?? '';
    case 'availedSpcl':
      return row.availedSpcl ?? '';
    case 'availedWl':
      return row.availedWl ?? '';
    case 'remFl':
      return formatNumDisplay(computed.remFl);
    case 'remSpcl':
      return formatNumDisplay(computed.remSpcl);
    case 'remWl':
      return formatNumDisplay(computed.remWl);
    case 'totalRemaining':
      return formatNumDisplay(computed.totalRemaining);
    case 'office':
      return row.office ?? '';
    default:
      return '';
  }
}

export function getAnnualBalanceCellColor(row: BalanceRow, key: string): SheetRowColor {
  if (row.cellColors && key in row.cellColors && row.cellColors[key] !== undefined) {
    return row.cellColors[key];
  }
  return row.color ?? '';
}

export function getAnnualBalanceColumnKind(key: string): FilterColumnKind {
  if (key === 'name' || key === 'office') return 'text';
  return 'number';
}

export function AnnualLeaveBalancesSheetView({
  sheet,
  filters,
  sort,
  selectedRowId,
  selectedColKey,
  highlightEmployeeName,
  onSelectCell,
  onUpdateSheet,
  onSetFilter,
  onSetSort,
  onExportVisibleCsv,
  onExportVisibleExcel,
}: AnnualLeaveBalancesSheetViewProps) {
  const highlightedRowRef = useRef<HTMLTableRowElement | null>(null);
  const targetNorm = highlightEmployeeName ? normalizeMatch(highlightEmployeeName) : '';

  const getCellValue = (row: BalanceRow, key: string) =>
    getAnnualBalanceCellValue(row, key, sheet.meta);

  const visibleRows = applySheetFiltersAndSort({
    rows: sheet.rows,
    filters,
    sort,
    getCellValue,
    getCellColor: getAnnualBalanceCellColor,
    getColumnKind: getAnnualBalanceColumnKind,
  });

  useEffect(() => {
    if (targetNorm && highlightedRowRef.current) {
      highlightedRowRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [targetNorm, sheet.sheetId]);

  const getAvailableForColumn = (colKey: string) => {
    const cross = applySheetFiltersAndSort({
      rows: sheet.rows,
      filters,
      sort: null,
      getCellValue,
      getCellColor: getAnnualBalanceCellColor,
      getColumnKind: getAnnualBalanceColumnKind,
      ignoreColumnKey: colKey,
    });
    return {
      values: cross.map((r) => getCellValue(r, colKey)),
      colors: cross.map((r): SheetRowColor => getAnnualBalanceCellColor(r, colKey)),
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

  const soloParentEntitlement =
    Number.isFinite(sheet.meta.soloParentEntitlement)
      ? Number(sheet.meta.soloParentEntitlement)
      : DEFAULT_ANNUAL_ENTITLEMENTS.soloParentEntitlement;
  const flMax = Number.isFinite(sheet.meta.flEntitlement)
    ? Number(sheet.meta.flEntitlement)
    : DEFAULT_ANNUAL_ENTITLEMENTS.flEntitlement;
  const spclMax = Number.isFinite(sheet.meta.spclEntitlement)
    ? Number(sheet.meta.spclEntitlement)
    : DEFAULT_ANNUAL_ENTITLEMENTS.spclEntitlement;
  const wlMax = Number.isFinite(sheet.meta.wlEntitlement)
    ? Number(sheet.meta.wlEntitlement)
    : DEFAULT_ANNUAL_ENTITLEMENTS.wlEntitlement;

  const soloParentRows: SoloParentBalanceRow[] = sheet.meta.soloParentRows ?? [];

  const updateSoloParentRows = (nextRows: SoloParentBalanceRow[]) => {
    onUpdateSheet({
      ...sheet,
      meta: {
        ...sheet.meta,
        soloParentRows: nextRows,
      },
    });
  };

  const handleAddSoloParentRow = () => {
    updateSoloParentRows([
      ...soloParentRows,
      { id: createWorkbookRowId('sp'), name: '', availed: '' },
    ]);
  };

  const renderFilterHeader = (key: string, label: string, align: 'left' | 'center' = 'center') => {
    const avail = getAvailableForColumn(key);
    return (
      <ExcelFilterHeaderCell
        columnKey={key}
        columnLabel={label}
        kind={getAnnualBalanceColumnKind(key)}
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

  const renderEditableNumericCell = (
    row: BalanceRow,
    colKey: EditableFieldKey,
    ariaLabel: string,
    defaultBgClass: string,
    isRowHighlighted = false,
  ) => {
    const cellColor = row.cellColors?.[colKey];
    const resolvedBg = cellColor
      ? getRowColorBgClass(cellColor)
      : row.color
        ? getRowColorBgClass(row.color)
        : defaultBgClass;
    const isCellSelected = selectedRowId === row.id && selectedColKey === colKey;

    return (
      <td
        key={colKey}
        onClick={(e) => {
          e.stopPropagation();
          onSelectCell(row.id, colKey);
        }}
        className={`border border-slate-900 p-0 ${resolvedBg} ${
          isCellSelected
            ? 'ring-2 ring-inset ring-[#107C41] z-10 relative'
            : isRowHighlighted
              ? 'shadow-[inset_0_2px_0_0_#107C41,inset_0_-2px_0_0_#107C41]'
              : ''
        }`}
      >
        <input
          type="text"
          inputMode="decimal"
          value={String(row[colKey] ?? '')}
          onFocus={() => onSelectCell(row.id, colKey)}
          onChange={(e) => updateRow(row.id, { [colKey]: e.target.value })}
          aria-label={ariaLabel}
          className="w-full h-full min-h-[24px] text-center tabular-nums px-1 py-0.5 bg-transparent focus:bg-white/80 focus:outline-none text-[11.5px] font-medium text-slate-900"
        />
      </td>
    );
  };

  const totalRemainingSum = visibleRows.reduce(
    (sum, r) => sum + computeAnnualBalanceRow(r, sheet.meta).totalRemaining,
    0,
  );

  return (
    <div className="min-w-[1000px] max-w-[1160px] mx-auto print:min-w-0 print:max-w-none print:w-full wb-print-wide">
      <SheetHeaderBlock
        showAgency={false}
        officeName={sheet.officeName}
        officeAddress={sheet.officeAddress}
        title={sheet.title}
        subtitle={sheet.subtitle}
        onChangeField={(field, value) => onUpdateSheet({ ...sheet, [field]: value })}
      />

      {/* Subtle entitlement legend matching annual policy */}
      <div className="no-print mb-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
        <div className="flex flex-wrap items-center gap-3">
          <span>
            Annual entitlements: <strong className="text-slate-900">FL {flMax}</strong> ·{' '}
            <strong className="text-slate-900">SPCL {spclMax}</strong> ·{' '}
            <strong className="text-slate-900">WL {wlMax}</strong> ·{' '}
            <strong className="text-slate-900">Solo Parent {soloParentEntitlement}</strong>
          </span>
          <span className="text-slate-400">|</span>
          <span>Click any cell and use Fill Color to highlight.</span>
        </div>
        <div className="tabular-nums font-medium text-slate-700">
          Remaining pool: <strong className="text-slate-950">{formatNumDisplay(totalRemainingSum)}</strong>{' '}
          leave day{totalRemainingSum === 1 ? '' : 's'}
        </div>
      </div>

      <div className="overflow-x-auto print:overflow-visible">
        <table
          className="w-full border-collapse text-[11.5px]"
          data-testid="sheet-table-annual-balances"
        >
          <colgroup>
            <col className="w-[245px]" />
            {/* NOV: FL, SPCL, WL */}
            <col className="w-[46px]" />
            <col className="w-[54px]" />
            <col className="w-[46px]" />
            {/* DEC: FL, SPCL, WL */}
            <col className="w-[46px]" />
            <col className="w-[54px]" />
            <col className="w-[46px]" />
            {/* AVAILED: FL, SPCL, WL */}
            <col className="w-[52px]" />
            <col className="w-[56px]" />
            <col className="w-[52px]" />
            {/* REMAINING BAL.: FL, SPCL, WL */}
            <col className="w-[52px]" />
            <col className="w-[56px]" />
            <col className="w-[52px]" />
            {/* TOTAL LEAVE */}
            <col className="w-[74px]" />
            {/* OFFICE */}
            <col className="w-[74px]" />
            <col className="no-print w-7" />
          </colgroup>
          <thead>
            <tr className="text-[11px] font-bold text-slate-950 uppercase tracking-tight">
              <th
                rowSpan={2}
                className="border border-slate-900 bg-white px-2 py-1.5 align-middle"
              >
                {renderFilterHeader('name', 'NAME OF EMPLOYEES', 'center')}
              </th>
              <th
                colSpan={3}
                className="border border-slate-900 bg-white px-1 py-1 text-center"
              >
                NOV
              </th>
              <th
                colSpan={3}
                className="border border-slate-900 bg-white px-1 py-1 text-center"
              >
                DEC
              </th>
              <th
                colSpan={3}
                className="border border-slate-900 bg-[#FCE4D6] px-1 py-1 text-center"
              >
                AVAILED
              </th>
              <th
                colSpan={3}
                className="border border-slate-900 bg-[#C6E0B4] px-1 py-1 text-center"
              >
                REMAINING BAL.
              </th>
              <th
                rowSpan={2}
                className="border border-slate-900 bg-[#D9E1F2] px-1 py-1 text-center align-middle leading-tight"
              >
                {renderFilterHeader('totalRemaining', 'TOTAL LEAVE', 'center')}
              </th>
              <th
                rowSpan={2}
                className="border border-slate-900 bg-white px-1.5 py-1 text-center align-middle"
              >
                {renderFilterHeader('office', 'OFFICE', 'center')}
              </th>
              <th className="no-print border-0 bg-white" rowSpan={2} aria-label="Row actions" />
            </tr>
            <tr className="text-[10.5px] font-bold text-slate-950">
              <th className="border border-slate-900 bg-white px-1 py-1">
                {renderFilterHeader('novFl', 'FL')}
              </th>
              <th className="border border-slate-900 bg-white px-1 py-1">
                {renderFilterHeader('novSpcl', 'SPCL')}
              </th>
              <th className="border border-slate-900 bg-white px-1 py-1">
                {renderFilterHeader('novWl', 'WL')}
              </th>
              <th className="border border-slate-900 bg-white px-1 py-1">
                {renderFilterHeader('decFl', 'FL')}
              </th>
              <th className="border border-slate-900 bg-white px-1 py-1">
                {renderFilterHeader('decSpcl', 'SPCL')}
              </th>
              <th className="border border-slate-900 bg-white px-1 py-1">
                {renderFilterHeader('decWl', 'WL')}
              </th>
              <th className="border border-slate-900 bg-[#FCE4D6] px-1 py-1">
                {renderFilterHeader('availedFl', 'FL')}
              </th>
              <th className="border border-slate-900 bg-[#FCE4D6] px-1 py-1">
                {renderFilterHeader('availedSpcl', 'SPCL')}
              </th>
              <th className="border border-slate-900 bg-[#FCE4D6] px-1 py-1">
                {renderFilterHeader('availedWl', 'WL')}
              </th>
              <th className="border border-slate-900 bg-[#C6E0B4] px-1 py-1">
                {renderFilterHeader('remFl', 'FL')}
              </th>
              <th className="border border-slate-900 bg-[#C6E0B4] px-1 py-1">
                {renderFilterHeader('remSpcl', 'SPCL')}
              </th>
              <th className="border border-slate-900 bg-[#C6E0B4] px-1 py-1">
                {renderFilterHeader('remWl', 'WL')}
              </th>
            </tr>
          </thead>
          <tbody>
            {visibleRows.map((row) => {
              const computed = computeAnnualBalanceRow(row, sheet.meta);
              const rowBgClass = getRowColorBgClass(row.color);
              const isSelected = selectedRowId === row.id;
              const isHighlighted =
                Boolean(targetNorm) && normalizeMatch(row.name) === targetNorm;
              const nameCellColor = row.cellColors?.name
                ? getRowColorBgClass(row.cellColors.name)
                : isHighlighted
                  ? 'bg-emerald-50/70'
                  : rowBgClass;
              const officeCellColor = row.cellColors?.office
                ? getRowColorBgClass(row.cellColors.office)
                : rowBgClass;
              const hlMid = isHighlighted
                ? 'shadow-[inset_0_2px_0_0_#107C41,inset_0_-2px_0_0_#107C41]'
                : '';

              return (
                <tr
                  key={row.id}
                  ref={isHighlighted ? highlightedRowRef : undefined}
                  data-employee-row={row.name}
                  onClick={() => onSelectCell(row.id, null)}
                  className={`group ${rowBgClass} ${
                    isSelected && !isHighlighted ? 'ring-1 ring-inset ring-[#107C41]' : ''
                  }`}
                >
                  <td
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectCell(row.id, 'name');
                    }}
                    className={`border border-slate-900 p-0 ${nameCellColor} ${
                      selectedRowId === row.id && selectedColKey === 'name'
                        ? 'ring-2 ring-inset ring-[#107C41] relative z-10'
                        : isHighlighted
                          ? 'shadow-[inset_3px_2px_0_0_#107C41,inset_0_-2px_0_0_#107C41]'
                          : ''
                    }`}
                  >
                    <input
                      type="text"
                      value={row.name}
                      onFocus={() => onSelectCell(row.id, 'name')}
                      onChange={(e) => updateRow(row.id, { name: e.target.value })}
                      aria-label={`Employee name row ${row.empNo}`}
                      className={`w-full text-left px-2 py-0.5 bg-transparent focus:bg-white/80 focus:outline-none text-[11.5px] ${
                        isHighlighted ? 'font-bold text-[#0F5132]' : 'font-medium text-slate-950'
                      }`}
                    />
                  </td>

                  {renderEditableNumericCell(row, 'novFl', `${row.name} NOV FL`, 'bg-white', isHighlighted)}
                  {renderEditableNumericCell(row, 'novSpcl', `${row.name} NOV SPCL`, 'bg-white', isHighlighted)}
                  {renderEditableNumericCell(row, 'novWl', `${row.name} NOV WL`, 'bg-white', isHighlighted)}

                  {renderEditableNumericCell(row, 'decFl', `${row.name} DEC FL`, 'bg-white', isHighlighted)}
                  {renderEditableNumericCell(row, 'decSpcl', `${row.name} DEC SPCL`, 'bg-white', isHighlighted)}
                  {renderEditableNumericCell(row, 'decWl', `${row.name} DEC WL`, 'bg-white', isHighlighted)}

                  {renderEditableNumericCell(
                    row,
                    'availedFl',
                    `${row.name} AVAILED FL`,
                    'bg-[#FCE4D6]',
                    isHighlighted,
                  )}
                  {renderEditableNumericCell(
                    row,
                    'availedSpcl',
                    `${row.name} AVAILED SPCL`,
                    'bg-[#FCE4D6]',
                    isHighlighted,
                  )}
                  {renderEditableNumericCell(
                    row,
                    'availedWl',
                    `${row.name} AVAILED WL`,
                    'bg-[#FCE4D6]',
                    isHighlighted,
                  )}

                  <td
                    className={`border border-slate-900 bg-[#C6E0B4] px-1 py-0.5 text-center tabular-nums font-medium ${hlMid} ${
                      computed.remFl < 0 ? 'text-red-700 font-bold' : 'text-slate-950'
                    }`}
                  >
                    {formatNumDisplay(computed.remFl)}
                  </td>
                  <td
                    className={`border border-slate-900 bg-[#C6E0B4] px-1 py-0.5 text-center tabular-nums font-medium ${hlMid} ${
                      computed.remSpcl < 0 ? 'text-red-700 font-bold' : 'text-slate-950'
                    }`}
                  >
                    {formatNumDisplay(computed.remSpcl)}
                  </td>
                  <td
                    className={`border border-slate-900 bg-[#C6E0B4] px-1 py-0.5 text-center tabular-nums font-medium ${hlMid} ${
                      computed.remWl < 0 ? 'text-red-700 font-bold' : 'text-slate-950'
                    }`}
                  >
                    {formatNumDisplay(computed.remWl)}
                  </td>
                  <td
                    className={`border border-slate-900 bg-[#D9E1F2] px-1 py-0.5 text-center tabular-nums font-bold ${hlMid} ${
                      computed.totalRemaining < 0 ? 'text-red-700' : 'text-slate-950'
                    }`}
                  >
                    {formatNumDisplay(computed.totalRemaining)}
                  </td>
                  <td
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectCell(row.id, 'office');
                    }}
                    className={`border border-slate-900 p-0 ${officeCellColor} ${
                      selectedRowId === row.id && selectedColKey === 'office'
                        ? 'ring-2 ring-inset ring-[#107C41] relative z-10'
                        : isHighlighted
                          ? 'shadow-[inset_-2px_2px_0_0_#107C41,inset_0_-2px_0_0_#107C41]'
                          : ''
                    }`}
                  >
                    <input
                      type="text"
                      value={row.office ?? ''}
                      onFocus={() => onSelectCell(row.id, 'office')}
                      onChange={(e) => updateRow(row.id, { office: e.target.value })}
                      aria-label={`Office for ${row.name}`}
                      className="w-full text-center px-1 py-0.5 bg-transparent focus:bg-white/80 focus:outline-none text-[11px] font-medium uppercase text-slate-900"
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
                <td colSpan={15} className="border border-slate-900 py-6 text-center text-slate-500">
                  No rows match the active filters.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* SOLO PARENT Sub-Table matching the Excel screenshot */}
      <div className="mt-5">
        <div className="flex items-center justify-between mb-1.5">
          <div className="flex items-center gap-2">
            <h3 className="text-[11.5px] font-bold uppercase tracking-wide text-slate-950">
              Solo Parent
            </h3>
            <span className="text-[10.5px] text-slate-500 tabular-nums">
              ({soloParentEntitlement} days annual entitlement)
            </span>
          </div>
          <button
            type="button"
            onClick={handleAddSoloParentRow}
            data-testid="add-solo-parent-row-button"
            className="no-print wb-cell-btn inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium text-[#107C41] bg-emerald-50 border border-emerald-200 hover:bg-emerald-100"
          >
            <Plus className="w-3 h-3" aria-hidden="true" />
            <span>Add Solo Parent</span>
          </button>
        </div>

        <table
          className="w-full max-w-[760px] border-collapse text-[11.5px]"
          data-testid="sheet-table-solo-parent"
        >
          <colgroup>
            <col className="w-[340px]" />
            <col className="w-[140px]" />
            <col className="w-[140px]" />
            <col className="w-[100px]" />
            <col className="no-print w-8" />
          </colgroup>
          <thead>
            <tr className="text-[10.5px] font-bold uppercase text-slate-950">
              <th className="border border-slate-900 bg-white px-2 py-1 text-left">
                Name of Employee
              </th>
              <th className="border border-slate-900 bg-[#FCE4D6] px-2 py-1 text-center">
                Availed
              </th>
              <th className="border border-slate-900 bg-[#C6E0B4] px-2 py-1 text-center">
                Remaining
              </th>
              <th className="border border-slate-900 bg-[#D9E1F2] px-2 py-1 text-center">
                Total
              </th>
              <th className="no-print border-0 bg-white" aria-label="Solo parent actions" />
            </tr>
          </thead>
          <tbody>
            {soloParentRows.map((spRow) => {
              const spComputed = computeSoloParentRow(spRow, soloParentEntitlement);
              const isSpHighlighted =
                Boolean(targetNorm) && normalizeMatch(spRow.name) === targetNorm;
              const spMid = isSpHighlighted
                ? 'shadow-[inset_0_2px_0_0_#107C41,inset_0_-2px_0_0_#107C41]'
                : '';
              return (
                <tr key={spRow.id} className="group">
                  <td
                    className={`border border-slate-900 p-0 ${
                      isSpHighlighted
                        ? 'bg-emerald-50/70 shadow-[inset_3px_2px_0_0_#107C41,inset_0_-2px_0_0_#107C41]'
                        : 'bg-white'
                    }`}
                  >
                    <input
                      type="text"
                      value={spRow.name}
                      onChange={(e) =>
                        updateSoloParentRows(
                          soloParentRows.map((item) =>
                            item.id === spRow.id ? { ...item, name: e.target.value } : item,
                          ),
                        )
                      }
                      aria-label={`Solo parent employee name ${spRow.name || spRow.id}`}
                      className={`w-full px-2 py-0.5 bg-transparent focus:bg-emerald-50/40 focus:outline-none text-[11.5px] ${
                        isSpHighlighted ? 'font-bold text-[#0F5132]' : 'font-medium text-slate-950'
                      }`}
                    />
                  </td>
                  <td className={`border border-slate-900 p-0 bg-[#FCE4D6] ${spMid}`}>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={String(spRow.availed ?? '')}
                      onChange={(e) =>
                        updateSoloParentRows(
                          soloParentRows.map((item) =>
                            item.id === spRow.id ? { ...item, availed: e.target.value } : item,
                          ),
                        )
                      }
                      aria-label={`Solo parent availed for ${spRow.name}`}
                      className="w-full text-center tabular-nums px-2 py-0.5 bg-transparent focus:bg-white/80 focus:outline-none font-medium text-slate-950"
                    />
                  </td>
                  <td
                    className={`border border-slate-900 bg-[#C6E0B4] px-2 py-0.5 text-center tabular-nums font-medium ${spMid} ${
                      spComputed.remaining < 0 ? 'text-red-700 font-bold' : 'text-slate-950'
                    }`}
                  >
                    {formatNumDisplay(spComputed.remaining)}
                  </td>
                  <td
                    className={`border border-slate-900 bg-[#D9E1F2] px-2 py-0.5 text-center tabular-nums font-bold ${
                      isSpHighlighted
                        ? 'shadow-[inset_-2px_2px_0_0_#107C41,inset_0_-2px_0_0_#107C41]'
                        : ''
                    } ${spComputed.remaining < 0 ? 'text-red-700' : 'text-slate-950'}`}
                  >
                    {formatNumDisplay(spComputed.remaining)}
                  </td>
                  <td className="no-print border-0 bg-white pl-1 align-middle">
                    <button
                      type="button"
                      onClick={() =>
                        updateSoloParentRows(soloParentRows.filter((item) => item.id !== spRow.id))
                      }
                      aria-label={`Delete solo parent ${spRow.name || 'row'}`}
                      className="wb-cell-btn opacity-0 group-hover:opacity-100 focus:opacity-100 p-1 rounded text-slate-400 hover:text-red-600 hover:bg-red-50 transition-opacity"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </td>
                </tr>
              );
            })}
            {soloParentRows.length === 0 && (
              <tr>
                <td colSpan={4} className="border border-slate-900 py-3 text-center text-slate-500">
                  No solo parent entries yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
