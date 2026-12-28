import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Plus, ScanLine, X } from 'lucide-react';
import type {
  CivilStatusHistoryEntry,
  Employee,
  EmployeeFormInput,
  EmployeeSectionCode,
  NameHistoryEntry,
  PositionHistoryEntry,
} from '../types/leave';
import {
  areCivilStatusesEquivalent,
  reconcileFormCivilStatusHistory,
  sanitizeCivilStatusHistory,
} from '../utils/civilStatusHistory';
import type { ScannedCredentialFields } from '../utils/credentialScanner';
import { parseLeaveInput, validateEmployeeForm } from '../utils/leaveCalculator';
import {
  areNamesEquivalent,
  reconcileFormNameHistory,
  sanitizeNameHistory,
} from '../utils/nameHistory';
import {
  arePositionsEquivalent,
  reconcileFormPositionHistory,
  sanitizePositionHistory,
} from '../utils/positionHistory';
import { resolvePreservedCardNumber } from '../utils/rosterSync';
import { NFA_SECTIONS, normalizeSectionCode } from '../utils/sections';
import { CivilStatusHistoryEditor } from './CivilStatusHistoryEditor';
import { CredentialScannerModal } from './CredentialScannerModal';
import { NameHistoryEditor } from './NameHistoryEditor';
import { PositionHistoryEditor } from './PositionHistoryEditor';

interface AddEmployeeModalProps {
  isOpen: boolean;
  editingEmployee: Employee | null;
  nextCardNumber: string;
  onClose: () => void;
  onOpenFullCardScanner?: () => void;
  onSave: (data: {
    cardNumber: string;
    name: string;
    nameHistory?: NameHistoryEntry[];
    employeeEmail: string;
    position: string;
    positionHistory?: PositionHistoryEntry[];
    employmentStatus: string;
    civilStatus: string;
    civilStatusHistory?: CivilStatusHistoryEntry[];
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
  const [positionHistory, setPositionHistory] = useState<PositionHistoryEntry[]>(() =>
    sanitizePositionHistory(editingEmployee?.positionHistory ?? []),
  );
  const [showHistoryEditor, setShowHistoryEditor] = useState(
    () => (editingEmployee?.positionHistory?.length ?? 0) > 0,
  );
  const [preserveOriginalAsPrevious, setPreserveOriginalAsPrevious] = useState(true);
  const [newPositionEffectiveDate, setNewPositionEffectiveDate] = useState('');
  const [civilStatusHistory, setCivilStatusHistory] = useState<CivilStatusHistoryEntry[]>(() =>
    sanitizeCivilStatusHistory(editingEmployee?.civilStatusHistory ?? []),
  );
  const [showCivilStatusHistoryEditor, setShowCivilStatusHistoryEditor] = useState(
    () => (editingEmployee?.civilStatusHistory?.length ?? 0) > 0,
  );
  const [preserveOriginalCivilStatus, setPreserveOriginalCivilStatus] = useState(true);
  const [newCivilStatusEffectiveDate, setNewCivilStatusEffectiveDate] = useState('');
  const [nameHistory, setNameHistory] = useState<NameHistoryEntry[]>(() =>
    sanitizeNameHistory(editingEmployee?.nameHistory ?? [], { uppercaseNames: true }),
  );
  const [showNameHistoryEditor, setShowNameHistoryEditor] = useState(
    () => (editingEmployee?.nameHistory?.length ?? 0) > 0,
  );
  const [preserveOriginalName, setPreserveOriginalName] = useState(true);
  const [newNameEffectiveDate, setNewNameEffectiveDate] = useState('');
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
    const initialHistory = sanitizePositionHistory(editingEmployee?.positionHistory ?? []);
    const initialCivilStatusHistory = sanitizeCivilStatusHistory(
      editingEmployee?.civilStatusHistory ?? [],
    );
    const initialNameHistory = sanitizeNameHistory(editingEmployee?.nameHistory ?? [], {
      uppercaseNames: true,
    });
    setForm(getInitialFormState(editingEmployee, nextCardNumber));
    setPositionHistory(initialHistory);
    setShowHistoryEditor(initialHistory.length > 0);
    setPreserveOriginalAsPrevious(true);
    setNewPositionEffectiveDate('');
    setCivilStatusHistory(initialCivilStatusHistory);
    setShowCivilStatusHistoryEditor(initialCivilStatusHistory.length > 0);
    setPreserveOriginalCivilStatus(true);
    setNewCivilStatusEffectiveDate('');
    setNameHistory(initialNameHistory);
    setShowNameHistoryEditor(initialNameHistory.length > 0);
    setPreserveOriginalName(true);
    setNewNameEffectiveDate('');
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
    const firstEntryYear =
      editingEmployee?.entries.find((entry) => entry.year.trim())?.year.trim() ?? '';
    const reconciledHistory = reconcileFormPositionHistory({
      currentPosition: form.position,
      originalPosition: editingEmployee?.position,
      originalEntranceToDuty: editingEmployee?.entranceToDuty || firstEntryYear,
      originalCardNumber: editingEmployee?.cardNumber,
      history: positionHistory,
      preserveOriginalAsPrevious,
      newPositionEffectiveDate,
      currentCardNumber: form.cardNumber.trim() || nextCardNumber,
    });
    const hadExistingHistory = (editingEmployee?.positionHistory?.length ?? 0) > 0;
    const reconciledCivilStatusHistory = reconcileFormCivilStatusHistory({
      currentCivilStatus: form.civilStatus,
      originalCivilStatus: editingEmployee?.civilStatus,
      originalEntranceToDuty: editingEmployee?.entranceToDuty || firstEntryYear,
      originalCardNumber: editingEmployee?.cardNumber,
      history: civilStatusHistory,
      preserveOriginalAsPrevious: preserveOriginalCivilStatus,
      newCivilStatusEffectiveDate,
      currentCardNumber: form.cardNumber.trim() || nextCardNumber,
    });
    const hadExistingCivilStatusHistory =
      (editingEmployee?.civilStatusHistory?.length ?? 0) > 0;
    const reconciledNameHistory = reconcileFormNameHistory({
      currentName: form.name,
      originalName: editingEmployee?.name,
      originalEntranceToDuty: editingEmployee?.entranceToDuty || firstEntryYear,
      originalCardNumber: editingEmployee?.cardNumber,
      history: nameHistory,
      preserveOriginalAsPrevious: preserveOriginalName,
      newNameEffectiveDate,
      currentCardNumber: form.cardNumber.trim() || nextCardNumber,
    });
    const hadExistingNameHistory = (editingEmployee?.nameHistory?.length ?? 0) > 0;

    onSave({
      cardNumber: form.cardNumber.trim() || nextCardNumber,
      name: form.name.trim().toUpperCase(),
      ...(hadExistingNameHistory || reconciledNameHistory.length > 0
        ? { nameHistory: reconciledNameHistory }
        : {}),
      employeeEmail: (form.employeeEmail ?? '').trim().toLowerCase(),
      position: form.position.trim().toUpperCase(),
      ...(hadExistingHistory || reconciledHistory.length > 0
        ? { positionHistory: reconciledHistory }
        : {}),
      employmentStatus: form.employmentStatus.trim(),
      civilStatus: form.civilStatus.trim(),
      ...(hadExistingCivilStatusHistory || reconciledCivilStatusHistory.length > 0
        ? { civilStatusHistory: reconciledCivilStatusHistory }
        : {}),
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
      cardNumber: resolvePreservedCardNumber({
        existingCardNumber: prev.cardNumber,
        scannedCardNumber: credentials.cardNumber,
        fallbackAlphaCard: prev.cardNumber || nextCardNumber,
      }),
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

        <form onSubmit={handleSubmit} noValidate className="flex flex-col flex-1 min-h-0">
          <div className="p-5 sm:p-6 space-y-5 overflow-y-auto flex-1 min-h-0">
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
                {editingEmployee || positionHistory.length > 0 ? 'Current Position' : 'Position'}{' '}
                <span className="text-red-600">*</span>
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
              <p className="mt-1 text-[11px] text-slate-500">
                Sets the starting year for multi-year Sheets reports (2015–current year).
              </p>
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

          {(() => {
            const originalName = editingEmployee?.name.trim() ?? '';
            const trimmedCurrent = form.name.trim();
            const nameChanged = Boolean(
              originalName &&
                trimmedCurrent &&
                !areNamesEquivalent(originalName, trimmedCurrent),
            );
            const originalAlreadyInHistory =
              nameChanged &&
              nameHistory.some((entry) => areNamesEquivalent(entry.name, originalName));

            if (!nameChanged) return null;

            return (
              <div
                data-testid="edit-name-change-prompt"
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 rounded-md bg-slate-50 border border-[#1E3A5F]/20 text-xs"
              >
                {originalAlreadyInHistory ? (
                  <p className="text-slate-700 font-medium">
                    <span className="font-semibold text-[#1E3A5F]">
                      {trimmedCurrent.toUpperCase()}
                    </span>{' '}
                    will be added to Name History when you save.
                  </p>
                ) : (
                  <label className="inline-flex items-center gap-2 text-slate-800 font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      checked={preserveOriginalName}
                      onChange={(e) => setPreserveOriginalName(e.target.checked)}
                      data-testid="preserve-previous-name-checkbox"
                      className="rounded border-slate-300 text-[#1E3A5F] focus:ring-[#1E3A5F]"
                    />
                    <span>
                      Keep <strong className="font-semibold">{originalName}</strong> as a former
                      ledger name (e.g. maiden name)
                    </span>
                  </label>
                )}

                {(preserveOriginalName || originalAlreadyInHistory) && (
                  <div className="flex items-center gap-2 shrink-0">
                    <label
                      htmlFor="emp-new-name-date"
                      className="text-[11px] font-medium text-slate-600 whitespace-nowrap"
                    >
                      Effective Year / Date
                    </label>
                    <input
                      id="emp-new-name-date"
                      type="text"
                      maxLength={40}
                      value={newNameEffectiveDate}
                      onChange={(e) => setNewNameEffectiveDate(e.target.value)}
                      placeholder="e.g. 2016"
                      className="w-28 px-2.5 py-1 text-xs font-mono bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-1 focus:ring-[#1E3A5F]/30 focus:border-[#1E3A5F]"
                    />
                  </div>
                )}
              </div>
            );
          })()}

          <div className="pt-4 border-t border-slate-200 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-semibold text-slate-700">Name History</h3>
                {showNameHistoryEditor && (
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    List ledger names from oldest to current (e.g. maiden name on older cards,
                    married name on newer cards). Printing uses each card&apos;s matching name.
                  </p>
                )}
              </div>
              {!showNameHistoryEditor && (
                <button
                  type="button"
                  onClick={() => {
                    setShowNameHistoryEditor(true);
                    if (nameHistory.length === 0) {
                      setNameHistory([{ name: '', effectiveDate: '', cardNumber: '' }]);
                    }
                  }}
                  data-testid="toggle-name-history-button"
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#1E3A5F] hover:text-[#294973] hover:underline cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Add former or married name</span>
                </button>
              )}
            </div>

            {showNameHistoryEditor && (
              <NameHistoryEditor
                entries={nameHistory}
                onChange={setNameHistory}
                idPrefix="emp-modal"
              />
            )}
          </div>

          {(() => {
            const originalPosition = editingEmployee?.position.trim() ?? '';
            const trimmedCurrent = form.position.trim();
            const positionChanged = Boolean(
              originalPosition &&
                trimmedCurrent &&
                !arePositionsEquivalent(originalPosition, trimmedCurrent),
            );
            const originalAlreadyInHistory =
              positionChanged &&
              positionHistory.some((entry) =>
                arePositionsEquivalent(entry.position, originalPosition),
              );

            if (!positionChanged) return null;

            return (
              <div
                data-testid="edit-position-change-prompt"
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 rounded-md bg-slate-50 border border-[#1E3A5F]/20 text-xs"
              >
                {originalAlreadyInHistory ? (
                  <p className="text-slate-700 font-medium">
                    <span className="font-semibold text-[#1E3A5F]">
                      {trimmedCurrent.toUpperCase()}
                    </span>{' '}
                    will be added to Position History when you save.
                  </p>
                ) : (
                  <label className="inline-flex items-center gap-2 text-slate-800 font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      checked={preserveOriginalAsPrevious}
                      onChange={(e) => setPreserveOriginalAsPrevious(e.target.checked)}
                      data-testid="preserve-previous-position-checkbox"
                      className="rounded border-slate-300 text-[#1E3A5F] focus:ring-[#1E3A5F]"
                    />
                    <span>
                      Keep <strong className="font-semibold">{originalPosition}</strong> as a
                      previous position
                    </span>
                  </label>
                )}

                {(preserveOriginalAsPrevious || originalAlreadyInHistory) && (
                  <div className="flex items-center gap-2 shrink-0">
                    <label
                      htmlFor="emp-new-pos-date"
                      className="text-[11px] font-medium text-slate-600 whitespace-nowrap"
                    >
                      Effective Year / Date
                    </label>
                    <input
                      id="emp-new-pos-date"
                      type="text"
                      maxLength={40}
                      value={newPositionEffectiveDate}
                      onChange={(e) => setNewPositionEffectiveDate(e.target.value)}
                      placeholder="e.g. 2023"
                      className="w-28 px-2.5 py-1 text-xs font-mono bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-1 focus:ring-[#1E3A5F]/30 focus:border-[#1E3A5F]"
                    />
                  </div>
                )}
              </div>
            );
          })()}

          <div className="pt-4 border-t border-slate-200 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-semibold text-slate-700">Position History</h3>
                {showHistoryEditor && (
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    List positions from oldest to current. Your current position is kept at the end
                    automatically.
                  </p>
                )}
              </div>
              {!showHistoryEditor && (
                <button
                  type="button"
                  onClick={() => {
                    setShowHistoryEditor(true);
                    if (positionHistory.length === 0) {
                      setPositionHistory([{ position: '', effectiveDate: '', cardNumber: '' }]);
                    }
                  }}
                  data-testid="toggle-position-history-button"
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#1E3A5F] hover:text-[#294973] hover:underline cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Add previous or changed position</span>
                </button>
              )}
            </div>

            {showHistoryEditor && (
              <PositionHistoryEditor
                entries={positionHistory}
                onChange={setPositionHistory}
                idPrefix="emp-modal"
              />
            )}
          </div>

          {(() => {
            const originalCivilStatus = editingEmployee?.civilStatus.trim() ?? '';
            const trimmedCurrent = form.civilStatus.trim();
            const civilStatusChanged = Boolean(
              originalCivilStatus &&
                trimmedCurrent &&
                !areCivilStatusesEquivalent(originalCivilStatus, trimmedCurrent),
            );
            const originalAlreadyInHistory =
              civilStatusChanged &&
              civilStatusHistory.some((entry) =>
                areCivilStatusesEquivalent(entry.civilStatus, originalCivilStatus),
              );

            if (!civilStatusChanged) return null;

            return (
              <div
                data-testid="edit-civil-status-change-prompt"
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 rounded-md bg-slate-50 border border-[#1E3A5F]/20 text-xs"
              >
                {originalAlreadyInHistory ? (
                  <p className="text-slate-700 font-medium">
                    <span className="font-semibold text-[#1E3A5F]">{trimmedCurrent}</span> will be
                    added to Civil Status History when you save.
                  </p>
                ) : (
                  <label className="inline-flex items-center gap-2 text-slate-800 font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      checked={preserveOriginalCivilStatus}
                      onChange={(e) => setPreserveOriginalCivilStatus(e.target.checked)}
                      data-testid="preserve-previous-civil-status-checkbox"
                      className="rounded border-slate-300 text-[#1E3A5F] focus:ring-[#1E3A5F]"
                    />
                    <span>
                      Keep <strong className="font-semibold">{originalCivilStatus}</strong> as a
                      previous civil status
                    </span>
                  </label>
                )}

                {(preserveOriginalCivilStatus || originalAlreadyInHistory) && (
                  <div className="flex items-center gap-2 shrink-0">
                    <label
                      htmlFor="emp-new-civil-date"
                      className="text-[11px] font-medium text-slate-600 whitespace-nowrap"
                    >
                      Effective Year / Date
                    </label>
                    <input
                      id="emp-new-civil-date"
                      type="text"
                      maxLength={40}
                      value={newCivilStatusEffectiveDate}
                      onChange={(e) => setNewCivilStatusEffectiveDate(e.target.value)}
                      placeholder="e.g. Nov 2022"
                      className="w-28 px-2.5 py-1 text-xs font-mono bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-1 focus:ring-[#1E3A5F]/30 focus:border-[#1E3A5F]"
                    />
                  </div>
                )}
              </div>
            );
          })()}

          <div className="pt-4 border-t border-slate-200 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-semibold text-slate-700">Civil Status History</h3>
                {showCivilStatusHistoryEditor && (
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    List civil statuses from oldest to current. Your current status is kept at the
                    end automatically.
                  </p>
                )}
              </div>
              {!showCivilStatusHistoryEditor && (
                <button
                  type="button"
                  onClick={() => {
                    setShowCivilStatusHistoryEditor(true);
                    if (civilStatusHistory.length === 0) {
                      setCivilStatusHistory([
                        { civilStatus: '', effectiveDate: '', cardNumber: '' },
                      ]);
                    }
                  }}
                  data-testid="toggle-civil-status-history-button"
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#1E3A5F] hover:text-[#294973] hover:underline cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Add previous or changed civil status</span>
                </button>
              )}
            </div>

            {showCivilStatusHistoryEditor && (
              <CivilStatusHistoryEditor
                entries={civilStatusHistory}
                onChange={setCivilStatusHistory}
                idPrefix="emp-modal"
              />
            )}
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

          </div>

          <div className="flex items-center justify-end gap-3 px-5 sm:px-6 py-3.5 border-t border-slate-200 bg-slate-50/70 shrink-0">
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
