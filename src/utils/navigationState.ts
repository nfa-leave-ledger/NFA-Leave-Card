import type { ActiveView, UserAccessRole } from '../types/leave';

const VALID_ACTIVE_VIEWS = new Set<ActiveView>([
  'dashboard',
  'card',
  'employees',
  'sheets',
]);

/**
 * Parses a persisted active view string from storage.
 * Returns null if missing or unrecognized. Gracefully redirects legacy
 * `'statements'` preferences into `'sheets'` now that Statements live inside Sheets.
 */
export function parseStoredActiveView(raw: string | null | undefined): ActiveView | null {
  if (!raw) return null;
  if (raw === 'statements') return 'sheets';
  return VALID_ACTIVE_VIEWS.has(raw as ActiveView) ? (raw as ActiveView) : null;
}

/**
 * Resolves the appropriate active view for a signed-in user role when restoring
 * navigation state after a refresh. Falls back safely if the stored view is not
 * permitted for the user's role or employee count.
 */
export function resolveViewForRole(
  savedView: ActiveView | null,
  role: UserAccessRole,
  employeeCount: number,
): ActiveView {
  if (role === 'admin') {
    return savedView ?? 'dashboard';
  }
  if (role === 'employee') {
    if (savedView === 'employees' && employeeCount > 1) {
      return 'employees';
    }
    return 'card';
  }
  return 'card';
}

/**
 * Resolves which employee leave card ID should stay selected after data loads.
 */
export function resolveSelectedEmployeeId(
  preferredId: string | null | undefined,
  employees: ReadonlyArray<{ id: string }>,
): string | null {
  if (employees.length === 0) return null;
  if (preferredId && employees.some((emp) => emp.id === preferredId)) {
    return preferredId;
  }
  return employees[0].id;
}

/**
 * Resolves which workbook sheet ID should remain active after sheets load.
 */
export function resolveSheetId(
  savedSheetId: string | null | undefined,
  sheets: ReadonlyArray<{ sheetId: string }>,
  fallbackSheetId = 'leave-balances-2026',
): string {
  if (savedSheetId && sheets.some((sheet) => sheet.sheetId === savedSheetId)) {
    return savedSheetId;
  }
  return sheets[0]?.sheetId ?? fallbackSheetId;
}
