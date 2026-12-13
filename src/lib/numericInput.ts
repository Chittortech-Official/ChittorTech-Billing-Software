/**
 * Deterministic numeric input sanitization and integer-paise monetary arithmetic.
 * Avoids floating-point multiplication errors (e.g., 1.005 * 100 === 100.49999999999999)
 * and IEEE-754 drift (0.1 + 0.2 === 0.30000000000000004) across inputs, calculators, and storage.
 */

export type NumericInputMode = 'integer' | 'decimal';

export interface SanitizeNumericOptions {
  mode: NumericInputMode;
  allowNegative?: boolean;
  maxDecimals?: number;
}

export interface CommitNumericOptions extends SanitizeNumericOptions {
  min?: number;
  max?: number;
}

/**
 * Deterministic round half-away-from-zero for integer scaling.
 */
export function roundHalfAwayFromZero(value: number): number {
  if (!Number.isFinite(value) || value === 0) return 0;
  return value > 0 ? Math.floor(value + 0.5 + 1e-12) : -Math.floor(Math.abs(value) + 0.5 + 1e-12);
}

/**
 * Parses a rupee string or number cleanly to exact integer paise using string digit shifting.
 * Examples:
 * - "500" -> 50000
 * - "499.90" -> 49990
 * - "0.10" -> 10
 * - 1.005 -> 101 (never truncated to 100 due to IEEE-754 binary float)
 */
export function parseDecimalToPaise(input: string | number | null | undefined): number {
  if (input === null || input === undefined) return 0;

  let text: string;
  if (typeof input === 'number') {
    if (!Number.isFinite(input) || input === 0) return 0;
    // toFixed(6) cures binary representation noise such as 0.1 + 0.2 -> "0.300000"
    text = input.toFixed(6);
  } else {
    text = input.replace(/[₹,\s]/g, '').trim();
    if (!text || text === '-' || text === '.' || text === '-.') return 0;
  }

  let sign = 1;
  if (text.startsWith('-')) {
    sign = -1;
    text = text.slice(1);
  } else if (text.startsWith('+')) {
    text = text.slice(1);
  }

  if (text.startsWith('.')) {
    text = `0${text}`;
  }

  const match = text.match(/^(\d+)(?:\.(\d*))?$/);
  if (!match) {
    const fallback = Number(text);
    if (!Number.isFinite(fallback) || fallback === 0) return 0;
    return parseDecimalToPaise(sign * fallback);
  }

  const intPart = Number(match[1]);
  const fracRaw = match[2] || '';
  const padded = `${fracRaw}000`;
  const twoDigits = Number(padded.slice(0, 2));
  const thirdDigit = Number(padded[2] || '0');
  const paiseAbs = intPart * 100 + twoDigits + (thirdDigit >= 5 ? 1 : 0);

  if (!Number.isFinite(paiseAbs) || paiseAbs === 0) return 0;
  return sign * paiseAbs;
}

/**
 * Converts integer paise back to canonical rupee number rounded to 2 decimals.
 */
export function paiseToRupees(paise: number): number {
  if (!Number.isFinite(paise) || paise === 0) return 0;
  const rounded = Math.round(paise);
  if (rounded === 0) return 0;
  return Number((rounded / 100).toFixed(2));
}

export function addRupees(...values: Array<number | string | null | undefined>): number {
  const sumPaise = values.reduce<number>((sum, val) => sum + parseDecimalToPaise(val), 0);
  return paiseToRupees(sumPaise);
}

export function subtractRupees(
  a: number | string | null | undefined,
  b: number | string | null | undefined
): number {
  return paiseToRupees(parseDecimalToPaise(a) - parseDecimalToPaise(b));
}

export function multiplyQuantityAndRate(
  quantity: number | null | undefined,
  unitRate: number | string | null | undefined
): number {
  const qty = quantity === null || quantity === undefined || !Number.isFinite(quantity) ? 0 : quantity;
  const unitPaise = parseDecimalToPaise(unitRate);
  return paiseToRupees(roundHalfAwayFromZero(qty * unitPaise));
}

/**
 * Strips unnecessary leading zeros while preserving empty string, "0", "0.", and "0.xx".
 */
function stripLeadingZerosPreservingDecimal(numBody: string): string {
  if (!numBody) return '';
  if (numBody.startsWith('0.')) return numBody;
  if (/^0+$/.test(numBody)) return '0';
  if (/^0+\./.test(numBody)) return numBody.replace(/^0+/, '0');
  return numBody.replace(/^0+(?=\d)/, '');
}

/**
 * Sanitizes live user typing or paste into a clean string draft.
 * - Preserves "" (never auto-restores 0 or 1).
 * - Strips invalid characters, commas, and ₹ symbol.
 * - Prevents leading zeros such as "04" -> "4".
 * - Preserves trailing dot ("500.") and trailing decimal zeros ("499.90", "0.10") while editing.
 */
export function sanitizeNumericDraft(
  raw: string,
  options: SanitizeNumericOptions
): string {
  const { mode, allowNegative = false, maxDecimals = 2 } = options;
  let cleaned = raw.replace(/[₹,\s]/g, '');
  if (!cleaned) return '';

  const isNeg = allowNegative && cleaned.startsWith('-');
  if (isNeg) {
    cleaned = cleaned.slice(1);
  }
  cleaned = cleaned.replace(/-/g, '');

  if (mode === 'integer') {
    const digitsOnly = cleaned.replace(/\D/g, '');
    if (!digitsOnly) return isNeg ? '-' : '';
    const stripped = stripLeadingZerosPreservingDecimal(digitsOnly);
    return isNeg ? `-${stripped}` : stripped;
  }

  // Decimal mode: keep digits and at most one decimal point
  let seenDot = false;
  let result = '';
  for (const ch of cleaned) {
    if (ch >= '0' && ch <= '9') {
      result += ch;
    } else if (ch === '.' && !seenDot) {
      seenDot = true;
      result += '.';
    }
  }

  if (!result) return isNeg ? '-' : '';
  if (result === '.') {
    return isNeg ? '-0.' : '0.';
  }

  const dotIdx = result.indexOf('.');
  if (dotIdx >= 0) {
    const intRaw = result.slice(0, dotIdx);
    const fracRaw = result.slice(dotIdx + 1, dotIdx + 1 + Math.max(0, maxDecimals));
    const intPart = intRaw ? stripLeadingZerosPreservingDecimal(intRaw) : '0';
    return `${isNeg ? '-' : ''}${intPart}.${fracRaw}`;
  }

  const intOnly = stripLeadingZerosPreservingDecimal(result);
  return `${isNeg ? '-' : ''}${intOnly}`;
}

/**
 * Parses a draft string to number | null without snapping empty strings to 0 or 1.
 */
export function parseDraftNumber(
  draft: string,
  options: Pick<SanitizeNumericOptions, 'mode' | 'allowNegative'>
): number | null {
  const trimmed = draft.trim();
  if (!trimmed || trimmed === '-' || trimmed === '.' || trimmed === '-.') {
    return null;
  }

  if (options.mode === 'integer') {
    if (!/^-?\d+$/.test(trimmed)) return null;
    const n = Number.parseInt(trimmed, 10);
    if (!Number.isSafeInteger(n)) return null;
    if (!options.allowNegative && n < 0) return null;
    return n === 0 ? 0 : n;
  }

  const n = Number(trimmed);
  if (!Number.isFinite(n)) return null;
  if (!options.allowNegative && n < 0) return null;
  return n === 0 ? 0 : n;
}

/**
 * Formats a nullable numeric prop into an input draft string.
 * Explicit `0` renders as `"0"`; `null` / `undefined` / `NaN` renders as `""`.
 */
export function formatNumericPropToDraft(
  value: number | null | undefined,
  _mode: NumericInputMode
): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '';
  return value === 0 ? '0' : String(value);
}

/**
 * Validates and finalizes a numeric draft on blur, Enter, or step confirmation.
 * Empty values remain `null` and are never silently converted to zero.
 */
export function commitNumericDraft(
  draft: string,
  options: CommitNumericOptions
): { text: string; value: number | null; error?: string } {
  const sanitized = sanitizeNumericDraft(draft, options);
  const parsed = parseDraftNumber(sanitized, options);

  if (parsed === null) {
    return { text: '', value: null };
  }

  if (options.min !== undefined && parsed < options.min) {
    return {
      text: sanitized.endsWith('.') ? sanitized.slice(0, -1) : sanitized,
      value: parsed,
      error: `Value must be at least ${options.min}.`,
    };
  }

  if (options.max !== undefined && parsed > options.max) {
    return {
      text: sanitized.endsWith('.') ? sanitized.slice(0, -1) : sanitized,
      value: parsed,
      error: `Value cannot exceed ${options.max}.`,
    };
  }

  if (options.mode === 'integer') {
    return { text: String(parsed), value: parsed };
  }

  const canonical = paiseToRupees(parseDecimalToPaise(sanitized));
  return {
    text: sanitized.endsWith('.') ? String(canonical) : sanitized,
    value: canonical,
  };
}

