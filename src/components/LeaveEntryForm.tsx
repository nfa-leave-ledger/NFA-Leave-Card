import { useEffect, useState, type FormEvent } from 'react';
import { CalendarDays, Plus, RotateCcw } from 'lucide-react';
import type { EntryFormInput } from '../types/leave';
import {
  STANDARD_DAILY_CREDIT,
  formatLeaveBalance,
  parseLeaveInput,
  previewNextBalance,
  validateEntryForm,
} from '../utils/leaveCalculator';
import {
  LEAVE_PRESET_OPTIONS,
  computeTardiDayEquivalent,
  formatLeaveCardPeriod,
  formatPresetParticulars,
  formatTardiParticulars,
  getAutoLeaveDeductions,
  getLeavePresetById,
  parseIsoDateParts,
  type LeavePresetOption,
} from '../utils/leavePresets';
import {
  calculateWorkingLeaveDays,
  formatHolidayShortDate,
} from '../utils/philippineHolidays';
import { PhilippineHolidayDatePicker } from './PhilippineHolidayDatePicker';

interface LeaveEntryFormProps {
  currentVlBalance: number;
  currentSlBalance: number;
  defaultYear: string;
  onAddEntry: (entry: {
    year: string;
    period: string;
    particulars: string;
    vl: { earned: number; deduction: number };
    sl: { earned: number; deduction: number };
  }) => void;
}

interface LeaveSchedule {
  startDate: string;
  endDate: string;
  days: string;
}

const EMPTY_SCHEDULE: LeaveSchedule = {
  startDate: '',
  endDate: '',
  days: '',
};

interface TardiInputs {
  days: string;
  hours: string;
  minutes: string;
  times: string;
}

const EMPTY_TARDI: TardiInputs = {
  days: '0',
  hours: '0',
  minutes: '',
  times: '1',
};

export function LeaveEntryForm({
  currentVlBalance,
  currentSlBalance,
  defaultYear,
  onAddEntry,
}: LeaveEntryFormProps) {
  const [selectedPresetId, setSelectedPresetId] = useState<string>(LEAVE_PRESET_OPTIONS[0].id);
  const [schedulesByPreset, setSchedulesByPreset] = useState<Record<string, LeaveSchedule>>({});
  const [tardiInputs, setTardiInputs] = useState<TardiInputs>(EMPTY_TARDI);
  const [form, setForm] = useState<EntryFormInput>(() => ({
    year: defaultYear || '2026',
    period: '',
    particulars: formatPresetParticulars(LEAVE_PRESET_OPTIONS[0], '', '', ''),
    vlEarned: String(STANDARD_DAILY_CREDIT),
    vlDeduction: '0',
    slEarned: String(STANDARD_DAILY_CREDIT),
    slDeduction: '0',
  }));
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    setForm((prev) => ({
      ...prev,
      year: defaultYear || prev.year,
    }));
  }, [defaultYear]);

  const activePreset = getLeavePresetById(selectedPresetId);
  const activeSchedule = schedulesByPreset[selectedPresetId] ?? EMPTY_SCHEDULE;
  const isLcTardiPreset = activePreset.id === 'lc-tardi';
  const tardiCalc = computeTardiDayEquivalent(
    tardiInputs.days,
    tardiInputs.hours,
    tardiInputs.minutes,
  );

  const applyScheduleAndPreset = (
    preset: LeavePresetOption,
    schedule: LeaveSchedule,
    syncYearAndPeriod: boolean,
    nextTardi: TardiInputs = tardiInputs,
  ) => {
    const startParts = parseIsoDateParts(schedule.startDate);
    if (preset.id === 'lc-tardi') {
      const calc = computeTardiDayEquivalent(nextTardi.days, nextTardi.hours, nextTardi.minutes);
      const nextPeriod =
        syncYearAndPeriod && startParts
          ? formatLeaveCardPeriod(schedule.startDate, schedule.endDate)
          : undefined;
      setForm((prev) => ({
        ...prev,
        year: syncYearAndPeriod && startParts ? startParts.year : prev.year,
        period: nextPeriod !== undefined ? nextPeriod : prev.period,
        particulars: formatTardiParticulars(
          nextTardi.days,
          nextTardi.hours,
          nextTardi.minutes,
          nextTardi.times,
        ),
        vlDeduction: calc.formatted,
        slDeduction: '0',
      }));
      setErrors((prev) => ({
        ...prev,
        ...(syncYearAndPeriod && startParts ? { year: '', period: '' } : {}),
        vlDeduction: '',
        slDeduction: '',
      }));
      return;
    }

    const autoDeductions = getAutoLeaveDeductions(preset, schedule.days);

    setForm((prev) => ({
      ...prev,
      year: syncYearAndPeriod && startParts ? startParts.year : prev.year,
      period: syncYearAndPeriod && startParts ? startParts.mmdd : prev.period,
      particulars: formatPresetParticulars(
        preset,
        schedule.startDate,
        schedule.endDate,
        schedule.days,
      ),
      vlDeduction: autoDeductions.vlDeduction,
      slDeduction: autoDeductions.slDeduction,
    }));

    setErrors((prev) => ({
      ...prev,
      ...(syncYearAndPeriod && startParts ? { year: '', period: '' } : {}),
      vlDeduction: '',
      slDeduction: '',
    }));
  };

  const handleTardiFieldChange = (field: keyof TardiInputs, value: string) => {
    const nextTardi: TardiInputs = { ...tardiInputs, [field]: value };
    setTardiInputs(nextTardi);
    applyScheduleAndPreset(activePreset, activeSchedule, Boolean(activeSchedule.startDate), nextTardi);
  };

  const handleSelectPreset = (nextPresetId: string) => {
    const nextPreset = getLeavePresetById(nextPresetId);
    const nextSchedule = schedulesByPreset[nextPresetId] ?? EMPTY_SCHEDULE;
    setSelectedPresetId(nextPresetId);
    applyScheduleAndPreset(nextPreset, nextSchedule, Boolean(nextSchedule.startDate));
  };

  const updateActiveSchedule = (nextSchedule: LeaveSchedule, syncYearAndPeriod: boolean) => {
    setSchedulesByPreset((prev) => ({
      ...prev,
      [selectedPresetId]: nextSchedule,
    }));
    applyScheduleAndPreset(activePreset, nextSchedule, syncYearAndPeriod);
  };

  const handleStartDateChange = (nextStart: string) => {
    if (!nextStart) {
      updateActiveSchedule({ ...activeSchedule, startDate: '', days: '' }, false);
      setForm((prev) => ({
        ...prev,
        year: defaultYear || prev.year,
        period: '',
      }));
      return;
    }

    const nextEnd =
      !activeSchedule.endDate || activeSchedule.endDate < nextStart
        ? nextStart
        : activeSchedule.endDate;
    const calc = calculateWorkingLeaveDays(nextStart, nextEnd);

    updateActiveSchedule(
      {
        startDate: nextStart,
        endDate: nextEnd,
        days: String(calc.workingDays),
      },
      true,
    );
  };

  const handleEndDateChange = (nextEnd: string) => {
    if (!nextEnd) {
      updateActiveSchedule({ ...activeSchedule, endDate: '', days: '' }, false);
      return;
    }

    if (!activeSchedule.startDate) {
      updateActiveSchedule(
        {
          startDate: '',
          endDate: nextEnd,
          days: '',
        },
        false,
      );
      return;
    }

    const calc = calculateWorkingLeaveDays(activeSchedule.startDate, nextEnd);
    updateActiveSchedule(
      {
        startDate: activeSchedule.startDate,
        endDate: nextEnd,
        days: String(calc.workingDays),
      },
      isLcTardiPreset,
    );
  };

  const handleClearSchedule = () => {
    updateActiveSchedule(EMPTY_SCHEDULE, false);
    setForm((prev) => ({
      ...prev,
      year: defaultYear || prev.year,
      period: '',
    }));
    setErrors((prev) => ({ ...prev, year: '', period: '' }));
  };

  const isDateRangeInvalid = Boolean(
    activeSchedule.startDate &&
      activeSchedule.endDate &&
      activeSchedule.endDate < activeSchedule.startDate,
  );

  const scheduleCalc =
    activeSchedule.startDate && activeSchedule.endDate && !isDateRangeInvalid
      ? calculateWorkingLeaveDays(activeSchedule.startDate, activeSchedule.endDate)
      : null;

  const hasExcludedNonWorkingDays = Boolean(
    scheduleCalc &&
      (scheduleCalc.weekdayHolidaysExcluded.length > 0 ||
        scheduleCalc.weekendDaysExcluded > 0),
  );

  const vlEarnedNum = parseLeaveInput(form.vlEarned);
  const vlDedNum = parseLeaveInput(form.vlDeduction);
  const slEarnedNum = parseLeaveInput(form.slEarned);
  const slDedNum = parseLeaveInput(form.slDeduction);

  const previewVlBalance = previewNextBalance(currentVlBalance, vlEarnedNum, vlDedNum);
  const previewSlBalance = previewNextBalance(currentSlBalance, slEarnedNum, slDedNum);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (isDateRangeInvalid) {
      return;
    }
    const validationErrors = validateEntryForm(form);
    if (Object.keys(validationErrors).length > 0) {
      const nextErrors = { ...validationErrors };
      if (nextErrors.period) {
        nextErrors.period = 'Select a Start Date above to set Period.';
      }
      if (nextErrors.year) {
        nextErrors.year = 'Select a Start Date above to set Year.';
      }
      setErrors(nextErrors);
      return;
    }

    onAddEntry({
      year: form.year.trim(),
      period: form.period.trim(),
      particulars: form.particulars.trim(),
      vl: { earned: vlEarnedNum, deduction: vlDedNum },
      sl: { earned: slEarnedNum, deduction: slDedNum },
    });

    setSchedulesByPreset((prev) => ({
      ...prev,
      [selectedPresetId]: EMPTY_SCHEDULE,
    }));
    if (isLcTardiPreset) {
      setTardiInputs(EMPTY_TARDI);
    }
    setForm((prev) => ({
      ...prev,
      period: '',
      particulars: isLcTardiPreset
        ? 'LC/Tardi'
        : formatPresetParticulars(activePreset, '', '', ''),
      vlEarned: String(STANDARD_DAILY_CREDIT),
      vlDeduction: '0',
      slEarned: String(STANDARD_DAILY_CREDIT),
      slDeduction: '0',
    }));
    setErrors({});
  };

  return (
    <section
      aria-label="Add Leave Card Entry"
      className="no-print w-full min-w-0 bg-white border border-slate-200 rounded-lg p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-slate-900">Record Leave Entry</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Select a leave preset and dates — Year, Period, working days, and Absence Undertime fill automatically (weekends and Philippine holidays excluded).
          </p>
        </div>

        <div className="w-full sm:w-auto min-w-0 flex flex-wrap items-center gap-2">
          <label htmlFor="entry-preset" className="text-xs font-medium text-slate-600 whitespace-nowrap">
            Preset:
          </label>
          <select
            id="entry-preset"
            value={selectedPresetId}
            onChange={(e) => handleSelectPreset(e.target.value)}
            className="w-full sm:w-auto max-w-full min-w-0 px-3 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-md hover:border-slate-400 focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20 focus:border-[#1E3A5F] cursor-pointer"
          >
            {LEAVE_PRESET_OPTIONS.map((preset, index) => (
              <option key={preset.id} value={preset.id}>
                {index + 1}. {preset.label}
                {preset.shortTerm ? ` (${preset.shortTerm})` : ''}
              </option>
            ))}
          </select>
          {activePreset.shortTerm && (
            <span
              data-testid="preset-short-term"
              className="px-2 py-1 text-[11px] font-mono font-semibold text-[#1E3A5F] bg-[#1E3A5F]/[0.08] border border-[#1E3A5F]/20 rounded"
            >
              {activePreset.shortTerm}
            </span>
          )}
        </div>
      </div>

      <form onSubmit={handleSubmit} noValidate className="mt-4 space-y-4">
        {/* Editable Date Range & Days on Leave for the selected Preset */}
        <div className="p-3.5 bg-slate-50/80 border border-slate-200 rounded-md">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
              <CalendarDays className="w-3.5 h-3.5 text-[#1E3A5F]" aria-hidden="true" />
              <span>
                Leave Dates &amp; Duration —{' '}
                <span className="text-[#1E3A5F]">
                  {activePreset.label}
                  {activePreset.shortTerm ? ` (${activePreset.shortTerm})` : ''}
                </span>
              </span>
            </div>
            {(activeSchedule.startDate || activeSchedule.endDate || activeSchedule.days) && (
              <button
                type="button"
                onClick={handleClearSchedule}
                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-600 bg-white border border-slate-300 rounded hover:bg-slate-100 hover:text-slate-900 hover:border-slate-400 transition-colors cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" aria-hidden="true" />
                <span>Clear dates</span>
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
            <div className="sm:col-span-4 min-w-0">
              <label htmlFor="leave-start-date" className="block text-xs font-medium text-slate-700 mb-1">
                Start Date
              </label>
              <PhilippineHolidayDatePicker
                id="leave-start-date"
                ariaLabel="Start Date"
                value={activeSchedule.startDate}
                onChange={handleStartDateChange}
                align="left"
              />
            </div>

            <div className="sm:col-span-4 min-w-0">
              <label htmlFor="leave-end-date" className="block text-xs font-medium text-slate-700 mb-1">
                End Date
              </label>
              <PhilippineHolidayDatePicker
                id="leave-end-date"
                ariaLabel="End Date"
                value={activeSchedule.endDate}
                min={activeSchedule.startDate || undefined}
                onChange={handleEndDateChange}
                align="right"
              />
            </div>

            <div className="sm:col-span-4">
              <label htmlFor="leave-days" className="block text-xs font-medium text-slate-700 mb-1">
                {isLcTardiPreset ? 'Auto Deduction (÷ 480)' : 'Days on Leave'}
              </label>
              <input
                id="leave-days"
                type="text"
                readOnly
                aria-readonly="true"
                value={isLcTardiPreset ? tardiCalc.formatted : activeSchedule.days}
                className="w-full px-3 py-1.5 text-sm font-mono tabular-nums bg-slate-50 text-slate-700 border border-slate-200 rounded-md cursor-default focus:outline-none"
              />
            </div>
          </div>
          {isLcTardiPreset && (
            <div
              data-testid="tardi-calculator"
              className="mt-3 pt-3 border-t border-slate-200 space-y-2.5"
            >
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div>
                  <label htmlFor="tardi-days" className="block text-[11px] font-medium text-slate-700 mb-1">
                    Days
                  </label>
                  <input
                    id="tardi-days"
                    type="number"
                    min="0"
                    step="1"
                    value={tardiInputs.days}
                    onChange={(e) => handleTardiFieldChange('days', e.target.value)}
                    className="w-full px-2.5 py-1.5 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20 focus:border-[#1E3A5F]"
                  />
                </div>
                <div>
                  <label htmlFor="tardi-hours" className="block text-[11px] font-medium text-slate-700 mb-1">
                    Hours (÷ 8)
                  </label>
                  <input
                    id="tardi-hours"
                    type="number"
                    min="0"
                    step="1"
                    value={tardiInputs.hours}
                    onChange={(e) => handleTardiFieldChange('hours', e.target.value)}
                    className="w-full px-2.5 py-1.5 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20 focus:border-[#1E3A5F]"
                  />
                </div>
                <div>
                  <label htmlFor="tardi-minutes" className="block text-[11px] font-medium text-slate-700 mb-1">
                    Minutes (÷ 480)
                  </label>
                  <input
                    id="tardi-minutes"
                    data-testid="tardi-minutes-input"
                    type="number"
                    min="0"
                    step="1"
                    placeholder="e.g. 169"
                    value={tardiInputs.minutes}
                    onChange={(e) => handleTardiFieldChange('minutes', e.target.value)}
                    className="w-full px-2.5 py-1.5 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20 focus:border-[#1E3A5F]"
                  />
                </div>
                <div>
                  <label htmlFor="tardi-times" className="block text-[11px] font-medium text-slate-700 mb-1">
                    Occurrences (x)
                  </label>
                  <input
                    id="tardi-times"
                    type="number"
                    min="0"
                    step="1"
                    placeholder="e.g. 1"
                    value={tardiInputs.times}
                    onChange={(e) => handleTardiFieldChange('times', e.target.value)}
                    className="w-full px-2.5 py-1.5 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20 focus:border-[#1E3A5F]"
                  />
                </div>
              </div>
              <p
                data-testid="tardi-formula-preview"
                className="text-xs font-mono tabular-nums text-[#1E3A5F] bg-blue-50/70 border border-blue-200/80 rounded px-2.5 py-1.5"
              >
                {tardiCalc.formulaLabel}
              </p>
            </div>
          )}
          {isDateRangeInvalid && (
            <p className="mt-2 text-xs text-red-600">
              End Date must be on or after Start Date.
            </p>
          )}
          {scheduleCalc && hasExcludedNonWorkingDays && (
            <p
              data-testid="leave-holiday-exclusion-note"
              className={`mt-2.5 text-xs leading-relaxed px-2.5 py-1.5 rounded border ${
                scheduleCalc.workingDays === 0
                  ? 'bg-amber-50 text-amber-900 border-amber-200'
                  : 'bg-blue-50/70 text-slate-700 border-blue-200/80'
              }`}
            >
              {(() => {
                const parts: string[] = [];
                if (scheduleCalc.weekdayHolidaysExcluded.length > 0) {
                  const hCount = scheduleCalc.weekdayHolidaysExcluded.length;
                  const hList = scheduleCalc.weekdayHolidaysExcluded
                    .map((h) => `${formatHolidayShortDate(h.date)} (${h.name})`)
                    .join(', ');
                  parts.push(
                    `${hCount} Philippine ${hCount === 1 ? 'holiday' : 'holidays'}: ${hList}`,
                  );
                }
                if (scheduleCalc.weekendDaysExcluded > 0) {
                  const wCount = scheduleCalc.weekendDaysExcluded;
                  parts.push(`${wCount} weekend ${wCount === 1 ? 'day' : 'days'}`);
                }
                return scheduleCalc.workingDays === 0
                  ? `No working days counted — excluded ${parts.join(' and ')}.`
                  : `Excluded ${parts.join(' and ')} — ${scheduleCalc.workingDays} working ${
                      scheduleCalc.workingDays === 1 ? 'day' : 'days'
                    } counted out of ${scheduleCalc.totalCalendarDays} calendar days.`;
              })()}
            </p>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
          <div className="sm:col-span-2">
            <label htmlFor="entry-year" className="block text-xs font-medium text-slate-700 mb-1">
              Year <span className="text-red-600">*</span>
            </label>
            <input
              id="entry-year"
              type="text"
              readOnly
              aria-readonly="true"
              value={form.year}
              className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-slate-50 text-slate-700 border border-slate-200 rounded-md cursor-default focus:outline-none"
            />
            {errors.year && <p className="mt-1 text-xs text-red-600">{errors.year}</p>}
          </div>

          <div className="sm:col-span-3">
            <label htmlFor="entry-period" className="block text-xs font-medium text-slate-700 mb-1">
              Period (MM/DD) <span className="text-red-600">*</span>
            </label>
            <input
              id="entry-period"
              type="text"
              readOnly
              aria-readonly="true"
              value={form.period}
              placeholder="Auto from date"
              className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-slate-50 text-slate-700 placeholder:text-slate-400 border border-slate-200 rounded-md cursor-default focus:outline-none"
            />
            {errors.period && <p className="mt-1 text-xs text-red-600">{errors.period}</p>}
          </div>

          <div className="sm:col-span-7">
            <label htmlFor="entry-particulars" className="block text-xs font-medium text-slate-700 mb-1">
              Particulars
            </label>
            <input
              id="entry-particulars"
              type="text"
              readOnly
              aria-readonly="true"
              value={form.particulars}
              className="w-full px-3 py-2 text-sm bg-slate-50 text-slate-700 border border-slate-200 rounded-md cursor-default focus:outline-none"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Vacation Leave Inputs + Live Balance Preview */}
          <div className="p-4 bg-slate-50/80 border border-slate-200 rounded-md space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold tracking-wide text-[#1E3A5F] uppercase">
                Vacation Leave
              </h3>
              <span className="text-xs font-mono tabular-nums text-slate-500">
                Prev: {formatLeaveBalance(currentVlBalance)}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
              <div>
                <label htmlFor="vl-earned" className="block text-xs font-medium text-slate-700 mb-1">
                  EARNED
                </label>
                <input
                  id="vl-earned"
                  type="number"
                  step="0.001"
                  min="0"
                  value={form.vlEarned}
                  onChange={(e) => {
                    setForm((prev) => ({ ...prev, vlEarned: e.target.value }));
                    if (errors.vlEarned) setErrors((prev) => ({ ...prev, vlEarned: '' }));
                  }}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20 focus:border-[#1E3A5F]"
                />
              </div>

              <div>
                <label htmlFor="vl-deduction" className="block text-xs font-medium text-slate-700 mb-1">
                  Absence Undertime (Ded.)
                </label>
                <input
                  id="vl-deduction"
                  type="number"
                  step="0.001"
                  min="0"
                  value={form.vlDeduction}
                  onChange={(e) => {
                    setForm((prev) => ({ ...prev, vlDeduction: e.target.value }));
                    if (errors.vlDeduction) setErrors((prev) => ({ ...prev, vlDeduction: '' }));
                  }}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20 focus:border-[#1E3A5F]"
                />
              </div>

              <div className="px-3 py-2 bg-white border border-slate-200 rounded-md">
                <span className="block text-[11px] font-medium text-slate-500">
                  Auto BALANCE
                </span>
                <span
                  data-testid="preview-vl-balance"
                  className={`block text-base font-mono font-semibold tabular-nums ${
                    previewVlBalance < 0 ? 'text-red-600' : 'text-[#1E3A5F]'
                  }`}
                >
                  {formatLeaveBalance(previewVlBalance)}
                </span>
              </div>
            </div>
            {(errors.vlEarned || errors.vlDeduction) && (
              <div className="space-y-0.5">
                {errors.vlEarned && <p className="text-xs text-red-600">{errors.vlEarned}</p>}
                {errors.vlDeduction && <p className="text-xs text-red-600">{errors.vlDeduction}</p>}
              </div>
            )}
          </div>

          {/* Sick Leave Inputs + Live Balance Preview */}
          <div className="p-4 bg-slate-50/80 border border-slate-200 rounded-md space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold tracking-wide text-emerald-800 uppercase">
                Sick Leave
              </h3>
              <span className="text-xs font-mono tabular-nums text-slate-500">
                Prev: {formatLeaveBalance(currentSlBalance)}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
              <div>
                <label htmlFor="sl-earned" className="block text-xs font-medium text-slate-700 mb-1">
                  EARNED
                </label>
                <input
                  id="sl-earned"
                  type="number"
                  step="0.001"
                  min="0"
                  value={form.slEarned}
                  onChange={(e) => {
                    setForm((prev) => ({ ...prev, slEarned: e.target.value }));
                    if (errors.slEarned) setErrors((prev) => ({ ...prev, slEarned: '' }));
                  }}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-700"
                />
              </div>

              <div>
                <label htmlFor="sl-deduction" className="block text-xs font-medium text-slate-700 mb-1">
                  Absence Undertime (Ded.)
                </label>
                <input
                  id="sl-deduction"
                  type="number"
                  step="0.001"
                  min="0"
                  value={form.slDeduction}
                  onChange={(e) => {
                    setForm((prev) => ({ ...prev, slDeduction: e.target.value }));
                    if (errors.slDeduction) setErrors((prev) => ({ ...prev, slDeduction: '' }));
                  }}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-700"
                />
              </div>

              <div className="px-3 py-2 bg-white border border-slate-200 rounded-md">
                <span className="block text-[11px] font-medium text-slate-500">
                  Auto BALANCE
                </span>
                <span
                  data-testid="preview-sl-balance"
                  className={`block text-base font-mono font-semibold tabular-nums ${
                    previewSlBalance < 0 ? 'text-red-600' : 'text-emerald-700'
                  }`}
                >
                  {formatLeaveBalance(previewSlBalance)}
                </span>
              </div>
            </div>
            {(errors.slEarned || errors.slDeduction) && (
              <div className="space-y-0.5">
                {errors.slEarned && <p className="text-xs text-red-600">{errors.slEarned}</p>}
                {errors.slDeduction && <p className="text-xs text-red-600">{errors.slDeduction}</p>}
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center justify-end">
          <button
            type="submit"
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#1E3A5F] rounded-md hover:bg-[#294973] active:bg-[#162D4A] transition-colors whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>Add Entry to Leave Card</span>
          </button>
        </div>
      </form>
    </section>
  );
}
