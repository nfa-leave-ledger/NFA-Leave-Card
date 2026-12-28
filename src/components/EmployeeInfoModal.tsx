import { useEffect } from 'react';
import {
  Briefcase,
  Building2,
  CalendarCheck,
  Mail,
  Pencil,
  Phone,
  UserRound,
  X,
} from 'lucide-react';
import type { Employee, LeaveBalanceSummary, UserProfile } from '../types/leave';
import {
  areCivilStatusesEquivalent,
  getResolvedCivilStatusTimeline,
} from '../utils/civilStatusHistory';
import { formatLeaveBalance } from '../utils/leaveCalculator';
import { areNamesEquivalent, getResolvedNameTimeline } from '../utils/nameHistory';
import {
  arePositionsEquivalent,
  getResolvedPositionTimeline,
} from '../utils/positionHistory';
import { getSafeAvatarSrc } from '../utils/profileHelpers';

interface EmployeeInfoModalProps {
  isOpen: boolean;
  employee: Employee;
  summary: LeaveBalanceSummary;
  linkedProfile: UserProfile | null;
  readOnly?: boolean;
  onClose: () => void;
  onEditEmployee: () => void;
  onEditProfile?: () => void;
}

export function getEmployeeInitials(name: string): string {
  const cleaned = name.replace(/,/g, ' ').trim();
  if (!cleaned) return '';
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ''}${parts[1][0] ?? ''}`.toUpperCase();
}

export function EmployeeInfoModal({
  isOpen,
  employee,
  summary,
  linkedProfile,
  readOnly = false,
  onClose,
  onEditEmployee,
  onEditProfile,
}: EmployeeInfoModalProps) {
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

  if (!isOpen) {
    return null;
  }

  const avatarSrc = getSafeAvatarSrc(linkedProfile?.customPhotoURL, linkedProfile?.photoURL);
  const initials = getEmployeeInitials(employee.name);
  const contactNumber = linkedProfile?.contactNumber?.trim() || '';
  const emailAddress = employee.employeeEmail || linkedProfile?.email || '';
  const maskedEmailHint = !emailAddress && employee.hasLinkedEmail ? employee.maskedLinkedEmail : '';
  const positionTimeline = getResolvedPositionTimeline(employee.position, employee.positionHistory);
  const showPositionTimeline = positionTimeline.length >= 2;
  const civilStatusTimeline = getResolvedCivilStatusTimeline(
    employee.civilStatus,
    employee.civilStatusHistory,
  );
  const showCivilStatusTimeline = civilStatusTimeline.length >= 2;
  const nameTimeline = getResolvedNameTimeline(employee.name, employee.nameHistory);
  const showNameTimeline = nameTimeline.length >= 2;

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="employee-info-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="w-full max-w-md max-h-[90vh] flex flex-col bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden">
        {/* Header band with Profile Face */}
        <div className="relative px-5 pt-5 pb-4 bg-slate-50 border-b border-slate-200 shrink-0">
          <button
            type="button"
            onClick={onClose}
            aria-label="Close employee profile information"
            className="absolute top-3.5 right-3.5 min-h-[36px] min-w-[36px] inline-flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 rounded-md transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>

          <div className="flex items-center gap-4 pr-8">
            {avatarSrc ? (
              <img
                src={avatarSrc}
                alt={employee.name}
                referrerPolicy="no-referrer"
                className="w-20 h-20 rounded-full object-cover border-2 border-white shadow-sm bg-slate-100 shrink-0"
              />
            ) : (
              <div className="w-20 h-20 rounded-full bg-[#1E3A5F] text-white text-xl font-semibold flex items-center justify-center border-2 border-white shadow-sm shrink-0">
                {initials || <UserRound className="w-8 h-8" aria-hidden="true" />}
              </div>
            )}

            <div className="min-w-0">
              <span className="text-[11px] font-mono font-semibold text-slate-500">
                Card No. {employee.cardNumber || '—'}
              </span>
              <h2
                id="employee-info-modal-title"
                className="text-base font-bold text-slate-900 leading-snug break-words mt-0.5"
              >
                {employee.name}
              </h2>
              <p className="text-xs font-medium text-[#1E3A5F] mt-0.5 truncate">
                {employee.position || 'No position specified'}
              </p>
            </div>
          </div>
        </div>

        {/* Body Details */}
        <div className="p-5 space-y-4 overflow-y-auto">
          {/* Contact & Linked Account */}
          <div className="grid grid-cols-1 gap-2.5 p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-xs">
            <div className="flex items-center justify-between gap-3">
              <span className="inline-flex items-center gap-1.5 text-slate-500 shrink-0">
                <Phone className="w-3.5 h-3.5 text-[#1E3A5F]" aria-hidden="true" />
                <span>Contact No.</span>
              </span>
              {contactNumber ? (
                <a
                  href={`tel:${contactNumber.replace(/\s+/g, '')}`}
                  className="font-mono font-semibold text-[#1E3A5F] hover:underline truncate"
                >
                  {contactNumber}
                </a>
              ) : (
                <span className="text-slate-400 italic">Not set yet</span>
              )}
            </div>

            <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-200/80">
              <span className="inline-flex items-center gap-1.5 text-slate-500 shrink-0">
                <Mail className="w-3.5 h-3.5 text-[#1E3A5F]" aria-hidden="true" />
                <span>Email</span>
              </span>
              <span className="font-medium text-slate-800 truncate">
                {emailAddress ? (
                  emailAddress
                ) : maskedEmailHint ? (
                  <span className="text-emerald-700 font-medium">Verified ({maskedEmailHint})</span>
                ) : (
                  <span className="text-slate-400 italic font-normal pr-0.5">Not linked</span>
                )}
              </span>
            </div>
          </div>

          {/* Service Profile Details */}
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-xs">
            <div className="border-b border-slate-100 pb-1.5 min-w-0">
              <dt className="inline-flex items-center gap-1 text-[11px] text-slate-500">
                <Building2 className="w-3 h-3" aria-hidden="true" />
                <span>Directorate / Office</span>
              </dt>
              <dd className="font-medium text-slate-900 mt-0.5 truncate">
                {employee.directorateOffice || '—'}
              </dd>
            </div>

            <div className="border-b border-slate-100 pb-1.5 min-w-0">
              <dt className="inline-flex items-center gap-1 text-[11px] text-slate-500">
                <Briefcase className="w-3 h-3" aria-hidden="true" />
                <span>Status</span>
              </dt>
              <dd className="font-medium text-slate-900 mt-0.5 truncate">
                {employee.employmentStatus || '—'}
              </dd>
            </div>

            <div className="border-b border-slate-100 pb-1.5 min-w-0">
              <dt className="text-[11px] text-slate-500">Civil Status</dt>
              <dd className="font-medium text-slate-900 mt-0.5 truncate">
                {employee.civilStatus || '—'}
              </dd>
            </div>

            <div className="border-b border-slate-100 pb-1.5 min-w-0">
              <dt className="inline-flex items-center gap-1 text-[11px] text-slate-500">
                <CalendarCheck className="w-3 h-3" aria-hidden="true" />
                <span>Entrance to Duty</span>
              </dt>
              <dd className="font-medium text-slate-900 mt-0.5 truncate">
                {employee.entranceToDuty || '—'}
              </dd>
            </div>
          </dl>

          {showNameTimeline && (
            <div
              data-testid="employee-info-name-history"
              className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-2"
            >
              <h3 className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Name History
              </h3>
              <ol className="space-y-1.5">
                {nameTimeline.map((entry, idx) => {
                  const isCurrent =
                    idx === nameTimeline.length - 1 &&
                    (!employee.name || areNamesEquivalent(entry.name, employee.name));
                  return (
                    <li
                      key={`${entry.name}-${entry.effectiveDate}-${idx}`}
                      className="flex items-start justify-between gap-3 text-xs"
                    >
                      <div className="flex items-start gap-2 min-w-0">
                        <span
                          aria-hidden="true"
                          className={`mt-1.5 w-1.5 h-1.5 rounded-full shrink-0 ${
                            isCurrent ? 'bg-[#1E3A5F]' : 'bg-slate-300'
                          }`}
                        />
                        <div className="min-w-0">
                          <span
                            className={`block truncate ${
                              isCurrent
                                ? 'font-semibold text-slate-900'
                                : 'font-medium text-slate-700'
                            }`}
                          >
                            {entry.name}
                          </span>
                          {(entry.cardNumber || isCurrent) && (
                            <span className="block text-[10px] text-slate-500">
                              {isCurrent && (
                                <span className="font-semibold uppercase tracking-wide text-[#1E3A5F]">
                                  Current
                                </span>
                              )}
                              {isCurrent && entry.cardNumber ? ' · ' : ''}
                              {entry.cardNumber ? `Card ${entry.cardNumber}` : ''}
                            </span>
                          )}
                        </div>
                      </div>
                      {entry.effectiveDate && (
                        <span className="font-mono text-[11px] text-slate-600 tabular-nums shrink-0">
                          {entry.effectiveDate}
                        </span>
                      )}
                    </li>
                  );
                })}
              </ol>
            </div>
          )}

          {showPositionTimeline && (
            <div
              data-testid="employee-info-position-history"
              className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-2"
            >
              <h3 className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Position History
              </h3>
              <ol className="space-y-1.5">
                {positionTimeline.map((entry, idx) => {
                  const isCurrent =
                    idx === positionTimeline.length - 1 &&
                    (!employee.position || arePositionsEquivalent(entry.position, employee.position));
                  return (
                    <li
                      key={`${entry.position}-${entry.effectiveDate}-${idx}`}
                      className="flex items-start justify-between gap-3 text-xs"
                    >
                      <div className="flex items-start gap-2 min-w-0">
                        <span
                          aria-hidden="true"
                          className={`mt-1.5 w-1.5 h-1.5 rounded-full shrink-0 ${
                            isCurrent ? 'bg-[#1E3A5F]' : 'bg-slate-300'
                          }`}
                        />
                        <div className="min-w-0">
                          <span
                            className={`block truncate ${
                              isCurrent
                                ? 'font-semibold text-slate-900'
                                : 'font-medium text-slate-700'
                            }`}
                          >
                            {entry.position}
                          </span>
                          {(entry.cardNumber || isCurrent) && (
                            <span className="block text-[10px] text-slate-500">
                              {isCurrent && (
                                <span className="font-semibold uppercase tracking-wide text-[#1E3A5F]">
                                  Current
                                </span>
                              )}
                              {isCurrent && entry.cardNumber ? ' · ' : ''}
                              {entry.cardNumber ? `Card ${entry.cardNumber}` : ''}
                            </span>
                          )}
                        </div>
                      </div>
                      {entry.effectiveDate && (
                        <span className="font-mono text-[11px] text-slate-600 tabular-nums shrink-0">
                          {entry.effectiveDate}
                        </span>
                      )}
                    </li>
                  );
                })}
              </ol>
            </div>
          )}

          {showCivilStatusTimeline && (
            <div
              data-testid="employee-info-civil-status-history"
              className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-2"
            >
              <h3 className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Civil Status History
              </h3>
              <ol className="space-y-1.5">
                {civilStatusTimeline.map((entry, idx) => {
                  const isCurrent =
                    idx === civilStatusTimeline.length - 1 &&
                    (!employee.civilStatus ||
                      areCivilStatusesEquivalent(entry.civilStatus, employee.civilStatus));
                  return (
                    <li
                      key={`${entry.civilStatus}-${entry.effectiveDate}-${idx}`}
                      className="flex items-start justify-between gap-3 text-xs"
                    >
                      <div className="flex items-start gap-2 min-w-0">
                        <span
                          aria-hidden="true"
                          className={`mt-1.5 w-1.5 h-1.5 rounded-full shrink-0 ${
                            isCurrent ? 'bg-[#1E3A5F]' : 'bg-slate-300'
                          }`}
                        />
                        <div className="min-w-0">
                          <span
                            className={`block truncate ${
                              isCurrent
                                ? 'font-semibold text-slate-900'
                                : 'font-medium text-slate-700'
                            }`}
                          >
                            {entry.civilStatus}
                          </span>
                          {(entry.cardNumber || isCurrent) && (
                            <span className="block text-[10px] text-slate-500">
                              {isCurrent && (
                                <span className="font-semibold uppercase tracking-wide text-[#1E3A5F]">
                                  Current
                                </span>
                              )}
                              {isCurrent && entry.cardNumber ? ' · ' : ''}
                              {entry.cardNumber ? `Card ${entry.cardNumber}` : ''}
                            </span>
                          )}
                        </div>
                      </div>
                      {entry.effectiveDate && (
                        <span className="font-mono text-[11px] text-slate-600 tabular-nums shrink-0">
                          {entry.effectiveDate}
                        </span>
                      )}
                    </li>
                  );
                })}
              </ol>
            </div>
          )}

          {/* Leave Balance Snapshot */}
          <div className="grid grid-cols-2 gap-3 pt-1">
            <div className="p-2.5 rounded-md bg-slate-50 border border-slate-200">
              <span className="block text-[11px] text-slate-500">Vacation Leave</span>
              <span
                className={`block mt-0.5 text-lg font-mono font-semibold tabular-nums ${
                  summary.vlBalance < 0 ? 'text-red-600' : 'text-[#1E3A5F]'
                }`}
              >
                {formatLeaveBalance(summary.vlBalance)}
              </span>
            </div>
            <div className="p-2.5 rounded-md bg-slate-50 border border-slate-200">
              <span className="block text-[11px] text-slate-500">Sick Leave</span>
              <span
                className={`block mt-0.5 text-lg font-mono font-semibold tabular-nums ${
                  summary.slBalance < 0 ? 'text-red-600' : 'text-emerald-700'
                }`}
              >
                {formatLeaveBalance(summary.slBalance)}
              </span>
            </div>
          </div>

          {!readOnly && !employee.employeeEmail && (
            <p className="text-[11px] text-slate-500 leading-relaxed">
              Tip: Link this employee&apos;s sign-in email via <strong>Edit Card Details</strong> so
              their uploaded profile photo and contact number appear here automatically.
            </p>
          )}
          {readOnly && onEditProfile && (
            <p className="text-[11px] text-slate-500 leading-relaxed">
              You can update only your profile photo, contact number, and verified email address.
            </p>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2.5 shrink-0">
          {!readOnly && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onEditEmployee();
              }}
              className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-2 text-xs font-medium text-[#1E3A5F] bg-white border border-slate-300 rounded-md hover:bg-slate-100 hover:border-slate-400 transition-colors cursor-pointer"
            >
              <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Edit Card Details</span>
            </button>
          )}
          {readOnly && onEditProfile && (
            <button
              type="button"
              data-testid="employee-info-edit-profile-button"
              onClick={() => {
                onClose();
                onEditProfile();
              }}
              className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-2 text-xs font-medium text-[#1E3A5F] bg-white border border-slate-300 rounded-md hover:bg-slate-100 hover:border-slate-400 transition-colors cursor-pointer"
            >
              <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Edit Profile</span>
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="min-h-[38px] px-4 py-2 text-xs font-semibold text-white bg-[#1E3A5F] rounded-md hover:bg-[#294973] transition-colors cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
