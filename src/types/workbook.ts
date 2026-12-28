export type WorkbookSheetType =
  | 'attendance'
  | 'balances'
  | 'statement'
  | 'perfect_attendance'
  | 'leave_schedule'
  | 'custom';

export interface WorkbookSignatory {
  role: string;
  name: string;
  title: string;
}

export type SheetRowColor = '' | 'peach' | 'yellow' | 'green' | 'blue' | 'pink';

export interface AttendanceLeaveItem {
  dates: string;
  sl: string;
  vl: string;
  others: string;
}

export interface AttendanceTardyItem {
  dates: string;
  minutes: string;
  others: string;
}

export interface AttendanceRow {
  id: string;
  empNo: number;
  name: string;
  leaves: AttendanceLeaveItem[];
  woPay: string;
  tardies: AttendanceTardyItem[];
  leaveWoPay: string;
  begSl: number;
  begVl: number;
  /** Optional explicit VL deduction override when leave rows omit a numeric VL cell (e.g. FL VL #2-3). */
  extraUtilSl?: number;
  extraUtilVl?: number;
  earnedSl: number;
  earnedVl: number;
  /** Optional manual remarks override; when empty, remarks are auto-computed from tardiness/UT rows. */
  remarksOverride?: string;
  color?: SheetRowColor;
}

export interface AttendanceMeta {
  daysAbsent: number;
  totalManpower: number;
  workingDays: number;
  monThuIn: string;
  monThuOut: string;
  friIn: string;
  friOut: string;
  extraPages?: SheetExtraPage[];
  yearlySnapshots?: Record<string, SheetYearSnapshot>;
}

export interface SoloParentBalanceRow {
  id: string;
  name: string;
  availed: number | string;
}

export interface BalanceRow {
  id: string;
  empNo: number;
  name: string;
  sl: number;
  vl: number;
  remarks: string;
  color?: SheetRowColor;
  cellColors?: Record<string, SheetRowColor>;
  // Optional fields for the annual FL / SPCL / WL Leave Balances tracker
  novFl?: string;
  novSpcl?: string;
  novWl?: string;
  decFl?: string;
  decSpcl?: string;
  decWl?: string;
  availedFl?: string;
  availedSpcl?: string;
  availedWl?: string;
  office?: string;
}

export interface BalanceMeta {
  asOfLabel?: string;
  variant?: 'standard' | 'annual_2026';
  year?: string;
  flEntitlement?: number;
  spclEntitlement?: number;
  wlEntitlement?: number;
  soloParentEntitlement?: number;
  soloParentRows?: SoloParentBalanceRow[];
  extraPages?: SheetExtraPage[];
  yearlySnapshots?: Record<string, SheetYearSnapshot>;
}

export interface StatementRow {
  id: string;
  empNo: number;
  name: string;
  basicSalary: number;
  slCurrent: number | null;
  vlCurrent: number | null;
  slPrevious: number | null;
  vlPrevious: number | null;
  constantFactor: number;
  color?: SheetRowColor;
}

export interface StatementMeta {
  salaryAsOf: string;
  currentBalanceAsOf: string;
  previousBalanceAsOf: string;
  defaultConstantFactor: number;
  statementYear?: number;
  extraPages?: SheetExtraPage[];
  yearlySnapshots?: Record<string, SheetYearSnapshot>;
}

export const PERFECT_ATTENDANCE_MONTHS = [
  'jan',
  'feb',
  'mar',
  'apr',
  'may',
  'jun',
  'jul',
  'aug',
  'sep',
  'oct',
  'nov',
  'dec',
] as const;

export type MonthKey = (typeof PERFECT_ATTENDANCE_MONTHS)[number];

export interface PerfectAttendanceRow {
  id: string;
  no: number;
  name: string;
  months: Record<MonthKey, boolean>;
  /** Highlight legend: 'peach' = stayed at NFA Staffhouse, 'yellow' = had SL but no tardy/undertime */
  color?: SheetRowColor;
}

export interface PerfectAttendanceMeta {
  year: string;
  peachLegend: string;
  yellowLegend: string;
  extraPages?: SheetExtraPage[];
  yearlySnapshots?: Record<string, SheetYearSnapshot>;
}

export interface LeaveScheduleRow {
  id: string;
  no: number;
  name: string;
  fl1: string;
  fl2: string;
  fl3: string;
  fl4: string;
  fl5: string;
  spcl1: string;
  spcl2: string;
  spcl3: string;
  color?: SheetRowColor;
  cellColors?: Record<string, SheetRowColor>;
}

export interface LeaveScheduleMeta {
  year: string;
  extraPages?: SheetExtraPage[];
  yearlySnapshots?: Record<string, SheetYearSnapshot>;
}

export type ScheduleDateField =
  | 'fl1'
  | 'fl2'
  | 'fl3'
  | 'fl4'
  | 'fl5'
  | 'spcl1'
  | 'spcl2'
  | 'spcl3';

export type CustomColumnKind = 'text' | 'number' | 'date';

export interface CustomSheetColumn {
  key: string;
  label: string;
  kind: CustomColumnKind;
}

export interface CustomSheetRow {
  id: string;
  no: number;
  cells: Record<string, string>;
  color?: SheetRowColor;
  cellColors?: Record<string, SheetRowColor>;
}

export interface SheetExtraPage {
  pageId: string;
  label: string;
  title: string;
  subtitle: string;
  columns: CustomSheetColumn[];
  rows: CustomSheetRow[];
}

export interface SheetMonthSnapshot {
  month: number;
  title?: string;
  subtitle: string;
  rows: WorkbookRow[];
  metaOverrides?: Record<string, unknown>;
  extraPages?: SheetExtraPage[];
}

export interface SheetYearSnapshot {
  year: number;
  title?: string;
  subtitle: string;
  rows: WorkbookRow[];
  metaOverrides?: Record<string, unknown>;
  extraPages?: SheetExtraPage[];
  monthlySnapshots?: Record<string, SheetMonthSnapshot>;
}

export interface CustomSheetMeta {
  columns: CustomSheetColumn[];
  extraPages?: SheetExtraPage[];
  yearlySnapshots?: Record<string, SheetYearSnapshot>;
}

export interface BaseWorkbookSheet<TType extends WorkbookSheetType, TRow, TMeta> {
  sheetId: string;
  sheetType: TType;
  tabLabel: string;
  title: string;
  subtitle: string;
  officeName: string;
  officeAddress: string;
  rows: TRow[];
  meta: TMeta;
  signatories: WorkbookSignatory[];
  footerNotes: string[];
  updatedAt?: string;
}

export type AttendanceSheet = BaseWorkbookSheet<'attendance', AttendanceRow, AttendanceMeta>;
export type BalanceSheet = BaseWorkbookSheet<'balances', BalanceRow, BalanceMeta>;
export type StatementSheet = BaseWorkbookSheet<'statement', StatementRow, StatementMeta>;
export type PerfectAttendanceSheet = BaseWorkbookSheet<
  'perfect_attendance',
  PerfectAttendanceRow,
  PerfectAttendanceMeta
>;
export type LeaveScheduleSheet = BaseWorkbookSheet<
  'leave_schedule',
  LeaveScheduleRow,
  LeaveScheduleMeta
>;
export type CustomSheet = BaseWorkbookSheet<'custom', CustomSheetRow, CustomSheetMeta>;

export type WorkbookRow =
  | AttendanceRow
  | BalanceRow
  | StatementRow
  | PerfectAttendanceRow
  | LeaveScheduleRow
  | CustomSheetRow;

export type WorkbookSheet =
  | AttendanceSheet
  | BalanceSheet
  | StatementSheet
  | PerfectAttendanceSheet
  | LeaveScheduleSheet
  | CustomSheet;

export type SortDirection = 'asc' | 'desc' | 'color' | null;

export interface ColumnSortState {
  columnKey: string;
  direction: SortDirection;
}

export type TextFilterOperator =
  | 'contains'
  | 'not_contains'
  | 'equals'
  | 'starts_with'
  | 'ends_with'
  | 'blank'
  | 'not_blank';

export type DateFilterOperator =
  | 'equals'
  | 'before'
  | 'after'
  | 'between'
  | 'in_month'
  | 'blank'
  | 'not_blank';

export interface TextFilterRule {
  operator: TextFilterOperator;
  value: string;
}

export interface DateFilterRule {
  operator: DateFilterOperator;
  /** YYYY-MM-DD for equals/before/after/between, or 1-12 for in_month */
  value: string;
  valueTo?: string;
}

export interface ColumnFilterState {
  /** When defined, only rows whose display/raw string is in this set pass (empty set hides all). */
  selectedValues?: string[];
  /** When defined, only rows whose cell/row color is in this set pass. */
  selectedColors?: SheetRowColor[];
  /** Optional weekday-only filter for date columns (1=Mon..5=Fri, 0=Sun, 6=Sat). */
  selectedWeekdays?: number[];
  textRule?: TextFilterRule | null;
  dateRule?: DateFilterRule | null;
}
