import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  Columns3,
  Copy,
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
  Trash2,
  X,
} from 'lucide-react';
import {
  DEFAULT_WORKBOOK_SHEET_IDS,
  MAX_CUSTOM_COLUMNS,
  MAX_WORKBOOK_SHEETS,
  createBlankAnnualBalancesSheet,
  createBlankWorkbookSheet,
  duplicateWorkbookSheet,
} from '../../data/seedWorkbook';
import {
  PERFECT_ATTENDANCE_MONTHS,
  type AttendanceRow,
  type BalanceRow,
  type ColumnFilterState,
  type ColumnSortState,
  type CustomSheetColumn,
  type CustomSheetRow,
  type LeaveScheduleRow,
  type MonthKey,
  type PerfectAttendanceRow,
  type SheetRowColor,
  type StatementRow,
  type WorkbookSheet,
  type WorkbookSheetType,
} from '../../types/workbook';
import {
  DEFAULT_CONSTANT_FACTOR,
  SHEET_COLOR_OPTIONS,
  applySheetFiltersAndSort,
  createWorkbookRowId,
  isAnnualBalancesSheet,
  isColumnFilterActive,
} from '../../utils/workbookEngine';
import {
  buildFlatExportForSheet,
  downloadFlatExportCsv,
  downloadFlatExportExcelHtml,
  downloadWorkbookSheetPdf,
} from '../../utils/workbookExport';
import { loadActiveSheetId, saveActiveSheetId } from '../../utils/storage';
import {
  AnnualLeaveBalancesSheetView,
  getAnnualBalanceCellColor,
  getAnnualBalanceCellValue,
  getAnnualBalanceColumnKind,
} from './AnnualLeaveBalancesSheetView';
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
  CustomSheetView,
  getCustomCellColor,
  getCustomCellValue,
  makeCustomColumnKindGetter,
} from './CustomSheetView';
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

const NFA_TEMPLATE_OPTIONS: readonly { type: Exclude<WorkbookSheetType, 'custom'>; label: string }[] = [
  { type: 'attendance', label: 'Attendance & Leave' },
  { type: 'balances', label: 'Leave Balances' },
  { type: 'statement', label: 'Statement of Credits' },
  { type: 'perfect_attendance', label: 'Perfect Attendance' },
  { type: 'leave_schedule', label: 'Leave Schedule' },
];

function nextColumnLetter(index: number): string {
  let n = index;
  let out = '';
  do {
    out = String.fromCharCode(65 + (n % 26)) + out;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return out;
}

export interface WorkbookFocusRequest {
  sheetId: string;
  employeeName?: string;
  nonce: number;
}

interface WorkbookWorkspaceProps {
  sheets: WorkbookSheet[];
  dirtySheetIds: string[];
  isLoading: boolean;
  isSaving: boolean;
  errorMessage: string | null;
  statusMessage: string | null;
  focusRequest?: WorkbookFocusRequest | null;
  onChangeSheet: (next: WorkbookSheet) => void;
  onAddSheet?: (sheet: WorkbookSheet) => void;
  onDeleteSheet?: (sheetId: string) => Promise<boolean | void> | boolean | void;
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
  focusRequest,
  onChangeSheet,
  onAddSheet,
  onDeleteSheet,
  onSaveSheet,
  onResetSheet,
  onSyncBalancesFromCards,
  onReload,
  onDismissError,
  onDismissStatus,
}: WorkbookWorkspaceProps) {
  const [activeSheetId, setActiveSheetId] = useState<string>(
    () => loadActiveSheetId() ?? sheets[0]?.sheetId ?? 'leave-balances-2026',
  );
  const [highlightEmployeeName, setHighlightEmployeeName] = useState<string | null>(null);
  const [viewStateBySheet, setViewStateBySheet] = useState<Record<string, SheetViewMeta>>({});
  const [selectedRowId, setSelectedRowId] = useState<string | null>(null);
  const [selectedColKey, setSelectedColKey] = useState<string | null>(null);
  const [showColorMenu, setShowColorMenu] = useState(false);
  const [showExportMenu, setShowExportMenu] = useState(false);
  const [addSheetMenuAnchor, setAddSheetMenuAnchor] = useState<'top' | 'bottom' | null>(null);
  const [addMenuAlignRight, setAddMenuAlignRight] = useState(false);
  const [newSheetName, setNewSheetName] = useState('');
  const [confirmingReset, setConfirmingReset] = useState(false);
  const [confirmingDeleteSheetId, setConfirmingDeleteSheetId] = useState<string | null>(null);
  const [renamingSheetId, setRenamingSheetId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');

  const colorMenuRef = useRef<HTMLDivElement | null>(null);
  const exportMenuRef = useRef<HTMLDivElement | null>(null);
  const topAddSheetWrapRef = useRef<HTMLDivElement | null>(null);
  const addSheetWrapRef = useRef<HTMLDivElement | null>(null);
  const tabStripRef = useRef<HTMLDivElement | null>(null);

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
      if (
        (!addSheetWrapRef.current || !addSheetWrapRef.current.contains(target)) &&
        (!topAddSheetWrapRef.current || !topAddSheetWrapRef.current.contains(target))
      ) {
        setAddSheetMenuAnchor(null);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  useEffect(() => {
    if (!focusRequest) return;
    if (sheets.some((s) => s.sheetId === focusRequest.sheetId)) {
      setActiveSheetId(focusRequest.sheetId);
      setHighlightEmployeeName(focusRequest.employeeName ?? null);
      setSelectedRowId(null);
      setSelectedColKey(null);
    }
  }, [focusRequest, sheets]);

  useEffect(() => {
    if (sheets.some((s) => s.sheetId === activeSheetId)) {
      saveActiveSheetId(activeSheetId);
    }
  }, [activeSheetId, sheets]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && addSheetMenuAnchor !== null) {
        setAddSheetMenuAnchor(null);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        if (!activeSheet || isSaving) return;
        e.preventDefault();
        void onSaveSheet(activeSheet);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeSheet, isSaving, onSaveSheet, addSheetMenuAnchor]);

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
        if (isAnnualBalancesSheet(activeSheet)) {
          return {
            ...activeSheet,
            rows: applySheetFiltersAndSort({
              rows: activeSheet.rows,
              filters,
              sort,
              getCellValue: (r, k) => getAnnualBalanceCellValue(r, k, activeSheet.meta),
              getCellColor: getAnnualBalanceCellColor,
              getColumnKind: getAnnualBalanceColumnKind,
            }),
          };
        }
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
      case 'custom':
        return {
          ...activeSheet,
          rows: applySheetFiltersAndSort({
            rows: activeSheet.rows,
            filters,
            sort,
            getCellValue: getCustomCellValue,
            getCellColor: getCustomCellColor,
            getColumnKind: makeCustomColumnKindGetter(activeSheet.meta.columns),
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
        const annual = isAnnualBalancesSheet(activeSheet);
        const newRow: BalanceRow = annual
          ? {
              id: createWorkbookRowId('bal26'),
              empNo: nextNo,
              name: '',
              sl: 0,
              vl: 0,
              remarks: '',
              novFl: '',
              novSpcl: '',
              novWl: '',
              decFl: '',
              decSpcl: '',
              decWl: '',
              availedFl: '',
              availedSpcl: '',
              availedWl: '',
              office: '',
            }
          : {
              id: createWorkbookRowId('bal'),
              empNo: nextNo,
              name: '',
              sl: 0,
              vl: 0,
              remarks: '',
            };
        onChangeSheet({ ...activeSheet, rows: [...activeSheet.rows, newRow] });
        setSelectedRowId(newRow.id);
        setSelectedColKey(annual ? 'name' : null);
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
      case 'custom': {
        const nextNo = activeSheet.rows.reduce((max, r) => Math.max(max, r.no), 0) + 1;
        const newRow: CustomSheetRow = {
          id: createWorkbookRowId('cust'),
          no: nextNo,
          cells: {},
        };
        onChangeSheet({ ...activeSheet, rows: [...activeSheet.rows, newRow] });
        setSelectedRowId(newRow.id);
        setSelectedColKey(activeSheet.meta.columns[0]?.key ?? null);
        break;
      }
    }
  };

  const handleAddColumn = () => {
    if (!activeSheet || activeSheet.sheetType !== 'custom') return;
    const cols = activeSheet.meta.columns;
    if (cols.length >= MAX_CUSTOM_COLUMNS) return;
    const existingKeys = new Set(cols.map((c) => c.key));
    let idx = cols.length;
    let letter = nextColumnLetter(idx);
    let key = `col_${letter.toLowerCase()}`;
    while (existingKeys.has(key)) {
      idx += 1;
      letter = nextColumnLetter(idx);
      key = `col_${letter.toLowerCase()}`;
    }
    const newCol: CustomSheetColumn = {
      key,
      label: `Column ${letter}`,
      kind: 'text',
    };
    onChangeSheet({
      ...activeSheet,
      meta: { ...activeSheet.meta, columns: [...cols, newCol] },
    });
  };

  const handleCreateSheet = (sheetType: WorkbookSheetType) => {
    if (!onAddSheet || sheets.length >= MAX_WORKBOOK_SHEETS) return;
    const created = createBlankWorkbookSheet(sheetType, {
      tabLabel: newSheetName.trim() || undefined,
      existingSheets: sheets,
    });
    onAddSheet(created);
    setActiveSheetId(created.sheetId);
    setSelectedRowId(null);
    setSelectedColKey(null);
    setConfirmingReset(false);
    setConfirmingDeleteSheetId(null);
    setRenamingSheetId(null);
    setNewSheetName('');
    setAddSheetMenuAnchor(null);
    requestAnimationFrame(() => {
      if (tabStripRef.current) {
        tabStripRef.current.scrollLeft = tabStripRef.current.scrollWidth;
      }
    });
  };

  const handleCreateAnnualBalancesSheet = () => {
    if (!onAddSheet || sheets.length >= MAX_WORKBOOK_SHEETS) return;
    const created = createBlankAnnualBalancesSheet({
      tabLabel: newSheetName.trim() || undefined,
      existingSheets: sheets,
    });
    onAddSheet(created);
    setActiveSheetId(created.sheetId);
    setSelectedRowId(null);
    setSelectedColKey(null);
    setHighlightEmployeeName(null);
    setConfirmingReset(false);
    setConfirmingDeleteSheetId(null);
    setRenamingSheetId(null);
    setNewSheetName('');
    setAddSheetMenuAnchor(null);
    requestAnimationFrame(() => {
      if (tabStripRef.current) {
        tabStripRef.current.scrollLeft = tabStripRef.current.scrollWidth;
      }
    });
  };

  const handleDuplicateCurrentSheet = () => {
    if (!onAddSheet || !activeSheet || sheets.length >= MAX_WORKBOOK_SHEETS) return;
    const copy = duplicateWorkbookSheet(activeSheet, sheets, newSheetName.trim() || undefined);
    onAddSheet(copy);
    setActiveSheetId(copy.sheetId);
    setSelectedRowId(null);
    setSelectedColKey(null);
    setConfirmingReset(false);
    setConfirmingDeleteSheetId(null);
    setRenamingSheetId(null);
    setNewSheetName('');
    setAddSheetMenuAnchor(null);
    requestAnimationFrame(() => {
      if (tabStripRef.current) {
        tabStripRef.current.scrollLeft = tabStripRef.current.scrollWidth;
      }
    });
  };

  const handleConfirmDeleteSheet = async () => {
    if (!confirmingDeleteSheetId || !onDeleteSheet) return;
    const targetId = confirmingDeleteSheetId;
    const idx = sheets.findIndex((s) => s.sheetId === targetId);
    const fallbackId =
      idx > 0 ? sheets[idx - 1]?.sheetId : (sheets[1]?.sheetId ?? sheets[0]?.sheetId);
    setConfirmingDeleteSheetId(null);
    const deleted = await onDeleteSheet(targetId);
    if (deleted === false) return;
    setViewStateBySheet((prev) => {
      if (!(targetId in prev)) return prev;
      const next = { ...prev };
      delete next[targetId];
      return next;
    });
    if (activeSheetId === targetId && fallbackId && fallbackId !== targetId) {
      setActiveSheetId(fallbackId);
      setSelectedRowId(null);
      setSelectedColKey(null);
    }
  };

  const commitRenameSheet = (sheet: WorkbookSheet) => {
    const trimmed = renameDraft.trim().slice(0, 60);
    setRenamingSheetId(null);
    if (trimmed && trimmed !== sheet.tabLabel) {
      onChangeSheet({ ...sheet, tabLabel: trimmed });
    }
  };

  const isActiveAnnualBalances = activeSheet ? isAnnualBalancesSheet(activeSheet) : false;
  const supportsCellFill =
    activeSheet?.sheetType === 'leave_schedule' ||
    activeSheet?.sheetType === 'custom' ||
    isActiveAnnualBalances;

  const applyFillColor = (color: SheetRowColor, scope: 'auto' | 'row' = 'auto') => {
    if (!activeSheet || !selectedRowId) {
      setShowColorMenu(false);
      return;
    }
    if (
      (activeSheet.sheetType === 'leave_schedule' ||
        activeSheet.sheetType === 'custom' ||
        (activeSheet.sheetType === 'balances' && isAnnualBalancesSheet(activeSheet))) &&
      selectedColKey &&
      scope === 'auto'
    ) {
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
        }) as never,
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
  const isDefaultActiveSheet = DEFAULT_WORKBOOK_SHEET_IDS.has(activeSheet.sheetId);
  const sheetPendingDelete = confirmingDeleteSheetId
    ? (sheets.find((s) => s.sheetId === confirmingDeleteSheetId) ?? null)
    : null;
  const isPortraitPrint =
    (activeSheet.sheetType === 'balances' && !isActiveAnnualBalances) ||
    (activeSheet.sheetType === 'custom' && activeSheet.meta.columns.length <= 5);

  return (
    <section
      aria-label="NFA Excel-Style Reports Workbook"
      data-testid="workbook-workspace"
      className="bg-white border border-slate-300 rounded-lg shadow-sm flex flex-col min-w-0 print:block print-full-width"
    >
      {/* Dynamic @page settings active only while the workbook is mounted */}
      <style>{`@media print { @page { size: ${isPortraitPrint ? 'portrait' : 'landscape'}; margin: ${isPortraitPrint ? '8mm' : '5mm 6mm'}; } }`}</style>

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

          {onAddSheet && (
            <div className="relative" ref={topAddSheetWrapRef}>
              <button
                type="button"
                disabled={sheets.length >= MAX_WORKBOOK_SHEETS}
                data-testid="workbook-add-sheet-top-button"
                aria-label="Add new sheet"
                aria-haspopup="dialog"
                aria-expanded={addSheetMenuAnchor === 'top'}
                title={
                  sheets.length >= MAX_WORKBOOK_SHEETS
                    ? `Maximum ${MAX_WORKBOOK_SHEETS} sheets reached`
                    : 'Add another sheet page (like Excel)'
                }
                onClick={() => {
                  const next = addSheetMenuAnchor === 'top' ? null : 'top';
                  if (next === 'top' && topAddSheetWrapRef.current) {
                    const rect = topAddSheetWrapRef.current.getBoundingClientRect();
                    setAddMenuAlignRight(rect.left + 272 > window.innerWidth - 12);
                  }
                  setAddSheetMenuAnchor(next);
                }}
                className="wb-cell-btn inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium text-[#0C6132] bg-emerald-50 border border-emerald-300 hover:bg-emerald-100 disabled:opacity-50 transition-colors"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-[#107C41]" aria-hidden="true" />
                <span>Add Sheet</span>
              </button>
              {addSheetMenuAnchor === 'top' && (
                <div
                  role="dialog"
                  aria-label="Add new sheet"
                  data-testid="workbook-add-sheet-menu"
                  className={`absolute top-full mt-1.5 w-64 bg-white border border-slate-200 rounded-lg shadow-xl p-2 z-50 space-y-1.5 ${
                    addMenuAlignRight ? 'right-0' : 'left-0'
                  }`}
                >
                  <div className="flex items-center justify-between px-1">
                    <span className="text-[11px] font-semibold text-slate-900">Add New Sheet</span>
                    <span className="text-[10px] text-slate-500 tabular-nums">
                      {sheets.length}/{MAX_WORKBOOK_SHEETS}
                    </span>
                  </div>
                  <input
                    type="text"
                    maxLength={60}
                    value={newSheetName}
                    onChange={(e) => setNewSheetName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleCreateSheet('custom');
                      }
                    }}
                    placeholder={`Sheet ${sheets.length + 1} (optional name)`}
                    aria-label="New sheet name"
                    data-testid="workbook-new-sheet-name-input"
                    className="w-full px-2 py-1.5 text-xs text-slate-900 bg-slate-50 border border-slate-300 rounded-md focus:bg-white focus:border-[#107C41] focus:outline-none"
                  />

                  <div className="space-y-0.5 pt-0.5">
                    <button
                      type="button"
                      onClick={() => handleCreateSheet('custom')}
                      data-testid="add-sheet-option-custom"
                      className="wb-cell-btn w-full flex items-center gap-2 px-2 py-1.5 rounded-md text-left hover:bg-emerald-50 text-slate-800"
                    >
                      <Plus className="w-3.5 h-3.5 text-[#107C41] shrink-0" aria-hidden="true" />
                      <span className="min-w-0">
                        <span className="block text-xs font-semibold text-slate-900">
                          Blank Custom Sheet
                        </span>
                        <span className="block text-[10px] text-slate-500">
                          Editable columns and rows
                        </span>
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={handleDuplicateCurrentSheet}
                      data-testid="add-sheet-option-duplicate"
                      className="wb-cell-btn w-full flex items-center gap-2 px-2 py-1.5 rounded-md text-left hover:bg-slate-100 text-slate-800"
                    >
                      <Copy className="w-3.5 h-3.5 text-[#1E3A5F] shrink-0" aria-hidden="true" />
                      <span className="min-w-0">
                        <span className="block text-xs font-medium text-slate-900">
                          Duplicate Current Sheet
                        </span>
                        <span className="block text-[10px] text-slate-500 truncate">
                          Copy of &ldquo;{activeSheet.tabLabel}&rdquo;
                        </span>
                      </span>
                    </button>
                  </div>

                  <div className="border-t border-slate-100 pt-1">
                    <p className="px-2 pb-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                      From NFA Template
                    </p>
                    <button
                      type="button"
                      onClick={handleCreateAnnualBalancesSheet}
                      data-testid="add-sheet-option-annual-balances"
                      className="wb-cell-btn w-full flex items-center gap-2 px-2 py-1 rounded-md text-left text-xs text-slate-700 hover:bg-slate-100 hover:text-slate-900"
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5 text-[#107C41] shrink-0" aria-hidden="true" />
                      <span className="truncate">Annual Leave Balances (FL/SPCL/WL)</span>
                    </button>
                    {NFA_TEMPLATE_OPTIONS.map((tpl) => (
                      <button
                        key={tpl.type}
                        type="button"
                        onClick={() => handleCreateSheet(tpl.type)}
                        data-testid={`add-sheet-option-${tpl.type}`}
                        className="wb-cell-btn w-full flex items-center gap-2 px-2 py-1 rounded-md text-left text-xs text-slate-700 hover:bg-slate-100 hover:text-slate-900"
                      >
                        <FileSpreadsheet className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                        <span className="truncate">{tpl.label}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {activeSheet.sheetType === 'custom' && (
            <button
              type="button"
              onClick={handleAddColumn}
              disabled={activeSheet.meta.columns.length >= MAX_CUSTOM_COLUMNS}
              data-testid="workbook-add-column-button"
              title="Add a new column (max 20)"
              className="wb-cell-btn inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 disabled:opacity-50"
            >
              <Columns3 className="w-3.5 h-3.5 text-[#1E3A5F]" aria-hidden="true" />
              <span>Add Column</span>
            </button>
          )}

          {/* Fill Color */}
          <div className="relative" ref={colorMenuRef}>
            <button
              type="button"
              onClick={() => setShowColorMenu((prev) => !prev)}
              disabled={!selectedRowId}
              data-testid="workbook-fill-color-button"
              aria-label="Fill color"
              title={
                selectedRowId
                  ? supportsCellFill && selectedColKey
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
                  {supportsCellFill && selectedColKey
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
                {supportsCellFill && selectedColKey && (
                  <div className="pt-1 mt-1 border-t border-slate-100 flex items-center gap-1 flex-wrap px-1">
                    <span className="text-[10px] text-slate-500 w-full">Or entire row:</span>
                    {SHEET_COLOR_OPTIONS.map((opt) => (
                      <button
                        key={`row-${opt.key || 'none'}`}
                        type="button"
                        role="menuitem"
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

          {activeSheet.sheetType === 'balances' && !isActiveAnnualBalances && onSyncBalancesFromCards && (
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

        {/* Right Controls: Reset / Delete, Export, Print */}
        <div className="flex items-center gap-1.5">
          {sheetPendingDelete ? (
            <div className="inline-flex items-center gap-1 bg-red-50 border border-red-300 rounded-md px-2 py-1 text-xs">
              <span className="text-red-900 font-medium max-w-[180px] truncate">
                Delete &ldquo;{sheetPendingDelete.tabLabel}&rdquo;?
              </span>
              <button
                type="button"
                disabled={isSaving}
                data-testid="workbook-confirm-delete-sheet"
                onClick={() => void handleConfirmDeleteSheet()}
                className="wb-cell-btn px-2 py-0.5 rounded bg-red-700 text-white font-semibold hover:bg-red-800 disabled:opacity-60"
              >
                Confirm
              </button>
              <button
                type="button"
                onClick={() => setConfirmingDeleteSheetId(null)}
                className="wb-cell-btn px-1.5 py-0.5 rounded text-slate-700 hover:bg-red-100"
              >
                Cancel
              </button>
            </div>
          ) : confirmingReset ? (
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
          ) : isDefaultActiveSheet ? (
            <button
              type="button"
              onClick={() => setConfirmingReset(true)}
              aria-label="Reset active sheet"
              title="Reset active sheet to default template"
              className="wb-cell-btn inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium text-slate-600 bg-white border border-slate-300 hover:bg-slate-100"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden lg:inline">Reset</span>
            </button>
          ) : onDeleteSheet && sheets.length > 1 ? (
            <button
              type="button"
              onClick={() => setConfirmingDeleteSheetId(activeSheet.sheetId)}
              data-testid="workbook-delete-sheet-button"
              aria-label={`Delete sheet ${activeSheet.tabLabel}`}
              title={`Delete "${activeSheet.tabLabel}"`}
              className="wb-cell-btn inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium text-red-700 bg-white border border-red-200 hover:bg-red-50"
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden lg:inline">Delete</span>
            </button>
          ) : null}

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
            aria-label="Print active sheet"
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
        className="bg-[#E5E7EB]/60 p-2.5 sm:p-4 max-h-[calc(100vh-205px)] min-h-[420px] overflow-auto print:bg-white print:p-0 print:min-h-0 print:max-h-none print:overflow-visible"
      >
        <div className="bg-white border border-slate-300 shadow-sm p-4 sm:p-6 mx-auto w-fit min-w-full print:w-full print:min-w-0 workbook-print-sheet">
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
          {activeSheet.sheetType === 'balances' && isActiveAnnualBalances && (
            <AnnualLeaveBalancesSheetView
              sheet={activeSheet}
              filters={currentView.filters}
              sort={currentView.sort}
              selectedRowId={selectedRowId}
              selectedColKey={selectedColKey}
              highlightEmployeeName={highlightEmployeeName}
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
          {activeSheet.sheetType === 'balances' && !isActiveAnnualBalances && (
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
          {activeSheet.sheetType === 'custom' && (
            <CustomSheetView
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
      <div className="no-print bg-[#F1F5F9] border-t border-slate-300 px-2 pt-1.5 flex items-end gap-1 rounded-b-lg">
        <div
          ref={tabStripRef}
          role="tablist"
          aria-label="Workbook Sheets"
          className="flex items-end gap-1 overflow-x-auto min-w-0"
        >
          {sheets.map((sheet) => {
            const isActive = sheet.sheetId === activeSheet.sheetId;
            const sheetDirty = dirtySheetIds.includes(sheet.sheetId);
            const isDefault = DEFAULT_WORKBOOK_SHEET_IDS.has(sheet.sheetId);
            const canDelete = isActive && !isDefault && Boolean(onDeleteSheet) && sheets.length > 1;
            const isRenaming = renamingSheetId === sheet.sheetId;
            const testId =
              isDefault && !isAnnualBalancesSheet(sheet)
                ? `sheet-tab-${sheet.sheetType}`
                : `sheet-tab-${sheet.sheetId}`;

            return (
              <div
                key={sheet.sheetId}
                role="presentation"
                className={`relative inline-flex items-center shrink-0 rounded-t-md border border-b-0 transition-colors ${
                  isActive
                    ? 'bg-white text-[#107C41] border-slate-300 border-t-2 border-t-[#107C41] -mb-px z-10'
                    : 'bg-slate-200/70 text-slate-600 border-transparent hover:bg-slate-200 hover:text-slate-900'
                }`}
              >
                {isRenaming ? (
                  <input
                    type="text"
                    autoFocus
                    maxLength={60}
                    value={renameDraft}
                    aria-label="Rename sheet tab"
                    data-testid="workbook-rename-tab-input"
                    onChange={(e) => setRenameDraft(e.target.value)}
                    onBlur={() => commitRenameSheet(sheet)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        commitRenameSheet(sheet);
                      } else if (e.key === 'Escape') {
                        setRenamingSheetId(null);
                      }
                    }}
                    className="w-36 px-2.5 py-1.5 text-xs font-semibold text-slate-900 bg-emerald-50/40 rounded-t-md focus:outline-none focus:ring-1 focus:ring-inset focus:ring-[#107C41]"
                  />
                ) : (
                  <button
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    data-testid={testId}
                    data-sheet-type={sheet.sheetType}
                    title={isActive ? 'Double-click to rename sheet' : sheet.tabLabel}
                    onClick={() => {
                      setActiveSheetId(sheet.sheetId);
                      setHighlightEmployeeName(null);
                      setSelectedRowId(null);
                      setSelectedColKey(null);
                      setConfirmingReset(false);
                      setConfirmingDeleteSheetId(null);
                    }}
                    onDoubleClick={() => {
                      if (!isActive) return;
                      setRenamingSheetId(sheet.sheetId);
                      setRenameDraft(sheet.tabLabel);
                    }}
                    className={`wb-cell-btn inline-flex items-center gap-1.5 py-2 text-xs whitespace-nowrap rounded-t-md ${
                      isActive ? 'font-semibold text-[#107C41]' : 'font-medium text-inherit'
                    } ${canDelete ? 'pl-3 pr-1.5' : 'px-3.5'}`}
                  >
                    <span>{sheet.tabLabel}</span>
                    {sheetDirty && (
                      <span
                        aria-label="Unsaved changes"
                        className="w-1.5 h-1.5 rounded-full bg-amber-500"
                      />
                    )}
                  </button>
                )}
                {canDelete && !isRenaming && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setConfirmingDeleteSheetId(sheet.sheetId);
                    }}
                    aria-label={`Delete sheet ${sheet.tabLabel}`}
                    data-testid={`delete-tab-${sheet.sheetId}`}
                    title={`Delete "${sheet.tabLabel}"`}
                    className="wb-cell-btn mr-1.5 p-0.5 rounded text-slate-400 hover:text-red-600 hover:bg-red-50"
                  >
                    <X className="w-3 h-3" aria-hidden="true" />
                  </button>
                )}
              </div>
            );
          })}
        </div>

        {onAddSheet && (
          <div className="relative shrink-0 pb-1 pl-0.5" ref={addSheetWrapRef}>
            <button
              type="button"
              disabled={sheets.length >= MAX_WORKBOOK_SHEETS}
              data-testid="workbook-add-sheet-button"
              aria-label="Add new sheet"
              aria-haspopup="dialog"
              aria-expanded={addSheetMenuAnchor === 'bottom'}
              title={
                sheets.length >= MAX_WORKBOOK_SHEETS
                  ? `Maximum ${MAX_WORKBOOK_SHEETS} sheets reached`
                  : 'Add another sheet page'
              }
              onClick={() => {
                const next = addSheetMenuAnchor === 'bottom' ? null : 'bottom';
                if (next === 'bottom' && addSheetWrapRef.current) {
                  const rect = addSheetWrapRef.current.getBoundingClientRect();
                  setAddMenuAlignRight(rect.left + 272 > window.innerWidth - 12);
                }
                setAddSheetMenuAnchor(next);
              }}
              className="wb-cell-btn inline-flex items-center gap-1 px-2.5 h-7 rounded-md text-xs font-semibold text-[#0C6132] bg-emerald-50/90 border border-emerald-300 hover:bg-emerald-100 disabled:opacity-40 whitespace-nowrap transition-colors"
            >
              <Plus className="w-3.5 h-3.5 text-[#107C41]" aria-hidden="true" />
              <span>Add Sheet</span>
            </button>

            {addSheetMenuAnchor === 'bottom' && (
              <div
                role="dialog"
                aria-label="Add new sheet"
                data-testid="workbook-add-sheet-menu"
                className={`absolute bottom-full mb-1.5 w-64 bg-white border border-slate-200 rounded-lg shadow-xl p-2 z-50 space-y-1.5 ${
                  addMenuAlignRight ? 'right-0' : 'left-0'
                }`}
              >
                <div className="flex items-center justify-between px-1">
                  <span className="text-[11px] font-semibold text-slate-900">Add New Sheet</span>
                  <span className="text-[10px] text-slate-500 tabular-nums">
                    {sheets.length}/{MAX_WORKBOOK_SHEETS}
                  </span>
                </div>
                <input
                  type="text"
                  maxLength={60}
                  value={newSheetName}
                  onChange={(e) => setNewSheetName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleCreateSheet('custom');
                    }
                  }}
                  placeholder={`Sheet ${sheets.length + 1} (optional name)`}
                  aria-label="New sheet name"
                  data-testid="workbook-new-sheet-name-input"
                  className="w-full px-2 py-1.5 text-xs text-slate-900 bg-slate-50 border border-slate-300 rounded-md focus:bg-white focus:border-[#107C41] focus:outline-none"
                />

                <div className="space-y-0.5 pt-0.5">
                  <button
                    type="button"
                    onClick={() => handleCreateSheet('custom')}
                    data-testid="add-sheet-option-custom"
                    className="wb-cell-btn w-full flex items-center gap-2 px-2 py-1.5 rounded-md text-left hover:bg-emerald-50 text-slate-800"
                  >
                    <Plus className="w-3.5 h-3.5 text-[#107C41] shrink-0" aria-hidden="true" />
                    <span className="min-w-0">
                      <span className="block text-xs font-semibold text-slate-900">
                        Blank Custom Sheet
                      </span>
                      <span className="block text-[10px] text-slate-500">
                        Editable columns and rows
                      </span>
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={handleDuplicateCurrentSheet}
                    data-testid="add-sheet-option-duplicate"
                    className="wb-cell-btn w-full flex items-center gap-2 px-2 py-1.5 rounded-md text-left hover:bg-slate-100 text-slate-800"
                  >
                    <Copy className="w-3.5 h-3.5 text-[#1E3A5F] shrink-0" aria-hidden="true" />
                    <span className="min-w-0">
                      <span className="block text-xs font-medium text-slate-900">
                        Duplicate Current Sheet
                      </span>
                      <span className="block text-[10px] text-slate-500 truncate">
                        Copy of &ldquo;{activeSheet.tabLabel}&rdquo;
                      </span>
                    </span>
                  </button>
                </div>

                <div className="border-t border-slate-100 pt-1">
                  <p className="px-2 pb-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                    From NFA Template
                  </p>
                  <button
                    type="button"
                    onClick={handleCreateAnnualBalancesSheet}
                    data-testid="add-sheet-option-annual-balances"
                    className="wb-cell-btn w-full flex items-center gap-2 px-2 py-1 rounded-md text-left text-xs text-slate-700 hover:bg-slate-100 hover:text-slate-900"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5 text-[#107C41] shrink-0" aria-hidden="true" />
                    <span className="truncate">Annual Leave Balances (FL/SPCL/WL)</span>
                  </button>
                  {NFA_TEMPLATE_OPTIONS.map((tpl) => (
                    <button
                      key={tpl.type}
                      type="button"
                      onClick={() => handleCreateSheet(tpl.type)}
                      data-testid={`add-sheet-option-${tpl.type}`}
                      className="wb-cell-btn w-full flex items-center gap-2 px-2 py-1 rounded-md text-left text-xs text-slate-700 hover:bg-slate-100 hover:text-slate-900"
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                      <span className="truncate">{tpl.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
