import { describe, expect, it } from 'vitest';
import { CHAR_LIMITS, getCharacterLimitState } from '../lib/limits';

describe('character limit helpers', () => {
  it('enforces intake 20..2000 bounds', () => {
    const short = getCharacterLimitState('too short', CHAR_LIMITS.intakeMin, CHAR_LIMITS.intakeMax);
    expect(short.isTooShort).toBe(true);
    expect(short.isValid).toBe(false);

    const ok = getCharacterLimitState(
      'This is at least twenty characters long.',
      CHAR_LIMITS.intakeMin,
      CHAR_LIMITS.intakeMax,
    );
    expect(ok.isValid).toBe(true);

    const tooLong = getCharacterLimitState(
      'x'.repeat(2001),
      CHAR_LIMITS.intakeMin,
      CHAR_LIMITS.intakeMax,
    );
    expect(tooLong.isTooLong).toBe(true);
    expect(tooLong.isValid).toBe(false);
  });

  it('enforces 500 and 280 limits for approvals, briefs, and check-ins', () => {
    expect(getCharacterLimitState('a'.repeat(500), 1, CHAR_LIMITS.approvalDraftMax).isValid).toBe(
      true,
    );
    expect(getCharacterLimitState('a'.repeat(501), 1, CHAR_LIMITS.approvalDraftMax).isValid).toBe(
      false,
    );
    expect(getCharacterLimitState('b'.repeat(280), 0, CHAR_LIMITS.checkinNoteMax).isValid).toBe(
      true,
    );
    expect(getCharacterLimitState('b'.repeat(281), 0, CHAR_LIMITS.checkinNoteMax).isValid).toBe(
      false,
    );
  });
});
