import { SEED_EMPLOYEES } from '../data/seedEmployees';
import type { ActiveView, Employee } from '../types/leave';
import type { EmployeeNameSession } from './employeeNameAuth';
import { parseStoredActiveView } from './navigationState';

const STORAGE_KEY = 'nfa_leave_card_employees_v1';
const SELECTED_EMPLOYEE_KEY = 'nfa_leave_card_selected_employee_v1';
const EMPLOYEE_NAME_SESSION_KEY = 'nfa_leave_card_employee_name_session_v1';
const ACTIVE_VIEW_KEY = 'nfa_leave_card_active_view_v1';
const ACTIVE_SHEET_KEY = 'nfa_leave_card_active_sheet_v1';
const ACTIVE_SHEET_YEARS_KEY = 'nfa_leave_card_active_sheet_years_v1';
const ACTIVE_SHEET_MONTHS_KEY = 'nfa_leave_card_active_sheet_months_v1';

export function loadEmployees(): Employee[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(SEED_EMPLOYEES));
      return SEED_EMPLOYEES;
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return SEED_EMPLOYEES;
    }
    return parsed as Employee[];
  } catch {
    return SEED_EMPLOYEES;
  }
}

export function saveEmployees(employees: Employee[]): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(employees));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function loadSelectedEmployeeId(): string | null {
  try {
    return window.localStorage.getItem(SELECTED_EMPLOYEE_KEY);
  } catch {
    return null;
  }
}

export function saveSelectedEmployeeId(id: string | null): void {
  try {
    if (id) {
      window.localStorage.setItem(SELECTED_EMPLOYEE_KEY, id);
    } else {
      window.localStorage.removeItem(SELECTED_EMPLOYEE_KEY);
    }
  } catch {
    // Ignore storage errors gracefully
  }
}

export function loadActiveView(): ActiveView | null {
  try {
    return parseStoredActiveView(window.localStorage.getItem(ACTIVE_VIEW_KEY));
  } catch {
    return null;
  }
}

export function saveActiveView(view: ActiveView | null): void {
  try {
    if (view) {
      window.localStorage.setItem(ACTIVE_VIEW_KEY, view);
    } else {
      window.localStorage.removeItem(ACTIVE_VIEW_KEY);
    }
  } catch {
    // Ignore storage errors gracefully
  }
}

export function loadActiveSheetId(): string | null {
  try {
    const raw = window.localStorage.getItem(ACTIVE_SHEET_KEY);
    return raw && raw.trim().length > 0 ? raw : null;
  } catch {
    return null;
  }
}

export function saveActiveSheetId(sheetId: string | null): void {
  try {
    if (sheetId) {
      window.localStorage.setItem(ACTIVE_SHEET_KEY, sheetId);
    } else {
      window.localStorage.removeItem(ACTIVE_SHEET_KEY);
    }
  } catch {
    // Ignore storage errors gracefully
  }
}

export function loadActiveSheetYearMap(): Record<string, number> {
  try {
    const raw = window.localStorage.getItem(ACTIVE_SHEET_YEARS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof v === 'number' && Number.isInteger(v) && v >= 2015 && v <= 2200) {
        out[k] = v;
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function saveActiveSheetYearMap(map: Record<string, number>): void {
  try {
    window.localStorage.setItem(ACTIVE_SHEET_YEARS_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage errors gracefully
  }
}

export function loadActiveSheetMonthMap(): Record<string, number | null> {
  try {
    const raw = window.localStorage.getItem(ACTIVE_SHEET_MONTHS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, number | null> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (v === null) {
        out[k] = null;
      } else if (typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 12) {
        out[k] = v;
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function saveActiveSheetMonthMap(map: Record<string, number | null>): void {
  try {
    window.localStorage.setItem(ACTIVE_SHEET_MONTHS_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage errors gracefully
  }
}

export function loadEmployeeNameSession(): EmployeeNameSession | null {
  try {
    const raw = window.localStorage.getItem(EMPLOYEE_NAME_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<EmployeeNameSession>;
    if (
      parsed?.mode !== 'employee-name' ||
      !Array.isArray(parsed.employeeIds) ||
      parsed.employeeIds.length === 0 ||
      typeof parsed.selectedEmployeeId !== 'string' ||
      !parsed.selectedEmployeeId ||
      typeof parsed.displayName !== 'string' ||
      typeof parsed.queryName !== 'string'
    ) {
      return null;
    }
    const validIds = parsed.employeeIds.filter(
      (id): id is string => typeof id === 'string' && id.trim().length > 0,
    );
    if (validIds.length === 0) return null;
    return {
      mode: 'employee-name',
      employeeIds: validIds,
      selectedEmployeeId: validIds.includes(parsed.selectedEmployeeId)
        ? parsed.selectedEmployeeId
        : validIds[0],
      displayName: parsed.displayName,
      queryName: parsed.queryName,
    };
  } catch {
    return null;
  }
}

export function saveEmployeeNameSession(session: EmployeeNameSession | null): void {
  try {
    if (session) {
      window.localStorage.setItem(EMPLOYEE_NAME_SESSION_KEY, JSON.stringify(session));
    } else {
      window.localStorage.removeItem(EMPLOYEE_NAME_SESSION_KEY);
    }
  } catch {
    // Ignore storage errors gracefully
  }
}

export interface PendingEmployeeVerification {
  employeeId: string;
  targetEmail: string;
  customPhotoURL: string;
  contactNumber: string;
  displayName: string;
  allowAnyGoogleEmail?: boolean;
  createdAt: number;
}

export interface LocalEmployeeProfileDraft {
  employeeId: string;
  customPhotoURL: string;
  contactNumber: string;
  updatedAt: number;
}

const PENDING_EMP_VERIFICATION_KEY = 'nfa_leave_card_pending_emp_verification_v1';
const LOCAL_EMP_PROFILE_PREFIX = 'nfa_leave_card_local_emp_profile_v1_';
const PENDING_VERIFICATION_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export function savePendingEmployeeVerification(
  pending: PendingEmployeeVerification | null,
): void {
  try {
    if (pending) {
      window.localStorage.setItem(PENDING_EMP_VERIFICATION_KEY, JSON.stringify(pending));
    } else {
      window.localStorage.removeItem(PENDING_EMP_VERIFICATION_KEY);
    }
  } catch {
    // Ignore storage errors gracefully
  }
}

export function loadPendingEmployeeVerification(): PendingEmployeeVerification | null {
  try {
    const raw = window.localStorage.getItem(PENDING_EMP_VERIFICATION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PendingEmployeeVerification>;
    if (
      !parsed ||
      typeof parsed.employeeId !== 'string' ||
      !parsed.employeeId ||
      typeof parsed.targetEmail !== 'string'
    ) {
      return null;
    }
    if (
      typeof parsed.createdAt === 'number' &&
      Date.now() - parsed.createdAt > PENDING_VERIFICATION_MAX_AGE_MS
    ) {
      window.localStorage.removeItem(PENDING_EMP_VERIFICATION_KEY);
      return null;
    }
    return {
      employeeId: parsed.employeeId,
      targetEmail: parsed.targetEmail,
      customPhotoURL: typeof parsed.customPhotoURL === 'string' ? parsed.customPhotoURL : '',
      contactNumber: typeof parsed.contactNumber === 'string' ? parsed.contactNumber : '',
      displayName: typeof parsed.displayName === 'string' ? parsed.displayName : '',
      allowAnyGoogleEmail: Boolean(parsed.allowAnyGoogleEmail),
      createdAt: typeof parsed.createdAt === 'number' ? parsed.createdAt : Date.now(),
    };
  } catch {
    return null;
  }
}

export function loadLocalEmployeeProfileDraft(
  employeeId: string | null | undefined,
): LocalEmployeeProfileDraft | null {
  if (!employeeId) return null;
  try {
    const raw = window.localStorage.getItem(`${LOCAL_EMP_PROFILE_PREFIX}${employeeId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LocalEmployeeProfileDraft>;
    if (!parsed || parsed.employeeId !== employeeId) return null;
    return {
      employeeId,
      customPhotoURL: typeof parsed.customPhotoURL === 'string' ? parsed.customPhotoURL : '',
      contactNumber: typeof parsed.contactNumber === 'string' ? parsed.contactNumber : '',
      updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now(),
    };
  } catch {
    return null;
  }
}

export function saveLocalEmployeeProfileDraft(
  draft: LocalEmployeeProfileDraft | null,
  employeeId?: string,
): void {
  const targetId = draft?.employeeId ?? employeeId;
  if (!targetId) return;
  try {
    const key = `${LOCAL_EMP_PROFILE_PREFIX}${targetId}`;
    if (draft && (draft.customPhotoURL || draft.contactNumber)) {
      window.localStorage.setItem(key, JSON.stringify(draft));
    } else {
      window.localStorage.removeItem(key);
    }
  } catch {
    // Ignore storage errors gracefully
  }
}

export function resetSeedEmployees(): Employee[] {
  saveEmployees(SEED_EMPLOYEES);
  return SEED_EMPLOYEES;
}
