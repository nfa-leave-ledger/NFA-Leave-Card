import {
  collection,
  deleteDoc,
  doc,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { createDefaultWorkbookSheets, makeDefaultCustomColumns } from '../data/seedWorkbook';
import type { CustomSheetColumn, WorkbookSheet, WorkbookSheetType } from '../types/workbook';
import { OperationType, db, handleFirestoreError } from './firebase';
import {
  executeFirestoreWrite,
  getDocOfflineSafe,
  getDocsOfflineSafe,
} from './firestoreLedger';
import { clampBoundedString, sanitizeFirestoreId, toIsoString } from './firestorePayloads';
import { isEffectiveOffline, isOfflineFirestoreError } from './offlineMode';

const COLLECTION_NAME = 'workbookSheets';
const VALID_SHEET_TYPES = new Set<WorkbookSheetType>([
  'attendance',
  'balances',
  'statement',
  'perfect_attendance',
  'leave_schedule',
  'custom',
]);
const VALID_CUSTOM_KINDS = new Set<CustomSheetColumn['kind']>(['text', 'number', 'date']);

export const WORKBOOK_LIMITS = {
  tabLabelMax: 60,
  titleMax: 200,
  subtitleMax: 200,
  officeNameMax: 160,
  officeAddressMax: 200,
  maxRows: 200,
  maxColumns: 20,
  maxSheets: 50,
  maxSignatories: 6,
  maxFooterNotes: 20,
} as const;

function sanitizeCustomColumns(raw: unknown): CustomSheetColumn[] {
  const list = Array.isArray(raw) ? raw : [];
  const seen = new Set<string>();
  const cleaned: CustomSheetColumn[] = [];
  for (const item of list) {
    if (cleaned.length >= WORKBOOK_LIMITS.maxColumns) break;
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const rawKey = clampBoundedString(String(rec.key ?? ''), 40).replace(/[^a-zA-Z0-9_]/g, '_');
    const key = rawKey && !seen.has(rawKey) ? rawKey : `col_${cleaned.length + 1}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const label = clampBoundedString(String(rec.label ?? ''), 60) || `Column ${cleaned.length + 1}`;
    const kind = VALID_CUSTOM_KINDS.has(rec.kind as CustomSheetColumn['kind'])
      ? (rec.kind as CustomSheetColumn['kind'])
      : 'text';
    cleaned.push({ key, label, kind });
  }
  return cleaned.length > 0 ? cleaned : makeDefaultCustomColumns();
}

/** Recursively strips undefined keys so Firestore accepts native maps/lists cleanly. */
function stripUndefinedDeep<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefinedDeep(v);
      }
    }
    return out as T;
  }
  return value;
}

export function buildWorkbookSheetPayloadFields(sheet: WorkbookSheet, adminUid: string) {
  const safeId = sanitizeFirestoreId(sheet.sheetId, 'sheet');
  const safeUid = sanitizeFirestoreId(adminUid, 'admin');
  const safeRows = (Array.isArray(sheet.rows) ? sheet.rows : [])
    .slice(0, WORKBOOK_LIMITS.maxRows)
    .map((row) => stripUndefinedDeep(row));
  const safeMeta = stripUndefinedDeep(
    sheet.meta && typeof sheet.meta === 'object' ? { ...sheet.meta } : {},
  ) as Record<string, unknown>;
  if (sheet.sheetType === 'custom') {
    safeMeta.columns = sanitizeCustomColumns(safeMeta.columns);
  }
  const safeSignatories = (Array.isArray(sheet.signatories) ? sheet.signatories : [])
    .slice(0, WORKBOOK_LIMITS.maxSignatories)
    .map((sig) => ({
      role: clampBoundedString(sig.role, 80),
      name: clampBoundedString(sig.name, 140),
      title: clampBoundedString(sig.title, 140),
    }));
  const safeFooterNotes = (Array.isArray(sheet.footerNotes) ? sheet.footerNotes : [])
    .slice(0, WORKBOOK_LIMITS.maxFooterNotes)
    .map((note) => clampBoundedString(note, 300));

  return {
    sheetId: safeId,
    sheetType: sheet.sheetType,
    tabLabel: clampBoundedString(sheet.tabLabel, WORKBOOK_LIMITS.tabLabelMax) || 'Sheet',
    title: clampBoundedString(sheet.title, WORKBOOK_LIMITS.titleMax) || 'NFA Report',
    subtitle: clampBoundedString(sheet.subtitle, WORKBOOK_LIMITS.subtitleMax),
    officeName: clampBoundedString(sheet.officeName, WORKBOOK_LIMITS.officeNameMax),
    officeAddress: clampBoundedString(sheet.officeAddress, WORKBOOK_LIMITS.officeAddressMax),
    rows: safeRows,
    meta: safeMeta,
    signatories: safeSignatories,
    footerNotes: safeFooterNotes,
    updatedByUid: safeUid,
  };
}

export async function loadWorkbookSheetsFromFirestore(): Promise<WorkbookSheet[]> {
  const defaults = createDefaultWorkbookSheets();
  const byId = new Map<string, WorkbookSheet>(defaults.map((sheet) => [sheet.sheetId, sheet]));

  try {
    const q = query(collection(db, COLLECTION_NAME), limit(50));
    const snap = await getDocsOfflineSafe(q);
    for (const docSnap of snap.docs) {
      const data = docSnap.data() as Record<string, unknown>;
      const sheetType = data.sheetType as WorkbookSheetType;
      if (!VALID_SHEET_TYPES.has(sheetType)) continue;
      if (!Array.isArray(data.rows)) continue;
      const base = byId.get(docSnap.id);
      const merged: WorkbookSheet = {
        ...(base ?? {
          sheetId: docSnap.id,
          sheetType,
          tabLabel: String(data.tabLabel ?? 'Sheet'),
          title: String(data.title ?? ''),
          subtitle: '',
          officeName: '',
          officeAddress: '',
          rows: [],
          meta: {},
          signatories: [],
          footerNotes: [],
        }),
        sheetId: docSnap.id,
        sheetType,
        tabLabel: String(data.tabLabel ?? base?.tabLabel ?? 'Sheet'),
        title: String(data.title ?? base?.title ?? ''),
        subtitle: String(data.subtitle ?? base?.subtitle ?? ''),
        officeName: String(data.officeName ?? base?.officeName ?? ''),
        officeAddress: String(data.officeAddress ?? base?.officeAddress ?? ''),
        rows: data.rows as never,
        meta: (() => {
          const rawMeta =
            data.meta && typeof data.meta === 'object'
              ? { ...(base?.meta ?? {}), ...(data.meta as Record<string, unknown>) }
              : { ...(base?.meta ?? {}) };
          if (sheetType === 'custom') {
            (rawMeta as Record<string, unknown>).columns = sanitizeCustomColumns(
              (rawMeta as Record<string, unknown>).columns,
            );
          }
          return rawMeta as never;
        })(),
        signatories: Array.isArray(data.signatories)
          ? (data.signatories as WorkbookSheet['signatories'])
          : (base?.signatories ?? []),
        footerNotes: Array.isArray(data.footerNotes)
          ? data.footerNotes.map((n) => String(n))
          : (base?.footerNotes ?? []),
        updatedAt: toIsoString(data.updatedAt),
      } as WorkbookSheet;
      byId.set(docSnap.id, merged);
    }
  } catch (error) {
    if (!isEffectiveOffline() && !isOfflineFirestoreError(error)) {
      handleFirestoreError(error, OperationType.LIST, COLLECTION_NAME);
    }
  }

  return Array.from(byId.values());
}

export async function saveWorkbookSheetToFirestore(
  sheet: WorkbookSheet,
  adminUid: string,
): Promise<WorkbookSheet> {
  const fields = buildWorkbookSheetPayloadFields(sheet, adminUid);
  const path = `${COLLECTION_NAME}/${fields.sheetId}`;
  const ref = doc(db, COLLECTION_NAME, fields.sheetId);

  let exists = Boolean(sheet.updatedAt);
  try {
    const snap = await getDocOfflineSafe(ref);
    exists = snap.exists();
  } catch (error) {
    if (!isEffectiveOffline() && !isOfflineFirestoreError(error)) {
      handleFirestoreError(error, OperationType.GET, path);
    }
  }

  if (!exists) {
    await executeFirestoreWrite(
      setDoc(ref, {
        ...fields,
        createdByUid: fields.updatedByUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }),
      OperationType.CREATE,
      path,
    );
  } else {
    await executeFirestoreWrite(
      updateDoc(ref, {
        tabLabel: fields.tabLabel,
        title: fields.title,
        subtitle: fields.subtitle,
        officeName: fields.officeName,
        officeAddress: fields.officeAddress,
        rows: fields.rows,
        meta: fields.meta,
        signatories: fields.signatories,
        footerNotes: fields.footerNotes,
        updatedByUid: fields.updatedByUid,
        updatedAt: serverTimestamp(),
      }),
      OperationType.UPDATE,
      path,
    );
  }

  return {
    ...sheet,
    sheetId: fields.sheetId,
    updatedAt: new Date().toISOString(),
  };
}

export async function deleteWorkbookSheetFromFirestore(sheetId: string): Promise<void> {
  const safeId = sanitizeFirestoreId(sheetId, 'sheet');
  const path = `${COLLECTION_NAME}/${safeId}`;
  await executeFirestoreWrite(
    deleteDoc(doc(db, COLLECTION_NAME, safeId)),
    OperationType.DELETE,
    path,
  );
}
