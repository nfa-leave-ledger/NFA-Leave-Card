import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseStoredActiveView,
  resolveSelectedEmployeeId,
  resolveSheetId,
  resolveViewForRole,
} from './navigationState';

test('parseStoredActiveView accepts valid views and rejects invalid values', () => {
  assert.equal(parseStoredActiveView('dashboard'), 'dashboard');
  assert.equal(parseStoredActiveView('card'), 'card');
  assert.equal(parseStoredActiveView('employees'), 'employees');
  assert.equal(parseStoredActiveView('sheets'), 'sheets');
  assert.equal(parseStoredActiveView('statements'), 'statements');
  assert.equal(parseStoredActiveView('unknown'), null);
  assert.equal(parseStoredActiveView(''), null);
  assert.equal(parseStoredActiveView(null), null);
  assert.equal(parseStoredActiveView(undefined), null);
});

test('resolveViewForRole restores admin pages and defaults to dashboard when unset', () => {
  assert.equal(resolveViewForRole(null, 'admin', 10), 'dashboard');
  assert.equal(resolveViewForRole('dashboard', 'admin', 10), 'dashboard');
  assert.equal(resolveViewForRole('card', 'admin', 10), 'card');
  assert.equal(resolveViewForRole('employees', 'admin', 10), 'employees');
  assert.equal(resolveViewForRole('sheets', 'admin', 10), 'sheets');
  assert.equal(resolveViewForRole('statements', 'admin', 10), 'statements');
});

test('resolveViewForRole enforces employee access boundaries', () => {
  assert.equal(resolveViewForRole('dashboard', 'employee', 1), 'card');
  assert.equal(resolveViewForRole('sheets', 'employee', 2), 'card');
  assert.equal(resolveViewForRole('statements', 'employee', 2), 'card');
  assert.equal(resolveViewForRole('employees', 'employee', 1), 'card');
  assert.equal(resolveViewForRole('employees', 'employee', 2), 'employees');
  assert.equal(resolveViewForRole('card', 'employee', 2), 'card');
  assert.equal(resolveViewForRole(null, 'employee', 1), 'card');
  assert.equal(resolveViewForRole('sheets', 'unauthorized', 5), 'card');
  assert.equal(resolveViewForRole('statements', 'unauthorized', 5), 'card');
});

test('resolveSelectedEmployeeId keeps preferred employee if present, otherwise first', () => {
  const employees = [{ id: 'emp-1' }, { id: 'emp-2' }, { id: 'emp-3' }];
  assert.equal(resolveSelectedEmployeeId('emp-3', employees), 'emp-3');
  assert.equal(resolveSelectedEmployeeId('deleted-id', employees), 'emp-1');
  assert.equal(resolveSelectedEmployeeId(null, employees), 'emp-1');
  assert.equal(resolveSelectedEmployeeId('emp-2', []), null);
});

test('resolveSheetId restores matching sheet and falls back cleanly', () => {
  const sheets = [
    { sheetId: 'leave-balances-2026' },
    { sheetId: 'attendance-leave' },
    { sheetId: 'custom-1' },
  ];
  assert.equal(resolveSheetId('attendance-leave', sheets), 'attendance-leave');
  assert.equal(resolveSheetId('custom-1', sheets), 'custom-1');
  assert.equal(resolveSheetId('removed-sheet', sheets), 'leave-balances-2026');
  assert.equal(resolveSheetId(null, sheets), 'leave-balances-2026');
  assert.equal(resolveSheetId('attendance-leave', []), 'leave-balances-2026');
});
