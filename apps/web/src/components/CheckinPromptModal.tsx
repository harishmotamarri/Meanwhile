import { BellRing } from 'lucide-react';
import { STRINGS } from '../strings/en';

interface CheckinPromptModalProps {
  isDue: boolean;
  onCheckin: () => void;
  onDismiss: () => void;
}

export function CheckinPromptModal({ isDue, onCheckin, onDismiss }: CheckinPromptModalProps) {
  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/45 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="checkin-prompt-title"
      aria-describedby="checkin-prompt-description"
    >
      <div className="w-full max-w-md rounded-xl border border-[#e1e6e3] bg-white p-6 shadow-xl sm:p-7">
        <div className="flex items-start gap-3">
          <BellRing className="mt-1 h-5 w-5 shrink-0 text-[#1a6354]" aria-hidden="true" />
          <div>
            <h2 id="checkin-prompt-title" className="text-xl font-bold tracking-tight text-[#132620]">
              {isDue ? STRINGS.home.checkinDueTitle : STRINGS.home.checkinReminderTitle}
            </h2>
            <p id="checkin-prompt-description" className="mt-2 text-sm leading-relaxed text-[#52655e]">
              {isDue ? STRINGS.home.checkinDueBody : STRINGS.home.checkinReminderBody}
            </p>
          </div>
        </div>

        <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={onDismiss}
            className="min-h-[44px] rounded-lg border border-[#e1e6e3] bg-white px-4 py-2 text-sm font-medium text-[#132620] transition-colors hover:bg-[#f3f5f4] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354]"
          >
            {STRINGS.home.checkinPromptLater}
          </button>
          <button
            type="button"
            autoFocus
            onClick={onCheckin}
            className="min-h-[44px] rounded-lg bg-[#1a6354] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#144f43] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354]"
          >
            {STRINGS.home.checkinNowCta}
          </button>
        </div>
      </div>
    </div>
  );
}
