import {
  normalizeCivilStatus,
  normalizeEmploymentStatus,
  normalizeScannedCredentials,
  normalizeSectionFromText,
  type ScanTargetMode,
  type ScannedCredentialFields,
} from './credentialScanner';

const STOP_LABEL_PATTERN =
  /(?:\b(?:employment\s*status|civil\s*status|entrance\s*to\s*duty|directorate|office|position|designation|card\s*no\.?|section|division|period|particulars|email|e-mail|contact|mobile|phone|tel\.?|bal\.?\s*brought\s*forward)\b)/i;

function cleanCapturedSegment(raw: string, maxLen = 120): string {
  const withoutTrailingLabel = raw.split(STOP_LABEL_PATTERN)[0] ?? raw;
  return withoutTrailingLabel
    .replace(/^[|:\-–—_\s]+/, '')
    .replace(/[|:\-–—_\s]+$/, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function extractAfterLabel(lines: string[], labelRegex: RegExp, maxLen = 120): string {
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const match = labelRegex.exec(line);
    if (!match) continue;
    const remainder = line.slice(match.index + match[0].length);
    const cleaned = cleanCapturedSegment(remainder, maxLen);
    if (cleaned.length >= 2) {
      return cleaned;
    }
    const nextLine = lines[i + 1];
    if (nextLine && !STOP_LABEL_PATTERN.test(nextLine.trim())) {
      const nextCleaned = cleanCapturedSegment(nextLine, maxLen);
      if (nextCleaned.length >= 2) {
        return nextCleaned;
      }
    }
  }
  return '';
}

function extractEmail(text: string): string {
  const match = /\b[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}\b/.exec(text);
  return match ? match[0].toLowerCase() : '';
}

function extractPhone(text: string): string {
  const candidates = text.match(/(?:\+?63[\s.-]?9\d{2}|09\d{2}|0\d{2})[\s.-]?\d{3}[\s.-]?\d{4}\b/g);
  if (candidates && candidates.length > 0) {
    return candidates[0].replace(/\s+/g, ' ').trim();
  }
  const labeled = /(?:mobile|phone|contact|tel\.?|cell)\s*(?:no\.?|number|#)?\s*[:\-]?\s*([+0-9()\-\s]{7,24})/i.exec(
    text,
  );
  if (labeled) {
    const digits = labeled[1].replace(/\D/g, '');
    if (digits.length >= 7 && digits.length <= 15) {
      return labeled[1].replace(/\s+/g, ' ').trim();
    }
  }
  return '';
}

function extractCardNumber(text: string): string {
  const match = /\b(?:card|id)\s*(?:no\.?|number|#)\s*[:\-]?\s*([A-Za-z0-9\-/]{1,20})\b/i.exec(text);
  if (!match) return '';
  const candidate = match[1].trim();
  if (/^(?:name|of|the|no)$/i.test(candidate)) return '';
  return candidate;
}

function extractCommaFormattedName(lines: string[]): string {
  for (const line of lines) {
    if (/\b(?:national\s+food\s+authority|leave\s+card|republic\s+of|brgy\.?|city|province|magdum|tagum|davao)\b/i.test(line)) {
      continue;
    }
    const match =
      /\b([A-ZÑ][A-Za-zÑñ'-]{1,28}(?:\s+(?:DE|DEL|DELA|LA|LOS|LAS|SAN|STA|STO)\.?\s+[A-ZÑ][A-Za-zÑñ'-]{1,24})?\s*,\s*[A-ZÑ][A-Za-zÑñ.'-]{0,28}(?:\s+[A-ZÑ][A-Za-zÑñ.'-]{0,24}){0,4})(?=$|[\s,;|])/.exec(
        line,
      );
    if (!match) continue;
    const candidate = cleanCapturedSegment(match[1], 100);
    if (/\d/.test(candidate)) continue;
    if (candidate.length >= 5) {
      return candidate;
    }
  }
  return '';
}

function extractDate(raw: string): string {
  const monthDate =
    /\b(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?\s+\d{1,2},?\s+\d{2,4}\b/i.exec(
      raw,
    );
  if (monthDate) return monthDate[0].replace(/\s+/g, ' ').trim();
  const numericDate = /\b\d{1,2}[/-]\d{1,2}[/-]\d{2,4}\b/.exec(raw);
  return numericDate ? numericDate[0] : '';
}

function extractOpeningBalances(text: string): { vl: string; sl: string } {
  const lineMatch = /bal(?:ance)?\.?\s*brought\s*forward[^\n]*/i.exec(text);
  if (!lineMatch) return { vl: '', sl: '' };
  const nums = lineMatch[0].match(/\b\d{1,4}(?:\.\d{1,3})?\b/g) ?? [];
  return { vl: nums[0] ?? '', sl: nums[1] ?? '' };
}

function looksLikeValidPersonName(value: string): boolean {
  if (!value || value.length < 3 || value.length > 100) return false;
  if (value.includes('@') || /\d{2,}/.test(value)) return false;
  if (/\b(?:national\s+food|authority|employee'?s?\s+leave|vacation\s+leave|sick\s+leave|republic\s+of|particulars)\b/i.test(value)) {
    return false;
  }
  const letters = value.replace(/[^A-Za-zÑñ]/g, '');
  return letters.length >= 3;
}

/**
 * Parses raw text produced by on-device OCR (used on static hosts when the live
 * server scan endpoint is unavailable) into normalized credential fields.
 */
export function parseCredentialsFromOcrText(
  rawText: string,
  target: ScanTargetMode,
): ScannedCredentialFields {
  const normalizedText = rawText.replace(/\r\n/g, '\n');
  const lines = normalizedText
    .split('\n')
    .map((line) => line.replace(/[|_]{2,}/g, ' ').replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  const labeledName = extractAfterLabel(lines, /\b(?:full\s*name|employee\s*name|name)\s*[:.\-]\s*/i, 100);
  const commaName = extractCommaFormattedName(lines);
  const candidateName = looksLikeValidPersonName(labeledName)
    ? labeledName
    : looksLikeValidPersonName(commaName)
      ? commaName
      : '';

  const position = extractAfterLabel(lines, /\b(?:position|designation|job\s*title)\s*[:.\-]\s*/i, 100);
  const rawEmploymentStatus =
    extractAfterLabel(lines, /\bemployment\s*status\s*[:.\-]\s*/i, 40) ||
    (/\b(?:permanent|regular\s+plantilla|temporary|casual|job\s+order)\b/i.exec(normalizedText)?.[0] ?? '');
  const rawCivilStatus =
    extractAfterLabel(lines, /\bcivil\s*status\s*[:.\-]\s*/i, 30) ||
    (/\b(?:single|married|widowed|separated)\b/i.exec(normalizedText)?.[0] ?? '');
  const entranceLine = extractAfterLabel(
    lines,
    /\b(?:entrance\s*to\s*duty|date\s*hired|date\s*appointed)\s*[:.\-]?\s*/i,
    60,
  );
  const entranceToDuty = extractDate(entranceLine) || entranceLine;
  const directorateOffice = extractAfterLabel(
    lines,
    /\b(?:directorate\s*\/?\s*office|branch\s*\/?\s*office|office|directorate|branch)\s*[:.\-]\s*/i,
    80,
  );
  const rawSection = extractAfterLabel(lines, /\b(?:section|unit)\s*[:.\-]\s*/i, 60);
  const section =
    normalizeSectionFromText(rawSection) || normalizeSectionFromText(directorateOffice);
  const balances = extractOpeningBalances(normalizedText);

  const rawPassword =
    target === 'admin-auth'
      ? extractAfterLabel(lines, /\b(?:password|passcode)\s*[:\-]\s*/i, 100).split(/\s+/)[0] ?? ''
      : '';

  return normalizeScannedCredentials(
    {
      name: candidateName,
      cardNumber: extractCardNumber(normalizedText),
      email: extractEmail(normalizedText),
      password: rawPassword,
      contactNumber: extractPhone(normalizedText),
      position,
      employmentStatus: normalizeEmploymentStatus(rawEmploymentStatus),
      civilStatus: normalizeCivilStatus(rawCivilStatus),
      entranceToDuty,
      directorateOffice,
      section,
      initialVlBalance: balances.vl,
      initialSlBalance: balances.sl,
    },
    target,
  );
}
