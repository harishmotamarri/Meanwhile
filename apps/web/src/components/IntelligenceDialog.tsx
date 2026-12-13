import { Bot, Calendar, UserCheck } from 'lucide-react';
import { useEffect, useRef } from 'react';
import type { ManagedSlot } from '../lib/api';
import { formatIstDateTime } from '../lib/time';
import { STRINGS } from '../strings/en';
import type { IntelligenceResult, PathwayRecommendation } from '../types';
import { IntelligenceSummary } from './IntelligenceSummary';

interface IntelligenceDialogProps {
  result: IntelligenceResult;
  pathwayRecommendation?: PathwayRecommendation;
  availableSlots?: ManagedSlot[];
  selectedPathway?: 'ai_support' | 'human_adviser' | null;
  onSelectPathway?: (pathway: 'ai_support' | 'human_adviser') => Promise<void>;
  onClose: () => void;
}

export function IntelligenceDialog({
  result,
  pathwayRecommendation,
  availableSlots = [],
  selectedPathway,
  onSelectPathway,
  onClose,
}: IntelligenceDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (!dialog.open) dialog.showModal();
    return () => {
      if (dialog.open) dialog.close();
    };
  }, []);

  const aiRecommended = pathwayRecommendation?.recommended_pathway === 'ai_support';
  const aiEligible = pathwayRecommendation?.ai_eligible ?? false;

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="intelligence-dialog-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      className="fixed inset-0 m-auto max-h-[calc(100%-2rem)] w-[calc(100%-2rem)] max-w-2xl rounded-2xl border border-[#d8e5e0] bg-white p-5 text-[#132620] shadow-2xl backdrop:bg-black/50 backdrop:backdrop-blur-xs sm:p-6"
    >
      <div className="flex items-start justify-between gap-4 border-b border-[#e1e6e3] pb-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-[#1a6354]">
            {STRINGS.intelligence.providers[result.analysisProvider]} · Meanwhile bot
          </p>
          <h2
            id="intelligence-dialog-title"
            className="mt-1 text-xl font-bold tracking-tight text-[#132620]"
          >
            {STRINGS.intelligence.analysisPopupTitle}
          </h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="min-h-[40px] shrink-0 rounded-lg border border-[#e1e6e3] px-3 text-xs font-semibold text-[#132620] hover:bg-[#f3f5f4] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6354]"
        >
          {STRINGS.intelligence.analysisPopupContinue}
        </button>
      </div>

      <div className="mt-4 max-h-[70vh] space-y-4 overflow-y-auto pr-1">
        <IntelligenceSummary result={result} />

        {pathwayRecommendation && onSelectPathway && (
          <section
            aria-labelledby="pathway-choice-heading"
            className="space-y-3 rounded-xl border border-[#d8e5e0] bg-white p-4"
          >
            <div>
              <h3 id="pathway-choice-heading" className="text-sm font-bold text-[#132620]">
                Choose your support pathway
              </h3>
              <p className="mt-0.5 text-xs text-[#52655e]">
                {aiRecommended
                  ? 'Based on your request, private AI guidance is available right away, or you can choose a human adviser.'
                  : 'Recommended: Human Adviser Support. You can view available slots or join the waiting list.'}
              </p>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              {aiEligible && (
                <div
                  className={`flex flex-col justify-between rounded-xl border p-4 ${
                    aiRecommended
                      ? 'border-[#1a6354] bg-[#f3f8f6]'
                      : 'border-[#e1e6e3] bg-[#fafbfa]'
                  }`}
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#132620]">
                        <Bot className="h-4 w-4 text-[#1a6354]" aria-hidden="true" />
                        <span>Option A · AI Support</span>
                      </span>
                      <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-semibold text-[#1a6354]">
                        {aiRecommended ? 'Recommended' : 'Supplementary'}
                      </span>
                    </div>
                    <p className="text-xs leading-relaxed text-[#52655e]">
                      Start a private AI chat for practical guidance and step-by-step suggestions.
                      You can switch to a human adviser at any time.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void onSelectPathway('ai_support')}
                    className={`mt-3 min-h-[38px] w-full rounded-lg px-3 text-xs font-semibold ${
                      selectedPathway === 'ai_support' || aiRecommended
                        ? 'bg-[#1a6354] text-white hover:bg-[#144f43]'
                        : 'border border-[#e1e6e3] bg-white text-[#132620] hover:bg-[#f3f5f4]'
                    }`}
                  >
                    {selectedPathway === 'ai_support'
                      ? 'AI Support Selected'
                      : 'Start AI Support Chat'}
                  </button>
                </div>
              )}

              <div
                className={`flex flex-col justify-between rounded-xl border p-4 ${
                  !aiRecommended
                    ? 'border-[#1a6354] bg-[#f3f8f6]'
                    : 'border-[#e1e6e3] bg-[#fafbfa]'
                } ${!aiEligible ? 'sm:col-span-2' : ''}`}
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#132620]">
                      <UserCheck className="h-4 w-4 text-[#1a6354]" aria-hidden="true" />
                      <span>
                        {aiEligible ? 'Option B · Human Adviser' : 'Recommended · Human Adviser'}
                      </span>
                    </span>
                    {!aiRecommended && (
                      <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-semibold text-[#1a6354]">
                        Recommended
                      </span>
                    )}
                  </div>
                  <p className="text-xs leading-relaxed text-[#52655e]">
                    Connect with a human wellbeing adviser via available appointment slots or the
                    waiting list.
                  </p>
                  {availableSlots.length > 0 && (
                    <p className="inline-flex items-center gap-1 text-[11px] font-medium text-[#164b3e]">
                      <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>
                        {availableSlots.length} open slot{availableSlots.length === 1 ? '' : 's'}{' '}
                        (next: {formatIstDateTime(availableSlots[0].starts_at)})
                      </span>
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => void onSelectPathway('human_adviser')}
                  className={`mt-3 min-h-[38px] w-full rounded-lg px-3 text-xs font-semibold ${
                    !aiRecommended || selectedPathway === 'human_adviser'
                      ? 'bg-[#1a6354] text-white hover:bg-[#144f43]'
                      : 'border border-[#e1e6e3] bg-white text-[#132620] hover:bg-[#f3f5f4]'
                  }`}
                >
                  {selectedPathway === 'human_adviser'
                    ? 'Human Adviser Selected'
                    : 'Choose Human Adviser'}
                </button>
              </div>
            </div>
          </section>
        )}
      </div>
    </dialog>
  );
}
