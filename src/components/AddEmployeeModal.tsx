import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ScanLine, X } from 'lucide-react';
import type { Employee, EmployeeFormInput, EmployeeSectionCode } from '../types/leave';
import type { ScannedCredentialFields } from '../utils/credentialScanner';
import { parseLeaveInput, validateEmployeeForm } from '../utils/leaveCalculator';
import { NFA_SECTIONS, normalizeSectionCode } from '../utils/sections';
import { CredentialScannerModal } from './CredentialScannerModal';

interface AddEmployeeModalProps {
  isOpen: boolean;
  editingEmployee: Employee | null;
  nextCardNumber: string;
  onClose: () => void;
  onOpenFullCardScanner?: () => void;
  onSave: (data: {
    cardNumber: string;
    name: string;
    employeeEmail: string;
    position: string;
    employmentStatus: string;
    civilStatus: string;
    entranceToDuty: string;
    directorateOffice: string;
    section: EmployeeSectionCode;
    initialVlBalance: number;
    initialSlBalance: number;
  }) => void;
}

function getInitialFormState(
  editingEmployee: Employee | null,
  nextCardNumber: string,
): EmployeeFormInput {
  if (editingEmployee) {
    return {
      cardNumber: editingEmployee.cardNumber,
      name: editingEmployee.name,
      employeeEmail: editingEmployee.employeeEmail ?? '',
      position: editingEmployee.position,
      employmentStatus: editingEmployee.employmentStatus,
      civilStatus: editingEmployee.civilStatus,
      entranceToDuty: editingEmployee.entranceToDuty,
      directorateOffice: editingEmployee.directorateOffice,
      section: normalizeSectionCode(editingEmployee.section, editingEmployee.directorateOffice),
      initialVlBalance: String(editingEmployee.initialVlBalance),
      initialSlBalance: String(editingEmployee.initialSlBalance),
    };
  }
  return {
    cardNumber: nextCardNumber,
    name: '',
    employeeEmail: '',
    position: '',
    employmentStatus: 'Permanent',
    civilStatus: 'Single',
    entranceToDuty: '',
    directorateOffice: '',
    section: '',
    initialVlBalance: '0',
    initialSlBalance: '0',
  };
}

export function AddEmployeeModal({
  isOpen,
  editingEmployee,
  nextCardNumber,
  onClose,
  onOpenFullCardScanner,
  onSave,
}: AddEmployeeModalProps) {
  const [form, setForm] = useState<EmployeeFormInput>(() =>
    getInitialFormState(editingEmployee, nextCardNumber),
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [scanSummary, setScanSummary] = useState<string | null>(null);
  const wasOpenRef = useRef(false);
  const lastEditingIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (!isOpen) {
      wasOpenRef.current = false;
      return;
    }
    const editingId = editingEmployee?.id ?? null;
    if (wasOpenRef.current && lastEditingIdRef.current === editingId) {
      return;
    }
    wasOpenRef.current = true;
    lastEditingIdRef.current = editingId;
    setForm(getInitialFormState(editingEmployee, nextCardNumber));
    setErrors({});
    setIsScannerOpen(false);
    setScanSummary(null);
  }, [isOpen, editingEmployee, nextCardNumber]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isScannerOpen) onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isScannerOpen, onClose]);

  if (!isOpen) return null;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const validationErrors = validateEmployeeForm(form);
    if (Object.keys(validationErrors).length > 0) {
      setErrors(validationErrors);
      return;
    }

    const normalizedOffice = form.directorateOffice.trim().toUpperCase();
    onSave({
      cardNumber: form.cardNumber.trim() || nextCardNumber,
      name: form.name.trim().toUpperCase(),
      employeeEmail: (form.employeeEmail ?? '').trim().toLowerCase(),
      position: form.position.trim().toUpperCase(),
      employmentStatus: form.employmentStatus.trim(),
      civilStatus: form.civilStatus.trim(),
      entranceToDuty: form.entranceToDuty.trim(),
      directorateOffice: normalizedOffice,
      section: normalizeSectionCode(form.section, normalizedOffice),
      initialVlBalance: parseLeaveInput(form.initialVlBalance),
      initialSlBalance: parseLeaveInput(form.initialSlBalance),
    });
    onClose();
  };

  const handleScannedEmployeeCredentials = (
    credentials: ScannedCredentialFields,
    detectedCount: number,
  ) => {
    setForm((prev) => ({
      ...prev,
      name: credentials.name || prev.name,
      cardNumber: credentials.cardNumber || prev.cardNumber,
      employeeEmail: credentials.email || prev.employeeEmail,
      position: credentials.position || prev.position,
      employmentStatus: credentials.employmentStatus || prev.employmentStatus,
      civilStatus: credentials.civilStatus || prev.civilStatus,
      entranceToDuty: credentials.entranceToDuty || prev.entranceToDuty,
      directorateOffice: credentials.directorateOffice || prev.directorateOffice,
      section: credentials.section || prev.section,
      initialVlBalance: credentials.initialVlBalance || prev.initialVlBalance,
      initialSlBalance: credentials.initialSlBalance || prev.initialSlBalance,
    }));
    setErrors((prev) => ({
      ...prev,
      name: credentials.name ? '' : prev.name,
      employeeEmail: credentials.email ? '' : prev.employeeEmail,
      position: credentials.position ? '' : prev.position,
      employmentStatus: credentials.employmentStatus ? '' : prev.employmentStatus,
      initialVlBalance: credentials.initialVlBalance ? '' : prev.initialVlBalance,
      initialSlBalance: credentials.initialSlBalance ? '' : prev.initialSlBalance,
    }));
    setScanSummary(
      `Auto-filled ${detectedCount} field${detectedCount === 1 ? '' : 's'} from image. Review details before saving.`,
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 no-print"
      role="dialog"
      aria-modal="true"
      aria-labelledby="employee-modal-title"
    >
      <div className="w-full max-w-2xl bg-white border border-slate-200 rounded-lg shadow-xl overflow-hidden max-h-[92vh] flex flex-col">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-slate-50 shrink-0">
          <div>
            <h2 id="employee-modal-title" className="text-lg font-semibold text-slate-900">
              {editingEmployee ? 'Edit Employee Leave Card Details' : 'Add New Employee'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Fields mirror the National Food Authority Employee&apos;s Leave Card header.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 rounded-md transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate className="p-6 space-y-5 overflow-y-auto">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-lg bg-[#1E3A5F]/[0.04] border border-[#1E3A5F]/20">
            <div className="min-w-0">
              <p className="text-xs font-semibold text-slate-900">
                Scan Leave Card or Employee ID
              </p>
              <p className="text-[11px] text-slate-600 mt-0.5">
                {scanSummary ??
                  'Capture or upload a physical leave card, appointment sheet, or ID to auto-fill fields below.'}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setIsScannerOpen(true)}
                data-testid="employee-form-scan-button"
                className="min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#1E3A5F] rounded-md hover:bg-[#294973] transition-colors cursor-pointer"
              >
                <ScanLine className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Scan Image</span>
              </button>
              {onOpenFullCardScanner && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenFullCardScanner();
                  }}
                  data-testid="employee-form-full-scan-button"
                  className="min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#1E3A5F] bg-white border border-slate-300 rounded-md hover:bg-slate-100 transition-colors cursor-pointer"
                >
                  <span>Full Card + Rows</span>
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="sm:col-span-2">
              <label htmlFor="emp-name" className="block text-xs font-medium text-slate-700 mb-1">
                Employee Name <span className="text-red-600">*</span>
              </label>
              <input
                id="emp-name"
                type="text"
                required
                value={form.name}
                onChange={(e) => {
                  setForm((prev) => ({ ...prev, name: e.target.value }));
                  if (errors.name) setErrors((prev) => ({ ...prev, name: '' }));
                }}
                placeholder="LASTNAME, FIRSTNAME M."
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20 focus:border-[#1E3A5F]"
              />
              {errors.name && <p className="mt-1 text-xs text-red-600">{errors.name}</p>}
            </div>

            <div>
              <label htmlFor="emp-card-no" className="block text-xs font-medium text-slate-700 mb-1">
                Card Number
              </label>
              <input
                id="emp-card-no"
                type="text"
                value={form.cardNumber}
                onChange={(e) => setForm((prev) => ({ ...prev, cardNumber: e.target.value }))}
                placeholder="1"
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20 focus:border-[#1E3A5F]"
              />
            </div>

            <div className="sm:col-span-3">
              <label htmlFor="emp-email" className="block text-xs font-medium text-slate-700 mb-1">
                Employee Email Address (Read-Only Access)
              </label>
              <input
                id="emp-email"
                type="email"
                value={form.employeeEmail ?? ''}
                onChange={(e) => {
                  setForm((prev) => ({ ...prev, employeeEmail: e.target.value }));
                  if (errors.employeeEmail) setErrors((prev) => ({ ...prev, employeeEmail: '' }));
                }}
                placeholder="employee@example.com (optional)"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20 focus:border-[#1E3A5F]"
              />
              <p className="mt-1 text-[11px] text-slate-500">
                Optional: enter the employee&apos;s email address so they can sign in with Google or Email &amp; Password to view only their own leave card in read-only mode.
              </p>
              {errors.employeeEmail && (
                <p className="mt-1 text-xs text-red-600">{errors.employeeEmail}</p>
              )}
            </div>

            <div>
              <label htmlFor="emp-position" className="block text-xs font-medium text-slate-700 mb-1">
                Position <span className="text-red-600">*</span>
              </label>
              <input
                id="emp-position"
                type="text"
                required
                value={form.position}
                onChange={(e) => {
                  setForm((prev) => ({ ...prev, position: e.target.value }));
                  if (errors.position) setErrors((prev) => ({ ...prev, position: '' }));
                }}
                placeholder="CLERK III"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20 focus:border-[#1E3A5F]"
              />
              {errors.position && <p className="mt-1 text-xs text-red-600">{errors.position}</p>}
            </div>

            <div>
              <label htmlFor="emp-status" className="block text-xs font-medium text-slate-700 mb-1">
                Employment Status <span className="text-red-600">*</span>
              </label>
              <select
                id="emp-status"
                value={form.employmentStatus}
                onChange={(e) => setForm((prev) => ({ ...prev, employmentStatus: e.target.value }))}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20 focus:border-[#1E3A5F]"
              >
                <option value="Permanent">Permanent</option>
                <option value="Temporary">Temporary</option>
                <option value="Casual">Casual</option>
                <option value="Job Order">Job Order</option>
              </select>
              {errors.employmentStatus && (
                <p className="mt-1 text-xs text-red-600">{errors.employmentStatus}</p>
              )}
            </div>

            <div>
              <label htmlFor="emp-civil" className="block text-xs font-medium text-slate-700 mb-1">
                Civil Status
              </label>
              <select
                id="emp-civil"
                value={form.civilStatus}
                onChange={(e) => setForm((prev) => ({ ...prev, civilStatus: e.target.value }))}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20 focus:border-[#1E3A5F]"
              >
                <option value="Single">Single</option>
                <option value="Married">Married</option>
                <option value="Widowed">Widowed</option>
                <option value="Separated">Separated</option>
              </select>
            </div>

            <div>
              <label htmlFor="emp-entrance" className="block text-xs font-medium text-slate-700 mb-1">
                Entrance to Duty
              </label>
              <input
                id="emp-entrance"
                type="text"
                value={form.entranceToDuty}
                onChange={(e) => setForm((prev) => ({ ...prev, entranceToDuty: e.target.value }))}
                placeholder="July 20, 2015"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20 focus:border-[#1E3A5F]"
              />
            </div>

            <div>
              <label htmlFor="emp-office" className="block text-xs font-medium text-slate-700 mb-1">
                Directorate / Office
              </label>
              <input
                id="emp-office"
                type="text"
                value={form.directorateOffice}
                onChange={(e) => setForm((prev) => ({ ...prev, directorateOffice: e.target.value }))}
                placeholder="DDN"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20 focus:border-[#1E3A5F]"
              />
            </div>

            <div>
              <label htmlFor="emp-section" className="block text-xs font-medium text-slate-700 mb-1">
                Branch Section
              </label>
              <select
                id="emp-section"
                value={form.section ?? ''}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    section: normalizeSectionCode(e.target.value),
                  }))
                }
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20 focus:border-[#1E3A5F]"
              >
                <option value="">Unassigned</option>
                {NFA_SECTIONS.map((sec) => (
                  <option key={sec.code} value={sec.code}>
                    {sec.code} — {sec.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="pt-4 border-t border-slate-200">
            <h3 className="text-xs font-semibold text-slate-700 mb-3">
              Balance Brought Forward (Opening Credits)
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="emp-init-vl" className="block text-xs font-medium text-slate-700 mb-1">
                  Initial Vacation Leave Balance
                </label>
                <input
                  id="emp-init-vl"
                  type="number"
                  step="0.001"
                  min="0"
                  value={form.initialVlBalance}
                  onChange={(e) => {
                    setForm((prev) => ({ ...prev, initialVlBalance: e.target.value }));
                    if (errors.initialVlBalance) {
                      setErrors((prev) => ({ ...prev, initialVlBalance: '' }));
                    }
                  }}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20 focus:border-[#1E3A5F]"
                />
                {errors.initialVlBalance && (
                  <p className="mt-1 text-xs text-red-600">{errors.initialVlBalance}</p>
                )}
              </div>

              <div>
                <label htmlFor="emp-init-sl" className="block text-xs font-medium text-slate-700 mb-1">
                  Initial Sick Leave Balance
                </label>
                <input
                  id="emp-init-sl"
                  type="number"
                  step="0.001"
                  min="0"
                  value={form.initialSlBalance}
                  onChange={(e) => {
                    setForm((prev) => ({ ...prev, initialSlBalance: e.target.value }));
                    if (errors.initialSlBalance) {
                      setErrors((prev) => ({ ...prev, initialSlBalance: '' }));
                    }
                  }}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20 focus:border-[#1E3A5F]"
                />
                {errors.initialSlBalance && (
                  <p className="mt-1 text-xs text-red-600">{errors.initialSlBalance}</p>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-200">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-100 hover:text-slate-900 hover:border-slate-400 transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-sm font-medium text-white bg-[#1E3A5F] rounded-md hover:bg-[#294973] active:bg-[#162D4A] transition-colors cursor-pointer"
            >
              {editingEmployee ? 'Save Changes' : 'Create Leave Card'}
            </button>
          </div>
        </form>
      </div>
      <CredentialScannerModal
        isOpen={isScannerOpen}
        target="employee-card"
        title="Scan Employee Leave Card"
        subtitle="Capture or upload an ID badge, leave card, or appointment paper to auto-fill matching fields."
        onClose={() => setIsScannerOpen(false)}
        onDetected={handleScannedEmployeeCredentials}
      />
    </div>
  );
}
