import { describe, expect, it } from 'vitest';
import { toLocalDateString } from './localDate';

describe('toLocalDateString', () => {
  it('uses the local calendar day, so early-morning entries keep today’s date', () => {
    expect(toLocalDateString(new Date(2026, 11, 15, 1, 30))).toBe('2026-12-15');
    expect(toLocalDateString(new Date(2026, 0, 1, 0, 5))).toBe('2026-01-01');
    expect(toLocalDateString(new Date(2026, 11, 31, 23, 59))).toBe('2026-12-31');
  });
});
