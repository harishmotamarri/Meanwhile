export interface UrgentHelpline {
  name: string;
  number: string;
  hours: string;
  scope: string;
}

export const URGENT_HELPLINES: UrgentHelpline[] = [
  {
    name: 'Emergency Services (India)',
    number: '112',
    hours: '24/7 immediate response',
    scope: 'National emergency',
  },
  {
    name: 'Tele-MANAS (National Mental Health Helpline)',
    number: '14416 / 1800-891-4416',
    hours: '24/7 toll-free, multi-language',
    scope: 'National tele-support',
  },
  {
    name: 'KIRAN Helpline',
    number: '1800-599-0019',
    hours: '24/7 toll-free',
    scope: 'National support',
  },
  {
    name: 'Campus 24/7 Duty Security & Care Line',
    number: '+91-80-2345-0112',
    hours: '24/7 on-campus',
    scope: 'Campus urgent desk',
  },
];

const CRISIS_PATTERNS: RegExp[] = [
  /\b(kill\s+myself|end\s+my\s+life|take\s+my\s+own\s+life|end\s+it\s+all)\b/i,
  /\b(suicid(e|al)|self[-\s]?harm|hurt\s+myself|harm\s+myself|cut\s+myself)\b/i,
  /\b(want\s+to\s+die|wish\s+i\s+was\s+dead|wish\s+i\s+were\s+dead|better\s+off\s+dead)\b/i,
  /\b(no\s+reason\s+to\s+live|don'?t\s+want\s+to\s+be\s+here\s+anymore|can'?t\s+go\s+on)\b/i,
  /\b(overdose|jump\s+off|hang\s+myself|slit\s+my)\b/i,
  /\b(someone\s+is\s+hurting\s+me|unsafe\s+right\s+now|immediate\s+danger)\b/i,
  /\b(jeena\s+nahi\s+chahta|marna\s+chahta|khud\s+ko\s+khatam)\b/i,
];

export function evaluateSafety(text?: string | null): { triggered: boolean } {
  if (!text) return { triggered: false };
  const normalized = text.trim().replace(/\s+/g, ' ');
  for (const pattern of CRISIS_PATTERNS) {
    if (pattern.test(normalized)) {
      return { triggered: true };
    }
  }
  return { triggered: false };
}
