export interface BundledHelpline {
  id: string;
  name: string;
  number: string;

}

// Statically bundled so Urgent Help renders in <1s with zero network calls.
export const BUNDLED_URGENT_HELPLINES: BundledHelpline[] = [
  {
    id: 'india-112',
    name: 'Emergency Services (India)',
    number: '112',
  },
  {
    id: 'tele-manas',
    name: 'Tele-MANAS (National Mental Health Helpline)',
    number: '14416 / 1800-891-4416',
  },
  {
    id: 'kiran',
    name: 'KIRAN Helpline',
    number: '1800-599-0019',
  },
  {
    id: 'campus-care-line',
    name: 'Campus 24/7 Duty Security & Care Line',
    number: '+91-80-2345-0112',
  },
];
