import { describe, expect, it } from 'vitest';
import type { GroupData } from '../core/ledger';
import { buildCsv } from './csv';
import { CURRENCIES, DEFAULT_CURRENCY, currencyInfo, currencyLabel, isCurrencyCode, isSupportedCurrency } from './currencies';
import { amountToInput, amountToPlain, currencySymbol, formatMoney, moneyError, parseMoney } from './money';

const TWO_DECIMALS = ['SGD', 'MYR', 'USD', 'EUR', 'GBP', 'AUD', 'NZD', 'CAD', 'HKD', 'CNY', 'TWD', 'THB', 'PHP', 'INR', 'CHF'];
const NO_DECIMALS = ['JPY', 'KRW', 'IDR', 'VND'];

describe('the currency table', () => {
  it('lists exactly the supported currencies, each once', () => {
    expect(CURRENCIES.map((c) => c.code)).toEqual([...TWO_DECIMALS, ...NO_DECIMALS]);
    expect(new Set(CURRENCIES.map((c) => c.code)).size).toBe(CURRENCIES.length);
  });

  it('knows which currencies have no minor unit', () => {
    for (const code of TWO_DECIMALS) expect(currencyInfo(code).decimals, code).toBe(2);
    for (const code of NO_DECIMALS) expect(currencyInfo(code).decimals, code).toBe(0);
  });

  it('gives every currency a name and a symbol that no other currency shares', () => {
    for (const c of CURRENCIES) {
      expect(c.name.length, c.code).toBeGreaterThan(3);
      expect(c.symbol.length, c.code).toBeGreaterThan(0);
      expect(isCurrencyCode(c.code), c.code).toBe(true);
    }
    expect(new Set(CURRENCIES.map((c) => c.symbol)).size).toBe(CURRENCIES.length);
    expect(new Set(CURRENCIES.map((c) => c.name)).size).toBe(CURRENCIES.length);
    // No bare "$" or "¥": every dollar, the yuan and the yen say which one they are.
    for (const c of CURRENCIES) expect(c.symbol, c.code).not.toMatch(/^[$¥]$/);
    expect(['SGD', 'USD', 'AUD', 'NZD', 'CAD', 'HKD', 'TWD', 'CNY', 'JPY', 'MYR'].map(currencySymbol)).toEqual([
      'S$', 'US$', 'A$', 'NZ$', 'C$', 'HK$', 'NT$', 'CN¥', 'JP¥', 'RM',
    ]);
  });

  it('defaults to SGD', () => {
    expect(DEFAULT_CURRENCY).toBe('SGD');
    expect(isSupportedCurrency(DEFAULT_CURRENCY)).toBe(true);
  });

  it('accepts only three uppercase letters as a code', () => {
    for (const ok of ['SGD', 'JPY', 'XTS']) expect(isCurrencyCode(ok), ok).toBe(true);
    for (const bad of ['sgd', 'SG', 'SGDX', 'S$', 'S1D', '', ' SGD', null, undefined, 123]) expect(isCurrencyCode(bad), String(bad)).toBe(false);
    expect(isSupportedCurrency('XTS')).toBe(false);
  });

  it('describes a code it does not list by the code alone, with two decimals', () => {
    expect(currencyInfo('XTS')).toEqual({ code: 'XTS', name: 'XTS', symbol: 'XTS', decimals: 2 });
    expect(currencyLabel('XTS')).toBe('XTS');
  });

  it('labels a currency for a list', () => {
    expect(currencyLabel('MYR')).toBe('MYR · Malaysian ringgit (RM)');
    expect(currencyLabel('JPY')).toBe('JPY · Japanese yen (JP¥)');
    // The symbol is not repeated when it is the code.
    expect(currencyLabel('CHF')).toBe('CHF · Swiss franc');
  });
});

describe('formatMoney', () => {
  it('shows two decimals for a two-decimal currency', () => {
    expect(formatMoney(3490, 'SGD')).toBe('S$34.90');
    expect(formatMoney(4500, 'MYR')).toBe('RM 45.00');
    expect(formatMoney(123456, 'USD')).toBe('US$1,234.56');
    expect(formatMoney(999, 'EUR')).toBe('€9.99');
    expect(formatMoney(5, 'GBP')).toBe('£0.05');
    expect(formatMoney(2000, 'CHF')).toBe('CHF 20.00');
    expect(formatMoney(15000, 'THB')).toBe('฿150.00');
  });

  it('shows no decimal places for a currency with no minor unit', () => {
    expect(formatMoney(3000, 'JPY')).toBe('JP¥3,000');
    expect(formatMoney(0, 'JPY')).toBe('JP¥0');
    expect(formatMoney(15000, 'KRW')).toBe('₩15,000');
    expect(formatMoney(150000, 'IDR')).toBe('Rp 150,000');
    expect(formatMoney(2500000, 'VND')).toBe('₫2,500,000');
  });

  it('rounds a fraction of the minor unit for display', () => {
    expect(formatMoney(1000 / 3, 'JPY')).toBe('JP¥333');
    expect(formatMoney(2000 / 3, 'JPY')).toBe('JP¥667');
    expect(formatMoney(1000 / 3, 'MYR')).toBe('RM 3.33');
    expect(formatMoney(0.4, 'KRW')).toBe('₩0');
  });

  it('marks negative amounts in any currency', () => {
    expect(formatMoney(-250, 'MYR')).toBe('−RM 2.50');
    expect(formatMoney(-250, 'JPY')).toBe('−JP¥250');
    expect(formatMoney(-0.2, 'JPY')).toBe('JP¥0');
  });
});

describe('parseMoney', () => {
  const amount = (input: string, currency: string) => {
    const parsed = parseMoney(input, currency);
    return parsed.ok ? parsed.amount : parsed.reason;
  };

  it('reads a two-decimal amount as cents', () => {
    expect(amount('45', 'MYR')).toBe(4500);
    expect(amount('45.5', 'MYR')).toBe(4550);
    expect(amount('RM 45.50', 'MYR')).toBe(4550);
    expect(amount('rm45', 'MYR')).toBe(4500);
    expect(amount('MYR 45', 'MYR')).toBe(4500);
    expect(amount('US$1,234.56', 'USD')).toBe(123456);
    expect(amount('€9.99', 'EUR')).toBe(999);
  });

  it('reads a zero-decimal amount as whole units', () => {
    expect(amount('3000', 'JPY')).toBe(3000);
    expect(amount('3,000', 'JPY')).toBe(3000);
    expect(amount('JP¥3000', 'JPY')).toBe(3000);
    expect(amount('Rp 150,000', 'IDR')).toBe(150000);
    expect(amount('0', 'KRW')).toBe(0);
  });

  it('rejects typed decimals for a currency with no minor unit, and says why', () => {
    for (const input of ['3000.5', '3000.50', '3000.00', '0.5', 'JP¥1.0']) {
      expect(parseMoney(input, 'JPY'), input).toEqual({ ok: false, reason: 'decimals' });
    }
    expect(moneyError('decimals', 'JPY')).toBe('Japanese yen has no cents. Enter a whole amount like 3000, with no decimal point.');
    expect(moneyError('decimals', 'KRW', ', or leave it blank')).toBe(
      'South Korean won has no cents. Enter a whole amount like 3000, with no decimal point, or leave it blank.',
    );
    expect(moneyError('invalid', 'VND')).toBe('Enter a whole amount like 3000.');
    expect(moneyError('invalid', 'MYR', ', or leave it blank')).toBe('Enter the amount like 200 or 174.50, or leave it blank.');
  });

  it('rejects more than two decimals, and anything that is not a plain amount', () => {
    expect(amount('12.345', 'MYR')).toBe('invalid');
    for (const bad of ['', 'abc', '-5', '1e3', '5.', '.5', '12 ringgit']) {
      expect(amount(bad, 'MYR'), bad).toBe('invalid');
      expect(amount(bad, 'JPY'), bad).toBe('invalid');
    }
  });

  it('does not accept another currency’s symbol', () => {
    expect(amount('RM 45', 'SGD')).toBe('invalid');
    expect(amount('S$45', 'MYR')).toBe('invalid');
    expect(amount('JP¥3000', 'KRW')).toBe('invalid');
  });

  it('refuses an amount too large to store', () => {
    expect(amount('2147483647', 'JPY')).toBe(2147483647);
    expect(amount('2147483648', 'JPY')).toBe('too-large');
    expect(amount('21474836.47', 'SGD')).toBe(2147483647);
    expect(amount('21474836.48', 'SGD')).toBe('too-large');
    expect(moneyError('too-large', 'SGD')).toBe('That amount is too large.');
  });

  it('round-trips with amountToInput in every currency', () => {
    expect(amountToInput(4550, 'MYR')).toBe('45.50');
    expect(amountToInput(3000, 'JPY')).toBe('3000');
    for (const c of CURRENCIES) {
      for (const minor of [0, 1, 99, 100, 1745, 20000, 999999]) {
        expect(parseMoney(amountToInput(minor, c.code), c.code), `${c.code} ${minor}`).toEqual({ ok: true, amount: minor });
      }
    }
  });

  it('writes plain numbers for a CSV', () => {
    expect(amountToPlain(17450, 'SGD')).toBe('174.50');
    expect(amountToPlain(15000, 'JPY')).toBe('15000');
  });
});

describe('buildCsv with more than one currency', () => {
  const data: GroupData = {
    group: { id: 'g', name: 'Test', share_token: 't', currency: 'SGD' },
    members: [
      { id: 'a', group_id: 'g', name: 'Ana', active: true, user_id: null },
      { id: 'b', group_id: 'g', name: 'Ben', active: true, user_id: null },
    ],
    gyms: [
      { id: 'home', group_id: 'g', name: 'Boulder Hall', default_validity_days: null, currency: null },
      { id: 'kl', group_id: 'g', name: 'KL Wall', default_validity_days: null, currency: 'MYR' },
      { id: 'tokyo', group_id: 'g', name: 'Tokyo Wall', default_validity_days: null, currency: 'JPY' },
    ],
    outlets: [],
    purchases: [
      { id: 'p1', group_id: 'g', gym_id: 'home', outlet_id: null, owner_id: 'a', purchased_on: '2030-01-01', pass_count: 10, total_price_cents: 17450, expires_on: null, created_at: '1' },
      { id: 'p2', group_id: 'g', gym_id: 'kl', outlet_id: null, owner_id: 'a', purchased_on: '2030-01-02', pass_count: 10, total_price_cents: 22500, expires_on: null, created_at: '2' },
      { id: 'p3', group_id: 'g', gym_id: 'tokyo', outlet_id: null, owner_id: 'a', purchased_on: '2030-01-03', pass_count: 5, total_price_cents: 15000, expires_on: null, created_at: '3' },
    ],
    uses: [
      { id: 'u1', group_id: 'g', gym_id: 'tokyo', outlet_id: null, owner_id: 'a', used_by_id: 'b', used_on: '2030-01-04', pass_count: 1, created_at: '4' },
    ],
    repayments: [
      { id: 'r1', group_id: 'g', from_member_id: 'b', to_member_id: 'a', amount_cents: 4500, currency: 'MYR', paid_on: '2030-01-05', created_at: '5' },
      { id: 'r2', group_id: 'g', from_member_id: 'b', to_member_id: 'a', amount_cents: 3000, currency: 'JPY', paid_on: '2030-01-06', created_at: '6' },
      { id: 'r3', group_id: 'g', from_member_id: 'b', to_member_id: 'a', amount_cents: 1745, currency: null, paid_on: '2030-01-07', created_at: '7' },
    ],
    sessions: [],
    session_attendees: [],
  };

  it('fills the currency column per row and writes each amount in its own currency', () => {
    expect(buildCsv(data).split('\r\n')).toEqual([
      'type,date,gym,outlet,pass_owner,used_by,passes,total_price,expires_on,paid_from,paid_to,amount,currency,comment',
      'purchase,2030-01-01,Boulder Hall,,Ana,,10,174.50,,,,,SGD,',
      'purchase,2030-01-02,KL Wall,,Ana,,10,225.00,,,,,MYR,',
      'purchase,2030-01-03,Tokyo Wall,,Ana,,5,15000,,,,,JPY,',
      'use,2030-01-04,Tokyo Wall,,Ana,Ben,1,,,,,,JPY,',
      'repayment,2030-01-05,,,,,,,,Ben,Ana,45.00,MYR,',
      'repayment,2030-01-06,,,,,,,,Ben,Ana,3000,JPY,',
      'repayment,2030-01-07,,,,,,,,Ben,Ana,17.45,SGD,',
      '',
    ]);
  });
});
