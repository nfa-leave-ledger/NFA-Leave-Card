import { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarDays, ChevronDown, ChevronUp } from 'lucide-react';
import { CALENDAR_WEEKDAYS, buildMonthGrid, formatDateKey } from '../utils/calendarHelpers';
import {
  formatHolidayKindLabel,
  formatHolidayShortDate,
  getPhilippineHolidayForDate,
  getPhilippineHolidaysForMonth,
} from '../utils/philippineHolidays';

interface PhilippineHolidayDatePickerProps {
  id: string;
  value: string;
  min?: string;
  onChange: (nextIsoDate: string) => void;
  ariaLabel?: string;
  align?: 'left' | 'right';
}

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

function parseIsoToYearMonth(iso: string): { year: number; monthIndex: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const monthIndex = Number(match[2]) - 1;
  if (!Number.isInteger(year) || monthIndex < 0 || monthIndex > 11) return null;
  return { year, monthIndex };
}

function formatDisplayDate(iso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  if (!match) return '';
  return `${match[2]}/${match[3]}/${match[1]}`;
}

export function PhilippineHolidayDatePicker({
  id,
  value,
  min,
  onChange,
  ariaLabel,
  align = 'left',
}: PhilippineHolidayDatePickerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [isOpen, setIsOpen] = useState(false);

  const initialView = useMemo(() => {
    const parsed = parseIsoToYearMonth(value) ?? parseIsoToYearMonth(min ?? '');
    if (parsed) return parsed;
    const today = new Date();
    return { year: today.getFullYear(), monthIndex: today.getMonth() };
  }, [value, min]);

  const [viewYear, setViewYear] = useState(initialView.year);
  const [viewMonth, setViewMonth] = useState(initialView.monthIndex);

  useEffect(() => {
    if (!isOpen) return;
    const parsed = parseIsoToYearMonth(value) ?? parseIsoToYearMonth(min ?? '');
    if (parsed) {
      setViewYear(parsed.year);
      setViewMonth(parsed.monthIndex);
    }
  }, [isOpen, value, min]);

  useEffect(() => {
    if (!isOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  const today = useMemo(() => new Date(), []);
  const monthCells = useMemo(
    () => buildMonthGrid(viewYear, viewMonth, today),
    [viewYear, viewMonth, today],
  );
  const monthHolidays = useMemo(
    () => getPhilippineHolidaysForMonth(viewYear, viewMonth),
    [viewYear, viewMonth],
  );
  const selectedHoliday = value ? getPhilippineHolidayForDate(value) : null;

  const yearOptions = useMemo(() => {
    const start = Math.min(2020, viewYear - 2);
    const end = Math.max(2035, viewYear + 2);
    const list: number[] = [];
    for (let y = start; y <= end; y += 1) {
      list.push(y);
    }
    return list;
  }, [viewYear]);

  const handleShiftMonth = (delta: number) => {
    const next = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(next.getFullYear());
    setViewMonth(next.getMonth());
  };

  const handleSelectDate = (dateKey: string) => {
    if (min && dateKey < min) return;
    onChange(dateKey);
    setIsOpen(false);
  };

  const handleJumpToday = () => {
    const now = new Date();
    const todayKey = formatDateKey(now.getFullYear(), now.getMonth(), now.getDate());
    setViewYear(now.getFullYear());
    setViewMonth(now.getMonth());
    if (!min || todayKey >= min) {
      onChange(todayKey);
      setIsOpen(false);
    }
  };

  const handleClear = () => {
    onChange('');
    setIsOpen(false);
  };

  const weekdayLabels = CALENDAR_WEEKDAYS.map((d) => d.slice(0, 2));

  return (
    <div ref={containerRef} className="relative w-full min-w-0">
      <button
        id={id}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        aria-label={ariaLabel}
        onClick={() => setIsOpen((prev) => !prev)}
        className={`w-full min-w-0 px-3 py-1.5 text-sm font-mono tabular-nums bg-white border rounded-md flex items-center justify-between gap-2 text-left transition-colors focus:outline-none focus:ring-2 cursor-pointer ${
          selectedHoliday
            ? 'border-red-400 text-red-900 focus:ring-red-500/20 focus:border-red-500'
            : 'border-slate-300 text-slate-900 hover:border-slate-400 focus:ring-[#1E3A5F]/20 focus:border-[#1E3A5F]'
        }`}
      >
        <span className={value ? 'truncate' : 'text-slate-400 truncate'}>
          {value ? formatDisplayDate(value) : 'mm/dd/yyyy'}
        </span>
        <span className="inline-flex items-center gap-1.5 shrink-0">
          {selectedHoliday && (
            <span
              className="px-1.5 py-0.5 text-[10px] font-sans font-semibold bg-red-100 text-red-700 border border-red-300 rounded leading-none"
              title={`${selectedHoliday.name} (${formatHolidayKindLabel(selectedHoliday.kind)})`}
            >
              Holiday
            </span>
          )}
          <CalendarDays
            className={`w-4 h-4 ${selectedHoliday ? 'text-red-600' : 'text-slate-500'}`}
            aria-hidden="true"
          />
        </span>
      </button>

      {isOpen && (
        <div
          role="dialog"
          aria-label="Choose date"
          data-testid={`${id}-popover`}
          className={`absolute z-50 mt-1.5 w-[296px] max-w-[calc(100vw-2rem)] bg-white border border-slate-200 rounded-xl shadow-lg p-3 ${
            align === 'right' ? 'left-0 sm:left-auto sm:right-0' : 'left-0'
          }`}
        >
          {/* Header: Month/Year selectors + Prev/Next */}
          <div className="flex items-center justify-between gap-2 mb-2.5">
            <div className="flex items-center gap-1 min-w-0">
              <select
                aria-label="Select month"
                value={viewMonth}
                onChange={(e) => setViewMonth(Number(e.target.value))}
                className="text-xs font-semibold text-slate-900 bg-slate-50 border border-slate-200 rounded-md px-1.5 py-1 focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20 cursor-pointer"
              >
                {MONTH_NAMES.map((name, idx) => (
                  <option key={name} value={idx}>
                    {name}
                  </option>
                ))}
              </select>
              <select
                aria-label="Select year"
                value={viewYear}
                onChange={(e) => setViewYear(Number(e.target.value))}
                className="text-xs font-semibold font-mono text-slate-900 bg-slate-50 border border-slate-200 rounded-md px-1.5 py-1 focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20 cursor-pointer"
              >
                {yearOptions.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => handleShiftMonth(-1)}
                aria-label="Previous month"
                className="w-7 h-7 inline-flex items-center justify-center rounded-md border border-slate-200 text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <ChevronUp className="w-4 h-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => handleShiftMonth(1)}
                aria-label="Next month"
                className="w-7 h-7 inline-flex items-center justify-center rounded-md border border-slate-200 text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <ChevronDown className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Weekday headings */}
          <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-semibold text-slate-500 mb-1">
            {weekdayLabels.map((label) => (
              <div key={label} className="py-0.5">
                {label}
              </div>
            ))}
          </div>

          {/* Calendar grid */}
          <div className="grid grid-cols-7 gap-1">
            {monthCells.map((cell) => {
              const holiday = getPhilippineHolidayForDate(cell.dateKey);
              const isSelected = value === cell.dateKey;
              const isDisabled = Boolean(min && cell.dateKey < min);

              let cellClasses = 'bg-white text-slate-800 border-transparent hover:bg-slate-100';
              if (isSelected && holiday) {
                cellClasses =
                  'bg-[#1E3A5F] text-white border-red-500 ring-2 ring-red-500 ring-offset-1 font-semibold';
              } else if (isSelected) {
                cellClasses = 'bg-[#1E3A5F] text-white border-[#1E3A5F] font-semibold';
              } else if (holiday && cell.isCurrentMonth) {
                cellClasses =
                  'bg-red-50 text-red-700 border-red-500 font-semibold hover:bg-red-100';
              } else if (holiday) {
                cellClasses =
                  'bg-red-50/50 text-red-400 border-red-300 font-medium hover:bg-red-50';
              } else if (cell.isToday && cell.isCurrentMonth) {
                cellClasses =
                  'bg-amber-50 text-amber-950 border-amber-400 font-semibold hover:bg-amber-100';
              } else if (!cell.isCurrentMonth) {
                cellClasses = 'bg-transparent text-slate-400 border-transparent hover:bg-slate-50';
              }

              return (
                <button
                  key={cell.dateKey}
                  type="button"
                  disabled={isDisabled}
                  data-date={cell.dateKey}
                  data-holiday={holiday ? 'true' : undefined}
                  aria-pressed={isSelected}
                  aria-label={
                    holiday
                      ? `${cell.dateKey} — ${holiday.name} (${formatHolidayKindLabel(holiday.kind)})`
                      : cell.dateKey
                  }
                  title={
                    holiday
                      ? `${holiday.name} (${formatHolidayKindLabel(holiday.kind)})`
                      : undefined
                  }
                  onClick={() => handleSelectDate(cell.dateKey)}
                  className={`h-8 w-full rounded-md border text-xs font-mono tabular-nums inline-flex items-center justify-center transition-colors ${cellClasses} ${
                    isDisabled ? 'opacity-35 cursor-not-allowed hover:bg-white' : 'cursor-pointer'
                  }`}
                >
                  {cell.day}
                </button>
              );
            })}
          </div>

          {/* Month holidays summary inside picker */}
          {monthHolidays.length > 0 && (
            <div
              data-testid={`${id}-holiday-legend`}
              className="mt-2.5 pt-2 border-t border-slate-100 space-y-1 max-h-28 overflow-y-auto"
            >
              {monthHolidays.map((h) => (
                <div
                  key={h.date}
                  className="flex items-start gap-1.5 text-[11px] leading-snug text-red-800"
                >
                  <span
                    className="mt-1 w-2 h-2 rounded-xs bg-red-100 border border-red-500 shrink-0"
                    aria-hidden="true"
                  />
                  <span className="min-w-0">
                    <span className="font-mono font-semibold">
                      {formatHolidayShortDate(h.date)}
                    </span>
                    {' — '}
                    <span>{h.name}</span>
                  </span>
                </div>
              ))}
            </div>
          )}

          {/* Footer: Clear / Today */}
          <div className="mt-2.5 pt-2 border-t border-slate-100 flex items-center justify-between text-xs font-medium">
            <button
              type="button"
              onClick={handleClear}
              className="text-sky-700 hover:text-sky-900 px-1.5 py-0.5 rounded hover:bg-sky-50 cursor-pointer"
            >
              Clear
            </button>
            <button
              type="button"
              onClick={handleJumpToday}
              className="text-sky-700 hover:text-sky-900 px-1.5 py-0.5 rounded hover:bg-sky-50 cursor-pointer"
            >
              Today
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
