import { Plus, Trash2 } from 'lucide-react';
import type { NameHistoryEntry } from '../types/leave';
import {
  MAX_NAME_HISTORY_ENTRIES,
  NAME_HISTORY_LIMITS,
} from '../utils/nameHistory';

interface NameHistoryEditorProps {
  entries: NameHistoryEntry[];
  onChange: (next: NameHistoryEntry[]) => void;
  compact?: boolean;
  idPrefix: string;
}

export function NameHistoryEditor({
  entries,
  onChange,
  compact = false,
  idPrefix,
}: NameHistoryEditorProps) {
  const canAdd = entries.length < MAX_NAME_HISTORY_ENTRIES;

  const handleUpdate = (
    index: number,
    field: keyof NameHistoryEntry,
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
    onChange([...entries, { name: '', effectiveDate: '', cardNumber: '' }]);
  };

  const inputPad = compact ? 'px-2 py-1 text-xs' : 'px-2.5 py-1.5 text-xs';

  return (
    <div className="space-y-2" data-testid={`${idPrefix}-name-history-editor`}>
      {entries.length === 0 ? (
        <p className="text-[11px] text-slate-500">
          No previous names recorded yet. Add ledger names from oldest to current (e.g. maiden name before married name).
        </p>
      ) : (
        <div className="space-y-2 sm:space-y-1.5">
          <div
            aria-hidden="true"
            className="hidden sm:grid grid-cols-12 gap-1.5 text-[10px] font-medium text-slate-500 px-0.5"
          >
            <span className="col-span-6">Ledger Name</span>
            <span className="col-span-3">Year / Date</span>
            <span className="col-span-2">Card #</span>
            <span className="col-span-1" />
          </div>
          {entries.map((entry, index) => (
            <div
              key={`${idPrefix}-name-${index}`}
              className="grid grid-cols-12 gap-1.5 items-center"
            >
              <div className="col-span-12 sm:col-span-6">
                <label htmlFor={`${idPrefix}-name-value-${index}`} className="sr-only">
                  Name {index + 1}
                </label>
                <input
                  id={`${idPrefix}-name-value-${index}`}
                  type="text"
                  maxLength={NAME_HISTORY_LIMITS.nameMax}
                  value={entry.name}
                  onChange={(e) => handleUpdate(index, 'name', e.target.value)}
                  placeholder={
                    index === 0
                      ? 'Former name (e.g. HECTIN, VIVIEN R.)'
                      : 'New name (e.g. MARZO, VIVIEN H.)'
                  }
                  className={`w-full ${inputPad} bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-1 focus:ring-[#1E3A5F]/30 focus:border-[#1E3A5F]`}
                />
              </div>
              <div className="col-span-6 sm:col-span-3">
                <label htmlFor={`${idPrefix}-name-date-${index}`} className="sr-only">
                  Effective date or year {index + 1}
                </label>
                <input
                  id={`${idPrefix}-name-date-${index}`}
                  type="text"
                  maxLength={NAME_HISTORY_LIMITS.effectiveDateMax}
                  value={entry.effectiveDate}
                  onChange={(e) => handleUpdate(index, 'effectiveDate', e.target.value)}
                  placeholder="Year / date"
                  className={`w-full ${inputPad} font-mono bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-1 focus:ring-[#1E3A5F]/30 focus:border-[#1E3A5F]`}
                />
              </div>
              <div className="col-span-4 sm:col-span-2">
                <label htmlFor={`${idPrefix}-name-card-${index}`} className="sr-only">
                  Card number {index + 1}
                </label>
                <input
                  id={`${idPrefix}-name-card-${index}`}
                  type="text"
                  maxLength={NAME_HISTORY_LIMITS.cardNumberMax}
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
                  aria-label={`Remove name ${index + 1}`}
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
          data-testid={`${idPrefix}-add-name-history`}
          className="inline-flex items-center gap-1 text-[11px] font-medium text-[#1E3A5F] hover:text-[#294973] hover:underline cursor-pointer"
        >
          <Plus className="w-3 h-3" aria-hidden="true" />
          <span>Add name</span>
        </button>
      )}
    </div>
  );
}
