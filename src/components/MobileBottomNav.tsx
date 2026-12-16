import {
  Download,
  FileSpreadsheet,
  FileText,
  LayoutDashboard,
  Printer,
  ShieldCheck,
  Users,
} from 'lucide-react';
import type { ActiveView } from '../types/leave';

interface MobileBottomNavProps {
  activeView: ActiveView;
  isAdmin: boolean;
  isReadOnlyEmployee: boolean;
  canViewEmployees: boolean;
  hasSelectedEmployee: boolean;
  isBusy: boolean;
  onSelectView: (view: ActiveView) => void;
  onOpenAdmins: () => void;
  onExportCard: () => void;
  onPrintCard: () => void;
}

export function MobileBottomNav({
  activeView,
  isAdmin,
  isReadOnlyEmployee,
  canViewEmployees,
  hasSelectedEmployee,
  isBusy,
  onSelectView,
  onOpenAdmins,
  onExportCard,
  onPrintCard,
}: MobileBottomNavProps) {
  if (!isAdmin && !isReadOnlyEmployee) {
    return null;
  }

  const readOnlyItemCount =
    1 + (canViewEmployees ? 1 : 0) + (hasSelectedEmployee ? 2 : 0);

  const gridColsClass = isAdmin
    ? 'grid-cols-5'
    : readOnlyItemCount === 4
      ? 'grid-cols-4'
      : readOnlyItemCount === 3
        ? 'grid-cols-3'
        : readOnlyItemCount === 2
          ? 'grid-cols-2'
          : 'grid-cols-1';

  return (
    <nav
      aria-label="Mobile Navigation"
      data-testid="mobile-bottom-nav"
      className="no-print md:hidden fixed bottom-0 inset-x-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 shadow-[0_-4px_18px_rgba(15,23,42,0.06)] pb-[env(safe-area-inset-bottom)]"
    >
      <div className={`grid ${gridColsClass} h-14 max-w-lg mx-auto`}>
        {isAdmin && (
          <button
            type="button"
            onClick={() => onSelectView('dashboard')}
            aria-current={activeView === 'dashboard' ? 'page' : undefined}
            className={`relative flex flex-col items-center justify-center gap-1 min-h-[44px] px-1 text-[10px] sm:text-[11px] leading-none transition-colors cursor-pointer ${
              activeView === 'dashboard'
                ? 'text-[#1E3A5F] font-semibold bg-[#1E3A5F]/[0.05]'
                : 'text-slate-500 font-medium hover:text-slate-900 hover:bg-slate-50'
            }`}
          >
            {activeView === 'dashboard' && (
              <span
                aria-hidden="true"
                className="absolute top-0 inset-x-3 h-[2.5px] rounded-b-full bg-[#1E3A5F]"
              />
            )}
            <LayoutDashboard className="w-[18px] h-[18px]" aria-hidden="true" />
            <span className="truncate max-w-full">Dashboard</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => onSelectView('card')}
          aria-current={activeView === 'card' ? 'page' : undefined}
          className={`relative flex flex-col items-center justify-center gap-1 min-h-[44px] px-1 text-[10px] sm:text-[11px] leading-none transition-colors cursor-pointer ${
            activeView === 'card'
              ? 'text-[#1E3A5F] font-semibold bg-[#1E3A5F]/[0.05]'
              : 'text-slate-500 font-medium hover:text-slate-900 hover:bg-slate-50'
          }`}
        >
          {activeView === 'card' && (
            <span
              aria-hidden="true"
              className="absolute top-0 inset-x-3 h-[2.5px] rounded-b-full bg-[#1E3A5F]"
            />
          )}
          <FileText className="w-[18px] h-[18px]" aria-hidden="true" />
          <span className="truncate max-w-full">
            {isReadOnlyEmployee ? 'My Card' : 'Leave Card'}
          </span>
        </button>

        {canViewEmployees && (
          <button
            type="button"
            onClick={() => onSelectView('employees')}
            aria-current={activeView === 'employees' ? 'page' : undefined}
            className={`relative flex flex-col items-center justify-center gap-1 min-h-[44px] px-1 text-[10px] sm:text-[11px] leading-none transition-colors cursor-pointer ${
              activeView === 'employees'
                ? 'text-[#1E3A5F] font-semibold bg-[#1E3A5F]/[0.05]'
                : 'text-slate-500 font-medium hover:text-slate-900 hover:bg-slate-50'
            }`}
          >
            {activeView === 'employees' && (
              <span
                aria-hidden="true"
                className="absolute top-0 inset-x-3 h-[2.5px] rounded-b-full bg-[#1E3A5F]"
              />
            )}
            <Users className="w-[18px] h-[18px]" aria-hidden="true" />
            <span className="truncate max-w-full">
              {isReadOnlyEmployee ? 'My Cards' : 'Employees'}
            </span>
          </button>
        )}

        {isAdmin && (
          <>
            <button
              type="button"
              onClick={() => onSelectView('sheets')}
              aria-current={activeView === 'sheets' ? 'page' : undefined}
              className={`relative flex flex-col items-center justify-center gap-1 min-h-[44px] px-1 text-[10px] sm:text-[11px] leading-none transition-colors cursor-pointer ${
                activeView === 'sheets'
                  ? 'text-[#107C41] font-semibold bg-emerald-50/70'
                  : 'text-slate-500 font-medium hover:text-slate-900 hover:bg-slate-50'
              }`}
            >
              {activeView === 'sheets' && (
                <span
                  aria-hidden="true"
                  className="absolute top-0 inset-x-3 h-[2.5px] rounded-b-full bg-[#107C41]"
                />
              )}
              <FileSpreadsheet className="w-[18px] h-[18px]" aria-hidden="true" />
              <span className="truncate max-w-full">Sheets</span>
            </button>

            <button
              type="button"
              onClick={onOpenAdmins}
              disabled={isBusy}
              aria-label="Manage Admins"
              className="relative flex flex-col items-center justify-center gap-1 min-h-[44px] px-1 text-[11px] font-medium leading-none text-slate-600 hover:text-slate-900 hover:bg-slate-50 disabled:opacity-50 transition-colors cursor-pointer"
            >
              <ShieldCheck className="w-[18px] h-[18px] text-[#1E3A5F]" aria-hidden="true" />
              <span className="truncate max-w-full">Admins</span>
            </button>
          </>
        )}

        {isReadOnlyEmployee && hasSelectedEmployee && (
          <>
            <button
              type="button"
              onClick={onExportCard}
              className="relative flex flex-col items-center justify-center gap-1 min-h-[44px] px-1 text-[11px] font-medium leading-none text-slate-600 hover:text-[#1E3A5F] hover:bg-slate-50 transition-colors cursor-pointer"
            >
              <Download className="w-[18px] h-[18px]" aria-hidden="true" />
              <span className="truncate max-w-full">Export</span>
            </button>

            <button
              type="button"
              onClick={onPrintCard}
              className="relative flex flex-col items-center justify-center gap-1 min-h-[44px] px-1 text-[11px] font-medium leading-none text-slate-600 hover:text-[#1E3A5F] hover:bg-slate-50 transition-colors cursor-pointer"
            >
              <Printer className="w-[18px] h-[18px]" aria-hidden="true" />
              <span className="truncate max-w-full">Print</span>
            </button>
          </>
        )}
      </div>
    </nav>
  );
}
