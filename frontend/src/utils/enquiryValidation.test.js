import { describe, expect, it } from 'vitest';
import { isValidEmail, isValidPhone } from './enquiryValidation';

describe('isValidPhone', () => {
  it.each(['+971 50 123 4567', '(050) 123-4567', '050.123.4567', ' 0501234567 '])('accepts %s', (phone) => {
    expect(isValidPhone(phone)).toBe(true);
  });

  it.each(['', '-------', '(((())))', '123456', '1234567890123456', '050+1234567', 'call me'])('rejects "%s"', (phone) => {
    expect(isValidPhone(phone)).toBe(false);
  });
});

describe('isValidEmail', () => {
  it('accepts an address with surrounding spaces', () => {
    expect(isValidEmail(' ada@example.com ')).toBe(true);
  });

  it.each(['', 'ada', 'ada@example', 'ada @example.com'])('rejects "%s"', (email) => {
    expect(isValidEmail(email)).toBe(false);
  });
});
