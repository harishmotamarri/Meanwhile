export interface BundledHelpline {
  id: string;
  name: string;
  number: string;
  hours: string;
  scope: string;
}

// Statically bundled so Urgent Help renders in <1s with zero network calls.
export const BUNDLED_URGENT_HELPLINES: BundledHelpline[] = [
  {
    id: 'india-112',
    name: 'Emergency Services (India)',
    number: '112',
    hours: '24/7 immediate response',
    scope: 'National emergency',
  },
  {
    id: 'tele-manas',
    name: 'Tele-MANAS (National Mental Health Helpline)',
    number: '14416 / 1800-891-4416',
    hours: '24/7 toll-free, multi-language',
    scope: 'National tele-support',
  },
  {
    id: 'kiran',
    name: 'KIRAN Helpline',
    number: '1800-599-0019',
    hours: '24/7 toll-free',
    scope: 'National support',
  },
  {
    id: 'campus-care-line',
    name: 'Campus 24/7 Duty Security & Care Line',
    number: '+91-80-2345-0112',
    hours: '24/7 on-campus',
    scope: 'Campus urgent desk',
  },
];
