import { describe, expect, it } from 'vitest';
import { formatIstDateOnly, formatIstDateTime } from '../lib/time';

describe('Asia/Kolkata formatting helpers', () => {
  it('formats UTC ISO timestamp into IST with +05:30 offset', () => {
    const formatted = formatIstDateTime('2026-12-14T04:00:00Z');
    expect(formatted).toContain('09:30');
    expect(formatted).toContain('IST');
    expect(formatIstDateOnly('2026-12-14T04:00:00Z')).toContain('2026');
  });

  it('returns fallback dash on null or invalid dates', () => {
    expect(formatIstDateTime(null)).toBe('—');
    expect(formatIstDateTime('not-a-date')).toBe('—');
  });
});
