import { useEffect, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Printer,
  RotateCcw,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import type { ComputedLeaveRow, Employee } from '../types/leave';
import { splitIntoLeaveCardSheets } from '../utils/leaveCardSheets';
import {
  DEFAULT_PRINT_OPTIONS,
  buildPrintPageCss,
  clampCopies,
  getMarginMm,
  getPaperLabel,
  type PrintFontSize,
  type PrintMarginPreset,
  type PrintOptions,
  type PrintPaperSize,
} from '../utils/printOptions';
import { OfficialLeaveCardSheet } from './OfficialLeaveCardSheet';

interface PrintLeaveCardModalProps {
  isOpen: boolean;
  employee: Employee;
  rows: ComputedLeaveRow[];
  onClose: () => void;
}

export function PrintLeaveCardModal({
  isOpen,
  employee,
  rows,
  onClose,
}: PrintLeaveCardModalProps) {
  const [options, setOptions] = useState<PrintOptions>(DEFAULT_PRINT_OPTIONS);
  const [showAdvanced, setShowAdvanced] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const sheetCount = splitIntoLeaveCardSheets(employee, rows).length;
  const marginMm = getMarginMm(options.margins);
  const pageSummary = `${sheetCount > 1 ? `${sheetCount} cards · ` : ''}${getPaperLabel(
    options.paperSize,
  )} · ${options.orientation === 'portrait' ? 'Portrait' : 'Landscape'} · ${marginMm} mm margins · ${
    options.copies
  } ${options.copies === 1 ? 'copy' : 'copies'}`;

  const handlePrintNow = () => {
    window.print();
  };

  const handleResetOptions = () => {
    setOptions(DEFAULT_PRINT_OPTIONS);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-slate-900/60 print:static print:inset-auto print:block print:p-0 print:bg-white"
      role="dialog"
      aria-modal="true"
      aria-labelledby="print-modal-title"
    >
      {/* Dynamic @page settings for the active Print Card configuration */}
      <style>{`@media print { ${buildPrintPageCss(options)} }`}</style>

      <div className="w-full max-w-6xl max-h-[92vh] bg-white border border-slate-200 rounded-lg shadow-2xl flex flex-col lg:flex-row overflow-hidden print:block print:max-w-none print:max-h-none print:border-0 print:rounded-none print:shadow-none print:overflow-visible">
        {/* Left Pane: Printer Options & Advanced Options */}
        <aside className="no-print lg:w-[330px] shrink-0 border-b lg:border-b-0 lg:border-r border-slate-200 bg-slate-50 flex flex-col max-h-[48vh] lg:max-h-[92vh]">
          <div className="px-5 py-4 border-b border-slate-200 bg-white flex items-start justify-between gap-3 shrink-0">
            <div>
              <h2 id="print-modal-title" className="text-base font-semibold text-slate-900">
                Print Leave Card
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Configure printer settings and advanced layout options before printing.
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close print options"
              className="lg:hidden p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 rounded-md transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
            {/* Standard Printer Options */}
            <div className="space-y-3.5">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Printer Options
              </h3>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="print-paper-size" className="block text-xs font-medium text-slate-700 mb-1">
                    Paper Size
                  </label>
                  <select
                    id="print-paper-size"
                    value={options.paperSize}
                    onChange={(e) =>
                      setOptions((prev) => ({
                        ...prev,
                        paperSize: e.target.value as PrintPaperSize,
                      }))
                    }
                    className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20 focus:border-[#1E3A5F]"
                  >
                    <option value="letter">Letter (8.5 × 11 in)</option>
                    <option value="a4">A4 (210 × 297 mm)</option>
                    <option value="legal">Legal (8.5 × 14 in)</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="print-copies" className="block text-xs font-medium text-slate-700 mb-1">
                    Copies
                  </label>
                  <input
                    id="print-copies"
                    type="number"
                    min={1}
                    max={20}
                    value={options.copies}
                    onChange={(e) =>
                      setOptions((prev) => ({
                        ...prev,
                        copies: clampCopies(Number(e.target.value)),
                      }))
                    }
                    className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20 focus:border-[#1E3A5F]"
                  />
                </div>
              </div>

              <div>
                <span className="block text-xs font-medium text-slate-700 mb-1">Orientation</span>
                <div className="grid grid-cols-2 gap-2">
                  {(['portrait', 'landscape'] as const).map((orient) => {
                    const active = options.orientation === orient;
                    return (
                      <button
                        key={orient}
                        type="button"
                        onClick={() =>
                          setOptions((prev) => ({ ...prev, orientation: orient }))
                        }
                        className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#1E3A5F] text-white border-[#1E3A5F] hover:bg-[#294973]'
                            : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100 hover:text-slate-900 hover:border-slate-400'
                        }`}
                      >
                        {orient === 'portrait' ? 'Portrait' : 'Landscape'}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="print-margins" className="block text-xs font-medium text-slate-700 mb-1">
                    Margins
                  </label>
                  <select
                    id="print-margins"
                    value={options.margins}
                    onChange={(e) =>
                      setOptions((prev) => ({
                        ...prev,
                        margins: e.target.value as PrintMarginPreset,
                      }))
                    }
                    className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20 focus:border-[#1E3A5F]"
                  >
                    <option value="default">Default (10 mm)</option>
                    <option value="narrow">Narrow (5 mm)</option>
                    <option value="wide">Wide (18 mm)</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="print-scale" className="block text-xs font-medium text-slate-700 mb-1">
                    Scale
                  </label>
                  <select
                    id="print-scale"
                    value={options.scale}
                    onChange={(e) =>
                      setOptions((prev) => ({
                        ...prev,
                        scale: Number(e.target.value),
                      }))
                    }
                    className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20 focus:border-[#1E3A5F]"
                  >
                    <option value={100}>Fit / 100%</option>
                    <option value={95}>95%</option>
                    <option value={90}>90%</option>
                    <option value={85}>85%</option>
                  </select>
                </div>
              </div>
            </div>

            {/* Collapsible Advanced Options */}
            <div className="pt-3 border-t border-slate-200">
              <button
                type="button"
                aria-expanded={showAdvanced}
                onClick={() => setShowAdvanced((prev) => !prev)}
                className="w-full flex items-center justify-between px-2.5 py-2 -mx-2.5 rounded-md text-xs font-semibold text-slate-700 hover:bg-slate-200/70 hover:text-slate-900 transition-colors cursor-pointer"
              >
                <span className="inline-flex items-center gap-2">
                  <SlidersHorizontal className="w-3.5 h-3.5 text-[#1E3A5F]" aria-hidden="true" />
                  <span>Advanced Options</span>
                </span>
                {showAdvanced ? (
                  <ChevronDown className="w-4 h-4 text-slate-500" aria-hidden="true" />
                ) : (
                  <ChevronRight className="w-4 h-4 text-slate-500" aria-hidden="true" />
                )}
              </button>

              {showAdvanced && (
                <div className="mt-3 space-y-3.5 pl-0.5">
                  <div>
                    <span className="block text-xs font-medium text-slate-700 mb-1">
                      Color Mode
                    </span>
                    <div className="grid grid-cols-2 gap-2">
                      {(['color', 'monochrome'] as const).map((mode) => {
                        const active = options.colorMode === mode;
                        return (
                          <button
                            key={mode}
                            type="button"
                            onClick={() =>
                              setOptions((prev) => ({ ...prev, colorMode: mode }))
                            }
                            className={`px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors cursor-pointer ${
                              active
                                ? 'bg-[#1E3A5F] text-white border-[#1E3A5F] hover:bg-[#294973]'
                                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100 hover:text-slate-900 hover:border-slate-400'
                            }`}
                          >
                            {mode === 'color' ? 'Color' : 'Black & White'}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <span className="block text-xs font-medium text-slate-700 mb-1">
                      Form Rows
                    </span>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setOptions((prev) => ({ ...prev, padBlankRows: true }))
                        }
                        className={`px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors cursor-pointer ${
                          options.padBlankRows
                            ? 'bg-[#1E3A5F] text-white border-[#1E3A5F] hover:bg-[#294973]'
                            : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100 hover:text-slate-900 hover:border-slate-400'
                        }`}
                      >
                        Pad to 30 rows
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setOptions((prev) => ({ ...prev, padBlankRows: false }))
                        }
                        className={`px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors cursor-pointer ${
                          !options.padBlankRows
                            ? 'bg-[#1E3A5F] text-white border-[#1E3A5F] hover:bg-[#294973]'
                            : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100 hover:text-slate-900 hover:border-slate-400'
                        }`}
                      >
                        Filled rows only
                      </button>
                    </div>
                  </div>

                  <div>
                    <span className="block text-xs font-medium text-slate-700 mb-1">
                      Table Font Size
                    </span>
                    <div className="grid grid-cols-3 gap-1.5">
                      {(['compact', 'standard', 'large'] as PrintFontSize[]).map((size) => {
                        const active = options.fontSize === size;
                        return (
                          <button
                            key={size}
                            type="button"
                            onClick={() =>
                              setOptions((prev) => ({ ...prev, fontSize: size }))
                            }
                            className={`px-2 py-1.5 text-xs font-medium rounded-md border capitalize transition-colors cursor-pointer ${
                              active
                                ? 'bg-[#1E3A5F] text-white border-[#1E3A5F] hover:bg-[#294973]'
                                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100 hover:text-slate-900 hover:border-slate-400'
                            }`}
                          >
                            {size}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="space-y-2 pt-1">
                    <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={options.showYearHighlights}
                        onChange={(e) =>
                          setOptions((prev) => ({
                            ...prev,
                            showYearHighlights: e.target.checked,
                          }))
                        }
                        disabled={options.colorMode === 'monochrome'}
                        className="rounded border-slate-300 text-[#1E3A5F] focus:ring-[#1E3A5F]"
                      />
                      <span className={options.colorMode === 'monochrome' ? 'text-slate-400' : ''}>
                        Show year cell highlights
                      </span>
                    </label>

                    <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={options.showPrintFooter}
                        onChange={(e) =>
                          setOptions((prev) => ({
                            ...prev,
                            showPrintFooter: e.target.checked,
                          }))
                        }
                        className="rounded border-slate-300 text-[#1E3A5F] focus:ring-[#1E3A5F]"
                      />
                      <span>Include print date footer</span>
                    </label>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Left Pane Footer Actions */}
          <div className="px-5 py-3.5 border-t border-slate-200 bg-white flex items-center justify-between gap-2 shrink-0">
            <button
              type="button"
              onClick={handleResetOptions}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-600 bg-white border border-slate-300 rounded-md hover:bg-slate-100 hover:text-slate-900 hover:border-slate-400 transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Reset</span>
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-100 hover:text-slate-900 hover:border-slate-400 transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handlePrintNow}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-[#1E3A5F] rounded-md hover:bg-[#294973] active:bg-[#162D4A] transition-colors cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Print Now</span>
              </button>
            </div>
          </div>
        </aside>

        {/* Right Pane: Live Print Preview */}
        <div className="flex-1 min-w-0 flex flex-col min-h-0 print:block">
          <div className="no-print px-4 sm:px-5 py-3 border-b border-slate-200 bg-white flex items-center justify-between gap-3 shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-xs font-semibold text-slate-700 whitespace-nowrap">
                Print Preview
              </span>
              <span className="text-xs text-slate-500 truncate">{pageSummary}</span>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close print options"
              className="hidden lg:inline-flex p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 rounded-md transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          <div
            className="flex-1 overflow-y-auto bg-slate-100 print:bg-white print:p-0 print:overflow-visible"
            style={{ padding: `${Math.max(12, marginMm * 1.4)}px` }}
          >
            <OfficialLeaveCardSheet
              employee={employee}
              rows={rows}
              ariaLabel="Print Preview of Official NFA Employee Leave Card"
              minRows={options.padBlankRows ? 30 : 0}
              monochrome={options.colorMode === 'monochrome'}
              showYearHighlights={options.showYearHighlights}
              fontSize={options.fontSize}
              showPrintFooter={options.showPrintFooter}
              landscape={options.orientation === 'landscape'}
              scale={options.scale}
            />

            {/* Extra copies rendered only during printing */}
            {options.copies > 1 &&
              Array.from({ length: options.copies - 1 }).map((_, idx) => (
                <div key={`copy-${idx + 2}`} className="hidden print:block print:break-before-page">
                  <OfficialLeaveCardSheet
                    employee={employee}
                    rows={rows}
                    ariaLabel={`Printable Official NFA Employee Leave Card Copy ${idx + 2}`}
                    minRows={options.padBlankRows ? 30 : 0}
                    monochrome={options.colorMode === 'monochrome'}
                    showYearHighlights={options.showYearHighlights}
                    fontSize={options.fontSize}
                    showPrintFooter={options.showPrintFooter}
                    landscape={options.orientation === 'landscape'}
                    scale={options.scale}
                  />
                </div>
              ))}
          </div>
        </div>
      </div>
    </div>
  );
}
