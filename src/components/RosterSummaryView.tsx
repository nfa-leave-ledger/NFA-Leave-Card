import { useMemo, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import type { Employee, EmployeeSectionCode } from '../types/leave';
import {
  formatLeaveBalance,
  sortEmployeesAlphabetically,
  summarizeLeaveBalances,
} from '../utils/leaveCalculator';
import {
  NFA_SECTIONS,
  getSectionDefinition,
  groupEmployeesBySection,
  resolveEmployeeSection,
} from '../utils/sections';

interface RosterSummaryViewProps {
  employees: Employee[];
  onOpenEmployeeCard: (employeeId: string) => void;
}

export function RosterSummaryView({
  employees,
  onOpenEmployeeCard,
}: RosterSummaryViewProps) {
  const [sectionFilter, setSectionFilter] = useState<'ALL' | EmployeeSectionCode>('ALL');

  const groupedSections = useMemo(() => groupEmployeesBySection(employees), [employees]);
  const visibleEmployees = useMemo(() => {
    if (sectionFilter === 'ALL') {
      return sortEmployeesAlphabetically(employees);
    }
    return groupedSections.find((group) => group.code === sectionFilter)?.employees ?? [];
  }, [employees, groupedSections, sectionFilter]);

  return (
    <section className="w-full min-w-0 bg-white border border-slate-200 rounded-lg overflow-hidden">
      <div className="px-4 sm:px-6 py-4 border-b border-slate-200 flex flex-col gap-3">
        <div>
          <h1 className="text-lg font-bold text-slate-900">Employees</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            {sectionFilter === 'ALL'
              ? 'Consolidated Vacation Leave and Sick Leave balances ordered alphanumerically by surname.'
              : `Consolidated Vacation Leave and Sick Leave balances for the ${sectionFilter} section.`}
          </p>
        </div>

        {employees.length > 0 && (
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            <button
              type="button"
              onClick={() => setSectionFilter('ALL')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md border whitespace-nowrap shrink-0 cursor-pointer ${
                sectionFilter === 'ALL'
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              All ({employees.length})
            </button>
            {NFA_SECTIONS.map((sec) => {
              const count =
                groupedSections.find((g) => g.code === sec.code)?.employees.length ?? 0;
              return (
                <button
                  key={sec.code}
                  type="button"
                  onClick={() => setSectionFilter(sec.code)}
                  title={sec.name}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md border whitespace-nowrap shrink-0 cursor-pointer ${
                    sectionFilter === sec.code
                      ? sec.activeTabClass
                      : `${sec.surfaceBgClass} ${sec.surfaceBorderClass} ${sec.codeTextClass} opacity-80 hover:opacity-100`
                  }`}
                >
                  {sec.code} ({count})
                </button>
              );
            })}
          </div>
        )}
      </div>

      {employees.length === 0 ? (
        <div className="p-8 sm:p-12 text-center">
          <p className="text-sm text-slate-600">No employees recorded yet.</p>
        </div>
      ) : visibleEmployees.length === 0 ? (
        <div className="p-8 sm:p-12 text-center space-y-2">
          <p className="text-sm text-slate-600">No employees assigned to this section yet.</p>
          <button
            type="button"
            onClick={() => setSectionFilter('ALL')}
            className="px-3 py-1.5 text-xs font-medium text-[#1E3A5F] bg-slate-100 rounded-md hover:bg-slate-200 cursor-pointer"
          >
            Show All Sections
          </button>
        </div>
      ) : (
        <div className="w-full min-w-0 overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                <th scope="col" className="px-4 py-3 text-left">Card #</th>
                <th scope="col" className="px-4 py-3 text-left">Section</th>
                <th scope="col" className="px-4 py-3 text-left">Employee Name</th>
                <th scope="col" className="px-4 py-3 text-left">Position & Office</th>
                <th scope="col" className="px-4 py-3 text-left">Status</th>
                <th scope="col" className="px-4 py-3 text-right">VL Balance</th>
                <th scope="col" className="px-4 py-3 text-right">SL Balance</th>
                <th scope="col" className="px-4 py-3 text-right">Entries</th>
                <th scope="col" className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {visibleEmployees.map((emp) => {
                const summary = summarizeLeaveBalances(
                  emp.initialVlBalance,
                  emp.initialSlBalance,
                  emp.entries,
                );
                const sectionCode = resolveEmployeeSection(emp);
                const sectionTheme = getSectionDefinition(sectionCode);

                return (
                  <tr
                    key={emp.id}
                    className={`${sectionCode ? sectionTheme.surfaceBgClass : 'bg-white'} hover:brightness-[0.98] transition-colors`}
                  >
                    <td className="px-4 py-3 font-mono tabular-nums text-slate-500">
                      {emp.cardNumber || '—'}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span
                        className={`text-xs font-semibold ${sectionTheme.codeTextClass}`}
                        title={sectionTheme.name}
                      >
                        {sectionCode || 'Unassigned'}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900">{emp.name}</div>
                      {emp.employeeEmail && (
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          Read-only login: {emp.employeeEmail}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      <span>{emp.position}</span>
                      {emp.directorateOffice && (
                        <>
                          <span aria-hidden="true"> · </span>
                          <span>{emp.directorateOffice}</span>
                        </>
                      )}
                    </td>
                    <td className="px-4 py-3 text-slate-600">{emp.employmentStatus}</td>
                    <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums text-[#1E3A5F]">
                      {formatLeaveBalance(summary.vlBalance)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums text-emerald-700">
                      {formatLeaveBalance(summary.slBalance)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-500">
                      {emp.entries.length}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => onOpenEmployeeCard(emp.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium text-[#1E3A5F] hover:bg-white/80 hover:text-[#162D4A] transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <span>Open Card</span>
                        <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
