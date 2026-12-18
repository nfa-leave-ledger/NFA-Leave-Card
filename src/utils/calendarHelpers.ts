import type { Employee, EmployeeSectionCode } from '../types/leave';
import { resolveEmployeeSection } from './sections';

export interface CalendarLeaveEvent {
  id: string;
  employeeId: string;
  employeeName: string;
  cardNumber: string;
  section: EmployeeSectionCode;
  particulars: string;
  period: string;
  vlDeduction: number;
  slDeduction: number;
  vlEarned: number;
  slEarned: number;
  isLeaveAbsence: boolean;
}

export interface CalendarGridCell {
  dateKey: string;
  year: number;
  monthIndex: number;
  day: number;
  isCurrentMonth: boolean;
  isToday: boolean;
}

export function formatDateKey(year: number, monthIndex: number, day: number): string {
  const mm = String(monthIndex + 1).padStart(2, '0');
  const dd = String(day).padStart(2, '0');
  return `${year}-${mm}-${dd}`;
}

export function getDaysInMonth(year: number, monthIndex: number): number {
  return new Date(year, monthIndex + 1, 0).getDate();
}

export function isValidCalendarDate(year: number, monthIndex: number, day: number): boolean {
  if (!Number.isInteger(year) || !Number.isInteger(monthIndex) || !Number.isInteger(day)) {
    return false;
  }
  if (monthIndex < 0 || monthIndex > 11 || day < 1) return false;
  return day <= getDaysInMonth(year, monthIndex);
}

/**
 * Parses leave entry `year` (e.g. "2026") and `period` (e.g. "07/20", "12/03-12/05", "08/10-12")
 * into sorted unique `YYYY-MM-DD` date keys (capped at 31 days per entry for range safety).
 */
export function parseLeavePeriodToDateKeys(yearRaw: string, periodRaw: string): string[] {
  const yearMatch = yearRaw.trim().match(/\d{4}/);
  if (!yearMatch) return [];
  const year = Number.parseInt(yearMatch[0], 10);
  if (!Number.isFinite(year) || year < 1900 || year > 2100) return [];

  const period = periodRaw.trim();
  if (!period) return [];

  // Match MM/DD - MM/DD range
  const fullRangeMatch = period.match(
    /^(\d{1,2})\s*\/\s*(\d{1,2})\s*[-–]\s*(\d{1,2})\s*\/\s*(\d{1,2})$/,
  );
  if (fullRangeMatch) {
    const startMonth = Number.parseInt(fullRangeMatch[1], 10) - 1;
    const startDay = Number.parseInt(fullRangeMatch[2], 10);
    const endMonth = Number.parseInt(fullRangeMatch[3], 10) - 1;
    const endDay = Number.parseInt(fullRangeMatch[4], 10);
    if (
      !isValidCalendarDate(year, startMonth, startDay) ||
      !isValidCalendarDate(year, endMonth, endDay)
    ) {
      return [];
    }

    const keys: string[] = [];
    const cursor = new Date(year, startMonth, startDay);
    const endDate = new Date(year, endMonth, endDay);
    if (endDate < cursor) return [formatDateKey(year, startMonth, startDay)];

    for (let i = 0; i < 31 && cursor <= endDate; i++) {
      keys.push(formatDateKey(cursor.getFullYear(), cursor.getMonth(), cursor.getDate()));
      cursor.setDate(cursor.getDate() + 1);
    }
    return keys;
  }

  // Match MM/DD-DD range (same month)
  const sameMonthRangeMatch = period.match(/^(\d{1,2})\s*\/\s*(\d{1,2})\s*[-–]\s*(\d{1,2})$/);
  if (sameMonthRangeMatch) {
    const monthIndex = Number.parseInt(sameMonthRangeMatch[1], 10) - 1;
    const startDay = Number.parseInt(sameMonthRangeMatch[2], 10);
    const endDay = Number.parseInt(sameMonthRangeMatch[3], 10);
    if (
      !isValidCalendarDate(year, monthIndex, startDay) ||
      !isValidCalendarDate(year, monthIndex, endDay)
    ) {
      return [];
    }

    if (endDay < startDay) return [formatDateKey(year, monthIndex, startDay)];
    const keys: string[] = [];
    for (let day = startDay; day <= endDay && keys.length < 31; day++) {
      keys.push(formatDateKey(year, monthIndex, day));
    }
    return keys;
  }

  // Match single date MM/DD
  const singleMatch = period.match(/^(\d{1,2})\s*\/\s*(\d{1,2})/);
  if (singleMatch) {
    const monthIndex = Number.parseInt(singleMatch[1], 10) - 1;
    const day = Number.parseInt(singleMatch[2], 10);
    if (!isValidCalendarDate(year, monthIndex, day)) {
      return [];
    }
    return [formatDateKey(year, monthIndex, day)];
  }

  return [];
}

export function mapEmployeeLeavesToCalendar(
  employees: Employee[],
): Record<string, CalendarLeaveEvent[]> {
  const byDate: Record<string, CalendarLeaveEvent[]> = {};

  for (const emp of employees) {
    const section = resolveEmployeeSection(emp);
    for (const entry of emp.entries) {
      if (entry.rowKind && entry.rowKind !== 'entry') continue;
      const dateKeys = parseLeavePeriodToDateKeys(entry.year, entry.period);
      if (dateKeys.length === 0) continue;

      const isLeaveAbsence = entry.vl.deduction > 0 || entry.sl.deduction > 0;
      const event: CalendarLeaveEvent = {
        id: `${emp.id}-${entry.id}`,
        employeeId: emp.id,
        employeeName: emp.name,
        cardNumber: emp.cardNumber,
        section,
        particulars: entry.particulars || (isLeaveAbsence ? 'Leave Recorded' : 'Credits Earned'),
        period: entry.period,
        vlDeduction: entry.vl.deduction,
        slDeduction: entry.sl.deduction,
        vlEarned: entry.vl.earned,
        slEarned: entry.sl.earned,
        isLeaveAbsence,
      };

      for (const dateKey of dateKeys) {
        if (!byDate[dateKey]) {
          byDate[dateKey] = [];
        }
        byDate[dateKey].push(event);
      }
    }
  }

  return byDate;
}

export function buildMonthGrid(
  year: number,
  monthIndex: number,
  todayDate: Date = new Date(),
): CalendarGridCell[] {
  const todayKey = formatDateKey(
    todayDate.getFullYear(),
    todayDate.getMonth(),
    todayDate.getDate(),
  );
  const firstDayOfWeek = new Date(year, monthIndex, 1).getDay(); // 0 = Sun
  const daysInMonth = getDaysInMonth(year, monthIndex);
  const totalCells = firstDayOfWeek + daysInMonth > 35 ? 42 : 35;

  const cells: CalendarGridCell[] = [];
  for (let idx = 0; idx < totalCells; idx++) {
    const cellDate = new Date(year, monthIndex, 1 - firstDayOfWeek + idx);
    const cellYear = cellDate.getFullYear();
    const cellMonth = cellDate.getMonth();
    const cellDay = cellDate.getDate();
    const dateKey = formatDateKey(cellYear, cellMonth, cellDay);
    cells.push({
      dateKey,
      year: cellYear,
      monthIndex: cellMonth,
      day: cellDay,
      isCurrentMonth: cellYear === year && cellMonth === monthIndex,
      isToday: dateKey === todayKey,
    });
  }

  return cells;
}

export const CALENDAR_WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
