import type {
  ComputedLeaveRow,
  Employee,
  EmployeeFormInput,
  EntryFormInput,
  LeaveBalanceSummary,
  LeaveEntry,
} from '../types/leave';

export const STANDARD_DAILY_CREDIT = 1.25;

export function roundLeave(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 1000) / 1000;
}

export function parseLeaveInput(raw: string | number): number {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? roundLeave(raw) : 0;
  }
  const trimmed = raw.trim();
  if (!trimmed) return 0;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? roundLeave(parsed) : 0;
}

export function parseSignedLeaveBalance(raw: string | undefined): number | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^[-–—]+$/.test(trimmed) || /^[-–—]\s*0(?:\.0+)?\s*[-–—]$/.test(trimmed)) {
    return 0;
  }
  let negative = false;
  let candidate = trimmed;
  const parenMatch = candidate.match(/^\(\s*([^()]+?)\s*\)$/);
  if (parenMatch) {
    negative = true;
    candidate = parenMatch[1];
  }
  candidate = candidate.replace(/,/g, '').replace(/\s+/g, '');
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(candidate)) {
    return null;
  }
  const parsed = Number(candidate);
  if (!Number.isFinite(parsed)) return null;
  const signed = negative ? -Math.abs(parsed) : parsed;
  const rounded = roundLeave(signed);
  return Object.is(rounded, -0) ? 0 : rounded;
}

export function previewNextBalance(
  previousBalance: number,
  earned: number,
  deduction: number,
): number {
  return roundLeave(previousBalance + earned - deduction);
}

export function computeLeaveLedger(
  initialVlBalance: number,
  initialSlBalance: number,
  entries: LeaveEntry[],
): ComputedLeaveRow[] {
  let runningVl = roundLeave(initialVlBalance);
  let runningSl = roundLeave(initialSlBalance);

  return entries.map((entry) => {
    const vlPreviousBalance = runningVl;
    const slPreviousBalance = runningSl;

    const vlEarned = roundLeave(entry.vl.earned);
    const vlDeduction = roundLeave(entry.vl.deduction);
    const slEarned = roundLeave(entry.sl.earned);
    const slDeduction = roundLeave(entry.sl.deduction);

    const rowKind = entry.rowKind ?? 'entry';
    if (rowKind === 'brought_forward') {
      const parsedVl = parseSignedLeaveBalance(entry.vlBalanceText);
      const parsedSl = parseSignedLeaveBalance(entry.slBalanceText);
      if (parsedVl !== null) runningVl = parsedVl;
      if (parsedSl !== null) runningSl = parsedSl;
    } else if (rowKind !== 'subtotal' && rowKind !== 'note') {
      runningVl = previewNextBalance(runningVl, vlEarned, vlDeduction);
      runningSl = previewNextBalance(runningSl, slEarned, slDeduction);
      if (entry.isScannedLiteral) {
        const parsedVl = parseSignedLeaveBalance(entry.vlBalanceText);
        const parsedSl = parseSignedLeaveBalance(entry.slBalanceText);
        if (parsedVl !== null) runningVl = parsedVl;
        if (parsedSl !== null) runningSl = parsedSl;
      }
    }

    return {
      ...entry,
      vl: { earned: vlEarned, deduction: vlDeduction },
      sl: { earned: slEarned, deduction: slDeduction },
      vlPreviousBalance,
      slPreviousBalance,
      vlBalance: runningVl,
      slBalance: runningSl,
    };
  });
}

export function summarizeLeaveBalances(
  initialVlBalance: number,
  initialSlBalance: number,
  entries: LeaveEntry[],
): LeaveBalanceSummary {
  const computed = computeLeaveLedger(initialVlBalance, initialSlBalance, entries);

  let totalVlEarned = 0;
  let totalVlDeduction = 0;
  let totalSlEarned = 0;
  let totalSlDeduction = 0;

  for (const row of computed) {
    if (row.rowKind && row.rowKind !== 'entry') continue;
    totalVlEarned = roundLeave(totalVlEarned + row.vl.earned);
    totalVlDeduction = roundLeave(totalVlDeduction + row.vl.deduction);
    totalSlEarned = roundLeave(totalSlEarned + row.sl.earned);
    totalSlDeduction = roundLeave(totalSlDeduction + row.sl.deduction);
  }

  const lastRow = computed[computed.length - 1];

  return {
    vlBalance: lastRow ? lastRow.vlBalance : roundLeave(initialVlBalance),
    slBalance: lastRow ? lastRow.slBalance : roundLeave(initialSlBalance),
    totalVlEarned,
    totalVlDeduction,
    totalSlEarned,
    totalSlDeduction,
  };
}

export interface LeaveCardTotals {
  totalVlEarned: number;
  totalVlDeduction: number;
  endingVlBalance: number;
  totalVlWopay: number;
  totalSlEarned: number;
  totalSlDeduction: number;
  endingSlBalance: number;
  totalSlWopay: number;
  entryCount: number;
}

/**
 * Computes column totals across all leave transaction rows (`entry` kind),
 * excluding brought-forward dividers, subtotals, notes, and year markers so
 * values are never double-counted.
 */
export function summarizeLeaveCardTotals(
  initialVlBalance: number,
  initialSlBalance: number,
  rows: ReadonlyArray<ComputedLeaveRow>,
): LeaveCardTotals {
  let totalVlEarned = 0;
  let totalVlDeduction = 0;
  let totalVlWopay = 0;
  let totalSlEarned = 0;
  let totalSlDeduction = 0;
  let totalSlWopay = 0;
  let entryCount = 0;

  for (const row of rows) {
    if (row.rowKind && row.rowKind !== 'entry') continue;
    entryCount += 1;
    totalVlEarned = roundLeave(totalVlEarned + row.vl.earned);
    totalVlDeduction = roundLeave(totalVlDeduction + row.vl.deduction);
    totalSlEarned = roundLeave(totalSlEarned + row.sl.earned);
    totalSlDeduction = roundLeave(totalSlDeduction + row.sl.deduction);

    const parsedVlWopay = parseSignedLeaveBalance(row.vlWopay);
    if (parsedVlWopay !== null && parsedVlWopay > 0) {
      totalVlWopay = roundLeave(totalVlWopay + parsedVlWopay);
    }
    const parsedSlWopay = parseSignedLeaveBalance(row.slWopay);
    if (parsedSlWopay !== null && parsedSlWopay > 0) {
      totalSlWopay = roundLeave(totalSlWopay + parsedSlWopay);
    }
  }

  const lastRow = rows[rows.length - 1];
  return {
    totalVlEarned,
    totalVlDeduction,
    endingVlBalance: lastRow ? lastRow.vlBalance : roundLeave(initialVlBalance),
    totalVlWopay,
    totalSlEarned,
    totalSlDeduction,
    endingSlBalance: lastRow ? lastRow.slBalance : roundLeave(initialSlBalance),
    totalSlWopay,
    entryCount,
  };
}

export function formatLeaveBalance(value: number): string {
  const rounded = roundLeave(value);
  const scaled = Math.abs(rounded * 100);
  const hasThousandths = Math.abs(scaled - Math.round(scaled)) > 0.0001;
  return rounded.toFixed(hasThousandths ? 3 : 2);
}

export function formatLeaveDelta(value: number): string {
  const rounded = roundLeave(value);
  if (rounded === 0) return '';
  return Number(rounded.toFixed(3)).toString();
}

export interface LeaveRowDisplayValues {
  vlEarned: string;
  vlDeduction: string;
  vlBalance: string;
  vlWopay: string;
  vlRemarks: string;
  slEarned: string;
  slDeduction: string;
  slBalance: string;
  slWopay: string;
  slRemarks: string;
}

export function getLeaveRowDisplayValues(row: ComputedLeaveRow): LeaveRowDisplayValues {
  const isLiteral = Boolean(row.isScannedLiteral);
  return {
    vlEarned: isLiteral
      ? (row.vlEarnedText ?? formatLeaveDelta(row.vl.earned))
      : formatLeaveDelta(row.vl.earned),
    vlDeduction: isLiteral
      ? (row.vlDeductionText ?? formatLeaveDelta(row.vl.deduction))
      : formatLeaveDelta(row.vl.deduction),
    vlBalance: isLiteral ? (row.vlBalanceText ?? '') : formatLeaveBalance(row.vlBalance),
    vlWopay: row.vlWopay ?? '',
    vlRemarks: row.vlRemarks ?? '',
    slEarned: isLiteral
      ? (row.slEarnedText ?? formatLeaveDelta(row.sl.earned))
      : formatLeaveDelta(row.sl.earned),
    slDeduction: isLiteral
      ? (row.slDeductionText ?? formatLeaveDelta(row.sl.deduction))
      : formatLeaveDelta(row.sl.deduction),
    slBalance: isLiteral ? (row.slBalanceText ?? '') : formatLeaveBalance(row.slBalance),
    slWopay: row.slWopay ?? '',
    slRemarks: row.slRemarks ?? '',
  };
}

export function validateEmployeeForm(input: EmployeeFormInput): Record<string, string> {
  const errors: Record<string, string> = {};

  if (!input.name.trim()) {
    errors.name = 'Employee full name is required.';
  }
  const email = (input.employeeEmail ?? '').trim();
  if (email && (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254)) {
    errors.employeeEmail = 'Enter a valid Google email address or leave blank.';
  }
  if (!input.position.trim()) {
    errors.position = 'Position is required.';
  }
  if (!input.employmentStatus.trim()) {
    errors.employmentStatus = 'Employment status is required.';
  }

  const vl = Number(input.initialVlBalance.trim() || '0');
  if (!Number.isFinite(vl) || vl < 0) {
    errors.initialVlBalance = 'Initial Vacation Leave balance must be 0 or greater.';
  }

  const sl = Number(input.initialSlBalance.trim() || '0');
  if (!Number.isFinite(sl) || sl < 0) {
    errors.initialSlBalance = 'Initial Sick Leave balance must be 0 or greater.';
  }

  return errors;
}

export function validateEntryForm(input: EntryFormInput): Record<string, string> {
  const errors: Record<string, string> = {};

  if (!input.period.trim()) {
    errors.period = 'Period is required (e.g., 08/31).';
  }
  if (!input.year.trim()) {
    errors.year = 'Year is required (e.g., 2026).';
  }

  const fields: Array<[keyof EntryFormInput, string]> = [
    ['vlEarned', 'Vacation Leave Earned'],
    ['vlDeduction', 'Vacation Leave Deduction'],
    ['slEarned', 'Sick Leave Earned'],
    ['slDeduction', 'Sick Leave Deduction'],
  ];

  for (const [key, label] of fields) {
    const raw = input[key].trim();
    if (raw !== '') {
      const num = Number(raw);
      if (!Number.isFinite(num) || num < 0) {
        errors[key] = `${label} must be a non-negative number.`;
      }
    }
  }

  return errors;
}

export function sortEmployeesAlphabetically(employees: Employee[]): Employee[] {
  return [...employees].sort((a, b) => {
    const nameCompare = a.name.trim().localeCompare(b.name.trim(), undefined, {
      sensitivity: 'base',
    });
    if (nameCompare !== 0) return nameCompare;

    const cardCompare = a.cardNumber.trim().localeCompare(b.cardNumber.trim(), undefined, {
      numeric: true,
      sensitivity: 'base',
    });
    if (cardCompare !== 0) return cardCompare;

    return a.id.localeCompare(b.id);
  });
}
