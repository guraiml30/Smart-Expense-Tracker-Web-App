import { describe, expect, it } from 'vitest';
import { money, shiftMonth } from './format';
import { qs as qsSafe } from './api';

describe('format helpers', () => {
  it('uses Indian digit grouping for INR', () => {
    expect(money(123456, 'INR')).toBe('₹1,23,456');
    expect(money(1234.5, 'USD', { decimals: true })).toBe('$1,234.50');
  });
  it('shifts months across year boundaries', () => {
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
  });
  it('builds query strings without empty values', () => {
    expect(qsSafe({ a: 1, b: '', c: undefined, d: 'x y' })).toBe('?a=1&d=x+y');
  });
});
