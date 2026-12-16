import { useState } from 'react';
import type { WorkbookSignatory } from '../../types/workbook';

interface FormattedNumberInputProps {
  value: string;
  formatted: string;
  ariaLabel: string;
  className?: string;
  onCommit: (raw: string) => void;
}

export function FormattedNumberInput({
  value,
  formatted,
  ariaLabel,
  className = '',
  onCommit,
}: FormattedNumberInputProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);

  return (
    <input
      type="text"
      inputMode="decimal"
      value={editing ? draft : formatted}
      onFocus={() => {
        setDraft(value);
        setEditing(true);
      }}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        setEditing(false);
        if (draft !== value) {
          onCommit(draft);
        }
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.currentTarget.blur();
        } else if (e.key === 'Escape') {
          setDraft(value);
          setEditing(false);
        }
      }}
      aria-label={ariaLabel}
      className={className}
    />
  );
}

interface SheetHeaderBlockProps {
  showAgency?: boolean;
  officeName: string;
  officeAddress: string;
  title: string;
  subtitle: string;
  onChangeField: (
    field: 'officeName' | 'officeAddress' | 'title' | 'subtitle',
    value: string,
  ) => void;
}

export function SheetHeaderBlock({
  showAgency = true,
  officeName,
  officeAddress,
  title,
  subtitle,
  onChangeField,
}: SheetHeaderBlockProps) {
  return (
    <div className="text-center mb-3 space-y-0.5 wb-header-block">
      {showAgency && (
        <p className="text-[11px] font-bold tracking-wide text-slate-950 uppercase">
          NATIONAL FOOD AUTHORITY
        </p>
      )}
      {showAgency && (
        <input
          type="text"
          value={officeName}
          onChange={(e) => onChangeField('officeName', e.target.value)}
          aria-label="Office name"
          className="w-full text-center text-[10.5px] text-slate-800 bg-transparent border border-transparent hover:border-slate-200 focus:border-[#107C41] focus:bg-emerald-50/30 focus:outline-none rounded px-1"
        />
      )}
      {showAgency && (
        <input
          type="text"
          value={officeAddress}
          onChange={(e) => onChangeField('officeAddress', e.target.value)}
          aria-label="Office address"
          className="w-full text-center text-[10.5px] text-slate-800 bg-transparent border border-transparent hover:border-slate-200 focus:border-[#107C41] focus:bg-emerald-50/30 focus:outline-none rounded px-1"
        />
      )}
      <input
        type="text"
        value={title}
        onChange={(e) => onChangeField('title', e.target.value)}
        aria-label="Report title"
        className={`w-full text-center font-bold tracking-wide text-slate-950 uppercase bg-transparent border border-transparent hover:border-slate-200 focus:border-[#107C41] focus:bg-emerald-50/30 focus:outline-none rounded px-1 ${
          showAgency ? 'mt-2 text-[12px]' : 'text-[13px]'
        }`}
      />
      {(subtitle !== '' || !showAgency) && (
        <input
          type="text"
          value={subtitle}
          onChange={(e) => onChangeField('subtitle', e.target.value)}
          aria-label="Report subtitle"
          placeholder="Reporting period..."
          className={`w-full text-center text-slate-900 bg-transparent border border-transparent hover:border-slate-200 focus:border-[#107C41] focus:bg-emerald-50/30 focus:outline-none rounded px-1 ${
            showAgency ? 'text-[11px]' : 'text-[12px] font-bold'
          }`}
        />
      )}
    </div>
  );
}

interface SheetSignatoriesProps {
  signatories: WorkbookSignatory[];
  onChange: (next: WorkbookSignatory[]) => void;
}

export function SheetSignatories({ signatories, onChange }: SheetSignatoriesProps) {
  if (signatories.length === 0) return null;

  const updateSig = (index: number, field: keyof WorkbookSignatory, value: string) => {
    const next = signatories.map((sig, i) => (i === index ? { ...sig, [field]: value } : sig));
    onChange(next);
  };

  return (
    <div
      className={`mt-6 grid gap-6 text-[10.5px] text-slate-900 print:mt-2.5 print:gap-4 print:text-[8px] print:leading-tight print:break-inside-avoid ${
        signatories.length === 2
          ? 'grid-cols-1 sm:grid-cols-2 print:grid-cols-2 max-w-3xl print:max-w-none'
          : 'grid-cols-1 sm:grid-cols-3 print:grid-cols-3'
      }`}
    >
      {signatories.map((sig, index) => (
        <div key={`${sig.role}-${index}`} className="space-y-4 print:space-y-3">
          <input
            type="text"
            value={sig.role}
            onChange={(e) => updateSig(index, 'role', e.target.value)}
            aria-label={`Signatory ${index + 1} label`}
            className="w-full bg-transparent border border-transparent hover:border-slate-200 focus:border-[#107C41] focus:outline-none rounded px-0.5 text-slate-800"
          />
          <div className="space-y-0.5">
            <input
              type="text"
              value={sig.name}
              onChange={(e) => updateSig(index, 'name', e.target.value)}
              aria-label={`Signatory ${index + 1} name`}
              className="w-full font-bold uppercase bg-transparent border border-transparent hover:border-slate-200 focus:border-[#107C41] focus:outline-none rounded px-0.5 text-slate-950"
            />
            <input
              type="text"
              value={sig.title}
              onChange={(e) => updateSig(index, 'title', e.target.value)}
              aria-label={`Signatory ${index + 1} title`}
              className="w-full italic bg-transparent border border-transparent hover:border-slate-200 focus:border-[#107C41] focus:outline-none rounded px-0.5 text-slate-700"
            />
          </div>
        </div>
      ))}
    </div>
  );
}
