/**
 * The currencies the app offers, in one place.
 *
 * Amounts are stored as whole numbers of a currency's minor unit: cents for a
 * two-decimal currency, whole units for one with no minor unit (`decimals: 0`).
 * Nothing is ever converted between currencies, so there are no rates here.
 *
 * Each symbol is chosen to be unambiguous next to the others: every dollar
 * and both the yuan and the yen carry a prefix.
 */

export interface Currency {
  /** ISO 4217 code, as stored in the database. */
  code: string;
  name: string;
  symbol: string;
  /** Digits after the decimal point: 2, or 0 for a currency with no minor unit. */
  decimals: 0 | 2;
}

export const CURRENCIES: readonly Currency[] = [
  { code: 'SGD', name: 'Singapore dollar', symbol: 'S$', decimals: 2 },
  { code: 'MYR', name: 'Malaysian ringgit', symbol: 'RM', decimals: 2 },
  { code: 'USD', name: 'US dollar', symbol: 'US$', decimals: 2 },
  { code: 'EUR', name: 'Euro', symbol: '€', decimals: 2 },
  { code: 'GBP', name: 'British pound', symbol: '£', decimals: 2 },
  { code: 'AUD', name: 'Australian dollar', symbol: 'A$', decimals: 2 },
  { code: 'NZD', name: 'New Zealand dollar', symbol: 'NZ$', decimals: 2 },
  { code: 'CAD', name: 'Canadian dollar', symbol: 'C$', decimals: 2 },
  { code: 'HKD', name: 'Hong Kong dollar', symbol: 'HK$', decimals: 2 },
  { code: 'CNY', name: 'Chinese yuan', symbol: 'CN¥', decimals: 2 },
  { code: 'TWD', name: 'New Taiwan dollar', symbol: 'NT$', decimals: 2 },
  { code: 'THB', name: 'Thai baht', symbol: '฿', decimals: 2 },
  { code: 'PHP', name: 'Philippine peso', symbol: '₱', decimals: 2 },
  { code: 'INR', name: 'Indian rupee', symbol: '₹', decimals: 2 },
  { code: 'CHF', name: 'Swiss franc', symbol: 'CHF', decimals: 2 },
  { code: 'JPY', name: 'Japanese yen', symbol: 'JP¥', decimals: 0 },
  { code: 'KRW', name: 'South Korean won', symbol: '₩', decimals: 0 },
  { code: 'IDR', name: 'Indonesian rupiah', symbol: 'Rp', decimals: 0 },
  { code: 'VND', name: 'Vietnamese dong', symbol: '₫', decimals: 0 },
];

/** What a new group starts with, and what the database defaults to. */
export const DEFAULT_CURRENCY = 'SGD';

const BY_CODE = new Map(CURRENCIES.map((c) => [c.code, c]));

/** The shape the database accepts: three uppercase letters. */
export function isCurrencyCode(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Z]{3}$/.test(value);
}

export function isSupportedCurrency(value: unknown): value is string {
  return typeof value === 'string' && BY_CODE.has(value);
}

/**
 * Details for a code. A code the app does not list (only possible if it was
 * written straight to the database) is shown by its code with two decimals.
 */
export function currencyInfo(code: string): Currency {
  return BY_CODE.get(code) ?? { code, name: code, symbol: code, decimals: 2 };
}

/** "MYR · Malaysian ringgit (RM)", for a list of currencies to choose from. */
export function currencyLabel(code: string): string {
  const c = currencyInfo(code);
  if (c.name === c.code) return c.code;
  return c.symbol === c.code ? `${c.code} · ${c.name}` : `${c.code} · ${c.name} (${c.symbol})`;
}
