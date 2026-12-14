import { SEED_EMPLOYEES } from '../data/seedEmployees';
import type { Employee } from '../types/leave';
import type { EmployeeNameSession } from './employeeNameAuth';

const STORAGE_KEY = 'nfa_leave_card_employees_v1';
const SELECTED_EMPLOYEE_KEY = 'nfa_leave_card_selected_employee_v1';
const EMPLOYEE_NAME_SESSION_KEY = 'nfa_leave_card_employee_name_session_v1';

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

export function resetSeedEmployees(): Employee[] {
  saveEmployees(SEED_EMPLOYEES);
  return SEED_EMPLOYEES;
}
