export const CHAR_LIMITS = {
  intakeMin: 20,
  intakeMax: 2000,
  approvalDraftMax: 500,
  briefMax: 500,
  checkinNoteMax: 280,
  deptSummaryMax: 200,
} as const;

export interface CharacterLimitState {
  length: number;
  min: number;
  max: number;
  remaining: number;
  isTooShort: boolean;
  isTooLong: boolean;
  isValid: boolean;
}

export function getCharacterLimitState(
  text: string,
  min: number,
  max: number,
): CharacterLimitState {
  const trimmedLen = text.trim().length;
  const rawLen = text.length;
  const isTooShort = trimmedLen < min;
  const isTooLong = rawLen > max;
  return {
    length: rawLen,
    min,
    max,
    remaining: max - rawLen,
    isTooShort,
    isTooLong,
    isValid: !isTooShort && !isTooLong,
  };
}
