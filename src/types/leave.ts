export interface LeaveSectionInput {
  earned: number;
  deduction: number;
}

export type LeaveRowKind = 'entry' | 'brought_forward' | 'subtotal' | 'note';

export interface LeaveEntry {
  id: string;
  year: string;
  period: string;
  particulars: string;
  vl: LeaveSectionInput;
  sl: LeaveSectionInput;
  createdAt: string;
  rowKind?: LeaveRowKind;
  vlWopay?: string;
  vlRemarks?: string;
  slWopay?: string;
  slRemarks?: string;
  vlEarnedText?: string;
  slEarnedText?: string;
  vlDeductionText?: string;
  slDeductionText?: string;
  vlBalanceText?: string;
  slBalanceText?: string;
  isScannedLiteral?: boolean;
}

export type EmployeeSectionCode = '' | 'AGS' | 'BSM' | 'FIN' | 'FM' | 'OBM' | 'QA';

export type ActiveView = 'dashboard' | 'card' | 'employees' | 'sheets';

export interface PositionHistoryEntry {
  position: string;
  effectiveDate: string;
  cardNumber?: string;
}

export interface CivilStatusHistoryEntry {
  civilStatus: string;
  effectiveDate: string;
  cardNumber?: string;
}

export interface NameHistoryEntry {
  name: string;
  effectiveDate: string;
  cardNumber?: string;
}

export interface Employee {
  id: string;
  cardNumber: string;
  name: string;
  nameHistory?: NameHistoryEntry[];
  employeeEmail?: string;
  employeeUid?: string;
  hasLinkedEmail?: boolean;
  maskedLinkedEmail?: string;
  position: string;
  positionHistory?: PositionHistoryEntry[];
  employmentStatus: string;
  civilStatus: string;
  civilStatusHistory?: CivilStatusHistoryEntry[];
  entranceToDuty: string;
  directorateOffice: string;
  section?: EmployeeSectionCode;
  initialVlBalance: number;
  initialSlBalance: number;
  entries: LeaveEntry[];
  createdAt: string;
}

export interface ComputedLeaveRow extends LeaveEntry {
  vlBalance: number;
  slBalance: number;
  vlPreviousBalance: number;
  slPreviousBalance: number;
}

export interface LeaveBalanceSummary {
  vlBalance: number;
  slBalance: number;
  totalVlEarned: number;
  totalVlDeduction: number;
  totalSlEarned: number;
  totalSlDeduction: number;
}

export interface EmployeeFormInput {
  cardNumber: string;
  name: string;
  employeeEmail?: string;
  position: string;
  employmentStatus: string;
  civilStatus: string;
  entranceToDuty: string;
  directorateOffice: string;
  section?: EmployeeSectionCode;
  initialVlBalance: string;
  initialSlBalance: string;
}

export interface EntryFormInput {
  year: string;
  period: string;
  particulars: string;
  vlEarned: string;
  vlDeduction: string;
  slEarned: string;
  slDeduction: string;
}

export type UserAccessRole = 'admin' | 'employee' | 'unauthorized';

export interface AdminRecord {
  id: string;
  email: string;
  displayName: string;
  addedByUid: string;
  addedByEmail: string;
  isPrimary: boolean;
  createdAt: string;
}

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  photoURL: string;
  customPhotoURL: string;
  contactNumber: string;
}
