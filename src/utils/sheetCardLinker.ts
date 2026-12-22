import {
  PERFECT_ATTENDANCE_MONTHS,
  type BalanceSheet,
  type CustomSheet,
  type LeaveScheduleSheet,
  type WorkbookSheet,
} from '../types/workbook';
import {
  DEFAULT_ANNUAL_ENTITLEMENTS,
  computeAnnualBalanceRow,
  computeAttendanceRow,
  computePerfectAttendanceRecap,
  computeSoloParentRow,
  computeStatementRow,
  countPerfectMonths,
  formatCurrency,
  formatFixed3,
  isAnnualBalancesSheet,
} from './workbookEngine';

export interface LinkedSheetMetric {
  label: string;
  value: string;
  tone?: 'default' | 'accent' | 'muted';
}

export interface LinkedSheetSummary {
  sheetId: string;
  tabLabel: string;
  sheetType: WorkbookSheet['sheetType'];
  kind:
    | 'annual_balances'
    | 'attendance'
    | 'balances'
    | 'statement'
    | 'perfect_attendance'
    | 'leave_schedule'
    | 'custom';
  matchedName: string;
  subtitle?: string;
  badgeText?: string;
  metrics: LinkedSheetMetric[];
  note?: string;
}

/**
 * Normalizes employee names across Leave Cards and Excel sheets so differences in
 * casing, commas, periods, accents, and extra spacing match reliably.
 */
export function normalizeEmployeeMatchKey(raw: string | null | undefined): string {
  if (!raw) return '';
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\./g, '')
    .replace(/[^a-z0-9,]+/g, ' ')
    .replace(/\s*,\s*/g, ', ')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripPunctuation(raw: string): string {
  return normalizeEmployeeMatchKey(raw).replace(/,/g, ' ').replace(/\s+/g, ' ').trim();
}

function parseSurnameAndGiven(raw: string): { surname: string; givenTokens: string[] } | null {
  const norm = normalizeEmployeeMatchKey(raw);
  if (!norm) return null;
  if (norm.includes(',')) {
    const [lastPart, restPart = ''] = norm.split(',', 2);
    const surname = lastPart.trim();
    const givenTokens = restPart.trim().split(' ').filter(Boolean);
    if (!surname) return null;
    return { surname, givenTokens };
  }
  const tokens = norm.split(' ').filter(Boolean);
  if (tokens.length < 2) return null;
  return { surname: tokens[tokens.length - 1], givenTokens: tokens.slice(0, -1) };
}

/**
 * Safe name match between an employee Leave Card name and a spreadsheet row name.
 * Requires exact normalized match, or matching surname + first given name (avoiding
 * false matches between siblings/relatives who share a surname).
 */
export function employeeNamesMatch(cardName: string, sheetName: string): boolean {
  const a = stripPunctuation(cardName);
  const b = stripPunctuation(sheetName);
  if (!a || !b) return false;
  if (a === b) return true;

  const pa = parseSurnameAndGiven(cardName);
  const pb = parseSurnameAndGiven(sheetName);
  if (!pa || !pb) return false;
  if (pa.surname !== pb.surname) return false;
  if (pa.givenTokens.length === 0 || pb.givenTokens.length === 0) return false;

  // Match first given name token exactly; if both have a middle initial/name beyond
  // the first token, verify they share the first letter so two people with the same
  // surname + first name (rare) are not accidentally cross-linked.
  if (pa.givenTokens[0] !== pb.givenTokens[0]) return false;

  const aLast = pa.givenTokens[pa.givenTokens.length - 1];
  const bLast = pb.givenTokens[pb.givenTokens.length - 1];
  if (pa.givenTokens.length >= 2 && pb.givenTokens.length >= 2) {
    if (aLast.length === 1 || bLast.length === 1) {
      return aLast[0] === bLast[0];
    }
    return aLast === bLast;
  }
  return true;
}

function fmtNum(val: number): string {
  if (!Number.isFinite(val)) return '0';
  return Number.isInteger(val) ? String(val) : String(Number(val.toFixed(3)));
}

function summarizeAnnualBalancesSheet(
  employeeName: string,
  sheet: BalanceSheet,
): LinkedSheetSummary | null {
  const mainRow = sheet.rows.find((r) => employeeNamesMatch(employeeName, r.name));
  const soloParentEntitlement = Number.isFinite(sheet.meta.soloParentEntitlement)
    ? Number(sheet.meta.soloParentEntitlement)
    : DEFAULT_ANNUAL_ENTITLEMENTS.soloParentEntitlement;
  const soloRow = (sheet.meta.soloParentRows ?? []).find((r) =>
    employeeNamesMatch(employeeName, r.name),
  );

  if (!mainRow && !soloRow) return null;

  const metrics: LinkedSheetMetric[] = [];
  let note: string | undefined;

  if (mainRow) {
    const computed = computeAnnualBalanceRow(mainRow, sheet.meta);
    metrics.push(
      {
        label: 'Availed',
        value: `FL ${fmtNum(computed.availedFl)} · SPCL ${fmtNum(computed.availedSpcl)} · WL ${fmtNum(computed.availedWl)}`,
      },
      {
        label: 'Remaining',
        value: `FL ${fmtNum(computed.remFl)} · SPCL ${fmtNum(computed.remSpcl)} · WL ${fmtNum(computed.remWl)}`,
        tone: computed.totalRemaining > 0 ? 'accent' : 'default',
      },
      {
        label: 'Total Left',
        value: `${fmtNum(computed.totalRemaining)} day${computed.totalRemaining === 1 ? '' : 's'}`,
        tone: computed.totalRemaining > 0 ? 'accent' : 'muted',
      },
    );

    const novParts: string[] = [];
    if (mainRow.novFl) novParts.push(`FL ${mainRow.novFl}`);
    if (mainRow.novSpcl) novParts.push(`SPCL ${mainRow.novSpcl}`);
    if (mainRow.novWl) novParts.push(`WL ${mainRow.novWl}`);
    const decParts: string[] = [];
    if (mainRow.decFl) decParts.push(`FL ${mainRow.decFl}`);
    if (mainRow.decSpcl) decParts.push(`SPCL ${mainRow.decSpcl}`);
    if (mainRow.decWl) decParts.push(`WL ${mainRow.decWl}`);

    const activityNotes: string[] = [];
    if (novParts.length > 0) activityNotes.push(`Nov: ${novParts.join(', ')}`);
    if (decParts.length > 0) activityNotes.push(`Dec: ${decParts.join(', ')}`);
    if (activityNotes.length > 0) note = activityNotes.join(' · ');
  }

  if (soloRow) {
    const sp = computeSoloParentRow(soloRow, soloParentEntitlement);
    metrics.push({
      label: 'Solo Parent',
      value: `${fmtNum(sp.availed)} availed / ${fmtNum(sp.remaining)} left`,
      tone: sp.remaining > 0 ? 'accent' : 'muted',
    });
  }

  return {
    sheetId: sheet.sheetId,
    tabLabel: sheet.tabLabel,
    sheetType: sheet.sheetType,
    kind: 'annual_balances',
    matchedName: mainRow?.name || soloRow?.name || employeeName,
    subtitle: sheet.subtitle || undefined,
    badgeText: mainRow?.office || undefined,
    metrics,
    note,
  };
}

function summarizeLeaveScheduleSheet(
  employeeName: string,
  sheet: LeaveScheduleSheet,
): LinkedSheetSummary | null {
  const row = sheet.rows.find((r) => employeeNamesMatch(employeeName, r.name));
  if (!row) return null;

  const flDates = [row.fl1, row.fl2, row.fl3, row.fl4, row.fl5].filter((v) => v?.trim());
  const spclDates = [row.spcl1, row.spcl2, row.spcl3].filter((v) => v?.trim());

  return {
    sheetId: sheet.sheetId,
    tabLabel: sheet.tabLabel,
    sheetType: sheet.sheetType,
    kind: 'leave_schedule',
    matchedName: row.name,
    subtitle: sheet.subtitle || undefined,
    badgeText: `${flDates.length} FL · ${spclDates.length} SPCL`,
    metrics: [
      { label: 'Forced Leave', value: flDates.length > 0 ? flDates.join(', ') : 'None scheduled' },
      { label: 'Special Leave', value: spclDates.length > 0 ? spclDates.join(', ') : 'None scheduled' },
    ],
  };
}

function summarizeCustomSheet(
  employeeName: string,
  sheet: CustomSheet,
): LinkedSheetSummary | null {
  const row = sheet.rows.find((r) =>
    Object.values(r.cells).some((cellVal) => employeeNamesMatch(employeeName, String(cellVal ?? ''))),
  );
  if (!row) return null;

  const matchedCol = sheet.meta.columns.find((col) =>
    employeeNamesMatch(employeeName, String(row.cells[col.key] ?? '')),
  );
  const previewMetrics: LinkedSheetMetric[] = sheet.meta.columns
    .filter((col) => col.key !== matchedCol?.key)
    .slice(0, 3)
    .map((col) => ({
      label: col.label,
      value: String(row.cells[col.key] ?? '').trim() || '—',
    }));

  return {
    sheetId: sheet.sheetId,
    tabLabel: sheet.tabLabel,
    sheetType: sheet.sheetType,
    kind: 'custom',
    matchedName: matchedCol ? String(row.cells[matchedCol.key] ?? employeeName) : employeeName,
    subtitle: sheet.subtitle || undefined,
    badgeText: `Row ${row.no}`,
    metrics: previewMetrics,
  };
}

export function buildLinkedSheetSummaries(
  employeeName: string,
  sheets: WorkbookSheet[],
): LinkedSheetSummary[] {
  if (!employeeName.trim() || sheets.length === 0) return [];

  const summaries: LinkedSheetSummary[] = [];

  for (const sheet of sheets) {
    switch (sheet.sheetType) {
      case 'balances': {
        if (isAnnualBalancesSheet(sheet)) {
          const annual = summarizeAnnualBalancesSheet(employeeName, sheet);
          if (annual) summaries.push(annual);
        } else {
          const row = sheet.rows.find((r) => employeeNamesMatch(employeeName, r.name));
          if (row) {
            summaries.push({
              sheetId: sheet.sheetId,
              tabLabel: sheet.tabLabel,
              sheetType: sheet.sheetType,
              kind: 'balances',
              matchedName: row.name,
              subtitle: sheet.subtitle || undefined,
              badgeText: sheet.meta.asOfLabel || undefined,
              metrics: [
                { label: 'SL Balance', value: formatFixed3(row.sl) },
                { label: 'VL Balance', value: formatFixed3(row.vl) },
                {
                  label: 'Total',
                  value: formatFixed3(row.sl + row.vl),
                  tone: 'accent',
                },
              ],
              note: row.remarks?.trim() || undefined,
            });
          }
        }
        break;
      }

      case 'attendance': {
        const row = sheet.rows.find((r) => employeeNamesMatch(employeeName, r.name));
        if (row) {
          const computed = computeAttendanceRow(row);
          const lateNote =
            computed.totalMinutes > 0
              ? `Tardi/UT/PO: ${computed.totalMinutes} min ÷ 480 = ${formatFixed3(computed.totalMinutes / 480)}`
              : undefined;
          summaries.push({
            sheetId: sheet.sheetId,
            tabLabel: sheet.tabLabel,
            sheetType: sheet.sheetType,
            kind: 'attendance',
            matchedName: row.name,
            subtitle: sheet.subtitle || undefined,
            badgeText: computed.remarksLines.join(', ') || undefined,
            metrics: [
              { label: 'Util (SL / VL)', value: `${formatFixed3(computed.utilSl)} / ${formatFixed3(computed.utilVl)}` },
              { label: 'End SL', value: formatFixed3(computed.endSl) },
              { label: 'End VL', value: formatFixed3(computed.endVl), tone: 'accent' },
            ],
            note: lateNote,
          });
        }
        break;
      }

      case 'statement': {
        const row = sheet.rows.find((r) => employeeNamesMatch(employeeName, r.name));
        if (row) {
          const computed = computeStatementRow(row);
          summaries.push({
            sheetId: sheet.sheetId,
            tabLabel: sheet.tabLabel,
            sheetType: sheet.sheetType,
            kind: 'statement',
            matchedName: row.name,
            subtitle: sheet.subtitle || undefined,
            metrics: [
              { label: 'Basic Salary', value: `₱${formatCurrency(row.basicSalary)}` },
              { label: 'Total Credits', value: formatFixed3(computed.total) },
              { label: 'Est. Amount', value: `₱${formatCurrency(computed.amount)}`, tone: 'accent' },
            ],
          });
        }
        break;
      }

      case 'perfect_attendance': {
        const row = sheet.rows.find((r) => employeeNamesMatch(employeeName, r.name));
        if (row) {
          const perfectCount = countPerfectMonths(row);
          const recap = computePerfectAttendanceRecap(sheet.rows);
          const ranked = recap.find((r) => employeeNamesMatch(employeeName, r.name));
          const activeMonths = PERFECT_ATTENDANCE_MONTHS.filter((m) => row.months[m]).map((m) =>
            m.toUpperCase(),
          );
          summaries.push({
            sheetId: sheet.sheetId,
            tabLabel: sheet.tabLabel,
            sheetType: sheet.sheetType,
            kind: 'perfect_attendance',
            matchedName: row.name,
            subtitle: sheet.subtitle || undefined,
            badgeText: ranked ? `Rank #${ranked.rank}` : `${perfectCount}/12`,
            metrics: [
              { label: 'Perfect Months', value: `${perfectCount} of 12`, tone: perfectCount >= 10 ? 'accent' : 'default' },
              {
                label: 'Months',
                value: activeMonths.length > 0 ? activeMonths.join(', ') : 'None yet',
                tone: activeMonths.length > 0 ? 'default' : 'muted',
              },
            ],
          });
        }
        break;
      }

      case 'leave_schedule': {
        const sched = summarizeLeaveScheduleSheet(employeeName, sheet);
        if (sched) summaries.push(sched);
        break;
      }

      case 'custom': {
        const custom = summarizeCustomSheet(employeeName, sheet);
        if (custom) summaries.push(custom);
        break;
      }
    }
  }

  return summaries;
}
