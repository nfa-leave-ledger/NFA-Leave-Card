import type {
  CustomSheet,
  CustomSheetColumn,
  CustomSheetRow,
  SheetExtraPage,
  WorkbookSheet,
} from '../types/workbook';
import { createWorkbookRowId } from './workbookEngine';

export const PRIMARY_PAGE_ID = 'page-1';
export const MAX_EXTRA_PAGES = 10;
export const MAX_EXTRA_PAGE_ROWS = 100;
export const MAX_EXTRA_PAGE_COLUMNS = 20;

const DEFAULT_BLANK_PAGE_ROW_COUNT = 8;

export function getSheetExtraPages(sheet: WorkbookSheet | null | undefined): SheetExtraPage[] {
  if (!sheet || !sheet.meta || !Array.isArray(sheet.meta.extraPages)) {
    return [];
  }
  return sheet.meta.extraPages;
}

export function buildStarterColumnsForExtraPage(sheet: WorkbookSheet): CustomSheetColumn[] {
  if (sheet.sheetType === 'custom' && sheet.meta.columns.length > 0) {
    return sheet.meta.columns.map((col) => ({ ...col }));
  }

  if (sheet.sheetType === 'balances' && sheet.meta.variant === 'annual_2026') {
    return [
      { key: 'name', label: 'NAME OF EMPLOYEES', kind: 'text' },
      { key: 'fl', label: 'FL', kind: 'number' },
      { key: 'spcl', label: 'SPCL', kind: 'number' },
      { key: 'wl', label: 'WL', kind: 'number' },
      { key: 'office', label: 'OFFICE', kind: 'text' },
      { key: 'remarks', label: 'REMARKS', kind: 'text' },
    ];
  }

  if (sheet.sheetType === 'attendance') {
    return [
      { key: 'name', label: 'NAME', kind: 'text' },
      { key: 'dates', label: 'DATES', kind: 'text' },
      { key: 'minutes', label: 'MIN.', kind: 'number' },
      { key: 'sl', label: 'SL', kind: 'number' },
      { key: 'vl', label: 'VL', kind: 'number' },
      { key: 'remarks', label: 'REMARKS', kind: 'text' },
    ];
  }

  return [
    { key: 'col_a', label: 'Column A', kind: 'text' },
    { key: 'col_b', label: 'Column B', kind: 'text' },
    { key: 'col_c', label: 'Column C', kind: 'text' },
    { key: 'col_d', label: 'Column D', kind: 'text' },
    { key: 'col_e', label: 'Column E', kind: 'text' },
  ];
}

export function createExtraPageForSheet(
  sheet: WorkbookSheet,
  options?: { label?: string },
): SheetExtraPage {
  const existing = getSheetExtraPages(sheet);
  const nextPageNumber = existing.length + 2; // Page 1 is the primary sheet content
  const customLabel = options?.label?.trim();
  const label = customLabel ? customLabel.slice(0, 40) : `Page ${nextPageNumber}`;

  const usedIds = new Set(existing.map((p) => p.pageId));
  let suffix = nextPageNumber;
  let pageId = `page-${suffix}`;
  while (usedIds.has(pageId)) {
    suffix += 1;
    pageId = `page-${suffix}`;
  }

  const rows: CustomSheetRow[] = Array.from({ length: DEFAULT_BLANK_PAGE_ROW_COUNT }, (_, idx) => ({
    id: createWorkbookRowId('pgrow'),
    no: idx + 1,
    cells: {},
  }));

  return {
    pageId,
    label,
    title: `${sheet.title} — ${label}`,
    subtitle: sheet.subtitle,
    columns: buildStarterColumnsForExtraPage(sheet),
    rows,
  };
}

export function withUpdatedExtraPages(
  sheet: WorkbookSheet,
  nextExtraPages: SheetExtraPage[],
): WorkbookSheet {
  return {
    ...sheet,
    meta: {
      ...sheet.meta,
      extraPages: nextExtraPages,
    },
  } as WorkbookSheet;
}

/** Adapts an extra page into a CustomSheet view model so CustomSheetView can render/edit it directly. */
export function extraPageToCustomSheetViewModel(
  parentSheet: WorkbookSheet,
  page: SheetExtraPage,
): CustomSheet {
  return {
    sheetId: `${parentSheet.sheetId}__${page.pageId}`,
    sheetType: 'custom',
    tabLabel: `${parentSheet.tabLabel} — ${page.label}`,
    title: page.title,
    subtitle: page.subtitle,
    officeName: parentSheet.officeName,
    officeAddress: parentSheet.officeAddress,
    rows: page.rows,
    meta: {
      columns: page.columns,
    },
    signatories: parentSheet.signatories,
    footerNotes: parentSheet.footerNotes,
  };
}

export function applyCustomSheetViewModelToExtraPage(
  page: SheetExtraPage,
  updated: CustomSheet,
): SheetExtraPage {
  return {
    ...page,
    title: updated.title,
    subtitle: updated.subtitle,
    columns: updated.meta.columns,
    rows: updated.rows,
  };
}
