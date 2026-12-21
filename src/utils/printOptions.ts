export type PrintPaperSize = 'letter' | 'a4' | 'legal';
export type PrintOrientation = 'portrait' | 'landscape';
export type PrintMarginPreset = 'default' | 'narrow' | 'wide';
export type PrintColorMode = 'color' | 'monochrome';
export type PrintFontSize = 'compact' | 'standard' | 'large';

export interface PrintOptions {
  paperSize: PrintPaperSize;
  orientation: PrintOrientation;
  margins: PrintMarginPreset;
  scale: number; // percentage: 85 | 90 | 95 | 100
  copies: number; // 1..20
  colorMode: PrintColorMode;
  padBlankRows: boolean;
  showYearHighlights: boolean;
  fontSize: PrintFontSize;
  showPrintFooter: boolean;
}

export const DEFAULT_PRINT_OPTIONS: PrintOptions = {
  paperSize: 'letter',
  orientation: 'portrait',
  margins: 'default',
  scale: 100,
  copies: 1,
  colorMode: 'color',
  padBlankRows: true,
  showYearHighlights: true,
  fontSize: 'standard',
  showPrintFooter: true,
};

export function getMarginMm(preset: PrintMarginPreset): number {
  switch (preset) {
    case 'narrow':
      return 5;
    case 'wide':
      return 18;
    case 'default':
    default:
      return 10;
  }
}

export function getPaperLabel(paperSize: PrintPaperSize): string {
  switch (paperSize) {
    case 'a4':
      return 'A4';
    case 'legal':
      return 'Legal';
    case 'letter':
    default:
      return 'Letter';
  }
}

export function clampCopies(value: number): number {
  if (!Number.isFinite(value)) return 1;
  return Math.min(20, Math.max(1, Math.round(value)));
}

export function buildPrintPageCss(options: PrintOptions): string {
  const marginMm = getMarginMm(options.margins);
  return `@page { size: ${options.paperSize} ${options.orientation}; margin: 0; @top-left { content: none; } @top-center { content: none; } @top-right { content: none; } @bottom-left { content: none; } @bottom-center { content: none; } @bottom-right { content: none; } } @media print { .print-page-sheet { padding: ${marginMm}mm !important; box-sizing: border-box !important; } }`;
}
