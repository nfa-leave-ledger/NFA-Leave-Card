import { useEffect } from 'react';
import { Download, FileCode2, FileSpreadsheet, X } from 'lucide-react';
import type { ComputedLeaveRow, Employee } from '../types/leave';
import {
  buildExportFilename,
  buildLeaveCardCsv,
  buildLeaveCardHtml,
  downloadLeaveCardPdf,
  triggerFileDownload,
} from '../utils/exportLeaveCard';
import { DEFAULT_PRINT_OPTIONS, buildPrintPageCss } from '../utils/printOptions';
import { OfficialLeaveCardSheet } from './OfficialLeaveCardSheet';

interface ExportLeaveCardModalProps {
  isOpen: boolean;
  employee: Employee;
  rows: ComputedLeaveRow[];
  onClose: () => void;
}

export function ExportLeaveCardModal({
  isOpen,
  employee,
  rows,
  onClose,
}: ExportLeaveCardModalProps) {
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleDownloadPdf = () => {
    downloadLeaveCardPdf(employee, rows);
  };

  const handleDownloadHtml = () => {
    const html = buildLeaveCardHtml(employee, rows);
    const filename = buildExportFilename(employee, 'html');
    triggerFileDownload(html, filename, 'text/html;charset=utf-8');
  };

  const handleDownloadCsv = () => {
    const csv = buildLeaveCardCsv(employee, rows);
    const filename = buildExportFilename(employee, 'csv');
    triggerFileDownload(csv, filename, 'text/csv;charset=utf-8');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-slate-900/60 print:static print:inset-auto print:block print:p-0 print:bg-white"
      role="dialog"
      aria-modal="true"
      aria-labelledby="export-modal-title"
    >
      <div className="w-full max-w-5xl max-h-[92vh] bg-white border border-slate-200 rounded-lg shadow-2xl flex flex-col overflow-hidden print:max-w-none print:max-h-none print:border-0 print:rounded-none print:shadow-none print:overflow-visible">
        {/* Modal Toolbar (hidden when printing) */}
        <div className="no-print px-4 sm:px-6 py-3.5 border-b border-slate-200 bg-slate-50 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 shrink-0">
          <div className="flex items-start justify-between gap-3 min-w-0">
            <div className="min-w-0">
              <h2 id="export-modal-title" className="text-base font-semibold text-slate-900">
                Export Leave Card — Final Output Preview
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Preview the official National Food Authority Employee&apos;s Leave Card form before downloading as PDF, HTML, or CSV.
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close export preview"
              className="lg:hidden p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 rounded-md transition-colors shrink-0 cursor-pointer"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleDownloadPdf}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#1E3A5F] rounded-md hover:bg-[#294973] active:bg-[#162D4A] transition-colors whitespace-nowrap cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Download PDF</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadHtml}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-100 hover:text-slate-900 hover:border-slate-400 transition-colors whitespace-nowrap cursor-pointer"
            >
              <FileCode2 className="w-3.5 h-3.5 text-[#1E3A5F]" aria-hidden="true" />
              <span>Download Form (.html)</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadCsv}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-100 hover:text-slate-900 hover:border-slate-400 transition-colors whitespace-nowrap cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
              <span>Download CSV</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close export preview"
              className="hidden lg:inline-flex p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 rounded-md transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Paper Form Preview Area */}
        <div className="flex-1 overflow-y-auto bg-slate-100 p-3 sm:p-6 print:bg-white print:p-0 print:overflow-visible">
          <style>{buildPrintPageCss(DEFAULT_PRINT_OPTIONS)}</style>
          <OfficialLeaveCardSheet
            employee={employee}
            rows={rows}
            ariaLabel="Official NFA Employee Leave Card Preview"
          />
        </div>
      </div>
    </div>
  );
}
