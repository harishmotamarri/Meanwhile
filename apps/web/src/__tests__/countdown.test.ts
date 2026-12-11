import { describe, expect, it } from 'vitest';
import { computeRemainingSeconds, formatCountdown } from '../lib/countdown';

describe('countdown helpers', () => {
  it('computes non-negative remaining seconds and formats mm:ss / h:mm:ss', () => {
    const baseMs = Date.parse('2026-12-11T04:00:00Z');
    expect(computeRemainingSeconds('2026-12-11T04:01:00Z', baseMs)).toBe(60);
    expect(computeRemainingSeconds('2026-12-11T03:59:00Z', baseMs)).toBe(0);
    expect(formatCountdown(60)).toBe('1:00');
    expect(formatCountdown(5)).toBe('0:05');
    expect(formatCountdown(3665)).toBe('1:01:05');
  });
});
