import type { Employee } from '../types/leave';

export interface ParsedPersonName {
  surnameTokens: string[];
  givenTokens: string[];
  middleInitial: string | null;
}

export interface EmployeeNameSession {
  mode: 'employee-name';
  employeeIds: string[];
  selectedEmployeeId: string;
  displayName: string;
  queryName: string;
}

const SURNAME_PARTICLES = new Set([
  'de',
  'del',
  'dela',
  'di',
  'do',
  'dos',
  'el',
  'la',
  'las',
  'los',
  'san',
  'santa',
  'sta',
  'sto',
  'van',
  'von',
  'mc',
  'mac',
]);

const SUFFIX_TOKENS = new Set(['jr', 'sr', 'ii', 'iii', 'iv', 'v']);

function tokenizeSegment(raw: string): string[] {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\./g, ' ')
    .replace(/[^a-z0-9\s'-]/g, ' ')
    .split(/\s+/)
    .map((token) => token.replace(/^['-]+|['-]+$/g, ''))
    .filter(Boolean);
}

function stripSuffixTokens(tokens: string[]): string[] {
  if (tokens.length <= 1) return tokens;
  const copy = [...tokens];
  while (copy.length > 1 && SUFFIX_TOKENS.has(copy[copy.length - 1])) {
    copy.pop();
  }
  return copy;
}

function splitGivenAndMiddle(tokens: string[]): {
  givenTokens: string[];
  middleInitial: string | null;
} {
  const cleaned = stripSuffixTokens(tokens);
  if (cleaned.length <= 1) {
    return { givenTokens: cleaned, middleInitial: null };
  }
  const lastToken = cleaned[cleaned.length - 1];
  if (lastToken.length === 1) {
    return {
      givenTokens: cleaned.slice(0, -1),
      middleInitial: lastToken,
    };
  }
  return {
    givenTokens: cleaned,
    middleInitial: null,
  };
}

function extractTrailingSurname(tokens: string[]): {
  leadingTokens: string[];
  surnameTokens: string[];
} {
  if (tokens.length <= 1) {
    return { leadingTokens: [], surnameTokens: tokens };
  }
  let surnameStart = tokens.length - 1;
  while (surnameStart > 1 && SURNAME_PARTICLES.has(tokens[surnameStart - 1])) {
    surnameStart -= 1;
  }
  // Handle two-word particles like "DE LA CRUZ" or "DE LOS SANTOS"
  if (surnameStart === tokens.length - 1 && tokens.length >= 3) {
    const prev = tokens[tokens.length - 2];
    const prev2 = tokens[tokens.length - 3];
    if (SURNAME_PARTICLES.has(prev) && SURNAME_PARTICLES.has(prev2)) {
      surnameStart = tokens.length - 3;
    }
  }
  return {
    leadingTokens: tokens.slice(0, surnameStart),
    surnameTokens: tokens.slice(surnameStart),
  };
}

export function parseStoredEmployeeName(fullName: string): ParsedPersonName {
  const trimmed = fullName.trim();
  if (!trimmed) {
    return { surnameTokens: [], givenTokens: [], middleInitial: null };
  }

  if (trimmed.includes(',')) {
    const [rawSurname, ...rest] = trimmed.split(',');
    const surnameTokens = tokenizeSegment(rawSurname);
    const afterTokens = tokenizeSegment(rest.join(' '));
    const { givenTokens, middleInitial } = splitGivenAndMiddle(afterTokens);
    return {
      surnameTokens,
      givenTokens,
      middleInitial,
    };
  }

  const tokens = stripSuffixTokens(tokenizeSegment(trimmed));
  if (tokens.length === 1) {
    return { surnameTokens: tokens, givenTokens: [], middleInitial: null };
  }

  const { leadingTokens, surnameTokens } = extractTrailingSurname(tokens);
  const { givenTokens, middleInitial } = splitGivenAndMiddle(leadingTokens);
  return {
    surnameTokens,
    givenTokens,
    middleInitial,
  };
}

function arraysEqual(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((val, idx) => val === b[idx]);
}

function isGivenTokenMatch(queryGiven: string[], cardGiven: string[]): boolean {
  if (queryGiven.length === 0) return true;
  if (cardGiven.length === 0) return false;
  if (queryGiven.length > cardGiven.length) return false;
  // Query given tokens match a prefix or ordered subsequence of card given names
  let cardIdx = 0;
  for (const token of queryGiven) {
    while (cardIdx < cardGiven.length && cardGiven[cardIdx] !== token) {
      cardIdx += 1;
    }
    if (cardIdx >= cardGiven.length) return false;
    cardIdx += 1;
  }
  return true;
}

function isMiddleCompatible(
  queryMiddle: string | null,
  cardMiddle: string | null,
): boolean {
  if (!queryMiddle || !cardMiddle) {
    return true;
  }
  return queryMiddle === cardMiddle;
}

export function validateEmployeeNameQuery(rawInput: string): string | null {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return 'Please enter your full name or surname.';
  }
  if (trimmed.includes('@')) {
    return 'Enter your full name or surname here. Admins sign in on the Admin tab.';
  }
  const tokens = tokenizeSegment(trimmed);
  const joinedLength = tokens.join('').length;
  if (tokens.length === 0 || joinedLength < 2) {
    return 'Please enter at least 2 characters of your surname or full name.';
  }
  return null;
}

export function doesEmployeeNameMatchQuery(cardName: string, rawQuery: string): boolean {
  const validationError = validateEmployeeNameQuery(rawQuery);
  if (validationError) return false;

  const card = parseStoredEmployeeName(cardName);
  if (card.surnameTokens.length === 0) return false;

  const trimmedQuery = rawQuery.trim();

  // Case A: Query uses "SURNAME, FIRSTNAME [M.]" format
  if (trimmedQuery.includes(',')) {
    const [rawSurname, ...rest] = trimmedQuery.split(',');
    const qSurname = tokenizeSegment(rawSurname);
    if (!arraysEqual(qSurname, card.surnameTokens)) {
      return false;
    }
    const afterTokens = tokenizeSegment(rest.join(' '));
    const { givenTokens: qGiven, middleInitial: qMiddle } = splitGivenAndMiddle(afterTokens);
    return (
      isGivenTokenMatch(qGiven, card.givenTokens) &&
      isMiddleCompatible(qMiddle, card.middleInitial)
    );
  }

  const queryTokens = stripSuffixTokens(tokenizeSegment(trimmedQuery));
  if (queryTokens.length === 0) return false;

  // Case B: Surname-only input (e.g. "AMOYAN" or "DELA CRUZ")
  if (arraysEqual(queryTokens, card.surnameTokens)) {
    return true;
  }

  // Case C: Full name in "FIRSTNAME [M.] SURNAME" order (trailing surname)
  const surnameLen = card.surnameTokens.length;
  if (
    queryTokens.length > surnameLen &&
    arraysEqual(queryTokens.slice(-surnameLen), card.surnameTokens)
  ) {
    const leading = queryTokens.slice(0, queryTokens.length - surnameLen);
    const { givenTokens: qGiven, middleInitial: qMiddle } = splitGivenAndMiddle(leading);
    if (
      isGivenTokenMatch(qGiven, card.givenTokens) &&
      isMiddleCompatible(qMiddle, card.middleInitial)
    ) {
      return true;
    }
  }

  // Case D: Full name in "SURNAME FIRSTNAME [M.]" order without comma
  if (
    queryTokens.length > surnameLen &&
    arraysEqual(queryTokens.slice(0, surnameLen), card.surnameTokens)
  ) {
    const trailing = queryTokens.slice(surnameLen);
    const { givenTokens: qGiven, middleInitial: qMiddle } = splitGivenAndMiddle(trailing);
    if (
      isGivenTokenMatch(qGiven, card.givenTokens) &&
      isMiddleCompatible(qMiddle, card.middleInitial)
    ) {
      return true;
    }
  }

  // Case E: Card has trailing middle word (not 1-letter initial) and user included full middle name
  // e.g. card is "AMOYAN, MARK RAY ENRIQUEZ" and query is "Mark Ray Amoyan" (handled by Case C),
  // OR card is "AMOYAN, MARK RAY E." and query is "Mark Ray Enriquez Amoyan"
  if (
    queryTokens.length > surnameLen + 1 &&
    arraysEqual(queryTokens.slice(-surnameLen), card.surnameTokens)
  ) {
    const leading = queryTokens.slice(0, queryTokens.length - surnameLen);
    const lastLeading = leading[leading.length - 1];
    if (
      lastLeading.length > 1 &&
      card.middleInitial &&
      lastLeading[0] === card.middleInitial
    ) {
      const qGiven = leading.slice(0, -1);
      if (isGivenTokenMatch(qGiven, card.givenTokens)) {
        return true;
      }
    }
  }

  return false;
}

export function matchEmployeesByName<T extends Pick<Employee, 'id' | 'name'>>(
  employees: T[],
  rawQuery: string,
): T[] {
  return employees
    .filter((employee) => doesEmployeeNameMatchQuery(employee.name, rawQuery))
    .sort((a, b) => a.name.localeCompare(b.name));
}
