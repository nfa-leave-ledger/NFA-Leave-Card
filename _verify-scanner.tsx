import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import './src/index.css';
import {
  FullLeaveCardScannerModal,
  type FullLeaveCardImportPayload,
} from './src/components/FullLeaveCardScannerModal';
import type { Employee } from './src/types/leave';
import smokeData from './.playwright-cli/smoke-pages.json';

const SAMPLE_EMPLOYEES: Employee[] = [
  {
    id: 'emp-amoyan',
    cardNumber: '1',
    name: 'AMOYAN, MARK RAY E.',
    position: 'CLERK III',
    employmentStatus: 'Permanent',
    civilStatus: 'Single',
    entranceToDuty: 'July 20, 2015',
    directorateOffice: 'DDN',
    section: 'AGS',
    initialVlBalance: 0,
    initialSlBalance: 0,
    createdAt: '2026-01-01T00:00:00Z',
    entries: [
      {
        id: 'e1',
        year: '2015',
        period: '07/31',
        particulars: 'LC/Tardi',
        vl: { earned: 0.417, deduction: 0 },
        sl: { earned: 0.417, deduction: 0 },
        createdAt: '2026-01-01T00:00:00Z',
      },
    ],
  },
  {
    id: 'emp-policios',
    cardNumber: '1',
    name: 'POLICIOS, EDEN CHARITY',
    position: 'GOA-I',
    employmentStatus: 'Permanent',
    civilStatus: 'Single',
    entranceToDuty: '6/16/14',
    directorateOffice: 'DDN',
    section: 'BSM',
    initialVlBalance: 18.79,
    initialSlBalance: 30,
    createdAt: '2026-01-01T00:00:00Z',
    entries: [
      {
        id: 'e2',
        year: '2016',
        period: '05/31',
        particulars: 'LC/Tardi 2x',
        vl: { earned: 0, deduction: 0 },
        sl: { earned: 0, deduction: 0 },
        createdAt: '2026-01-01T00:00:00Z',
      },
    ],
  },
];

// Intercept /api/scan-leave-card inside this temporary visual harness using real live Gemini smoke output
const origFetch = window.fetch.bind(window);
window.fetch = async (input, init) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  if (url.includes('/api/scan-leave-card')) {
    const body = JSON.parse(String(init?.body ?? '{}')) as { pageNumber?: number };
    const idx = Math.max(0, (body.pageNumber ?? 1) - 1);
    const page = smokeData.pages[idx] ?? smokeData.pages[0];
    await new Promise((r) => setTimeout(r, 250));
    return new Response(JSON.stringify({ page, rawRowCount: page.rows.length }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }
  return origFetch(input, init);
};

function Harness() {
  const [open, setOpen] = useState(true);
  const [savedSummary, setSavedSummary] = useState<string>('');

  const handleImport = async (payload: FullLeaveCardImportPayload) => {
    setSavedSummary(
      `SAVED:${payload.mode}:${payload.headerData.name}:${payload.entries.length}`,
    );
    setOpen(false);
  };

  return (
    <div className="p-6">
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="px-4 py-2 text-xs font-semibold text-white bg-[#1E3A5F] rounded-md"
      >
        Reopen Scanner
      </button>
      {savedSummary && (
        <p data-testid="harness-saved" className="mt-3 text-sm font-mono text-emerald-700">
          {savedSummary}
        </p>
      )}
      <FullLeaveCardScannerModal
        isOpen={open}
        employees={SAMPLE_EMPLOYEES}
        nextCardNumber="2"
        getIdToken={async () => 'harness-token'}
        onClose={() => setOpen(false)}
        onImport={handleImport}
      />
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<Harness />);
