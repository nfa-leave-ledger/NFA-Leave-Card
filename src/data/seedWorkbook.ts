import {
  PERFECT_ATTENDANCE_MONTHS,
  type AttendanceSheet,
  type BalanceSheet,
  type CustomSheet,
  type CustomSheetColumn,
  type CustomSheetRow,
  type LeaveScheduleSheet,
  type MonthKey,
  type PerfectAttendanceSheet,
  type SheetRowColor,
  type StatementSheet,
  type WorkbookSheet,
  type WorkbookSheetType,
} from '../types/workbook';
import { DEFAULT_CONSTANT_FACTOR, createWorkbookRowId } from '../utils/workbookEngine';

function makeMonths(active: MonthKey[]): Record<MonthKey, boolean> {
  const set = new Set<MonthKey>(active);
  const record = {} as Record<MonthKey, boolean>;
  for (const key of PERFECT_ATTENDANCE_MONTHS) {
    record[key] = set.has(key);
  }
  return record;
}

export const WORKBOOK_SHEET_IDS = {
  attendance: 'attendance-april-2026',
  annualBalances2026: 'leave-balances-2026',
  balances: 'balances-october-2025',
  statement: 'statement-leave-credits-2023',
  perfectAttendance: 'perfect-attendance-2025',
  leaveSchedule: 'tentative-leave-schedule-2023',
} as const;

export const DEFAULT_WORKBOOK_SHEET_IDS = new Set<string>(Object.values(WORKBOOK_SHEET_IDS));
export const MAX_WORKBOOK_SHEETS = 50;
export const MAX_CUSTOM_COLUMNS = 20;

export const SEED_ATTENDANCE_SHEET: AttendanceSheet = {
  sheetId: WORKBOOK_SHEET_IDS.attendance,
  sheetType: 'attendance',
  tabLabel: 'Attendance & Leave',
  officeName: 'Davao del Norte Branch Office',
  officeAddress: 'Brgy. Magdum, Tagum City',
  title: 'PERSONNEL ATTENDANCE AND LEAVE BALANCE/ TARDINESS & UNDERTIME REPORT',
  subtitle: 'For the Month of APRIL 2026',
  meta: {
    daysAbsent: 2,
    totalManpower: 31,
    workingDays: 18.5,
    monThuIn: '7:00 AM - 8:00 AM',
    monThuOut: '4:00 PM - 5:00 PM',
    friIn: '8:00 AM',
    friOut: '5:00 PM',
  },
  rows: [
    {
      id: 'att-1',
      empNo: 1,
      name: 'AMOYAN, Gladys O.',
      leaves: [
        { dates: 'DDNBO-2026-04-005', sl: '', vl: '10', others: 'REGULAR 10-DAYS LCM' },
        { dates: '4/23-24', sl: '', vl: '', others: 'CTO- 16 HRS' },
      ],
      woPay: '',
      tardies: [],
      leaveWoPay: '',
      begSl: 146.42,
      begVl: 92.996,
      earnedSl: 1.25,
      earnedVl: 1.25,
    },
    {
      id: 'att-2',
      empNo: 2,
      name: 'AMOYAN, Mark Ray E.',
      leaves: [{ dates: '4/30', sl: '', vl: '', others: 'CTO - 8 HRS' }],
      woPay: '',
      tardies: [],
      leaveWoPay: '',
      begSl: 143.003,
      begVl: 21.779,
      earnedSl: 1.25,
      earnedVl: 1.25,
    },
    {
      id: 'att-3',
      empNo: 3,
      name: 'ASEJO, Susana M.',
      leaves: [],
      woPay: '',
      tardies: [
        { dates: '4/6', minutes: '31', others: '' },
        { dates: '4/8', minutes: '2', others: '' },
        { dates: '4/10', minutes: '6', others: '' },
        { dates: '4/15', minutes: '57', others: '' },
        { dates: '4/16', minutes: '14', others: '' },
        { dates: '4/21', minutes: '8', others: '' },
        { dates: '4/27', minutes: '5', others: '' },
        { dates: '4/30', minutes: '14', others: '' },
      ],
      leaveWoPay: '',
      begSl: 210.75,
      begVl: 116.825,
      earnedSl: 1.25,
      earnedVl: 1.25,
    },
    {
      id: 'att-4',
      empNo: 4,
      name: 'BARAN, Fhel Jr. U.',
      leaves: [],
      woPay: '',
      tardies: [],
      leaveWoPay: '',
      begSl: 126.75,
      begVl: 13.229,
      earnedSl: 1.25,
      earnedVl: 1.25,
    },
    {
      id: 'att-5',
      empNo: 5,
      name: 'CALIAO, Ivy Rose C.',
      leaves: [{ dates: 'DDNBO-2026-04-006', sl: '', vl: '10', others: 'REGULAR 10-DAYS LCM' }],
      woPay: '',
      tardies: [{ dates: '4/20', minutes: '2', others: '' }],
      leaveWoPay: '',
      begSl: 233.75,
      begVl: 99.199,
      earnedSl: 1.25,
      earnedVl: 1.25,
    },
    {
      id: 'att-6',
      empNo: 6,
      name: 'CARCOSIA, Senen T.',
      leaves: [{ dates: '4/14-17', sl: '', vl: '4', others: 'FL VL #2-5' }],
      woPay: '',
      tardies: [],
      leaveWoPay: '',
      begSl: 228.25,
      begVl: 71.065,
      earnedSl: 1.25,
      earnedVl: 1.25,
    },
    {
      id: 'att-7',
      empNo: 7,
      name: 'CASAS, Renelle Jeanne D.',
      leaves: [],
      woPay: '',
      tardies: [{ dates: '4/22', minutes: '31', others: 'PO' }],
      leaveWoPay: '',
      begSl: 111.75,
      begVl: 25.642,
      earnedSl: 1.25,
      earnedVl: 1.25,
    },
    {
      id: 'att-8',
      empNo: 8,
      name: 'CASAS, Roland L.',
      leaves: [{ dates: '4/28', sl: '', vl: '', others: 'CTO - 4 HRS' }],
      woPay: '',
      tardies: [
        { dates: '4/6', minutes: '8', others: '' },
        { dates: '4/13', minutes: '2', others: '' },
        { dates: '4/20', minutes: '3', others: '' },
        { dates: '4/22', minutes: '2', others: '' },
        { dates: '4/23', minutes: '2', others: '' },
      ],
      leaveWoPay: '',
      begSl: 144.75,
      begVl: 23.519,
      earnedSl: 1.25,
      earnedVl: 1.25,
    },
    {
      id: 'att-9',
      empNo: 9,
      name: 'CONVICTO, Jesselyn Anne L.',
      leaves: [],
      woPay: '',
      tardies: [],
      leaveWoPay: '',
      begSl: 6.875,
      begVl: 6.869,
      earnedSl: 1.25,
      earnedVl: 1.25,
    },
    {
      id: 'att-10',
      empNo: 10,
      name: 'DAQUIPIL, Joebert S.',
      leaves: [
        { dates: '4/20', sl: '', vl: '1', others: 'FL VL #3' },
        { dates: '4/24', sl: '', vl: '1', others: 'FL VL #4' },
        { dates: '4/30', sl: '', vl: '', others: 'SPCL # 2' },
      ],
      woPay: '',
      tardies: [
        { dates: '4/7', minutes: '13', others: '' },
        { dates: '4/8', minutes: '5', others: '' },
        { dates: '4/14', minutes: '7', others: '' },
        { dates: '4/15', minutes: '1', others: '' },
        { dates: '4/21', minutes: '2', others: '' },
      ],
      leaveWoPay: '',
      begSl: 176.75,
      begVl: 12.821,
      earnedSl: 1.25,
      earnedVl: 1.25,
    },
    {
      id: 'att-11',
      empNo: 11,
      name: 'DARAY, Renil G.',
      leaves: [{ dates: 'DDNBO-2026-03-004', sl: '', vl: '10', others: 'REGULAR 10-DAYS LCM' }],
      woPay: '',
      tardies: [
        { dates: '4/1', minutes: '19', others: '' },
        { dates: '4/7', minutes: '18', others: '' },
        { dates: '4/14', minutes: '20', others: '' },
        { dates: '4/15', minutes: '4', others: '' },
        { dates: '4/22', minutes: '7', others: '' },
        { dates: '4/30', minutes: '16', others: '' },
      ],
      leaveWoPay: '',
      begSl: 69.188,
      begVl: 16.404,
      earnedSl: 1.25,
      earnedVl: 1.25,
    },
    {
      id: 'att-12',
      empNo: 12,
      name: 'DAWAL, Cynthia M.',
      leaves: [{ dates: '4/16', sl: '', vl: '', others: 'CTO - 8 HRS' }],
      woPay: '',
      tardies: [],
      leaveWoPay: '',
      begSl: 134.208,
      begVl: 15.317,
      earnedSl: 1.25,
      earnedVl: 1.25,
    },
    {
      id: 'att-13',
      empNo: 13,
      name: 'DY, Crysyl Jean R.',
      leaves: [
        { dates: '4/20', sl: '', vl: '', others: 'CTO - 8 HRS' },
        { dates: '4/29', sl: '', vl: '', others: 'CTO - 8 HRS' },
      ],
      woPay: '',
      tardies: [],
      leaveWoPay: '',
      begSl: 6.875,
      begVl: 6.823,
      earnedSl: 1.25,
      earnedVl: 1.25,
    },
    {
      id: 'att-14',
      empNo: 14,
      name: 'FUENTES, Ramonito S.',
      leaves: [
        { dates: 'DDNBO-2026-03-007', sl: '', vl: '10', others: 'REGULAR 10-DAYS LCM' },
        { dates: '4/23', sl: '', vl: '1', others: 'FL VL #2' },
      ],
      woPay: '',
      tardies: [],
      leaveWoPay: '',
      begSl: 155.75,
      begVl: 37.608,
      earnedSl: 1.25,
      earnedVl: 1.25,
    },
    {
      id: 'att-15',
      empNo: 15,
      name: 'GUMAPAC, Cristopher R.',
      leaves: [{ dates: '4/16', sl: '', vl: '', others: 'SPCL #1' }],
      woPay: '',
      tardies: [
        { dates: '4/9', minutes: '50', others: '' },
        { dates: '4/15', minutes: '74', others: '' },
        { dates: '4/20', minutes: '30', others: '' },
        { dates: '4/28', minutes: '5', others: '' },
        { dates: '4/30', minutes: '5', others: '' },
      ],
      leaveWoPay: '',
      begSl: 159.75,
      begVl: 16.011,
      earnedSl: 1.25,
      earnedVl: 1.25,
    },
    {
      id: 'att-16',
      empNo: 16,
      name: 'INVENTO, Rogie D.',
      leaves: [{ dates: 'DDNBO-2026-03-008', sl: '', vl: '10', others: 'REGULAR 10-DAYS LCM' }],
      woPay: '',
      tardies: [{ dates: '4/14', minutes: '33', others: '' }],
      leaveWoPay: '',
      begSl: 140.5,
      begVl: 92.369,
      earnedSl: 1.25,
      earnedVl: 1.25,
    },
    {
      id: 'att-17',
      empNo: 17,
      name: 'LAMA, Bryan V.',
      leaves: [],
      woPay: '',
      tardies: [],
      leaveWoPay: '',
      begSl: 145.833,
      begVl: 10.654,
      earnedSl: 1.25,
      earnedVl: 1.25,
    },
    {
      id: 'att-18',
      empNo: 18,
      name: 'LEGASPI, Mary Jane L.',
      leaves: [{ dates: '4/13', sl: '', vl: '', others: 'CTO - 8 HRS' }],
      woPay: '',
      tardies: [],
      leaveWoPay: '',
      begSl: 147.75,
      begVl: 67.446,
      earnedSl: 1.25,
      earnedVl: 1.25,
    },
    {
      id: 'att-19',
      empNo: 19,
      name: 'LOGROÑO, Ma. Loida Fe B.',
      leaves: [{ dates: '4/15-16', sl: '', vl: '', others: 'CTO- 16 HRS' }],
      woPay: '',
      tardies: [],
      leaveWoPay: '',
      begSl: 121.625,
      begVl: 39.329,
      earnedSl: 1.25,
      earnedVl: 1.25,
    },
    {
      id: 'att-20',
      empNo: 20,
      name: 'MANATAD, Anna Deza C.',
      leaves: [{ dates: '4/29-30', sl: '', vl: '2', others: 'FL VL #2-3' }],
      woPay: '',
      tardies: [
        { dates: '4/7', minutes: '39', others: '' },
        { dates: '4/14', minutes: '26', others: 'UT' },
        { dates: '4/22', minutes: '7', others: '' },
      ],
      leaveWoPay: '',
      begSl: 155.5,
      begVl: 7.071,
      earnedSl: 1.25,
      earnedVl: 1.25,
    },
    {
      id: 'att-21',
      empNo: 21,
      name: 'MARZO, Vivien H.',
      leaves: [],
      woPay: '',
      tardies: [{ dates: '4/21', minutes: '11', others: '' }],
      leaveWoPay: '',
      begSl: 193.21,
      begVl: 124.873,
      earnedSl: 1.25,
      earnedVl: 1.25,
    },
    {
      id: 'att-22',
      empNo: 22,
      name: 'MIRAFLOR, Niña Joyce B.',
      leaves: [{ dates: '4/8', sl: '', vl: '', others: 'CTO - 8 HRS' }],
      woPay: '',
      tardies: [{ dates: '4/7', minutes: '100', others: 'PO' }],
      leaveWoPay: '',
      begSl: 127.74,
      begVl: 56.182,
      earnedSl: 1.25,
      earnedVl: 1.25,
    },
    {
      id: 'att-23',
      empNo: 23,
      name: 'ORDISTA, Irene P.',
      leaves: [
        { dates: '4/6', sl: '', vl: '', others: 'CTO - 4 HRS (PM)' },
        { dates: '4/7-8', sl: '', vl: '', others: 'SOLO PARENT #4-5' },
      ],
      woPay: '',
      tardies: [],
      leaveWoPay: '',
      begSl: 291.92,
      begVl: 86.037,
      earnedSl: 1.25,
      earnedVl: 1.25,
    },
    {
      id: 'att-24',
      empNo: 24,
      name: 'POLICIOS, Eden Charity M.',
      leaves: [
        { dates: '4/14', sl: '', vl: '', others: 'CTO - 4 HRS (AM)' },
        { dates: '4/24', sl: '', vl: '1', others: 'FL VL #1' },
      ],
      woPay: '',
      tardies: [],
      leaveWoPay: '',
      begSl: 92.125,
      begVl: 12.759,
      earnedSl: 1.25,
      earnedVl: 1.25,
    },
    {
      id: 'att-25',
      empNo: 25,
      name: 'POSTRANO, Marvin S.',
      leaves: [],
      woPay: '',
      tardies: [
        { dates: '4/7', minutes: '240', others: '' },
        { dates: '4/13', minutes: '1', others: '' },
        { dates: '4/17', minutes: '1', others: '' },
      ],
      leaveWoPay: '',
      begSl: 109.5,
      begVl: 15.098,
      earnedSl: 1.25,
      earnedVl: 1.25,
    },
    {
      id: 'att-26',
      empNo: 26,
      name: 'RIVAS, Diosvel B.',
      leaves: [{ dates: '4/16', sl: '', vl: '', others: 'CTO- 8 HRS' }],
      woPay: '',
      tardies: [],
      leaveWoPay: '',
      begSl: 114.54,
      begVl: 5.096,
      earnedSl: 1.25,
      earnedVl: 1.25,
    },
    {
      id: 'att-27',
      empNo: 27,
      name: 'SANTOS, Michelle T.',
      leaves: [{ dates: '4/10', sl: '', vl: '', others: 'CTO- 8 HRS' }],
      woPay: '',
      tardies: [
        { dates: '4/14', minutes: '81', others: 'PO' },
        { dates: '4/14', minutes: '3', others: '' },
        { dates: '4/15', minutes: '1', others: '' },
      ],
      leaveWoPay: '',
      begSl: 150.23,
      begVl: 36.45,
      earnedSl: 1.25,
      earnedVl: 1.25,
    },
    {
      id: 'att-28',
      empNo: 28,
      name: 'SILAGAN, Roy A.',
      leaves: [{ dates: '4/20', sl: '', vl: '', others: 'WELLNESS LEAVE# 1' }],
      woPay: '',
      tardies: [],
      leaveWoPay: '',
      begSl: 82,
      begVl: 9.027,
      earnedSl: 1.25,
      earnedVl: 1.25,
    },
    {
      id: 'att-29',
      empNo: 29,
      name: 'SOTOMAYOR, Mario N.',
      leaves: [{ dates: '4/16', sl: '', vl: '', others: 'WELLNESS LEAVE# 1' }],
      woPay: '',
      tardies: [
        { dates: '4/14', minutes: '22', others: 'PO' },
        { dates: '4/17', minutes: '26', others: 'PO' },
        { dates: '4/22', minutes: '65', others: 'PO' },
        { dates: '4/21', minutes: '8', others: '' },
      ],
      leaveWoPay: '',
      begSl: 150.75,
      begVl: 9.843,
      earnedSl: 1.25,
      earnedVl: 1.25,
    },
    {
      id: 'att-30',
      empNo: 30,
      name: 'TICON, Jomar S.',
      leaves: [
        { dates: '4/22', sl: '1', vl: '', others: '' },
        { dates: '4/27', sl: '1', vl: '', others: '' },
      ],
      woPay: '',
      tardies: [
        { dates: '4/17', minutes: '71', others: '' },
        { dates: '4/20', minutes: '240', others: '' },
        { dates: '4/21', minutes: '72', others: '' },
        { dates: '4/23', minutes: '243', others: '' },
        { dates: '4/28', minutes: '240', others: '' },
        { dates: '4/30', minutes: '14', others: '' },
      ],
      leaveWoPay: '',
      begSl: 5.71,
      begVl: 3.307,
      earnedSl: 1.25,
      earnedVl: 1.25,
    },
    {
      id: 'att-31',
      empNo: 31,
      name: 'TORTOGO, Orlen L.',
      leaves: [],
      woPay: '',
      tardies: [],
      leaveWoPay: '',
      begSl: 92.313,
      begVl: 15.657,
      earnedSl: 1.25,
      earnedVl: 1.25,
    },
  ],
  signatories: [
    { role: 'Prepared By:', name: 'GLADYS O. AMOYAN', title: 'Administrative Officer II' },
    { role: 'Certified Correct By:', name: 'JANETTE C. DAQUIPIL', title: 'Administrative Officer V' },
    { role: 'Noted By:', name: 'ANDRE BONN M. SUMALPONG', title: 'Branch Manager' },
  ],
  footerNotes: [
    '***Effective April 1, 2026 per Memorandum RXI-RM-2026-C-268 dated March 25, 2026; Memorandum AO-2026-03-228 dated March 23, 2026',
  ],
};

export const SEED_BALANCES_SHEET: BalanceSheet = {
  sheetId: WORKBOOK_SHEET_IDS.balances,
  sheetType: 'balances',
  tabLabel: 'Leave Balances',
  officeName: 'Davao del Norte Branch Office',
  officeAddress: 'Brgy. Magdum, Tagum City',
  title: 'PERSONNEL LEAVE CREDIT BALANCES',
  subtitle: 'as of OCTOBER 2025',
  meta: {
    asOfLabel: 'OCTOBER 2025',
  },
  rows: [
    { id: 'bal-1', empNo: 1, name: 'ASEJO, Susana M.', sl: 205.5, vl: 113.376, remarks: '' },
    { id: 'bal-2', empNo: 2, name: 'CALIAO, Ivy Rose C.', sl: 227.5, vl: 97.172, remarks: '' },
    { id: 'bal-3', empNo: 3, name: 'CARCOSIA, Senen T.', sl: 221.955, vl: 70.194, remarks: '' },
    { id: 'bal-4', empNo: 4, name: 'CASAS, Renelle Jeanne D.', sl: 105.5, vl: 25.22, remarks: '' },
    { id: 'bal-5', empNo: 5, name: 'CASAS, Roland L.', sl: 138.5, vl: 23.0, remarks: '' },
    { id: 'bal-6', empNo: 6, name: 'DARAY, Renil G.', sl: 62.938, vl: 16.464, remarks: '' },
    { id: 'bal-7', empNo: 7, name: 'GUMAPAC, Cristopher R.', sl: 153.5, vl: 25.009, remarks: '' },
    { id: 'bal-8', empNo: 8, name: 'INVENTO, Rogie D.', sl: 134.25, vl: 90.167, remarks: '' },
    { id: 'bal-9', empNo: 9, name: 'LEGASPI, Mary Jane L.', sl: 141.5, vl: 62.33, remarks: '' },
    { id: 'bal-10', empNo: 10, name: 'LOGROÑO, Ma. Loida Fe B.', sl: 115.375, vl: 37.09, remarks: '' },
    { id: 'bal-11', empNo: 11, name: 'MARZO, Vivien H.', sl: 186.96, vl: 120.551, remarks: '' },
    { id: 'bal-12', empNo: 12, name: 'ORDISTA, Irene P.', sl: 285.67, vl: 80.787, remarks: '' },
  ],
  signatories: [],
  footerNotes: [],
};

function makeStatementRow(
  empNo: number,
  name: string,
  basicSalary: number,
  slCurrent: number | null,
  vlCurrent: number | null,
  slPrevious: number | null,
  vlPrevious: number | null,
) {
  return {
    id: `stmt-${empNo}`,
    empNo,
    name,
    basicSalary,
    slCurrent,
    vlCurrent,
    slPrevious,
    vlPrevious,
    constantFactor: DEFAULT_CONSTANT_FACTOR,
  };
}

export const SEED_STATEMENT_SHEET: StatementSheet = {
  sheetId: WORKBOOK_SHEET_IDS.statement,
  sheetType: 'statement',
  tabLabel: 'Statement of Credits',
  officeName: 'Davao Norte Provincial Office',
  officeAddress: 'Brgy. Magdum, Tagum City',
  title: 'STATEMENT OF LEAVE CREDITS AND BALANCES',
  subtitle: 'For the Year 2023',
  meta: {
    salaryAsOf: '12/31/2025',
    currentBalanceAsOf: '12/31/2025',
    previousBalanceAsOf: '12/31/2024',
    defaultConstantFactor: DEFAULT_CONSTANT_FACTOR,
  },
  rows: [
    makeStatementRow(1, 'AMOYAN, Gladys O.', 27000, 142.67, 92.327, 127.67, 89.427),
    makeStatementRow(2, 'AMOYAN, Mark Ray E.', 40005, 139.253, 21.0374, 124.253, 18.088),
    makeStatementRow(3, 'ASEJO, Susana M.', 46725, 208, 115.784, 194, 106.643),
    makeStatementRow(4, 'BARAN, Fhel Jr. U.', 18857, 123, 13.549, 109, 9.551),
    makeStatementRow(5, 'CALIAO, Ivy Rose C.', 34331, 230, 99.672, 215, 86.802),
    makeStatementRow(6, 'CARCOSIA, Senen T.', 63563, 224.455, 72.694, 208.25, 57.911),
    makeStatementRow(7, 'CASAS, Renelle Jeanne D.', 27000, 108, 27.185, 93, 16.734),
    makeStatementRow(8, 'CASAS, Roland L.', 56046, 141, 25.315, 127, 14.287),
    makeStatementRow(9, 'CONVICTO, Jesselyn Anne L.', 27000, 2.5, 2.5, null, null),
    makeStatementRow(10, 'DAQUIPIL, Janette C.', 51985, 145.3, 59.339, 132.45, 51.175),
    makeStatementRow(11, 'DAQUIPIL, Joebert S.', 21129, 174, 24.625, 164, 22.234),
    makeStatementRow(12, 'DARAY, Renil G.', 21129, 65.438, 18.914, 53.438, 7.57),
    makeStatementRow(13, 'DAWAL, Cynthia M.', 36619, 130.458, 14.695, null, null),
    makeStatementRow(14, 'DY, Crysyl Jean R.', 17680, 2.5, 2.5, null, null),
    makeStatementRow(15, 'FUENTES, Ramonito S.', 21129, 152, 38.858, 137, 34.862),
    makeStatementRow(16, 'GUMAPAC, Cristopher R.', 63563, 156, 27.5087, 144, 15.878),
    makeStatementRow(17, 'HANGAD, VICENTE P.', 46725, 45.38, 2.482, 39.63, 2.31),
    makeStatementRow(18, 'INVENTO, Rogie D.', 36619, 136.75, 92.661, null, null),
    makeStatementRow(19, 'JIMENEZ, Gaddi M.', 21129, 100.458, 11.851, 86.458, 10.191),
    makeStatementRow(20, 'LAMA, Bryan V.', 21129, 142.083, 22.946, 127.083, 17.967),
    makeStatementRow(21, 'LEGASPI, Mary Jane L.', 36619, 144, 64.826, 131, 54.341),
    makeStatementRow(22, 'LOGROÑO, Ma. Loida Fe B.', 40851, 117.875, 39.59, 102.875, 27.674),
    makeStatementRow(23, 'MANATAD, Anna Deza C.', 27000, 152.75, 18.974, 139.75, 16.443),
    makeStatementRow(24, 'MARZO, Vivien H.', 64615, 189.46, 123.051, 175.46, 111.492),
    makeStatementRow(25, 'MIRAFLOR, Niña Joyce B.', 27846, 125.99, 54.64, 113.99, 55.014),
    makeStatementRow(26, 'ORDISTA, Irene P.', 56196, 289.42, 81.537, 275.17, 72.297),
    makeStatementRow(27, 'POLICIOS, Eden Charity M.', 36619, 88.375, 9.103, 78.375, 7.634),
    makeStatementRow(28, 'POSTRANO, Marvin S.', 18857, 108.75, 15.822, 100.75, 13.923),
    makeStatementRow(29, 'RIVAS, Diosvel B.', 55144, 110.79, 23.398, 95.79, 13.862),
    makeStatementRow(30, 'SANCHEZ, MARLON V.', 27000, null, null, null, null),
    makeStatementRow(31, 'SANTOS, Michelle T.', 36619, 146.48, 32.237, 131.48, 31.463),
    makeStatementRow(32, 'SILAGAN, Roy A.', 22045, 84.25, 6.664, 81.25, 11.356),
    makeStatementRow(33, 'SOTOMAYOR, Mario N.', 18857, 150, 7.531, 136, 9.616),
    makeStatementRow(34, 'SUMALPONG, ANDRE BONN M.', 80003, 45.125, 14.081, 40.125, 14.585),
    makeStatementRow(35, 'TICON, Jomar S.', 18987, 11.96, 11.68, 13.96, 13.537),
    makeStatementRow(36, 'TORTOGO, Orlen L.', 18987, 88.563, 15.061, 75.563, 12.119),
  ],
  signatories: [
    { role: 'Prepared by:', name: 'GLADYS O. AMOYAN', title: 'Acting Administrative Officer II' },
    { role: 'Certified Correct:', name: 'JANETTE C. DAQUIPIL', title: 'Administrative Officer V' },
  ],
  footerNotes: [],
};

function makePerfectRow(
  no: number,
  name: string,
  months: MonthKey[],
  color: SheetRowColor = '',
) {
  return {
    id: `perf-${no}`,
    no,
    name,
    months: makeMonths(months),
    color,
  };
}

export const SEED_PERFECT_ATTENDANCE_SHEET: PerfectAttendanceSheet = {
  sheetId: WORKBOOK_SHEET_IDS.perfectAttendance,
  sheetType: 'perfect_attendance',
  tabLabel: 'Perfect Attendance',
  officeName: 'Davao del Norte Branch Office',
  officeAddress: 'Brgy. Magdum, Tagum City',
  title: 'PERFECT ATTENDANCE FOR 2025',
  subtitle: '',
  meta: {
    year: '2025',
    peachLegend: 'stayed at NFA Staffhouse',
    yellowLegend: 'had SL but no tardy/undertime',
  },
  rows: [
    makePerfectRow(1, 'CARCOSIA, SENEN T.', ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']),
    makePerfectRow(2, 'ORDISTA, IRENE P.', ['feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']),
    makePerfectRow(3, 'BARAN, FHEL JR. U.', ['feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'oct', 'nov', 'dec']),
    makePerfectRow(4, 'TORTOGO, ORLEN L.', ['apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']),
    makePerfectRow(5, 'FUENTES, RAMONITO S.', ['jan', 'mar', 'apr', 'may', 'jun', 'jul', 'oct', 'nov', 'dec']),
    makePerfectRow(6, 'LAMA, BRYAN V.', ['mar', 'apr', 'may', 'jun', 'jul', 'sep', 'oct', 'nov', 'dec']),
    makePerfectRow(7, 'LOGROÑO, MA. LOIDA FE B.', ['jan', 'feb', 'mar', 'may', 'jun', 'jul', 'sep', 'oct', 'nov'], 'peach'),
    makePerfectRow(8, 'AMOYAN, GLADYS O.', ['feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep']),
    makePerfectRow(9, 'SILAGAN, ROY A.', ['jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']),
    makePerfectRow(10, 'AMOYAN, MARK RAY E.', ['jan', 'may', 'jun', 'jul', 'aug', 'sep']),
    makePerfectRow(11, 'LEGASPI, MARY JANE L.', ['apr', 'may', 'jun', 'aug', 'sep', 'oct'], 'peach'),
    makePerfectRow(12, 'POLICIOS, EDEN CHARITY M.', ['jan', 'jul', 'aug', 'sep', 'oct', 'dec']),
    makePerfectRow(13, 'CALIAO, IVY ROSE C.', ['apr', 'aug', 'sep', 'oct', 'nov']),
    makePerfectRow(14, 'DAQUIPIL, JANETTE C.', ['feb', 'jul', 'aug', 'sep', 'nov']),
    makePerfectRow(15, 'RIVAS, DIOSVEL B.', ['jan', 'jun', 'jul', 'aug', 'oct']),
    makePerfectRow(16, 'GUMAPAC, CRISTOPHER R.', ['sep', 'oct', 'nov', 'dec']),
    makePerfectRow(17, 'MARZO, VIVIEN H.', ['feb', 'may', 'jun', 'nov']),
    makePerfectRow(18, 'POSTRANO, MARVIN S.', ['jun', 'aug', 'sep', 'oct']),
    makePerfectRow(19, 'CASAS, RENELLE JEANNE D.', ['apr', 'may', 'jun']),
    makePerfectRow(20, 'DAQUIPIL, JOEBERT S.', ['feb', 'aug', 'nov']),
    makePerfectRow(21, 'MANATAD, ANNA DEZA C.', ['feb', 'mar', 'jun'], 'peach'),
    makePerfectRow(22, 'SOTOMAYOR, MARIO N.', ['feb', 'jul', 'sep']),
    makePerfectRow(23, 'CONVICTO, JESSELYN ANNE L.', ['oct', 'nov']),
    makePerfectRow(24, 'DARAY, RENIL G.', ['mar', 'dec']),
    makePerfectRow(25, 'DY, CRYSYL JEAN R.', ['oct', 'nov']),
    makePerfectRow(26, 'SANTOS, MICHELLE T.', ['may', 'jul']),
    makePerfectRow(27, 'ASEJO, SUSANA M.', ['aug']),
    makePerfectRow(28, 'CASAS, ROLAND L.', ['may']),
    makePerfectRow(29, 'INVENTO, ROGIE D.', ['dec']),
    makePerfectRow(30, 'DAWAL, CYNTHIA M.', []),
    makePerfectRow(31, 'MIRAFLOR, NIÑA JOYCE B.', []),
    makePerfectRow(32, 'PALMARES, MONALIZA GRACE E.', []),
    makePerfectRow(33, 'SANCHEZ, MARLON V.', []),
    makePerfectRow(34, 'SUMALPONG, ANDRE BONN M.', [], 'peach'),
    makePerfectRow(35, 'TICON, JOMAR S.', []),
  ],
  signatories: [
    { role: 'Prepared By:', name: 'GLADYS O. AMOYAN', title: 'Administrative Officer II' },
    { role: 'Certified Correct By:', name: 'JANETTE C. DAQUIPIL', title: 'Administrative Officer V' },
    { role: 'Noted By:', name: 'ANDRE BONN M. SUMALPONG', title: 'Branch Manager' },
  ],
  footerNotes: [],
};

function makeScheduleRow(
  no: number,
  name: string,
  dates: [string, string, string, string, string, string, string, string],
) {
  return {
    id: `sched-${no}`,
    no,
    name,
    fl1: dates[0],
    fl2: dates[1],
    fl3: dates[2],
    fl4: dates[3],
    fl5: dates[4],
    spcl1: dates[5],
    spcl2: dates[6],
    spcl3: dates[7],
    color: '' as SheetRowColor,
  };
}

export const SEED_LEAVE_SCHEDULE_SHEET: LeaveScheduleSheet = {
  sheetId: WORKBOOK_SHEET_IDS.leaveSchedule,
  sheetType: 'leave_schedule',
  tabLabel: 'Leave Schedule',
  officeName: 'Davao del Norte Branch Office',
  officeAddress: 'Brgy. Magdum, Tagum City',
  title: 'TENTATIVE LEAVE SCHEDULE FOR YEAR 2023',
  subtitle: '',
  meta: {
    year: '2023',
  },
  rows: [
    makeScheduleRow(1, 'AMOYAN, GLADYS O.', ['13/06/2023', '21/08/2023', '25/08/2023', '22/12/2023', '29/12/2023', '08/03/2023', '14/03/2023', '21/12/2023']),
    makeScheduleRow(2, 'AMOYAN, MARK RAY E.', ['08/03/2023', '14/03/2023', '13/06/2023', '25/08/2023', '09/11/2023', '21/12/2023', '22/12/2023', '29/12/2023']),
    makeScheduleRow(3, 'ASEJO, SUSANA M.', ['05/04/2023', '02/05/2023', '09/06/2023', '25/08/2023', '22/09/2023', '03/11/2023', '10/11/2023', '01/12/2023']),
    makeScheduleRow(4, 'BARAN, FHEL JR. U.', ['11/04/2023', '12/05/2023', '13/06/2023', '30/06/2023', '29/12/2023', '22/08/2023', '06/09/2023', '11/10/2023']),
    makeScheduleRow(5, 'CALIAO, IVY ROSE C.', ['28/08/2023', '29/08/2023', '29/09/2023', '01/12/2023', '15/12/2023', '23/03/2023', '24/03/2023', '21/06/2023']),
    makeScheduleRow(6, 'CARCOSIA, SENEN T.', ['06/06/2023', '08/06/2023', '09/06/2023', '21/06/2023', '31/07/2023', '04/09/2023', '22/12/2023', '29/12/2023']),
    makeScheduleRow(7, 'CASAS, RENELLE JEANNE D.', ['24/02/2023', '10/05/2023', '11/05/2023', '19/07/2023', '03/11/2023', '21/11/2023', '06/12/2023', '07/12/2023']),
    makeScheduleRow(8, 'CASAS, ROLAND L.', ['13/08/2023', '03/11/2023', '21/11/2023', '06/12/2023', '26/12/2023', '27/01/2023', '27/02/2023', '19/07/2023']),
    makeScheduleRow(9, 'DAIRO, JAIME P.', ['15/02/2023', '16/02/2023', '17/02/2023', '13/03/2023', '14/03/2023', '03/02/2023', '13/04/2023', '14/04/2023']),
    makeScheduleRow(10, 'DAQUIPIL, JANETTE C.', ['24/02/2023', '10/04/2023', '15/05/2023', '03/11/2023', '22/12/2023', '23/02/2023', '13/03/2023', '04/08/2023']),
    makeScheduleRow(11, 'DAQUIPIL, JOEBERT S.', ['04/08/2023', '04/09/2023', '30/10/2023', '31/10/2023', '22/12/2023', '07/02/2023', '13/02/2023', '23/02/2023']),
    makeScheduleRow(12, 'DARAY, RENIL G.', ['30/01/2023', '25/02/2023', '10/05/2023', '26/07/2023', '12/10/2023', '27/12/2023', '28/12/2023', '29/12/2023']),
    makeScheduleRow(13, 'DIWARA, MIKHAIL P.', ['29/08/2023', '11/09/2023', '31/10/2023', '27/12/2023', '28/12/2023', '01/02/2023', '05/04/2023', '30/06/2023']),
    makeScheduleRow(14, 'FERIDO, KIERK DEE C.', ['13/03/2023', '14/03/2023', '15/03/2023', '16/03/2023', '17/03/2023', '14/02/2023', '08/05/2023', '09/06/2023']),
    makeScheduleRow(15, 'FUENTES, RAMONITO S.', ['09/02/2023', '09/03/2023', '02/06/2023', '24/07/2023', '25/07/2023', '10/08/2023', '18/09/2023', '08/11/2023']),
    makeScheduleRow(16, 'GUMAPAC, CRISTOPHER R.', ['11/04/2023', '18/04/2023', '20/07/2023', '21/07/2023', '18/08/2023', '18/10/2023', '05/12/2023', '29/12/2023']),
    makeScheduleRow(17, 'JIMENEZ, GADDI M.', ['11/01/2023', '12/01/2023', '13/01/2023', '17/03/2023', '21/04/2023', '02/11/2023', '03/11/2023', '29/12/2023']),
    makeScheduleRow(18, 'LAMA, BRYAN V.', ['12/01/2023', '13/01/2023', '16/02/2023', '05/04/2023', '15/07/2023', '03/11/2023', '22/12/2023', '26/12/2023']),
    makeScheduleRow(19, 'LARGADAS, JERYL A.', ['05/05/2023', '08/07/2023', '15/07/2023', '22/12/2023', '27/12/2023', '27/01/2023', '30/01/2023', '22/02/2023']),
    makeScheduleRow(20, 'LEGASPI, MARY JANE L.', ['30/06/2023', '10/07/2023', '28/08/2023', '07/09/2023', '27/09/2023', '04/12/2023', '22/12/2023', '29/12/2023']),
    makeScheduleRow(21, 'MANATAD, ANNA DEZA C.', ['13/01/2023', '24/01/2023', '08/02/2023', '10/03/2023', '25/04/2023', '26/06/2023', '27/06/2023', '27/10/2023']),
    makeScheduleRow(22, 'MANTE, MICHAEL P.', ['03/04/2023', '04/04/2023', '05/04/2023', '11/04/2023', '12/04/2023', '29/03/2023', '30/03/2023', '31/03/2023']),
    makeScheduleRow(23, 'MARZO, VIVIEN H.', ['26/01/2023', '03/04/2023', '05/04/2023', '12/05/2023', '13/06/2023', '29/08/2023', '30/10/2023', '28/12/2023']),
    makeScheduleRow(24, 'MIRAFLOR, NIÑA JOYCE B.', ['18/07/2023', '19/07/2023', '11/08/2023', '16/10/2023', '11/12/2023', '25/08/2023', '10/11/2023', '28/12/2023']),
    makeScheduleRow(25, 'ORDISTA, IRENE P.', ['26/01/2023', '16/02/2023', '16/03/2023', '18/05/2023', '20/07/2023', '14/09/2023', '09/11/2023', '21/12/2023']),
    makeScheduleRow(26, 'POLICIOS, EDEN CHARITY M.', ['27/01/2023', '24/03/2023', '29/05/2023', '06/06/2023', '17/07/2023', '21/09/2023', '26/12/2023', '28/12/2023']),
    makeScheduleRow(27, 'POSTRANO, MARVIN S.', ['27/02/2023', '10/04/2023', '05/10/2023', '08/11/2023', '08/12/2023', '02/03/2023', '08/05/2023', '17/09/2023']),
    makeScheduleRow(28, 'RARAS, SHEILA MAE R.', ['29/06/2023', '30/06/2023', '07/07/2023', '14/07/2023', '24/07/2023', '27/08/2023', '23/11/2023', '29/12/2023']),
    makeScheduleRow(29, 'RIVAS, DIOSVEL B.', ['20/03/2023', '15/06/2023', '16/06/2023', '20/10/2023', '03/11/2023', '20/11/2023', '15/12/2023', '22/12/2023']),
    makeScheduleRow(30, 'SANTOS, MICHELLE T.', ['17/02/2023', '06/03/2023', '31/03/2023', '09/06/2023', '25/08/2023', '18/10/2023', '17/11/2023', '01/12/2023']),
    makeScheduleRow(31, 'SILAGAN, ROY A.', ['27/03/2023', '28/04/2023', '02/05/2023', '22/12/2023', '29/12/2023', '15/06/2023', '27/06/2023', '29/11/2023']),
    makeScheduleRow(32, 'SINTO, JASPER C.', ['01/12/2023', '26/12/2023', '27/12/2023', '28/12/2023', '29/12/2023', '11/09/2023', '17/09/2023', '03/10/2023']),
    makeScheduleRow(33, 'SOTOMAYOR, MARIO N.', ['11/10/2023', '20/11/2023', '28/11/2023', '22/12/2023', '23/12/2023', '30/01/2023', '31/01/2023', '23/06/2023']),
    makeScheduleRow(34, 'TICON, JOMAR S.', ['16/01/2023', '14/07/2023', '26/08/2023', '23/11/2023', '27/12/2023', '20/01/2023', '03/02/2023', '10/04/2023']),
    makeScheduleRow(35, 'TORTOGO, ORLEN L.', ['06/11/2023', '16/11/2023', '17/11/2023', '22/11/2023', '23/11/2023', '29/05/2023', '30/05/2023', '14/08/2023']),
  ],
  signatories: [
    { role: 'Prepared by:', name: 'JANETTE C. DAQUIPIL', title: 'Administrative Officer V' },
    { role: 'Noted by:', name: 'LYNLEE J. LANAJA, MBA', title: 'Acting Branch Manager' },
  ],
  footerNotes: [
    '*Forced Leave , 5 days ahead the scheduled leave',
    '*Special Leave , 3 days ahead the scheduled leave',
    '-This is subject to change in the exigency of the service',
  ],
};

function makeAnnualBalanceRow(
  empNo: number,
  name: string,
  nov: [string, string, string],
  dec: [string, string, string],
  availed: [string, string, string],
  office: string,
  cellColors?: Record<string, SheetRowColor>,
) {
  return {
    id: `bal26-${empNo}`,
    empNo,
    name,
    sl: 0,
    vl: 0,
    remarks: '',
    novFl: nov[0],
    novSpcl: nov[1],
    novWl: nov[2],
    decFl: dec[0],
    decSpcl: dec[1],
    decWl: dec[2],
    availedFl: availed[0],
    availedSpcl: availed[1],
    availedWl: availed[2],
    office,
    ...(cellColors ? { cellColors } : {}),
  };
}

export const SEED_ANNUAL_BALANCES_2026_SHEET: BalanceSheet = {
  sheetId: WORKBOOK_SHEET_IDS.annualBalances2026,
  sheetType: 'balances',
  tabLabel: 'Leave Balances 2026',
  officeName: 'Davao del Norte Branch Office',
  officeAddress: 'Brgy. Magdum, Tagum City',
  title: 'LEAVE BALANCES 2026',
  subtitle: 'Updated as of 12/16/2026 8:45am',
  meta: {
    asOfLabel: '12/16/2026 8:45am',
    variant: 'annual_2026',
    year: '2026',
    flEntitlement: 5,
    spclEntitlement: 3,
    wlEntitlement: 5,
    soloParentEntitlement: 7,
    soloParentRows: [
      { id: 'sp-1', name: 'ORDISTA, IRENE P.', availed: '7' },
      { id: 'sp-2', name: 'POSTRANO, MARVIN S.', availed: '5' },
    ],
  },
  rows: [
    makeAnnualBalanceRow(1, 'AMOYAN, GLADYS O.', ['2', '', ''], ['1', '', '2'], ['5', '3', '5'], 'AGS'),
    makeAnnualBalanceRow(2, 'AMOYAN, MARK RAY E.', ['1', '2', ''], ['3', '1', ''], ['5', '3', '5'], 'FM'),
    makeAnnualBalanceRow(3, 'ASEJO, SUSANA M.', ['1', '', ''], ['1', '1', '1'], ['5', '3', '5'], 'OBM'),
    makeAnnualBalanceRow(4, 'BARAN, FHEL JR. U.', ['', '1', ''], ['5', '1', '1'], ['5', '3', '5'], 'AGS'),
    makeAnnualBalanceRow(5, 'CALIAO, IVY ROSE C.', ['', '', '1'], ['5', '', '1'], ['5', '3', '5'], 'FIN'),
    makeAnnualBalanceRow(6, 'CARCOSIA, SENEN T.', ['', '', '1'], ['', '', '3'], ['5', '3', '5'], 'BSM'),
    makeAnnualBalanceRow(7, 'CASAS, RENELLE JEANNE D.', ['', '', ''], ['1', '3', ''], ['5', '3', '5'], 'BSM'),
    makeAnnualBalanceRow(8, 'CASAS, ROLAND L.', ['1', '1', ''], ['1', '2', ''], ['5', '3', '5'], 'QA'),
    makeAnnualBalanceRow(9, 'CONVICTO, JESSELYN ANNE L.', ['', '2', ''], ['2', '', '3'], ['5', '3', '5'], 'QA'),
    makeAnnualBalanceRow(10, 'DAQUIPIL, JANETTE C.', ['2', '', ''], ['1', '2', ''], ['5', '3', '5'], 'QA'),
    makeAnnualBalanceRow(11, 'DAQUIPIL, JOEBERT S.', ['', '', ''], ['1', '', '1'], ['5', '3', '5'], 'FM'),
    makeAnnualBalanceRow(12, 'DARAY, RENIL G.', ['3', '', ''], ['', '', ''], ['5', '0', '5'], 'QA'),
    makeAnnualBalanceRow(13, 'DAWAL, CYNTHIA M.', ['2', '', ''], ['1', '1', '2'], ['5', '3', '5'], 'QA', { decWl: 'yellow' }),
    makeAnnualBalanceRow(14, 'DY, CRYSYL JEAN R.', ['2', '', ''], ['1', '', '2'], ['5', '3', '5'], 'QA'),
    makeAnnualBalanceRow(15, 'FUENTES, RAMONITO S.', ['', '', '3'], ['3', '2', ''], ['5', '3', '4'], 'FM'),
    makeAnnualBalanceRow(16, 'GUMAPAC, CRISTOPHER R.', ['1', '', '2'], ['', '2', ''], ['4', '3', '5'], 'BSM'),
    makeAnnualBalanceRow(17, 'INVENTO, ROGIE D.', ['', '', ''], ['5', '', '3'], ['5', '3', '5'], 'BSM'),
    makeAnnualBalanceRow(18, 'LAMA, BRYAN V.', ['2', '1', ''], ['', '2', '5'], ['5', '3', '5'], 'FM'),
    makeAnnualBalanceRow(19, 'LEGASPI, MARY JANE L.', ['3', '', ''], ['2', '', '1'], ['5', '3', '5'], 'FIN'),
    makeAnnualBalanceRow(20, 'LOGROÑO, MA. LOIDA FE B.', ['', '', ''], ['', '', ''], ['5', '3', '5'], 'FIN'),
    makeAnnualBalanceRow(21, 'MANATAD, ANNA DEZA C.', ['', '1', ''], ['', '2', ''], ['5', '3', '5'], 'BSM'),
    makeAnnualBalanceRow(22, 'MARZO, VIVIEN H.', ['', '', '2'], ['1', '', '3'], ['5', '3', '5'], 'BSM'),
    makeAnnualBalanceRow(23, 'MIRAFLOR, NIÑA JOYCE B.', ['', '2', ''], ['5', '', ''], ['5', '3', '5'], 'FIN'),
    makeAnnualBalanceRow(24, 'ORDISTA, IRENE P.', ['2', '1', ''], ['3', '', '1'], ['5', '3', '5'], 'OBM'),
    makeAnnualBalanceRow(25, 'PALMARES, MONALIZA GRACE E.', ['1', '', ''], ['4', '', ''], ['5', '3', '5'], 'AGSD'),
    makeAnnualBalanceRow(26, 'POLICIOS, EDEN CHARITY M.', ['1', '', ''], ['', '1', '4'], ['5', '3', '5'], 'BSM'),
    makeAnnualBalanceRow(27, 'POSTRANO, MARVIN S.', ['', '', ''], ['5', '', ''], ['5', '3', '5'], 'AGS'),
    makeAnnualBalanceRow(28, 'RIVAS, DIOSVEL B.', ['', '2', ''], ['', '1', ''], ['5', '3', '5'], 'FM'),
    makeAnnualBalanceRow(29, 'SANTOS, MICHELLE T.', ['', '2', ''], ['5', '', ''], ['5', '2', '5'], 'AGS'),
    makeAnnualBalanceRow(30, 'SANCHEZ, MARLON V.', ['', '', ''], ['3', '', '2'], ['5', '3', '5'], 'BSM'),
    makeAnnualBalanceRow(31, 'SILAGAN, ROY A.', ['', '', ''], ['', '2', ''], ['4', '3', '5'], 'FM'),
    makeAnnualBalanceRow(32, 'SOTOMAYOR, MARIO N.', ['1', '', ''], ['', '', '2'], ['5', '3', '5'], 'AGS'),
    makeAnnualBalanceRow(33, 'SUMALPONG, ANDRE BONN M.', ['', '', '2'], ['4', '', ''], ['4', '1', '5'], 'AGS'),
    makeAnnualBalanceRow(34, 'TICON, JOMAR S.', ['', '2', ''], ['', '', ''], ['3', '3', '5'], 'AGS'),
    makeAnnualBalanceRow(35, 'TORTOGO, ORLEN L.', ['2', '', ''], ['2', '', '3'], ['5', '3', '5'], 'AGS'),
  ],
  signatories: [],
  footerNotes: [],
};

export function createDefaultWorkbookSheets(): WorkbookSheet[] {
  return [
    structuredClone(SEED_ANNUAL_BALANCES_2026_SHEET),
    structuredClone(SEED_ATTENDANCE_SHEET),
    structuredClone(SEED_BALANCES_SHEET),
    structuredClone(SEED_STATEMENT_SHEET),
    structuredClone(SEED_PERFECT_ATTENDANCE_SHEET),
    structuredClone(SEED_LEAVE_SCHEDULE_SHEET),
  ];
}

export function createBlankAnnualBalancesSheet(options?: {
  tabLabel?: string;
  existingSheets?: WorkbookSheet[];
}): BalanceSheet {
  const existingSheets = options?.existingSheets ?? [];
  const existingLabels = existingSheets.map((s) => s.tabLabel);
  const existingIds = existingSheets.map((s) => s.sheetId);
  const currentYear = String(new Date().getFullYear());
  const tabLabel = makeUniqueTabLabel(
    options?.tabLabel?.trim() || `Leave Balances ${currentYear}`,
    existingLabels,
  );
  const sheetId = makeUniqueSheetId('leave-balances', existingIds);
  return {
    sheetId,
    sheetType: 'balances',
    tabLabel,
    officeName: 'Davao del Norte Branch Office',
    officeAddress: 'Brgy. Magdum, Tagum City',
    title: `LEAVE BALANCES ${currentYear}`,
    subtitle: `Updated as of ${new Date().toLocaleDateString('en-US')}`,
    meta: {
      asOfLabel: new Date().toLocaleDateString('en-US'),
      variant: 'annual_2026',
      year: currentYear,
      flEntitlement: 5,
      spclEntitlement: 3,
      wlEntitlement: 5,
      soloParentEntitlement: 7,
      soloParentRows: [],
    },
    rows: [
      {
        id: createWorkbookRowId('bal26'),
        empNo: 1,
        name: '',
        sl: 0,
        vl: 0,
        remarks: '',
        novFl: '',
        novSpcl: '',
        novWl: '',
        decFl: '',
        decSpcl: '',
        decWl: '',
        availedFl: '0',
        availedSpcl: '0',
        availedWl: '0',
        office: '',
      },
    ],
    signatories: [],
    footerNotes: [],
  };
}

export function makeDefaultCustomColumns(): CustomSheetColumn[] {
  return [
    { key: 'col_a', label: 'Column A', kind: 'text' },
    { key: 'col_b', label: 'Column B', kind: 'text' },
    { key: 'col_c', label: 'Column C', kind: 'text' },
    { key: 'col_d', label: 'Column D', kind: 'text' },
    { key: 'col_e', label: 'Column E', kind: 'text' },
  ];
}

const DEFAULT_TEMPLATE_LABELS: Record<WorkbookSheetType, string> = {
  attendance: 'Attendance & Leave',
  balances: 'Leave Balances',
  statement: 'Statement of Credits',
  perfect_attendance: 'Perfect Attendance',
  leave_schedule: 'Leave Schedule',
  custom: 'Sheet',
};

function makeUniqueTabLabel(preferred: string, existingLabels: string[]): string {
  const taken = new Set(existingLabels.map((l) => l.trim().toLowerCase()));
  const base = preferred.trim().slice(0, 60) || 'Sheet';
  if (!taken.has(base.toLowerCase())) {
    return base;
  }
  let counter = 2;
  while (counter < 1000) {
    const suffix = ` (${counter})`;
    const candidate = `${base.slice(0, 60 - suffix.length).trimEnd()}${suffix}`;
    if (!taken.has(candidate.toLowerCase())) {
      return candidate;
    }
    counter += 1;
  }
  return `${base.slice(0, 50)}-${Date.now().toString(36).slice(-4)}`;
}

function makeUniqueSheetId(prefix: string, existingIds: string[]): string {
  const taken = new Set(existingIds);
  const safePrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 24) || 'sheet';
  for (let i = 0; i < 50; i += 1) {
    const stamp = Date.now().toString(36);
    const rand = Math.random().toString(36).slice(2, 7);
    const candidate = `${safePrefix}-${stamp}-${rand}`;
    if (!taken.has(candidate)) {
      return candidate;
    }
  }
  return `${safePrefix}-${Date.now()}`;
}

export function createBlankWorkbookSheet(
  sheetType: WorkbookSheetType,
  options?: { tabLabel?: string; existingSheets?: WorkbookSheet[] },
): WorkbookSheet {
  const existingSheets = options?.existingSheets ?? [];
  const existingLabels = existingSheets.map((s) => s.tabLabel);
  const existingIds = existingSheets.map((s) => s.sheetId);
  const requested = options?.tabLabel?.trim();
  const fallbackLabel =
    sheetType === 'custom'
      ? `Sheet ${existingSheets.length + 1}`
      : DEFAULT_TEMPLATE_LABELS[sheetType];
  const tabLabel = makeUniqueTabLabel(requested || fallbackLabel, existingLabels);
  const sheetId = makeUniqueSheetId(sheetType.replace(/_/g, '-'), existingIds);
  const currentYear = String(new Date().getFullYear());

  switch (sheetType) {
    case 'attendance':
      return {
        sheetId,
        sheetType: 'attendance',
        tabLabel,
        officeName: 'Davao del Norte Branch Office',
        officeAddress: 'Brgy. Magdum, Tagum City',
        title: 'PERSONNEL ATTENDANCE AND LEAVE BALANCE/ TARDINESS & UNDERTIME REPORT',
        subtitle: requested ? `For the Month of ${requested.toUpperCase()}` : `For the Year ${currentYear}`,
        meta: structuredClone(SEED_ATTENDANCE_SHEET.meta),
        rows: [
          {
            id: createWorkbookRowId('att'),
            empNo: 1,
            name: '',
            leaves: [],
            woPay: '',
            tardies: [],
            leaveWoPay: '',
            begSl: 0,
            begVl: 0,
            earnedSl: 1.25,
            earnedVl: 1.25,
          },
        ],
        signatories: structuredClone(SEED_ATTENDANCE_SHEET.signatories),
        footerNotes: structuredClone(SEED_ATTENDANCE_SHEET.footerNotes),
      };
    case 'balances':
      return {
        sheetId,
        sheetType: 'balances',
        tabLabel,
        officeName: 'Davao del Norte Branch Office',
        officeAddress: 'Brgy. Magdum, Tagum City',
        title: 'PERSONNEL LEAVE CREDIT BALANCES',
        subtitle: requested ? `as of ${requested.toUpperCase()}` : `as of ${currentYear}`,
        meta: { asOfLabel: requested || currentYear },
        rows: [
          {
            id: createWorkbookRowId('bal'),
            empNo: 1,
            name: '',
            sl: 0,
            vl: 0,
            remarks: '',
          },
        ],
        signatories: [],
        footerNotes: [],
      };
    case 'statement':
      return {
        sheetId,
        sheetType: 'statement',
        tabLabel,
        officeName: 'Davao del Norte Branch Office',
        officeAddress: 'Brgy. Magdum, Tagum City',
        title: 'STATEMENT OF LEAVE CREDITS AND BALANCES',
        subtitle: `For the Year ${currentYear}`,
        meta: {
          salaryAsOf: `DEC. ${currentYear}`,
          currentBalanceAsOf: `DEC. 31, ${currentYear}`,
          previousBalanceAsOf: `DEC. 31, ${Number(currentYear) - 1}`,
          defaultConstantFactor: DEFAULT_CONSTANT_FACTOR,
        },
        rows: [
          {
            id: createWorkbookRowId('stmt'),
            empNo: 1,
            name: '',
            basicSalary: 0,
            slCurrent: null,
            vlCurrent: null,
            slPrevious: null,
            vlPrevious: null,
            constantFactor: DEFAULT_CONSTANT_FACTOR,
          },
        ],
        signatories: structuredClone(SEED_STATEMENT_SHEET.signatories),
        footerNotes: [],
      };
    case 'perfect_attendance':
      return {
        sheetId,
        sheetType: 'perfect_attendance',
        tabLabel,
        officeName: 'Davao del Norte Branch Office',
        officeAddress: 'Brgy. Magdum, Tagum City',
        title: `PERFECT ATTENDANCE REPORT FOR ${currentYear}`,
        subtitle: '',
        meta: {
          ...structuredClone(SEED_PERFECT_ATTENDANCE_SHEET.meta),
          year: currentYear,
        },
        rows: [
          {
            id: createWorkbookRowId('perf'),
            no: 1,
            name: '',
            months: makeMonths([]),
          },
        ],
        signatories: structuredClone(SEED_PERFECT_ATTENDANCE_SHEET.signatories),
        footerNotes: [],
      };
    case 'leave_schedule':
      return {
        sheetId,
        sheetType: 'leave_schedule',
        tabLabel,
        officeName: 'Davao del Norte Branch Office',
        officeAddress: 'Brgy. Magdum, Tagum City',
        title: `TENTATIVE LEAVE SCHEDULE FOR YEAR ${currentYear}`,
        subtitle: '',
        meta: { year: currentYear },
        rows: [
          {
            id: createWorkbookRowId('sched'),
            no: 1,
            name: '',
            fl1: '',
            fl2: '',
            fl3: '',
            fl4: '',
            fl5: '',
            spcl1: '',
            spcl2: '',
            spcl3: '',
          },
        ],
        signatories: structuredClone(SEED_LEAVE_SCHEDULE_SHEET.signatories),
        footerNotes: structuredClone(SEED_LEAVE_SCHEDULE_SHEET.footerNotes),
      };
    case 'custom': {
      const starterRows: CustomSheetRow[] = Array.from({ length: 8 }, (_, idx) => ({
        id: createWorkbookRowId('cust'),
        no: idx + 1,
        cells: {},
      }));
      const customSheet: CustomSheet = {
        sheetId,
        sheetType: 'custom',
        tabLabel,
        officeName: 'Davao del Norte Branch Office',
        officeAddress: 'Brgy. Magdum, Tagum City',
        title: tabLabel.toUpperCase(),
        subtitle: '',
        meta: { columns: makeDefaultCustomColumns() },
        rows: starterRows,
        signatories: [
          { role: 'Prepared by:', name: 'GLADYS O. AMOYAN', title: 'Administrative Officer II' },
          { role: 'Noted by:', name: 'ANDRE BONN M. SUMALPONG', title: 'Branch Manager' },
        ],
        footerNotes: [],
      };
      return customSheet;
    }
  }
}

export function duplicateWorkbookSheet(
  source: WorkbookSheet,
  existingSheets: WorkbookSheet[] = [],
  customTabLabel?: string,
): WorkbookSheet {
  const existingLabels = existingSheets.map((s) => s.tabLabel);
  const existingIds = existingSheets.map((s) => s.sheetId);
  const clone = structuredClone(source);
  delete clone.updatedAt;
  const preferred = customTabLabel?.trim() || `${source.tabLabel} (Copy)`;
  clone.sheetId = makeUniqueSheetId(source.sheetType.replace(/_/g, '-'), existingIds);
  clone.tabLabel = makeUniqueTabLabel(preferred, existingLabels);
  const rowPrefix = source.sheetType.slice(0, 4);
  clone.rows = clone.rows.map((row) => ({
    ...row,
    id: createWorkbookRowId(rowPrefix),
  })) as never;
  return clone;
}
