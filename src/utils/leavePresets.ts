export interface LeavePresetOption {
  id: string;
  label: string;
  shortTerm: string | null;
  deductFrom: 'vl' | 'sl' | 'none';
}

export const LEAVE_PRESET_OPTIONS: LeavePresetOption[] = [
  { id: 'vacation-leave', label: 'Vacation Leave', shortTerm: 'VL', deductFrom: 'vl' },
  { id: 'mandatory-force-leave', label: 'Mandatory/Force Leave', shortTerm: 'FL', deductFrom: 'vl' },
  { id: 'sick-leave', label: 'Sick Leave', shortTerm: 'SL', deductFrom: 'sl' },
  { id: 'maternity-leave', label: 'Maternity Leave', shortTerm: 'ML', deductFrom: 'none' },
  { id: 'paternity-leave', label: 'Paternity Leave', shortTerm: 'PL', deductFrom: 'none' },
  { id: 'special-privilege-leave', label: 'Special Privilege Leave', shortTerm: 'SPL', deductFrom: 'none' },
  { id: 'solo-parent-leave', label: 'Solo Parent Leave', shortTerm: null, deductFrom: 'none' },
  { id: 'study-leave', label: 'Study Leave', shortTerm: null, deductFrom: 'none' },
  { id: 'vawc-leave', label: 'VAWC Leave', shortTerm: null, deductFrom: 'none' },
  { id: 'rehabilitation-leave', label: 'Rehabilitation Leave', shortTerm: null, deductFrom: 'none' },
  {
    id: 'special-leave-benefits-woman',
    label: 'Special leave benefits for woman',
    shortTerm: null,
    deductFrom: 'none',
  },
  {
    id: 'special-emergency-calamity-leave',
    label: 'Special Emergency (Calamity) Leave',
    shortTerm: null,
    deductFrom: 'none',
  },
  {
    id: 'monetization-leave-credits',
    label: 'Monetization of leave for credits',
    shortTerm: null,
    deductFrom: 'vl',
  },
  { id: 'terminal-leave', label: 'Terminal Leave', shortTerm: 'TL', deductFrom: 'vl' },
  { id: 'adoption-leave', label: 'Adoption Leave', shortTerm: null, deductFrom: 'none' },
  { id: 'lc-tardi', label: 'LC/Tardi', shortTerm: null, deductFrom: 'vl' },
];

export function getLeavePresetById(id: string): LeavePresetOption {
  return LEAVE_PRESET_OPTIONS.find((item) => item.id === id) ?? LEAVE_PRESET_OPTIONS[0];
}

export function getPresetCodeOrLabel(preset: LeavePresetOption): string {
  return preset.shortTerm ?? preset.label;
}

export function parseIsoDateParts(isoDate: string): { year: string; mmdd: string } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!match) return null;
  return {
    year: match[1],
    mmdd: `${match[2]}/${match[3]}`,
  };
}

export function calculateInclusiveLeaveDays(startIso: string, endIso: string): number {
  const startMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(startIso.trim());
  const endMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(endIso.trim());
  if (!startMatch || !endMatch) return 0;

  const startUtc = Date.UTC(
    Number(startMatch[1]),
    Number(startMatch[2]) - 1,
    Number(startMatch[3]),
  );
  const endUtc = Date.UTC(
    Number(endMatch[1]),
    Number(endMatch[2]) - 1,
    Number(endMatch[3]),
  );

  if (endUtc < startUtc) return 0;
  return Math.round((endUtc - startUtc) / 86_400_000) + 1;
}

export function addDaysToIsoDate(startIso: string, deltaDays: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(startIso.trim());
  if (!match || !Number.isFinite(deltaDays)) return startIso;

  const date = new Date(
    Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + deltaDays),
  );
  const y = String(date.getUTCFullYear()).padStart(4, '0');
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatPresetParticulars(
  preset: LeavePresetOption,
  startIso: string,
  endIso: string,
  daysRaw: string,
): string {
  const base = getPresetCodeOrLabel(preset);
  const daysNum = Number(daysRaw.trim());
  const hasDays = daysRaw.trim() !== '' && Number.isFinite(daysNum) && daysNum > 0;
  const startParts = parseIsoDateParts(startIso);
  const endParts = parseIsoDateParts(endIso);

  if (!hasDays && !startParts) {
    return base;
  }

  const parts: string[] = [];
  if (startParts && endParts && startIso !== endIso) {
    parts.push(`${startParts.mmdd}–${endParts.mmdd}`);
  } else if (startParts) {
    parts.push(startParts.mmdd);
  }

  if (hasDays) {
    parts.push(`${daysNum} ${daysNum === 1 ? 'day' : 'days'}`);
  }

  return parts.length > 0 ? `${base} (${parts.join(', ')})` : base;
}

export function getAutoLeaveDeductions(
  preset: LeavePresetOption,
  daysRaw: string,
): { vlDeduction: string; slDeduction: string } {
  const trimmed = daysRaw.trim();
  const parsed = trimmed === '' ? 0 : Number(trimmed);
  const daysValue = Number.isFinite(parsed) && parsed > 0 ? String(parsed) : '0';

  if (preset.deductFrom === 'vl') {
    return { vlDeduction: daysValue, slDeduction: '0' };
  }
  if (preset.deductFrom === 'sl') {
    return { vlDeduction: '0', slDeduction: daysValue };
  }
  return { vlDeduction: '0', slDeduction: '0' };
}
