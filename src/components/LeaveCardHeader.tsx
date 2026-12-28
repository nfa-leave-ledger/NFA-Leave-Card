import { useState } from 'react';
import { Download, Pencil, Printer, QrCode, ScanLine, Trash2, UserRound } from 'lucide-react';
import type { Employee, LeaveBalanceSummary, UserProfile } from '../types/leave';
import {
  formatPreviousCivilStatusesFull,
  formatPreviousCivilStatusesShort,
} from '../utils/civilStatusHistory';
import { formatLeaveBalance } from '../utils/leaveCalculator';
import {
  formatPreviousNamesFull,
  formatPreviousNamesShort,
} from '../utils/nameHistory';
import {
  formatPreviousPositionsFull,
  formatPreviousPositionsShort,
} from '../utils/positionHistory';
import { getSafeAvatarSrc } from '../utils/profileHelpers';
import { EmployeeInfoModal, getEmployeeInitials } from './EmployeeInfoModal';
import { NfaLogo } from './NfaLogo';

interface LeaveCardHeaderProps {
  employee: Employee;
  summary: LeaveBalanceSummary;
  linkedProfile?: UserProfile | null;
  readOnly?: boolean;
  onEditEmployee: () => void;
  onScanFullLeaveCard?: () => void;
  onEditProfile?: () => void;
  onExportCard: () => void;
  onPrintCard?: () => void;
  onOpenEmployeeQr?: () => void;
  onDeleteEmployee: () => void;
}

export function LeaveCardHeader({
  employee,
  summary,
  linkedProfile = null,
  readOnly = false,
  onEditEmployee,
  onScanFullLeaveCard,
  onEditProfile,
  onExportCard,
  onPrintCard,
  onOpenEmployeeQr,
  onDeleteEmployee,
}: LeaveCardHeaderProps) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [isInfoModalOpen, setIsInfoModalOpen] = useState(false);

  const avatarSrc = getSafeAvatarSrc(linkedProfile?.customPhotoURL, linkedProfile?.photoURL);
  const initials = getEmployeeInitials(employee.name);
  const previousPositionShort = formatPreviousPositionsShort(
    employee.position,
    employee.positionHistory,
  );
  const previousPositionFull = formatPreviousPositionsFull(
    employee.position,
    employee.positionHistory,
  );
  const previousCivilStatusShort = formatPreviousCivilStatusesShort(
    employee.civilStatus,
    employee.civilStatusHistory,
  );
  const previousCivilStatusFull = formatPreviousCivilStatusesFull(
    employee.civilStatus,
    employee.civilStatusHistory,
  );
  const previousNameShort = formatPreviousNamesShort(employee.name, employee.nameHistory);
  const previousNameFull = formatPreviousNamesFull(employee.name, employee.nameHistory);

  return (
    <section className="w-full min-w-0 bg-white border border-slate-200 rounded-lg overflow-hidden">
      {/* Institutional Banner matching NFA Leave Card */}
      <div className="px-4 sm:px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4 bg-slate-50/70">
        <div className="flex items-center gap-3.5">
          <NfaLogo className="w-11 h-11" />
          <div>
            <p className="text-xs font-semibold tracking-wider text-slate-600 uppercase">
              National Food Authority
            </p>
            <h1 className="text-lg sm:text-xl font-bold text-slate-900 tracking-tight">
              Employee&apos;s Leave Card
            </h1>
          </div>
        </div>

        <div className="w-full sm:w-auto flex flex-col sm:flex-row sm:items-center gap-3">
          <div className="w-full sm:w-auto flex items-center justify-between sm:justify-end gap-3 min-w-0">
            <div className="text-left sm:text-right sm:pr-1 shrink-0">
              <span className="block text-[11px] font-medium text-slate-500">Card No.</span>
              <span className="text-base font-mono font-semibold tabular-nums text-slate-900">
                {employee.cardNumber || '—'}
              </span>
            </div>

            <button
              type="button"
              onClick={() => setIsInfoModalOpen(true)}
              aria-label={`View profile information for ${employee.name}`}
              title="Click or tap to view employee profile & contact info"
              data-testid="employee-card-profile-face"
              className="no-print group inline-flex items-center gap-2.5 min-h-[44px] min-w-0 max-w-[240px] sm:max-w-[260px] p-1 pr-3.5 rounded-full bg-white border border-slate-200 hover:border-[#1E3A5F]/40 hover:bg-slate-50 shadow-xs transition-all cursor-pointer"
            >
              {avatarSrc ? (
                <img
                  src={avatarSrc}
                  alt={employee.name}
                  referrerPolicy="no-referrer"
                  className="w-10 h-10 rounded-full object-cover border border-slate-200 shrink-0"
                />
              ) : (
                <div className="w-10 h-10 rounded-full bg-[#1E3A5F]/10 text-[#1E3A5F] border border-[#1E3A5F]/20 flex items-center justify-center font-semibold text-sm shrink-0">
                  {initials || <UserRound className="w-5 h-5" aria-hidden="true" />}
                </div>
              )}
              <div className="text-left min-w-0 flex-1">
                <span className="block text-[11px] font-semibold text-slate-800 group-hover:text-[#1E3A5F] leading-tight truncate">
                  {employee.name}
                </span>
                <span className="block text-[10px] text-slate-500 leading-tight mt-0.5 truncate">
                  Tap for info
                </span>
              </div>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 no-print">
            {!readOnly && (
              <button
                type="button"
                onClick={onEditEmployee}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-100 hover:text-slate-900 hover:border-slate-400 transition-colors whitespace-nowrap cursor-pointer"
              >
                <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Edit Details</span>
              </button>
            )}

            {!readOnly && onScanFullLeaveCard && (
              <button
                type="button"
                onClick={onScanFullLeaveCard}
                data-testid="leave-card-scan-button"
                aria-label={`Scan leave card for ${employee.name} only`}
                title={`Scan leave card for ${employee.name} only`}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#1E3A5F] bg-white border border-slate-300 rounded-md hover:bg-slate-100 hover:border-slate-400 transition-colors whitespace-nowrap cursor-pointer"
              >
                <ScanLine className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Scan Card</span>
              </button>
            )}

            <button
              type="button"
              onClick={onExportCard}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#1E3A5F] rounded-md hover:bg-[#294973] active:bg-[#162D4A] transition-colors whitespace-nowrap cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Export</span>
            </button>

            <button
              type="button"
              onClick={() => (onPrintCard ? onPrintCard() : window.print())}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-100 hover:text-slate-900 hover:border-slate-400 transition-colors whitespace-nowrap cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Print Card</span>
            </button>

            {onOpenEmployeeQr && (
              <button
                type="button"
                onClick={onOpenEmployeeQr}
                aria-label={`View QR code for ${employee.name}`}
                data-testid="leave-card-qr-button"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#1E3A5F] bg-white border border-slate-300 rounded-md hover:bg-slate-100 hover:border-slate-400 transition-colors whitespace-nowrap cursor-pointer"
              >
                <QrCode className="w-3.5 h-3.5" aria-hidden="true" />
                <span>QR Code</span>
              </button>
            )}

            {!readOnly &&
              (confirmDelete ? (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmDelete(false);
                      onDeleteEmployee();
                    }}
                    className="px-2.5 py-1.5 text-xs font-medium text-white bg-red-600 rounded-md hover:bg-red-700 transition-colors whitespace-nowrap cursor-pointer"
                  >
                    Confirm Delete
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className="px-2.5 py-1.5 text-xs font-medium text-slate-600 bg-slate-100 rounded-md hover:bg-slate-200 hover:text-slate-800 transition-colors whitespace-nowrap cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  aria-label={`Delete ${employee.name}`}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-red-700 bg-white border border-red-200 rounded-md hover:bg-red-50 hover:border-red-300 transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Delete</span>
                </button>
              ))}
          </div>
        </div>
      </div>

      {/* Employee Profile Grid + Current Balances */}
      <div className="px-4 sm:px-6 py-4 grid grid-cols-1 xl:grid-cols-12 gap-6 items-center">
        <dl className="xl:col-span-7 grid grid-cols-1 sm:grid-cols-3 gap-x-6 gap-y-3 text-sm min-w-0">
          <div className="border-b border-slate-200 pb-1.5 min-w-0">
            <dt className="text-[11px] font-medium text-slate-500">Name</dt>
            <dd className="mt-0.5 min-w-0">
              <span className="block font-semibold text-slate-900 truncate" title={employee.name}>
                {employee.name}
              </span>
              {previousNameShort && (
                <button
                  type="button"
                  onClick={() => setIsInfoModalOpen(true)}
                  data-testid="previous-name-summary"
                  title={`Former name(s): ${previousNameFull}`}
                  className="mt-0.5 block max-w-full truncate text-left text-[11px] text-slate-500 hover:text-[#1E3A5F] hover:underline cursor-pointer"
                >
                  {previousNameShort}
                </button>
              )}
            </dd>
          </div>
          <div className="border-b border-slate-200 pb-1.5 min-w-0">
            <dt className="text-[11px] font-medium text-slate-500">Employment Status</dt>
            <dd className="font-medium text-slate-900 mt-0.5 truncate">{employee.employmentStatus || '—'}</dd>
          </div>
          <div className="border-b border-slate-200 pb-1.5 min-w-0">
            <dt className="text-[11px] font-medium text-slate-500">Entrance to Duty</dt>
            <dd className="font-medium text-slate-900 mt-0.5 truncate">{employee.entranceToDuty || '—'}</dd>
          </div>

          <div className="border-b border-slate-200 pb-1.5 min-w-0">
            <dt className="text-[11px] font-medium text-slate-500">Position</dt>
            <dd className="mt-0.5 min-w-0">
              <span
                className="block font-medium text-slate-900 truncate"
                title={employee.position || 'Not specified'}
              >
                {employee.position || '—'}
              </span>
              {previousPositionShort && (
                <button
                  type="button"
                  onClick={() => setIsInfoModalOpen(true)}
                  data-testid="previous-position-summary"
                  title={`Previous position(s): ${previousPositionFull}`}
                  className="mt-0.5 block max-w-full truncate text-left text-[11px] text-slate-500 hover:text-[#1E3A5F] hover:underline cursor-pointer"
                >
                  {previousPositionShort}
                </button>
              )}
            </dd>
          </div>
          <div className="border-b border-slate-200 pb-1.5 min-w-0">
            <dt className="text-[11px] font-medium text-slate-500">Civil Status</dt>
            <dd className="mt-0.5 min-w-0">
              <span
                className="block font-medium text-slate-900 truncate"
                title={employee.civilStatus || 'Not specified'}
              >
                {employee.civilStatus || '—'}
              </span>
              {previousCivilStatusShort && (
                <button
                  type="button"
                  onClick={() => setIsInfoModalOpen(true)}
                  data-testid="previous-civil-status-summary"
                  title={`Previous civil status: ${previousCivilStatusFull}`}
                  className="mt-0.5 block max-w-full truncate text-left text-[11px] text-slate-500 hover:text-[#1E3A5F] hover:underline cursor-pointer"
                >
                  {previousCivilStatusShort}
                </button>
              )}
            </dd>
          </div>
          <div className="border-b border-slate-200 pb-1.5 min-w-0">
            <dt className="text-[11px] font-medium text-slate-500">Directorate / Office</dt>
            <dd className="font-medium text-slate-900 mt-0.5 truncate">{employee.directorateOffice || '—'}</dd>
          </div>
        </dl>

        {/* Clean Unboxed Balance Strip */}
        <div className="xl:col-span-5 xl:border-l xl:border-slate-200 xl:pl-6 grid grid-cols-2 gap-3 sm:gap-4 min-w-0">
          <div className="min-w-0">
            <p className="text-xs font-medium text-slate-500">Vacation Leave Balance</p>
            <p
              data-testid="summary-vl-balance"
              className={`mt-1 text-xl sm:text-2xl font-mono font-semibold tabular-nums ${
                summary.vlBalance < 0 ? 'text-red-600' : 'text-[#1E3A5F]'
              }`}
            >
              {formatLeaveBalance(summary.vlBalance)}
            </p>
            <p className="mt-0.5 text-[11px] font-mono tabular-nums text-slate-500 whitespace-nowrap">
              +{formatLeaveBalance(summary.totalVlEarned)} / -{formatLeaveBalance(summary.totalVlDeduction)}
            </p>
          </div>

          <div className="min-w-0">
            <p className="text-xs font-medium text-slate-500">Sick Leave Balance</p>
            <p
              data-testid="summary-sl-balance"
              className={`mt-1 text-xl sm:text-2xl font-mono font-semibold tabular-nums ${
                summary.slBalance < 0 ? 'text-red-600' : 'text-emerald-700'
              }`}
            >
              {formatLeaveBalance(summary.slBalance)}
            </p>
            <p className="mt-0.5 text-[11px] font-mono tabular-nums text-slate-500 whitespace-nowrap">
              +{formatLeaveBalance(summary.totalSlEarned)} / -{formatLeaveBalance(summary.totalSlDeduction)}
            </p>
          </div>
        </div>
      </div>

      <EmployeeInfoModal
        isOpen={isInfoModalOpen}
        employee={employee}
        summary={summary}
        linkedProfile={linkedProfile}
        readOnly={readOnly}
        onClose={() => setIsInfoModalOpen(false)}
        onEditEmployee={onEditEmployee}
        onEditProfile={onEditProfile}
      />
    </section>
  );
}
