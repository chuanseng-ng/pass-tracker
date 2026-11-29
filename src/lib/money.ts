import { currencyInfo } from './currencies';

/**
 * Money is stored as a whole number of the currency's minor unit: cents for a
 * two-decimal currency (1745 = S$17.45), whole units for a currency with no
 * minor unit (3000 = JP¥3,000). These helpers only format and parse; they
 * never convert between currencies.
 */

/** The largest amount the database's integer columns can hold. */
const MAX_AMOUNT = 2_147_483_647;

export function currencySymbol(currency: string): string {
  return currencyInfo(currency).symbol;
}

/** A symbol that ends in a letter ("RM", "CHF", "Rp") is set off from the digits by a space. */
function prefix(currency: string): string {
  const symbol = currencySymbol(currency);
  return /[A-Za-z]$/.test(symbol) ? `${symbol} ` : symbol;
}

/**
 * (1745, 'SGD') -> "S$17.45"; (4500, 'MYR') -> "RM 45.00"; (3000, 'JPY') ->
 * "JP¥3,000". A fraction of a minor unit is rounded for display.
 */
export function formatMoney(amount: number, currency: string): string {
  const { decimals } = currencyInfo(currency);
  const rounded = Math.round(Math.abs(amount));
  const sign = amount < 0 && rounded !== 0 ? '−' : '';
  if (decimals === 0) return `${sign}${prefix(currency)}${rounded.toLocaleString('en-SG')}`;
  const whole = Math.floor(rounded / 100).toLocaleString('en-SG');
  const fraction = String(rounded % 100).padStart(2, '0');
  return `${sign}${prefix(currency)}${whole}.${fraction}`;
}

/** (20000, 'SGD') -> "200.00"; (3000, 'JPY') -> "3000". For pre-filling an amount input. */
export function amountToInput(amount: number, currency: string): string {
  if (currencyInfo(currency).decimals === 0) return String(amount);
  return `${Math.floor(amount / 100)}.${String(amount % 100).padStart(2, '0')}`;
}

/** The same, without thousands separators or symbol, for a CSV cell. */
export function amountToPlain(amount: number, currency: string): string {
  return currencyInfo(currency).decimals === 0 ? String(amount) : (amount / 100).toFixed(2);
}

export type ParsedMoney =
  | { ok: true; amount: number }
  /** `decimals`: a decimal point was typed for a currency that has no minor unit. */
  | { ok: false; reason: 'invalid' | 'decimals' | 'too-large' };

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Parse what a person types into an amount box ("200", "17.45", "S$1,234.5",
 * "RM 45") into minor units of `currency`. Only a plain non-negative amount
 * is accepted: at most two decimals for a two-decimal currency, and none at
 * all for a currency with no minor unit.
 */
export function parseMoney(input: string, currency: string): ParsedMoney {
  const { symbol, code, decimals } = currencyInfo(currency);
  // A leading symbol or code of this currency (or a bare "$") is tolerated.
  const lead = new RegExp(`^(?:${[symbol, code, '$'].map(escapeRegExp).join('|')})`, 'i');
  const cleaned = input.trim().replace(lead, '').replace(/[,\s]/g, '');
  const match = /^(\d+)(?:\.(\d+))?$/.exec(cleaned);
  if (!match) return { ok: false, reason: 'invalid' };
  const fraction = match[2] ?? '';
  if (decimals === 0 && fraction !== '') return { ok: false, reason: 'decimals' };
  if (fraction.length > decimals) return { ok: false, reason: 'invalid' };
  const amount = decimals === 0 ? Number(match[1]) : Number(match[1]) * 100 + Number(fraction.padEnd(2, '0'));
  if (!Number.isSafeInteger(amount) || amount > MAX_AMOUNT) return { ok: false, reason: 'too-large' };
  return { ok: true, amount };
}

/** What to tell someone whose amount could not be read. `ending` finishes the sentence, e.g. ", or leave it blank". */
export function moneyError(reason: 'invalid' | 'decimals' | 'too-large', currency: string, ending = ''): string {
  const { name, decimals } = currencyInfo(currency);
  if (reason === 'too-large') return 'That amount is too large.';
  if (decimals === 0) {
    return reason === 'decimals'
      ? `${name} has no cents. Enter a whole amount like 3000, with no decimal point${ending}.`
      : `Enter a whole amount like 3000${ending}.`;
  }
  return `Enter the amount like 200 or 174.50${ending}.`;
}
