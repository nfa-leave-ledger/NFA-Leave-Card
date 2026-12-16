import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  Download,
  FileSpreadsheet,
  FilterX,
  Loader2,
  PaintBucket,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  Save,
  X,
} from 'lucide-react';
import {
  PERFECT_ATTENDANCE_MONTHS,
  type AttendanceRow,
  type BalanceRow,
  type ColumnFilterState,
  type ColumnSortState,
  type LeaveScheduleRow,
  type MonthKey,
  type PerfectAttendanceRow,
  type SheetRowColor,
  type StatementRow,
  type WorkbookSheet,
} from '../../types/workbook';
import {
  DEFAULT_CONSTANT_FACTOR,
  SHEET_COLOR_OPTIONS,
  applySheetFiltersAndSort,
  createWorkbookRowId,
  isColumnFilterActive,
} from '../../utils/workbookEngine';
import {
  buildFlatExportForSheet,
  downloadFlatExportCsv,
  downloadFlatExportExcelHtml,
  downloadWorkbookSheetPdf,
} from '../../utils/workbookExport';
import {
  AttendanceSheetView,
  getAttendanceCellValue,
  getAttendanceColumnKind,
} from './AttendanceSheetView';
import {
  BalancesSheetView,
  getBalanceCellValue,
  getBalanceColumnKind,
} from './BalancesSheetView';
import {
  LeaveScheduleSheetView,
  getScheduleCellColor,
  getScheduleCellValue,
  getScheduleColumnKind,
} from './LeaveScheduleSheetView';
import {
  PerfectAttendanceSheetView,
  getPerfectCellValue,
  getPerfectColumnKind,
} from './PerfectAttendanceSheetView';
import {
  StatementSheetView,
  getStatementCellValue,
  getStatementColumnKind,
} from './StatementSheetView';

interface WorkbookWorkspaceProps {
  sheets: WorkbookSheet[];
  dirtySheetIds: string[];
  isLoading: boolean;
  isSaving: boolean;
  errorMessage: string | null;
  statusMessage: string | null;
  onChangeSheet: (next: WorkbookSheet) => void;
  onSaveSheet: (sheet: WorkbookSheet) => Promise<void> | void;
  onResetSheet: (sheetId: string) => void;
  onSyncBalancesFromCards?: () => void;
  onReload?: () => void;
  onDismissError: () => void;
  onDismissStatus: () => void;
}

type SheetViewMeta = {
  filters: Record<string, ColumnFilterState>;
  sort: ColumnSortState | null;
};

function makeEmptyMonths(): Record<MonthKey, boolean> {
  const out = {} as Record<MonthKey, boolean>;
  for (const m of PERFECT_ATTENDANCE_MONTHS) out[m] = false;
  return out;
}

export function WorkbookWorkspace({
  sheets,
  dirtySheetIds,
  isLoading,
  isSaving,
  errorMessage,
  statusMessage,
  onChangeSheet,
  onSaveSheet,
  onResetSheet,
  onSyncBalancesFromCards,
  onReload,
  onDismissError,
  onDismissStatus,
}: WorkbookWorkspaceProps) {
  const [activeSheetId, setActiveSheetId] = useState<string>(
    () => sheets[0]?.sheetId ?? 'attendance-april-2026',
  );
  const [viewStateBySheet, setViewStateBySheet] = useState<Record<string, SheetViewMeta>>({});
  const [selectedRowId, setSelectedRowId] = useState<string | null>(null);
  const [selectedColKey, setSelectedColKey] = useState<string | null>(null);
  const [showColorMenu, setShowColorMenu] = useState(false);
  const [showExportMenu, setShowExportMenu] = useState(false);
  const [confirmingReset, setConfirmingReset] = useState(false);

  const colorMenuRef = useRef<HTMLDivElement | null>(null);
  const exportMenuRef = useRef<HTMLDivElement | null>(null);

  const activeSheet = useMemo(
    () => sheets.find((s) => s.sheetId === activeSheetId) ?? sheets[0] ?? null,
    [sheets, activeSheetId],
  );

  const currentView = useMemo<SheetViewMeta>(
    () =>
      activeSheet
        ? (viewStateBySheet[activeSheet.sheetId] ?? { filters: {}, sort: null })
        : { filters: {}, sort: null },
    [activeSheet, viewStateBySheet],
  );

  const isDirty = activeSheet ? dirtySheetIds.includes(activeSheet.sheetId) : false;

  const activeFilterCount = useMemo(
    () => Object.values(currentView.filters).filter((f) => isColumnFilterActive(f)).length,
    [currentView.filters],
  );

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (colorMenuRef.current && !colorMenuRef.current.contains(target)) {
        setShowColorMenu(false);
      }
      if (exportMenuRef.current && !exportMenuRef.current.contains(target)) {
        setShowExportMenu(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        if (!activeSheet || isSaving) return;
        e.preventDefault();
        void onSaveSheet(activeSheet);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeSheet, isSaving, onSaveSheet]);

  const setSheetFilter = useCallback(
    (columnKey: string, next: ColumnFilterState | undefined) => {
      if (!activeSheet) return;
      setViewStateBySheet((prev) => {
        const cur = prev[activeSheet.sheetId] ?? { filters: {}, sort: null };
        const nextFilters = { ...cur.filters };
        if (next && isColumnFilterActive(next)) {
          nextFilters[columnKey] = next;
        } else {
          delete nextFilters[columnKey];
        }
        return {
          ...prev,
          [activeSheet.sheetId]: { ...cur, filters: nextFilters },
        };
      });
    },
    [activeSheet],
  );

  const setSheetSort = useCallback(
    (next: ColumnSortState | null) => {
      if (!activeSheet) return;
      setViewStateBySheet((prev) => {
        const cur = prev[activeSheet.sheetId] ?? { filters: {}, sort: null };
        return {
          ...prev,
          [activeSheet.sheetId]: { ...cur, sort: next },
        };
      });
    },
    [activeSheet],
  );

  const clearAllFilters = () => {
    if (!activeSheet) return;
    setViewStateBySheet((prev) => ({
      ...prev,
      [activeSheet.sheetId]: { filters: {}, sort: null },
    }));
  };

  const getFilteredSheetSnapshot = useCallback((): WorkbookSheet | null => {
    if (!activeSheet) return null;
    const { filters, sort } = currentView;
    switch (activeSheet.sheetType) {
      case 'attendance':
        return {
          ...activeSheet,
          rows: applySheetFiltersAndSort({
            rows: activeSheet.rows,
            filters,
            sort,
            getCellValue: getAttendanceCellValue,
            getCellColor: (r) => r.color ?? '',
            getColumnKind: getAttendanceColumnKind,
          }),
        };
      case 'balances':
        return {
          ...activeSheet,
          rows: applySheetFiltersAndSort({
            rows: activeSheet.rows,
            filters,
            sort,
            getCellValue: getBalanceCellValue,
            getCellColor: (r) => r.color ?? '',
            getColumnKind: getBalanceColumnKind,
          }),
        };
      case 'statement':
        return {
          ...activeSheet,
          rows: applySheetFiltersAndSort({
            rows: activeSheet.rows,
            filters,
            sort,
            getCellValue: getStatementCellValue,
            getCellColor: (r) => r.color ?? '',
            getColumnKind: getStatementColumnKind,
          }),
        };
      case 'perfect_attendance':
        return {
          ...activeSheet,
          rows: applySheetFiltersAndSort({
            rows: activeSheet.rows,
            filters,
            sort,
            getCellValue: getPerfectCellValue,
            getCellColor: (r) => r.color ?? '',
            getColumnKind: getPerfectColumnKind,
          }),
        };
      case 'leave_schedule':
        return {
          ...activeSheet,
          rows: applySheetFiltersAndSort({
            rows: activeSheet.rows,
            filters,
            sort,
            getCellValue: getScheduleCellValue,
            getCellColor: getScheduleCellColor,
            getColumnKind: getScheduleColumnKind,
          }),
        };
    }
  }, [activeSheet, currentView]);

  const visibleRowCount = useMemo(() => {
    const snap = getFilteredSheetSnapshot();
    return snap ? snap.rows.length : 0;
  }, [getFilteredSheetSnapshot]);

  const handleExportCsv = useCallback(() => {
    const snap = getFilteredSheetSnapshot();
    if (!snap) return;
    downloadFlatExportCsv(buildFlatExportForSheet(snap));
  }, [getFilteredSheetSnapshot]);

  const handleExportExcel = useCallback(() => {
    const snap = getFilteredSheetSnapshot();
    if (!snap) return;
    downloadFlatExportExcelHtml(buildFlatExportForSheet(snap));
  }, [getFilteredSheetSnapshot]);

  const handleExportPdf = useCallback(() => {
    const snap = getFilteredSheetSnapshot();
    if (!snap) return;
    downloadWorkbookSheetPdf(snap);
  }, [getFilteredSheetSnapshot]);

  const handleAddRow = () => {
    if (!activeSheet || activeSheet.rows.length >= 200) return;
    switch (activeSheet.sheetType) {
      case 'attendance': {
        const nextNo =
          activeSheet.rows.reduce((max, r) => Math.max(max, r.empNo), 0) + 1;
        const newRow: AttendanceRow = {
          id: createWorkbookRowId('att'),
          empNo: nextNo,
          name: '',
          leaves: [],
          woPay: '',
          tardies: [],
          leaveWoPay: '',
          begSl: 0,
          begVl: 0,
          earnedSl: 1.25,
          earnedVl: 1.25,
        };
        onChangeSheet({ ...activeSheet, rows: [...activeSheet.rows, newRow] });
        setSelectedRowId(newRow.id);
        break;
      }
      case 'balances': {
        const nextNo =
          activeSheet.rows.reduce((max, r) => Math.max(max, r.empNo), 0) + 1;
        const newRow: BalanceRow = {
          id: createWorkbookRowId('bal'),
          empNo: nextNo,
          name: '',
          sl: 0,
          vl: 0,
          remarks: '',
        };
        onChangeSheet({ ...activeSheet, rows: [...activeSheet.rows, newRow] });
        setSelectedRowId(newRow.id);
        break;
      }
      case 'statement': {
        const nextNo =
          activeSheet.rows.reduce((max, r) => Math.max(max, r.empNo), 0) + 1;
        const newRow: StatementRow = {
          id: createWorkbookRowId('stmt'),
          empNo: nextNo,
          name: '',
          basicSalary: 0,
          slCurrent: null,
          vlCurrent: null,
          slPrevious: null,
          vlPrevious: null,
          constantFactor: activeSheet.meta.defaultConstantFactor || DEFAULT_CONSTANT_FACTOR,
        };
        onChangeSheet({ ...activeSheet, rows: [...activeSheet.rows, newRow] });
        setSelectedRowId(newRow.id);
        break;
      }
      case 'perfect_attendance': {
        const nextNo =
          activeSheet.rows.reduce((max, r) => Math.max(max, r.no), 0) + 1;
        const newRow: PerfectAttendanceRow = {
          id: createWorkbookRowId('perf'),
          no: nextNo,
          name: '',
          months: makeEmptyMonths(),
        };
        onChangeSheet({ ...activeSheet, rows: [...activeSheet.rows, newRow] });
        setSelectedRowId(newRow.id);
        break;
      }
      case 'leave_schedule': {
        const nextNo =
          activeSheet.rows.reduce((max, r) => Math.max(max, r.no), 0) + 1;
        const newRow: LeaveScheduleRow = {
          id: createWorkbookRowId('sched'),
          no: nextNo,
          name: '',
          fl1: '',
          fl2: '',
          fl3: '',
          fl4: '',
          fl5: '',
          spcl1: '',
          spcl2: '',
          spcl3: '',
        };
        onChangeSheet({ ...activeSheet, rows: [...activeSheet.rows, newRow] });
        setSelectedRowId(newRow.id);
        setSelectedColKey('name');
        break;
      }
    }
  };

  const applyFillColor = (color: SheetRowColor, scope: 'auto' | 'row' = 'auto') => {
    if (!activeSheet || !selectedRowId) {
      setShowColorMenu(false);
      return;
    }
    if (activeSheet.sheetType === 'leave_schedule' && selectedColKey && scope === 'auto') {
      onChangeSheet({
        ...activeSheet,
        rows: activeSheet.rows.map((r) => {
          if (r.id !== selectedRowId) return r;
          const nextCellColors = { ...(r.cellColors ?? {}) };
          if (color === '') {
            delete nextCellColors[selectedColKey];
          } else {
            nextCellColors[selectedColKey] = color;
          }
          return { ...r, cellColors: nextCellColors };
        }),
      });
    } else {
      onChangeSheet({
        ...activeSheet,
        rows: activeSheet.rows.map((r) =>
          r.id === selectedRowId ? { ...r, color } : r,
        ) as never,
      });
    }
    setShowColorMenu(false);
  };

  if (isLoading && sheets.length === 0) {
    return (
      <section className="bg-white border border-slate-200 rounded-lg p-12 text-center">
        <p className="text-sm font-medium text-slate-700">Loading workbook sheets...</p>
      </section>
    );
  }

  if (!activeSheet) {
    return null;
  }

  const totalRowCount = activeSheet.rows.length;
  const hasFiltersOrSort = activeFilterCount > 0 || Boolean(currentView.sort?.direction);

  return (
    <section
      aria-label="NFA Excel-Style Reports Workbook"
      data-testid="workbook-workspace"
      className="bg-white border border-slate-300 rounded-lg shadow-sm flex flex-col min-w-0 print-full-width"
    >
      {/* Top Spreadsheet Ribbon / Toolbar */}
      <div className="no-print bg-[#F8FAFC] border-b border-slate-200 px-3 py-2 flex flex-wrap items-center justify-between gap-2 rounded-t-lg">
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
          <div className="inline-flex items-center gap-1.5 pr-2 mr-0.5 border-r border-slate-200">
            <FileSpreadsheet className="w-4 h-4 text-[#107C41] shrink-0" aria-hidden="true" />
            <span className="text-xs font-semibold text-slate-900 whitespace-nowrap">
              Reports Workbook
            </span>
          </div>

          <button
            type="button"
            onClick={() => void onSaveSheet(activeSheet)}
            disabled={isSaving}
            data-testid="workbook-save-button"
            title="Save active sheet to Firestore (Ctrl+S)"
            className={`wb-cell-btn inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-semibold text-white transition-colors disabled:opacity-60 ${
              isDirty ? 'bg-[#107C41] hover:bg-[#0D6A37]' : 'bg-[#1E3A5F] hover:bg-[#294973]'
            }`}
          >
            {isSaving ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Save className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            <span>{isSaving ? 'Saving...' : isDirty ? 'Save Sheet*' : 'Save Sheet'}</span>
          </button>

          <button
            type="button"
            onClick={handleAddRow}
            disabled={totalRowCount >= 200}
            data-testid="workbook-add-row-button"
            className="wb-cell-btn inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 disabled:opacity-50"
          >
            <Plus className="w-3.5 h-3.5 text-[#107C41]" aria-hidden="true" />
            <span>Add Row</span>
          </button>

          {/* Fill Color */}
          <div className="relative" ref={colorMenuRef}>
            <button
              type="button"
              onClick={() => setShowColorMenu((prev) => !prev)}
              disabled={!selectedRowId}
              data-testid="workbook-fill-color-button"
              title={
                selectedRowId
                  ? activeSheet.sheetType === 'leave_schedule' && selectedColKey
                    ? 'Fill selected cell color'
                    : 'Fill selected row color'
                  : 'Select a row or cell first'
              }
              className="wb-cell-btn inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 disabled:opacity-50"
            >
              <PaintBucket className="w-3.5 h-3.5 text-amber-600" aria-hidden="true" />
              <span className="hidden sm:inline">Fill Color</span>
              <ChevronDown className="w-3 h-3 text-slate-400" aria-hidden="true" />
            </button>
            {showColorMenu && (
              <div
                role="menu"
                className="absolute left-0 top-full mt-1 w-48 bg-white border border-slate-200 rounded-lg shadow-lg p-2 z-40 space-y-1.5"
              >
                <p className="text-[10.5px] font-medium text-slate-500 px-1">
                  {activeSheet.sheetType === 'leave_schedule' && selectedColKey
                    ? 'Apply to selected cell'
                    : 'Apply to selected row'}
                </p>
                {SHEET_COLOR_OPTIONS.map((opt) => (
                  <button
                    key={opt.key || 'none'}
                    type="button"
                    role="menuitem"
                    onClick={() => applyFillColor(opt.key, 'auto')}
                    className="wb-cell-btn w-full flex items-center gap-2 px-2 py-1 rounded text-xs text-slate-800 hover:bg-slate-100"
                  >
                    <span className={`w-4 h-4 rounded-sm border ${opt.swatchClass}`} />
                    <span>{opt.label}</span>
                  </button>
                ))}
                {activeSheet.sheetType === 'leave_schedule' && selectedColKey && (
                  <div className="pt-1 mt-1 border-t border-slate-100 flex items-center gap-1 flex-wrap px-1">
                    <span className="text-[10px] text-slate-500 w-full">Or entire row:</span>
                    {SHEET_COLOR_OPTIONS.map((opt) => (
                      <button
                        key={`row-${opt.key || 'none'}`}
                        type="button"
                        onClick={() => applyFillColor(opt.key, 'row')}
                        title={`Fill row ${opt.label}`}
                        aria-label={`Fill entire row ${opt.label}`}
                        className={`wb-cell-btn w-5 h-5 rounded-sm border ${opt.swatchClass} hover:ring-1 hover:ring-slate-500`}
                      />
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {activeSheet.sheetType === 'balances' && onSyncBalancesFromCards && (
            <button
              type="button"
              onClick={onSyncBalancesFromCards}
              data-testid="workbook-sync-cards-button"
              className="wb-cell-btn inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium text-[#1E3A5F] bg-white border border-slate-300 hover:bg-slate-100"
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Sync from Cards</span>
            </button>
          )}

          {hasFiltersOrSort && (
            <button
              type="button"
              onClick={clearAllFilters}
              data-testid="workbook-clear-filters-button"
              className="wb-cell-btn inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium text-emerald-900 bg-emerald-50 border border-emerald-300 hover:bg-emerald-100"
            >
              <FilterX className="w-3.5 h-3.5 text-[#107C41]" aria-hidden="true" />
              <span>
                Clear Filters{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
              </span>
            </button>
          )}

          <span
            data-testid="workbook-row-count"
            className="text-[11px] text-slate-500 tabular-nums px-1"
          >
            {visibleRowCount === totalRowCount
              ? `${totalRowCount} rows`
              : `Showing ${visibleRowCount} of ${totalRowCount} rows`}
          </span>
        </div>

        {/* Right Controls: Export, Print, Reset */}
        <div className="flex items-center gap-1.5">
          {confirmingReset ? (
            <div className="inline-flex items-center gap-1 bg-amber-50 border border-amber-300 rounded-md px-2 py-1 text-xs">
              <span className="text-amber-900 font-medium">Reset sheet?</span>
              <button
                type="button"
                onClick={() => {
                  setConfirmingReset(false);
                  onResetSheet(activeSheet.sheetId);
                }}
                className="wb-cell-btn px-2 py-0.5 rounded bg-amber-700 text-white font-semibold hover:bg-amber-800"
              >
                Confirm
              </button>
              <button
                type="button"
                onClick={() => setConfirmingReset(false)}
                className="wb-cell-btn px-1.5 py-0.5 rounded text-slate-700 hover:bg-amber-100"
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmingReset(true)}
              title="Reset active sheet to default template"
              className="wb-cell-btn inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium text-slate-600 bg-white border border-slate-300 hover:bg-slate-100"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden lg:inline">Reset</span>
            </button>
          )}

          <div className="relative" ref={exportMenuRef}>
            <button
              type="button"
              onClick={() => setShowExportMenu((prev) => !prev)}
              data-testid="workbook-export-button"
              className="wb-cell-btn inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-100"
            >
              <Download className="w-3.5 h-3.5 text-[#1E3A5F]" aria-hidden="true" />
              <span>Export</span>
              <ChevronDown className="w-3 h-3 text-slate-400" aria-hidden="true" />
            </button>
            {showExportMenu && (
              <div
                role="menu"
                className="absolute right-0 top-full mt-1 w-44 bg-white border border-slate-200 rounded-lg shadow-lg py-1 z-40"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setShowExportMenu(false);
                    handleExportCsv();
                  }}
                  className="wb-cell-btn w-full text-left px-3 py-1.5 text-xs text-slate-800 hover:bg-slate-100"
                >
                  Download CSV (.csv)
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setShowExportMenu(false);
                    handleExportExcel();
                  }}
                  className="wb-cell-btn w-full text-left px-3 py-1.5 text-xs text-slate-800 hover:bg-slate-100"
                >
                  Download Excel (.xls)
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setShowExportMenu(false);
                    handleExportPdf();
                  }}
                  className="wb-cell-btn w-full text-left px-3 py-1.5 text-xs text-slate-800 hover:bg-slate-100"
                >
                  Download PDF (.pdf)
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => window.print()}
            className="wb-cell-btn inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-100"
          >
            <Printer className="w-3.5 h-3.5 text-slate-600" aria-hidden="true" />
            <span className="hidden sm:inline">Print</span>
          </button>
        </div>
      </div>

      {/* Inline Feedback Banners */}
      {statusMessage && (
        <div
          role="status"
          className="no-print flex items-center justify-between gap-2 px-3 py-1.5 bg-emerald-50 border-b border-emerald-200 text-xs text-emerald-800"
        >
          <span className="inline-flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 text-[#107C41]" aria-hidden="true" />
            {statusMessage}
          </span>
          <button
            type="button"
            onClick={onDismissStatus}
            aria-label="Dismiss save message"
            className="wb-cell-btn p-0.5 rounded hover:bg-emerald-100"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {errorMessage && (
        <div
          role="alert"
          className="no-print flex items-center justify-between gap-2 px-3 py-1.5 bg-red-50 border-b border-red-200 text-xs text-red-700"
        >
          <span>{errorMessage}</span>
          <div className="flex items-center gap-2 shrink-0">
            {onReload && (
              <button
                type="button"
                onClick={onReload}
                className="wb-cell-btn px-2 py-0.5 rounded bg-white border border-red-300 text-red-800 font-medium hover:bg-red-100"
              >
                Retry
              </button>
            )}
            <button
              type="button"
              onClick={onDismissError}
              aria-label="Dismiss workbook error"
              className="wb-cell-btn p-0.5 rounded hover:bg-red-100"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {/* Spreadsheet Canvas */}
      <div
        key={activeSheet.sheetId}
        className="bg-[#E5E7EB]/60 p-2.5 sm:p-4 max-h-[calc(100vh-205px)] min-h-[420px] overflow-auto print:bg-white print:p-0 print:max-h-none print:overflow-visible"
      >
        <div className="bg-white border border-slate-300 shadow-sm p-4 sm:p-6 mx-auto w-fit min-w-full workbook-print-sheet">
          {activeSheet.sheetType === 'attendance' && (
            <AttendanceSheetView
              sheet={activeSheet}
              filters={currentView.filters}
              sort={currentView.sort}
              selectedRowId={selectedRowId}
              onSelectRow={(id) => {
                setSelectedRowId(id);
                setSelectedColKey(null);
              }}
              onUpdateSheet={onChangeSheet}
              onSetFilter={setSheetFilter}
              onSetSort={setSheetSort}
              onExportVisibleCsv={handleExportCsv}
              onExportVisibleExcel={handleExportExcel}
            />
          )}
          {activeSheet.sheetType === 'balances' && (
            <BalancesSheetView
              sheet={activeSheet}
              filters={currentView.filters}
              sort={currentView.sort}
              selectedRowId={selectedRowId}
              onSelectRow={(id) => {
                setSelectedRowId(id);
                setSelectedColKey(null);
              }}
              onUpdateSheet={onChangeSheet}
              onSetFilter={setSheetFilter}
              onSetSort={setSheetSort}
              onExportVisibleCsv={handleExportCsv}
              onExportVisibleExcel={handleExportExcel}
            />
          )}
          {activeSheet.sheetType === 'statement' && (
            <StatementSheetView
              sheet={activeSheet}
              filters={currentView.filters}
              sort={currentView.sort}
              selectedRowId={selectedRowId}
              onSelectRow={(id) => {
                setSelectedRowId(id);
                setSelectedColKey(null);
              }}
              onUpdateSheet={onChangeSheet}
              onSetFilter={setSheetFilter}
              onSetSort={setSheetSort}
              onExportVisibleCsv={handleExportCsv}
              onExportVisibleExcel={handleExportExcel}
            />
          )}
          {activeSheet.sheetType === 'perfect_attendance' && (
            <PerfectAttendanceSheetView
              sheet={activeSheet}
              filters={currentView.filters}
              sort={currentView.sort}
              selectedRowId={selectedRowId}
              onSelectRow={(id) => {
                setSelectedRowId(id);
                setSelectedColKey(null);
              }}
              onUpdateSheet={onChangeSheet}
              onSetFilter={setSheetFilter}
              onSetSort={setSheetSort}
              onExportVisibleCsv={handleExportCsv}
              onExportVisibleExcel={handleExportExcel}
            />
          )}
          {activeSheet.sheetType === 'leave_schedule' && (
            <LeaveScheduleSheetView
              sheet={activeSheet}
              filters={currentView.filters}
              sort={currentView.sort}
              selectedRowId={selectedRowId}
              selectedColKey={selectedColKey}
              onSelectCell={(rowId, colKey) => {
                setSelectedRowId(rowId);
                setSelectedColKey(colKey);
              }}
              onUpdateSheet={onChangeSheet}
              onSetFilter={setSheetFilter}
              onSetSort={setSheetSort}
              onExportVisibleCsv={handleExportCsv}
              onExportVisibleExcel={handleExportExcel}
            />
          )}
        </div>
      </div>

      {/* Bottom Excel-Style Sheet Tab Bar */}
      <div
        role="tablist"
        aria-label="Workbook Sheets"
        className="no-print bg-[#F1F5F9] border-t border-slate-300 px-2 pt-1.5 flex items-end gap-1 overflow-x-auto rounded-b-lg"
      >
        {sheets.map((sheet) => {
          const isActive = sheet.sheetId === activeSheet.sheetId;
          const sheetDirty = dirtySheetIds.includes(sheet.sheetId);
          return (
            <button
              key={sheet.sheetId}
              type="button"
              role="tab"
              aria-selected={isActive}
              data-testid={`sheet-tab-${sheet.sheetType}`}
              onClick={() => {
                setActiveSheetId(sheet.sheetId);
                setSelectedRowId(null);
                setSelectedColKey(null);
                setConfirmingReset(false);
              }}
              className={`wb-cell-btn relative inline-flex items-center gap-1.5 px-3.5 py-2 text-xs whitespace-nowrap rounded-t-md border border-b-0 transition-colors ${
                isActive
                  ? 'bg-white text-[#107C41] font-semibold border-slate-300 border-t-2 border-t-[#107C41] -mb-px z-10'
                  : 'bg-slate-200/70 text-slate-600 font-medium border-transparent hover:bg-slate-200 hover:text-slate-900'
              }`}
            >
              <span>{sheet.tabLabel}</span>
              {sheetDirty && (
                <span
                  aria-label="Unsaved changes"
                  className="w-1.5 h-1.5 rounded-full bg-amber-500"
                />
              )}
            </button>
          );
        })}
      </div>
    </section>
  );
}
