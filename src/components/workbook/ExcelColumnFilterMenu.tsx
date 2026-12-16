import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowDownAZ,
  ArrowDownWideNarrow,
  ArrowUpAZ,
  BarChart3,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  Download,
  Filter,
  FilterX,
  Palette,
  Search,
} from 'lucide-react';
import type {
  ColumnFilterState,
  ColumnSortState,
  DateFilterOperator,
  SheetRowColor,
  TextFilterOperator,
} from '../../types/workbook';
import {
  BLANK_FILTER_LABEL,
  MONTH_NAMES,
  SHEET_COLOR_OPTIONS,
  WEEKDAY_LABELS,
  buildDateFilterTree,
  isColumnFilterActive,
  parseSheetDate,
  type FilterColumnKind,
} from '../../utils/workbookEngine';

type MenuTab = 'value' | 'color' | 'rule';
type ValueListSort = 'name_asc' | 'name_desc' | 'count_desc' | 'count_asc';

export interface ExcelColumnFilterProps {
  columnKey: string;
  columnLabel: string;
  kind: FilterColumnKind;
  /** Raw trimmed string values from rows passing all OTHER column filters. */
  availableValues: string[];
  /** Cell/row fill colors aligned with availableValues (same length). */
  availableColors: SheetRowColor[];
  filter: ColumnFilterState | undefined;
  sort: ColumnSortState | null;
  onApplyFilter: (next: ColumnFilterState | undefined) => void;
  onApplySort: (next: ColumnSortState | null) => void;
  onExportVisibleCsv?: () => void;
  onExportVisibleExcel?: () => void;
  /** Optional alignment/padding helper for header text beside trigger. */
  align?: 'left' | 'center';
  compact?: boolean;
  /** Optional prominent Excel-style green triangle framed box (used on Sheet 5). */
  prominentTrigger?: boolean;
  /** Optional custom node rendered in place of the static columnLabel text (e.g. editable input). */
  labelNode?: ReactNode;
}

interface TriCheckboxProps {
  checked: boolean;
  indeterminate?: boolean;
  onChange: () => void;
  ariaLabel: string;
}

function TriCheckbox({ checked, indeterminate = false, onChange, ariaLabel }: TriCheckboxProps) {
  const ref = useRef<HTMLInputElement | null>(null);
  useEffect(() => {
    if (ref.current) {
      ref.current.indeterminate = indeterminate;
    }
  }, [indeterminate]);

  return (
    <input
      ref={ref}
      type="checkbox"
      checked={checked}
      onChange={onChange}
      aria-label={ariaLabel}
      className="h-3.5 w-3.5 shrink-0 rounded-[3px] border-slate-300 text-[#2563EB] accent-[#2563EB] focus:ring-1 focus:ring-[#107C41] cursor-pointer"
    />
  );
}

const POPOVER_WIDTH = 360;
const POPOVER_EST_HEIGHT = 480;

export function ExcelFilterHeaderCell({
  columnKey,
  columnLabel,
  kind,
  availableValues,
  availableColors,
  filter,
  sort,
  onApplyFilter,
  onApplySort,
  onExportVisibleCsv,
  onExportVisibleExcel,
  align = 'center',
  compact = false,
  prominentTrigger = false,
  labelNode,
}: ExcelColumnFilterProps) {
  const [isOpen, setIsOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const active = isColumnFilterActive(filter);
  const isSorted = sort?.columnKey === columnKey && Boolean(sort.direction);

  return (
    <div
      className={`flex items-center gap-0.5 w-full min-w-0 ${
        align === 'left' ? 'justify-between' : 'justify-between'
      }`}
    >
      {labelNode ?? (
        <span
          className={`flex-1 min-w-0 leading-tight font-bold text-slate-900 ${
            align === 'center' ? 'text-center' : 'text-left'
          } ${compact ? 'text-[10px]' : 'text-[11px]'}`}
        >
          {columnLabel}
        </span>
      )}
      <button
        ref={triggerRef}
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setIsOpen((prev) => !prev);
        }}
        aria-label={`Filter and sort ${columnLabel}`}
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        data-testid={`filter-trigger-${columnKey}`}
        title={
          active || isSorted
            ? `Filter / Sort ${columnLabel} (active)`
            : `Filter / Sort ${columnLabel}`
        }
        className={`wb-cell-btn no-print shrink-0 inline-flex items-center justify-center rounded-[2px] border transition-colors ${
          prominentTrigger ? 'w-[18px] h-[18px]' : 'w-[15px] h-[15px]'
        } ${
          active || isSorted || isOpen
            ? 'bg-[#107C41] border-[#0C6132] text-white'
            : prominentTrigger
              ? 'bg-white border-slate-300 text-[#107C41] hover:bg-emerald-50 hover:border-[#107C41]'
              : 'bg-slate-50/80 border-slate-300/80 text-[#107C41]/85 hover:bg-emerald-50 hover:border-[#107C41] hover:text-[#107C41]'
        }`}
      >
        {active ? (
          <Filter className="w-2.5 h-2.5 fill-current" aria-hidden="true" />
        ) : (
          <svg
            viewBox="0 0 10 6"
            className={`${prominentTrigger ? 'w-2 h-1.5' : 'w-[7px] h-[5px]'} fill-current`}
            aria-hidden="true"
          >
            {isSorted && sort?.direction === 'asc' ? (
              <path d="M5 0.5L9.5 5.5H0.5L5 0.5Z" />
            ) : (
              <path d="M5 5.5L0.5 0.5H9.5L5 5.5Z" />
            )}
          </svg>
        )}
      </button>

      {isOpen && triggerRef.current && (
        <ExcelColumnFilterPopover
          anchorEl={triggerRef.current}
          columnKey={columnKey}
          columnLabel={columnLabel}
          kind={kind}
          availableValues={availableValues}
          availableColors={availableColors}
          filter={filter}
          sort={sort}
          onClose={() => setIsOpen(false)}
          onApplyFilter={(next) => {
            onApplyFilter(next);
            setIsOpen(false);
          }}
          onApplySort={(next) => {
            onApplySort(next);
            setIsOpen(false);
          }}
          onExportVisibleCsv={onExportVisibleCsv}
          onExportVisibleExcel={onExportVisibleExcel}
        />
      )}
    </div>
  );
}

interface PopoverProps extends Omit<ExcelColumnFilterProps, 'align' | 'compact' | 'prominentTrigger'> {
  anchorEl: HTMLButtonElement;
  onClose: () => void;
}

function ExcelColumnFilterPopover({
  anchorEl,
  columnKey,
  columnLabel,
  kind,
  availableValues,
  availableColors,
  filter,
  sort,
  onClose,
  onApplyFilter,
  onApplySort,
  onExportVisibleCsv,
  onExportVisibleExcel,
}: PopoverProps) {
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const [coords, setCoords] = useState<{ top: number; left: number; width: number }>({
    top: 80,
    left: 80,
    width: POPOVER_WIDTH,
  });

  const valueCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const raw of availableValues) {
      const trimmed = raw.trim();
      map.set(trimmed, (map.get(trimmed) ?? 0) + 1);
    }
    return map;
  }, [availableValues]);

  const allUniqueValues = useMemo(() => Array.from(valueCounts.keys()), [valueCounts]);
  const totalCount = availableValues.length;

  const dateTree = useMemo(
    () => (kind === 'date' ? buildDateFilterTree(availableValues) : null),
    [kind, availableValues],
  );

  const colorCounts = useMemo(() => {
    const map = new Map<SheetRowColor, number>();
    for (const c of availableColors) {
      map.set(c, (map.get(c) ?? 0) + 1);
    }
    return map;
  }, [availableColors]);

  const [activeTab, setActiveTab] = useState<MenuTab>('value');
  const [searchQuery, setSearchQuery] = useState('');
  const [listSort, setListSort] = useState<ValueListSort>('name_asc');
  const [showWeekdays, setShowWeekdays] = useState(
    Boolean(filter?.selectedWeekdays && filter.selectedWeekdays.length < 7),
  );
  const [showAnalyze, setShowAnalyze] = useState(false);
  const [showExportMenu, setShowExportMenu] = useState(false);

  const [selectedValues, setSelectedValues] = useState<Set<string>>(() => {
    if (filter?.selectedValues !== undefined) {
      return new Set(filter.selectedValues.filter((v) => valueCounts.has(v)));
    }
    return new Set(allUniqueValues);
  });

  const [selectedColors, setSelectedColors] = useState<Set<SheetRowColor>>(() => {
    if (filter?.selectedColors !== undefined) {
      return new Set(filter.selectedColors);
    }
    return new Set(Array.from(colorCounts.keys()));
  });

  const [selectedWeekdays, setSelectedWeekdays] = useState<Set<number>>(() => {
    if (filter?.selectedWeekdays !== undefined) {
      return new Set(filter.selectedWeekdays);
    }
    return new Set([0, 1, 2, 3, 4, 5, 6]);
  });

  const [textOp, setTextOp] = useState<TextFilterOperator>(filter?.textRule?.operator ?? 'contains');
  const [textVal, setTextVal] = useState(filter?.textRule?.value ?? '');
  const [textRuleEnabled, setTextRuleEnabled] = useState(Boolean(filter?.textRule));

  const [dateOp, setDateOp] = useState<DateFilterOperator>(filter?.dateRule?.operator ?? 'in_month');
  const [dateVal, setDateVal] = useState(filter?.dateRule?.value ?? '3');
  const [dateValTo, setDateValTo] = useState(filter?.dateRule?.valueTo ?? '');
  const [dateRuleEnabled, setDateRuleEnabled] = useState(Boolean(filter?.dateRule));

  // Auto-expand years matching image_1ba2c91e.png
  const [expandedYears, setExpandedYears] = useState<Set<number>>(() => {
    if (!dateTree) return new Set();
    return new Set(dateTree.years.map((y) => y.year));
  });
  const [expandedMonths, setExpandedMonths] = useState<Set<string>>(() => new Set());

  useLayoutEffect(() => {
    const updatePosition = () => {
      const rect = anchorEl.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const width = Math.min(POPOVER_WIDTH, Math.max(290, vw - 16));
      let left = rect.left;
      if (left + width > vw - 8) {
        left = Math.max(8, rect.right - width);
      }
      if (left < 8) left = 8;

      let top = rect.bottom + 4;
      const popHeight = popoverRef.current?.offsetHeight || POPOVER_EST_HEIGHT;
      if (top + popHeight > vh - 8 && rect.top - popHeight - 4 >= 8) {
        top = rect.top - popHeight - 4;
      } else if (top + popHeight > vh - 8) {
        top = Math.max(8, vh - popHeight - 8);
      }
      setCoords({ top, left, width });
    };
    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [anchorEl]);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (popoverRef.current?.contains(target) || anchorEl.contains(target)) return;
      onClose();
    };
    document.addEventListener('keydown', handleKey);
    document.addEventListener('mousedown', handlePointerDown);
    return () => {
      document.removeEventListener('keydown', handleKey);
      document.removeEventListener('mousedown', handlePointerDown);
    };
  }, [anchorEl, onClose]);

  const needle = searchQuery.trim().toLowerCase();

  const sortedFlatItems = useMemo(() => {
    const items = allUniqueValues
      .filter((val) => {
        if (!needle) return true;
        const label = val === '' ? BLANK_FILTER_LABEL : val;
        return label.toLowerCase().includes(needle);
      })
      .map((value) => ({
        value,
        label: value === '' ? BLANK_FILTER_LABEL : value,
        count: valueCounts.get(value) ?? 0,
      }));

    items.sort((a, b) => {
      if (listSort === 'count_desc') return b.count - a.count || a.label.localeCompare(b.label);
      if (listSort === 'count_asc') return a.count - b.count || a.label.localeCompare(b.label);
      const cmp =
        kind === 'number'
          ? (Number.parseFloat(a.value) || 0) - (Number.parseFloat(b.value) || 0)
          : a.label.localeCompare(b.label, undefined, { numeric: true, sensitivity: 'base' });
      return listSort === 'name_desc' ? -cmp : cmp;
    });
    return items;
  }, [allUniqueValues, needle, valueCounts, listSort, kind]);

  const visibleValueKeys = useMemo(() => {
    if (kind !== 'date' || !dateTree) {
      return sortedFlatItems.map((i) => i.value);
    }
    if (!needle) return allUniqueValues;
    const matched: string[] = [];
    for (const val of allUniqueValues) {
      const parsed = parseSheetDate(val);
      const hay = parsed
        ? `${val} ${parsed.year} ${MONTH_NAMES[parsed.month - 1]} ${parsed.day}`.toLowerCase()
        : (val === '' ? BLANK_FILTER_LABEL : val).toLowerCase();
      if (hay.includes(needle)) matched.push(val);
    }
    return matched;
  }, [kind, dateTree, sortedFlatItems, needle, allUniqueValues]);

  const checkedVisibleCount = visibleValueKeys.filter((v) => selectedValues.has(v)).length;
  const allVisibleChecked = visibleValueKeys.length > 0 && checkedVisibleCount === visibleValueKeys.length;
  const someVisibleChecked = checkedVisibleCount > 0 && !allVisibleChecked;

  const visibleRowCountSum = useMemo(
    () => visibleValueKeys.reduce((sum, v) => sum + (valueCounts.get(v) ?? 0), 0),
    [visibleValueKeys, valueCounts],
  );

  const toggleSelectAll = () => {
    setSelectedValues((prev) => {
      const next = new Set(prev);
      if (allVisibleChecked) {
        visibleValueKeys.forEach((v) => next.delete(v));
      } else {
        visibleValueKeys.forEach((v) => next.add(v));
      }
      return next;
    });
  };

  const invertSelection = () => {
    setSelectedValues((prev) => {
      const next = new Set(prev);
      visibleValueKeys.forEach((v) => {
        if (next.has(v)) next.delete(v);
        else next.add(v);
      });
      return next;
    });
  };

  const toggleGroupValues = (values: string[]) => {
    setSelectedValues((prev) => {
      const next = new Set(prev);
      const allChecked = values.every((v) => next.has(v));
      if (allChecked) values.forEach((v) => next.delete(v));
      else values.forEach((v) => next.add(v));
      return next;
    });
  };

  const filterOnlyValues = (values: string[]) => {
    const next: ColumnFilterState = {
      ...(filter ?? {}),
      selectedValues: [...values],
    };
    onApplyFilter(next);
  };

  const formatPct = (count: number) => {
    if (totalCount <= 0) return '0%';
    return `${((count / totalCount) * 100).toFixed(1)}%`;
  };

  const handleConfirm = () => {
    const next: ColumnFilterState = {};

    if (selectedValues.size < allUniqueValues.length) {
      next.selectedValues = Array.from(selectedValues);
    }

    const presentColors = Array.from(colorCounts.keys());
    if (presentColors.length > 0 && selectedColors.size < presentColors.length) {
      next.selectedColors = Array.from(selectedColors);
    }

    if (kind === 'date' && selectedWeekdays.size < 7) {
      next.selectedWeekdays = Array.from(selectedWeekdays).sort((a, b) => a - b);
    }

    if (kind !== 'date' && textRuleEnabled) {
      const needsVal = textOp !== 'blank' && textOp !== 'not_blank';
      if (!needsVal || textVal.trim() !== '') {
        next.textRule = { operator: textOp, value: textVal };
      }
    }

    if (kind === 'date' && dateRuleEnabled) {
      const needsVal = dateOp !== 'blank' && dateOp !== 'not_blank';
      if (!needsVal || dateVal.trim() !== '' || dateValTo.trim() !== '') {
        next.dateRule = { operator: dateOp, value: dateVal, valueTo: dateValTo || undefined };
      }
    }

    onApplyFilter(isColumnFilterActive(next) ? next : undefined);
  };

  const analyzeRows = useMemo(() => {
    if (kind === 'date' && dateTree && dateTree.years.length > 0) {
      const entries: { label: string; count: number; values: string[] }[] = [];
      for (const y of dateTree.years) {
        for (const m of y.months) {
          entries.push({ label: `${m.label} ${y.year}`, count: m.count, values: m.values });
        }
      }
      if (dateTree.unparsed.length > 0) {
        const blankCount = dateTree.unparsed.reduce((s, u) => s + u.count, 0);
        entries.push({
          label: 'Other / Blanks',
          count: blankCount,
          values: dateTree.unparsed.map((u) => u.value),
        });
      }
      return entries.sort((a, b) => b.count - a.count).slice(0, 12);
    }
    return Array.from(valueCounts.entries())
      .map(([value, count]) => ({
        label: value === '' ? BLANK_FILTER_LABEL : value,
        count,
        values: [value],
      }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 12);
  }, [kind, dateTree, valueCounts]);

  const maxAnalyzeCount = Math.max(1, ...analyzeRows.map((r) => r.count));
  const hasAnyActiveFilter = isColumnFilterActive(filter);
  const currentSortDir = sort?.columnKey === columnKey ? sort.direction : null;

  const isDateNodeVisible = (label: string, values: string[]) => {
    if (!needle) return true;
    if (label.toLowerCase().includes(needle)) return true;
    return values.some((v) => {
      const parsed = parseSheetDate(v);
      const hay = parsed
        ? `${v} ${parsed.year} ${MONTH_NAMES[parsed.month - 1]} ${parsed.day}`.toLowerCase()
        : v.toLowerCase();
      return hay.includes(needle);
    });
  };

  return createPortal(
    <div
      ref={popoverRef}
      role="dialog"
      aria-label={`Filter and sort ${columnLabel}`}
      data-testid={`filter-popover-${columnKey}`}
      style={{ top: coords.top, left: coords.left, width: coords.width }}
      className="no-print fixed z-[90] bg-white border border-slate-300 rounded-xl shadow-[0_14px_38px_rgba(15,23,42,0.18)] text-xs text-slate-800 overflow-hidden flex flex-col max-h-[82vh]"
    >
      {/* Top Sort Strip */}
      <div className="bg-[#F3F4F6] border-b border-slate-200 px-2.5 py-2 flex items-center gap-1">
        <button
          type="button"
          onClick={() => onApplySort({ columnKey, direction: 'asc' })}
          className={`wb-cell-btn inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-[12px] font-medium transition-colors ${
            currentSortDir === 'asc'
              ? 'bg-emerald-100 text-[#0C6132]'
              : 'text-slate-700 hover:bg-white'
          }`}
        >
          <ArrowUpAZ className="w-3.5 h-3.5 text-[#1E3A5F]" aria-hidden="true" />
          <span>Ascending</span>
        </button>
        <span className="h-3.5 w-px bg-slate-300 mx-0.5" aria-hidden="true" />
        <button
          type="button"
          onClick={() => onApplySort({ columnKey, direction: 'desc' })}
          className={`wb-cell-btn inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-[12px] font-medium transition-colors ${
            currentSortDir === 'desc'
              ? 'bg-emerald-100 text-[#0C6132]'
              : 'text-slate-700 hover:bg-white'
          }`}
        >
          <ArrowDownAZ className="w-3.5 h-3.5 text-[#1E3A5F]" aria-hidden="true" />
          <span>Descending</span>
        </button>
        <span className="h-3.5 w-px bg-slate-300 mx-0.5" aria-hidden="true" />
        <button
          type="button"
          onClick={() => onApplySort({ columnKey, direction: 'color' })}
          className={`wb-cell-btn inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-[12px] font-medium transition-colors ${
            currentSortDir === 'color'
              ? 'bg-emerald-100 text-[#0C6132]'
              : 'text-slate-700 hover:bg-white'
          }`}
        >
          <Palette className="w-3.5 h-3.5 text-amber-600" aria-hidden="true" />
          <span>Color Sort</span>
        </button>
      </div>

      {/* Filter Mode Tabs + Clear */}
      <div className="bg-[#FAFAFA] border-b border-slate-200 px-3 flex items-center justify-between gap-1 text-[11.5px]">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => {
              setShowAnalyze(false);
              setActiveTab('value');
            }}
            className={`wb-cell-btn py-2.5 border-b-2 font-medium whitespace-nowrap transition-colors ${
              !showAnalyze && activeTab === 'value'
                ? 'border-[#107C41] text-[#107C41]'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            Filter by Value
          </button>
          <button
            type="button"
            onClick={() => {
              setShowAnalyze(false);
              setActiveTab('color');
            }}
            className={`wb-cell-btn py-2.5 border-b-2 font-medium whitespace-nowrap transition-colors ${
              !showAnalyze && activeTab === 'color'
                ? 'border-[#107C41] text-[#107C41]'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            Filter by Color
          </button>
          <button
            type="button"
            onClick={() => {
              setShowAnalyze(false);
              setActiveTab('rule');
            }}
            className={`wb-cell-btn py-2.5 border-b-2 font-medium whitespace-nowrap transition-colors ${
              !showAnalyze && activeTab === 'rule'
                ? 'border-[#107C41] text-[#107C41]'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            {kind === 'date' ? 'Date Filter' : 'Text Filter'}
          </button>
        </div>

        <button
          type="button"
          disabled={!hasAnyActiveFilter && currentSortDir === null}
          onClick={() => {
            if (currentSortDir !== null) {
              onApplySort(null);
            }
            onApplyFilter(undefined);
          }}
          className="wb-cell-btn inline-flex items-center gap-1 py-1 px-1.5 rounded text-[11.5px] font-medium text-slate-600 hover:text-red-700 hover:bg-red-50 disabled:text-slate-400 disabled:hover:bg-transparent disabled:cursor-not-allowed whitespace-nowrap"
        >
          <FilterX className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Clear</span>
        </button>
      </div>

      {/* Main Body */}
      <div className="p-2.5 flex-1 min-h-0 flex flex-col">
        {showAnalyze ? (
          <div className="border border-slate-200 rounded-lg p-3 space-y-2.5 overflow-y-auto max-h-[300px]">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-800">
                Distribution — {columnLabel} ({totalCount})
              </span>
              <button
                type="button"
                onClick={() => setShowAnalyze(false)}
                className="wb-cell-btn text-[11px] font-medium text-[#107C41] hover:underline"
              >
                Back to filter
              </button>
            </div>
            <div className="space-y-1.5">
              {analyzeRows.map((entry) => {
                const pct = totalCount > 0 ? Math.round((entry.count / maxAnalyzeCount) * 100) : 0;
                return (
                  <button
                    key={entry.label}
                    type="button"
                    onClick={() => filterOnlyValues(entry.values)}
                    title="Click to filter this item only"
                    className="wb-cell-btn w-full text-left group p-1 rounded hover:bg-slate-50"
                  >
                    <div className="flex items-center justify-between text-[11px] mb-0.5">
                      <span className="truncate font-medium text-slate-700 group-hover:text-[#107C41]">
                        {entry.label}
                      </span>
                      <span className="tabular-nums text-slate-500 ml-2 shrink-0">
                        {entry.count} ({formatPct(entry.count)})
                      </span>
                    </div>
                    <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-[#107C41] rounded-full transition-all"
                        style={{ width: `${Math.max(4, pct)}%` }}
                      />
                    </div>
                  </button>
                );
              })}
              {analyzeRows.length === 0 && (
                <p className="text-slate-500 text-center py-4">No rows to analyze.</p>
              )}
            </div>
          </div>
        ) : activeTab === 'value' ? (
          <div className="border border-slate-200 rounded-lg flex-1 min-h-0 flex flex-col overflow-hidden">
            {/* Search & Mini Sort */}
            <div className="flex items-center gap-1.5 px-2.5 py-1.5 border-b border-slate-200 bg-white">
              <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={kind === 'date' ? 'Search all' : 'Search keyword...'}
                aria-label={`Search ${columnLabel} values`}
                className="flex-1 min-w-0 text-[12px] text-slate-800 placeholder:text-slate-400 focus:outline-none bg-transparent"
              />
              {kind !== 'date' && (
                <div className="flex items-center gap-1 pl-1.5 border-l border-slate-200 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      setListSort((prev) => (prev === 'name_asc' ? 'name_desc' : 'name_asc'))
                    }
                    className={`wb-cell-btn px-1.5 py-0.5 rounded text-[11px] font-medium ${
                      listSort.startsWith('name')
                        ? 'bg-slate-200/80 text-slate-900'
                        : 'text-slate-500 hover:bg-slate-100'
                    }`}
                  >
                    Name {listSort === 'name_desc' ? '↓' : '↑'}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setListSort((prev) => (prev === 'count_desc' ? 'count_asc' : 'count_desc'))
                    }
                    className={`wb-cell-btn inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[11px] font-medium ${
                      listSort.startsWith('count')
                        ? 'bg-slate-200/80 text-slate-900'
                        : 'text-slate-500 hover:bg-slate-100'
                    }`}
                  >
                    <span>Count</span>
                    <ArrowDownWideNarrow className="w-3 h-3" aria-hidden="true" />
                  </button>
                </div>
              )}
            </div>

            {/* Select All / Invert / Weekday */}
            <div className="px-2.5 py-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11.5px] border-b border-slate-100 bg-white">
              <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                <TriCheckbox
                  checked={allVisibleChecked}
                  indeterminate={someVisibleChecked}
                  onChange={toggleSelectAll}
                  ariaLabel="Select all values"
                />
                <span className="font-medium text-slate-800">Select All</span>
                <span className="text-slate-400 tabular-nums">({visibleRowCountSum})</span>
              </label>
              <span className="h-3 w-px bg-slate-200" aria-hidden="true" />
              <button
                type="button"
                onClick={invertSelection}
                className="wb-cell-btn text-slate-700 hover:text-[#107C41] font-medium"
              >
                Select Invert
              </button>
              {kind === 'date' && (
                <>
                  <span className="h-3 w-px bg-slate-200" aria-hidden="true" />
                  <button
                    type="button"
                    onClick={() => setShowWeekdays((prev) => !prev)}
                    className={`wb-cell-btn inline-flex items-center gap-1 font-medium px-1.5 py-0.5 rounded ${
                      showWeekdays || selectedWeekdays.size < 7
                        ? 'bg-emerald-50 text-[#107C41]'
                        : 'text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <CalendarDays className="w-3 h-3" aria-hidden="true" />
                    <span>Weekday</span>
                    {selectedWeekdays.size < 7 && (
                      <span className="tabular-nums text-[10px]">({selectedWeekdays.size})</span>
                    )}
                  </button>
                </>
              )}
            </div>

            {kind === 'date' && showWeekdays && (
              <div className="px-2.5 py-1.5 bg-slate-50 border-b border-slate-200 flex flex-wrap gap-1">
                {WEEKDAY_LABELS.map((dayName, idx) => {
                  const checked = selectedWeekdays.has(idx);
                  return (
                    <button
                      key={dayName}
                      type="button"
                      onClick={() => {
                        setSelectedWeekdays((prev) => {
                          const next = new Set(prev);
                          if (next.has(idx)) next.delete(idx);
                          else next.add(idx);
                          return next;
                        });
                      }}
                      className={`wb-cell-btn px-2 py-0.5 rounded border text-[10.5px] font-medium ${
                        checked
                          ? 'bg-[#107C41] border-[#0C6132] text-white'
                          : 'bg-white border-slate-300 text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      {dayName}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Value List or Hierarchical Date Tree */}
            <div className="overflow-y-auto max-h-[260px] p-1.5 space-y-0.5 bg-white">
              {kind === 'date' && dateTree ? (
                <>
                  {dateTree.years
                    .filter((y) => isDateNodeVisible(String(y.year), y.values))
                    .map((yearNode) => {
                      const yearExpanded = expandedYears.has(yearNode.year) || Boolean(needle);
                      const yCheckedCount = yearNode.values.filter((v) =>
                        selectedValues.has(v),
                      ).length;
                      const yAll = yCheckedCount === yearNode.values.length;
                      const ySome = yCheckedCount > 0 && !yAll;

                      return (
                        <div key={yearNode.year}>
                          <div className="group flex items-center justify-between gap-1 px-1 py-1 rounded hover:bg-slate-100">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedYears((prev) => {
                                    const next = new Set(prev);
                                    if (next.has(yearNode.year)) next.delete(yearNode.year);
                                    else next.add(yearNode.year);
                                    return next;
                                  })
                                }
                                aria-label={`${yearExpanded ? 'Collapse' : 'Expand'} ${yearNode.year}`}
                                className="wb-cell-btn w-4 h-4 inline-flex items-center justify-center text-slate-500 hover:text-slate-900"
                              >
                                {yearExpanded ? (
                                  <ChevronDown className="w-3 h-3" aria-hidden="true" />
                                ) : (
                                  <ChevronRight className="w-3 h-3" aria-hidden="true" />
                                )}
                              </button>
                              <TriCheckbox
                                checked={yAll}
                                indeterminate={ySome}
                                onChange={() => toggleGroupValues(yearNode.values)}
                                ariaLabel={`Toggle year ${yearNode.year}`}
                              />
                              <span className="font-medium text-slate-800">{yearNode.year}</span>
                              <span className="text-slate-400 tabular-nums text-[11px]">
                                ({yearNode.count})
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => filterOnlyValues(yearNode.values)}
                              className="wb-cell-btn opacity-0 group-hover:opacity-100 focus:opacity-100 px-1.5 py-0.5 rounded bg-[#107C41] text-white text-[10px] font-medium whitespace-nowrap transition-opacity"
                            >
                              Filter this item only
                            </button>
                          </div>

                          {yearExpanded && (
                            <div className="pl-5 space-y-0.5">
                              {yearNode.months
                                .filter((m) =>
                                  isDateNodeVisible(`${m.label} ${yearNode.year}`, m.values),
                                )
                                .map((monthNode) => {
                                  const mKey = `${yearNode.year}-${monthNode.month}`;
                                  const mExpanded = expandedMonths.has(mKey) || Boolean(needle);
                                  const mCheckedCount = monthNode.values.filter((v) =>
                                    selectedValues.has(v),
                                  ).length;
                                  const mAll = mCheckedCount === monthNode.values.length;
                                  const mSome = mCheckedCount > 0 && !mAll;

                                  return (
                                    <div key={mKey}>
                                      <div
                                        data-testid={`date-month-row-${yearNode.year}-${monthNode.month}`}
                                        className="group flex items-center justify-between gap-1 px-1 py-1 rounded hover:bg-slate-100"
                                      >
                                        <div className="flex items-center gap-1.5 min-w-0">
                                          <button
                                            type="button"
                                            onClick={() =>
                                              setExpandedMonths((prev) => {
                                                const next = new Set(prev);
                                                if (next.has(mKey)) next.delete(mKey);
                                                else next.add(mKey);
                                                return next;
                                              })
                                            }
                                            aria-label={`${mExpanded ? 'Collapse' : 'Expand'} ${monthNode.label} ${yearNode.year}`}
                                            className="wb-cell-btn w-4 h-4 inline-flex items-center justify-center text-slate-500 hover:text-slate-900"
                                          >
                                            {mExpanded ? (
                                              <ChevronDown className="w-3 h-3" aria-hidden="true" />
                                            ) : (
                                              <ChevronRight className="w-3 h-3" aria-hidden="true" />
                                            )}
                                          </button>
                                          <TriCheckbox
                                            checked={mAll}
                                            indeterminate={mSome}
                                            onChange={() => toggleGroupValues(monthNode.values)}
                                            ariaLabel={`Toggle ${monthNode.label} ${yearNode.year}`}
                                          />
                                          <span className="text-slate-800">{monthNode.label}</span>
                                          <span className="text-slate-400 tabular-nums text-[11px] group-hover:hidden">
                                            ({monthNode.count})
                                          </span>
                                          <span className="text-slate-500 tabular-nums text-[11px] hidden group-hover:inline">
                                            ({monthNode.count} , {formatPct(monthNode.count)})
                                          </span>
                                        </div>
                                        <button
                                          type="button"
                                          onClick={() => filterOnlyValues(monthNode.values)}
                                          className="wb-cell-btn opacity-0 group-hover:opacity-100 focus:opacity-100 px-1.5 py-0.5 rounded bg-[#107C41] text-white text-[10px] font-medium whitespace-nowrap transition-opacity shrink-0"
                                        >
                                          Filter this item only
                                        </button>
                                      </div>

                                      {mExpanded && (
                                        <div className="pl-7 space-y-0.5">
                                          {monthNode.days
                                            .filter(
                                              (d) =>
                                                !needle ||
                                                d.rawValue.toLowerCase().includes(needle) ||
                                                monthNode.label.toLowerCase().includes(needle) ||
                                                String(d.day) === needle,
                                            )
                                            .map((dayNode) => (
                                              <div
                                                key={dayNode.rawValue}
                                                className="group flex items-center justify-between gap-1 px-1 py-0.5 rounded hover:bg-slate-100"
                                              >
                                                <label className="flex items-center gap-1.5 min-w-0 cursor-pointer flex-1">
                                                  <TriCheckbox
                                                    checked={selectedValues.has(dayNode.rawValue)}
                                                    onChange={() =>
                                                      toggleGroupValues([dayNode.rawValue])
                                                    }
                                                    ariaLabel={`Toggle ${dayNode.rawValue}`}
                                                  />
                                                  <span className="tabular-nums text-slate-700">
                                                    {dayNode.rawValue}
                                                  </span>
                                                  <span className="text-slate-400 tabular-nums text-[11px]">
                                                    ({dayNode.count})
                                                  </span>
                                                </label>
                                                <button
                                                  type="button"
                                                  onClick={() =>
                                                    filterOnlyValues([dayNode.rawValue])
                                                  }
                                                  className="wb-cell-btn opacity-0 group-hover:opacity-100 focus:opacity-100 px-1.5 py-0.5 rounded bg-[#107C41] text-white text-[10px] font-medium whitespace-nowrap transition-opacity"
                                                >
                                                  Only
                                                </button>
                                              </div>
                                            ))}
                                        </div>
                                      )}
                                    </div>
                                  );
                                })}
                            </div>
                          )}
                        </div>
                      );
                    })}

                  {dateTree.unparsed
                    .filter((u) => {
                      if (!needle) return true;
                      const lbl = u.value === '' ? BLANK_FILTER_LABEL : u.value;
                      return lbl.toLowerCase().includes(needle);
                    })
                    .map((u) => {
                      const lbl = u.value === '' ? BLANK_FILTER_LABEL : u.value;
                      return (
                        <div
                          key={u.value || '__blank__'}
                          className="group flex items-center justify-between gap-1 px-2 py-1 rounded hover:bg-slate-100"
                        >
                          <label className="flex items-center gap-1.5 min-w-0 cursor-pointer flex-1">
                            <TriCheckbox
                              checked={selectedValues.has(u.value)}
                              onChange={() => toggleGroupValues([u.value])}
                              ariaLabel={`Toggle ${lbl}`}
                            />
                            <span className="truncate italic text-slate-600">{lbl}</span>
                            <span className="text-slate-400 tabular-nums text-[11px]">
                              ({u.count})
                            </span>
                          </label>
                          <button
                            type="button"
                            onClick={() => filterOnlyValues([u.value])}
                            className="wb-cell-btn opacity-0 group-hover:opacity-100 focus:opacity-100 px-1.5 py-0.5 rounded bg-[#107C41] text-white text-[10px] font-medium whitespace-nowrap transition-opacity"
                          >
                            Filter this item only
                          </button>
                        </div>
                      );
                    })}

                  {dateTree.years.length === 0 && dateTree.unparsed.length === 0 && (
                    <p className="text-center text-slate-400 py-6">No matching dates</p>
                  )}
                </>
              ) : (
                <>
                  {sortedFlatItems.map((item) => (
                    <div
                      key={item.value || '__blank__'}
                      className="group flex items-center justify-between gap-1 px-1.5 py-1 rounded hover:bg-slate-100"
                    >
                      <label className="flex items-center gap-1.5 min-w-0 cursor-pointer flex-1">
                        <TriCheckbox
                          checked={selectedValues.has(item.value)}
                          onChange={() => toggleGroupValues([item.value])}
                          ariaLabel={`Toggle ${item.label}`}
                        />
                        <span
                          className={`truncate ${
                            item.value === '' ? 'italic text-slate-500' : 'text-slate-800'
                          }`}
                        >
                          {item.label}
                        </span>
                        <span className="text-slate-400 tabular-nums text-[11px] shrink-0">
                          ({item.count})
                        </span>
                      </label>
                      <button
                        type="button"
                        onClick={() => filterOnlyValues([item.value])}
                        className="wb-cell-btn opacity-0 group-hover:opacity-100 focus:opacity-100 px-1.5 py-0.5 rounded bg-[#107C41] text-white text-[10px] font-medium whitespace-nowrap transition-opacity shrink-0"
                      >
                        Filter this item only
                      </button>
                    </div>
                  ))}
                  {sortedFlatItems.length === 0 && (
                    <p className="text-center text-slate-400 py-6">No matching values</p>
                  )}
                </>
              )}
            </div>
          </div>
        ) : activeTab === 'color' ? (
          <div className="border border-slate-200 rounded-lg p-3 space-y-2 bg-white">
            <p className="text-[11px] text-slate-500">
              Show rows matching the selected cell/row fill colors:
            </p>
            <div className="space-y-1.5">
              {SHEET_COLOR_OPTIONS.filter((opt) => colorCounts.has(opt.key)).map((opt) => {
                const count = colorCounts.get(opt.key) ?? 0;
                const checked = selectedColors.has(opt.key);
                return (
                  <label
                    key={opt.key || 'none'}
                    className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-md border border-slate-100 hover:bg-slate-50 cursor-pointer"
                  >
                    <div className="flex items-center gap-2">
                      <TriCheckbox
                        checked={checked}
                        onChange={() => {
                          setSelectedColors((prev) => {
                            const next = new Set(prev);
                            if (next.has(opt.key)) next.delete(opt.key);
                            else next.add(opt.key);
                            return next;
                          });
                        }}
                        ariaLabel={`Filter color ${opt.label}`}
                      />
                      <span
                        className={`w-5 h-3.5 rounded-sm border ${opt.swatchClass}`}
                        aria-hidden="true"
                      />
                      <span className="font-medium text-slate-800">{opt.label}</span>
                    </div>
                    <span className="text-slate-400 tabular-nums">({count})</span>
                  </label>
                );
              })}
            </div>
          </div>
        ) : kind === 'date' ? (
          <div className="border border-slate-200 rounded-lg p-3 space-y-3 bg-white">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={dateRuleEnabled}
                onChange={(e) => setDateRuleEnabled(e.target.checked)}
                className="h-3.5 w-3.5 accent-[#107C41]"
              />
              <span className="font-semibold text-slate-800">Enable Date Filter rule</span>
            </label>
            <div className="space-y-2">
              <select
                value={dateOp}
                onChange={(e) => {
                  setDateOp(e.target.value as DateFilterOperator);
                  setDateRuleEnabled(true);
                }}
                aria-label="Date filter operator"
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded-md text-xs bg-white focus:outline-none focus:border-[#107C41]"
              >
                <option value="in_month">In Month</option>
                <option value="equals">Equals Date</option>
                <option value="before">Before Date</option>
                <option value="after">After Date</option>
                <option value="between">Between Dates</option>
                <option value="blank">Is Blank</option>
                <option value="not_blank">Is Not Blank</option>
              </select>

              {dateOp === 'in_month' && (
                <select
                  value={dateVal}
                  onChange={(e) => {
                    setDateVal(e.target.value);
                    setDateRuleEnabled(true);
                  }}
                  aria-label="Select month"
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded-md text-xs bg-white focus:outline-none focus:border-[#107C41]"
                >
                  {MONTH_NAMES.map((name, idx) => (
                    <option key={name} value={String(idx + 1)}>
                      {name}
                    </option>
                  ))}
                </select>
              )}

              {(dateOp === 'equals' || dateOp === 'before' || dateOp === 'after') && (
                <input
                  type="date"
                  value={dateVal}
                  onChange={(e) => {
                    setDateVal(e.target.value);
                    setDateRuleEnabled(true);
                  }}
                  aria-label="Filter date value"
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded-md text-xs focus:outline-none focus:border-[#107C41]"
                />
              )}

              {dateOp === 'between' && (
                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-1">
                    <span className="text-[10.5px] text-slate-500">From</span>
                    <input
                      type="date"
                      value={dateVal}
                      onChange={(e) => {
                        setDateVal(e.target.value);
                        setDateRuleEnabled(true);
                      }}
                      className="w-full px-2 py-1.5 border border-slate-300 rounded-md text-xs focus:outline-none focus:border-[#107C41]"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[10.5px] text-slate-500">To</span>
                    <input
                      type="date"
                      value={dateValTo}
                      onChange={(e) => {
                        setDateValTo(e.target.value);
                        setDateRuleEnabled(true);
                      }}
                      className="w-full px-2 py-1.5 border border-slate-300 rounded-md text-xs focus:outline-none focus:border-[#107C41]"
                    />
                  </label>
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="border border-slate-200 rounded-lg p-3 space-y-3 bg-white">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={textRuleEnabled}
                onChange={(e) => setTextRuleEnabled(e.target.checked)}
                className="h-3.5 w-3.5 accent-[#107C41]"
              />
              <span className="font-semibold text-slate-800">Enable Text Filter rule</span>
            </label>
            <div className="space-y-2">
              <select
                value={textOp}
                onChange={(e) => {
                  setTextOp(e.target.value as TextFilterOperator);
                  setTextRuleEnabled(true);
                }}
                aria-label="Text filter operator"
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded-md text-xs bg-white focus:outline-none focus:border-[#107C41]"
              >
                <option value="contains">Contains</option>
                <option value="not_contains">Does not contain</option>
                <option value="equals">Equals</option>
                <option value="starts_with">Begins with</option>
                <option value="ends_with">Ends with</option>
                <option value="blank">Is blank</option>
                <option value="not_blank">Is not blank</option>
              </select>
              {textOp !== 'blank' && textOp !== 'not_blank' && (
                <input
                  type="text"
                  value={textVal}
                  onChange={(e) => {
                    setTextVal(e.target.value);
                    setTextRuleEnabled(true);
                  }}
                  placeholder="Enter text..."
                  aria-label="Text filter value"
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded-md text-xs focus:outline-none focus:border-[#107C41]"
                />
              )}
            </div>
          </div>
        )}
      </div>

      {/* Bottom Footer Actions */}
      <div className="bg-[#F9FAFB] border-t border-slate-200 px-3 py-2 flex items-center justify-between gap-2 relative">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowAnalyze((prev) => !prev)}
            className={`wb-cell-btn inline-flex items-center gap-1 text-[11.5px] font-medium px-1.5 py-1 rounded ${
              showAnalyze ? 'bg-emerald-100 text-[#0C6132]' : 'text-slate-700 hover:bg-slate-200/70'
            }`}
          >
            <BarChart3 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Analyze</span>
          </button>

          {(onExportVisibleCsv || onExportVisibleExcel) && (
            <div className="relative">
              <button
                type="button"
                onClick={() => setShowExportMenu((prev) => !prev)}
                className="wb-cell-btn inline-flex items-center gap-1 text-[11.5px] font-medium text-slate-700 hover:bg-slate-200/70 px-1.5 py-1 rounded"
              >
                <Download className="w-3.5 h-3.5 text-[#1E3A5F]" aria-hidden="true" />
                <span>Export</span>
              </button>
              {showExportMenu && (
                <div className="absolute bottom-full left-0 mb-1 w-44 bg-white border border-slate-200 rounded-lg shadow-lg py-1 z-20">
                  {onExportVisibleCsv && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowExportMenu(false);
                        onExportVisibleCsv();
                      }}
                      className="wb-cell-btn w-full text-left px-3 py-1.5 text-[11.5px] hover:bg-slate-100"
                    >
                      Export visible CSV
                    </button>
                  )}
                  {onExportVisibleExcel && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowExportMenu(false);
                        onExportVisibleExcel();
                      }}
                      className="wb-cell-btn w-full text-left px-3 py-1.5 text-[11.5px] hover:bg-slate-100"
                    >
                      Export visible Excel (.xls)
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleConfirm}
            data-testid={`filter-ok-${columnKey}`}
            className="wb-cell-btn px-4 py-1.5 rounded-md bg-[#107C41] hover:bg-[#0D6A37] text-white font-semibold text-[12px]"
          >
            OK
          </button>
          <button
            type="button"
            onClick={onClose}
            className="wb-cell-btn px-3 py-1.5 rounded-md bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 font-medium text-[12px]"
          >
            Cancel
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
