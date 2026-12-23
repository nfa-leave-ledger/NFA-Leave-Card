import type { Employee, EmployeeSectionCode } from '../types/leave';
import { sanitizeFirestoreId } from '../utils/firestorePayloads';

interface RosterEntryDef {
  name: string;
  section: Exclude<EmployeeSectionCode, ''>;
}

const AMOYAN_MARK_RAY_ENTRIES: Employee['entries'] = [
  {
    id: 'amoyan-2015-07-30',
    year: '2015',
    period: '07/30',
    particulars: 'Initial Credit',
    vl: { earned: 0.417, deduction: 0 },
    sl: { earned: 0.417, deduction: 0 },
    createdAt: '2015-07-30T08:00:00.000Z',
  },
  {
    id: 'amoyan-2015-08-31',
    year: '2015',
    period: '08/31',
    particulars: 'LC/Tardi',
    vl: { earned: 1.25, deduction: 0 },
    sl: { earned: 1.25, deduction: 0 },
    createdAt: '2015-08-31T08:00:00.000Z',
  },
  {
    id: 'amoyan-2015-09-30',
    year: '2015',
    period: '09/30',
    particulars: 'LC/Tardi',
    vl: { earned: 1.25, deduction: 0.25 },
    sl: { earned: 1.25, deduction: 0 },
    createdAt: '2015-09-30T08:00:00.000Z',
  },
  {
    id: 'amoyan-2015-10-31',
    year: '2015',
    period: '10/31',
    particulars: 'LC/Tardi',
    vl: { earned: 1.25, deduction: 0 },
    sl: { earned: 1.25, deduction: 0 },
    createdAt: '2015-10-31T08:00:00.000Z',
  },
  {
    id: 'amoyan-2015-11-30',
    year: '2015',
    period: '11/30',
    particulars: 'LC/Tardi',
    vl: { earned: 1.25, deduction: 0.01 },
    sl: { earned: 1.25, deduction: 0 },
    createdAt: '2015-11-30T08:00:00.000Z',
  },
  {
    id: 'amoyan-2015-12-31',
    year: '2015',
    period: '12/31',
    particulars: 'LC/Tardi',
    vl: { earned: 1.25, deduction: 0 },
    sl: { earned: 1.25, deduction: 0 },
    createdAt: '2015-12-31T08:00:00.000Z',
  },
  {
    id: 'amoyan-2016-01-31',
    year: '2016',
    period: '01/31',
    particulars: 'LC/Tardi',
    vl: { earned: 1.25, deduction: 0 },
    sl: { earned: 1.25, deduction: 0 },
    createdAt: '2016-01-31T08:00:00.000Z',
  },
  {
    id: 'amoyan-2016-02-29',
    year: '2016',
    period: '02/29',
    particulars: 'LC/Tardi',
    vl: { earned: 1.25, deduction: 0 },
    sl: { earned: 1.25, deduction: 0 },
    createdAt: '2016-02-29T08:00:00.000Z',
  },
  {
    id: 'amoyan-2016-03-31',
    year: '2016',
    period: '03/31',
    particulars: 'LC/Tardi',
    vl: { earned: 1.25, deduction: 0 },
    sl: { earned: 1.25, deduction: 0 },
    createdAt: '2016-03-31T08:00:00.000Z',
  },
  {
    id: 'amoyan-2016-04-30',
    year: '2016',
    period: '04/30',
    particulars: 'LC/Tardi',
    vl: { earned: 1.25, deduction: 0 },
    sl: { earned: 1.25, deduction: 0 },
    createdAt: '2016-04-30T08:00:00.000Z',
  },
  {
    id: 'amoyan-2016-05-31',
    year: '2016',
    period: '05/31',
    particulars: 'LC/Tardi',
    vl: { earned: 1.25, deduction: 0 },
    sl: { earned: 1.25, deduction: 0 },
    createdAt: '2016-05-31T08:00:00.000Z',
  },
  {
    id: 'amoyan-2016-06-21',
    year: '2016',
    period: '06/21',
    particulars: 'SL',
    vl: { earned: 0, deduction: 0 },
    sl: { earned: 0, deduction: 1 },
    createdAt: '2016-06-21T08:00:00.000Z',
  },
  {
    id: 'amoyan-2016-06-30',
    year: '2016',
    period: '06/30',
    particulars: 'LC/Tardi',
    vl: { earned: 1.25, deduction: 0 },
    sl: { earned: 1.25, deduction: 0 },
    createdAt: '2016-06-30T08:00:00.000Z',
  },
  {
    id: 'amoyan-2016-07-31',
    year: '2016',
    period: '07/31',
    particulars: 'LC/Tardi',
    vl: { earned: 1.25, deduction: 0 },
    sl: { earned: 1.25, deduction: 0 },
    createdAt: '2016-07-31T08:00:00.000Z',
  },
  {
    id: 'amoyan-2016-08-19',
    year: '2016',
    period: '08/19',
    particulars: 'FL/VL',
    vl: { earned: 0, deduction: 1 },
    sl: { earned: 0, deduction: 0 },
    createdAt: '2016-08-19T08:00:00.000Z',
  },
  {
    id: 'amoyan-2016-08-31',
    year: '2016',
    period: '08/31',
    particulars: 'LC/Tardi',
    vl: { earned: 1.25, deduction: 0 },
    sl: { earned: 1.25, deduction: 0 },
    createdAt: '2016-08-31T08:00:00.000Z',
  },
  {
    id: 'amoyan-2016-09-30',
    year: '2016',
    period: '09/30',
    particulars: 'LC/Tardi',
    vl: { earned: 1.25, deduction: 0 },
    sl: { earned: 1.25, deduction: 0 },
    createdAt: '2016-09-30T08:00:00.000Z',
  },
  {
    id: 'amoyan-2016-10-30',
    year: '2016',
    period: '10/30',
    particulars: 'LC/Tardi/UT',
    vl: { earned: 1.25, deduction: 0.03 },
    sl: { earned: 1.25, deduction: 0 },
    createdAt: '2016-10-30T08:00:00.000Z',
  },
  {
    id: 'amoyan-2016-11-18',
    year: '2016',
    period: '11/18',
    particulars: 'FL/VL',
    vl: { earned: 0, deduction: 1 },
    sl: { earned: 0, deduction: 0 },
    createdAt: '2016-11-18T08:00:00.000Z',
  },
  {
    id: 'amoyan-2016-11-30',
    year: '2016',
    period: '11/30',
    particulars: 'LC/Tardi',
    vl: { earned: 1.25, deduction: 0 },
    sl: { earned: 1.25, deduction: 0 },
    createdAt: '2016-11-30T08:00:00.000Z',
  },
  {
    id: 'amoyan-2016-12-07',
    year: '2016',
    period: '12/7',
    particulars: 'FL/VL',
    vl: { earned: 0, deduction: 1 },
    sl: { earned: 0, deduction: 0 },
    createdAt: '2016-12-07T08:00:00.000Z',
  },
  {
    id: 'amoyan-2016-12-12',
    year: '2016',
    period: '12/12',
    particulars: 'FL/VL',
    vl: { earned: 0, deduction: 1 },
    sl: { earned: 0, deduction: 0 },
    createdAt: '2016-12-12T08:00:00.000Z',
  },
  {
    id: 'amoyan-2016-12-22',
    year: '2016',
    period: '12/22',
    particulars: 'FL/VL',
    vl: { earned: 0, deduction: 1 },
    sl: { earned: 0, deduction: 0 },
    createdAt: '2016-12-22T08:00:00.000Z',
  },
  {
    id: 'amoyan-2016-12-31',
    year: '2016',
    period: '12/31',
    particulars: 'LC/Tardi',
    vl: { earned: 1.25, deduction: 1 },
    sl: { earned: 1.25, deduction: 0 },
    createdAt: '2016-12-31T08:00:00.000Z',
  },
  {
    id: 'amoyan-2017-01-31',
    year: '2017',
    period: '01/31',
    particulars: 'LC/Tardi 0-0-10',
    vl: { earned: 1.25, deduction: 0.02 },
    sl: { earned: 1.25, deduction: 0 },
    createdAt: '2017-01-31T08:00:00.000Z',
  },
  {
    id: 'amoyan-2017-02-28',
    year: '2017',
    period: '02/28',
    particulars: 'LC/Tardi 0-0-1',
    vl: { earned: 1.25, deduction: 0.01 },
    sl: { earned: 1.25, deduction: 0 },
    createdAt: '2017-02-28T08:00:00.000Z',
  },
  {
    id: 'amoyan-2017-03-30',
    year: '2017',
    period: '03/30',
    particulars: 'LC/Tardi 0-0-0',
    vl: { earned: 1.25, deduction: 0 },
    sl: { earned: 1.25, deduction: 0 },
    createdAt: '2017-03-30T08:00:00.000Z',
  },
];

const OFFICIAL_ROSTER_DEFINITIONS: readonly RosterEntryDef[] = [
  // AGS (9)
  { name: 'AMOYAN, GLADYS O.', section: 'AGS' },
  { name: 'BARAN, FHEL JR. U.', section: 'AGS' },
  { name: 'DAQUIPIL, JANETTE C.', section: 'AGS' },
  { name: 'DURA, AMAR D.', section: 'AGS' },
  { name: 'PALMARES, MONALIZA GRACE E.', section: 'AGS' },
  { name: 'POSTRANO, MARVIN S.', section: 'AGS' },
  { name: 'SOTOMAYOR, MARIO N.', section: 'AGS' },
  { name: 'TICON, JOMAR S.', section: 'AGS' },
  { name: 'TORTOGO, ORLEN L.', section: 'AGS' },

  // BSM (8)
  { name: 'ASEJO, SUSANA M.', section: 'BSM' },
  { name: 'CARCOSIA, SENEN T.', section: 'BSM' },
  { name: 'CASAS, RENELLE JEANNE D.', section: 'BSM' },
  { name: 'GUMAPAC, CRISTOPHER R.', section: 'BSM' },
  { name: 'MANATAD, ANNA DEZA C.', section: 'BSM' },
  { name: 'MARZO, VIVIEN H.', section: 'BSM' },
  { name: 'POLICIOS, EDEN CHARITY M.', section: 'BSM' },
  { name: 'SANCHEZ, MARLON V.', section: 'BSM' },

  // FIN (5)
  { name: 'CALIAO, IVY ROSE C.', section: 'FIN' },
  { name: 'CONVICTO, JESSELYN ANNE L.', section: 'FIN' },
  { name: 'LEGASPI, MARY JANE L.', section: 'FIN' },
  { name: 'LOGROÑO, MA. LOIDA FE B.', section: 'FIN' },
  { name: 'MIRAFLOR, NIÑA JOYCE B.', section: 'FIN' },

  // FM (7)
  { name: 'AMOYAN, MARK RAY E.', section: 'FM' },
  { name: 'DAQUIPIL, JOEBERT S.', section: 'FM' },
  { name: 'DARAY, RENIL G.', section: 'FM' },
  { name: 'FUENTES, RAMONITO S.', section: 'FM' },
  { name: 'LAMA, BRYAN V.', section: 'FM' },
  { name: 'RIVAS, DIOSVEL B.', section: 'FM' },
  { name: 'SILAGAN, ROY A.', section: 'FM' },

  // OBM (3)
  { name: 'DY, CRYSYL JEAN R.', section: 'OBM' },
  { name: 'ORDISTA, IRENE P.', section: 'OBM' },
  { name: 'SUMALPONG, ANDRE BONN M.', section: 'OBM' },

  // QA (4)
  { name: 'CASAS, ROLAND L.', section: 'QA' },
  { name: 'DAWAL, CYNTHIA M.', section: 'QA' },
  { name: 'INVENTO, ROGIE D.', section: 'QA' },
  { name: 'SANTOS, MICHELLE T.', section: 'QA' },
];

function makeRosterDocId(name: string, section: Exclude<EmployeeSectionCode, ''>): string {
  if (name === 'AMOYAN, MARK RAY E.') {
    return 'emp-amoyan-mark-ray';
  }
  const slug = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return sanitizeFirestoreId(`emp-${section.toLowerCase()}-${slug}`, 'emp');
}

export const SEED_EMPLOYEES: Employee[] = (() => {
  const sortedDefinitions = [...OFFICIAL_ROSTER_DEFINITIONS].sort((a, b) =>
    a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }),
  );
  return sortedDefinitions.map((entry, index) => {
    const isAmoyanMarkRay = entry.name === 'AMOYAN, MARK RAY E.';
    const cardNumber = `A-${String(index + 1).padStart(2, '0')}`;
    return {
      id: makeRosterDocId(entry.name, entry.section),
      cardNumber,
      name: entry.name,
      employeeEmail: '',
      position: isAmoyanMarkRay ? 'CLERK III' : 'Staff',
      employmentStatus: 'Permanent',
      civilStatus: isAmoyanMarkRay ? 'Single' : '',
      entranceToDuty: isAmoyanMarkRay ? 'July 20, 2015' : '',
      directorateOffice: 'DDN',
      section: entry.section,
      initialVlBalance: 0,
      initialSlBalance: 0,
      createdAt: isAmoyanMarkRay ? '2015-07-20T08:00:00.000Z' : '2026-01-01T08:00:00.000Z',
      entries: isAmoyanMarkRay ? AMOYAN_MARK_RAY_ENTRIES : [],
    };
  });
})();
