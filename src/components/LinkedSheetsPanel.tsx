import { useState } from 'react';
import {
  ArrowUpRight,
  ChevronDown,
  ChevronUp,
  FileSpreadsheet,
  Link2,
} from 'lucide-react';
import type { WorkbookSheet } from '../types/workbook';
import {
  buildLinkedSheetSummaries,
  type LinkedSheetSummary,
} from '../utils/sheetCardLinker';

interface LinkedSheetsPanelProps {
  employeeName: string;
  sheets: WorkbookSheet[];
  isLoading?: boolean;
  onOpenSheet: (sheetId: string, employeeName: string) => void;
}

const KIND_ACCENT: Record<LinkedSheetSummary['kind'], { label: string; className: string }> = {
  annual_balances: {
    label: 'Annual Leave',
    className: 'bg-[#E2EFDA] text-[#14532D] border-emerald-200',
  },
  attendance: {
    label: 'Attendance',
    className: 'bg-sky-50 text-sky-900 border-sky-200',
  },
  balances: {
    label: 'Balances',
    className: 'bg-emerald-50 text-emerald-900 border-emerald-200',
  },
  statement: {
    label: 'Monetization',
    className: 'bg-amber-50 text-amber-900 border-amber-200',
  },
  perfect_attendance: {
    label: 'Perfect Att.',
    className: 'bg-indigo-50 text-indigo-900 border-indigo-200',
  },
  leave_schedule: {
    label: 'Schedule',
    className: 'bg-orange-50 text-orange-900 border-orange-200',
  },
  custom: {
    label: 'Custom Sheet',
    className: 'bg-slate-100 text-slate-800 border-slate-200',
  },
};

export function LinkedSheetsPanel({
  employeeName,
  sheets,
  isLoading = false,
  onOpenSheet,
}: LinkedSheetsPanelProps) {
  const [expanded, setExpanded] = useState(true);
  const summaries = buildLinkedSheetSummaries(employeeName, sheets);

  return (
    <section
      aria-label="Linked Workbook Sheets"
      data-testid="linked-sheets-panel"
      className="no-print bg-white border border-slate-200 rounded-lg shadow-sm overflow-hidden"
    >
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        className="w-full px-4 py-3 flex items-center justify-between gap-3 bg-[#F8FAFC] hover:bg-slate-100/80 transition-colors text-left"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-md bg-[#E2EFDA] text-[#107C41] flex items-center justify-center shrink-0">
            <Link2 className="w-4 h-4" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-sm font-semibold text-slate-900">
                Linked Workbook Sheets
              </h2>
              <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-white border border-slate-200 text-slate-700 tabular-nums">
                {isLoading ? 'Syncing...' : `${summaries.length} linked`}
              </span>
            </div>
            <p className="text-xs text-slate-500 truncate">
              Cross-referenced records for {employeeName} across Reports Workbook sheets
            </p>
          </div>
        </div>
        <span className="text-slate-500 shrink-0">
          {expanded ? (
            <ChevronUp className="w-4 h-4" aria-hidden="true" />
          ) : (
            <ChevronDown className="w-4 h-4" aria-hidden="true" />
          )}
        </span>
      </button>

      {expanded && (
        <div className="p-4 border-t border-slate-200">
          {isLoading && summaries.length === 0 ? (
            <p className="text-xs text-slate-500 py-4 text-center">
              Loading workbook sheets...
            </p>
          ) : summaries.length === 0 ? (
            <div className="py-5 text-center space-y-1">
              <p className="text-sm font-medium text-slate-700">
                No matching rows found in workbook sheets yet.
              </p>
              <p className="text-xs text-slate-500">
                Make sure the employee name matches the spelling used in the Reports Workbook.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
              {summaries.map((item) => {
                const accent = KIND_ACCENT[item.kind];
                return (
                  <article
                    key={item.sheetId}
                    data-testid={`linked-sheet-card-${item.sheetId}`}
                    className="border border-slate-200 rounded-lg p-3.5 bg-white hover:border-[#107C41]/50 transition-colors flex flex-col justify-between gap-3"
                  >
                    <div className="space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap mb-1">
                            <span
                              className={`text-[10px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded border ${accent.className}`}
                            >
                              {accent.label}
                            </span>
                            {item.badgeText && (
                              <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200">
                                {item.badgeText}
                              </span>
                            )}
                          </div>
                          <h3 className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                            <FileSpreadsheet
                              className="w-3.5 h-3.5 text-[#107C41] shrink-0"
                              aria-hidden="true"
                            />
                            <span className="truncate">{item.tabLabel}</span>
                          </h3>
                        </div>
                        <button
                          type="button"
                          onClick={() => onOpenSheet(item.sheetId, item.matchedName)}
                          data-testid={`open-linked-sheet-${item.sheetId}`}
                          className="shrink-0 inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold text-[#107C41] bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 transition-colors"
                        >
                          <span>Open Sheet</span>
                          <ArrowUpRight className="w-3 h-3" aria-hidden="true" />
                        </button>
                      </div>

                      <dl className="space-y-1.5 text-[11.5px]">
                        {item.metrics.map((metric) => (
                          <div
                            key={`${item.sheetId}-${metric.label}`}
                            className="flex items-start justify-between gap-2"
                          >
                            <dt className="text-slate-500 shrink-0">{metric.label}</dt>
                            <dd
                              className={`text-right tabular-nums break-words ${
                                metric.tone === 'accent'
                                  ? 'font-bold text-[#14532D]'
                                  : metric.tone === 'muted'
                                    ? 'font-medium text-slate-500'
                                    : 'font-semibold text-slate-900'
                              }`}
                            >
                              {metric.value}
                            </dd>
                          </div>
                        ))}
                      </dl>
                    </div>

                    {item.note && (
                      <p className="text-[11px] text-slate-600 bg-slate-50 border border-slate-100 rounded px-2 py-1">
                        {item.note}
                      </p>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
