import { Plus, Trash2 } from 'lucide-react';
import type { CivilStatusHistoryEntry } from '../types/leave';
import {
  CIVIL_STATUS_HISTORY_LIMITS,
  COMMON_CIVIL_STATUSES,
  MAX_CIVIL_STATUS_HISTORY_ENTRIES,
} from '../utils/civilStatusHistory';

interface CivilStatusHistoryEditorProps {
  entries: CivilStatusHistoryEntry[];
  onChange: (next: CivilStatusHistoryEntry[]) => void;
  compact?: boolean;
  idPrefix: string;
}

export function CivilStatusHistoryEditor({
  entries,
  onChange,
  compact = false,
  idPrefix,
}: CivilStatusHistoryEditorProps) {
  const canAdd = entries.length < MAX_CIVIL_STATUS_HISTORY_ENTRIES;
  const datalistId = `${idPrefix}-civil-status-options`;

  const handleUpdate = (
    index: number,
    field: keyof CivilStatusHistoryEntry,
    value: string,
  ) => {
    const next = entries.map((entry, idx) =>
      idx === index ? { ...entry, [field]: value } : entry,
    );
    onChange(next);
  };

  const handleRemove = (index: number) => {
    onChange(entries.filter((_, idx) => idx !== index));
  };

  const handleAdd = () => {
    if (!canAdd) return;
    onChange([...entries, { civilStatus: '', effectiveDate: '', cardNumber: '' }]);
  };

  const inputPad = compact ? 'px-2 py-1 text-xs' : 'px-2.5 py-1.5 text-xs';

  return (
    <div className="space-y-2" data-testid={`${idPrefix}-civil-status-history-editor`}>
      <datalist id={datalistId}>
        {COMMON_CIVIL_STATUSES.map((status) => (
          <option key={status} value={status} />
        ))}
      </datalist>

      {entries.length === 0 ? (
        <p className="text-[11px] text-slate-500">
          No previous civil statuses recorded yet. Add statuses from oldest to current.
        </p>
      ) : (
        <div className="space-y-2 sm:space-y-1.5">
          <div
            aria-hidden="true"
            className="hidden sm:grid grid-cols-12 gap-1.5 text-[10px] font-medium text-slate-500 px-0.5"
          >
            <span className="col-span-6">Civil Status</span>
            <span className="col-span-3">Year / Date</span>
            <span className="col-span-2">Card #</span>
            <span className="col-span-1" />
          </div>
          {entries.map((entry, index) => (
            <div
              key={`${idPrefix}-civil-${index}`}
              className="grid grid-cols-12 gap-1.5 items-center"
            >
              <div className="col-span-12 sm:col-span-6">
                <label htmlFor={`${idPrefix}-civil-status-${index}`} className="sr-only">
                  Civil status {index + 1}
                </label>
                <input
                  id={`${idPrefix}-civil-status-${index}`}
                  type="text"
                  list={datalistId}
                  maxLength={CIVIL_STATUS_HISTORY_LIMITS.civilStatusMax}
                  value={entry.civilStatus}
                  onChange={(e) => handleUpdate(index, 'civilStatus', e.target.value)}
                  placeholder={index === 0 ? 'Status (e.g. Single)' : 'Status (e.g. Married)'}
                  className={`w-full ${inputPad} bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-1 focus:ring-[#1E3A5F]/30 focus:border-[#1E3A5F]`}
                />
              </div>
              <div className="col-span-6 sm:col-span-3">
                <label htmlFor={`${idPrefix}-civil-date-${index}`} className="sr-only">
                  Effective date or year {index + 1}
                </label>
                <input
                  id={`${idPrefix}-civil-date-${index}`}
                  type="text"
                  maxLength={CIVIL_STATUS_HISTORY_LIMITS.effectiveDateMax}
                  value={entry.effectiveDate}
                  onChange={(e) => handleUpdate(index, 'effectiveDate', e.target.value)}
                  placeholder="Year / date"
                  className={`w-full ${inputPad} font-mono bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-1 focus:ring-[#1E3A5F]/30 focus:border-[#1E3A5F]`}
                />
              </div>
              <div className="col-span-4 sm:col-span-2">
                <label htmlFor={`${idPrefix}-civil-card-${index}`} className="sr-only">
                  Card number {index + 1}
                </label>
                <input
                  id={`${idPrefix}-civil-card-${index}`}
                  type="text"
                  maxLength={CIVIL_STATUS_HISTORY_LIMITS.cardNumberMax}
                  value={entry.cardNumber ?? ''}
                  onChange={(e) => handleUpdate(index, 'cardNumber', e.target.value)}
                  placeholder="Card #"
                  className={`w-full ${inputPad} font-mono bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-1 focus:ring-[#1E3A5F]/30 focus:border-[#1E3A5F]`}
                />
              </div>
              <div className="col-span-2 sm:col-span-1 flex justify-end">
                <button
                  type="button"
                  onClick={() => handleRemove(index)}
                  aria-label={`Remove civil status ${index + 1}`}
                  className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-md transition-colors cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {canAdd && (
        <button
          type="button"
          onClick={handleAdd}
          data-testid={`${idPrefix}-add-civil-status-history`}
          className="inline-flex items-center gap-1 text-[11px] font-medium text-[#1E3A5F] hover:text-[#294973] hover:underline cursor-pointer"
        >
          <Plus className="w-3 h-3" aria-hidden="true" />
          <span>Add civil status</span>
        </button>
      )}
    </div>
  );
}
