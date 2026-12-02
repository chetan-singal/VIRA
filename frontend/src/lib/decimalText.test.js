import { describe, expect, it } from 'vitest';
import { limitDigits, limitMoney, normalizeDecimal, sameDecimal } from './decimalText';

describe('limitMoney', () => {
  it('drops a third decimal and a ninth whole digit, and keeps the limit it is given', () => {
    expect(limitMoney('12.345')).toBe('12.34');
    expect(limitMoney('0.999')).toBe('0.99');
    expect(limitMoney('123456789')).toBe('12345678');
    expect(limitMoney('123456789.5')).toBe('12345678.5');
    expect(limitMoney('123456', 4)).toBe('1234');
  });

  it('drops letters, signs and a second dot, and keeps a dot that is still being typed', () => {
    expect(limitMoney('a1b2.5x')).toBe('12.5');
    expect(limitMoney('-5')).toBe('5');
    expect(limitMoney('1.2.3')).toBe('1.23');
    expect(limitMoney('5.')).toBe('5.');
    expect(limitMoney('.5')).toBe('.5');
    expect(limitMoney('')).toBe('');
  });
});

describe('limitDigits', () => {
  it('keeps digits only and stops at the limit', () => {
    expect(limitDigits('1a2.3-4')).toBe('1234');
    expect(limitDigits('1234567')).toBe('123456');
    expect(limitDigits('12345', 3)).toBe('123');
    expect(limitDigits('')).toBe('');
  });
});

describe('normalizeDecimal', () => {
  it('strips leading and trailing zeros and leaves no digit as an empty text', () => {
    expect(normalizeDecimal('0500.00')).toBe('500');
    expect(normalizeDecimal('500.0')).toBe('500');
    expect(normalizeDecimal('0.50')).toBe('0.5');
    expect(normalizeDecimal('.5')).toBe('0.5');
    expect(normalizeDecimal('5.')).toBe('5');
    expect(normalizeDecimal('0.00')).toBe('0');
    expect(normalizeDecimal('')).toBe('');
    expect(normalizeDecimal('.')).toBe('');
  });
});

describe('sameDecimal', () => {
  it('treats 500, 500.0 and 0500.00 as equal and 5 and 50 as different', () => {
    expect(sameDecimal('500', '500.0')).toBe(true);
    expect(sameDecimal('500', '0500.00')).toBe(true);
    expect(sameDecimal('450.50', '450.5')).toBe(true);
    expect(sameDecimal('5', '50')).toBe(false);
    expect(sameDecimal('10', '10.01')).toBe(false);
  });

  it('does not treat an empty text as 0', () => {
    expect(sameDecimal('', '0')).toBe(false);
    expect(sameDecimal('0', '')).toBe(false);
    expect(sameDecimal('', '')).toBe(true);
  });
});
