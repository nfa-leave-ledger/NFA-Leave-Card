import {
  PERFECT_ATTENDANCE_MONTHS,
  type AttendanceRow,
  type ColumnFilterState,
  type ColumnSortState,
  type PerfectAttendanceRow,
  type SheetRowColor,
  type StatementRow,
} from '../types/workbook';

export const MINUTES_PER_WORKDAY = 480;
export const DEFAULT_CONSTANT_FACTOR = 0.0481927;
export const BLANK_FILTER_LABEL = '(Blanks)';

export const MONTH_NAMES = [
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

export const MONTH_SHORT_LABELS = [
  'JAN',
  'FEB',
  'MAR',
  'APR',
  'MAY',
  'JUN',
  'JUL',
  'AUG',
  'SEP',
  'OCT',
  'NOV',
  'DEC',
] as const;

export const WEEKDAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

export const SHEET_COLOR_OPTIONS: readonly {
  key: SheetRowColor;
  label: string;
  swatchClass: string;
  bgClass: string;
  hex: string;
}[] = [
  { key: '', label: 'No Fill', swatchClass: 'bg-white border-slate-300', bgClass: '', hex: '#FFFFFF' },
  {
    key: 'peach',
    label: 'Staffhouse / Peach',
    swatchClass: 'bg-[#FCE4D6] border-orange-300',
    bgClass: 'bg-[#FCE4D6]',
    hex: '#FCE4D6',
  },
  {
    key: 'yellow',
    label: 'Yellow',
    swatchClass: 'bg-[#FEF08A] border-amber-300',
    bgClass: 'bg-[#FEF08A]',
    hex: '#FEF08A',
  },
  {
    key: 'green',
    label: 'Green',
    swatchClass: 'bg-[#E2EFDA] border-emerald-300',
    bgClass: 'bg-[#E2EFDA]',
    hex: '#E2EFDA',
  },
  {
    key: 'blue',
    label: 'Blue',
    swatchClass: 'bg-[#DDEBF7] border-sky-300',
    bgClass: 'bg-[#DDEBF7]',
    hex: '#DDEBF7',
  },
  {
    key: 'pink',
    label: 'Pink',
    swatchClass: 'bg-[#FCE4EC] border-rose-300',
    bgClass: 'bg-[#FCE4EC]',
    hex: '#FCE4EC',
  },
];

const COLOR_SORT_ORDER: Record<SheetRowColor, number> = {
  peach: 1,
  yellow: 2,
  green: 3,
  blue: 4,
  pink: 5,
  '': 99,
};

export function getRowColorBgClass(color: SheetRowColor | undefined): string {
  if (!color) return '';
  return SHEET_COLOR_OPTIONS.find((opt) => opt.key === color)?.bgClass ?? '';
}

export function getRowColorHex(color: SheetRowColor | undefined): string {
  if (!color) return '#FFFFFF';
  return SHEET_COLOR_OPTIONS.find((opt) => opt.key === color)?.hex ?? '#FFFFFF';
}

export function roundTo(value: number, decimals: number): number {
  if (!Number.isFinite(value)) return 0;
  const factor = 10 ** decimals;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

export function parseNumericText(raw: string | number | null | undefined): number {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : 0;
  if (typeof raw !== 'string') return 0;
  const cleaned = raw.replace(/,/g, '').trim();
  if (!cleaned) return 0;
  const parsed = Number.parseFloat(cleaned);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function parseNullableNumericText(raw: string | number | null | undefined): number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  const cleaned = raw.replace(/,/g, '').trim();
  if (!cleaned) return null;
  const parsed = Number.parseFloat(cleaned);
  return Number.isFinite(parsed) ? parsed : null;
}

export function formatFixed3(value: number): string {
  return roundTo(value, 3).toFixed(3);
}

export function formatFixed2(value: number): string {
  return roundTo(value, 2).toFixed(2);
}

export function formatCurrency(value: number): string {
  return roundTo(value, 2).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function formatCompactDecimal(value: number | null, maxDecimals = 4): string {
  if (value === null || !Number.isFinite(value)) return '';
  const rounded = roundTo(value, maxDecimals);
  return String(rounded);
}

export interface ComputedAttendanceRow {
  totalMinutes: number;
  minutesEquiv: number;
  utilSl: number;
  utilVl: number;
  endSl: number;
  endVl: number;
  tardiCount: number;
  utCount: number;
  poCount: number;
  remarksLines: string[];
  remarksText: string;
}

export function computeAttendanceRow(row: AttendanceRow): ComputedAttendanceRow {
  let slLeave = row.extraUtilSl ?? 0;
  let vlLeave = row.extraUtilVl ?? 0;
  for (const item of row.leaves) {
    slLeave += parseNumericText(item.sl);
    vlLeave += parseNumericText(item.vl);
  }

  let totalMinutes = 0;
  let tardiCount = 0;
  let utCount = 0;
  let poCount = 0;

  for (const item of row.tardies) {
    const mins = parseNumericText(item.minutes);
    const hasEntry = Boolean(item.dates.trim() || item.minutes.trim() || item.others.trim());
    if (!hasEntry) continue;
    totalMinutes += mins;
    const tag = item.others.trim().toUpperCase();
    if (tag === 'PO' || tag.includes('PASS')) {
      poCount += 1;
    } else if (tag === 'UT' || tag.includes('UNDER')) {
      utCount += 1;
    } else if (mins > 0) {
      tardiCount += 1;
    }
  }

  const minutesEquiv = totalMinutes > 0 ? roundTo(totalMinutes / MINUTES_PER_WORKDAY, 3) : 0;
  const utilSl = roundTo(slLeave, 3);
  const utilVl = roundTo(vlLeave + minutesEquiv, 3);
  const endSl = roundTo(row.begSl - utilSl + row.earnedSl, 3);
  const endVl = roundTo(row.begVl - utilVl + row.earnedVl, 3);

  let remarksLines: string[];
  if (row.remarksOverride && row.remarksOverride.trim()) {
    remarksLines = row.remarksOverride
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
  } else {
    remarksLines = [];
    if (tardiCount > 0) remarksLines.push(`${tardiCount}x Tardi`);
    if (utCount > 0) remarksLines.push(`${utCount}x UT`);
    if (remarksLines.length === 0) remarksLines.push('Congrats');
  }

  return {
    totalMinutes,
    minutesEquiv,
    utilSl,
    utilVl,
    endSl,
    endVl,
    tardiCount,
    utCount,
    poCount,
    remarksLines,
    remarksText: remarksLines.join(' / '),
  };
}

export function computeAbsenteeismRate(
  daysAbsent: number,
  totalManpower: number,
  workingDays: number,
): { ratio: number; percent: number } {
  const denom = totalManpower * workingDays;
  if (!Number.isFinite(denom) || denom <= 0 || !Number.isFinite(daysAbsent) || daysAbsent < 0) {
    return { ratio: 0, percent: 0 };
  }
  const ratio = daysAbsent / denom;
  return {
    ratio: roundTo(ratio, 3),
    percent: roundTo(ratio * 100, 3),
  };
}

export interface ComputedStatementRow {
  varianceSl: number;
  varianceVl: number;
  total: number;
  amount: number;
}

export function computeStatementRow(row: StatementRow): ComputedStatementRow & { amountRaw: number } {
  const curSl = row.slCurrent ?? 0;
  const curVl = row.vlCurrent ?? 0;
  const prevSl = row.slPrevious ?? 0;
  const prevVl = row.vlPrevious ?? 0;
  const varianceSlRaw = curSl - prevSl;
  const varianceVlRaw = curVl - prevVl;
  const totalRaw = varianceSlRaw + varianceVlRaw;
  const factor = Number.isFinite(row.constantFactor) ? row.constantFactor : DEFAULT_CONSTANT_FACTOR;
  const amountRaw = row.basicSalary * totalRaw * factor;
  const amount = roundTo(amountRaw, 2);

  return {
    varianceSl: roundTo(varianceSlRaw, 2),
    varianceVl: roundTo(varianceVlRaw, 2),
    total: roundTo(totalRaw, 2),
    amount,
    amountRaw,
  };
}

export function computeStatementTotals(rows: StatementRow[]): {
  totalSalary: number;
  totalAmount: number;
} {
  let totalSalary = 0;
  let totalAmount = 0;
  for (const row of rows) {
    totalSalary += Number.isFinite(row.basicSalary) ? row.basicSalary : 0;
    totalAmount += computeStatementRow(row).amountRaw;
  }
  return {
    totalSalary: roundTo(totalSalary, 2),
    totalAmount: roundTo(totalAmount, 2),
  };
}

export interface AnnualBalanceEntitlements {
  flEntitlement: number;
  spclEntitlement: number;
  wlEntitlement: number;
  soloParentEntitlement: number;
}

export const DEFAULT_ANNUAL_ENTITLEMENTS: AnnualBalanceEntitlements = {
  flEntitlement: 5,
  spclEntitlement: 3,
  wlEntitlement: 5,
  soloParentEntitlement: 7,
};

export interface ComputedAnnualBalanceRow {
  availedFl: number;
  availedSpcl: number;
  availedWl: number;
  remFl: number;
  remSpcl: number;
  remWl: number;
  totalRemaining: number;
}

export function isAnnualBalancesSheet(sheet: {
  sheetType: string;
  meta?: object | null;
}): boolean {
  return (
    sheet.sheetType === 'balances' &&
    Boolean(sheet.meta && 'variant' in sheet.meta && (sheet.meta as { variant?: string }).variant === 'annual_2026')
  );
}

export function computeAnnualBalanceRow(
  row: { availedFl?: string; availedSpcl?: string; availedWl?: string },
  meta?: { flEntitlement?: number; spclEntitlement?: number; wlEntitlement?: number } | null,
): ComputedAnnualBalanceRow {
  const flMax = Number.isFinite(meta?.flEntitlement)
    ? Number(meta?.flEntitlement)
    : DEFAULT_ANNUAL_ENTITLEMENTS.flEntitlement;
  const spclMax = Number.isFinite(meta?.spclEntitlement)
    ? Number(meta?.spclEntitlement)
    : DEFAULT_ANNUAL_ENTITLEMENTS.spclEntitlement;
  const wlMax = Number.isFinite(meta?.wlEntitlement)
    ? Number(meta?.wlEntitlement)
    : DEFAULT_ANNUAL_ENTITLEMENTS.wlEntitlement;

  const availedFl = parseNumericText(row.availedFl);
  const availedSpcl = parseNumericText(row.availedSpcl);
  const availedWl = parseNumericText(row.availedWl);

  const remFl = roundTo(flMax - availedFl, 3);
  const remSpcl = roundTo(spclMax - availedSpcl, 3);
  const remWl = roundTo(wlMax - availedWl, 3);
  const totalRemaining = roundTo(remFl + remSpcl + remWl, 3);

  return {
    availedFl,
    availedSpcl,
    availedWl,
    remFl,
    remSpcl,
    remWl,
    totalRemaining,
  };
}

export function computeSoloParentRow(
  row: { availed: number | string },
  entitlement = DEFAULT_ANNUAL_ENTITLEMENTS.soloParentEntitlement,
): { availed: number; remaining: number } {
  const availed = parseNumericText(row.availed);
  const max = Number.isFinite(entitlement)
    ? entitlement
    : DEFAULT_ANNUAL_ENTITLEMENTS.soloParentEntitlement;
  return {
    availed,
    remaining: roundTo(max - availed, 3),
  };
}

export function countPerfectMonths(row: PerfectAttendanceRow): number {
  let total = 0;
  for (const key of PERFECT_ATTENDANCE_MONTHS) {
    if (row.months[key]) total += 1;
  }
  return total;
}

export interface PerfectAttendanceRecapItem {
  rank: number;
  rowId: string;
  name: string;
  total: number;
  tier: 'top3' | 'next2';
  isFirstInRank: boolean;
  rankSpan: number;
}

export function computePerfectAttendanceRecap(
  rows: PerfectAttendanceRow[],
  maxRank = 5,
): PerfectAttendanceRecapItem[] {
  const scored = rows
    .map((row) => ({ rowId: row.id, name: row.name, total: countPerfectMonths(row) }))
    .filter((item) => item.total > 0)
    .sort((a, b) => {
      if (b.total !== a.total) return b.total - a.total;
      return a.name.localeCompare(b.name);
    });

  const groups: { rank: number; total: number; items: typeof scored }[] = [];
  let rank = 0;
  for (const item of scored) {
    const last = groups[groups.length - 1];
    if (last && last.total === item.total) {
      last.items.push(item);
    } else {
      rank += 1;
      if (rank > maxRank) break;
      groups.push({ rank, total: item.total, items: [item] });
    }
  }

  const recap: PerfectAttendanceRecapItem[] = [];
  for (const group of groups) {
    const tier: 'top3' | 'next2' = group.rank <= 3 ? 'top3' : 'next2';
    group.items.forEach((item, index) => {
      recap.push({
        rank: group.rank,
        rowId: item.rowId,
        name: item.name,
        total: item.total,
        tier,
        isFirstInRank: index === 0,
        rankSpan: group.items.length,
      });
    });
  }
  return recap;
}

export interface ParsedSheetDate {
  year: number;
  /** 1-12 */
  month: number;
  /** 1-31 */
  day: number;
  /** 0=Sun .. 6=Sat */
  weekday: number;
  iso: string;
  timestamp: number;
  display: string;
}

/**
 * Parses DD/MM/YYYY (used on NFA Tentative Leave Schedule) or YYYY-MM-DD (native date input).
 */
export function parseSheetDate(raw: string | null | undefined): ParsedSheetDate | null {
  const text = (raw ?? '').trim();
  if (!text) return null;

  let day = 0;
  let month = 0;
  let year = 0;

  const dmy = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text);
  if (dmy) {
    day = Number.parseInt(dmy[1], 10);
    month = Number.parseInt(dmy[2], 10);
    year = Number.parseInt(dmy[3], 10);
  } else {
    const ymd = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(text);
    if (!ymd) return null;
    year = Number.parseInt(ymd[1], 10);
    month = Number.parseInt(ymd[2], 10);
    day = Number.parseInt(ymd[3], 10);
  }

  if (month < 1 || month > 12 || day < 1 || day > 31 || year < 1900 || year > 2200) {
    return null;
  }

  const dt = new Date(Date.UTC(year, month - 1, day));
  if (dt.getUTCFullYear() !== year || dt.getUTCMonth() !== month - 1 || dt.getUTCDate() !== day) {
    return null;
  }

  const dd = String(day).padStart(2, '0');
  const mm = String(month).padStart(2, '0');
  return {
    year,
    month,
    day,
    weekday: dt.getUTCDay(),
    iso: `${year}-${mm}-${dd}`,
    timestamp: dt.getTime(),
    display: `${dd}/${mm}/${year}`,
  };
}

export function normalizeSheetDateInput(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const parsed = parseSheetDate(trimmed);
  return parsed ? parsed.display : trimmed;
}

export interface DateTreeDayNode {
  rawValue: string;
  iso: string;
  day: number;
  count: number;
}

export interface DateTreeMonthNode {
  month: number;
  label: string;
  count: number;
  values: string[];
  days: DateTreeDayNode[];
}

export interface DateTreeYearNode {
  year: number;
  count: number;
  values: string[];
  months: DateTreeMonthNode[];
}

export interface ColumnDateTree {
  years: DateTreeYearNode[];
  unparsed: { value: string; count: number }[];
  totalCount: number;
}

export function buildDateFilterTree(rawValues: string[]): ColumnDateTree {
  const yearMap = new Map<
    number,
    Map<number, Map<string, { day: number; iso: string; rawValue: string; count: number }>>
  >();
  const unparsedMap = new Map<string, number>();

  for (const raw of rawValues) {
    const trimmed = raw.trim();
    const parsed = parseSheetDate(trimmed);
    if (!parsed) {
      unparsedMap.set(trimmed, (unparsedMap.get(trimmed) ?? 0) + 1);
      continue;
    }
    if (!yearMap.has(parsed.year)) yearMap.set(parsed.year, new Map());
    const mMap = yearMap.get(parsed.year)!;
    if (!mMap.has(parsed.month)) mMap.set(parsed.month, new Map());
    const dMap = mMap.get(parsed.month)!;
    const existing = dMap.get(trimmed);
    if (existing) {
      existing.count += 1;
    } else {
      dMap.set(trimmed, {
        day: parsed.day,
        iso: parsed.iso,
        rawValue: trimmed,
        count: 1,
      });
    }
  }

  const years: DateTreeYearNode[] = Array.from(yearMap.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([year, mMap]) => {
      const months: DateTreeMonthNode[] = Array.from(mMap.entries())
        .sort((a, b) => a[0] - b[0])
        .map(([month, dMap]) => {
          const days = Array.from(dMap.values()).sort((a, b) => a.day - b.day);
          const count = days.reduce((sum, d) => sum + d.count, 0);
          return {
            month,
            label: MONTH_NAMES[month - 1],
            count,
            values: days.map((d) => d.rawValue),
            days,
          };
        });
      const count = months.reduce((sum, m) => sum + m.count, 0);
      return {
        year,
        count,
        values: months.flatMap((m) => m.values),
        months,
      };
    });

  const unparsed = Array.from(unparsedMap.entries())
    .map(([value, count]) => ({ value, count }))
    .sort((a, b) => a.value.localeCompare(b.value));

  return {
    years,
    unparsed,
    totalCount: rawValues.length,
  };
}

export function isColumnFilterActive(filter: ColumnFilterState | undefined): boolean {
  if (!filter) return false;
  if (filter.selectedValues !== undefined) return true;
  if (filter.selectedColors !== undefined) return true;
  if (filter.selectedWeekdays !== undefined && filter.selectedWeekdays.length < 7) return true;
  if (filter.textRule) return true;
  if (filter.dateRule) return true;
  return false;
}

export function matchesColumnFilter(
  rawValue: string,
  color: SheetRowColor,
  filter: ColumnFilterState | undefined,
): boolean {
  if (!filter) return true;
  const trimmed = rawValue.trim();

  if (filter.selectedValues !== undefined) {
    if (!filter.selectedValues.includes(trimmed)) {
      return false;
    }
  }

  if (filter.selectedColors !== undefined) {
    if (!filter.selectedColors.includes(color)) {
      return false;
    }
  }

  if (filter.selectedWeekdays !== undefined) {
    const parsed = parseSheetDate(trimmed);
    if (!parsed || !filter.selectedWeekdays.includes(parsed.weekday)) {
      return false;
    }
  }

  if (filter.textRule) {
    const needle = filter.textRule.value.trim().toLowerCase();
    const hay = trimmed.toLowerCase();
    switch (filter.textRule.operator) {
      case 'blank':
        if (trimmed !== '') return false;
        break;
      case 'not_blank':
        if (trimmed === '') return false;
        break;
      case 'contains':
        if (needle && !hay.includes(needle)) return false;
        break;
      case 'not_contains':
        if (needle && hay.includes(needle)) return false;
        break;
      case 'equals':
        if (hay !== needle) return false;
        break;
      case 'starts_with':
        if (needle && !hay.startsWith(needle)) return false;
        break;
      case 'ends_with':
        if (needle && !hay.endsWith(needle)) return false;
        break;
    }
  }

  if (filter.dateRule) {
    const rule = filter.dateRule;
    const parsed = parseSheetDate(trimmed);
    switch (rule.operator) {
      case 'blank':
        if (trimmed !== '') return false;
        break;
      case 'not_blank':
        if (trimmed === '') return false;
        break;
      case 'in_month': {
        const targetMonth = Number.parseInt(rule.value, 10);
        if (!parsed || parsed.month !== targetMonth) return false;
        break;
      }
      case 'equals': {
        const target = parseSheetDate(rule.value);
        if (target && (!parsed || parsed.iso !== target.iso)) return false;
        break;
      }
      case 'before': {
        const target = parseSheetDate(rule.value);
        if (target && (!parsed || parsed.timestamp >= target.timestamp)) return false;
        break;
      }
      case 'after': {
        const target = parseSheetDate(rule.value);
        if (target && (!parsed || parsed.timestamp <= target.timestamp)) return false;
        break;
      }
      case 'between': {
        const start = parseSheetDate(rule.value);
        const end = parseSheetDate(rule.valueTo ?? '');
        if (!parsed) return false;
        if (start && parsed.timestamp < start.timestamp) return false;
        if (end && parsed.timestamp > end.timestamp) return false;
        break;
      }
    }
  }

  return true;
}

export type FilterColumnKind = 'text' | 'number' | 'date';

export function applySheetFiltersAndSort<TRow>(params: {
  rows: TRow[];
  filters: Record<string, ColumnFilterState>;
  sort: ColumnSortState | null;
  getCellValue: (row: TRow, columnKey: string) => string;
  getCellColor: (row: TRow, columnKey: string) => SheetRowColor;
  getColumnKind: (columnKey: string) => FilterColumnKind;
  ignoreColumnKey?: string;
}): TRow[] {
  const { rows, filters, sort, getCellValue, getCellColor, getColumnKind, ignoreColumnKey } = params;

  const activeEntries = Object.entries(filters).filter(
    ([key, f]) => key !== ignoreColumnKey && isColumnFilterActive(f),
  );

  const filtered =
    activeEntries.length === 0
      ? [...rows]
      : rows.filter((row) =>
          activeEntries.every(([key, filter]) =>
            matchesColumnFilter(getCellValue(row, key), getCellColor(row, key), filter),
          ),
        );

  if (!sort || !sort.direction || ignoreColumnKey) {
    return filtered;
  }

  const { columnKey, direction } = sort;
  const kind = getColumnKind(columnKey);

  return filtered.sort((a, b) => {
    if (direction === 'color') {
      const ca = COLOR_SORT_ORDER[getCellColor(a, columnKey)] ?? 99;
      const cb = COLOR_SORT_ORDER[getCellColor(b, columnKey)] ?? 99;
      if (ca !== cb) return ca - cb;
      return getCellValue(a, columnKey).localeCompare(getCellValue(b, columnKey), undefined, {
        numeric: true,
        sensitivity: 'base',
      });
    }

    const va = getCellValue(a, columnKey).trim();
    const vb = getCellValue(b, columnKey).trim();
    const aBlank = va === '';
    const bBlank = vb === '';
    if (aBlank && bBlank) return 0;
    if (aBlank) return 1;
    if (bBlank) return -1;

    let cmp = 0;
    if (kind === 'number') {
      cmp = parseNumericText(va) - parseNumericText(vb);
    } else if (kind === 'date') {
      const da = parseSheetDate(va);
      const db = parseSheetDate(vb);
      if (da && db) {
        cmp = da.timestamp - db.timestamp;
      } else if (da) {
        cmp = -1;
      } else if (db) {
        cmp = 1;
      } else {
        cmp = va.localeCompare(vb);
      }
    } else {
      cmp = va.localeCompare(vb, undefined, { numeric: true, sensitivity: 'base' });
    }

    return direction === 'asc' ? cmp : -cmp;
  });
}

export function createWorkbookRowId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}
