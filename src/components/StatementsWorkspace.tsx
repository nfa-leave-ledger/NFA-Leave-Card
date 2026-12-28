import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  Download,
  FileBarChart2,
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
import type {
  ColumnFilterState,
  ColumnSortState,
  SheetRowColor,
  StatementRow,
  StatementSheet,
} from '../types/workbook';
import {
  DEFAULT_CONSTANT_FACTOR,
  SHEET_COLOR_OPTIONS,
  applySheetFiltersAndSort,
  createWorkbookRowId,
  isColumnFilterActive,
} from '../utils/workbookEngine';
import {
  buildFlatExportForSheet,
  downloadFlatExportCsv,
  downloadFlatExportExcelHtml,
  downloadWorkbookSheetPdf,
} from '../utils/workbookExport';
import {
  STATEMENT_SEED_YEAR,
  getStatementSheetIdForYear,
  getStatementYearFromSheet,
} from '../utils/statementYearManager';
import {
  loadActiveStatementSheetId,
  saveActiveStatementSheetId,
} from '../utils/storage';
import {
  StatementSheetView,
  getStatementCellValue,
  getStatementColumnKind,
} from './workbook/StatementSheetView';
import type { WorkbookFocusRequest } from './workbook/WorkbookWorkspace';

interface StatementsWorkspaceProps {
  sheets: StatementSheet[];
  dirtySheetIds: string[];
  isLoading: boolean;
  isSaving: boolean;
  errorMessage: string | null;
  statusMessage: string | null;
  focusRequest?: WorkbookFocusRequest | null;
  onChangeSheet: (next: StatementSheet) => void;
  onSaveSheet: (sheet: StatementSheet) => Promise<void> | void;
  onSaveAllDirty: () => Promise<void> | void;
  onResetSheet: (sheetId: string) => void;
  onSyncAllFromCards: () => void;
  onReload?: () => void;
  onDismissError: () => void;
  onDismissStatus: () => void;
}

type SheetViewMeta = {
  filters: Record<string, ColumnFilterState>;
  sort: ColumnSortState | null;
};

export function StatementsWorkspace({
  sheets,
  dirtySheetIds,
  isLoading,
  isSaving,
  errorMessage,
  statusMessage,
  focusRequest,
  onChangeSheet,
  onSaveSheet,
  onSaveAllDirty,
  onResetSheet,
  onSyncAllFromCards,
  onReload,
  onDismissError,
  onDismissStatus,
}: StatementsWorkspaceProps) {
  const defaultSheetId = useMemo(() => {
    const saved = loadActiveStatementSheetId();
    if (saved && sheets.some((s) => s.sheetId === saved)) return saved;
    const seedId = getStatementSheetIdForYear(STATEMENT_SEED_YEAR);
    if (sheets.some((s) => s.sheetId === seedId)) return seedId;
    return sheets[sheets.length - 1]?.sheetId ?? seedId;
  }, [sheets]);

  const [activeSheetId, setActiveSheetId] = useState<string>(defaultSheetId);
  const [highlightEmployeeName, setHighlightEmployeeName] = useState<string | null>(null);
  const [viewStateBySheet, setViewStateBySheet] = useState<Record<string, SheetViewMeta>>({});
  const [selectedRowId, setSelectedRowId] = useState<string | null>(null);
  const [showColorMenu, setShowColorMenu] = useState(false);
  const [showExportMenu, setShowExportMenu] = useState(false);
  const [confirmingReset, setConfirmingReset] = useState(false);

  const colorMenuRef = useRef<HTMLDivElement | null>(null);
  const exportMenuRef = useRef<HTMLDivElement | null>(null);
  const yearStripRef = useRef<HTMLDivElement | null>(null);

  const activeSheet = useMemo(
    () => sheets.find((s) => s.sheetId === activeSheetId) ?? sheets[0] ?? null,
    [sheets, activeSheetId],
  );

  const activeYear = activeSheet ? getStatementYearFromSheet(activeSheet) : null;
  const latestYear = useMemo(() => {
    let max = 2026;
    for (const sheet of sheets) {
      const yr = getStatementYearFromSheet(sheet);
      if (yr !== null && yr > max) max = yr;
    }
    return max;
  }, [sheets]);

  const dirtyStatementIds = useMemo(
    () => sheets.filter((s) => dirtySheetIds.includes(s.sheetId)).map((s) => s.sheetId),
    [sheets, dirtySheetIds],
  );
  const isDirty = activeSheet ? dirtySheetIds.includes(activeSheet.sheetId) : false;

  const currentView = useMemo<SheetViewMeta>(
    () =>
      activeSheet
        ? (viewStateBySheet[activeSheet.sheetId] ?? { filters: {}, sort: null })
        : { filters: {}, sort: null },
    [activeSheet, viewStateBySheet],
  );

  const activeFilterCount = useMemo(
    () => Object.values(currentView.filters).filter((f) => isColumnFilterActive(f)).length,
    [currentView.filters],
  );

  useEffect(() => {
    if (sheets.length > 0 && !sheets.some((s) => s.sheetId === activeSheetId)) {
      setActiveSheetId(defaultSheetId);
    }
  }, [sheets, activeSheetId, defaultSheetId]);

  useEffect(() => {
    if (!focusRequest) return;
    if (sheets.some((s) => s.sheetId === focusRequest.sheetId)) {
      setActiveSheetId(focusRequest.sheetId);
      setHighlightEmployeeName(focusRequest.employeeName ?? null);
      setSelectedRowId(null);
      setConfirmingReset(false);
    }
  }, [focusRequest, sheets]);

  useEffect(() => {
    if (sheets.some((s) => s.sheetId === activeSheetId)) {
      saveActiveStatementSheetId(activeSheetId);
    }
  }, [activeSheetId, sheets]);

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

  // Keep active year tab visible inside horizontally scrollable strip
  useEffect(() => {
    const strip = yearStripRef.current;
    if (!strip || !activeSheet) return;
    const activeBtn = strip.querySelector<HTMLButtonElement>(
      `[data-sheet-id="${activeSheet.sheetId}"]`,
    );
    if (activeBtn && typeof activeBtn.scrollIntoView === 'function') {
      activeBtn.scrollIntoView({ behavior: 'smooth', inline: 'nearest', block: 'nearest' });
    }
  }, [activeSheet]);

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

  const getFilteredSheetSnapshot = useCallback((): StatementSheet | null => {
    if (!activeSheet) return null;
    return {
      ...activeSheet,
      rows: applySheetFiltersAndSort({
        rows: activeSheet.rows,
        filters: currentView.filters,
        sort: currentView.sort,
        getCellValue: getStatementCellValue,
        getCellColor: (r) => r.color ?? '',
        getColumnKind: getStatementColumnKind,
      }),
    };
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
    const nextNo = activeSheet.rows.reduce((max, r) => Math.max(max, r.empNo), 0) + 1;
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
  };

  const applyFillColor = (color: SheetRowColor) => {
    if (!activeSheet || !selectedRowId) {
      setShowColorMenu(false);
      return;
    }
    onChangeSheet({
      ...activeSheet,
      rows: activeSheet.rows.map((r) => (r.id === selectedRowId ? { ...r, color } : r)),
    });
    setShowColorMenu(false);
  };

  if (isLoading && sheets.length === 0) {
    return (
      <section className="bg-white border border-slate-200 rounded-lg p-12 text-center">
        <p className="text-sm font-medium text-slate-700">
          Loading Statement of Leave Credits and Balances...
        </p>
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
      aria-label="Statement of Leave Credits and Balances"
      data-testid="statements-workspace"
      className="bg-white border border-slate-300 rounded-lg shadow-sm flex flex-col min-w-0 print:block print-full-width"
    >
      <style>{`@media print { @page { size: landscape; margin: 5mm 6mm; } }`}</style>

      {/* Top Ribbon Toolbar */}
      <div className="no-print bg-[#F8FAFC] border-b border-slate-200 px-3 py-2 flex flex-wrap items-center justify-between gap-2 rounded-t-lg">
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
          <div className="inline-flex items-center gap-1.5 pr-2 mr-0.5 border-r border-slate-200">
            <FileBarChart2 className="w-4 h-4 text-[#1E3A5F] shrink-0" aria-hidden="true" />
            <span className="text-xs font-semibold text-slate-900 whitespace-nowrap">
              Statement of Leave Credits
            </span>
          </div>

          <button
            type="button"
            onClick={() => void onSaveSheet(activeSheet)}
            disabled={isSaving}
            data-testid="statements-save-button"
            title="Save active year statement to Firestore (Ctrl+S)"
            className={`wb-cell-btn inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-semibold text-white transition-colors disabled:opacity-60 ${
              isDirty ? 'bg-[#107C41] hover:bg-[#0D6A37]' : 'bg-[#1E3A5F] hover:bg-[#294973]'
            }`}
          >
            {isSaving ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Save className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            <span>{isSaving ? 'Saving...' : isDirty ? 'Save Year*' : 'Save Year'}</span>
          </button>

          {dirtyStatementIds.length > 1 && (
            <button
              type="button"
              onClick={() => void onSaveAllDirty()}
              disabled={isSaving}
              data-testid="statements-save-all-button"
              className="wb-cell-btn inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-semibold text-[#0C6132] bg-emerald-50 border border-emerald-300 hover:bg-emerald-100 disabled:opacity-60"
            >
              <Save className="w-3.5 h-3.5 text-[#107C41]" aria-hidden="true" />
              <span>Save All ({dirtyStatementIds.length})</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleAddRow}
            disabled={totalRowCount >= 200}
            data-testid="statements-add-row-button"
            className="wb-cell-btn inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 disabled:opacity-50"
          >
            <Plus className="w-3.5 h-3.5 text-[#107C41]" aria-hidden="true" />
            <span>Add Row</span>
          </button>

          <button
            type="button"
            onClick={onSyncAllFromCards}
            data-testid="statements-sync-cards-button"
            title="Add missing employees from their entrance year and refresh year-end SL/VL balances"
            className="wb-cell-btn inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium text-[#1E3A5F] bg-white border border-slate-300 hover:bg-slate-100"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Sync from Cards</span>
          </button>

          {/* Fill Color */}
          <div className="relative" ref={colorMenuRef}>
            <button
              type="button"
              onClick={() => setShowColorMenu((prev) => !prev)}
              disabled={!selectedRowId}
              data-testid="statements-fill-color-button"
              aria-label="Fill color"
              title={selectedRowId ? 'Fill selected row color' : 'Select a row first'}
              className="wb-cell-btn inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 disabled:opacity-50"
            >
              <PaintBucket className="w-3.5 h-3.5 text-amber-600" aria-hidden="true" />
              <span className="hidden sm:inline">Fill Color</span>
              <ChevronDown className="w-3 h-3 text-slate-400" aria-hidden="true" />
            </button>
            {showColorMenu && (
              <div
                role="menu"
                className="absolute left-0 top-full mt-1 w-48 bg-white border border-slate-200 rounded-lg shadow-lg p-2 z-40 space-y-1"
              >
                <p className="text-[10.5px] font-medium text-slate-500 px-1">
                  Apply to selected row
                </p>
                {SHEET_COLOR_OPTIONS.map((opt) => (
                  <button
                    key={opt.key || 'none'}
                    type="button"
                    role="menuitem"
                    onClick={() => applyFillColor(opt.key)}
                    className="wb-cell-btn w-full flex items-center gap-2 px-2 py-1 rounded text-xs text-slate-800 hover:bg-slate-100"
                  >
                    <span className={`w-4 h-4 rounded-sm border ${opt.swatchClass}`} />
                    <span>{opt.label}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {hasFiltersOrSort && (
            <button
              type="button"
              onClick={clearAllFilters}
              data-testid="statements-clear-filters-button"
              className="wb-cell-btn inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium text-emerald-900 bg-emerald-50 border border-emerald-300 hover:bg-emerald-100"
            >
              <FilterX className="w-3.5 h-3.5 text-[#107C41]" aria-hidden="true" />
              <span>
                Clear Filters{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
              </span>
            </button>
          )}

          <span
            data-testid="statements-row-count"
            className="text-[11px] text-slate-500 tabular-nums px-1"
          >
            {visibleRowCount === totalRowCount
              ? `${totalRowCount} ${totalRowCount === 1 ? 'row' : 'rows'}`
              : `Showing ${visibleRowCount} of ${totalRowCount} rows`}
          </span>
        </div>

        {/* Right Controls: Reset, Export, Print */}
        <div className="flex items-center gap-1.5">
          {confirmingReset ? (
            <div className="inline-flex items-center gap-1 bg-amber-50 border border-amber-300 rounded-md px-2 py-1 text-xs">
              <span className="text-amber-900 font-medium">
                Reset {activeYear ?? 'year'}?
              </span>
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
              aria-label="Reset active year statement"
              title="Reset this year's statement to its default template"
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
              data-testid="statements-export-button"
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
            aria-label="Print active year statement"
            className="wb-cell-btn inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-100"
          >
            <Printer className="w-3.5 h-3.5 text-slate-600" aria-hidden="true" />
            <span className="hidden sm:inline">Print</span>
          </button>
        </div>
      </div>

      {/* Year Tabs Strip (2015 .. current year) */}
      <div className="no-print bg-[#F1F5F9] border-b border-slate-200 px-3 pt-2 flex flex-col gap-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
          <span className="font-semibold text-slate-700 uppercase tracking-wide">
            Years (2015 – {latestYear})
          </span>
          <span className="text-slate-500">
            New employees are automatically added from their entrance year through {latestYear}.
          </span>
        </div>
        <div
          ref={yearStripRef}
          role="tablist"
          aria-label="Statement of Leave Credits Years"
          data-testid="statement-year-tabs"
          className="flex items-end gap-1 overflow-x-auto min-w-0 pb-0"
        >
          {sheets.map((sheet) => {
            const yr = getStatementYearFromSheet(sheet);
            const label = yr !== null ? String(yr) : sheet.tabLabel;
            const isActive = sheet.sheetId === activeSheet.sheetId;
            const sheetDirty = dirtySheetIds.includes(sheet.sheetId);
            const count = sheet.rows.length;

            return (
              <button
                key={sheet.sheetId}
                type="button"
                role="tab"
                aria-selected={isActive}
                data-sheet-id={sheet.sheetId}
                data-testid={`statement-year-tab-${label}`}
                onClick={() => {
                  setActiveSheetId(sheet.sheetId);
                  setHighlightEmployeeName(null);
                  setSelectedRowId(null);
                  setConfirmingReset(false);
                }}
                className={`wb-cell-btn inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-t-md border border-b-0 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-white text-[#1E3A5F] font-semibold border-slate-300 border-t-2 border-t-[#1E3A5F] -mb-px z-10'
                    : 'bg-slate-200/70 text-slate-600 border-transparent font-medium hover:bg-slate-200 hover:text-slate-900'
                }`}
              >
                <span className="tabular-nums">{label}</span>
                {count > 0 && (
                  <span
                    className={`text-[10px] tabular-nums ${
                      isActive ? 'text-slate-500' : 'text-slate-500/80'
                    }`}
                  >
                    {count}
                  </span>
                )}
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
            aria-label="Dismiss status message"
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
              aria-label="Dismiss statement error"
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
        className="bg-[#E5E7EB]/60 p-2.5 sm:p-4 max-h-[calc(100vh-260px)] min-h-[420px] overflow-auto rounded-b-lg print:bg-white print:p-0 print:min-h-0 print:max-h-none print:overflow-visible"
      >
        <div className="bg-white border border-slate-300 shadow-sm p-4 sm:p-6 mx-auto w-fit min-w-full print:w-full print:min-w-0 workbook-print-sheet">
          <StatementSheetView
            sheet={activeSheet}
            filters={currentView.filters}
            sort={currentView.sort}
            selectedRowId={selectedRowId}
            highlightEmployeeName={highlightEmployeeName}
            onSelectRow={setSelectedRowId}
            onUpdateSheet={onChangeSheet}
            onSetFilter={setSheetFilter}
            onSetSort={setSheetSort}
            onExportVisibleCsv={handleExportCsv}
            onExportVisibleExcel={handleExportExcel}
          />
          {activeSheet.rows.length === 0 && !hasFiltersOrSort && (
            <div className="no-print mt-4 flex flex-wrap items-center justify-center gap-2 rounded-md border border-dashed border-slate-300 bg-slate-50 px-4 py-3 text-xs text-slate-600">
              <span>
                No employees recorded yet for <strong>{activeYear ?? activeSheet.tabLabel}</strong>.
              </span>
              <button
                type="button"
                onClick={onSyncAllFromCards}
                className="wb-cell-btn inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#1E3A5F] text-white font-medium hover:bg-[#294973]"
              >
                <RefreshCw className="w-3 h-3" aria-hidden="true" />
                <span>Sync from Leave Cards</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
