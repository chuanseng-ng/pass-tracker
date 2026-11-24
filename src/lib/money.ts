/** Money is stored as integer cents. These helpers only format and parse. */

const SYMBOLS: Record<string, string> = { SGD: 'S$' };

export function currencySymbol(currency: string): string {
  return SYMBOLS[currency] ?? `${currency} `;
}

/** 1745 -> "S$17.45". Fractional cents are rounded for display. */
export function formatCents(cents: number, currency = 'SGD'): string {
  const rounded = Math.round(Math.abs(cents));
  const whole = Math.floor(rounded / 100).toLocaleString('en-SG');
  const fraction = String(rounded % 100).padStart(2, '0');
  return `${cents < 0 && rounded !== 0 ? '−' : ''}${currencySymbol(currency)}${whole}.${fraction}`;
}

/** 20000 -> "200.00", for pre-filling an amount input. */
export function centsToInput(cents: number): string {
  return `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, '0')}`;
}

/**
 * Parse what a person types into an amount box ("200", "17.45", "S$1,234.5")
 * into integer cents. Returns null for anything that is not a plain
 * non-negative amount with at most two decimals.
 */
export function parseMoneyToCents(input: string): number | null {
  const cleaned = input.trim().replace(/^S?\$/i, '').replace(/[,\s]/g, '');
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(cleaned);
  if (!match) return null;
  const cents = Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
  return Number.isSafeInteger(cents) ? cents : null;
}
