import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  Check,
  ChevronRight,
  Copy,
  Download,
  Loader2,
  Printer,
  QrCode,
  Search,
  X,
} from 'lucide-react';
import type { Employee } from '../types/leave';
import { validateEmployeeNameQuery } from '../utils/employeeNameAuth';
import {
  buildEmployeeQrFilename,
  buildEmployeeQrUrl,
  filterEmployeesForQrGenerator,
} from '../utils/employeeQrCode';
import { findEmployeeCandidatesByNameInFirestore } from '../utils/firestoreLedger';
import {
  generateBrandedQrDataUrl,
  generateEmployeeQrCardPng,
} from '../utils/qrCodeGenerator';
import { isPrivatePreviewHost } from '../utils/remoteScanSession';

interface EmployeeQrModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** Provided when an admin is signed in (instant in-memory surname filtering). */
  employees?: Employee[];
  /** Optional pre-selected employee (immediately generates their QR code). */
  initialEmployee?: Employee | null;
  /** When true (e.g. read-only employee viewing their own card), hides the search picker. */
  singleEmployeeOnly?: boolean;
}

export function EmployeeQrModal({
  isOpen,
  onClose,
  employees,
  initialEmployee = null,
  singleEmployeeOnly = false,
}: EmployeeQrModalProps) {
  const isAdminMode = Array.isArray(employees);
  const [query, setQuery] = useState('');
  const [selectedEmployee, setSelectedEmployee] = useState<Employee | null>(null);
  const [lookupMatches, setLookupMatches] = useState<Employee[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searchHint, setSearchHint] = useState<string | null>(null);

  const [qrUrl, setQrUrl] = useState<string | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [isGeneratingQr, setIsGeneratingQr] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const [qrError, setQrError] = useState<string | null>(null);
  const [hasCopiedLink, setHasCopiedLink] = useState(false);

  const requestIdRef = useRef(0);
  const copyTimerRef = useRef<number | null>(null);
  const isPrivateHost =
    typeof window !== 'undefined' && isPrivatePreviewHost(window.location.hostname);

  const clearPrintAttribute = useCallback(() => {
    if (typeof document !== 'undefined') {
      document.body.removeAttribute('data-print-qr');
    }
  }, []);

  const generateForEmployee = useCallback(async (employee: Employee) => {
    const reqId = ++requestIdRef.current;
    setSelectedEmployee(employee);
    setSearchError(null);
    setSearchHint(null);
    setQrError(null);
    setHasCopiedLink(false);
    setIsGeneratingQr(true);
    setQrDataUrl(null);

    try {
      const url = buildEmployeeQrUrl({
        origin: window.location.origin,
        pathname: window.location.pathname,
        employeeId: employee.id,
      });
      setQrUrl(url);
      const dataUrl = await generateBrandedQrDataUrl(url);
      if (requestIdRef.current !== reqId) return;
      setQrDataUrl(dataUrl);
    } catch (err) {
      if (requestIdRef.current !== reqId) return;
      setQrUrl(null);
      setQrDataUrl(null);
      setQrError(
        err instanceof Error
          ? err.message
          : 'Could not generate a QR code for this employee right now.',
      );
    } finally {
      if (requestIdRef.current === reqId) {
        setIsGeneratingQr(false);
      }
    }
  }, []);

  useEffect(() => {
    if (!isOpen) {
      requestIdRef.current += 1;
      clearPrintAttribute();
      return;
    }
    setQuery(initialEmployee ? initialEmployee.name : '');
    setLookupMatches([]);
    setIsSearching(false);
    setSearchError(null);
    setSearchHint(null);
    setQrError(null);
    setHasCopiedLink(false);

    if (initialEmployee) {
      void generateForEmployee(initialEmployee);
    } else {
      setSelectedEmployee(null);
      setQrUrl(null);
      setQrDataUrl(null);
      setIsGeneratingQr(false);
    }

    return () => {
      requestIdRef.current += 1;
      clearPrintAttribute();
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
        copyTimerRef.current = null;
      }
    };
  }, [clearPrintAttribute, generateForEmployee, initialEmployee, isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const adminFilteredEmployees = useMemo(() => {
    if (!employees) return [];
    return filterEmployeesForQrGenerator(employees, query);
  }, [employees, query]);

  const handleSubmitSearch = async (e: FormEvent) => {
    e.preventDefault();
    setSearchError(null);
    setSearchHint(null);
    setQrError(null);

    const trimmed = query.trim();
    if (isAdminMode) {
      if (!trimmed) {
        setSearchError('Enter an employee surname or select an employee below.');
        return;
      }
      if (adminFilteredEmployees.length === 0) {
        setSearchError(`No employee matched "${trimmed}".`);
        setSelectedEmployee(null);
        setQrDataUrl(null);
        setQrUrl(null);
        return;
      }
      if (adminFilteredEmployees.length === 1) {
        await generateForEmployee(adminFilteredEmployees[0]);
        return;
      }
      setSearchHint(
        `${adminFilteredEmployees.length} employees match "${trimmed}". Select one below to generate their QR code.`,
      );
      setSelectedEmployee(null);
      setQrDataUrl(null);
      setQrUrl(null);
      return;
    }

    // Public surname lookup (reuses existing email-redacted Firestore lookup)
    const validationError = validateEmployeeNameQuery(trimmed);
    if (validationError) {
      setSearchError(validationError.replace('your ', 'an employee ').replace('Enter your', 'Enter an employee'));
      return;
    }

    setIsSearching(true);
    setLookupMatches([]);
    setSelectedEmployee(null);
    setQrDataUrl(null);
    setQrUrl(null);
    try {
      const { candidates, resolvedEmployees } =
        await findEmployeeCandidatesByNameInFirestore(trimmed);
      if (candidates.length === 0) {
        setSearchError(
          `No employee record found for "${trimmed}". Try entering the surname only (e.g. AMOYAN).`,
        );
        return;
      }
      if (candidates.length === 1) {
        const target = resolvedEmployees[0] ?? candidates[0];
        await generateForEmployee(target);
        return;
      }
      setLookupMatches(candidates);
      setSearchHint(
        `${candidates.length} employees share this name. Select one below to generate their QR code.`,
      );
    } catch {
      setSearchError('Unable to look up employee records right now. Check your connection and try again.');
    } finally {
      setIsSearching(false);
    }
  };

  const handleDownloadPng = async () => {
    if (!selectedEmployee || !qrDataUrl || isDownloading) return;
    setIsDownloading(true);
    setQrError(null);
    try {
      const cardDataUrl = await generateEmployeeQrCardPng({
        qrDataUrl,
        employeeName: selectedEmployee.name,
        cardNumber: selectedEmployee.cardNumber,
        position: selectedEmployee.position,
        section: selectedEmployee.section,
      });
      const link = document.createElement('a');
      link.href = cardDataUrl;
      link.download = buildEmployeeQrFilename(selectedEmployee.name, selectedEmployee.cardNumber);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } catch {
      setQrError('Could not download the QR image. Please try again.');
    } finally {
      setIsDownloading(false);
    }
  };

  const handleCopyLink = async () => {
    if (!qrUrl) return;
    try {
      await navigator.clipboard.writeText(qrUrl);
      setHasCopiedLink(true);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setHasCopiedLink(false);
        copyTimerRef.current = null;
      }, 2000);
    } catch {
      setQrError('Could not copy automatically. Copy the link from the QR screen instead.');
    }
  };

  const handlePrintQr = () => {
    if (!selectedEmployee || !qrDataUrl || typeof window === 'undefined') return;
    document.body.setAttribute('data-print-qr', 'true');
    const cleanup = () => {
      clearPrintAttribute();
      window.removeEventListener('afterprint', cleanup);
    };
    window.addEventListener('afterprint', cleanup);
    window.requestAnimationFrame(() => {
      window.print();
    });
  };

  if (!isOpen) return null;

  const visiblePickerList = isAdminMode ? adminFilteredEmployees : lookupMatches;
  const showPicker = !singleEmployeeOnly && !selectedEmployee;

  return (
    <>
      <div
        className="no-print fixed inset-0 z-[60] flex items-center justify-center p-4 bg-slate-900/60"
        role="dialog"
        aria-modal="true"
        aria-labelledby="employee-qr-modal-title"
        data-testid="employee-qr-modal"
        onClick={(e) => {
          if (e.target === e.currentTarget) {
            onClose();
          }
        }}
      >
        <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden max-h-[92vh] flex flex-col">
          <div className="flex items-start justify-between gap-2 px-5 py-4 border-b border-slate-200 bg-slate-50 shrink-0">
            <div className="min-w-0">
              <h2
                id="employee-qr-modal-title"
                className="text-base font-semibold text-slate-900 flex items-center gap-2"
              >
                <QrCode className="w-4 h-4 text-[#1E3A5F] shrink-0" aria-hidden="true" />
                <span className="truncate">Employee QR Code</span>
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {singleEmployeeOnly
                  ? 'Scan this QR code to open this leave card directly.'
                  : 'Enter a surname to generate a QR code that opens the employee\u2019s leave card directly.'}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close employee QR code modal"
              className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 rounded-md transition-colors cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          <div className="p-5 space-y-4 overflow-y-auto">
            {!singleEmployeeOnly && (
              <form onSubmit={(e) => void handleSubmitSearch(e)} noValidate className="space-y-2.5">
                <label
                  htmlFor="employee-qr-surname-input"
                  className="block text-xs font-medium text-slate-700"
                >
                  Employee Surname or Full Name
                </label>
                <div className="flex items-center gap-2">
                  <div className="relative flex-1 min-w-0">
                    <Search
                      className="w-4 h-4 text-slate-400 pointer-events-none absolute left-3 top-1/2 -translate-y-1/2"
                      aria-hidden="true"
                    />
                    <input
                      id="employee-qr-surname-input"
                      data-testid="employee-qr-input"
                      type="text"
                      value={query}
                      onChange={(e) => {
                        setQuery(e.target.value);
                        if (searchError) setSearchError(null);
                        if (searchHint) setSearchHint(null);
                        if (selectedEmployee) {
                          requestIdRef.current += 1;
                          setSelectedEmployee(null);
                          setQrDataUrl(null);
                          setQrUrl(null);
                        }
                      }}
                      placeholder="e.g. AMOYAN"
                      className="w-full min-h-[42px] pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20 focus:border-[#1E3A5F]"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={isSearching || isGeneratingQr}
                    data-testid="employee-qr-generate-button"
                    className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#1E3A5F] rounded-lg hover:bg-[#294973] active:bg-[#162D4A] disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {isSearching ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                        <span>Finding...</span>
                      </>
                    ) : (
                      <>
                        <QrCode className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Generate QR</span>
                      </>
                    )}
                  </button>
                </div>
              </form>
            )}

            {(searchError || qrError) && (
              <div
                role="alert"
                data-testid="employee-qr-error"
                className="flex items-start gap-2 p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 leading-relaxed"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" aria-hidden="true" />
                <span>{searchError || qrError}</span>
              </div>
            )}

            {searchHint && !selectedEmployee && (
              <p className="text-xs font-medium text-[#1E3A5F] bg-[#1E3A5F]/[0.06] border border-[#1E3A5F]/15 rounded-lg px-3 py-2">
                {searchHint}
              </p>
            )}

            {showPicker && visiblePickerList.length > 0 && (
              <div className="space-y-1.5" data-testid="employee-qr-match-list">
                <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                  {isAdminMode
                    ? query.trim()
                      ? `Matching Employees (${visiblePickerList.length})`
                      : `Select an Employee (${visiblePickerList.length})`
                    : `Matching Employees (${visiblePickerList.length})`}
                </p>
                <div className="max-h-56 overflow-y-auto space-y-1.5 pr-0.5">
                  {visiblePickerList.map((emp) => (
                    <button
                      key={emp.id}
                      type="button"
                      onClick={() => {
                        setQuery(emp.name);
                        void generateForEmployee(emp);
                      }}
                      className="w-full min-h-[48px] px-3 py-2 text-left bg-slate-50 hover:bg-[#1E3A5F]/[0.06] border border-slate-200 hover:border-[#1E3A5F]/40 rounded-lg flex items-center justify-between gap-2.5 transition-colors cursor-pointer"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900 truncate">{emp.name}</p>
                        <p className="text-[11px] text-slate-500 truncate mt-0.5">
                          Card #{emp.cardNumber || '—'}
                          {emp.position ? ` · ${emp.position}` : ''}
                          {emp.section ? ` · ${emp.section}` : ''}
                        </p>
                      </div>
                      <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                    </button>
                  ))}
                </div>
              </div>
            )}

            {showPicker && isAdminMode && query.trim() && visiblePickerList.length === 0 && !searchError && (
              <p className="text-xs text-slate-500 text-center py-4">
                No employees match &ldquo;{query.trim()}&rdquo;.
              </p>
            )}

            {selectedEmployee && (
              <div
                data-testid="employee-qr-result"
                className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 sm:p-5 text-center space-y-3.5"
              >
                {isGeneratingQr ? (
                  <div className="py-12 flex flex-col items-center justify-center gap-2">
                    <Loader2 className="w-6 h-6 animate-spin text-[#1E3A5F]" aria-hidden="true" />
                    <p className="text-xs font-semibold text-slate-700">Generating QR code...</p>
                  </div>
                ) : qrDataUrl ? (
                  <>
                    <div className="inline-flex items-center justify-center p-2.5 bg-white border border-slate-200 rounded-xl shadow-xs">
                      <img
                        src={qrDataUrl}
                        alt={`NFA leave card QR code for ${selectedEmployee.name}`}
                        width={224}
                        height={224}
                        data-testid="employee-qr-image"
                        className="block w-[224px] h-[224px]"
                      />
                    </div>

                    <div className="space-y-0.5">
                      <p className="text-sm font-bold text-slate-900 break-words">
                        {selectedEmployee.name}
                      </p>
                      <p className="text-xs text-slate-600">
                        Card #{selectedEmployee.cardNumber || '—'}
                        {selectedEmployee.position ? ` · ${selectedEmployee.position}` : ''}
                        {selectedEmployee.section ? ` · ${selectedEmployee.section}` : ''}
                      </p>
                      <p className="text-[11px] text-slate-500 pt-1">
                        Scan with your phone&apos;s camera or the in-app scanner to open this leave card directly.
                      </p>
                    </div>

                    <div className="grid grid-cols-3 gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => void handleDownloadPng()}
                        disabled={isDownloading}
                        data-testid="employee-qr-download-button"
                        className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-semibold text-white bg-[#1E3A5F] rounded-lg hover:bg-[#294973] disabled:opacity-60 whitespace-nowrap cursor-pointer"
                      >
                        {isDownloading ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                        ) : (
                          <Download className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                        <span>Download</span>
                      </button>

                      <button
                        type="button"
                        onClick={handlePrintQr}
                        data-testid="employee-qr-print-button"
                        className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 whitespace-nowrap cursor-pointer"
                      >
                        <Printer className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Print</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => void handleCopyLink()}
                        data-testid="employee-qr-copy-button"
                        className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 whitespace-nowrap cursor-pointer"
                      >
                        {hasCopiedLink ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
                            <span className="text-emerald-700">Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Copy Link</span>
                          </>
                        )}
                      </button>
                    </div>

                    {isPrivateHost && (
                      <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-2.5 py-1.5 leading-relaxed">
                        Generate from your public published or GitHub Pages link before printing so any phone can open this QR code.
                      </p>
                    )}

                    {!singleEmployeeOnly && (
                      <button
                        type="button"
                        onClick={() => {
                          requestIdRef.current += 1;
                          setSelectedEmployee(null);
                          setQrDataUrl(null);
                          setQrUrl(null);
                          setQrError(null);
                          setQuery('');
                        }}
                        className="text-xs font-medium text-[#1E3A5F] hover:underline cursor-pointer"
                      >
                        Generate for another employee
                      </button>
                    )}
                  </>
                ) : null}
              </div>
            )}
          </div>
        </div>
      </div>

      {selectedEmployee &&
        qrDataUrl &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            data-print-qr-sheet="true"
            className="hidden fixed inset-0 bg-white items-center justify-center p-8"
          >
            <div className="w-[340px] border-2 border-slate-300 rounded-xl overflow-hidden text-center bg-white">
              <div className="bg-[#1E3A5F] text-white px-5 py-4">
                <p className="text-[11px] font-semibold tracking-widest uppercase text-slate-200">
                  National Food Authority
                </p>
                <p className="text-base font-bold mt-0.5">Employee Leave Card QR</p>
              </div>
              <div className="p-6 space-y-3">
                <img
                  src={qrDataUrl}
                  alt={`QR code for ${selectedEmployee.name}`}
                  className="w-60 h-60 mx-auto block"
                />
                <div className="space-y-0.5 pt-1">
                  <p className="text-base font-bold text-slate-900">{selectedEmployee.name}</p>
                  <p className="text-xs text-slate-600">
                    Card #{selectedEmployee.cardNumber || '—'}
                    {selectedEmployee.position ? ` · ${selectedEmployee.position}` : ''}
                    {selectedEmployee.section ? ` · ${selectedEmployee.section}` : ''}
                  </p>
                </div>
                <p className="text-[11px] text-slate-500 pt-1">
                  Scan with your phone camera to open this leave card
                </p>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
