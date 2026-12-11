export type TimerProfile = 'demo' | 'standard';
export type BlockCode = 'morning' | 'midday' | 'afternoon';

const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;

export const BLOCK_WINDOWS: Record<BlockCode, [number, number]> = {
  morning: [9, 12],
  midday: [12, 15],
  afternoon: [15, 18],
};

export class VirtualClock {
  private fixedBaseMs: number | null = null;
  private offsetSeconds = 0;
  public timerProfile: TimerProfile;

  constructor(baseNow?: Date, timerProfile: TimerProfile = 'demo') {
    this.fixedBaseMs = baseNow ? baseNow.getTime() : null;
    this.timerProfile = timerProfile;
  }

  now(): Date {
    const baseMs = this.fixedBaseMs !== null ? this.fixedBaseMs : Date.now();
    return new Date(baseMs + this.offsetSeconds * 1000);
  }

  nowIstParts(): {
    year: number;
    month: number;
    day: number;
    hour: number;
    minute: number;
    weekday: number;
    isoIst: string;
  } {
    const istDate = new Date(this.now().getTime() + IST_OFFSET_MS);
    const jsDay = istDate.getUTCDay(); // 0 Sun .. 6 Sat
    const weekday = jsDay === 0 ? 7 : jsDay; // 1 Mon .. 7 Sun
    const pad = (n: number) => String(n).padStart(2, '0');
    const year = istDate.getUTCFullYear();
    const month = istDate.getUTCMonth() + 1;
    const day = istDate.getUTCDate();
    const hour = istDate.getUTCHours();
    const minute = istDate.getUTCMinutes();
    const sec = istDate.getUTCSeconds();
    return {
      year,
      month,
      day,
      hour,
      minute,
      weekday,
      isoIst: `${year}-${pad(month)}-${pad(day)}T${pad(hour)}:${pad(minute)}:${pad(sec)}+05:30`,
    };
  }

  advance(seconds: number): Date {
    if (seconds < 0) {
      throw new Error('Cannot rewind virtual clock');
    }
    this.offsetSeconds += seconds;
    return this.now();
  }

  reset(baseNow?: Date): Date {
    this.fixedBaseMs = baseNow ? baseNow.getTime() : null;
    this.offsetSeconds = 0;
    return this.now();
  }

  getOffsetSeconds(): number {
    return this.offsetSeconds;
  }

  offerTtlSeconds(): number {
    return this.timerProfile === 'demo' ? 60 : 4 * 3600;
  }

  checkinIntervalSeconds(): number {
    return 7 * 24 * 3600;
  }

  reminderAfterSeconds(): number {
    return 48 * 3600;
  }

  briefLeadSeconds(): number {
    return 48 * 3600;
  }
}

export function toIstDayAndBlock(dtUtc: Date): { dayOfWeek: number; blockCode: BlockCode } | null {
  const ist = new Date(dtUtc.getTime() + IST_OFFSET_MS);
  const jsDay = ist.getUTCDay();
  const weekday = jsDay === 0 ? 7 : jsDay;
  if (weekday < 1 || weekday > 5) return null;
  const hour = ist.getUTCHours();
  for (const [blockCode, [startH, endH]] of Object.entries(BLOCK_WINDOWS) as [
    BlockCode,
    [number, number],
  ][]) {
    if (hour >= startH && hour < endH) {
      return { dayOfWeek: weekday, blockCode };
    }
  }
  return null;
}

export function addWorkingDays(dtUtc: Date, workingDays: number): Date {
  let cursorMs = dtUtc.getTime();
  let remaining = workingDays;
  while (remaining > 0) {
    cursorMs += 24 * 3600 * 1000;
    const ist = new Date(cursorMs + IST_OFFSET_MS);
    const jsDay = ist.getUTCDay();
    const weekday = jsDay === 0 ? 7 : jsDay;
    if (weekday <= 5) {
      remaining -= 1;
    }
  }
  return new Date(cursorMs);
}
